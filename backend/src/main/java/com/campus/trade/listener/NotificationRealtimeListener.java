package com.campus.trade.listener;

import com.campus.trade.dto.*;
import com.campus.trade.enums.NotificationRealtimeAction;
import com.campus.trade.event.NotificationChangedEvent;
import com.campus.trade.repository.NotificationRepository;
import com.campus.trade.service.NotificationService;
import com.campus.trade.websocket.ChatWebSocketGateway;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.*;

@Component
@RequiredArgsConstructor
public class NotificationRealtimeListener {

    private final NotificationService notificationService;
    private final NotificationRepository notificationRepository;
    private final ChatWebSocketGateway webSocketGateway;

    @TransactionalEventListener(
            phase = TransactionPhase.AFTER_COMMIT
    )
    public void handle(NotificationChangedEvent event) {
        NotificationResponse notification =
                event.notificationId() == null
                        ? null
                        : notificationService.findForRealtime(
                        event.notificationId()
                );

        long unreadCount = notificationRepository
                .countByRecipientUserIdAndReadAtIsNullAndArchivedAtIsNull(
                        event.recipientUserId()
                );

        String type =
                event.action() ==
                        NotificationRealtimeAction.CREATED
                        ? "NOTIFICATION_CREATED"
                        : "NOTIFICATION_UPDATED";

        webSocketGateway.sendEventToUser(
                event.recipientUserId(),
                new WebSocketNotificationEvent(
                        type,
                        notification,
                        unreadCount
                )
        );
    }
}