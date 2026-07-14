package com.campus.trade.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record AvatarUpdateRequest(

        @NotBlank(message = "Avatar URL is required.")
        @Size(max = 500, message = "Avatar URL must not exceed 500 characters.")
        String avatar
) {
}