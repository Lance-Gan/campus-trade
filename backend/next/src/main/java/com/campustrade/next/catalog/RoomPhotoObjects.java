package com.campustrade.next.catalog;

import java.util.UUID;
import org.springframework.stereotype.Component;

/** Private rendition storage. The room service authorizes the participant and parent for each operation. */
@Component
public final class RoomPhotoObjects {
    public static final int MAX_SOURCE_BYTES = PhotoRenditions.MAXIMUM_SOURCE_BYTES;
    public static final int MAX_RENDITION_BYTES = PhotoRenditions.MAXIMUM_RENDITION_BYTES;

    public record Renditions(byte[] display, byte[] thumbnail, int width, int height) {}

    private final PrivateMediaStorage storage;

    RoomPhotoObjects(PrivateMediaStorage storage) {
        this.storage = storage;
    }

    public Renditions render(byte[] source) {
        var image = PhotoRenditions.render(source);
        return new Renditions(image.display(), image.thumbnail(), image.width(), image.height());
    }

    public void put(UUID roomId, UUID mediaId, Renditions image) {
        storage.put(key(roomId, mediaId, false), image.display(), "image/jpeg");
        storage.put(key(roomId, mediaId, true), image.thumbnail(), "image/jpeg");
    }

    public byte[] read(UUID roomId, UUID mediaId, boolean thumbnail, int expectedBytes) {
        if (expectedBytes <= 0 || expectedBytes > MAX_RENDITION_BYTES) {
            throw new IllegalArgumentException("Invalid stored room photo size");
        }
        return storage.get(key(roomId, mediaId, thumbnail), expectedBytes);
    }

    public void remove(UUID roomId, UUID mediaId) {
        storage.remove(key(roomId, mediaId, false));
        storage.remove(key(roomId, mediaId, true));
    }

    private static String key(UUID roomId, UUID mediaId, boolean thumbnail) {
        return "rooms/" + roomId + "/" + mediaId + (thumbnail ? "/thumbnail.jpg" : "/display.jpg");
    }
}
