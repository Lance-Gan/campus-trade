package com.campus.trade.dto;

import com.campus.trade.enums.ChatMessageType;
import jakarta.validation.constraints.NotNull;

public record ChatMessageRequest(

        @NotNull(message = "Receiver is required.")
        Long receiverId,

        Long goodsId,

        String content,

        @NotNull(message = "Message type is required.")
        ChatMessageType messageType,

        String imageUrl
) {
}