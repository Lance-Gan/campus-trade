package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.DashboardSummaryResponse;
import com.campus.trade.service.DashboardService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;
import com.campus.trade.dto.CountItemResponse;
import com.campus.trade.dto.DashboardActivityResponse;

import java.util.List;

@RestController
@RequestMapping("/api/admin/dashboard")
@RequiredArgsConstructor
public class AdminDashboardController {

    private final DashboardService dashboardService;

    @GetMapping("/summary")
    public Result<DashboardSummaryResponse> summary() {
        return Result.success(dashboardService.getSummary());
    }

    @GetMapping("/goods-status")
    public Result<List<CountItemResponse>> goodsStatus() {
        return Result.success(dashboardService.getGoodsStatusStats());
    }

    @GetMapping("/order-status")
    public Result<List<CountItemResponse>> orderStatus() {
        return Result.success(dashboardService.getOrderStatusStats());
    }

    @GetMapping("/category-goods")
    public Result<List<CountItemResponse>> categoryGoods() {
        return Result.success(dashboardService.getCategoryGoodsStats());
    }

    @GetMapping("/recent-activities")
    public Result<List<DashboardActivityResponse>> recentActivities() {
        return Result.success(dashboardService.getRecentActivities());
    }
}
