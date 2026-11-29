package com.campustrade.next.trade;

import com.campustrade.next.identity.IdentityService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v2")
class OfferController {
    private final Offers offers;
    private final IdentityService identity;

    OfferController(Offers offers, IdentityService identity) {
        this.offers = offers;
        this.identity = identity;
    }

    record Terms(Long amountMinor) {}

    @PostMapping("/listings/{id}/offers")
    Offers.Card propose(@PathVariable UUID id, @RequestBody Terms terms,
            @RequestHeader("If-Match") String expected, @RequestHeader("Idempotency-Key") String key,
            HttpServletRequest request) {
        if (terms.amountMinor() == null || terms.amountMinor() < 0 || terms.amountMinor() > 10_000_000_000L) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Enter a valid offer in AUD cents.");
        }
        return offers.propose(request, id, terms.amountMinor(), revision(expected), key);
    }

    @PostMapping("/offers/{id}/accept")
    Offers.Card accept(@PathVariable UUID id, @RequestHeader("If-Match") String expected,
            @RequestHeader("Idempotency-Key") String key, HttpServletRequest request) {
        return offers.accept(request, id, revision(expected), key);
    }

    @GetMapping("/me/offers")
    List<Offers.Card> mine(HttpServletRequest request) {
        return offers.mine(identity.requireUser(request));
    }

    @GetMapping("/me/trades/{id}/events")
    List<Offers.Event> events(@PathVariable UUID id, HttpServletRequest request) {
        return offers.timeline(identity.requireUser(request), id);
    }

    private static long revision(String value) {
        try {
            if (value.matches("\"[0-9]+\"")) value = value.substring(1, value.length()-1);
            return Long.parseLong(value);
        } catch (NumberFormatException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid resource revision.");
        }
    }
}
