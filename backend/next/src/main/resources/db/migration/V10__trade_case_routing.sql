ALTER TABLE deal_offer ADD COLUMN terms text CHECK (char_length(terms) BETWEEN 1 AND 280);
ALTER TABLE trade_meeting ADD COLUMN superseded_at timestamptz CHECK (superseded_at IS NULL OR status='SUPERSEDED');

-- The duty desk remains accountable when a scoped operator is temporarily unavailable.
-- Duty ownership never grants access to private case evidence.
ALTER TABLE trade_dispute
    ADD COLUMN accountable_queue text NOT NULL DEFAULT 'trade-dispute-duty'
        CHECK (accountable_queue = 'trade-dispute-duty'),
    ADD COLUMN duty_owner_id uuid REFERENCES account(id);

CREATE TABLE trade_dispute_escalation (
    dispute_id uuid PRIMARY KEY REFERENCES trade_dispute(id),
    lead_queue text NOT NULL DEFAULT 'trade-dispute-lead' CHECK (lead_queue = 'trade-dispute-lead'),
    escalated_at timestamptz NOT NULL,
    lead_id uuid REFERENCES account(id),
    lead_assigned_at timestamptz,
    CHECK ((lead_id IS NULL) = (lead_assigned_at IS NULL)),
    CHECK (lead_assigned_at >= escalated_at)
);

CREATE TABLE trade_dispute_routing (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    dispute_id uuid NOT NULL REFERENCES trade_dispute(id),
    action text NOT NULL CHECK (action IN ('DUTY_ROUTED','ASSIGNED','ESCALATED','LEAD_ROUTED')),
    assignee_id uuid REFERENCES account(id),
    performed_by uuid REFERENCES account(id),
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX trade_dispute_routing_history ON trade_dispute_routing(dispute_id, occurred_at, id);

DO $$
DECLARE app_role text := current_database() || '_app';
BEGIN
    EXECUTE format('REVOKE UPDATE, DELETE ON trade_dispute_routing, trade_dispute_escalation FROM %I', app_role);
    EXECUTE format('GRANT UPDATE(lead_id, lead_assigned_at) ON trade_dispute_escalation TO %I', app_role);
END $$;

CREATE FUNCTION trade_participant_event(event_kind text) RETURNS boolean LANGUAGE sql IMMUTABLE STRICT AS $$
    SELECT event_kind IN (
        'TradeReserved.v1','TradeLegacyConfirmed.v1','TradeAppointmentProposed.v1','TradeAppointmentConfirmed.v1',
        'TradeCancelled.v1','TradeExpired.v1','TradeHandoffReported.v1','TradeReceiptReminder.v1','TradeCompleted.v1',
        'TradeDisputeOpened.v1','TradeDisputeResolved.v1','TradeQuarantined.v1','MeetingAttendanceAttested.v1'
    )
$$;
DROP TRIGGER communication_trade_audience ON trade_event;
CREATE TRIGGER communication_trade_audience AFTER INSERT ON trade_event
    FOR EACH ROW WHEN (trade_participant_event(NEW.event_type)) EXECUTE FUNCTION communication_trade_change();
