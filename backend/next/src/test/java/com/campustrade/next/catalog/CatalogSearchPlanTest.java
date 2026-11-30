package com.campustrade.next.catalog;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/** Capture real query plans for the fixed search-benchmark.py corpus in the isolated test DB. */
class CatalogSearchPlanTest {
    private static final Pattern BINDING = Pattern.compile("(?<!:):([a-zA-Z_][a-zA-Z0-9_]*)");
    private static final String ZONE = "'00000000-0000-4000-8000-000000000201'::uuid";
    private static final String CAMPUS = "'00000000-0000-4000-8000-000000000101'::uuid";
    private static final String CAMPUS_MEMBER = "'00000000-0000-4000-8000-000000000001'::uuid";

    private record Sample(String label, Map<String, String> parameters) {}

    @Test
    @EnabledIfEnvironmentVariable(named = "CTNEXT_SEARCH_PLAN", matches = ".+")
    void explainActualSearch() throws Exception {
        var report = new StringBuilder();
        for (Sample sample : List.of(
                new Sample("public typo", Map.of("query", "'turntabel'", "sort", "'relevance'")),
                new Sample("public category", Map.of("category", "'electronics'")),
                new Sample("filtered sports text", Map.of("query", "'bicycle helmet'", "category", "'sports'", "sort", "'relevance'")),
                new Sample("nearby radius", Map.of("scope", "'nearby'", "zone", ZONE, "query", "'backpack'",
                        "maximum", "7000", "sort", "'relevance'")),
                new Sample("campus member", Map.of("scope", "'campus'", "viewer", CAMPUS_MEMBER, "community", CAMPUS,
                        "query", "'northbank-only'", "category", "'home'", "maximum", "4500", "sort", "'relevance'")),
                new Sample("campus guest", Map.of("scope", "'campus'", "community", CAMPUS, "query", "'northbank-only'",
                        "category", "'home'", "maximum", "4500", "sort", "'relevance'")),
                new Sample("selected area", Map.of("category", "'electronics'", "area", ZONE)),
                new Sample("seller score", Map.of("category", "'electronics'", "minScore", "80")))) {
            var constants = new HashMap<String, String>();
            for (String nullable : List.of("category","condition","viewer","zone","community","minimum","maximum","pickup",
                    "last_time","last_score","last_id","area","semester","minScore")) constants.put(nullable, "NULL");
            constants.putAll(Map.of("query", "''", "isbn", "''", "demo", "false", "access", "'public'", "rows", "13",
                    "scope", "'explore'", "sort", "'newest'", "radius", "10", "includeNew", "true"));
            constants.putAll(sample.parameters());
            boolean hasZone = sample.parameters().containsKey("zone");
            String query = CatalogStore.searchSql(hasZone && "'nearby'".equals(constants.get("scope")), hasZone,
                    sample.parameters().containsKey("area"), sample.parameters().containsKey("minScore"), false);
            String statement = BINDING.matcher(query).replaceAll(match -> {
                var value = constants.get(match.group(1));
                if (value == null) throw new IllegalStateException("Missing binding " + match.group(1));
                return Matcher.quoteReplacement(value);
            });
            var process = new ProcessBuilder("docker","exec","-i","ctnext-test-db-1","psql","-XAtq",
                    "-v","ON_ERROR_STOP=1","-U","ctnext_test_app","-d","ctnext_test").redirectErrorStream(true).start();
            try (var input = process.getOutputStream()) {
                input.write(("""
                        BEGIN READ ONLY;
                        DO $realm$ BEGIN
                            IF current_database() <> 'ctnext_test' OR NOT EXISTS (SELECT FROM instance_realm WHERE singleton AND demo) THEN
                                RAISE EXCEPTION 'Search plans require the isolated synthetic test database';
                            END IF;
                        END $realm$;
                        SET LOCAL pg_trgm.word_similarity_threshold = 0.50;
                        EXPLAIN (ANALYZE, BUFFERS, SETTINGS)
                        """ + statement + "; ROLLBACK;").getBytes(StandardCharsets.UTF_8));
            }
            String plan = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            assertThat(process.waitFor()).as(plan).isZero();
            assertThat(plan).contains("Execution Time", "Buffers:");
            report.append(sample.label()).append(" ").append(sample.parameters()).append(System.lineSeparator())
                    .append(plan).append(System.lineSeparator());
        }
        Files.writeString(Path.of(System.getenv("CTNEXT_SEARCH_PLAN")), report);
    }
}
