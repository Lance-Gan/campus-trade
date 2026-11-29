package com.campustrade.next.identity;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
final class IdentityRateLimit {
    private final JdbcClient jdbc;

    IdentityRateLimit(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    void check(String operation, String source, String subject) {
        increment(operation + ":source:" + source, 40);
        if (subject != null) {
            increment(operation + ":subject:" + subject, 8);
        }
    }

    private void increment(String key, int maximum) {
        int count = jdbc.sql("""
                INSERT INTO identity_rate_window(bucket_hash, window_start, attempt_count)
                VALUES (:bucket, date_bin(INTERVAL '15 minutes', statement_timestamp(), TIMESTAMPTZ '2000-01-01 UTC'), 1)
                ON CONFLICT (bucket_hash, window_start) DO UPDATE
                    SET attempt_count = LEAST(identity_rate_window.attempt_count + 1, 1000)
                RETURNING attempt_count
                """).param("bucket", IdentityToken.digest(key)).query(Integer.class).single();
        if (count > maximum) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS);
        }
    }
}
