-- Authorize the zone set in the listing query so the planner can hash the small area catalogue.
CREATE OR REPLACE FUNCTION catalog_visible_listings(reader_id uuid, preview_demo boolean)
RETURNS SETOF listing LANGUAGE sql STABLE PARALLEL SAFE AS $$
    SELECT l.*
    FROM listing l JOIN account seller ON seller.id = l.owner_id AND seller.active AND seller.demo = l.demo
    LEFT JOIN pickup_zone z ON z.id=l.pickup_zone_id
    WHERE l.editorial = 'approved' AND l.availability = 'listed' AND NOT l.reserved AND NOT l.sold
      AND (z.id IS NULL OR (z.demo=l.demo AND (z.community_id IS NULL OR (l.scope='campus' AND z.community_id=l.community_id))))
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



CREATE OR REPLACE FUNCTION trust_summary(p_subject uuid,p_role text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE today date:=(statement_timestamp() AT TIME ZONE 'UTC')::date; active trust_rule; cached jsonb;
BEGIN
    IF p_role NOT IN ('BUYER','SELLER') THEN RETURN NULL; END IF;
    SELECT r.* INTO STRICT active FROM trust_rule r JOIN trust_active_rule a ON a.version=r.version;
    SELECT p.summary INTO cached FROM trust_projection p
    WHERE p.subject_id=p_subject AND p.role=p_role AND p.cutoff_day=today AND p.rule_version=active.version
      AND NOT EXISTS(SELECT FROM trust_dirty d WHERE d.subject_id=p_subject AND d.watermark>p.watermark)
    ORDER BY p.watermark DESC LIMIT 1;
    IF FOUND THEN RETURN cached; END IF;
    IF NOT EXISTS (SELECT FROM trust_observation WHERE subject_id=p_subject AND role=p_role) THEN
        RETURN jsonb_build_object('role',p_role,'asOf',today,'windowStart',today-365,'ruleVersion',active.version,
            'prior',jsonb_build_object('positive',active.alpha,'negative',active.beta),'verifiedTrades',0,'verifiedReviews',0,
            'eligibleTrades',0,'counterparties',0,'score',NULL,'strength','INSUFFICIENT','dimensions','[]'::jsonb);
    END IF;
    RETURN trust_score(p_subject,p_role,today,active.version,(SELECT watermark FROM trust_clock WHERE singleton));
END $$;
