package com.campus.trade.dto;

import com.campus.trade.enums.Status;

import java.time.LocalDateTime;

public record AdminAccountResponse(
        Long id,
        String username,
        String nickname,
        String avatar,
        Status status,
        LocalDateTime createdAt,
        LocalDateTime updatedAt
) {
}
