package com.campus.trade.websocket;

import com.campus.trade.dto.ChatMessageRequest;
import com.campus.trade.dto.ChatMessageResponse;
import com.campus.trade.dto.WebSocketChatEvent;
import com.campus.trade.dto.WebSocketChatRequest;
import com.campus.trade.security.CurrentUser;
import com.campus.trade.service.ChatService;
import tools.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@Component
@RequiredArgsConstructor
public class ChatWebSocketHandler extends TextWebSocketHandler {

    private final ChatService chatService;
    private final ObjectMapper objectMapper;

    private final Map<Long, WebSocketSession> sessions = new ConcurrentHashMap<>();

    @Override
    public void afterConnectionEstablished(WebSocketSession session) {
        CurrentUser currentUser = getCurrentUser(session);
        sessions.put(currentUser.id(), session);
    }

    @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) throws Exception {
        CurrentUser currentUser = getCurrentUser(session);

        WebSocketChatRequest request = objectMapper.readValue(
                message.getPayload(),
                WebSocketChatRequest.class
        );

        ChatMessageRequest chatMessageRequest = new ChatMessageRequest(
                request.receiverId(),
                request.goodsId(),
                request.content(),
                request.messageType(),
                request.imageUrl()
        );

        ChatMessageResponse savedMessage = chatService.sendMessage(
                currentUser,
                chatMessageRequest
        );

        sendEventToUser(
                savedMessage.receiverId(),
                new WebSocketChatEvent(
                        "NEW_MESSAGE",
                        savedMessage,
                        chatService.countUnreadMessagesForUser(savedMessage.receiverId())
                )
        );

        sendEventToUser(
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
        CurrentUser currentUser = getCurrentUser(session);
        sessions.remove(currentUser.id());
    }

    private void sendEventToUser(Long userId, WebSocketChatEvent event) throws Exception {
        WebSocketSession targetSession = sessions.get(userId);

        if (targetSession == null || !targetSession.isOpen()) {
            return;
        }

        String payload = objectMapper.writeValueAsString(event);
        targetSession.sendMessage(new TextMessage(payload));
    }

    private CurrentUser getCurrentUser(WebSocketSession session) {
        Object currentUser = session.getAttributes().get("currentUser");

        if (currentUser instanceof CurrentUser user) {
            return user;
        }

        throw new IllegalStateException("WebSocket user not found.");
    }
}
