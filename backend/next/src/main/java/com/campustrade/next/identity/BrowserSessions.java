package com.campustrade.next.identity;

import java.time.Duration;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class BrowserSessions {
    private static final String PRINCIPAL = BrowserSessions.class.getName() + ".principal";
    private static final String SESSION = "CTNEXT_SESSION";
    private static final String CSRF = "CTNEXT_CSRF";
    private static final String GUEST_CSRF = "CTNEXT_GUEST_CSRF";
    private static final String ACTIVE_ROLE = """
            (a.principal_kind <> 'staff' OR EXISTS (
                SELECT FROM staff_grant g
                WHERE g.account_id = a.id AND g.expires_at > statement_timestamp() AND g.revoked_at IS NULL
            ))
            """;
    private static final String ACTIVE_SESSION = """
            FROM identity_session s JOIN account a ON a.id = s.account_id
            WHERE s.token_hash = :hash AND s.revoked_at IS NULL AND a.active AND a.demo = :demo
                AND s.expires_at > statement_timestamp()
                AND s.last_seen_at > statement_timestamp() - CASE
                    WHEN a.principal_kind = 'staff' THEN INTERVAL '15 minutes' ELSE INTERVAL '30 minutes' END
                AND
            """ + ACTIVE_ROLE;

    private final JdbcClient jdbc;
    private final IdentitySettings settings;
    private final ApplicationEventPublisher events;

    BrowserSessions(JdbcClient jdbc, IdentitySettings settings, ApplicationEventPublisher events) {
        this.jdbc = jdbc;
        this.settings = settings;
        this.events = events;
    }

    Principal principal(HttpServletRequest request) {
        Object cached = request.getAttribute(PRINCIPAL);
        if (cached == Boolean.FALSE) {
            return null;
        }
        if (cached instanceof Principal principal) {
            return principal;
        }
        Principal principal = fromCookie(request, true);
        request.setAttribute(PRINCIPAL, principal == null ? Boolean.FALSE : principal);
        return principal;
    }

    Principal fromCookie(HttpServletRequest request, boolean touch) {
        String token = sessionToken(request);
        String csrf = csrfToken(request);
        if (!IdentityToken.valid(token) || !IdentityToken.valid(csrf)) return null;
        return lookup(IdentityToken.digest(token), touch, IdentityToken.digest(csrf));
    }

    void lockForRotation(UUID next, Principal previous) {
        List<UUID> accounts = previous == null || next.equals(previous.accountId())
                ? List.of(next) : List.of(next, previous.accountId());
        lockAccounts(accounts);
    }

    private void lockAccounts(List<UUID> accounts) {
        jdbc.sql("SELECT id FROM account WHERE id IN (:accounts) ORDER BY id FOR UPDATE")
                .param("accounts", accounts).query(UUID.class).list();
    }

    Principal lookup(byte[] hash, boolean touch) {
        return lookup(hash, touch, null);
    }

    private Principal lookup(byte[] hash, boolean touch, byte[] csrfHash) {
        Principal principal = jdbc.sql("""
                SELECT s.account_id, s.csrf_hash,
                       s.last_seen_at < statement_timestamp() - INTERVAL '1 minute' AS needs_touch
                """ + ACTIVE_SESSION + " AND (CAST(:csrf AS bytea) IS NULL OR s.csrf_hash=:csrf)")
                .param("hash", hash).param("demo", settings.demo).param("csrf", csrfHash)
                .query((rs, row) -> new Principal(rs.getObject("account_id", UUID.class), hash,
                        rs.getBytes("csrf_hash"), rs.getBoolean("needs_touch")))
                .optional().orElse(null);
        if (principal != null && touch && principal.needsTouch()) {
            // Only a confirmed live session can move its idle deadline.
            int updated = jdbc.sql("""
                    UPDATE identity_session SET last_seen_at = statement_timestamp() WHERE token_hash IN (
                        SELECT s.token_hash
                    """ + ACTIVE_SESSION + ") AND revoked_at IS NULL")
                    .param("hash", hash).param("demo", settings.demo).update();
            return updated == 1 ? principal : null;
        }
        return principal;
    }

    Issued issue(UUID account) {
        String token = IdentityToken.create();
        String csrf = IdentityToken.create();
        int inserted = jdbc.sql("""
                INSERT INTO identity_session(token_hash, csrf_hash, account_id, expires_at)
                SELECT :hash, :csrf, a.id, statement_timestamp() +
                    CASE WHEN a.principal_kind = 'staff' THEN INTERVAL '8 hours' ELSE INTERVAL '7 days' END
                FROM account a WHERE a.id = :account AND a.active AND a.demo = :demo
                    AND
                """ + ACTIVE_ROLE).param("account", account).param("demo", settings.demo)
                .param("hash", IdentityToken.digest(token)).param("csrf", IdentityToken.digest(csrf)).update();
        if (inserted != 1) {
            throw Credentials.unauthorized();
        }
        return new Issued(account, token, csrf);
    }

    @Transactional
    public void revoke(Principal principal, boolean all) {
        if (principal == null) {
            return;
        }
        if (all) {
            lockAccounts(List.of(principal.accountId()));
            if (lookup(principal.hash(), false) == null) throw Credentials.unauthorized();
            revokeAll(principal.accountId());
        } else {
            lockAccounts(List.of(principal.accountId()));
            int changed = jdbc.sql("""
                    UPDATE identity_session SET revoked_at = statement_timestamp()
                    WHERE token_hash = :hash AND revoked_at IS NULL
                    """).param("hash", principal.hash()).update();
            if (changed > 0) {
                events.publishEvent(new Revoked(principal.accountId(), principal.hash()));
            }
        }
    }

    void revokeAll(UUID accountId) {
        lockAccounts(List.of(accountId));
        jdbc.sql("""
                UPDATE identity_session SET revoked_at = statement_timestamp()
                WHERE account_id = :account AND revoked_at IS NULL
                """).param("account", accountId).update();
        events.publishEvent(new Revoked(accountId, null));
    }

    void set(HttpServletResponse response, Issued issued) {
        cookie(response, SESSION, issued.token(), null);
        cookie(response, CSRF, issued.csrf(), null);
    }

    String csrf(HttpServletRequest request, HttpServletResponse response) {
        Principal principal = principal(request);
        String csrf = csrfToken(request);
        if (principal != null && validCsrf(csrf, principal.csrfHash())) {
            return csrf;
        }
        // A delayed guest or revoked-session GET must never replace authenticated cookies from a newer login.
        String guest = cookie(request, GUEST_CSRF);
        return IdentityToken.valid(guest) ? guest : newGuestCsrf(response);
    }

    String clear(HttpServletResponse response) {
        cookie(response, SESSION, "", Duration.ZERO);
        cookie(response, CSRF, "", Duration.ZERO);
        return newGuestCsrf(response);
    }

    private String newGuestCsrf(HttpServletResponse response) {
        String csrf = IdentityToken.create();
        cookie(response, GUEST_CSRF, csrf, null);
        return csrf;
    }

    boolean allowsWrite(HttpServletRequest request) {
        String submitted = request.getHeader("X-CSRF-Token");
        String csrf = csrfToken(request);
        Principal principal = principal(request);
        if (principal != null) {
            return validCsrf(csrf, principal.csrfHash()) && validCsrf(submitted, principal.csrfHash());
        }
        String guest = cookie(request, GUEST_CSRF);
        if (!IdentityToken.valid(guest) || !validCsrf(submitted, IdentityToken.digest(guest))) return false;
        if (sessionToken(request) == null) return true;
        String path = request.getServletPath();
        return List.of("/session/register","/session/login","/session/demo","/session/recover").stream()
                .anyMatch(action -> path.equals(IdentitySettings.API + action));
    }

    private static boolean validCsrf(String submitted, byte[] hash) {
        return IdentityToken.valid(submitted) && java.security.MessageDigest.isEqual(IdentityToken.digest(submitted), hash);
    }

    private String sessionToken(HttpServletRequest request) {
        return cookie(request, SESSION);
    }

    private String csrfToken(HttpServletRequest request) {
        return cookie(request, CSRF);
    }

    private String cookie(HttpServletRequest request, String key) {
        if (request.getCookies() == null) {
            return null;
        }
        String name = name(key);
        String value = null;
        for (Cookie cookie : request.getCookies()) {
            if (name.equals(cookie.getName())) {
                if (value != null) {
                    return "";
                }
                value = cookie.getValue();
            }
        }
        return value;
    }

    private void cookie(HttpServletResponse response, String key, String value, Duration maxAge) {
        ResponseCookie.ResponseCookieBuilder builder = ResponseCookie.from(name(key), value)
                .httpOnly(true).secure(settings.secure).sameSite("Lax").path("/");
        if (maxAge != null) {
            builder.maxAge(maxAge);
        }
        response.addHeader(HttpHeaders.SET_COOKIE, builder.build().toString());
    }

    private String name(String key) {
        return settings.secure ? "__Host-" + key : key;
    }

    record Issued(UUID accountId, String token, String csrf) {}
    record Principal(UUID accountId, byte[] hash, byte[] csrfHash, boolean needsTouch) {}
    record Revoked(UUID accountId, byte[] hash) {
        boolean matches(Principal principal) {
            return accountId.equals(principal.accountId()) && (hash == null || Arrays.equals(hash, principal.hash()));
        }
    }
}
