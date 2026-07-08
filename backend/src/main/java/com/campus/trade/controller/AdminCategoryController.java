package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.CategoryRequest;
import com.campus.trade.dto.CategoryResponse;
import com.campus.trade.service.CategoryService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/admin/categories")
public class AdminCategoryController {

    private final CategoryService categoryService;

    @GetMapping
    public Result<List<CategoryResponse>> list() {
        return Result.success(categoryService.listAllCategoriesForAdmin());
    }

    @GetMapping("/{id}")
    public Result<CategoryResponse> get(@PathVariable Long id) {
        return Result.success(categoryService.getCategory(id));
    }

    @PostMapping
    public Result<CategoryResponse> create(@Valid @RequestBody CategoryRequest request) {
        return Result.success(categoryService.createCategory(request));
    }

    @PutMapping("/{id}")
    public Result<CategoryResponse> update(
            @PathVariable Long id,
            @Valid @RequestBody CategoryRequest request
    ) {
        return Result.success(categoryService.updateCategory(id, request));
    }

    @DeleteMapping("/{id}")
    public Result<Void> disable(@PathVariable Long id) {
        categoryService.disableCategory(id);
        return Result.success();
    }
}
