package com.campustrade.next.identity;

import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.server.ResponseStatusException;

@Service
public class IdentityService {
    private static final String ACTIVE_MEMBERSHIP = """
            m.status = 'active' AND m.issued_at <= statement_timestamp()
            AND m.expires_at > statement_timestamp() AND m.revoked_at IS NULL
            AND ((NOT a.demo AND NOT c.demo AND m.evidence_class = 'institutional_affiliation')
                 OR (a.demo AND c.demo AND m.evidence_class = 'demo_affiliation'))
            """;
    private final JdbcClient jdbc;
    private final BrowserSessions sessions;
    private final IdentitySettings settings;
    private final ApplicationEventPublisher events;
    private final HttpServletRequest currentRequest;

    IdentityService(JdbcClient jdbc, BrowserSessions sessions, IdentitySettings settings,
                    ApplicationEventPublisher events, HttpServletRequest currentRequest) {
        this.jdbc = jdbc;
        this.sessions = sessions;
        this.settings = settings;
        this.events = events;
        this.currentRequest = currentRequest;
    }

    public UUID viewer(HttpServletRequest request) {
        BrowserSessions.Principal principal = sessions.principal(request);
        return principal == null ? null : principal.accountId();
    }

    public UUID requireUser(HttpServletRequest request) {
        UUID accountId = viewer(request);
        if (accountId == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        return accountId;
    }

    /** Use after locking the accounts involved in a sensitive write. */
    public UUID requireCurrentUser(HttpServletRequest request) {
        BrowserSessions.Principal principal = sessions.fromCookie(request, false);
        if (principal == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        return principal.accountId();
    }

    void verifyActor(UUID account) {
        if (!account.equals(requireCurrentUser(currentRequest))) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
    }

    public boolean isMember(UUID accountId, UUID communityId) {
        if (accountId == null || communityId == null) {
            return false;
        }
        return jdbc.sql("""
                SELECT EXISTS (
                    SELECT FROM membership m JOIN account a ON a.id = m.account_id
                    JOIN community c ON c.id = m.community_id
                    WHERE a.id = :account AND c.id = :community AND a.active AND
                """ + ACTIVE_MEMBERSHIP + ")")
                .param("account", accountId).param("community", communityId).query(Boolean.class).single();
    }

    public boolean blocked(UUID first, UUID second) {
        if (first == null || second == null || first.equals(second)) {
            return false;
        }
        return jdbc.sql("""
                SELECT EXISTS (
                    SELECT FROM account_block
                    WHERE (blocker_id = :first AND blocked_id = :second)
                       OR (blocker_id = :second AND blocked_id = :first)
                )
                """).param("first", first).param("second", second).query(Boolean.class).single();
    }

    public boolean hasStaffScope(UUID accountId, String scope, UUID communityId) {
        if (accountId == null) {
            return false;
        }
        return jdbc.sql("""
                SELECT EXISTS (
                    SELECT FROM staff_grant g JOIN account a ON a.id = g.account_id
                    WHERE a.id = :account AND a.active AND a.principal_kind = 'staff'
                      AND g.capability = :scope AND g.community_id IS NOT DISTINCT FROM CAST(:community AS uuid)
                      AND g.expires_at > statement_timestamp() AND g.revoked_at IS NULL
                )
                """).param("account", accountId).param("scope", scope).param("community", communityId)
                .query(Boolean.class).single();
    }

    public void requireStaffScope(UUID accountId, String scope, UUID communityId) {
        if (!hasStaffScope(accountId, scope, communityId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }

    public void auditStaffAction(UUID accountId, String scope, UUID communityId, UUID resourceId, String action) {
        auditStaffAction(accountId, scope, communityId, resourceId, action, null);
    }

    public void auditStaffAction(UUID accountId, String scope, UUID communityId, UUID resourceId, String action, String reasonCode) {
        // Scope revocation and audited actions take the actor's account lock in the same transaction.
        lockAccounts(accountId);
        verifyActor(accountId);
        requireStaffScope(accountId, scope, communityId);
        jdbc.sql("""
                INSERT INTO identity_staff_audit (staff_id, capability, community_id, resource_id, action, reason_code)
                VALUES (:account, :scope, :community, :resource, :action, :reason)
                """).param("account", accountId).param("scope", scope).param("community", communityId)
                .param("resource", resourceId).param("action", action).param("reason", reasonCode).update();
    }

    public void lockAccounts(UUID... accountIds) {
        if (!TransactionSynchronizationManager.isActualTransactionActive()) {
            throw new IllegalStateException("Account policy locks require an active transaction");
        }
        List<UUID> ids = Arrays.stream(accountIds).distinct().toList();
        List<Boolean> active = jdbc.sql("SELECT active FROM account WHERE id IN (:ids) ORDER BY id FOR UPDATE")
                .param("ids", ids).query(Boolean.class).list();
        if (active.size() != ids.size() || active.contains(false)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }

    List<Community> communities() {
        return jdbc.sql("SELECT id, name, kind, demo FROM community WHERE demo = :demo ORDER BY name, id")
                .param("demo", settings.demo).query(Community.class).list();
    }

    List<Membership> memberships(UUID accountId, boolean activeOnly) {
        String filter = activeOnly ? " AND " + ACTIVE_MEMBERSHIP : "";
        return jdbc.sql("""
                SELECT c.id AS community_id, c.name, c.kind,
                    CASE WHEN m.status = 'active' AND m.expires_at <= statement_timestamp()
                         THEN 'expired' ELSE m.status END AS status,
                    m.evidence_class, m.expires_at
                FROM membership m JOIN community c ON c.id = m.community_id
                JOIN account a ON a.id = m.account_id
                WHERE a.id = :account AND a.active AND a.demo = c.demo
                """ + filter + " ORDER BY c.name, c.id")
                .param("account", accountId).query(Membership.class).list();
    }

    @Transactional
    public List<Membership> requestMembership(UUID actor, UUID community) {
        lockAccounts(actor);
        verifyActor(actor);
        jdbc.sql("""
                INSERT INTO membership (account_id, community_id, status)
                SELECT a.id, c.id, 'requested' FROM account a CROSS JOIN community c
                WHERE a.id = :actor AND c.id = :community AND a.active AND a.demo = c.demo
                ON CONFLICT (account_id, community_id) DO UPDATE
                   SET status = 'requested', evidence_class = NULL, evidence_source = NULL, issued_by = NULL,
                       issued_at = NULL, expires_at = NULL, revoked_at = NULL
                WHERE membership.status = 'expired'
                   OR (membership.status = 'active' AND membership.expires_at <= statement_timestamp())
                """).param("actor", actor).param("community", community).update();
        List<Membership> memberships = memberships(actor, false);
        if (memberships.stream().noneMatch(membership -> membership.communityId().equals(community))) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        return memberships;
    }

    @Transactional
    public void updateProfile(UUID actor, String alias) {
        lockAccounts(actor);
        verifyActor(actor);
        jdbc.sql("UPDATE account SET display_name = :alias WHERE id = :actor")
                .param("alias", Credentials.alias(alias)).param("actor", actor).update();
    }

    public Profile profile(UUID viewer, UUID accountId) {
        return jdbc.sql("""
                SELECT id, display_name, demo FROM account a
                WHERE a.id = :account AND a.active AND a.demo = :demo AND a.principal_kind = 'member'
                    AND NOT EXISTS (
                        SELECT FROM account_block b WHERE
                           (b.blocker_id = CAST(:viewer AS uuid) AND b.blocked_id = a.id)
                        OR (b.blocker_id = a.id AND b.blocked_id = CAST(:viewer AS uuid))
                    )
                """).param("account", accountId).param("viewer", viewer).param("demo", settings.demo)
                .query(Profile.class).optional().orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    Viewer viewerSummary(UUID accountId) {
        return jdbc.sql("""
                SELECT id, display_name, demo, principal_kind = 'staff' AS staff
                FROM account WHERE id = :account AND active
                """).param("account", accountId).query(AccountView.class).optional()
                .map(account -> new Viewer(account.id(), account.displayName(), account.demo(), account.staff(),
                        memberships(accountId, true))).orElse(null);
    }

    List<Block> blocks(UUID actor) {
        return jdbc.sql("""
                SELECT a.id AS account_id, a.display_name FROM account_block b JOIN account a ON a.id = b.blocked_id
                WHERE b.blocker_id = :actor ORDER BY b.created_at, a.id
                """).param("actor", actor).query(Block.class).list();
    }

    @Transactional
    public void setBlock(UUID actor, UUID target, boolean blocked) {
        if (actor.equals(target)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        if (blocked) {
            lockAccounts(actor, target);
            verifyActor(actor);
            int changed = jdbc.sql("""
                    INSERT INTO account_block (blocker_id, blocked_id)
                    SELECT a.id, b.id FROM account a, account b
                    WHERE a.id = :actor AND b.id = :target AND a.demo = b.demo AND b.principal_kind = 'member'
                    ON CONFLICT DO NOTHING
                    """).param("actor", actor).param("target", target).update();
            if (changed == 0 && !isBlocking(actor, target)) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND);
            }
            if (changed > 0) {
                events.publishEvent(new PolicyChanged(List.of(actor, target)));
            }
        } else {
            // A user can remove an existing block after the other account is disabled.
            List<LockedAccount> accounts = jdbc.sql("SELECT id, active FROM account WHERE id IN (:ids) ORDER BY id FOR UPDATE")
                    .param("ids", List.of(actor, target)).query(LockedAccount.class).list();
            if (accounts.stream().noneMatch(account -> account.id().equals(actor) && account.active())) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND);
            }
            verifyActor(actor);
            int changed = jdbc.sql("DELETE FROM account_block WHERE blocker_id = :actor AND blocked_id = :target")
                    .param("actor", actor).param("target", target).update();
            if (changed > 0) {
                events.publishEvent(new PolicyChanged(List.of(actor, target)));
            }
        }
    }

    private boolean isBlocking(UUID actor, UUID target) {
        return jdbc.sql("SELECT EXISTS (SELECT FROM account_block WHERE blocker_id = :actor AND blocked_id = :target)")
                .param("actor", actor).param("target", target).query(Boolean.class).single();
    }

    @Transactional
    List<MembershipReview> membershipQueue(UUID staffId, UUID communityId) {
        auditStaffAction(staffId, "membership-review", communityId, communityId, "queue-read");
        return jdbc.sql("""
                SELECT a.id AS account_id, a.display_name, m.status, m.evidence_class, m.expires_at
                FROM membership m JOIN account a ON a.id = m.account_id JOIN community c ON c.id = m.community_id
                JOIN staff_grant g ON g.community_id = c.id AND g.account_id = :staff
                JOIN account staff ON staff.id = g.account_id
                WHERE c.id = :community AND a.active AND a.demo = c.demo AND a.demo = staff.demo
                    AND (m.status = 'requested' OR (m.status = 'active' AND m.expires_at > statement_timestamp()))
                    AND staff.active AND staff.principal_kind = 'staff'
                    AND g.capability = 'membership-review' AND g.expires_at > statement_timestamp() AND g.revoked_at IS NULL
                ORDER BY m.status DESC, a.id LIMIT 100
                """).param("staff", staffId).param("community", communityId).query(MembershipReview.class).list();
    }

    @Transactional
    public void reviewMembership(UUID staffId, UUID communityId, UUID memberId, String action, Integer durationDays) {
        if (staffId.equals(memberId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        lockAccounts(staffId, memberId);
        verifyActor(staffId);
        requireStaffScope(staffId, "membership-review", communityId);
        int changed;
        if ("approve".equals(action) && durationDays != null && durationDays >= 1 && durationDays <= 365) {
            changed = jdbc.sql("""
                    UPDATE membership m SET status = 'active', issued_at = statement_timestamp(),
                        expires_at = statement_timestamp() + make_interval(days => :duration), revoked_at = NULL,
                        issued_by = :staff,
                        evidence_class = CASE WHEN a.demo THEN 'demo_affiliation' ELSE 'institutional_affiliation' END,
                        evidence_source = CASE WHEN a.demo THEN 'synthetic_fixture' ELSE 'manual_institutional_review' END
                    FROM account a, account staff, community c
                    WHERE m.account_id = a.id AND a.id = :member AND m.community_id = c.id AND c.id = :community
                        AND staff.id = :staff AND a.demo = c.demo AND a.demo = staff.demo AND m.status = 'requested'
                    """).param("staff", staffId).param("community", communityId).param("member", memberId)
                    .param("duration", durationDays).update();
        } else if ("revoke".equals(action)) {
            changed = jdbc.sql("""
                    UPDATE membership m SET status = 'revoked', revoked_at = statement_timestamp()
                    FROM account a, account staff, community c
                    WHERE m.account_id = a.id AND a.id = :member AND m.community_id = c.id AND c.id = :community
                        AND staff.id = :staff AND a.demo = c.demo AND a.demo = staff.demo
                        AND m.status IN ('requested','active')
                    """).param("staff", staffId).param("community", communityId).param("member", memberId).update();
        } else {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        if (changed != 1) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        auditStaffAction(staffId, "membership-review", communityId, memberId, action);
        if ("approve".equals(action)) sessions.revokeAll(memberId);
        events.publishEvent(new PolicyChanged(List.of(memberId)));
    }

    String scopeStamp(UUID account) {
        return jdbc.sql("""
                SELECT a.policy_revision || ':' || COALESCE(
                    (SELECT string_agg(m.community_id::text, ',' ORDER BY m.community_id)
                     FROM membership m JOIN community c ON c.id = m.community_id
                     WHERE m.account_id = a.id AND
                """ + ACTIVE_MEMBERSHIP + """
                    ), '')
                    || ':' || COALESCE((SELECT string_agg(g.capability || '/' || COALESCE(g.community_id::text, ''),
                                                     ',' ORDER BY g.capability,g.community_id)
                         FROM staff_grant g WHERE g.account_id = a.id AND g.revoked_at IS NULL
                             AND g.expires_at > statement_timestamp()), '')
                FROM account a WHERE a.id = :account AND a.active
                """).param("account", account).query(String.class).optional().orElse(null);
    }

    public record Community(UUID id, String name, String kind, boolean demo) {}
    public record Membership(UUID communityId, String name, String kind, String status, String evidenceClass,
                             OffsetDateTime expiresAt) {}
    public record Profile(UUID id, String displayName, boolean demo) {}
    public record Viewer(UUID id, String displayName, boolean demo, boolean staff, List<Membership> memberships) {}
    public record Block(UUID accountId, String displayName) {}
    public record MembershipReview(UUID accountId, String displayName, String status, String evidenceClass,
                                   OffsetDateTime expiresAt) {}
    private record AccountView(UUID id, String displayName, boolean demo, boolean staff) {}
    private record LockedAccount(UUID id, boolean active) {}
    record PolicyChanged(List<UUID> accounts) {}
}
