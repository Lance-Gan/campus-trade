package com.campus.trade.dto;

import com.campus.trade.enums.Status;

import java.time.LocalDateTime;

public record BannerResponse(
        Long id,
        String title,
        String imageUrl,
        String linkUrl,
        Integer sortOrder,
        Status status,
        LocalDateTime createdAt,
        LocalDateTime updatedAt
) {
}