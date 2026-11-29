package com.campustrade.next.catalog;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

final class CatalogData {
    static final List<Label> CONDITIONS = List.of(new Label("like-new", "Like new"), new Label("good", "Good"),
            new Label("fair", "Fair"), new Label("for-parts", "For parts"));

    private CatalogData() {}

    record Label(String id, String name) {}
    record Category(String id, String name, List<Attribute> attributes) {}
    record Attribute(String key, String label) {}
    record Zone(UUID id, String name, String suburb, double latitude, double longitude, boolean demo, UUID communityId) {}
    record Options(List<Category> categories, List<Label> conditions, List<Zone> zones, UUID previewCommunityId) {}
    record Seller(UUID id, String displayName, boolean demo, long evidenceCount, Integer score, String strength) {}
    record Photo(UUID id, String url, String thumbnailUrl, int width, int height) {}
    record InventoryItem(UUID id, String name, String state) {}
    record InventoryLink(UUID itemId, String name, UUID photoId, String defects) {}
    record Representation(String kind, List<InventoryLink> items) {}
    record BundleItem(String name, UUID photoId, String defects) {}
    record Listing(UUID id, long revision, long materialRevision, String title, String description, String condition,
                   String defects, Long priceMinor, String currency, String categoryId, String scope, UUID communityId,
                   UUID pickupZoneId, Zone pickupZone, Instant availableUntil, String pickupPreference,
                   Map<String, String> attributes, String editorial, String availability, boolean reserved, boolean sold,
                   boolean demo, Instant publishedAt, Instant updatedAt, Seller seller, List<Photo> photos,
                   boolean favorite, List<String> allowedActions, String reviewReason, Long viewCount,
                   String kind, List<BundleItem> bundleItems, Representation representation) {}
    record Count(String id, long count) {}
    record Facets(List<Count> categories, List<Count> conditions, List<Count> zones) {}
    record Page(List<Listing> items, String nextCursor, long total, Facets facets, List<Count> radarZones) {}
    record Items<T>(List<T> items) {}
    record QueueItem(UUID id, long revision, String title, UUID communityId, boolean demo, boolean assignedToMe,
                     boolean assigned, String editorial) {}
    record Saved(UUID id, String name, String scope, UUID community, UUID zone, int radiusKm, String q, String category,
                 String condition, Long minPriceMinor, Long maxPriceMinor, Instant pickupBy, String sort, UUID area, String semester, Integer minScore, boolean includeNew, boolean alerts,
                 Instant createdAt) {}
    record Alert(UUID searchId, Listing listing, Instant createdAt) {}

    static boolean validCondition(String value) {
        return CONDITIONS.stream().anyMatch(condition -> condition.id().equals(value));
    }
}
