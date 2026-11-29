package com.campustrade.next.trade;

import static com.campustrade.next.trade.TradeData.*;
import static com.campustrade.next.trade.TradeHttp.*;
import static com.campustrade.next.trade.TradeStore.*;

import com.campustrade.next.identity.IdentityService;
import jakarta.servlet.http.HttpServletRequest;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class TradeCases {
    private static final String CAPABILITY = "trade-dispute";
    private static final ZoneId OPERATIONS_ZONE = ZoneId.of("Australia/Melbourne");
    private static final String SCOPED = """
            EXISTS (
                SELECT 1 FROM staff_grant g JOIN account a ON a.id=g.account_id
                WHERE a.id=? AND a.active AND a.principal_kind='staff' AND a.demo=l.demo
                    AND g.capability='trade-dispute' AND g.revoked_at IS NULL AND g.expires_at>statement_timestamp()
                    AND
            """ + TradeCaseRouting.GRANT_SCOPE + ")";
    private final JdbcTemplate db;
    private final TradeStore store;
    private final IdentityService identity;
    private final TradeReceipts receipts;
    private final TradeCaseRouting routing;

    TradeCases(JdbcTemplate db, TradeStore store, IdentityService identity, TradeReceipts receipts, TradeCaseRouting routing) {
        this.db = db;
        this.store = store;
        this.identity = identity;
        this.receipts = receipts;
        this.routing = routing;
    }

    List<Dispute> disputes(UUID trade) {
        return db.query("""
                SELECT * FROM trade_dispute WHERE trade_id=? ORDER BY opened_at DESC,id DESC LIMIT 32
                """, (row, number) -> new Dispute(uuid(row, "id"), Issue.valueOf(row.getString("issue")), row.getString("state"),
                    row.getBoolean("historical"), instant(row, "opened_at"), instant(row, "review_due_at")), trade);
    }

    boolean hasOpenActiveCase(UUID trade) {
        return Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM trade_dispute WHERE trade_id=? AND state='OPEN' AND NOT historical)
                """, Boolean.class, trade));
    }

    void open(Trade trade, Issue issue, UUID actor, UUID cause, Instant now, UUID candidateDuty) {
        boolean historical = trade.state().terminal();
        UUID duty = routing.eligible(trade.id(), candidateDuty, TradeCaseRouting.DUTY) ? candidateDuty : null;
        UUID id = db.query("""
                INSERT INTO trade_dispute(trade_id,issue,opened_by,historical,opened_at,review_due_at,duty_owner_id)
                VALUES (?,?,?,?,?,?,?) ON CONFLICT (trade_id,issue) WHERE state='OPEN' DO NOTHING RETURNING id
                """, rows -> rows.next() ? uuid(rows, "id") : null, trade.id(), issue.name(), actor, historical,
                timestamp(now), timestamp(reviewDue(now)), duty);
        if (id == null) return;
        routing.audit(id, "DUTY_ROUTED", duty, null, now);
        db.update("UPDATE trade SET dispute_hold=?,version=version+1 WHERE id=?", !historical, trade.id());
        store.appendTrade(trade.id(), trade.version() + 1, "TradeDisputeOpened.v1", actor, cause, null, now,
                Map.of("disputeId", id, "issue", issue, "historical", historical));
    }

    List<CaseView> queue(UUID actor) {
        requireCapability(actor);
        List<CaseRow> rows = db.query("""
                SELECT c.* FROM trade_dispute c JOIN trade t ON t.id=c.trade_id JOIN listing l ON l.id=t.listing_id
                WHERE c.state='OPEN' AND
                """ + SCOPED + " ORDER BY c.review_due_at,c.id LIMIT 100",
                (row, number) -> read(row), actor);
        return rows.stream().map(row -> listView(row, actor)).toList();
    }

    List<CaseView> escalations(UUID actor) {
        requireCapability(actor);
        if (!routing.anyGrant(actor, TradeCaseRouting.LEAD)) throw absent();
        List<CaseRow> rows = db.query("""
                SELECT c.* FROM trade_dispute_escalation e JOIN trade_dispute c ON c.id=e.dispute_id
                JOIN trade t ON t.id=c.trade_id JOIN listing l ON l.id=t.listing_id
                WHERE c.state='OPEN' AND (e.lead_id=? OR e.lead_id IS NULL) AND
                """ + SCOPED + """
                AND EXISTS (SELECT 1 FROM staff_grant g WHERE g.account_id=? AND g.capability='trade-dispute-lead'
                    AND g.revoked_at IS NULL AND g.expires_at>statement_timestamp() AND
                """ + TradeCaseRouting.GRANT_SCOPE + ") ORDER BY c.review_due_at,c.id LIMIT 100",
                (row, number) -> read(row), actor, actor, actor);
        return rows.stream().map(row -> listView(row, actor)).toList();
    }

    record FollowUp(UUID tradeId, String kind, Instant dueAt) {}

    List<FollowUp> followups(UUID actor) {
        requireCapability(actor);
        return db.query("""
                SELECT f.* FROM trade_followup f JOIN trade t ON t.id=f.trade_id JOIN listing l ON l.id=t.listing_id
                WHERE t.state IN ('LEGACY_PENDING_CONFIRM','RESERVED','HANDOFF_REPORTED') AND
                """ + SCOPED + " ORDER BY f.due_at,f.trade_id LIMIT 100",
                (row, number) -> new FollowUp(uuid(row, "trade_id"), row.getString("kind"), instant(row, "due_at")), actor);
    }

    @Transactional
    public CaseView detail(HttpServletRequest request, UUID id) {
        UUID actor = store.actor(request);
        CaseRow candidate = find(id, false);
        Trade trade = store.trade(candidate.tradeId(), false);
        store.locks(trade.parties(), actor);
        trade = store.lockTrade(trade.id(), trade.parties());
        CaseRow current = find(id, true);
        UUID community = authorize(request, actor, trade, store.listing(trade.parties()));
        if (!actor.equals(current.assignedTo())) throw absent();
        identity.auditStaffAction(actor, CAPABILITY, community, id, "read-case-evidence");
        return view(current, actor, null);
    }

    @Transactional
    public CaseView assign(HttpServletRequest request, UUID id, long expected, String key) {
        UUID actor = store.actor(request);
        CaseRow candidate = find(id, false);
        Trade trade = store.trade(candidate.tradeId(), false);
        store.locks(trade.parties(), actor, candidate.assignedTo());
        trade = store.lockTrade(trade.id(), trade.parties());
        CaseRow current = find(id, true);
        UUID community = authorize(request, actor, trade, store.listing(trade.parties()));
        var command = receipts.command(actor, "assign-dispute", key, id, expected, null, null);
        CaseView prior = receipts.prior(command, CaseView.class);
        if (prior != null) {
            if (!actor.equals(current.assignedTo())) throw absent();
            return prior;
        }
        if (current.version() != expected) throw stale();
        if (!"OPEN".equals(current.state())) throw conflict("This case has closed.");
        if (!actor.equals(current.assignedTo())) {
            if (routing.eligible(trade.id(), current.assignedTo(), null) && !routing.leadsEscalation(id, trade.id(), actor)) {
                throw conflict("This case already has an authorized reviewer.");
            }
            db.update("""
                    UPDATE trade_dispute SET assigned_to=?,assigned_at=statement_timestamp(),version=version+1 WHERE id=?
                    """, actor, id);
            identity.auditStaffAction(actor, CAPABILITY, community, id, "assign-case-evidence");
            routing.audit(id, "ASSIGNED", actor, actor, store.listing(trade.parties()).now());
        }
        return receipts.remember(command, null, trade.id(), view(find(id, false), actor, command.requestId()));
    }

    @Transactional
    public CaseView resolve(HttpServletRequest request, UUID id, Decision decision, long expected, String key) {
        UUID actor = store.actor(request);
        CaseRow candidate = find(id, false);
        Trade trade = store.trade(candidate.tradeId(), false);
        store.locks(trade.parties(), actor);
        trade = store.lockTrade(trade.id(), trade.parties());
        CaseRow current = find(id, true);
        authorize(request, actor, trade, store.listing(trade.parties()));
        if (!actor.equals(current.assignedTo())) throw absent();
        var command = receipts.command(actor, "resolve-dispute", key, id, expected, null, decision);
        CaseView prior = receipts.prior(command, CaseView.class);
        if (prior != null) return prior;
        if (current.version() != expected) throw stale();
        if (!"OPEN".equals(current.state())) throw conflict("This case has closed.");
        store.lockRoom(trade.roomId());
        store.lockRecipients(trade.parties());
        Listing listing = store.listing(trade.parties());
        UUID community = authorize(request, actor, trade, listing);
        long others = db.queryForObject("""
                SELECT count(*) FROM trade_dispute WHERE trade_id=? AND state='OPEN' AND NOT historical AND id<>?
                """, Long.class, trade.id(), id);
        validateDecision(trade, current, listing, decision, others);
        db.update("""
                INSERT INTO trade_dispute_decision(dispute_id,decided_by,outcome,basis,reason,evidence_note,new_deadline,decided_at,request_id)
                VALUES (?,?,?,?,?,?,?,?,?)
                """, id, actor, decision.outcome().name(), decision.basis().name(), decision.reason(), decision.evidenceNote(),
                timestamp(decision.newDeadline()), timestamp(listing.now()), command.requestId());
        db.update("UPDATE trade_dispute SET state='RESOLVED',version=version+1 WHERE id=?", id);

        switch (decision.outcome()) {
            case RECORD_ONLY -> db.update("UPDATE trade SET dispute_hold=?,version=version+1 WHERE id=?", others > 0, trade.id());
            case RESUME -> db.update("""
                    UPDATE trade SET dispute_hold=false,restriction_hold=false,deadline=COALESCE(?,deadline),version=version+1 WHERE id=?
                    """, timestamp(decision.newDeadline()), trade.id());
            case COMPLETE -> {
                db.update("""
                        UPDATE trade SET state='COMPLETED',version=version+1,dispute_hold=false,restriction_hold=false,
                        completed_at=?,completion_basis='CASE_DECISION' WHERE id=?
                        """, timestamp(listing.now()), trade.id());
                store.consume(trade, listing.now());
                var evidence = new java.util.LinkedHashMap<String, Object>();
                evidence.put("origin", trade.origin());
                evidence.put("sellerHandoffAt", trade.handoffAt());
                evidence.put("buyerReceiptAt", trade.receiptAt());
                evidence.put("decisionBasis", decision.basis());
                evidence.put("disputeId", id);
                evidence.put("reviewEligible", false);
                store.appendTrade(trade.id(), trade.version() + 1, "TradeCompleted.v1", actor, command.requestId(),
                        null, listing.now(), evidence);
            }
            case CANCEL -> {
                db.update("""
                        UPDATE trade SET state='CANCELLED',version=version+1,dispute_hold=false,restriction_hold=false WHERE id=?
                        """, trade.id());
                store.release(trade, listing.now());
                store.appendTrade(trade.id(), trade.version() + 1, "TradeCancelled.v1", actor, command.requestId(),
                        null, listing.now(), Map.of("disputeId", id, "decisionBasis", decision.basis()));
            }
        }
        store.appendTrade(trade.id(), trade.version() + 1, "TradeDisputeResolved.v1", actor, command.requestId(),
                null, listing.now(), Map.of("disputeId", id, "outcome", decision.outcome(), "basis", decision.basis()));
        identity.auditStaffAction(actor, CAPABILITY, community, id, "resolve-case-evidence");
        return receipts.remember(command, null, trade.id(), view(find(id, false), actor, command.requestId()));
    }

    private void validateDecision(Trade trade, CaseRow dispute, Listing listing, Decision decision, long others) {
        if (decision.outcome() != Resolution.RESUME && decision.newDeadline() != null) {
            throw invalid("Only a resumed reservation can receive a new deadline.");
        }
        if (dispute.historical() || trade.state().terminal()) {
            if (decision.outcome() != Resolution.RECORD_ONLY) throw conflict("A historical case cannot reopen a finished trade.");
        } else if (others > 0 && decision.outcome() != Resolution.RECORD_ONLY) {
            throw conflict("Review the other open issues before changing this trade.");
        } else if (others == 0 && decision.outcome() == Resolution.RECORD_ONLY) {
            throw conflict("The final active case needs an explicit disposition.");
        }

        switch (decision.outcome()) {
            case RECORD_ONLY -> {
                if (decision.basis() != Basis.DOCUMENTED_REVIEW) throw invalid("Record the basis of the review.");
            }
            case RESUME -> {
                if (decision.basis() != Basis.DOCUMENTED_REVIEW || !listing.accountsEligible() || listing.moderationHold()) {
                    throw conflict("Current policy does not permit this trade to resume.");
                }
                Instant deadline = decision.newDeadline();
                if (trade.state().hasDeadline() ? deadline == null || !deadline.isAfter(listing.now())
                        || deadline.isAfter(trade.hardDeadline()) : deadline != null) {
                    throw invalid("Set an explicit future deadline inside the reservation cap for a held reservation.");
                }
            }
            case COMPLETE -> {
                if (decision.basis() != Basis.VERIFIED_HANDOFF) throw invalid("A completed trade requires verified handoff evidence.");
            }
            case CANCEL -> {
                if (decision.basis() != Basis.VERIFIED_RETURN && decision.basis() != Basis.VERIFIED_NON_HANDOFF) {
                    throw invalid("Releasing a held trade requires evidence of a return or non-handoff.");
                }
            }
        }
    }

    private void requireCapability(UUID actor) {
        if (!routing.anyGrant(actor, CAPABILITY)) throw absent();
    }

    private UUID authorize(HttpServletRequest request, UUID actor, Trade trade, Listing listing) {
        store.reauthorize(actor, request);
        if (actor.equals(trade.parties().buyer()) || actor.equals(trade.parties().seller())) throw absent();
        boolean allowed = Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM trade t JOIN listing l ON l.id=t.listing_id WHERE t.id=? AND
                """ + SCOPED + ")", Boolean.class, trade.id(), actor));
        if (!allowed) throw absent();
        String community = trade.snapshot().path("communityId").asString(null);
        if ("public".equals(trade.snapshot().path("scope").asString())) return null;
        return community == null ? listing.communityId() : UUID.fromString(community);
    }

    private CaseRow find(UUID id, boolean lock) {
        return db.query("SELECT * FROM trade_dispute WHERE id=?" + (lock ? " FOR UPDATE" : ""), rows -> {
            if (!rows.next()) throw absent();
            return read(rows);
        }, id);
    }

    private CaseRow read(ResultSet row) throws SQLException {
        return new CaseRow(uuid(row, "id"), uuid(row, "trade_id"), Issue.valueOf(row.getString("issue")), row.getString("state"),
                row.getLong("version"), row.getBoolean("historical"), instant(row, "opened_at"), instant(row, "review_due_at"),
                uuid(row, "assigned_to"));
    }

    private CaseView listView(CaseRow row, UUID actor) {
        boolean assigned = routing.eligible(row.tradeId(), row.assignedTo(), null);
        return new CaseView(row.id(), row.tradeId(), row.issue(), row.state(), row.version(), row.historical(), row.openedAt(),
                row.reviewDueAt(), assigned, assigned && actor.equals(row.assignedTo()), null, null, null, null, null);
    }

    private CaseView view(CaseRow row, UUID actor, UUID requestId) {
        return db.query("""
                SELECT outcome,basis,reason,evidence_note FROM trade_dispute_decision WHERE dispute_id=?
                """, rows -> {
                    String outcome = null;
                    String basis = null;
                    String reason = null;
                    String evidence = null;
                    if (rows.next()) {
                        outcome = rows.getString("outcome");
                        basis = rows.getString("basis");
                        reason = rows.getString("reason");
                        evidence = rows.getString("evidence_note");
                    }
                    return new CaseView(row.id(), row.tradeId(), row.issue(), row.state(), row.version(), row.historical(),
                            row.openedAt(), row.reviewDueAt(), row.assignedTo() != null, actor.equals(row.assignedTo()), outcome, basis, reason, evidence, requestId);
                }, row.id());
    }

    private static Instant reviewDue(Instant now) {
        var date = now.atZone(OPERATIONS_ZONE);
        int weekdays = 0;
        while (weekdays < 2) {
            date = date.plusDays(1);
            if (date.getDayOfWeek() != DayOfWeek.SATURDAY && date.getDayOfWeek() != DayOfWeek.SUNDAY) weekdays++;
        }
        return date.toInstant();
    }
}
