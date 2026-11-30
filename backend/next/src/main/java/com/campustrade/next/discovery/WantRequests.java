package com.campustrade.next.discovery;

import static com.campustrade.next.discovery.WantData.*;
import static com.campustrade.next.discovery.WantHttp.*;

import com.campustrade.next.identity.IdentityService;
import jakarta.servlet.http.HttpServletRequest;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.support.SqlArrayValue;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

@Service
class WantRequests {
    private static final String OWNER_ROWS = """
            SELECT r.*, CASE WHEN r.closed_at IS NOT NULL THEN 'closed'
                WHEN r.deadline <= statement_timestamp() THEN 'expired' ELSE 'open' END AS state
            FROM want_request r JOIN account buyer ON buyer.id = r.buyer_id
            WHERE r.buyer_id = ? AND buyer.active AND buyer.principal_kind = 'member'
            """;
    private static final List<Choice> CONDITIONS = List.of(new Choice("like-new", "Like new"), new Choice("good", "Good"),
            new Choice("fair", "Fair"), new Choice("for-parts", "For parts"));

    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate sql;
    private final IdentityService identity;
    private final ObjectMapper json;

    WantRequests(JdbcTemplate jdbc, NamedParameterJdbcTemplate sql, IdentityService identity, ObjectMapper json) {
        this.jdbc = jdbc;
        this.sql = sql;
        this.identity = identity;
        this.json = json;
    }

    UUID actor(HttpServletRequest request) {
        UUID actor = identity.requireCurrentUser(request);
        if (!Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM account WHERE id = ? AND active AND principal_kind = 'member')
                """, Boolean.class, actor))) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        return actor;
    }

    void lockActor(HttpServletRequest request, UUID actor, UUID... related) {
        UUID[] parties = new UUID[related.length + 1];
        parties[0] = actor;
        System.arraycopy(related, 0, parties, 1, related.length);
        identity.lockAccounts(parties);
        if (!actor.equals(actor(request))) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
    }

    Options options(UUID actor) {
        List<Choice> categories = jdbc.query("SELECT id, name FROM category WHERE active ORDER BY display_order", WantRequests::choice);
        List<Choice> campuses = jdbc.query("""
                SELECT c.id::text, c.name FROM community c
                WHERE c.kind = 'campus' AND catalog_active_member(?, c.id)
                ORDER BY c.name, c.id
                """, WantRequests::choice, actor);
        List<Zone> zones = jdbc.query("""
                SELECT z.id, z.name, z.community_id
                FROM account buyer JOIN pickup_zone z ON z.demo = buyer.demo
                WHERE buyer.id = ? AND buyer.active AND (z.community_id IS NULL OR catalog_active_member(buyer.id, z.community_id))
                ORDER BY z.name, z.id
                """, (row, index) -> new Zone(row.getObject("id", UUID.class), row.getString("name"),
                row.getObject("community_id", UUID.class)), actor);
        return new Options(categories, CONDITIONS, campuses, zones);
    }

    List<WantData.Request> list(UUID actor) {
        return jdbc.query(OWNER_ROWS + "ORDER BY (r.closed_at IS NULL AND r.deadline > statement_timestamp()) DESC, "
                + "r.updated_at DESC, r.id LIMIT 60", WantRequests::request, actor);
    }

    WantData.Request get(UUID actor, UUID id) {
        return jdbc.query(OWNER_ROWS + "AND r.id = ?", WantRequests::request, actor, id)
                .stream().findFirst().orElseThrow(WantHttp::missing);
    }

    @Transactional
    WantData.Request create(HttpServletRequest request, UUID actor, WantInput input, UUID key) {
        lockActor(request, actor);
        byte[] hash = fingerprint(input);
        UUID replay = jdbc.query("SELECT id, create_hash FROM want_request WHERE buyer_id = ? AND create_key = ?", rows -> {
            if (!rows.next()) return null;
            if (!MessageDigest.isEqual(hash, rows.getBytes("create_hash"))) throw conflict("This creation key was already used.");
            return rows.getObject("id", UUID.class);
        }, actor, key);
        if (replay != null) return get(actor, replay);
        validate(actor, input, List.of());
        checkActiveLimit(actor);
        UUID id = sql.queryForObject("""
                INSERT INTO want_request(buyer_id, title, keywords, category_ids, min_price_minor, max_price_minor,
                    conditions, public_scope, campus_ids, pickup_zone_ids, radius_zone_id, radius_km, deadline,
                    alerts_enabled, next_digest_at, create_key, create_hash)
                VALUES (:actor, :title, :keywords, :categories, :minimum, :maximum, :conditions, :publicScope, :campuses,
                    :zones, :centre, :radius, :deadline, :alerts,
                    CASE WHEN :alerts THEN statement_timestamp() + interval '5 seconds' END, :key, :hash)
                RETURNING id
                """, input.parameters(actor).addValue("key", key).addValue("hash", hash), UUID.class);
        return get(actor, id);
    }

    @Transactional
    WantData.Request update(HttpServletRequest request, UUID actor, UUID id, long expected, WantInput input) {
        lockActor(request, actor);
        WantData.Request current = get(actor, id);
        checkRevision(expected, current.revision(), "This request changed. Reload it before saving.");
        if (current.state().equals("closed")) throw conflict("This request has been closed.");
        if (current.criteria().equals(input)) return current;
        if (current.state().equals("expired")) checkActiveLimit(actor);
        validate(actor, input, current.state().equals("open") ? current.criteria().categoryIds() : List.of());
        sql.update("""
                UPDATE want_request SET title = :title, keywords = :keywords, category_ids = :categories,
                    min_price_minor = :minimum, max_price_minor = :maximum, conditions = :conditions,
                    public_scope = :publicScope, campus_ids = :campuses, pickup_zone_ids = :zones,
                    radius_zone_id = :centre, radius_km = :radius, deadline = :deadline, alerts_enabled = :alerts,
                    next_digest_at = CASE WHEN :alerts THEN statement_timestamp() + interval '5 seconds' END,
                    revision = revision + 1, updated_at = statement_timestamp()
                WHERE id = :id AND buyer_id = :actor
                """, input.parameters(actor).addValue("id", id));
        return get(actor, id);
    }

    @Transactional
    WantData.Request consent(HttpServletRequest request, UUID actor, UUID id, long expected, boolean enabled) {
        lockActor(request, actor);
        WantData.Request current = get(actor, id);
        checkRevision(expected, current.revision(), "This request changed. Reload it before changing the digest preference.");
        if (current.state().equals("closed")) throw conflict("This request has been closed.");
        if (current.criteria().alertsEnabled() == enabled) return current;
        jdbc.update("""
                UPDATE want_request SET alerts_enabled = ?,
                    next_digest_at = CASE WHEN ? AND deadline > statement_timestamp()
                        THEN statement_timestamp() + interval '5 seconds' END,
                    revision = revision + 1, updated_at = statement_timestamp()
                WHERE id = ? AND buyer_id = ?
                """, enabled, enabled, id, actor);
        return get(actor, id);
    }

    @Transactional
    void close(HttpServletRequest request, UUID actor, UUID id, long expected) {
        lockActor(request, actor);
        WantData.Request current = get(actor, id);
        if (current.state().equals("closed")) return;
        checkRevision(expected, current.revision(), "This request changed. Reload it before closing.");
        jdbc.update("""
                UPDATE want_request SET closed_at = statement_timestamp(), updated_at = statement_timestamp(),
                    alerts_enabled = false, next_digest_at = NULL, revision = revision + 1
                WHERE id = ? AND buyer_id = ?
                """, id, actor);
    }

    private void checkActiveLimit(UUID actor) {
        Long open = jdbc.queryForObject("""
                SELECT count(*) FROM want_request WHERE buyer_id = ? AND closed_at IS NULL AND deadline > statement_timestamp()
                """, Long.class, actor);
        if (open >= 30) throw conflict("You can have up to 30 open requests.");
    }

    private void validate(UUID actor, WantInput input, List<String> retainedCategories) {
        Validation valid = sql.queryForObject("""
                WITH chosen_areas AS (
                    SELECT unnest(CAST(:zones AS uuid[])) AS id
                    UNION ALL SELECT CAST(:centre AS uuid) WHERE CAST(:centre AS uuid) IS NOT NULL
                ), selected_campuses AS (
                    SELECT unnest(CAST(:campuses AS uuid[])) AS id
                ), allowed_categories AS (
                    SELECT id FROM category WHERE id=ANY(CAST(:categories AS text[]))
                        AND (active OR id=ANY(CAST(:retained AS text[])))
                    ORDER BY id FOR SHARE
                )
                SELECT CAST(:deadline AS timestamptz) > statement_timestamp(),
                    NOT EXISTS (SELECT 1 FROM unnest(CAST(:categories AS text[])) selected(id)
                        WHERE NOT EXISTS (SELECT 1 FROM allowed_categories c WHERE c.id = selected.id)),
                    NOT EXISTS (SELECT 1 FROM selected_campuses selected
                        WHERE NOT EXISTS (SELECT 1 FROM community c WHERE c.id = selected.id
                            AND c.kind = 'campus' AND catalog_active_member(:actor, c.id))),
                    NOT EXISTS (SELECT 1 FROM chosen_areas chosen WHERE NOT EXISTS (
                        SELECT 1 FROM pickup_zone z JOIN account buyer ON buyer.id = :actor AND buyer.demo = z.demo
                        WHERE z.id = chosen.id AND (z.community_id IS NULL OR
                            (CAST(:centre AS uuid) IS NULL AND z.community_id IN (SELECT id FROM selected_campuses))))),
                    NOT :publicScope OR EXISTS (SELECT 1 FROM chosen_areas chosen
                        JOIN pickup_zone z ON z.id = chosen.id AND z.community_id IS NULL)
                """, input.parameters(actor).addValue("retained", new SqlArrayValue("text", retainedCategories.toArray())),
                (row, index) -> new Validation(row.getBoolean(1), row.getBoolean(2),
                row.getBoolean(3), row.getBoolean(4), row.getBoolean(5)));
        if (!valid.deadline()) throw invalid("The request deadline must be in the future.");
        if (!valid.categories()) throw invalid("Choose an available category.");
        if (!valid.campuses()) throw invalid("Choose a campus where you have active membership.");
        if (!valid.areas()) throw invalid("Choose a pickup area available in the selected scope.");
        if (!valid.publicArea()) throw invalid("Choose a public pickup area when searching public listings.");
    }

    private byte[] fingerprint(WantInput input) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(json.writeValueAsBytes(input));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }

    private static Choice choice(ResultSet row, int index) throws SQLException {
        return new Choice(row.getString(1), row.getString(2));
    }

    private static WantData.Request request(ResultSet row, int index) throws SQLException {
        WantInput input = new WantInput(row.getString("title"), row.getString("keywords"), strings(row, "category_ids"),
                row.getLong("min_price_minor"), row.getLong("max_price_minor"), strings(row, "conditions"),
                row.getBoolean("public_scope"), uuids(row, "campus_ids"), uuids(row, "pickup_zone_ids"),
                row.getObject("radius_zone_id", UUID.class), row.getObject("radius_km", Integer.class),
                instant(row, "deadline"), row.getBoolean("alerts_enabled"));
        return new WantData.Request(row.getObject("id", UUID.class), row.getLong("revision"), input, row.getString("state"),
                instant(row, "updated_at"));
    }

    static List<String> strings(ResultSet row, String column) throws SQLException {
        return List.of((String[]) row.getArray(column).getArray());
    }

    private static List<UUID> uuids(ResultSet row, String column) throws SQLException {
        return List.of((UUID[]) row.getArray(column).getArray());
    }

    static Instant instant(ResultSet row, String column) throws SQLException {
        return row.getTimestamp(column).toInstant();
    }

    private record Validation(boolean deadline, boolean categories, boolean campuses, boolean areas, boolean publicArea) {}
}
