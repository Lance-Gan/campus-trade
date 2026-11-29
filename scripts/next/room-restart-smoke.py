"""Verify dispatch recovery and scheduled room retention on the synthetic test API."""

from dataclasses import dataclass
from hashlib import sha256
from importlib import import_module
from pathlib import Path
from time import monotonic, sleep
from urllib.parse import urlencode
from uuid import UUID, uuid4

from fixture_client import Client
from stack import compose, settings, wait_ready
from trade_fixture import accept, db, propose, publish, register


private_store = import_module("restore-smoke")
RETENTION_TEXT = "Synthetic room retention evidence"


@dataclass(frozen=True)
class RetentionRoom:
    listing: UUID
    room: UUID
    message: UUID
    media: UUID

    def object_key(self, variant):
        return f"rooms/{self.room}/{self.media}/{variant}.jpg"


def photo_digest(client, path):
    with client.opener.open(client.origin + "/api/v2" + path, timeout=10) as reply:
        assert reply.status == 200 and reply.headers["Content-Type"] == "image/jpeg"
        return sha256(reply.read()).digest()


def wait_for(config, statement, expected, *, timeout=35, description="delivery"):
    until = monotonic() + timeout
    while db(config, statement) != expected:
        if monotonic() >= until:
            raise AssertionError(f"The synthetic {description} did not reach its expected state")
        sleep(1)


def check_exhausted_lease(config, actor, sequence):
    position = f"account_id='{UUID(actor)}' AND sequence={int(sequence)}"
    state = "SELECT to_jsonb(state) FROM communication_outbox WHERE " + position
    assert db(config, f"""
        UPDATE communication_outbox SET state='pending', attempts=8, delivered_at=NULL,
            lease_id=gen_random_uuid(), lease_until=clock_timestamp()-interval '1 second' WHERE {position};
        SELECT to_jsonb(NOT has_function_privilege('ctnext_test_app','communication_replay_dead(uuid,bigint)','EXECUTE'));
    """)
    wait_for(config, state, "dead")
    replay = f"SELECT to_jsonb(communication_replay_dead('{UUID(actor)}',{int(sequence)}));"
    assert db(config, replay) and not db(config, replay)
    wait_for(config, state, "dispatched")
    assert db(config, f"SELECT jsonb_agg(action ORDER BY id) FROM communication_outbox_audit WHERE {position};") == ["dead", "replay"]


def prepare_retention(config, buyer, seller, staff, source):
    fixtures = {}
    for label in ("abandoned", "active", "case"):
        item = publish(seller, staff, f"Room retention {label} {uuid4().hex[:12]}")
        room = buyer.call("POST", f"/listings/{item['id']}/rooms", {}, revision=item["revision"])
        path = f"/rooms/{room['id']}"
        photo = buyer.call("POST", path + "/media", upload=source)
        key = str(uuid4())
        message = buyer.call("POST", path + "/messages",
                             {"text": RETENTION_TEXT, "attachmentId": photo["id"], "clientMessageId": key}, key=key)
        fixtures[label] = RetentionRoom(UUID(item["id"]), UUID(room["id"]), UUID(message["id"]), UUID(photo["id"]))

    # Use old, immutable test trades without fresh offer activity. The cancelled trade is protected only by its historical case.
    active, cancelled = uuid4(), uuid4()
    assert db(config, f"""
        BEGIN;
        WITH fixture(trade_id, room_id, state) AS (VALUES
            ('{active}'::uuid, '{fixtures["active"].room}'::uuid, 'HANDOFF_REPORTED'),
            ('{cancelled}'::uuid, '{fixtures["case"].room}'::uuid, 'CANCELLED')
        )
        INSERT INTO trade(id,room_id,listing_id,buyer_id,seller_id,state,version,snapshot,reserved_at,deadline,handoff_reported_at)
        SELECT f.trade_id,r.id,l.id,r.buyer_id,r.seller_id,f.state,2,
            jsonb_build_object('title',l.title,'scope',l.scope,'amountMinor',l.price_minor,'currency',l.currency),
            statement_timestamp()-interval '185 days', statement_timestamp()-interval '184 days',
            CASE WHEN f.state='HANDOFF_REPORTED' THEN statement_timestamp()-interval '185 days' + interval '1 hour' END
        FROM fixture f JOIN deal_room r ON r.id=f.room_id JOIN listing l ON l.id=r.listing_id AND l.demo;
        UPDATE listing SET reserved=true, revision=revision+1, updated_at=statement_timestamp()
          WHERE id='{fixtures["active"].listing}' AND demo;
        INSERT INTO trade_event(trade_id,event_type,aggregate_version,occurred_at)
        SELECT id,'TradeReserved.v1',1,reserved_at FROM trade WHERE id IN ('{active}','{cancelled}')
        UNION ALL
        SELECT id,CASE state WHEN 'HANDOFF_REPORTED' THEN 'TradeHandoffReported.v1' ELSE 'TradeCancelled.v1' END,
            2,reserved_at+interval '1 hour' FROM trade WHERE id IN ('{active}','{cancelled}');
        COMMIT;
        SELECT to_jsonb(count(*)=2) FROM trade WHERE id IN ('{active}','{cancelled}');
    """)
    dispute = buyer.call("POST", f"/trades/{cancelled}/open-dispute", {"issue": "ITEM_CONDITION"}, revision=2)
    assert dispute["state"] == "CANCELLED" and dispute["disputes"][0]["historical"]
    assert dispute["disputes"][0]["state"] == "OPEN" and not dispute["disputeHold"]
    return fixtures


def age_retention_rooms(config, fixtures):
    values = ",".join(f"('{sample.room}'::uuid,'{sample.message}'::uuid,'{sample.media}'::uuid)" for sample in fixtures.values())
    assert db(config, f"""
        WITH fixture(room_id,message_id,media_id) AS (VALUES {values}), aged_rooms AS (
            UPDATE deal_room r SET last_message_at=statement_timestamp()-interval '181 days'
            FROM fixture f WHERE r.id=f.room_id RETURNING r.id
        ), aged_messages AS (
            UPDATE room_message m SET created_at=statement_timestamp()-interval '181 days'
            FROM fixture f JOIN aged_rooms r ON r.id=f.room_id
            WHERE m.id=f.message_id AND m.room_id=r.id AND m.attachment_id=f.media_id RETURNING m.id
        ), aged_media AS (
            UPDATE room_media m SET created_at=statement_timestamp()-interval '181 days 1 hour',
                expires_at=statement_timestamp()-interval '180 days'
            FROM fixture f JOIN aged_rooms r ON r.id=f.room_id
            WHERE m.id=f.media_id AND m.room_id=r.id AND m.state='attached' RETURNING m.id
        )
        SELECT jsonb_build_array((SELECT count(*) FROM aged_rooms),
            (SELECT count(*) FROM aged_messages),(SELECT count(*) FROM aged_media));
    """) == [3, 3, 3]


def signed_room_photo(objects, sample, variant):
    status, content = private_store.object_request(objects, sample.object_key(variant))
    assert status == 200 and content.startswith(b"\xff\xd8\xff")
    return sha256(content).digest()


def verify_retention(config, fixtures, objects, digests, seller):
    expired = fixtures["abandoned"]
    redaction = f"""
        SELECT to_jsonb(m.redacted_at IS NOT NULL AND m.text IS NULL AND m.attachment_id IS NULL
            AND a.state='discarded' AND a.cleared_at IS NOT NULL)
        FROM room_message m JOIN room_media a ON a.id='{expired.media}' AND a.room_id=m.room_id
        WHERE m.id='{expired.message}' AND m.room_id='{expired.room}';
    """
    wait_for(config, redaction, True, timeout=160, description="room redaction and object cleanup")
    assert seller.call("GET", f"/rooms/{expired.room}/messages")["messages"] == []
    for variant in ("display", "thumbnail"):
        status, body = private_store.object_request(objects, expired.object_key(variant))
        assert status == 404 and b"NoSuchKey" in body

    assert db(config, f"""
        SELECT to_jsonb(
            EXISTS (SELECT 1 FROM trade WHERE room_id='{fixtures["active"].room}' AND state='HANDOFF_REPORTED')
            AND EXISTS (SELECT 1 FROM trade t JOIN trade_dispute c ON c.trade_id=t.id
                WHERE t.room_id='{fixtures["case"].room}' AND t.state='CANCELLED' AND c.historical AND c.state='OPEN')
        );
    """)
    for label in ("active", "case"):
        retained = fixtures[label]
        evidence = seller.call("GET", f"/rooms/{retained.room}/messages")["messages"]
        assert [(row["id"], row["text"], row["attachmentId"]) for row in evidence] == [
            (str(retained.message), RETENTION_TEXT, str(retained.media))]
        for variant in ("display", "thumbnail"):
            assert signed_room_photo(objects, retained, variant) == digests[label, variant]


def main():
    config = settings("test", demo=True)
    assert db(config, "SELECT to_jsonb(current_database()='ctnext_test' AND demo) FROM instance_realm;")
    seller, seller_id = register("Restart Seller", uuid4().hex[:12])
    buyer, staff = Client("test"), Client("test")
    buyer_id = buyer.demo("buyer")["viewer"]["id"]
    staff.demo("moderator")
    source = (Path(__file__).resolve().parents[2] / "deploy/next/fixtures/backpack.jpg").read_bytes()
    retention_buyer, _ = register("Retention Buyer", uuid4().hex[:12])
    retention = prepare_retention(config, retention_buyer, seller, staff, source)
    objects = private_store.test_source(config)["objects"][0]
    digests = {(label, variant): signed_room_photo(objects, sample, variant)
               for label, sample in retention.items() for variant in ("display", "thumbnail")}
    item = publish(seller, staff, "Dispatch recovery " + uuid4().hex[:12])
    offer = propose(buyer, item, 2700)
    room = UUID(offer["roomId"])
    path = f"/rooms/{room}"
    cursor = seller.call("GET", "/sync")["cursor"]
    message_key = str(uuid4())
    media = buyer.call("POST", path + "/media", upload=source)
    body = {"text": "Synthetic collection details", "attachmentId": media["id"], "clientMessageId": message_key}

    # Delay only new delivery attempts for this room; all domain and recipient writes commit normally.
    name = "ctnext_dispatch_" + uuid4().hex
    db(config, f"""
        BEGIN;
        CREATE FUNCTION {name}() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF EXISTS (SELECT FROM recipient_change c WHERE c.account_id=NEW.account_id
                       AND c.sequence=NEW.sequence AND c.room_id='{room}') THEN
                NEW.next_attempt_at := clock_timestamp() + interval '4 hours';
            END IF;
            RETURN NEW;
        END $$;
        CREATE TRIGGER {name} BEFORE INSERT ON communication_outbox FOR EACH ROW EXECUTE FUNCTION {name}();
        COMMIT; SELECT to_jsonb(true);
    """)
    gated = f"""FROM communication_outbox o JOIN recipient_change c USING(account_id,sequence)
                WHERE c.room_id='{room}' AND o.next_attempt_at>clock_timestamp()+interval '3 hours'"""
    restart_needed = False
    try:
        message = buyer.call("POST", path + "/messages", body, key=message_key)
        photo_path = path + "/media/" + str(UUID(media["id"]))
        original_photo = photo_digest(seller, photo_path)
        accepted = accept(seller, offer)
        assert accepted["tradeId"]
        pending = db(config, "SELECT coalesce(jsonb_agg(jsonb_build_array(o.account_id,o.sequence,o.state)), '[]') " + gated)
        assert {row[0] for row in pending} == {seller_id, buyer_id} and all(row[2] == "pending" for row in pending)
        assert len(pending) >= 4, "Both parties must retain their committed recipient changes"
        restart_needed = True
        compose("test", config, "kill", "-s", "SIGKILL", "api")
        assert not compose("test", config, "ps", "--status", "running", "-q", "api",
                           text=True, capture_output=True).stdout.strip()
        age_retention_rooms(config, retention)
    finally:
        try:
            db(config, f"""
                BEGIN;
                DROP TRIGGER {name} ON communication_outbox; DROP FUNCTION {name}();
                UPDATE communication_outbox o SET next_attempt_at=clock_timestamp()
                    FROM recipient_change c WHERE c.account_id=o.account_id AND c.sequence=o.sequence
                    AND c.room_id='{room}' AND o.state='pending' AND o.next_attempt_at>clock_timestamp()+interval '3 hours';
                COMMIT; SELECT to_jsonb(true);
            """)
        finally:
            if restart_needed:
                compose("test", config, "start", "api")
                wait_ready(config["CTNEXT_ORIGIN"])

    # The original cookie and opaque sync cursor were issued by the process that died.
    page = seller.call("GET", "/sync?" + urlencode({"after": cursor, "limit": 50}))
    assert not page["reset"] and any(event.get("roomId") == str(room) for event in page["events"])
    history = seller.call("GET", path + "/messages")
    assert [row["id"] for row in history["messages"]].count(message["id"]) == 1
    assert photo_digest(seller, photo_path) == original_photo
    assert buyer.call("POST", path + "/messages", body, key=message_key)["id"] == message["id"]
    assert any(row.get("roomId") == str(room) for row in buyer.call("GET", "/me/inbox")["items"])
    assert db(config, f"SELECT to_jsonb(read_at IS NULL) FROM room_message WHERE id='{UUID(message['id'])}';")
    positions = ",".join(f"('{UUID(actor)}'::uuid,{int(seq)})" for actor, seq, _ in pending)
    audit = f"SELECT to_jsonb(count(*)) FROM communication_outbox WHERE (account_id,sequence) IN ({positions}) AND state='dispatched';"
    wait_for(config, audit, len(pending))
    check_exhausted_lease(config, pending[0][0], pending[0][1])
    assert [row["id"] for row in seller.call("GET", path + "/messages")["messages"]] == [message["id"]]
    verify_retention(config, retention, objects, digests, seller)
    print(f"API killed after commit with {len(pending)} deliveries pending. All dispatched on restart.")
    print("Session, sync cursor, attachment and Inbox survived. Replaying the send returned one message and no read receipt.")
    print("An expired final lease reached the dead-letter queue; one audited operator replay dispatched it without a second message.")
    print("The scheduled worker redacted 181-day abandoned history and deleted both private renditions. Active trade and open case evidence survived.")


if __name__ == "__main__":
    main()
