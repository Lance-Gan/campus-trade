CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE category (
    id text PRIMARY KEY,
    name text NOT NULL,
    attribute_fields jsonb NOT NULL DEFAULT '[]',
    display_order integer NOT NULL UNIQUE
);
INSERT INTO category(id, name, attribute_fields, display_order) VALUES
    ('textbooks', 'Textbooks', '[{"key":"isbn","label":"ISBN"},{"key":"course","label":"Course or subject"}]', 1),
    ('electronics', 'Electronics', '[{"key":"model","label":"Model"}]', 2),
    ('furniture', 'Furniture', '[{"key":"dimensions","label":"Dimensions"},{"key":"material","label":"Material"}]', 3),
    ('home', 'Home & living', '[{"key":"material","label":"Material"}]', 4),
    ('sports', 'Sport & outdoors', '[{"key":"size","label":"Size"}]', 5),
    ('clothing', 'Clothing', '[{"key":"size","label":"Size"}]', 6),
    ('other', 'Other', '[]', 7);

CREATE TABLE pickup_zone (
    id uuid PRIMARY KEY,
    name text NOT NULL,
    suburb text NOT NULL,
    latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    demo boolean NOT NULL DEFAULT false,
    community_id uuid REFERENCES community(id)
);

-- Public suburb-level areas are available to new ordinary accounts.
INSERT INTO pickup_zone(id, name, suburb, latitude, longitude) VALUES
    ('00000000-0000-4000-8000-000000000211', 'Carlton public pickup area', 'Carlton', -37.80, 144.97),
    ('00000000-0000-4000-8000-000000000212', 'Parkville public pickup area', 'Parkville', -37.79, 144.95),
    ('00000000-0000-4000-8000-000000000213', 'Fitzroy public pickup area', 'Fitzroy', -37.80, 144.98),
    ('00000000-0000-4000-8000-000000000214', 'Brunswick public pickup area', 'Brunswick', -37.77, 144.96);

CREATE TABLE listing (
    id uuid PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES account(id),
    community_id uuid REFERENCES community(id),
    scope text NOT NULL DEFAULT 'public' CHECK (scope IN ('public', 'campus')),
    editorial text NOT NULL DEFAULT 'draft' CHECK (editorial IN ('draft', 'pending', 'approved', 'rejected', 'hidden', 'removed')),
    availability text NOT NULL DEFAULT 'listed' CHECK (availability IN ('listed', 'off_shelf', 'archived')),
    reserved boolean NOT NULL DEFAULT false,
    sold boolean NOT NULL DEFAULT false CHECK (NOT (sold AND reserved)),
    revision bigint NOT NULL DEFAULT 1 CHECK (revision >= 1),
    material_revision bigint NOT NULL DEFAULT 1 CHECK (material_revision BETWEEN 1 AND revision),
    title text NOT NULL DEFAULT '' CHECK (char_length(title) <= 120),
    description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
    condition text CHECK (condition IN ('like-new', 'good', 'fair', 'for-parts')),
    defects text NOT NULL DEFAULT '' CHECK (char_length(defects) <= 1500),
    price_minor bigint CHECK (price_minor BETWEEN 0 AND 100000000),
    currency text NOT NULL DEFAULT 'AUD' CHECK (currency = 'AUD'),
    category_id text REFERENCES category(id),
    pickup_zone_id uuid REFERENCES pickup_zone(id),
    pickup_preference text NOT NULL DEFAULT 'flexible' CHECK (pickup_preference IN ('flexible', 'weekday', 'weekend')),
    available_until timestamptz,
    attributes jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(attributes) = 'object'),
    demo boolean NOT NULL,
    preview_revision bigint CHECK (preview_revision IS NULL OR (demo AND preview_revision BETWEEN 1 AND material_revision)),
    review_reason text,
    draft_create_key uuid,
    draft_create_hash bytea,
    published_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    search_title text GENERATED ALWAYS AS (lower(title)) STORED,
    search_isbn text GENERATED ALWAYS AS (upper(regexp_replace(COALESCE(attributes->>'isbn', ''), '[^0-9Xx]', '', 'g'))) STORED,
    search_vector tsvector GENERATED ALWAYS AS (
        setweight(to_tsvector('simple', title), 'A') ||
        setweight(to_tsvector('simple', COALESCE(category_id, '') || ' ' || COALESCE(attributes->>'course', '') ||
            ' ' || COALESCE(attributes->>'model', '') || ' ' || COALESCE(attributes->>'isbn', '')), 'B') ||
        setweight(to_tsvector('simple', description), 'D')
    ) STORED,
    CHECK (editorial = 'draft' OR scope = 'public' OR community_id IS NOT NULL),
    CHECK (editorial <> 'approved' OR published_at IS NOT NULL),
    UNIQUE (id, owner_id),
    UNIQUE (owner_id, draft_create_key)
);
CREATE INDEX listing_owner_idx ON listing(owner_id, updated_at DESC, id DESC);
CREATE INDEX listing_review_idx ON listing(editorial, community_id, updated_at, id);
CREATE INDEX listing_discovery_idx ON listing(scope, category_id, price_minor, published_at DESC, id DESC)
    WHERE editorial = 'approved' AND availability = 'listed' AND NOT reserved AND NOT sold;
CREATE INDEX listing_search_vector_idx ON listing USING gin(search_vector)
    WHERE editorial = 'approved' AND availability = 'listed' AND NOT reserved AND NOT sold;
CREATE INDEX listing_search_title_idx ON listing USING gin(search_title gin_trgm_ops)
    WHERE editorial = 'approved' AND availability = 'listed' AND NOT reserved AND NOT sold;
CREATE INDEX listing_isbn_idx ON listing(search_isbn) WHERE search_isbn <> '';

CREATE FUNCTION catalog_active_member(subject uuid, target_community uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM membership m
        JOIN account a ON a.id = m.account_id
        JOIN community c ON c.id = m.community_id
        WHERE m.account_id = subject AND m.community_id = target_community AND a.active AND a.demo = c.demo
          AND m.status = 'active' AND m.issued_at <= statement_timestamp()
          AND m.expires_at > statement_timestamp() AND m.revoked_at IS NULL
          AND ((c.demo AND m.evidence_class = 'demo_affiliation') OR
               (NOT c.demo AND m.evidence_class = 'institutional_affiliation'))
    )
$$;

CREATE FUNCTION catalog_listing_visible(item listing, viewer uuid, demo_preview boolean DEFAULT false) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT item.editorial = 'approved' AND item.availability = 'listed' AND NOT item.reserved AND NOT item.sold
       AND (item.available_until IS NULL OR item.available_until > statement_timestamp())
       AND EXISTS (SELECT 1 FROM account a WHERE a.id = item.owner_id AND a.active AND a.demo = item.demo)
       AND (viewer IS NULL OR EXISTS (SELECT 1 FROM account a WHERE a.id = viewer AND a.active))
       AND (viewer IS NULL OR NOT EXISTS (
           SELECT 1 FROM account_block b
           WHERE (b.blocker_id = viewer AND b.blocked_id = item.owner_id)
              OR (b.blocker_id = item.owner_id AND b.blocked_id = viewer)))
       AND (item.scope = 'public' OR (
           catalog_active_member(item.owner_id, item.community_id)
           AND (catalog_active_member(viewer, item.community_id) OR (
               viewer IS NULL AND demo_preview AND item.demo AND item.preview_revision = item.material_revision
               AND EXISTS (SELECT 1 FROM community c WHERE c.id = item.community_id AND c.demo)))))
$$;

CREATE FUNCTION listing_visible(target uuid, viewer uuid, demo_preview boolean DEFAULT false) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT COALESCE((SELECT catalog_listing_visible(l, viewer, demo_preview) FROM listing l WHERE l.id = target), false)
$$;

CREATE FUNCTION catalog_zone_distance(first_zone pickup_zone, second_zone pickup_zone) RETURNS double precision
LANGUAGE sql IMMUTABLE STRICT AS $$
    SELECT 6371 * 2 * asin(sqrt(LEAST(1,
               power(sin(radians(first_zone.latitude - second_zone.latitude) / 2), 2) +
               cos(radians(first_zone.latitude)) * cos(radians(second_zone.latitude)) *
               power(sin(radians(first_zone.longitude - second_zone.longitude) / 2), 2))))
$$;

CREATE FUNCTION catalog_staff_scope(subject uuid, target_community uuid, demo_listing boolean) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM staff_grant g JOIN account a ON a.id = g.account_id
        WHERE g.account_id = subject AND a.active AND a.demo = demo_listing AND a.principal_kind = 'staff'
          AND g.capability = 'listing-review' AND g.community_id IS NOT DISTINCT FROM target_community
          AND g.expires_at > statement_timestamp() AND g.revoked_at IS NULL
    )
$$;

CREATE TABLE listing_review_assignment (
    listing_id uuid PRIMARY KEY REFERENCES listing(id),
    staff_id uuid NOT NULL REFERENCES account(id),
    material_revision bigint NOT NULL,
    assigned_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    expires_at timestamptz NOT NULL
);

CREATE FUNCTION catalog_assigned_reviewer(item listing, viewer uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT item.owner_id <> viewer
       AND catalog_staff_scope(viewer, CASE WHEN item.scope = 'campus' THEN item.community_id END, item.demo)
       AND EXISTS (SELECT 1 FROM listing_review_assignment r WHERE r.listing_id = item.id AND r.staff_id = viewer
           AND r.material_revision = item.material_revision AND r.expires_at > statement_timestamp())
$$;

CREATE TABLE listing_review_action (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    listing_id uuid NOT NULL REFERENCES listing(id),
    staff_id uuid NOT NULL REFERENCES account(id),
    listing_revision bigint NOT NULL,
    action text NOT NULL CHECK (action IN ('assign', 'approve', 'reject', 'takedown')),
    reason text,
    created_at timestamptz NOT NULL DEFAULT statement_timestamp()
);

CREATE TABLE listing_media (
    id uuid PRIMARY KEY,
    listing_id uuid NOT NULL,
    owner_id uuid NOT NULL,
    purpose text NOT NULL DEFAULT 'listing-photo' CHECK (purpose = 'listing-photo'),
    command_key uuid NOT NULL,
    expected_revision bigint NOT NULL,
    input_hash bytea NOT NULL CHECK (octet_length(input_hash) = 32),
    original_bytes integer NOT NULL CHECK (original_bytes > 0),
    state text NOT NULL DEFAULT 'uploading' CHECK (state IN ('uploading', 'ready', 'discarded')),
    original_key text NOT NULL UNIQUE,
    display_key text NOT NULL UNIQUE,
    thumbnail_key text NOT NULL UNIQUE,
    display_bytes integer,
    thumbnail_bytes integer,
    width integer,
    height integer,
    original_cleared boolean NOT NULL DEFAULT false,
    response_revision bigint,
    created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    cleared_at timestamptz,
    FOREIGN KEY (listing_id, owner_id) REFERENCES listing(id, owner_id),
    UNIQUE (id, listing_id),
    UNIQUE (owner_id, command_key),
    CHECK (state <> 'ready' OR (display_bytes > 0 AND thumbnail_bytes > 0 AND width > 0 AND height > 0
        AND response_revision IS NOT NULL))
);
CREATE INDEX listing_media_cleanup_idx ON listing_media(created_at) WHERE cleared_at IS NULL;
CREATE INDEX listing_media_owner_rate_idx ON listing_media(owner_id, created_at DESC);

CREATE TABLE listing_photo (
    listing_id uuid NOT NULL REFERENCES listing(id),
    media_id uuid NOT NULL,
    position integer NOT NULL CHECK (position BETWEEN 0 AND 7),
    PRIMARY KEY (listing_id, media_id),
    FOREIGN KEY (media_id, listing_id) REFERENCES listing_media(id, listing_id),
    CONSTRAINT listing_photo_slot UNIQUE (listing_id, position) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE favorite (
    account_id uuid NOT NULL REFERENCES account(id),
    listing_id uuid NOT NULL REFERENCES listing(id),
    created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    PRIMARY KEY (account_id, listing_id)
);

CREATE TABLE viewed (
    listing_id uuid NOT NULL REFERENCES listing(id),
    viewer_id uuid NOT NULL REFERENCES account(id),
    created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    PRIMARY KEY (listing_id, viewer_id)
);

CREATE TABLE saved_search (
    id uuid PRIMARY KEY,
    account_id uuid NOT NULL REFERENCES account(id),
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
    scope text NOT NULL CHECK (scope IN ('explore', 'nearby', 'campus')),
    community_id uuid REFERENCES community(id),
    zone_id uuid REFERENCES pickup_zone(id),
    radius_km integer NOT NULL CHECK (radius_km BETWEEN 1 AND 50),
    query text NOT NULL,
    isbn text NOT NULL,
    category_id text REFERENCES category(id),
    condition text CHECK (condition IN ('like-new', 'good', 'fair', 'for-parts')),
    min_price bigint,
    max_price bigint,
    pickup_by timestamptz,
    sort text NOT NULL CHECK (sort IN ('relevance', 'newest', 'price-asc', 'price-desc')),
    opted_in_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    CHECK ((scope = 'campus') = (community_id IS NOT NULL))
);
CREATE INDEX saved_search_owner_idx ON saved_search(account_id, created_at DESC);

CREATE TABLE catalog_publication (
    listing_id uuid NOT NULL REFERENCES listing(id),
    material_revision bigint NOT NULL,
    published_at timestamptz NOT NULL,
    processed_at timestamptz,
    PRIMARY KEY (listing_id, material_revision)
);
CREATE INDEX catalog_publication_pending_idx ON catalog_publication(published_at) WHERE processed_at IS NULL;

CREATE TABLE search_alert (
    search_id uuid NOT NULL REFERENCES saved_search(id) ON DELETE CASCADE,
    listing_id uuid NOT NULL,
    material_revision bigint NOT NULL,
    created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    PRIMARY KEY (search_id, listing_id, material_revision),
    FOREIGN KEY (listing_id, material_revision) REFERENCES catalog_publication(listing_id, material_revision)
);
