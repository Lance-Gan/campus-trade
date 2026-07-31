package com.campus.trade.service;

import com.campus.trade.dto.NotificationResponse;
import com.campus.trade.entity.Notification;
import com.campus.trade.enums.*;
import com.campus.trade.event.NotificationChangedEvent;
import com.campus.trade.repository.NotificationRepository;
import com.campus.trade.security.CurrentUser;
import lombok.RequiredArgsConstructor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.*;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;

@Service
@RequiredArgsConstructor
public class NotificationService {

    private final NotificationRepository notificationRepository;
    private final ApplicationEventPublisher eventPublisher;

    public Page<NotificationResponse> listMyNotifications(
            int page,
            int size,
            boolean unreadOnly
    ) {
        CurrentUser currentUser = getCurrentUser();

        Pageable pageable = PageRequest.of(
                Math.max(page, 0),
                Math.min(Math.max(size, 1), 50),
                Sort.by(
                        Sort.Direction.DESC,
                        "createdAt"
                )
        );

        Page<Notification> result = unreadOnly
                ? notificationRepository
                .findByRecipientUserIdAndReadAtIsNullAndArchivedAtIsNull(
                        currentUser.id(),
                        pageable
                )
                : notificationRepository
                .findByRecipientUserIdAndArchivedAtIsNull(
                        currentUser.id(),
                        pageable
                );

        return result.map(this::toResponse);
    }

    public long getMyUnreadCount() {
        CurrentUser currentUser = getCurrentUser();

        return notificationRepository
                .countByRecipientUserIdAndReadAtIsNullAndArchivedAtIsNull(
                        currentUser.id()
                );
    }

    @Transactional
    public NotificationResponse markAsRead(Long id) {
        CurrentUser currentUser = getCurrentUser();
        Notification notification =
                findOwnedNotification(id, currentUser.id());

        if (notification.getReadAt() == null) {
            notification.setReadAt(LocalDateTime.now());
        }

        Notification saved =
                notificationRepository.save(notification);

        publishUpdated(saved);

        return toResponse(saved);
    }

    @Transactional
    public NotificationResponse markAsUnread(Long id) {
        CurrentUser currentUser = getCurrentUser();
        Notification notification =
                findOwnedNotification(id, currentUser.id());

        notification.setReadAt(null);

        Notification saved =
                notificationRepository.save(notification);

        publishUpdated(saved);

        return toResponse(saved);
    }

    @Transactional
    public void markAllAsRead() {
        CurrentUser currentUser = getCurrentUser();

        notificationRepository.markAllAsRead(
                currentUser.id(),
                LocalDateTime.now()
        );

        eventPublisher.publishEvent(
                new NotificationChangedEvent(
                        currentUser.id(),
                        null,
                        NotificationRealtimeAction.UPDATED
                )
        );
    }

    @Transactional
    public void archive(Long id) {
        CurrentUser currentUser = getCurrentUser();
        Notification notification =
                findOwnedNotification(id, currentUser.id());

        notification.setArchivedAt(LocalDateTime.now());
        notificationRepository.save(notification);

        publishUpdated(notification);
    }

    @Transactional
    public NotificationResponse createForUser(
            Long recipientUserId,
            Long senderAdminId,
            NotificationType type,
            NotificationSeverity severity,
            String title,
            String content,
            String actionUrl,
            String sourceType,
            Long sourceId
    ) {
        Notification notification = new Notification();

        notification.setRecipientUserId(recipientUserId);
        notification.setSenderAdminId(senderAdminId);
        notification.setType(type);
        notification.setSeverity(severity);
        notification.setTitle(title.trim());
        notification.setContent(content.trim());
        notification.setActionUrl(normalizeActionUrl(actionUrl));
        notification.setSourceType(sourceType);
        notification.setSourceId(sourceId);

        Notification saved =
                notificationRepository.save(notification);

        eventPublisher.publishEvent(
                new NotificationChangedEvent(
                        recipientUserId,
                        saved.getId(),
                        NotificationRealtimeAction.CREATED
                )
        );

        return toResponse(saved);
    }

    public NotificationResponse findForRealtime(Long id) {
        return notificationRepository.findById(id)
                .map(this::toResponse)
                .orElse(null);
    }

    private void publishUpdated(Notification notification) {
        eventPublisher.publishEvent(
                new NotificationChangedEvent(
                        notification.getRecipientUserId(),
                        notification.getId(),
                        NotificationRealtimeAction.UPDATED
                )
        );
    }

    private Notification findOwnedNotification(
            Long id,
            Long userId
    ) {
        return notificationRepository
                .findByIdAndRecipientUserIdAndArchivedAtIsNull(
                        id,
                        userId
                )
                .orElseThrow(
                        () -> new IllegalArgumentException(
                                "Notification not found."
                        )
                );
    }

    private String normalizeActionUrl(String actionUrl) {
        if (actionUrl == null || actionUrl.isBlank()) {
            return null;
        }

        String normalized = actionUrl.trim();

        if (!normalized.startsWith("/")) {
            throw new IllegalArgumentException(
                    "Action URL must be an internal path."
            );
        }

        return normalized;
    }

    private NotificationResponse toResponse(
            Notification notification
    ) {
        return new NotificationResponse(
                notification.getId(),
                notification.getType(),
                notification.getSeverity(),
                notification.getTitle(),
                notification.getContent(),
                notification.getActionUrl(),
                notification.getSourceType(),
                notification.getSourceId(),
                notification.getReadAt() != null,
                notification.getReadAt(),
                notification.getCreatedAt()
        );
    }

    private CurrentUser getCurrentUser() {
        Object principal = SecurityContextHolder
                .getContext()
                .getAuthentication()
                .getPrincipal();

        if (!(principal instanceof CurrentUser currentUser)) {
            throw new IllegalArgumentException(
                    "Authentication is required."
            );
        }

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException(
                    "Only users can access notifications."
            );
        }

        return currentUser;
    }
}