package com.campus.trade.repository;

import com.campus.trade.entity.Notification;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;

import java.time.LocalDateTime;
import java.util.Optional;

public interface NotificationRepository
        extends JpaRepository<Notification, Long> {

    Page<Notification>
    findByRecipientUserIdAndArchivedAtIsNull(
            Long recipientUserId,
            Pageable pageable
    );

    Page<Notification>
    findByRecipientUserIdAndReadAtIsNullAndArchivedAtIsNull(
            Long recipientUserId,
            Pageable pageable
    );

    Optional<Notification>
    findByIdAndRecipientUserIdAndArchivedAtIsNull(
            Long id,
            Long recipientUserId
    );

    long countByRecipientUserIdAndReadAtIsNullAndArchivedAtIsNull(
            Long recipientUserId
    );

    @Modifying(clearAutomatically = true)
    @Query("""
            update Notification notification
            set notification.readAt = :readAt
            where notification.recipientUserId = :userId
              and notification.readAt is null
              and notification.archivedAt is null
            """)
    int markAllAsRead(
            @Param("userId") Long userId,
            @Param("readAt") LocalDateTime readAt
    );
}