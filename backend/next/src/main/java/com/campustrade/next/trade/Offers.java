package com.campustrade.next.trade;

import static com.campustrade.next.trade.TradeData.*;
import static com.campustrade.next.trade.TradeHttp.*;
import static com.campustrade.next.trade.TradeStore.*;

import jakarta.servlet.http.HttpServletRequest;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class Offers {
    private static final String CARDS = """
            SELECT o.*, t.id AS trade_id, t.state AS trade_state, t.deadline,
                (t.id IS NOT NULL OR (policy.audience AND l.editorial='approved' AND l.availability='listed')) AS readable,
                CASE WHEN t.id IS NOT NULL AND policy.audience AND l.editorial NOT IN ('removed','hidden')
                    AND catalog_area_compatible((t.snapshot->>'pickupZoneId')::uuid,l.scope,l.community_id,l.demo)
                    AND t.snapshot->>'scope'=l.scope AND (l.scope='public' OR
                        COALESCE(t.snapshot->>'communityId'=l.community_id::text,
                                 t.snapshot->>'listingRevision'=l.material_revision::text))
                    THEN t.snapshot->>'title'
                    WHEN t.id IS NULL AND policy.audience AND l.editorial='approved' AND l.availability='listed'
                        AND l.material_revision=o.listing_revision THEN COALESCE(o.offered_title,l.title)
                    END AS safe_title,
                o.expires_at<=statement_timestamp()
                    OR (l.available_until IS NOT NULL AND l.available_until<=statement_timestamp()) AS deadline_reached,
                policy.audience AND l.editorial='approved' AND l.availability='listed' AND NOT l.reserved AND NOT l.sold
                    AND NOT EXISTS (SELECT 1 FROM consumed_listing c WHERE c.listing_id=l.id)
                    AND o.listing_revision=l.material_revision AS can_act
            FROM deal_offer o JOIN listing l ON l.id=o.listing_id
            JOIN account b ON b.id=o.buyer_id JOIN account s ON s.id=o.seller_id
            LEFT JOIN trade t ON t.offer_id=o.id
            CROSS JOIN LATERAL (
                SELECT b.active AND s.active AND b.demo=l.demo AND s.demo=l.demo
                    AND b.principal_kind='member' AND s.principal_kind='member'
                    AND catalog_area_compatible(l.pickup_zone_id,l.scope,l.community_id,l.demo)
                    AND (l.scope='public' OR (catalog_active_member(b.id,l.community_id)
                        AND catalog_active_member(s.id,l.community_id)))
                    AND NOT EXISTS (SELECT 1 FROM account_block
                        WHERE (blocker_id=b.id AND blocked_id=s.id) OR (blocker_id=s.id AND blocked_id=b.id)) AS audience
            ) policy
            """;
    private static final String READABLE = "SELECT * FROM (" + CARDS + ") authorized WHERE readable AND ? IN (buyer_id,seller_id) ";

    private final JdbcTemplate db;
    private final TradeStore store;
    private final TradeReceipts receipts;
    private final TradeWork trades;

    public Offers(JdbcTemplate db, TradeStore store, TradeReceipts receipts, TradeWork trades) {
        this.db = db;
        this.store = store;
        this.receipts = receipts;
        this.trades = trades;
    }

    List<Card> mine(UUID viewer, UUID before, int limit, Boolean sent) {
        if (before != null) one(viewer, before);
        return db.query(READABLE + """
                AND (?::boolean IS NULL OR ((proposer_side='BUYER')=(buyer_id=?))=?)
                AND (?::uuid IS NULL OR (created_at,id)<(SELECT o.created_at,o.id FROM deal_offer o WHERE o.id=?))
                ORDER BY created_at DESC,id DESC LIMIT ?
                """, (rows, number) -> card(rows, viewer, true, null), viewer, sent, viewer, sent, before, before, limit);
    }

    Card one(UUID viewer, UUID offer) {
        return one(viewer, offer, null);
    }

    private Card one(UUID viewer, UUID offer, UUID requestId) {
        return db.query(READABLE + "AND id=?", rows -> {
            if (!rows.next()) throw absent();
            return card(rows, viewer, false, requestId);
        }, viewer, offer);
    }

    List<Card> room(UUID viewer, UUID room, UUID before, int limit) {
        List<UUID> allowed = db.queryForList("SELECT id FROM deal_room WHERE id=? AND ? IN (buyer_id,seller_id)", UUID.class, room, viewer);
        if (allowed.isEmpty()) throw absent();
        Card anchor = before == null ? null : one(viewer, before);
        if (anchor != null && !room.equals(anchor.roomId())) throw absent();
        return db.query(READABLE + "AND room_id=? AND offer_number<? ORDER BY offer_number DESC LIMIT ?",
                (rows, number) -> card(rows, viewer, false, null), viewer, room,
                anchor == null ? Long.MAX_VALUE : anchor.offerNumber(), limit);
    }

    private Card card(ResultSet rows, UUID viewer, boolean historicalDisplay, UUID requestId) throws SQLException {
        Offer offer = readOffer(rows);
        Side side = offer.parties().side(viewer);
        String tradeStatus = rows.getString("trade_state");
        State tradeState = tradeStatus == null ? null : State.valueOf(tradeStatus);
        OfferState state = offer.state();
        boolean overdue = rows.getBoolean("deadline_reached");
        if ((state == OfferState.OPEN && overdue) || (historicalDisplay && tradeState == State.EXPIRED)) state = OfferState.EXPIRED;
        List<String> actions = state == OfferState.OPEN && rows.getBoolean("can_act") && !overdue
                ? offerActions(offer, side) : List.of();
        String title = rows.getString("safe_title");
        return new Card(offer.id(), offer.parties().listing(), title == null ? "Reserved item" : title,
                offer.amount(), offer.currency(), state, offer.revision(), side, offer.expiresAt(), uuid(rows, "trade_id"),
                instant(rows, "deadline"), offer.roomId(), offer.predecessorId(), offer.number(), offer.proposer(),
                offer.proposer().other(), actions, offer.listingRevision(), tradeState, requestId,
                title == null ? null : rows.getString("terms"));
    }

    @Transactional
    public Card propose(HttpServletRequest request, UUID listing, Terms terms, long expected, String key) {
        UUID actor = store.actor(request);
        Parties parties = store.listingParties(listing, actor);
        if (parties.seller().equals(actor)) throw forbidden();
        store.locks(parties);
        store.reauthorize(actor, request);
        Listing current = store.listing(parties);
        if (!current.hasAudience()) throw absent();
        String oldFingerprint = terms.expiresAt() == null && terms.terms() == null
                ? listing + "/" + expected + "/" + terms.amountMinor() : null;
        var command = receipts.command(actor, "propose", key, listing, expected, oldFingerprint, terms);
        Card prior = receipts.prior(command, Card.class);
        if (prior != null) {
            Card refreshed = one(actor, prior.id());
            if (refreshed.listingRevision() != current.materialRevision()) throw absent();
            return replay(prior, refreshed);
        }
        Card previous = previousSubmission(command, current);
        if (previous != null) return previous;
        available(current, false);
        if (current.revision() != expected) throw stale();
        lockOpen(listing, actor);
        UUID room = store.ensureRoom(parties);
        store.lockRecipients(parties);
        store.reauthorize(actor, request);
        current = store.listing(parties);
        available(current, false);
        Offer open = openInRoom(room);
        if (open != null) {
            if (current.now().isBefore(open.expiresAt())) throw conflict("You already have an open offer on this item.");
            close(open, OfferState.EXPIRED, null, command.requestId(), current.now());
        }
        Offer offer = createOffer(current, room, null, Side.BUYER, terms);
        store.appendOffer(offer, 1, "OfferOpened.v1", actor, command.requestId(), current.now(), Map.of("state", OfferState.OPEN));
        return receipts.remember(command, offer.id(), null, one(actor, offer.id(), command.requestId()));
    }

    @Transactional(noRollbackFor = DeadlineReached.class)
    public Card change(HttpServletRequest request, UUID id, OfferAction action, Terms terms, long expected, String key) {
        UUID actor = store.actor(request);
        Parties parties = store.offerParties(id, actor);
        store.locks(parties);
        boolean claimExists = action == OfferAction.ACCEPT && store.lockRetainedClaim(parties.listing());
        if (action == OfferAction.ACCEPT) lockOpen(parties.listing(), null);
        Offer offer = offer(id, true);
        if (!offer.parties().equals(parties)) throw absent();
        store.reauthorize(actor, request);
        Listing listing = store.listing(parties);
        Side side = parties.side(actor);
        if (!listing.hasAudience() && offer.state() != OfferState.ACCEPTED) throw absent();
        if (!offerActions(offer, side).contains(command(action))) throw forbidden();
        String oldFingerprint = action == OfferAction.ACCEPT ? id + "/" + expected : null;
        var command = receipts.command(actor, command(action), key, id, expected, oldFingerprint, terms);
        Card prior = receipts.prior(command, Card.class);
        if (prior != null) return replay(prior, one(actor, prior.id()));
        if (offer.state() != OfferState.OPEN) throw conflict("This offer is closed.");
        if (offer.revision() != expected) throw stale();
        store.lockRoom(offer.roomId());
        if (action == OfferAction.ACCEPT) store.lockClaimRecipients(parties);
        else store.lockRecipients(parties);
        store.reauthorize(actor, request);
        listing = store.listing(parties);
        if (!listing.hasAudience()) throw absent();
        if (!listing.now().isBefore(offer.expiresAt()) || !listing.withinPickupWindow()) {
            close(offer, OfferState.EXPIRED, null, command.requestId(), listing.now());
            throw new DeadlineReached();
        }
        if (offer.listingRevision() != listing.materialRevision()) throw conflict("The item's terms have changed.");
        available(listing, claimExists);
        UUID result = offer.id();
        UUID trade = null;
        switch (action) {
            case ACCEPT -> {
                close(offer, OfferState.ACCEPTED, actor, command.requestId(), listing.now());
                trade = store.claim(listing, offer.roomId(), offer.id(), offer.amount(), actor, command.requestId());
                closeCompeting(listing, command.requestId());
            }
            case COUNTER -> {
                close(offer, OfferState.SUPERSEDED, actor, command.requestId(), listing.now());
                Offer counter = createOffer(listing, offer.roomId(), offer.id(), side, terms);
                result = counter.id();
                store.appendOffer(counter, 1, "OfferCountered.v1", actor, command.requestId(), listing.now(),
                        Map.of("state", OfferState.OPEN, "predecessorId", offer.id()));
            }
            case REJECT -> close(offer, OfferState.REJECTED, actor, command.requestId(), listing.now());
            case WITHDRAW -> close(offer, OfferState.WITHDRAWN, actor, command.requestId(), listing.now());
        }
        return receipts.remember(command, result, trade, one(actor, result, command.requestId()));
    }

    @Transactional
    public TradeView reserve(HttpServletRequest request, UUID id, long expected, String key) {
        UUID actor = store.actor(request);
        Parties parties = store.listingParties(id, actor);
        if (parties.seller().equals(actor)) throw forbidden();
        store.locks(parties);
        boolean claimExists = store.lockRetainedClaim(id);
        store.reauthorize(actor, request);
        Listing listing = store.listing(parties);
        if (!listing.hasCurrentTerms() && !hasPriorTrade(parties)) throw absent();
        var command = receipts.command(actor, "reserve", key, id, expected, null, null);
        TradeView prior = receipts.prior(command, TradeView.class);
        if (prior != null) return trades.replay(prior, actor);
        available(listing, claimExists);
        if (listing.revision() != expected) throw stale();
        lockOpen(id, null);
        UUID room = store.ensureRoom(parties);
        store.lockClaimRecipients(parties);
        store.reauthorize(actor, request);
        listing = store.listing(parties);
        available(listing, claimExists);
        if (listing.priceMinor() == null) throw conflict("This item does not have an asking price.");
        UUID trade = store.claim(listing, room, null, listing.priceMinor(), actor, command.requestId());
        closeCompeting(listing, command.requestId());
        return receipts.remember(command, null, trade, trades.view(actor, trade, command.requestId()));
    }

    private boolean hasPriorTrade(Parties parties) {
        return Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM trade WHERE listing_id=? AND buyer_id=? AND seller_id=?)
                """, Boolean.class, parties.listing(), parties.buyer(), parties.seller()));
    }

    private Card replay(Card prior, Card current) {
        return new Card(prior.id(), prior.listingId(), current.title(), prior.amountMinor(), prior.currency(), prior.state(),
                prior.revision(), prior.side(), prior.expiresAt(), prior.tradeId(), prior.reservationDeadline(), current.roomId(),
                current.predecessorId(), current.offerNumber(), current.proposerSide(), current.addresseeSide(),
                current.allowedActions(), current.listingRevision(), prior.tradeState() == null && prior.tradeId() != null
                    ? State.RESERVED : prior.tradeState(), prior.requestId(), current.terms());
    }

    private Card previousSubmission(TradeReceipts.Command command, Listing listing) {
        return db.query("""
                SELECT offer_id,request_id,
                    input_digest = sha256(convert_to(?, 'UTF8')) OR
                    input_digest = sha256(convert_to(?, 'UTF8')) AS same_request
                FROM offer_submission WHERE buyer_id=? AND key_digest=sha256(convert_to(?, 'UTF8'))
                """, rows -> {
            if (!rows.next()) return null;
            if (!rows.getBoolean("same_request")) throw conflict("This key was used for different terms.");
            Card current = one(command.actor(), uuid(rows, "offer_id"), uuid(rows, "request_id"));
            if (current.listingRevision() != listing.materialRevision()) throw absent();
            return current;
        }, command.fingerprint(), command.v3Fingerprint(), command.actor(), command.key());
    }

    private static void available(Listing item, boolean claimExists) {
        if (!item.hasCurrentTerms()) throw absent();
        if (!item.withinPickupWindow()) throw conflict("The pickup deadline has passed.");
        if (claimExists || item.consumed() || item.reserved() || item.sold()) throw conflict("This item already has a claim.");
    }

    private static List<String> offerActions(Offer offer, Side side) {
        if (offer.proposer() == side) return List.of("withdraw");
        return List.of("accept", "counter", "reject");
    }

    private Offer createOffer(Listing listing, UUID room, UUID predecessor, Side proposer, Terms terms) {
        Instant expiry = earlier(earlier(listing.now().plusSeconds(24 * 60 * 60), listing.pickupBy()), terms.expiresAt());
        if (!expiry.isAfter(listing.now())) throw invalid("The offer expiry must be in the future.");
        Parties parties = listing.parties();
        UUID id = db.queryForObject("""
                INSERT INTO deal_offer(listing_id,buyer_id,seller_id,listing_revision,amount_minor,currency,state,created_at,
                    expires_at,room_id,predecessor_id,offer_number,proposer_side,offered_title,terms)
                VALUES (?,?,?,?,?,'AUD','OPEN',?,?,?,?,(SELECT coalesce(max(offer_number),0)+1 FROM deal_offer WHERE room_id=?),?,?,?)
                RETURNING id
                """, UUID.class, parties.listing(), parties.buyer(), parties.seller(), listing.materialRevision(),
                terms.amountMinor(), timestamp(listing.now()), timestamp(expiry), room, predecessor, room,
                proposer.name(), listing.title(), terms.terms());
        return offer(id, false);
    }

    private void lockOpen(UUID listing, UUID buyer) {
        if (buyer == null) {
            db.queryForList("SELECT id FROM deal_offer WHERE listing_id=? AND state='OPEN' ORDER BY id FOR UPDATE", UUID.class, listing);
        } else {
            db.queryForList("SELECT id FROM deal_offer WHERE listing_id=? AND buyer_id=? AND state='OPEN' ORDER BY id FOR UPDATE",
                    UUID.class, listing, buyer);
        }
    }

    private Offer offer(UUID id, boolean lock) {
        return db.query("SELECT * FROM deal_offer WHERE id=?" + (lock ? " FOR UPDATE" : ""), rows -> {
            if (!rows.next()) throw absent();
            return readOffer(rows);
        }, id);
    }

    private Offer openInRoom(UUID room) {
        return db.query("SELECT * FROM deal_offer WHERE room_id=? AND state='OPEN'",
                rows -> rows.next() ? readOffer(rows) : null, room);
    }

    private Offer readOffer(ResultSet rows) throws SQLException {
        return new Offer(uuid(rows, "id"), parties(rows), uuid(rows, "room_id"), uuid(rows, "predecessor_id"),
                rows.getLong("offer_number"), rows.getLong("revision"), rows.getLong("listing_revision"), rows.getLong("amount_minor"),
                rows.getString("currency"), Side.valueOf(rows.getString("proposer_side")),
                OfferState.valueOf(rows.getString("state")), rows.getString("offered_title"), instant(rows, "expires_at"));
    }

    private void close(Offer offer, OfferState state, UUID actor, UUID cause, Instant now) {
        db.update("UPDATE deal_offer SET state=?,revision=revision+1 WHERE id=?", state.name(), offer.id());
        String type = switch (state) {
            case ACCEPTED -> "OfferAccepted.v1";
            case SUPERSEDED -> "OfferSuperseded.v1";
            case REJECTED -> "OfferRejected.v1";
            case WITHDRAWN -> "OfferWithdrawn.v1";
            case EXPIRED -> "OfferExpired.v1";
            default -> throw new IllegalArgumentException("Unsupported offer state");
        };
        store.appendOffer(offer, offer.revision() + 1, type, actor, cause, now, Map.of("state", state));
    }

    private void closeCompeting(Listing listing, UUID cause) {
        db.update("""
                WITH changed AS (
                    UPDATE deal_offer SET state=CASE WHEN expires_at<=? THEN 'EXPIRED' ELSE 'ITEM_CLAIMED' END,
                        revision=revision+1
                    WHERE listing_id=? AND state='OPEN' RETURNING id,state,revision
                )
                INSERT INTO deal_offer_event(offer_id,aggregate_version,event_type,causation_id,occurred_at,payload)
                SELECT id,revision,CASE WHEN state='EXPIRED' THEN 'OfferExpired.v1' ELSE 'OfferItemClaimed.v1' END,
                    ?,?,jsonb_build_object('state',state)
                FROM changed ORDER BY id
                """, timestamp(listing.now()), listing.parties().listing(), cause, timestamp(listing.now()));
    }

    List<UUID> due() {
        return db.queryForList("""
                SELECT id FROM deal_offer WHERE state='OPEN' AND expires_at<=statement_timestamp()
                ORDER BY expires_at,id LIMIT 32
                """, UUID.class);
    }

    void expire(UUID id) {
        Offer candidate = offer(id, false);
        store.locks(candidate.parties());
        Offer current = offer(id, true);
        if (current.state() != OfferState.OPEN) return;
        store.lockRoom(current.roomId());
        store.lockRecipients(current.parties());
        Instant now = store.listing(current.parties()).now();
        if (!now.isBefore(current.expiresAt())) close(current, OfferState.EXPIRED, null, null, now);
    }
}
