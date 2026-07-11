package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.OrderResponse;
import com.campus.trade.service.OrderService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/admin/orders")
public class AdminOrderController {

    private final OrderService orderService;

    @GetMapping
    public Result<List<OrderResponse>> list() {
        return Result.success(orderService.listAllOrdersForAdmin());
    }

    @GetMapping("/{id}")
    public Result<OrderResponse> get(@PathVariable Long id) {
        return Result.success(orderService.getOrderDetailForAdmin(id));
    }
}
