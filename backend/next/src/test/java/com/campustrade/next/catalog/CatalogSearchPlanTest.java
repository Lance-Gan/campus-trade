package com.campustrade.next.catalog;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

/** Capture real query plans for the fixed search-benchmark.py corpus in the isolated test DB. */
class CatalogSearchPlanTest {
    private static final Pattern BINDING = Pattern.compile("(?<!:):([a-z_]+)");

    @Test
    @EnabledIfEnvironmentVariable(named = "CTNEXT_SEARCH_PLAN", matches = ".+")
    void explainActualSearch() throws Exception {
        var report = new StringBuilder();
        for (var sample : List.of(
                Map.of("query", "'turntabel'", "sort", "'relevance'"),
                Map.of("category", "'electronics'"),
                Map.of("query", "'bicycle helmet'", "category", "'sports'", "sort", "'relevance'"))) {
            var constants = new HashMap<String,String>();
            for (String nullable : List.of("category","condition","viewer","zone","community","minimum","maximum","pickup",
                    "last_time","last_score","last_id")) constants.put(nullable, "NULL");
            constants.putAll(Map.of("query","''","isbn","''","demo","false","access","'public'","rows","13",
                    "scope","'explore'","sort","'newest'","radius","10"));
            constants.putAll(sample);
            String statement = BINDING.matcher(CatalogStore.SEARCH).replaceAll(match -> {
                var value = constants.get(match.group(1));
                if (value == null) throw new IllegalStateException("Missing binding " + match.group(1));
                return value;
            });
            var process = new ProcessBuilder("docker","exec","-i","ctnext-test-db-1","psql","-XAtq",
                    "-v","ON_ERROR_STOP=1","-U","ctnext_test_app","-d","ctnext_test").redirectErrorStream(true).start();
            try (var input = process.getOutputStream()) {
                input.write(("SET pg_trgm.word_similarity_threshold = 0.50; EXPLAIN (ANALYZE,BUFFERS) "
                        + statement + ";").getBytes(StandardCharsets.UTF_8));
            }
            String plan = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            assertThat(process.waitFor()).as(plan).isZero();
            assertThat(plan).contains("Execution Time", "Buffers:");
            report.append(sample).append(System.lineSeparator()).append(plan).append(System.lineSeparator());
        }
        Files.writeString(Path.of(System.getenv("CTNEXT_SEARCH_PLAN")), report);
    }
}
