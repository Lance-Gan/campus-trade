package com.campustrade.next.communication;

import static com.campustrade.next.communication.CommunicationHttp.missing;

import com.campustrade.next.identity.IdentityService;
import com.campustrade.next.identity.IdentitySockets;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
class RoomAccess {
    private final JdbcTemplate jdbc;
    private final IdentityService identity;
    private final IdentitySockets live;

    RoomAccess(JdbcTemplate jdbc, IdentityService identity, IdentitySockets live) {
        this.jdbc = jdbc;
        this.identity = identity;
        this.live = live;
    }

    UUID actor(HttpServletRequest request) {
        return identity.requireUser(request);
    }

    void verify(HttpServletRequest request, UUID actor) {
        if (!actor.equals(identity.requireCurrentUser(request))) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
    }

    void guardViewer(HttpServletRequest request, UUID actor) {
        jdbc.queryForList("SELECT id FROM account WHERE id = ? FOR SHARE", UUID.class, actor);
        verify(request, actor);
    }

    void guardParties(HttpServletRequest request, UUID actor, UUID buyer, UUID seller) {
        // Other participant's disabled status restricts new activity, while history can survive.
        jdbc.queryForList("SELECT id FROM account WHERE id IN (?, ?) ORDER BY id FOR NO KEY UPDATE", UUID.class, buyer, seller);
        verify(request, actor);
    }

    void lockListing(UUID listing) {
        if (jdbc.queryForList("SELECT id FROM listing WHERE id = ? FOR NO KEY UPDATE", UUID.class, listing).isEmpty()) {
            throw missing();
        }
    }

    Context room(UUID actor, UUID room) {
        List<Context> contexts = jdbc.query("""
                SELECT r.buyer_id, r.seller_id, r.listing_id, r.head_sequence,
                    m.hidden_through_sequence, l.material_revision,
                    CASE WHEN l.scope = 'campus' THEN l.community_id END AS community_id,
                    communication_can_send(r) AS can_send, communication_room_blocked(r) AS blocked
                FROM deal_room r JOIN room_member_state m ON m.room_id = r.id AND m.account_id = ?
                JOIN listing l ON l.id = r.listing_id
                WHERE r.id = ? AND communication_room_readable(r, m.account_id)
                """, (row, index) -> new Context(room, row.getObject("listing_id", UUID.class),
                row.getObject("buyer_id", UUID.class), row.getObject("seller_id", UUID.class),
                row.getLong("head_sequence"), row.getLong("hidden_through_sequence"),
                row.getLong("material_revision"), row.getObject("community_id", UUID.class),
                row.getBoolean("can_send"), row.getBoolean("blocked")), actor, room);
        if (contexts.isEmpty()) throw missing();
        return contexts.getFirst();
    }

    Context lockRoom(HttpServletRequest request, UUID actor, UUID room) {
        Context initial = room(actor, room);
        guardParties(request, actor, initial.buyer(), initial.seller());
        lockListing(initial.listing());
        jdbc.queryForList("SELECT id FROM deal_room WHERE id = ? FOR NO KEY UPDATE", UUID.class, room);
        verify(request, actor);
        return room(actor, room);
    }

    String stamp(UUID actor) {
        String stamp = live.policyStamp(actor);
        if (stamp == null) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        return RoomCursor.fingerprint(stamp);
    }

    boolean online(UUID counterpart) {
        return live.online(counterpart);
    }

    static MapSqlParameterSource parameters(UUID viewer, UUID room) {
        return new MapSqlParameterSource("viewer", viewer).addValue("room", room);
    }

    record Context(UUID id, UUID listing, UUID buyer, UUID seller, long head, long hidden,
                   long materialRevision, UUID community, boolean canSend, boolean blocked) {
        UUID counterpart(UUID actor) {
            return actor.equals(buyer) ? seller : buyer;
        }

        void requireSend() {
            if (!canSend) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "This room is read-only.");
        }
    }
}
