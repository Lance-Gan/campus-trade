package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.CollectResponse;
import com.campus.trade.service.CollectService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/admin/collects")
public class AdminCollectController {

    private final CollectService collectService;

    @GetMapping
    public Result<List<CollectResponse>> list() {
        return Result.success(collectService.listAllCollectsForAdmin());
    }
}