package com.campustrade.next.trust;

import com.campustrade.next.identity.IdentityService;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

@Component
class TrustCasesAccess {
    static final String RULE = "trust-v1";
    final JdbcTemplate db;
    final IdentityService identity;
    private final ObjectMapper json;

    TrustCasesAccess(JdbcTemplate db, IdentityService identity, ObjectMapper json) {
        this.db = db;
        this.identity = identity;
        this.json = json;
    }

    record Parties(UUID trade, UUID buyer, UUID seller, UUID listing, UUID room) {
        boolean contains(UUID actor) { return buyer.equals(actor) || seller.equals(actor); }
        UUID counterpart(UUID actor) { return buyer.equals(actor) ? seller : buyer; }
        String role(UUID person) { return buyer.equals(person) ? "BUYER" : "SELLER"; }
    }

    record Ack(UUID id, long version, String state, UUID requestId) {}
    record Command(UUID actor, String family, String key, byte[] fingerprint, UUID cause) {}

    UUID actor(HttpServletRequest request) { return identity.requireUser(request); }

    void verify(HttpServletRequest request, UUID actor) {
        if (!actor.equals(identity.requireCurrentUser(request))) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
    }

    void guardActor(HttpServletRequest request, UUID actor) {
        db.queryForList("SELECT id FROM account WHERE id=? FOR SHARE", UUID.class, actor);
        verify(request, actor);
    }

    Parties guardTrade(UUID trade, UUID actor, HttpServletRequest request, boolean participantOnly) {
        Parties p = db.query("SELECT buyer_id,seller_id,listing_id,room_id FROM trade WHERE id=?", r -> {
            if (!r.next()) throw absent();
            return new Parties(trade, r.getObject(1,UUID.class), r.getObject(2,UUID.class),
                    r.getObject(3,UUID.class), r.getObject(4,UUID.class));
        }, trade);
        if (participantOnly && !p.contains(actor)) throw absent();
        // The same guard order as trades, blocks and staff grant changes. A disabled counterparty
        // can still be the subject of a historical case.
        db.queryForList("SELECT id FROM account WHERE id IN (?,?,?) ORDER BY id FOR NO KEY UPDATE",
                UUID.class, p.buyer(), p.seller(), actor);
        db.queryForList("SELECT id FROM listing WHERE id=? FOR SHARE", UUID.class, p.listing());
        db.queryForList("SELECT id FROM trade WHERE id=? FOR NO KEY UPDATE", UUID.class, trade);
        if (request != null) verify(request, actor);
        return p;
    }

    Command command(UUID actor, String family, String key, UUID resource, long expected, Object normalized) {
        if (key == null || !key.matches("[a-zA-Z0-9_-]{8,128}")) throw invalid("Invalid command key.");
        String envelope = "POST\n" + family + "\n1\n" + resource + "\n" + expected + "\n" + json.writeValueAsString(normalized);
        try {
            return new Command(actor, family, key, MessageDigest.getInstance("SHA-256")
                    .digest(envelope.getBytes(StandardCharsets.UTF_8)), UUID.randomUUID());
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    Ack prior(Command c) {
        return db.query("SELECT * FROM trust_case_command WHERE actor_id=? AND family=? AND key=?", r -> {
            if (!r.next()) return null;
            if (!Arrays.equals(r.getBytes("fingerprint"), c.fingerprint())) throw conflict("This key was used for different terms.");
            return new Ack(r.getObject("result_id", UUID.class), r.getLong("result_version"),
                    r.getString("result_state"), r.getObject("request_id", UUID.class));
        }, c.actor(), c.family(), c.key());
    }

    Ack finish(Command c, UUID id, long version, String state) {
        db.update("""
                INSERT INTO trust_case_command(actor_id,family,key,fingerprint,result_id,result_version,result_state,request_id)
                VALUES (?,?,?,?,?,?,?,?)
                """, c.actor(), c.family(), c.key(), c.fingerprint(), id, version, state, c.cause());
        return new Ack(id, version, state, c.cause());
    }

    void notice(Parties p, UUID recipient, UUID eventId, String type, UUID cause, OffsetDateTime time) {
        db.query("""
                WITH item AS (
                    INSERT INTO inbox_item(recipient_id,event_id,event_type,room_id,created_at)
                    SELECT id,?,?,?,? FROM account WHERE id=? AND active
                    ON CONFLICT (recipient_id,event_id) DO NOTHING RETURNING id
                )
                SELECT communication_write_change(?, ?, ?, 'inbox', item.id, 1, ?, ?, ?, NULL, item.id) FROM item
                """, r -> null, eventId, type, p.room(), time, recipient, recipient, eventId, type, cause, p.room(), time);
    }

    OffsetDateTime now() { return db.queryForObject("SELECT clock_timestamp()", OffsetDateTime.class); }

    static String choice(String value, Set<String> allowed, String label) {
        if (value == null || !allowed.contains(value)) throw invalid("Choose a valid " + label + ".");
        return value;
    }

    static String text(String value, int min, int max, String label) {
        String cleaned = value == null ? "" : value.strip();
        int length = cleaned.codePointCount(0, cleaned.length());
        if (length < min || length > max || cleaned.indexOf('\0') >= 0) throw invalid("Check the length of " + label + ".");
        return cleaned.isEmpty() ? null : cleaned;
    }

    static long revision(String header) {
        if (header != null && header.matches("\"[0-9]{1,18}\"|[0-9]{1,18}")) return Long.parseLong(header.replace("\"", ""));
        throw invalid("Invalid record version.");
    }

    static void requireVersion(long expected, long actual) {
        if (expected != actual) throw new ResponseStatusException(HttpStatus.PRECONDITION_FAILED, "This record changed. Refresh it and try again.");
    }

    static ResponseStatusException invalid(String message) { return new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, message); }
    static ResponseStatusException absent() { return new ResponseStatusException(HttpStatus.NOT_FOUND, "This record is unavailable."); }
    static ResponseStatusException conflict(String message) { return new ResponseStatusException(HttpStatus.CONFLICT, message); }
    static ResponseStatusException forbidden(String message) { return new ResponseStatusException(HttpStatus.FORBIDDEN, message); }
}
