package com.campus.trade.service;

import com.campus.trade.dto.UserProfileResponse;
import com.campus.trade.dto.UserProfileUpdateRequest;
import com.campus.trade.entity.SysUser;
import com.campus.trade.enums.Role;
import com.campus.trade.repository.SysUserRepository;
import com.campus.trade.security.CurrentUser;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.campus.trade.dto.AvatarUpdateRequest;
import com.campus.trade.dto.ChangePasswordRequest;
import org.springframework.security.crypto.password.PasswordEncoder;
import com.campus.trade.dto.AdminUserResponse;
import com.campus.trade.enums.Status;

import java.util.List;

@Service
@RequiredArgsConstructor
public class UserService {

    private final SysUserRepository sysUserRepository;
    private final PasswordEncoder passwordEncoder;
    private final GoodsService goodsService;

    public UserProfileResponse getMyProfile() {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can view their profile.");
        }

        SysUser user = findUserOrThrow(currentUser.id());
        return toProfileResponse(user);
    }

    @Transactional
    public UserProfileResponse updateMyProfile(UserProfileUpdateRequest request) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can update their profile.");
        }

        SysUser user = findUserOrThrow(currentUser.id());

        user.setNickname(normalize(request.nickname()));
        user.setPhone(normalize(request.phone()));
        user.setEmail(normalize(request.email()));

        SysUser savedUser = sysUserRepository.save(user);
        return toProfileResponse(savedUser);
    }

    @Transactional
    public UserProfileResponse updateMyAvatar(AvatarUpdateRequest request) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can update their avatar.");
        }

        SysUser user = findUserOrThrow(currentUser.id());
        user.setAvatar(request.avatar().trim());

        SysUser savedUser = sysUserRepository.save(user);
        return toProfileResponse(savedUser);
    }

    @Transactional
    public void changeMyPassword(ChangePasswordRequest request) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can change their password.");
        }

        SysUser user = findUserOrThrow(currentUser.id());

        if (!passwordEncoder.matches(request.currentPassword(), user.getPassword())) {
            throw new IllegalArgumentException("Current password is incorrect.");
        }

        if (passwordEncoder.matches(request.newPassword(), user.getPassword())) {
            throw new IllegalArgumentException("New password must be different from the current password.");
        }

        user.setPassword(passwordEncoder.encode(request.newPassword()));
        sysUserRepository.save(user);
    }

    @Transactional
    public AdminUserResponse updateUserStatusForAdmin(Long id, Status status) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.ADMIN) {
            throw new IllegalArgumentException("Only admins can update users.");
        }

        SysUser user = findUserOrThrow(id);
        Status oldStatus = user.getStatus();

        user.setStatus(status);

        if (oldStatus != Status.DISABLED && status == Status.DISABLED) {
            goodsService.removeActiveGoodsForDisabledUser(user.getId());
        }

        SysUser savedUser = sysUserRepository.save(user);
        return toAdminUserResponse(savedUser);
    }

    public List<AdminUserResponse> listUsersForAdmin() {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.ADMIN) {
            throw new IllegalArgumentException("Only admins can view users.");
        }

        return sysUserRepository.findAllByOrderByUpdatedAtDescIdDesc()
                .stream()
                .map(this::toAdminUserResponse)
                .toList();
    }

    private SysUser findUserOrThrow(Long id) {
        return sysUserRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("User not found."));
    }

    private String normalize(String value) {
        if (value == null) {
            return "";
        }

        return value.trim();
    }

    private UserProfileResponse toProfileResponse(SysUser user) {
        return new UserProfileResponse(
                user.getId(),
                user.getUsername(),
                user.getNickname(),
                user.getAvatar(),
                user.getPhone(),
                user.getEmail(),
                user.getStatus(),
                user.getCreatedAt(),
                user.getUpdatedAt()
        );
    }

    private CurrentUser getCurrentUser() {
        Object principal = SecurityContextHolder
                .getContext()
                .getAuthentication()
                .getPrincipal();

        if (principal instanceof CurrentUser currentUser) {
            return currentUser;
        }

        throw new IllegalArgumentException("Login required.");
    }

    private AdminUserResponse toAdminUserResponse(SysUser user) {
        return new AdminUserResponse(
                user.getId(),
                user.getUsername(),
                user.getNickname(),
                user.getAvatar(),
                user.getPhone(),
                user.getEmail(),
                user.getStatus(),
                user.getCreatedAt(),
                user.getUpdatedAt()
        );
    }
}
