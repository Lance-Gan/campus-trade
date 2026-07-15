package com.campus.trade.websocket;

import com.campus.trade.dto.ChatMessageRequest;
import com.campus.trade.dto.ChatMessageResponse;
import com.campus.trade.dto.WebSocketChatEvent;
import com.campus.trade.dto.WebSocketChatRequest;
import com.campus.trade.security.CurrentUser;
import com.campus.trade.service.ChatService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.campus.trade.service.AccountStatusService;

@Component
@RequiredArgsConstructor
public class ChatWebSocketHandler extends TextWebSocketHandler {

    private final ChatService chatService;
    private final ObjectMapper objectMapper;
    private final ChatWebSocketGateway chatWebSocketGateway;
    private final AccountStatusService accountStatusService;

    @Override
    public void afterConnectionEstablished(WebSocketSession session) {
        CurrentUser currentUser = getCurrentUser(session);

        chatWebSocketGateway.registerSession(currentUser.id(), session);
    }

    @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) throws Exception {
        CurrentUser currentUser = getCurrentUser(session);

        if (!accountStatusService.isActive(currentUser)) {
            session.close(new CloseStatus(1008, "Account disabled."));
            return;
        }

        chatWebSocketGateway.refreshSession(currentUser.id(), session.getId());

        String payload = message.getPayload();

        JsonNode rootNode = objectMapper.readTree(payload);

        String eventType = rootNode
                .path("type")
                .asString("");

        if ("PING".equals(eventType)) {
            return;
        }

        WebSocketChatRequest request = objectMapper.readValue(payload, WebSocketChatRequest.class);

        ChatMessageRequest chatMessageRequest =
                new ChatMessageRequest(
                        request.receiverId(),
                        request.goodsId(),
                        request.content(),
                        request.messageType(),
                        request.imageUrl()
                );

        ChatMessageResponse savedMessage = chatService.sendMessage(currentUser, chatMessageRequest);

        chatWebSocketGateway.sendEventToUser(
                savedMessage.receiverId(),
                new WebSocketChatEvent(
                        "NEW_MESSAGE",
                        savedMessage,
                        chatService.countUnreadMessagesForUser(savedMessage.receiverId())
                )
        );

        chatWebSocketGateway.sendEventToUser(
                savedMessage.senderId(),
                new WebSocketChatEvent(
                        "NEW_MESSAGE",
                        savedMessage,
                        chatService.countUnreadMessagesForUser(savedMessage.senderId())
                )
        );
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        cleanupSession(session);
    }

    @Override
    public void handleTransportError(WebSocketSession session, Throwable exception) {
        System.err.println(
                "WebSocket transport error: "
                        + session.getId() + ", "
                        + exception.getMessage()
        );

        cleanupSession(session);

        if (session.isOpen()) {
            try {
                session.close(CloseStatus.SERVER_ERROR);
            } catch (Exception closeException) {
                System.err.println(
                        "Failed to close WebSocket session: "
                                + closeException.getMessage()
                );
            }
        }
    }
    private void cleanupSession(WebSocketSession session) {
        CurrentUser currentUser;

        try {
            currentUser = getCurrentUser(session);
        } catch (Exception exception) {
            return;
        }

        chatWebSocketGateway.removeSession(
                currentUser.id(),
                session.getId()
        );
    }

    private CurrentUser getCurrentUser(WebSocketSession session) {
        Object currentUser = session.getAttributes().get("currentUser");

        if (currentUser instanceof CurrentUser user
        ) {
            return user;
        }

        throw new IllegalStateException(
                "WebSocket user not found."
        );
    }
}
