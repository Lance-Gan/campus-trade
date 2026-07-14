package com.campus.trade.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record AdminAccountRequest(

        @NotBlank(message = "Username is required.")
        @Size(min = 3, max = 30, message = "Username must be between 3 and 30 characters.")
        String username,

        @NotBlank(message = "Password is required.")
        @Size(min = 6, max = 50, message = "Password must be between 6 and 50 characters.")
        String password,

        @Size(max = 50, message = "Nickname must not exceed 50 characters.")
        String nickname
) {
}
