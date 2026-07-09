package com.campus.trade.dto;

import com.campus.trade.enums.Status;

import java.time.LocalDateTime;

public record CategoryResponse(
        Long id,
        String name,
        Integer sortOrder,
        Status status,
        LocalDateTime createdAt,
        LocalDateTime updatedAt
) {
}
