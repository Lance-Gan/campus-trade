CREATE TABLE deal_room (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    listing_id uuid NOT NULL,
    buyer_id uuid NOT NULL REFERENCES account(id),
    seller_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY (listing_id, seller_id) REFERENCES listing(id, owner_id),
    UNIQUE (listing_id, buyer_id, seller_id),
    UNIQUE (id, listing_id, buyer_id, seller_id),
    CHECK (buyer_id <> seller_id)
);

INSERT INTO deal_room(listing_id, buyer_id, seller_id, created_at)
SELECT listing_id, buyer_id, seller_id, min(started_at)
FROM (
    SELECT listing_id, buyer_id, seller_id, created_at AS started_at FROM deal_offer
    UNION ALL
    SELECT listing_id, buyer_id, seller_id, reserved_at FROM trade
) prior
GROUP BY listing_id, buyer_id, seller_id;

ALTER TABLE deal_offer
    ADD COLUMN room_id uuid,
    ADD COLUMN predecessor_id uuid,
    ADD COLUMN offer_number bigint,
    ADD COLUMN proposer_side text NOT NULL DEFAULT 'BUYER' CHECK (proposer_side IN ('BUYER', 'SELLER')),
    ADD COLUMN offered_title text CHECK (char_length(offered_title) <= 120),
    DROP CONSTRAINT deal_offer_state_check,
    ADD CHECK (state IN ('OPEN', 'ACCEPTED', 'EXPIRED', 'ITEM_CHANGED', 'ITEM_CLAIMED',
                         'SUPERSEDED', 'WITHDRAWN', 'REJECTED'));

WITH positions AS (
    SELECT o.id, r.id AS room_id, row_number() OVER (PARTITION BY r.id ORDER BY o.created_at, o.id) AS offer_number
    FROM deal_offer o JOIN deal_room r USING (listing_id, buyer_id, seller_id)
)
UPDATE deal_offer o
SET room_id = p.room_id, offer_number = p.offer_number,
    offered_title = CASE WHEN o.listing_revision = l.material_revision THEN l.title END
FROM positions p, listing l
WHERE o.id = p.id AND l.id = o.listing_id;

ALTER TABLE deal_offer
    ALTER COLUMN room_id SET NOT NULL,
    ALTER COLUMN offer_number SET NOT NULL,
    ADD CHECK (offer_number > 0 AND revision > 0),
    ADD UNIQUE (id, room_id),
    ADD UNIQUE (room_id, offer_number),
    ADD UNIQUE (predecessor_id),
    ADD FOREIGN KEY (predecessor_id, room_id) REFERENCES deal_offer(id, room_id),
    ADD FOREIGN KEY (room_id, listing_id, buyer_id, seller_id)
        REFERENCES deal_room(id, listing_id, buyer_id, seller_id);

DROP INDEX one_open_offer_per_pair;
CREATE UNIQUE INDEX one_open_offer_per_room ON deal_offer(room_id) WHERE state = 'OPEN';
CREATE INDEX open_offer_expiry_idx ON deal_offer(expires_at, id) WHERE state = 'OPEN';
CREATE INDEX listing_open_offers_idx ON deal_offer(listing_id, id) WHERE state = 'OPEN';

ALTER TABLE trade
    ALTER COLUMN offer_id DROP NOT NULL,
    ADD COLUMN room_id uuid,
    ADD COLUMN version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    ADD COLUMN origin text NOT NULL DEFAULT 'NATIVE' CHECK (origin IN ('NATIVE', 'LEGACY')),
    ADD COLUMN hold_policy text NOT NULL DEFAULT 'native-v1',
    ADD COLUMN import_anchor timestamptz,
    ADD COLUMN import_reference text,
    ADD COLUMN dispute_hold boolean NOT NULL DEFAULT false,
    ADD COLUMN restriction_hold boolean NOT NULL DEFAULT false,
    ADD COLUMN buyer_alias text,
    ADD COLUMN seller_alias text,
    ADD COLUMN media_classification text CHECK (media_classification IN ('PUBLIC_LISTING', 'CAMPUS_LISTING', 'UNAVAILABLE')),
    ADD COLUMN handoff_reported_at timestamptz,
    ADD COLUMN receipt_confirmed_at timestamptz,
    ADD COLUMN completed_at timestamptz,
    ADD COLUMN completion_basis text CHECK (completion_basis IN ('MUTUAL_RECEIPT', 'CASE_DECISION')),
    ADD CHECK (jsonb_typeof(snapshot) = 'object'),
    ADD CHECK (isfinite(reserved_at) AND isfinite(deadline));

-- Keep the original T04 snapshot as written. Its event count gives its current aggregate version.
UPDATE trade t SET room_id = r.id,
    version = greatest(1, (SELECT count(*) FROM trade_event e WHERE e.trade_id = t.id))
FROM deal_room r WHERE (r.listing_id, r.buyer_id, r.seller_id) = (t.listing_id, t.buyer_id, t.seller_id);

ALTER TABLE trade
    ALTER COLUMN room_id SET NOT NULL,
    ADD FOREIGN KEY (room_id, listing_id, buyer_id, seller_id)
        REFERENCES deal_room(id, listing_id, buyer_id, seller_id),
    ADD FOREIGN KEY (offer_id, room_id) REFERENCES deal_offer(id, room_id),
    ADD CHECK ((origin = 'NATIVE' AND hold_policy = 'native-v1' AND import_anchor IS NULL AND import_reference IS NULL)
        OR (origin = 'LEGACY' AND hold_policy = 'legacy-import-v1' AND import_anchor IS NOT NULL
            AND import_reference IS NOT NULL AND offer_id IS NULL)),
    ADD CHECK (state <> 'LEGACY_PENDING_CONFIRM' OR origin = 'LEGACY'),
    ADD CHECK (deadline <= coalesce(import_anchor, reserved_at) + interval '168 hours'),
    ADD CHECK (NOT dispute_hold OR state IN ('LEGACY_PENDING_CONFIRM', 'RESERVED', 'HANDOFF_REPORTED')),
    ADD CHECK (NOT restriction_hold OR state IN ('LEGACY_PENDING_CONFIRM', 'RESERVED', 'HANDOFF_REPORTED'));

DROP INDEX due_reservations;
CREATE INDEX due_reservations ON trade(deadline, id)
    WHERE state IN ('RESERVED', 'LEGACY_PENDING_CONFIRM') AND NOT dispute_hold AND NOT restriction_hold;
CREATE INDEX trade_live_holds_idx ON trade(room_id, state)
    WHERE state IN ('RESERVED', 'LEGACY_PENDING_CONFIRM', 'HANDOFF_REPORTED');
CREATE INDEX trade_buyer_history_idx ON trade(buyer_id, reserved_at DESC, id DESC);
CREATE INDEX trade_seller_history_idx ON trade(seller_id, reserved_at DESC, id DESC);
ALTER TABLE consumed_listing DROP CONSTRAINT consumed_listing_listing_id_fkey;
INSERT INTO consumed_listing(listing_id)
SELECT listing_id FROM trade WHERE state = 'COMPLETED' ON CONFLICT DO NOTHING;

CREATE TABLE deal_offer_event (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    offer_id uuid NOT NULL REFERENCES deal_offer(id),
    event_type text NOT NULL,
    aggregate_version bigint NOT NULL CHECK (aggregate_version > 0),
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    actor_id uuid REFERENCES account(id),
    causation_id uuid,
    payload jsonb NOT NULL DEFAULT '{}',
    UNIQUE (offer_id, aggregate_version, event_type)
);

ALTER TABLE trade_event
    ADD COLUMN aggregate_version bigint,
    ADD COLUMN actor_id uuid REFERENCES account(id),
    ADD COLUMN causation_id uuid,
    ADD COLUMN event_key text,
    ADD COLUMN payload jsonb NOT NULL DEFAULT '{}',
    DROP CONSTRAINT trade_event_trade_id_event_type_key;
WITH versions AS (
    SELECT id, row_number() OVER (PARTITION BY trade_id ORDER BY occurred_at, id) AS version
    FROM trade_event
)
UPDATE trade_event e SET aggregate_version = v.version FROM versions v WHERE e.id = v.id;
ALTER TABLE trade_event
    ALTER COLUMN aggregate_version SET NOT NULL,
    ADD CHECK (aggregate_version > 0),
    ADD UNIQUE (trade_id, aggregate_version, event_type),
    ADD UNIQUE (trade_id, event_key);

ALTER TABLE trade_command_receipt
    ALTER COLUMN offer_id DROP NOT NULL,
    ADD COLUMN trade_id uuid REFERENCES trade(id),
    ADD COLUMN request_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    ADD CHECK (offer_id IS NOT NULL OR trade_id IS NOT NULL);
CREATE INDEX trade_receipt_retention_idx ON trade_command_receipt(created_at);

CREATE TABLE trade_meeting (
    trade_id uuid NOT NULL REFERENCES trade(id),
    revision bigint NOT NULL CHECK (revision > 0),
    proposer_side text NOT NULL CHECK (proposer_side IN ('BUYER','SELLER')),
    pickup_zone_id uuid NOT NULL REFERENCES pickup_zone(id),
    pickup_zone_name text NOT NULL,
    starts_at timestamptz NOT NULL,
    confirmation_deadline timestamptz NOT NULL CHECK (confirmation_deadline > starts_at),
    status text NOT NULL DEFAULT 'PROPOSED' CHECK (status IN ('PROPOSED','CONFIRMED','SUPERSEDED')),
    proposed_at timestamptz NOT NULL,
    confirmed_at timestamptz,
    PRIMARY KEY (trade_id, revision),
    CHECK (status <> 'CONFIRMED' OR confirmed_at IS NOT NULL)
);
CREATE UNIQUE INDEX trade_one_open_meeting ON trade_meeting(trade_id, status)
    WHERE status IN ('PROPOSED', 'CONFIRMED');

CREATE TABLE trade_attendance (
    trade_id uuid NOT NULL,
    meeting_revision bigint NOT NULL,
    attestor_id uuid NOT NULL REFERENCES account(id),
    subject_id uuid NOT NULL REFERENCES account(id),
    outcome text NOT NULL CHECK (outcome IN ('PRESENT', 'OTHER_ABSENT', 'UNABLE_TO_VERIFY')),
    event_id uuid NOT NULL UNIQUE REFERENCES trade_event(id),
    attested_at timestamptz NOT NULL,
    PRIMARY KEY (trade_id, meeting_revision, attestor_id),
    FOREIGN KEY (trade_id, meeting_revision) REFERENCES trade_meeting(trade_id, revision),
    CHECK (attestor_id <> subject_id)
);

CREATE TABLE trade_dispute (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    trade_id uuid NOT NULL REFERENCES trade(id),
    issue text NOT NULL CHECK (issue IN ('HANDOFF', 'ITEM_CONDITION', 'MEETUP', 'OTHER', 'ATTENDANCE_CONFLICT')),
    opened_by uuid REFERENCES account(id),
    state text NOT NULL DEFAULT 'OPEN' CHECK (state IN ('OPEN','RESOLVED')),
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    historical boolean NOT NULL,
    opened_at timestamptz NOT NULL,
    review_due_at timestamptz NOT NULL CHECK (review_due_at > opened_at),
    assigned_to uuid REFERENCES account(id),
    assigned_at timestamptz,
    CHECK ((assigned_to IS NULL) = (assigned_at IS NULL))
);
CREATE UNIQUE INDEX trade_one_dispute_per_issue ON trade_dispute(trade_id, issue) WHERE state = 'OPEN';
CREATE INDEX trade_dispute_queue_idx ON trade_dispute(review_due_at, id) WHERE state = 'OPEN';

CREATE TABLE trade_dispute_decision (
    dispute_id uuid PRIMARY KEY REFERENCES trade_dispute(id),
    decided_by uuid NOT NULL REFERENCES account(id),
    outcome text NOT NULL CHECK (outcome IN ('RECORD_ONLY','RESUME','COMPLETE','CANCEL')),
    basis text NOT NULL CHECK (basis IN ('DOCUMENTED_REVIEW','VERIFIED_HANDOFF','VERIFIED_RETURN','VERIFIED_NON_HANDOFF')),
    reason text NOT NULL CHECK (char_length(reason) BETWEEN 8 AND 500),
    evidence_note text NOT NULL CHECK (char_length(evidence_note) BETWEEN 8 AND 1000),
    new_deadline timestamptz,
    decided_at timestamptz NOT NULL,
    request_id uuid NOT NULL UNIQUE
);

CREATE TABLE trade_followup (
    trade_id uuid NOT NULL REFERENCES trade(id),
    kind text NOT NULL CHECK (kind IN ('UNACKNOWLEDGED_HANDOFF','LEGACY_REVIEW','RESTRICTION')),
    due_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (trade_id, kind)
);

CREATE TABLE trade_history_hidden (
    trade_id uuid NOT NULL REFERENCES trade(id),
    viewer_id uuid NOT NULL REFERENCES account(id),
    hidden_at timestamptz NOT NULL,
    PRIMARY KEY (trade_id, viewer_id)
);

-- Communication installs its sorted recipient stream lock in the following migration.
CREATE FUNCTION trade_lock_event_recipients(recipients uuid[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    RETURN;
END $$;

CREATE OR REPLACE FUNCTION close_stale_offers() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    affected uuid[];
    decided_at timestamptz;
BEGIN
    IF NEW.material_revision <> OLD.material_revision OR NEW.editorial <> 'approved'
        OR NEW.availability <> 'listed' THEN
        PERFORM id FROM deal_offer WHERE listing_id = NEW.id AND state = 'OPEN' ORDER BY id FOR UPDATE;
        SELECT array_agg(DISTINCT party) INTO affected
        FROM deal_offer CROSS JOIN LATERAL unnest(ARRAY[buyer_id, seller_id]) party
        WHERE listing_id = NEW.id AND state = 'OPEN';
        PERFORM trade_lock_event_recipients(affected);
        decided_at := clock_timestamp();
        WITH changed AS (
            UPDATE deal_offer
            SET state = CASE WHEN expires_at <= decided_at THEN 'EXPIRED' ELSE 'ITEM_CHANGED' END,
                revision = revision + 1
            WHERE listing_id = NEW.id AND state = 'OPEN'
            RETURNING id, revision, state
        )
        INSERT INTO deal_offer_event(offer_id, event_type, aggregate_version, occurred_at, payload)
        SELECT id, CASE state WHEN 'EXPIRED' THEN 'OfferExpired.v1' ELSE 'OfferItemChanged.v1' END,
               revision, decided_at, jsonb_build_object('state', state)
        FROM changed ORDER BY id;
    END IF;
    RETURN NEW;
END $$;

CREATE FUNCTION protect_trade_terms() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF (NEW.id, NEW.listing_id, NEW.buyer_id, NEW.seller_id, NEW.room_id, NEW.offer_id, NEW.snapshot, NEW.reserved_at,
        NEW.origin, NEW.hold_policy, NEW.import_anchor, NEW.import_reference, NEW.buyer_alias,
        NEW.seller_alias, NEW.media_classification)
       IS DISTINCT FROM
       (OLD.id, OLD.listing_id, OLD.buyer_id, OLD.seller_id, OLD.room_id, OLD.offer_id, OLD.snapshot, OLD.reserved_at,
        OLD.origin, OLD.hold_policy, OLD.import_anchor, OLD.import_reference, OLD.buyer_alias,
        OLD.seller_alias, OLD.media_classification) THEN
        RAISE check_violation USING MESSAGE = 'Trade terms are immutable';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER immutable_trade_terms BEFORE UPDATE ON trade FOR EACH ROW EXECUTE FUNCTION protect_trade_terms();

-- A completed listing stays consumed even after its personal trade records are erased.
CREATE FUNCTION trade_guard_claim() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND OLD.state IN ('CANCELLED','EXPIRED','COMPLETED') AND NEW.state <> OLD.state THEN
        RAISE check_violation USING MESSAGE = 'A terminal trade cannot be reopened';
    END IF;
    IF TG_OP = 'INSERT' AND NEW.state IN ('LEGACY_PENDING_CONFIRM','RESERVED','HANDOFF_REPORTED','COMPLETED') THEN
        PERFORM id FROM listing WHERE id = NEW.listing_id FOR UPDATE;
        IF EXISTS (SELECT 1 FROM consumed_listing WHERE listing_id = NEW.listing_id) THEN
            RAISE unique_violation USING MESSAGE = 'The listing was permanently consumed';
        END IF;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER enforce_trade_claim BEFORE INSERT OR UPDATE OF state ON trade
    FOR EACH ROW EXECUTE FUNCTION trade_guard_claim();

CREATE FUNCTION trade_record_consumption() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO consumed_listing(listing_id) VALUES (NEW.listing_id) ON CONFLICT DO NOTHING;
    RETURN NEW;
END $$;
CREATE TRIGGER record_completed_listing AFTER INSERT OR UPDATE OF state ON trade
    FOR EACH ROW WHEN (NEW.state = 'COMPLETED') EXECUTE FUNCTION trade_record_consumption();

CREATE FUNCTION trade_prune_receipts() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
    DELETE FROM public.trade_command_receipt
    WHERE (actor_id, command, key) IN (
        SELECT actor_id, command, key FROM public.trade_command_receipt
        WHERE created_at <= clock_timestamp() - interval '720 hours'
        ORDER BY created_at LIMIT 128 FOR UPDATE SKIP LOCKED
    )
$$;
CREATE FUNCTION trade_forget_expired_receipt(account_id uuid, family text, command_key text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
    DELETE FROM public.trade_command_receipt r WHERE r.actor_id = account_id AND r.command = family AND r.key = command_key
        AND r.created_at <= clock_timestamp() - interval '720 hours'
$$;
REVOKE EXECUTE ON FUNCTION trade_prune_receipts(), trade_forget_expired_receipt(uuid, text, text) FROM PUBLIC;

DO $$
DECLARE runtime_role text := current_database() || '_app';
BEGIN
    EXECUTE format('GRANT EXECUTE ON FUNCTION trade_prune_receipts(), trade_forget_expired_receipt(uuid, text, text) TO %I', runtime_role);
    EXECUTE format('REVOKE UPDATE, DELETE ON deal_offer_event, trade_attendance, trade_dispute_decision, trade_followup,
        trade_history_hidden FROM %I', runtime_role);
    EXECUTE format('REVOKE UPDATE, DELETE ON deal_offer FROM %I', runtime_role);
    EXECUTE format('GRANT UPDATE(state, revision) ON deal_offer TO %I', runtime_role);
    EXECUTE format('REVOKE DELETE ON trade FROM %I', runtime_role);
END $$;
