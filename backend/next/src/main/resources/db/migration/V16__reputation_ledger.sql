-- Only the trade and casework producers admit facts. Public projections never contain counterpart or location IDs.
CREATE TABLE trust_source (
    source text NOT NULL CHECK(source IN ('trade','casework')),
    event_id uuid NOT NULL, stream_id uuid NOT NULL, revision bigint NOT NULL CHECK(revision>0),
    previous_event_id uuid, trade_id uuid NOT NULL, envelope jsonb NOT NULL, envelope_hash bytea NOT NULL,
    received_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(source,event_id)
);
CREATE INDEX trust_stream_order ON trust_source(source,stream_id,revision);
CREATE TABLE trust_delivery_conflict (
    source text NOT NULL, event_id uuid NOT NULL, received_hash bytea NOT NULL, reason text NOT NULL,
    detected_at timestamptz NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(source,event_id,received_hash)
);
CREATE TABLE trust_clock (singleton boolean PRIMARY KEY CHECK(singleton), watermark bigint NOT NULL);
INSERT INTO trust_clock VALUES(true,0);
CREATE TABLE trust_applied (
    source text NOT NULL, event_id uuid NOT NULL, watermark bigint NOT NULL,
    PRIMARY KEY(source,event_id), FOREIGN KEY(source,event_id) REFERENCES trust_source
);
CREATE TABLE trust_observation (
    source text NOT NULL, event_id uuid NOT NULL, trade_id uuid NOT NULL, subject_id uuid NOT NULL,
    partner_id uuid NOT NULL, role text NOT NULL CHECK(role IN ('BUYER','SELLER')), dimension text NOT NULL,
    operation text NOT NULL, observed boolean, effective_at timestamptz NOT NULL, actor_id uuid,
    case_id uuid, evidence_id uuid, target_id uuid, meeting_revision bigint, reason_code text NOT NULL,
    rule_version text NOT NULL, causation_id uuid, payload_hash bytea NOT NULL,
    PRIMARY KEY(source,event_id,subject_id,role,dimension,operation),
    FOREIGN KEY(source,event_id) REFERENCES trust_applied, CHECK(subject_id<>partner_id)
);
CREATE INDEX trust_history_subject ON trust_observation(subject_id,role,trade_id,effective_at);
CREATE TABLE trust_dirty (subject_id uuid PRIMARY KEY, watermark bigint NOT NULL);
CREATE TABLE trust_rule (
    version text PRIMARY KEY, alpha numeric NOT NULL CHECK(alpha>0), beta numeric NOT NULL CHECK(beta>0),
    seller_fulfillment integer NOT NULL CHECK(seller_fulfillment>0), seller_accuracy integer NOT NULL CHECK(seller_accuracy>0),
    seller_meetup integer NOT NULL CHECK(seller_meetup>0), buyer_fulfillment integer NOT NULL CHECK(buyer_fulfillment>0),
    buyer_meetup integer NOT NULL CHECK(buyer_meetup>0), rationale text NOT NULL
);
INSERT INTO trust_rule VALUES ('v1',2,2,40,35,25,60,40,'Beta(2,2) with role-specific weights. Approved T03 baseline.');
CREATE TABLE trust_active_rule(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),version text NOT NULL REFERENCES trust_rule);
INSERT INTO trust_active_rule VALUES(true,'v1');
CREATE TABLE trust_projection (
    subject_id uuid NOT NULL, role text NOT NULL, cutoff_day date NOT NULL, rule_version text NOT NULL REFERENCES trust_rule,
    watermark bigint NOT NULL, summary jsonb NOT NULL, PRIMARY KEY(subject_id,role,cutoff_day,rule_version,watermark)
);
CREATE INDEX trust_projection_current ON trust_projection(subject_id,role,rule_version,cutoff_day DESC,watermark DESC);

CREATE FUNCTION trust_apply_stream(p_source text, p_stream uuid) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE item trust_source; data jsonb; fact jsonb; mark bigint; account_key uuid; made_progress boolean;
BEGIN
    LOOP
        made_progress := false;
        FOR item IN SELECT s.* FROM trust_source s
          WHERE s.source=p_source AND s.stream_id=p_stream
            AND NOT EXISTS(SELECT FROM trust_applied a WHERE (a.source,a.event_id)=(s.source,s.event_id))
            AND (s.revision=1 OR EXISTS(
              SELECT FROM trust_source prev JOIN trust_applied a USING(source,event_id)
              WHERE prev.source=s.source AND prev.stream_id=s.stream_id AND prev.trade_id=s.trade_id
              AND prev.revision=s.revision-1 AND (s.previous_event_id IS NULL OR prev.event_id=s.previous_event_id)))
          ORDER BY s.revision,s.event_id
        LOOP
            data:=item.envelope;
            -- PostgreSQL sequences allocate before commit. Only evidence-bearing envelopes advance this
            -- transactional clock, so an earlier uncommitted correction cannot fall below an observed watermark.
            mark:=0;
            IF jsonb_array_length(data->'facts')>0 THEN
                UPDATE trust_clock SET watermark=watermark+1 WHERE singleton RETURNING watermark INTO mark;
            END IF;
            INSERT INTO trust_applied(source,event_id,watermark) VALUES(item.source,item.event_id,mark);
            FOR fact IN SELECT value FROM jsonb_array_elements(data->'facts') LOOP
                INSERT INTO trust_observation
                VALUES(item.source,item.event_id,item.trade_id,(fact->>'subject')::uuid,(fact->>'partner')::uuid,
                    fact->>'role',fact->>'dimension',fact->>'operation',(fact->>'value')::boolean,
                    (data->>'effectiveAt')::timestamptz,(data->>'actor')::uuid,(data->>'caseId')::uuid,
                    (data->>'evidenceId')::uuid,item.previous_event_id,(fact->>'meetingRevision')::bigint,
                    data->>'reason',data->>'rule',(data->>'cause')::uuid,sha256(convert_to(fact::text,'UTF8')));
            END LOOP;
            FOR account_key IN
                SELECT (value->>'subject')::uuid FROM jsonb_array_elements(data->'facts')
                UNION SELECT (value->>'partner')::uuid FROM jsonb_array_elements(data->'facts') WHERE value->>'operation'='ATTEST'
                ORDER BY 1
            LOOP
                INSERT INTO trust_dirty VALUES(account_key,mark)
                ON CONFLICT(subject_id) DO UPDATE SET watermark=greatest(trust_dirty.watermark,excluded.watermark);
            END LOOP;
            made_progress:=true;
        END LOOP;
        EXIT WHEN NOT made_progress;
    END LOOP;
END $$;

CREATE FUNCTION trust_deliver(body jsonb) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE s text:=body->>'source'; eid uuid:=(body->>'event')::uuid; stream uuid:=(body->>'stream')::uuid;
    digest bytea:=sha256(convert_to(body::text,'UTF8')); existing bytea;
BEGIN
    PERFORM pg_advisory_xact_lock_shared(902105,10);
    PERFORM pg_advisory_xact_lock(hashtextextended(stream::text,910));
    INSERT INTO trust_source(source,event_id,stream_id,revision,previous_event_id,trade_id,envelope,envelope_hash)
    VALUES(s,eid,stream,(body->>'revision')::bigint,(body->>'previous')::uuid,(body->>'trade')::uuid,body,digest)
    ON CONFLICT(source,event_id) DO NOTHING;
    SELECT envelope_hash INTO STRICT existing FROM trust_source WHERE source=s AND event_id=eid;
    IF existing<>digest THEN
        INSERT INTO trust_delivery_conflict VALUES(s,eid,digest,'ENVELOPE_MISMATCH',clock_timestamp()) ON CONFLICT DO NOTHING;
        RETURN 'QUARANTINED';
    END IF;
    PERFORM trust_apply_stream(s,stream);
    IF EXISTS(SELECT FROM trust_applied WHERE source=s AND event_id=eid) THEN RETURN 'APPLIED'; END IF;
    RETURN 'PENDING';
END $$;

CREATE FUNCTION trust_unit(subject uuid,partner uuid,side text,dim text,op text,val boolean)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
    SELECT jsonb_build_object('subject',subject,'partner',partner,'role',side,'dimension',dim,'operation',op,'value',val)
$$;

CREATE FUNCTION trust_trade_envelope(e trade_event) RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE t trade; facts jsonb:='[]'; attendance trade_attendance;
BEGIN
    SELECT * INTO STRICT t FROM trade WHERE id=e.trade_id;
    IF e.event_type='TradeCompleted.v1' AND t.origin='NATIVE' AND e.actor_id=t.buyer_id
       AND t.completion_basis='MUTUAL_RECEIPT' AND t.receipt_confirmed_at IS NOT NULL AND t.handoff_reported_at IS NOT NULL
       AND e.payload->>'reviewEligible'='true' AND EXISTS(SELECT FROM trade_event h WHERE h.trade_id=t.id
          AND h.actor_id=t.seller_id AND h.event_type='TradeHandoffReported.v1' AND h.aggregate_version<e.aggregate_version) THEN
        facts:=jsonb_build_array(trust_unit(t.buyer_id,t.seller_id,'BUYER','FULFILLMENT','COMPLETE',true),
                                 trust_unit(t.seller_id,t.buyer_id,'SELLER','FULFILLMENT','COMPLETE',true));
    ELSIF e.event_type='MeetingAttendanceAttested.v1' AND t.origin='NATIVE' THEN
        SELECT * INTO attendance FROM trade_attendance WHERE event_id=e.id AND trade_id=t.id AND attestor_id=e.actor_id;
        IF FOUND AND attendance.subject_id IN(t.buyer_id,t.seller_id) AND attendance.attestor_id IN(t.buyer_id,t.seller_id)
                 AND attendance.attestor_id<>attendance.subject_id THEN
            facts:=jsonb_build_array(trust_unit(attendance.subject_id,attendance.attestor_id,
                CASE WHEN attendance.subject_id=t.buyer_id THEN 'BUYER' ELSE 'SELLER' END,'MEETUP','ATTEST',
                attendance.outcome='PRESENT') || jsonb_build_object('meetingRevision',attendance.meeting_revision));
        END IF;
    END IF;
    RETURN jsonb_build_object('source','trade','event',e.id,'trade',t.id,'stream',t.id,'revision',e.aggregate_version,
        'facts',facts,'effectiveAt',e.occurred_at,'actor',e.actor_id,'cause',e.causation_id,'reason',e.event_type,
        'rule','v1','sourceDigest',encode(sha256(convert_to(to_jsonb(e)::text,'UTF8')),'hex'));
END $$;
CREATE FUNCTION trust_case_envelope(e trust_casework_event) RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE t trade; partner uuid; facts jsonb;
BEGIN
    SELECT * INTO STRICT t FROM trade WHERE id=e.trade_id;
    partner:=CASE WHEN e.subject_id=t.buyer_id THEN t.seller_id ELSE t.buyer_id END;
    facts:=jsonb_build_array(trust_unit(e.subject_id,partner,e.role,coalesce(e.dimension,'REVIEW'),
        e.kind,e.observed));
    RETURN jsonb_build_object('source','casework','event',e.id,'trade',e.trade_id,'stream',coalesce(e.case_id,e.review_id),
        'revision',e.revision,'previous',e.previous_event_id,'facts',facts,'effectiveAt',e.effective_at,
        'actor',e.actor_id,'caseId',e.case_id,'evidenceId',e.evidence_id,'cause',e.causation_id,'reason',e.reason_code,
        'rule',e.rule_version,'sourceDigest',encode(sha256(convert_to(to_jsonb(e)::text,'UTF8')),'hex'));
END $$;
CREATE FUNCTION trust_capture_trade() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN PERFORM trust_deliver(trust_trade_envelope(NEW)); RETURN NULL; END $$;
CREATE FUNCTION trust_capture_case() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN PERFORM trust_deliver(trust_case_envelope(NEW)); RETURN NULL; END $$;
CREATE CONSTRAINT TRIGGER trust_trade_committed AFTER INSERT ON trade_event DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION trust_capture_trade();
CREATE TRIGGER trust_case_committed AFTER INSERT ON trust_casework_event FOR EACH ROW EXECUTE FUNCTION trust_capture_case();

SELECT trust_deliver(trust_trade_envelope(e)) FROM trade_event e ORDER BY trade_id,aggregate_version,id;
SELECT trust_deliver(trust_case_envelope(e)) FROM trust_casework_event e ORDER BY recorded_at,revision,id;

CREATE FUNCTION trust_score(p_subject uuid,p_role text,p_day date,p_rule text,p_watermark bigint)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $$
WITH bounds AS (
    SELECT p_day::timestamp AT TIME ZONE 'UTC' AS stop, (p_day-365)::timestamp AT TIME ZONE 'UTC' AS start
), history AS MATERIALIZED (
    SELECT o.*,s.revision FROM trust_observation o JOIN trust_applied a USING(source,event_id)
    JOIN trust_source s USING(source,event_id)
    WHERE o.subject_id=p_subject AND o.role=p_role AND a.watermark<=p_watermark
), latest_case AS (
    SELECT DISTINCT ON(case_id) * FROM history WHERE case_id IS NOT NULL
    ORDER BY case_id,revision DESC
), adverse AS (
    SELECT * FROM latest_case WHERE operation='CASE_DECIDED' AND effective_at<(SELECT stop FROM bounds)
), completed AS (
    SELECT trade_id, max(effective_at) AS ended FROM history WHERE operation='COMPLETE' GROUP BY trade_id
), eligible AS (
    SELECT h.trade_id,h.partner_id,coalesce(c.ended,max(a.effective_at)) AS ended
    FROM history h LEFT JOIN completed c USING(trade_id) LEFT JOIN adverse a ON a.trade_id=h.trade_id
    GROUP BY h.trade_id,h.partner_id,c.ended
), observations AS (
    SELECT DISTINCT h.trade_id,h.dimension,true AS val FROM history h JOIN completed c USING(trade_id)
    WHERE h.effective_at<(SELECT stop FROM bounds)
      AND (h.operation='COMPLETE' OR (h.operation='REVIEW_RELEASED' AND h.observed AND h.dimension='AS_DESCRIBED')
        OR (h.operation='ATTEST' AND h.observed AND EXISTS (
          SELECT FROM trust_observation peer JOIN trust_applied pa USING(source,event_id)
          WHERE peer.trade_id=h.trade_id AND peer.subject_id=h.partner_id AND peer.partner_id=h.subject_id
          AND peer.meeting_revision=h.meeting_revision AND peer.operation='ATTEST' AND peer.observed
          AND pa.watermark<=p_watermark AND peer.effective_at<(SELECT stop FROM bounds))))
    UNION ALL SELECT a.trade_id,a.dimension,false FROM adverse a
), normalized AS (
    SELECT trade_id,dimension,bool_and(val) AS val FROM observations GROUP BY trade_id,dimension
), ranked AS (
    SELECT e.*,row_number() OVER(PARTITION BY partner_id ORDER BY ended DESC,trade_id DESC) AS partner_rank
    FROM eligible e,bounds b WHERE e.ended>=b.start AND e.ended<b.stop AND EXISTS(SELECT FROM normalized n WHERE n.trade_id=e.trade_id)
), sample AS (
    SELECT * FROM ranked WHERE partner_rank<=2
), dimensions AS (
    SELECT n.dimension,count(*) AS n,count(*) FILTER(WHERE val) AS positives
    FROM normalized n JOIN sample s USING(trade_id) GROUP BY n.dimension
), weighted AS (
    SELECT d.*, (d.positives+r.alpha)/(d.n+r.alpha+r.beta) AS posterior,
        CASE WHEN d.dimension='FULFILLMENT' THEN CASE WHEN p_role='BUYER' THEN r.buyer_fulfillment ELSE r.seller_fulfillment END
             WHEN d.dimension='AS_DESCRIBED' AND p_role='SELLER' THEN r.seller_accuracy
             WHEN d.dimension='MEETUP' THEN CASE WHEN p_role='BUYER' THEN r.buyer_meetup ELSE r.seller_meetup END END AS weight
    FROM dimensions d JOIN trust_rule r ON r.version=p_rule
), totals AS (
    SELECT count(*) AS eligible,count(DISTINCT partner_id) AS partners FROM sample
)
SELECT jsonb_build_object(
    'role',p_role,'asOf',p_day,'windowStart',p_day-365,'ruleVersion',p_rule,
    'verifiedTrades',(SELECT count(*) FROM completed,bounds WHERE ended<stop),
    'verifiedReviews',(SELECT count(*) FROM history,bounds WHERE operation='REVIEW_RELEASED' AND effective_at<stop),
    'eligibleTrades',eligible,'counterparties',partners,
    'score',CASE WHEN eligible>=5 AND partners>=3 THEN (SELECT round(100*sum(weight*posterior)/nullif(sum(weight),0))::integer FROM weighted) END,
    'strength',CASE WHEN eligible<5 OR partners<3 THEN 'INSUFFICIENT' WHEN eligible>=15 AND partners>=5 THEN 'MORE_HISTORY' ELSE 'LIMITED' END,
    'dimensions',coalesce((SELECT jsonb_agg(jsonb_build_object('dimension',dimension,'observations',n,'positives',positives,
       'raw',round(positives::numeric/n,4),'estimate',round(posterior,4),'weight',weight) ORDER BY dimension) FROM weighted),'[]'::jsonb))
FROM totals
$$;

CREATE FUNCTION trust_recompute(p_subject uuid,p_day date,p_version text,p_watermark bigint) RETURNS void LANGUAGE sql AS $$
    INSERT INTO trust_projection(subject_id,role,cutoff_day,rule_version,watermark,summary)
    SELECT p_subject,side,p_day,p_version,p_watermark,trust_score(p_subject,side,p_day,p_version,p_watermark)
    FROM (VALUES('BUYER'),('SELLER')) roles(side)
    ON CONFLICT(subject_id,role,cutoff_day,rule_version,watermark) DO NOTHING
$$;

-- Readers never serve an old numerator after an appeal or a half-rebuilt new rule.
CREATE VIEW trust_current AS
    SELECT DISTINCT ON(p.subject_id,p.role) p.subject_id,p.role,p.summary
    FROM trust_projection p JOIN trust_active_rule r ON r.version=p.rule_version
    WHERE p.cutoff_day=(statement_timestamp() AT TIME ZONE 'UTC')::date
      AND NOT EXISTS(SELECT FROM trust_dirty d WHERE d.subject_id=p.subject_id AND d.watermark>p.watermark)
    ORDER BY p.subject_id,p.role,p.watermark DESC;

CREATE FUNCTION trust_refresh() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE person record; today date:=(statement_timestamp() AT TIME ZONE 'UTC')::date; ver text; total integer:=0;
BEGIN
    PERFORM pg_advisory_xact_lock_shared(902105,10);
    SELECT version INTO STRICT ver FROM trust_active_rule;
    -- The projection is sparse. New members need no database rows until there is evidence.
    INSERT INTO trust_dirty(subject_id,watermark)
    SELECT o.subject_id,max(a.watermark) FROM trust_observation o JOIN trust_applied a USING(source,event_id)
    WHERE NOT EXISTS(SELECT FROM trust_projection p WHERE p.subject_id=o.subject_id AND p.rule_version=ver AND p.cutoff_day=today)
    GROUP BY o.subject_id ORDER BY o.subject_id LIMIT 100 ON CONFLICT DO NOTHING;
    FOR person IN SELECT * FROM trust_dirty ORDER BY subject_id LIMIT 100 FOR UPDATE SKIP LOCKED LOOP
        -- Bilateral meeting evidence depends on both envelopes. A projection always reads a common committed watermark.
        PERFORM trust_recompute(person.subject_id,today,ver,(SELECT watermark FROM trust_clock WHERE singleton));
        DELETE FROM trust_dirty WHERE subject_id=person.subject_id;
        total:=total+1;
    END LOOP;
    RETURN total;
END $$;

-- Build shadow results while the old rule remains visible. A successful transaction switches every subject together.
CREATE FUNCTION trust_rebuild(p_version text,p_activate boolean DEFAULT false) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE mark bigint; today date:=(statement_timestamp() AT TIME ZONE 'UTC')::date; person uuid;
BEGIN
    PERFORM pg_advisory_xact_lock(902105,10);
    IF NOT EXISTS(SELECT FROM trust_rule WHERE version=p_version) THEN RAISE EXCEPTION 'Unknown trust rule'; END IF;
    SELECT watermark INTO STRICT mark FROM trust_clock WHERE singleton;
    FOR person IN SELECT DISTINCT subject_id FROM trust_observation ORDER BY subject_id LOOP
        PERFORM trust_recompute(person,today,p_version,mark);
    END LOOP;
    IF EXISTS(SELECT FROM trust_projection p WHERE p.rule_version=p_version AND p.cutoff_day=today AND p.watermark=mark
       AND p.summary<>trust_score(p.subject_id,p.role,today,p_version,mark)) THEN RAISE EXCEPTION 'Shadow replay mismatch'; END IF;
    IF p_activate THEN
        UPDATE trust_active_rule SET version=p_version WHERE singleton;
        DELETE FROM trust_dirty;
    END IF;
    RETURN mark;
END $$;
SELECT trust_rebuild('v1',true);

DO $$
DECLARE app text:=current_database()||'_app';
BEGIN
    EXECUTE format('REVOKE ALL ON trust_clock,trust_source,trust_applied,trust_observation,trust_delivery_conflict,trust_dirty,trust_rule,trust_projection,trust_active_rule,trust_current FROM %I',app);
    EXECUTE format('GRANT SELECT ON trust_current,trust_active_rule TO %I',app);
    REVOKE EXECUTE ON FUNCTION trust_deliver(jsonb),trust_apply_stream(text,uuid),trust_recompute(uuid,date,text,bigint),
      trust_rebuild(text,boolean),trust_refresh(),trust_score(uuid,text,date,text,bigint),trust_trade_envelope(trade_event),
      trust_case_envelope(trust_casework_event),trust_capture_trade(),trust_capture_case() FROM PUBLIC;
    EXECUTE format('GRANT EXECUTE ON FUNCTION trust_refresh() TO %I',app);
END $$;

-- Authorize the account via the identity profile or visible listing before using this aggregate.
CREATE FUNCTION trust_summary(p_subject uuid,p_role text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
    SELECT coalesce((SELECT c.summary FROM trust_current c WHERE c.subject_id=p_subject AND c.role=p_role),
        (SELECT trust_score(p_subject,p_role,(statement_timestamp() AT TIME ZONE 'UTC')::date,r.version,k.watermark)
         FROM trust_active_rule r CROSS JOIN trust_clock k))
    WHERE p_role IN ('BUYER','SELLER')
$$;

CREATE FUNCTION trust_own_history(p_subject uuid,p_limit integer,p_before uuid DEFAULT NULL)
RETURNS TABLE(event_id uuid,role text,dimension text,reason text,effective_at timestamptz,
              rule_version text,case_id uuid,operation text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
    SELECT o.event_id,o.role,o.dimension,o.reason_code,o.effective_at,o.rule_version,o.case_id,o.operation
    FROM trust_observation o JOIN trust_applied a USING(source,event_id)
    WHERE o.subject_id=p_subject AND (p_before IS NULL OR a.watermark<(
        SELECT b.watermark FROM trust_applied b JOIN trust_observation cursor_row USING(source,event_id)
        WHERE cursor_row.subject_id=p_subject AND cursor_row.event_id=p_before LIMIT 1))
    ORDER BY a.watermark DESC LIMIT least(greatest(p_limit,1),101)
$$;
REVOKE EXECUTE ON FUNCTION trust_summary(uuid,text),trust_own_history(uuid,integer,uuid) FROM PUBLIC;
DO $$ BEGIN EXECUTE format('GRANT EXECUTE ON FUNCTION trust_summary(uuid,text),trust_own_history(uuid,integer,uuid) TO %I',current_database()||'_app'); END $$;
