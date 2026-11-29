package com.campustrade.next.communication;

import static com.campustrade.next.communication.CommunicationHttp.conflict;

import java.util.Objects;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
class RoomChanges {
    private final JdbcTemplate jdbc;

    RoomChanges(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    void lockRecipients(UUID first, UUID second) {
        jdbc.queryForObject("SELECT trade_lock_event_recipients(ARRAY[?::uuid, ?::uuid])",
                (row, index) -> true, first, second);
    }

    void room(UUID recipient, UUID event, String type, UUID actor, UUID room, long version, Long message) {
        append(recipient, event, type, "room", room, version, actor, room, message, null);
    }

    void inbox(UUID recipient, String type, UUID room, UUID item) {
        append(recipient, UUID.randomUUID(), type, "inbox", item, 1, recipient, room, null, item);
    }

    private void append(UUID recipient, UUID event, String type, String aggregate, UUID aggregateId, long version,
                        UUID actor, UUID room, Long message, UUID inbox) {
        jdbc.queryForObject("""
                SELECT communication_write_change(?, ?, ?, ?, ?, ?, ?, ?, clock_timestamp(), ?, ?)
                """, (row, index) -> true, recipient, event, type, aggregate, aggregateId, version, actor, room,
                message, inbox);
    }

    UUID receipt(UUID actor, String family, UUID key, UUID resource, Long expected) {
        return jdbc.query("""
                SELECT resource_id, expected_version, result_id FROM communication_command
                WHERE actor_id = ? AND family = ? AND key = ?
                """, (row, index) -> {
            if (!resource.equals(row.getObject(1, UUID.class)) || !Objects.equals(expected, row.getObject(2, Long.class))) {
                throw conflict("This key was used for a different request.");
            }
            return row.getObject(3, UUID.class);
        }, actor, family, key).stream().findFirst().orElse(null);
    }

    void remember(UUID actor, String family, UUID key, UUID resource, Long expected, UUID result) {
        jdbc.update("""
                INSERT INTO communication_command(actor_id, family, key, resource_id, expected_version, result_id)
                VALUES (?, ?, ?, ?, ?, ?)
                """, actor, family, key, resource, expected, result);
    }
}
