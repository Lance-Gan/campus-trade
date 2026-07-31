package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.LoginRequest;
import com.campus.trade.dto.LoginResponse;
import com.campus.trade.dto.MeResponse;
import com.campus.trade.dto.UserRegisterRequest;
import com.campus.trade.service.AuthService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Duration;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService authService;

    @Value("${app.cookie.secure:false}")
    private boolean cookieSecure;

    @Value("${app.cookie.same-site:Lax}")
    private String cookieSameSite;

    @PostMapping("/user/register")
    public ResponseEntity<Result<LoginResponse>> registerUser(
            @Valid @RequestBody UserRegisterRequest request
    ) {
        LoginResponse response =
                authService.registerUser(request);

        return ResponseEntity
                .ok()
                .header(
                        HttpHeaders.SET_COOKIE,
                        createAuthCookie(
                                response.token()
                        ).toString()
                )
                .body(
                        Result.success(response)
                );
    }

    @PostMapping("/user/login")
    public ResponseEntity<Result<LoginResponse>> loginUser(
            @Valid @RequestBody LoginRequest request
    ) {
        LoginResponse response =
                authService.loginUser(request);

        return ResponseEntity
                .ok()
                .header(
                        HttpHeaders.SET_COOKIE,
                        createAuthCookie(
                                response.token()
                        ).toString()
                )
                .body(
                        Result.success(response)
                );
    }

    @PostMapping("/admin/login")
    public ResponseEntity<Result<LoginResponse>> loginAdmin(
            @Valid @RequestBody LoginRequest request
    ) {
        LoginResponse response =
                authService.loginAdmin(request);

        return ResponseEntity
                .ok()
                .header(
                        HttpHeaders.SET_COOKIE,
                        createAuthCookie(
                                response.token()
                        ).toString()
                )
                .body(
                        Result.success(response)
                );
    }

    @GetMapping("/me")
    public Result<MeResponse> me() {
        return Result.success(
                authService.getCurrentUser()
        );
    }

    @PostMapping("/logout")
    public ResponseEntity<Result<Void>> logout() {
        return ResponseEntity
                .ok()
                .header(
                        HttpHeaders.SET_COOKIE,
                        clearAuthCookie().toString()
                )
                .body(
                        Result.success()
                );
    }

    private ResponseCookie createAuthCookie(
            String token
    ) {
        return ResponseCookie
                .from(
                        "access_token",
                        token
                )
                .httpOnly(true)
                .secure(cookieSecure)
                .sameSite(cookieSameSite)
                .path("/")
                .maxAge(
                        Duration.ofDays(7)
                )
                .build();
    }

    private ResponseCookie clearAuthCookie() {
        return ResponseCookie
                .from(
                        "access_token",
                        ""
                )
                .httpOnly(true)
                .secure(cookieSecure)
                .sameSite(cookieSameSite)
                .path("/")
                .maxAge(
                        Duration.ZERO
                )
                .build();
    }
}