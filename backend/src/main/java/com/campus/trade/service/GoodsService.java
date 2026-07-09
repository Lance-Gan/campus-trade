package com.campus.trade.service;

import com.campus.trade.dto.GoodsResponse;
import com.campus.trade.entity.Category;
import com.campus.trade.entity.Goods;
import com.campus.trade.entity.SysUser;
import com.campus.trade.enums.GoodsStatus;
import com.campus.trade.repository.CategoryRepository;
import com.campus.trade.repository.GoodsRepository;
import com.campus.trade.repository.SysUserRepository;
import jakarta.persistence.criteria.Predicate;
import lombok.RequiredArgsConstructor;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.campus.trade.dto.GoodsRequest;
import com.campus.trade.enums.Role;
import com.campus.trade.enums.Status;
import com.campus.trade.security.CurrentUser;
import org.springframework.security.core.context.SecurityContextHolder;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

@Service
@RequiredArgsConstructor
public class GoodsService {

    private final GoodsRepository goodsRepository;
    private final CategoryRepository categoryRepository;
    private final SysUserRepository sysUserRepository;

    public List<GoodsResponse> listPublicGoods(String keyword, Long categoryId) {
        Specification<Goods> specification = (root, query, criteriaBuilder) -> {
            List<Predicate> predicates = new ArrayList<>();

            predicates.add(criteriaBuilder.equal(root.get("status"), GoodsStatus.ON_SALE));

            if (keyword != null && !keyword.isBlank()) {
                String likeKeyword = "%" + keyword.trim() + "%";
                predicates.add(
                        criteriaBuilder.or(
                                criteriaBuilder.like(root.get("title"), likeKeyword),
                                criteriaBuilder.like(root.get("description"), likeKeyword)
                        )
                );
            }

            if (categoryId != null) {
                predicates.add(criteriaBuilder.equal(root.get("categoryId"), categoryId));
            }

            query.orderBy(criteriaBuilder.desc(root.get("createdAt")));

            return criteriaBuilder.and(predicates.toArray(new Predicate[0]));
        };

        return goodsRepository.findAll(specification)
                .stream()
                .map(this::toResponse)
                .toList();
    }

    @Transactional
    public GoodsResponse getPublicGoodsDetail(Long id) {
        Goods goods = goodsRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Goods not found."));

        if (goods.getStatus() != GoodsStatus.ON_SALE) {
            throw new IllegalArgumentException("Goods not found.");
        }

        goods.setViewCount(goods.getViewCount() + 1);
        Goods savedGoods = goodsRepository.save(goods);

        return toResponse(savedGoods);
    }

    @Transactional
    public GoodsResponse createGoods(GoodsRequest request) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can publish goods.");
        }

        Category category = categoryRepository.findById(request.categoryId())
                .orElseThrow(() -> new IllegalArgumentException("Category not found."));

        if (category.getStatus() != Status.ACTIVE) {
            throw new IllegalArgumentException("Category is disabled.");
        }

        Goods goods = new Goods();
        goods.setSellerId(currentUser.id());
        goods.setCategoryId(category.getId());
        goods.setTitle(request.title().trim());
        goods.setDescription(request.description() == null ? "" : request.description().trim());
        goods.setPrice(request.price());
        goods.setMainImage(request.mainImage() == null ? "" : request.mainImage().trim());
        goods.setStatus(GoodsStatus.ON_SALE);
        goods.setViewCount(0);

        Goods savedGoods = goodsRepository.save(goods);
        return toResponse(savedGoods);
    }

    private CurrentUser getCurrentUser() {
        Object principal = SecurityContextHolder
                .getContext()
                .getAuthentication()
                .getPrincipal();

        if (!(principal instanceof CurrentUser currentUser)) {
            throw new IllegalStateException("Current user is not authenticated.");
        }

        return currentUser;
    }

    public List<GoodsResponse> listLatestGoods() {
        return goodsRepository.findTop8ByStatusOrderByCreatedAtDesc(GoodsStatus.ON_SALE)
                .stream()
                .map(this::toResponse)
                .toList();
    }

    private GoodsResponse toResponse(Goods goods) {
        String categoryName = categoryRepository.findById(goods.getCategoryId())
                .map(Category::getName)
                .orElse("-");

        String sellerName = sysUserRepository.findById(goods.getSellerId())
                .map(user -> {
                    if (user.getNickname() != null && !user.getNickname().isBlank()) {
                        return user.getNickname();
                    }

                    return user.getUsername();
                })
                .orElse("-");

        return new GoodsResponse(
                goods.getId(),
                goods.getSellerId(),
                sellerName,
                goods.getCategoryId(),
                categoryName,
                goods.getTitle(),
                goods.getDescription(),
                goods.getPrice(),
                goods.getMainImage(),
                goods.getStatus(),
                goods.getViewCount(),
                goods.getCreatedAt(),
                goods.getUpdatedAt()
        );
    }
}
