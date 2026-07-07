package com.campus.trade.repository;

import com.campus.trade.entity.Category;
import com.campus.trade.enums.Status;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface CategoryRepository extends JpaRepository<Category, Long> {

    List<Category> findByStatusOrderBySortOrderAsc(Status status);
}
