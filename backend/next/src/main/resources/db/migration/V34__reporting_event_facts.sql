ALTER TABLE catalog_publication
    ADD COLUMN report_seller_id uuid,
    ADD COLUMN report_demo boolean,
    ADD COLUMN report_scope text CHECK (report_scope IN ('public', 'campus')),
    ADD COLUMN report_community_id uuid,
    ADD CHECK (coalesce(report_scope = 'campus', false) = (report_community_id IS NOT NULL));

-- Historical publication IDs and times survive an edit. Only the same material revision
-- still proves its audience. Keep the unscoped record for its seller.
UPDATE catalog_publication p
SET report_seller_id = l.owner_id,
    report_demo = l.demo,
    report_scope = CASE WHEN p.material_revision = l.material_revision THEN l.scope END,
    report_community_id = CASE WHEN p.material_revision = l.material_revision AND l.scope = 'campus' THEN l.community_id END
FROM listing l
WHERE l.id = p.listing_id;

ALTER TABLE catalog_publication
    ALTER COLUMN report_seller_id SET NOT NULL,
    ALTER COLUMN report_demo SET NOT NULL;

CREATE FUNCTION reporting_capture_publication() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    SELECT l.owner_id, l.demo, l.scope, CASE WHEN l.scope = 'campus' THEN l.community_id END
    INTO NEW.report_seller_id, NEW.report_demo, NEW.report_scope, NEW.report_community_id
    FROM listing l
    WHERE l.id = NEW.listing_id AND l.material_revision = NEW.material_revision
        AND l.editorial = 'approved' AND l.published_at = NEW.published_at;
    IF NOT FOUND THEN
        RAISE check_violation USING MESSAGE = 'The publication does not match the approved listing revision';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER reporting_publication_audience BEFORE INSERT ON catalog_publication
    FOR EACH ROW EXECUTE FUNCTION reporting_capture_publication();

CREATE INDEX reporting_publication_seller_time
    ON catalog_publication(report_seller_id, published_at DESC, listing_id, material_revision);
CREATE INDEX reporting_publication_scope_time
    ON catalog_publication(report_demo, report_scope, report_community_id, published_at DESC)
    WHERE report_scope IS NOT NULL;

CREATE VIEW reporting_publication_fact AS
SELECT listing_id, material_revision, report_seller_id AS seller_id, report_demo AS demo,
    report_scope AS scope, report_community_id AS community_id, published_at AS occurred_at
FROM catalog_publication;

CREATE INDEX reporting_trade_event_source
    ON trade_event(trade_id, event_type, aggregate_version, id) INCLUDE (occurred_at)
    WHERE event_type IN ('TradeReserved.v1', 'TradeCompleted.v1');

-- Early native campus snapshots may lack a community ID. Such events retain their time and
-- seller for private reporting. Current listing terms never supply a historical audience.
CREATE VIEW reporting_trade_fact AS
SELECT t.id AS trade_id, t.listing_id, t.seller_id, realm.demo,
    CASE WHEN t.snapshot->>'scope' = 'public' THEN 'public'
         WHEN audience.community_id IS NOT NULL THEN 'campus' END AS scope,
    audience.community_id,
    accepted.occurred_at AS accepted_at, accepted.id AS acceptance_event_id,
    completed.occurred_at AS completed_at, completed.id AS completion_event_id
FROM trade t
CROSS JOIN instance_realm realm
CROSS JOIN LATERAL (SELECT CASE WHEN t.snapshot->>'scope' = 'campus'
    AND t.snapshot->>'communityId' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    THEN (t.snapshot->>'communityId')::uuid END AS community_id) audience
LEFT JOIN LATERAL (
    SELECT id, occurred_at FROM trade_event e
    WHERE e.trade_id = t.id AND e.event_type = 'TradeReserved.v1' AND isfinite(e.occurred_at)
    ORDER BY e.aggregate_version, e.id LIMIT 1
) accepted ON true
LEFT JOIN LATERAL (
    SELECT id, occurred_at FROM trade_event e
    WHERE e.trade_id = t.id AND e.event_type = 'TradeCompleted.v1' AND isfinite(e.occurred_at)
    ORDER BY e.aggregate_version, e.id LIMIT 1
) completed ON true
WHERE t.origin = 'NATIVE' AND (accepted.id IS NOT NULL OR completed.id IS NOT NULL);

DO $$
DECLARE
    runtime_role text := current_database() || '_app';
BEGIN
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON catalog_publication FROM %I', runtime_role);
    EXECUTE format('GRANT INSERT (listing_id, material_revision, published_at), UPDATE (processed_at) ON catalog_publication TO %I', runtime_role);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON reporting_publication_fact, reporting_trade_fact FROM %I', runtime_role);
END $$;
