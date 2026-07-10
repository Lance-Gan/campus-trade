package com.campus.trade.repository;

import com.campus.trade.entity.Collect;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface CollectRepository extends JpaRepository<Collect, Long> {

    boolean existsByUserIdAndGoodsId(Long userId, Long goodsId);

    Optional<Collect> findByUserIdAndGoodsId(Long userId, Long goodsId);

    List<Collect> findByUserIdOrderByCreatedAtDesc(Long userId);

    List<Collect> findAllByOrderByCreatedAtDesc();

    long countByGoodsId(Long goodsId);
}
