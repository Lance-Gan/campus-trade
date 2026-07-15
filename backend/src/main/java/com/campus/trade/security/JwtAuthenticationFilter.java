package com.campus.trade.security;

import com.campus.trade.enums.Role;
import com.campus.trade.util.JwtUtil;
import io.jsonwebtoken.JwtException;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import jakarta.servlet.http.Cookie;
import com.campus.trade.enums.Status;
import com.campus.trade.repository.SysAdminRepository;
import com.campus.trade.repository.SysUserRepository;
import com.campus.trade.common.Result;
import com.campus.trade.service.AccountStatusService;
import tools.jackson.databind.json.JsonMapper;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;


import java.nio.charset.StandardCharsets;
import java.io.IOException;
import java.util.List;

@Component
@RequiredArgsConstructor
public class JwtAuthenticationFilter extends OncePerRequestFilter {

    private static final String BEARER_PREFIX = "Bearer ";

    private final JwtUtil jwtUtil;

    private final SysUserRepository sysUserRepository;
    private final SysAdminRepository sysAdminRepository;
    private final AccountStatusService accountStatusService;
    private final JsonMapper jsonMapper;

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {

        String token = resolveToken(request);

        if (token == null || token.isBlank()) {
            filterChain.doFilter(request, response);
            return;
        }

        try {
            Long userId = jwtUtil.getUserId(token);
            String username = jwtUtil.getUsername(token);
            Role role = jwtUtil.getRole(token);

            if (!accountStatusService.isActive(userId, role)) {
                SecurityContextHolder.clearContext();
                writeUnauthorizedResponse(
                        response,
                        accountStatusService.getDisabledMessage(role)
                );
                return;
            }

            CurrentUser currentUser = new CurrentUser(userId, username, role);

            UsernamePasswordAuthenticationToken authentication =
                    new UsernamePasswordAuthenticationToken(
                            currentUser,
                            null,
                            List.of(new SimpleGrantedAuthority("ROLE_" + role.name()))
                    );

            SecurityContextHolder.getContext().setAuthentication(authentication);

        } catch (JwtException | IllegalArgumentException e) {
            SecurityContextHolder.clearContext();
        }

        filterChain.doFilter(request, response);
    }

    private String resolveToken(HttpServletRequest request) {
        String authorization = request.getHeader("Authorization");

        if (authorization != null && authorization.startsWith("Bearer ")) {
            return authorization.substring(7);
        }

        if (request.getCookies() == null) {
            return null;
        }

        for (Cookie cookie : request.getCookies()) {
            if ("access_token".equals(cookie.getName())) {
                return cookie.getValue();
            }
        }

        return null;
    }

    private boolean isAccountActive(Long userId, Role role) {
        if (role == Role.USER) {
            return sysUserRepository.findById(userId)
                    .map(user -> user.getStatus() == Status.ACTIVE)
                    .orElse(false);
        }

        if (role == Role.ADMIN) {
            return sysAdminRepository.findById(userId)
                    .map(admin -> admin.getStatus() == Status.ACTIVE)
                    .orElse(false);
        }

        return false;
    }

    private void writeUnauthorizedResponse(
            HttpServletResponse response,
            String message
    ) throws IOException {
        response.setStatus(HttpStatus.UNAUTHORIZED.value());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());

        response.getWriter().write(
                jsonMapper.writeValueAsString(Result.error(401, message))
        );
    }
}
