package com.campus.trade.dto;

import com.campus.trade.enums.ChatMessageType;

public record WebSocketChatRequest(
        Long receiverId,
        Long goodsId,
        String content,
        ChatMessageType messageType,
        String imageUrl
) {
}