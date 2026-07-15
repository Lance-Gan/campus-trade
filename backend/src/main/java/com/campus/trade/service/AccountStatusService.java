package com.campus.trade.service;

import com.campus.trade.enums.Role;
import com.campus.trade.enums.Status;
import com.campus.trade.repository.SysAdminRepository;
import com.campus.trade.repository.SysUserRepository;
import com.campus.trade.security.CurrentUser;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class AccountStatusService {

    private final SysUserRepository sysUserRepository;
    private final SysAdminRepository sysAdminRepository;

    public boolean isActive(CurrentUser currentUser) {
        return isActive(currentUser.id(), currentUser.role());
    }

    public boolean isActive(Long id, Role role) {
        if (role == Role.USER) {
            return sysUserRepository.findById(id)
                    .map(user -> user.getStatus() == Status.ACTIVE)
                    .orElse(false);
        }

        if (role == Role.ADMIN) {
            return sysAdminRepository.findById(id)
                    .map(admin -> admin.getStatus() == Status.ACTIVE)
                    .orElse(false);
        }

        return false;
    }

    public String getDisabledMessage(Role role) {
        if (role == Role.ADMIN) {
            return "Admin account is disabled.";
        }

        return "Account is disabled.";
    }
}
