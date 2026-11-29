package com.campustrade.next.discovery;

import static com.campustrade.next.discovery.WantHttp.invalid;
import static com.campustrade.next.discovery.WantHttp.uuid;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.support.SqlArrayValue;
import tools.jackson.databind.JsonNode;

record WantInput(String title, String keywords, List<String> categoryIds, long minPriceMinor, long maxPriceMinor,
                 List<String> conditions, boolean publicScope, List<UUID> campusIds, List<UUID> pickupZoneIds,
                 UUID radiusZoneId, Integer radiusKm, Instant deadline, boolean alertsEnabled) {
    private static final Set<String> FIELDS = Set.of("title", "keywords", "categoryIds", "minPriceMinor", "maxPriceMinor",
            "conditions", "publicScope", "campusIds", "pickupZoneIds", "radiusZoneId", "radiusKm", "deadline", "alertsEnabled");
    private static final Set<String> CONDITIONS = Set.of("like-new", "good", "fair", "for-parts");
    private static final long MAX_PRICE = 100_000_000;
    private static final Instant END_OF_SUPPORTED_DATES = Instant.parse("2100-01-01T00:00:00Z");

    static WantInput parse(JsonNode body) {
        if (body == null || !body.isObject() || body.properties().stream().anyMatch(field -> !FIELDS.contains(field.getKey()))) {
            throw invalid("Supply the supported request fields as an object.");
        }
        String title = text(body.get("title"), "Request title", 4, 100);
        String keywords = text(body.get("keywords"), "Keywords", 0, 120);
        List<String> categories = entries(body.get("categoryIds"), "Category", 20);
        if (keywords.isEmpty() && categories.isEmpty()) throw invalid("Choose a category or add keywords.");
        long minimum = number(body.get("minPriceMinor"), "Minimum budget", 0, MAX_PRICE);
        long maximum = number(body.get("maxPriceMinor"), "Maximum budget", minimum, MAX_PRICE);
        List<String> conditions = entries(body.get("conditions"), "Condition", 4);
        if (conditions.isEmpty() || !CONDITIONS.containsAll(conditions)) throw invalid("Choose at least one supported condition.");
        boolean publicScope = flag(body.get("publicScope"), "Public listings");
        List<UUID> campuses = identifiers(body.get("campusIds"), "Campus");
        if (!publicScope && campuses.isEmpty()) throw invalid("Choose public listings or an active campus.");
        List<UUID> zones = identifiers(body.get("pickupZoneIds"), "Pickup area");
        JsonNode origin = body.get("radiusZoneId");
        UUID radiusZone = absent(origin) ? null : uuid(text(origin, "Radius centre", 36, 36), "Radius centre");
        JsonNode radius = body.get("radiusKm");
        Integer radiusKm = absent(radius) ? null : (int) number(radius, "Radius in kilometres", 1, 30);
        if (radiusZone == null ? zones.isEmpty() || radiusKm != null : !zones.isEmpty() || radiusKm == null) {
            throw invalid("Choose pickup areas or a public pickup area with a radius.");
        }
        return new WantInput(title, keywords, categories, minimum, maximum, conditions, publicScope, campuses, zones,
                radiusZone, radiusKm, deadline(body.get("deadline")), flag(body.get("alertsEnabled"), "Match digest"));
    }

    MapSqlParameterSource parameters(UUID actor) {
        return new MapSqlParameterSource("actor", actor).addValue("title", title).addValue("keywords", keywords)
                .addValue("categories", new SqlArrayValue("text", categoryIds.toArray()))
                .addValue("minimum", minPriceMinor).addValue("maximum", maxPriceMinor)
                .addValue("conditions", new SqlArrayValue("text", conditions.toArray())).addValue("publicScope", publicScope)
                .addValue("campuses", new SqlArrayValue("uuid", campusIds.toArray()))
                .addValue("zones", new SqlArrayValue("uuid", pickupZoneIds.toArray()))
                .addValue("centre", radiusZoneId).addValue("radius", radiusKm)
                .addValue("deadline", Timestamp.from(deadline)).addValue("alerts", alertsEnabled);
    }

    private static Instant deadline(JsonNode node) {
        try {
            Instant value = Instant.parse(text(node, "Deadline", 1, 40)).truncatedTo(ChronoUnit.MICROS);
            if (!value.isBefore(Instant.EPOCH) && value.isBefore(END_OF_SUPPORTED_DATES)) return value;
        } catch (DateTimeParseException ignored) {
            // Invalid dates and missing offsets share the same input error.
        }
        throw invalid("Enter a supported deadline with a timezone.");
    }

    private static boolean flag(JsonNode node, String field) {
        if (absent(node)) return false;
        if (!node.isBoolean()) throw invalid(field + " must be true or false.");
        return node.asBoolean();
    }

    private static long number(JsonNode node, String field, long minimum, long maximum) {
        if (absent(node) || !node.isIntegralNumber() || !node.canConvertToLong()) {
            throw invalid(field + " must be a whole number in the supported range.");
        }
        long value = node.asLong();
        if (value < minimum || value > maximum) throw invalid(field + " is outside the supported range.");
        return value;
    }

    private static List<UUID> identifiers(JsonNode node, String field) {
        return entries(node, field, 20).stream().map(value -> uuid(value, field)).distinct().sorted().toList();
    }

    private static List<String> entries(JsonNode node, String field, int limit) {
        if (absent(node)) return List.of();
        if (!node.isArray() || node.size() > limit) throw invalid("Choose up to " + limit + " supported values for " + field + ".");
        Set<String> unique = new TreeSet<>();
        node.forEach(entry -> unique.add(text(entry, field, 1, 80)));
        return List.copyOf(unique);
    }

    private static String text(JsonNode node, String field, int minimum, int maximum) {
        if (absent(node) && minimum == 0) return "";
        if (absent(node) || !node.isString()) throw invalid("Enter " + field.toLowerCase(java.util.Locale.ROOT) + ".");
        String value = node.asString().strip();
        int length = value.codePointCount(0, value.length());
        if (length < minimum || length > maximum || value.codePoints().anyMatch(Character::isISOControl)) {
            throw invalid(field + " contains unsupported characters or has an invalid length.");
        }
        return value;
    }

    private static boolean absent(JsonNode node) {
        return node == null || node.isNull();
    }
}
