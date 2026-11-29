package com.campustrade.next.catalog;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.stereotype.Component;

@Component
final class ListingCursor {
    private static final Base64.Encoder ENCODER = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder DECODER = Base64.getUrlDecoder();
    private final SecretKeySpec key;

    ListingCursor() {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        key = new SecretKeySpec(bytes, "HmacSHA256");
    }

    record Position(long fingerprint, long score, Instant publishedAt, UUID listingId) {}

    String encode(Position position, String context) {
        String positionText = String.join("|", Long.toString(position.fingerprint()), Long.toString(position.score()),
                position.publishedAt().toString(), position.listingId().toString());
        String body = ENCODER.encodeToString(positionText.getBytes(StandardCharsets.UTF_8));
        return body + "." + ENCODER.encodeToString(signature(body, context));
    }

    Position decode(String token, String context) {
        if (token == null || token.isBlank()) return null;
        try {
            if (token.length() > 320) throw new IllegalArgumentException();
            String[] pieces = token.split("\\.", -1);
            if (pieces.length != 2 || !MessageDigest.isEqual(signature(pieces[0], context), DECODER.decode(pieces[1]))) {
                throw new IllegalArgumentException();
            }
            String[] fields = new String(DECODER.decode(pieces[0]), StandardCharsets.UTF_8).split("\\|", -1);
            if (fields.length != 4) throw new IllegalArgumentException();
            return new Position(Long.parseLong(fields[0]), Long.parseLong(fields[1]), Instant.parse(fields[2]), UUID.fromString(fields[3]));
        } catch (IllegalArgumentException | java.time.format.DateTimeParseException ex) {
            throw CatalogHttp.invalid("Search cursor is invalid. Restart from the first page.");
        }
    }

    private byte[] signature(String value, String context) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(key);
            return mac.doFinal((value + "\u0000" + context).getBytes(StandardCharsets.UTF_8));
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
