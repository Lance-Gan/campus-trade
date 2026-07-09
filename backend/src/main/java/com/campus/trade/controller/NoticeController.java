package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.NoticeResponse;
import com.campus.trade.service.NoticeService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/notices")
public class NoticeController {

    private final NoticeService noticeService;

    @GetMapping
    public Result<List<NoticeResponse>> list() {
        return Result.success(noticeService.listActiveNotices());
    }

    @GetMapping("/{id}")
    public Result<NoticeResponse> get(@PathVariable Long id) {
        return Result.success(noticeService.getActiveNotice(id));
    }
}
