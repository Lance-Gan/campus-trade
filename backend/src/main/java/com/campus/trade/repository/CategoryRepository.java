package com.campus.trade.repository;

import com.campus.trade.entity.Category;
import com.campus.trade.enums.Status;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface CategoryRepository extends JpaRepository<Category, Long> {

    List<Category> findByStatusOrderBySortOrderAscIdAsc(Status status);

    List<Category> findAllByOrderBySortOrderAscIdAsc();

    Optional<Category> findByName(String name);

    boolean existsByName(String name);

    boolean existsByNameAndIdNot(String name, Long id);
}