package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.AdminUserResponse;
import com.campus.trade.enums.Status;
import com.campus.trade.service.UserService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/admin/users")
@RequiredArgsConstructor
public class AdminUserController {

    private final UserService userService;

    @GetMapping
    public Result<List<AdminUserResponse>> list() {
        return Result.success(userService.listUsersForAdmin());
    }

    @PutMapping("/{id}/status")
    public Result<AdminUserResponse> updateStatus(
            @PathVariable Long id,
            @RequestParam Status status
    ) {
        return Result.success(userService.updateUserStatusForAdmin(id, status));
    }
}
