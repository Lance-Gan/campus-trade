package com.campus.trade.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.Size;

public record UserProfileUpdateRequest(

        @Size(max = 50, message = "Nickname must not exceed 50 characters.")
        String nickname,

        @Size(max = 30, message = "Phone must not exceed 30 characters.")
        String phone,

        @Email(message = "Email format is invalid.")
        @Size(max = 100, message = "Email must not exceed 100 characters.")
        String email
) {
}
