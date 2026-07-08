package com.campus.trade.repository;

import com.campus.trade.entity.SysAdmin;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface SysAdminRepository extends JpaRepository<SysAdmin, Long> {

    Optional<SysAdmin> findByUsername(String username);

    boolean existsByUsername(String username);
}