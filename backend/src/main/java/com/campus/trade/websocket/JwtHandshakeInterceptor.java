package com.campus.trade.websocket;

import com.campus.trade.enums.Role;
import com.campus.trade.security.CurrentUser;
import com.campus.trade.util.JwtUtil;
import lombok.RequiredArgsConstructor;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.server.HandshakeInterceptor;
import org.springframework.web.util.UriComponentsBuilder;
import org.springframework.http.HttpHeaders;
import com.campus.trade.enums.Role;
import com.campus.trade.service.AccountStatusService;

import java.util.List;

import java.util.Map;

@Component
@RequiredArgsConstructor
public class JwtHandshakeInterceptor implements HandshakeInterceptor {

    private final JwtUtil jwtUtil;
    private final AccountStatusService accountStatusService;

    @Override
    public boolean beforeHandshake(
            ServerHttpRequest request,
            ServerHttpResponse response,
            WebSocketHandler wsHandler,
            Map<String, Object> attributes
    ) {
        String token = resolveTokenFromCookie(request);

        if (token == null || token.isBlank()) {
            return false;
        }

        try {
            Long userId = jwtUtil.getUserId(token);
            String username = jwtUtil.getUsername(token);
            Role role = jwtUtil.getRole(token);

            if (!accountStatusService.isActive(userId, role)) {
                return false;
            }

            if (role != Role.USER) {
                return false;
            }

            attributes.put("currentUser", new CurrentUser(userId, username, role));
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @Override
    public void afterHandshake(
            ServerHttpRequest request,
            ServerHttpResponse response,
            WebSocketHandler wsHandler,
            Exception exception
    ) {
    }

    private String resolveTokenFromCookie(ServerHttpRequest request) {
        List<String> cookies = request.getHeaders().get(HttpHeaders.COOKIE);

        if (cookies == null || cookies.isEmpty()) {
            return null;
        }

        for (String cookieHeader : cookies) {
            String[] parts = cookieHeader.split(";");

            for (String part : parts) {
                String[] pair = part.trim().split("=", 2);

                if (pair.length == 2 && "access_token".equals(pair[0])) {
                    return pair[1];
                }
            }
        }

        return null;
    }
}
