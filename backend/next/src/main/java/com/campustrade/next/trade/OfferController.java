package com.campustrade.next.trade;

import static com.campustrade.next.trade.TradeData.*;
import static com.campustrade.next.trade.TradeHttp.*;

import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/api/v2")
class OfferController {
    private final Offers offers;
    private final TradeWork trades;
    private final TradeCases cases;
    private final TradeStore store;

    OfferController(Offers offers, TradeWork trades, TradeCases cases, TradeStore store) {
        this.offers = offers;
        this.trades = trades;
        this.cases = cases;
        this.store = store;
    }

    @PostMapping("/listings/{id}/offers")
    Card propose(@PathVariable UUID id, @RequestBody(required = false) JsonNode body,
                 @RequestHeader("If-Match") String expected, @RequestHeader("Idempotency-Key") String key,
                 HttpServletRequest request) {
        return offers.propose(request, id, terms(body), revision(expected), key);
    }

    @PostMapping("/listings/{id}/reserve")
    TradeView reserve(@PathVariable UUID id, @RequestBody(required = false) JsonNode body,
                      @RequestHeader("If-Match") String expected, @RequestHeader("Idempotency-Key") String key,
                      HttpServletRequest request) {
        fields(body);
        return offers.reserve(request, id, revision(expected), key);
    }

    @PostMapping("/offers/{id}/{action:accept|counter|reject|withdraw}")
    Card changeOffer(@PathVariable UUID id, @PathVariable String action, @RequestBody(required = false) JsonNode body,
                     @RequestHeader("If-Match") String expected, @RequestHeader("Idempotency-Key") String key,
                     HttpServletRequest request) {
        OfferAction operation = OfferAction.valueOf(action.toUpperCase(Locale.ROOT));
        if (operation != OfferAction.COUNTER) fields(body);
        return offers.change(request, id, operation, operation == OfferAction.COUNTER ? terms(body) : null, revision(expected), key);
    }

    @GetMapping("/me/offers")
    List<Card> mine(@RequestParam(required = false) UUID before, @RequestParam(required = false) Integer limit,
                    @RequestParam(required = false) String direction, HttpServletRequest request) {
        Boolean sent = direction == null ? null : switch (direction) {
            case "sent" -> true;
            case "received" -> false;
            default -> throw invalid("Unknown offer direction.");
        };
        return store.read(request, actor -> offers.mine(actor, before, pageSize(limit, 100), sent));
    }

    @GetMapping("/me/offers/{id}")
    Card offer(@PathVariable UUID id, HttpServletRequest request) {
        return store.read(request, viewer -> offers.one(viewer, id));
    }

    @GetMapping("/rooms/{id}/offers")
    List<Card> offersByRoom(@PathVariable UUID id, @RequestParam(required = false) UUID before,
                            @RequestParam(required = false) Integer limit, HttpServletRequest request) {
        return store.read(request, viewer -> offers.room(viewer, id, before, pageSize(limit, 100)));
    }

    @GetMapping("/me/trades")
    List<TradeView> myTrades(@RequestParam(required = false) UUID before, @RequestParam(required = false) Integer limit,
                             HttpServletRequest request) {
        return store.read(request, viewer -> trades.mine(viewer, before, pageSize(limit, 50)));
    }

    @GetMapping("/me/trades/{id}")
    TradeView trade(@PathVariable UUID id, HttpServletRequest request) {
        return store.read(request, viewer -> trades.view(viewer, id, null));
    }

    @GetMapping("/me/trades/{id}/events")
    List<Event> events(@PathVariable UUID id, @RequestParam(required = false) UUID after,
                       @RequestParam(required = false) Integer limit, HttpServletRequest request) {
        return store.read(request, viewer -> trades.timeline(viewer, id, after, pageSize(limit, 200)));
    }

    @PostMapping("/trades/{id}/{action:cancel|confirm-legacy|propose-meeting|confirm-meeting|handoff|complete|open-dispute|attendance|hide}")
    TradeView changeTrade(@PathVariable UUID id, @PathVariable String action, @RequestBody(required = false) JsonNode body,
                          @RequestHeader("If-Match") String expected, @RequestHeader("Idempotency-Key") String key,
                          HttpServletRequest request) {
        TradeAction operation = TradeAction.valueOf(action.toUpperCase(Locale.ROOT).replace('-', '_'));
        Object input = switch (operation) {
            case PROPOSE_MEETING -> {
                fields(body, "pickupZoneId", "startsAt");
                yield new Appointment(uuid(body, "pickupZoneId"), date(body, "startsAt", false));
            }
            case CONFIRM_MEETING -> {
                fields(body, "meetingRevision");
                yield integer(body, "meetingRevision", 1, Long.MAX_VALUE);
            }
            case OPEN_DISPUTE -> {
                fields(body, "issue");
                Issue issue = choice(body, "issue", Issue.class);
                if (issue == Issue.ATTENDANCE_CONFLICT) throw invalid("Choose an issue to report.");
                yield issue;
            }
            case ATTENDANCE -> {
                fields(body, "meetingRevision", "outcome");
                yield new Attestation(integer(body, "meetingRevision", 1, Long.MAX_VALUE),
                        choice(body, "outcome", Attendance.class));
            }
            default -> {
                fields(body);
                yield null;
            }
        };
        return trades.change(request, id, operation, input, revision(expected), key);
    }

    @GetMapping("/ops/trade-disputes")
    List<CaseView> disputes(HttpServletRequest request) {
        return store.read(request, cases::queue);
    }

    @GetMapping("/ops/trade-disputes/escalations")
    List<CaseView> escalations(HttpServletRequest request) {
        return store.read(request, cases::escalations);
    }

    @GetMapping("/ops/trade-followups")
    List<TradeCases.FollowUp> followups(HttpServletRequest request) {
        return store.read(request, cases::followups);
    }

    @GetMapping("/ops/trade-disputes/{id}")
    CaseView dispute(@PathVariable UUID id, HttpServletRequest request) {
        return cases.detail(request, id);
    }

    @PostMapping("/ops/trade-disputes/{id}/assign")
    CaseView assign(@PathVariable UUID id, @RequestBody(required = false) JsonNode body,
                    @RequestHeader("If-Match") String expected, @RequestHeader("Idempotency-Key") String key,
                    HttpServletRequest request) {
        fields(body);
        return cases.assign(request, id, revision(expected), key);
    }

    @PostMapping("/ops/trade-disputes/{id}/resolve")
    CaseView resolve(@PathVariable UUID id, @RequestBody(required = false) JsonNode body,
                     @RequestHeader("If-Match") String expected, @RequestHeader("Idempotency-Key") String key,
                     HttpServletRequest request) {
        fields(body, "outcome", "basis", "reason", "evidenceNote", "newDeadline");
        var decision = new Decision(choice(body, "outcome", Resolution.class), choice(body, "basis", Basis.class),
                description(body, "reason", 500), description(body, "evidenceNote", 1000), date(body, "newDeadline", true));
        return cases.resolve(request, id, decision, revision(expected), key);
    }

    private Terms terms(JsonNode body) {
        fields(body, "amountMinor", "currency", "expiresAt", "terms");
        if (body != null && body.hasNonNull("currency") && !"AUD".equals(string(body, "currency"))) {
            throw invalid("Offers use Australian dollars.");
        }
        String note = body != null && body.hasNonNull("terms") ? string(body, "terms").strip() : "";
        if (note.codePointCount(0, note.length()) > 280 || note.indexOf('\0') >= 0) {
            throw invalid("Offer terms must be at most 280 characters.");
        }
        return new Terms(integer(body, "amountMinor", 0, 10_000_000_000L), date(body, "expiresAt", true),
                note.isEmpty() ? null : note);
    }
}
