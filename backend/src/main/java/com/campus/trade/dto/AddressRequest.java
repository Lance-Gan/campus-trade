package com.campus.trade.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record AddressRequest(

        @NotBlank(message = "Full name is required.")
        @Size(max = 120, message = "Full name must not exceed 120 characters.")
        String fullName,

        @NotBlank(message = "Phone is required.")
        @Size(max = 30, message = "Phone must not exceed 30 characters.")
        String phone,

        @NotBlank(message = "Address line 1 is required.")
        @Size(max = 255, message = "Address line 1 must not exceed 255 characters.")
        String addressLine1,

        @Size(max = 255, message = "Address line 2 must not exceed 255 characters.")
        String addressLine2,

        @NotBlank(message = "Suburb is required.")
        @Size(max = 120, message = "Suburb must not exceed 120 characters.")
        String suburb,

        @NotBlank(message = "State is required.")
        @Size(max = 50, message = "State must not exceed 50 characters.")
        String state,

        @NotBlank(message = "Postcode is required.")
        @Size(max = 20, message = "Postcode must not exceed 20 characters.")
        String postcode,

        @NotBlank(message = "Country is required.")
        @Size(max = 80, message = "Country must not exceed 80 characters.")
        String country,

        Boolean defaultFlag
) {
}