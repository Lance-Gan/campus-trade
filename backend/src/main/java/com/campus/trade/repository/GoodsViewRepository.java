package com.campus.trade.repository;

import com.campus.trade.entity.GoodsView;
import org.springframework.data.jpa.repository.JpaRepository;

public interface GoodsViewRepository extends JpaRepository<GoodsView, Long> {

    boolean existsByGoodsIdAndViewerId(Long goodsId, Long viewerId);
}
