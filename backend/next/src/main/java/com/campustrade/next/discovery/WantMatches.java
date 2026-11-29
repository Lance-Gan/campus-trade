package com.campustrade.next.discovery;

import static com.campustrade.next.discovery.WantData.*;
import static com.campustrade.next.discovery.WantRequests.instant;
import static com.campustrade.next.discovery.WantRequests.strings;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

@Repository
class WantMatches {
    static final String RANK = "m.relevance DESC, m.proximity_band, m.published_at DESC, m.listing_id";
    static final String MATCH_COLUMNS = """
            l.id, l.revision, l.title, l.condition, l.price_minor, l.scope, z.name AS pickup_area,
            m.distance_km, cardinality(r.category_ids) > 0 AS category_matched, r.keywords <> '' AS keywords_matched
            """;

    private final JdbcTemplate jdbc;
    private final ObjectMapper json;
    private final WantRequests requests;

    WantMatches(JdbcTemplate jdbc, ObjectMapper json, WantRequests requests) {
        this.jdbc = jdbc;
        this.json = json;
        this.requests = requests;
    }

    MatchPage buyer(UUID actor, UUID id) {
        requests.get(actor, id);
        List<Match> matches = jdbc.query("SELECT " + MATCH_COLUMNS + """
                FROM want_request r
                CROSS JOIN LATERAL want_eligible_listings(r) m
                JOIN listing l ON l.id = m.listing_id AND l.revision = m.listing_revision
                JOIN pickup_zone z ON z.id = l.pickup_zone_id
                WHERE r.id = ? AND r.buyer_id = ?
                ORDER BY
                """ + RANK + " LIMIT 40", (row, index) -> match(row), id, actor);
        List<SuggestedListing> proposals = jdbc.query("SELECT p.created_at AS proposed_at, " + MATCH_COLUMNS + """
                FROM want_request r
                JOIN want_listing_proposal p ON p.request_id = r.id AND p.request_revision = r.terms_revision
                CROSS JOIN LATERAL want_eligible_listings(r, p.seller_id, p.listing_id) m
                JOIN listing l ON l.id = m.listing_id AND l.revision = m.listing_revision
                JOIN pickup_zone z ON z.id = l.pickup_zone_id
                WHERE r.id = ? AND r.buyer_id = ? AND p.listing_revision = m.listing_revision
                ORDER BY p.created_at DESC, p.listing_id LIMIT 40
                """, (row, index) -> new SuggestedListing(match(row), instant(row, "proposed_at")), id, actor);
        return new MatchPage(matches, proposals);
    }

    List<SellerRequest> seller(UUID actor) {
        return jdbc.query("""
                SELECT r.id, r.terms_revision AS revision, r.min_price_minor, r.max_price_minor, r.conditions, r.deadline,
                    ARRAY(SELECT c.name FROM category c WHERE c.id = ANY(r.category_ids)
                          ORDER BY c.display_order) AS categories, options.items::text AS eligible_listings
                FROM want_request r
                CROSS JOIN LATERAL (
                    SELECT jsonb_agg(jsonb_build_object(
                        'listing', jsonb_build_object('id', l.id, 'revision', l.revision, 'title', l.title,
                            'condition', l.condition, 'priceMinor', l.price_minor, 'scope', l.scope, 'pickupArea', z.name),
                        'proposed', p.request_id IS NOT NULL) ORDER BY
                """ + RANK + """
                    ) AS items
                    FROM (
                        SELECT * FROM want_eligible_listings(r, ?) m ORDER BY
                """ + RANK + """
                        LIMIT 20
                    ) m JOIN listing l ON l.id = m.listing_id AND l.revision = m.listing_revision
                    JOIN pickup_zone z ON z.id = l.pickup_zone_id
                    LEFT JOIN want_listing_proposal p ON p.request_id = r.id AND p.request_revision = r.terms_revision
                        AND p.listing_id = m.listing_id AND p.listing_revision = m.listing_revision
                ) options
                WHERE r.closed_at IS NULL AND r.deadline > statement_timestamp() AND want_request_visible(r, ?)
                    AND options.items IS NOT NULL
                ORDER BY r.terms_updated_at DESC, r.id LIMIT 50
                """, (row, index) -> new SellerRequest(row.getObject("id", UUID.class), row.getLong("revision"),
                strings(row, "categories"), row.getLong("min_price_minor"), row.getLong("max_price_minor"),
                strings(row, "conditions"), instant(row, "deadline"),
                json.readValue(row.getString("eligible_listings"), new TypeReference<List<SellerChoice>>() {})), actor, actor);
    }

    static Match match(ResultSet row) throws SQLException {
        Listing listing = new Listing(row.getObject("id", UUID.class), row.getLong("revision"), row.getString("title"),
                row.getString("condition"), row.getLong("price_minor"), row.getString("pickup_area"), row.getString("scope"));
        List<String> reasons = new ArrayList<>(List.of("Within your budget", listing.pickupArea()));
        if (row.getBoolean("category_matched")) reasons.add("Requested category");
        if (row.getBoolean("keywords_matched")) reasons.add("Requested keywords");
        reasons.add("Accepted condition");
        return new Match(listing, List.copyOf(reasons), row.getObject("distance_km", Double.class));
    }
}
