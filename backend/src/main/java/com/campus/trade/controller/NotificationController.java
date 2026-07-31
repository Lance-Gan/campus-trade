package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.NotificationResponse;
import com.campus.trade.service.NotificationService;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.web.bind.annotation.*;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/notifications")
public class NotificationController {

    private final NotificationService notificationService;

    @GetMapping
    public Result<Page<NotificationResponse>> list(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(defaultValue = "false")
            boolean unreadOnly
    ) {
        return Result.success(
                notificationService.listMyNotifications(
                        page,
                        size,
                        unreadOnly
                )
        );
    }

    @GetMapping("/unread-count")
    public Result<Long> unreadCount() {
        return Result.success(
                notificationService.getMyUnreadCount()
        );
    }

    @PostMapping("/{id}/read")
    public Result<NotificationResponse> read(
            @PathVariable Long id
    ) {
        return Result.success(
                notificationService.markAsRead(id)
        );
    }

    @PostMapping("/{id}/unread")
    public Result<NotificationResponse> unread(
            @PathVariable Long id
    ) {
        return Result.success(
                notificationService.markAsUnread(id)
        );
    }

    @PostMapping("/read-all")
    public Result<Void> readAll() {
        notificationService.markAllAsRead();
        return Result.success();
    }

    @DeleteMapping("/{id}")
    public Result<Void> archive(
            @PathVariable Long id
    ) {
        notificationService.archive(id);
        return Result.success();
    }
}