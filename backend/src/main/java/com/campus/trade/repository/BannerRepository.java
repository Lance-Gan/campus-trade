package com.campus.trade.repository;

import com.campus.trade.entity.Banner;
import com.campus.trade.enums.Status;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface BannerRepository extends JpaRepository<Banner, Long> {

    List<Banner> findByStatusOrderBySortOrderAscIdAsc(Status status);

    List<Banner> findAllByOrderBySortOrderAscIdAsc();

    boolean existsByImageUrl(String imageUrl);

    boolean existsByImageUrlAndIdNot(String imageUrl, Long id);
}