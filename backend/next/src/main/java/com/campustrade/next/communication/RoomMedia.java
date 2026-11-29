package com.campustrade.next.communication;

import static com.campustrade.next.communication.CommunicationHttp.*;

import com.campustrade.next.catalog.RoomPhotoObjects;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.security.MessageDigest;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Semaphore;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@Service
class RoomMedia {
    private static final int UPLOADS_PER_WINDOW = 15;
    private static final long QUOTA = 128L * 1024 * 1024;
    private static final int RESERVED_BYTES = 2 * RoomPhotoObjects.MAX_RENDITION_BYTES;

    private final JdbcTemplate jdbc;
    private final TransactionTemplate transactions;
    private final RoomAccess access;
    private final RoomPhotoObjects objects;
    private final Semaphore uploads = new Semaphore(4, true);

    RoomMedia(JdbcTemplate jdbc, TransactionTemplate transactions, RoomAccess access, RoomPhotoObjects objects) {
        this.jdbc = jdbc;
        this.transactions = transactions;
        this.access = access;
        this.objects = objects;
    }

    Upload upload(UUID room, UUID key, MultipartFile file, HttpServletRequest request) {
        UUID actor = access.actor(request);
        if (!uploads.tryAcquire()) throw limited("Photo processing is busy. Try again shortly.");
        try {
            byte[] source = source(file);
            Ticket ticket = transactions.execute(status -> begin(room, actor, key, source, request));
            if (!ticket.state().equals("uploading")) return new Upload(ticket.id());
            try {
                RoomPhotoObjects.Renditions image = objects.render(source);
                transactions.executeWithoutResult(status -> stage(request, actor, room, ticket.id(), image));
                transactions.executeWithoutResult(status -> {
                    access.lockRoom(request, actor, room).requireSend();
                    int finalized = jdbc.update("""
                            UPDATE room_media a SET state = 'ready', expires_at = a.created_at + interval '24 hours'
                            FROM deal_room r WHERE r.id = a.room_id AND a.id = ? AND a.room_id = ? AND a.owner_id = ?
                              AND a.state = 'uploading' AND a.display_bytes IS NOT NULL AND a.expires_at > statement_timestamp()
                              AND communication_room_media_current(a, r)
                            """, ticket.id(), room, actor);
                    if (finalized != 1) throw staleUpload();
                });
            } catch (RuntimeException ex) {
                try {
                    jdbc.update("UPDATE room_media SET state = 'discarded' WHERE id = ? AND state = 'uploading'", ticket.id());
                } catch (RuntimeException cleanupDeferred) {
                    ex.addSuppressed(cleanupDeferred);
                }
                throw ex;
            }
            return new Upload(ticket.id());
        } finally {
            uploads.release();
        }
    }

    byte[] read(UUID room, UUID media, boolean thumbnail, HttpServletRequest request) {
        UUID actor = access.actor(request);
        int bytes = transactions.execute(status -> authorized(request, actor, room, media, thumbnail));
        byte[] image;
        try {
            image = objects.read(room, media, thumbnail, bytes);
        } catch (ResponseStatusException ex) {
            transactions.execute(status -> authorized(request, actor, room, media, thumbnail));
            throw ex;
        }
        transactions.execute(status -> authorized(request, actor, room, media, thumbnail));
        return image;
    }

    @Scheduled(fixedDelay = 60_000, initialDelay = 60_000)
    void clean() {
        jdbc.update("""
                WITH expired AS (
                    SELECT id FROM room_media WHERE state IN ('uploading','ready')
                      AND expires_at <= statement_timestamp()
                    ORDER BY expires_at, id LIMIT 40 FOR UPDATE SKIP LOCKED
                )
                UPDATE room_media SET state = 'discarded' WHERE id IN (SELECT id FROM expired)
                """);
        List<ObjectId> pending = jdbc.query("""
                SELECT id, room_id FROM room_media WHERE state = 'discarded' AND cleared_at IS NULL
                ORDER BY expires_at, id LIMIT 40
                """, (row, index) -> new ObjectId(row.getObject("room_id", UUID.class), row.getObject("id", UUID.class)));
        for (ObjectId object : pending) {
            try {
                objects.remove(object.room(), object.media());
                jdbc.update("UPDATE room_media SET cleared_at = statement_timestamp() WHERE id = ? AND state = 'discarded'",
                        object.media());
            } catch (ResponseStatusException ignored) {
                // Retry both idempotent object deletions on the next cleanup pass.
            }
        }
        jdbc.update("""
                DELETE FROM room_media WHERE id IN (
                    SELECT id FROM room_media WHERE state = 'discarded'
                      AND cleared_at < statement_timestamp() - interval '30 days'
                    ORDER BY cleared_at LIMIT 200)
                """);
    }

    private Ticket begin(UUID room, UUID actor, UUID key, byte[] source, HttpServletRequest request) {
        access.lockRoom(request, actor, room).requireSend();
        byte[] hash = RoomCursor.digest(source);
        List<Ticket> existing = jdbc.query("""
                SELECT a.id, a.room_id, a.input_hash, a.state, a.expires_at > statement_timestamp() AS usable,
                    communication_room_media_current(a, r) AS current_audience
                FROM room_media a JOIN deal_room r ON r.id = a.room_id
                WHERE a.owner_id = ? AND a.command_key = ?
                """, (row, index) -> {
            if (!room.equals(row.getObject("room_id", UUID.class)) || !MessageDigest.isEqual(hash, row.getBytes("input_hash"))) {
                throw conflict("This key was used for another upload.");
            }
            if (!row.getBoolean("current_audience")) throw staleUpload();
            String state = row.getString("state");
            if (state.equals("attached") || (state.equals("ready") && row.getBoolean("usable"))) {
                return new Ticket(row.getObject("id", UUID.class), state);
            }
            if (state.equals("uploading") && row.getBoolean("usable")) throw conflict("This upload is still processing.");
            throw conflict("This upload ended. Start a new upload with a new key.");
        }, actor, key);
        if (!existing.isEmpty()) return existing.getFirst();

        Usage usage = jdbc.queryForObject("""
                SELECT count(*) FILTER (WHERE created_at > statement_timestamp() - interval '10 minutes'),
                    coalesce(sum(CASE WHEN cleared_at IS NOT NULL THEN 0
                        ELSE coalesce(display_bytes + thumbnail_bytes, ?) END), 0)
                FROM room_media WHERE owner_id = ?
                """, (row, index) -> new Usage(row.getLong(1), row.getLong(2)), RESERVED_BYTES, actor);
        if (usage.recent() >= UPLOADS_PER_WINDOW) throw limited("Too many photo uploads. Try again in a few minutes.");
        if (usage.bytes() + RESERVED_BYTES > QUOTA) throw limited("Your room photo quota is full.");

        UUID id = jdbc.queryForObject("""
                INSERT INTO room_media(room_id, owner_id, command_key, input_hash, source_bytes)
                VALUES (?, ?, ?, ?, ?) RETURNING id
                """, UUID.class, room, actor, key, hash, source.length);
        return new Ticket(id, "uploading");
    }

    private void stage(HttpServletRequest request, UUID actor, UUID room, UUID media, RoomPhotoObjects.Renditions image) {
        // The asset stays private while bytes are written. Finalization rechecks under the room and account locks.
        access.verify(request, actor);
        List<UUID> active = jdbc.queryForList("""
                SELECT a.id FROM room_media a JOIN deal_room r ON r.id = a.room_id
                WHERE a.id = ? AND a.room_id = ? AND a.owner_id = ? AND a.state = 'uploading'
                  AND a.expires_at > statement_timestamp() AND communication_room_readable(r, a.owner_id)
                  AND communication_can_send(r) AND communication_room_media_current(a, r)
                FOR UPDATE OF a
                """, UUID.class, media, room, actor);
        if (active.isEmpty()) throw staleUpload();
        objects.put(room, media, image);
        jdbc.update("UPDATE room_media SET display_bytes = ?, thumbnail_bytes = ? WHERE id = ?",
                image.display().length, image.thumbnail().length, media);
    }

    private int authorized(HttpServletRequest request, UUID actor, UUID room, UUID media, boolean thumbnail) {
        access.guardViewer(request, actor);
        List<Integer> authorized = jdbc.queryForList("""
                SELECT CASE WHEN ? THEN a.thumbnail_bytes ELSE a.display_bytes END
                FROM room_media a JOIN room_message m ON m.attachment_id = a.id AND m.room_id = a.room_id
                JOIN deal_room r ON r.id = a.room_id
                JOIN room_member_state own ON own.room_id = r.id AND own.account_id = ?
                WHERE a.id = ? AND r.id = ? AND a.state = 'attached'
                  AND communication_room_readable(r, own.account_id)
                  AND communication_message_visible(m, r, own.account_id, own.hidden_through_sequence)
                  AND communication_room_media_current(a, r)
                  AND a.audience_community_id IS NOT DISTINCT FROM m.community_id
                  AND (m.sender_id = own.account_id OR NOT communication_room_blocked(r))
                """, Integer.class, thumbnail, actor, media, room);
        if (authorized.isEmpty()) throw missing();
        return authorized.getFirst();
    }

    private static byte[] source(MultipartFile file) {
        if (file.isEmpty() || file.getSize() > RoomPhotoObjects.MAX_SOURCE_BYTES) throw invalid("Choose a photo up to 8 MiB.");
        try (var stream = file.getInputStream()) {
            byte[] source = stream.readNBytes(RoomPhotoObjects.MAX_SOURCE_BYTES + 1);
            if (source.length < 1 || source.length > RoomPhotoObjects.MAX_SOURCE_BYTES) throw invalid("Choose a photo up to 8 MiB.");
            return source;
        } catch (IOException ex) {
            throw invalid("The photo could not be read.");
        }
    }

    private static ResponseStatusException staleUpload() {
        return conflict("This upload is no longer available for the room. Start a new upload.");
    }

    record Upload(UUID id) {}
    private record Ticket(UUID id, String state) {}
    private record Usage(long recent, long bytes) {}
    private record ObjectId(UUID room, UUID media) {}
}
