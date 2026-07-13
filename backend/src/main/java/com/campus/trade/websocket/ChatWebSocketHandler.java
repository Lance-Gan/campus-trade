package com.campus.trade.websocket;

import com.campus.trade.dto.ChatMessageRequest;
import com.campus.trade.dto.ChatMessageResponse;
import com.campus.trade.dto.WebSocketChatEvent;
import com.campus.trade.dto.WebSocketChatRequest;
import com.campus.trade.security.CurrentUser;
import com.campus.trade.service.ChatService;
import com.campus.trade.service.OnlineUserService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;

@Component
@RequiredArgsConstructor
public class ChatWebSocketHandler
        extends TextWebSocketHandler {

    private final ChatService chatService;
    private final ObjectMapper objectMapper;
    private final OnlineUserService onlineUserService;

    private final Map<
            Long,
            Map<String, WebSocketSession>
            > sessions = new ConcurrentHashMap<>();

    @Override
    public void afterConnectionEstablished(
            WebSocketSession session
    ) {
        CurrentUser currentUser =
                getCurrentUser(session);

        sessions
                .computeIfAbsent(
                        currentUser.id(),
                        key ->
                                new ConcurrentHashMap<>()
                )
                .put(
                        session.getId(),
                        session
                );

        onlineUserService.markOnline(
                currentUser.id(),
                session.getId()
        );
    }

    @Override
    protected void handleTextMessage(
            WebSocketSession session,
            TextMessage message
    ) throws Exception {
        CurrentUser currentUser =
                getCurrentUser(session);

        onlineUserService.refreshOnline(
                currentUser.id(),
                session.getId()
        );

        String payload =
                message.getPayload();

        JsonNode rootNode =
                objectMapper.readTree(payload);

        String eventType = rootNode
                .path("type")
                .asString("");

        if ("PING".equals(eventType)) {
            return;
        }

        WebSocketChatRequest request =
                objectMapper.readValue(
                        payload,
                        WebSocketChatRequest.class
                );

        ChatMessageRequest chatMessageRequest =
                new ChatMessageRequest(
                        request.receiverId(),
                        request.goodsId(),
                        request.content(),
                        request.messageType(),
                        request.imageUrl()
                );

        ChatMessageResponse savedMessage =
                chatService.sendMessage(
                        currentUser,
                        chatMessageRequest
                );

        sendEventToUser(
                savedMessage.receiverId(),
                new WebSocketChatEvent(
                        "NEW_MESSAGE",
                        savedMessage,
                        chatService
                                .countUnreadMessagesForUser(
                                        savedMessage.receiverId()
                                )
                )
        );

        sendEventToUser(
                savedMessage.senderId(),
                new WebSocketChatEvent(
                        "NEW_MESSAGE",
                        savedMessage,
                        chatService
                                .countUnreadMessagesForUser(
                                        savedMessage.senderId()
                                )
                )
        );
    }

    @Override
    public void afterConnectionClosed(
            WebSocketSession session,
            CloseStatus status
    ) {
        cleanupSession(session);
    }

    @Override
    public void handleTransportError(
            WebSocketSession session,
            Throwable exception
    ) {
        System.err.println(
                "WebSocket transport error: "
                        + session.getId()
                        + ", "
                        + exception.getMessage()
        );

        cleanupSession(session);

        if (session.isOpen()) {
            try {
                session.close(
                        CloseStatus.SERVER_ERROR
                );
            } catch (Exception closeException) {
                System.err.println(
                        "Failed to close WebSocket session: "
                                + closeException.getMessage()
                );
            }
        }
    }

    private void sendEventToUser(
            Long userId,
            WebSocketChatEvent event
    ) throws Exception {
        Map<String, WebSocketSession>
                targetSessions =
                sessions.get(userId);

        if (
                targetSessions == null ||
                        targetSessions.isEmpty()
        ) {
            return;
        }

        String payload =
                objectMapper.writeValueAsString(event);

        for (
                WebSocketSession targetSession
                : targetSessions.values()
        ) {
            if (targetSession == null) {
                continue;
            }

            if (!targetSession.isOpen()) {
                cleanupSession(targetSession);
                continue;
            }

            try {
                synchronized (targetSession) {
                    if (targetSession.isOpen()) {
                        targetSession.sendMessage(
                                new TextMessage(payload)
                        );
                    }
                }
            } catch (Exception exception) {
                System.err.println(
                        "Failed to send WebSocket event: "
                                + targetSession.getId()
                                + ", "
                                + exception.getMessage()
                );

                cleanupSession(targetSession);
            }
        }
    }

    private void cleanupSession(
            WebSocketSession session
    ) {
        CurrentUser currentUser;

        try {
            currentUser =
                    getCurrentUser(session);
        } catch (Exception exception) {
            return;
        }

        Long userId = currentUser.id();
        String sessionId = session.getId();

        AtomicBoolean removed =
                new AtomicBoolean(false);

        sessions.computeIfPresent(
                userId,
                (key, userSessions) -> {
                    WebSocketSession removedSession =
                            userSessions.remove(
                                    sessionId
                            );

                    removed.set(
                            removedSession != null
                    );

                    if (userSessions.isEmpty()) {
                        return null;
                    }

                    return userSessions;
                }
        );

        if (removed.get()) {
            onlineUserService.markOffline(
                    userId,
                    sessionId
            );
        }
    }

    private CurrentUser getCurrentUser(
            WebSocketSession session
    ) {
        Object currentUser =
                session.getAttributes()
                        .get("currentUser");

        if (
                currentUser
                        instanceof CurrentUser user
        ) {
            return user;
        }

        throw new IllegalStateException(
                "WebSocket user not found."
        );
    }
}
