package com.campustrade.next.communication;

import com.campustrade.next.identity.IdentitySockets;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

@Component
class RoomDispatch {
    private final JdbcTemplate jdbc;
    private final TransactionTemplate transactions;
    private final IdentitySockets sockets;

    RoomDispatch(JdbcTemplate jdbc, TransactionTemplate transactions, IdentitySockets sockets) {
        this.jdbc = jdbc;
        this.transactions = transactions;
        this.sockets = sockets;
    }

    @Scheduled(fixedDelayString = "${CTNEXT_ROOM_DISPATCH_DELAY_MS:500}",
            initialDelayString = "${CTNEXT_ROOM_DISPATCH_INITIAL_DELAY_MS:500}")
    void dispatch() {
        jdbc.update("""
                WITH expired AS (
                    SELECT account_id, sequence FROM communication_outbox WHERE state = 'pending' AND attempts >= 8
                      AND (lease_until IS NULL OR lease_until <= statement_timestamp())
                    ORDER BY next_attempt_at, account_id, sequence LIMIT 40 FOR UPDATE SKIP LOCKED
                ), dead AS (
                    UPDATE communication_outbox o SET state = 'dead', lease_id = NULL, lease_until = NULL,
                        last_error = 'dispatch retry limit'
                    FROM expired e WHERE (o.account_id, o.sequence) = (e.account_id, e.sequence)
                    RETURNING o.account_id, o.sequence
                )
                INSERT INTO communication_outbox_audit(account_id, sequence, action)
                    SELECT account_id, sequence, 'dead' FROM dead
                """);
        UUID lease = UUID.randomUUID();
        List<Job> jobs = jdbc.query("""
                WITH scheduled AS (
                    SELECT account_id, sequence FROM communication_outbox WHERE state = 'pending' AND attempts < 8
                      AND next_attempt_at <= statement_timestamp()
                      AND (lease_until IS NULL OR lease_until <= statement_timestamp())
                    ORDER BY next_attempt_at, account_id, sequence LIMIT 40 FOR UPDATE SKIP LOCKED
                )
                UPDATE communication_outbox o SET lease_id = ?, lease_until = clock_timestamp() + interval '2 minutes',
                    attempts = attempts + 1
                FROM scheduled s WHERE (o.account_id, o.sequence) = (s.account_id, s.sequence)
                RETURNING o.account_id, o.sequence
                """, (row, index) -> new Job(row.getObject("account_id", UUID.class), row.getLong("sequence")), lease);
        for (Job job : jobs) deliver(lease, job);
    }

    private void deliver(UUID lease, Job job) {
        try {
            transactions.executeWithoutResult(status -> {
                // Session rotations, revocations and block changes lock this same account row.
                jdbc.queryForList("SELECT id FROM account WHERE id = ? FOR SHARE", UUID.class, job.recipient());
                Boolean visible = jdbc.queryForObject("""
                        SELECT EXISTS (SELECT 1 FROM recipient_change c JOIN communication_outbox o USING (account_id, sequence)
                            WHERE c.account_id = ? AND c.sequence = ? AND o.lease_id = ?
                              AND o.lease_until > statement_timestamp() AND communication_change_visible(c))
                        """, Boolean.class, job.recipient(), job.sequence(), lease);
                if (Boolean.TRUE.equals(visible)) sockets.hintChanges(job.recipient());
            });
            jdbc.update("""
                    UPDATE communication_outbox SET state = 'dispatched', delivered_at = clock_timestamp(),
                        lease_id = NULL, lease_until = NULL, last_error = NULL
                    WHERE account_id = ? AND sequence = ? AND lease_id = ?
                    """, job.recipient(), job.sequence(), lease);
        } catch (RuntimeException unavailable) {
            // A crash before this update also recovers naturally at lease expiry.
            jdbc.update("""
                    UPDATE communication_outbox SET lease_id = NULL, lease_until = NULL,
                        next_attempt_at = clock_timestamp() + least(300, 1 << least(attempts, 8)) * interval '1 second',
                        last_error = 'dispatch unavailable'
                    WHERE account_id = ? AND sequence = ? AND lease_id = ?
                    """, job.recipient(), job.sequence(), lease);
        }
    }

    private record Job(UUID recipient, long sequence) {}
}
