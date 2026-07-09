package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.BannerRequest;
import com.campus.trade.dto.BannerResponse;
import com.campus.trade.service.BannerService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/admin/banners")
public class AdminBannerController {

    private final BannerService bannerService;

    @GetMapping
    public Result<List<BannerResponse>> list() {
        return Result.success(bannerService.listAllBannersForAdmin());
    }

    @GetMapping("/{id}")
    public Result<BannerResponse> get(@PathVariable Long id) {
        return Result.success(bannerService.getBannerForAdmin(id));
    }

    @PostMapping
    public Result<BannerResponse> create(@Valid @RequestBody BannerRequest request) {
        return Result.success(bannerService.createBanner(request));
    }

    @PutMapping("/{id}")
    public Result<BannerResponse> update(
            @PathVariable Long id,
            @Valid @RequestBody BannerRequest request
    ) {
        return Result.success(bannerService.updateBanner(id, request));
    }

    @DeleteMapping("/{id}")
    public Result<Void> disable(@PathVariable Long id) {
        bannerService.disableBanner(id);
        return Result.success();
    }
}
