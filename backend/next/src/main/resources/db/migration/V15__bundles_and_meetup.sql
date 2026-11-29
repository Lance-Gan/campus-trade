CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE listing ADD COLUMN kind text NOT NULL DEFAULT 'single' CHECK (kind IN ('single','bundle'));

CREATE TABLE catalog_inventory_item (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL REFERENCES account(id),
    name text CHECK (char_length(name) BETWEEN 1 AND 120),
    UNIQUE (id, owner_id)
);

-- An implicit item is anchored to its original single listing's ID. A named item
-- is reusable across the seller's successive representations.
CREATE UNIQUE INDEX owner_inventory_name ON catalog_inventory_item(owner_id, lower(name)) WHERE name IS NOT NULL;
CREATE INDEX owner_inventory_items ON catalog_inventory_item(owner_id, id);

CREATE TABLE listing_inventory (
    listing_id uuid NOT NULL,
    owner_id uuid NOT NULL,
    item_id uuid NOT NULL,
    position integer NOT NULL CHECK (position BETWEEN 0 AND 7),
    name text CHECK (char_length(name) BETWEEN 1 AND 120),
    defects text CHECK (char_length(defects) BETWEEN 1 AND 1500),
    photo_id uuid,
    active_during tstzrange,
    PRIMARY KEY (listing_id, item_id),
    UNIQUE (listing_id, position),
    FOREIGN KEY (listing_id, owner_id) REFERENCES listing(id, owner_id),
    FOREIGN KEY (item_id, owner_id) REFERENCES catalog_inventory_item(id, owner_id),
    FOREIGN KEY (listing_id, photo_id) REFERENCES listing_photo(listing_id, media_id) ON DELETE SET NULL (photo_id),
    CONSTRAINT listing_inventory_exclusive EXCLUDE USING gist (item_id WITH =, active_during WITH &&)
        WHERE (active_during IS NOT NULL)
);
CREATE INDEX listing_inventory_item ON listing_inventory(item_id, listing_id);

CREATE FUNCTION catalog_inventory_window(item listing, since timestamptz, now_at timestamptz)
RETURNS tstzrange LANGUAGE sql STABLE AS $$
    SELECT CASE
        WHEN item.sold OR item.reserved OR EXISTS (SELECT 1 FROM consumed_listing WHERE listing_id = item.id)
            THEN tstzrange(coalesce(since, now_at), NULL, '[)')
        WHEN item.editorial = 'approved' AND item.availability = 'listed'
             AND (item.available_until IS NULL OR item.available_until > now_at)
            THEN tstzrange(coalesce(since, now_at), item.available_until, '[)')
    END
$$;

INSERT INTO catalog_inventory_item(id, owner_id) SELECT id, owner_id FROM listing;
INSERT INTO listing_inventory(listing_id, owner_id, item_id, position, active_during)
SELECT id, owner_id, id, 0, catalog_inventory_window(l, published_at, statement_timestamp()) FROM listing l;

CREATE FUNCTION catalog_track_listing_inventory() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
    component uuid;
    decision_at timestamptz := clock_timestamp();
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.kind <> 'single' THEN RAISE check_violation USING MESSAGE = 'Start with a listing draft'; END IF;
        INSERT INTO catalog_inventory_item(id, owner_id) VALUES (NEW.id, NEW.owner_id);
        INSERT INTO listing_inventory(listing_id, owner_id, item_id, position, active_during)
            VALUES (NEW.id, NEW.owner_id, NEW.id, 0, catalog_inventory_window(NEW, NULL, decision_at));
        RETURN NEW;
    END IF;

    IF NEW.editorial IN ('approved', 'pending') AND (
        (NEW.kind = 'single' AND (SELECT count(*) FROM listing_inventory WHERE listing_id = NEW.id) <> 1)
        OR (NEW.kind = 'bundle' AND ((SELECT count(*) FROM listing_inventory WHERE listing_id = NEW.id) < 2
            OR EXISTS (SELECT 1 FROM listing_inventory i
                LEFT JOIN listing_media m ON m.id = i.photo_id AND m.listing_id = i.listing_id AND m.state = 'ready'
                WHERE i.listing_id = NEW.id AND (i.name IS NULL OR i.defects IS NULL OR m.id IS NULL))))) THEN
        RAISE check_violation USING MESSAGE = 'The listing needs a complete photo manifest';
    END IF;

    -- Acquire exclusion-index entries in the same order even when two bundles
    -- present their shared items in different orders.
    FOR component IN SELECT i.item_id FROM listing_inventory i WHERE i.listing_id = NEW.id ORDER BY i.item_id LOOP
        UPDATE listing_inventory i
           SET active_during = catalog_inventory_window(NEW, lower(i.active_during), decision_at)
         WHERE i.listing_id = NEW.id AND i.item_id = component;
    END LOOP;
    RETURN NEW;
END $$;

CREATE TRIGGER listing_inventory_create AFTER INSERT ON listing
    FOR EACH ROW EXECUTE FUNCTION catalog_track_listing_inventory();
CREATE TRIGGER listing_inventory_state AFTER UPDATE OF editorial, availability, available_until, reserved, sold, kind ON listing
    FOR EACH ROW WHEN ((OLD.editorial, OLD.availability, OLD.available_until, OLD.reserved, OLD.sold, OLD.kind)
        IS DISTINCT FROM (NEW.editorial, NEW.availability, NEW.available_until, NEW.reserved, NEW.sold, NEW.kind))
    EXECUTE FUNCTION catalog_track_listing_inventory();

CREATE FUNCTION catalog_check_inventory_edit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    target listing;
BEGIN
    SELECT * INTO STRICT target FROM listing
    WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.listing_id ELSE NEW.listing_id END FOR UPDATE;
    -- The listing insert trigger installs the default unit for direct imports as
    -- well as for Studio-created drafts.
    IF TG_OP = 'INSERT' AND pg_trigger_depth() > 1 AND NEW.item_id = target.id
        AND NEW.position = 0 AND NEW.photo_id IS NULL THEN
        RETURN NEW;
    END IF;
    IF target.editorial <> 'draft' OR target.reserved OR target.sold OR
        EXISTS (SELECT 1 FROM consumed_listing WHERE listing_id = target.id) THEN
        RAISE check_violation USING MESSAGE = 'The inventory manifest cannot be edited in this listing state';
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER listing_inventory_edit BEFORE INSERT OR DELETE OR UPDATE OF name, defects, photo_id, owner_id, position, item_id ON listing_inventory
    FOR EACH ROW EXECUTE FUNCTION catalog_check_inventory_edit();

CREATE TABLE trade_meeting_reminder (
    trade_id uuid NOT NULL,
    meeting_revision bigint NOT NULL,
    recipient_id uuid NOT NULL REFERENCES account(id),
    kind text NOT NULL DEFAULT 'ONE_HOUR' CHECK (kind = 'ONE_HOUR'),
    opted_in_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    permission_until timestamptz,
    cancelled_at timestamptz,
    event_id uuid UNIQUE,
    PRIMARY KEY (trade_id, meeting_revision, recipient_id, kind),
    FOREIGN KEY (trade_id, meeting_revision) REFERENCES trade_meeting(trade_id, revision) ON DELETE CASCADE
);
CREATE INDEX trade_meeting_reminder_due ON trade_meeting(starts_at, trade_id, revision) WHERE status = 'CONFIRMED';

CREATE FUNCTION trade_meeting_reminder_permitted(target trade, room deal_room)
RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT target.room_id = room.id AND target.state = 'RESERVED'
      AND NOT target.dispute_hold AND NOT target.restriction_hold AND target.deadline > statement_timestamp()
      AND communication_can_send(room)
$$;

-- Revocation persists across unblock, account reactivation and later renewals.
-- Natural membership expiry is also bounded by the opt-in's permission_until.
CREATE FUNCTION cancel_unauthorized_meeting_reminders() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_TABLE_NAME = 'account_block' THEN
        UPDATE trade_meeting_reminder p SET cancelled_at = statement_timestamp()
         FROM trade t WHERE p.trade_id = t.id AND p.cancelled_at IS NULL
           AND ((t.buyer_id = NEW.blocker_id AND t.seller_id = NEW.blocked_id)
             OR (t.seller_id = NEW.blocker_id AND t.buyer_id = NEW.blocked_id));
    ELSIF TG_TABLE_NAME = 'account' THEN
        UPDATE trade_meeting_reminder p SET cancelled_at = statement_timestamp()
         FROM trade t WHERE p.trade_id = t.id AND p.cancelled_at IS NULL
           AND OLD.id IN (t.buyer_id, t.seller_id);
    ELSE
        UPDATE trade_meeting_reminder p SET cancelled_at = statement_timestamp()
         FROM trade t JOIN listing l ON l.id = t.listing_id
         WHERE p.trade_id = t.id AND p.cancelled_at IS NULL AND l.scope = 'campus'
           AND l.community_id = OLD.community_id AND OLD.account_id IN (t.buyer_id, t.seller_id);
    END IF;
    RETURN NULL;
END $$;

CREATE TRIGGER meeting_reminder_block AFTER INSERT ON account_block
    FOR EACH ROW EXECUTE FUNCTION cancel_unauthorized_meeting_reminders();
CREATE TRIGGER meeting_reminder_account AFTER UPDATE OF active, principal_kind, demo ON account
    FOR EACH ROW WHEN ((OLD.active, OLD.principal_kind, OLD.demo) IS DISTINCT FROM (NEW.active, NEW.principal_kind, NEW.demo))
    EXECUTE FUNCTION cancel_unauthorized_meeting_reminders();
CREATE TRIGGER meeting_reminder_membership_revoke AFTER UPDATE ON membership
    FOR EACH ROW WHEN (OLD.status = 'active' AND
        (NEW.status <> 'active' OR NEW.revoked_at IS NOT NULL OR NEW.evidence_class IS DISTINCT FROM OLD.evidence_class
          OR NEW.expires_at <= statement_timestamp()))
    EXECUTE FUNCTION cancel_unauthorized_meeting_reminders();
CREATE TRIGGER meeting_reminder_membership_delete AFTER DELETE ON membership
    FOR EACH ROW WHEN (OLD.status = 'active') EXECUTE FUNCTION cancel_unauthorized_meeting_reminders();

CREATE FUNCTION communication_inbox_visible(item inbox_item, room deal_room) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT communication_room_readable(room, item.recipient_id)
      AND (item.event_type <> 'TradeMeetingReminder.v1' OR EXISTS (
          SELECT 1 FROM trade_meeting_reminder p JOIN trade t ON t.id = p.trade_id
          JOIN trade_meeting m ON (m.trade_id, m.revision) = (p.trade_id, p.meeting_revision)
          WHERE p.event_id = item.event_id AND p.recipient_id = item.recipient_id
            AND p.cancelled_at IS NULL AND (p.permission_until IS NULL OR p.permission_until > statement_timestamp())
            AND m.status = 'CONFIRMED' AND m.starts_at > statement_timestamp()
            AND trade_meeting_reminder_permitted(t, room)))
$$;

CREATE OR REPLACE FUNCTION communication_change_visible(change recipient_change) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM deal_room r JOIN room_member_state member ON member.room_id = r.id
            AND member.account_id = change.account_id
        WHERE r.id = change.room_id AND communication_room_readable(r, change.account_id)
          AND (change.aggregate_type <> 'inbox' OR EXISTS (
              SELECT 1 FROM inbox_item i WHERE i.id = change.inbox_id AND i.recipient_id = change.account_id
                  AND communication_inbox_visible(i, r)))
          AND (change.message_sequence IS NULL OR EXISTS (
              SELECT 1 FROM room_message m WHERE m.room_id = r.id AND m.sequence = change.message_sequence
                  AND communication_message_visible(m, r, change.account_id, member.hidden_through_sequence)
                  AND (m.sender_id = change.account_id OR NOT communication_room_blocked(r))))
          AND (change.event_type <> 'RoomRead.v1' OR change.causation_id = change.account_id
                  OR NOT communication_room_blocked(r))
    )
$$;

DO $$
DECLARE app_role text := current_database() || '_app';
BEGIN
    EXECUTE format('GRANT UPDATE(kind) ON listing TO %I', app_role);
    EXECUTE format('REVOKE INSERT, UPDATE ON listing_inventory FROM %I', app_role);
    EXECUTE format('GRANT INSERT(listing_id, owner_id, item_id, position, name, defects, photo_id) ON listing_inventory TO %I', app_role);
    EXECUTE format('REVOKE UPDATE, DELETE ON catalog_inventory_item FROM %I', app_role);
END $$;
