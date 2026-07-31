package com.campus.trade.service;

import com.campus.trade.entity.SysAdmin;
import com.campus.trade.entity.SysUser;
import com.campus.trade.enums.Role;
import com.campus.trade.enums.Status;
import com.campus.trade.repository.SysAdminRepository;
import com.campus.trade.repository.SysUserRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class AccountStatusServiceTest {

    @Mock
    private SysUserRepository sysUserRepository;

    @Mock
    private SysAdminRepository sysAdminRepository;

    private AccountStatusService accountStatusService;

    @BeforeEach
    void setUp() {
        accountStatusService = new AccountStatusService(
                sysUserRepository,
                sysAdminRepository
        );
    }

    @Test
    void shouldReturnTrueForActiveUser() {
        SysUser user = new SysUser();
        user.setStatus(Status.ACTIVE);

        when(sysUserRepository.findById(1L))
                .thenReturn(Optional.of(user));

        boolean active = accountStatusService.isActive(
                1L,
                Role.USER
        );

        assertTrue(active);
    }

    @Test
    void shouldReturnFalseForDisabledUser() {
        SysUser user = new SysUser();
        user.setStatus(Status.DISABLED);

        when(sysUserRepository.findById(2L))
                .thenReturn(Optional.of(user));

        boolean active = accountStatusService.isActive(
                2L,
                Role.USER
        );

        assertFalse(active);
    }

    @Test
    void shouldReturnTrueForActiveAdmin() {
        SysAdmin admin = new SysAdmin();
        admin.setStatus(Status.ACTIVE);

        when(sysAdminRepository.findById(10L))
                .thenReturn(Optional.of(admin));

        boolean active = accountStatusService.isActive(
                10L,
                Role.ADMIN
        );

        assertTrue(active);
    }

    @Test
    void shouldReturnFalseWhenAccountDoesNotExist() {
        when(sysUserRepository.findById(999L))
                .thenReturn(Optional.empty());

        boolean active = accountStatusService.isActive(
                999L,
                Role.USER
        );

        assertFalse(active);
    }

    @Test
    void shouldReturnFalseForUnsupportedRoleValue() {
        boolean active = accountStatusService.isActive(
                1L,
                null
        );

        assertFalse(active);
    }
}