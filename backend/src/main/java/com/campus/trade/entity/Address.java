package com.campus.trade.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDateTime;

@Getter
@Setter
@Entity
@Table(name = "address")
public class Address {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(nullable = false, length = 30)
    private String phone;

    @Column(name = "full_name", length = 120)
    private String fullName;

    @Column(name = "address_line1")
    private String addressLine1;

    @Column(name = "address_line2")
    private String addressLine2;

    @Column(length = 120)
    private String suburb;

    @Column(length = 50)
    private String state;

    @Column(length = 20)
    private String postcode;

    @Column(nullable = false, length = 80)
    private String country;

    @Column(name = "is_default", nullable = false)
    private Boolean defaultFlag;

    @Column(name = "created_at", insertable = false, updatable = false)
    private LocalDateTime createdAt;

    @Column(name = "updated_at", insertable = false, updatable = false)
    private LocalDateTime updatedAt;
}
