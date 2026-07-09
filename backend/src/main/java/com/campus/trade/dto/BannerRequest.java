package com.campus.trade.dto;

import com.campus.trade.enums.Status;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record BannerRequest(

        @Size(max = 120, message = "Banner title must not exceed 120 characters.")
        String title,

        @NotBlank(message = "Image URL is required.")
        @Size(max = 500, message = "Image URL must not exceed 500 characters.")
        String imageUrl,

        @Size(max = 500, message = "Link URL must not exceed 500 characters.")
        String linkUrl,

        @NotNull(message = "Sort order is required.")
        @Min(value = 0, message = "Sort order must be greater than or equal to 0.")
        Integer sortOrder,

        @NotNull(message = "Status is required.")
        Status status
) {
}