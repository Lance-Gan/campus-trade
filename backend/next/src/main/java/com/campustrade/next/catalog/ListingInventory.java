package com.campustrade.next.catalog;

import static com.campustrade.next.catalog.CatalogData.*;
import static com.campustrade.next.catalog.CatalogHttp.*;

import java.sql.SQLException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;

@Service
class ListingInventory {
    private static final String ITEM_NAME = "coalesce(i.name, nullif(btrim(source.title), ''), 'Untitled item')";
    private static final String ITEM_STATE = """
            CASE WHEN occupied.sold OR EXISTS (SELECT 1 FROM consumed_listing c WHERE c.listing_id = occupied.id) THEN 'sold'
                 WHEN occupied.reserved THEN 'reserved' WHEN occupied.id IS NOT NULL THEN 'listed' ELSE 'available' END
            """;
    private final JdbcTemplate jdbc;
    private final CatalogActor accounts;

    ListingInventory(JdbcTemplate jdbc, CatalogActor accounts) {
        this.jdbc = jdbc;
        this.accounts = accounts;
    }

    record Selection(UUID itemId, UUID photoId, String defects) {}
    record Input(String kind, List<Selection> items) {
        static Input from(UUID listing, Representation representation) {
            return new Input(representation.kind(), representation.items().stream()
                    .filter(item -> !"single".equals(representation.kind()) || !item.itemId().equals(listing))
                    .map(item -> new Selection(item.itemId(), item.photoId(), item.defects())).toList());
        }
    }

    static Input input(JsonNode node) {
        if (node == null || !node.isObject() || node.properties().stream().anyMatch(field ->
                !Set.of("kind", "items").contains(field.getKey()))) throw invalid("Choose a listing type and its inventory items.");
        JsonNode kindNode = node.get("kind");
        String kind = kindNode != null && kindNode.isString() ? kindNode.asString() : "";
        if (!Set.of("single", "bundle").contains(kind)) throw invalid("Choose a single item or a bundle.");
        JsonNode items = node.get("items");
        if (items == null || !items.isArray() || items.size() > ("single".equals(kind) ? 1 : 8)) {
            throw invalid("Choose one inventory item for a single listing or up to eight for a bundle draft.");
        }
        var selected = new ArrayList<Selection>();
        Set<UUID> unique = new HashSet<>();
        for (JsonNode item : items) {
            if (!item.isObject() || item.properties().stream().anyMatch(field ->
                    !Set.of("itemId", "photoId", "defects").contains(field.getKey()))) {
                throw invalid("Choose each inventory item and its listing photo.");
            }
            UUID itemId = itemId(item.get("itemId"));
            JsonNode photo = item.get("photoId");
            UUID photoId = photo == null || photo.isNull() ? null : itemId(photo);
            String defects = defectText(item.get("defects"));
            if (!unique.add(itemId)) throw invalid("Choose a different inventory item for each bundle entry.");
            if ("single".equals(kind) && (photoId != null || defects != null)) {
                throw invalid("Use the listing photos and the listing defect disclosure for a single item.");
            }
            selected.add(new Selection(itemId, photoId, defects));
        }
        return new Input(kind, List.copyOf(selected));
    }

    private static UUID itemId(JsonNode value) {
        if (value == null || !value.isString()) throw invalid("Choose an inventory item or listing photo.");
        return uuid(value.asString(), "Inventory item or listing photo");
    }

    private static String defectText(JsonNode value) {
        if (value == null || value.isNull()) return null;
        if (!value.isString()) throw invalid("Describe the defects of each bundle item.");
        String defects = text(value.asString(), "Item defects", 1500);
        return defects.isEmpty() ? null : defects;
    }

    @Transactional
    List<InventoryItem> own(UUID actor, String filter) {
        accounts.lock(actor);
        String q = text(filter, "Inventory search", 120);
        return jdbc.query("""
                SELECT i.id, %s AS name, %s AS state
                FROM catalog_inventory_item i
                LEFT JOIN listing source ON source.id = i.id AND i.name IS NULL
                LEFT JOIN listing_inventory active ON active.item_id = i.id AND active.active_during @> statement_timestamp()
                LEFT JOIN listing occupied ON occupied.id = active.listing_id
                WHERE i.owner_id = ? AND (i.name IS NOT NULL OR (btrim(source.title) <> '' AND EXISTS (
                    SELECT 1 FROM listing_inventory used WHERE used.item_id = i.id)))
                  AND strpos(lower(%s), lower(?)) > 0
                ORDER BY CASE WHEN occupied.id IS NULL THEN 0 ELSE 1 END, lower(%s), i.id LIMIT 100
                """.formatted(ITEM_NAME, ITEM_STATE, ITEM_NAME, ITEM_NAME),
                (row, index) -> new InventoryItem(row.getObject("id", UUID.class), row.getString("name"),
                        row.getString("state")), actor, q);
    }

    @Transactional
    InventoryItem name(UUID actor, String input) {
        accounts.lock(actor);
        String name = input == null ? "" : text(input, "Inventory item name", 120);
        if (name.isBlank()) throw invalid("Name the physical item so you can use it in future listings.");
        if (!Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM account WHERE id = ? AND active AND principal_kind = 'member')
                """, Boolean.class, actor))) throw forbidden();
        List<InventoryItem> same = jdbc.query("""
                SELECT i.id, %s AS name, %s AS state
                FROM catalog_inventory_item i
                LEFT JOIN listing source ON source.id = i.id AND i.name IS NULL
                LEFT JOIN listing_inventory active ON active.item_id = i.id AND active.active_during @> statement_timestamp()
                LEFT JOIN listing occupied ON occupied.id = active.listing_id
                WHERE i.owner_id = ? AND lower(%s) = lower(?)
                  AND (i.name IS NOT NULL OR EXISTS (SELECT 1 FROM listing_inventory used WHERE used.item_id = i.id))
                LIMIT 2
                """.formatted(ITEM_NAME, ITEM_STATE, ITEM_NAME),
                (row, index) -> new InventoryItem(row.getObject("id", UUID.class), row.getString("name"),
                        row.getString("state")), actor, name);
        if (same.size() > 1) throw conflict("Choose the correct physical item from your inventory or use a distinct name.");
        if (!same.isEmpty()) return same.getFirst();
        UUID id = jdbc.queryForObject("INSERT INTO catalog_inventory_item(owner_id, name) VALUES (?, ?) RETURNING id",
                UUID.class, actor, name);
        return new InventoryItem(id, name, "available");
    }

    void replace(UUID listing, UUID actor, Input input, List<Photo> photos) {
        List<Selection> components = input.items();
        if (input.kind().equals("single") && components.isEmpty()) components = List.of(new Selection(listing, null, null));
        List<UUID> photoIds = photos.stream().map(Photo::id).toList();
        if (components.stream().anyMatch(component -> component.photoId() != null && !photoIds.contains(component.photoId()))) {
            throw invalid("Choose photos already uploaded to this listing.");
        }
        jdbc.update("DELETE FROM listing_inventory WHERE listing_id = ?", listing);
        for (int position = 0; position < components.size(); position++) {
            Selection component = components.get(position);
            int assigned = jdbc.update("""
                    INSERT INTO listing_inventory(listing_id, owner_id, item_id, position, name, photo_id, defects)
                    SELECT ?, i.owner_id, i.id, ?, %s, ?, ? FROM catalog_inventory_item i
                    LEFT JOIN listing source ON source.id = i.id AND i.name IS NULL
                    WHERE i.id = ? AND i.owner_id = ?
                    """.formatted(input.kind().equals("bundle") ? ITEM_NAME : "NULL"),
                    listing, position, component.photoId(), component.defects(), component.itemId(), actor);
            if (assigned == 0) throw invalid("Choose inventory items you own.");
        }
        jdbc.update("UPDATE listing SET kind = ? WHERE id = ?", input.kind(), listing);
    }

    void checkPublication(Listing listing) {
        if ("bundle".equals(listing.kind()) && (listing.bundleItems().size() < 2 ||
                listing.bundleItems().stream().anyMatch(item -> item.photoId() == null || item.defects() == null))) {
            throw invalid("A bundle needs at least two inventory items, each with a listing photo and a defect disclosure.");
        }
        if (Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM listing_inventory chosen JOIN listing_inventory other USING (item_id)
                    WHERE chosen.listing_id = ? AND other.listing_id <> chosen.listing_id
                      AND other.active_during @> statement_timestamp())
                """, Boolean.class, listing.id()))) throw conflict(unavailable());
    }

    static boolean overlaps(DataIntegrityViolationException failure) {
        return failure.getMostSpecificCause() instanceof SQLException sql && "23P01".equals(sql.getSQLState());
    }

    static String unavailable() {
        return "An inventory item is already listed, reserved or sold on another listing.";
    }
}
