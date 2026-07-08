package com.campus.trade.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record UserRegisterRequest(

        @NotBlank(message = "Username cannot be blank")
        @Size(min = 3, max = 30, message = "Username length must be between 3 and 30 characters")
        String username,

        @NotBlank(message = "Password cannot be blank")
        @Size(min = 6, max = 50, message = "Password length must be between 6 and 50 characters")
        String password,

        @Size(max = 50, message = "Nickname cannot exceed 50 characters")
        String nickname
) {
}
