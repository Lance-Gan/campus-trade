package com.campus.trade.dto;

import java.time.LocalDateTime;

public record CollectResponse(
        Long id,
        Long userId,
        String username,
        Long goodsId,
        String goodsTitle,
        String goodsImage,
        Long categoryId,
        String categoryName,
        String goodsStatus,
        LocalDateTime createdAt
) {
}