package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.FileUploadResponse;
import com.campus.trade.service.FileUploadService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/file")
public class FileController {

    private final FileUploadService fileUploadService;

    @PostMapping(
            value = "/upload",
            consumes = MediaType.MULTIPART_FORM_DATA_VALUE
    )
    public Result<FileUploadResponse> upload(
            @RequestParam("file") MultipartFile file,
            @RequestParam(defaultValue = "common") String folder
    ) {
        return Result.success(fileUploadService.uploadImage(file, folder));
    }
}
