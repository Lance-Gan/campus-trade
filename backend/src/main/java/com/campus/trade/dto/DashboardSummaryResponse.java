package com.campus.trade.dto;

public record DashboardSummaryResponse(
        long totalUsers,
        long totalAdmins,
        long totalGoods,
        long totalOrders,
        long todayGoods,
        long todayOrders,
        long totalChatMessages,
        long totalCollects
) {
}
