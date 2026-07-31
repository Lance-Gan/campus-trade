package com.campus.trade.dto;

import com.campus.trade.enums.NotificationSeverity;
import com.campus.trade.enums.NotificationType;

import java.time.LocalDateTime;

public record NotificationResponse(
        Long id,
        NotificationType type,
        NotificationSeverity severity,
        String title,
        String content,
        String actionUrl,
        String sourceType,
        Long sourceId,
        Boolean read,
        LocalDateTime readAt,
        LocalDateTime createdAt
) {
}
