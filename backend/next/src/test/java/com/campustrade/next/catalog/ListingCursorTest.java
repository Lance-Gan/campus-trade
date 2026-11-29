package com.campustrade.next.catalog;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class ListingCursorTest {
    @Test
    void rejectsTamperingAndBindsNormalizedQueryAndViewer() {
        ListingCursor codec = new ListingCursor();
        UUID viewer = UUID.randomUUID();
        SearchCriteria query = SearchCriteria.parse(Map.of("scope", "explore", "q", "  Student    Textbook "));
        SearchCriteria normalized = SearchCriteria.parse(Map.of("q", "student textbook"));
        ListingCursor.Position expected = new ListingCursor.Position(12, 450, Instant.parse("2026-11-29T12:00:00Z"), UUID.randomUUID());
        String token = codec.encode(expected, query.cursorContext(viewer));
        assertThat(codec.decode(token, normalized.cursorContext(viewer))).isEqualTo(expected);
        assertThatThrownBy(() -> codec.decode(token, query.cursorContext(UUID.randomUUID()))).isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> codec.decode(token, SearchCriteria.parse(Map.of("q", "bicycle")).cursorContext(viewer)))
                .isInstanceOf(ResponseStatusException.class);
        char modified = token.charAt(0) == 'A' ? 'B' : 'A';
        assertThatThrownBy(() -> codec.decode(modified + token.substring(1), query.cursorContext(viewer)))
                .isInstanceOf(ResponseStatusException.class);
    }
}
