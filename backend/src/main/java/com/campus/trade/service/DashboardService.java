package com.campus.trade.service;

import com.campus.trade.dto.DashboardSummaryResponse;
import com.campus.trade.enums.Role;
import com.campus.trade.repository.ChatMessageRepository;
import com.campus.trade.repository.CollectRepository;
import com.campus.trade.repository.GoodsOrderRepository;
import com.campus.trade.repository.GoodsRepository;
import com.campus.trade.repository.SysAdminRepository;
import com.campus.trade.repository.SysUserRepository;
import com.campus.trade.security.CurrentUser;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import com.campus.trade.dto.CountItemResponse;
import com.campus.trade.enums.GoodsStatus;

import java.util.Arrays;
import java.util.List;
import java.time.LocalDate;
import java.time.LocalDateTime;

@Service
@RequiredArgsConstructor
public class DashboardService {

    private final SysUserRepository sysUserRepository;
    private final SysAdminRepository sysAdminRepository;
    private final GoodsRepository goodsRepository;
    private final GoodsOrderRepository orderRepository;
    private final ChatMessageRepository chatMessageRepository;
    private final CollectRepository collectRepository;

    public DashboardSummaryResponse getSummary() {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.ADMIN) {
            throw new IllegalArgumentException("Only admins can view dashboard data.");
        }

        LocalDateTime todayStart = LocalDate.now().atStartOfDay();

        return new DashboardSummaryResponse(
                sysUserRepository.count(),
                sysAdminRepository.count(),
                goodsRepository.count(),
                orderRepository.count(),
                goodsRepository.countByCreatedAtGreaterThanEqual(todayStart),
                orderRepository.countByCreatedAtGreaterThanEqual(todayStart),
                chatMessageRepository.count(),
                collectRepository.count()
        );
    }

    public List<CountItemResponse> getGoodsStatusStats() {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.ADMIN) {
            throw new IllegalArgumentException("Only admins can view dashboard data.");
        }

        return Arrays.stream(GoodsStatus.values())
                .map(status -> new CountItemResponse(
                        status.name(),
                        goodsRepository.countByStatus(status)
                ))
                .toList();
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