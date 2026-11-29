package com.campustrade.next.catalog;

import static com.campustrade.next.catalog.CatalogData.*;
import static com.campustrade.next.catalog.CatalogHttp.*;

import com.campustrade.next.identity.IdentityService;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class ListingReviews {
    private static final String CAPABILITY = "listing-review";
    private static final String SCOPE = "catalog_staff_scope(CAST(:viewer AS uuid), CASE WHEN l.scope = 'campus' THEN l.community_id END, l.demo)";
    private static final Set<String> QUEUE_STATES = Set.of("pending", "approved", "rejected", "removed");

    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate sql;
    private final CatalogActor accounts;
    private final IdentityService identity;
    private final CatalogStore store;
    private final ListingStudio studio;

    ListingReviews(JdbcTemplate jdbc, NamedParameterJdbcTemplate sql, CatalogActor accounts, IdentityService identity,
                   CatalogStore store, ListingStudio studio) {
        this.jdbc = jdbc;
        this.sql = sql;
        this.accounts = accounts;
        this.identity = identity;
        this.store = store;
        this.studio = studio;
    }

    @Transactional
    List<QueueItem> queue(UUID actor, String state) {
        if (!QUEUE_STATES.contains(state)) throw invalid("Choose a review status.");
        accounts.lock(actor);
        if (!Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM staff_grant g JOIN account a ON a.id = g.account_id
                    WHERE g.account_id = ? AND a.active AND a.principal_kind = 'staff' AND g.capability = 'listing-review'
                       AND g.expires_at > statement_timestamp() AND g.revoked_at IS NULL)
                """, Boolean.class, actor))) throw missing();
        List<QueueItem> rows = sql.query("""
                SELECT l.id, l.title, l.revision, CASE WHEN l.scope = 'campus' THEN l.community_id END AS review_scope,
                       l.demo, l.editorial, catalog_assigned_reviewer(l, CAST(:viewer AS uuid)) AS mine,
                       COALESCE(catalog_assigned_reviewer(l, r.staff_id), false) AS assigned
                FROM listing l LEFT JOIN listing_review_assignment r ON r.listing_id = l.id
                WHERE l.editorial = :editorial AND l.owner_id <> CAST(:viewer AS uuid) AND
                """ + SCOPE + " ORDER BY l.updated_at, l.id LIMIT 50",
                new MapSqlParameterSource("viewer", actor).addValue("editorial", state), (row, number) -> new QueueItem(
                        row.getObject("id", UUID.class), row.getLong("revision"), row.getString("title"),
                        row.getObject("review_scope", UUID.class), row.getBoolean("demo"), row.getBoolean("mine"),
                        row.getBoolean("assigned"), row.getString("editorial")));
        for (QueueItem row : rows) identity.auditStaffAction(actor, CAPABILITY, row.communityId(), row.id(), "queue-read");
        return rows;
    }

    @Transactional
    Listing detail(UUID actor, UUID id) {
        accounts.lock(actor);
        Listing listing = store.find(id, actor, "review", false);
        audit(actor, listing, "detail-read");
        return listing;
    }

    @Transactional
    Listing assign(UUID actor, UUID id, long expected) {
        accounts.lock(actor);
        List<Long> revisions = sql.query("""
                SELECT l.revision FROM listing l
                WHERE l.id = :id AND l.editorial IN ('pending', 'approved') AND l.owner_id <> CAST(:viewer AS uuid) AND
                """ + SCOPE + " FOR UPDATE", new MapSqlParameterSource("viewer", actor).addValue("id", id),
                (row, number) -> row.getLong(1));
        if (revisions.isEmpty()) throw missing();
        checkRevision(expected, revisions.getFirst());
        int assigned = jdbc.update("""
                INSERT INTO listing_review_assignment(listing_id, staff_id, material_revision, expires_at)
                SELECT id, ?, material_revision, statement_timestamp() + interval '2 hours' FROM listing WHERE id = ?
                ON CONFLICT (listing_id) DO UPDATE SET staff_id = EXCLUDED.staff_id, material_revision = EXCLUDED.material_revision,
                    assigned_at = statement_timestamp(), expires_at = EXCLUDED.expires_at
                WHERE listing_review_assignment.staff_id = EXCLUDED.staff_id
                    OR NOT EXISTS (SELECT 1 FROM listing l WHERE l.id = EXCLUDED.listing_id
                                  AND catalog_assigned_reviewer(l, listing_review_assignment.staff_id))
                """, actor, id);
        if (assigned == 0) throw conflict("This listing has an active reviewer.");
        Listing listing = store.find(id, actor, "review", false);
        record(actor, listing, "assign", null);
        return listing;
    }

    @Transactional
    Listing decide(UUID actor, UUID id, long expected, String action, String reason) {
        if (!Set.of("approve", "reject", "takedown").contains(action)) throw missing();
        String explanation = reason == null ? null : text(reason, "Review reason", 500);
        if (!action.equals("approve") && (explanation == null || explanation.isBlank())) throw invalid("Record a reason for the seller.");
        MapSqlParameterSource target = new MapSqlParameterSource("viewer", actor).addValue("id", id);
        // Studio and trade commands acquire the seller account before listing
        // and inventory rows. Take the same lock even when a seller is inactive.
        List<UUID> parties = sql.queryForList("""
                SELECT a.id FROM account a WHERE a.id IN (CAST(:viewer AS uuid),
                    (SELECT l.owner_id FROM listing l WHERE l.id = :id AND
                """ + CatalogStore.REVIEW_ACCESS + ")) ORDER BY a.id FOR UPDATE", target, UUID.class);
        accounts.requireCurrent(actor);
        if (parties.size() != 2) throw missing();
        List<UUID> locks = sql.query("SELECT l.id FROM listing l WHERE l.id = :id AND " + CatalogStore.REVIEW_ACCESS + " FOR UPDATE",
                target, (row, number) -> row.getObject(1, UUID.class));
        if (locks.isEmpty()) throw missing();
        Listing current = store.find(id, actor, "review", false);
        checkRevision(expected, current.revision());
        switch (action) {
            case "approve" -> {
                if (!current.editorial().equals("pending")) throw conflict("Only a pending listing can be approved.");
                studio.publicationReady(current);
                studio.publish(id);
                jdbc.update("UPDATE listing SET review_reason = ? WHERE id = ?", explanation, id);
            }
            case "reject" -> {
                if (!current.editorial().equals("pending")) throw conflict("Only a pending listing can be rejected.");
                jdbc.update("""
                        UPDATE listing SET editorial = 'rejected', review_reason = ?, revision = revision + 1, updated_at = statement_timestamp()
                        WHERE id = ?
                        """, explanation, id);
            }
            case "takedown" -> {
                if (!current.editorial().equals("approved")) throw conflict("Only an approved listing can be taken down.");
                jdbc.update("""
                        UPDATE listing SET editorial = 'removed', review_reason = ?, revision = revision + 1,
                            material_revision = material_revision + 1, updated_at = statement_timestamp()
                        WHERE id = ?
                        """, explanation, id);
                jdbc.update("""
                        UPDATE listing_review_assignment SET material_revision = (SELECT material_revision FROM listing WHERE id = ?)
                        WHERE listing_id = ? AND staff_id = ?
                        """, id, id, actor);
            }
            default -> throw missing();
        }
        Listing changed = store.find(id, actor, "review", false);
        record(actor, changed, action, explanation);
        return changed;
    }

    private void record(UUID actor, Listing listing, String action, String reason) {
        jdbc.update("INSERT INTO listing_review_action(listing_id, staff_id, listing_revision, action, reason) VALUES (?, ?, ?, ?, ?)",
                listing.id(), actor, listing.revision(), action, reason);
        audit(actor, listing, action);
    }

    private void audit(UUID actor, Listing listing, String action) {
        identity.auditStaffAction(actor, CAPABILITY, listing.scope().equals("campus") ? listing.communityId() : null, listing.id(), action);
    }
}
