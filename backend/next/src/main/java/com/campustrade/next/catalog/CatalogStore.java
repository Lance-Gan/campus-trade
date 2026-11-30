package com.campustrade.next.catalog;

import static com.campustrade.next.catalog.CatalogData.*;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Repository
class CatalogStore {
    static final String ZONE_COLUMNS = """
            z.id AS zone_id, z.name AS zone_name, z.suburb AS zone_suburb,
            z.latitude AS zone_latitude, z.longitude AS zone_longitude, z.demo AS zone_demo,
            z.community_id AS zone_community
            """;
    static final String COLUMNS = listingColumns("trust_summary(l.owner_id,'SELLER')::text");

    private static String listingColumns(String evidence) {
        return "l.*, a.display_name AS seller_name, " + evidence + " AS seller_evidence, " + """
            EXISTS (SELECT 1 FROM favorite f WHERE f.account_id = CAST(:viewer AS uuid) AND f.listing_id = l.id) AS is_favorite,
            EXISTS (SELECT 1 FROM account v WHERE v.id = CAST(:viewer AS uuid) AND v.active AND v.demo = l.demo
                         AND v.principal_kind = 'member' AND v.id <> l.owner_id) AS eligible_actor,
            (SELECT COALESCE(jsonb_agg(jsonb_build_array(m.id, m.width, m.height) ORDER BY p.position), '[]'::jsonb)::text
                 FROM listing_photo p JOIN listing_media m ON m.id = p.media_id AND m.state = 'ready'
                 WHERE p.listing_id = l.id) AS photos_json,
            CASE WHEN l.kind = 'bundle' OR :access = 'studio' THEN
                (SELECT coalesce(jsonb_agg(jsonb_build_object(
                        'itemId', CASE WHEN :access = 'studio' THEN i.item_id END,
                        'name', coalesce(i.name, item.name, nullif(btrim(source.title), ''), 'Untitled item'),
                        'photoId', i.photo_id, 'defects', i.defects) ORDER BY i.position), '[]'::jsonb)::text
                    FROM listing_inventory i JOIN catalog_inventory_item item ON item.id = i.item_id
                    LEFT JOIN listing source ON source.id = item.id AND item.name IS NULL AND i.name IS NULL
                    WHERE i.listing_id = l.id) ELSE '[]' END AS inventory_json,
            CASE WHEN :access = 'studio' THEN (SELECT count(*) FROM viewed v WHERE v.listing_id = l.id) END AS view_count,
            """ + ZONE_COLUMNS;
    }

    static final String JOINS = """
            JOIN account a ON a.id = l.owner_id
            LEFT JOIN pickup_zone z ON z.id = l.pickup_zone_id
            """;
    static final String PUBLIC_ACCESS = "catalog_listing_visible(l, CAST(:viewer AS uuid), :demo)";
    static final String OWNER_ACCESS = "l.owner_id = CAST(:viewer AS uuid) AND a.active";
    static final String REVIEW_ACCESS = "catalog_assigned_reviewer(l, CAST(:viewer AS uuid))";
    static final String TEXT_MATCH = """
            ({query} = '' OR ({isbn} <> '' AND l.search_isbn = {isbn})
               OR l.search_vector @@ websearch_to_tsquery('simple', {query})
               OR (length({query}) >= 3 AND l.search_title %> {query})
               OR (length({query}) < 3 AND strpos(l.search_title, {query}) > 0))
            """;
    private static final String SEARCH_CLAUSES = """
            (CASE :scope
                WHEN 'campus' THEN l.community_id = CAST(:community AS uuid) AND (
                    (SELECT catalog_active_member(CAST(:viewer AS uuid), CAST(:community AS uuid)))
                    OR (CAST(:viewer AS uuid) IS NULL AND :demo AND l.demo AND l.preview_revision = l.material_revision
                        AND EXISTS (SELECT 1 FROM community c WHERE c.id = l.community_id AND c.demo)))
                WHEN 'nearby' THEN l.scope = 'public' AND l.pickup_zone_id IS NOT NULL
                ELSE l.scope = 'public' END)
            AND (CAST(:category AS text) IS NULL OR l.category_id = :category)
            AND (CAST(:condition AS text) IS NULL OR l.condition = :condition)
            AND (CAST(:semester AS text) IS NULL OR lower(l.attributes->>'semester')=:semester)
            AND (CAST(:minimum AS bigint) IS NULL OR l.price_minor >= :minimum)
            AND (CAST(:maximum AS bigint) IS NULL OR l.price_minor <= :maximum)
            AND (CAST(:pickup AS timestamptz) IS NULL OR l.available_until <= :pickup)
            AND """ + textMatch(":query", ":isbn");
    private static final String SCORE = """
            CASE :sort
                WHEN 'price-asc' THEN -l.price_minor
                WHEN 'price-desc' THEN l.price_minor
                WHEN 'relevance' THEN CASE WHEN :query = '' THEN 0 ELSE
                    CAST(round(1000.0 * ts_rank_cd(l.search_vector, websearch_to_tsquery('simple', :query))) AS bigint)
                    + CAST(round(100.0 * word_similarity(:query, l.search_title)) AS bigint)
                    + CASE WHEN l.search_title = :query THEN 2000 ELSE 0 END
                    + CASE WHEN :isbn <> '' AND l.search_isbn = :isbn THEN 10000 ELSE 0 END
                    END
                ELSE 0 END
            """;
    private static final String FACET_QUERIES = """
            (SELECT COALESCE(jsonb_agg(jsonb_build_array(category_id, n) ORDER BY category_id), '[]'::jsonb)::text
                 FROM (SELECT category_id, count(*) n FROM candidates GROUP BY category_id) c) AS facet_categories,
            (SELECT COALESCE(jsonb_agg(jsonb_build_array(condition, n) ORDER BY condition), '[]'::jsonb)::text
                 FROM (SELECT condition, count(*) n FROM candidates GROUP BY condition) c) AS facet_conditions,
            (SELECT COALESCE(jsonb_agg(jsonb_build_array(pickup_zone_id, n) ORDER BY pickup_zone_id), '[]'::jsonb)::text
                 FROM (SELECT pickup_zone_id, count(*) n FROM candidates WHERE pickup_zone_id IS NOT NULL GROUP BY pickup_zone_id) c) AS facet_zones
            """;
    static String searchSql(boolean nearbyOrigin, boolean hasZone, boolean selectedArea, boolean trustFilter, boolean mapBounds) {
        String nearbyZones = nearbyOrigin ? """
                nearby_zones AS MATERIALIZED (
                    SELECT z.id FROM pickup_zone origin CROSS JOIN pickup_zone z
                    WHERE origin.id=:zone AND catalog_zone_visible(origin,CAST(:viewer AS uuid),:demo)
                      AND z.community_id IS NULL AND catalog_zone_distance(z,origin)<=:radius
                ),
                """ : "";
        String zoneFilter = nearbyOrigin ? " AND l.pickup_zone_id IN (SELECT id FROM nearby_zones)"
                : hasZone ? " AND l.pickup_zone_id=:zone" : "";
        if (mapBounds) zoneFilter += """
                 AND l.pickup_zone_id IN (SELECT id FROM pickup_zone
                     WHERE longitude BETWEEN :west AND :east AND latitude BETWEEN :south AND :north)
                """;
        // Without a selected area, the facet counts already are the complete radar counts.
        String initial = trustFilter ? "unscored" : selectedArea ? "scoped" : "candidates";
        String scored = trustFilter ? """
                , owners AS MATERIALIZED (SELECT DISTINCT owner_id FROM unscored),
                eligible_sellers AS MATERIALIZED (
                    SELECT owner_id FROM owners
                    WHERE trust_matches_filter(owner_id,:minScore,:includeNew)
                ),
                """ + (selectedArea ? "scoped" : "candidates") + """
                 AS MATERIALIZED (SELECT u.* FROM unscored u JOIN eligible_sellers USING(owner_id))
                """ : "";
        String selected = selectedArea ? ", candidates AS MATERIALIZED (SELECT * FROM scoped WHERE pickup_zone_id=:area)" : "";
        String areaCounts = selectedArea ? """
                (SELECT coalesce(jsonb_agg(jsonb_build_array(pickup_zone_id,n) ORDER BY pickup_zone_id),'[]')::text
                 FROM (SELECT pickup_zone_id,count(*) n FROM scoped WHERE pickup_zone_id IS NOT NULL GROUP BY pickup_zone_id) areas) AS radar_zones,
                """ : "";
        return "WITH " + nearbyZones + initial + """
                 AS MATERIALIZED (
                    SELECT l.id,l.owner_id,l.category_id,l.condition,l.pickup_zone_id,l.material_revision,l.published_at,
                """ + SCORE + """
                     AS sort_score
                    FROM catalog_visible_listings(CAST(:viewer AS uuid), :demo) l
                """ + " WHERE " + SEARCH_CLAUSES + zoneFilter + ")" + scored + selected
                + ", stats AS (SELECT count(*) AS total, " + areaCounts + """
                    COALESCE(bit_xor(hashtextextended(id::text || '/' || material_revision::text, 0)), 0) AS fingerprint,
            """ + FACET_QUERIES + """
                FROM candidates
            ), page AS (
                SELECT id, published_at, sort_score FROM candidates
                WHERE CAST(:last_score AS bigint) IS NULL OR
                    (sort_score, published_at, id) < (CAST(:last_score AS bigint), CAST(:last_time AS timestamptz), CAST(:last_id AS uuid))
                ORDER BY sort_score DESC, published_at DESC, id DESC LIMIT :rows
            ), page_sellers AS MATERIALIZED (
                SELECT seller_id, trust_summary(seller_id,'SELLER')::text AS seller_evidence FROM (
                    SELECT DISTINCT l.owner_id AS seller_id FROM page JOIN listing l ON l.id=page.id
                ) owners
            ), projection AS (
                SELECT page.sort_score,
            """ + listingColumns("page_sellers.seller_evidence")
                + " FROM page JOIN listing l ON l.id = page.id JOIN page_sellers ON page_sellers.seller_id=l.owner_id " + JOINS + """
            ) SELECT stats.*, projection.* FROM stats LEFT JOIN projection ON true
            ORDER BY projection.sort_score DESC, projection.published_at DESC, projection.id DESC
            """;
    }

    private final NamedParameterJdbcTemplate sql;
    private final ObjectMapper json;
    private final ListingCursor cursors;

    CatalogStore(NamedParameterJdbcTemplate sql, ObjectMapper json, ListingCursor cursors) {
        this.sql = sql;
        this.json = json;
        this.cursors = cursors;
    }

    Page search(UUID viewer, SearchCriteria criteria, int limit, String cursor) {
        String context = criteria.cursorContext(viewer);
        ListingCursor.Position position = cursors.decode(cursor, context);
        MapSqlParameterSource bindings = criteria.parameters(viewer).addValue("access", "public").addValue("rows", limit + 1)
                .addValue("last_score", position == null ? null : position.score())
                .addValue("last_time", position == null ? null : Timestamp.from(position.publishedAt()))
                .addValue("last_id", position == null ? null : position.listingId());
        boolean selectedArea = criteria.area() != null;
        String query = searchSql(criteria.zone() != null && criteria.scope().equals("nearby"),
                criteria.zone() != null, selectedArea, criteria.minScore() != null, criteria.bounds() != null);
        return sql.query(query, bindings, results -> {
            if (!results.next()) throw new IllegalStateException("Missing discovery summary");
            long fingerprint = results.getLong("fingerprint");
            if (position != null && position.fingerprint() != fingerprint) {
                throw CatalogHttp.conflict("Search results changed. Restart from the first page.");
            }
            long total = results.getLong("total");
            Facets facets = new Facets(facet(results, "facet_categories"), facet(results, "facet_conditions"), facet(results, "facet_zones"));
            List<Count> radarZones = selectedArea ? facet(results, "radar_zones") : facets.zones();
            List<Listing> items = new ArrayList<>(limit);
            ListingCursor.Position last = null;
            do {
                UUID id = results.getObject("id", UUID.class);
                if (id == null) break;
                if (items.size() == limit) return new Page(items, cursors.encode(last, context), total, facets, radarZones);
                Listing listing = listing(results, "public", viewer, criteria.demo());
                items.add(listing);
                last = new ListingCursor.Position(fingerprint, results.getLong("sort_score"), listing.publishedAt(), listing.id());
            } while (results.next());
            return new Page(items, null, total, facets, radarZones);
        });
    }

    Listing find(UUID id, UUID viewer, String access, boolean demo) {
        String predicate = switch (access) {
            case "studio" -> OWNER_ACCESS;
            case "review" -> REVIEW_ACCESS;
            default -> PUBLIC_ACCESS;
        };
        List<Listing> result = sql.query("SELECT " + COLUMNS + " FROM listing l " + JOINS + " WHERE l.id = :id AND " + predicate,
                projection(viewer, access, demo).addValue("id", id),
                (row, number) -> listing(row, access, viewer, demo));
        if (result.isEmpty()) throw CatalogHttp.missing();
        return result.getFirst();
    }

    List<Listing> ownerListings(UUID viewer) {
        return sql.query("SELECT " + COLUMNS + " FROM listing l " + JOINS + " WHERE " + OWNER_ACCESS
                        + " ORDER BY l.updated_at DESC, l.id DESC LIMIT 100", projection(viewer, "studio", false),
                (row, number) -> listing(row, "studio", viewer, false));
    }

    List<Listing> favorites(UUID viewer) {
        return sql.query("SELECT " + COLUMNS + " FROM favorite f JOIN listing l ON l.id = f.listing_id " + JOINS
                        + " WHERE f.account_id = CAST(:viewer AS uuid) AND " + PUBLIC_ACCESS
                        + " ORDER BY f.created_at DESC, l.id DESC LIMIT 100", projection(viewer, "public", false),
                (row, number) -> listing(row, "public", viewer, false));
    }

    Options options(UUID viewer, boolean demoPreview) {
        List<Category> categories = sql.query("SELECT id, name, attribute_fields::text FROM category WHERE active ORDER BY display_order",
                (row, number) -> {
                    List<Attribute> attributes = new ArrayList<>();
                    json.readTree(row.getString(3)).forEach(field -> attributes.add(new Attribute(field.get("key").asString(), field.get("label").asString())));
                    return new Category(row.getString(1), row.getString(2), attributes);
                });
        List<Zone> zones = sql.query("SELECT " + ZONE_COLUMNS + " FROM pickup_zone z "
                        + "WHERE catalog_zone_visible(z,CAST(:viewer AS uuid),:demo) "
                        + "ORDER BY demo DESC, z.name", projection(viewer, "public", demoPreview), (row, number) -> zone(row));
        UUID preview = null;
        if (viewer == null && demoPreview) {
            List<UUID> communities = sql.query("""
                    SELECT l.community_id FROM listing l JOIN community c ON c.id = l.community_id
                    WHERE c.demo AND l.scope = 'campus' AND catalog_listing_visible(l, NULL, true)
                    ORDER BY c.name, c.id LIMIT 1
                    """, (row, number) -> row.getObject(1, UUID.class));
            if (!communities.isEmpty()) preview = communities.getFirst();
        }
        return new Options(categories, CONDITIONS, zones, preview);
    }

    static MapSqlParameterSource projection(UUID viewer, String access, boolean demo) {
        return new MapSqlParameterSource().addValue("viewer", viewer).addValue("access", access).addValue("demo", demo);
    }

    static String textMatch(String query, String isbn) {
        return TEXT_MATCH.replace("{query}", query).replace("{isbn}", isbn);
    }

    Listing listing(ResultSet row, String access, UUID viewer, boolean demoPreview) throws SQLException {
        UUID id = row.getObject("id", UUID.class);
        UUID owner = row.getObject("owner_id", UUID.class);
        String editorial = row.getString("editorial");
        String availability = row.getString("availability");
        boolean reserved = row.getBoolean("reserved");
        boolean sold = row.getBoolean("sold");
        boolean demo = row.getBoolean("demo");
        boolean review = access.equals("review");
        boolean studio = access.equals("studio");
        String kind = row.getString("kind");
        String mediaQuery = review || studio ? "?context=" + access : (viewer == null && demo && demoPreview ? "?demo=true" : "");
        List<Photo> photos = new ArrayList<>();
        for (JsonNode photo : json.readTree(row.getString("photos_json"))) {
            UUID photoId = UUID.fromString(photo.get(0).asString());
            String url = "/api/v2/media/" + photoId + mediaQuery;
            String thumbnail = url + (mediaQuery.isEmpty() ? "?" : "&") + "variant=thumbnail";
            photos.add(new Photo(photoId, url, thumbnail, photo.get(1).asInt(), photo.get(2).asInt()));
        }
        Map<String, String> attributes = new LinkedHashMap<>();
        json.readTree(row.getString("attributes")).properties().forEach(entry -> attributes.put(entry.getKey(), entry.getValue().asString()));
        List<BundleItem> bundle = new ArrayList<>();
        List<InventoryLink> inventory = new ArrayList<>();
        for (JsonNode unit : json.readTree(row.getString("inventory_json"))) {
            String name = unit.get("name").asString();
            String photo = unit.get("photoId").asString(null);
            UUID photoId = photo == null ? null : UUID.fromString(photo);
            String defects = unit.get("defects").asString(null);
            if ("bundle".equals(kind)) bundle.add(new BundleItem(name, photoId, defects));
            if (studio) inventory.add(new InventoryLink(UUID.fromString(unit.get("itemId").asString()), name, photoId, defects));
        }
        List<String> actions = new ArrayList<>();
        if (studio) {
            if (!reserved && !sold && !editorial.equals("removed")) actions.add("edit");
            if (!reserved && !sold && (editorial.equals("draft") || editorial.equals("rejected"))) actions.add("submit");
            if (editorial.equals("approved") && availability.equals("listed")) actions.add("hide");
            if (!reserved && !sold && editorial.equals("approved") && availability.equals("off_shelf")) actions.add("relist");
        } else if (review) {
            if (editorial.equals("pending")) actions.addAll(List.of("approve", "reject"));
            if (editorial.equals("approved")) actions.add("takedown");
        } else if (owner.equals(viewer)) {
            actions.add("manage");
        } else if (row.getBoolean("eligible_actor")) {
            actions.addAll(List.of("favorite", "offer"));
            if (row.getObject("price_minor") != null) actions.add("reserve");
        }
        JsonNode trust = json.readTree(row.getString("seller_evidence"));
        return new Listing(id, row.getLong("revision"), row.getLong("material_revision"), row.getString("title"),
                row.getString("description"), row.getString("condition"), row.getString("defects"),
                row.getObject("price_minor", Long.class), row.getString("currency"), row.getString("category_id"),
                row.getString("scope"), row.getObject("community_id", UUID.class), row.getObject("pickup_zone_id", UUID.class),
                zone(row), instant(row, "available_until"), row.getString("pickup_preference"), attributes,
                editorial, availability, reserved, sold, demo, instant(row, "published_at"), instant(row, "updated_at"),
                new Seller(owner, row.getString("seller_name"), demo, trust.path("verifiedTrades").asLong(),
                        trust.path("score").isNumber() ? trust.path("score").asInt() : null, trust.path("strength").asString()), photos, row.getBoolean("is_favorite"), actions,
                review || studio ? row.getString("review_reason") : null, row.getObject("view_count", Long.class),
                kind, bundle, studio ? new Representation(kind, inventory) : null);
    }

    private List<Count> facet(ResultSet results, String column) throws SQLException {
        List<Count> counts = new ArrayList<>();
        for (JsonNode value : json.readTree(results.getString(column))) {
            if (!value.get(0).isNull()) counts.add(new Count(value.get(0).asString(), value.get(1).asLong()));
        }
        return counts;
    }

    static Zone zone(ResultSet row) throws SQLException {
        UUID id = row.getObject("zone_id", UUID.class);
        if (id == null) return null;
        return new Zone(id, row.getString("zone_name"), row.getString("zone_suburb"), row.getDouble("zone_latitude"),
                row.getDouble("zone_longitude"), row.getBoolean("zone_demo"), row.getObject("zone_community", UUID.class));
    }

    static Instant instant(ResultSet row, String column) throws SQLException {
        Timestamp timestamp = row.getTimestamp(column);
        return timestamp == null ? null : timestamp.toInstant();
    }
}
