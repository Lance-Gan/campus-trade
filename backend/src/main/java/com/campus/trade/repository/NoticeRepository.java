package com.campus.trade.repository;

import com.campus.trade.entity.Notice;
import com.campus.trade.enums.Status;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface NoticeRepository extends JpaRepository<Notice, Long> {

    List<Notice> findByStatusOrderByCreatedAtDesc(Status status);

    List<Notice> findAllByOrderByCreatedAtDesc();
}