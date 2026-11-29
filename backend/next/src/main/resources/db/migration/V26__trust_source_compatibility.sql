-- The transport predecessor orders the stream. The target identifies the ruling actually undone.
-- A prior delivery reconstitutes exactly the same canonical bytes after the schema extension.
CREATE OR REPLACE FUNCTION trust_case_envelope(e trust_casework_event) RETURNS jsonb LANGUAGE plpgsql STABLE SET TimeZone='UTC' AS $$
DECLARE t trade; partner uuid; facts jsonb;
BEGIN
    SELECT * INTO STRICT t FROM trade WHERE id=e.trade_id;
    partner:=CASE WHEN e.subject_id=t.buyer_id THEN t.seller_id ELSE t.buyer_id END;
    facts:=jsonb_build_array(trust_unit(e.subject_id,partner,e.role,coalesce(e.dimension,'REVIEW'),
        e.kind,e.observed));
    RETURN jsonb_build_object('source','casework','event',e.id,'trade',e.trade_id,'stream',coalesce(e.case_id,e.review_id),
        'revision',e.revision,'previous',e.previous_event_id,'facts',facts,'effectiveAt',e.effective_at,
        'actor',e.actor_id,'caseId',e.case_id,'evidenceId',e.evidence_id,'cause',e.causation_id,'reason',e.reason_code,
        'rule',e.rule_version,'sourceDigest',encode(sha256(convert_to((to_jsonb(e)-'target_event_id')::text,'UTF8')), 'hex')) || CASE WHEN e.target_event_id IS NOT NULL AND e.target_event_id IS DISTINCT FROM e.previous_event_id
        THEN jsonb_build_object('target',e.target_event_id) ELSE '{}'::jsonb END;
END $$;
CREATE OR REPLACE FUNCTION trust_apply_stream(p_source text, p_stream uuid) RETURNS void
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
END $$;

CREATE OR REPLACE VIEW trust_envelope_observations AS
SELECT s.source,s.event_id,s.trade_id,(f->>'subject')::uuid subject_id,(f->>'partner')::uuid partner_id,
    f->>'role' role,f->>'dimension' dimension,f->>'operation' operation,(f->>'value')::boolean observed,
    (s.envelope->>'effectiveAt')::timestamptz effective_at,(s.envelope->>'actor')::uuid actor_id,
    (s.envelope->>'caseId')::uuid case_id,(s.envelope->>'evidenceId')::uuid evidence_id,
    coalesce((s.envelope->>'target')::uuid,s.previous_event_id) target_id,(f->>'meetingRevision')::bigint meeting_revision,s.envelope->>'reason' reason_code,
    s.envelope->>'rule' rule_version,(s.envelope->>'cause')::uuid causation_id,sha256(convert_to(f::text,'UTF8')) payload_hash
FROM trust_source s JOIN trust_applied a USING(source,event_id)
CROSS JOIN LATERAL jsonb_array_elements(s.envelope->'facts') f;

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
    RETURN 'PENDING';
END $$;


-- Trade events of different types can legitimately share an aggregate version, such as a case
-- disposition and its trade transition. Re-admit any real events previously withheld by that guard.
SELECT trust_deliver(trust_trade_envelope(e)) FROM trade_event e WHERE NOT EXISTS (
    SELECT FROM trust_source s WHERE s.source='trade' AND s.event_id=e.id) ORDER BY trade_id,aggregate_version,id;
