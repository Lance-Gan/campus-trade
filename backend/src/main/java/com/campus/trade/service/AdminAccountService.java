package com.campus.trade.service;

import com.campus.trade.dto.AdminAccountRequest;
import com.campus.trade.dto.AdminAccountResponse;
import com.campus.trade.entity.SysAdmin;
import com.campus.trade.enums.Role;
import com.campus.trade.enums.Status;
import com.campus.trade.repository.SysAdminRepository;
import com.campus.trade.security.CurrentUser;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
@RequiredArgsConstructor
public class AdminAccountService {

    private final SysAdminRepository sysAdminRepository;
    private final PasswordEncoder passwordEncoder;

    public List<AdminAccountResponse> listAdmins() {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.ADMIN) {
            throw new IllegalArgumentException("Only admins can view admin accounts.");
        }

        return sysAdminRepository.findAllByOrderByUpdatedAtDescIdDesc()
                .stream()
                .map(this::toResponse)
                .toList();
    }

    @Transactional
    public AdminAccountResponse createAdmin(AdminAccountRequest request) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.ADMIN) {
            throw new IllegalArgumentException("Only admins can create admin accounts.");
        }

        String username = request.username().trim();

        if (sysAdminRepository.existsByUsername(username)) {
            throw new IllegalArgumentException("Admin username already exists.");
        }

        SysAdmin admin = new SysAdmin();
        admin.setUsername(username);
        admin.setPassword(passwordEncoder.encode(request.password()));
        admin.setNickname(normalize(request.nickname()));
        admin.setAvatar("");
        admin.setStatus(Status.ACTIVE);

        SysAdmin savedAdmin = sysAdminRepository.save(admin);
        return toResponse(savedAdmin);
    }

    @Transactional
    public AdminAccountResponse updateAdminStatus(Long id, Status status) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.ADMIN) {
            throw new IllegalArgumentException("Only admins can update admin accounts.");
        }

        SysAdmin admin = findAdminOrThrow(id);

        if (admin.getId().equals(currentUser.id()) && status == Status.DISABLED) {
            throw new IllegalArgumentException("You cannot disable your own admin account.");
        }

        if (admin.getStatus() == Status.ACTIVE && status == Status.DISABLED) {
            long activeAdminCount = sysAdminRepository.countByStatus(Status.ACTIVE);

            if (activeAdminCount <= 1) {
                throw new IllegalStateException("At least one active admin account is required.");
            }
        }

        admin.setStatus(status);

        SysAdmin savedAdmin = sysAdminRepository.save(admin);
        return toResponse(savedAdmin);
    }

    private SysAdmin findAdminOrThrow(Long id) {
        return sysAdminRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Admin account not found."));
    }

    private String normalize(String value) {
        if (value == null) {
            return "";
        }

        return value.trim();
    }

    private AdminAccountResponse toResponse(SysAdmin admin) {
        return new AdminAccountResponse(
                admin.getId(),
                admin.getUsername(),
                admin.getNickname(),
                admin.getAvatar(),
                admin.getStatus(),
                admin.getCreatedAt(),
                admin.getUpdatedAt()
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
}
