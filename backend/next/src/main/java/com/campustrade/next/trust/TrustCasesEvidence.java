package com.campustrade.next.trust;

import static com.campustrade.next.trust.TrustCasesAccess.*;

import jakarta.servlet.http.HttpServletRequest;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
class TrustCasesEvidence {
    record Attachment(String kind, UUID sourceId, boolean consent) {
        void validate() {
            choice(kind,Set.of("ROOM_EXCERPT","RELEASED_REVIEW","TRADE_EVENT"),"evidence type");
            if (!consent || sourceId==null) throw invalid("Select a record and consent to sharing this excerpt with the case reviewer.");
        }
    }
    record Option(String kind, UUID sourceId, String label) {}
    record Evidence(UUID id, String kind, String excerpt, OffsetDateTime createdAt) {}
    record Source(UUID id, String kind, UUID author, String text) {}
    private static final String TRADE_TYPES = """
            ('TradeAppointmentConfirmed.v1','TradeHandoffReported.v1','TradeCompleted.v1','TradeCancelled.v1',
             'TradeExpired.v1','TradeDisputeResolved.v1','MeetingAttendanceAttested.v1')
            """;
    private static final String EVENTS = """
            SELECT e.id,'TRADE_EVENT' AS kind,e.actor_id,
              concat_ws(' · ',e.event_type,e.payload->>'basis',e.payload->>'outcome',e.payload->>'decisionBasis',
                CASE WHEN e.event_type='TradeDisputeResolved.v1' THEN e.payload->>'disputeId' END) AS excerpt
            FROM trade_event e WHERE e.trade_id=? AND e.event_type IN
            """ + TRADE_TYPES + " AND (e.event_type<>'MeetingAttendanceAttested.v1' OR e.actor_id=?::uuid) ";
    private static final String MESSAGES = """
            SELECT m.id,'ROOM_EXCERPT' AS kind,m.sender_id,left(m.text,500) AS excerpt FROM room_message m
            JOIN deal_room r ON r.id=m.room_id JOIN room_member_state s ON s.room_id=r.id AND s.account_id=?
            WHERE r.id=? AND m.text IS NOT NULL AND communication_room_readable(r,s.account_id)
              AND communication_message_visible(m,r,s.account_id,s.hidden_through_sequence)
            """;
    private static final String REVIEWS = """
            SELECT r.id,'RELEASED_REVIEW' AS kind,r.author_id,
              concat_ws(' · ',v.experience,v.description, CASE WHEN
            """ + TrustReviews.PARTICIPANT_NOTE + """
                THEN v.note END) AS excerpt
            FROM trust_review r JOIN trust_review_version v ON (v.review_id,v.revision)=(r.id,r.revision)
            WHERE r.trade_id=? AND r.released_at IS NOT NULL
            """;
    private final TrustCasesAccess access;
    private final JdbcTemplate db;
    TrustCasesEvidence(TrustCasesAccess access) { this.access=access; this.db=access.db; }

    @Transactional
    public List<Option> options(HttpServletRequest request,UUID trade) {
        UUID actor=access.actor(request);
        Parties p=access.guardTrade(trade,actor,request,true);
        List<Source> sources=new ArrayList<>(sources(EVENTS + " ORDER BY e.occurred_at DESC,e.id LIMIT 16",trade,actor));
        sources.addAll(sources(MESSAGES + " ORDER BY m.sequence DESC LIMIT 12",actor,p.room()));
        sources.addAll(sources(REVIEWS + " ORDER BY r.released_at DESC,r.id LIMIT 2",actor,trade));
        return sources.stream().map(s -> new Option(s.kind(),s.id(),s.text().codePoints().limit(110)
                .collect(StringBuilder::new,StringBuilder::appendCodePoint,StringBuilder::append).toString())).toList();
    }

    UUID statement(UUID id, UUID actor, String kind, String body) {
        return deposit(id,actor,kind,new Source(null,kind,actor,body));
    }

    UUID attach(UUID id, Parties p, UUID contributor, Attachment attachment, String purpose) {
        attachment.validate();
        boolean participant=p.contains(contributor);
        if (!participant && !"TRADE_EVENT".equals(attachment.kind())) throw forbidden("Only a participant can supply this private excerpt.");
        List<Source> available=switch (attachment.kind()) {
            case "TRADE_EVENT" -> sources(EVENTS + " AND e.id=?",p.trade(),contributor,attachment.sourceId());
            case "ROOM_EXCERPT" -> sources(MESSAGES + " AND m.id=?",contributor,p.room(),attachment.sourceId());
            case "RELEASED_REVIEW" -> sources(REVIEWS + " AND r.id=?",contributor,p.trade(),attachment.sourceId());
            default -> throw invalid("Unknown evidence type.");
        };
        if (available.size()!=1) throw absent();
        Integer count=db.queryForObject("SELECT count(*) FROM trust_case_evidence WHERE case_id=? AND source_id IS NOT NULL",Integer.class,id);
        if (count!=null && count>=8) throw conflict("This case has reached its evidence limit.");
        return deposit(id,contributor,purpose,available.getFirst());
    }

    private List<Source> sources(String query,Object... arguments) {
        return db.query(query,(r,i) -> new Source(r.getObject(1,UUID.class),r.getString(2),r.getObject(3,UUID.class),
                r.getString(4)),arguments);
    }

    private UUID deposit(UUID id,UUID actor,String purpose,Source source) {
        UUID evidence=db.query("""
                INSERT INTO trust_case_evidence(case_id,contributor_id,kind,source_id,source_actor_id) VALUES (?,?,?,?,?)
                ON CONFLICT (case_id,kind,source_id) DO NOTHING RETURNING id
                """,r -> r.next() ? r.getObject(1,UUID.class) : null,id,actor,source.kind(),source.id(),source.author());
        if (evidence==null) throw conflict("This record is already attached.");
        db.update("INSERT INTO trust_evidence_content(evidence_id,excerpt) VALUES (?,?)",evidence,source.text());
        audit(id,actor,"DEPOSITED",purpose,evidence,null);
        return evidence;
    }

    void audit(UUID id,UUID actor,String action,String purpose,UUID evidence,OffsetDateTime until) {
        db.update("""
                INSERT INTO trust_case_custody(case_id,actor_id,action,purpose,evidence_id,expires_at) VALUES (?,?,?,?,?,?)
                """,id,actor,action,purpose,evidence,until);
    }

    List<Evidence> read(UUID id,UUID actor,boolean staff,String purpose) {
        List<Evidence> result=db.query("""
                SELECT e.id,e.kind,CASE WHEN d.excerpt IS NOT NULL AND NOT ? AND e.kind='RELEASED_REVIEW'
                    AND (r.id IS NULL OR NOT (
                """ + TrustReviews.PARTICIPANT_NOTE + """
                    )) THEN concat_ws(' · ',v.experience,v.description) ELSE d.excerpt END AS excerpt,
                    e.created_at FROM trust_case_evidence e
                LEFT JOIN trust_evidence_content d ON d.evidence_id=e.id
                LEFT JOIN trust_review r ON e.kind='RELEASED_REVIEW' AND r.id=e.source_id
                LEFT JOIN trust_review_version v ON (v.review_id,v.revision)=(r.id,r.revision)
                WHERE e.case_id=? AND (? OR e.contributor_id=?) ORDER BY e.created_at,e.id
                """,(r,i) -> new Evidence(r.getObject(1,UUID.class),r.getString(2),r.getString(3),r.getObject(4,OffsetDateTime.class)),
                staff,actor,id,staff,actor);
        for (Evidence evidence:result) {
            if (evidence.excerpt()!=null) audit(id,actor,"READ",purpose,evidence.id(),null);
        }
        return result;
    }
}
