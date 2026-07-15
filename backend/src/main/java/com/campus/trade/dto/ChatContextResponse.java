package com.campus.trade.dto;

import com.campus.trade.enums.GoodsStatus;

public record ChatContextResponse(
        Long targetUserId,
        String targetUsername,
        String targetAvatar,
        Boolean targetOnline,
        Long goodsId,
        String goodsTitle,
        GoodsStatus goodsStatus,
        Boolean goodsVisible
) {
}
