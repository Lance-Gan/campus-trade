package com.campustrade.next.communication;

import static com.campustrade.next.communication.CommunicationHttp.invalidCursor;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.util.Base64;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
final class RoomCursor {
    private static final Base64.Encoder ENCODE = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder DECODE = Base64.getUrlDecoder();
    private static final int NONCE_BYTES = 12;
    private final SecureRandom random = new SecureRandom();
    private final SecretKeySpec key;

    RoomCursor(JdbcTemplate jdbc) {
        byte[] bytes = jdbc.queryForObject("SELECT key FROM communication_cursor_key WHERE singleton", byte[].class);
        key = new SecretKeySpec(bytes, "AES");
    }

    String seal(UUID actor, String purpose, String value) {
        byte[] nonce = new byte[NONCE_BYTES];
        random.nextBytes(nonce);
        try {
            byte[] encrypted = cipher(Cipher.ENCRYPT_MODE, actor, purpose, nonce)
                    .doFinal(value.getBytes(StandardCharsets.UTF_8));
            return ENCODE.encodeToString(ByteBuffer.allocate(NONCE_BYTES + encrypted.length)
                    .put(nonce).put(encrypted).array());
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Could not seal the room cursor", ex);
        }
    }

    String open(UUID actor, String purpose, String token) {
        if (token == null) return null;
        if (token.length() < 39 || token.length() > 500) throw invalidCursor();
        try {
            ByteBuffer data = ByteBuffer.wrap(DECODE.decode(token));
            byte[] nonce = new byte[NONCE_BYTES];
            data.get(nonce);
            byte[] encrypted = new byte[data.remaining()];
            data.get(encrypted);
            return new String(cipher(Cipher.DECRYPT_MODE, actor, purpose, nonce).doFinal(encrypted), StandardCharsets.UTF_8);
        } catch (GeneralSecurityException | IllegalArgumentException ex) {
            throw invalidCursor();
        }
    }

    private Cipher cipher(int direction, UUID actor, String purpose, byte[] nonce) throws GeneralSecurityException {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(direction, key, new GCMParameterSpec(128, nonce));
        cipher.updateAAD((actor + "/" + purpose).getBytes(StandardCharsets.UTF_8));
        return cipher;
    }

    static String fingerprint(String value) {
        return ENCODE.encodeToString(digest(value.getBytes(StandardCharsets.UTF_8)));
    }

    static byte[] digest(byte[] value) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(value);
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("SHA-256 is unavailable", ex);
        }
    }

    record Position(OffsetDateTime time, UUID id) {
        String value() {
            return time + "|" + id;
        }

        static Position from(String value) {
            if (value == null) return new Position(null, null);
            try {
                int split = value.indexOf('|');
                return new Position(OffsetDateTime.parse(value.substring(0, split)), UUID.fromString(value.substring(split + 1)));
            } catch (RuntimeException ex) {
                throw invalidCursor();
            }
        }
    }
}
