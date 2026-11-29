package com.campustrade.next;

import java.util.Map;
import org.springframework.boot.availability.ApplicationAvailability;
import org.springframework.boot.availability.ReadinessState;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class Readiness {
    private final JdbcTemplate jdbc;
    private final ApplicationAvailability availability;
    Readiness(JdbcTemplate jdbc, ApplicationAvailability availability) {
        this.jdbc = jdbc;
        this.availability = availability;
    }

    @GetMapping("/api/v2/health")
    Map<String, Object> health() {
        if (availability.getReadinessState() != ReadinessState.ACCEPTING_TRAFFIC) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Starting marketplace services.");
        }
        jdbc.queryForObject("select count(*) from community", Long.class);
        return Map.of("service", "campustrade-next", "status", "ready");
    }
}
