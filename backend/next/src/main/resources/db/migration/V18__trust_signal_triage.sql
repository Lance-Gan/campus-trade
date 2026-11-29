-- The private analyst queue has no write path to reputation, account access, discovery or trade state.
CREATE FUNCTION trust_trade_grant(trade_key uuid, reviewer uuid, purpose text) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT FROM trade t JOIN listing l ON l.id=t.listing_id
        JOIN account a ON a.id=reviewer AND a.active AND a.demo=l.demo AND a.principal_kind='staff'
        JOIN staff_grant g ON g.account_id=a.id AND g.capability=purpose
          AND g.expires_at>statement_timestamp() AND g.revoked_at IS NULL
        WHERE t.id=trade_key AND reviewer NOT IN (t.buyer_id,t.seller_id)
          AND CASE t.snapshot->>'scope' WHEN 'public' THEN g.community_id IS NULL
              WHEN 'campus' THEN g.community_id::text=coalesce(t.snapshot->>'communityId',
                  CASE WHEN l.scope='campus' AND t.snapshot->>'listingRevision'=l.material_revision::text
                      THEN l.community_id::text END)
              ELSE false END)
$$;
CREATE OR REPLACE FUNCTION trust_case_grant(target trust_case, reviewer uuid, purpose text) RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT trust_trade_grant(target.trade_id,reviewer,purpose) $$;

CREATE TABLE trust_signal_triage (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    trade_id uuid NOT NULL UNIQUE REFERENCES trade(id),
    review_until timestamptz NOT NULL,
    reviewed_by uuid REFERENCES account(id),
    reviewed_at timestamptz,
    disposition text CHECK (disposition IN ('MONITOR','CLEARED')),
    CHECK ((reviewed_at IS NULL)=(reviewed_by IS NULL) AND (reviewed_at IS NULL)=(disposition IS NULL))
);
CREATE INDEX trust_signal_duty ON trust_signal_triage(review_until,id) WHERE reviewed_at IS NULL;
INSERT INTO trust_signal_triage(trade_id,review_until)
SELECT trade_id,max(expires_at) FROM trust_risk_signal GROUP BY trade_id;
CREATE FUNCTION trust_flag_triage() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO trust_signal_triage(trade_id,review_until) VALUES (NEW.trade_id,NEW.expires_at)
    ON CONFLICT(trade_id) DO NOTHING;
    RETURN NEW;
END $$;
CREATE TRIGGER trust_signal_detected AFTER INSERT ON trust_risk_signal FOR EACH ROW EXECUTE FUNCTION trust_flag_triage();

CREATE FUNCTION trust_triage_prune() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
    DELETE FROM public.trust_signal_triage WHERE id IN (
        SELECT id FROM public.trust_signal_triage WHERE review_until<=statement_timestamp() LIMIT 256 FOR UPDATE SKIP LOCKED)
$$;
REVOKE EXECUTE ON FUNCTION trust_triage_prune() FROM PUBLIC;
DO $$
DECLARE app_role text := current_database() || '_app';
BEGIN
    EXECUTE format('REVOKE UPDATE,DELETE ON trust_signal_triage FROM %I',app_role);
    EXECUTE format('GRANT UPDATE(reviewed_by,reviewed_at,disposition) ON trust_signal_triage TO %I',app_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION trust_triage_prune() TO %I',app_role);
END $$;
