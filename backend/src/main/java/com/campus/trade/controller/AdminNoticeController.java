package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.NoticeRequest;
import com.campus.trade.dto.NoticeResponse;
import com.campus.trade.service.NoticeService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/admin/notices")
public class AdminNoticeController {

    private final NoticeService noticeService;

    @GetMapping
    public Result<List<NoticeResponse>> list() {
        return Result.success(noticeService.listAllNoticesForAdmin());
    }

    @GetMapping("/{id}")
    public Result<NoticeResponse> get(@PathVariable Long id) {
        return Result.success(noticeService.getNoticeForAdmin(id));
    }

    @PostMapping
    public Result<NoticeResponse> create(@Valid @RequestBody NoticeRequest request) {
        return Result.success(noticeService.createNotice(request));
    }

    @PutMapping("/{id}")
    public Result<NoticeResponse> update(
            @PathVariable Long id,
            @Valid @RequestBody NoticeRequest request
    ) {
        return Result.success(noticeService.updateNotice(id, request));
    }

    @DeleteMapping("/{id}")
    public Result<Void> disable(@PathVariable Long id) {
        noticeService.disableNotice(id);
        return Result.success();
    }
}
