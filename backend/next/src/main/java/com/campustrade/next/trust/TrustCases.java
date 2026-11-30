package com.campustrade.next.trust;

import static com.campustrade.next.trust.TrustCasesAccess.*;

import jakarta.servlet.http.HttpServletRequest;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
class TrustCases {
    record Report(UUID tradeId,String issue,String statement,TrustCasesEvidence.Attachment attachment) {}
    record Appeal(String reason,TrustCasesEvidence.Attachment attachment) {}
    record Finding(String outcome,UUID evidenceId,String reason,String dimension) {}
    record Summary(UUID id,String issue,String state,long version,OffsetDateTime openedAt,boolean canAssign,boolean canOpen) {}
    record AssignmentAccess(long version,OffsetDateTime assignedUntil) {}
    record Ruling(UUID id,long revision,String outcome,String reason,String ruleVersion,OffsetDateTime decidedAt) {}
    record Custody(String action,String purpose,UUID evidenceId,OffsetDateTime occurredAt) {}
    record Detail(Summary summary,UUID tradeId,String subjectRole,boolean staff,boolean canAppeal,boolean canAttach,
                  List<String> outcomes,List<Ruling> rulings,List<TrustCasesEvidence.Evidence> evidence,List<Custody> custody,
                  boolean needsHumanReview,OffsetDateTime assignedUntil) {}
    private record Row(UUID id, UUID trade, UUID reporter, UUID subject, String role, String issue, String state,
                       long version, UUID assigned, String purpose, OffsetDateTime until, OffsetDateTime opened) {
        boolean decided() { return "DECIDED".equals(state); }
        boolean appealed() { return "APPEALED".equals(state); }
    }
    private record Context(Row row,Parties parties,UUID actor) {}
    private record Reference(String kind,UUID source,UUID author,String type) {}
    private record Previous(UUID id,long revision,String kind,String dimension) {}
    private static final Set<String> ISSUES=Set.of("MISSED_MEETUP","MISDESCRIPTION","REFUSAL","REVIEW_CONTENT");
    private static final Set<String> DIMENSIONS=Set.of("FULFILLMENT","MEETUP","AS_DESCRIBED");
    private final TrustCasesAccess access;
    private final TrustCasesEvidence evidence;
    private final TrustRisk risk;
    private final JdbcTemplate db;
    TrustCases(TrustCasesAccess access,TrustCasesEvidence evidence,TrustRisk risk) {
        this.access=access;
        this.evidence=evidence;
        this.risk=risk;
        this.db=access.db;
    }

    @Transactional
    public Ack report(HttpServletRequest request,String key,Report input) {
        UUID actor=access.actor(request);
        if (input.tradeId()==null) throw invalid("Select a trade.");
        Report form=new Report(input.tradeId(),choice(input.issue(),ISSUES,"report reason"),
                text(input.statement(),8,1000,"your statement"),input.attachment());
        Parties p=access.guardTrade(form.tradeId(),actor,request,true);
        Command command=access.command(actor,"trust-report",key,p.trade(),0,form);
        Ack prior=access.prior(command);
        if (prior!=null) return prior;
        if ("MISDESCRIPTION".equals(form.issue()) && !actor.equals(p.buyer())) throw invalid("Only the buyer can report the item description.");
        if (Boolean.TRUE.equals(db.queryForObject("""
                SELECT count(*)>=8 FROM trust_case WHERE reporter_id=? AND opened_at>=statement_timestamp()-interval '24 hours'
                """,Boolean.class,actor))) throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,"The daily report limit has been reached.");
        UUID subject=p.counterpart(actor);
        UUID id=db.query("""
                INSERT INTO trust_case(trade_id,reporter_id,subject_id,role,issue) VALUES (?,?,?,?,?)
                ON CONFLICT DO NOTHING RETURNING id
                """,r -> r.next() ? r.getObject(1,UUID.class) : null,p.trade(),actor,subject,p.role(subject),form.issue());
        if (id==null) throw conflict("Use your existing case to supply additional evidence.");
        evidence.statement(id,actor,"REPORT",form.statement());
        if (form.attachment()!=null) evidence.attach(id,p,actor,form.attachment(),"REPORT");
        return access.finish(command,id,1,"OPEN");
    }

    @Transactional
    public List<Summary> own(HttpServletRequest request) {
        UUID actor=access.actor(request);
        access.guardActor(request,actor);
        return db.query("""
                SELECT c.*,false AS can_assign,true AS can_open FROM trust_case c
                WHERE c.reporter_id=? OR (c.subject_id=? AND EXISTS (SELECT FROM trust_case_ruling r WHERE r.case_id=c.id))
                ORDER BY c.opened_at DESC,c.id LIMIT 80
                """,this::summary,actor,actor);
    }

    @Transactional
    public List<Summary> queue(HttpServletRequest request) {
        UUID actor=access.actor(request);
        access.guardActor(request,actor);
        boolean staff=Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS (SELECT FROM staff_grant g JOIN account a ON a.id=g.account_id
                    WHERE a.id=? AND a.active AND a.principal_kind='staff'
                    AND g.capability IN ('trust-case','trust-appeal') AND g.revoked_at IS NULL AND g.expires_at>statement_timestamp())
                """,Boolean.class,actor));
        if (!staff) throw absent();
        return db.query("""
                SELECT c.*,c.state<>'DECIDED' AND (c.assigned_to IS NULL OR c.assigned_until<=statement_timestamp()
                    OR NOT trust_case_reviewer(c,c.assigned_to)) AS can_assign,
                    c.assigned_to=? AND c.assigned_until>statement_timestamp() AS can_open
                FROM trust_case c WHERE trust_case_reviewer(c,?)
                  AND (c.state<>'DECIDED' OR (c.assigned_to=? AND c.assigned_until>statement_timestamp()))
                ORDER BY (c.state='DECIDED'),c.opened_at,c.id LIMIT 80
                """,this::summary,actor,actor,actor);
    }

    private Summary summary(ResultSet r,int index) throws SQLException {
        return new Summary(r.getObject("id",UUID.class),r.getString("issue"),r.getString("state"),r.getLong("version"),
                r.getObject("opened_at",OffsetDateTime.class),r.getBoolean("can_assign"),r.getBoolean("can_open"));
    }

    private Context lock(HttpServletRequest request,UUID id) {
        UUID actor=access.actor(request);
        UUID trade=db.query("SELECT trade_id FROM trust_case WHERE id=?",r -> r.next() ? r.getObject(1,UUID.class) : null,id);
        if (trade==null) throw absent();
        Parties parties=access.guardTrade(trade,actor,request,false);
        Row row=db.query("SELECT * FROM trust_case WHERE id=? FOR NO KEY UPDATE",r -> {
            if (!r.next()) throw absent();
            return new Row(id,trade,r.getObject("reporter_id",UUID.class),r.getObject("subject_id",UUID.class),
                    r.getString("role"),r.getString("issue"),r.getString("state"),r.getLong("version"),
                    r.getObject("assigned_to",UUID.class),r.getString("assignment_purpose"),
                    r.getObject("assigned_until",OffsetDateTime.class),r.getObject("opened_at",OffsetDateTime.class));
        },id);
        return new Context(row,parties,actor);
    }

    private boolean reviewer(Row row,UUID actor) {
        return actor!=null && Boolean.TRUE.equals(db.queryForObject(
                "SELECT trust_case_reviewer(c,?) FROM trust_case c WHERE id=?",Boolean.class,actor,row.id()));
    }

    private boolean assigned(Row row,UUID actor) {
        return actor.equals(row.assigned()) && row.until()!=null && row.until().isAfter(access.now()) && reviewer(row,actor);
    }

    private boolean participant(Row row,UUID actor) {
        return row.reporter().equals(actor) || row.subject().equals(actor) && Boolean.TRUE.equals(
                db.queryForObject("SELECT EXISTS(SELECT FROM trust_case_ruling WHERE case_id=?)",Boolean.class,row.id()));
    }

    private List<Ruling> rulings(UUID id) {
        return db.query("""
                SELECT id,revision,outcome,reason,rule_version,decided_at FROM trust_case_ruling WHERE case_id=? ORDER BY revision DESC
                """,(r,i) -> new Ruling(r.getObject(1,UUID.class),r.getLong(2),r.getString(3),r.getString(4),r.getString(5),
                r.getObject(6,OffsetDateTime.class)),id);
    }

    private List<String> outcomes(Row row) {
        if (row.decided()) return List.of();
        if (row.appealed()) {
            if ("REVIEW_CONTENT".equals(row.issue())) {
                return currentlyRedacted(row.id())==null ? List.of("UPHOLD","REOPEN") : List.of("UPHOLD","OVERTURN","REOPEN");
            }
            return surviving(row.id()).isEmpty() ? List.of("UPHOLD","CORRECT","REOPEN") : List.of("UPHOLD","CORRECT","OVERTURN","REOPEN");
        }
        return List.of("DISMISS","REVIEW_CONTENT".equals(row.issue()) ? "REDACT" : "CONFIRM");
    }

    // Revalidate the same grant and locks as detail without touching evidence or its custody ledger.
    @Transactional
    public AssignmentAccess assignmentAccess(HttpServletRequest request,UUID id) {
        Context ctx=lock(request,id);
        if (!assigned(ctx.row(),ctx.actor())) throw absent();
        return new AssignmentAccess(ctx.row().version(),ctx.row().until());
    }

    @Transactional
    public Detail detail(HttpServletRequest request,UUID id,boolean staff) {
        Context ctx=lock(request,id);
        Row row=ctx.row();
        if (staff ? !assigned(row,ctx.actor()) : !participant(row,ctx.actor())) throw absent();
        String purpose=staff ? row.purpose() : row.appealed() || "trust-appeal".equals(row.purpose()) ? "APPEAL" : "REPORT";
        List<TrustCasesEvidence.Evidence> items=evidence.read(id,ctx.actor(),staff,purpose);
        List<Custody> custody=staff ? db.query("""
                SELECT action,purpose,evidence_id,occurred_at FROM trust_case_custody WHERE case_id=?
                ORDER BY occurred_at DESC,id LIMIT 40
                """,(r,i) -> new Custody(r.getString(1),r.getString(2),r.getObject(3,UUID.class),r.getObject(4,OffsetDateTime.class)),id) : List.of();
        return new Detail(new Summary(id,row.issue(),row.state(),row.version(),row.opened(),false,true),
                row.trade(),row.role(),staff,!staff && row.decided(),!row.decided(),staff ? outcomes(row) : List.of(),
                rulings(id),items,custody,staff && risk.needsAttention(row.trade()),staff ? row.until() : null);
    }

    @Transactional
    public Ack assign(HttpServletRequest request,UUID id,String key,long version) {
        Context ctx=lock(request,id);
        Row row=ctx.row();
        if (!reviewer(row,ctx.actor())) throw absent();
        Command command=access.command(ctx.actor(),"trust-assign",key,id,version,null);
        Ack prior=access.prior(command);
        if (prior!=null) {
            if (!assigned(row,ctx.actor())) throw absent();
            return prior;
        }
        requireVersion(version,row.version());
        if (row.decided()) throw conflict("The case is closed.");
        OffsetDateTime now=access.now();
        if (row.assigned()!=null && row.until().isAfter(now) && reviewer(row,row.assigned())) throw conflict("A reviewer already holds this case.");
        OffsetDateTime until=now.plusHours(48);
        db.update("UPDATE trust_case SET version=version+1,assigned_to=?,assigned_until=? WHERE id=?",ctx.actor(),until,id);
        evidence.audit(id,ctx.actor(),"ASSIGNED",row.purpose(),null,until);
        return access.finish(command,id,version+1,row.state());
    }

    @Transactional
    public Ack attach(HttpServletRequest request,UUID id,String key,long version,TrustCasesEvidence.Attachment form,boolean staff) {
        Context ctx=lock(request,id);
        Row row=ctx.row();
        if (staff ? !assigned(row,ctx.actor()) : !participant(row,ctx.actor())) throw absent();
        Command command=access.command(ctx.actor(),"trust-attach",key,id,version,form);
        Ack prior=access.prior(command);
        if (prior!=null) return prior;
        requireVersion(version,row.version());
        if (row.decided()) throw conflict("Open an appeal to supply further evidence.");
        evidence.attach(id,ctx.parties(),ctx.actor(),form,staff ? row.purpose() : row.appealed() ? "APPEAL" : "REPORT");
        db.update("UPDATE trust_case SET version=version+1 WHERE id=?",id);
        return access.finish(command,id,version+1,row.state());
    }

    @Transactional
    public Ack appeal(HttpServletRequest request,UUID id,String key,long version,Appeal input) {
        Context ctx=lock(request,id);
        Row row=ctx.row();
        if (!participant(row,ctx.actor())) throw absent();
        Appeal form=new Appeal(text(input.reason(),8,1000,"your appeal"),input.attachment());
        Command command=access.command(ctx.actor(),"trust-appeal",key,id,version,form);
        Ack prior=access.prior(command);
        if (prior!=null) return prior;
        requireVersion(version,row.version());
        if (!row.decided()) throw conflict("Only a decided case has an appeal route.");
        Ruling challenged=rulings(id).getFirst();
        UUID ref=evidence.statement(id,ctx.actor(),"APPEAL",form.reason());
        if (form.attachment()!=null) evidence.attach(id,ctx.parties(),ctx.actor(),form.attachment(),"APPEAL");
        db.update("INSERT INTO trust_case_appeal(case_id,challenged_id,evidence_id,actor_id) VALUES (?,?,?,?)",id,challenged.id(),ref,ctx.actor());
        db.update("""
                UPDATE trust_case SET state='APPEALED',version=version+1,assigned_to=NULL,assigned_until=NULL,
                    assignment_purpose='trust-appeal',closed_at=NULL WHERE id=?
                """,id);
        evidence.audit(id,ctx.actor(),"APPEALED","APPEAL",ref,null);
        return access.finish(command,id,version+1,"APPEALED");
    }

    private Reference reference(Row row,UUID id) {
        if (id==null) throw invalid("Choose case evidence for this finding.");
        return db.query("""
                SELECT e.kind,e.source_id,e.source_actor_id,t.event_type FROM trust_case_evidence e
                JOIN trust_evidence_content d ON d.evidence_id=e.id
                LEFT JOIN trade_event t ON e.kind='TRADE_EVENT' AND t.id=e.source_id AND t.trade_id=?
                WHERE e.case_id=? AND e.id=?
                """,r -> {
            if (!r.next()) throw absent();
            return new Reference(r.getString(1),r.getObject(2,UUID.class),r.getObject(3,UUID.class),r.getString(4));
        },row.trade(),row.id(),id);
    }

    private Previous preceding(UUID id) {
        return db.query("SELECT id,revision,kind,dimension FROM trust_casework_event WHERE case_id=? ORDER BY revision DESC LIMIT 1",
                r -> r.next() ? new Previous(r.getObject(1,UUID.class),r.getLong(2),r.getString(3),r.getString(4)) : null,id);
    }

    private List<Previous> surviving(UUID id) {
        return db.query("""
                SELECT d.id,d.revision,d.kind,d.dimension FROM trust_casework_event d
                WHERE d.case_id=? AND d.kind='CASE_DECIDED'
                  AND NOT EXISTS (SELECT FROM trust_casework_event r WHERE r.target_event_id=d.id)
                ORDER BY d.revision DESC
                """,(r,i) -> new Previous(r.getObject(1,UUID.class),r.getLong(2),r.getString(3),r.getString(4)),id);
    }

    private String primary(Row row,Finding form,Reference ref) {
        String dimension="CORRECT".equals(form.outcome()) ? choice(form.dimension(),DIMENSIONS,"corrected dimension") : switch (row.issue()) {
            case "MISSED_MEETUP" -> "MEETUP";
            case "MISDESCRIPTION" -> "AS_DESCRIBED";
            case "REFUSAL" -> "FULFILLMENT";
            default -> throw invalid("This report concerns review content.");
        };
        // A report, rating, cancellation or an uncorroborated attendance allegation cannot by itself sustain a finding.
        if (!("ROOM_EXCERPT".equals(ref.kind()) && row.subject().equals(ref.author()))
                && !"TradeDisputeResolved.v1".equals(ref.type())) {
            throw invalid("Select a relevant authorised statement from the subject or an adjudicated trade record.");
        }
        boolean admissible=Boolean.TRUE.equals(db.queryForObject("""
                SELECT t.origin='NATIVE' AND CASE ?
                  WHEN 'AS_DESCRIBED' THEN t.seller_id=? AND EXISTS (SELECT FROM trust_review_window w WHERE w.trade_id=t.id)
                  WHEN 'MEETUP' THEN EXISTS (SELECT FROM trade_meeting m WHERE m.trade_id=t.id AND m.status='CONFIRMED'
                    AND m.starts_at<=statement_timestamp() AND NOT EXISTS (SELECT FROM trade_event e WHERE e.trade_id=t.id
                      AND e.event_type IN ('TradeCancelled.v1','TradeExpired.v1') AND e.occurred_at<m.starts_at))
                  ELSE true END FROM trade t WHERE t.id=?
                """,Boolean.class,dimension,row.subject(),row.trade()));
        if (!admissible) throw invalid("The transaction lacks the required evidence for this dimension.");
        return dimension;
    }

    private Previous source(Row row,Previous previous,Previous target,Command command,Finding form,String kind,String dimension,OffsetDateTime at) {
        String reason=switch (kind.equals("CASE_REVERSED") ? "OVERTURN" : dimension) {
            case "MEETUP" -> "CONFIRMED_MISSED_MEETUP";
            case "AS_DESCRIBED" -> "CONFIRMED_MISDESCRIPTION";
            case "FULFILLMENT" -> "CONFIRMED_REFUSAL";
            default -> "FINDING_OVERTURNED";
        };
        long revision=previous==null ? 1 : previous.revision()+1;
        UUID id=db.queryForObject("""
                INSERT INTO trust_casework_event(kind,trade_id,subject_id,role,dimension,observed,actor_id,case_id,
                    evidence_id,revision,previous_event_id,target_event_id,effective_at,recorded_at,rule_version,reason_code,causation_id)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id
                """,UUID.class,kind,row.trade(),row.subject(),row.role(),dimension,"CASE_DECIDED".equals(kind) ? Boolean.FALSE : null,
                command.actor(),row.id(),form.evidenceId(),revision,previous==null ? null : previous.id(),
                target==null ? null : target.id(),at,at,RULE,reason,command.cause());
        return new Previous(id,revision,kind,dimension);
    }

    private UUID currentlyRedacted(UUID id) {
        return db.query("""
                SELECT latest.review_id FROM (
                    SELECT d.review_id,d.hidden FROM trust_review_redaction d JOIN trust_case_ruling r ON r.id=d.ruling_id
                    WHERE r.case_id=? ORDER BY r.revision DESC LIMIT 1) latest WHERE latest.hidden
                """,r -> r.next() ? r.getObject(1,UUID.class) : null,id);
    }

    @Transactional
    public Ack decide(HttpServletRequest request,UUID id,String key,long version,Finding input) {
        Context ctx=lock(request,id);
        Row row=ctx.row();
        if (!assigned(row,ctx.actor())) throw absent();
        Finding form=new Finding(input.outcome(),input.evidenceId(),text(input.reason(),8,500,"the member-facing reason"),input.dimension());
        Command command=access.command(ctx.actor(),"trust-ruling",key,id,version,form);
        Ack prior=access.prior(command);
        if (prior!=null) return prior;
        requireVersion(version,row.version());
        if (!outcomes(row).contains(form.outcome())) throw conflict("This outcome is unavailable at this stage.");
        if (form.dimension()!=null && !"CORRECT".equals(form.outcome())) throw invalid("Only a correction can change the primary dimension.");
        Reference ref=reference(row,form.evidenceId());
        List<Ruling> chain=rulings(id);
        Ruling last=chain.isEmpty() ? null : chain.getFirst();
        Previous previous=preceding(id);
        OffsetDateTime now=access.now();
        UUID ruling=UUID.randomUUID();
        db.update("""
                INSERT INTO trust_case_ruling(id,case_id,revision,outcome,actor_id,evidence_id,reason,rule_version,
                    previous_id,decided_at,causation_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)
                """,ruling,id,last==null ? 1 : last.revision()+1,form.outcome(),ctx.actor(),form.evidenceId(),form.reason(),
                RULE,last==null ? null : last.id(),now,command.cause());
        switch (form.outcome()) {
            case "CONFIRM","CORRECT" -> source(row,previous,null,command,form,"CASE_DECIDED",primary(row,form,ref),now);
            case "OVERTURN" -> {
                if ("REVIEW_CONTENT".equals(row.issue())) {
                    UUID redacted=currentlyRedacted(id);
                    if (redacted==null) throw invalid("No review redaction has been made in this case.");
                    db.update("INSERT INTO trust_review_redaction(review_id,ruling_id,hidden) VALUES (?,?,false)",redacted,ruling);
                } else {
                    List<Previous> active=surviving(id);
                    if (active.isEmpty()) throw invalid("Reopen the case to consider a new finding.");
                    Previous target=active.getFirst();
                    source(row,previous,target,command,form,"CASE_REVERSED",target.dimension(),now);
                }
            }
            case "REDACT" -> {
                if (!"RELEASED_REVIEW".equals(ref.kind()) || !row.subject().equals(ref.author())) {
                    throw invalid("Select the reported member’s released review.");
                }
                db.update("INSERT INTO trust_review_redaction(review_id,ruling_id,hidden) VALUES (?,?,true)",ref.source(),ruling);
            }
            case "DISMISS" -> {
                // Dismissing the case explicitly disables every surviving ruling, including superseded ones
                // which would otherwise be restored by undoing the newest finding.
                for (Previous target:surviving(id)) {
                    previous=source(row,previous,target,command,form,"CASE_REVERSED",target.dimension(),now);
                }
                UUID redacted=currentlyRedacted(id);
                if (redacted!=null) db.update("INSERT INTO trust_review_redaction(review_id,ruling_id,hidden) VALUES (?,?,false)",redacted,ruling);
            }
            default -> { /* An upheld finding or a reopening records process, without duplicating evidence. */ }
        }
        String state="REOPEN".equals(form.outcome()) ? "REOPENED" : "DECIDED";
        db.update("UPDATE trust_case SET version=version+1,state=?,closed_at=? WHERE id=?",state,
                "DECIDED".equals(state) ? now : null,id);
        evidence.audit(id,ctx.actor(),"RULED",row.purpose(),form.evidenceId(),null);
        access.notice(ctx.parties(),row.subject(),ruling,"TrustCaseDecision.v1",command.cause(),now);
        return access.finish(command,id,version+1,state);
    }
}
