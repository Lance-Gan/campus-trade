package com.campustrade.next;

import java.net.URI;
import java.sql.DriverManager;
import java.util.Arrays;
import java.util.Map;
import java.util.Set;
import org.flywaydb.core.Flyway;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class CampusTradeNext {
    public static void main(String[] args) throws java.sql.SQLException {
        String scope = required("CTNEXT_SCOPE");
        if (!Set.of("dev", "test").contains(scope)) throw new IllegalStateException("Invalid Next scope");
        String database = "ctnext_" + scope;
        String url = "jdbc:postgresql://db:5432/" + database;
        String demo = System.getenv().getOrDefault("CTNEXT_DEMO", "false");
        if (!Set.of("true", "false").contains(demo)) throw new IllegalStateException("Invalid realm setting");
        if (Arrays.asList(args).contains("--migrate")) {
            Flyway.configure().dataSource(url, database + "_owner", required("CTNEXT_MIGRATION_PASSWORD"))
                    .placeholders(Map.of("demoRealm", demo))
                    .cleanDisabled(true).validateMigrationNaming(true).load().migrate();
            return;
        }
        URI origin = URI.create(required("CTNEXT_ORIGIN"));
        if (!"http".equals(origin.getScheme()) || !"127.0.0.1".equals(origin.getHost())
                || origin.getPort() != (scope.equals("dev") ? 15173 : 25173)) {
            throw new IllegalStateException("Expected the dedicated loopback origin");
        }
        if (!database.equals(required("CTNEXT_DATABASE"))
                || !("ctnext-" + scope + "-media").equals(required("CTNEXT_BUCKET"))
                || !"http://objects:8333".equals(required("CTNEXT_S3_ENDPOINT"))) {
            throw new IllegalStateException("Unexpected Next resource namespace");
        }
        try (var connection = DriverManager.getConnection(url, database + "_app", required("CTNEXT_APP_PASSWORD"));
             var statement = connection.createStatement();
             var realm = statement.executeQuery("SELECT demo FROM instance_realm WHERE singleton")) {
            if (!realm.next() || realm.getBoolean(1) != Boolean.parseBoolean(demo)) {
                throw new IllegalStateException("This database belongs to a different marketplace realm");
            }
        }
        SpringApplication.run(CampusTradeNext.class, args);
    }

    private static String required(String name) {
        String value = System.getenv(name);
        if (value == null || value.isBlank()) throw new IllegalStateException("Missing " + name);
        return value;
    }
}
