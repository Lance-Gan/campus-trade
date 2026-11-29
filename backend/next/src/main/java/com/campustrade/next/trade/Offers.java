package com.campustrade.next.trade;

import com.campustrade.next.identity.IdentityService;
import jakarta.servlet.http.HttpServletRequest;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

@Service
public class Offers {
    record Card(UUID id, UUID listingId, String title, long amountMinor, String currency,
                String state, long revision, String side, Instant expiresAt, UUID tradeId, Instant reservationDeadline) {}
    record Event(String type, Instant occurredAt) {}

    private final JdbcTemplate db;
    private final IdentityService identity;
    private final ObjectMapper json;

    public Offers(JdbcTemplate db, IdentityService identity, ObjectMapper json) {
        this.db = db;
        this.identity = identity;
        this.json = json;
    }

    private static final String CARDS = """
        SELECT o.*, t.id AS trade_id, t.state AS trade_state,t.deadline,
               CASE WHEN o.state='OPEN' AND o.expires_at<=clock_timestamp() THEN 'EXPIRED' ELSE o.state END AS offer_state,
               CASE WHEN listing_visible(l.id, ?) THEN l.title
                WHEN t.id IS NOT NULL AND t.snapshot->>'scope'='public'
                AND l.scope='public' AND l.editorial='approved'
                AND EXISTS (SELECT FROM account a WHERE a.id=l.owner_id AND a.active)
                AND NOT EXISTS (SELECT 1 FROM account_block WHERE
                    (blocker_id=o.buyer_id AND blocked_id=o.seller_id) OR
                    (blocker_id=o.seller_id AND blocked_id=o.buyer_id))
                THEN t.snapshot->>'title' ELSE 'Reserved item' END AS safe_title
        FROM deal_offer o JOIN listing l ON l.id=o.listing_id LEFT JOIN trade t ON t.offer_id=o.id
        """;

    List<Card> mine(UUID viewer) {
        return db.query(CARDS + """
                WHERE (o.buyer_id=? OR o.seller_id=?)
                AND (t.id IS NOT NULL OR listing_visible(l.id, ?))
                ORDER BY o.created_at DESC,o.id LIMIT 100
                """, (rs,i) -> card(rs, viewer), viewer, viewer, viewer, viewer);
    }

    List<Event> timeline(UUID viewer, UUID trade) {
        List<Event> events = db.query("""
                SELECT e.event_type,e.occurred_at FROM trade_event e JOIN trade t ON t.id=e.trade_id
                WHERE t.id=? AND (t.buyer_id=? OR t.seller_id=?) ORDER BY e.occurred_at,e.id
                """, (rs,i) -> new Event(rs.getString(1),rs.getTimestamp(2).toInstant()), trade,viewer,viewer);
        if (events.isEmpty()) throw absent();
        return events;
    }

    private Card card(ResultSet rs, UUID viewer) throws SQLException {
        return new Card(rs.getObject("id", UUID.class), rs.getObject("listing_id", UUID.class),
                rs.getString("safe_title"), rs.getLong("amount_minor"), rs.getString("currency"),
                "EXPIRED".equals(rs.getString("trade_state")) ? "EXPIRED" : rs.getString("offer_state"),
                rs.getLong("revision"), viewer.equals(rs.getObject("seller_id", UUID.class)) ? "SELLER" : "BUYER",
                rs.getTimestamp("expires_at").toInstant(), rs.getObject("trade_id", UUID.class),
                rs.getTimestamp("deadline") == null ? null : rs.getTimestamp("deadline").toInstant());
    }

    private Card findCard(UUID id, UUID viewer) {
        return db.queryForObject(CARDS + " WHERE o.id=? AND (o.buyer_id=? OR o.seller_id=?)",
                (rs,i) -> card(rs, viewer), viewer,id,viewer,viewer);
    }

    @Transactional
    public Card propose(HttpServletRequest request, UUID listing, long amount, long expected, String key) {
        UUID buyer = identity.requireUser(request);
        UUID seller = db.query("SELECT owner_id FROM listing WHERE id=?", rs -> rs.next()
                ? rs.getObject(1, UUID.class) : null, listing);
        if (seller == null) throw absent();
        lockParties(buyer, seller);
        Map<String,Object> terms = lockListing(listing);
        identity.requireCurrentUser(request);
        if (seller.equals(buyer)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "You own this item.");
        String fingerprint = listing + "/" + expected + "/" + amount;
        Card repeat = receipt(buyer, "propose", key, fingerprint);
        if (repeat != null) return replay(repeat, buyer);
        checkEligible(listing, buyer, seller);
        if (((Number)terms.get("revision")).longValue() != expected) throw stale();
        db.update("""
                UPDATE deal_offer SET state='EXPIRED',revision=revision+1 WHERE listing_id=?
                AND state='OPEN' AND expires_at<=clock_timestamp()
                """, listing);
        UUID id = db.query("""
                INSERT INTO deal_offer(listing_id,buyer_id,seller_id,listing_revision,amount_minor,currency,state,expires_at)
                SELECT id,?,owner_id,material_revision,?,currency,'OPEN',
                       least(clock_timestamp()+interval '24 hours', available_until) FROM listing WHERE id=?
                ON CONFLICT DO NOTHING RETURNING id
                """, rs -> rs.next() ? rs.getObject(1, UUID.class) : null, buyer,amount,listing);
        if (id == null) throw conflict("You already have an open offer on this item.");
        return remember(buyer, "propose", key, fingerprint, findCard(id, buyer));
    }

    @Transactional
    public Card accept(HttpServletRequest request, UUID offer, long expected, String key) {
        UUID seller = identity.requireUser(request);
        var parties = db.queryForList("SELECT buyer_id,listing_id FROM deal_offer WHERE id=? AND seller_id=?",offer,seller);
        if (parties.isEmpty()) throw absent();
        UUID buyer = (UUID) parties.getFirst().get("buyer_id");
        UUID listing = (UUID) parties.getFirst().get("listing_id");
        lockParties(buyer, seller);
        lockListing(listing);
        identity.requireCurrentUser(request);
        String fingerprint = offer + "/" + expected;
        Card repeat = receipt(seller, "accept", key, fingerprint);
        if (repeat != null) return replay(repeat, seller);
        boolean actionable = Boolean.TRUE.equals(db.queryForObject(
                "SELECT state='OPEN' FROM deal_offer WHERE id=?", Boolean.class, offer));
        if (!actionable) throw conflict("This offer is closed.");
        checkEligible(listing, buyer, seller);
        Integer won = db.update("""
                UPDATE deal_offer o SET state='ACCEPTED',revision=o.revision+1 FROM listing l
                WHERE o.id=? AND o.revision=? AND o.state='OPEN' AND o.expires_at>clock_timestamp()
                AND l.id=o.listing_id AND o.listing_revision=l.material_revision
                AND (l.available_until IS NULL OR l.available_until>clock_timestamp())
                """,offer,expected);
        if (won != 1) throw conflict("This offer has changed or expired.");
        UUID trade = db.queryForObject("""
                INSERT INTO trade(offer_id,listing_id,buyer_id,seller_id,state,deadline,snapshot)
                SELECT o.id,l.id,o.buyer_id,o.seller_id,'RESERVED',
                       least(clock_timestamp()+interval '24 hours',l.available_until),
                       jsonb_build_object('title',l.title,'condition',l.condition,'defects',l.defects,
                           'scope',l.scope,'amountMinor',o.amount_minor,'currency',o.currency,
                           'pickupZoneId',l.pickup_zone_id,'availableUntil',l.available_until,'listingRevision',l.material_revision)
                FROM deal_offer o JOIN listing l ON l.id=o.listing_id WHERE o.id=? RETURNING id
                """, UUID.class,offer);
        db.update("UPDATE listing SET reserved=true,revision=revision+1 WHERE id=?", listing);
        db.update("UPDATE deal_offer SET state='ITEM_CLAIMED',revision=revision+1 WHERE listing_id=? AND state='OPEN'",listing);
        db.update("INSERT INTO trade_event(trade_id,event_type) VALUES (?,'TradeReserved.v1')", trade);
        return remember(seller, "accept", key, fingerprint, findCard(offer,seller));
    }

    private void lockParties(UUID buyer, UUID seller) {
        db.queryForList("SELECT id FROM account WHERE id IN (?,?) ORDER BY id FOR UPDATE", UUID.class,buyer,seller);
    }

    private Map<String,Object> lockListing(UUID id) {
        return db.queryForMap("SELECT id,revision FROM listing WHERE id=? FOR UPDATE",id);
    }

    private void checkEligible(UUID listing, UUID buyer, UUID seller) {
        Boolean visible = db.queryForObject("""
                SELECT listing_visible(?,?) AND b.active AND s.active AND b.demo=s.demo AND b.principal_kind='member' AND s.principal_kind='member'
                  AND NOT EXISTS (SELECT 1 FROM consumed_listing WHERE listing_id=?)
                FROM account b CROSS JOIN account s WHERE b.id=? AND s.id=?
                """, Boolean.class,listing,buyer,listing,buyer,seller);
        if (!Boolean.TRUE.equals(visible)) throw absent();
    }

    private Card receipt(UUID actor, String command, String key, String fingerprint) {
        if (!key.matches("[A-Za-z0-9_-]{8,128}")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid idempotency key.");
        }
        var rows = db.queryForList("SELECT fingerprint,response FROM trade_command_receipt WHERE actor_id=? AND command=? AND key=?",
                actor,command,key);
        if (rows.isEmpty()) return null;
        if (!fingerprint.equals(rows.getFirst().get("fingerprint"))) throw conflict("This key was used for different terms.");
        return json.readValue((String)rows.getFirst().get("response"), Card.class);
    }

    private Card replay(Card prior, UUID actor) {
        var visible = db.queryForObject("""
                SELECT listing_visible(l.id,?) AND l.material_revision=o.listing_revision
                FROM listing l JOIN deal_offer o ON o.listing_id=l.id WHERE o.id=?
                """, Boolean.class,actor,prior.id());
        if (!Boolean.TRUE.equals(visible)) {
            Card current = findCard(prior.id(),actor);
            if (current.tradeId() == null) throw absent();
            return new Card(prior.id(),prior.listingId(),current.title(),prior.amountMinor(),prior.currency(),
                    prior.state(),prior.revision(),prior.side(),prior.expiresAt(),prior.tradeId(),prior.reservationDeadline());
        }
        return prior;
    }

    private Card remember(UUID actor, String command, String key, String fingerprint, Card result) {
        db.update("INSERT INTO trade_command_receipt(actor_id,command,key,fingerprint,response,offer_id) VALUES (?,?,?,?,?,?)",
                actor,command,key,fingerprint,json.writeValueAsString(result),result.id());
        return result;
    }

    private static ResponseStatusException absent() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND,"Item or offer unavailable.");
    }
    private static ResponseStatusException stale() {
        return new ResponseStatusException(HttpStatus.PRECONDITION_FAILED,"Refresh the item before making an offer.");
    }
    private static ResponseStatusException conflict(String reason) {
        return new ResponseStatusException(HttpStatus.CONFLICT,reason);
    }
}
