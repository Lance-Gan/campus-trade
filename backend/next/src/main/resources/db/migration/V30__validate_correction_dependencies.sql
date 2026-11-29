-- Classify correction dependencies before recording any observation or private history entry.
CREATE FUNCTION trust_reversal_dependency(item trust_source) RETURNS text
LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public AS $$
DECLARE target trust_source; unit jsonb; target_id uuid;
BEGIN
    IF item.source<>'casework' THEN RETURN 'READY'; END IF;
    unit:=item.envelope->'facts'->0;
    IF unit->>'operation' IS DISTINCT FROM 'CASE_REVERSED' THEN RETURN 'READY'; END IF;
    target_id:=coalesce((item.envelope->>'target')::uuid,item.previous_event_id);
    SELECT * INTO target FROM trust_source s WHERE s.source='casework' AND s.event_id=target_id;
    IF NOT FOUND THEN RETURN 'PENDING'; END IF;
    IF target.stream_id<>item.stream_id OR target.trade_id<>item.trade_id OR target.revision>=item.revision
       OR target.envelope->>'caseId' IS DISTINCT FROM item.envelope->>'caseId'
       OR target.envelope->'facts'->0->>'operation' IS DISTINCT FROM 'CASE_DECIDED'
       OR target.envelope->'facts'->0->>'subject' IS DISTINCT FROM unit->>'subject'
       OR target.envelope->'facts'->0->>'role' IS DISTINCT FROM unit->>'role'
       OR target.envelope->'facts'->0->>'dimension' IS DISTINCT FROM unit->>'dimension' THEN
        RETURN 'INVALID';
    END IF;
    IF NOT EXISTS (SELECT FROM trust_applied a WHERE a.source='casework' AND a.event_id=target_id) THEN RETURN 'PENDING'; END IF;
    IF EXISTS (SELECT FROM trust_observation o WHERE o.source='casework' AND o.operation='CASE_REVERSED'
        AND o.target_id=target.event_id AND o.event_id<>item.event_id) THEN RETURN 'INVALID'; END IF;
    RETURN 'READY';
END $$;
REVOKE EXECUTE ON FUNCTION trust_reversal_dependency(trust_source) FROM PUBLIC;
CREATE OR REPLACE FUNCTION trust_apply_stream(p_source text, p_stream uuid) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE item trust_source; data jsonb; fact jsonb; mark bigint; account_key uuid; made_progress boolean;
BEGIN
    LOOP
        made_progress := false;
        FOR item IN SELECT s.* FROM trust_source s
          WHERE s.source=p_source AND s.stream_id=p_stream
            AND NOT EXISTS(SELECT FROM trust_applied a WHERE (a.source,a.event_id)=(s.source,s.event_id))
            AND trust_reversal_dependency(s)='READY'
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
                    (data->>'evidenceId')::uuid,coalesce((data->>'target')::uuid,item.previous_event_id),(fact->>'meetingRevision')::bigint,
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
    INSERT INTO trust_delivery_conflict(source,event_id,received_hash,reason)
    SELECT s.source,s.event_id,s.envelope_hash,'INVALID_REVERSAL_TARGET' FROM trust_source s
    WHERE s.source=p_source AND s.stream_id=p_stream
      AND NOT EXISTS (SELECT FROM trust_applied a WHERE a.source=s.source AND a.event_id=s.event_id)
      AND trust_reversal_dependency(s)='INVALID' ON CONFLICT DO NOTHING;
END $$;

CREATE OR REPLACE FUNCTION trust_deliver(body jsonb) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE s text:=body->>'source'; eid uuid:=(body->>'event')::uuid; stream uuid:=(body->>'stream')::uuid;
    digest bytea:=sha256(convert_to(body::text,'UTF8')); existing bytea;
BEGIN
    PERFORM pg_advisory_xact_lock_shared(902105,10);
    PERFORM pg_advisory_xact_lock(hashtextextended(stream::text,910));
    IF NOT EXISTS (SELECT FROM trust_source WHERE source=s AND event_id=eid) AND (
        EXISTS (SELECT FROM trust_source other WHERE other.source=s AND other.stream_id=stream AND
          ((s='casework' AND other.revision=(body->>'revision')::bigint) OR other.trade_id<>(body->>'trade')::uuid))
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
    IF EXISTS(SELECT FROM trust_delivery_conflict WHERE source=s AND event_id=eid AND received_hash=digest) THEN RETURN 'QUARANTINED'; END IF;
    RETURN 'PENDING';
END $$;
