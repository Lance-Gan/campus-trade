package com.campus.trade.dto;

import java.time.LocalDateTime;

public record AddressResponse(
        Long id,
        Long userId,
        String username,
        String fullName,
        String phone,
        String addressLine1,
        String addressLine2,
        String suburb,
        String state,
        String postcode,
        String country,
        Boolean defaultFlag,
        LocalDateTime createdAt,
        LocalDateTime updatedAt
) {
}