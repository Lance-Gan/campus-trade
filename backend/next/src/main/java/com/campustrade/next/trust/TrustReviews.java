package com.campustrade.next.trust;

import static com.campustrade.next.trust.TrustCasesAccess.*;

import jakarta.servlet.http.HttpServletRequest;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

@Service
class TrustReviews {
    record Submission(String experience, String description, String note, Boolean publicNote) {
        Submission normalized() {
            return new Submission(choice(experience, Set.of("SMOOTH","MIXED","DIFFICULT"), "experience"),
                    choice(description, Set.of("AS_DISCLOSED","DISCREPANCY","NOT_ASSESSED"), "description assessment"),
                    text(note, 0, 500, "your review"), Boolean.TRUE.equals(publicNote));
        }
    }
    record Feedback(UUID id, long version, String experience, String description, String note,
                    boolean publicNote, OffsetDateTime releasedAt) {}
    record Window(String state, String authorRole, long version, OffsetDateTime deadline, boolean canWrite,
                  boolean canAddNote, boolean canPublishNote, Feedback mine, Feedback received) {}
    record PublicReview(String month, String experience, String description, String note) {}
    private static final String PUBLIC_NOTE_SCOPE = """
            t.snapshot->>'scope'='public' AND l.scope='public'
            AND catalog_area_compatible(l.pickup_zone_id,l.scope,l.community_id,l.demo)
            AND CASE WHEN t.snapshot->>'pickupZoneId' IS NULL OR pg_input_is_valid(t.snapshot->>'pickupZoneId','uuid')
                THEN catalog_area_compatible((t.snapshot->>'pickupZoneId')::uuid,'public',NULL,l.demo)
                ELSE false END
            """;
    private static final String VISIBLE_NOTE = """
            NOT coalesce((SELECT d.hidden FROM trust_review_redaction d WHERE d.review_id=r.id
                ORDER BY d.recorded_at DESC,d.ruling_id DESC LIMIT 1),false)
            """;
    // Each caller has already proved the reader is a participant of the immutable trade.
    static final String PARTICIPANT_NOTE = VISIBLE_NOTE + """
            AND (r.author_id=?::uuid OR NOT EXISTS (SELECT FROM account_block b
                WHERE (b.blocker_id,b.blocked_id) IN ((r.author_id,r.subject_id),(r.subject_id,r.author_id))))
            """;
    private final TrustCasesAccess access;
    private final TrustRisk risk;
    private final TransactionTemplate transactions;
    private final JdbcTemplate db;

    TrustReviews(TrustCasesAccess access, TrustRisk risk, TransactionTemplate transactions) {
        this.access = access;
        this.risk = risk;
        this.transactions = transactions;
        this.db = access.db;
    }

    @Transactional
    public Window window(HttpServletRequest request, UUID trade) {
        UUID actor = access.actor(request);
        Parties p = access.guardTrade(trade, actor, request, true);
        OffsetDateTime deadline = deadline(trade);
        OffsetDateTime now = access.now();
        if (deadline != null && !now.isBefore(deadline)) publish(p, now, UUID.randomUUID(), true);
        boolean notes = !access.identity.blocked(p.buyer(),p.seller());
        boolean publicScope = publicScope(trade);
        Feedback mine = feedback(trade, actor, actor);
        Feedback received = feedback(trade, p.counterpart(actor), actor);
        boolean open = deadline != null && now.isBefore(deadline) && (mine==null || mine.releasedAt()==null);
        String state = deadline==null ? "INELIGIBLE" : mine!=null && mine.releasedAt()!=null || received!=null
                ? "RELEASED" : !open ? "CLOSED" : mine==null ? "OPEN" : "SEALED";
        return new Window(state,p.role(actor),mine==null ? 0 : mine.version(),deadline,open,notes,
                notes && publicScope,mine,received);
    }

    @Transactional(noRollbackFor = WindowEnded.class)
    public Ack submit(HttpServletRequest request, UUID trade, String key, long expected, Submission supplied) {
        UUID actor = access.actor(request);
        Parties p = access.guardTrade(trade, actor, request, true);
        Submission form = supplied.normalized();
        Command command = access.command(actor, "submit-review", key, trade, expected, form);
        Ack prior = access.prior(command);
        if (prior!=null) return prior;
        OffsetDateTime deadline = deadline(trade);
        if (deadline==null) throw conflict("A review opens after a native handoff and buyer receipt.");
        if (form.note()!=null && access.identity.blocked(p.buyer(),p.seller())) throw forbidden("Only structured feedback is available on a blocked trade.");
        if (form.publicNote() && (form.note()==null || !publicScope(trade))) throw invalid("Public text is available only for public trades.");
        if (actor.equals(p.seller()) && !"NOT_ASSESSED".equals(form.description())) throw invalid("Only the buyer can assess the item description.");
        OffsetDateTime now = access.now(); // Standalone wall clock after the policy and trade locks.
        if (!now.isBefore(deadline)) {
            publish(p,now,command.cause(),true);
            throw new WindowEnded();
        }
        Feedback previous = feedback(trade,actor,actor);
        if (previous!=null && previous.releasedAt()!=null) throw conflict("Released feedback is final. You can request moderation.");
        requireVersion(expected,previous==null ? 0 : previous.version());
        UUID id;
        if (previous==null) {
            id = db.queryForObject("""
                    INSERT INTO trust_review(trade_id,author_id,subject_id,role) VALUES (?,?,?,?) RETURNING id
                    """,UUID.class,trade,actor,p.counterpart(actor),p.role(p.counterpart(actor)));
        } else {
            id = previous.id();
            db.update("UPDATE trust_review SET revision=revision+1 WHERE id=?",id);
        }
        db.update("""
                INSERT INTO trust_review_version(review_id,revision,experience,description,note,public_note,submitted_at)
                VALUES (?,?,?,?,?,?,?)
                """, id, expected+1, form.experience(), form.description(), form.note(), form.publicNote(), now);
        boolean released = publish(p,now,command.cause(),false);
        return access.finish(command,id,expected+1,released ? "RELEASED" : "SEALED");
    }

    private OffsetDateTime deadline(UUID trade) {
        return db.query("SELECT deadline FROM trust_review_window WHERE trade_id=?",
                r -> r.next() ? r.getObject(1,OffsetDateTime.class) : null,trade);
    }

    private boolean publicScope(UUID trade) {
        return Boolean.TRUE.equals(db.queryForObject("SELECT " + PUBLIC_NOTE_SCOPE +
                " FROM trade t JOIN listing l ON l.id=t.listing_id WHERE t.id=?",Boolean.class,trade));
    }

    private Feedback feedback(UUID trade, UUID author, UUID reader) {
        return db.query("SELECT r.id,r.revision,v.experience,v.description,CASE WHEN " + PARTICIPANT_NOTE + """
                THEN v.note END AS note,v.public_note,r.released_at FROM trust_review r
                JOIN trust_review_version v ON (v.review_id,v.revision)=(r.id,r.revision)
                WHERE r.trade_id=? AND r.author_id=? AND (? OR r.released_at IS NOT NULL)
                """, r -> r.next() ? new Feedback(r.getObject(1,UUID.class), r.getLong(2),r.getString(3),
                        r.getString(4),r.getString(5),r.getBoolean(6),r.getObject(7,OffsetDateTime.class)) : null,
                reader,trade,author,author.equals(reader));
    }

    private boolean publish(Parties p, OffsetDateTime now, UUID cause, boolean expired) {
        int emitted = db.update("""
                WITH released AS (
                    UPDATE trust_review SET released_at=?
                    WHERE trade_id=? AND released_at IS NULL
                      AND (? OR 2=(SELECT count(*) FROM trust_review WHERE trade_id=?))
                    RETURNING *
                )
                INSERT INTO trust_casework_event(kind,trade_id,subject_id,role,dimension,observed,actor_id,review_id,
                    revision,effective_at,recorded_at,rule_version,reason_code,causation_id)
                SELECT 'REVIEW_RELEASED',r.trade_id,r.subject_id,r.role,
                    CASE WHEN v.description='AS_DISCLOSED' AND r.role='SELLER' THEN 'AS_DESCRIBED' END,
                    CASE WHEN v.description='AS_DISCLOSED' AND r.role='SELLER' THEN true END,
                    r.author_id,r.id,1,r.released_at,r.released_at,?,
                    CASE WHEN v.description='AS_DISCLOSED' AND r.role='SELLER' THEN 'AS_DISCLOSED' ELSE 'VERIFIED_REVIEW' END,?
                FROM released r JOIN trust_review_version v ON (v.review_id,v.revision)=(r.id,r.revision)
                ORDER BY r.id
                """, now,p.trade(),expired,p.trade(),RULE,cause);
        if (emitted==0) return false;
        db.query("SELECT trade_lock_event_recipients(ARRAY[?::uuid,?::uuid])",r -> null,p.buyer(),p.seller());
        UUID notice = UUID.randomUUID();
        access.notice(p,p.buyer(),notice,"ReviewReleased.v1",cause,now);
        access.notice(p,p.seller(),notice,"ReviewReleased.v1",cause,now);
        risk.inspect(p);
        return true;
    }

    @Scheduled(fixedDelay=5000)
    void releaseDue() {
        List<UUID> due = db.queryForList("""
                SELECT DISTINCT r.trade_id FROM trust_review r JOIN trust_review_window w ON w.trade_id=r.trade_id
                WHERE r.released_at IS NULL AND w.deadline<=statement_timestamp() ORDER BY r.trade_id LIMIT 32
                """,UUID.class);
        for (UUID id : due) {
            transactions.executeWithoutResult(tx -> {
                Parties p = access.guardTrade(id,null,null,false);
                OffsetDateTime end = deadline(id);
                OffsetDateTime now = access.now();
                if (end!=null && !now.isBefore(end)) publish(p,now,UUID.randomUUID(),true);
            });
        }
    }

    @Scheduled(fixedDelay=300000)
    void prune() { db.query("SELECT trust_casework_prune()",r -> null); }

    @Transactional
    public List<PublicReview> publicReviews(HttpServletRequest request, UUID subject, String role) {
        choice(role,Set.of("SELLER","BUYER"),"profile role");
        UUID actor = access.identity.viewer(request);
        if (actor!=null) access.guardActor(request,actor);
        access.identity.profile(actor,subject);
        return db.query("""
                SELECT to_char(r.released_at AT TIME ZONE 'UTC','YYYY-MM'),v.experience,v.description,
                    CASE WHEN v.public_note AND
                """ + PUBLIC_NOTE_SCOPE + """
                    AND NOT EXISTS (SELECT FROM account_block b WHERE (b.blocker_id,b.blocked_id) IN
                        ((?::uuid,r.author_id),(r.author_id,?::uuid))) AND
                """ + VISIBLE_NOTE + """
                    THEN v.note END FROM trust_review r JOIN trust_review_version v
                    ON (v.review_id,v.revision)=(r.id,r.revision) JOIN trade t ON t.id=r.trade_id
                    JOIN listing l ON l.id=t.listing_id JOIN account a ON a.id=r.author_id
                    WHERE r.subject_id=? AND r.role=? AND r.released_at IS NOT NULL AND a.active
                    ORDER BY r.released_at DESC,r.id LIMIT 20
                """,(r,i) -> new PublicReview(r.getString(1),r.getString(2),r.getString(3),r.getString(4)),actor,actor,subject,role);
    }

    static final class WindowEnded extends ResponseStatusException {
        WindowEnded() { super(HttpStatus.CONFLICT,"The 14-day review window has closed."); }
    }
}
