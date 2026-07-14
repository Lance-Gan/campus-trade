package com.campus.trade.dto;

public record FileUploadResponse(
        String url,
        String objectName,
        String contentType,
        Long size
) {
}