package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.CollectResponse;
import com.campus.trade.service.CollectService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/collects")
public class CollectController {

    private final CollectService collectService;

    @PostMapping("/{goodsId}")
    public Result<Void> collect(@PathVariable Long goodsId) {
        collectService.collectGoods(goodsId);
        return Result.success();
    }

    @DeleteMapping("/{goodsId}")
    public Result<Void> cancel(@PathVariable Long goodsId) {
        collectService.cancelCollect(goodsId);
        return Result.success();
    }

    @GetMapping("/check/{goodsId}")
    public Result<Boolean> check(@PathVariable Long goodsId) {
        return Result.success(collectService.isCollected(goodsId));
    }

    @GetMapping("/my")
    public Result<List<CollectResponse>> myCollects() {
        return Result.success(collectService.listMyCollects());
    }
}