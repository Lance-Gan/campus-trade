package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.ChatMessageRequest;
import com.campus.trade.dto.ChatMessageResponse;
import com.campus.trade.dto.ChatSessionResponse;
import com.campus.trade.service.ChatService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;
import com.campus.trade.dto.ChatContextResponse;

import java.util.List;

@RestController
@RequiredArgsConstructor
@RequestMapping("/api/chat")
public class ChatController {

    private final ChatService chatService;

    @GetMapping("/sessions")
    public Result<List<ChatSessionResponse>> sessions() {
        return Result.success(chatService.listSessions());
    }

    @GetMapping("/history/{targetUserId}")
    public Result<List<ChatMessageResponse>> history(
            @PathVariable Long targetUserId,
            @RequestParam(required = false) Long goodsId
    ) {
        return Result.success(chatService.getHistory(targetUserId, goodsId));
    }

    @PostMapping("/messages")
    public Result<ChatMessageResponse> send(@Valid @RequestBody ChatMessageRequest request) {
        return Result.success(chatService.sendMessage(request));
    }

    @GetMapping("/unread/count")
    public Result<Long> unreadCount() {
        return Result.success(chatService.countUnreadMessages());
    }

    @PutMapping("/read/{targetUserId}")
    public Result<Void> markAsRead(
            @PathVariable Long targetUserId,
            @RequestParam(required = false) Long goodsId
    ) {
        chatService.markAsReadAndNotify(targetUserId, goodsId);
        return Result.success();
    }

    @GetMapping("/context")
    public Result<ChatContextResponse> context(
            @RequestParam Long targetUserId,
            @RequestParam(required = false) Long goodsId
    ) {
        return Result.success(chatService.getContext(targetUserId, goodsId));
    }

    @DeleteMapping("/conversations")
    public Result<Void> deleteConversation(
            @RequestParam Long targetUserId,
            @RequestParam(required = false) Long goodsId
    ) {
        chatService.hideConversation(targetUserId, goodsId);
        return Result.success();
    }
}