package com.campus.trade.dto;

import com.campus.trade.enums.GoodsStatus;
import jakarta.validation.constraints.NotNull;

public record GoodsStatusRequest(

        @NotNull(message = "Goods status is required.")
        GoodsStatus status
) {
}
