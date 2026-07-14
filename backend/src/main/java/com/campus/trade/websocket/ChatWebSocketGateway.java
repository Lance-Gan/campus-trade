package com.campus.trade.websocket;

import com.campus.trade.service.OnlineUserService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import tools.jackson.databind.ObjectMapper;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;

@Component
@RequiredArgsConstructor
public class ChatWebSocketGateway {

    private final ObjectMapper objectMapper;
    private final OnlineUserService onlineUserService;

    private final Map<
            Long,
            Map<String, WebSocketSession>
            > sessions = new ConcurrentHashMap<>();

    public void registerSession(
            Long userId,
            WebSocketSession session
    ) {
        sessions.compute(
                userId,
                (key, userSessions) -> {
                    Map<String, WebSocketSession>
                            updatedSessions =
                            userSessions == null
                                    ? new ConcurrentHashMap<>()
                                    : userSessions;

                    updatedSessions.put(
                            session.getId(),
                            session
                    );

                    return updatedSessions;
                }
        );

        onlineUserService.markOnline(
                userId,
                session.getId()
        );
    }

    public void refreshSession(
            Long userId,
            String sessionId
    ) {
        onlineUserService.refreshOnline(
                userId,
                sessionId
        );
    }

    public void removeSession(
            Long userId,
            String sessionId
    ) {
        AtomicBoolean removed =
                new AtomicBoolean(false);

        sessions.computeIfPresent(
                userId,
                (key, userSessions) -> {
                    removed.set(
                            userSessions.remove(
                                    sessionId
                            ) != null
                    );

                    if (userSessions.isEmpty()) {
                        return null;
                    }

                    return userSessions;
                }
        );

        if (removed.get()) {
            onlineUserService.markOffline(
                    userId,
                    sessionId
            );
        }
    }

    public void sendEventToUser(
            Long userId,
            Object event
    ) {
        Map<String, WebSocketSession>
                targetSessions =
                sessions.get(userId);

        if (
                targetSessions == null ||
                        targetSessions.isEmpty()
        ) {
            return;
        }

        final String payload;

        try {
            payload =
                    objectMapper.writeValueAsString(
                            event
                    );
        } catch (Exception exception) {
            throw new IllegalStateException(
                    "Failed to serialize WebSocket event.",
                    exception
            );
        }

        for (
                WebSocketSession targetSession
                : targetSessions.values()
        ) {
            if (targetSession == null) {
                continue;
            }

            if (!targetSession.isOpen()) {
                removeSession(
                        userId,
                        targetSession.getId()
                );
                continue;
            }

            try {
                synchronized (targetSession) {
                    if (targetSession.isOpen()) {
                        targetSession.sendMessage(
                                new TextMessage(payload)
                        );
                    }
                }
            } catch (Exception exception) {
                System.err.println(
                        "Failed to send WebSocket event: "
                                + targetSession.getId()
                                + ", "
                                + exception.getMessage()
                );

                removeSession(
                        userId,
                        targetSession.getId()
                );
            }
        }
    }
}
