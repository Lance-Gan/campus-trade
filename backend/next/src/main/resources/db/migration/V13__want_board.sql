CREATE TABLE want_request (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    buyer_id uuid NOT NULL REFERENCES account(id),
    revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
    title text NOT NULL CHECK (char_length(title) BETWEEN 4 AND 100),
    keywords text NOT NULL DEFAULT '' CHECK (char_length(keywords) <= 120),
    category_ids text[] NOT NULL CHECK (cardinality(category_ids) <= 20 AND array_position(category_ids, NULL) IS NULL),
    min_price_minor bigint NOT NULL CHECK (min_price_minor BETWEEN 0 AND 100000000),
    max_price_minor bigint NOT NULL CHECK (max_price_minor BETWEEN min_price_minor AND 100000000),
    conditions text[] NOT NULL CHECK (cardinality(conditions) BETWEEN 1 AND 4 AND array_position(conditions, NULL) IS NULL
        AND conditions <@ ARRAY['like-new','good','fair','for-parts']),
    public_scope boolean NOT NULL,
    campus_ids uuid[] NOT NULL CHECK (cardinality(campus_ids) <= 20 AND array_position(campus_ids, NULL) IS NULL),
    pickup_zone_ids uuid[] NOT NULL CHECK (cardinality(pickup_zone_ids) <= 20 AND array_position(pickup_zone_ids, NULL) IS NULL),
    radius_zone_id uuid REFERENCES pickup_zone(id),
    radius_km integer,
    deadline timestamptz NOT NULL CHECK (isfinite(deadline)),
    alerts_enabled boolean NOT NULL DEFAULT false,
    next_digest_at timestamptz,
    closed_at timestamptz,
    create_key uuid NOT NULL,
    create_hash bytea NOT NULL CHECK (octet_length(create_hash) = 32),
    created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    UNIQUE (buyer_id, create_key),
    CHECK (btrim(keywords) <> '' OR cardinality(category_ids) > 0),
    CHECK (public_scope OR cardinality(campus_ids) > 0),
    CHECK ((radius_zone_id IS NULL AND radius_km IS NULL AND cardinality(pickup_zone_ids) > 0) OR
           (radius_zone_id IS NOT NULL AND radius_km IS NOT NULL AND radius_km BETWEEN 1 AND 30
                AND cardinality(pickup_zone_ids) = 0)),
    CHECK (next_digest_at IS NULL OR (alerts_enabled AND closed_at IS NULL))
);

CREATE INDEX want_request_owner ON want_request(buyer_id, updated_at DESC, id);
CREATE INDEX want_request_board ON want_request(updated_at DESC, id) WHERE closed_at IS NULL;
CREATE INDEX want_request_digest_due ON want_request(next_digest_at, id) WHERE next_digest_at IS NOT NULL;

CREATE FUNCTION want_request_active(target want_request) RETURNS boolean
LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT target.closed_at IS NULL AND target.deadline > statement_timestamp()
       AND EXISTS (SELECT 1 FROM account buyer WHERE buyer.id = target.buyer_id
                   AND buyer.active AND buyer.principal_kind = 'member')
$$;

CREATE FUNCTION want_request_visible(target want_request, seller_id uuid) RETURNS boolean
LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT want_request_active(target) AND seller_id <> target.buyer_id
       AND EXISTS (SELECT 1 FROM account seller JOIN account buyer ON buyer.id = target.buyer_id
                   WHERE seller.id = seller_id AND seller.active AND seller.principal_kind = 'member'
                     AND seller.demo = buyer.demo)
       AND NOT EXISTS (SELECT 1 FROM account_block b
                       WHERE (b.blocker_id = seller_id AND b.blocked_id = target.buyer_id)
                          OR (b.blocker_id = target.buyer_id AND b.blocked_id = seller_id))
       AND (target.public_scope OR EXISTS (
           SELECT 1 FROM unnest(target.campus_ids) AS allowed(id)
           WHERE catalog_active_member(target.buyer_id, allowed.id) AND catalog_active_member(seller_id, allowed.id)))
$$;

CREATE TABLE want_listing_proposal (
    request_id uuid NOT NULL REFERENCES want_request(id),
    request_revision bigint NOT NULL CHECK (request_revision > 0),
    listing_id uuid NOT NULL,
    listing_revision bigint NOT NULL CHECK (listing_revision > 0),
    seller_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    PRIMARY KEY (request_id, request_revision, listing_id, listing_revision),
    FOREIGN KEY (listing_id, seller_id) REFERENCES listing(id, owner_id)
);
CREATE INDEX want_listing_proposal_seller ON want_listing_proposal(seller_id, created_at DESC);

-- Use the published listing's current revision. Views and favourites do not change it, while withdrawing,
-- releasing a reservation, or republishing a listing changes whether that revision can be acted on.
CREATE TABLE want_match_alert (
    request_id uuid NOT NULL REFERENCES want_request(id),
    request_revision bigint NOT NULL CHECK (request_revision > 0),
    listing_id uuid NOT NULL REFERENCES listing(id),
    listing_revision bigint NOT NULL CHECK (listing_revision > 0),
    created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    PRIMARY KEY (request_id, listing_id, listing_revision)
);
CREATE INDEX want_match_alert_digest ON want_match_alert(request_id, created_at DESC);

DO $$
DECLARE app_role text := current_database() || '_app';
BEGIN
    EXECUTE format('REVOKE UPDATE, DELETE ON want_request FROM %I', app_role);
    EXECUTE format('GRANT UPDATE(revision, title, keywords, category_ids, min_price_minor, max_price_minor,
        conditions, public_scope, campus_ids, pickup_zone_ids, radius_zone_id, radius_km, deadline,
        alerts_enabled, next_digest_at, closed_at, updated_at) ON want_request TO %I', app_role);
    EXECUTE format('REVOKE UPDATE, DELETE ON want_listing_proposal, want_match_alert FROM %I', app_role);
END $$;
