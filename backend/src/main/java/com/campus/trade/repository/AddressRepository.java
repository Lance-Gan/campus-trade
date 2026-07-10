package com.campus.trade.repository;

import com.campus.trade.entity.Address;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface AddressRepository extends JpaRepository<Address, Long> {

    List<Address> findByUserIdOrderByDefaultFlagDescUpdatedAtDescIdDesc(Long userId);

    List<Address> findByUserIdAndDefaultFlagTrue(Long userId);

    long countByUserId(Long userId);

    List<Address> findAllByOrderByUpdatedAtDescIdDesc();
}