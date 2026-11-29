package com.campustrade.next.catalog;

import java.util.List;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
class DemoPickupZones implements ApplicationRunner {
    private final JdbcTemplate jdbc;
    private final boolean demo;

    DemoPickupZones(JdbcTemplate jdbc, @Value("${CTNEXT_DEMO:false}") boolean demo) {
        this.jdbc = jdbc;
        this.demo = demo;
    }

    @Override
    public void run(ApplicationArguments arguments) {
        if (!demo) return;
        List<Fixture> fixtures = List.of(new Fixture(201, "Carlton Library", "Carlton", -37.80, 144.97),
                new Fixture(202, "Parkville Student Centre", "Parkville", -37.79, 144.95),
                new Fixture(203, "Fitzroy Library", "Fitzroy", -37.80, 144.98),
                new Fixture(204, "Brunswick Town Hall", "Brunswick", -37.77, 144.96));
        for (Fixture fixture : fixtures) {
            UUID id = UUID.fromString("00000000-0000-4000-8000-000000000" + fixture.suffix());
            jdbc.update("""
                    INSERT INTO pickup_zone (id, name, suburb, latitude, longitude, demo) VALUES (?, ?, ?, ?, ?, true)
                    ON CONFLICT (id) DO NOTHING
                    """, id, fixture.name(), fixture.suburb(), fixture.latitude(), fixture.longitude());
        }
    }

    private record Fixture(int suffix, String name, String suburb, double latitude, double longitude) {}
}
