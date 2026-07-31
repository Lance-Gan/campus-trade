package com.campus.trade.event;

import com.campus.trade.enums.NotificationRealtimeAction;

public record NotificationChangedEvent(
        Long recipientUserId,
        Long notificationId,
        NotificationRealtimeAction action
) {
}