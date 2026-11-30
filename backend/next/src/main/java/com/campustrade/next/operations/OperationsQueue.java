package com.campustrade.next.operations;

import static com.campustrade.next.operations.OperationsAccess.*;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

@Service
class OperationsQueue {
    record Work(UUID id, long version, String kind, String subject, String status, String assignment,
                Instant openedAt, Instant dueAt, boolean overdue, String href) {}
    record Queue(long total, long mine, long overdue, long unassigned, long matching, List<Work> items) {}
    record Audit(UUID receipt, String actor, String capability, String action, String reason,
                 Instant at, Integer exportedRows, String sha256) {}

    // A case uses its captured audience. Older campus snapshots need a provably matching material revision.
    private static final String TRADE_SCOPE = """
            t.snapshot->>'scope'=:audience AND (:audience='public' OR
               COALESCE(t.snapshot->>'communityId', CASE WHEN l.scope='campus'
                  AND t.snapshot->>'listingRevision'=l.material_revision::text THEN l.community_id::text END)
                    = CAST(:community AS text))
            """;
    private static final String WORK = """
            WITH work AS (
                SELECT l.id, l.revision AS version, 'listing' AS kind, CASE WHEN catalog_assigned_reviewer(l,:actor)
                       THEN l.title ELSE 'Listing for review' END AS subject, l.editorial AS status,
                       CASE WHEN catalog_assigned_reviewer(l,:actor) THEN 'mine'
                         WHEN catalog_assigned_reviewer(l,r.staff_id) THEN 'assigned' ELSE 'unassigned' END AS assignment,
                       l.updated_at AS opened_at, NULL::timestamptz AS due_at
                FROM listing l LEFT JOIN listing_review_assignment r ON r.listing_id=l.id
                WHERE :listings AND l.editorial='pending' AND l.owner_id<>:actor AND l.demo=:demo
                    AND l.scope=:audience AND (l.scope='public' OR l.community_id=CAST(:community AS uuid))
                    AND catalog_staff_scope(:actor,CASE WHEN l.scope='campus' THEN l.community_id END,l.demo)
                UNION ALL
                SELECT d.id,d.version,'trade','Trade dispute',d.state,
                       CASE WHEN d.assigned_to IS NULL OR NOT trust_trade_grant(t.id,d.assigned_to,'trade-dispute') THEN 'unassigned'
                            WHEN d.assigned_to=:actor THEN 'mine' ELSE 'assigned' END,
                       d.opened_at,d.review_due_at
                FROM trade_dispute d JOIN trade t ON t.id=d.trade_id JOIN listing l ON l.id=t.listing_id
                WHERE :trades AND l.demo=:demo AND d.state='OPEN' AND :actor NOT IN (t.buyer_id,t.seller_id) AND
            """ + TRADE_SCOPE + """
                UNION ALL
                SELECT c.id,c.version,'trust',CASE WHEN c.assignment_purpose='trust-appeal' THEN 'Independent appeal' ELSE 'Reputation case' END,
                       c.state,CASE WHEN c.assigned_to IS NULL OR c.assigned_until<=statement_timestamp()
                               OR NOT trust_case_reviewer(c,c.assigned_to) THEN 'unassigned'
                            WHEN c.assigned_to=:actor THEN 'mine' ELSE 'assigned' END,c.opened_at,NULL::timestamptz
                FROM trust_case c JOIN trade t ON t.id=c.trade_id JOIN listing l ON l.id=t.listing_id
                WHERE :cases AND l.demo=:demo AND c.state<>'DECIDED' AND trust_case_reviewer(c,:actor) AND
            """ + TRADE_SCOPE + """
            ), filtered AS (
                SELECT * FROM work WHERE (:kind='all' OR kind=:kind)
                  AND strpos(lower(subject),lower(:query)) > 0
                  AND (:filter='all' OR assignment=:filter OR (:filter='overdue' AND due_at<=statement_timestamp()))
            ), totals AS (
                SELECT count(*) AS total, count(*) FILTER(WHERE assignment='mine') AS mine_count,
                   count(*) FILTER(WHERE assignment='unassigned') AS unassigned,
                   count(*) FILTER(WHERE due_at<=statement_timestamp()) AS overdue_count,
                   (SELECT count(*) FROM filtered) AS matching FROM work
            ), page_rows AS MATERIALIZED (
                SELECT *, row_number() OVER (ORDER BY {order}) AS queue_position FROM filtered ORDER BY queue_position LIMIT 25 OFFSET :offset
            ), audited AS (
                INSERT INTO identity_staff_audit(staff_id,capability,community_id,resource_id,action,reason_code)
                SELECT :actor,'listing-review',CAST(:community AS uuid),id,'queue-read','ASSIGNED_WORK_REVIEW'
                FROM page_rows WHERE kind='listing' AND assignment='mine'
            ) SELECT totals.*,p.*,p.due_at<=statement_timestamp() AS overdue
              FROM totals LEFT JOIN page_rows p ON true
              ORDER BY p.queue_position
            """;
    private final JdbcClient jdbc;
    OperationsQueue(JdbcClient jdbc) { this.jdbc=jdbc; }

    Queue queue(Access access, String kind, String filter, int page, String query, String order) {
        if (query.length()>120 || !List.of("all","listing","trade","trust").contains(kind) ||
                !List.of("all","mine","unassigned","overdue").contains(filter) || page<0 || page>100_000)
            throw invalid("Invalid queue filter or page.");
        var caps=access.capabilities();
        if (caps.stream().noneMatch(List.of("listing-review","trade-dispute","trust-case","trust-appeal")::contains)) throw absent();
        String ordering = switch (order) {
            case "priority" -> "due_at NULLS LAST, opened_at, id";
            case "newest" -> "opened_at DESC, id";
            case "subject" -> "lower(subject), opened_at, id";
            default -> throw invalid("Choose a supported queue order.");
        };
        return jdbc.sql(WORK.replace("{order}", ordering)).param("query", query.strip()).param("actor",access.actor()).param("demo",access.demo()).param("community",access.community())
                .param("audience",access.community()==null?"public":"campus").param("filter",filter).param("kind",kind)
                .param("offset",page*25).param("listings",caps.contains("listing-review")).param("trades",caps.contains("trade-dispute"))
                .param("cases",caps.contains("trust-case")||caps.contains("trust-appeal")).query(r -> {
                    if (!r.next()) throw new IllegalStateException("Missing queue totals");
                    long total=r.getLong("total"), mine=r.getLong("mine_count"), overdue=r.getLong("overdue_count");
                    long unassigned=r.getLong("unassigned"), matching=r.getLong("matching");
                    var work=new ArrayList<Work>();
                    do {
                        UUID id=r.getObject("id",UUID.class);
                        if (id!=null) {
                            String type=r.getString("kind"), assignment=r.getString("assignment");
                            String href=switch(type) { case "listing" -> "/review"; case "trade" -> "/review/trade-cases"; default -> "/review/trust-cases"; };
                            work.add(new Work(id,r.getLong("version"),type,r.getString("subject"),r.getString("status"),assignment,time(r,"opened_at"),
                                    time(r,"due_at"),r.getBoolean("overdue"),href+"/"+id));
                        }
                    } while(r.next());
                    return new Queue(total,mine,overdue,unassigned,matching,work);
                });
    }

    List<Audit> audit(Access access, int page) {
        access.require(AUDIT);
        if (page<0 || page>100_000) throw invalid("Invalid audit page.");
        return jdbc.sql("""
                SELECT coalesce(e.id,a.receipt_id),staff.display_name,a.capability,a.action,a.reason_code,a.created_at,e.row_count,e.sha256
                FROM identity_staff_audit a JOIN account staff ON staff.id=a.staff_id
                LEFT JOIN operations_export e ON e.id=a.resource_id AND a.capability='operations-export'
                    AND e.performed_by=a.staff_id AND e.community_id IS NOT DISTINCT FROM a.community_id
                WHERE staff.demo=:demo AND a.community_id IS NOT DISTINCT FROM CAST(:community AS uuid)
                ORDER BY a.created_at DESC,a.id DESC LIMIT 26 OFFSET :offset
                """).param("demo",access.demo()).param("community",access.community()).param("offset",page*25)
                .query((r,n) -> new Audit(r.getObject(1,UUID.class),r.getString(2),r.getString(3),r.getString(4),r.getString(5),
                        time(r,"created_at"),r.getObject("row_count",Integer.class),r.getString("sha256"))).list();
    }
    private static Instant time(ResultSet row,String column) throws SQLException {
        OffsetDateTime value=row.getObject(column,OffsetDateTime.class);
        return value==null?null:value.toInstant();
    }
}
