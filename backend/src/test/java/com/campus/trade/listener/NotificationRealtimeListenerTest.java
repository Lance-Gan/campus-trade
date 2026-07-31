package com.campus.trade.listener;

import com.campus.trade.dto.NotificationResponse;
import com.campus.trade.dto.WebSocketNotificationEvent;
import com.campus.trade.enums.NotificationRealtimeAction;
import com.campus.trade.enums.NotificationSeverity;
import com.campus.trade.enums.NotificationType;
import com.campus.trade.event.NotificationChangedEvent;
import com.campus.trade.repository.NotificationRepository;
import com.campus.trade.service.NotificationService;
import com.campus.trade.websocket.ChatWebSocketGateway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class NotificationRealtimeListenerTest {

    @Mock
    private NotificationService notificationService;

    @Mock
    private NotificationRepository notificationRepository;

    @Mock
    private ChatWebSocketGateway webSocketGateway;

    @InjectMocks
    private NotificationRealtimeListener listener;

    @Test
    void shouldPushCreatedNotificationEvent() {
        NotificationResponse response =
                createNotificationResponse(
                        100L
                );

        when(
                notificationService.findForRealtime(
                        100L
                )
        ).thenReturn(response);

        when(
                notificationRepository
                        .countByRecipientUserIdAndReadAtIsNullAndArchivedAtIsNull(
                                1L
                        )
        ).thenReturn(3L);

        listener.handle(
                new NotificationChangedEvent(
                        1L,
                        100L,
                        NotificationRealtimeAction.CREATED
                )
        );

        ArgumentCaptor<WebSocketNotificationEvent> eventCaptor =
                ArgumentCaptor.forClass(
                        WebSocketNotificationEvent.class
                );

        verify(webSocketGateway)
                .sendEventToUser(
                        eq(1L),
                        eventCaptor.capture()
                );

        WebSocketNotificationEvent event =
                eventCaptor.getValue();

        assertEquals(
                "NOTIFICATION_CREATED",
                event.type()
        );

        assertEquals(
                100L,
                event.notification().id()
        );

        assertEquals(
                3L,
                event.unreadCount()
        );
    }

    @Test
    void shouldPushUpdatedEventWithoutNotificationBody() {
        when(
                notificationRepository
                        .countByRecipientUserIdAndReadAtIsNullAndArchivedAtIsNull(
                                1L
                        )
        ).thenReturn(0L);

        listener.handle(
                new NotificationChangedEvent(
                        1L,
                        null,
                        NotificationRealtimeAction.UPDATED
                )
        );

        ArgumentCaptor<WebSocketNotificationEvent> eventCaptor =
                ArgumentCaptor.forClass(
                        WebSocketNotificationEvent.class
                );

        verify(webSocketGateway)
                .sendEventToUser(
                        eq(1L),
                        eventCaptor.capture()
                );

        WebSocketNotificationEvent event =
                eventCaptor.getValue();

        assertEquals(
                "NOTIFICATION_UPDATED",
                event.type()
        );

        assertNull(
                event.notification()
        );

        assertEquals(
                0L,
                event.unreadCount()
        );

        verify(
                notificationService,
                never()
        ).findForRealtime(anyLong());
    }

    private NotificationResponse createNotificationResponse(
            Long id
    ) {
        return new NotificationResponse(
                id,
                NotificationType.SYSTEM_MESSAGE,
                NotificationSeverity.INFO,
                "System Notice",
                "Test notification content.",
                "/inbox",
                "SYSTEM",
                null,
                false,
                null,
                LocalDateTime.now()
        );
    }
}