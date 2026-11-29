package com.campustrade.next.catalog;

import java.util.Arrays;
import java.util.List;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpRange;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;

public final class PrivatePhotoResponse {
    private PrivatePhotoResponse() {}

    /** Call after the service has rechecked the authorized parent and loaded its JPEG rendition. */
    public static ResponseEntity<byte[]> jpeg(byte[] bytes, String range) {
        HttpHeaders headers = new HttpHeaders();
        headers.setCacheControl(CacheControl.noStore().cachePrivate());
        headers.setContentType(MediaType.IMAGE_JPEG);
        headers.set(HttpHeaders.ACCEPT_RANGES, "bytes");
        if (range == null) return new ResponseEntity<>(bytes, headers, HttpStatus.OK);
        try {
            List<HttpRange> segments = HttpRange.parseRanges(range);
            if (segments.size() == 1) {
                int start = Math.toIntExact(segments.getFirst().getRangeStart(bytes.length));
                int end = Math.toIntExact(segments.getFirst().getRangeEnd(bytes.length));
                if (start >= 0 && start <= end && end < bytes.length) {
                    headers.set(HttpHeaders.CONTENT_RANGE, "bytes " + start + "-" + end + "/" + bytes.length);
                    return new ResponseEntity<>(Arrays.copyOfRange(bytes, start, end + 1), headers, HttpStatus.PARTIAL_CONTENT);
                }
            }
        } catch (IllegalArgumentException | ArithmeticException ignored) {
            // Return a range error only for a photo the caller is allowed to read.
        }
        headers.set(HttpHeaders.CONTENT_RANGE, "bytes */" + bytes.length);
        return new ResponseEntity<>(null, headers, HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE);
    }
}
