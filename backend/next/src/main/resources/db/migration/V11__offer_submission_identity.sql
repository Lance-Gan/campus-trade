-- A rejected or expired proposal does not change the listing revision. Remember its
-- submission identity after the 30-day full-response receipt expires.
CREATE TABLE offer_submission (
    buyer_id uuid NOT NULL REFERENCES account(id),
    key_digest bytea NOT NULL CHECK (octet_length(key_digest) = 32),
    input_digest bytea NOT NULL CHECK (octet_length(input_digest) = 32),
    offer_id uuid NOT NULL UNIQUE REFERENCES deal_offer(id),
    request_id uuid NOT NULL,
    PRIMARY KEY (buyer_id, key_digest)
);

INSERT INTO offer_submission
SELECT actor_id, sha256(convert_to(key, 'UTF8')), sha256(convert_to(fingerprint, 'UTF8')), offer_id, request_id
FROM trade_command_receipt WHERE command = 'propose';

CREATE FUNCTION record_offer_submission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO offer_submission VALUES (NEW.actor_id, sha256(convert_to(NEW.key, 'UTF8')),
        sha256(convert_to(NEW.fingerprint, 'UTF8')), NEW.offer_id, NEW.request_id);
    RETURN NEW;
END $$;
CREATE TRIGGER record_offer_submission AFTER INSERT ON trade_command_receipt
    FOR EACH ROW WHEN (NEW.command = 'propose') EXECUTE FUNCTION record_offer_submission();

DO $$ BEGIN
    EXECUTE format('REVOKE UPDATE, DELETE ON offer_submission FROM %I', current_database() || '_app');
END $$;

CREATE FUNCTION trade_event_visible_to_participant(event_kind text, event_actor uuid, viewer uuid, buyer uuid)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
    SELECT trade_participant_event(event_kind)
       AND (event_kind <> 'MeetingAttendanceAttested.v1' OR event_actor = viewer)
       AND (event_kind <> 'TradeReceiptReminder.v1' OR viewer = buyer)
$$;
