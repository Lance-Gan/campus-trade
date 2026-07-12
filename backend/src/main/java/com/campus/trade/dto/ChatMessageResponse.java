package com.campus.trade.dto;

import com.campus.trade.enums.ChatMessageType;
import com.campus.trade.enums.ChatReadStatus;

import java.time.LocalDateTime;

public record ChatMessageResponse(
        Long id,
        Long senderId,
        String senderName,
        Long receiverId,
        String receiverName,
        Long goodsId,
        String goodsTitle,
        ChatMessageType messageType,
        String content,
        String imageUrl,
        ChatReadStatus readStatus,
        Boolean mine,
        LocalDateTime createdAt
) {
}
