package com.campustrade.next.catalog;

import static com.campustrade.next.catalog.CatalogData.*;
import static com.campustrade.next.catalog.CatalogHttp.*;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;

@Service
class SavedSearches {
    private static final Set<String> FILTERS = Set.of("scope", "community", "zone", "radiusKm", "q", "category", "condition",
            "minPriceMinor", "maxPriceMinor", "pickupBy", "sort", "area", "semester", "minScore", "includeNew");
    private static final String STORE_MATCH = """
            l.id = e.listing_id AND l.material_revision = e.material_revision AND l.demo = watcher.demo AND l.owner_id <> watcher.id
            AND catalog_listing_visible(l, watcher.id, false) AND s.opted_in_at IS NOT NULL AND e.published_at > s.opted_in_at
            AND CASE s.scope WHEN 'campus' THEN l.community_id = s.community_id AND catalog_active_member(watcher.id, s.community_id)
                   WHEN 'nearby' THEN l.scope = 'public' AND l.pickup_zone_id IS NOT NULL
                   ELSE l.scope = 'public' END
            AND (s.zone_id IS NULL OR CASE WHEN s.scope = 'nearby' THEN catalog_zone_distance(z, origin) <= s.radius_km
                                         ELSE l.pickup_zone_id = s.zone_id END)
            AND (s.category_id IS NULL OR l.category_id = s.category_id)
            AND (s.condition IS NULL OR l.condition = s.condition)
            AND (s.radar_area IS NULL OR l.pickup_zone_id=s.radar_area)
            AND (s.semester IS NULL OR lower(l.attributes->>'semester')=s.semester)
            AND (s.minimum_score IS NULL OR trust_matches_filter(l.owner_id,s.minimum_score,s.include_new))
            AND (z.community_id IS NULL OR (l.scope='campus' AND l.community_id=z.community_id))
            AND (s.min_price IS NULL OR l.price_minor >= s.min_price)
            AND (s.max_price IS NULL OR l.price_minor <= s.max_price)
            AND (s.pickup_by IS NULL OR l.available_until <= s.pickup_by)
            AND """ + CatalogStore.textMatch("s.query", "s.isbn");

    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate sql;
    private final CatalogStore catalog;
    private final CatalogActor accounts;

    SavedSearches(JdbcTemplate jdbc, NamedParameterJdbcTemplate sql, CatalogStore catalog, CatalogActor accounts) {
        this.jdbc = jdbc;
        this.sql = sql;
        this.catalog = catalog;
        this.accounts = accounts;
    }

    List<Saved> list(UUID actor) {
        return jdbc.query("SELECT * FROM saved_search WHERE account_id = ? ORDER BY created_at DESC, id DESC",
                (row, number) -> saved(row), actor);
    }

    @Transactional
    Saved create(UUID actor, JsonNode body) {
        accounts.lock(actor);
        validateBody(body);
        String name = name(body, null);
        boolean consent = consent(body, false);
        SearchCriteria criteria = criteria(body, Map.of());
        validateReferences(actor, criteria);
        if (jdbc.queryForObject("SELECT count(*) FROM saved_search WHERE account_id = ?", Long.class, actor) >= 30) {
            throw conflict("You can save up to 30 searches.");
        }
        UUID id = UUID.randomUUID();
        sql.update("""
                INSERT INTO saved_search(id, account_id, name, scope, community_id, zone_id, radius_km, query, isbn,
                    category_id, condition, min_price, max_price, pickup_by, sort, radar_area, semester, minimum_score, include_new, opted_in_at)
                VALUES (:id, :viewer, :name, :scope, :community, :zone, :radius, :query, :isbn, :category, :condition,
                    :minimum, :maximum, :pickup, :sort, :area, :semester, :minScore, :includeNew, CASE WHEN :consent THEN statement_timestamp() END)
                """, criteria.parameters(actor).addValue("id", id).addValue("name", name).addValue("consent", consent));
        return get(actor, id);
    }

    @Transactional
    Saved edit(UUID actor, UUID id, JsonNode body) {
        accounts.lock(actor);
        validateBody(body);
        Saved current = get(actor, id);
        Map<String, String> previous = filters(current);
        SearchCriteria criteria = criteria(body, previous);
        if (body.properties().stream().anyMatch(field -> FILTERS.contains(field.getKey()))) validateReferences(actor, criteria);
        boolean filtersChanged = !criteria.equals(SearchCriteria.parse(previous));
        sql.update("""
                UPDATE saved_search SET name = :name, scope = :scope, community_id = :community, zone_id = :zone,
                   radius_km = :radius, query = :query, isbn = :isbn, category_id = :category, condition = :condition,
                   min_price = :minimum, max_price = :maximum, pickup_by = :pickup, sort = :sort,
                   radar_area=:area, semester=:semester, minimum_score=:minScore, include_new=:includeNew,
                   opted_in_at = CASE WHEN NOT :consent THEN NULL WHEN :filters_changed OR opted_in_at IS NULL THEN statement_timestamp() ELSE opted_in_at END
                WHERE id = :id AND account_id = :viewer
                """, criteria.parameters(actor).addValue("id", id).addValue("name", name(body, current.name()))
                .addValue("consent", consent(body, current.alerts())).addValue("filters_changed", filtersChanged));
        return get(actor, id);
    }

    @Transactional
    void delete(UUID actor, UUID id) {
        accounts.lock(actor);
        jdbc.update("DELETE FROM saved_search WHERE id = ? AND account_id = ?", id, actor);
    }

    List<Alert> alerts(UUID viewer) {
        return sql.query("SELECT notice.search_id, notice.created_at AS alert_time, " + CatalogStore.COLUMNS + """
                FROM search_alert notice JOIN saved_search s ON s.id = notice.search_id AND s.account_id = CAST(:viewer AS uuid)
                JOIN catalog_publication e ON e.listing_id = notice.listing_id AND e.material_revision = notice.material_revision
                JOIN listing l ON l.id = notice.listing_id
                """ + CatalogStore.JOINS + """
                JOIN account watcher ON watcher.id=s.account_id LEFT JOIN pickup_zone origin ON origin.id=s.zone_id AND catalog_zone_visible(origin,watcher.id,false)
                WHERE notice.material_revision = l.material_revision
                  AND (s.scope <> 'campus' OR catalog_active_member(CAST(:viewer AS uuid), s.community_id))
                  AND
                """ + STORE_MATCH + " ORDER BY alert_time DESC, notice.search_id, l.id LIMIT 60",
                CatalogStore.projection(viewer, "public", false), (row, number) -> new Alert(row.getObject("search_id", UUID.class),
                        catalog.listing(row, "public", viewer, false), CatalogStore.instant(row, "alert_time")));
    }

    @Transactional
    @Scheduled(fixedDelay = 5_000, initialDelay = 5_000)
    void deliver() {
        jdbc.update("""
                WITH due AS MATERIALIZED (
                    SELECT listing_id, material_revision, published_at FROM catalog_publication
                    WHERE processed_at IS NULL ORDER BY published_at LIMIT 40 FOR UPDATE SKIP LOCKED
                ), matches AS (
                    INSERT INTO search_alert(search_id, listing_id, material_revision)
                    SELECT s.id, e.listing_id, e.material_revision FROM due e JOIN listing l ON l.id = e.listing_id
                    CROSS JOIN saved_search s JOIN account watcher ON watcher.id = s.account_id AND watcher.active
                    LEFT JOIN pickup_zone z ON z.id = l.pickup_zone_id
                    LEFT JOIN pickup_zone origin ON origin.id = s.zone_id AND catalog_zone_visible(origin,watcher.id,false)
                    WHERE
                """ + STORE_MATCH + """
                    ON CONFLICT (search_id, listing_id, material_revision) DO NOTHING
                    RETURNING search_id
                ) UPDATE catalog_publication target SET processed_at = statement_timestamp() FROM due
                WHERE target.listing_id = due.listing_id AND target.material_revision = due.material_revision
                """);
    }

    private Saved get(UUID actor, UUID id) {
        List<Saved> names = jdbc.query("SELECT * FROM saved_search WHERE account_id = ? AND id = ?",
                (row, number) -> saved(row), actor, id);
        if (names.isEmpty()) throw missing();
        return names.getFirst();
    }

    private void validateReferences(UUID actor, SearchCriteria criteria) {
        if (criteria.community() != null && !Boolean.TRUE.equals(jdbc.queryForObject("SELECT catalog_active_member(?, ?)", Boolean.class,
                actor, criteria.community()))) throw forbidden();
        for (UUID area : new UUID[]{criteria.zone(), criteria.area()}) {
            if (area != null && !Boolean.TRUE.equals(jdbc.queryForObject(
                    "SELECT EXISTS (SELECT FROM pickup_zone z WHERE z.id=? AND catalog_zone_visible(z,?,false))",
                    Boolean.class, area, actor))) throw invalid("Choose an available pickup zone.");
        }
        if (criteria.category() != null && !Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS (SELECT 1 FROM category WHERE id = ?)",
                Boolean.class, criteria.category()))) throw invalid("Choose an available category.");
    }

    private static Saved saved(ResultSet row) throws SQLException {
        return new Saved(row.getObject("id", UUID.class), row.getString("name"), row.getString("scope"),
                row.getObject("community_id", UUID.class), row.getObject("zone_id", UUID.class), row.getInt("radius_km"), row.getString("query"),
                row.getString("category_id"), row.getString("condition"), row.getObject("min_price", Long.class), row.getObject("max_price", Long.class),
                CatalogStore.instant(row, "pickup_by"), row.getString("sort"), row.getObject("radar_area", UUID.class), row.getString("semester"),
                row.getObject("minimum_score", Integer.class), row.getBoolean("include_new"), row.getTimestamp("opted_in_at") != null, CatalogStore.instant(row, "created_at"));
    }

    private static void validateBody(JsonNode body) {
        if (body == null || !body.isObject() || body.properties().stream().anyMatch(field ->
                !field.getKey().equals("name") && !field.getKey().equals("alerts") && !FILTERS.contains(field.getKey()))) {
            throw invalid("Supply saved search fields as an object.");
        }
    }

    private static SearchCriteria criteria(JsonNode body, Map<String, String> base) {
        Map<String, String> fields = new HashMap<>(base);
        for (var field : body.properties()) {
            String key = field.getKey();
            if (!FILTERS.contains(key)) continue;
            JsonNode value = field.getValue();
            if (value.isNull()) fields.remove(key);
            else if (value.isBoolean() && key.equals("includeNew")) fields.put(key, Boolean.toString(value.asBoolean()));
            else if (value.isString()) fields.put(key, value.asString());
            else if (value.isIntegralNumber() && value.canConvertToLong() && Set.of("radiusKm", "minPriceMinor", "maxPriceMinor", "minScore").contains(key)) {
                fields.put(key, String.valueOf(value.asLong()));
            } else throw invalid("Use a supported value for " + key + ".");
        }
        return SearchCriteria.parse(fields);
    }

    private static Map<String, String> filters(Saved search) {
        Map<String, String> fields = new HashMap<>(Map.of("scope", search.scope(), "radiusKm", String.valueOf(search.radiusKm()),
                "q", search.q(), "sort", search.sort()));
        putIfPresent(fields, "community", search.community());
        putIfPresent(fields, "zone", search.zone());
        putIfPresent(fields, "area", search.area());
        putIfPresent(fields, "semester", search.semester());
        putIfPresent(fields, "minScore", search.minScore());
        putIfPresent(fields, "includeNew", search.includeNew());
        putIfPresent(fields, "category", search.category());
        putIfPresent(fields, "condition", search.condition());
        putIfPresent(fields, "minPriceMinor", search.minPriceMinor());
        putIfPresent(fields, "maxPriceMinor", search.maxPriceMinor());
        putIfPresent(fields, "pickupBy", search.pickupBy());
        return fields;
    }

    private static void putIfPresent(Map<String, String> target, String key, Object value) {
        if (value != null) target.put(key, value.toString());
    }

    private static String name(JsonNode body, String previous) {
        JsonNode value = body.get("name");
        String label = value == null ? previous : value.asString("");
        if (label == null || label.isBlank() || (value != null && !value.isString())) throw invalid("Name the saved search.");
        return text(label, "Search name", 80);
    }

    private static boolean consent(JsonNode body, boolean previous) {
        JsonNode value = body.get("alerts");
        if (value == null) return previous;
        if (!value.isBoolean()) throw invalid("alerts must be true or false.");
        return value.asBoolean();
    }
}
