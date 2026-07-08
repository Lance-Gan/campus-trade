package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.CategoryResponse;
import com.campus.trade.service.CategoryService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequiredArgsConstructor
public class CategoryController {

    private final CategoryService categoryService;

    @GetMapping("/api/categories")
    public Result<List<CategoryResponse>> list() {
        return Result.success(categoryService.listActiveCategories());
    }
}