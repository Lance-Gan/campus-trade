package com.campus.trade.security;

import com.campus.trade.enums.Role;

public record CurrentUser(
        Long id,
        String username,
        Role role
) {
}