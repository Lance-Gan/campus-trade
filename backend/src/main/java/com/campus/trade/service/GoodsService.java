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
import com.campus.trade.entity.GoodsView;
import com.campus.trade.repository.GoodsViewRepository;
import com.campus.trade.repository.CollectRepository;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

@Service
@RequiredArgsConstructor
public class GoodsService {

    private final GoodsRepository goodsRepository;
    private final CategoryRepository categoryRepository;
    private final SysUserRepository sysUserRepository;
    private final GoodsViewRepository goodsViewRepository;
    private final CollectRepository collectRepository;
    private final PlatformNotificationService platformNotificationService;


    public List<GoodsResponse> listPublicGoods(String keyword, Long categoryId) {
        Specification<Goods> specification = (root, query, criteriaBuilder) -> {
            List<Predicate> predicates = new ArrayList<>();

            predicates.add(criteriaBuilder.equal(root.get("status"), GoodsStatus.ON_SALE));
            predicates.add(criteriaBuilder.isFalse(root.get("sellerHidden")));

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
        Goods goods = findGoodsOrThrow(id);

        if (goods.getStatus() != GoodsStatus.ON_SALE) {
            throw new IllegalArgumentException("Goods not found.");
        }

        increaseViewCountIfNeeded(goods);

        Goods savedGoods = goodsRepository.save(goods);
        return toResponse(savedGoods);
    }

    @Transactional
    public GoodsResponse createGoods(GoodsRequest request) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can publish goods.");
        }

        Category category = findActiveCategory(request.categoryId());

        Goods goods = new Goods();
        goods.setSellerId(currentUser.id());
        goods.setCategoryId(category.getId());
        goods.setTitle(request.title().trim());
        goods.setDescription(request.description() == null ? "" : request.description().trim());
        goods.setPrice(request.price());
        goods.setMainImage(request.mainImage() == null ? "" : request.mainImage().trim());
        goods.setStatus(GoodsStatus.PENDING);
        goods.setViewCount(0);
        goods.setSellerHidden(false);

        Goods savedGoods = goodsRepository.save(goods);
        return toResponse(savedGoods);
    }

    @Transactional
    public GoodsResponse updateMyGoods(Long id, GoodsRequest request) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can update goods.");
        }

        Goods goods = findGoodsOrThrow(id);
        ensureOwner(goods, currentUser);

        if (goods.getStatus() == GoodsStatus.SOLD) {
            throw new IllegalStateException("Sold goods cannot be updated.");
        }

        Category category = findActiveCategory(request.categoryId());

        goods.setCategoryId(category.getId());
        goods.setTitle(request.title().trim());
        goods.setDescription(request.description() == null ? "" : request.description().trim());
        goods.setPrice(request.price());
        goods.setMainImage(request.mainImage() == null ? "" : request.mainImage().trim());
        goods.setStatus(GoodsStatus.PENDING);

        Goods savedGoods = goodsRepository.save(goods);
        return toResponse(savedGoods);
    }

    @Transactional
    public void offShelfMyGoods(Long id) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can off-shelf goods.");
        }

        Goods goods = findGoodsOrThrow(id);
        ensureOwner(goods, currentUser);

        if (goods.getStatus() == GoodsStatus.SOLD) {
            throw new IllegalStateException("Sold goods cannot be off-shelved.");
        }

        if (goods.getStatus() == GoodsStatus.ADMIN_REMOVED) {
            throw new IllegalStateException("Admin removed goods cannot be changed.");
        }

        goods.setStatus(GoodsStatus.OFF_SHELF);
        goodsRepository.save(goods);
    }

    @Transactional
    public void deleteMyGoods(Long id) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can delete goods.");
        }

        Goods goods = findGoodsOrThrow(id);
        ensureOwner(goods, currentUser);

        goods.setSellerHidden(true);

        if (
                goods.getStatus() != GoodsStatus.ADMIN_REMOVED &&
                        goods.getStatus() != GoodsStatus.SOLD &&
                        goods.getStatus() != GoodsStatus.RESERVED
        ) {
            goods.setStatus(GoodsStatus.DELETED);
        }

        goodsRepository.save(goods);
    }
    @Transactional
    public GoodsResponse updateGoodsStatusForAdmin(
            Long id,
            GoodsStatus status
    ) {
        Goods goods = findGoodsOrThrow(id);

        if (goods.getStatus() == GoodsStatus.DELETED) {
            throw new IllegalStateException(
                    "Deleted goods cannot be changed."
            );
        }

        GoodsStatus previousStatus =
                goods.getStatus();

        goods.setStatus(status);

        Goods savedGoods =
                goodsRepository.save(goods);

        if (
                previousStatus != GoodsStatus.ON_SALE &&
                        savedGoods.getStatus() ==
                                GoodsStatus.ON_SALE
        ) {
            platformNotificationService
                    .notifyGoodsApproved(savedGoods);
        }

        if (
                previousStatus != GoodsStatus.REJECTED &&
                        savedGoods.getStatus() ==
                                GoodsStatus.REJECTED
        ) {
            platformNotificationService
                    .notifyGoodsRejected(savedGoods);
        }

        return toResponse(savedGoods);
    }

    @Transactional
    public GoodsResponse relistMyGoods(Long id) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can relist goods.");
        }

        Goods goods = findGoodsOrThrow(id);
        ensureOwner(goods, currentUser);

        if (goods.getStatus() == GoodsStatus.ADMIN_REMOVED) {
            throw new IllegalStateException("Admin removed goods cannot be relisted.");
        }

        if (goods.getStatus() == GoodsStatus.SOLD) {
            throw new IllegalStateException("Sold goods cannot be relisted.");
        }

        if (goods.getStatus() == GoodsStatus.DELETED) {
            throw new IllegalStateException("Deleted goods cannot be relisted.");
        }

        goods.setStatus(GoodsStatus.PENDING);

        Goods savedGoods = goodsRepository.save(goods);
        return toResponse(savedGoods);
    }

    @Transactional
    public void removeActiveGoodsForDisabledUser(Long sellerId) {
        List<GoodsStatus> removableStatuses = List.of(
                GoodsStatus.ON_SALE,
                GoodsStatus.PENDING
        );

        List<Goods> goodsList = goodsRepository.findBySellerIdAndStatusIn(
                sellerId,
                removableStatuses
        );

        goodsList.forEach(goods -> {
            goods.setStatus(GoodsStatus.ADMIN_REMOVED);
            goods.setSellerHidden(false);
        });

        goodsRepository.saveAll(goodsList);
    }

    public List<GoodsResponse> listLatestGoods() {
        return goodsRepository.findTop8ByStatusAndSellerHiddenFalseOrderByCreatedAtDesc(GoodsStatus.ON_SALE)
                .stream()
                .map(this::toResponse)
                .toList();
    }

    public List<GoodsResponse> listMyGoods() {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can view their own goods.");
        }

        return goodsRepository.findBySellerIdAndSellerHiddenFalseOrderByUpdatedAtDescIdDesc(currentUser.id())
                .stream()
                .map(this::toResponse)
                .toList();
    }

    public List<GoodsResponse> listGoodsForAdmin(String keyword, Long categoryId, GoodsStatus status) {
        Specification<Goods> specification = (root, query, criteriaBuilder) -> {
            List<Predicate> predicates = new ArrayList<>();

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

            if (status != null) {
                predicates.add(criteriaBuilder.equal(root.get("status"), status));
            }

            query.orderBy(
                    criteriaBuilder.desc(root.get("updatedAt")),
                    criteriaBuilder.desc(root.get("id"))
            );

            return criteriaBuilder.and(predicates.toArray(new Predicate[0]));
        };

        return goodsRepository.findAll(specification)
                .stream()
                .map(this::toResponse)
                .toList();
    }

    public GoodsResponse getMyGoodsDetail(Long id) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can view their own goods detail.");
        }

        Goods goods = findGoodsOrThrow(id);
        ensureOwner(goods, currentUser);

        if (Boolean.TRUE.equals(goods.getSellerHidden())) {
            throw new IllegalArgumentException("Goods not found.");
        }

        return toResponse(goods);
    }

    public GoodsResponse getGoodsDetailForAdmin(Long id) {
        Goods goods = findGoodsOrThrow(id);
        return toResponse(goods);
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

        long collectCount = collectRepository.countByGoodsId(goods.getId());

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
                collectCount,
                goods.getSellerHidden(),
                goods.getCreatedAt(),
                goods.getUpdatedAt()
        );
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

    private Goods findGoodsOrThrow(Long id) {
        return goodsRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Goods not found."));
    }

    private Category findActiveCategory(Long categoryId) {
        Category category = categoryRepository.findById(categoryId)
                .orElseThrow(() -> new IllegalArgumentException("Category not found."));

        if (category.getStatus() != Status.ACTIVE) {
            throw new IllegalArgumentException("Category is disabled.");
        }

        return category;
    }

    private void ensureOwner(Goods goods, CurrentUser currentUser) {
        if (!goods.getSellerId().equals(currentUser.id())) {
            throw new IllegalArgumentException("You can only manage your own goods.");
        }
    }

    private void increaseViewCountIfNeeded(Goods goods) {
        CurrentUser currentUser = getOptionalCurrentUser();

        if (currentUser == null) {
            return;
        }

        if (currentUser.role() != Role.USER) {
            return;
        }

        if (goods.getSellerId().equals(currentUser.id())) {
            return;
        }

        boolean alreadyViewed = goodsViewRepository.existsByGoodsIdAndViewerId(
                goods.getId(),
                currentUser.id()
        );

        if (alreadyViewed) {
            return;
        }

        GoodsView goodsView = new GoodsView();
        goodsView.setGoodsId(goods.getId());
        goodsView.setViewerId(currentUser.id());
        goodsViewRepository.save(goodsView);

        goods.setViewCount(goods.getViewCount() + 1);
    }

    private CurrentUser getOptionalCurrentUser() {
        Object authentication = SecurityContextHolder
                .getContext()
                .getAuthentication();

        if (authentication == null) {
            return null;
        }

        Object principal = SecurityContextHolder
                .getContext()
                .getAuthentication()
                .getPrincipal();

        if (principal instanceof CurrentUser currentUser) {
            return currentUser;
        }

        return null;
    }
}
