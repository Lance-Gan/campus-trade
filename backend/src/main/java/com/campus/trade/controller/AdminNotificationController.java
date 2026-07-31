package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.*;
import com.campus.trade.entity.SysUser;
import com.campus.trade.enums.*;
import com.campus.trade.repository.SysUserRepository;
import com.campus.trade.security.CurrentUser;
import com.campus.trade.service.NotificationService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.*;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/admin/notifications")
public class AdminNotificationController {

    private final NotificationService notificationService;
    private final SysUserRepository sysUserRepository;

    @PostMapping
    public Result<NotificationResponse> send(
            @Valid
            @RequestBody
            AdminNotificationRequest request
    ) {
        CurrentUser admin = getCurrentAdmin();

        SysUser user = sysUserRepository
                .findById(request.userId())
                .orElseThrow(
                        () -> new IllegalArgumentException(
                                "User not found."
                        )
                );

        return Result.success(
                notificationService.createForUser(
                        user.getId(),
                        admin.id(),
                        NotificationType.ADMIN_MESSAGE,
                        request.severity(),
                        request.title(),
                        request.content(),
                        request.actionUrl(),
                        "ADMIN",
                        admin.id()
                )
        );
    }

    private CurrentUser getCurrentAdmin() {
        Object principal = SecurityContextHolder
                .getContext()
                .getAuthentication()
                .getPrincipal();

        if (!(principal instanceof CurrentUser currentUser)) {
            throw new IllegalArgumentException(
                    "Authentication is required."
            );
        }

        if (currentUser.role() != Role.ADMIN) {
            throw new IllegalArgumentException(
                    "Only admins can send notifications."
            );
        }

        return currentUser;
    }
}