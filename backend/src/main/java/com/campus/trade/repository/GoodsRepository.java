package com.campus.trade.repository;

import com.campus.trade.entity.Goods;
import com.campus.trade.enums.GoodsStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.util.List;

public interface GoodsRepository extends JpaRepository<Goods, Long>, JpaSpecificationExecutor<Goods> {

    List<Goods> findTop8ByStatusAndSellerHiddenFalseOrderByCreatedAtDesc(GoodsStatus status);

    List<Goods> findBySellerIdAndSellerHiddenFalseOrderByUpdatedAtDescIdDesc(Long sellerId);

    List<Goods> findAllByOrderByUpdatedAtDescIdDesc();
}