package com.campus.trade.dto;

public record WebSocketChatEvent(
        String type,
        ChatMessageResponse message,
        Long unreadCount
) {
}
