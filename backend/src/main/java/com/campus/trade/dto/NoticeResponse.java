package com.campus.trade.dto;

import com.campus.trade.enums.Status;

import java.time.LocalDateTime;

public record NoticeResponse(
        Long id,
        String title,
        String content,
        Status status,
        LocalDateTime createdAt,
        LocalDateTime updatedAt
) {
}
