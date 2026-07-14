package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.AdminAccountRequest;
import com.campus.trade.dto.AdminAccountResponse;
import com.campus.trade.enums.Status;
import com.campus.trade.service.AdminAccountService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/admin/accounts")
@RequiredArgsConstructor
public class AdminAccountController {

    private final AdminAccountService adminAccountService;

    @GetMapping
    public Result<List<AdminAccountResponse>> list() {
        return Result.success(adminAccountService.listAdmins());
    }

    @PostMapping
    public Result<AdminAccountResponse> create(
            @Valid @RequestBody AdminAccountRequest request
    ) {
        return Result.success(adminAccountService.createAdmin(request));
    }

    @PutMapping("/{id}/status")
    public Result<AdminAccountResponse> updateStatus(
            @PathVariable Long id,
            @RequestParam Status status
    ) {
        return Result.success(adminAccountService.updateAdminStatus(id, status));
    }
}
