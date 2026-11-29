package com.campustrade.next.identity;

import java.io.IOException;
import java.util.Set;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpHeaders;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import org.springframework.web.filter.OncePerRequestFilter;

@Configuration(proxyBeanMethods = false)
class IdentitySecurity {
    @Bean
    SecurityFilterChain identitySecurityChain(HttpSecurity http, BrowserSessions sessions,
                                              IdentitySettings settings) throws Exception {
        return http
                // Our opaque principal and session-bound CSRF check share the JDBC lookup below.
                .csrf(AbstractHttpConfigurer::disable)
                .logout(AbstractHttpConfigurer::disable)
                .requestCache(AbstractHttpConfigurer::disable)
                .sessionManagement(config -> config.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(authorize -> authorize.anyRequest().permitAll())
                .addFilterBefore(new OriginAndCsrfFilter(sessions, settings), AuthorizationFilter.class)
                .build();
    }

    private static final class OriginAndCsrfFilter extends OncePerRequestFilter {
        private static final Set<String> SAFE = Set.of("GET", "HEAD", "OPTIONS");
        private final BrowserSessions sessions;
        private final IdentitySettings settings;

        private OriginAndCsrfFilter(BrowserSessions sessions, IdentitySettings settings) {
            this.sessions = sessions;
            this.settings = settings;
        }

        @Override
        protected boolean shouldNotFilter(HttpServletRequest request) {
            String path = request.getServletPath();
            return !(path.equals(IdentitySettings.API) || path.startsWith(IdentitySettings.API + "/"));
        }

        @Override
        protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
                                        FilterChain chain) throws ServletException, IOException {
            response.setHeader(HttpHeaders.CACHE_CONTROL, "private, no-store");
            if (!SAFE.contains(request.getMethod())
                    && (!settings.origin.equals(request.getHeader(HttpHeaders.ORIGIN)) || !sessions.allowsWrite(request))) {
                response.setStatus(HttpServletResponse.SC_FORBIDDEN);
                response.setContentType("application/problem+json");
                response.getWriter().write("{\"status\":403,\"title\":\"Request verification failed\"}");
                return;
            }
            chain.doFilter(request, response);
        }
    }
}
