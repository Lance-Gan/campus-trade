package com.campustrade.next;

import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class Readiness {
    private final JdbcTemplate jdbc;
    Readiness(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    @GetMapping("/api/v2/health")
    Map<String, Object> health() {
        jdbc.queryForObject("select count(*) from community", Long.class);
        return Map.of("service", "campustrade-next", "status", "ready");
    }
}
