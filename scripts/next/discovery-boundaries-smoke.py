#!/usr/bin/env python3
"""Verify discovery authority and score-neutral ordering on the synthetic Next test stack."""

import argparse
from datetime import datetime, timedelta, timezone
import json
import runpy
from time import monotonic, sleep
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request
from uuid import UUID, uuid4

from fixture_client import Client
from stack import settings
from trade_fixture import ROOT, SCOPE, ZONE, accept, approve, db, expect_status, register


CAMPUS = "00000000-0000-4000-8000-000000000101"
OTHER_CAMPUS = "00000000-0000-4000-8000-000000000102"
SAVED = "/me/saved-searches"
PHOTO = (ROOT / "deploy/next/fixtures/lamp.jpg").read_bytes()


def check_stack(config):
    guest = Client(SCOPE)
    assert guest.call("GET", "/session")["demoEnabled"], "Use the synthetic Next test stack."
    version = db(config, "SELECT to_json(max(version::integer)) FROM flyway_schema_history WHERE success AND version ~ '^[0-9]+$';")
    assert version >= 29, f"Discovery scope assertions require V29 or newer, found V{version}."
    return guest, version


def publish(seller, staff, title, *, zone=ZONE, community=None, attributes=None, defects="A fixture-only cosmetic mark."):
    draft = seller.call("POST", "/studio/listings", {
        "title": title, "description": "Synthetic discovery boundary fixture.", "condition": "good", "defects": defects,
        "priceMinor": 4800, "categoryId": "textbooks" if attributes else "home", "attributes": attributes or {},
        "scope": "campus" if community else "public", "communityId": community, "pickupZoneId": zone,
    })
    owner = "/studio/listings/" + draft["id"]
    photographed = seller.call("POST", owner + "/photos", revision=draft["revision"], upload=PHOTO)
    return approve(staff, seller.call("POST", owner + "/submit", {}, revision=photographed["revision"]))


def area(config, label, community=None):
    location = str(uuid4())
    campus = f"'{UUID(community)}'" if community else "NULL"
    assert db(config, f"""
        WITH made AS (INSERT INTO pickup_zone(id,name,suburb,latitude,longitude,demo,community_id)
            VALUES ('{location}','{label}','Synthetic Carlton',-37.80,144.97,true,{campus}) RETURNING id)
        SELECT to_json(id) FROM made;
    """) == location
    return location


def affiliates(config, buyer, seller):
    assert db(config, f"""
        WITH added AS (INSERT INTO membership(account_id,community_id,status,evidence_class,evidence_source,issued_at,expires_at)
            SELECT person, campus, 'active','demo_affiliation','synthetic_fixture',statement_timestamp(),
                statement_timestamp() + interval '2 days' FROM (VALUES
                ('{UUID(buyer)}'::uuid,'{CAMPUS}'::uuid),
                ('{UUID(seller)}'::uuid,'{CAMPUS}'::uuid),
                ('{UUID(seller)}'::uuid,'{OTHER_CAMPUS}'::uuid)) AS fixture(person,campus) RETURNING account_id)
        SELECT to_json(count(*)) FROM added;
    """) == 3


def browse(client, query, **criteria):
    return client.call("GET", "/listings?" + urlencode({"q": query, "limit": 30, **criteria}))


def ids(page):
    return [item["id"] for item in page["items"]]


def options(client, *, preview=False):
    return client.call("GET", "/catalog/options" + ("?demo=true" if preview else ""))


def zone_ids(payload):
    return {zone["id"] for zone in payload["zones"]}


def counts(page, expected):
    expected = {zone: count for zone, count in expected.items() if count}
    assert page["total"] == sum(expected.values()), page["total"]
    assert {item["id"]: item["count"] for item in page["radarZones"]} == expected, page["radarZones"]
    assert {item["id"]: item["count"] for item in page["facets"]["zones"]} == expected, page["facets"]


def media(client, path, status, *, partial=False):
    headers = {"Accept": "image/jpeg"}
    if partial:
        headers["Range"] = "bytes=0-1"
    def private(response):
        return {"private", "no-store"} <= {part.strip() for part in response.headers.get("Cache-Control", "").split(",")}
    try:
        with client.opener.open(Request(client.origin + path, headers=headers), timeout=15) as reply:
            assert reply.status == status, (path, reply.status)
            assert private(reply)
            assert reply.read(2) == b"\xff\xd8"
    except HTTPError as error:
        assert error.code == status, (path, error.code)
        assert private(error) and error.read(2) != b"\xff\xd8"


def alert_ids(client, saved):
    return {row["listing"]["id"] for row in client.call("GET", "/me/search-alerts")["items"] if row["searchId"] == saved["id"]}


def await_alerts(client, saved, expected):
    deadline = monotonic() + 18
    while monotonic() < deadline:
        if alert_ids(client, saved) == expected:
            return
        sleep(0.25)
    raise AssertionError(f"Expected {len(expected)} eligible alerts, got {alert_ids(client, saved)}")


def offer(client, listing, terms):
    return client.call("POST", "/listings/" + listing["id"] + "/offers", {"amountMinor": 4400, "terms": terms},
                       revision=listing["revision"])


def send(client, room, *, message, attachment=None):
    key = str(uuid4())
    return client.call("POST", room + "/messages", {"clientMessageId": key, "text": message, "attachmentId": attachment}, key=key)


def reclassify(config, zone, listing):
    assert db(config, f"""
        WITH changed AS (UPDATE pickup_zone SET community_id = '{CAMPUS}'
            WHERE id = '{UUID(zone)}' AND demo AND community_id IS NULL RETURNING id)
        SELECT to_json(count(*)) FROM changed;
    """) == 1
    assert db(config, f"""
        DO $$ BEGIN
            UPDATE listing SET editorial = 'approved' WHERE id = '{UUID(listing)}' AND demo;
            RAISE EXCEPTION 'The publication guard admitted a private area into a public listing';
        EXCEPTION WHEN check_violation THEN
            IF SQLERRM <> 'Choose a pickup area available to the listing audience' THEN RAISE; END IF;
        END $$;
        SELECT to_json(true);
    """)


def access_checks(config, guest, buyer, buyer_id, seller, seller_id, outsider, staff, token):
    query = "boundary" + uuid4().hex
    affiliates(config, buyer_id, seller_id)
    private_name = "Synthetic restricted area " + token
    private_zone = area(config, private_name, CAMPUS)
    old_name = "Synthetic reclassified area " + token
    old_zone = area(config, old_name)
    assert private_zone in zone_ids(options(buyer))
    for context in (guest, outsider):
        assert private_zone not in zone_ids(options(context))
    assert private_zone not in zone_ids(options(guest, preview=True))

    bad_draft = {"title": "Synthetic incompatible draft", "pickupZoneId": private_zone}
    expect_status(422, seller.call, "POST", "/studio/listings", {**bad_draft, "scope": "public", "communityId": CAMPUS})
    expect_status(422, seller.call, "POST", "/studio/listings", {**bad_draft, "scope": "campus", "communityId": OTHER_CAMPUS})

    denied = {"name": "Unavailable filter", "q": query, "alerts": True}
    expect_status(422, outsider.call, "POST", SAVED, {**denied, "scope": "nearby", "zone": private_zone, "radiusKm": 1})
    expect_status(422, outsider.call, "POST", SAVED, {**denied, "scope": "explore", "area": private_zone})
    expect_status(403, outsider.call, "POST", SAVED, {**denied, "scope": "campus", "community": CAMPUS})
    old_search = outsider.call("POST", SAVED, {**denied, "name": "Previously public origin", "scope": "nearby", "zone": old_zone, "radiusKm": 1})
    campus_search = buyer.call("POST", SAVED, {**denied, "name": "Permitted campus area", "scope": "campus", "community": CAMPUS, "area": private_zone})
    assert campus_search["area"] == private_zone
    safe = publish(seller, staff, "Public control " + query)
    campus = publish(seller, staff, "Campus control " + query, zone=private_zone, community=CAMPUS)
    old = publish(seller, staff, "Previously public item " + query, zone=old_zone)
    reserved_item = publish(seller, staff, "Synthetic obligation " + uuid4().hex, zone=old_zone)

    campus_page = browse(buyer, query, scope="campus", community=CAMPUS)
    assert ids(campus_page) == [campus["id"]]
    counts(campus_page, {private_zone: 1})
    for context in (guest, outsider):
        counts(browse(context, query, scope="campus", community=CAMPUS), {})
        counts(browse(context, query, scope="nearby", zone=private_zone, radiusKm=1), {})
        public = browse(context, query, scope="nearby", zone=ZONE, radiusKm=1)
        assert set(ids(public)) == {safe["id"], old["id"]}, [item["title"] for item in public["items"]]
        counts(public, {ZONE: 1, old_zone: 1})
        forbidden = browse(context, query, scope="explore", area=private_zone)
        assert forbidden["total"] == 0 and not forbidden["items"] and not forbidden["facets"]["zones"]
        assert private_zone not in json.dumps(forbidden) and private_name not in json.dumps(forbidden)
        expect_status(404, context.call, "GET", "/listings/" + campus["id"])
    await_alerts(outsider, old_search, {safe["id"], old["id"]})
    await_alerts(buyer, campus_search, {campus["id"]})
    print("PASS scope, authorized zone options and exact search, Radar and facet counts")

    old_public = outsider.call("GET", "/listings/" + old["id"])
    assert old_public["title"] == old["title"]
    old_photo = old_public["photos"][0]
    media(outsider, old_photo["url"], 200)
    media(outsider, old_photo["thumbnailUrl"], 206, partial=True)
    buyer.call("PUT", "/me/favorites/" + old["id"])
    old_offer = offer(buyer, old, "Synthetic private terms " + token)
    old_room = "/rooms/" + old_offer["roomId"]
    assert buyer.call("GET", "/me/offers/" + old_offer["id"])["terms"] == old_offer["terms"]
    caption = "Synthetic restricted room message " + token
    uploaded = buyer.call("POST", old_room + "/media", upload=PHOTO)
    send(buyer, old_room, message=caption, attachment=uploaded["id"])
    room_photo = "/api/v2" + old_room + "/media/" + uploaded["id"]
    media(seller, room_photo, 200)
    accepted_offer = offer(buyer, reserved_item, "Existing structured obligation")
    reserved = accept(seller, accepted_offer)
    trade = "/me/trades/" + reserved["tradeId"]
    assert buyer.call("GET", trade)["snapshot"]["title"] == reserved_item["title"]

    reclassify(config, old_zone, old["id"])
    for context in (guest, outsider, buyer):
        # Even the campus member cannot retrieve an old public item bound to the newly restricted area.
        expect_status(404, context.call, "GET", "/listings/" + old["id"])
        media(context, old_photo["url"], 404)
        media(context, old_photo["thumbnailUrl"], 404, partial=True)
        public = browse(context, query, scope="nearby", zone=ZONE, radiusKm=1)
        assert ids(public) == [safe["id"]]
        counts(public, {ZONE: 1})
    assert old_zone not in zone_ids(options(outsider)) and old_zone in zone_ids(options(buyer))
    counts(browse(outsider, query, scope="nearby", zone=old_zone, radiusKm=1), {})
    expect_status(422, outsider.call, "PATCH", SAVED + "/" + old_search["id"], {"radiusKm": 2})
    assert alert_ids(outsider, old_search) == set()
    assert old["id"] not in {row["id"] for row in buyer.call("GET", "/me/favorites")["items"]}
    expect_status(404, offer, outsider, old, "Synthetic attempted new offer")
    expect_status(404, outsider.call, "POST", "/listings/" + old["id"] + "/rooms", {}, revision=old["revision"])
    expect_status(404, outsider.call, "GET", old_room)
    room = buyer.call("GET", old_room)
    assert room["listingId"] is None and room["title"] == "Listing conversation" and "send-message" not in room["allowedActions"]
    assert not buyer.call("GET", old_room + "/messages")["messages"]
    expect_status(403, send, buyer, old_room, message=caption)
    media(seller, room_photo, 404)

    state = buyer.call("GET", trade)
    assert state["state"] == "RESERVED" and "cancel" in state["allowedActions"]
    assert state["snapshot"]["title"] == "Reserved item" and state["snapshot"]["amountMinor"] == 4400
    assert state["snapshot"]["pickupZoneId"] is None and state["snapshot"]["terms"] is None
    cancelled = buyer.call("POST", "/trades/" + state["id"] + "/cancel", {}, revision=state["version"])
    assert cancelled["state"] == "CANCELLED"
    assert any(event["type"] == "TradeCancelled.v1" for event in buyer.call("GET", trade + "/events"))
    expect_status(404, outsider.call, "GET", trade)
    print("PASS reclassified public listing, photos, room text/media and retained structured cancellation")

    staff.call("POST", f"/staff/memberships/{CAMPUS}/{buyer_id}", {"action": "revoke"})
    assert private_zone not in zone_ids(options(buyer))
    counts(browse(buyer, query, scope="campus", community=CAMPUS), {})
    assert alert_ids(buyer, campus_search) == set()
    expect_status(403, buyer.call, "PATCH", SAVED + "/" + campus_search["id"], {"area": private_zone})
    print("PASS saved search origin and scope validation, delivered alert rechecks and affiliation revocation")

    for participant in (buyer, seller):
        expect_status(404, participant.call, "GET", "/me/offers/" + old_offer["id"])
        assert not participant.call("GET", old_room + "/offers")
        historical = participant.call("GET", "/me/offers/" + accepted_offer["id"])
        assert historical["title"] == "Reserved item" and historical["terms"] is None and not historical["allowedActions"]
    print("PASS invalid open offer projections and redacted historical accepted offer")


def isbn(code):
    digit = (10 - sum(int(digit) * (1 if i % 2 == 0 else 3) for i, digit in enumerate(code)) % 10) % 10
    return code + str(digit)


def ranking_checks(config, guest, seller, seller_id, cold, staff, token):
    serial = str(int(token, 16) % 10**9).zfill(9)
    isbn_one = isbn("978" + serial)
    isbn_other = isbn("979" + serial[::-1])
    formatted = "-".join((isbn_one[:3], isbn_one[3:6], isbn_one[6:12], isbn_one[12:]))
    attrs = {"semester": "Semester 1", "isbn": formatted}
    books = options(guest)["categories"]
    assert any(entry["key"] == "semester" for category in books if category["id"] == "textbooks" for entry in category["attributes"])
    older = publish(seller, staff, "Foundations of ecology " + token, attributes=attrs)
    newer = publish(cold, staff, "Field guide to wetlands " + token, attributes=attrs)
    other_term = publish(cold, staff, "Environmental chemistry " + token, attributes={**attrs, "semester": "Semester 2"})
    publish(cold, staff, "Wetland soil handbook " + token, attributes={**attrs, "isbn": isbn_other})
    assert ids(browse(guest, isbn_one, scope="explore", category="textbooks", semester="semester 2")) == [other_term["id"]]
    filters = {"scope": "explore", "category": "textbooks", "semester": "SEMESTER 1"}
    orders = ("relevance", "newest", "price-asc")
    expected = [newer["id"], older["id"]]
    for order in orders:
        normal = browse(guest, formatted, sort=order, **filters)
        assert ids(normal) == expected and normal["total"] == 2, (order, ids(normal), normal["total"], expected)
        assert all(item["seller"]["score"] is None for item in normal["items"])
    assert ids(browse(guest, isbn_one, minScore=70, **filters)) == expected
    assert not ids(browse(guest, isbn_one, minScore=70, includeNew="false", **filters))

    ledger = runpy.run_path(str(ROOT / "scripts/next/trust-ledger-smoke.py"))
    yesterday = datetime.now(timezone.utc) - timedelta(days=1)
    ledger["history_fixture"](config, seller_id, 5, [str(uuid4()) for _ in range(5)], yesterday)
    for order in orders:
        normal = browse(guest, formatted, sort=order, **filters)
        assert ids(normal) == expected
        assert {item["id"]: item["seller"]["score"] for item in normal["items"]} == {newer["id"]: None, older["id"]: 78}
    assert ids(browse(guest, isbn_one, minScore=70, includeNew="false", **filters)) == [older["id"]]
    assert ids(browse(guest, isbn_one, minScore=70, includeNew="true", **filters)) == expected
    assert ids(browse(guest, isbn_one, minScore=90, includeNew="true", **filters)) == [newer["id"]]
    assert ids(browse(guest, isbn_one, minScore=90, **filters)) == [newer["id"]]
    assert not ids(browse(guest, isbn_one, minScore=90, includeNew="false", **filters))
    print("PASS normalized ISBN and semester, cold inclusion, explicit trust thresholds, score-independent ordered IDs")


def browser_fixture(staff, token):
    hidden_seller, hidden_account = register("Compare first seller", token)
    visible_seller, visible_account = register("Compare second seller", token)
    query = "compare" + token
    first = publish(hidden_seller, staff, "Withhold comparison " + query, defects="Hidden comparison defect " + token)
    second = publish(visible_seller, staff, "Retain comparison " + query, defects="Visible comparison defect " + token)
    print(json.dumps({"query": query, "first": first, "second": second, "firstSeller": hidden_account, "secondSeller": visible_account}))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--browser-fixture", action="store_true")
    parser.add_argument("--checks", choices=("all", "access", "ranking"), default="all")
    args = parser.parse_args()
    config = settings(SCOPE, demo=True)
    guest, version = check_stack(config)
    token = uuid4().hex[:16]
    staff = Client(SCOPE)
    staff.demo("moderator")
    if args.browser_fixture:
        browser_fixture(staff, token)
        return
    print(f"Synthetic discovery contract on V{version}")
    seller, seller_id = register("Discovery seller", token)
    outsider, _ = register("Discovery outsider", token)
    if args.checks != "access":
        ranking_checks(config, guest, seller, seller_id, outsider, staff, token)
    if args.checks != "ranking":
        buyer, buyer_id = register("Discovery buyer", token)
        access_checks(config, guest, buyer, buyer_id, seller, seller_id, outsider, staff, token)


if __name__ == "__main__":
    main()
