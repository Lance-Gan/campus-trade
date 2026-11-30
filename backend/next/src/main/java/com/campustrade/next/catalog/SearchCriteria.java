package com.campustrade.next.catalog;

import static com.campustrade.next.catalog.CatalogHttp.invalid;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;

record SearchCriteria(String scope, UUID community, boolean demo, String q, String isbn, String category,
                      String condition, UUID zone, int radiusKm, Long minPriceMinor, Long maxPriceMinor,
                      Instant pickupBy, String sort, UUID area, String semester, Integer minScore, boolean includeNew, MapBounds bounds) {
    static final long MAX_PRICE = 100_000_000;

    static SearchCriteria parse(Map<String, String> values) {
        String scope = values.getOrDefault("scope", "explore");
        if (!Set.of("explore", "nearby", "campus").contains(scope)) throw invalid("Choose an available discovery scope.");
        String demoValue = values.getOrDefault("demo", "false");
        if (!Set.of("true", "false").contains(demoValue)) throw invalid("demo must be true or false.");
        UUID community = optionalId(values.get("community"), "community");
        if (scope.equals("campus") && community == null) throw invalid("Choose a campus community.");
        if (!scope.equals("campus")) community = null;
        String q = CatalogHttp.text(values.getOrDefault("q", ""), "Search text", 120).replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
        String isbn = q.matches("[0-9x][0-9x -]{8,27}") ? q.replaceAll("[^0-9x]", "").toUpperCase(Locale.ROOT) : "";
        String category = optional(values.get("category"));
        if (category != null && !category.matches("[a-z-]{1,50}")) throw invalid("Choose a listing category.");
        String condition = optional(values.get("condition"));
        if (condition != null && !CatalogData.validCondition(condition)) throw invalid("Choose a listing condition.");
        UUID zone = optionalId(values.get("zone"), "zone");
        int radiusKm = Math.toIntExact(number(values.getOrDefault("radiusKm", "10"), "Radius", 1, 50));
        Long minimum = optionalPrice(values.get("minPriceMinor"), "Minimum price");
        Long maximum = optionalPrice(values.get("maxPriceMinor"), "Maximum price");
        if (minimum != null && maximum != null && minimum > maximum) throw invalid("Minimum price must be at or below maximum price.");
        String pickup = optional(values.get("pickupBy"));
        Instant pickupBy = pickup == null ? null : CatalogHttp.instant(pickup, "Pickup-by");
        String sort = values.getOrDefault("sort", q.isBlank() ? "newest" : "relevance");
        if (!Set.of("relevance", "newest", "price-asc", "price-desc").contains(sort)) throw invalid("Choose an available sort order.");
        String semester = optional(values.get("semester"));
        if (semester != null) semester = CatalogHttp.text(semester, "Semester", 80).toLowerCase(Locale.ROOT);
        Integer minScore = optional(values.get("minScore")) == null ? null : (int) number(values.get("minScore"), "Minimum seller score", 0, 100);
        String includeNew = values.getOrDefault("includeNew", "true");
        if (!Set.of("true", "false").contains(includeNew)) throw invalid("Choose whether to include new members.");
        return new SearchCriteria(scope, community, Boolean.parseBoolean(demoValue), q, isbn, category, condition,
                zone, radiusKm, minimum, maximum, pickupBy, sort, optionalId(values.get("area"), "pickup area"), semester, minScore, Boolean.parseBoolean(includeNew), MapBounds.parse(values.get("mapBounds")));
    }

    MapSqlParameterSource parameters(UUID viewer) {
        MapSqlParameterSource params = new MapSqlParameterSource().addValue("viewer", viewer).addValue("scope", scope).addValue("community", community)
                .addValue("demo", demo).addValue("query", q).addValue("isbn", isbn).addValue("category", category)
                .addValue("condition", condition).addValue("zone", zone).addValue("radius", radiusKm)
                .addValue("area", area).addValue("semester", semester).addValue("minScore", minScore).addValue("includeNew", includeNew)
                .addValue("minimum", minPriceMinor).addValue("maximum", maxPriceMinor)
                .addValue("pickup", pickupBy == null ? null : Timestamp.from(pickupBy)).addValue("sort", sort);
        if (bounds != null) params.addValue("west", bounds.west).addValue("east", bounds.east)
                .addValue("south", bounds.south).addValue("north", bounds.north);
        return params;
    }

    String cursorContext(UUID viewer) {
        return String.join("\u0000", String.valueOf(viewer), scope, String.valueOf(community), String.valueOf(demo), q,
                String.valueOf(category), String.valueOf(condition), String.valueOf(zone), String.valueOf(radiusKm),
                String.valueOf(minPriceMinor), String.valueOf(maxPriceMinor), String.valueOf(pickupBy), sort, String.valueOf(area), String.valueOf(semester), String.valueOf(minScore), String.valueOf(includeNew)) + (bounds == null ? "" : "\u0000" + bounds);
    }

    record MapBounds(double west, double south, double east, double north) {
        static MapBounds parse(String value) {
            if (value == null || value.isBlank()) return null;
            String[] parts = value.split(",", -1);
            if (value.length() <= 85 && parts.length == 4) {
                try {
                    var box = new MapBounds(Double.parseDouble(parts[0]), Double.parseDouble(parts[1]),
                            Double.parseDouble(parts[2]), Double.parseDouble(parts[3]));
                    if (box.west >= -180 && box.east <= 180 && box.west < box.east
                            && box.south >= -90 && box.north <= 90 && box.south < box.north) return box;
                } catch (NumberFormatException ignored) {
                    // Return the same field error for all invalid map extents.
                }
            }
            throw invalid("Choose a valid public pickup map extent.");
        }
    }

    private static UUID optionalId(String value, String field) {
        return optional(value) == null ? null : CatalogHttp.uuid(value, field);
    }

    private static String optional(String value) {
        return value == null || value.isBlank() ? null : value;
    }

    private static Long optionalPrice(String value, String field) {
        return optional(value) == null ? null : number(value, field, 0, MAX_PRICE);
    }

    static long number(String value, String field, long minimum, long maximum) {
        try {
            long number = Long.parseLong(value);
            if (number >= minimum && number <= maximum) return number;
        } catch (NumberFormatException ignored) {
            // Use the same validation response for malformed and out-of-range values.
        }
        throw invalid(field + " must be a whole number from " + minimum + " to " + maximum + ".");
    }
}
