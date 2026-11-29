package com.campustrade.next.trust;

import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.UUID;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v2")
class TrustReviewsController {
    private final TrustReviews reviews;
    TrustReviewsController(TrustReviews reviews) { this.reviews=reviews; }

    @GetMapping("/trades/{id}/reviews")
    TrustReviews.Window window(HttpServletRequest req,@PathVariable UUID id) { return reviews.window(req,id); }

    @PostMapping("/trades/{id}/reviews")
    TrustCasesAccess.Ack submit(HttpServletRequest req,@PathVariable UUID id,@RequestBody TrustReviews.Submission body,
            @RequestHeader("If-Match") String revision,@RequestHeader("Idempotency-Key") String key) {
        return reviews.submit(req,id,key,TrustCasesAccess.revision(revision),body);
    }

    @GetMapping("/members/{id}/trust/reviews")
    List<TrustReviews.PublicReview> publicReviews(HttpServletRequest req,@PathVariable UUID id,@RequestParam String role) {
        return reviews.publicReviews(req,id,role);
    }
}
