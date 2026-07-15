package com.campus.trade.repository;

import com.campus.trade.entity.ChatMessage;
import com.campus.trade.enums.ChatReadStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface ChatMessageRepository extends JpaRepository<ChatMessage, Long> {

    @Query("""
            select m from ChatMessage m
            where m.senderId = :userId or m.receiverId = :userId
            order by m.createdAt desc, m.id desc
            """)
    List<ChatMessage> findAllForUser(@Param("userId") Long userId);

    @Query("""
            select m from ChatMessage m
            where (
                (m.senderId = :userId and m.receiverId = :targetUserId)
                or
                (m.senderId = :targetUserId and m.receiverId = :userId)
            )
            and (
                (:goodsId is null and m.goodsId is null)
                or
                m.goodsId = :goodsId
            )
            order by m.createdAt asc, m.id asc
            """)
    List<ChatMessage> findConversation(
            @Param("userId") Long userId,
            @Param("targetUserId") Long targetUserId,
            @Param("goodsId") Long goodsId
    );

    long countByReceiverIdAndReadStatus(Long receiverId, ChatReadStatus readStatus);

    @Query("""
            select count(m) from ChatMessage m
            where m.receiverId = :userId
            and m.senderId = :targetUserId
            and m.readStatus = :readStatus
            and (
                (:goodsId is null and m.goodsId is null)
                or
                m.goodsId = :goodsId
            )
            """)
    long countUnreadInConversation(
            @Param("userId") Long userId,
            @Param("targetUserId") Long targetUserId,
            @Param("goodsId") Long goodsId,
            @Param("readStatus") ChatReadStatus readStatus
    );

    @Modifying
    @Query("""
            update ChatMessage m
            set m.readStatus = :readStatus
            where m.receiverId = :userId
            and m.senderId = :targetUserId
            and m.readStatus = :unreadStatus
            and (
                (:goodsId is null and m.goodsId is null)
                or
                m.goodsId = :goodsId
            )
            """)
    int markConversationAsRead(
            @Param("userId") Long userId,
            @Param("targetUserId") Long targetUserId,
            @Param("goodsId") Long goodsId,
            @Param("readStatus") ChatReadStatus readStatus,
            @Param("unreadStatus") ChatReadStatus unreadStatus
    );

    List<ChatMessage> findAllByOrderByCreatedAtDescIdDesc();
    List<ChatMessage> findTop5ByOrderByCreatedAtDesc();
}
