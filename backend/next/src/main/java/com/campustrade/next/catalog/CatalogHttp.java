package com.campustrade.next.catalog;

import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

final class CatalogHttp {
    private CatalogHttp() {}

    static ResponseStatusException missing() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    static ResponseStatusException invalid(String message) {
        return new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT, message);
    }

    static ResponseStatusException conflict(String message) {
        return new ResponseStatusException(HttpStatus.CONFLICT, message);
    }

    static ResponseStatusException forbidden() {
        return new ResponseStatusException(HttpStatus.FORBIDDEN);
    }

    static long expectedRevision(String value) {
        if (value == null) {
            throw new ResponseStatusException(HttpStatus.PRECONDITION_REQUIRED, "Send the current listing revision in If-Match.");
        }
        try {
            String revision = value.matches("\"[1-9][0-9]*\"") ? value.substring(1, value.length() - 1) : value;
            if (!revision.matches("[1-9][0-9]*")) throw new NumberFormatException();
            return Long.parseLong(revision);
        } catch (NumberFormatException ex) {
            throw invalid("If-Match must be a listing revision.");
        }
    }

    static void checkRevision(long expected, long current) {
        if (expected != current) {
            throw new ResponseStatusException(HttpStatus.PRECONDITION_FAILED, "The listing changed. Reload the current draft before saving again.");
        }
    }

    static UUID uuid(String value, String field) {
        try {
            if (value != null && value.length() == 36) return UUID.fromString(value);
        } catch (IllegalArgumentException ignored) {
            // Keep the same error for all malformed identifiers.
        }
        throw invalid(field + " must be an identifier.");
    }

    static UUID commandKey(String value, boolean required) {
        if (value == null && !required) return null;
        if (value == null || !value.matches("[A-Za-z0-9._:-]{1,128}")) throw invalid("Send a valid Idempotency-Key.");
        return UUID.nameUUIDFromBytes(("campustrade-catalog:" + value).getBytes(StandardCharsets.UTF_8));
    }

    static Instant instant(String value, String field) {
        try {
            Instant instant = Instant.parse(value);
            if (instant.isBefore(Instant.parse("1970-01-01T00:00:00Z")) || instant.isAfter(Instant.parse("2100-01-01T00:00:00Z"))) {
                throw invalid(field + " is outside the supported date range.");
            }
            return instant;
        } catch (DateTimeParseException ex) {
            throw invalid(field + " must be an ISO date and time with a timezone.");
        }
    }

    static String text(String value, String field, int limit) {
        String clean = value.strip();
        if (clean.codePointCount(0, clean.length()) > limit
                || clean.codePoints().anyMatch(c -> Character.isISOControl(c) && c != '\n' && c != '\t' && c != '\r')) {
            throw invalid(field + " contains unsupported characters or is too long.");
        }
        return clean;
    }
}
