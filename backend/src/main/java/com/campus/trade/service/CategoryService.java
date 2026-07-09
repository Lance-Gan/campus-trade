package com.campus.trade.service;

import com.campus.trade.dto.CategoryRequest;
import com.campus.trade.dto.CategoryResponse;
import com.campus.trade.entity.Category;
import com.campus.trade.enums.Status;
import com.campus.trade.repository.CategoryRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
@RequiredArgsConstructor
public class CategoryService {

    private final CategoryRepository categoryRepository;

    public List<CategoryResponse> listActiveCategories() {
        return categoryRepository.findByStatusOrderBySortOrderAscIdAsc(Status.ACTIVE)
                .stream()
                .map(this::toResponse)
                .toList();
    }

    public List<CategoryResponse> listAllCategoriesForAdmin() {
        return categoryRepository.findAllByOrderBySortOrderAscIdAsc()
                .stream()
                .map(this::toResponse)
                .toList();
    }

    public CategoryResponse getCategory(Long id) {
        Category category = findCategoryOrThrow(id);
        return toResponse(category);
    }

    @Transactional
    public CategoryResponse createCategory(CategoryRequest request) {
        String name = request.name().trim();

        if (categoryRepository.existsByName(name)) {
            throw new IllegalArgumentException("Category name already exists.");
        }

        Category category = new Category();
        category.setName(name);
        category.setSortOrder(request.sortOrder());
        category.setStatus(request.status());

        Category savedCategory = categoryRepository.save(category);
        return toResponse(savedCategory);
    }

    @Transactional
    public CategoryResponse updateCategory(Long id, CategoryRequest request) {
        Category category = findCategoryOrThrow(id);
        String name = request.name().trim();

        if (categoryRepository.existsByNameAndIdNot(name, id)) {
            throw new IllegalArgumentException("Category name already exists.");
        }

        category.setName(name);
        category.setSortOrder(request.sortOrder());
        category.setStatus(request.status());

        Category savedCategory = categoryRepository.save(category);
        return toResponse(savedCategory);
    }

    @Transactional
    public void disableCategory(Long id) {
        Category category = findCategoryOrThrow(id);
        category.setStatus(Status.DISABLED);
        categoryRepository.save(category);
    }

    private Category findCategoryOrThrow(Long id) {
        return categoryRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Category not found."));
    }

    private CategoryResponse toResponse(Category category) {
        return new CategoryResponse(
                category.getId(),
                category.getName(),
                category.getSortOrder(),
                category.getStatus(),
                category.getCreatedAt(),
                category.getUpdatedAt()
        );
    }
}