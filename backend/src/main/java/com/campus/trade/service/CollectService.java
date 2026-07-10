package com.campus.trade.service;

import com.campus.trade.dto.CollectResponse;
import com.campus.trade.entity.Collect;
import com.campus.trade.entity.Goods;
import com.campus.trade.entity.SysUser;
import com.campus.trade.enums.GoodsStatus;
import com.campus.trade.enums.Role;
import com.campus.trade.repository.CollectRepository;
import com.campus.trade.repository.GoodsRepository;
import com.campus.trade.repository.SysUserRepository;
import com.campus.trade.security.CurrentUser;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.campus.trade.entity.Category;
import com.campus.trade.repository.CategoryRepository;

import java.util.List;

@Service
@RequiredArgsConstructor
public class CollectService {

    private final CollectRepository collectRepository;
    private final GoodsRepository goodsRepository;
    private final SysUserRepository sysUserRepository;
    private final CategoryRepository categoryRepository;

    @Transactional
    public void collectGoods(Long goodsId) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can collect goods.");
        }

        Goods goods = findGoodsOrThrow(goodsId);

        if (goods.getStatus() != GoodsStatus.ON_SALE) {
            throw new IllegalArgumentException("Only on-sale goods can be collected.");
        }

        if (goods.getSellerId().equals(currentUser.id())) {
            throw new IllegalArgumentException("You cannot collect your own goods.");
        }

        if (collectRepository.existsByUserIdAndGoodsId(currentUser.id(), goodsId)) {
            return;
        }

        Collect collect = new Collect();
        collect.setUserId(currentUser.id());
        collect.setGoodsId(goodsId);
        collectRepository.save(collect);
    }

    @Transactional
    public void cancelCollect(Long goodsId) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can cancel collect.");
        }

        collectRepository.findByUserIdAndGoodsId(currentUser.id(), goodsId)
                .ifPresent(collectRepository::delete);
    }

    public boolean isCollected(Long goodsId) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            return false;
        }

        return collectRepository.existsByUserIdAndGoodsId(currentUser.id(), goodsId);
    }

    public List<CollectResponse> listMyCollects() {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can view their collects.");
        }

        return collectRepository.findByUserIdOrderByCreatedAtDesc(currentUser.id())
                .stream()
                .map(this::toResponse)
                .toList();
    }

    public List<CollectResponse> listAllCollectsForAdmin() {
        return collectRepository.findAllByOrderByCreatedAtDesc()
                .stream()
                .map(this::toResponse)
                .toList();
    }

    private Goods findGoodsOrThrow(Long goodsId) {
        return goodsRepository.findById(goodsId)
                .orElseThrow(() -> new IllegalArgumentException("Goods not found."));
    }

    private CollectResponse toResponse(Collect collect) {
        Goods goods = goodsRepository.findById(collect.getGoodsId())
                .orElse(null);

        SysUser user = sysUserRepository.findById(collect.getUserId())
                .orElse(null);

        Long categoryId = goods == null ? null : goods.getCategoryId();

        String categoryName = categoryId == null
                ? "-"
                : categoryRepository.findById(categoryId)
                .map(Category::getName)
                .orElse("-");

        return new CollectResponse(
                collect.getId(),
                collect.getUserId(),
                user == null ? "-" : user.getUsername(),
                collect.getGoodsId(),
                goods == null ? "-" : goods.getTitle(),
                goods == null ? "" : goods.getMainImage(),
                categoryId,
                categoryName,
                goods == null ? "-" : goods.getStatus().name(),
                collect.getCreatedAt()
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
}
