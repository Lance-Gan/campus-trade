package com.campus.trade.controller;

import com.campus.trade.common.Result;
import com.campus.trade.dto.AdminChatMessageResponse;
import com.campus.trade.service.ChatService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/admin/chats")
@RequiredArgsConstructor
public class AdminChatController {

    private final ChatService chatService;

    @GetMapping("/messages")
    public Result<List<AdminChatMessageResponse>> listMessages() {
        return Result.success(chatService.listAllMessagesForAdmin());
    }
}
