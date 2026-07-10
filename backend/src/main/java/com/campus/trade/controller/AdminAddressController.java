package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.AddressResponse;
import com.campus.trade.service.AddressService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/admin/addresses")
public class AdminAddressController {

    private final AddressService addressService;

    @GetMapping
    public Result<List<AddressResponse>> list() {
        return Result.success(addressService.listAllAddressesForAdmin());
    }
}