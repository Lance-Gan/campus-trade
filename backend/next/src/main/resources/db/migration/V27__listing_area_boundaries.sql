-- One predicate covers discovery, direct detail, photos, favorites, and comparison for pre-existing listings.
CREATE OR REPLACE FUNCTION catalog_visible_listings(reader_id uuid, preview_demo boolean)
RETURNS SETOF listing LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT l.*
    FROM listing l JOIN account seller ON seller.id = l.owner_id AND seller.active AND seller.demo = l.demo
    WHERE l.editorial = 'approved' AND l.availability = 'listed' AND NOT l.reserved AND NOT l.sold
      AND NOT EXISTS (SELECT FROM pickup_zone z WHERE z.id=l.pickup_zone_id
          AND (z.demo<>l.demo OR (z.community_id IS NOT NULL AND (l.scope<>'campus' OR z.community_id IS DISTINCT FROM l.community_id))))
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


CREATE FUNCTION catalog_validate_publication_area() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.editorial IN ('approved','pending') AND EXISTS (SELECT FROM pickup_zone z WHERE z.id=NEW.pickup_zone_id AND (
        z.demo<>NEW.demo OR (z.community_id IS NOT NULL AND (NEW.scope<>'campus' OR z.community_id IS DISTINCT FROM NEW.community_id)))) THEN
        RAISE check_violation USING MESSAGE='Choose a pickup area available to the listing audience';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER catalog_publication_area BEFORE INSERT OR UPDATE OF scope,community_id,pickup_zone_id,editorial ON listing
FOR EACH ROW EXECUTE FUNCTION catalog_validate_publication_area();
