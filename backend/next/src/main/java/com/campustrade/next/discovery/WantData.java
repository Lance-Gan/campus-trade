package com.campustrade.next.discovery;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

final class WantData {
    private WantData() {}

    record Items<T>(List<T> items) {}

    record Choice(String id, String name) {}
    record Zone(UUID id, String name, UUID communityId) {}
    record Options(List<Choice> categories, List<Choice> conditions, List<Choice> campuses, List<Zone> zones) {}

    record Request(UUID id, long revision, WantInput criteria, String state, Instant updatedAt) {}

    record Listing(UUID id, long revision, String title, String condition, long priceMinor,
                   String pickupArea, String scope) {}
    record Match(Listing listing, List<String> reasons, Double distanceKm) {}
    record Proposal(UUID requestId, long requestRevision, UUID listingId, long listingRevision, Instant createdAt) {}
    record SuggestedListing(Match match, Instant proposedAt) {}
    record MatchPage(List<Match> items, List<SuggestedListing> proposals) {}

    record SellerChoice(Listing listing, boolean proposed) {}
    record SellerRequest(UUID id, long revision, List<String> categories, long minPriceMinor, long maxPriceMinor,
                         List<String> conditions, Instant deadline, List<SellerChoice> listings) {}

    record Alert(UUID requestId, String requestTitle, Match match, Instant createdAt) {}
}
