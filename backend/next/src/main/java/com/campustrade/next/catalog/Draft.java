package com.campustrade.next.catalog;

import static com.campustrade.next.catalog.CatalogHttp.invalid;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

record Draft(String title, String description, String condition, String defects, Long priceMinor, String categoryId,
             String scope, UUID communityId, UUID pickupZoneId, Instant availableUntil, String pickupPreference,
             Map<String, String> attributes, @JsonInclude(JsonInclude.Include.NON_NULL) ListingInventory.Input representation) {
    private static final Set<String> FIELDS = Set.of("title", "description", "condition", "defects", "priceMinor",
            "currency", "categoryId", "scope", "communityId", "pickupZoneId", "availableUntil", "pickupPreference", "attributes", "representation");
    static final Draft EMPTY = new Draft("", "", null, "", null, null, "public", null, null, null, "flexible", Map.of(), null);

    static Draft from(CatalogData.Listing value) {
        return new Draft(value.title(), value.description(), value.condition(), value.defects(), value.priceMinor(), value.categoryId(),
                value.scope(), value.communityId(), value.pickupZoneId(), value.availableUntil(), value.pickupPreference(), value.attributes(),
                ListingInventory.Input.from(value.id(), value.representation()));
    }

    Draft patch(JsonNode change) {
        if (change == null || change.isNull()) return this;
        if (!change.isObject() || change.properties().stream().anyMatch(field -> !FIELDS.contains(field.getKey()))) {
            throw invalid("Supply supported listing fields as an object.");
        }
        String currency = string(change, "currency", "AUD", 3);
        if (!"AUD".equals(currency)) throw invalid("Listings are priced in AUD.");
        String currentCondition = nullable(string(change, "condition", condition, 12));
        if (currentCondition != null && !CatalogData.validCondition(currentCondition)) throw invalid("Choose a listing condition.");
        String currentScope = string(change, "scope", scope, 8);
        if (!"public".equals(currentScope) && !"campus".equals(currentScope)) throw invalid("Choose public or campus visibility.");
        String preference = string(change, "pickupPreference", pickupPreference, 8);
        if (preference == null || !Set.of("flexible", "weekday", "weekend").contains(preference)) throw invalid("Choose a pickup preference.");
        String category = nullable(string(change, "categoryId", categoryId, 50));
        if (category != null && !category.matches("[a-z-]+")) throw invalid("Choose a listing category.");
        String pickup = nullable(string(change, "availableUntil", availableUntil == null ? null : availableUntil.toString(), 40));
        Map<String, String> currentAttributes = java.util.Objects.equals(categoryId, category) ? attributes : Map.of();
        return new Draft(orEmpty(string(change, "title", title, 120)), orEmpty(string(change, "description", description, 4000)),
                currentCondition, orEmpty(string(change, "defects", defects, 1500)), amount(change), category, currentScope,
                identifier(change, "communityId", communityId), identifier(change, "pickupZoneId", pickupZoneId),
                pickup == null ? null : CatalogHttp.instant(pickup, "Pickup-by"), preference, attributes(change, currentAttributes),
                change.has("representation") ? ListingInventory.input(change.get("representation")) : representation);
    }

    MapSqlParameterSource parameters(UUID id, UUID owner, ObjectMapper json) {
        return new MapSqlParameterSource().addValue("id", id).addValue("owner", owner).addValue("title", title)
                .addValue("description", description).addValue("condition", condition).addValue("defects", defects)
                .addValue("price", priceMinor).addValue("category", categoryId).addValue("scope", scope)
                .addValue("community", communityId).addValue("zone", pickupZoneId).addValue("preference", pickupPreference)
                .addValue("deadline", availableUntil == null ? null : Timestamp.from(availableUntil))
                .addValue("attributes", json.writeValueAsString(attributes));
    }

    private Long amount(JsonNode change) {
        JsonNode value = change.get("priceMinor");
        if (value == null) return priceMinor;
        if (value.isNull()) return null;
        if (value.isIntegralNumber() && value.canConvertToLong()) {
            long price = value.asLong();
            if (price >= 0 && price <= SearchCriteria.MAX_PRICE) return price;
        }
        throw invalid("Price must be a non-negative whole number of cents within the allowed range.");
    }

    private static Map<String, String> attributes(JsonNode change, Map<String, String> current) {
        JsonNode value = change.get("attributes");
        if (value == null) return current;
        if (value.isNull()) return Map.of();
        if (!value.isObject() || value.size() > 10) throw invalid("Supply category attributes as an object.");
        Map<String, String> result = new TreeMap<>();
        value.properties().forEach(field -> {
            if (!field.getKey().matches("[a-zA-Z][a-zA-Z0-9]{0,30}") || !field.getValue().isString()) {
                throw invalid("Category attributes must use the category's text fields.");
            }
            String text = CatalogHttp.text(field.getValue().asString(), "Category attribute", 120);
            if (!text.isBlank()) result.put(field.getKey(), text);
        });
        return result;
    }

    private static UUID identifier(JsonNode change, String key, UUID previous) {
        String value = nullable(string(change, key, previous == null ? null : previous.toString(), 36));
        return value == null ? null : CatalogHttp.uuid(value, key);
    }

    private static String string(JsonNode change, String key, String previous, int limit) {
        JsonNode value = change.get(key);
        if (value == null) return previous;
        if (value.isNull()) return null;
        if (!value.isString()) throw invalid(key + " must be text.");
        return CatalogHttp.text(value.asString(), key, limit);
    }

    private static String nullable(String value) {
        return value == null || value.isBlank() ? null : value;
    }

    private static String orEmpty(String value) {
        return value == null ? "" : value;
    }
}
