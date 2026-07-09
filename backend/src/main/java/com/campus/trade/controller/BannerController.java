package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.BannerResponse;
import com.campus.trade.service.BannerService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/banners")
public class BannerController {

    private final BannerService bannerService;

    @GetMapping
    public Result<List<BannerResponse>> list() {
        return Result.success(bannerService.listActiveBanners());
    }
}