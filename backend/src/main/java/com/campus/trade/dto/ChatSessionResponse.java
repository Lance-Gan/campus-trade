package com.campus.trade.dto;

import com.campus.trade.enums.ChatMessageType;

import java.time.LocalDateTime;

public record ChatSessionResponse(
        Long targetUserId,
        String targetUsername,
        Long goodsId,
        String goodsTitle,
        String lastMessage,
        ChatMessageType lastMessageType,
        Long unreadCount,
        LocalDateTime lastMessageAt
) {
}
