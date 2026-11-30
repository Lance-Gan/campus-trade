-- Retain V37's conservative accepted-manifest unit validation behind a read-only projection.
ALTER VIEW reporting_reuse_fact RENAME TO reporting_reuse_candidate;
CREATE VIEW reporting_reuse_fact AS
SELECT r.trade_id,r.seller_id,r.completed_at,r.item_count,r.demo
FROM reporting_reuse_candidate r JOIN trade t ON t.id=r.trade_id
WHERE EXISTS (
    SELECT FROM trade_event receipt
    JOIN trade_event handoff ON handoff.trade_id=receipt.trade_id AND handoff.aggregate_version<receipt.aggregate_version
    JOIN trade_event reservation ON reservation.trade_id=handoff.trade_id AND reservation.aggregate_version<handoff.aggregate_version
    WHERE receipt.trade_id=t.id AND receipt.event_type='TradeCompleted.v1' AND receipt.actor_id=t.buyer_id
      AND receipt.payload->>'decisionBasis'='MUTUAL_RECEIPT' AND receipt.occurred_at=t.receipt_confirmed_at
      AND handoff.event_type='TradeHandoffReported.v1' AND handoff.actor_id=t.seller_id
      AND handoff.occurred_at=t.handoff_reported_at
      AND reservation.event_type='TradeReserved.v1'
      -- Native reservations written before V7 have no recorded actor.
      AND (reservation.actor_id IS NULL OR reservation.actor_id IN (t.buyer_id,t.seller_id))
      AND reservation.occurred_at<=handoff.occurred_at
);
DO $$ BEGIN
    EXECUTE format('REVOKE ALL ON reporting_reuse_candidate FROM %I',current_database() || '_app');
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON reporting_reuse_fact FROM %I',current_database() || '_app');
END $$;
