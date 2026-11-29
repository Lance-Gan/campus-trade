package com.campustrade.next.trust;

import com.campustrade.next.identity.IdentityService;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@RestController
@RequestMapping("/api/v2")
class TrustProfiles {
    private final JdbcTemplate db;
    private final IdentityService identity;
    private final ObjectMapper json;

    TrustProfiles(JdbcTemplate db, IdentityService identity, ObjectMapper json) {
        this.db = db;
        this.identity = identity;
        this.json = json;
    }

    @GetMapping("/members/{id}/trust")
    @Transactional
    JsonNode summary(@PathVariable UUID id, @RequestParam(defaultValue = "SELLER") String role, HttpServletRequest request) {
        String side = role.toUpperCase(Locale.ROOT);
        if (!Set.of("BUYER", "SELLER").contains(side)) throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Choose a trading role.");
        UUID viewer = identity.viewer(request);
        if (viewer == null) identity.lockAccounts(id);
        else identity.lockAccounts(id, viewer);
        if (viewer != null && !viewer.equals(identity.requireCurrentUser(request))) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        identity.profile(viewer, id);
        return json.readTree(db.queryForObject("SELECT trust_summary(?,?)::text", String.class, id, side));
    }

    record Entry(UUID eventId, String role, String dimension, String reason, Instant effectiveAt,
                 String ruleVersion, UUID caseId, String operation) {}
    record History(List<Entry> items, UUID next) {}

    @GetMapping("/me/trust/history")
    @Transactional
    History history(HttpServletRequest request, @RequestParam(required = false) UUID before) {
        UUID actor = identity.requireUser(request);
        identity.lockAccounts(actor);
        if (!actor.equals(identity.requireCurrentUser(request))) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        List<Entry> rows = db.query("SELECT * FROM trust_own_history(?,21,?)", (r, n) ->
            new Entry(r.getObject("event_id", UUID.class), r.getString("role"), r.getString("dimension"), r.getString("reason"),
                r.getTimestamp("effective_at").toInstant(), r.getString("rule_version"), r.getObject("case_id", UUID.class),
                r.getString("operation")), actor, before);
        if (rows.size() <= 20) return new History(rows, null);
        return new History(rows.subList(0, 20), rows.get(19).eventId());
    }

    @Scheduled(fixedDelay = 5000, initialDelay = 1500)
    void refreshEvidence() {
        db.queryForObject("SELECT trust_refresh()", Integer.class);
    }
}
