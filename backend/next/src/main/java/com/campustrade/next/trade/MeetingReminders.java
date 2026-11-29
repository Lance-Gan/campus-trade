package com.campustrade.next.trade;

import static com.campustrade.next.trade.TradeHttp.conflict;
import static com.campustrade.next.trade.TradeHttp.forbidden;

import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

@Service
class MeetingReminders {
    private static final Logger LOG = LoggerFactory.getLogger(MeetingReminders.class);
    private static final String ELIGIBLE_APPOINTMENT = """
            m.status = 'CONFIRMED' AND m.starts_at > statement_timestamp()
            AND trade_meeting_reminder_permitted(t, r)
            """;
    private static final String DUE = ELIGIBLE_APPOINTMENT + """
            AND m.starts_at <= statement_timestamp() + interval '1 hour'
            AND m.confirmed_at < m.starts_at - interval '1 hour'
            AND p.event_id IS NULL AND p.cancelled_at IS NULL
            AND (p.permission_until IS NULL OR p.permission_until > statement_timestamp())
            """;

    private final TradeStore store;
    private final JdbcTemplate db;
    private final TransactionTemplate transactions;

    MeetingReminders(TradeStore store, JdbcTemplate db, TransactionTemplate transactions) {
        this.store = store;
        this.db = db;
        this.transactions = transactions;
    }

    record Preference(Long meetingRevision, boolean enabled, boolean canEnable, boolean canDisable, boolean sent) {}

    Preference read(HttpServletRequest request, UUID trade) {
        return store.read(request, actor -> {
            store.tradeParties(trade, actor);
            return preference(trade, actor);
        });
    }

    @Transactional
    Preference update(HttpServletRequest request, UUID id, long expectedRevision, boolean enabled) {
        UUID actor = store.actor(request);
        var parties = store.tradeParties(id, actor);
        store.locks(parties);
        store.lockTrade(id, parties);
        store.reauthorize(actor, request);
        Preference current = preference(id, actor);
        if (current.meetingRevision() == null) throw forbidden();
        if (current.meetingRevision() != expectedRevision) throw conflict("This confirmed pickup has changed.");
        if (current.enabled() == enabled) return current;
        if (enabled) {
            if (!current.canEnable()) throw conflict("Reminders can be scheduled more than one hour before pickup.");
            int scheduled = db.update("""
                    INSERT INTO trade_meeting_reminder AS p (trade_id, meeting_revision, recipient_id, permission_until)
                    SELECT t.id, m.revision, ?,
                        CASE WHEN l.scope = 'campus' THEN
                            (SELECT min(member.expires_at) FROM membership member
                             WHERE member.community_id = l.community_id AND member.account_id IN (t.buyer_id, t.seller_id))
                        END
                    FROM trade t JOIN trade_meeting m ON m.trade_id = t.id
                    JOIN deal_room r ON r.id = t.room_id JOIN listing l ON l.id = t.listing_id
                    WHERE t.id = ? AND m.revision = ? AND m.starts_at > statement_timestamp() + interval '1 hour'
                      AND m.confirmed_at < m.starts_at - interval '1 hour' AND
                    """ + ELIGIBLE_APPOINTMENT + """
                    ON CONFLICT (trade_id, meeting_revision, recipient_id, kind)
                    DO UPDATE SET cancelled_at = NULL, opted_in_at = EXCLUDED.opted_in_at,
                        permission_until = EXCLUDED.permission_until
                    WHERE p.event_id IS NULL
                    """, actor, id, expectedRevision);
            if (scheduled == 0) throw conflict("The reminder could no longer be scheduled for this pickup.");
        } else {
            db.update("""
                    UPDATE trade_meeting_reminder SET cancelled_at = statement_timestamp()
                    WHERE trade_id = ? AND meeting_revision = ? AND recipient_id = ? AND cancelled_at IS NULL
                    """, id, expectedRevision, actor);
        }
        return preference(id, actor);
    }

    private Preference preference(UUID trade, UUID actor) {
        return db.query("""
                SELECT m.revision, p.cancelled_at IS NULL AND p.opted_in_at IS NOT NULL
                    AND (p.permission_until IS NULL OR p.permission_until > statement_timestamp()) AS enabled,
                    p.event_id IS NOT NULL AS sent,
                    m.confirmed_at < m.starts_at - interval '1 hour'
                    AND m.starts_at > statement_timestamp() + interval '1 hour' AS has_time
                FROM trade t JOIN trade_meeting m ON m.trade_id = t.id JOIN deal_room r ON r.id = t.room_id
                LEFT JOIN trade_meeting_reminder p
                  ON (p.trade_id, p.meeting_revision, p.recipient_id) = (m.trade_id, m.revision, ?)
                WHERE t.id = ? AND
                """ + ELIGIBLE_APPOINTMENT, rows -> {
            if (!rows.next()) return new Preference(null, false, false, false, false);
            boolean enabled = rows.getBoolean("enabled");
            boolean sent = rows.getBoolean("sent");
            return new Preference(rows.getLong("revision"), enabled, !enabled && !sent && rows.getBoolean("has_time"),
                    enabled, sent && enabled);
        }, actor, trade);
    }

    @Scheduled(fixedDelay = 5000)
    void process() {
        List<UUID> due = db.queryForList("""
                SELECT m.trade_id
                FROM trade_meeting m JOIN trade t ON t.id = m.trade_id JOIN deal_room r ON r.id = t.room_id
                WHERE EXISTS (SELECT 1 FROM trade_meeting_reminder p
                    WHERE (p.trade_id, p.meeting_revision) = (m.trade_id, m.revision) AND
                """ + DUE + """
                )
                ORDER BY m.starts_at, m.trade_id LIMIT 32
                """, UUID.class);
        for (UUID id : due) {
            try {
                transactions.executeWithoutResult(status -> deliver(id));
            } catch (RuntimeException error) {
                LOG.warn("Meeting reminder will retry trade {} ({})", id, error.getClass().getSimpleName());
            }
        }
    }

    private void deliver(UUID id) {
        var candidate = store.trade(id, false);
        store.locks(candidate.parties());
        var trade = store.lockTrade(id, candidate.parties());
        store.lockRoom(trade.roomId());
        store.lockRecipients(trade.parties());
        // The same transaction records consent consumption, the Inbox item and
        // the existing durable recipient-stream delivery.
        db.query("""
                WITH promised AS (
                    UPDATE trade_meeting_reminder p SET event_id = gen_random_uuid()
                    FROM trade_meeting m JOIN trade t ON t.id = m.trade_id JOIN deal_room r ON r.id = t.room_id
                    WHERE t.id = ? AND (p.trade_id, p.meeting_revision) = (m.trade_id, m.revision)
                      AND p.recipient_id IN (t.buyer_id, t.seller_id) AND
                """ + DUE + """
                    RETURNING p.recipient_id, p.event_id, t.room_id, m.revision
                ), notices AS (
                    INSERT INTO inbox_item(recipient_id, event_id, event_type, room_id, created_at)
                    SELECT recipient_id, event_id, 'TradeMeetingReminder.v1', room_id, statement_timestamp()
                    FROM promised RETURNING id, event_id
                )
                SELECT communication_write_change(p.recipient_id, p.event_id, 'TradeMeetingReminder.v1',
                    'inbox', n.id, p.revision, NULL, p.room_id, statement_timestamp(), NULL, n.id)
                FROM promised p JOIN notices n USING (event_id)
                """, rows -> null, id);
    }
}
