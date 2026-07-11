package com.campus.trade.dto;

import com.campus.trade.enums.OrderStatus;

import java.math.BigDecimal;
import java.time.LocalDateTime;

public record OrderResponse(
        Long id,
        String orderNo,
        Long goodsId,
        String goodsTitle,
        String goodsImage,
        Long buyerId,
        String buyerName,
        Long sellerId,
        String sellerName,
        Long addressId,
        BigDecimal amount,
        OrderStatus status,
        String receiverName,
        String receiverPhone,
        String receiverAddress,
        Boolean buyerHidden,
        Boolean sellerHidden,
        LocalDateTime createdAt,
        LocalDateTime updatedAt

) {
}
