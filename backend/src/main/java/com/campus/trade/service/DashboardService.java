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
import com.campus.trade.enums.OrderStatus;
import com.campus.trade.dto.DashboardActivityResponse;
import com.campus.trade.entity.ChatMessage;
import com.campus.trade.entity.Goods;
import com.campus.trade.entity.GoodsOrder;

import java.util.Comparator;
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

    public List<CountItemResponse> getOrderStatusStats() {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.ADMIN) {
            throw new IllegalArgumentException("Only admins can view dashboard data.");
        }

        return Arrays.stream(OrderStatus.values())
                .map(status -> new CountItemResponse(
                        status.name(),
                        orderRepository.countByStatus(status)
                ))
                .toList();
    }

    public List<CountItemResponse> getCategoryGoodsStats() {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.ADMIN) {
            throw new IllegalArgumentException("Only admins can view dashboard data.");
        }

        return goodsRepository.countGoodsByCategory()
                .stream()
                .map(row -> new CountItemResponse(
                        String.valueOf(row[0]),
                        ((Number) row[1]).longValue()
                ))
                .toList();
    }

    public List<DashboardActivityResponse> getRecentActivities() {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.ADMIN) {
            throw new IllegalArgumentException("Only admins can view dashboard data.");
        }

        List<DashboardActivityResponse> goodsActivities = goodsRepository
                .findTop5ByOrderByCreatedAtDesc()
                .stream()
                .map(this::toGoodsActivity)
                .toList();

        List<DashboardActivityResponse> orderActivities = orderRepository
                .findTop5ByOrderByCreatedAtDesc()
                .stream()
                .map(this::toOrderActivity)
                .toList();

        List<DashboardActivityResponse> chatActivities = chatMessageRepository
                .findTop5ByOrderByCreatedAtDesc()
                .stream()
                .map(this::toChatActivity)
                .toList();

        return java.util.stream.Stream
                .of(goodsActivities, orderActivities, chatActivities)
                .flatMap(List::stream)
                .sorted(Comparator.comparing(DashboardActivityResponse::createdAt).reversed())
                .limit(10)
                .toList();
    }

    private DashboardActivityResponse toGoodsActivity(Goods goods) {
        return new DashboardActivityResponse(
                "GOODS",
                goods.getTitle(),
                "New goods created with status " + goods.getStatus().name(),
                goods.getCreatedAt()
        );
    }

    private DashboardActivityResponse toOrderActivity(GoodsOrder order) {
        return new DashboardActivityResponse(
                "ORDER",
                order.getOrderNo(),
                "Order created with status " + order.getStatus().name(),
                order.getCreatedAt()
        );
    }

    private DashboardActivityResponse toChatActivity(ChatMessage message) {
        return new DashboardActivityResponse(
                "CHAT",
                "Chat message",
                "New " + message.getMessageType().name() + " message",
                message.getCreatedAt()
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