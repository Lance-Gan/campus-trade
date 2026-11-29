package com.campustrade.next.discovery;

import static com.campustrade.next.discovery.WantHttp.checkRevision;
import static com.campustrade.next.discovery.WantHttp.missing;
import static com.campustrade.next.discovery.WantRequests.instant;

import com.campustrade.next.discovery.WantData.Proposal;
import jakarta.servlet.http.HttpServletRequest;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class WantProposals {
    private final JdbcTemplate jdbc;
    private final WantRequests requests;

    WantProposals(JdbcTemplate jdbc, WantRequests requests) {
        this.jdbc = jdbc;
        this.requests = requests;
    }

    @Transactional
    Proposal send(HttpServletRequest request, UUID seller, UUID id, long expected, UUID listing, long listingRevision) {
        UUID buyer = jdbc.queryForList("""
                SELECT r.buyer_id FROM want_request r WHERE r.id = ? AND want_request_visible(r, ?)
                """, UUID.class, id, seller).stream().findFirst().orElseThrow(WantHttp::missing);
        requests.lockActor(request, seller, buyer);
        jdbc.queryForList("SELECT id FROM want_request WHERE id = ? FOR NO KEY UPDATE", UUID.class, id);
        if (jdbc.queryForList("SELECT id FROM listing WHERE id = ? AND owner_id = ? FOR NO KEY UPDATE",
                UUID.class, listing, seller).isEmpty()) throw missing();
        if (!seller.equals(requests.actor(request))) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);

        Eligible eligible = jdbc.query("""
                SELECT r.terms_revision, m.listing_revision FROM want_request r
                CROSS JOIN LATERAL want_eligible_listings(r, ?, ?) m
                WHERE r.id = ? AND want_request_visible(r, ?)
                """, (row, index) -> new Eligible(row.getLong(1), row.getLong(2)), seller, listing, id, seller)
                .stream().findFirst().orElseThrow(WantHttp::missing);
        checkRevision(expected, eligible.requestRevision(), "This request changed. Reload the board before proposing.");
        checkRevision(listingRevision, eligible.listingRevision(), "Your listing changed. Reload the board before proposing.");

        Proposal previous = existing(id, expected, listing, listingRevision);
        if (previous != null) return previous;
        Long recent = jdbc.queryForObject("""
                SELECT count(*) FROM want_listing_proposal WHERE seller_id = ?
                    AND created_at > statement_timestamp() - interval '1 minute'
                """, Long.class, seller);
        if (recent >= 40) throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Try proposing again in a minute.");
        return jdbc.queryForObject("""
                INSERT INTO want_listing_proposal(request_id, request_revision, listing_id, listing_revision, seller_id)
                VALUES (?, ?, ?, ?, ?) RETURNING *
                """, WantProposals::proposal, id, expected, listing, listingRevision, seller);
    }

    private Proposal existing(UUID request, long revision, UUID listing, long listingRevision) {
        return jdbc.query("""
                SELECT * FROM want_listing_proposal WHERE request_id = ? AND request_revision = ?
                    AND listing_id = ? AND listing_revision = ?
                """, WantProposals::proposal, request, revision, listing, listingRevision).stream().findFirst().orElse(null);
    }

    private static Proposal proposal(ResultSet row, int index) throws SQLException {
        return new Proposal(row.getObject("request_id", UUID.class), row.getLong("request_revision"),
                row.getObject("listing_id", UUID.class), row.getLong("listing_revision"), instant(row, "created_at"));
    }

    private record Eligible(long requestRevision, long listingRevision) {}
}
