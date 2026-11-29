-- The room tuple and its offer/trade bindings are established by V7.
ALTER TABLE deal_room
    ADD COLUMN head_sequence bigint NOT NULL DEFAULT 0 CHECK (head_sequence >= 0),
    ADD COLUMN last_message_at timestamptz;

CREATE INDEX room_buyer_list ON deal_room(buyer_id, created_at DESC, id DESC);
CREATE INDEX room_seller_list ON deal_room(seller_id, created_at DESC, id DESC);

CREATE TABLE room_member_state (
    room_id uuid NOT NULL REFERENCES deal_room(id),
    account_id uuid NOT NULL REFERENCES account(id),
    last_read_sequence bigint NOT NULL DEFAULT 0 CHECK (last_read_sequence >= 0),
    hidden_through_sequence bigint NOT NULL DEFAULT 0 CHECK (hidden_through_sequence >= 0),
    hidden_at timestamptz,
    PRIMARY KEY (room_id, account_id)
);

INSERT INTO room_member_state(room_id, account_id)
SELECT id, buyer_id FROM deal_room UNION ALL SELECT id, seller_id FROM deal_room;

CREATE FUNCTION communication_add_room_members() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
    INSERT INTO public.room_member_state(room_id, account_id)
    VALUES (NEW.id, NEW.buyer_id), (NEW.id, NEW.seller_id);
    RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION communication_add_room_members() FROM PUBLIC;

CREATE TRIGGER communication_room_members AFTER INSERT ON deal_room
    FOR EACH ROW EXECUTE FUNCTION communication_add_room_members();

CREATE TABLE room_media (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id uuid NOT NULL,
    owner_id uuid NOT NULL,
    command_key uuid NOT NULL,
    input_hash bytea NOT NULL CHECK (octet_length(input_hash) = 32),
    state text NOT NULL DEFAULT 'uploading' CHECK (state IN ('uploading','ready','attached','discarded')),
    source_bytes integer NOT NULL CHECK (source_bytes BETWEEN 1 AND 8388608),
    display_bytes integer CHECK (display_bytes BETWEEN 1 AND 4194304),
    thumbnail_bytes integer CHECK (thumbnail_bytes BETWEEN 1 AND 4194304),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at timestamptz NOT NULL DEFAULT clock_timestamp() + interval '10 minutes',
    cleared_at timestamptz,
    FOREIGN KEY (room_id, owner_id) REFERENCES room_member_state(room_id, account_id),
    UNIQUE (room_id, owner_id, id),
    UNIQUE (owner_id, command_key),
    CHECK (state NOT IN ('ready','attached') OR (display_bytes IS NOT NULL AND thumbnail_bytes IS NOT NULL)),
    CHECK (cleared_at IS NULL OR state = 'discarded')
);

CREATE INDEX room_media_owner ON room_media(owner_id, created_at);
CREATE INDEX room_media_cleanup ON room_media(state, expires_at) WHERE cleared_at IS NULL;

CREATE TABLE room_message (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id uuid NOT NULL,
    sequence bigint NOT NULL CHECK (sequence > 0),
    sender_id uuid NOT NULL,
    client_message_id uuid NOT NULL,
    text text CHECK (char_length(text) BETWEEN 1 AND 2000),
    attachment_id uuid UNIQUE,
    community_id uuid REFERENCES community(id),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    read_at timestamptz,
    redacted_at timestamptz,
    FOREIGN KEY (room_id, sender_id) REFERENCES room_member_state(room_id, account_id),
    FOREIGN KEY (room_id, sender_id, attachment_id) REFERENCES room_media(room_id, owner_id, id),
    UNIQUE (room_id, sequence),
    UNIQUE (sender_id, client_message_id),
    CHECK ((redacted_at IS NULL AND (text IS NOT NULL OR attachment_id IS NOT NULL)) OR
           (redacted_at IS NOT NULL AND text IS NULL AND attachment_id IS NULL))
);

CREATE INDEX room_message_sender_rate ON room_message(sender_id, created_at DESC);
CREATE INDEX room_message_unread ON room_message(room_id, sequence)
    WHERE read_at IS NULL AND redacted_at IS NULL;

CREATE TABLE communication_command (
    actor_id uuid NOT NULL REFERENCES account(id),
    family text NOT NULL CHECK (family IN ('room-start','room-hide','inbox-read','inbox-archive')),
    key uuid NOT NULL,
    resource_id uuid NOT NULL,
    expected_version bigint,
    result_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (actor_id, family, key)
);
CREATE INDEX communication_command_expiry ON communication_command(created_at);

-- A durable key keeps encrypted, actor-bound cursors usable across API restarts.
CREATE TABLE communication_cursor_key (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    key bytea NOT NULL DEFAULT (uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()))
        CHECK (octet_length(key) = 32)
);
INSERT INTO communication_cursor_key(singleton) VALUES (true);

CREATE TABLE recipient_stream (
    account_id uuid PRIMARY KEY REFERENCES account(id),
    head_sequence bigint NOT NULL DEFAULT 0 CHECK (head_sequence >= 0),
    retained_through bigint NOT NULL DEFAULT 0 CHECK (retained_through BETWEEN 0 AND head_sequence)
);

INSERT INTO recipient_stream(account_id) SELECT id FROM account;

CREATE FUNCTION communication_add_recipient() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO recipient_stream(account_id) VALUES (NEW.id);
    RETURN NEW;
END $$;

CREATE TRIGGER communication_recipient AFTER INSERT ON account
    FOR EACH ROW EXECUTE FUNCTION communication_add_recipient();

-- Trade and room writers lock every recipient in this order after taking their domain locks.
CREATE OR REPLACE FUNCTION trade_lock_event_recipients(recipients uuid[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    PERFORM s.account_id FROM recipient_stream s
    WHERE s.account_id = ANY($1) ORDER BY s.account_id FOR UPDATE;
END $$;

CREATE TABLE inbox_item (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    recipient_id uuid NOT NULL,
    event_id uuid NOT NULL,
    event_type text NOT NULL,
    room_id uuid NOT NULL,
    created_at timestamptz NOT NULL,
    read_at timestamptz,
    archived_at timestamptz,
    UNIQUE (recipient_id, event_id),
    FOREIGN KEY (room_id, recipient_id) REFERENCES room_member_state(room_id, account_id)
);

CREATE INDEX inbox_item_page ON inbox_item(recipient_id, created_at DESC, id DESC) WHERE archived_at IS NULL;
CREATE INDEX inbox_item_unread ON inbox_item(recipient_id) WHERE read_at IS NULL AND archived_at IS NULL;
CREATE INDEX inbox_item_expiry ON inbox_item(created_at);

CREATE TABLE recipient_change (
    account_id uuid NOT NULL REFERENCES recipient_stream(account_id),
    sequence bigint NOT NULL CHECK (sequence > 0),
    event_id uuid NOT NULL,
    event_type text NOT NULL,
    aggregate_type text NOT NULL CHECK (aggregate_type IN ('room','offer','trade','inbox')),
    aggregate_id uuid NOT NULL,
    aggregate_version bigint NOT NULL CHECK (aggregate_version >= 0),
    schema_version integer NOT NULL DEFAULT 1 CHECK (schema_version > 0),
    causation_id uuid,
    room_id uuid NOT NULL,
    message_sequence bigint CHECK (message_sequence > 0),
    inbox_id uuid REFERENCES inbox_item(id) ON DELETE SET NULL,
    occurred_at timestamptz NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (account_id, sequence),
    UNIQUE (account_id, event_id),
    FOREIGN KEY (room_id, account_id) REFERENCES room_member_state(room_id, account_id)
);

CREATE INDEX recipient_change_retention ON recipient_change(recorded_at, account_id, sequence);
CREATE INDEX recipient_change_inbox ON recipient_change(inbox_id) WHERE inbox_id IS NOT NULL;

CREATE TABLE communication_outbox (
    account_id uuid NOT NULL,
    sequence bigint NOT NULL,
    state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','dispatched','dead')),
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    lease_until timestamptz,
    lease_id uuid,
    delivered_at timestamptz,
    last_error text,
    PRIMARY KEY (account_id, sequence),
    FOREIGN KEY (account_id, sequence) REFERENCES recipient_change(account_id, sequence) ON DELETE CASCADE,
    CHECK ((lease_until IS NULL) = (lease_id IS NULL))
);
CREATE INDEX communication_outbox_pending ON communication_outbox(next_attempt_at, account_id, sequence)
    WHERE state = 'pending';

CREATE TABLE communication_outbox_audit (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    account_id uuid NOT NULL,
    sequence bigint NOT NULL,
    action text NOT NULL CHECK (action IN ('dead','replay')),
    actor text NOT NULL DEFAULT current_user,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE FUNCTION communication_replay_dead(target uuid, target_sequence bigint) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
    UPDATE communication_outbox SET state = 'pending', attempts = 0, next_attempt_at = clock_timestamp(),
        lease_id = NULL, lease_until = NULL, last_error = NULL
    WHERE account_id = target AND sequence = target_sequence AND state = 'dead';
    IF NOT FOUND THEN RETURN false; END IF;
    INSERT INTO communication_outbox_audit(account_id, sequence, action) VALUES (target, target_sequence, 'replay');
    RETURN true;
END $$;
REVOKE EXECUTE ON FUNCTION communication_replay_dead(uuid,bigint) FROM PUBLIC;

CREATE FUNCTION communication_write_change(
    recipient uuid, source_id uuid, kind text, aggregate_kind text, aggregate_key uuid, aggregate_rev bigint,
    causation uuid, room uuid, happened_at timestamptz, message_position bigint DEFAULT NULL,
    inbox uuid DEFAULT NULL
) RETURNS void LANGUAGE plpgsql AS $$
DECLARE next_sequence bigint;
BEGIN
    PERFORM trade_lock_event_recipients(ARRAY[recipient]);
    IF EXISTS (SELECT 1 FROM recipient_change WHERE account_id = recipient AND event_id = source_id) THEN
        RETURN;
    END IF;
    UPDATE recipient_stream SET head_sequence = head_sequence + 1 WHERE account_id = recipient
        RETURNING head_sequence INTO STRICT next_sequence;
    INSERT INTO recipient_change(account_id, sequence, event_id, event_type, aggregate_type, aggregate_id,
        aggregate_version, causation_id, room_id, message_sequence, inbox_id, occurred_at)
    VALUES (recipient, next_sequence, source_id, kind, aggregate_kind, aggregate_key, aggregate_rev, causation, room,
        message_position, inbox, happened_at);
    INSERT INTO communication_outbox(account_id, sequence) VALUES (recipient, next_sequence);
END $$;

CREATE FUNCTION communication_trade_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    target deal_room;
    aggregate_kind text;
    aggregate_key uuid;
    recipient uuid;
    item_id uuid;
BEGIN
    IF TG_TABLE_NAME = 'trade_event' THEN
        aggregate_kind := 'trade';
        aggregate_key := NEW.trade_id;
        SELECT r.* INTO target FROM trade t JOIN deal_room r ON r.id = t.room_id WHERE t.id = aggregate_key;
    ELSE
        aggregate_kind := 'offer';
        aggregate_key := NEW.offer_id;
        SELECT r.* INTO target FROM deal_offer o JOIN deal_room r ON r.id = o.room_id WHERE o.id = aggregate_key;
    END IF;

    -- Operations follow-ups and independently sealed statements have a separate audience.
    IF target.id IS NULL OR NEW.event_type = 'TradeCaseReviewDue.v1' THEN RETURN NEW; END IF;
    PERFORM trade_lock_event_recipients(ARRAY[target.buyer_id, target.seller_id]);
    FOR recipient IN
        SELECT a.id FROM account a WHERE a.id IN (target.buyer_id, target.seller_id) AND a.active
        ORDER BY a.id
    LOOP
        CONTINUE WHEN NEW.event_type = 'TradeReceiptReminder.v1' AND recipient <> target.buyer_id;
        CONTINUE WHEN NEW.event_type = 'MeetingAttendanceAttested.v1'
            AND recipient IS DISTINCT FROM NEW.actor_id;
        item_id := NULL;
        IF NEW.event_type NOT IN ('OfferSuperseded.v1','OfferAccepted.v1','MeetingAttendanceAttested.v1')
                AND (recipient IS DISTINCT FROM NEW.actor_id
                     OR NEW.event_type IN ('TradeReserved.v1','TradeCompleted.v1')) THEN
            INSERT INTO inbox_item(recipient_id, event_id, event_type, room_id, created_at)
            VALUES (recipient, NEW.id, NEW.event_type, target.id, NEW.occurred_at)
            ON CONFLICT (recipient_id, event_id) DO NOTHING
            RETURNING id INTO item_id;
        END IF;
        PERFORM communication_write_change(recipient, NEW.id, NEW.event_type, aggregate_kind, aggregate_key,
            NEW.aggregate_version, NEW.causation_id, target.id, NEW.occurred_at, NULL, item_id);
    END LOOP;
    RETURN NEW;
END $$;

CREATE TRIGGER communication_trade_audience AFTER INSERT ON trade_event
    FOR EACH ROW EXECUTE FUNCTION communication_trade_change();
CREATE TRIGGER communication_offer_audience AFTER INSERT ON deal_offer_event
    FOR EACH ROW EXECUTE FUNCTION communication_trade_change();

CREATE FUNCTION communication_room_readable(target deal_room, viewer uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT viewer IN (target.buyer_id, target.seller_id) AND EXISTS (
        SELECT 1 FROM account a JOIN listing l ON l.id = target.listing_id
        WHERE a.id = viewer AND a.active AND a.principal_kind = 'member' AND a.demo = l.demo)
$$;

CREATE FUNCTION communication_room_blocked(target deal_room) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM account_block b
        WHERE (b.blocker_id = target.buyer_id AND b.blocked_id = target.seller_id)
           OR (b.blocker_id = target.seller_id AND b.blocked_id = target.buyer_id))
$$;

CREATE FUNCTION communication_can_send(target deal_room) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM listing l
        JOIN account buyer ON buyer.id = target.buyer_id
        JOIN account seller ON seller.id = target.seller_id
        WHERE l.id = target.listing_id AND l.owner_id = target.seller_id
          AND buyer.active AND seller.active AND buyer.demo = l.demo AND seller.demo = l.demo
          AND buyer.principal_kind = 'member' AND seller.principal_kind = 'member'
          AND NOT communication_room_blocked(target) AND l.editorial = 'approved'
          AND (l.scope = 'public' OR (catalog_active_member(buyer.id, l.community_id)
                 AND catalog_active_member(seller.id, l.community_id)))
          AND (
              EXISTS (SELECT 1 FROM trade t WHERE t.room_id = target.id AND NOT t.dispute_hold AND NOT t.restriction_hold AND
                  (t.state = 'HANDOFF_REPORTED' OR
                   (t.state IN ('RESERVED','LEGACY_PENDING_CONFIRM') AND t.deadline > statement_timestamp())))
              OR (catalog_listing_visible(l, target.buyer_id, false)
                  AND NOT EXISTS (SELECT 1 FROM consumed_listing c WHERE c.listing_id = l.id) AND NOT EXISTS (
                  SELECT 1 FROM trade t WHERE t.listing_id = l.id
                    AND t.state IN ('RESERVED','LEGACY_PENDING_CONFIRM','HANDOFF_REPORTED','COMPLETED')))
          )
    )
$$;

CREATE FUNCTION communication_message_visible(
    item room_message, target deal_room, viewer uuid, hidden_through bigint
) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT item.room_id = target.id AND item.redacted_at IS NULL AND item.sequence > hidden_through
       AND (item.community_id IS NULL OR catalog_active_member(viewer, item.community_id))
       AND EXISTS (SELECT 1 FROM listing l WHERE l.id = target.listing_id
           AND (l.scope = 'public' OR catalog_active_member(viewer, l.community_id)))
$$;

CREATE FUNCTION communication_change_visible(change recipient_change) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM deal_room r JOIN room_member_state member ON member.room_id = r.id
            AND member.account_id = change.account_id
        WHERE r.id = change.room_id AND communication_room_readable(r, change.account_id)
          AND (change.aggregate_type <> 'inbox' OR EXISTS (
              SELECT 1 FROM inbox_item i WHERE i.id = change.inbox_id AND i.recipient_id = change.account_id))
          AND (change.message_sequence IS NULL OR EXISTS (
              SELECT 1 FROM room_message m WHERE m.room_id = r.id AND m.sequence = change.message_sequence
                  AND communication_message_visible(m, r, change.account_id, member.hidden_through_sequence)
                  AND (m.sender_id = change.account_id OR NOT communication_room_blocked(r))))
          AND (change.event_type <> 'RoomRead.v1' OR change.causation_id = change.account_id
                  OR NOT communication_room_blocked(r))
    )
$$;

-- Keep participant bindings, cursor keys and already recorded routing metadata immutable to the runtime.
DO $$
DECLARE app_role text := current_database() || '_app';
BEGIN
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON communication_cursor_key FROM %I', app_role);
    EXECUTE format('REVOKE UPDATE, DELETE ON deal_room FROM %I', app_role);
    EXECUTE format('GRANT UPDATE(head_sequence, last_message_at) ON deal_room TO %I', app_role);
    EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON room_member_state FROM %I', app_role);
    EXECUTE format('GRANT UPDATE(last_read_sequence, hidden_through_sequence, hidden_at) ON room_member_state TO %I', app_role);
    EXECUTE format('REVOKE UPDATE ON room_media, room_message FROM %I', app_role);
    EXECUTE format('GRANT UPDATE(state, display_bytes, thumbnail_bytes, expires_at, cleared_at) ON room_media TO %I', app_role);
    EXECUTE format('GRANT UPDATE(read_at, redacted_at, text, attachment_id) ON room_message TO %I', app_role);
    EXECUTE format('REVOKE UPDATE ON recipient_change FROM %I', app_role);
    EXECUTE format('REVOKE UPDATE, DELETE ON communication_outbox_audit FROM %I', app_role);
END $$;
