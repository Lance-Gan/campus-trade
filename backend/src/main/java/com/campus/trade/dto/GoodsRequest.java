package com.campus.trade.dto;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;

public record GoodsRequest(

        @NotNull(message = "Category is required.")
        Long categoryId,

        @NotBlank(message = "Title is required.")
        @Size(max = 120, message = "Title must not exceed 120 characters.")
        String title,

        String description,

        @NotNull(message = "Price is required.")
        @DecimalMin(value = "0.01", message = "Price must be greater than 0.")
        BigDecimal price,

        @Size(max = 500, message = "Main image URL must not exceed 500 characters.")
        String mainImage
) {
}