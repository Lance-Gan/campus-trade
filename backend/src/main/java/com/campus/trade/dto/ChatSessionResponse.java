package com.campus.trade.dto;

import com.campus.trade.enums.ChatMessageType;
import com.campus.trade.enums.GoodsStatus;

import java.time.LocalDateTime;

public record ChatSessionResponse(
        Long targetUserId,
        String targetUsername,
        String targetAvatar,
        Boolean targetOnline,
        Long goodsId,
        String goodsTitle,
        GoodsStatus goodsStatus,
        Boolean goodsVisible,
        String lastMessage,
        ChatMessageType lastMessageType,
        Long unreadCount,
        LocalDateTime lastMessageAt
) {
}
