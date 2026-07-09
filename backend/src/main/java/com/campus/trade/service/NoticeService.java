package com.campus.trade.service;

import com.campus.trade.dto.NoticeRequest;
import com.campus.trade.dto.NoticeResponse;
import com.campus.trade.entity.Notice;
import com.campus.trade.enums.Status;
import com.campus.trade.repository.NoticeRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
@RequiredArgsConstructor
public class NoticeService {

    private final NoticeRepository noticeRepository;

    public List<NoticeResponse> listActiveNotices() {
        return noticeRepository.findByStatusOrderByCreatedAtDesc(Status.ACTIVE)
                .stream()
                .map(this::toResponse)
                .toList();
    }

    public List<NoticeResponse> listAllNoticesForAdmin() {
        return noticeRepository.findAllByOrderByCreatedAtDesc()
                .stream()
                .map(this::toResponse)
                .toList();
    }

    public NoticeResponse getActiveNotice(Long id) {
        Notice notice = findNoticeOrThrow(id);

        if (notice.getStatus() != Status.ACTIVE) {
            throw new IllegalArgumentException("Notice not found.");
        }

        return toResponse(notice);
    }

    public NoticeResponse getNoticeForAdmin(Long id) {
        return toResponse(findNoticeOrThrow(id));
    }

    @Transactional
    public NoticeResponse createNotice(NoticeRequest request) {
        Notice notice = new Notice();
        notice.setTitle(request.title().trim());
        notice.setContent(request.content());
        notice.setStatus(request.status());

        Notice savedNotice = noticeRepository.save(notice);
        return toResponse(savedNotice);
    }

    @Transactional
    public NoticeResponse updateNotice(Long id, NoticeRequest request) {
        Notice notice = findNoticeOrThrow(id);
        notice.setTitle(request.title().trim());
        notice.setContent(request.content());
        notice.setStatus(request.status());

        Notice savedNotice = noticeRepository.save(notice);
        return toResponse(savedNotice);
    }

    @Transactional
    public void disableNotice(Long id) {
        Notice notice = findNoticeOrThrow(id);
        notice.setStatus(Status.DISABLED);
        noticeRepository.save(notice);
    }

    private Notice findNoticeOrThrow(Long id) {
        return noticeRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Notice not found."));
    }

    private NoticeResponse toResponse(Notice notice) {
        return new NoticeResponse(
                notice.getId(),
                notice.getTitle(),
                notice.getContent(),
                notice.getStatus(),
                notice.getCreatedAt(),
                notice.getUpdatedAt()
        );
    }
}
