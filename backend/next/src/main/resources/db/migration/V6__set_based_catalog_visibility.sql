CREATE FUNCTION catalog_active_affiliations()
RETURNS TABLE(account_id uuid, community_id uuid)
LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT m.account_id, m.community_id
    FROM membership m JOIN account a ON a.id = m.account_id
    JOIN community c ON c.id = m.community_id
    WHERE a.active AND a.demo = c.demo AND m.status = 'active'
      AND m.issued_at <= statement_timestamp() AND m.expires_at > statement_timestamp() AND m.revoked_at IS NULL
      AND ((c.demo AND m.evidence_class = 'demo_affiliation') OR
           (NOT c.demo AND m.evidence_class = 'institutional_affiliation'))
$$;

CREATE OR REPLACE FUNCTION catalog_active_member(subject uuid, target_community uuid) RETURNS boolean
LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT EXISTS (SELECT 1 FROM catalog_active_affiliations() m
                   WHERE m.account_id = subject AND m.community_id = target_community)
$$;

-- A single composable SELECT lets the query planner apply discovery filters to the listing indexes.
CREATE FUNCTION catalog_visible_listings(reader_id uuid, preview_demo boolean)
RETURNS SETOF listing LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT l.*
    FROM listing l JOIN account seller ON seller.id = l.owner_id AND seller.active AND seller.demo = l.demo
    WHERE l.editorial = 'approved' AND l.availability = 'listed' AND NOT l.reserved AND NOT l.sold
      AND (l.available_until IS NULL OR l.available_until > statement_timestamp())
      AND (reader_id IS NULL OR EXISTS (SELECT 1 FROM account reader WHERE reader.id = reader_id AND reader.active))
      AND NOT EXISTS (SELECT 1 FROM account_block b WHERE b.blocker_id = reader_id AND b.blocked_id = l.owner_id)
      AND NOT EXISTS (SELECT 1 FROM account_block b WHERE b.blocked_id = reader_id AND b.blocker_id = l.owner_id)
      AND (l.scope = 'public' OR (
          (l.owner_id, l.community_id) IN (SELECT m.account_id, m.community_id FROM catalog_active_affiliations() m)
          AND (l.community_id IN (SELECT m.community_id FROM catalog_active_affiliations() m WHERE m.account_id = reader_id)
               OR (reader_id IS NULL AND preview_demo AND l.demo AND l.preview_revision = l.material_revision
                   AND l.community_id IN (SELECT c.id FROM community c WHERE c.demo)))))
$$;

CREATE OR REPLACE FUNCTION catalog_listing_visible(item listing, viewer uuid, demo_preview boolean DEFAULT false) RETURNS boolean
LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT EXISTS (SELECT 1 FROM catalog_visible_listings(viewer, demo_preview) permitted WHERE permitted.id = item.id)
$$;

CREATE OR REPLACE FUNCTION listing_visible(target uuid, viewer uuid, demo_preview boolean DEFAULT false) RETURNS boolean
LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT EXISTS (SELECT 1 FROM catalog_visible_listings(viewer, demo_preview) permitted WHERE permitted.id = target)
$$;

-- Search indexes are read more frequently than listings change. Avoid warming requests against large pending lists.
ALTER INDEX listing_search_vector_idx SET (fastupdate = off);
ALTER INDEX listing_search_title_idx SET (fastupdate = off);
SELECT gin_clean_pending_list('listing_search_vector_idx');
SELECT gin_clean_pending_list('listing_search_title_idx');
