package com.campus.trade.repository;

import com.campus.trade.entity.ChatConversationHidden;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface ChatConversationHiddenRepository extends JpaRepository<ChatConversationHidden, Long> {

    Optional<ChatConversationHidden> findByUserIdAndTargetUserIdAndGoodsId(
            Long userId,
            Long targetUserId,
            Long goodsId
    );

    List<ChatConversationHidden> findByUserId(Long userId);
}
