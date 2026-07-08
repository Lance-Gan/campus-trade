package com.campus.trade.dto;

import com.campus.trade.enums.Role;

public record LoginResponse(
        String token,
        Role role,
        Long userId,
        String username,
        String nickname
) {
}
