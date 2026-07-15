package com.campus.trade.service;

import com.campus.trade.dto.LoginRequest;
import com.campus.trade.dto.LoginResponse;
import com.campus.trade.dto.MeResponse;
import com.campus.trade.dto.UserRegisterRequest;
import com.campus.trade.entity.SysAdmin;
import com.campus.trade.entity.SysUser;
import com.campus.trade.enums.Role;
import com.campus.trade.enums.Status;
import com.campus.trade.repository.SysAdminRepository;
import com.campus.trade.repository.SysUserRepository;
import com.campus.trade.security.CurrentUser;
import com.campus.trade.util.JwtUtil;
import lombok.RequiredArgsConstructor;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.security.authentication.DisabledException;

@Service
@RequiredArgsConstructor
public class AuthService {

    private final SysUserRepository sysUserRepository;
    private final SysAdminRepository sysAdminRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtUtil jwtUtil;

    public LoginResponse registerUser(UserRegisterRequest request) {
        if (sysUserRepository.existsByUsername(request.username())) {
            throw new IllegalArgumentException("Username already exists");
        }

        if (sysAdminRepository.existsByUsername(request.username())) {
            throw new IllegalArgumentException("This username is already used by an admin account");
        }

        SysUser user = new SysUser();
        user.setUsername(request.username());
        user.setPassword(passwordEncoder.encode(request.password()));
        user.setNickname(
                request.nickname() == null || request.nickname().isBlank()
                        ? request.username()
                        : request.nickname()
        );
        user.setStatus(Status.ACTIVE);

        SysUser savedUser = sysUserRepository.save(user);

        String token = jwtUtil.generateToken(
                savedUser.getId(),
                savedUser.getUsername(),
                Role.USER
        );

        return new LoginResponse(
                token,
                Role.USER,
                savedUser.getId(),
                savedUser.getUsername(),
                savedUser.getNickname()
        );
    }

    public LoginResponse loginUser(LoginRequest request) {
        SysUser user = sysUserRepository.findByUsername(request.username())
                .orElseThrow(() -> new BadCredentialsException("Invalid username or password"));


        if (!passwordEncoder.matches(request.password(), user.getPassword())) {
            throw new BadCredentialsException("Invalid username or password");
        }

        if (user.getStatus() != Status.ACTIVE) {
            throw new BadCredentialsException("Account is disabled.");
        }

        String token = jwtUtil.generateToken(
                user.getId(),
                user.getUsername(),
                Role.USER
        );

        return new LoginResponse(
                token,
                Role.USER,
                user.getId(),
                user.getUsername(),
                user.getNickname()
        );
    }

    public LoginResponse loginAdmin(LoginRequest request) {
        SysAdmin admin = sysAdminRepository.findByUsername(request.username())
                .orElseThrow(() -> new BadCredentialsException("Invalid admin username or password"));

        if (!passwordEncoder.matches(request.password(), admin.getPassword())) {
            throw new BadCredentialsException("Invalid admin username or password");
        }

        if (admin.getStatus() != Status.ACTIVE) {
            throw new BadCredentialsException("Admin account is disabled.");
        }

        String token = jwtUtil.generateToken(
                admin.getId(),
                admin.getUsername(),
                Role.ADMIN
        );

        return new LoginResponse(
                token,
                Role.ADMIN,
                admin.getId(),
                admin.getUsername(),
                admin.getNickname()
        );
    }

    public MeResponse getCurrentUser() {
        Object principal = SecurityContextHolder
                .getContext()
                .getAuthentication()
                .getPrincipal();

        if (!(principal instanceof CurrentUser currentUser)) {
            throw new IllegalStateException("Current user is not logged in");
        }

        if (currentUser.role() == Role.USER) {
            SysUser user = sysUserRepository.findById(currentUser.id())
                    .orElseThrow(() -> new IllegalStateException("User does not exist"));

            return new MeResponse(
                    user.getId(),
                    user.getUsername(),
                    user.getNickname(),
                    Role.USER
            );
        }

        SysAdmin admin = sysAdminRepository.findById(currentUser.id())
                .orElseThrow(() -> new IllegalStateException("Admin does not exist"));

        return new MeResponse(
                admin.getId(),
                admin.getUsername(),
                admin.getNickname(),
                Role.ADMIN
        );
    }
}
