package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.GoodsRequest;
import com.campus.trade.dto.GoodsResponse;
import com.campus.trade.service.GoodsService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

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

    @GetMapping("/latest")
    public Result<List<GoodsResponse>> latest() {
        return Result.success(goodsService.listLatestGoods());
    }

    @GetMapping("/my")
    public Result<List<GoodsResponse>> myGoods() {
        return Result.success(goodsService.listMyGoods());
    }

    @GetMapping("/my/{id}")
    public Result<GoodsResponse> getMyGoodsDetail(@PathVariable Long id) {
        return Result.success(goodsService.getMyGoodsDetail(id));
    }

    @GetMapping("/{id}")
    public Result<GoodsResponse> get(@PathVariable Long id) {
        return Result.success(goodsService.getPublicGoodsDetail(id));
    }

    @PostMapping
    public Result<GoodsResponse> create(@Valid @RequestBody GoodsRequest request) {
        return Result.success(goodsService.createGoods(request));
    }

    @PutMapping("/{id}")
    public Result<GoodsResponse> update(
            @PathVariable Long id,
            @Valid @RequestBody GoodsRequest request
    ) {
        return Result.success(goodsService.updateMyGoods(id, request));
    }

    @PutMapping("/{id}/off-shelf")
    public Result<Void> offShelf(@PathVariable Long id) {
        goodsService.offShelfMyGoods(id);
        return Result.success();
    }

    @PutMapping("/{id}/relist")
    public Result<GoodsResponse> relist(@PathVariable Long id) {
        return Result.success(goodsService.relistMyGoods(id));
    }

    @DeleteMapping("/{id}")
    public Result<Void> delete(@PathVariable Long id) {
        goodsService.deleteMyGoods(id);
        return Result.success();
    }
}