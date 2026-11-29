package com.campustrade.next.trade;

import static com.campustrade.next.trade.TradeData.*;
import static com.campustrade.next.trade.TradeHttp.*;
import static com.campustrade.next.trade.TradeStore.*;

import jakarta.servlet.http.HttpServletRequest;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class TradeWork {
    private final JdbcTemplate db;
    private final TradeStore store;
    private final TradeReceipts receipts;
    private final TradeMeetings meetings;
    private final TradeCases cases;
    private final TradeCaseRouting routing;

    TradeWork(JdbcTemplate db, TradeStore store, TradeReceipts receipts, TradeMeetings meetings, TradeCases cases,
              TradeCaseRouting routing) {
        this.db = db;
        this.store = store;
        this.receipts = receipts;
        this.meetings = meetings;
        this.cases = cases;
        this.routing = routing;
    }

    List<TradeView> mine(UUID actor, UUID before, int limit) {
        String sql = """
                SELECT t.* FROM trade t WHERE ? IN (t.buyer_id,t.seller_id)
                AND NOT EXISTS (SELECT 1 FROM trade_history_hidden h WHERE h.trade_id=t.id AND h.viewer_id=?)
                """;
        List<Trade> found;
        if (before == null) {
            found = db.query(sql + "ORDER BY t.reserved_at DESC,t.id DESC LIMIT ?",
                    (rows, number) -> store.readTrade(rows), actor, actor, limit);
        } else {
            store.tradeParties(before, actor);
            found = db.query(sql + "AND (t.reserved_at,t.id)<(SELECT reserved_at,id FROM trade WHERE id=?) "
                    + "ORDER BY t.reserved_at DESC,t.id DESC LIMIT ?",
                    (rows, number) -> store.readTrade(rows), actor, actor, before, limit);
        }
        return found.stream().map(trade -> projection(actor, trade, null)).toList();
    }

    TradeView view(UUID actor, UUID id, UUID requestId) {
        return projection(actor, store.trade(id, false), requestId);
    }

    List<Event> timeline(UUID actor, UUID trade, UUID before, int limit) {
        Parties parties = store.tradeParties(trade, actor);
        String query = """
                WITH visible AS (
                    SELECT id,event_type,occurred_at,aggregate_version FROM trade_event
                    WHERE trade_id=? AND trade_event_visible_to_participant(event_type,actor_id,?,?)
                ) SELECT * FROM visible
                """;
        if (before == null) {
            return db.query(query + "ORDER BY aggregate_version,occurred_at,id LIMIT ?",
                    (rows, number) -> new Event(uuid(rows, "id"), rows.getString("event_type"), instant(rows, "occurred_at"),
                            rows.getLong("aggregate_version")), trade, actor, parties.buyer(), limit);
        }
        return db.query(query + """
                WHERE (aggregate_version,occurred_at,id)>(SELECT aggregate_version,occurred_at,id FROM visible WHERE id=?)
                ORDER BY aggregate_version,occurred_at,id LIMIT ?
                """, (rows, number) -> new Event(uuid(rows, "id"), rows.getString("event_type"), instant(rows, "occurred_at"),
                        rows.getLong("aggregate_version")), trade, actor, parties.buyer(), before, limit);
    }

    @Transactional(noRollbackFor = {DeadlineReached.class, TradeRestricted.class})
    public TradeView change(HttpServletRequest request, UUID id, TradeAction action, Object body, long expected, String key) {
        UUID actor = store.actor(request);
        Parties parties = store.tradeParties(id, actor);
        UUID duty = switch (action) {
            case OPEN_DISPUTE, ATTENDANCE -> routing.dutyCandidate(id);
            default -> null;
        };
        store.locks(parties, duty);
        Trade trade = store.lockTrade(id, parties);
        store.reauthorize(actor, request);
        var command = receipts.command(actor, command(action), key, id, expected, null, body);
        TradeView prior = receipts.prior(command, TradeView.class);
        if (prior != null) return replay(prior, actor);
        if (trade.version() != expected) throw stale();
        store.lockRoom(trade.roomId());
        store.lockRecipients(parties);
        store.reauthorize(actor, request);
        Listing listing = store.listing(parties);
        trade = applyOverdue(trade, listing, command.requestId(), duty);

        boolean independent = action == TradeAction.OPEN_DISPUTE || action == TradeAction.ATTENDANCE || action == TradeAction.HIDE;
        if (!independent) {
            if (trade.state() == State.EXPIRED) throw new DeadlineReached();
            if (trade.disputeHold() || trade.restrictionHold()) throw new TradeRestricted();
        }
        Side side = parties.side(actor);
        switch (action) {
            case CANCEL -> {
                if (!trade.state().hasDeadline()) throw conflict("The trade can only be cancelled before handoff.");
                cancel(trade, actor, command.requestId(), listing.now());
            }
            case CONFIRM_LEGACY -> {
                if (side != Side.SELLER) throw forbidden();
                requireState(trade, State.LEGACY_PENDING_CONFIRM);
                db.update("UPDATE trade SET state='RESERVED',version=version+1 WHERE id=?", id);
                store.appendTrade(id, trade.version() + 1, "TradeLegacyConfirmed.v1", actor, command.requestId(), null,
                        listing.now(), Map.of("origin", trade.origin()));
            }
            case PROPOSE_MEETING -> {
                requireMeetingPolicy(trade, listing);
                meetings.propose(trade, listing, side, (Appointment) body, actor, command.requestId());
            }
            case CONFIRM_MEETING -> {
                requireMeetingPolicy(trade, listing);
                meetings.confirm(trade, listing, side, (long) body, actor, command.requestId());
            }
            case HANDOFF -> {
                if (side != Side.SELLER) throw forbidden();
                requireState(trade, State.RESERVED);
                db.update("""
                        UPDATE trade SET state='HANDOFF_REPORTED',handoff_reported_at=?,version=version+1 WHERE id=?
                        """, timestamp(listing.now()), id);
                store.appendTrade(id, trade.version() + 1, "TradeHandoffReported.v1", actor, command.requestId(), null,
                        listing.now(), Map.of("origin", trade.origin(), "sellerId", parties.seller()));
            }
            case COMPLETE -> {
                if (side != Side.BUYER) throw forbidden();
                requireState(trade, State.HANDOFF_REPORTED);
                complete(trade, actor, command.requestId(), listing.now());
            }
            case OPEN_DISPUTE -> cases.open(trade, (Issue) body, actor, command.requestId(), listing.now(), duty);
            case ATTENDANCE -> {
                if (meetings.attest(trade, listing, (Attestation) body, actor, command.requestId())) {
                    cases.open(store.trade(id, false), Issue.ATTENDANCE_CONFLICT, null, command.requestId(), listing.now(), duty);
                }
            }
            case HIDE -> {
                if (!trade.state().terminal()) throw conflict("Only a finished trade can be hidden from your history.");
                db.update("""
                        INSERT INTO trade_history_hidden(trade_id,viewer_id,hidden_at) VALUES (?,?,?)
                        ON CONFLICT (trade_id,viewer_id) DO NOTHING
                        """, id, actor, timestamp(listing.now()));
            }
        }
        return receipts.remember(command, null, id, view(actor, id, command.requestId()));
    }

    TradeView replay(TradeView prior, UUID actor) {
        TradeView current = view(actor, prior.id(), prior.requestId());
        boolean sameVersion = current.version() == prior.version() && current.state() == prior.state();
        Meeting priorMeeting = prior.meeting();
        if (priorMeeting != null && "PROPOSED".equals(priorMeeting.status())) {
            Meeting visible = current.meeting();
            if (visible == null || visible.revision() != priorMeeting.revision()) priorMeeting = null;
        }
        return new TradeView(prior.id(), prior.roomId(), prior.listingId(), prior.offerId(), prior.side(), prior.state(),
                prior.version(), prior.reservedAt(), prior.deadline(), prior.hardDeadline(), prior.origin(), prior.disputeHold(),
                prior.restrictionHold(), prior.handoffReportedAt(), prior.receiptConfirmedAt(), prior.completedAt(),
                prior.reviewEligible(), prior.hidden(), priorMeeting, prior.confirmedMeeting(), prior.attendanceMeeting(), current.snapshot(),
                sameVersion ? current.allowedActions() : List.of(), prior.disputes(), prior.requestId());
    }

    private TradeView projection(UUID actor, Trade trade, UUID requestId) {
        Side side = trade.parties().side(actor);
        Listing listing = store.listing(trade.parties());
        boolean restricted = trade.restrictionHold() || (needsRestriction(listing) && !trade.state().terminal());
        State effective = !restricted && !trade.disputeHold() && trade.deadlineReached(listing.now()) ? State.EXPIRED : trade.state();
        TradeMeetings.Meetings current = meetings.current(trade.id());
        Meeting attendance = meetings.attendanceOption(trade.id(), actor, listing.now());
        Meeting proposed = listing.hasAudience() && !restricted && !effective.terminal() ? current.proposed() : null;
        boolean hidden = Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM trade_history_hidden WHERE trade_id=? AND viewer_id=?)
                """, Boolean.class, trade.id(), actor));
        var actions = new ArrayList<String>();
        actions.add("open-dispute");
        if (effective.terminal() && !hidden) actions.add("hide");
        if (attendance != null) actions.add("attendance");
        if (!restricted && !trade.disputeHold()) {
            if (effective.hasDeadline()) actions.add("cancel");
            if (effective == State.LEGACY_PENDING_CONFIRM && side == Side.SELLER) actions.add("confirm-legacy");
            if (effective == State.RESERVED) {
                if (listing.hasAudience()) {
                    if (current.canPropose(side, listing.now())) actions.add("propose-meeting");
                    if (current.canConfirm(side, listing.now())) actions.add("confirm-meeting");
                }
                if (side == Side.SELLER) actions.add("handoff");
            }
            if (effective == State.HANDOFF_REPORTED && side == Side.BUYER) actions.add("complete");
        }
        return new TradeView(trade.id(), trade.roomId(), trade.parties().listing(), trade.offerId(), side, effective,
                trade.version(), trade.reservedAt(), trade.deadline(), trade.hardDeadline(), trade.origin(), trade.disputeHold(),
                restricted, trade.handoffAt(), trade.receiptAt(), trade.completedAt(), trade.reviewEligible(), hidden,
                proposed == null ? current.confirmed() : proposed, current.confirmed(), attendance, snapshot(trade, listing), actions,
                cases.disputes(trade.id()), requestId);
    }

    private Snapshot snapshot(Trade trade, Listing listing) {
        var facts = trade.snapshot();
        Long amount = facts.path("amountMinor").isIntegralNumber() ? facts.path("amountMinor").asLong() : null;
        String currency = facts.path("currency").asString("AUD");
        if (!store.snapshotAudience(trade, listing)) {
            return new Snapshot("Reserved item", null, null, null, amount, currency, null, null, null,
                    null, null, null, null, List.of());
        }
        String zone = facts.path("pickupZoneId").asString(null);
        String pickupBy = facts.path("availableUntil").asString(null);
        var bundle = new ArrayList<BundleComponent>();
        facts.path("bundleItems").forEach(item ->
                bundle.add(new BundleComponent(item.path("name").asString(), item.path("defects").asString())));
        return new Snapshot(facts.path("title").asString("Reserved item"), facts.path("condition").asString(null),
                facts.path("defects").asString(null), facts.path("scope").asString(null), amount, currency,
                zone == null ? null : UUID.fromString(zone), pickupBy == null ? null : Instant.parse(pickupBy),
                facts.path("listingRevision").isIntegralNumber() ? facts.path("listingRevision").asLong() : null,
                trade.buyerAlias(), trade.sellerAlias(), trade.mediaClassification(), facts.path("terms").asString(null), bundle);
    }

    private void requireMeetingPolicy(Trade trade, Listing listing) {
        requireState(trade, State.RESERVED);
        if (!listing.hasAudience()) throw forbidden();
    }

    private void requireState(Trade trade, State state) {
        if (trade.state() != state) throw conflict("The trade's current state does not allow this action.");
    }

    private void cancel(Trade trade, UUID actor, UUID cause, Instant now) {
        db.update("UPDATE trade SET state='CANCELLED',version=version+1 WHERE id=?", trade.id());
        store.release(trade, now);
        store.appendTrade(trade.id(), trade.version() + 1, "TradeCancelled.v1", actor, cause, null, now,
                Map.of("side", trade.parties().side(actor), "origin", trade.origin()));
    }

    private void complete(Trade trade, UUID actor, UUID cause, Instant now) {
        db.update("""
                UPDATE trade SET state='COMPLETED',receipt_confirmed_at=?,completed_at=?,completion_basis=CASE
                    WHEN handoff_reported_at IS NOT NULL THEN 'MUTUAL_RECEIPT' END,version=version+1
                WHERE id=?
                """, timestamp(now), timestamp(now), trade.id());
        store.consume(trade, now);
        var evidence = new java.util.LinkedHashMap<String, Object>();
        evidence.put("origin", trade.origin());
        evidence.put("sellerHandoffAt", trade.handoffAt());
        evidence.put("buyerReceiptAt", now);
        evidence.put("decisionBasis", trade.handoffAt() == null ? "LEGACY_REPORTED_HANDOFF" : "MUTUAL_RECEIPT");
        evidence.put("reviewEligible", trade.origin() == Origin.NATIVE && trade.handoffAt() != null);
        store.appendTrade(trade.id(), trade.version() + 1, "TradeCompleted.v1", actor, cause, null, now, evidence);
    }

    private Trade applyOverdue(Trade trade, Listing listing, UUID cause, UUID duty) {
        if (trade.state().terminal()) return trade;
        if (!trade.restrictionHold() && needsRestriction(listing)) {
            db.update("UPDATE trade SET restriction_hold=true,version=version+1 WHERE id=?", trade.id());
            followup(trade, "RESTRICTION", listing.now());
            store.appendTrade(trade.id(), trade.version() + 1, "TradeQuarantined.v1", null, cause, null, listing.now(),
                    Map.of("reason", listing.moderationHold() ? "MODERATION" : "ACCOUNT_RESTRICTION"));
            cases.open(store.trade(trade.id(), false), Issue.OTHER, null, cause, listing.now(), duty);
            return store.trade(trade.id(), false);
        }
        if (trade.restrictionHold() && !cases.hasOpenActiveCase(trade.id())) {
            followup(trade, "RESTRICTION", listing.now());
            cases.open(trade, Issue.OTHER, null, cause, listing.now(), duty);
            return store.trade(trade.id(), false);
        }
        if (!trade.disputeHold() && !trade.restrictionHold() && trade.deadlineReached(listing.now())) {
            db.update("UPDATE trade SET state='EXPIRED',version=version+1 WHERE id=?", trade.id());
            store.release(trade, listing.now());
            store.appendTrade(trade.id(), trade.version() + 1, "TradeExpired.v1", null, cause, null, listing.now(),
                    Map.of("origin", trade.origin()));
            return store.trade(trade.id(), false);
        }
        return trade;
    }

    private static boolean needsRestriction(Listing listing) {
        return !listing.accountsEligible() || listing.moderationHold();
    }

    List<UUID> due() {
        return db.queryForList("""
                SELECT t.id FROM trade t JOIN listing l ON l.id=t.listing_id
                JOIN account b ON b.id=t.buyer_id JOIN account s ON s.id=t.seller_id
                WHERE t.state IN ('LEGACY_PENDING_CONFIRM','RESERVED','HANDOFF_REPORTED') AND (
                    (NOT t.restriction_hold AND (NOT b.active OR NOT s.active OR b.principal_kind<>'member'
                        OR s.principal_kind<>'member' OR b.demo<>l.demo OR s.demo<>l.demo OR l.editorial IN ('removed','hidden')))
                    OR (t.restriction_hold AND NOT EXISTS (SELECT 1 FROM trade_dispute c
                        WHERE c.trade_id=t.id AND c.state='OPEN' AND NOT c.historical))
                    OR (t.state IN ('LEGACY_PENDING_CONFIRM','RESERVED') AND NOT t.dispute_hold AND NOT t.restriction_hold
                        AND t.deadline<=statement_timestamp())
                    OR (t.state='HANDOFF_REPORTED' AND t.handoff_reported_at+interval '24 hours'<=statement_timestamp()
                        AND NOT EXISTS (SELECT 1 FROM trade_event e WHERE e.trade_id=t.id AND e.event_key='receipt-reminder'))
                    OR (t.state='HANDOFF_REPORTED' AND t.handoff_reported_at+interval '72 hours'<=statement_timestamp()
                        AND NOT EXISTS (SELECT 1 FROM trade_followup f WHERE f.trade_id=t.id AND f.kind='UNACKNOWLEDGED_HANDOFF'))
                    OR (t.origin='LEGACY' AND (t.state='HANDOFF_REPORTED' OR t.restriction_hold OR t.dispute_hold)
                        AND t.import_anchor+interval '336 hours'<=statement_timestamp()
                        AND NOT EXISTS (SELECT 1 FROM trade_followup f WHERE f.trade_id=t.id AND f.kind='LEGACY_REVIEW'))
                ) ORDER BY t.deadline,t.id LIMIT 32
                """, UUID.class);
    }

    void serviceDue(UUID id) {
        Trade candidate = store.trade(id, false);
        UUID duty = candidate.restrictionHold() || needsRestriction(store.listing(candidate.parties())) ? routing.dutyCandidate(id) : null;
        store.locks(candidate.parties(), duty);
        Trade trade = store.lockTrade(id, candidate.parties());
        if (trade.state().terminal()) return;
        store.lockRoom(trade.roomId());
        store.lockRecipients(trade.parties());
        Listing listing = store.listing(trade.parties());
        trade = applyOverdue(trade, listing, null, duty);
        Instant now = listing.now();
        if (trade.state() == State.HANDOFF_REPORTED && trade.handoffAt() != null) {
            if (!now.isBefore(trade.handoffAt().plusSeconds(24 * 60 * 60))) {
                store.appendTrade(id, trade.version(), "TradeReceiptReminder.v1", null, null, "receipt-reminder", now,
                        Map.of("audienceRole", Side.BUYER));
            }
            Instant followUpAt = trade.handoffAt().plusSeconds(72 * 60 * 60);
            if (!now.isBefore(followUpAt) && followup(trade, "UNACKNOWLEDGED_HANDOFF", followUpAt)) {
                db.update("UPDATE trade SET version=version+1 WHERE id=?", id);
                store.appendTrade(id, trade.version() + 1, "TradeCaseReviewDue.v1", null, null, "handoff-followup", now,
                        Map.of("reviewQueue", "UNACKNOWLEDGED_HANDOFF"));
                trade = store.trade(id, false);
            }
        }
        if (trade.origin() == Origin.LEGACY && (trade.state() == State.HANDOFF_REPORTED || trade.restrictionHold() || trade.disputeHold())) {
            Instant followUpAt = trade.importAnchor().plusSeconds(14 * 24 * 60 * 60);
            if (!now.isBefore(followUpAt) && followup(trade, "LEGACY_REVIEW", followUpAt)) {
                // A legacy trade with a new handoff can have an independent unresolved-handoff follow-up.
                db.update("UPDATE trade SET version=version+1 WHERE id=?", trade.id());
                store.appendTrade(id, trade.version() + 1, "TradeCaseReviewDue.v1", null, null, "legacy-followup", now,
                        Map.of("reviewQueue", "LEGACY_REVIEW"));
            }
        }
    }

    private boolean followup(Trade trade, String kind, Instant dueAt) {
        return db.update("""
                INSERT INTO trade_followup(trade_id,kind,due_at) VALUES (?,?,?) ON CONFLICT DO NOTHING
                """, trade.id(), kind, timestamp(dueAt)) == 1;
    }
}
