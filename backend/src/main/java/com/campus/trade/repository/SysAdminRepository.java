package com.campus.trade.repository;

import com.campus.trade.entity.SysAdmin;
import com.campus.trade.enums.Status;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface SysAdminRepository extends JpaRepository<SysAdmin, Long> {

    Optional<SysAdmin> findByUsername(String username);

    boolean existsByUsername(String username);
    List<SysAdmin> findAllByOrderByUpdatedAtDescIdDesc();

    long countByStatus(Status status);
}