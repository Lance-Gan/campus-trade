package com.campus.trade.repository;

import com.campus.trade.entity.Goods;
import com.campus.trade.enums.GoodsStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import java.util.Collection;
import java.time.LocalDateTime;
import com.campus.trade.enums.GoodsStatus;
import org.springframework.data.jpa.repository.Query;

import java.util.List;

public interface GoodsRepository extends JpaRepository<Goods, Long>, JpaSpecificationExecutor<Goods> {

    List<Goods> findTop8ByStatusAndSellerHiddenFalseOrderByCreatedAtDesc(GoodsStatus status);

    List<Goods> findBySellerIdAndSellerHiddenFalseOrderByUpdatedAtDescIdDesc(Long sellerId);

    List<Goods> findAllByOrderByUpdatedAtDescIdDesc();
    List<Goods> findBySellerIdAndStatusIn(Long sellerId, Collection<GoodsStatus> statuses);
    long countByCreatedAtGreaterThanEqual(LocalDateTime startTime);
    long countByStatus(GoodsStatus status);
    @Query("""
        select category.name, count(goods.id)
        from Goods goods
        join Category category on category.id = goods.categoryId
        group by category.name
        order by count(goods.id) desc
        """)
    List<Object[]> countGoodsByCategory();
    List<Goods> findTop5ByOrderByCreatedAtDesc();
}