package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.GoodsResponse;
import com.campus.trade.service.GoodsService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;
import com.campus.trade.dto.GoodsRequest;
import jakarta.validation.Valid;

import java.util.List;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/goods")
public class GoodsController {

    private final GoodsService goodsService;

    @GetMapping
    public Result<List<GoodsResponse>> list(
            @RequestParam(required = false) String keyword,
            @RequestParam(required = false) Long categoryId
    ) {
        return Result.success(goodsService.listPublicGoods(keyword, categoryId));
    }

    @GetMapping("/{id}")
    public Result<GoodsResponse> get(@PathVariable Long id) {
        return Result.success(goodsService.getPublicGoodsDetail(id));
    }

    @GetMapping("/latest")
    public Result<List<GoodsResponse>> latest() {
        return Result.success(goodsService.listLatestGoods());
    }

    @PostMapping
    public Result<GoodsResponse> create(@Valid @RequestBody GoodsRequest request) {
        return Result.success(goodsService.createGoods(request));
    }
}