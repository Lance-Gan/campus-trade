package com.campustrade.next.identity;

import static com.campustrade.next.identity.OpsControlAccess.*;

import jakarta.servlet.http.HttpServletRequest;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class OpsNotices {
    private static final String CURRENT = """
            FROM ops_notice n JOIN ops_notice_revision r ON r.notice_id=n.id AND r.version=n.version
            WHERE n.demo=? AND n.community_id IS NOT DISTINCT FROM ?::uuid
            """;
    private final OpsControlAccess access;

    OpsNotices(OpsControlAccess access) { this.access = access; }

    record Input(String title, String body, String state) {}
    record Notice(UUID id, long version, String title, String body, String state, OffsetDateTime changedAt) {}
    record Published(UUID id, String title, String body, OffsetDateTime publishedAt) {}

    @Transactional
    public List<Published> discover(HttpServletRequest request, UUID community) {
        UUID viewer = null;
        if (community != null) {
            if (access.identity.viewer(request) == null) throw absent();
            viewer = access.lockViewer(request);
            if (!access.identity.isMember(viewer, community)) throw absent();
        }
        return access.db.query("SELECT n.id,r.title,r.body,r.changed_at " + CURRENT + """
                AND r.state='PUBLISHED' AND (n.community_id IS NULL OR catalog_active_member(?,n.community_id))
                ORDER BY r.changed_at DESC,n.id LIMIT 5
                """, (r, i) -> new Published(r.getObject(1, UUID.class), r.getString(2), r.getString(3),
                r.getObject(4, OffsetDateTime.class)), access.demo, community, viewer);
    }

    List<Notice> manage(UUID actor, UUID community, int page) {
        return access.db.query("SELECT n.id,n.version,r.title,r.body,r.state,r.changed_at " + CURRENT + """
                AND EXISTS (SELECT FROM staff_grant g WHERE g.account_id=? AND g.capability='notice-manage'
                  AND g.community_id IS NOT DISTINCT FROM n.community_id AND g.revoked_at IS NULL AND g.expires_at>statement_timestamp())
                ORDER BY r.changed_at DESC,n.id LIMIT 21 OFFSET ?
                """, (r, i) -> new Notice(r.getObject(1, UUID.class),
                r.getLong(2), r.getString(3), r.getString(4), r.getString(5), r.getObject(6, OffsetDateTime.class)),
                access.demo, community, actor, 20L * page);
    }

    @Transactional
    public Receipt save(HttpServletRequest request, UUID community, UUID id, long expected, UUID key, Input input) {
        UUID actor = access.staff(request, NOTICES, community);
        if (input.state() == null || !Set.of("DRAFT", "PUBLISHED", "WITHDRAWN").contains(input.state()))
            throw invalid("Select a valid notice status.");
        Input form = new Input(text(input.title(), 96, false), text(input.body(), 600, true), input.state());
        Command command = access.command(actor, key, "notice", community, id, expected, form);
        Notice before = null;
        if (id != null) {
            // Re-read the head and its revision together after a competing writer releases the lock.
            if (access.db.queryForList("""
                    SELECT id FROM ops_notice WHERE demo=? AND community_id IS NOT DISTINCT FROM ?::uuid AND id=? FOR UPDATE
                    """, UUID.class, access.demo, community, id).isEmpty()) throw absent();
            before = access.db.query("SELECT n.id,n.version,r.title,r.body,r.state,r.changed_at " + CURRENT +
                    " AND n.id=?", r -> {
                if (!r.next()) throw absent();
                return new Notice(id, r.getLong(2), r.getString(3), r.getString(4), r.getString(5),
                        r.getObject(6, OffsetDateTime.class));
            }, access.demo, community, id);
        }
        Receipt replay = access.prior(command);
        if (replay != null) return replay;
        version(expected, before == null ? 0 : before.version());
        if ("WITHDRAWN".equals(form.state()) && (before == null || !"PUBLISHED".equals(before.state())))
            throw conflict("Only a published notice can be withdrawn.");
        if (before != null && "PUBLISHED".equals(before.state()) && "DRAFT".equals(form.state()))
            throw conflict("Withdraw this publication before returning it to draft.");
        if (before != null && before.state().equals(form.state()) && before.title().equals(form.title())
                && before.body().equals(form.body())) throw conflict("The notice already has these details.");

        long next = expected + 1;
        UUID notice = id;
        if (before == null) {
            notice = access.db.queryForObject("INSERT INTO ops_notice(community_id,demo) VALUES (?,?) RETURNING id",
                    UUID.class, community, access.demo);
        } else {
            access.db.update("UPDATE ops_notice SET version=? WHERE id=?", next, notice);
        }
        access.db.update("""
                INSERT INTO ops_notice_revision(notice_id,version,state,title,body) VALUES (?,?,?,?,?)
                """, notice, next, form.state(), form.title(), form.body());
        String action = switch (form.state()) {
            case "PUBLISHED" -> "notice-publish";
            case "WITHDRAWN" -> "notice-withdraw";
            default -> "notice-draft";
        };
        return access.finish(command, notice, next, NOTICES, community, action, "NOTICE_EDITORIAL");
    }
}
