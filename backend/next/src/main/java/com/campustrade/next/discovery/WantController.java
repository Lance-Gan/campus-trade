package com.campustrade.next.discovery;

import static com.campustrade.next.discovery.WantData.*;
import static com.campustrade.next.discovery.WantHttp.*;

import jakarta.servlet.http.HttpServletRequest;
import java.util.UUID;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/api/v2/want-board")
class WantController {
    private final WantRequests requests;
    private final WantMatches matches;
    private final WantProposals proposals;
    private final WantAlerts alerts;

    WantController(WantRequests requests, WantMatches matches, WantProposals proposals, WantAlerts alerts) {
        this.requests = requests;
        this.matches = matches;
        this.proposals = proposals;
        this.alerts = alerts;
    }

    @GetMapping("/options")
    Options options(HttpServletRequest request) {
        return requests.options(requests.actor(request));
    }

    @GetMapping("/requests")
    Items<WantData.Request> mine(HttpServletRequest request) {
        return new Items<>(requests.list(requests.actor(request)));
    }

    @GetMapping("/requests/{id}")
    WantData.Request read(HttpServletRequest request, @PathVariable UUID id) {
        return requests.get(requests.actor(request), id);
    }

    @PostMapping("/requests")
    @ResponseStatus(HttpStatus.CREATED)
    WantData.Request create(HttpServletRequest request, @RequestBody JsonNode body,
                            @RequestHeader(value = "Idempotency-Key", required = false) String key) {
        return requests.create(request, requests.actor(request), WantInput.parse(body), commandKey(key));
    }

    @PutMapping("/requests/{id}")
    WantData.Request update(HttpServletRequest request, @PathVariable UUID id, @RequestBody JsonNode body,
                            @RequestHeader(value = HttpHeaders.IF_MATCH, required = false) String expected) {
        return requests.update(request, requests.actor(request), id, revision(expected), WantInput.parse(body));
    }

    @PutMapping("/requests/{id}/consent")
    WantData.Request consent(HttpServletRequest request, @PathVariable UUID id, @RequestBody Consent body,
                             @RequestHeader(value = HttpHeaders.IF_MATCH, required = false) String expected) {
        if (body.alertsEnabled() == null) throw invalid("Choose whether to receive the match digest.");
        return requests.consent(request, requests.actor(request), id, revision(expected), body.alertsEnabled());
    }

    @DeleteMapping("/requests/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void close(HttpServletRequest request, @PathVariable UUID id,
               @RequestHeader(value = HttpHeaders.IF_MATCH, required = false) String expected) {
        requests.close(request, requests.actor(request), id, revision(expected));
    }

    @GetMapping("/requests/{id}/matches")
    MatchPage matches(HttpServletRequest request, @PathVariable UUID id) {
        return matches.buyer(requests.actor(request), id);
    }

    @GetMapping("/selling")
    Items<SellerRequest> seller(HttpServletRequest request) {
        return new Items<>(matches.seller(requests.actor(request)));
    }

    @PostMapping("/requests/{id}/proposals")
    Proposal propose(HttpServletRequest request, @PathVariable UUID id, @RequestBody ProposalInput body,
                     @RequestHeader(value = HttpHeaders.IF_MATCH, required = false) String expected) {
        if (body.listingId() == null || body.listingRevision() < 1) throw invalid("Choose a current listing.");
        return proposals.send(request, requests.actor(request), id, revision(expected), body.listingId(), body.listingRevision());
    }

    @GetMapping("/alerts")
    Items<Alert> digest(HttpServletRequest request) {
        return new Items<>(alerts.list(requests.actor(request)));
    }

    record Consent(Boolean alertsEnabled) {}
    record ProposalInput(UUID listingId, long listingRevision) {}
}
