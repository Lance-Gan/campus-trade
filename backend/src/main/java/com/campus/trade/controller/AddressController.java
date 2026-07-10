package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.AddressRequest;
import com.campus.trade.dto.AddressResponse;
import com.campus.trade.service.AddressService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/addresses")
public class AddressController {

    private final AddressService addressService;

    @GetMapping("/my")
    public Result<List<AddressResponse>> myAddresses() {
        return Result.success(addressService.listMyAddresses());
    }

    @PostMapping
    public Result<AddressResponse> create(@Valid @RequestBody AddressRequest request) {
        return Result.success(addressService.createAddress(request));
    }

    @PutMapping("/{id}")
    public Result<AddressResponse> update(
            @PathVariable Long id,
            @Valid @RequestBody AddressRequest request
    ) {
        return Result.success(addressService.updateAddress(id, request));
    }

    @DeleteMapping("/{id}")
    public Result<Void> delete(@PathVariable Long id) {
        addressService.deleteAddress(id);
        return Result.success();
    }

    @PutMapping("/{id}/default")
    public Result<AddressResponse> setDefault(@PathVariable Long id) {
        return Result.success(addressService.setDefaultAddress(id));
    }
}