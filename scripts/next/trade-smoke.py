"""Exercise real trade commands and reconcile their records in the synthetic ctnext-test stack."""

from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
from threading import Barrier
from time import monotonic, sleep
from uuid import UUID, uuid4

from fixture_client import Client
from stack import compose, settings


ROOT = Path(__file__).resolve().parents[2]
SCOPE = "test"
ZONE = "00000000-0000-4000-8000-000000000201"
RESERVED = "TradeReserved.v1"
EXPIRED = "TradeExpired.v1"


def db(config, statement):
    assert config["CTNEXT_DATABASE"] == "ctnext_test" and config["CTNEXT_DEMO"] == "true"
    reply = compose(
        SCOPE, config, "exec", "-T", "db", "psql", "-XAtq", "-v", "ON_ERROR_STOP=1",
        "-U", "ctnext_test_owner", "-d", "ctnext_test", input=statement, text=True, capture_output=True,
    )
    return json.loads(reply.stdout)


def register(label, token):
    client = Client(SCOPE)
    reply = client.call("POST", "/session/register", {
        "email": f"trade-{label.lower().replace(' ', '-')}-{token}@demo.invalid",
        "password": uuid4().hex,
        "displayName": f"Trade Test {label}",
    })
    assert reply["demoEnabled"] and reply["viewer"]["demo"] and not reply["viewer"]["staff"]
    client.csrf = reply["csrfToken"]
    return client, reply["viewer"]["id"]


def publish(seller, staff, title, available_until=None):
    item = seller.call("POST", "/studio/listings", {
        "title": title,
        "description": "A synthetic reading lamp used to check offer and reservation records.",
        "condition": "good",
        "defects": "A cosmetic mark on the base.",
        "priceMinor": 4800,
        "categoryId": "home",
        "scope": "public",
        "pickupZoneId": ZONE,
        "pickupPreference": "flexible",
        "availableUntil": available_until,
    })
    owner = "/studio/listings/" + item["id"]
    photo = (ROOT / "deploy/next/fixtures/lamp.jpg").read_bytes()
    item = seller.call("POST", owner + "/photos", revision=item["revision"], upload=photo)
    waiting = seller.call("POST", owner + "/submit", {}, revision=item["revision"])
    return approve(staff, waiting)


def approve(staff, waiting):
    review = "/review/listings/" + waiting["id"]
    assigned = staff.call("POST", review + "/assign", {}, revision=waiting["revision"])
    published = staff.call("POST", review + "/approve", {"reason": "Checked synthetic fixture."},
                           revision=assigned["revision"])
    assert published["editorial"] == "approved"
    return published


def propose(buyer, item, amount, key=None):
    return buyer.call("POST", f"/listings/{item['id']}/offers", {"amountMinor": amount},
                      revision=item["revision"], key=key)


def accept(client, offer, key=None):
    return client.call("POST", f"/offers/{offer['id']}/accept", {}, revision=offer["revision"], key=key)


def expect_status(status, operation, *args, **kwargs):
    try:
        operation(*args, **kwargs)
    except RuntimeError as error:
        assert f"HTTP {status}," in str(error), str(error)
    else:
        raise AssertionError(f"Expected HTTP {status} from {operation.__name__}")


def race(seller, commands):
    start = Barrier(len(commands), timeout=10)

    def run(command):
        offer, key = command
        start.wait()
        try:
            return key, offer, 200, accept(seller, offer, key)
        except RuntimeError as error:
            if "HTTP 409," in str(error):
                return key, offer, 409, None
            raise

    with ThreadPoolExecutor(max_workers=len(commands)) as executor:
        return list(executor.map(run, commands))


def timeline(client, trade_id):
    return client.call("GET", f"/me/trades/{trade_id}/events")


def read_trade(config, listing_id):
    listing = UUID(listing_id)
    return db(config, f"""
        SELECT jsonb_build_object(
            'reserved', l.reserved,
            'offers', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                'id', o.id, 'buyer', o.buyer_id, 'state', o.state, 'amountMinor', o.amount_minor
            ) ORDER BY o.id), '[]') FROM deal_offer o WHERE o.listing_id = l.id),
            'trades', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                'id', t.id, 'offer', t.offer_id, 'buyer', t.buyer_id, 'seller', t.seller_id,
                'state', t.state, 'reservedAt', t.reserved_at, 'deadline', t.deadline,
                'snapshot', t.snapshot, 'events', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                    'type', e.event_type, 'occurredAt', e.occurred_at
                ) ORDER BY e.occurred_at, e.id), '[]') FROM trade_event e WHERE e.trade_id = t.id)
            ) ORDER BY t.reserved_at, t.id), '[]') FROM trade t WHERE t.listing_id = l.id),
            'acceptReceipts', (SELECT count(*) FROM trade_command_receipt r
                JOIN deal_offer o ON o.id = r.offer_id WHERE o.listing_id = l.id AND r.command = 'accept')
        ) FROM listing l WHERE l.id = '{listing}' AND l.demo;
    """)


def epoch(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def verify_claim(config, item, winner, buyer_id, seller_id, record):
    state = read_trade(config, item["id"])
    assert state["reserved"] and state["acceptReceipts"] == 1
    assert Counter(offer["state"] for offer in state["offers"]) == {"ACCEPTED": 1, "ITEM_CLAIMED": 1}
    accepted = next(offer for offer in state["offers"] if offer["state"] == "ACCEPTED")
    assert accepted == {"id": winner["id"], "buyer": buyer_id, "state": "ACCEPTED", "amountMinor": winner["amountMinor"]}
    assert len(state["trades"]) == 1
    trade = state["trades"][0]
    assert (trade["id"], trade["offer"], trade["buyer"], trade["seller"], trade["state"]) == (
        winner["tradeId"], winner["id"], buyer_id, seller_id, "RESERVED")
    snapshot = trade["snapshot"].copy()
    pickup_by = epoch(snapshot.pop("availableUntil"))
    assert pickup_by == epoch(item["availableUntil"]) == epoch(winner["reservationDeadline"])
    assert snapshot == {
        "title": item["title"], "condition": item["condition"], "defects": item["defects"],
        "scope": "public", "amountMinor": winner["amountMinor"], "currency": "AUD",
        "pickupZoneId": ZONE, "listingRevision": item["materialRevision"],
    }
    assert epoch(trade["reservedAt"]) < epoch(trade["deadline"]) == epoch(winner["reservationDeadline"])
    assert len(trade["events"]) == len(record) == 1
    assert trade["events"][0]["type"] == record[0]["type"] == RESERVED
    assert epoch(trade["events"][0]["occurredAt"]) == epoch(record[0]["occurredAt"])


def verify_expiry(config, guest, seller, claimant, buyer, item, old_offer, old_key, winner, competition):
    # Move the deadline of only this run's synthetic trade, then let the real worker expire it.
    changed = db(config, f"""
        WITH changed AS (
            UPDATE trade t SET deadline = clock_timestamp() + interval '150 milliseconds'
            FROM listing l
            WHERE t.id = '{UUID(winner["tradeId"])}' AND l.id = t.listing_id AND l.id = '{UUID(item["id"])}'
                AND l.demo AND t.state = 'RESERVED' RETURNING t.id
        ) SELECT to_jsonb(count(*)) FROM changed;
    """)
    assert changed == 1
    retries = [(old_offer, old_key), (competition, str(uuid4()))] * 5
    assert Counter(result[2] for result in race(seller, retries)) == {200: 5, 409: 5}
    stop = monotonic() + 15
    while True:
        previous = timeline(claimant, winner["tradeId"])
        if [event["type"] for event in previous] == [RESERVED, EXPIRED]:
            break
        if monotonic() >= stop:
            raise AssertionError("Reservation expiry did not reach the participant timeline")
        sleep(0.25)

    assert epoch(previous[0]["occurredAt"]) <= epoch(previous[1]["occurredAt"])
    old = next(offer for offer in claimant.call("GET", "/me/offers") if offer["id"] == winner["id"])
    assert old["state"] == "EXPIRED"
    available = guest.call("GET", f"/listings/{item['id']}")
    replacement = propose(buyer, available, 3700)
    claimed = accept(seller, replacement)
    assert claimed["tradeId"] != winner["tradeId"]
    state = read_trade(config, item["id"])
    assert state["reserved"] and state["acceptReceipts"] == 2
    assert [trade["state"] for trade in state["trades"]] == ["EXPIRED", "RESERVED"]
    assert [[event["type"] for event in trade["events"]] for trade in state["trades"]] == [[RESERVED, EXPIRED], [RESERVED]]
    print("Expired claim released once while replays and losing accepts raced, then a fresh offer reserved it.")


def verify_stale_terms(config, seller, staff, buyer, token):
    item = publish(seller, staff, f"Stale terms fixture {token}")
    key = str(uuid4())
    offer = propose(buyer, item, 2900, key)
    path = f"/studio/listings/{item['id']}"
    revised = seller.call("PATCH", path, {"priceMinor": 5100}, revision=item["revision"])
    pending = seller.call("POST", path + "/submit", {}, revision=revised["revision"])
    current = approve(staff, pending)
    assert current["materialRevision"] > item["materialRevision"]
    expect_status(409, accept, seller, offer)
    expect_status(404, propose, buyer, item, 2900, key)
    expect_status(412, propose, buyer, item, 2900)
    replacement = propose(buyer, current, 3150)
    state = read_trade(config, item["id"])
    assert not state["reserved"] and not state["trades"] and state["acceptReceipts"] == 0
    assert {row["id"]: row["state"] for row in state["offers"]} == {
        offer["id"]: "ITEM_CHANGED", replacement["id"]: "OPEN",
    }
    seller.call("POST", path + "/hide", {}, revision=current["revision"])
    print("Material edit rejected the old offer, its replay and stale client terms without a reservation.")


def main():
    config = settings(SCOPE, demo=True)
    assert db(config, "SELECT to_jsonb(demo) FROM instance_realm WHERE singleton;") is True
    token = uuid4().hex[:12]
    guest, staff = Client(SCOPE), Client(SCOPE)
    assert staff.demo("moderator")["viewer"]["staff"]
    seller, seller_id = register("Seller", token)
    first, first_id = register("First buyer", token)
    second, second_id = register("Second buyer", token)
    outsider, _ = register("Outsider", token)

    pickup_by = (datetime.now(timezone.utc) + timedelta(minutes=20)).replace(microsecond=0).isoformat()
    item = publish(seller, staff, f"Exclusive claim fixture {token}", pickup_by)
    live = guest.call("GET", f"/listings/{item['id']}")
    assert live["revision"] == item["revision"] and live["title"] == item["title"]
    propose_key = str(uuid4())
    first_offer = propose(first, live, 3100, propose_key)
    assert propose(first, live, 3100, propose_key) == first_offer
    expect_status(409, propose, first, live, 3101, propose_key)
    second_offer = propose(second, live, 3600)
    expect_status(404, accept, first, first_offer)
    expect_status(404, accept, outsider, second_offer)
    expect_status(409, accept, seller, {**first_offer, "revision": first_offer["revision"] + 1})

    offers = (first_offer, second_offer)
    commands = [(offers[index % 2], str(uuid4())) for index in range(20)]
    results = race(seller, commands)
    assert Counter(result[2] for result in results) == {200: 1, 409: 19}
    winning_key, won_offer, _, winner = next(result for result in results if result[2] == 200)
    assert winner["state"] == "ACCEPTED" and winner["side"] == "SELLER"
    claimant, claimant_id, losing_buyer, competing_offer = (
        (first, first_id, second, second_offer) if won_offer == first_offer else
        (second, second_id, first, first_offer)
    )
    replays = race(seller, [(won_offer, winning_key)] * 10)
    assert all(status == 200 and reply == winner for _, _, status, reply in replays)
    expect_status(409, accept, seller, competing_offer, winning_key)

    path = f"/me/trades/{winner['tradeId']}/events"
    record = timeline(seller, winner["tradeId"])
    assert timeline(claimant, winner["tradeId"]) == record
    for client, side in ((seller, "SELLER"), (claimant, "BUYER")):
        card = next(offer for offer in client.call("GET", "/me/offers") if offer["id"] == winner["id"])
        assert (card["side"], card["tradeId"], card["amountMinor"], card["state"]) == (
            side, winner["tradeId"], winner["amountMinor"], "ACCEPTED")
    expect_status(401, guest.call, "GET", path)
    expect_status(404, outsider.call, "GET", path)
    expect_status(404, losing_buyer.call, "GET", path)
    expect_status(404, guest.call, "GET", f"/listings/{item['id']}")
    assert not outsider.call("GET", "/me/offers")
    verify_claim(config, item, winner, claimant_id, seller_id, record)
    print("20 competing accepts committed 1 reservation, 1 snapshot, 1 event and 1 receipt. Ten replays agreed.")

    verify_expiry(config, guest, seller, claimant, losing_buyer, item, won_offer, winning_key, winner, competing_offer)
    verify_stale_terms(config, seller, staff, claimant, token)


if __name__ == "__main__":
    main()
