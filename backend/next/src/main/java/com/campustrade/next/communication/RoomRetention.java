package com.campustrade.next.communication;

import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

@Component
class RoomRetention {
    private static final String ROOM_DUE = """
            r.last_message_at < statement_timestamp() - interval '180 days'
            AND NOT EXISTS (SELECT 1 FROM trade t WHERE t.room_id = r.id
                AND t.state IN ('RESERVED','LEGACY_PENDING_CONFIRM','HANDOFF_REPORTED'))
            AND NOT EXISTS (SELECT 1 FROM trade t JOIN trade_dispute d ON d.trade_id = t.id
                WHERE t.room_id = r.id AND d.state = 'OPEN')
            AND NOT EXISTS (SELECT 1 FROM deal_offer o LEFT JOIN deal_offer_event e ON e.offer_id = o.id
                WHERE o.room_id = r.id AND greatest(o.created_at, e.occurred_at)
                    >= statement_timestamp() - interval '180 days')
            AND NOT EXISTS (SELECT 1 FROM trade t LEFT JOIN trade_event e ON e.trade_id = t.id
                AND e.event_type IN ('TradeCancelled.v1','TradeExpired.v1','TradeCompleted.v1')
                WHERE t.room_id = r.id AND coalesce(e.occurred_at, t.completed_at, t.reserved_at)
                    >= statement_timestamp() - interval '180 days')
            """;

    private final JdbcTemplate jdbc;
    private final TransactionTemplate transactions;
    private final RoomAccess access;
    private final RoomChanges changes;

    RoomRetention(JdbcTemplate jdbc, TransactionTemplate transactions, RoomAccess access, RoomChanges changes) {
        this.jdbc = jdbc;
        this.transactions = transactions;
        this.access = access;
        this.changes = changes;
    }

    @Scheduled(fixedDelay = 3_600_000, initialDelay = 60_000)
    void redactRooms() {
        List<Target> rooms = jdbc.query("""
                SELECT r.id, r.listing_id, r.buyer_id, r.seller_id FROM deal_room r WHERE
                """ + ROOM_DUE + """
                AND EXISTS (SELECT 1 FROM room_message m WHERE m.room_id = r.id AND m.redacted_at IS NULL)
                ORDER BY r.last_message_at, r.id LIMIT 40
                """, (row, index) -> new Target(row.getObject(1, UUID.class), row.getObject(2, UUID.class),
                row.getObject(3, UUID.class), row.getObject(4, UUID.class)));
        for (Target room : rooms) {
            transactions.executeWithoutResult(status -> redact(room));
        }
    }

    @Scheduled(fixedDelay = 3_600_000, initialDelay = 60_000)
    void prune() {
        List<UUID> accounts = jdbc.queryForList("""
                SELECT DISTINCT account_id FROM recipient_change WHERE recorded_at < statement_timestamp() - interval '30 days'
                ORDER BY account_id LIMIT 100
                """, UUID.class);
        for (UUID account : accounts) {
            transactions.executeWithoutResult(status -> pruneStream(account));
        }
        jdbc.update("""
                DELETE FROM inbox_item WHERE id IN (
                    SELECT i.id FROM inbox_item i WHERE i.created_at < statement_timestamp() - interval '180 days'
                      AND NOT EXISTS (SELECT 1 FROM recipient_change c WHERE c.inbox_id = i.id)
                    ORDER BY i.created_at, i.id LIMIT 500 FOR UPDATE SKIP LOCKED)
                """);
        jdbc.update("""
                DELETE FROM communication_command WHERE (actor_id, family, key) IN (
                    SELECT actor_id, family, key FROM communication_command
                    WHERE created_at < statement_timestamp() - interval '30 days' ORDER BY created_at LIMIT 1000)
                """);
    }

    private void redact(Target room) {
        // No account lock is needed for retention. Listing/room still serialize with trade commands and media attachment.
        access.lockListing(room.listing());
        List<Long> due = jdbc.queryForList("SELECT r.head_sequence FROM deal_room r WHERE r.id = ? AND "
                + ROOM_DUE + " FOR NO KEY UPDATE", Long.class, room.id());
        if (due.isEmpty()) return;
        int redacted = jdbc.update("""
                WITH retiring AS (
                    SELECT id, attachment_id FROM room_message WHERE room_id = ? AND redacted_at IS NULL
                    ORDER BY sequence LIMIT 500
                ), attachments AS (
                    UPDATE room_media SET state = 'discarded' WHERE id IN (SELECT attachment_id FROM retiring)
                )
                UPDATE room_message SET text = NULL, attachment_id = NULL, redacted_at = clock_timestamp()
                WHERE id IN (SELECT id FROM retiring)
                """, room.id());
        if (redacted > 0) {
            UUID event = UUID.randomUUID();
            changes.lockRecipients(room.buyer(), room.seller());
            changes.room(room.buyer(), event, "RoomHistoryRedacted.v1", null, room.id(), due.getFirst(), null);
            changes.room(room.seller(), event, "RoomHistoryRedacted.v1", null, room.id(), due.getFirst(), null);
        }
    }

    private void pruneStream(UUID account) {
        Stream stream = jdbc.queryForObject("""
                SELECT head_sequence, retained_through FROM recipient_stream WHERE account_id = ? FOR UPDATE
                """, (row, index) -> new Stream(row.getLong(1), row.getLong(2)), account);
        long stop = jdbc.queryForObject("""
                SELECT coalesce(min(sequence) - 1, ?) FROM recipient_change
                WHERE account_id = ? AND recorded_at >= statement_timestamp() - interval '30 days'
                """, Long.class, stream.head(), account);
        stop = Math.min(stop, stream.floor() + 1000);
        if (stop <= stream.floor()) return;
        jdbc.update("DELETE FROM recipient_change WHERE account_id = ? AND sequence <= ?", account, stop);
        jdbc.update("UPDATE recipient_stream SET retained_through = ? WHERE account_id = ?", stop, account);
    }

    private record Target(UUID id, UUID listing, UUID buyer, UUID seller) {}
    private record Stream(long head, long floor) {}
}
