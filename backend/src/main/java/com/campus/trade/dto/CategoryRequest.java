package com.campus.trade.dto;

import com.campus.trade.enums.Status;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record CategoryRequest(

        @NotBlank(message = "Category name is required.")
        @Size(max = 50, message = "Category name must not exceed 50 characters.")
        String name,

        @NotNull(message = "Sort order is required.")
        @Min(value = 0, message = "Sort order must be greater than or equal to 0.")
        Integer sortOrder,

        @NotNull(message = "Status is required.")
        Status status
) {
}