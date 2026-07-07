package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.entity.Category;
import com.campus.trade.enums.Status;
import com.campus.trade.repository.CategoryRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequiredArgsConstructor
public class CategoryController {

    private final CategoryRepository categoryRepository;

    @GetMapping("/api/categories")
    public Result<List<Category>> list() {
        List<Category> categories = categoryRepository.findByStatusOrderBySortOrderAsc(Status.ACTIVE);
        return Result.success(categories);
    }
}