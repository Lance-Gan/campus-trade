package com.campustrade.next.operations;

import static com.campustrade.next.operations.OperationsAccess.*;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.stereotype.Service;

@Service
class OperationsReports {
    record Period(LocalDate from, LocalDate through, Instant cutoff) {}
    record Bucket(String start, long published, long accepted, long completed) {}
    record Report(Period period, List<Bucket> days, List<Bucket> hours, String snapshotDigest) {}
    record Export(UUID receipt, byte[] bytes, String digest) {}

    private static final String SCOPE = """
            demo=:demo AND scope=:audience AND community_id IS NOT DISTINCT FROM CAST(:community AS uuid)
            """;
    // A listing contributes to the first day on which it was published in this scope and reporting window.
    private static final String FACTS = """
            WITH facts AS (
                SELECT min(occurred_at) AS at,'published' AS kind FROM reporting_publication_fact WHERE
            """ + SCOPE + """
                  AND occurred_at>=:start AND occurred_at<:end GROUP BY listing_id
                UNION ALL SELECT accepted_at,'accepted' FROM reporting_trade_fact WHERE
            """ + SCOPE + """
                  AND accepted_at>=:start AND accepted_at<:end
                UNION ALL SELECT completed_at,'completed' FROM reporting_trade_fact WHERE
            """ + SCOPE + """
                  AND completed_at>=:start AND completed_at<:end
            )
            """;
    private final JdbcClient jdbc;
    private final OperationsAccess access;
    OperationsReports(JdbcClient jdbc, OperationsAccess access) {
        this.jdbc=jdbc;
        this.access=access;
    }

    Period period(LocalDate from, LocalDate through, Instant cutoff) {
        Instant now=jdbc.sql("SELECT clock_timestamp()").query(OffsetDateTime.class).single().toInstant();
        Instant observed=cutoff==null ? now : cutoff;
        LocalDate today=observed.atZone(ZoneOffset.UTC).toLocalDate();
        LocalDate last=through==null ? today : through;
        LocalDate first=from==null ? last.minusDays(6) : from;
        if (observed.isAfter(now) || first.isAfter(last) || last.isAfter(today)
                || first.isBefore(LocalDate.of(2000,1,1)) || ChronoUnit.DAYS.between(first,last)>=93)
            throw invalid("Choose up to 93 UTC dates ending on or before the observation cutoff.");
        return new Period(first,last,observed);
    }

    Report read(Access scope, Period period, LocalDate day) {
        scope.require(METRICS);
        if (day!=null && (day.isBefore(period.from()) || day.isAfter(period.through()))) throw invalid("Choose a day in the report.");
        // Both calendar levels and their zero buckets must see one committed database snapshot.
        var days = new ArrayList<Bucket>();
        var hours = new ArrayList<Bucket>();
        var query = jdbc.sql(FACTS + """
                , grid AS (
                    SELECT 'day' AS grain, stamp FROM generate_series(CAST(:first AS timestamp),
                        CAST(:last AS timestamp), interval '1 day') stamp
                    UNION ALL
                    SELECT 'hour', stamp FROM generate_series(CAST(:day AS date)::timestamp,
                        CAST(:day AS date)::timestamp + interval '23 hours', interval '1 hour') stamp
                ), counts AS (
                    SELECT grain, date_trunc(grain,at AT TIME ZONE 'UTC') AS stamp,
                           count(*) FILTER(WHERE kind='published') AS published,
                           count(*) FILTER(WHERE kind='accepted') AS accepted,
                           count(*) FILTER(WHERE kind='completed') AS completed
                    FROM facts CROSS JOIN (VALUES ('day'), ('hour')) levels(grain)
                    WHERE grain='day' OR (at AT TIME ZONE 'UTC')::date=CAST(:day AS date)
                    GROUP BY 1,2
                )
                SELECT grid.grain,grid.stamp,coalesce(c.published,0),coalesce(c.accepted,0),coalesce(c.completed,0)
                FROM grid LEFT JOIN counts c USING(grain,stamp) ORDER BY grid.grain,grid.stamp
                """).param("audience",scope.community()==null?"public":"campus").param("community",scope.community())
                .param("demo",scope.demo()).param("first",period.from().atStartOfDay())
                .param("last",period.through().atStartOfDay()).param("day",day)
                .param("start",period.from().atStartOfDay().atOffset(ZoneOffset.UTC)).param("end",end(period));
        return query.query(rows -> {
            var snapshot = new StringBuilder("daily-v1,").append(scope.demo()).append(',')
                    .append(scope.community()==null?"public":scope.community().toString()).append(',')
                    .append(period.from()).append(',').append(period.through()).append(',').append(period.cutoff()).append('\n');
            while (rows.next()) {
                var bucket = new Bucket(rows.getObject(2,LocalDateTime.class).toInstant(ZoneOffset.UTC).toString(),
                        rows.getLong(3),rows.getLong(4),rows.getLong(5));
                if ("day".equals(rows.getString(1))) {
                    days.add(bucket);
                    snapshot.append(bucket.start()).append(',').append(bucket.published()).append(',')
                            .append(bucket.accepted()).append(',').append(bucket.completed()).append('\n');
                } else {
                    hours.add(bucket);
                }
            }
            return new Report(period,days,hours,sha256(snapshot.toString().getBytes(StandardCharsets.UTF_8)));
        });
    }

    private static String sha256(byte[] bytes) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)); }
        catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }

    private static OffsetDateTime end(Period p) {
        Instant exclusive=p.through().plusDays(1).atStartOfDay().toInstant(ZoneOffset.UTC);
        return (p.cutoff().isBefore(exclusive)?p.cutoff():exclusive).atOffset(ZoneOffset.UTC);
    }

    Export export(Access scope, Period period, String purpose, String expectedDigest) {
        scope.require(EXPORT);
        if (!List.of("RECONCILIATION","SERVICE_REVIEW").contains(purpose==null?"":purpose))
            throw invalid("Choose an export purpose.");
        Report report=read(scope,period,null);
        if (!report.snapshotDigest().equals(expectedDigest)) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT, "Activity changed. Refresh the report before exporting.");
        }
        UUID receipt=UUID.randomUUID();
        String audience=scope.community()==null?"public":scope.community().toString();
        var lines=new ArrayList<String>();
        lines.add("receipt_id,scope,realm,observed_at_utc,day_utc,published_listings,accepted_reservations,completed_trades");
        for (Bucket b:report.days()) lines.add(String.join(",",receipt.toString(),audience,scope.demo()?"synthetic":"ordinary",
                period.cutoff().toString(),b.start().substring(0,10),Long.toString(b.published()),
                Long.toString(b.accepted()),Long.toString(b.completed())));
        byte[] bytes=(String.join("\r\n",lines)+"\r\n").getBytes(StandardCharsets.UTF_8);
        String digest=sha256(bytes);
        jdbc.sql("""
                INSERT INTO operations_export(id,performed_by,community_id,demo,from_day,through_day,observed_at,purpose,row_count,sha256)
                VALUES(:id,:actor,:community,:demo,:first,:last,:observed,:purpose,:rows,:digest)
                """).param("id",receipt).param("actor",scope.actor()).param("community",scope.community())
                .param("demo",scope.demo()).param("first",period.from()).param("last",period.through())
                .param("observed",period.cutoff().atOffset(ZoneOffset.UTC)).param("purpose",purpose)
                .param("rows",report.days().size()).param("digest",digest).update();
        // A time-limited metrics grant can expire while building the export.
        access.identity.requireStaffScope(scope.actor(),METRICS,scope.community());
        access.identity.auditStaffAction(scope.actor(),EXPORT,scope.community(),receipt,"export-daily-metrics",purpose);
        return new Export(receipt,bytes,digest);
    }
}
