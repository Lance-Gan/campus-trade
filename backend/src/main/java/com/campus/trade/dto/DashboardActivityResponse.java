package com.campus.trade.dto;

import java.time.LocalDateTime;

public record DashboardActivityResponse(
        String type,
        String title,
        String description,
        LocalDateTime createdAt
) {
}
