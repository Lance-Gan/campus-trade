"""Verify the post-commit, pre-dispatch crash boundary on the synthetic test API."""

from pathlib import Path
from hashlib import sha256
from time import monotonic, sleep
from urllib.parse import urlencode
from uuid import UUID, uuid4

from fixture_client import Client
from stack import compose, settings, wait_ready
from trade_fixture import accept, db, propose, publish, register


def photo_digest(client, path):
    with client.opener.open(client.origin + "/api/v2" + path, timeout=10) as reply:
        assert reply.status == 200 and reply.headers["Content-Type"] == "image/jpeg"
        return sha256(reply.read()).digest()


def wait_for(config, statement, expected):
    until = monotonic() + 35
    while db(config, statement) != expected:
        if monotonic() >= until:
            raise AssertionError("The synthetic delivery did not reach its expected state")
        sleep(0.3)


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


def main():
    config = settings("test", demo=True)
    assert db(config, "SELECT to_jsonb(current_database()='ctnext_test' AND demo) FROM instance_realm;")
    seller, seller_id = register("Restart Seller", uuid4().hex[:12])
    buyer, staff = Client("test"), Client("test")
    buyer_id = buyer.demo("buyer")["viewer"]["id"]
    staff.demo("moderator")
    item = publish(seller, staff, "Dispatch recovery " + uuid4().hex[:12])
    offer = propose(buyer, item, 2700)
    room = UUID(offer["roomId"])
    path = f"/rooms/{room}"
    cursor = seller.call("GET", "/sync")["cursor"]
    message_key = str(uuid4())
    media = buyer.call("POST", path + "/media", upload=(
        Path(__file__).resolve().parents[2] / "deploy/next/fixtures/backpack.jpg").read_bytes())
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
    print(f"API killed after commit with {len(pending)} deliveries pending. All dispatched on restart.")
    print("Session, sync cursor, attachment and Inbox survived. Replaying the send returned one message and no read receipt.")
    print("An expired final lease reached the dead-letter queue; one audited operator replay dispatched it without a second message.")


if __name__ == "__main__":
    main()
