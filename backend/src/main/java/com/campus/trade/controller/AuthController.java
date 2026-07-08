package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.LoginRequest;
import com.campus.trade.dto.LoginResponse;
import com.campus.trade.dto.MeResponse;
import com.campus.trade.dto.UserRegisterRequest;
import com.campus.trade.service.AuthService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService authService;

    @PostMapping("/user/register")
    public Result<LoginResponse> registerUser(@Valid @RequestBody UserRegisterRequest request) {
        return Result.success(authService.registerUser(request));
    }

    @PostMapping("/user/login")
    public Result<LoginResponse> loginUser(@Valid @RequestBody LoginRequest request) {
        return Result.success(authService.loginUser(request));
    }

    @PostMapping("/admin/login")
    public Result<LoginResponse> loginAdmin(@Valid @RequestBody LoginRequest request) {
        return Result.success(authService.loginAdmin(request));
    }

    @GetMapping("/me")
    public Result<MeResponse> me() {
        return Result.success(authService.getCurrentUser());
    }
}