package com.campustrade.next.communication;

import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

final class CommunicationHttp {
    private CommunicationHttp() {}

    static ResponseStatusException missing() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    static ResponseStatusException invalid(String reason) {
        return new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, reason);
    }

    static ResponseStatusException conflict(String reason) {
        return new ResponseStatusException(HttpStatus.CONFLICT, reason);
    }

    static ResponseStatusException limited(String reason) {
        return new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, reason);
    }

    static ResponseStatusException invalidCursor() {
        return invalid("This cursor is invalid. Reload from the first page.");
    }

    static int pageSize(Integer limit) {
        if (limit == null) return 30;
        if (limit < 1 || limit > 100) throw invalid("Choose a page size from 1 to 100.");
        return limit;
    }

    static UUID key(String key) {
        try {
            UUID id = UUID.fromString(key);
            if (!id.toString().equalsIgnoreCase(key)) throw new IllegalArgumentException();
            return id;
        } catch (IllegalArgumentException ex) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Provide a UUID Idempotency-Key.");
        }
    }

    static long revision(String value) {
        try {
            if (value.matches("\"[0-9]+\"")) value = value.substring(1, value.length() - 1);
            long revision = Long.parseLong(value);
            if (revision > 0) return revision;
        } catch (NumberFormatException ignored) {
            // Report the common problem for malformed and nonpositive values.
        }
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Provide a valid If-Match listing revision.");
    }
}
