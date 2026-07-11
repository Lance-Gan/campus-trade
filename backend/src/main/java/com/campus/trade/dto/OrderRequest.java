package com.campus.trade.dto;

import jakarta.validation.constraints.NotNull;

public record OrderRequest(

        @NotNull(message = "Goods is required.")
        Long goodsId,

        @NotNull(message = "Address is required.")
        Long addressId
) {
}