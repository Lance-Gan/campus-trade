package com.campus.trade.service;

import lombok.RequiredArgsConstructor;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.Set;

@Service
@RequiredArgsConstructor
public class OnlineUserService {

    private static final String USER_SESSIONS_KEY_PREFIX = "chat:online:user:";
    private static final String SESSION_KEY_PREFIX = "chat:online:session:";
    private static final Duration ONLINE_TTL = Duration.ofMinutes(2);

    private final StringRedisTemplate stringRedisTemplate;

    public void markOnline(Long userId, String sessionId) {
        String userSessionsKey = buildUserSessionsKey(userId);
        String sessionKey = buildSessionKey(sessionId);

        stringRedisTemplate.opsForSet().add(userSessionsKey, sessionId);
        stringRedisTemplate.opsForValue().set(sessionKey, String.valueOf(userId), ONLINE_TTL);
        stringRedisTemplate.expire(userSessionsKey, ONLINE_TTL);
    }

    public void refreshOnline(Long userId, String sessionId) {
        markOnline(userId, sessionId);
    }

    public void markOffline(Long userId, String sessionId) {
        String userSessionsKey = buildUserSessionsKey(userId);
        String sessionKey = buildSessionKey(sessionId);

        stringRedisTemplate.delete(sessionKey);
        stringRedisTemplate.opsForSet().remove(userSessionsKey, sessionId);

        cleanExpiredSessions(userId);
    }

    public boolean isOnline(Long userId) {
        return !cleanExpiredSessions(userId).isEmpty();
    }

    private Set<String> cleanExpiredSessions(Long userId) {
        String userSessionsKey = buildUserSessionsKey(userId);
        Set<String> sessionIds = stringRedisTemplate.opsForSet().members(userSessionsKey);

        if (sessionIds == null || sessionIds.isEmpty()) {
            stringRedisTemplate.delete(userSessionsKey);
            return Set.of();
        }

        for (String sessionId : sessionIds) {
            Boolean sessionExists = stringRedisTemplate.hasKey(buildSessionKey(sessionId));

            if (!Boolean.TRUE.equals(sessionExists)) {
                stringRedisTemplate.opsForSet().remove(userSessionsKey, sessionId);
            }
        }

        Set<String> activeSessionIds = stringRedisTemplate.opsForSet().members(userSessionsKey);

        if (activeSessionIds == null || activeSessionIds.isEmpty()) {
            stringRedisTemplate.delete(userSessionsKey);
            return Set.of();
        }

        stringRedisTemplate.expire(userSessionsKey, ONLINE_TTL);
        return activeSessionIds;
    }

    private String buildUserSessionsKey(Long userId) {
        return USER_SESSIONS_KEY_PREFIX + userId + ":sessions";
    }

    private String buildSessionKey(String sessionId) {
        return SESSION_KEY_PREFIX + sessionId;
    }
}