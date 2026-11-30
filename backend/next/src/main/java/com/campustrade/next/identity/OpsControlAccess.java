package com.campustrade.next.identity;

import jakarta.servlet.http.HttpServletRequest;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

@Component
class OpsControlAccess {
    static final String NOTICES = "notice-manage";
    static final String TAXONOMY = "taxonomy-manage";
    static final String CONTAIN = "account-contain";
    static final UUID PUBLIC_SCOPE = new UUID(0, 0);

    final JdbcTemplate db;
    final IdentityService identity;
    final boolean demo;
    private final ObjectMapper json;

    OpsControlAccess(JdbcTemplate db, IdentityService identity, IdentitySettings settings, ObjectMapper json) {
        this.db = db;
        this.identity = identity;
        this.demo = settings.demo;
        this.json = json;
    }

    record Receipt(UUID id, long version) {}
    record Command(UUID actor, UUID key, byte[] digest) {}
    private record Terms(String operation, UUID community, UUID resource, long version, Object input) {}

    UUID community(String scope, UUID id) {
        if ("public".equals(scope) && id == null) return null;
        if (!"campus".equals(scope) || id == null) throw invalid("Select a public or campus audience.");
        if (!Boolean.TRUE.equals(db.queryForObject(
                "SELECT EXISTS (SELECT FROM community WHERE id=? AND kind='campus' AND demo=?)",
                Boolean.class, id, demo))) throw absent();
        return id;
    }

    UUID lockViewer(HttpServletRequest request) {
        UUID actor = identity.requireCurrentUser(request);
        identity.lockAccounts(actor);
        identity.verifyActor(actor);
        return actor;
    }

    UUID staff(HttpServletRequest request, String capability, UUID community) {
        UUID actor = lockViewer(request);
        identity.requireStaffScope(actor, capability, community);
        return actor;
    }

    Command command(UUID actor, UUID key, String operation, UUID community, UUID resource, long version, Object input) {
        try {
            byte[] canonical = json.writeValueAsBytes(new Terms(operation, community, resource, version, input));
            return new Command(actor, key, MessageDigest.getInstance("SHA-256").digest(canonical));
        } catch (NoSuchAlgorithmException failure) {
            throw new IllegalStateException(failure);
        }
    }

    Receipt prior(Command command) {
        return db.query("SELECT * FROM ops_control_receipt WHERE actor_id=? AND command_key=?", rows -> {
            if (!rows.next()) return null;
            if (!MessageDigest.isEqual(rows.getBytes("fingerprint"), command.digest()))
                throw conflict("This command key was used with other terms.");
            return new Receipt(rows.getObject("resource_id", UUID.class), rows.getLong("result_version"));
        }, command.actor(), command.key());
    }

    Receipt finish(Command command, UUID id, long version, String capability, UUID community, String action, String reason) {
        identity.auditStaffAction(command.actor(), capability, community, id, action, reason);
        db.update("""
                INSERT INTO ops_control_receipt(actor_id,command_key,fingerprint,resource_id,result_version)
                VALUES (?,?,?,?,?)
                """, command.actor(), command.key(), command.digest(), id, version);
        return new Receipt(id, version);
    }

    static String text(String value, int max, boolean multiline) {
        String result = value == null ? "" : value.strip();
        if (result.isEmpty() || result.codePointCount(0, result.length()) > max ||
                result.codePoints().anyMatch(c -> Character.isISOControl(c) && !(multiline && (c == '\n' || c == '\r' || c == '\t'))))
            throw invalid("Enter plain text within the field limit.");
        return result;
    }

    static long version(String header) {
        if (header == null || !header.matches("\"[1-9][0-9]{0,17}\"|[1-9][0-9]{0,17}"))
            throw invalid("Supply this record's current version.");
        return Long.parseLong(header.replace("\"", ""));
    }

    static void version(long supplied, long actual) {
        if (supplied != actual) throw new ResponseStatusException(HttpStatus.PRECONDITION_FAILED,
                "This record changed. Reload it before saving.");
    }

    static ResponseStatusException absent() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "This resource is unavailable.");
    }

    static ResponseStatusException invalid(String message) {
        return new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, message);
    }

    static ResponseStatusException conflict(String message) {
        return new ResponseStatusException(HttpStatus.CONFLICT, message);
    }
}
