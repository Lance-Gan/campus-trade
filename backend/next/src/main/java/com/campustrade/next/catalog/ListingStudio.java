package com.campustrade.next.catalog;

import static com.campustrade.next.catalog.CatalogHttp.*;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Service
class ListingStudio {
    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate sql;
    private final ObjectMapper json;
    private final CatalogStore store;
    private final CatalogActor accounts;
    private final ListingInventory inventory;

    ListingStudio(JdbcTemplate jdbc, NamedParameterJdbcTemplate sql, ObjectMapper json, CatalogStore store, CatalogActor accounts,
                  ListingInventory inventory) {
        this.jdbc = jdbc;
        this.sql = sql;
        this.json = json;
        this.store = store;
        this.accounts = accounts;
        this.inventory = inventory;
    }

    @Transactional
    CatalogData.Listing create(UUID actor, JsonNode changes, UUID key) {
        accounts.lock(actor);
        List<Boolean> realm = jdbc.query("SELECT demo FROM account WHERE id = ? AND active AND principal_kind = 'member'",
                (row, number) -> row.getBoolean(1), actor);
        if (realm.isEmpty()) throw forbidden();
        boolean demo = realm.getFirst();
        Draft draft = Draft.EMPTY.patch(changes);
        byte[] hash = sha256(json.writeValueAsBytes(draft));
        if (key != null) {
            UUID replay = jdbc.query("SELECT id, draft_create_hash FROM listing WHERE owner_id = ? AND draft_create_key = ?", rows -> {
                if (!rows.next()) return null;
                if (!MessageDigest.isEqual(hash, rows.getBytes(2))) throw conflict("This key was used for another draft.");
                return rows.getObject(1, UUID.class);
            }, actor, key);
            if (replay != null) return store.find(replay, actor, "studio", false);
        }
        validateReferences(draft, actor, demo, true, null);
        UUID id = UUID.randomUUID();
        sql.update("""
                INSERT INTO listing(id, owner_id, title, description, condition, defects, price_minor, category_id, scope,
                    community_id, pickup_zone_id, pickup_preference, available_until, attributes, demo, draft_create_key, draft_create_hash)
                VALUES (:id, :owner, :title, :description, :condition, :defects, :price, :category, :scope, :community,
                    :zone, :preference, :deadline, CAST(:attributes AS jsonb), :demo, :key, :hash)
                """, draft.parameters(id, actor, json).addValue("demo", demo).addValue("key", key).addValue("hash", key == null ? null : hash));
        if (draft.representation() != null) inventory.replace(id, actor, draft.representation(), List.of());
        return store.find(id, actor, "studio", false);
    }

    @Transactional
    CatalogData.Listing edit(UUID actor, UUID id, long expected, JsonNode changes) {
        CatalogData.Listing current = lockOwner(actor, id);
        checkRevision(expected, current.revision());
        checkEditable(current);
        Draft before = Draft.from(current);
        Draft after = before.patch(changes);
        if (before.equals(after)) return current;
        boolean audienceChanged = !before.scope().equals(after.scope()) || !Objects.equals(before.communityId(), after.communityId());
        if (audienceChanged && !current.photos().isEmpty()) {
            throw invalid("Remove the current photos before changing the listing audience. Upload photos again after saving it.");
        }
        validateReferences(after, actor, current.demo(), audienceChanged, before.categoryId());
        sql.update("""
                UPDATE listing SET title = :title, description = :description, condition = :condition, defects = :defects,
                    price_minor = :price, category_id = :category, scope = :scope, community_id = :community,
                    pickup_zone_id = :zone, pickup_preference = :preference, available_until = :deadline,
                    attributes = CAST(:attributes AS jsonb), editorial = 'draft'
                WHERE id = :id
                """, after.parameters(id, actor, json));
        if (!before.representation().equals(after.representation())) {
            inventory.replace(id, actor, after.representation(), current.photos());
        }
        contentChanged(id);
        return store.find(id, actor, "studio", false);
    }

    @Transactional
    CatalogData.Listing submit(UUID actor, UUID id, long expected) {
        CatalogData.Listing current = lockOwner(actor, id);
        checkRevision(expected, current.revision());
        checkEditable(current);
        if (!List.of("draft", "rejected").contains(current.editorial())) throw conflict("Only a draft or rejected listing can be submitted.");
        publicationReady(current);
        jdbc.update("""
                UPDATE listing SET editorial = 'pending', revision = revision + 1, review_reason = NULL, updated_at = statement_timestamp()
                WHERE id = ?
                """, id);
        jdbc.update("DELETE FROM listing_review_assignment WHERE listing_id = ?", id);
        return store.find(id, actor, "studio", false);
    }

    @Transactional
    CatalogData.Listing availability(UUID actor, UUID id, long expected, String action) {
        CatalogData.Listing current = lockOwner(actor, id);
        checkRevision(expected, current.revision());
        if (!current.editorial().equals("approved")) throw conflict("Availability can be changed after approval.");
        if (action.equals("hide") && current.availability().equals("listed")) {
            jdbc.update("""
                    UPDATE listing SET availability = ?, revision = revision + 1, material_revision = material_revision + 1,
                        updated_at = statement_timestamp() WHERE id = ?
                    """, current.sold() ? "archived" : "off_shelf", id);
            jdbc.update("DELETE FROM listing_review_assignment WHERE listing_id = ?", id);
        } else if (action.equals("relist") && current.availability().equals("off_shelf") && !current.reserved() && !current.sold()) {
            publicationReady(current);
            publish(id);
        } else {
            throw conflict("This listing's current state does not allow that availability change.");
        }
        return store.find(id, actor, "studio", false);
    }

    @Transactional
    CatalogData.Listing reorder(UUID actor, UUID id, long expected, List<UUID> photoIds) {
        CatalogData.Listing current = lockOwner(actor, id);
        checkRevision(expected, current.revision());
        checkEditable(current);
        List<UUID> existing = current.photos().stream().map(CatalogData.Photo::id).toList();
        if (photoIds == null || photoIds.size() != existing.size() || !new HashSet<>(existing).equals(new HashSet<>(photoIds))) {
            throw invalid("Send each photo in this listing exactly once.");
        }
        if (photoIds.equals(existing)) return current;
        jdbc.execute("SET CONSTRAINTS listing_photo_slot DEFERRED");
        for (int position = 0; position < photoIds.size(); position++) {
            jdbc.update("UPDATE listing_photo SET position = ? WHERE listing_id = ? AND media_id = ?", position, id, photoIds.get(position));
        }
        contentChanged(id);
        return store.find(id, actor, "studio", false);
    }

    @Transactional
    CatalogData.Listing removePhoto(UUID actor, UUID id, long expected, UUID photoId) {
        CatalogData.Listing current = lockOwner(actor, id);
        checkRevision(expected, current.revision());
        checkEditable(current);
        contentChanged(id);
        List<Integer> position = jdbc.query("DELETE FROM listing_photo WHERE listing_id = ? AND media_id = ? RETURNING position",
                (row, number) -> row.getInt(1), id, photoId);
        if (position.isEmpty()) throw missing();
        jdbc.execute("SET CONSTRAINTS listing_photo_slot DEFERRED");
        jdbc.update("UPDATE listing_photo SET position = position - 1 WHERE listing_id = ? AND position > ?", id, position.getFirst());
        jdbc.update("UPDATE listing_media SET state = 'discarded' WHERE id = ?", photoId);
        return store.find(id, actor, "studio", false);
    }

    CatalogData.Listing lockOwner(UUID actor, UUID id) {
        accounts.lock(actor);
        List<UUID> matches = jdbc.query("SELECT id FROM listing WHERE id = ? AND owner_id = ? FOR UPDATE",
                (result, number) -> result.getObject(1, UUID.class), id, actor);
        if (matches.isEmpty()) throw missing();
        return store.find(id, actor, "studio", false);
    }

    void contentChanged(UUID id) {
        jdbc.update("""
                UPDATE listing SET editorial = 'draft', revision = revision + 1, material_revision = material_revision + 1,
                    review_reason = NULL, published_at = NULL, updated_at = statement_timestamp() WHERE id = ?
                """, id);
        jdbc.update("DELETE FROM listing_review_assignment WHERE listing_id = ?", id);
    }

    void publicationReady(CatalogData.Listing listing) {
        if (listing.title().codePointCount(0, listing.title().length()) < 4 || listing.description().isBlank()
                || listing.defects().isBlank() || listing.condition() == null || listing.priceMinor() == null
                || listing.categoryId() == null || listing.pickupZoneId() == null || listing.photos().isEmpty()) {
            throw invalid("Add a title, description, condition, defect disclosure, price, category, pickup zone and at least one photo.");
        }
        if (listing.scope().equals("campus") && listing.communityId() == null) throw invalid("Choose an eligible campus community.");
        if (jdbc.queryForList("SELECT id FROM category WHERE id=? AND active FOR SHARE",
                String.class, listing.categoryId()).isEmpty()) {
            throw invalid("This category has been retired. Choose an active category before publishing.");
        }
        if (listing.communityId() != null && !member(listing.seller().id(), listing.communityId())) {
            throw forbidden();
        }
        if (listing.pickupZone().communityId() != null && (!listing.scope().equals("campus")
                || !listing.pickupZone().communityId().equals(listing.communityId()))) {
            throw invalid("Choose a pickup area available to the listing audience.");
        }
        Instant deadline = listing.availableUntil();
        if (deadline != null && !Boolean.TRUE.equals(jdbc.queryForObject("SELECT CAST(? AS timestamptz) > statement_timestamp()",
                Boolean.class, java.sql.Timestamp.from(deadline)))) throw invalid("Pickup-by must be in the future.");
        if (!Boolean.TRUE.equals(jdbc.queryForObject("SELECT active FROM account WHERE id = ?", Boolean.class, listing.seller().id()))) {
            throw conflict("The seller is currently unavailable.");
        }
        inventory.checkPublication(listing);
    }

    void publish(UUID id) {
        try {
            jdbc.update("""
                    UPDATE listing SET editorial = 'approved', availability = 'listed', revision = revision + 1,
                        published_at = statement_timestamp(), updated_at = statement_timestamp() WHERE id = ?
                    """, id);
        } catch (DataIntegrityViolationException failure) {
            if (ListingInventory.overlaps(failure)) throw conflict(ListingInventory.unavailable());
            throw failure;
        }
        jdbc.update("""
                INSERT INTO catalog_publication (listing_id, material_revision, published_at)
                SELECT id, material_revision, published_at FROM listing WHERE id = ?
                ON CONFLICT (listing_id, material_revision) DO NOTHING
                """, id);
    }

    static void checkEditable(CatalogData.Listing listing) {
        if (listing.sold() || listing.reserved() || listing.editorial().equals("removed")) {
            throw conflict("This listing cannot be edited in its current state.");
        }
    }

    private void validateReferences(Draft draft, UUID actor, boolean demo, boolean audienceChanged, String previousCategory) {
        if (draft.categoryId() != null) {
            List<List<String>> categories = jdbc.query("""
                    SELECT attribute_fields::text FROM category WHERE id=? AND (active OR id=?) FOR SHARE
                    """, (row, number) -> {
                var attributes = json.readTree(row.getString(1));
                java.util.ArrayList<String> keys = new java.util.ArrayList<>();
                attributes.forEach(field -> keys.add(field.get("key").asString()));
                return keys;
            }, draft.categoryId(), previousCategory);
            if (categories.isEmpty() || !categories.getFirst().containsAll(draft.attributes().keySet())) {
                throw invalid("Choose an available category and use its supported fields.");
            }
        } else if (!draft.attributes().isEmpty()) throw invalid("Choose a category before adding category attributes.");
        if (audienceChanged && draft.communityId() != null && !member(actor, draft.communityId())) throw forbidden();
        if (draft.pickupZoneId() != null && !Boolean.TRUE.equals(sql.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM pickup_zone WHERE id = :id AND demo = :demo
                    AND (community_id IS NULL OR (:scope='campus' AND community_id = CAST(:community AS uuid))))
                """, new org.springframework.jdbc.core.namedparam.MapSqlParameterSource("id", draft.pickupZoneId())
                .addValue("demo", demo).addValue("community", draft.communityId()).addValue("scope",draft.scope()), Boolean.class))) {
            throw invalid("Choose a pickup zone available for this listing.");
        }
    }

    private boolean member(UUID actor, UUID community) {
        return Boolean.TRUE.equals(jdbc.queryForObject("SELECT catalog_active_member(?, ?)", Boolean.class, actor, community));
    }

    static byte[] sha256(byte[] source) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(source);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
