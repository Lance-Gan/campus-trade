package com.campustrade.next.catalog;

import static com.campustrade.next.catalog.CatalogData.*;
import static com.campustrade.next.catalog.CatalogHttp.*;

import com.campustrade.next.identity.IdentityService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpRange;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/api/v2")
class CatalogController {
    private final IdentityService identity;
    private final CatalogStore catalog;
    private final ListingStudio studio;
    private final ListingMedia media;
    private final ListingReviews reviews;
    private final CatalogActivity activity;
    private final SavedSearches searches;

    CatalogController(IdentityService identity, CatalogStore catalog, ListingStudio studio, ListingMedia media,
                      ListingReviews reviews, CatalogActivity activity, SavedSearches searches) {
        this.identity = identity;
        this.catalog = catalog;
        this.studio = studio;
        this.media = media;
        this.reviews = reviews;
        this.activity = activity;
        this.searches = searches;
    }

    @GetMapping("/catalog/options")
    Options options(HttpServletRequest request, @RequestParam(defaultValue = "false") boolean demo) {
        return catalog.options(identity.viewer(request), demo);
    }

    @GetMapping("/listings")
    Page listings(HttpServletRequest request, @RequestParam Map<String, String> filters) {
        int limit = Math.toIntExact(SearchCriteria.number(filters.getOrDefault("limit", "24"), "Page size", 1, 50));
        return catalog.search(identity.viewer(request), SearchCriteria.parse(filters), limit, filters.get("cursor"));
    }

    @GetMapping("/listings/{id}")
    Listing listing(HttpServletRequest request, @PathVariable UUID id, @RequestParam(defaultValue = "false") boolean demo) {
        return catalog.find(id, identity.viewer(request), "public", demo);
    }

    @GetMapping({"/studio/listings", "/me/listings"})
    Items<Listing> owned(HttpServletRequest request) {
        return new Items<>(catalog.ownerListings(identity.requireUser(request)));
    }

    @GetMapping({"/studio/listings/{id}", "/me/listings/{id}"})
    Listing draft(HttpServletRequest request, @PathVariable UUID id) {
        return catalog.find(id, identity.requireUser(request), "studio", false);
    }

    @PostMapping({"/studio/listings", "/listings"})
    @ResponseStatus(HttpStatus.CREATED)
    Listing create(HttpServletRequest request, @RequestBody(required = false) JsonNode draft,
                   @RequestHeader(value = "Idempotency-Key", required = false) String key) {
        return studio.create(identity.requireUser(request), draft, commandKey(key, false));
    }

    @PatchMapping({"/studio/listings/{id}", "/me/listings/{id}"})
    Listing edit(HttpServletRequest request, @PathVariable UUID id, @RequestBody JsonNode patch,
                 @RequestHeader(value = HttpHeaders.IF_MATCH, required = false) String expected) {
        return studio.edit(identity.requireUser(request), id, expectedRevision(expected), patch);
    }

    @PostMapping(value = "/studio/listings/{id}/photos", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    Listing upload(HttpServletRequest request, @PathVariable UUID id, @RequestPart("file") MultipartFile file,
                   @RequestHeader(value = HttpHeaders.IF_MATCH, required = false) String expected,
                   @RequestHeader(value = "Idempotency-Key", required = false) String key) {
        return media.upload(identity.requireUser(request), id, expectedRevision(expected), commandKey(key, true), file);
    }

    @PutMapping("/studio/listings/{id}/photos")
    Listing reorder(HttpServletRequest request, @PathVariable UUID id, @RequestBody PhotoOrder order,
                    @RequestHeader(value = HttpHeaders.IF_MATCH, required = false) String expected) {
        return studio.reorder(identity.requireUser(request), id, expectedRevision(expected), order.photoIds());
    }

    @DeleteMapping("/studio/listings/{id}/photos/{photoId}")
    Listing remove(HttpServletRequest request, @PathVariable UUID id, @PathVariable UUID photoId,
                   @RequestHeader(value = HttpHeaders.IF_MATCH, required = false) String expected) {
        return studio.removePhoto(identity.requireUser(request), id, expectedRevision(expected), photoId);
    }

    @PostMapping({"/studio/listings/{id}/submit", "/me/listings/{id}/submit"})
    Listing submit(HttpServletRequest request, @PathVariable UUID id,
                   @RequestHeader(value = HttpHeaders.IF_MATCH, required = false) String expected) {
        return studio.submit(identity.requireUser(request), id, expectedRevision(expected));
    }

    @PostMapping("/studio/listings/{id}/{action:hide|relist}")
    Listing availability(HttpServletRequest request, @PathVariable UUID id, @PathVariable String action,
                         @RequestHeader(value = HttpHeaders.IF_MATCH, required = false) String expected) {
        return studio.availability(identity.requireUser(request), id, expectedRevision(expected), action);
    }

    @GetMapping("/review/listings")
    Items<QueueItem> queue(HttpServletRequest request, @RequestParam(defaultValue = "pending") String editorial) {
        return new Items<>(reviews.queue(identity.requireUser(request), editorial));
    }

    @GetMapping("/review/listings/{id}")
    Listing review(HttpServletRequest request, @PathVariable UUID id) {
        return reviews.detail(identity.requireUser(request), id);
    }

    @PostMapping("/review/listings/{id}/assign")
    Listing assign(HttpServletRequest request, @PathVariable UUID id,
                   @RequestHeader(value = HttpHeaders.IF_MATCH, required = false) String expected) {
        return reviews.assign(identity.requireUser(request), id, expectedRevision(expected));
    }

    @PostMapping("/review/listings/{id}/{action:approve|reject|takedown}")
    Listing decide(HttpServletRequest request, @PathVariable UUID id, @PathVariable String action,
                   @RequestBody(required = false) ReviewReason reason,
                   @RequestHeader(value = HttpHeaders.IF_MATCH, required = false) String expected) {
        return reviews.decide(identity.requireUser(request), id, expectedRevision(expected), action, reason == null ? null : reason.reason());
    }

    @GetMapping("/media/{id}")
    ResponseEntity<byte[]> photo(HttpServletRequest request, @PathVariable UUID id,
                                 @RequestParam(defaultValue = "display") String variant,
                                 @RequestParam(defaultValue = "public") String context,
                                 @RequestParam(defaultValue = "false") boolean demo,
                                 @RequestHeader(value = HttpHeaders.RANGE, required = false) String range) {
        if (!variant.equals("display") && !variant.equals("thumbnail")) throw missing();
        byte[] bytes = media.media(id, identity.viewer(request), context, variant.equals("thumbnail"), demo);
        HttpHeaders headers = new HttpHeaders();
        headers.setCacheControl(CacheControl.noStore().cachePrivate());
        headers.setContentType(MediaType.IMAGE_JPEG);
        headers.set(HttpHeaders.ACCEPT_RANGES, "bytes");
        if (range == null) return new ResponseEntity<>(bytes, headers, HttpStatus.OK);
        try {
            List<HttpRange> segments = HttpRange.parseRanges(range);
            if (segments.size() == 1) {
                int start = Math.toIntExact(segments.getFirst().getRangeStart(bytes.length));
                int end = Math.toIntExact(segments.getFirst().getRangeEnd(bytes.length));
                if (start >= 0 && start <= end && end < bytes.length) {
                    headers.set(HttpHeaders.CONTENT_RANGE, "bytes " + start + "-" + end + "/" + bytes.length);
                    return new ResponseEntity<>(Arrays.copyOfRange(bytes, start, end + 1), headers, HttpStatus.PARTIAL_CONTENT);
                }
            }
        } catch (IllegalArgumentException | ArithmeticException ignored) {
            // Return a range error only for a photo the caller is allowed to read.
        }
        headers.set(HttpHeaders.CONTENT_RANGE, "bytes */" + bytes.length);
        return new ResponseEntity<>(null, headers, HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE);
    }

    @GetMapping("/me/favorites")
    Items<Listing> favorites(HttpServletRequest request) {
        return new Items<>(catalog.favorites(identity.requireUser(request)));
    }

    @PutMapping("/me/favorites/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void favorite(HttpServletRequest request, @PathVariable UUID id) {
        activity.favor(identity.requireUser(request), id);
    }

    @DeleteMapping("/me/favorites/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void unfavorite(HttpServletRequest request, @PathVariable UUID id) {
        activity.unfavor(identity.requireUser(request), id);
    }

    @PostMapping("/listings/{id}/views")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void view(HttpServletRequest request, @PathVariable UUID id) {
        activity.view(identity.requireUser(request), id);
    }

    @GetMapping("/me/saved-searches")
    Items<Saved> saved(HttpServletRequest request) {
        return new Items<>(searches.list(identity.requireUser(request)));
    }

    @PostMapping("/me/saved-searches")
    @ResponseStatus(HttpStatus.CREATED)
    Saved save(HttpServletRequest request, @RequestBody JsonNode body) {
        return searches.create(identity.requireUser(request), body);
    }

    @PatchMapping("/me/saved-searches/{id}")
    Saved updateSaved(HttpServletRequest request, @PathVariable UUID id, @RequestBody JsonNode body) {
        return searches.edit(identity.requireUser(request), id, body);
    }

    @DeleteMapping("/me/saved-searches/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteSaved(HttpServletRequest request, @PathVariable UUID id) {
        searches.delete(identity.requireUser(request), id);
    }

    @GetMapping("/me/search-alerts")
    Items<Alert> alerts(HttpServletRequest request) {
        return new Items<>(searches.alerts(identity.requireUser(request)));
    }

    private record PhotoOrder(List<UUID> photoIds) {}
    private record ReviewReason(String reason) {}
}
