package com.campustrade.next.identity;

import static com.campustrade.next.identity.OpsControlAccess.*;

import jakarta.servlet.http.HttpServletRequest;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class OpsContainment {
    private static final String ELIGIBLE = """
            SELECT c.id,c.version,c.closed_at,c.subject_id,f.id AS finding,action.finding_id IS NOT NULL AS ended
            FROM trust_case c JOIN trade t ON t.id=c.trade_id
            JOIN account subject ON subject.id=c.subject_id AND subject.active AND subject.principal_kind='member'
            CROSS JOIN LATERAL (
                SELECT e.id FROM trust_casework_event e WHERE e.case_id=c.id AND e.kind='CASE_DECIDED'
                  AND NOT EXISTS (SELECT FROM trust_casework_event undo WHERE undo.target_event_id=e.id)
                ORDER BY e.revision DESC LIMIT 1
            ) f
            LEFT JOIN ops_case_session_end action ON action.finding_id=f.id
            WHERE c.state='DECIDED' AND t.snapshot->>'scope'='public'
              AND c.assigned_to=? AND c.assigned_until>clock_timestamp()
              AND trust_case_reviewer(c,c.assigned_to) AND trust_case_grant(c,c.assigned_to,'account-contain')
            """;
    private final OpsControlAccess access;
    private final BrowserSessions sessions;

    OpsContainment(OpsControlAccess access, BrowserSessions sessions) {
        this.access = access;
        this.sessions = sessions;
    }

    record Case(UUID id, long version, OffsetDateTime decidedAt, boolean sessionsEnded) {}
    record Input(Boolean confirmed, String reasonCode) {}
    private record Candidate(Case summary, UUID subject, UUID finding) {}

    List<Case> cases(UUID actor) {
        return access.db.query(ELIGIBLE + " ORDER BY ended,c.closed_at DESC,c.id LIMIT 50",
                (r, i) -> summary(r), actor);
    }

    private static Case summary(ResultSet r) throws SQLException {
        return new Case(r.getObject("id", UUID.class), r.getLong("version"), r.getObject("closed_at", OffsetDateTime.class),
                r.getBoolean("ended"));
    }

    private Candidate candidate(UUID actor, UUID id) {
        return access.db.query(ELIGIBLE + " AND c.id=?", r -> {
            if (!r.next()) throw absent();
            return new Candidate(summary(r), r.getObject("subject_id", UUID.class), r.getObject("finding", UUID.class));
        }, actor, id);
    }

    @Transactional
    public Receipt endSessions(HttpServletRequest request, UUID community, UUID id, long expected, UUID key, Input form) {
        if (community != null) throw absent();
        UUID actor = access.identity.requireCurrentUser(request);
        access.identity.requireStaffScope(actor, CONTAIN, null);
        Candidate observed = candidate(actor, id);
        // Login, grants, case rulings and containment all take account locks before resource locks.
        access.identity.lockAccounts(actor, observed.subject());
        access.identity.verifyActor(actor);
        access.db.queryForList("SELECT id FROM trust_case WHERE id=? FOR NO KEY UPDATE", UUID.class, id);
        Candidate current = candidate(actor, id);
        if (!Boolean.TRUE.equals(form.confirmed()) || form.reasonCode() == null
                || !Set.of("ACCOUNT_ACCESS_REVIEW", "CASE_SAFEGUARD").contains(form.reasonCode()))
            throw invalid("Confirm the session reset and select its purpose.");
        Command command = access.command(actor, key, "case-end-sessions", null, id, expected, form);
        Receipt replay = access.prior(command);
        if (replay != null) return replay;
        version(expected, current.summary().version());
        if (current.summary().sessionsEnded()) throw conflict("Sessions have already been ended for this finding.");
        access.db.update("INSERT INTO ops_case_session_end(finding_id,case_id) VALUES (?,?)", current.finding(), id);
        sessions.revokeAll(current.subject());
        return access.finish(command, id, expected, CONTAIN, null, "end-sessions", form.reasonCode());
    }
}
