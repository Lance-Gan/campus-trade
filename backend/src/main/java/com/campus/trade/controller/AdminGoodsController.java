package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.GoodsResponse;
import com.campus.trade.dto.GoodsStatusRequest;
import com.campus.trade.enums.GoodsStatus;
import com.campus.trade.service.GoodsService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/admin/goods")
public class AdminGoodsController {

    private final GoodsService goodsService;

    @GetMapping
    public Result<List<GoodsResponse>> list(
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) Long categoryId,
            @RequestParam(required = false) GoodsStatus status
    ) {
        return Result.success(goodsService.listGoodsForAdmin(keyword, categoryId, status));
    }

    @PutMapping("/{id}/status")
    public Result<GoodsResponse> updateStatus(
            @PathVariable Long id,
            @Valid @RequestBody GoodsStatusRequest request
    ) {
        return Result.success(goodsService.updateGoodsStatusForAdmin(id, request.status()));
    }

    @GetMapping("/{id}")
    public Result<GoodsResponse> get(@PathVariable Long id) {
        return Result.success(goodsService.getGoodsDetailForAdmin(id));
    }
}
