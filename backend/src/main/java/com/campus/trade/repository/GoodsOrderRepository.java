package com.campus.trade.repository;

import com.campus.trade.entity.GoodsOrder;
import com.campus.trade.enums.OrderStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import java.time.LocalDateTime;

import java.util.List;
import java.util.Optional;

public interface GoodsOrderRepository extends JpaRepository<GoodsOrder, Long> {

    Optional<GoodsOrder> findByGoodsIdAndStatusNot(Long goodsId, OrderStatus status);

    List<GoodsOrder> findByBuyerIdAndBuyerHiddenFalseOrderByUpdatedAtDescIdDesc(Long buyerId);

    List<GoodsOrder> findBySellerIdAndSellerHiddenFalseOrderByUpdatedAtDescIdDesc(Long sellerId);

    List<GoodsOrder> findAllByOrderByUpdatedAtDescIdDesc();
    long countByCreatedAtGreaterThanEqual(LocalDateTime startTime);
    long countByStatus(OrderStatus status);
    List<GoodsOrder> findTop5ByOrderByCreatedAtDesc();
}