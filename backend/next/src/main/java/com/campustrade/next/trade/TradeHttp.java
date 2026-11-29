package com.campustrade.next.trade;

import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;

final class TradeHttp {
    private TradeHttp() {}

    static long revision(String value) {
        try {
            if (value.matches("\"[0-9]+\"")) value = value.substring(1, value.length() - 1);
            if (value.matches("[0-9]+") && Long.parseLong(value) > 0) return Long.parseLong(value);
        } catch (NumberFormatException exception) {
            // All malformed revisions use the same client error.
        }
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid resource revision.");
    }

    static void fields(JsonNode body, String... expected) {
        if (body == null) return;
        if (!body.isObject() || !Set.of(expected).containsAll(body.propertyNames())) {
            throw invalid("Unexpected request fields.");
        }
    }

    static long integer(JsonNode body, String field, long min, long max) {
        JsonNode value = body == null ? null : body.get(field);
        if (value == null || !value.isIntegralNumber() || !value.canConvertToLong()) throw invalid("Invalid " + field + ".");
        long number = value.longValue();
        if (number < min || number > max) throw invalid("Invalid " + field + ".");
        return number;
    }

    static int pageSize(Integer requested, int maximum) {
        if (requested == null) return maximum;
        if (requested < 1 || requested > maximum) throw invalid("Invalid page size.");
        return requested;
    }

    static String string(JsonNode body, String field) {
        JsonNode value = body == null ? null : body.get(field);
        if (value == null || !value.isString()) throw invalid("Invalid " + field + ".");
        return value.stringValue();
    }

    static String description(JsonNode body, String field, int max) {
        String value = string(body, field).strip();
        int length = value.codePointCount(0, value.length());
        if (length < 8 || length > max || value.indexOf('\0') >= 0) {
            throw invalid("Enter " + field + " between 8 and " + max + " characters.");
        }
        return value;
    }

    static Instant date(JsonNode body, String field, boolean optional) {
        if (optional && (body == null || !body.hasNonNull(field))) return null;
        try {
            Instant value = Instant.parse(string(body, field)).truncatedTo(ChronoUnit.MICROS);
            if (value.isBefore(Instant.parse("2000-01-01T00:00:00Z"))
                    || !value.isBefore(Instant.parse("2200-01-01T00:00:00Z"))) throw invalid("Invalid " + field + ".");
            return value;
        } catch (DateTimeParseException exception) {
            throw invalid("Enter a date with a timezone for " + field + ".");
        }
    }

    static UUID uuid(JsonNode body, String field) {
        try {
            String value = string(body, field);
            UUID id = UUID.fromString(value);
            if (id.toString().equalsIgnoreCase(value)) return id;
        } catch (IllegalArgumentException exception) {
            // Malformed opaque identifiers receive a validation error.
        }
        throw invalid("Invalid " + field + ".");
    }

    static <T extends Enum<T>> T choice(JsonNode body, String field, Class<T> values) {
        try {
            return Enum.valueOf(values, string(body, field));
        } catch (IllegalArgumentException exception) {
            throw invalid("Invalid " + field + ".");
        }
    }

    static String command(Enum<?> value) {
        return value.name().toLowerCase(Locale.ROOT).replace('_', '-');
    }

    static ResponseStatusException absent() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "The requested trade resource is unavailable.");
    }

    static ResponseStatusException forbidden() {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, "Your role cannot take this action.");
    }

    static ResponseStatusException invalid(String reason) {
        return new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, reason);
    }

    static ResponseStatusException stale() {
        return new ResponseStatusException(HttpStatus.PRECONDITION_FAILED, "This record changed. Refresh it and try again.");
    }

    static ResponseStatusException conflict(String reason) {
        return new ResponseStatusException(HttpStatus.CONFLICT, reason);
    }

    static final class DeadlineReached extends ResponseStatusException {
        DeadlineReached() {
            super(HttpStatus.CONFLICT, "The deadline has passed.");
        }
    }

    static final class TradeRestricted extends ResponseStatusException {
        TradeRestricted() {
            super(HttpStatus.CONFLICT, "This trade is held for review.");
        }
    }
}
