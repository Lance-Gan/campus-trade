CREATE TABLE deal_offer (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    listing_id uuid NOT NULL REFERENCES listing,
    buyer_id uuid NOT NULL REFERENCES account,
    seller_id uuid NOT NULL REFERENCES account,
    listing_revision bigint NOT NULL,
    amount_minor bigint NOT NULL CHECK (amount_minor BETWEEN 0 AND 10000000000),
    currency text NOT NULL CHECK (currency = 'AUD'),
    state text NOT NULL CHECK (state IN ('OPEN','ACCEPTED','EXPIRED','ITEM_CHANGED','ITEM_CLAIMED')),
    revision bigint NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at timestamptz NOT NULL,
    CHECK (seller_id <> buyer_id)
);
CREATE UNIQUE INDEX one_open_offer_per_pair ON deal_offer(listing_id,buyer_id) WHERE state='OPEN';
CREATE INDEX buyer_offers ON deal_offer(buyer_id,created_at DESC,id);
CREATE INDEX seller_offers ON deal_offer(seller_id,created_at DESC,id);
CREATE TABLE trade (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    offer_id uuid NOT NULL UNIQUE REFERENCES deal_offer,
    listing_id uuid NOT NULL REFERENCES listing,
    buyer_id uuid NOT NULL REFERENCES account,
    seller_id uuid NOT NULL REFERENCES account,
    state text NOT NULL CHECK (state IN ('RESERVED','EXPIRED','CANCELLED','HANDOFF_REPORTED','COMPLETED','LEGACY_PENDING_CONFIRM')),
    snapshot jsonb NOT NULL,
    reserved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    deadline timestamptz NOT NULL,
    CHECK (buyer_id <> seller_id)
);
CREATE UNIQUE INDEX one_retained_claim ON trade(listing_id)
    WHERE state IN ('RESERVED','HANDOFF_REPORTED','COMPLETED','LEGACY_PENDING_CONFIRM');
CREATE INDEX due_reservations ON trade(deadline) WHERE state='RESERVED';
CREATE TABLE consumed_listing (listing_id uuid PRIMARY KEY REFERENCES listing);
CREATE TABLE trade_event (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    trade_id uuid NOT NULL REFERENCES trade,
    event_type text NOT NULL,
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (trade_id,event_type)
);
CREATE TABLE trade_command_receipt (
    actor_id uuid NOT NULL REFERENCES account,
    command text NOT NULL,
    key text NOT NULL,
    fingerprint text NOT NULL,
    response text NOT NULL,
    offer_id uuid NOT NULL REFERENCES deal_offer,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (actor_id,command,key)
);
CREATE FUNCTION close_stale_offers() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.material_revision <> OLD.material_revision OR NEW.editorial <> 'approved'
        OR NEW.availability <> 'listed' THEN
        UPDATE deal_offer SET state='ITEM_CHANGED', revision=revision+1
        WHERE listing_id=NEW.id AND state='OPEN';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER invalidate_listing_terms AFTER UPDATE OF material_revision,editorial,availability
    ON listing FOR EACH ROW EXECUTE FUNCTION close_stale_offers();
