package com.campustrade.next.identity;

import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.util.Locale;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class Credentials {
    private static final Pattern EMAIL = Pattern.compile("[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\\.[a-z0-9-]+)+");
    private final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder(12);
    private final String dummyHash = encoder.encode(IdentityToken.create());
    private final JdbcClient jdbc;
    private final IdentitySettings settings;
    private final IdentityService identity;
    private final BrowserSessions sessions;
    private final ApplicationEventPublisher events;

    Credentials(JdbcClient jdbc, IdentitySettings settings, IdentityService identity, BrowserSessions sessions,
                ApplicationEventPublisher events) {
        this.jdbc = jdbc;
        this.settings = settings;
        this.identity = identity;
        this.sessions = sessions;
        this.events = events;
    }

    @Transactional
    public BrowserSessions.Issued register(String email, String password, String displayName,
                                            BrowserSessions.Principal previous) {
        if (settings.demo && !email.endsWith(".invalid")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Use a synthetic address ending in .invalid");
        }
        UUID id = UUID.randomUUID();
        String alias = alias(displayName);
        String hash = encode(password);
        jdbc.sql("INSERT INTO account(id, display_name, demo) VALUES (:id, :alias, :demo)")
                .param("id", id).param("alias", alias).param("demo", settings.demo).update();
        int inserted = jdbc.sql("""
                INSERT INTO credential(account_id, email, password_hash) VALUES (:id, :email, :hash)
                ON CONFLICT (email) DO NOTHING
                """).param("id", id).param("email", email).param("hash", hash).update();
        if (inserted == 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Account could not be created with these details");
        }
        return rotate(id, previous);
    }

    @Transactional
    public BrowserSessions.Issued login(String email, String password, BrowserSessions.Principal previous) {
        if (!validPassword(password)) {
            throw unauthorized();
        }
        UUID id = jdbc.sql("""
                SELECT a.id FROM credential c JOIN account a ON a.id = c.account_id
                WHERE c.email = :email AND a.demo = :demo
                """).param("email", email).param("demo", settings.demo).query(UUID.class).optional().orElse(null);
        if (id != null) {
            sessions.lockForRotation(id, previous);
        }
        // A fresh snapshot after the account lock observes any password reset that won the lock.
        Secret secret = id == null ? null : jdbc.sql("""
                SELECT a.active, c.password_hash FROM credential c JOIN account a ON a.id = c.account_id
                WHERE a.id = :id
                """).param("id", id).query(Secret.class).single();
        String hash = secret == null ? dummyHash : secret.passwordHash();
        if (!encoder.matches(password, hash) || secret == null || !secret.active()) {
            throw unauthorized();
        }
        return rotate(id, previous);
    }

    @Transactional
    public BrowserSessions.Issued demo(String role, BrowserSessions.Principal previous) {
        UUID id = DemoIdentities.account(role);
        if (!settings.demo || id == null) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        sessions.lockForRotation(id, previous);
        return rotate(id, previous);
    }

    private BrowserSessions.Issued rotate(UUID id, BrowserSessions.Principal previous) {
        BrowserSessions.Issued issued = sessions.issue(id);
        sessions.revoke(previous, false);
        return issued;
    }

    @Transactional
    public RecoveryCode createRecovery(UUID id) {
        identity.lockAccounts(id);
        identity.verifyActor(id);
        jdbc.sql("""
                UPDATE identity_recovery SET used_at = statement_timestamp()
                WHERE account_id = :id AND used_at IS NULL
                """).param("id", id).update();
        String code = IdentityToken.create();
        OffsetDateTime expiresAt = jdbc.sql("""
                INSERT INTO identity_recovery(token_hash, account_id, expires_at)
                SELECT :hash, id, statement_timestamp() +
                    CASE WHEN principal_kind = 'staff' THEN INTERVAL '15 minutes' ELSE INTERVAL '24 hours' END
                FROM account WHERE id = :id
                RETURNING expires_at
                """).param("hash", IdentityToken.digest(code)).param("id", id)
                .query((rs, row) -> rs.getObject(1, OffsetDateTime.class)).single();
        return new RecoveryCode(code, expiresAt);
    }

    @Transactional
    public void recover(String code, String password) {
        if (!IdentityToken.valid(code)) {
            throw invalidRecovery();
        }
        byte[] hash = IdentityToken.digest(code);
        UUID account = jdbc.sql("""
                SELECT r.account_id FROM identity_recovery r JOIN account a ON a.id = r.account_id
                WHERE r.token_hash = :hash AND a.demo = :demo AND a.active
                    AND r.expires_at > statement_timestamp() AND r.used_at IS NULL
                """).param("hash", hash).param("demo", settings.demo).query(UUID.class)
                .optional().orElseThrow(Credentials::invalidRecovery);
        identity.lockAccounts(account);
        int consumed = jdbc.sql("""
                UPDATE identity_recovery SET used_at = statement_timestamp()
                WHERE token_hash = :hash AND expires_at > statement_timestamp() AND used_at IS NULL
                """).param("hash", hash).update();
        if (consumed == 0) {
            throw invalidRecovery();
        }
        jdbc.sql("""
                UPDATE credential SET password_hash = :password, updated_at = statement_timestamp()
                WHERE account_id = :account
                """).param("account", account).param("password", encode(password)).update();
        sessions.revokeAll(account);
    }

    @Transactional
    public void disable(UUID account) {
        identity.lockAccounts(account);
        identity.verifyActor(account);
        jdbc.sql("UPDATE account SET active = false WHERE id = :account").param("account", account).update();
        events.publishEvent(new BrowserSessions.Revoked(account, null));
    }

    static String email(String raw) {
        String email = raw == null ? "" : raw.strip().toLowerCase(Locale.ROOT);
        if (email.length() > 254 || !EMAIL.matcher(email).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid email");
        }
        return email;
    }

    static String alias(String raw) {
        String value = raw == null ? "" : raw.strip();
        int length = value.codePointCount(0, value.length());
        if (length < 2 || length > 48 || value.codePoints().anyMatch(Character::isISOControl)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a display name of 2–48 characters");
        }
        return value;
    }

    String encode(String password) {
        if (!validPassword(password)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Use a password of 12–72 UTF-8 bytes");
        }
        return encoder.encode(password);
    }

    private static boolean validPassword(String password) {
        return password != null && password.length() >= 12 && password.length() <= 72
                && password.getBytes(StandardCharsets.UTF_8).length <= 72 && password.indexOf(0) == -1;
    }

    static ResponseStatusException unauthorized() {
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Check your sign-in details");
    }

    private static ResponseStatusException invalidRecovery() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "This recovery code is invalid or expired");
    }

    private record Secret(boolean active, String passwordHash) {}
    public record RecoveryCode(String code, OffsetDateTime expiresAt) {}
}
