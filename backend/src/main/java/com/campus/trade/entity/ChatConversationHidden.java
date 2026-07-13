package com.campus.trade.entity;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDateTime;

@Getter
@Setter
@Entity
@Table(
        name = "chat_conversation_hidden",
        uniqueConstraints = {
                @UniqueConstraint(
                        name = "uk_chat_conversation_hidden",
                        columnNames = {"user_id", "target_user_id", "goods_id"}
                )
        }
)
public class ChatConversationHidden {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(name = "target_user_id", nullable = false)
    private Long targetUserId;

    @Column(name = "goods_id", nullable = false)
    private Long goodsId;

    @Column(name = "hidden_at", nullable = false)
    private LocalDateTime hiddenAt;
}
