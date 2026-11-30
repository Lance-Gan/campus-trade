package com.campustrade.next.trade;

import static com.campustrade.next.trade.TradeHttp.invalid;
import static com.campustrade.next.trade.TradeStore.instant;
import static com.campustrade.next.trade.TradeStore.timestamp;
import static com.campustrade.next.trade.TradeStore.uuid;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
class SellerCenter {
    private static final int MINIMUM_OBSERVATION_DAYS = 7;
    private static final Set<String> STAGES = Set.of("drafts", "listed", "reserved", "sold", "inactive");
    private static final String INVENTORY = """
            WITH inventory AS (
                SELECT l.id, l.title, l.price_minor, l.editorial, l.availability, l.available_until, l.updated_at,
                    CASE WHEN l.sold THEN 'sold' WHEN l.reserved THEN 'reserved'
                        WHEN l.editorial IN ('draft', 'pending', 'rejected') THEN 'drafts'
                        WHEN catalog_listing_visible(l, :seller, false) THEN 'listed' ELSE 'inactive' END AS stage
                FROM listing l WHERE l.owner_id = :seller AND l.demo = :demo
            )
            """;
    private static final String PUBLICATIONS = """
            publications AS (
                SELECT DISTINCT ON (p.listing_id) p.listing_id, p.material_revision, p.occurred_at
                FROM reporting_publication_fact p
                WHERE p.seller_id = :seller AND p.demo = :demo
                    AND p.occurred_at >= :start AND p.occurred_at < :cutoff
                ORDER BY p.listing_id, p.occurred_at, p.material_revision
            )
            """;
    private static final String TRADES = """
            trades AS (
                SELECT f.*,
                    accepted_at >= :start AND accepted_at < :cutoff AS period_acceptance,
                    completed_at >= :start AND completed_at < :cutoff AS period_completion,
                    accepted_at >= :start AND accepted_at < :cohort_end AS cohort_acceptance,
                    completed_at >= accepted_at AND completed_at < :cutoff AS observed_completion
                FROM reporting_trade_fact f
                WHERE f.seller_id = :seller AND f.demo = :demo
                    AND ((accepted_at >= :start AND accepted_at < :cutoff)
                      OR (completed_at >= :start AND completed_at < :cutoff))
            )
            """;
    private static final String RECIRCULATION = """
            recirculation AS (
                SELECT t.*, r.item_count
                FROM reporting_reuse_fact r JOIN trades t ON t.trade_id = r.trade_id AND t.completed_at = r.completed_at
                WHERE r.seller_id = :seller AND r.demo = :demo AND t.period_completion
            )
            """;
    private static final String COHORT_COMPLETION = "cohort_acceptance AND observed_completion";
    // Set-based form of TradeStore.snapshotAudience for evidence pages. The seller membership and
    // realm come from the same account scope used by every report operation.
    private static final String SNAPSHOT_AUDIENCE = """
            l.editorial NOT IN ('removed', 'hidden')
                AND b.active AND b.demo = l.demo AND b.principal_kind = 'member'
                AND catalog_area_compatible(l.pickup_zone_id, l.scope, l.community_id, l.demo)
                AND (l.scope = 'public' OR (catalog_active_member(b.id, l.community_id)
                    AND catalog_active_member(:seller, l.community_id)))
                AND NOT EXISTS (SELECT FROM account_block blocked
                    WHERE (blocked.blocker_id = b.id AND blocked.blocked_id = :seller)
                       OR (blocked.blocker_id = :seller AND blocked.blocked_id = b.id))
                AND t.snapshot->>'scope' = l.scope
                AND (l.scope = 'public' OR CASE WHEN jsonb_typeof(t.snapshot->'communityId') = 'string'
                    THEN t.snapshot->>'communityId' = l.community_id::text
                    ELSE t.snapshot->>'listingRevision' = l.material_revision::text END)
                AND CASE WHEN t.snapshot->>'pickupZoneId' IS NULL THEN true
                    WHEN t.snapshot->>'pickupZoneId' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
                    THEN catalog_area_compatible((t.snapshot->>'pickupZoneId')::uuid, l.scope, l.community_id, l.demo)
                    ELSE false END
            """;
    private static final String EVIDENCE_PAGE = """
            SELECT e.*, CASE WHEN h.trade_id IS NOT NULL THEN NULL
                WHEN e.trade_id IS NULL THEN l.title
                WHEN NOT coalesce((
            """ + SNAPSHOT_AUDIENCE + """
                ), false) THEN 'Reserved item'
                WHEN jsonb_typeof(t.snapshot->'title') = 'string' AND btrim(t.snapshot->>'title') <> '' THEN t.snapshot->>'title'
                ELSE 'Trade record' END AS title, h.trade_id IS NOT NULL AS hidden
            FROM evidence e
            LEFT JOIN listing l ON l.id = e.listing_id AND l.owner_id = :seller AND l.demo = :demo
            LEFT JOIN trade t ON t.id = e.trade_id AND t.seller_id = :seller
            LEFT JOIN account b ON b.id = t.buyer_id
            LEFT JOIN trade_history_hidden h ON h.trade_id = e.trade_id AND h.viewer_id = :seller
            """;

    record InventoryItem(UUID id, String title, Long priceMinor, String editorial, String availability,
                         Instant availableUntil, Instant updatedAt, UUID tradeId) {}
    record InventoryPage(List<InventoryItem> items, UUID nextCursor) {}
    record Report(boolean demo, Instant windowStart, Instant observationCutoff, Instant cohortEnd,
                  int minimumObservationDays, long publishedListings, long acceptedReservations, long completedTrades,
                  long cohortAccepted, long cohortCompleted, long itemsRecirculated) {}
    record Evidence(UUID id, String title, UUID listingId, UUID tradeId, Long materialRevision, Instant occurredAt,
                    Instant acceptedAt, Instant completedAt, int quantity, boolean hidden) {}
    record EvidencePage(List<Evidence> items, UUID nextCursor) {}

    private record Seller(UUID id, boolean demo, Instant now) {
        MapSqlParameterSource parameters() {
            return new MapSqlParameterSource("seller", id).addValue("demo", demo);
        }
    }

    private record Period(Seller seller, Instant start, Instant cutoff, Instant cohortEnd) {
        MapSqlParameterSource parameters() {
            return seller.parameters().addValue("start", timestamp(start)).addValue("cutoff", timestamp(cutoff))
                    .addValue("cohort_end", timestamp(cohortEnd));
        }
    }

    private enum Metric {
        PUBLISHED_LISTINGS, ACCEPTED_RESERVATIONS, COMPLETED_TRADES, COHORT_ACCEPTED, COHORT_COMPLETED, ITEMS_RECIRCULATED;

        static Metric parse(String value) {
            try {
                Metric metric = valueOf(value.toUpperCase(Locale.ROOT).replace('-', '_'));
                if (value.equals(metric.name().toLowerCase(Locale.ROOT).replace('_', '-'))) return metric;
            } catch (IllegalArgumentException ignored) {
                // Unknown metric names share the same response as missing evidence.
            }
            throw unavailable();
        }

        String evidence() {
            return switch (this) {
                case PUBLISHED_LISTINGS -> "WITH " + PUBLICATIONS + """
                        , evidence AS (
                            SELECT listing_id AS id, listing_id, NULL::uuid AS trade_id, material_revision, occurred_at,
                                NULL::timestamptz AS accepted_at, NULL::timestamptz AS completed_at, 1 AS quantity
                            FROM publications
                        )
                        """;
                case ACCEPTED_RESERVATIONS -> tradeEvidence("accepted_at", "acceptance_event_id", "period_acceptance");
                case COMPLETED_TRADES -> tradeEvidence("completed_at", "completion_event_id", "period_completion");
                case COHORT_ACCEPTED -> tradeEvidence("accepted_at", "acceptance_event_id", "cohort_acceptance");
                case COHORT_COMPLETED -> tradeEvidence("completed_at", "completion_event_id", COHORT_COMPLETION);
                case ITEMS_RECIRCULATED -> "WITH " + TRADES + ", " + RECIRCULATION + """
                        , evidence AS (
                            SELECT completion_event_id AS id, listing_id, trade_id, NULL::bigint AS material_revision,
                                completed_at AS occurred_at, accepted_at, completed_at, item_count AS quantity
                            FROM recirculation
                        )
                        """;
            };
        }

        private static String tradeEvidence(String time, String event, String predicate) {
            return "WITH " + TRADES + """
                    , evidence AS (
                        SELECT %s AS id, listing_id, trade_id, NULL::bigint AS material_revision,
                            %s AS occurred_at, CASE WHEN accepted_at < :cutoff THEN accepted_at END AS accepted_at,
                            CASE WHEN completed_at < :cutoff THEN completed_at END AS completed_at, 1 AS quantity
                        FROM trades WHERE %s
                    )
                    """.formatted(event, time, predicate);
        }
    }

    private final NamedParameterJdbcTemplate db;

    SellerCenter(NamedParameterJdbcTemplate db) {
        this.db = db;
    }

    InventoryPage inventory(UUID viewer, String stage, UUID before, int limit) {
        Seller seller = seller(viewer);
        if (!STAGES.contains(stage)) throw invalid("Unknown inventory stage.");
        var args = seller.parameters().addValue("stage", stage).addValue("limit", limit + 1);
        String cursor = "";
        if (before != null) {
            args.addValue("before", before);
            requireCursor(INVENTORY, "inventory", "id = :before AND stage = :stage", args);
            cursor = "AND (i.updated_at, i.id) < (SELECT updated_at, id FROM inventory WHERE id = :before)";
        }
        List<InventoryItem> items = db.query(INVENTORY + """
                SELECT i.*, (SELECT t.id FROM trade t
                    WHERE t.listing_id = i.id AND t.seller_id = :seller
                    AND ((i.stage = 'reserved' AND t.state IN ('RESERVED','HANDOFF_REPORTED','LEGACY_PENDING_CONFIRM'))
                        OR (i.stage = 'sold' AND t.state = 'COMPLETED'))
                    AND NOT EXISTS (SELECT FROM trade_history_hidden h WHERE h.trade_id = t.id AND h.viewer_id = :seller)
                    LIMIT 1) AS trade_id
                FROM inventory i WHERE i.stage = :stage
                """ + cursor + " ORDER BY i.updated_at DESC, i.id DESC LIMIT :limit", args, (r, n) -> new InventoryItem(
                uuid(r, "id"), r.getString("title"), r.getObject("price_minor", Long.class), r.getString("editorial"),
                r.getString("availability"), instant(r, "available_until"), instant(r, "updated_at"), uuid(r, "trade_id")));
        UUID next = items.size() > limit ? items.get(limit - 1).id() : null;
        return new InventoryPage(next == null ? items : items.subList(0, limit), next);
    }

    Report report(UUID viewer, int days, String observationCutoff) {
        Period period = period(viewer, days, observationCutoff);
        return db.queryForObject("WITH " + PUBLICATIONS + ", " + TRADES + ", " + RECIRCULATION + """
                SELECT (SELECT count(*) FROM publications) AS published,
                    count(*) FILTER (WHERE period_acceptance) AS accepted,
                    count(*) FILTER (WHERE period_completion) AS completed,
                    count(*) FILTER (WHERE cohort_acceptance) AS cohort_accepted,
                    count(*) FILTER (WHERE %s) AS cohort_completed,
                    (SELECT coalesce(sum(item_count), 0) FROM recirculation) AS items_recirculated
                FROM trades
                """.formatted(COHORT_COMPLETION), period.parameters(), (r, n) -> new Report(period.seller().demo(), period.start(),
                period.cutoff(), period.cohortEnd(), MINIMUM_OBSERVATION_DAYS, r.getLong("published"), r.getLong("accepted"),
                r.getLong("completed"), r.getLong("cohort_accepted"), r.getLong("cohort_completed"), r.getLong("items_recirculated")));
    }

    EvidencePage evidence(UUID viewer, String metric, int days, String observationCutoff, UUID before, int limit) {
        Period period = period(viewer, days, observationCutoff);
        String evidence = Metric.parse(metric).evidence();
        var args = period.parameters().addValue("limit", limit + 1);
        String cursor = "";
        if (before != null) {
            args.addValue("before", before);
            requireCursor(evidence, "evidence", "id = :before", args);
            cursor = "WHERE (e.occurred_at, e.id) < (SELECT occurred_at, id FROM evidence WHERE id = :before)";
        }
        List<Evidence> items = db.query(evidence + EVIDENCE_PAGE + cursor + " ORDER BY e.occurred_at DESC, e.id DESC LIMIT :limit",
                args, (r, n) -> readEvidence(r));
        UUID next = items.size() > limit ? items.get(limit - 1).id() : null;
        return new EvidencePage(next == null ? items : items.subList(0, limit), next);
    }

    Evidence record(UUID viewer, String metric, UUID id, int days, String observationCutoff) {
        Period period = period(viewer, days, observationCutoff);
        return db.query(Metric.parse(metric).evidence() + EVIDENCE_PAGE + "WHERE e.id = :id",
                period.parameters().addValue("id", id), rows -> {
                    if (!rows.next()) throw unavailable();
                    return readEvidence(rows);
                });
    }

    private void requireCursor(String query, String table, String predicate, MapSqlParameterSource parameters) {
        if (!Boolean.TRUE.equals(db.queryForObject(query + "SELECT EXISTS (SELECT FROM " + table + " WHERE " + predicate + ")",
                parameters, Boolean.class))) throw unavailable();
    }

    private static Evidence readEvidence(ResultSet r) throws SQLException {
        boolean hidden = r.getBoolean("hidden");
        return new Evidence(uuid(r, "id"), r.getString("title"), hidden ? null : uuid(r, "listing_id"),
                hidden ? null : uuid(r, "trade_id"), r.getObject("material_revision", Long.class), instant(r, "occurred_at"),
                instant(r, "accepted_at"), instant(r, "completed_at"), r.getInt("quantity"), hidden);
    }

    private Period period(UUID viewer, int days, String observationCutoff) {
        Seller seller = seller(viewer);
        if (days < 1 || days > 366) throw invalid("Choose a reporting period between 1 and 366 days.");
        Instant cutoff = seller.now();
        if (observationCutoff != null) {
            try {
                cutoff = Instant.parse(observationCutoff).truncatedTo(ChronoUnit.MICROS);
            } catch (DateTimeParseException failure) {
                throw invalid("Enter an observation cutoff with a timezone.");
            }
            if (cutoff.isAfter(seller.now()) || cutoff.isBefore(Instant.parse("2000-01-01T00:00:00Z"))) {
                throw invalid("Choose a past observation cutoff.");
            }
        }
        Instant start = cutoff.minus(days, ChronoUnit.DAYS);
        Instant cohortEnd = cutoff.minus(MINIMUM_OBSERVATION_DAYS, ChronoUnit.DAYS);
        return new Period(seller, start, cutoff, cohortEnd.isBefore(start) ? start : cohortEnd);
    }

    private Seller seller(UUID viewer) {
        return db.query("""
                SELECT a.demo, statement_timestamp() AS measured_at FROM account a JOIN instance_realm r ON r.demo = a.demo
                WHERE a.id = :viewer AND a.active AND a.principal_kind = 'member'
                """, new MapSqlParameterSource("viewer", viewer), rows -> {
            if (!rows.next()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Seller Center requires a member account.");
            return new Seller(viewer, rows.getBoolean("demo"), instant(rows, "measured_at"));
        });
    }

    private static ResponseStatusException unavailable() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "The seller record is unavailable.");
    }
}
