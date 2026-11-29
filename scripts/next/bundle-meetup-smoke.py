"""Exercise photographed bundles and actual pickup reminder delivery on synthetic Next."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from selectors import DefaultSelector, EVENT_READ
from threading import Barrier
from time import monotonic, sleep
from urllib.parse import urlencode
from uuid import UUID, uuid4
import subprocess

from fixture_client import Client
from stack import compose, settings
from trade_fixture import ROOT, SCOPE, ZONE, accept, approve, db, expect_status, propose, publish, register


NOTICE = "TradeMeetingReminder.v1"
TEST_OWNER = "ctnext_test_owner"
CAMPUS = "00000000-0000-4000-8000-000000000101"


def utc_after(minutes):
    return (datetime.now(timezone.utc) + timedelta(minutes=minutes)).isoformat().replace("+00:00", "Z")


def listing(seller, title, deadline=None, community=None):
    return seller.call("POST", "/studio/listings", {
        "title": title, "description": "Synthetic pickup fixture", "condition": "good",
        "defects": "See the listed disclosures.", "priceMinor": 4800, "categoryId": "home",
        "scope": "campus" if community else "public", "communityId": community,
        "pickupZoneId": ZONE, "availableUntil": deadline,
    })


def owner(item):
    return "/studio/listings/" + item["id"]


def studio(seller, item, action):
    return seller.call("POST", owner(item) + "/" + action, {}, revision=item["revision"])


def photo(seller, item, name):
    content = (ROOT / "deploy/next/fixtures" / (name + ".jpg")).read_bytes()
    return seller.call("POST", owner(item) + "/photos", revision=item["revision"], upload=content)


def represent(seller, item, kind, components):
    return seller.call("PATCH", owner(item), {"representation": {"kind": kind, "items": components}},
                       revision=item["revision"])


def reserve(buyer, item):
    return buyer.call("POST", f"/listings/{item['id']}/reserve", {}, revision=item["revision"])


def action(client, trade, verb, body=None):
    return client.call("POST", f"/trades/{trade['id']}/{verb}", body or {}, revision=trade["version"])


def result(operation):
    try:
        return 200, operation()
    except RuntimeError as failure:
        assert "HTTP 409," in str(failure), str(failure)
        return 409, None


def bundles(config, seller, buyer, other, staff, token):
    single = publish(seller, staff, "Move-out lamp " + token)
    single_owner = seller.call("GET", owner(single))
    assert single_owner["representation"]["items"][0]["itemId"] == single["id"]
    assert buyer.call("GET", "/listings/" + single["id"])["representation"] is None
    extra = seller.call("POST", "/studio/inventory", {"name": "Reading chair " + token})
    assert seller.call("POST", "/studio/inventory", {"name": extra["name"].upper()})["id"] == extra["id"]
    assert not buyer.call("GET", "/studio/inventory")["items"]
    foreign = other.call("POST", "/studio/inventory", {"name": "Someone else's chair " + token})
    bundle = photo(seller, photo(seller, listing(seller, "Move-out reading bundle " + token, utc_after(180)), "lamp"), "chair")
    one = {"itemId": single["id"], "photoId": bundle["photos"][0]["id"], "defects": "A mark on the base."}
    two = {"itemId": extra["id"], "photoId": bundle["photos"][1]["id"], "defects": "Small fabric scratch."}
    expect_status(422, represent, seller, bundle, "bundle", [one, one])
    expect_status(422, represent, seller, bundle, "bundle", [one, {**two, "itemId": foreign["id"]}])
    expect_status(422, represent, seller, bundle, "bundle", [{**one, "photoId": single["photos"][0]["id"]}, two])
    partial = represent(seller, bundle, "bundle", [one, {**two, "defects": None}])
    expect_status(422, studio, seller, partial, "submit")
    removed = seller.call("DELETE", owner(bundle) + "/photos/" + two["photoId"], revision=partial["revision"])
    assert removed["bundleItems"][1]["photoId"] is None
    replaced = photo(seller, removed, "chair")
    two["photoId"] = replaced["photos"][1]["id"]
    pictured = represent(seller, replaced, "bundle", [one, two])
    expect_status(409, studio, seller, pictured, "submit")

    hidden = studio(seller, single_owner, "hide")
    waiting = studio(seller, pictured, "submit")
    review = "/review/listings/" + bundle["id"]
    assigned = staff.call("POST", review + "/assign", {}, revision=waiting["revision"])
    barrier = Barrier(2)

    def compete(operation):
        barrier.wait(timeout=5)
        return result(operation)

    def publish_bundle():
        return staff.call("POST", review + "/approve", {}, revision=assigned["revision"])

    with ThreadPoolExecutor(max_workers=2) as pool:
        approval = pool.submit(compete, publish_bundle)
        relisting = pool.submit(compete, lambda: studio(seller, hidden, "relist"))
        (bundle_status, published), (single_status, relisted) = approval.result(), relisting.result()
    assert sorted((bundle_status, single_status)) == [200, 409]
    if relisted:
        hidden = studio(seller, relisted, "hide")
        published = publish_bundle()
    assert hidden["representation"]["items"][0]["itemId"] == single["id"]
    print(f"Exclusive activation race returned bundle HTTP {bundle_status}, single HTTP {single_status}.", flush=True)

    public = buyer.call("GET", "/listings/" + bundle["id"])
    assert public["kind"] == "bundle" and public["representation"] is None and public["priceMinor"] == 4800
    assert public["bundleItems"] == [
        {"name": single["title"], "photoId": one["photoId"], "defects": one["defects"]},
        {"name": extra["name"], "photoId": two["photoId"], "defects": two["defects"]},
    ]
    bound = reserve(buyer, published)
    manifest = [{key: value for key, value in entry.items() if key != "photoId"} for entry in public["bundleItems"]]
    assert bound["snapshot"]["bundleItems"] == manifest and bound["snapshot"]["amountMinor"] == 4800
    assert datetime.fromisoformat(bound["deadline"]) <= datetime.fromisoformat(public["availableUntil"])
    expect_status(409, reserve, other, published)
    expect_status(422, action, seller, bound, "propose-meeting", {"pickupZoneId": ZONE, "startsAt": utc_after(181)})
    requested = action(seller, bound, "propose-meeting", {"pickupZoneId": ZONE, "startsAt": public["availableUntil"]})
    bound = action(buyer, requested, "confirm-meeting", {"meetingRevision": requested["meeting"]["revision"]})
    assert bound["confirmedMeeting"]["startsAt"] == bound["snapshot"]["availableUntil"]
    reserved_studio = seller.call("GET", owner(bundle))
    off_shelf = studio(seller, reserved_studio, "hide")
    assert off_shelf["reserved"]
    expect_status(409, studio, seller, hidden, "relist")
    cancelled = action(buyer, bound, "cancel")
    assert cancelled["state"] == "CANCELLED"
    old_single = studio(seller, hidden, "relist")
    assert old_single["representation"]["items"][0]["itemId"] == single["id"]
    studio(seller, old_single, "hide")

    draft = seller.call("GET", owner(bundle))
    draft = represent(seller, draft, "bundle", [one, {**two, "defects": "Changed after cancellation."}])
    frozen = buyer.call("GET", "/me/trades/" + bound["id"])["snapshot"]["bundleItems"]
    assert frozen == manifest
    changed = approve(staff, studio(seller, draft, "submit"))
    purchase = reserve(other, changed)
    received = action(other, action(seller, purchase, "handoff"), "complete")
    assert received["state"] == "COMPLETED" and received["snapshot"]["bundleItems"][1]["defects"] == "Changed after cancellation."
    first = seller.call("GET", owner(single))
    expect_status(409, studio, seller, first, "relist")
    replacement = photo(seller, listing(seller, "Chair from a sold bundle " + token), "chair")
    replacement = represent(seller, replacement, "single", [{"itemId": extra["id"]}])
    expect_status(409, studio, seller, replacement, "submit")
    ident = UUID(bundle["id"])
    assert db(config, f"""
        SELECT jsonb_build_array(
          (SELECT count(*) FROM trade WHERE listing_id='{ident}' AND state='COMPLETED'),
          (SELECT count(*) FROM listing_inventory WHERE listing_id='{ident}' AND upper_inf(active_during)));
    """) == [1, 2]
    print("Photographed and priced bundle won one claim, released together and permanently consumed both units after completion.", flush=True)

    expiring = publish(seller, staff, "Pickup-window inventory " + token, utc_after(120))
    stale = propose(buyer, expiring, 3100)
    expired_id = UUID(expiring["id"])
    assert db(config, f"""
        WITH expired AS (UPDATE listing SET available_until=statement_timestamp()
            WHERE id='{expired_id}' AND demo RETURNING id)
        SELECT to_jsonb(count(*)) FROM expired;
    """) == 1
    expect_status(404, buyer.call, "GET", "/listings/" + expiring["id"])
    expect_status(409, accept, seller, stale)
    relisted_unit = photo(seller, listing(seller, "Reused after deadline " + token), "lamp")
    relisted_unit = represent(seller, relisted_unit, "single", [{"itemId": expiring["id"]}])
    assert approve(staff, studio(seller, relisted_unit, "submit"))["editorial"] == "approved"
    print("Pickup expiry stopped the old offer and freed the unit for a new listing.", flush=True)


def meetup(seller, buyer, item, minutes=120):
    trade = reserve(buyer, item)
    proposal = action(seller, trade, "propose-meeting", {"pickupZoneId": ZONE, "startsAt": utc_after(minutes)})
    revision = proposal["meeting"]["revision"]
    return action(buyer, proposal, "confirm-meeting", {"meetingRevision": revision})


def preference(client, trade, enabled=None):
    path = f"/trades/{trade['id']}/meeting-reminder"
    if enabled is None:
        return client.call("GET", path)
    return client.call("PUT", path, {"meetingRevision": trade["confirmedMeeting"]["revision"], "enabled": enabled})


def inbox(client, room):
    return [item for item in client.call("GET", "/me/inbox?limit=50")["items"]
            if item["type"] == NOTICE and item["roomId"] == room]


def reminder_changes(client, room, cursor):
    result = client.call("GET", "/sync?" + urlencode({"after": cursor, "limit": 50}))
    assert not result["reset"]
    return [event for event in result["events"] if event["type"] == NOTICE and event["roomId"] == room]


def delivered(config, trade):
    ident = UUID(trade["id"])
    revision = int(trade["confirmedMeeting"]["revision"])
    return db(config, f"""
        SELECT to_jsonb(count(*)) FROM trade_meeting_reminder
        WHERE trade_id='{ident}' AND meeting_revision={revision} AND event_id IS NOT NULL;
    """)


def advance(config, trade):
    ident = UUID(trade["id"])
    revision = int(trade["confirmedMeeting"]["revision"])
    assert db(config, f"""
        WITH fixture AS (
            UPDATE trade_meeting m SET starts_at=statement_timestamp()+interval '55 minutes',
                confirmed_at=statement_timestamp()-interval '10 minutes'
            FROM trade t JOIN listing l ON l.id=t.listing_id
            WHERE m.trade_id=t.id AND t.id='{ident}' AND m.revision={revision} AND m.status='CONFIRMED' AND l.demo
            RETURNING m.trade_id
        ) SELECT to_jsonb(count(*)) FROM fixture;
    """) == 1


def wait_until(check, message, timeout=12):
    end = monotonic() + timeout
    while monotonic() < end:
        if check():
            return
        sleep(0.15)
    raise AssertionError(message)


@contextmanager
def account_guard(config, account):
    container = compose(SCOPE, config, "ps", "-q", "db", text=True, capture_output=True).stdout.strip()
    assert container and all(ch in "0123456789abcdef" for ch in container)
    with subprocess.Popen(["docker", "exec", "-i", container, "psql", "-XAtq", "-v", "ON_ERROR_STOP=1",
                           "-U", TEST_OWNER, "-d", "ctnext_test"], stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE) as process:
        try:
            process.stdin.write(f"BEGIN; SELECT pg_backend_pid() FROM account WHERE id='{UUID(account)}' FOR UPDATE;\n".encode())
            process.stdin.flush()
            with DefaultSelector() as selector:
                selector.register(process.stdout, EVENT_READ)
                assert selector.select(timeout=6), "Could not lock the synthetic account."
                yield int(process.stdout.readline())
        finally:
            process.communicate(b"ROLLBACK;\n", timeout=8)
            assert process.returncode == 0


def waiting_on(config, holder):
    # The migration owner can see wait chains but PostgreSQL hides other
    # users' query text from it. Read-only bootstrap diagnostics distinguish the
    # domain lock from the ordinary Room dispatcher's account-share lock.
    statement = f"""
        BEGIN READ ONLY;
        WITH RECURSIVE blocked(pid) AS (
            SELECT {int(holder)}
            UNION
            SELECT a.pid FROM pg_stat_activity a JOIN blocked b ON b.pid = ANY(pg_blocking_pids(a.pid))
            WHERE a.datname='ctnext_test' AND a.usename='ctnext_test_app'
              AND a.query LIKE 'SELECT id FROM account WHERE id IN (% ORDER BY id FOR UPDATE'
        ) SELECT count(*) - 1 FROM blocked;
        COMMIT;
    """
    reply = compose(SCOPE, config, "exec", "-T", "db", "psql", "-XAtq", "-v", "ON_ERROR_STOP=1",
                    "-U", "postgres", "-d", "ctnext_test", input=statement, text=True, capture_output=True)
    return int(reply.stdout)


def pending_deliveries(config, buyer, seller):
    return db(config, f"""
        SELECT to_jsonb(count(*)) FROM communication_outbox
        WHERE account_id IN ('{UUID(buyer)}','{UUID(seller)}') AND state='pending';
    """)


def reminders(config, seller, seller_id, buyer, buyer_id, other, staff, token):
    trade = meetup(seller, buyer, publish(seller, staff, "Pickup reminder " + token))
    expect_status(404, preference, other, trade)
    expect_status(404, preference, other, trade, True)
    assert not preference(buyer, trade)["enabled"] and not preference(seller, trade)["enabled"]
    assert preference(seller, trade, True)["enabled"] and preference(buyer, trade, True)["enabled"]
    assert preference(seller, trade, True)["enabled"]
    assert not preference(buyer, trade, False)["enabled"] and preference(seller, trade)["enabled"]
    checkpoint = seller.call("GET", "/sync")["cursor"]
    advance(config, trade)
    wait_until(lambda: len(inbox(seller, trade["roomId"])) == 1, "No worker reminder reached the opted-in seller.")
    assert not inbox(buyer, trade["roomId"]) and delivered(config, trade) == 1
    assert preference(seller, trade)["sent"]
    assert not inbox(other, trade["roomId"])
    assert len(reminder_changes(seller, trade["roomId"], checkpoint)) == 1
    original = trade

    short = meetup(seller, buyer, publish(seller, staff, "Short notice pickup " + token), minutes=30)
    assert not preference(buyer, short)["canEnable"] and delivered(config, short) == 0
    expect_status(409, preference, buyer, short, True)
    action(buyer, short, "cancel")

    revoked = meetup(seller, buyer, publish(seller, staff, "Blocked reminder " + token))
    assert preference(buyer, revoked, True)["enabled"] and preference(seller, revoked, True)["enabled"]
    buyer.call("PUT", "/blocks/" + seller_id, {})
    try:
        assert preference(seller, revoked)["meetingRevision"] is None
    finally:
        buyer.call("DELETE", "/blocks/" + seller_id)
    assert not preference(seller, revoked)["enabled"] and not preference(buyer, revoked)["enabled"]
    advance(config, revoked)

    assert db(config, f"""
        WITH members AS (
            INSERT INTO membership(account_id,community_id,status,evidence_class,evidence_source,issued_at,expires_at)
            VALUES ('{UUID(seller_id)}','{CAMPUS}','active','demo_affiliation','synthetic_fixture',
                     statement_timestamp()-interval '1 day',statement_timestamp()+interval '3 days'),
                   ('{UUID(buyer_id)}','{CAMPUS}','active','demo_affiliation','synthetic_fixture',
                     statement_timestamp()-interval '1 day',statement_timestamp()+interval '3 days')
            RETURNING account_id
        ) SELECT to_jsonb(count(*)) FROM members;
    """) == 2
    campus = photo(seller, listing(seller, "Campus reminder " + token, community=CAMPUS), "lamp")
    campus_trade = meetup(seller, buyer, approve(staff, studio(seller, campus, "submit")))
    assert preference(seller, campus_trade, True)["enabled"]
    assert db(config, f"""
        WITH revoked AS (UPDATE membership SET expires_at=statement_timestamp()-interval '1 second'
            WHERE account_id='{UUID(buyer_id)}' AND community_id='{CAMPUS}' RETURNING account_id)
        SELECT to_jsonb(count(*)) FROM revoked;
    """) == 1
    assert preference(seller, campus_trade)["meetingRevision"] is None
    assert db(config, f"""
        WITH renewed AS (UPDATE membership SET expires_at=statement_timestamp()+interval '3 days'
            WHERE account_id='{UUID(buyer_id)}' AND community_id='{CAMPUS}' RETURNING account_id)
        SELECT to_jsonb(count(*)) FROM renewed;
    """) == 1
    assert not preference(seller, campus_trade)["enabled"]
    advance(config, campus_trade)

    orders = []
    for worker_first in (False, True):
        confirmed = meetup(seller, buyer, publish(seller, staff, f"Reschedule ordering {worker_first} " + token))
        assert preference(buyer, confirmed, True)["enabled"] and preference(seller, confirmed, True)["enabled"]
        pending = action(seller, confirmed, "propose-meeting", {"pickupZoneId": ZONE, "startsAt": utc_after(180)})
        revision = pending["meeting"]["revision"]
        checkpoint = seller.call("GET", "/sync")["cursor"]
        # Room dispatch shares the scheduler thread. Let its existing proposal
        # hints drain before deliberately holding these test accounts.
        wait_until(lambda: pending_deliveries(config, buyer_id, seller_id) == 0, "Proposal deliveries did not drain.")
        with ThreadPoolExecutor(max_workers=1) as pool:
            with account_guard(config, min(buyer_id, seller_id)) as holder:
                if worker_first:
                    advance(config, confirmed)
                    wait_until(lambda: waiting_on(config, holder) >= 1, "The due reminder worker did not reach the guard.")
                confirmation = pool.submit(action, buyer, pending, "confirm-meeting", {"meetingRevision": revision})
                if not worker_first:
                    wait_until(lambda: waiting_on(config, holder) >= 1, "The reschedule did not reach the guard.")
                    advance(config, confirmed)
                wait_until(lambda: waiting_on(config, holder) >= 2, "Expected both the worker and reschedule at the same lock.")
            replacement = confirmation.result(timeout=10)
        wait_until(lambda: delivered(config, confirmed) == (2 if worker_first else 0), "Unexpected retired-revision deliveries.")
        orders.append((confirmed, 2 if worker_first else 0))
        print(f"Reschedule race, worker first={worker_first}, retired revision recorded {orders[-1][1]} deliveries.", flush=True)
        assert not inbox(seller, confirmed["roomId"]) and not inbox(buyer, confirmed["roomId"])
        assert not reminder_changes(seller, confirmed["roomId"], checkpoint)
        assert preference(seller, replacement)["canEnable"] and not preference(seller, replacement)["enabled"]
        expect_status(409, preference, buyer, confirmed, True)
        action(buyer, replacement, "cancel")
    assert all(delivered(config, trade) == count for trade, count in orders)
    assert delivered(config, revoked) == 0 and delivered(config, campus_trade) == 0
    assert delivered(config, original) == 1
    cancelled = action(buyer, original, "cancel")
    assert cancelled["state"] == "CANCELLED" and not inbox(seller, original["roomId"])
    action(buyer, revoked, "cancel")
    action(buyer, campus_trade, "cancel")
    print("Real one-hour worker delivered only opted-in reminders, suppressed late/blocked meetings and respected both reschedule race orders.",
          flush=True)


def main():
    config = settings(SCOPE, demo=True)
    assert db(config, "SELECT to_jsonb(current_database()='ctnext_test' AND demo) FROM instance_realm;")
    token = uuid4().hex[:10]
    seller, seller_id = register("Bundle seller", token)
    buyer, buyer_id = register("Bundle buyer", token)
    other, _ = register("Bundle other", token)
    staff = Client(SCOPE)
    staff.demo("moderator")
    bundles(config, seller, buyer, other, staff, token)
    reminders(config, seller, seller_id, buyer, buyer_id, other, staff, token)


if __name__ == "__main__":
    main()
