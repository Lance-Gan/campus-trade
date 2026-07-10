package com.campus.trade.dto;

import com.campus.trade.enums.GoodsStatus;

import java.math.BigDecimal;
import java.time.LocalDateTime;

public record GoodsResponse(
        Long id,
        Long sellerId,
        String sellerName,
        Long categoryId,
        String categoryName,
        String title,
        String description,
        BigDecimal price,
        String mainImage,
        GoodsStatus status,
        Integer viewCount,
        Long collectCount,
        Boolean sellerHidden,
        LocalDateTime createdAt,
        LocalDateTime updatedAt
) {
}
