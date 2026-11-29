package com.campustrade.next.discovery;

import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

final class WantHttp {
    private WantHttp() {}

    static ResponseStatusException missing() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    static ResponseStatusException invalid(String message) {
        return new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT, message);
    }

    static ResponseStatusException conflict(String message) {
        return new ResponseStatusException(HttpStatus.CONFLICT, message);
    }

    static long revision(String value) {
        if (value == null) throw new ResponseStatusException(HttpStatus.PRECONDITION_REQUIRED,
                "Send the current request revision in If-Match.");
        String raw = value.matches("\"[1-9][0-9]*\"") ? value.substring(1, value.length() - 1) : value;
        try {
            if (raw.matches("[1-9][0-9]*")) return Long.parseLong(raw);
        } catch (NumberFormatException ignored) {
            // Use the same response for out-of-range and malformed revisions.
        }
        throw invalid("If-Match must be a request revision.");
    }

    static void checkRevision(long expected, long actual, String message) {
        if (expected != actual) throw new ResponseStatusException(HttpStatus.PRECONDITION_FAILED, message);
    }

    static UUID uuid(String value, String field) {
        try {
            if (value.length() == 36) return UUID.fromString(value);
        } catch (IllegalArgumentException ignored) {
            // Use the same error for malformed identifiers.
        }
        throw invalid(field + " must be an identifier.");
    }

    static UUID commandKey(String value) {
        if (value == null || !value.matches("[A-Za-z0-9._:-]{1,128}")) throw invalid("Send a valid Idempotency-Key.");
        return UUID.nameUUIDFromBytes(("campustrade-want:" + value).getBytes(StandardCharsets.UTF_8));
    }
}
