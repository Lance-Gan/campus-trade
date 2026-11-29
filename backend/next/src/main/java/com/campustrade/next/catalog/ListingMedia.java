package com.campustrade.next.catalog;

import static com.campustrade.next.catalog.CatalogHttp.*;

import com.campustrade.next.identity.IdentityService;
import java.io.IOException;
import java.security.MessageDigest;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Semaphore;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@Service
class ListingMedia {
    private static final int MAXIMUM_PHOTOS = 8;
    private static final int ACCOUNT_RATE = 30;
    private static final long ACCOUNT_QUOTA = 256L * 1024 * 1024;
    private static final int RESERVED_RENDITIONS = 2 * PhotoRenditions.MAXIMUM_RENDITION_BYTES;

    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate sql;
    private final TransactionTemplate transactions;
    private final ListingStudio studio;
    private final CatalogStore catalog;
    private final PrivateMediaStorage storage;
    private final CatalogActor accounts;
    private final IdentityService identity;
    private final Semaphore uploads = new Semaphore(4, true);

    ListingMedia(JdbcTemplate jdbc, NamedParameterJdbcTemplate sql, TransactionTemplate transactions, ListingStudio studio,
                 CatalogStore catalog, PrivateMediaStorage storage, CatalogActor accounts, IdentityService identity) {
        this.jdbc = jdbc;
        this.sql = sql;
        this.transactions = transactions;
        this.studio = studio;
        this.catalog = catalog;
        this.storage = storage;
        this.accounts = accounts;
        this.identity = identity;
    }

    CatalogData.Listing upload(UUID actor, UUID listingId, long expected, UUID key, MultipartFile file) {
        if (!uploads.tryAcquire()) throw limited("Photo processing is busy. Try again shortly.");
        try {
            byte[] source = read(file);
            Ticket ticket = transactions.execute(status -> begin(actor, listingId, expected, key, source));
            if (ticket.state().equals("ready")) return catalog.find(listingId, actor, "studio", false);
            CatalogData.Listing listing;
            try {
                storage.put(ticket.originalKey(), source, "application/octet-stream");
                PhotoRenditions.Result result = PhotoRenditions.render(source);
                storage.put(ticket.displayKey(), result.display(), "image/jpeg");
                storage.put(ticket.thumbnailKey(), result.thumbnail(), "image/jpeg");
                listing = transactions.execute(status -> finish(actor, listingId, expected, ticket, result));
            } catch (RuntimeException ex) {
                jdbc.update("UPDATE listing_media SET state = 'discarded' WHERE id = ? AND state = 'uploading'", ticket.id());
                throw ex;
            }
            clearOriginal(ticket.id(), ticket.originalKey());
            return listing;
        } finally {
            uploads.release();
        }
    }

    byte[] media(UUID mediaId, UUID viewer, String context, boolean thumbnail, boolean demo) {
        MediaAccess access = authorized(mediaId, viewer, context, thumbnail, demo);
        byte[] bytes = storage.get(access.objectKey(), access.bytes());
        if (context.equals("review")) {
            transactions.executeWithoutResult(status -> {
                accounts.lock(viewer);
                MediaAccess current = authorized(mediaId, viewer, context, thumbnail, demo);
                identity.auditStaffAction(viewer, "listing-review", current.reviewScope(), current.listingId(), "photo-read");
            });
        } else {
            if (viewer != null) accounts.requireCurrent(viewer);
            authorized(mediaId, viewer, context, thumbnail, demo);
        }
        return bytes;
    }

    @Scheduled(fixedDelay = 60_000, initialDelay = 60_000)
    void reconcile() {
        jdbc.update("""
                UPDATE listing_media SET state = 'discarded' WHERE state = 'uploading'
                    AND created_at < statement_timestamp() - interval '10 minutes'
                """);
        List<Cleanup> due = jdbc.query("""
                SELECT id, state, original_key, display_key, thumbnail_key FROM listing_media WHERE cleared_at IS NULL
                    AND (state = 'discarded' OR (state = 'ready' AND NOT original_cleared))
                ORDER BY created_at LIMIT 40
                """, (row, number) -> new Cleanup(row.getObject(1, UUID.class), row.getString(2), row.getString(3), row.getString(4), row.getString(5)));
        for (Cleanup candidate : due) {
            if (candidate.state().equals("ready")) {
                clearOriginal(candidate.id(), candidate.original());
                continue;
            }
            try {
                storage.remove(candidate.original());
                storage.remove(candidate.display());
                storage.remove(candidate.thumbnail());
                jdbc.update("UPDATE listing_media SET original_cleared = true, cleared_at = statement_timestamp() WHERE id = ? AND state = 'discarded'",
                        candidate.id());
            } catch (ResponseStatusException ignored) {
                // Keep the durable cleanup intent until every delete succeeds.
            }
        }
        jdbc.update("DELETE FROM listing_media WHERE cleared_at < statement_timestamp() - interval '30 days'");
    }

    private Ticket begin(UUID actor, UUID listingId, long expected, UUID key, byte[] source) {
        CatalogData.Listing listing = studio.lockOwner(actor, listingId);
        byte[] hash = ListingStudio.sha256(source);
        List<Ticket> existing = jdbc.query("""
                SELECT id, listing_id, expected_revision, input_hash, state, original_key, display_key, thumbnail_key
                FROM listing_media WHERE owner_id = ? AND command_key = ?
                """, (row, number) -> {
            if (!listingId.equals(row.getObject("listing_id", UUID.class)) || expected != row.getLong("expected_revision")
                    || !MessageDigest.isEqual(hash, row.getBytes("input_hash"))) throw conflict("This key was used for another upload.");
            return new Ticket(row.getObject("id", UUID.class), row.getString("state"), row.getString("original_key"),
                    row.getString("display_key"), row.getString("thumbnail_key"));
        }, actor, key);
        if (!existing.isEmpty()) {
            Ticket ticket = existing.getFirst();
            if (ticket.state().equals("ready")) return ticket;
            if (ticket.state().equals("uploading")) throw conflict("This upload is still processing. Reload the listing before retrying.");
            throw conflict("This upload attempt ended. Start a new attempt with a new key.");
        }
        checkRevision(expected, listing.revision());
        ListingStudio.checkEditable(listing);
        if (listing.photos().size() >= MAXIMUM_PHOTOS) throw invalid("A listing can have up to eight photos.");
        Usage usage = jdbc.queryForObject("""
                SELECT count(*) FILTER (WHERE created_at > statement_timestamp() - interval '10 minutes') AS recent,
                    COALESCE(sum(CASE WHEN cleared_at IS NOT NULL THEN 0
                        WHEN state = 'ready' THEN display_bytes + thumbnail_bytes + CASE WHEN original_cleared THEN 0 ELSE original_bytes END
                        ELSE original_bytes + ? END), 0) AS bytes FROM listing_media WHERE owner_id = ?
                """, (row, number) -> new Usage(row.getLong(1), row.getLong(2)), RESERVED_RENDITIONS, actor);
        if (usage.recent() >= ACCOUNT_RATE) throw limited("Too many photo uploads. Try again in a few minutes.");
        if (usage.bytes() + source.length + RESERVED_RENDITIONS > ACCOUNT_QUOTA) throw limited("Photo storage quota reached. Remove unused photos and try again.");
        UUID id = UUID.randomUUID();
        String path = "listing/" + id + "/";
        Ticket ticket = new Ticket(id, "uploading", path + "quarantine", path + "display.jpg", path + "thumbnail.jpg");
        jdbc.update("""
                INSERT INTO listing_media(id, listing_id, owner_id, command_key, expected_revision, input_hash, original_bytes,
                    original_key, display_key, thumbnail_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, id, listingId, actor, key, expected, hash, source.length, ticket.originalKey(), ticket.displayKey(), ticket.thumbnailKey());
        return ticket;
    }

    private CatalogData.Listing finish(UUID actor, UUID id, long expected, Ticket ticket, PhotoRenditions.Result result) {
        CatalogData.Listing listing = studio.lockOwner(actor, id);
        checkRevision(expected, listing.revision());
        ListingStudio.checkEditable(listing);
        if (listing.photos().size() >= MAXIMUM_PHOTOS) throw invalid("A listing can have up to eight photos.");
        int changed = jdbc.update("""
                UPDATE listing_media SET state = 'ready', display_bytes = ?, thumbnail_bytes = ?, width = ?, height = ?, response_revision = ?
                WHERE id = ? AND listing_id = ? AND owner_id = ? AND purpose = 'listing-photo' AND state = 'uploading'
                """, result.display().length, result.thumbnail().length, result.width(), result.height(), expected + 1, ticket.id(), id, actor);
        if (changed != 1) throw conflict("This upload attempt has expired.");
        jdbc.update("INSERT INTO listing_photo(listing_id, media_id, position) VALUES (?, ?, ?)", id, ticket.id(), listing.photos().size());
        studio.contentChanged(id);
        return catalog.find(id, actor, "studio", false);
    }

    private MediaAccess authorized(UUID id, UUID viewer, String context, boolean thumbnail, boolean demo) {
        String access = switch (context) {
            case "public" -> CatalogStore.PUBLIC_ACCESS;
            case "studio" -> CatalogStore.OWNER_ACCESS;
            case "review" -> CatalogStore.REVIEW_ACCESS;
            default -> throw missing();
        };
        List<MediaAccess> result = sql.query("""
                SELECT CASE WHEN :thumbnail THEN m.thumbnail_key ELSE m.display_key END AS object_key,
                    CASE WHEN :thumbnail THEN m.thumbnail_bytes ELSE m.display_bytes END AS bytes, l.id,
                    CASE WHEN l.scope = 'campus' THEN l.community_id END AS review_scope
                FROM listing_media m JOIN listing_photo p ON p.media_id = m.id AND p.listing_id = m.listing_id
                JOIN listing l ON l.id = m.listing_id AND l.owner_id = m.owner_id JOIN account a ON a.id = l.owner_id
                WHERE m.id = :id AND m.purpose = 'listing-photo' AND m.state = 'ready' AND
                """ + access, new MapSqlParameterSource("id", id).addValue("viewer", viewer).addValue("demo", demo)
                .addValue("thumbnail", thumbnail), (row, number) -> new MediaAccess(row.getString("object_key"), row.getInt("bytes"),
                row.getObject("id", UUID.class), row.getObject("review_scope", UUID.class)));
        if (result.isEmpty()) throw missing();
        return result.getFirst();
    }

    private void clearOriginal(UUID id, String key) {
        try {
            storage.remove(key);
            jdbc.update("UPDATE listing_media SET original_cleared = true WHERE id = ? AND state = 'ready'", id);
        } catch (ResponseStatusException ignored) {
            // The reconciliation task retries the private quarantine deletion.
        }
    }

    private static byte[] read(MultipartFile file) {
        if (file.isEmpty() || file.getSize() > PhotoRenditions.MAXIMUM_SOURCE_BYTES) throw invalid("Choose a photo up to 8 MiB.");
        try (var stream = file.getInputStream()) {
            byte[] source = stream.readNBytes(PhotoRenditions.MAXIMUM_SOURCE_BYTES + 1);
            if (source.length == 0 || source.length > PhotoRenditions.MAXIMUM_SOURCE_BYTES) throw invalid("Choose a photo up to 8 MiB.");
            return source;
        } catch (IOException ex) {
            throw invalid("The photo upload could not be read.");
        }
    }

    private static ResponseStatusException limited(String reason) {
        return new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, reason);
    }

    private record Usage(long recent, long bytes) {}
    private record Ticket(UUID id, String state, String originalKey, String displayKey, String thumbnailKey) {}
    private record Cleanup(UUID id, String state, String original, String display, String thumbnail) {}
    private record MediaAccess(String objectKey, int bytes, UUID listingId, UUID reviewScope) {}
}
