package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.OrderRequest;
import com.campus.trade.dto.OrderResponse;
import com.campus.trade.service.OrderService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/orders")
public class OrderController {

    private final OrderService orderService;

    @PostMapping
    public Result<OrderResponse> create(@Valid @RequestBody OrderRequest request) {
        return Result.success(orderService.createOrder(request));
    }

    @GetMapping("/buy")
    public Result<List<OrderResponse>> buyOrders() {
        return Result.success(orderService.listMyBuyOrders());
    }

    @GetMapping("/sell")
    public Result<List<OrderResponse>> sellOrders() {
        return Result.success(orderService.listMySellOrders());
    }

    @GetMapping("/{id}")
    public Result<OrderResponse> get(@PathVariable Long id) {
        return Result.success(orderService.getOrderDetail(id));
    }

    @PutMapping("/{id}/seller-confirm")
    public Result<OrderResponse> sellerConfirm(@PathVariable Long id) {
        return Result.success(orderService.confirmOrderBySeller(id));
    }

    @PutMapping("/{id}/seller-deliver")
    public Result<OrderResponse> sellerDeliver(@PathVariable Long id) {
        return Result.success(orderService.confirmDeliveryBySeller(id));
    }

    @PutMapping("/{id}/buyer-receive")
    public Result<OrderResponse> buyerReceive(@PathVariable Long id) {
        return Result.success(orderService.confirmReceiptByBuyer(id));
    }

    @PutMapping("/{id}/cancel")
    public Result<OrderResponse> cancel(@PathVariable Long id) {
        return Result.success(orderService.cancelOrder(id));
    }

    @DeleteMapping("/{id}")
    public Result<Void> deleteRecord(@PathVariable Long id) {
        orderService.hideOrderRecord(id);
        return Result.success();
    }
}