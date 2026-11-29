-- A zone used as a radius origin or filter has the same access boundary as a displayed area.
CREATE FUNCTION catalog_zone_visible(z pickup_zone, viewer uuid, preview boolean) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT (viewer IS NULL OR EXISTS (SELECT FROM account a WHERE a.id=viewer AND a.active AND a.demo=z.demo))
      AND (z.community_id IS NULL OR catalog_active_member(viewer,z.community_id)
           OR (viewer IS NULL AND preview AND z.demo AND EXISTS (
               SELECT FROM listing l WHERE l.pickup_zone_id=z.id AND l.community_id=z.community_id AND l.scope='campus'
                 AND catalog_listing_visible(l,NULL,true))))
$$;

UPDATE category SET attribute_fields=attribute_fields || '[{"key":"semester","label":"Semester"}]'::jsonb
WHERE id='textbooks' AND NOT attribute_fields @> '[{"key":"semester"}]'::jsonb;
