-- The buyer and seller surfaces, proposal commands and opt-in digest use this same candidate set.
CREATE FUNCTION want_eligible_listings(p_request want_request, p_seller uuid DEFAULT NULL, p_listing uuid DEFAULT NULL)
RETURNS TABLE(listing_id uuid, listing_revision bigint, relevance integer, proximity_band integer,
              distance_km double precision, published_at timestamptz)
LANGUAGE sql STABLE AS $$
    WITH candidates AS (
        SELECT l.id, l.revision, l.published_at,
               CASE WHEN cardinality(p_request.category_ids)>0 THEN 10 ELSE 0 END +
               CASE WHEN btrim(p_request.keywords)='' THEN 0
                    WHEN l.search_title=lower(btrim(p_request.keywords)) THEN 4
                    WHEN l.search_isbn<>'' AND l.search_isbn=upper(regexp_replace(p_request.keywords,'[^0-9xX]','','g')) THEN 4
                    WHEN strpos(l.search_title,lower(btrim(p_request.keywords)))>0 THEN 3
                    ELSE 1 END AS relevance,
               CASE WHEN origin.id IS NOT NULL THEN catalog_zone_distance(z,origin)::double precision END AS distance
        FROM catalog_visible_listings(p_request.buyer_id,false) l
        JOIN account buyer ON buyer.id=p_request.buyer_id AND buyer.demo=l.demo
        JOIN account seller ON seller.id=l.owner_id AND seller.principal_kind='member' AND seller.active
        JOIN pickup_zone z ON z.id=l.pickup_zone_id AND z.demo=l.demo
        LEFT JOIN pickup_zone origin ON origin.id=p_request.radius_zone_id AND origin.demo=l.demo AND origin.community_id IS NULL
        WHERE want_request_active(p_request) AND l.owner_id<>p_request.buyer_id
          AND (p_seller IS NULL OR (l.owner_id=p_seller AND want_request_visible(p_request,p_seller)))
          AND (p_listing IS NULL OR l.id=p_listing)
          AND NOT EXISTS(SELECT FROM consumed_listing c WHERE c.listing_id=l.id)
          AND NOT EXISTS(SELECT FROM trade t WHERE t.listing_id=l.id AND t.state IN
            ('RESERVED','HANDOFF_REPORTED','COMPLETED','LEGACY_PENDING_CONFIRM'))
          AND ((l.scope='public' AND p_request.public_scope AND z.community_id IS NULL)
            OR (l.scope='campus' AND l.community_id=ANY(p_request.campus_ids)
                AND (z.community_id IS NULL OR z.community_id=l.community_id)))
          AND (cardinality(p_request.category_ids)=0 OR l.category_id=ANY(p_request.category_ids))
          AND l.condition=ANY(p_request.conditions)
          AND l.price_minor BETWEEN p_request.min_price_minor AND p_request.max_price_minor
          AND (btrim(p_request.keywords)='' OR l.search_vector @@ plainto_tsquery('simple',p_request.keywords)
               OR (l.search_isbn<>'' AND p_request.keywords ~* '^[0-9x][0-9x -]{8,27}$'
                   AND l.search_isbn=upper(regexp_replace(p_request.keywords,'[^0-9xX]','','g'))))
          AND (z.id=ANY(p_request.pickup_zone_ids) OR
               (origin.id IS NOT NULL AND catalog_zone_distance(z,origin)<=p_request.radius_km))
    )
    SELECT id, revision, relevance, CASE WHEN distance IS NULL OR distance<1 THEN 0
                                       WHEN distance<=5 THEN 1 WHEN distance<=15 THEN 2 ELSE 3 END,
           distance, published_at
    FROM candidates ORDER BY 3 DESC,4,6 DESC,1
$$;

ALTER TABLE saved_search ADD COLUMN radar_area uuid REFERENCES pickup_zone,
    ADD COLUMN semester text, ADD COLUMN minimum_score integer CHECK(minimum_score BETWEEN 0 AND 100),
    ADD COLUMN include_new boolean NOT NULL DEFAULT true;
CREATE FUNCTION trust_matches_filter(subject uuid,minimum integer,include_new boolean) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT coalesce((trust_summary(subject,'SELLER')->>'score')::integer>=minimum,include_new)
$$;
