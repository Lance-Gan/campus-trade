package com.campus.trade.service;

import com.campus.trade.dto.ChatMessageRequest;
import com.campus.trade.entity.ChatConversationHidden;
import com.campus.trade.entity.ChatMessage;
import com.campus.trade.entity.SysUser;
import com.campus.trade.enums.ChatMessageType;
import com.campus.trade.enums.ChatReadStatus;
import com.campus.trade.enums.Role;
import com.campus.trade.enums.Status;
import com.campus.trade.repository.ChatConversationHiddenRepository;
import com.campus.trade.repository.ChatMessageRepository;
import com.campus.trade.repository.GoodsRepository;
import com.campus.trade.repository.SysUserRepository;
import com.campus.trade.security.CurrentUser;
import com.campus.trade.websocket.ChatWebSocketGateway;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class ChatServiceTest {

    @Mock
    private ChatMessageRepository chatMessageRepository;

    @Mock
    private SysUserRepository sysUserRepository;

    @Mock
    private GoodsRepository goodsRepository;

    @Mock
    private ChatConversationHiddenRepository chatConversationHiddenRepository;

    @Mock
    private OnlineUserService onlineUserService;

    @Mock
    private ChatWebSocketGateway chatWebSocketGateway;

    @InjectMocks
    private ChatService chatService;

    @AfterEach
    void clearSecurityContext() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void shouldRejectSendingMessageToSelf() {
        CurrentUser currentUser = new CurrentUser(
                1L,
                "alice",
                Role.USER
        );

        ChatMessageRequest request = new ChatMessageRequest(
                1L,
                null,
                "Hello",
                ChatMessageType.TEXT,
                null
        );

        IllegalArgumentException exception = assertThrows(
                IllegalArgumentException.class,
                () -> chatService.sendMessage(currentUser, request)
        );

        assertEquals(
                "You cannot send messages to yourself.",
                exception.getMessage()
        );

        verify(chatMessageRepository, never())
                .save(any(ChatMessage.class));
    }

    @Test
    void shouldRejectBlankTextMessage() {
        CurrentUser currentUser = new CurrentUser(
                1L,
                "alice",
                Role.USER
        );

        SysUser receiver = createUser(
                2L,
                "bob"
        );

        when(sysUserRepository.findById(2L))
                .thenReturn(Optional.of(receiver));

        ChatMessageRequest request = new ChatMessageRequest(
                2L,
                null,
                "   ",
                ChatMessageType.TEXT,
                null
        );

        IllegalArgumentException exception = assertThrows(
                IllegalArgumentException.class,
                () -> chatService.sendMessage(currentUser, request)
        );

        assertEquals(
                "Message content is required.",
                exception.getMessage()
        );

        verify(chatMessageRepository, never())
                .save(any(ChatMessage.class));
    }

    @Test
    void shouldSaveTextMessageAsUnread() {
        CurrentUser currentUser = new CurrentUser(
                1L,
                "alice",
                Role.USER
        );

        SysUser sender = createUser(
                1L,
                "alice"
        );

        SysUser receiver = createUser(
                2L,
                "bob"
        );

        when(sysUserRepository.findById(1L))
                .thenReturn(Optional.of(sender));

        when(sysUserRepository.findById(2L))
                .thenReturn(Optional.of(receiver));

        when(chatMessageRepository.save(any(ChatMessage.class)))
                .thenAnswer(invocation -> {
                    ChatMessage message =
                            invocation.getArgument(0);

                    message.setId(100L);
                    message.setCreatedAt(
                            LocalDateTime.now()
                    );

                    return message;
                });

        ChatMessageRequest request = new ChatMessageRequest(
                2L,
                null,
                "  Hello Bob  ",
                ChatMessageType.TEXT,
                null
        );

        chatService.sendMessage(
                currentUser,
                request
        );

        ArgumentCaptor<ChatMessage> messageCaptor =
                ArgumentCaptor.forClass(ChatMessage.class);

        verify(chatMessageRepository)
                .save(messageCaptor.capture());

        ChatMessage savedMessage =
                messageCaptor.getValue();

        assertEquals(
                1L,
                savedMessage.getSenderId()
        );

        assertEquals(
                2L,
                savedMessage.getReceiverId()
        );

        assertEquals(
                "Hello Bob",
                savedMessage.getContent()
        );

        assertEquals(
                ChatMessageType.TEXT,
                savedMessage.getMessageType()
        );

        assertEquals(
                ChatReadStatus.UNREAD,
                savedMessage.getReadStatus()
        );
    }

    @Test
    void shouldHideConversationUsingZeroForMissingGoods() {
        setCurrentUser(
                1L,
                "alice"
        );

        when(
                chatConversationHiddenRepository
                        .findByUserIdAndTargetUserIdAndGoodsId(
                                1L,
                                2L,
                                0L
                        )
        ).thenReturn(Optional.empty());

        when(
                chatConversationHiddenRepository.save(
                        any(ChatConversationHidden.class)
                )
        ).thenAnswer(
                invocation -> invocation.getArgument(0)
        );

        chatService.hideConversation(
                2L,
                null
        );

        ArgumentCaptor<ChatConversationHidden> hiddenCaptor =
                ArgumentCaptor.forClass(
                        ChatConversationHidden.class
                );

        verify(chatConversationHiddenRepository)
                .save(hiddenCaptor.capture());

        ChatConversationHidden hidden =
                hiddenCaptor.getValue();

        assertEquals(
                1L,
                hidden.getUserId()
        );

        assertEquals(
                2L,
                hidden.getTargetUserId()
        );

        assertEquals(
                0L,
                hidden.getGoodsId()
        );
    }

    @Test
    void shouldRejectHidingConversationWithSelf() {
        setCurrentUser(
                1L,
                "alice"
        );

        IllegalArgumentException exception = assertThrows(
                IllegalArgumentException.class,
                () -> chatService.hideConversation(
                        1L,
                        null
                )
        );

        assertEquals(
                "You cannot delete a conversation with yourself.",
                exception.getMessage()
        );

        verify(
                chatConversationHiddenRepository,
                never()
        ).save(any(ChatConversationHidden.class));
    }

    @Test
    void shouldDelegateUnreadMessageCount() {
        when(
                chatMessageRepository
                        .countByReceiverIdAndReadStatus(
                                2L,
                                ChatReadStatus.UNREAD
                        )
        ).thenReturn(7L);

        long result =
                chatService.countUnreadMessagesForUser(
                        2L
                );

        assertEquals(
                7L,
                result
        );
    }

    private SysUser createUser(
            Long id,
            String username
    ) {
        SysUser user = new SysUser();

        user.setId(id);
        user.setUsername(username);
        user.setNickname(username);
        user.setStatus(Status.ACTIVE);

        return user;
    }

    private void setCurrentUser(
            Long id,
            String username
    ) {
        CurrentUser currentUser = new CurrentUser(
                id,
                username,
                Role.USER
        );

        UsernamePasswordAuthenticationToken authentication =
                new UsernamePasswordAuthenticationToken(
                        currentUser,
                        null,
                        List.of()
                );

        SecurityContextHolder
                .getContext()
                .setAuthentication(authentication);
    }
}
