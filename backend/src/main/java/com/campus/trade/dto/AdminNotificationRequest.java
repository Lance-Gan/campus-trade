package com.campus.trade.dto;

import com.campus.trade.enums.NotificationSeverity;
import jakarta.validation.constraints.*;

public record AdminNotificationRequest(

        @NotNull(message = "User is required.")
        Long userId,

        @NotBlank(message = "Title is required.")
        @Size(
                max = 200,
                message = "Title must not exceed 200 characters."
        )
        String title,

        @NotBlank(message = "Content is required.")
        @Size(
                max = 5000,
                message = "Content must not exceed 5000 characters."
        )
        String content,

        @NotNull(message = "Severity is required.")
        NotificationSeverity severity,

        @Size(
                max = 500,
                message = "Action URL must not exceed 500 characters."
        )
        String actionUrl
) {
}