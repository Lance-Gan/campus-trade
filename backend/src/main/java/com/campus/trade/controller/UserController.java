package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.UserProfileResponse;
import com.campus.trade.dto.UserProfileUpdateRequest;
import com.campus.trade.service.UserService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/users")
public class UserController {

    private final UserService userService;

    @GetMapping("/me")
    public Result<UserProfileResponse> me() {
        return Result.success(userService.getMyProfile());
    }

    @PutMapping("/me")
    public Result<UserProfileResponse> updateMe(
            @Valid @RequestBody UserProfileUpdateRequest request
    ) {
        return Result.success(userService.updateMyProfile(request));
    }
}
