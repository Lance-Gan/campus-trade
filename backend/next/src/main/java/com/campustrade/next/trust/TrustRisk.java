package com.campustrade.next.trust;

import static com.campustrade.next.trust.TrustCasesAccess.*;

import jakarta.servlet.http.HttpServletRequest;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
class TrustRisk {
    private final JdbcTemplate db;
    private final TrustCasesAccess access;

    TrustRisk(TrustCasesAccess access) { this.access=access; this.db=access.db; }

    // Only released feedback and pseudonymous participant relationships enter this bounded window.
    // These private hints have no connection to the projector, restrictions, ranking or notifications.
    void inspect(TrustCasesAccess.Parties p) {
        db.update("""
                WITH args AS (SELECT ?::uuid AS trade, ?::uuid AS buyer, ?::uuid AS seller),
                parties AS (SELECT unnest(ARRAY[buyer,seller]) AS who FROM args),
                recent AS MATERIALIZED (
                    SELECT p.who,r.* FROM parties p CROSS JOIN LATERAL (
                        (SELECT v.* FROM trust_review v WHERE v.author_id=p.who
                          AND v.released_at>=statement_timestamp()-interval '30 days'
                          ORDER BY v.released_at DESC,v.id LIMIT 64)
                        UNION ALL
                        (SELECT v.* FROM trust_review v WHERE v.subject_id=p.who
                          AND v.released_at>=statement_timestamp()-interval '30 days'
                          ORDER BY v.released_at DESC,v.id LIMIT 64)
                    ) r
                ), peers AS (
                    SELECT DISTINCT who,CASE WHEN author_id=who THEN subject_id ELSE author_id END AS partner FROM recent
                ), pair AS MATERIALIZED (
                    SELECT DISTINCT r.id,r.trade_id,r.author_id,r.role,r.released_at,v.experience,v.submitted_at
                    FROM recent r JOIN trust_review_version v ON (v.review_id,v.revision)=(r.id,r.revision) CROSS JOIN args a
                    WHERE (r.author_id,r.subject_id) IN ((a.buyer,a.seller),(a.seller,a.buyer))
                ), hints AS (
                    SELECT 'REPEATED_PAIR' AS kind WHERE (SELECT count(DISTINCT trade_id) FROM pair)>=3
                    UNION ALL SELECT 'RECIPROCAL_EXCHANGES' WHERE EXISTS (
                        SELECT FROM pair GROUP BY author_id HAVING count(DISTINCT role)=2 AND count(DISTINCT trade_id)>=3)
                    UNION ALL SELECT 'SHARED_PARTNERS' WHERE 2<=(
                        SELECT count(*) FROM (SELECT partner FROM peers GROUP BY partner HAVING count(*)=2) shared_partners)
                    UNION ALL SELECT 'REVIEW_BURST' WHERE EXISTS (
                        SELECT FROM recent WHERE released_at>=statement_timestamp()-interval '12 hours'
                        GROUP BY who HAVING count(DISTINCT trade_id)>=5)
                    UNION ALL SELECT 'POSSIBLE_RETALIATION' WHERE EXISTS (
                        SELECT FROM pair latest JOIN pair prior ON latest.author_id<>prior.author_id
                          AND latest.trade_id<>prior.trade_id AND prior.released_at<latest.submitted_at
                        CROSS JOIN args WHERE latest.trade_id=args.trade AND latest.experience='DIFFICULT'
                          AND prior.experience='DIFFICULT')
                )
                INSERT INTO trust_risk_signal(trade_id,kind,expires_at)
                SELECT trade,kind,statement_timestamp()+interval '30 days' FROM hints CROSS JOIN args
                ON CONFLICT DO NOTHING
                """, p.trade(), p.buyer(), p.seller());
    }

    boolean needsAttention(UUID trade) {
        return Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS (SELECT FROM trust_risk_signal WHERE trade_id=? AND expires_at>statement_timestamp())
                """, Boolean.class, trade));
    }

    record Signal(UUID id, String kind, OffsetDateTime reviewUntil) {}
    record Disposition(String disposition) {}

    @Transactional
    public List<Signal> queue(HttpServletRequest request) {
        UUID actor=access.actor(request);
        access.guardActor(request,actor);
        if (!Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS (SELECT FROM staff_grant g JOIN account a ON a.id=g.account_id WHERE a.id=?
                AND a.active AND a.principal_kind='staff' AND g.capability='trust-case' AND g.revoked_at IS NULL
                AND g.expires_at>statement_timestamp())
                """,Boolean.class,actor))) throw absent();
        return db.query("""
                SELECT q.id,s.kind,q.review_until FROM trust_signal_triage q JOIN trust_risk_signal s USING (trade_id)
                WHERE q.reviewed_at IS NULL AND q.review_until>statement_timestamp() AND s.expires_at>statement_timestamp()
                AND trust_trade_grant(q.trade_id,?,'trust-case') ORDER BY q.review_until,q.id,s.kind LIMIT 100
                """,(r,i) -> new Signal(r.getObject(1,UUID.class),r.getString(2),r.getObject(3,OffsetDateTime.class)),actor);
    }

    @Transactional
    public Ack review(HttpServletRequest request,UUID id,String key,Disposition input) {
        UUID actor=access.actor(request);
        String disposition=choice(input.disposition(),Set.of("MONITOR","CLEARED"),"triage disposition");
        UUID trade=db.query("SELECT trade_id FROM trust_signal_triage WHERE id=?",
                r -> r.next() ? r.getObject(1,UUID.class) : null,id);
        if (trade==null) throw absent();
        access.guardTrade(trade,actor,request,false);
        if (!Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS(SELECT FROM trust_signal_triage WHERE id=? AND review_until>statement_timestamp()
                    AND trust_trade_grant(trade_id,?,'trust-case'))
                """,Boolean.class,id,actor))) throw absent();
        Command command=access.command(actor,"trust-triage",key,id,1,disposition);
        Ack prior=access.prior(command);
        if (prior!=null) return prior;
        if (db.update("""
                UPDATE trust_signal_triage SET reviewed_at=clock_timestamp(),reviewed_by=?,disposition=?
                WHERE id=? AND reviewed_at IS NULL
                """,actor,disposition,id)!=1) throw conflict("This triage item has been reviewed.");
        return access.finish(command,id,2,disposition);
    }

    @Scheduled(fixedDelay=300000)
    void prune() { db.query("SELECT trust_triage_prune()",r -> null); }
}
