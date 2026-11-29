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

ALTER FUNCTION trust_trade_envelope(trade_event) SET TimeZone='UTC';
ALTER FUNCTION trust_case_envelope(trust_casework_event) SET TimeZone='UTC';
-- Refresh cached results under the corrected interpretation before publishing this migration.
DELETE FROM trust_projection;
SELECT trust_rebuild((SELECT version FROM trust_active_rule),true);
