package com.campustrade.next.trade;

import static com.campustrade.next.trade.TradeData.*;
import static com.campustrade.next.trade.TradeHttp.conflict;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.HexFormat;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

@Component
class TradeReceipts {
    private final JdbcTemplate db;
    private final ObjectMapper json;

    TradeReceipts(JdbcTemplate db, ObjectMapper json) {
        this.db = db;
        this.json = json;
    }

    record Command(UUID actor, String family, String key, String fingerprint, String v3Fingerprint, UUID requestId) {}

    Command command(UUID actor, String family, String key, UUID resource, long expected, String v3Fingerprint, Object body) {
        if (!key.matches("[A-Za-z0-9_-]{8,128}")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid idempotency key.");
        }
        String request = "POST\n" + family + "\n1\n" + resource + "\n" + expected + "\n" + json.writeValueAsString(body);
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(request.getBytes(StandardCharsets.UTF_8));
            return new Command(actor, family, key, HexFormat.of().formatHex(digest), v3Fingerprint, UUID.randomUUID());
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException(exception);
        }
    }

    <T> T prior(Command command, Class<T> type) {
        // Every command holds its actor's account guard, including keys reused across different listings.
        db.query("SELECT trade_forget_expired_receipt(?,?,?)", result -> null,
                command.actor(), command.family(), command.key());
        return db.query("SELECT fingerprint,response,request_id FROM trade_command_receipt WHERE actor_id=? AND command=? AND key=?",
                rows -> {
                    if (!rows.next()) return null;
                    String previous = rows.getString("fingerprint");
                    boolean v3 = previous.equals(command.v3Fingerprint());
                    if (!previous.equals(command.fingerprint()) && !v3) {
                        throw conflict("This key was used for different terms.");
                    }
                    String response = rows.getString("response");
                    if (v3 && type == Card.class) {
                        LegacyCard old = json.readValue(response, LegacyCard.class);
                        return type.cast(old.upgrade(rows.getObject("request_id", UUID.class)));
                    }
                    return json.readValue(response, type);
                }, command.actor(), command.family(), command.key());
    }

    private record LegacyCard(UUID id, UUID listingId, String title, long amountMinor, String currency, OfferState state,
                              long revision, Side side, Instant expiresAt, UUID tradeId, Instant reservationDeadline) {
        Card upgrade(UUID requestId) {
            // Offers rehydrates room, versioned terms and current authorization from the canonical row.
            return new Card(id, listingId, title, amountMinor, currency, state, revision, side, expiresAt, tradeId,
                    reservationDeadline, null, null, 0, null, null, java.util.List.of(), 0,
                    tradeId == null ? null : State.RESERVED, requestId, null);
        }
    }

    <T> T remember(Command command, UUID offer, UUID trade, T response) {
        db.update("""
                INSERT INTO trade_command_receipt(actor_id,command,key,fingerprint,response,offer_id,trade_id,request_id)
                VALUES (?,?,?,?,?,?,?,?)
                """, command.actor(), command.family(), command.key(), command.fingerprint(), json.writeValueAsString(response),
                offer, trade, command.requestId());
        return response;
    }

    void prune() {
        db.query("SELECT trade_prune_receipts()", rows -> null);
    }
}
