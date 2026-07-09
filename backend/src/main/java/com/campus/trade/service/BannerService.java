package com.campus.trade.service;

import com.campus.trade.dto.BannerRequest;
import com.campus.trade.dto.BannerResponse;
import com.campus.trade.entity.Banner;
import com.campus.trade.enums.Status;
import com.campus.trade.repository.BannerRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
@RequiredArgsConstructor
public class BannerService {

    private final BannerRepository bannerRepository;

    public List<BannerResponse> listActiveBanners() {
        return bannerRepository.findByStatusOrderBySortOrderAscIdAsc(Status.ACTIVE)
                .stream()
                .map(this::toResponse)
                .toList();
    }

    public List<BannerResponse> listAllBannersForAdmin() {
        return bannerRepository.findAllByOrderBySortOrderAscIdAsc()
                .stream()
                .map(this::toResponse)
                .toList();
    }

    public BannerResponse getBannerForAdmin(Long id) {
        return toResponse(findBannerOrThrow(id));
    }

    @Transactional
    public BannerResponse createBanner(BannerRequest request) {
        String imageUrl = request.imageUrl().trim();

        if (bannerRepository.existsByImageUrl(imageUrl)) {
            throw new IllegalArgumentException("Banner image URL already exists.");
        }

        Banner banner = new Banner();
        fillBanner(banner, request);

        Banner savedBanner = bannerRepository.save(banner);
        return toResponse(savedBanner);
    }

    @Transactional
    public BannerResponse updateBanner(Long id, BannerRequest request) {
        Banner banner = findBannerOrThrow(id);
        String imageUrl = request.imageUrl().trim();

        if (bannerRepository.existsByImageUrlAndIdNot(imageUrl, id)) {
            throw new IllegalArgumentException("Banner image URL already exists.");
        }

        fillBanner(banner, request);

        Banner savedBanner = bannerRepository.save(banner);
        return toResponse(savedBanner);
    }

    @Transactional
    public void disableBanner(Long id) {
        Banner banner = findBannerOrThrow(id);
        banner.setStatus(Status.DISABLED);
        bannerRepository.save(banner);
    }

    private void fillBanner(Banner banner, BannerRequest request) {
        banner.setTitle(request.title() == null ? "" : request.title().trim());
        banner.setImageUrl(request.imageUrl().trim());
        banner.setLinkUrl(request.linkUrl() == null ? "" : request.linkUrl().trim());
        banner.setSortOrder(request.sortOrder());
        banner.setStatus(request.status());
    }

    private Banner findBannerOrThrow(Long id) {
        return bannerRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Banner not found."));
    }

    private BannerResponse toResponse(Banner banner) {
        return new BannerResponse(
                banner.getId(),
                banner.getTitle(),
                banner.getImageUrl(),
                banner.getLinkUrl(),
                banner.getSortOrder(),
                banner.getStatus(),
                banner.getCreatedAt(),
                banner.getUpdatedAt()
        );
    }
}
