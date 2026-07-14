package com.campus.trade.dto;

public record WebSocketReadEvent(
        String type,
        Long readerId,
        Long senderId,
        Long goodsId
) {
}
