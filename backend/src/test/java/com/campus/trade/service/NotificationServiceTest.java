package com.campus.trade.service;

import com.campus.trade.dto.NotificationResponse;
import com.campus.trade.entity.Notification;
import com.campus.trade.enums.NotificationRealtimeAction;
import com.campus.trade.enums.NotificationSeverity;
import com.campus.trade.enums.NotificationType;
import com.campus.trade.enums.Role;
import com.campus.trade.event.NotificationChangedEvent;
import com.campus.trade.repository.NotificationRepository;
import com.campus.trade.security.CurrentUser;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class NotificationServiceTest {

    @Mock
    private NotificationRepository notificationRepository;

    @Mock
    private ApplicationEventPublisher eventPublisher;

    @InjectMocks
    private NotificationService notificationService;

    @BeforeEach
    void setUp() {
        setCurrentUser(
                1L,
                "alice"
        );
    }

    @AfterEach
    void clearSecurityContext() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void shouldCreateNotificationAndPublishCreatedEvent() {
        when(
                notificationRepository.save(
                        any(Notification.class)
                )
        ).thenAnswer(invocation -> {
            Notification notification =
                    invocation.getArgument(0);

            notification.setId(100L);
            notification.setCreatedAt(
                    LocalDateTime.now()
            );

            return notification;
        });

        NotificationResponse response =
                notificationService.createForUser(
                        1L,
                        null,
                        NotificationType.GOODS_APPROVED,
                        NotificationSeverity.SUCCESS,
                        "  Goods Approved  ",
                        "  Your goods was approved.  ",
                        "/user/goods/10",
                        "GOODS",
                        10L
                );

        ArgumentCaptor<Notification> notificationCaptor =
                ArgumentCaptor.forClass(
                        Notification.class
                );

        verify(notificationRepository)
                .save(notificationCaptor.capture());

        Notification saved =
                notificationCaptor.getValue();

        assertEquals(
                1L,
                saved.getRecipientUserId()
        );

        assertEquals(
                "Goods Approved",
                saved.getTitle()
        );

        assertEquals(
                "Your goods was approved.",
                saved.getContent()
        );

        assertEquals(
                "/user/goods/10",
                saved.getActionUrl()
        );

        assertFalse(response.read());

        ArgumentCaptor<NotificationChangedEvent> eventCaptor =
                ArgumentCaptor.forClass(
                        NotificationChangedEvent.class
                );

        verify(eventPublisher)
                .publishEvent(eventCaptor.capture());

        NotificationChangedEvent event =
                eventCaptor.getValue();

        assertEquals(
                1L,
                event.recipientUserId()
        );

        assertEquals(
                100L,
                event.notificationId()
        );

        assertEquals(
                NotificationRealtimeAction.CREATED,
                event.action()
        );
    }

    @Test
    void shouldRejectExternalActionUrl() {
        IllegalArgumentException exception = assertThrows(
                IllegalArgumentException.class,
                () -> notificationService.createForUser(
                        1L,
                        null,
                        NotificationType.SYSTEM_MESSAGE,
                        NotificationSeverity.INFO,
                        "Security Notice",
                        "Open the notification.",
                        "https://example.com/phishing",
                        "SYSTEM",
                        null
                )
        );

        assertEquals(
                "Action URL must be an internal path.",
                exception.getMessage()
        );

        verifyNoInteractions(
                notificationRepository,
                eventPublisher
        );
    }

    @Test
    void shouldMarkOwnedNotificationAsRead() {
        Notification notification =
                createNotification(
                        100L,
                        1L
                );

        when(
                notificationRepository
                        .findByIdAndRecipientUserIdAndArchivedAtIsNull(
                                100L,
                                1L
                        )
        ).thenReturn(Optional.of(notification));

        when(
                notificationRepository.save(
                        any(Notification.class)
                )
        ).thenAnswer(
                invocation -> invocation.getArgument(0)
        );

        NotificationResponse response =
                notificationService.markAsRead(
                        100L
                );

        assertTrue(response.read());
        assertNotNull(
                notification.getReadAt()
        );

        ArgumentCaptor<NotificationChangedEvent> eventCaptor =
                ArgumentCaptor.forClass(
                        NotificationChangedEvent.class
                );

        verify(eventPublisher)
                .publishEvent(eventCaptor.capture());

        assertEquals(
                NotificationRealtimeAction.UPDATED,
                eventCaptor.getValue().action()
        );
    }

    @Test
    void shouldMarkOwnedNotificationAsUnread() {
        Notification notification =
                createNotification(
                        100L,
                        1L
                );

        notification.setReadAt(
                LocalDateTime.now()
        );

        when(
                notificationRepository
                        .findByIdAndRecipientUserIdAndArchivedAtIsNull(
                                100L,
                                1L
                        )
        ).thenReturn(Optional.of(notification));

        when(
                notificationRepository.save(
                        any(Notification.class)
                )
        ).thenAnswer(
                invocation -> invocation.getArgument(0)
        );

        NotificationResponse response =
                notificationService.markAsUnread(
                        100L
                );

        assertFalse(response.read());
        assertNull(
                notification.getReadAt()
        );

        verify(eventPublisher)
                .publishEvent(
                        any(NotificationChangedEvent.class)
                );
    }

    @Test
    void shouldRejectAccessingAnotherUsersNotification() {
        when(
                notificationRepository
                        .findByIdAndRecipientUserIdAndArchivedAtIsNull(
                                200L,
                                1L
                        )
        ).thenReturn(Optional.empty());

        IllegalArgumentException exception = assertThrows(
                IllegalArgumentException.class,
                () -> notificationService.markAsRead(
                        200L
                )
        );

        assertEquals(
                "Notification not found.",
                exception.getMessage()
        );

        verify(
                notificationRepository,
                never()
        ).save(any(Notification.class));

        verify(
                eventPublisher,
                never()
        ).publishEvent(any());
    }

    @Test
    void shouldMarkAllNotificationsAsRead() {
        notificationService.markAllAsRead();

        verify(notificationRepository)
                .markAllAsRead(
                        eq(1L),
                        any(LocalDateTime.class)
                );

        ArgumentCaptor<NotificationChangedEvent> eventCaptor =
                ArgumentCaptor.forClass(
                        NotificationChangedEvent.class
                );

        verify(eventPublisher)
                .publishEvent(eventCaptor.capture());

        NotificationChangedEvent event =
                eventCaptor.getValue();

        assertEquals(
                1L,
                event.recipientUserId()
        );

        assertNull(
                event.notificationId()
        );

        assertEquals(
                NotificationRealtimeAction.UPDATED,
                event.action()
        );
    }

    @Test
    void shouldArchiveOwnedNotification() {
        Notification notification =
                createNotification(
                        100L,
                        1L
                );

        when(
                notificationRepository
                        .findByIdAndRecipientUserIdAndArchivedAtIsNull(
                                100L,
                                1L
                        )
        ).thenReturn(Optional.of(notification));

        when(
                notificationRepository.save(
                        any(Notification.class)
                )
        ).thenAnswer(
                invocation -> invocation.getArgument(0)
        );

        notificationService.archive(
                100L
        );

        assertNotNull(
                notification.getArchivedAt()
        );

        verify(notificationRepository)
                .save(notification);

        verify(eventPublisher)
                .publishEvent(
                        any(NotificationChangedEvent.class)
                );
    }

    @Test
    void shouldLimitNotificationPageSizeToFifty() {
        when(
                notificationRepository
                        .findByRecipientUserIdAndReadAtIsNullAndArchivedAtIsNull(
                                eq(1L),
                                any(Pageable.class)
                        )
        ).thenReturn(Page.empty());

        notificationService.listMyNotifications(
                -5,
                500,
                true
        );

        ArgumentCaptor<Pageable> pageableCaptor =
                ArgumentCaptor.forClass(
                        Pageable.class
                );

        verify(notificationRepository)
                .findByRecipientUserIdAndReadAtIsNullAndArchivedAtIsNull(
                        eq(1L),
                        pageableCaptor.capture()
                );

        Pageable pageable =
                pageableCaptor.getValue();

        assertEquals(
                0,
                pageable.getPageNumber()
        );

        assertEquals(
                50,
                pageable.getPageSize()
        );
    }

    private Notification createNotification(
            Long id,
            Long recipientUserId
    ) {
        Notification notification =
                new Notification();

        notification.setId(id);
        notification.setRecipientUserId(
                recipientUserId
        );
        notification.setType(
                NotificationType.SYSTEM_MESSAGE
        );
        notification.setSeverity(
                NotificationSeverity.INFO
        );
        notification.setTitle(
                "System Notice"
        );
        notification.setContent(
                "Test notification content."
        );
        notification.setActionUrl(
                "/inbox"
        );
        notification.setSourceType(
                "SYSTEM"
        );
        notification.setCreatedAt(
                LocalDateTime.now()
        );

        return notification;
    }

    private void setCurrentUser(
            Long id,
            String username
    ) {
        CurrentUser currentUser = new CurrentUser(
                id,
                username,
                Role.USER
        );

        UsernamePasswordAuthenticationToken authentication =
                new UsernamePasswordAuthenticationToken(
                        currentUser,
                        null,
                        List.of()
                );

        SecurityContextHolder
                .getContext()
                .setAuthentication(authentication);
    }
}