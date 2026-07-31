package com.campus.trade.service;

import com.campus.trade.entity.*;
import com.campus.trade.enums.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class PlatformNotificationService {

    private final NotificationService notificationService;

    @Transactional
    public void notifyGoodsApproved(Goods goods) {
        notificationService.createForUser(
                goods.getSellerId(),
                null,
                NotificationType.GOODS_APPROVED,
                NotificationSeverity.SUCCESS,
                "Goods Approved",
                "Your goods listing \"" +
                        goods.getTitle() +
                        "\" was approved.",
                "/user/goods/" + goods.getId(),
                "GOODS",
                goods.getId()
        );
    }

    @Transactional
    public void notifyGoodsRejected(Goods goods) {
        notificationService.createForUser(
                goods.getSellerId(),
                null,
                NotificationType.GOODS_REJECTED,
                NotificationSeverity.ERROR,
                "Goods Rejected",
                "Your goods listing \"" +
                        goods.getTitle() +
                        "\" was rejected. Review the listing before submitting it again.",
                "/user/goods/" + goods.getId(),
                "GOODS",
                goods.getId()
        );
    }

    @Transactional
    public void notifyOrderCreated(
            GoodsOrder order
    ) {
        notificationService.createForUser(
                order.getSellerId(),
                null,
                NotificationType.ORDER_CREATED,
                NotificationSeverity.INFO,
                "New Order",
                "A buyer placed order " +
                        order.getOrderNo() +
                        ".",
                "/user/orders/" + order.getId(),
                "ORDER",
                order.getId()
        );
    }

    @Transactional
    public void notifyOrderCompleted(
            GoodsOrder order
    ) {
        String content =
                "Order " +
                        order.getOrderNo() +
                        " was completed.";

        notificationService.createForUser(
                order.getBuyerId(),
                null,
                NotificationType.ORDER_COMPLETED,
                NotificationSeverity.SUCCESS,
                "Order Completed",
                content,
                "/user/orders/" + order.getId(),
                "ORDER",
                order.getId()
        );

        notificationService.createForUser(
                order.getSellerId(),
                null,
                NotificationType.ORDER_COMPLETED,
                NotificationSeverity.SUCCESS,
                "Sale Completed",
                content,
                "/user/orders/" + order.getId(),
                "ORDER",
                order.getId()
        );
    }

    @Transactional
    public void notifyAccountWarning(
            SysUser user,
            String reason
    ) {
        notificationService.createForUser(
                user.getId(),
                null,
                NotificationType.ACCOUNT_WARNING,
                NotificationSeverity.WARNING,
                "Account Warning",
                reason,
                "/user/security",
                "USER",
                user.getId()
        );
    }
}
