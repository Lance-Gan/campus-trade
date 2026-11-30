-- A trade contributes its original accepted inventory once, following both participants' native confirmations.
CREATE VIEW reporting_reuse_fact AS
SELECT t.id AS trade_id, t.seller_id, t.completed_at, units.item_count, seller.demo
FROM trade t JOIN account seller ON seller.id=t.seller_id
CROSS JOIN LATERAL (SELECT CASE
    WHEN NOT (t.snapshot ? 'bundleItems') THEN 1
    WHEN jsonb_typeof(t.snapshot->'bundleItems')='array' THEN
        CASE WHEN jsonb_array_length(t.snapshot->'bundleItems') BETWEEN 2 AND 8
                  AND NOT EXISTS (SELECT FROM jsonb_array_elements(t.snapshot->'bundleItems') part
                        WHERE jsonb_typeof(part->'name') IS DISTINCT FROM 'string' OR btrim(part->>'name')=''
                           OR jsonb_typeof(part->'defects') IS DISTINCT FROM 'string' OR btrim(part->>'defects')='')
             THEN jsonb_array_length(t.snapshot->'bundleItems') END
    END AS item_count) units
WHERE t.origin='NATIVE' AND t.state='COMPLETED' AND t.completion_basis='MUTUAL_RECEIPT'
  AND t.handoff_reported_at IS NOT NULL AND t.receipt_confirmed_at>=t.handoff_reported_at
  AND t.completed_at=t.receipt_confirmed_at AND units.item_count IS NOT NULL;
DO $$ BEGIN
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON reporting_reuse_fact FROM %I',current_database() || '_app');
END $$;
