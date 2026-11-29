-- Each raw attendance response belongs to its author. Only bilateral evidence contributes to the public dimension.
CREATE OR REPLACE FUNCTION trust_own_history(p_subject uuid,p_limit integer,p_before uuid DEFAULT NULL)
RETURNS TABLE(event_id uuid,role text,dimension text,reason text,effective_at timestamptz,
              rule_version text,case_id uuid,operation text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
    SELECT o.event_id,o.role,o.dimension,o.reason_code,o.effective_at,o.rule_version,o.case_id,o.operation
    FROM trust_observation o JOIN trust_applied a USING(source,event_id)
    WHERE o.subject_id=p_subject AND o.operation<>'ATTEST' AND (p_before IS NULL OR a.watermark<(
        SELECT b.watermark FROM trust_applied b JOIN trust_observation cursor_row USING(source,event_id)
        WHERE cursor_row.subject_id=p_subject AND cursor_row.operation<>'ATTEST' AND cursor_row.event_id=p_before LIMIT 1))
    ORDER BY a.watermark DESC LIMIT least(greatest(p_limit,1),101)
$$;
