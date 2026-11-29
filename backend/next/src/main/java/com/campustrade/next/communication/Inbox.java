package com.campustrade.next.communication;

import static com.campustrade.next.communication.CommunicationHttp.*;

import jakarta.servlet.http.HttpServletRequest;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class Inbox {
    private static final String ACTIVE_INBOX = """
            FROM inbox_item i JOIN deal_room r ON r.id = i.room_id
            WHERE i.recipient_id = ? AND i.archived_at IS NULL AND communication_room_readable(r, i.recipient_id)
            """;

    private final JdbcTemplate jdbc;
    private final RoomAccess access;
    private final RoomChanges changes;
    private final RoomCursor cursor;

    Inbox(JdbcTemplate jdbc, RoomAccess access, RoomChanges changes, RoomCursor cursor) {
        this.jdbc = jdbc;
        this.access = access;
        this.changes = changes;
        this.cursor = cursor;
    }

    @Transactional
    Page list(String before, int limit, HttpServletRequest request) {
        UUID actor = access.actor(request);
        access.guardViewer(request, actor);
        String purpose = "inbox/" + access.stamp(actor);
        RoomCursor.Position position = RoomCursor.Position.from(cursor.open(actor, purpose, before));
        List<Item> items = jdbc.query("SELECT i.* " + ACTIVE_INBOX + """
                AND (CAST(? AS timestamptz) IS NULL OR (i.created_at, i.id) < (?, ?))
                ORDER BY i.created_at DESC, i.id DESC LIMIT ?
                """, (row, index) -> item(row), actor, position.time(), position.time(), position.id(), limit + 1);
        List<Item> page = items.subList(0, Math.min(items.size(), limit));
        String next = items.size() > limit ? cursor.seal(actor, purpose,
                new RoomCursor.Position(page.getLast().createdAt(), page.getLast().id()).value()) : null;
        Long unread = jdbc.queryForObject("SELECT count(*) " + ACTIVE_INBOX + " AND i.read_at IS NULL", Long.class, actor);
        return new Page(page, next, unread);
    }

    @Transactional
    Item change(UUID id, boolean archive, UUID key, HttpServletRequest request) {
        UUID actor = access.actor(request);
        jdbc.queryForList("SELECT id FROM account WHERE id = ? FOR NO KEY UPDATE", UUID.class, actor);
        access.verify(request, actor);
        Item prior = find(actor, id);
        String family = archive ? "inbox-archive" : "inbox-read";
        if (changes.receipt(actor, family, key, id, null) != null) return prior;
        int changed = archive
                ? jdbc.update("UPDATE inbox_item SET archived_at = clock_timestamp() WHERE id = ? AND archived_at IS NULL", id)
                : jdbc.update("UPDATE inbox_item SET read_at = clock_timestamp() WHERE id = ? AND read_at IS NULL", id);
        if (changed > 0) changes.inbox(actor, archive ? "InboxArchived.v1" : "InboxRead.v1", prior.roomId(), id);
        changes.remember(actor, family, key, id, null, id);
        return find(actor, id);
    }

    @Transactional
    SyncPage sync(String after, int limit, HttpServletRequest request) {
        UUID actor = access.actor(request);
        access.guardViewer(request, actor);
        String stamp = access.stamp(actor);
        Watermark watermark = jdbc.queryForObject("""
                SELECT head_sequence, retained_through FROM recipient_stream WHERE account_id = ? FOR SHARE
                """, (row, index) -> new Watermark(row.getLong(1), row.getLong(2)), actor);
        if (after == null) return new SyncPage(List.of(), token(actor, watermark.head(), stamp), false, false);
        SyncPosition position = SyncPosition.from(cursor.open(actor, "sync/v1", after));
        if (!position.scope().equals(stamp) || position.sequence() < watermark.floor() || position.sequence() > watermark.head()) {
            return new SyncPage(List.of(), token(actor, watermark.head(), stamp), false, true);
        }

        // The database filters before paginating. The cursor can jump past an inaccessible tail without disclosing it.
        List<PositionedChange> changes = jdbc.query("""
                SELECT c.sequence, c.event_id, c.event_type, c.room_id, c.inbox_id, c.occurred_at
                FROM recipient_change c WHERE c.account_id = ? AND c.sequence > ? AND c.sequence <= ?
                  AND communication_change_visible(c)
                ORDER BY c.sequence LIMIT ?
                """, (row, index) -> new PositionedChange(row.getLong("sequence"), new Change(
                row.getObject("event_id", UUID.class), row.getString("event_type"), row.getObject("room_id", UUID.class),
                row.getObject("inbox_id", UUID.class), row.getObject("occurred_at", OffsetDateTime.class))),
                actor, position.sequence(), watermark.head(), limit + 1);
        String currentStamp = access.stamp(actor);
        if (!currentStamp.equals(stamp)) {
            return new SyncPage(List.of(), token(actor, watermark.head(), currentStamp), false, true);
        }
        boolean more = changes.size() > limit;
        long through = more ? changes.get(limit - 1).sequence() : watermark.head();
        var events = changes.stream().limit(limit).map(PositionedChange::change).toList();
        return new SyncPage(events, through == position.sequence() ? after : token(actor, through, stamp), more, false);
    }

    private String token(UUID actor, long sequence, String stamp) {
        return cursor.seal(actor, "sync/v1", String.format(Locale.ROOT, "%019d|%s", sequence, stamp));
    }

    private Item find(UUID actor, UUID id) {
        return jdbc.query("""
                SELECT i.* FROM inbox_item i JOIN deal_room r ON r.id = i.room_id
                WHERE i.id = ? AND i.recipient_id = ? AND communication_room_readable(r, i.recipient_id)
                """, (row, index) -> item(row), id, actor).stream().findFirst().orElseThrow(CommunicationHttp::missing);
    }

    private static Item item(ResultSet row) throws SQLException {
        return new Item(row.getObject("id", UUID.class), row.getString("event_type"), row.getObject("room_id", UUID.class),
                row.getObject("created_at", OffsetDateTime.class), row.getObject("read_at", OffsetDateTime.class),
                row.getObject("archived_at", OffsetDateTime.class));
    }

    record Item(UUID id, String type, UUID roomId, OffsetDateTime createdAt, OffsetDateTime readAt, OffsetDateTime archivedAt) {}
    record Page(List<Item> items, String nextBefore, long unreadCount) {}
    record Change(UUID id, String type, UUID roomId, UUID inboxId, OffsetDateTime occurredAt) {}
    record SyncPage(List<Change> events, String cursor, boolean hasMore, boolean reset) {}

    private record Watermark(long head, long floor) {}
    private record PositionedChange(long sequence, Change change) {}
    private record SyncPosition(long sequence, String scope) {
        static SyncPosition from(String value) {
            try {
                int split = value.indexOf('|');
                return new SyncPosition(Long.parseLong(value.substring(0, split)), value.substring(split + 1));
            } catch (RuntimeException ex) {
                throw invalidCursor();
            }
        }
    }
}
