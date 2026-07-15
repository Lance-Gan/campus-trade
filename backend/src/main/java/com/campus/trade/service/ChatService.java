package com.campus.trade.service;

import com.campus.trade.dto.ChatMessageRequest;
import com.campus.trade.dto.ChatMessageResponse;
import com.campus.trade.dto.ChatSessionResponse;
import com.campus.trade.entity.ChatMessage;
import com.campus.trade.entity.Goods;
import com.campus.trade.entity.SysUser;
import com.campus.trade.enums.ChatMessageType;
import com.campus.trade.enums.ChatReadStatus;
import com.campus.trade.enums.Role;
import com.campus.trade.repository.ChatMessageRepository;
import com.campus.trade.repository.GoodsRepository;
import com.campus.trade.repository.SysUserRepository;
import com.campus.trade.security.CurrentUser;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.campus.trade.enums.GoodsStatus;
import com.campus.trade.dto.ChatContextResponse;
import com.campus.trade.enums.GoodsStatus;
import com.campus.trade.entity.ChatConversationHidden;
import com.campus.trade.repository.ChatConversationHiddenRepository;
import com.campus.trade.dto.WebSocketReadEvent;
import com.campus.trade.websocket.ChatWebSocketGateway;
import com.campus.trade.dto.AdminChatMessageResponse;



import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Service
@RequiredArgsConstructor
public class ChatService {

    private final ChatMessageRepository chatMessageRepository;
    private final SysUserRepository sysUserRepository;
    private final GoodsRepository goodsRepository;
    private final OnlineUserService onlineUserService;
    private final ChatConversationHiddenRepository chatConversationHiddenRepository;
    private final ChatWebSocketGateway chatWebSocketGateway;


    public List<ChatSessionResponse> listSessions() {
        CurrentUser currentUser = getCurrentUser();

        List<ChatMessage> messages = chatMessageRepository.findAllForUser(currentUser.id());

        Map<String, LocalDateTime> hiddenMap = getHiddenMap(currentUser.id());

        List<ChatMessage> visibleMessages = messages.stream()
                .filter(message -> !isMessageHiddenForUser(message, currentUser.id(), hiddenMap))
                .toList();

        Map<SessionKey, ChatMessage> latestMessageMap = new LinkedHashMap<>();

        for (ChatMessage message : visibleMessages) {
            Long targetUserId = message.getSenderId().equals(currentUser.id())
                    ? message.getReceiverId()
                    : message.getSenderId();

            SessionKey key = new SessionKey(targetUserId, message.getGoodsId());
            latestMessageMap.putIfAbsent(key, message);
        }

        return latestMessageMap.entrySet()
                .stream()
                .map(entry -> toSessionResponse(currentUser.id(), entry.getKey(), entry.getValue()))
                .toList();
    }

    @Transactional
    public ChatMessageResponse sendMessage(ChatMessageRequest request) {
        CurrentUser currentUser = getCurrentUser();
        return sendMessage(currentUser, request);
    }

    @Transactional(readOnly = true)
    public List<ChatMessageResponse> getHistory(
            Long targetUserId,
            Long goodsId
    ) {
        CurrentUser currentUser =
                getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException(
                    "Only users can use chat."
            );
        }

        Long normalizedGoodsId =
                normalizeGoodsId(goodsId);

        LocalDateTime hiddenAt =
                chatConversationHiddenRepository
                        .findByUserIdAndTargetUserIdAndGoodsId(
                                currentUser.id(),
                                targetUserId,
                                normalizedGoodsId
                        )
                        .map(
                                ChatConversationHidden::getHiddenAt
                        )
                        .orElse(null);

        return chatMessageRepository
                .findConversation(
                        currentUser.id(),
                        targetUserId,
                        goodsId
                )
                .stream()
                .filter(
                        message ->
                                hiddenAt == null ||
                                        message
                                                .getCreatedAt()
                                                .isAfter(hiddenAt)
                )
                .map(
                        message ->
                                toMessageResponse(
                                        message,
                                        currentUser.id()
                                )
                )
                .toList();
    }

    @Transactional
    public ChatMessageResponse sendMessage(CurrentUser currentUser, ChatMessageRequest request) {
        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can use chat.");
        }

        if (currentUser.id().equals(request.receiverId())) {
            throw new IllegalArgumentException("You cannot send messages to yourself.");
        }

        SysUser receiver = sysUserRepository.findById(request.receiverId())
                .orElseThrow(() -> new IllegalArgumentException("Receiver not found."));

        validateMessage(request);

        if (request.goodsId() != null && !goodsRepository.existsById(request.goodsId())) {
            throw new IllegalArgumentException("Goods not found.");
        }

        ChatMessage message = new ChatMessage();
        message.setSenderId(currentUser.id());
        message.setReceiverId(receiver.getId());
        message.setGoodsId(request.goodsId());
        message.setContent(request.content() == null ? "" : request.content().trim());
        message.setMessageType(request.messageType());
        message.setImageUrl(request.imageUrl() == null ? "" : request.imageUrl().trim());
        message.setReadStatus(ChatReadStatus.UNREAD);

        ChatMessage savedMessage = chatMessageRepository.save(message);
        return toMessageResponse(savedMessage, currentUser.id());
    }

    @Transactional
    public void hideConversation(Long targetUserId, Long goodsId) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can delete conversations.");
        }

        if (currentUser.id().equals(targetUserId)) {
            throw new IllegalArgumentException("You cannot delete a conversation with yourself.");
        }

        Long normalizedGoodsId = normalizeGoodsId(goodsId);

        ChatConversationHidden hidden = chatConversationHiddenRepository
                .findByUserIdAndTargetUserIdAndGoodsId(
                        currentUser.id(),
                        targetUserId,
                        normalizedGoodsId
                )
                .orElseGet(ChatConversationHidden::new);

        hidden.setUserId(currentUser.id());
        hidden.setTargetUserId(targetUserId);
        hidden.setGoodsId(normalizedGoodsId);
        hidden.setHiddenAt(LocalDateTime.now());

        chatConversationHiddenRepository.save(hidden);
    }

    @Transactional
    public void markAsReadAndNotify(Long targetUserId, Long goodsId) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.role() != Role.USER) {
            throw new IllegalArgumentException("Only users can use chat.");
        }

        chatMessageRepository.markConversationAsRead(
                currentUser.id(),
                targetUserId,
                goodsId,
                ChatReadStatus.READ,
                ChatReadStatus.UNREAD
        );

        try {
            chatWebSocketGateway.sendEventToUser(
                    targetUserId,
                    new WebSocketReadEvent(
                            "MESSAGE_READ",
                            currentUser.id(),
                            targetUserId,
                            goodsId
                    )
            );
        } catch (Exception e) {
            throw new IllegalStateException("Failed to send read event.");
        }
    }

    public long countUnreadMessages() {
        CurrentUser currentUser = getCurrentUser();
        return chatMessageRepository.countByReceiverIdAndReadStatus(
                currentUser.id(),
                ChatReadStatus.UNREAD
        );
    }

    public long countUnreadMessagesForUser(Long userId) {
        return chatMessageRepository.countByReceiverIdAndReadStatus(
                userId,
                ChatReadStatus.UNREAD
        );
    }

    public ChatContextResponse getContext(Long targetUserId, Long goodsId) {
        CurrentUser currentUser = getCurrentUser();

        if (currentUser.id().equals(targetUserId)) {
            throw new IllegalArgumentException("You cannot chat with yourself.");
        }

        TargetUserInfo targetUserInfo = getTargetUserInfo(targetUserId);

        GoodsInfo goodsInfo = getGoodsInfo(goodsId);

        return new ChatContextResponse(
                targetUserId,
                targetUserInfo.username(),
                targetUserInfo.avatar(),
                onlineUserService.isOnline(targetUserId),
                goodsId,
                goodsInfo.title(),
                goodsInfo.status(),
                goodsInfo.visible()
        );
    }

    @Transactional(readOnly = true)
    public List<AdminChatMessageResponse> listAllMessagesForAdmin() {
        getCurrentAdmin();

        return chatMessageRepository
                .findAllByOrderByCreatedAtDescIdDesc()
                .stream()
                .map(this::toAdminMessageResponse)
                .toList();
    }

    private void validateMessage(ChatMessageRequest request) {
        if (request.messageType() == ChatMessageType.TEXT) {
            if (request.content() == null || request.content().trim().isBlank()) {
                throw new IllegalArgumentException("Message content is required.");
            }
        }

        if (request.messageType() == ChatMessageType.IMAGE) {
            if (request.imageUrl() == null || request.imageUrl().trim().isBlank()) {
                throw new IllegalArgumentException("Image URL is required.");
            }
        }
    }

    private ChatSessionResponse toSessionResponse(
            Long currentUserId,
            SessionKey key,
            ChatMessage latestMessage
    ) {
        TargetUserInfo targetUserInfo = getTargetUserInfo(key.targetUserId());
        GoodsInfo goodsInfo = getGoodsInfo(key.goodsId());

        long unreadCount = chatMessageRepository.countUnreadInConversation(
                currentUserId,
                key.targetUserId(),
                key.goodsId(),
                ChatReadStatus.UNREAD
        );

        String lastMessage = latestMessage.getMessageType() == ChatMessageType.IMAGE
                ? "Image message"
                : latestMessage.getContent();

        return new ChatSessionResponse(
                key.targetUserId(),
                targetUserInfo.username(),
                targetUserInfo.avatar(),
                onlineUserService.isOnline(key.targetUserId()),
                key.goodsId(),
                goodsInfo.title(),
                goodsInfo.status(),
                goodsInfo.visible(),
                lastMessage,
                latestMessage.getMessageType(),
                unreadCount,
                latestMessage.getCreatedAt()
        );
    }

    private ChatMessageResponse toMessageResponse(ChatMessage message, Long currentUserId) {
        return new ChatMessageResponse(
                message.getId(),
                message.getSenderId(),
                getUserDisplayName(message.getSenderId()),
                message.getReceiverId(),
                getUserDisplayName(message.getReceiverId()),
                message.getGoodsId(),
                getGoodsTitle(message.getGoodsId()),
                message.getMessageType(),
                message.getContent(),
                message.getImageUrl(),
                message.getReadStatus(),
                message.getSenderId().equals(currentUserId),
                message.getCreatedAt()
        );
    }

    private String getUserDisplayName(Long userId) {
        return sysUserRepository.findById(userId)
                .map(user -> {
                    if (user.getNickname() != null && !user.getNickname().isBlank()) {
                        return user.getNickname();
                    }

                    return user.getUsername();
                })
                .orElse("-");
    }

    private String getGoodsTitle(Long goodsId) {
        if (goodsId == null) {
            return "";
        }

        return goodsRepository.findById(goodsId)
                .map(Goods::getTitle)
                .orElse("-");
    }

    private CurrentUser getCurrentUser() {
        Object principal = SecurityContextHolder
                .getContext()
                .getAuthentication()
                .getPrincipal();

        if (principal instanceof CurrentUser currentUser && currentUser.role() == Role.USER) {
            return currentUser;
        }

        throw new IllegalArgumentException("Only users can use chat.");
    }

    private CurrentUser getCurrentAdmin() {
        Object principal = SecurityContextHolder
                .getContext()
                .getAuthentication()
                .getPrincipal();

        if (
                principal instanceof CurrentUser currentUser
                        && currentUser.role() == Role.ADMIN
        ) {
            return currentUser;
        }

        throw new IllegalArgumentException(
                "Only admins can view chat logs."
        );
    }

    private record SessionKey(Long targetUserId, Long goodsId) {
    }

    private GoodsInfo getGoodsInfo(Long goodsId) {
        if (goodsId == null) {
            return new GoodsInfo("", null, false);
        }

        return goodsRepository.findById(goodsId)
                .map(goods -> new GoodsInfo(
                        goods.getTitle(),
                        goods.getStatus(),
                        goods.getStatus() == GoodsStatus.ON_SALE &&
                                !Boolean.TRUE.equals(goods.getSellerHidden())
                ))
                .orElse(new GoodsInfo("-", null, false));
    }

    private record GoodsInfo(
            String title,
            GoodsStatus status,
            Boolean visible
    ) {
    }
    private Long normalizeGoodsId(Long goodsId) {
        return goodsId == null ? 0L : goodsId;
    }

    private Map<String, LocalDateTime> getHiddenMap(Long userId) {
        Map<String, LocalDateTime> hiddenMap = new HashMap<>();

        chatConversationHiddenRepository.findByUserId(userId)
                .forEach(hidden -> hiddenMap.put(
                        buildConversationKey(hidden.getTargetUserId(), hidden.getGoodsId()),
                        hidden.getHiddenAt()
                ));

        return hiddenMap;
    }

    private boolean isMessageHiddenForUser(
            ChatMessage message,
            Long currentUserId,
            Map<String, LocalDateTime> hiddenMap
    ) {
        Long targetUserId = message.getSenderId().equals(currentUserId)
                ? message.getReceiverId()
                : message.getSenderId();

        Long normalizedGoodsId = normalizeGoodsId(message.getGoodsId());
        LocalDateTime hiddenAt = hiddenMap.get(buildConversationKey(targetUserId, normalizedGoodsId));

        return hiddenAt != null && !message.getCreatedAt().isAfter(hiddenAt);
    }

    private String buildConversationKey(Long targetUserId, Long normalizedGoodsId) {
        return targetUserId + ":" + normalizedGoodsId;
    }

    private AdminChatMessageResponse toAdminMessageResponse(ChatMessage message) {
        String senderName = sysUserRepository.findById(message.getSenderId())
                .map(this::getDisplayName)
                .orElse("-");

        String receiverName = sysUserRepository.findById(message.getReceiverId())
                .map(this::getDisplayName)
                .orElse("-");

        String goodsTitle = message.getGoodsId() == null
                ? ""
                : goodsRepository.findById(message.getGoodsId())
                .map(Goods::getTitle)
                .orElse("-");

        return new AdminChatMessageResponse(
                message.getId(),
                message.getSenderId(),
                senderName,
                message.getReceiverId(),
                receiverName,
                message.getGoodsId(),
                goodsTitle,
                message.getMessageType(),
                message.getContent(),
                message.getImageUrl(),
                message.getReadStatus(),
                message.getCreatedAt()
        );
    }

    private String getDisplayName(SysUser user) {
        if (user.getNickname() != null && !user.getNickname().isBlank()) {
            return user.getNickname();
        }

        return user.getUsername();
    }

    private record TargetUserInfo(
            String username,
            String avatar
    ) {
    }

    private TargetUserInfo getTargetUserInfo(Long targetUserId) {
        return sysUserRepository.findById(targetUserId)
                .map(user -> {
                    String displayName = user.getNickname();

                    if (displayName == null || displayName.isBlank()) {
                        displayName = user.getUsername();
                    }

                    return new TargetUserInfo(
                            displayName,
                            user.getAvatar()
                    );
                })
                .orElseThrow(() -> new IllegalArgumentException("Target user not found."));
    }
}
