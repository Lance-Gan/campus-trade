package com.campus.trade.dto;

import com.campus.trade.enums.Status;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record NoticeRequest(

        @NotBlank(message = "Notice title is required.")
        @Size(max = 120, message = "Notice title must not exceed 120 characters.")
        String title,

        String content,

        @NotNull(message = "Status is required.")
        Status status
) {
}
