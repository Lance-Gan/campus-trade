package com.campus.trade.dto;

public record WebSocketNotificationEvent(
        String type,
        NotificationResponse notification,
        long unreadCount
) {
}