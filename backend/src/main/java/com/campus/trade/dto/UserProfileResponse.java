package com.campus.trade.dto;

import com.campus.trade.enums.Status;

import java.time.LocalDateTime;

public record UserProfileResponse(
        Long id,
        String username,
        String nickname,
        String avatar,
        String phone,
        String email,
        Status status,
        LocalDateTime createdAt,
        LocalDateTime updatedAt
) {
}
