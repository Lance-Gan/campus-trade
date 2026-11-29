"""Order competing HTTP commands at a real PostgreSQL row lock on the synthetic test stack."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from selectors import DefaultSelector, EVENT_READ
import subprocess
from time import monotonic, sleep
from uuid import UUID, uuid4

from fixture_client import Client
from stack import compose, settings
from trade_fixture import accept, db, expect_status, propose, publish, register


@contextmanager
def hold_guard(config, table, resource):
    assert table in ("account", "listing")
    container = compose("test", config, "ps", "-q", "db", text=True, capture_output=True).stdout.strip()
    assert container and all(ch in "0123456789abcdef" for ch in container)
    with subprocess.Popen(["docker", "exec", "-i", container, "psql", "-XAtq", "-v", "ON_ERROR_STOP=1",
                           "-U", "ctnext_test_owner", "-d", "ctnext_test"], stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as process:
        try:
            statement = f"BEGIN; SELECT pg_backend_pid() FROM {table} WHERE id='{UUID(resource)}' FOR UPDATE;\n"
            process.stdin.write(statement.encode())
            process.stdin.flush()
            with DefaultSelector() as selector:
                selector.register(process.stdout, EVENT_READ)
                assert selector.select(timeout=8), "The fixture guard could not be locked"
                holder_pid = int(process.stdout.readline())
            yield holder_pid
        finally:
            process.communicate(b"ROLLBACK;\n", timeout=8)
            assert process.returncode == 0


def wait_queue(config, holder, count):
    deadline = monotonic() + 8
    while monotonic() < deadline:
        # Include waiters queued behind another app transaction on the same row.
        waiting = db(config, f"""
            WITH RECURSIVE blocked(pid) AS (
                SELECT {int(holder)}
                UNION
                SELECT a.pid FROM pg_stat_activity a JOIN blocked b ON b.pid = ANY(pg_blocking_pids(a.pid))
                WHERE a.datname=current_database() AND a.usename='ctnext_test_app'
            ) SELECT to_jsonb(count(*)-1) FROM blocked;
        """)
        if waiting >= count:
            return
        sleep(0.05)
    raise AssertionError(f"Expected {count} database waiters before releasing the fixture guard")


def ordered(config, table, ident, first, second):
    with ThreadPoolExecutor(max_workers=2) as pool:
        with hold_guard(config, table, ident) as holder:
            one = pool.submit(first)
            wait_queue(config, holder, 1)
            two = pool.submit(second)
            wait_queue(config, holder, 2)
        return one.result(), two.result()


def claim_count(config, listing):
    return db(config, f"SELECT to_jsonb(count(*)) FROM trade WHERE listing_id='{UUID(listing)}';")


def block_orders(config, seller, seller_id, buyer, buyer_id, staff, token):
    guard = min(seller_id, buyer_id)
    block_path = "/blocks/" + seller_id
    for block_first in (True, False):
        item = publish(seller, staff, f"Block order {block_first} {token}")
        offer = propose(buyer, item, 2900)
        key = str(uuid4())
        block = lambda: buyer.call("PUT", block_path, {})
        try:
            if block_first:
                ordered(config, "account", guard, block, lambda: expect_status(404, accept, seller, offer, key))
                assert claim_count(config, item["id"]) == 0
            else:
                winning, _ = ordered(config, "account", guard, lambda: accept(seller, offer, key), block)
                assert claim_count(config, item["id"]) == 1
                events = buyer.call("GET", "/me/trades/" + winning["tradeId"] + "/events")
                assert events[0]["type"] == "TradeReserved.v1"
                assert accept(seller, offer, key)["tradeId"] == winning["tradeId"]
            expect_status(404, buyer.call, "GET", "/listings/" + item["id"])
        finally:
            buyer.call("DELETE", block_path)
    print("An absent block inserted before acceptance denied the claim; acceptance first retained one obligation.")


def restriction_orders(config, seller, seller_id, buyer, staff, token):
    item = publish(seller, staff, "Takedown ordering " + token)
    offer = propose(buyer, item, 3300)
    review = "/review/listings/" + item["id"] + "/takedown"
    ordered(config, "listing", item["id"],
            lambda: staff.call("POST", review, {"reason": "Synthetic visibility check."}, revision=item["revision"]),
            lambda: expect_status(409, accept, seller, offer))
    assert claim_count(config, item["id"]) == 0
    expect_status(404, buyer.call, "GET", "/listings/" + item["id"])

    item = publish(seller, staff, "Disabled account ordering " + token)
    offer = propose(buyer, item, 3300)
    ordered(config, "account", seller_id, lambda: seller.call("POST", "/session/disable", {}),
            lambda: expect_status(401, accept, seller, offer))
    assert claim_count(config, item["id"]) == 0
    expect_status(404, buyer.call, "GET", "/listings/" + item["id"])
    print("Takedown and account disable each won their ordered race and left no reservation or public result.")


def rollback(config, seller, buyer, staff, token):
    item = publish(seller, staff, "Rollback ordering " + token)
    offer = propose(buyer, item, 3950)
    room = UUID(offer["roomId"])
    effects_sql = f"""
        SELECT jsonb_build_array(
            (SELECT count(*) FROM trade_event e JOIN trade t ON t.id=e.trade_id WHERE t.room_id='{room}'),
            (SELECT count(*) FROM recipient_change WHERE room_id='{room}'),
            (SELECT count(*) FROM inbox_item WHERE room_id='{room}'),
            (SELECT count(*) FROM communication_outbox o JOIN recipient_change c USING (account_id,sequence)
             WHERE c.room_id='{room}')
        );
    """
    before = db(config, effects_sql)
    key = str(uuid4())
    # A deferred failure lets all writes run, then aborts only the command with this fixture's receipt.
    name = "ctnext_fixture_" + uuid4().hex
    db(config, f"""
        BEGIN;
        CREATE FUNCTION {name}() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'Synthetic command rolled back'; END; $$;
        CREATE CONSTRAINT TRIGGER {name} AFTER INSERT ON trade_command_receipt
        DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.key='{key}') EXECUTE FUNCTION {name}();
        COMMIT; SELECT to_jsonb(true);
    """)
    try:
        expect_status(500, accept, seller, offer, key)
        assert claim_count(config, item["id"]) == 0
        witness = db(config, f"""
            SELECT jsonb_build_array(o.state, l.reserved, (SELECT count(*) FROM trade_command_receipt WHERE key='{key}'))
            FROM deal_offer o JOIN listing l ON l.id=o.listing_id WHERE o.id='{UUID(offer["id"])}';
        """)
        assert witness == ["OPEN", False, 0]
        assert db(config, effects_sql) == before
        assert buyer.call("GET", "/listings/" + item["id"])["id"] == item["id"]
    finally:
        db(config, f"DROP TRIGGER {name} ON trade_command_receipt; DROP FUNCTION {name}(); SELECT to_jsonb(true);")
    result = accept(seller, offer, key)
    assert accept(seller, offer, key)["tradeId"] == result["tradeId"] and claim_count(config, item["id"]) == 1
    print("A deferred database failure left no reservation, receipt, event, Inbox row or dispatch. The same key retried once.")
    return UUID(result["tradeId"])


def storage_guards(config, seller, buyer, trade_id):
    # Exercise the DB's final guard with another otherwise-valid claim for this one test listing.
    competing = """
        candidate.id := gen_random_uuid(); candidate.offer_id := NULL; candidate.state := 'RESERVED';
        candidate.origin := 'LEGACY'; candidate.hold_policy := 'legacy-import-v1';
        candidate.import_anchor := candidate.reserved_at; candidate.import_reference := 'isolated-claim-check';
    """
    assert db(config, f"""
        BEGIN;
        DO $$ DECLARE candidate trade%ROWTYPE; hit text; BEGIN
            SELECT * INTO STRICT candidate FROM trade WHERE id='{trade_id}';
            {competing}
            BEGIN
                INSERT INTO trade SELECT (candidate).*;
                RAISE EXCEPTION 'Expected an exclusive listing claim';
            EXCEPTION WHEN unique_violation THEN
                GET STACKED DIAGNOSTICS hit = CONSTRAINT_NAME;
                IF hit IS DISTINCT FROM 'one_retained_claim' THEN RAISE; END IF;
            END;
            BEGIN
                UPDATE trade SET snapshot=snapshot||'{{"amountMinor":1}}'::jsonb WHERE id='{trade_id}';
                RAISE EXCEPTION 'Expected an immutable snapshot';
            EXCEPTION WHEN check_violation THEN NULL;
            END;
        END $$;
        ROLLBACK; SELECT to_jsonb(true);
    """)
    view = seller.call("GET", f"/me/trades/{trade_id}")
    handed = seller.call("POST", f"/trades/{trade_id}/handoff", {}, revision=view["version"])
    complete = buyer.call("POST", f"/trades/{trade_id}/complete", {}, revision=handed["version"])
    assert complete["state"] == "COMPLETED"
    # Simulate retention removing personal trade evidence inside a transaction that is always rolled back.
    assert db(config, f"""
        BEGIN;
        DO $$ DECLARE candidate trade%ROWTYPE; failure text; BEGIN
            SELECT * INTO STRICT candidate FROM trade WHERE id='{trade_id}' AND state='COMPLETED';
            DELETE FROM trade_command_receipt WHERE trade_id=candidate.id;
            DELETE FROM trade_event WHERE trade_id=candidate.id;
            DELETE FROM trade WHERE id=candidate.id;
            IF NOT EXISTS (SELECT FROM consumed_listing WHERE listing_id=candidate.listing_id)
                OR has_table_privilege('ctnext_test_app','consumed_listing','DELETE') THEN
                RAISE EXCEPTION 'Missing permanent completion guard';
            END IF;
            {competing}
            BEGIN
                INSERT INTO trade SELECT (candidate).*;
                RAISE EXCEPTION 'Expected consumed listing rejection after personal retention';
            EXCEPTION WHEN unique_violation THEN
                GET STACKED DIAGNOSTICS failure = MESSAGE_TEXT;
                IF failure <> 'The listing was permanently consumed' THEN RAISE; END IF;
            END;
        END $$;
        ROLLBACK; SELECT to_jsonb(true);
    """)
    assert buyer.call("GET", f"/me/trades/{trade_id}")["state"] == "COMPLETED"
    print("PostgreSQL rejected a second claim and a snapshot rewrite. The consumed ID still denied reuse after simulated personal-row removal.")


def replay_after_receipt_retention(config, seller, buyer, staff, token):
    item = publish(seller, staff, "Retained submission " + token)
    key = str(uuid4())
    first = propose(buyer, item, 3500, key)
    seller.call("POST", f"/offers/{first['id']}/reject", {}, revision=first["revision"])
    assert db(config, f"""
        UPDATE trade_command_receipt SET created_at=clock_timestamp()-interval '31 days'
        WHERE command='propose' AND offer_id='{UUID(first["id"])}';
        SELECT to_jsonb(true);
    """)
    again = propose(buyer, item, 3500, key)
    assert again["id"] == first["id"] and again["state"] == "REJECTED"
    expect_status(409, propose, buyer, item, 3501, key)
    assert db(config, f"""
        SELECT jsonb_build_array(
            (SELECT count(*) FROM deal_offer WHERE listing_id='{UUID(item["id"])}'),
            (SELECT count(*) FROM trade_command_receipt WHERE command='propose' AND offer_id='{UUID(first["id"])}'),
            (SELECT count(*) FROM offer_submission WHERE offer_id='{UUID(first["id"])}'));
    """) == [1, 0, 1]
    print("After 31 days a proposal recovered its original rejected offer without recreating the receipt or sending another offer.")


def main():
    config = settings("test", demo=True)
    assert db(config, "SELECT to_jsonb(current_database()='ctnext_test' AND demo) FROM instance_realm;")
    token = uuid4().hex[:12]
    seller, seller_id = register("Guard Seller", token)
    buyer, buyer_id = register("Guard Buyer", token)
    staff = Client("test")
    assert staff.demo("moderator")["viewer"]["staff"]
    block_orders(config, seller, seller_id, buyer, buyer_id, staff, token)
    recovered = rollback(config, seller, buyer, staff, token)
    storage_guards(config, seller, buyer, recovered)
    replay_after_receipt_retention(config, seller, buyer, staff, token)
    restriction_orders(config, seller, seller_id, buyer, staff, token)
    ordered(config, "account", buyer_id, lambda: buyer.call("POST", "/session/logout", {}),
            lambda: expect_status(401, buyer.call, "GET", "/me/trades"))
    print("A history read queued after logout returned 401 when the account guard was released.")


if __name__ == "__main__":
    main()
