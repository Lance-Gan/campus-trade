package com.campustrade.next.communication;

import static com.campustrade.next.communication.CommunicationHttp.*;
import static com.campustrade.next.communication.RoomAccess.parameters;

import jakarta.servlet.http.HttpServletRequest;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class Rooms {
    private static final String ROOM_VIEW = """
            SELECT r.id, r.buyer_id, r.seller_id,
                CASE WHEN listing_access.visible THEN r.listing_id END AS listing_id,
                CASE WHEN listing_access.visible THEN l.title
                     ELSE COALESCE(trade_info.title, 'Listing conversation') END AS title,
                peer.id AS counterpart_id, CASE WHEN peer.active THEN peer.display_name ELSE 'Member' END AS counterpart_name,
                trade_info.id AS trade_id, latest_offer.id AS latest_offer_id,
                communication_can_send(r) AS can_send, own.hidden_at, messages.unread_count,
                activity.updated_at
            FROM room_member_state own JOIN deal_room r ON r.id = own.room_id
            JOIN listing l ON l.id = r.listing_id
            JOIN account peer ON peer.id = CASE WHEN :viewer = r.buyer_id THEN r.seller_id ELSE r.buyer_id END
            CROSS JOIN LATERAL (
                SELECT communication_room_blocked(r) AS blocked
            ) room_policy
            LEFT JOIN LATERAL (
                SELECT o.id, o.created_at FROM deal_offer o WHERE o.room_id = r.id ORDER BY o.offer_number DESC LIMIT 1
            ) latest_offer ON true
            LEFT JOIN LATERAL (
                SELECT t.id, t.reserved_at,
                    CASE WHEN l.editorial NOT IN ('hidden','removed')
                        AND peer.active AND peer.principal_kind = 'member' AND peer.demo = l.demo AND NOT room_policy.blocked
                        AND catalog_area_compatible(l.pickup_zone_id,l.scope,l.community_id,l.demo)
                        AND catalog_area_compatible((t.snapshot->>'pickupZoneId')::uuid,l.scope,l.community_id,l.demo)
                        AND t.snapshot->>'scope' = l.scope
                        AND (l.scope = 'public' OR (
                            catalog_active_member(r.buyer_id, l.community_id) AND catalog_active_member(r.seller_id, l.community_id)
                            AND CASE WHEN jsonb_typeof(t.snapshot->'communityId') = 'string'
                                THEN t.snapshot->>'communityId' = l.community_id::text
                                ELSE t.snapshot->>'listingRevision' = l.material_revision::text END
                        ))
                    THEN t.snapshot->>'title' END AS title,
                    (SELECT max(e.occurred_at) FROM trade_event e WHERE e.trade_id = t.id
                      AND trade_event_visible_to_participant(e.event_type,e.actor_id,:viewer,r.buyer_id)) AS moved_at
                FROM trade t WHERE t.room_id = r.id
                ORDER BY (t.state IN ('RESERVED','LEGACY_PENDING_CONFIRM','HANDOFF_REPORTED')) DESC,
                    t.reserved_at DESC, t.id DESC LIMIT 1
            ) trade_info ON true
            CROSS JOIN LATERAL (
                SELECT catalog_listing_visible(l, r.buyer_id, false) AS visible
            ) listing_access
            CROSS JOIN LATERAL (
                SELECT COALESCE(max(m.sequence), 0) AS visible_head, max(m.created_at) AS last_visible,
                    count(*) FILTER (WHERE m.sender_id <> :viewer AND m.read_at IS NULL) AS unread_count
                FROM room_message m WHERE m.room_id = r.id AND m.sequence > own.hidden_through_sequence
                  AND communication_message_visible(m, r, :viewer, own.hidden_through_sequence)
            ) messages
            CROSS JOIN LATERAL (
                SELECT greatest(r.created_at, messages.last_visible, latest_offer.created_at,
                    trade_info.reserved_at, trade_info.moved_at) AS updated_at
            ) activity
            WHERE own.account_id = :viewer AND communication_room_readable(r, :viewer)
            """;
    private static final String ATTACHMENT_AVAILABLE = """
            a.state = 'attached' AND communication_room_media_current(a, r)
                AND a.audience_community_id IS NOT DISTINCT FROM m.community_id AS attachment_available
            """;

    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate sql;
    private final RoomAccess access;
    private final RoomChanges changes;
    private final RoomCursor cursor;

    Rooms(JdbcTemplate jdbc, NamedParameterJdbcTemplate sql, RoomAccess access, RoomChanges changes, RoomCursor cursor) {
        this.jdbc = jdbc;
        this.sql = sql;
        this.access = access;
        this.changes = changes;
        this.cursor = cursor;
    }

    @Transactional
    Room start(UUID listing, long expected, UUID key, HttpServletRequest request) {
        UUID actor = access.actor(request);
        UUID seller = jdbc.queryForList("SELECT owner_id FROM listing WHERE id = ?", UUID.class, listing)
                .stream().findFirst().orElseThrow(CommunicationHttp::missing);
        if (actor.equals(seller)) throw missing();
        access.guardParties(request, actor, actor, seller);
        access.lockListing(listing);
        access.verify(request, actor);

        UUID previous = changes.receipt(actor, "room-start", key, listing, expected);
        if (previous != null) return view(actor, previous);

        List<Long> found = jdbc.queryForList("""
                SELECT l.revision FROM listing l
                JOIN account buyer ON buyer.id = ? AND buyer.active AND buyer.principal_kind = 'member' AND buyer.demo = l.demo
                JOIN account seller ON seller.id = l.owner_id AND seller.principal_kind = 'member'
                WHERE l.id = ? AND l.owner_id = ? AND catalog_listing_visible(l, buyer.id, false)
                    AND NOT EXISTS (SELECT 1 FROM consumed_listing c WHERE c.listing_id = l.id)
                    AND NOT EXISTS (SELECT 1 FROM trade t WHERE t.listing_id = l.id
                        AND t.state IN ('RESERVED','LEGACY_PENDING_CONFIRM','HANDOFF_REPORTED','COMPLETED'))
                """, Long.class, actor, listing, seller);
        if (found.isEmpty()) throw missing();
        if (found.getFirst() != expected) throw new ResponseStatusException(
                HttpStatus.PRECONDITION_FAILED, "Reload the listing before opening the room.");

        UUID id = jdbc.queryForList("""
                INSERT INTO deal_room(listing_id, buyer_id, seller_id) VALUES (?, ?, ?)
                ON CONFLICT (listing_id, buyer_id, seller_id) DO NOTHING RETURNING id
                """, UUID.class, listing, actor, seller).stream().findFirst().orElse(null);
        if (id == null) {
            id = jdbc.queryForObject("SELECT id FROM deal_room WHERE listing_id = ? AND buyer_id = ? AND seller_id = ?",
                    UUID.class, listing, actor, seller);
        } else {
            changes.room(actor, UUID.randomUUID(), "RoomCreated.v1", actor, id, 0, null);
        }
        changes.remember(actor, "room-start", key, listing, expected, id);
        return view(actor, id);
    }

    @Transactional
    Room get(UUID room, HttpServletRequest request) {
        UUID actor = access.actor(request);
        access.guardViewer(request, actor);
        return view(actor, room);
    }

    @Transactional
    RoomPage list(String before, int limit, HttpServletRequest request) {
        UUID actor = access.actor(request);
        access.guardViewer(request, actor);
        String purpose = "rooms/" + access.stamp(actor);
        RoomCursor.Position position = RoomCursor.Position.from(cursor.open(actor, purpose, before));
        var params = parameters(actor, null).addValue("time", position.time()).addValue("id", position.id())
                .addValue("size", limit + 1);
        List<Room> rooms = sql.query(ROOM_VIEW + """
                AND (own.hidden_at IS NULL OR messages.visible_head > 0)
                AND (r.buyer_id = :viewer OR latest_offer.id IS NOT NULL OR trade_info.id IS NOT NULL
                    OR messages.visible_head > 0)
                AND (CAST(:time AS timestamptz) IS NULL OR (activity.updated_at, r.id) < (:time, :id))
                ORDER BY activity.updated_at DESC, r.id DESC LIMIT :size
                """, params, (row, index) -> room(row, actor));
        List<Room> page = rooms.subList(0, Math.min(limit, rooms.size()));
        String nextBefore = rooms.size() > limit ? cursor.seal(actor, purpose,
                new RoomCursor.Position(page.getLast().updatedAt(), page.getLast().id()).value()) : null;
        return new RoomPage(page, nextBefore);
    }

    @Transactional
    MessagePage messages(UUID room, String before, int limit, HttpServletRequest request) {
        UUID actor = access.actor(request);
        access.guardViewer(request, actor);
        RoomAccess.Context context = access.room(actor, room);
        String purpose = "messages/" + room + "/" + access.stamp(actor) + "/" + context.hidden()
                + "/" + context.materialRevision();
        String position = cursor.open(actor, purpose, before);
        Long through = position == null ? null : Long.parseLong(position);
        List<PositionedMessage> messages = jdbc.query("""
                SELECT m.*, communication_room_blocked(r) AS peer_blocked,
                """ + ATTACHMENT_AVAILABLE + """
                FROM room_message m JOIN deal_room r ON r.id = m.room_id
                JOIN room_member_state own ON own.room_id = r.id AND own.account_id = ?
                LEFT JOIN room_media a ON a.id = m.attachment_id AND a.room_id = r.id AND a.owner_id = m.sender_id
                WHERE r.id = ? AND (CAST(? AS bigint) IS NULL OR m.sequence < ?)
                  AND m.sequence > own.hidden_through_sequence
                  AND communication_message_visible(m, r, own.account_id, own.hidden_through_sequence)
                ORDER BY m.sequence DESC LIMIT ?
                """, (row, index) -> new PositionedMessage(row.getLong("sequence"),
                        message(row, actor, row.getBoolean("peer_blocked"), row.getBoolean("attachment_available"))),
                actor, room, through, through, limit + 1);
        List<PositionedMessage> page = messages.subList(0, Math.min(limit, messages.size()));
        String nextBefore = messages.size() > limit
                ? cursor.seal(actor, purpose, String.format(Locale.ROOT, "%019d", page.getLast().sequence())) : null;
        return new MessagePage(page.stream().map(PositionedMessage::message).toList(), nextBefore);
    }

    @Transactional
    Message send(UUID room, MessageInput input, UUID key, HttpServletRequest request) {
        UUID actor = access.actor(request);
        RoomAccess.Context context = access.lockRoom(request, actor, room);
        if (!key.equals(input.clientMessageId())) throw invalid("The message ID must match the Idempotency-Key.");
        String text = normalize(input.text());
        if (text == null && input.attachmentId() == null) throw invalid("Enter a message or attach a photo.");

        List<Message> existing = jdbc.query("""
                SELECT m.*,
                """ + ATTACHMENT_AVAILABLE + """
                FROM room_message m JOIN deal_room r ON r.id = m.room_id
                LEFT JOIN room_media a ON a.id = m.attachment_id AND a.room_id = r.id AND a.owner_id = m.sender_id
                WHERE m.sender_id = ? AND m.client_message_id = ?
                """,
                (row, index) -> {
                    if (!room.equals(row.getObject("room_id", UUID.class))) throw differentMessage();
                    if (!visibleMessage(actor, room, row.getObject("id", UUID.class))) throw missing();
                    if (!Objects.equals(row.getString("text"), text)
                            || !Objects.equals(row.getObject("attachment_id", UUID.class), input.attachmentId())) {
                        throw differentMessage();
                    }
                    return message(row, actor, context.blocked(), row.getBoolean("attachment_available"));
                }, actor, key);
        if (!existing.isEmpty()) return existing.getFirst();

        context.requireSend();
        Long sent = jdbc.queryForObject("""
                SELECT count(*) FROM room_message WHERE sender_id = ? AND created_at > statement_timestamp() - interval '1 minute'
                """, Long.class, actor);
        if (sent >= 60) throw limited("Too many messages. Try again in a minute.");

        if (input.attachmentId() != null) {
            int attached = jdbc.update("""
                    UPDATE room_media a SET state = 'attached'
                    FROM deal_room r WHERE r.id = a.room_id AND a.id = ? AND a.room_id = ? AND a.owner_id = ?
                      AND a.state = 'ready' AND a.expires_at > statement_timestamp() AND communication_room_media_current(a, r)
                    """, input.attachmentId(), room, actor);
            if (attached != 1) throw invalid("Choose an unused photo uploaded for this room's current audience.");
        }
        Long sequence = jdbc.queryForObject("""
                UPDATE deal_room SET head_sequence = head_sequence + 1, last_message_at = clock_timestamp()
                WHERE id = ? RETURNING head_sequence
                """, Long.class, room);
        Message posted = jdbc.queryForObject("""
                INSERT INTO room_message(room_id, sequence, sender_id, client_message_id, text, attachment_id, community_id)
                VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *
                """, (row, index) -> message(row, actor, false, true), room, sequence, actor, key, text,
                input.attachmentId(), context.community());
        UUID counterpart = context.counterpart(actor);
        changes.lockRecipients(actor, counterpart);
        changes.room(actor, posted.id(), "RoomMessagePosted.v1", actor, room, sequence, sequence);
        changes.room(counterpart, posted.id(), "RoomMessagePosted.v1", actor, room, sequence, sequence);
        return posted;
    }

    @Transactional
    Room read(UUID room, List<UUID> messageIds, HttpServletRequest request) {
        UUID actor = access.actor(request);
        RoomAccess.Context context = access.lockRoom(request, actor, room);
        if (messageIds == null || messageIds.isEmpty() || messageIds.size() > 100
                || messageIds.stream().anyMatch(Objects::isNull)) {
            throw invalid("Choose one to 100 messages you viewed.");
        }
        MapSqlParameterSource params = parameters(actor, room).addValue("ids", messageIds.stream().distinct().toList())
                .addValue("hidden", context.hidden());
        // A newer message can be viewed before earlier pages. Mark only the inbound messages the viewer observed.
        List<Long> marked = sql.queryForList("""
                UPDATE room_message m SET read_at = clock_timestamp()
                FROM deal_room r WHERE r.id = m.room_id AND r.id = :room AND m.sender_id <> :viewer AND m.read_at IS NULL
                  AND m.id IN (:ids) AND communication_message_visible(m, r, :viewer, :hidden)
                RETURNING m.sequence
                """, params, Long.class);
        if (!marked.isEmpty()) {
            long newestSeen = marked.stream().mapToLong(Long::longValue).max().orElseThrow();
            long watermark = jdbc.queryForObject("""
                    UPDATE room_member_state SET last_read_sequence = greatest(last_read_sequence, ?)
                    WHERE room_id = ? AND account_id = ? RETURNING last_read_sequence
                    """, Long.class, newestSeen, room, actor);
            UUID event = UUID.randomUUID();
            UUID counterpart = context.counterpart(actor);
            if (!context.blocked()) {
                changes.lockRecipients(actor, counterpart);
                changes.room(counterpart, event, "RoomRead.v1", actor, room, watermark, null);
            }
            changes.room(actor, event, "RoomRead.v1", actor, room, watermark, null);
        }
        return view(actor, room);
    }

    @Transactional
    Room hide(UUID room, UUID key, HttpServletRequest request) {
        UUID actor = access.actor(request);
        RoomAccess.Context context = access.lockRoom(request, actor, room);
        if (changes.receipt(actor, "room-hide", key, room, null) != null) return view(actor, room);
        jdbc.update("""
                UPDATE room_member_state SET hidden_through_sequence = greatest(hidden_through_sequence, ?),
                    hidden_at = clock_timestamp()
                WHERE room_id = ? AND account_id = ?
                """, context.head(), room, actor);
        changes.room(actor, UUID.randomUUID(), "RoomHidden.v1", actor, room, context.head(), null);
        changes.remember(actor, "room-hide", key, room, null, room);
        return view(actor, room);
    }

    @Transactional
    Presence presence(UUID room, HttpServletRequest request) {
        UUID actor = access.actor(request);
        access.guardViewer(request, actor);
        RoomAccess.Context context = access.room(actor, room);
        boolean online = context.canSend() && access.online(context.counterpart(actor));
        return new Presence(online && access.room(actor, room).canSend());
    }

    private Room view(UUID actor, UUID room) {
        return sql.query(ROOM_VIEW + " AND r.id = :room", parameters(actor, room), (row, index) -> room(row, actor))
                .stream().findFirst().orElseThrow(CommunicationHttp::missing);
    }

    private boolean visibleMessage(UUID actor, UUID room, UUID id) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM room_message m JOIN deal_room r ON r.id = m.room_id
                    JOIN room_member_state own ON own.room_id = r.id AND own.account_id = ?
                    WHERE r.id = ? AND m.id = ?
                      AND communication_message_visible(m, r, own.account_id, own.hidden_through_sequence))
                """, Boolean.class, actor, room, id));
    }

    private static Room room(ResultSet row, UUID actor) throws SQLException {
        UUID buyer = row.getObject("buyer_id", UUID.class);
        List<String> actions = row.getBoolean("can_send") ? List.of("send-message", "hide") : List.of("hide");
        return new Room(row.getObject("id", UUID.class), row.getObject("listing_id", UUID.class), row.getString("title"),
                row.getObject("counterpart_id", UUID.class), row.getString("counterpart_name"), buyer,
                row.getObject("seller_id", UUID.class), actor.equals(buyer) ? "buyer" : "seller",
                row.getObject("trade_id", UUID.class), row.getObject("latest_offer_id", UUID.class), actions,
                row.getObject("hidden_at", OffsetDateTime.class), row.getLong("unread_count"),
                row.getObject("updated_at", OffsetDateTime.class));
    }

    private static Message message(ResultSet row, UUID actor, boolean blocked, boolean attachmentAvailable) throws SQLException {
        UUID sender = row.getObject("sender_id", UUID.class);
        boolean own = sender.equals(actor);
        return new Message(row.getObject("id", UUID.class), sender,
                row.getObject("client_message_id", UUID.class), row.getString("text"),
                attachmentAvailable && (own || !blocked) ? row.getObject("attachment_id", UUID.class) : null,
                row.getObject("created_at", OffsetDateTime.class),
                own && blocked ? null : row.getObject("read_at", OffsetDateTime.class));
    }

    private static String normalize(String raw) {
        if (raw == null) return null;
        String text = raw.replace("\r\n", "\n").replace('\r', '\n').strip();
        if (text.isEmpty()) return null;
        if (text.codePointCount(0, text.length()) > 2000 || text.codePoints().anyMatch(
                c -> (Character.isISOControl(c) && c != '\n' && c != '\t') || (c >= 0xd800 && c <= 0xdfff))) {
            throw invalid("Enter up to 2,000 characters of plain text.");
        }
        return text;
    }

    private static ResponseStatusException differentMessage() {
        return conflict("This message ID was used for a different request.");
    }

    record Room(UUID id, UUID listingId, String title, UUID counterpartId, String counterpartName,
                UUID buyerId, UUID sellerId, String side, UUID tradeId, UUID latestOfferId, List<String> allowedActions,
                OffsetDateTime historyHiddenAt, long unreadCount, OffsetDateTime updatedAt) {}
    record RoomPage(List<Room> rooms, String nextBefore) {}
    record Message(UUID id, UUID senderId, UUID clientMessageId, String text, UUID attachmentId,
                   OffsetDateTime createdAt, OffsetDateTime readAt) {}
    record MessagePage(List<Message> messages, String nextBefore) {}
    record MessageInput(UUID clientMessageId, String text, UUID attachmentId) {}
    record Presence(boolean counterpartOnline) {}
    private record PositionedMessage(long sequence, Message message) {}
}
