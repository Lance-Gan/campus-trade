package com.campustrade.next.discovery;

import static com.campustrade.next.discovery.WantMatches.MATCH_COLUMNS;
import static com.campustrade.next.discovery.WantMatches.RANK;
import static com.campustrade.next.discovery.WantRequests.instant;

import com.campustrade.next.discovery.WantData.Alert;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class WantAlerts {
    private static final String AFFILIATION_EPOCHS = """
            LEFT JOIN membership buyer_affiliation ON l.scope = 'campus'
                AND buyer_affiliation.account_id = %s AND buyer_affiliation.community_id = l.community_id
            LEFT JOIN membership seller_affiliation ON l.scope = 'campus'
                AND seller_affiliation.account_id = l.owner_id AND seller_affiliation.community_id = l.community_id
            """;
    private final JdbcTemplate jdbc;

    WantAlerts(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    List<Alert> list(UUID actor) {
        // In-app digests have no external delivery. The read is the delivery point and must rejoin current authority.
        return jdbc.query("SELECT r.id AS request_id, r.title AS request_title, a.created_at AS matched_at, "
                + MATCH_COLUMNS + """
                FROM want_request r
                JOIN want_match_alert a ON a.request_id = r.id AND a.request_revision = r.revision
                CROSS JOIN LATERAL want_eligible_listings(r, NULL, a.listing_id) m
                JOIN listing l ON l.id = m.listing_id AND l.revision = a.listing_revision
                JOIN pickup_zone z ON z.id = l.pickup_zone_id
                """ + AFFILIATION_EPOCHS.formatted("r.buyer_id") + """
                WHERE r.buyer_id = ? AND r.alerts_enabled AND want_request_active(r)
                    AND m.listing_revision = a.listing_revision
                    AND ((l.scope = 'public' AND a.buyer_access_epoch IS NULL) OR (a.buyer_access_epoch = buyer_affiliation.access_epoch
                        AND a.seller_access_epoch = seller_affiliation.access_epoch))
                ORDER BY a.created_at DESC, r.id, l.id LIMIT 60
                """, (row, index) -> new Alert(row.getObject("request_id", UUID.class), row.getString("request_title"),
                WantMatches.match(row), instant(row, "matched_at")), actor);
    }

    @Transactional
    @Scheduled(fixedDelay = 5_000, initialDelay = 5_000)
    void collect() {
        jdbc.update("""
                WITH due AS MATERIALIZED (
                    SELECT r AS request FROM want_request r WHERE r.next_digest_at <= statement_timestamp()
                    ORDER BY r.next_digest_at, r.id LIMIT 20 FOR NO KEY UPDATE SKIP LOCKED
                ), recorded AS (
                    INSERT INTO want_match_alert(request_id, request_revision, listing_id, listing_revision,
                        buyer_access_epoch, seller_access_epoch)
                    SELECT (due.request).id, (due.request).revision, candidate.listing_id, candidate.listing_revision,
                        candidate.buyer_epoch, candidate.seller_epoch
                    FROM due CROSS JOIN LATERAL (
                        SELECT m.listing_id, m.listing_revision, buyer_affiliation.access_epoch AS buyer_epoch,
                            seller_affiliation.access_epoch AS seller_epoch
                        FROM want_eligible_listings(due.request) m
                        JOIN listing l ON l.id = m.listing_id AND l.revision = m.listing_revision
                """ + AFFILIATION_EPOCHS.formatted("(due.request).buyer_id") + """
                        WHERE (l.scope = 'public' OR (buyer_affiliation.access_epoch IS NOT NULL
                            AND seller_affiliation.access_epoch IS NOT NULL))
                        AND NOT EXISTS (SELECT 1 FROM want_match_alert existing
                            WHERE existing.request_id = (due.request).id AND existing.listing_id = m.listing_id
                                AND existing.listing_revision = m.listing_revision)
                        ORDER BY
                """ + RANK + """
                        LIMIT 30
                    ) candidate
                    WHERE (due.request).alerts_enabled AND want_request_active(due.request)
                    ON CONFLICT (request_id, listing_id, listing_revision) DO NOTHING
                )
                UPDATE want_request r SET next_digest_at = CASE WHEN want_request_active(due.request)
                    THEN statement_timestamp() + interval '15 minutes' END
                FROM due WHERE r.id = (due.request).id
                """);
    }
}
