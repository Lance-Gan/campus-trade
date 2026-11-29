package com.campustrade.next.trade;

import static com.campustrade.next.trade.TradeData.*;
import static com.campustrade.next.trade.TradeHttp.absent;
import static com.campustrade.next.trade.TradeHttp.conflict;

import com.campustrade.next.identity.IdentityService;
import jakarta.servlet.http.HttpServletRequest;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.function.Function;
import org.springframework.http.HttpStatus;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

@Component
class TradeStore {
    private final JdbcTemplate db;
    private final NamedParameterJdbcTemplate sql;
    private final IdentityService identity;
    private final ObjectMapper json;

    TradeStore(JdbcTemplate db, NamedParameterJdbcTemplate sql, IdentityService identity, ObjectMapper json) {
        this.db = db;
        this.sql = sql;
        this.identity = identity;
        this.json = json;
    }

    UUID actor(HttpServletRequest request) {
        return identity.requireUser(request);
    }

    @Transactional
    public <T> T read(HttpServletRequest request, Function<UUID, T> projection) {
        UUID viewer = actor(request);
        db.queryForList("SELECT id FROM account WHERE id=? FOR SHARE", UUID.class, viewer);
        reauthorize(viewer, request);
        T result = projection.apply(viewer);
        reauthorize(viewer, request);
        return result;
    }

    Parties listingParties(UUID id, UUID buyer) {
        return db.query("SELECT owner_id FROM listing WHERE id = ?", rows -> {
            if (!rows.next()) throw absent();
            return new Parties(id, buyer, uuid(rows, "owner_id"));
        }, id);
    }

    Parties offerParties(UUID id, UUID actor) {
        return participant("deal_offer", id, actor);
    }

    Parties tradeParties(UUID id, UUID actor) {
        return participant("trade", id, actor);
    }

    private Parties participant(String table, UUID id, UUID actor) {
        return db.query("SELECT listing_id,buyer_id,seller_id FROM " + table + " WHERE id=? AND ? IN (buyer_id,seller_id)",
                rows -> {
                    if (!rows.next()) throw absent();
                    return parties(rows);
                }, id, actor);
    }

    void locks(Parties parties, UUID... operators) {
        var accounts = new HashSet<>(List.of(parties.buyer(), parties.seller()));
        Arrays.stream(operators).filter(Objects::nonNull).forEach(accounts::add);
        sql.queryForList("SELECT id FROM account WHERE id IN (:accounts) ORDER BY id FOR UPDATE",
                Map.of("accounts", accounts), UUID.class);
        db.query("SELECT owner_id FROM listing WHERE id=? FOR UPDATE", rows -> {
            if (!rows.next() || !parties.seller().equals(uuid(rows, "owner_id"))) throw absent();
            return null;
        }, parties.listing());
    }

    void reauthorize(UUID actor, HttpServletRequest request) {
        if (!actor.equals(identity.requireCurrentUser(request))) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
    }

    Listing listing(Parties parties) {
        return db.query("""
                SELECT l.*, statement_timestamp() AS decision_time,
                    b.active AND s.active AND b.demo=l.demo AND s.demo=l.demo
                        AND b.principal_kind='member' AND s.principal_kind='member' AS accounts_eligible,
                    catalog_area_compatible(l.pickup_zone_id,l.scope,l.community_id,l.demo)
                    AND (l.scope='public' OR (catalog_active_member(b.id,l.community_id)
                        AND catalog_active_member(s.id,l.community_id))) AS campus_eligible,
                    EXISTS (SELECT 1 FROM account_block
                        WHERE (blocker_id=b.id AND blocked_id=s.id) OR (blocker_id=s.id AND blocked_id=b.id)) AS blocked,
                    EXISTS (SELECT 1 FROM consumed_listing WHERE listing_id=l.id) AS consumed
                FROM listing l JOIN account s ON s.id=l.owner_id JOIN account b ON b.id=?
                WHERE l.id=? AND s.id=?
                """, rows -> {
                    if (!rows.next()) throw absent();
                    return new Listing(parties, rows.getLong("revision"), rows.getLong("material_revision"), rows.getString("title"),
                            rows.getObject("price_minor", Long.class), rows.getString("editorial"), rows.getString("availability"),
                            rows.getString("scope"), uuid(rows, "community_id"), rows.getBoolean("demo"),
                            rows.getBoolean("reserved"), rows.getBoolean("sold"), rows.getBoolean("consumed"),
                            rows.getBoolean("accounts_eligible"), rows.getBoolean("campus_eligible"), rows.getBoolean("blocked"),
                            instant(rows, "available_until"), instant(rows, "decision_time"));
                }, parties.buyer(), parties.listing(), parties.seller());
    }

    Trade lockTrade(UUID id, Parties parties) {
        Trade trade = trade(id, true);
        if (!trade.parties().equals(parties)) throw absent();
        return trade;
    }

    Trade trade(UUID id, boolean lock) {
        return db.query("SELECT * FROM trade WHERE id=?" + (lock ? " FOR UPDATE" : ""), rows -> {
            if (!rows.next()) throw absent();
            return readTrade(rows);
        }, id);
    }

    Trade readTrade(ResultSet rows) throws SQLException {
        return new Trade(uuid(rows, "id"), parties(rows), uuid(rows, "room_id"), uuid(rows, "offer_id"),
                State.valueOf(rows.getString("state")), rows.getLong("version"), Origin.valueOf(rows.getString("origin")),
                rows.getBoolean("dispute_hold"), rows.getBoolean("restriction_hold"), instant(rows, "reserved_at"),
                instant(rows, "deadline"), instant(rows, "import_anchor"), instant(rows, "handoff_reported_at"),
                instant(rows, "receipt_confirmed_at"), instant(rows, "completed_at"), rows.getString("completion_basis"),
                json.readTree(rows.getString("snapshot")), rows.getString("buyer_alias"), rows.getString("seller_alias"),
                rows.getString("media_classification"));
    }

    boolean lockRetainedClaim(UUID listing) {
        return Boolean.TRUE.equals(db.query("""
                SELECT id FROM trade WHERE listing_id=? AND state IN ('LEGACY_PENDING_CONFIRM','RESERVED','HANDOFF_REPORTED','COMPLETED')
                FOR UPDATE
                """, ResultSet::next, listing));
    }

    UUID ensureRoom(Parties parties) {
        db.update("""
                INSERT INTO deal_room(listing_id,buyer_id,seller_id) VALUES (?,?,?)
                ON CONFLICT (listing_id,buyer_id,seller_id) DO NOTHING
                """, parties.listing(), parties.buyer(), parties.seller());
        return db.queryForObject("SELECT id FROM deal_room WHERE listing_id=? AND buyer_id=? AND seller_id=? FOR UPDATE",
                UUID.class, parties.listing(), parties.buyer(), parties.seller());
    }

    void lockRoom(UUID room) {
        db.queryForObject("SELECT id FROM deal_room WHERE id=? FOR UPDATE", UUID.class, room);
    }

    void lockRecipients(Parties parties) {
        db.query("SELECT trade_lock_event_recipients(ARRAY[?,?]::uuid[])", rows -> null, parties.buyer(), parties.seller());
    }

    void lockClaimRecipients(Parties parties) {
        db.query("""
                SELECT trade_lock_event_recipients(ARRAY(
                    SELECT ?::uuid UNION SELECT ?::uuid
                    UNION SELECT buyer_id FROM deal_offer WHERE listing_id=? AND state='OPEN'
                    UNION SELECT seller_id FROM deal_offer WHERE listing_id=? AND state='OPEN'
                ))
                """, rows -> null, parties.buyer(), parties.seller(), parties.listing(), parties.listing());
    }

    UUID claim(Listing listing, UUID room, UUID offer, long amount, UUID actor, UUID cause) {
        Parties parties = listing.parties();
        OffsetDateTime now = timestamp(listing.now());
        UUID id = db.query("""
                INSERT INTO trade(offer_id,room_id,listing_id,buyer_id,seller_id,state,reserved_at,deadline,snapshot,
                    buyer_alias,seller_alias,media_classification)
                SELECT ?,?,l.id,b.id,s.id,'RESERVED',?::timestamptz,
                    least(?::timestamptz+interval '24 hours',l.available_until),
                    jsonb_build_object('title',l.title,'condition',l.condition,'defects',l.defects,
                        'scope',l.scope,'amountMinor',?::bigint,'currency',l.currency,
                        'pickupZoneId',l.pickup_zone_id,'availableUntil',l.available_until,'listingRevision',l.material_revision)
                    || coalesce((SELECT jsonb_build_object('terms',terms) FROM deal_offer WHERE id=? AND terms IS NOT NULL), '{}'::jsonb)
                    || CASE WHEN l.kind='bundle' THEN jsonb_build_object('bundleItems', (
                        SELECT jsonb_agg(jsonb_build_object('name',i.name,'defects',i.defects) ORDER BY i.position)
                        FROM listing_inventory i WHERE i.listing_id=l.id))
                        ELSE '{}'::jsonb END
                    || CASE WHEN l.scope='campus' THEN jsonb_build_object('communityId',l.community_id) ELSE '{}'::jsonb END,
                    b.display_name,s.display_name,
                    CASE WHEN NOT EXISTS (SELECT 1 FROM listing_photo p JOIN listing_media m ON m.id=p.media_id
                        WHERE p.listing_id=l.id AND m.state='ready') THEN 'UNAVAILABLE'
                        WHEN l.scope='campus' THEN 'CAMPUS_LISTING' ELSE 'PUBLIC_LISTING' END
                FROM listing l JOIN account b ON b.id=? JOIN account s ON s.id=l.owner_id WHERE l.id=?
                ON CONFLICT (listing_id) WHERE state IN ('RESERVED','HANDOFF_REPORTED','COMPLETED','LEGACY_PENDING_CONFIRM')
                DO NOTHING RETURNING id
                """, rows -> rows.next() ? uuid(rows, "id") : null,
                offer, room, now, now, amount, offer, parties.buyer(), parties.listing());
        if (id == null) throw conflict("This item already has a claim.");
        try {
            db.update("UPDATE listing SET reserved=true,revision=revision+1,updated_at=? WHERE id=?", now, parties.listing());
        } catch (DataIntegrityViolationException failure) {
            if (failure.getMostSpecificCause() instanceof SQLException sql && "23P01".equals(sql.getSQLState())) {
                throw conflict("An inventory item is already listed or claimed on another listing.");
            }
            throw failure;
        }
        appendTrade(id, 1, "TradeReserved.v1", actor, cause, null, listing.now(),
                Map.of("origin", Origin.NATIVE, "state", State.RESERVED));
        return id;
    }

    void release(Trade trade, Instant now) {
        db.update("""
                UPDATE listing AS l SET reserved=false,revision=revision+1,updated_at=?
                WHERE id=? AND reserved AND NOT EXISTS (
                    SELECT 1 FROM trade t WHERE t.listing_id=l.id
                    AND t.state IN ('RESERVED','HANDOFF_REPORTED','COMPLETED','LEGACY_PENDING_CONFIRM'))
                """, timestamp(now), trade.parties().listing());
    }

    void consume(Trade trade, Instant now) {
        db.update("INSERT INTO consumed_listing(listing_id) VALUES (?) ON CONFLICT DO NOTHING", trade.parties().listing());
        db.update("UPDATE listing SET sold=true,reserved=false,revision=revision+1,updated_at=? WHERE id=?",
                timestamp(now), trade.parties().listing());
    }

    UUID appendTrade(UUID trade, long version, String type, UUID actor, UUID cause, String eventKey,
                     Instant now, Map<String, ?> payload) {
        return db.query("""
                INSERT INTO trade_event(trade_id,aggregate_version,event_type,actor_id,causation_id,event_key,occurred_at,payload)
                VALUES (?,?,?,?,?,?,?,CAST(? AS jsonb))
                ON CONFLICT (trade_id,event_key) DO NOTHING RETURNING id
                """, rows -> rows.next() ? uuid(rows, "id") : null,
                trade, version, type, actor, cause, eventKey, timestamp(now), json.writeValueAsString(payload));
    }

    void appendOffer(Offer offer, long version, String type, UUID actor, UUID cause, Instant now, Map<String, ?> payload) {
        db.update("""
                INSERT INTO deal_offer_event(offer_id,aggregate_version,event_type,actor_id,causation_id,occurred_at,payload)
                VALUES (?,?,?,?,?,?,CAST(? AS jsonb))
                """, offer.id(), version, type, actor, cause, timestamp(now), json.writeValueAsString(payload));
    }

    static OffsetDateTime timestamp(Instant instant) {
        return instant == null ? null : instant.atOffset(ZoneOffset.UTC);
    }

    static Instant instant(ResultSet rows, String column) throws SQLException {
        var value = rows.getObject(column, OffsetDateTime.class);
        return value == null ? null : value.toInstant();
    }

    static UUID uuid(ResultSet rows, String column) throws SQLException {
        return rows.getObject(column, UUID.class);
    }

    static Parties parties(ResultSet rows) throws SQLException {
        return new Parties(uuid(rows, "listing_id"), uuid(rows, "buyer_id"), uuid(rows, "seller_id"));
    }

    static Instant earlier(Instant first, Instant second) {
        if (second == null || first.isBefore(second)) return first;
        return second;
    }

    boolean snapshotAudience(Trade trade, Listing listing) {
        var scope = trade.snapshot().get("scope");
        if (!listing.hasAudience() || listing.moderationHold() || scope == null) return false;
        String zone = trade.snapshot().path("pickupZoneId").asString(null);
        if (zone != null && !Boolean.TRUE.equals(db.queryForObject(
                "SELECT catalog_area_compatible(?,?,?,?)",Boolean.class,UUID.fromString(zone),
                scope.asString(),listing.communityId(),listing.demo()))) return false;
        if ("public".equals(scope.asString())) return "public".equals(listing.scope());
        // A campus scope change must not expose a previous community's accepted terms.
        var community = trade.snapshot().get("communityId");
        return "campus".equals(listing.scope())
                && (community != null && community.isString()
                    ? Objects.equals(community.asString(), Objects.toString(listing.communityId(), null))
                    : trade.snapshot().path("listingRevision").asLong() == listing.materialRevision());
    }
}
