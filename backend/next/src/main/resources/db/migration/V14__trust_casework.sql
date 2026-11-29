-- The signed trade events establish entitlement. A final state or a staff closure alone cannot do so.
CREATE VIEW trust_review_window AS
SELECT t.id AS trade_id, t.buyer_id, t.seller_id, c.occurred_at AS completed_at,
       c.occurred_at + interval '336 hours' AS deadline
FROM trade t JOIN trade_event c ON c.trade_id=t.id AND c.event_type='TradeCompleted.v1'
    AND c.actor_id=t.buyer_id AND c.payload->>'decisionBasis'='MUTUAL_RECEIPT'
WHERE t.origin='NATIVE' AND t.state='COMPLETED' AND t.completion_basis='MUTUAL_RECEIPT'
  AND t.handoff_reported_at IS NOT NULL AND t.receipt_confirmed_at IS NOT NULL
  AND EXISTS (SELECT FROM trade_event h WHERE h.trade_id=t.id AND h.event_type='TradeHandoffReported.v1'
      AND h.actor_id=t.seller_id AND h.aggregate_version<c.aggregate_version);

CREATE TABLE trust_review (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    trade_id uuid NOT NULL REFERENCES trade(id),
    author_id uuid NOT NULL REFERENCES account(id),
    subject_id uuid NOT NULL REFERENCES account(id),
    role text NOT NULL CHECK (role IN ('BUYER','SELLER')),
    revision bigint NOT NULL DEFAULT 1 CHECK (revision>0),
    released_at timestamptz,
    UNIQUE (trade_id,author_id),
    UNIQUE (trade_id,subject_id),
    UNIQUE (id,trade_id,subject_id,role),
    CHECK (subject_id<>author_id)
);
CREATE INDEX trust_review_due ON trust_review(trade_id) WHERE released_at IS NULL;
CREATE INDEX trust_review_public ON trust_review(subject_id,role,released_at DESC,id) WHERE released_at IS NOT NULL;
CREATE INDEX trust_review_author_history ON trust_review(author_id,released_at DESC,id) WHERE released_at IS NOT NULL;

CREATE TABLE trust_review_version (
    review_id uuid NOT NULL REFERENCES trust_review(id),
    revision bigint NOT NULL CHECK (revision>0),
    experience text NOT NULL CHECK (experience IN ('SMOOTH','MIXED','DIFFICULT')),
    description text NOT NULL CHECK (description IN ('AS_DISCLOSED','DISCREPANCY','NOT_ASSESSED')),
    note text CHECK (char_length(note) BETWEEN 1 AND 500),
    public_note boolean NOT NULL DEFAULT false CHECK (NOT public_note OR note IS NOT NULL),
    submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (review_id,revision)
);

CREATE TABLE trust_case (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    trade_id uuid NOT NULL REFERENCES trade(id),
    reporter_id uuid NOT NULL REFERENCES account(id),
    subject_id uuid NOT NULL REFERENCES account(id),
    role text NOT NULL CHECK (role IN ('BUYER','SELLER')),
    issue text NOT NULL CHECK (issue IN ('MISSED_MEETUP','MISDESCRIPTION','REFUSAL','REVIEW_CONTENT')),
    state text NOT NULL DEFAULT 'OPEN' CHECK (state IN ('OPEN','DECIDED','APPEALED','REOPENED')),
    version bigint NOT NULL DEFAULT 1 CHECK (version>0),
    assigned_to uuid REFERENCES account(id),
    assignment_purpose text NOT NULL DEFAULT 'trust-case' CHECK (assignment_purpose IN ('trust-case','trust-appeal')),
    assigned_until timestamptz,
    opened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    closed_at timestamptz,
    UNIQUE (trade_id,subject_id,issue),
    UNIQUE (id,trade_id,subject_id,role),
    CHECK (subject_id<>reporter_id AND assigned_to NOT IN (subject_id,reporter_id)),
    CHECK ((assigned_to IS NULL)=(assigned_until IS NULL)),
    CHECK ((state='DECIDED')=(closed_at IS NOT NULL))
);
CREATE INDEX trust_case_queue ON trust_case(state,opened_at,id);
-- A new allegation about the same exchange is evidence for its existing numerical case.
-- Reclassification goes through a linked correction, even if the primary dimension changes.
CREATE UNIQUE INDEX trust_case_one_incident ON trust_case(trade_id,subject_id) WHERE issue<>'REVIEW_CONTENT';
CREATE INDEX trust_case_reporter ON trust_case(reporter_id,opened_at DESC,id);
CREATE INDEX trust_case_subject ON trust_case(subject_id,opened_at DESC,id);

-- Accept original trade scope only. An older private snapshot must still match the captured material revision.
CREATE FUNCTION trust_case_grant(target trust_case, reviewer uuid, purpose text) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT FROM trade t JOIN listing l ON l.id=t.listing_id
        JOIN account a ON a.id=reviewer AND a.active AND a.demo=l.demo AND a.principal_kind='staff'
        JOIN staff_grant g ON g.account_id=a.id AND g.capability=purpose
          AND g.expires_at>statement_timestamp() AND g.revoked_at IS NULL
        WHERE t.id=target.trade_id AND reviewer NOT IN (t.buyer_id,t.seller_id)
          AND CASE t.snapshot->>'scope' WHEN 'public' THEN g.community_id IS NULL
              WHEN 'campus' THEN g.community_id::text=coalesce(t.snapshot->>'communityId',
                  CASE WHEN l.scope='campus' AND t.snapshot->>'listingRevision'=l.material_revision::text
                      THEN l.community_id::text END)
              ELSE false END)
$$;

CREATE TABLE trust_case_evidence (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id uuid NOT NULL REFERENCES trust_case(id),
    contributor_id uuid NOT NULL REFERENCES account(id),
    kind text NOT NULL CHECK (kind IN ('REPORT','APPEAL','ROOM_EXCERPT','RELEASED_REVIEW','TRADE_EVENT')),
    source_id uuid,
    source_actor_id uuid REFERENCES account(id),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (case_id,id),
    UNIQUE (case_id,kind,source_id),
    CHECK ((kind IN ('REPORT','APPEAL'))=(source_id IS NULL))
);
CREATE TABLE trust_evidence_content (
    evidence_id uuid PRIMARY KEY REFERENCES trust_case_evidence(id),
    excerpt text NOT NULL CHECK (char_length(excerpt) BETWEEN 1 AND 1000)
);
CREATE TABLE trust_case_custody (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id uuid NOT NULL REFERENCES trust_case(id),
    actor_id uuid NOT NULL REFERENCES account(id),
    action text NOT NULL CHECK (action IN ('DEPOSITED','ASSIGNED','READ','RULED','APPEALED')),
    purpose text NOT NULL CHECK (purpose IN ('REPORT','APPEAL','trust-case','trust-appeal')),
    evidence_id uuid,
    expires_at timestamptz,
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY (case_id,evidence_id) REFERENCES trust_case_evidence(case_id,id)
);
CREATE INDEX trust_case_custody_history ON trust_case_custody(case_id,occurred_at,id);

CREATE TABLE trust_case_ruling (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id uuid NOT NULL REFERENCES trust_case(id),
    revision bigint NOT NULL CHECK (revision>0),
    outcome text NOT NULL CHECK (outcome IN ('CONFIRM','DISMISS','UPHOLD','CORRECT','OVERTURN','REOPEN','REDACT')),
    actor_id uuid NOT NULL REFERENCES account(id),
    evidence_id uuid NOT NULL,
    reason text NOT NULL CHECK (char_length(reason) BETWEEN 8 AND 500),
    rule_version text NOT NULL,
    previous_id uuid,
    decided_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    causation_id uuid NOT NULL UNIQUE,
    UNIQUE (case_id,id),
    UNIQUE (case_id,revision),
    UNIQUE (previous_id),
    FOREIGN KEY (case_id,previous_id) REFERENCES trust_case_ruling(case_id,id),
    FOREIGN KEY (case_id,evidence_id) REFERENCES trust_case_evidence(case_id,id),
    CHECK ((revision=1)=(previous_id IS NULL))
);
CREATE TABLE trust_case_appeal (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id uuid NOT NULL REFERENCES trust_case(id),
    challenged_id uuid NOT NULL UNIQUE,
    evidence_id uuid NOT NULL,
    actor_id uuid NOT NULL REFERENCES account(id),
    opened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY (case_id,challenged_id) REFERENCES trust_case_ruling(case_id,id),
    FOREIGN KEY (case_id,evidence_id) REFERENCES trust_case_evidence(case_id,id)
);
CREATE FUNCTION trust_case_reviewer(target trust_case, reviewer uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT trust_case_grant(target,reviewer,target.assignment_purpose) AND
        (target.assignment_purpose<>'trust-appeal' OR reviewer IS DISTINCT FROM (
            SELECT r.actor_id FROM trust_case_appeal a JOIN trust_case_ruling r ON r.id=a.challenged_id
            WHERE a.case_id=target.id ORDER BY a.opened_at DESC,a.id DESC LIMIT 1))
$$;
CREATE TABLE trust_review_redaction (
    review_id uuid NOT NULL REFERENCES trust_review(id),
    ruling_id uuid PRIMARY KEY REFERENCES trust_case_ruling(id),
    hidden boolean NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX trust_review_moderation ON trust_review_redaction(review_id,recorded_at DESC);

-- A sealed submission never writes here. There is one ordered source chain per adjudicated case.
CREATE TABLE trust_casework_event (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind text NOT NULL CHECK (kind IN ('REVIEW_RELEASED','CASE_DECIDED','CASE_REVERSED')),
    trade_id uuid NOT NULL REFERENCES trade(id),
    subject_id uuid NOT NULL REFERENCES account(id),
    role text NOT NULL CHECK (role IN ('BUYER','SELLER')),
    dimension text CHECK (dimension IN ('FULFILLMENT','AS_DESCRIBED','MEETUP')),
    observed boolean,
    actor_id uuid NOT NULL REFERENCES account(id),
    case_id uuid REFERENCES trust_case(id),
    evidence_id uuid REFERENCES trust_case_evidence(id),
    review_id uuid UNIQUE REFERENCES trust_review(id),
    revision bigint NOT NULL CHECK (revision>0),
    previous_event_id uuid,
    effective_at timestamptz NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    rule_version text NOT NULL,
    reason_code text NOT NULL,
    causation_id uuid NOT NULL,
    UNIQUE (case_id,id),
    UNIQUE (case_id,revision),
    UNIQUE (previous_event_id),
    FOREIGN KEY (case_id,previous_event_id) REFERENCES trust_casework_event(case_id,id),
    FOREIGN KEY (case_id,evidence_id) REFERENCES trust_case_evidence(case_id,id),
    FOREIGN KEY (case_id,trade_id,subject_id,role) REFERENCES trust_case(id,trade_id,subject_id,role),
    FOREIGN KEY (review_id,trade_id,subject_id,role) REFERENCES trust_review(id,trade_id,subject_id,role),
    CHECK ((revision=1)=(previous_event_id IS NULL)),
    CHECK (dimension IS DISTINCT FROM 'AS_DESCRIBED' OR role='SELLER'),
    CHECK (CASE kind
      WHEN 'REVIEW_RELEASED' THEN case_id IS NULL AND evidence_id IS NULL AND review_id IS NOT NULL AND revision=1
        AND ((dimension IS NULL AND observed IS NULL) OR (dimension IS NOT DISTINCT FROM 'AS_DESCRIBED' AND observed IS TRUE))
      WHEN 'CASE_DECIDED' THEN case_id IS NOT NULL AND evidence_id IS NOT NULL AND review_id IS NULL
        AND dimension IS NOT NULL AND observed IS FALSE
      WHEN 'CASE_REVERSED' THEN case_id IS NOT NULL AND evidence_id IS NOT NULL AND review_id IS NULL
        AND previous_event_id IS NOT NULL AND dimension IS NOT NULL AND observed IS NULL END)
);

CREATE TABLE trust_case_command (
    actor_id uuid NOT NULL REFERENCES account(id),
    family text NOT NULL,
    key text NOT NULL,
    fingerprint bytea NOT NULL CHECK (octet_length(fingerprint)=32),
    result_id uuid NOT NULL,
    result_version bigint NOT NULL,
    result_state text NOT NULL,
    request_id uuid NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (actor_id,family,key)
);
CREATE INDEX trust_case_command_retention ON trust_case_command(created_at);
CREATE TABLE trust_risk_signal (
    trade_id uuid NOT NULL REFERENCES trade(id),
    kind text NOT NULL CHECK (kind IN ('REPEATED_PAIR','RECIPROCAL_EXCHANGES','SHARED_PARTNERS','REVIEW_BURST','POSSIBLE_RETALIATION')),
    expires_at timestamptz NOT NULL,
    PRIMARY KEY (trade_id,kind)
);
CREATE INDEX trust_risk_retention ON trust_risk_signal(expires_at);

CREATE FUNCTION trust_casework_prune() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
    DELETE FROM public.trust_evidence_content d WHERE evidence_id IN (
        SELECT ec.evidence_id FROM public.trust_evidence_content ec
        JOIN public.trust_case_evidence e ON e.id=ec.evidence_id JOIN public.trust_case c ON c.id=e.case_id
        WHERE c.closed_at<=clock_timestamp()-interval '2160 hours' ORDER BY c.closed_at LIMIT 256 FOR UPDATE OF ec,c SKIP LOCKED);
    DELETE FROM public.trust_case_custody WHERE id IN (SELECT a.id FROM public.trust_case_custody a
        JOIN public.trust_case c ON c.id=a.case_id WHERE c.closed_at<=clock_timestamp()-interval '1 year'
        AND a.occurred_at<=clock_timestamp()-interval '1 year' LIMIT 512 FOR UPDATE OF a,c SKIP LOCKED);
    DELETE FROM public.trust_case_command WHERE request_id IN (SELECT request_id FROM public.trust_case_command
        WHERE created_at<=clock_timestamp()-interval '720 hours' LIMIT 256 FOR UPDATE SKIP LOCKED);
    DELETE FROM public.trust_risk_signal WHERE (trade_id,kind) IN (SELECT trade_id,kind FROM public.trust_risk_signal
        WHERE expires_at<=clock_timestamp() LIMIT 256 FOR UPDATE SKIP LOCKED);
END $$;
REVOKE EXECUTE ON FUNCTION trust_casework_prune() FROM PUBLIC;
DO $$
DECLARE app_role text := current_database() || '_app';
BEGIN
    EXECUTE format('REVOKE UPDATE, DELETE ON trust_review, trust_review_version, trust_case, trust_case_evidence,
        trust_evidence_content, trust_case_custody, trust_case_ruling, trust_case_appeal, trust_review_redaction,
        trust_casework_event, trust_case_command, trust_risk_signal FROM %I',app_role);
    EXECUTE format('GRANT UPDATE(revision,released_at) ON trust_review TO %I',app_role);
    EXECUTE format('GRANT UPDATE(version,state,assigned_to,assigned_until,assignment_purpose,closed_at) ON trust_case TO %I',app_role);
    EXECUTE format('GRANT EXECUTE ON FUNCTION trust_casework_prune() TO %I',app_role);
END $$;
