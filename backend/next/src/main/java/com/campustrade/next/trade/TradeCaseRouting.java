package com.campustrade.next.trade;

import static com.campustrade.next.trade.TradeData.*;
import static com.campustrade.next.trade.TradeStore.*;

import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
class TradeCaseRouting {
    static final String DUTY = "trade-dispute-duty";
    static final String LEAD = "trade-dispute-lead";

    // The case always uses captured acceptance scope. Older snapshots require matching current material terms.
    static final String GRANT_SCOPE = """
            CASE t.snapshot->>'scope'
                WHEN 'public' THEN g.community_id IS NULL
                WHEN 'campus' THEN g.community_id::text=COALESCE(t.snapshot->>'communityId',
                    CASE WHEN l.scope='campus' AND t.snapshot->>'listingRevision'=l.material_revision::text
                        THEN l.community_id::text END)
                ELSE false END
            """;
    private static final String STAFF = """
            SELECT a.id FROM staff_grant g JOIN account a ON a.id=g.account_id
            WHERE a.active AND a.principal_kind='staff' AND a.demo=l.demo AND a.id NOT IN (t.buyer_id,t.seller_id)
                AND g.capability='trade-dispute' AND g.revoked_at IS NULL AND g.expires_at>statement_timestamp()
                AND
            """ + GRANT_SCOPE;
    private static final String ROSTER = STAFF + """
                AND EXISTS (SELECT 1 FROM staff_grant purpose WHERE purpose.account_id=a.id AND purpose.capability=?
                    AND purpose.community_id IS NOT DISTINCT FROM g.community_id
                    AND purpose.revoked_at IS NULL AND purpose.expires_at>statement_timestamp())
            """;
    private static final String TRADE_VIEW = " FROM trade t JOIN listing l ON l.id=t.listing_id WHERE t.id=? ";
    private final JdbcTemplate db;
    private final TradeStore store;

    TradeCaseRouting(JdbcTemplate db, TradeStore store) {
        this.db = db;
        this.store = store;
    }

    UUID dutyCandidate(UUID trade) {
        return candidate(trade, DUTY, null);
    }

    boolean eligible(UUID trade, UUID staff, String purpose) {
        if (staff == null) return false;
        if (purpose == null) {
            return Boolean.TRUE.equals(db.queryForObject("SELECT EXISTS(SELECT 1" + TRADE_VIEW
                    + "AND EXISTS (" + STAFF + " AND a.id=?))", Boolean.class, trade, staff));
        }
        return Boolean.TRUE.equals(db.queryForObject("SELECT EXISTS(SELECT 1" + TRADE_VIEW
                + "AND EXISTS (" + ROSTER + " AND a.id=?))", Boolean.class, trade, purpose, staff));
    }

    boolean leadsEscalation(UUID dispute, UUID trade, UUID actor) {
        return eligible(trade, actor, LEAD) && Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM trade_dispute_escalation e
                    WHERE e.dispute_id=? AND (e.lead_id=? OR e.lead_id IS NULL))
                """, Boolean.class, dispute, actor));
    }

    boolean anyGrant(UUID actor, String capability) {
        return Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM staff_grant g JOIN account a ON a.id=g.account_id
                    WHERE a.id=? AND a.active AND a.principal_kind='staff' AND g.capability=?
                       AND g.revoked_at IS NULL AND g.expires_at>statement_timestamp())
                """, Boolean.class, actor, capability));
    }

    void audit(UUID dispute, String action, UUID assignee, UUID performedBy, Instant now) {
        db.update("""
                INSERT INTO trade_dispute_routing(dispute_id,action,assignee_id,performed_by,occurred_at) VALUES (?,?,?,?,?)
                """, dispute, action, assignee, performedBy, timestamp(now));
    }

    List<UUID> due() {
        return db.queryForList("""
                SELECT c.id FROM trade_dispute c JOIN trade t ON t.id=c.trade_id JOIN listing l ON l.id=t.listing_id
                LEFT JOIN trade_dispute_escalation e ON e.dispute_id=c.id
                LEFT JOIN LATERAL (
                """ + ROSTER + """
                    ORDER BY (a.id=c.duty_owner_id) DESC NULLS LAST,a.id LIMIT 1
                ) duty ON true
                LEFT JOIN LATERAL (
                """ + ROSTER + """
                    ORDER BY (a.id=e.lead_id) DESC NULLS LAST,a.id LIMIT 1
                ) lead ON c.review_due_at<=statement_timestamp()
                WHERE c.state='OPEN' AND (
                    c.duty_owner_id IS DISTINCT FROM duty.id OR (
                        c.review_due_at<=statement_timestamp()
                        AND (e.dispute_id IS NULL OR e.lead_id IS DISTINCT FROM lead.id)))
                ORDER BY c.review_due_at,c.id LIMIT 16
                """, UUID.class, DUTY, LEAD);
    }

    void route(UUID dispute) {
        Routing before = routing(dispute, false);
        Trade found = store.trade(before.trade(), false);
        UUID candidateDuty = candidate(found.id(), DUTY, before.duty());
        UUID candidateLead = candidate(found.id(), LEAD, before.lead());
        store.locks(found.parties(), before.duty(), before.lead(), candidateDuty, candidateLead);
        Trade trade = store.lockTrade(found.id(), found.parties());
        Routing current = routing(dispute, true);
        if (!"OPEN".equals(current.state()) || !before.samePeople(current)) return;
        Instant now = store.listing(trade.parties()).now();

        UUID duty = eligible(trade.id(), candidateDuty, DUTY) ? candidateDuty : null;
        if (!Objects.equals(current.duty(), duty)) {
            db.update("UPDATE trade_dispute SET duty_owner_id=? WHERE id=?", duty, dispute);
            audit(dispute, "DUTY_ROUTED", duty, null, now);
        }
        if (now.isBefore(current.reviewDue())) return;
        UUID lead = eligible(trade.id(), candidateLead, LEAD) ? candidateLead : null;
        if (current.escalatedAt() == null) {
            db.update("""
                    INSERT INTO trade_dispute_escalation(dispute_id,escalated_at,lead_id,lead_assigned_at) VALUES (?,?,?,?)
                    """, dispute, timestamp(now), lead, lead == null ? null : timestamp(now));
            audit(dispute, "ESCALATED", lead, null, now);
        } else if (!Objects.equals(current.lead(), lead)) {
            db.update("UPDATE trade_dispute_escalation SET lead_id=?,lead_assigned_at=? WHERE dispute_id=?",
                    lead, lead == null ? null : timestamp(now), dispute);
            audit(dispute, "LEAD_ROUTED", lead, null, now);
        }
    }

    private UUID candidate(UUID trade, String role, UUID incumbent) {
        return db.query("SELECT roster.id " + """
                FROM trade t JOIN listing l ON l.id=t.listing_id
                CROSS JOIN LATERAL (
                """ + ROSTER + """
                    ORDER BY (a.id=?::uuid) DESC NULLS LAST,a.id LIMIT 1
                ) roster
                WHERE t.id=?
                """, rows -> rows.next() ? uuid(rows, "id") : null, role, incumbent, trade);
    }

    private Routing routing(UUID dispute, boolean lock) {
        return db.query("""
                SELECT c.trade_id,c.state,c.review_due_at,c.duty_owner_id,e.escalated_at,e.lead_id
                FROM trade_dispute c LEFT JOIN trade_dispute_escalation e ON e.dispute_id=c.id
                WHERE c.id=?
                """ + (lock ? " FOR UPDATE OF c" : ""), rows -> {
                    if (!rows.next()) throw TradeHttp.absent();
                    return new Routing(uuid(rows, "trade_id"), rows.getString("state"), instant(rows, "review_due_at"),
                            uuid(rows, "duty_owner_id"), instant(rows, "escalated_at"), uuid(rows, "lead_id"));
                }, dispute);
    }

    private record Routing(UUID trade, String state, Instant reviewDue, UUID duty, Instant escalatedAt, UUID lead) {
        boolean samePeople(Routing other) {
            return Objects.equals(duty, other.duty) && Objects.equals(lead, other.lead);
        }
    }
}
