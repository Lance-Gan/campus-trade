-- Only the rule steward can verify or restore normalized evidence from the stored envelopes.
CREATE VIEW trust_envelope_observations AS
SELECT s.source,s.event_id,s.trade_id,(f->>'subject')::uuid subject_id,(f->>'partner')::uuid partner_id,
    f->>'role' role,f->>'dimension' dimension,f->>'operation' operation,(f->>'value')::boolean observed,
    (s.envelope->>'effectiveAt')::timestamptz effective_at,(s.envelope->>'actor')::uuid actor_id,
    (s.envelope->>'caseId')::uuid case_id,(s.envelope->>'evidenceId')::uuid evidence_id,
    s.previous_event_id target_id,(f->>'meetingRevision')::bigint meeting_revision,s.envelope->>'reason' reason_code,
    s.envelope->>'rule' rule_version,(s.envelope->>'cause')::uuid causation_id,sha256(convert_to(f::text,'UTF8')) payload_hash
FROM trust_source s JOIN trust_applied a USING(source,event_id)
CROSS JOIN LATERAL jsonb_array_elements(s.envelope->'facts') f;

CREATE FUNCTION trust_replay(p_version text,p_activate boolean DEFAULT false) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(902105,10);
    IF EXISTS (SELECT FROM trust_source WHERE envelope_hash<>sha256(convert_to(envelope::text,'UTF8'))) THEN
        RAISE EXCEPTION 'Source envelope integrity check failed';
    END IF;
    INSERT INTO trust_observation SELECT * FROM trust_envelope_observations ON CONFLICT DO NOTHING;
    IF EXISTS ((SELECT * FROM trust_observation EXCEPT ALL SELECT * FROM trust_envelope_observations)
               UNION ALL (SELECT * FROM trust_envelope_observations EXCEPT ALL SELECT * FROM trust_observation)) THEN
        RAISE EXCEPTION 'Normalized evidence differs from immutable envelopes';
    END IF;
    RETURN trust_rebuild(p_version,p_activate);
END $$;
REVOKE EXECUTE ON FUNCTION trust_replay(text,boolean) FROM PUBLIC;
DO $$ BEGIN EXECUTE format('REVOKE ALL ON trust_envelope_observations FROM %I',current_database()||'_app'); END $$;
CREATE OR REPLACE FUNCTION trust_deliver(body jsonb) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE s text:=body->>'source'; eid uuid:=(body->>'event')::uuid; stream uuid:=(body->>'stream')::uuid;
    digest bytea:=sha256(convert_to(body::text,'UTF8')); existing bytea;
BEGIN
    PERFORM pg_advisory_xact_lock_shared(902105,10);
    PERFORM pg_advisory_xact_lock(hashtextextended(stream::text,910));
    IF NOT EXISTS (SELECT FROM trust_source WHERE source=s AND event_id=eid) AND (
        EXISTS (SELECT FROM trust_source other WHERE other.source=s AND other.stream_id=stream AND
          (other.revision=(body->>'revision')::bigint OR other.trade_id<>(body->>'trade')::uuid))
        OR (s='casework' AND (((body->>'revision')::bigint=1)<>(body->>'previous' IS NULL)
            OR (body->>'previous')::uuid=eid OR EXISTS (
              SELECT FROM trust_source parent WHERE parent.source=s AND parent.event_id=(body->>'previous')::uuid
                AND (parent.stream_id<>stream OR parent.revision<>(body->>'revision')::bigint-1))))) THEN
        INSERT INTO trust_delivery_conflict VALUES(s,eid,digest,'STREAM_CONFLICT',clock_timestamp()) ON CONFLICT DO NOTHING;
        RETURN 'QUARANTINED';
    END IF;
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

CREATE OR REPLACE FUNCTION trust_score(p_subject uuid,p_role text,p_day date,p_rule text,p_watermark bigint)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $$
WITH bounds AS (
    SELECT p_day::timestamp AT TIME ZONE 'UTC' AS stop, (p_day-365)::timestamp AT TIME ZONE 'UTC' AS start
), history AS MATERIALIZED (
    SELECT o.*,s.revision FROM trust_observation o JOIN trust_applied a USING(source,event_id)
    JOIN trust_source s USING(source,event_id)
    WHERE o.subject_id=p_subject AND o.role=p_role AND a.watermark<=p_watermark
), adverse AS (
    -- A corrective ruling supersedes the preceding dimension. Reversing that ruling restores the
    -- newest earlier decision which was not itself reversed. An appeal never manufactures a positive.
    SELECT DISTINCT ON(h.case_id) h.* FROM history h,bounds b
    WHERE h.operation='CASE_DECIDED' AND h.effective_at<b.stop
      AND NOT EXISTS(SELECT FROM history reversal WHERE reversal.operation='CASE_REVERSED'
                     AND reversal.case_id=h.case_id AND reversal.target_id=h.event_id)
    ORDER BY h.case_id,h.revision DESC
), completed AS (
    SELECT trade_id, max(effective_at) AS ended FROM history WHERE operation='COMPLETE' AND effective_at<(SELECT stop FROM bounds) GROUP BY trade_id
), eligible AS (
    SELECT h.trade_id,h.partner_id,coalesce(c.ended,max(a.effective_at)) AS ended
    FROM history h LEFT JOIN completed c USING(trade_id) LEFT JOIN adverse a ON a.trade_id=h.trade_id
    GROUP BY h.trade_id,h.partner_id,c.ended
), observations AS (
    SELECT DISTINCT h.trade_id,h.dimension,true AS val FROM history h LEFT JOIN completed c USING(trade_id)
    WHERE h.effective_at<(SELECT stop FROM bounds)
      AND (h.operation='COMPLETE' OR (h.operation='REVIEW_RELEASED' AND c.trade_id IS NOT NULL AND h.observed AND h.dimension='AS_DESCRIBED')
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
    'prior',(SELECT jsonb_build_object('positive',alpha,'negative',beta) FROM trust_rule WHERE version=p_rule),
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


-- Enqueue aging once per UTC day. Incremental updates still enqueue subjects on every new observation.
CREATE TABLE trust_aging(singleton boolean PRIMARY KEY CHECK(singleton), last_enqueued date NOT NULL);
INSERT INTO trust_aging VALUES(true,'-infinity');
DO $$ BEGIN EXECUTE format('REVOKE ALL ON trust_aging FROM %I',current_database()||'_app'); END $$;
CREATE OR REPLACE FUNCTION trust_refresh() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE person record; today date:=(statement_timestamp() AT TIME ZONE 'UTC')::date; ver text; total integer:=0;
BEGIN
    PERFORM pg_advisory_xact_lock_shared(902105,10);
    SELECT version INTO STRICT ver FROM trust_active_rule;
    -- The projection is sparse. New members need no database rows until there is evidence.
    UPDATE trust_aging SET last_enqueued=today WHERE singleton AND last_enqueued<today;
    IF FOUND THEN
    INSERT INTO trust_dirty(subject_id,watermark)
    SELECT o.subject_id,max(a.watermark) FROM trust_observation o JOIN trust_applied a USING(source,event_id)
    WHERE NOT EXISTS(SELECT FROM trust_projection p WHERE p.subject_id=o.subject_id AND p.rule_version=ver AND p.cutoff_day=today)
    GROUP BY o.subject_id ORDER BY o.subject_id ON CONFLICT DO NOTHING;
    END IF;
    FOR person IN SELECT * FROM trust_dirty ORDER BY subject_id LIMIT 100 FOR UPDATE SKIP LOCKED LOOP
        -- Bilateral meeting evidence depends on both envelopes. A projection always reads a common committed watermark.
        PERFORM trust_recompute(person.subject_id,today,ver,(SELECT watermark FROM trust_clock WHERE singleton));
        DELETE FROM trust_dirty WHERE subject_id=person.subject_id;
        total:=total+1;
    END LOOP;
    RETURN total;
END $$;


DELETE FROM trust_projection;
SELECT trust_replay((SELECT version FROM trust_active_rule),true);
