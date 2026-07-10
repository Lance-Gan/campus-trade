package com.campus.trade.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDateTime;

@Getter
@Setter
@Entity
@Table(
        name = "goods_view",
        uniqueConstraints = {
                @UniqueConstraint(name = "uk_goods_view_goods_viewer", columnNames = {"goods_id", "viewer_id"})
        }
)
public class GoodsView {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "goods_id", nullable = false)
    private Long goodsId;

    @Column(name = "viewer_id", nullable = false)
    private Long viewerId;

    @Column(name = "created_at", insertable = false, updatable = false)
    private LocalDateTime createdAt;
}
