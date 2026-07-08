package com.campus.trade.dto;

import com.campus.trade.enums.Role;

public record MeResponse(
        Long userId,
        String username,
        String nickname,
        Role role
) {
}
