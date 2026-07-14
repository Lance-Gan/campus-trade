package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.UserProfileResponse;
import com.campus.trade.dto.UserProfileUpdateRequest;
import com.campus.trade.service.UserService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;
import com.campus.trade.dto.AvatarUpdateRequest;
import com.campus.trade.dto.ChangePasswordRequest;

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

    @PutMapping("/me/avatar")
    public Result<UserProfileResponse> updateAvatar(
            @Valid @RequestBody AvatarUpdateRequest request
    ) {
        return Result.success(userService.updateMyAvatar(request));
    }

    @PutMapping("/me/password")
    public Result<Void> changePassword(
            @Valid @RequestBody ChangePasswordRequest request
    ) {
        userService.changeMyPassword(request);
        return Result.success();
    }
}
