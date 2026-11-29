#!/usr/bin/env python3
"""Run the Want Board contract against the isolated synthetic Next test stack."""

from datetime import datetime, timedelta, timezone
import json
from time import monotonic, sleep
from uuid import UUID, uuid4

from fixture_client import Client
from stack import settings
from trade_fixture import ROOT, SCOPE, ZONE, approve, db, expect_status, propose, register


BOARD = "/want-board"
REQUESTS = BOARD + "/requests"
CAMPUS = "00000000-0000-4000-8000-000000000101"
PARKVILLE = "00000000-0000-4000-8000-000000000202"


def after(**duration):
    return (datetime.now(timezone.utc) + timedelta(**duration)).isoformat(timespec="seconds")


def publish(seller, moderator, title, *, zone=ZONE, community=None):
    draft = seller.call("POST", "/studio/listings", {
        "title": title, "description": "Synthetic Want Board acceptance listing.", "condition": "good",
        "defects": "None known.", "priceMinor": 4800, "categoryId": "home", "pickupZoneId": zone,
        "scope": "campus" if community else "public", "communityId": community,
    })
    owner = "/studio/listings/" + draft["id"]
    photo = (ROOT / "deploy/next/fixtures/lamp.jpg").read_bytes()
    ready = seller.call("POST", owner + "/photos", revision=draft["revision"], upload=photo)
    return approve(moderator, seller.call("POST", owner + "/submit", {}, revision=ready["revision"]))


def criteria(token, **overrides):
    return {
        "title": "Private buyer working title " + token, "keywords": token, "categoryIds": ["home"],
        "minPriceMinor": 4500, "maxPriceMinor": 5000, "conditions": ["good"], "publicScope": True,
        "campusIds": [], "pickupZoneIds": [ZONE, PARKVILLE], "radiusZoneId": None, "radiusKm": None,
        "deadline": after(days=2), "alertsEnabled": False,
        **overrides,
    }


def path(request):
    return REQUESTS + "/" + request["id"]


def edit(buyer, request, **changes):
    return buyer.call("PUT", path(request), {**request["criteria"], **changes}, revision=request["revision"])


def matches(buyer, request):
    return buyer.call("GET", path(request) + "/matches")


def match_ids(buyer, request):
    return [entry["listing"]["id"] for entry in matches(buyer, request)["items"]]


def seller_request(seller, request):
    return next((row for row in seller.call("GET", BOARD + "/selling")["items"] if row["id"] == request["id"]), None)


def proposal(seller, request, listing, *, revision=None, listing_revision=None):
    return seller.call("POST", path(request) + "/proposals", {
        "listingId": listing["id"], "listingRevision": listing["revision"] if listing_revision is None else listing_revision,
    }, revision=request["revision"] if revision is None else revision)


def digests(buyer, request):
    return [entry["match"]["listing"] for entry in buyer.call("GET", BOARD + "/alerts")["items"]
            if entry["requestId"] == request["id"]]


def schedule(config, request, *, held=False, expire=False):
    when = "statement_timestamp() + interval '1 hour'" if held else "statement_timestamp() - interval '1 second'"
    deadline = ", deadline = statement_timestamp()" if expire else ""
    assert db(config, f"""
        WITH changed AS (UPDATE want_request SET next_digest_at = {when}{deadline}
            WHERE id = '{UUID(request['id'])}' AND alerts_enabled RETURNING id)
        SELECT to_jsonb(count(*)) FROM changed;
    """) == 1


def digest_state(config, request):
    return db(config, f"""
        SELECT jsonb_build_object('waiting', r.next_digest_at <= statement_timestamp(),
            'rows', (SELECT count(*) FROM want_match_alert WHERE request_id = r.id))
        FROM want_request r WHERE r.id = '{UUID(request['id'])}';
    """)


def wait_for_digest(config, request, expected):
    timeout = monotonic() + 15
    while monotonic() < timeout:
        state = digest_state(config, request)
        if state["waiting"] is not True:
            assert state["rows"] == expected, state
            return
        sleep(0.25)
    raise AssertionError("The scheduled Want Board scan did not collect its due request.")


def grant_membership(config, *accounts):
    records = ", ".join(f"('{UUID(account)}'::uuid)" for account in accounts)
    assert db(config, f"""
        WITH granted AS (
            INSERT INTO membership(account_id, community_id, status, evidence_class, evidence_source, issued_at, expires_at)
            SELECT id, '{CAMPUS}', 'active', 'demo_affiliation', 'synthetic_fixture',
                statement_timestamp(), statement_timestamp() + interval '1 day' FROM (VALUES {records}) AS members(id)
            RETURNING account_id
        ) SELECT to_jsonb(count(*)) FROM granted;
    """) == len(accounts)


def validate_and_rank(buyer, seller, outsider, moderator, token):
    primary = publish(seller, moderator, token)
    alternate = publish(outsider, moderator, "Recent desk lamp " + token, zone=PARKVILLE)
    data = criteria(token)
    expect_status(422, buyer.call, "POST", REQUESTS, {"title": data["title"]})
    expect_status(422, buyer.call, "POST", REQUESTS, {**data, "pickupZoneIds": [], "radiusKm": 2})
    expect_status(422, buyer.call, "POST", REQUESTS, {**data, "publicScope": False, "campusIds": [CAMPUS]})
    assert not buyer.call("GET", REQUESTS)["items"]
    key = str(uuid4())
    request = buyer.call("POST", REQUESTS, data, key=key)
    assert buyer.call("POST", REQUESTS, data, key=key) == request
    expect_status(409, buyer.call, "POST", REQUESTS, {**data, "title": "Different valid request"}, key=key)
    assert len(buyer.call("GET", REQUESTS)["items"]) == 1
    assert request["revision"] == 1 and request["state"] == "open"
    expect_status(404, seller.call, "GET", path(request))
    expect_status(404, seller.call, "GET", path(request) + "/matches")
    expect_status(404, seller.call, "PUT", path(request), data, revision=1)
    expect_status(404, seller.call, "DELETE", path(request), revision=1)
    assert match_ids(buyer, request) == [primary["id"], alternate["id"]]
    result = matches(buyer, request)["items"][0]
    assert "Within your budget" in result["reasons"] and "Requested keywords" in result["reasons"]
    for filters in ({"maxPriceMinor": 4700}, {"conditions": ["like-new"]}, {"keywords": "unrelatedsyntheticword"},
                    {"categoryIds": ["electronics"]}, {"pickupZoneIds": ["00000000-0000-4000-8000-000000000204"]}):
        request = edit(buyer, request, **filters)
        assert not match_ids(buyer, request)
        assert seller_request(seller, request) is None
        request = edit(buyer, request, **data)
    request = edit(buyer, request, pickupZoneIds=[], radiusZoneId=ZONE, radiusKm=1)
    assert match_ids(buyer, request) == [primary["id"]]
    assert matches(buyer, request)["items"][0]["distanceKm"] == 0
    expect_status(412, buyer.call, "PUT", path(request), data, revision=request["revision"] - 1)
    request = edit(buyer, request, **data)
    seller_row = seller_request(seller, request)
    assert set(seller_row) == {"id", "revision", "categories", "minPriceMinor", "maxPriceMinor", "conditions", "deadline", "listings"}
    assert [row["listing"]["id"] for row in seller_row["listings"]] == [primary["id"]]
    assert data["title"] not in json.dumps(seller_row)
    assert not digests(buyer, request) and not matches(buyer, request)["proposals"]
    print("PASS Want Board CRUD, half-completed rejection, ownership, hard filters, ranking and match reasons")
    return request, primary, alternate


def proposal_and_trade(config, buyer, seller, request, primary, alternate):
    expect_status(404, proposal, buyer, request, primary)
    expect_status(404, proposal, seller, request, alternate)
    expect_status(412, proposal, seller, request, primary, revision=request["revision"] - 1)
    expect_status(412, proposal, seller, request, primary, listing_revision=primary["revision"] - 1)
    result = proposal(seller, request, primary)
    assert proposal(seller, request, primary) == result
    for consent in (True, False):
        request = edit(buyer, request, alertsEnabled=consent)
        shown = seller_request(seller, request)
        assert shown["listings"][0]["proposed"]
        assert proposal(seller, shown, primary) == result
        assert matches(buyer, request)["proposals"][0]["match"]["listing"]["id"] == primary["id"]
    assert db(config, f"""
        SELECT jsonb_build_array(
            (SELECT count(*) FROM deal_room WHERE listing_id = '{UUID(primary['id'])}'),
            (SELECT count(*) FROM deal_offer WHERE listing_id = '{UUID(primary['id'])}'),
            (SELECT count(*) FROM want_listing_proposal WHERE request_id = '{UUID(request['id'])}'));
    """) == [0, 0, 1]
    suggestion, = matches(buyer, request)["proposals"]
    assert suggestion["match"]["listing"]["id"] == primary["id"] and seller_request(seller, request)["listings"][0]["proposed"]
    expect_status(403, propose, seller, primary, 4600)
    room = buyer.call("POST", f"/listings/{primary['id']}/rooms", {}, revision=primary["revision"])
    room_path = "/rooms/" + room["id"]
    assert seller.call("GET", room_path)["id"] == room["id"]
    opened = propose(buyer, primary, 4600)
    assert (opened["roomId"], opened["proposerSide"]) == (room["id"], "BUYER")
    countered = seller.call("POST", "/offers/" + opened["id"] + "/counter", {"amountMinor": 4700}, revision=opened["revision"])
    assert (countered["roomId"], countered["proposerSide"]) == (room["id"], "SELLER")
    buyer.call("DELETE", path(request), revision=request["revision"])
    assert buyer.call("GET", path(request))["state"] == "closed"
    assert not match_ids(buyer, request) and seller_request(seller, request) is None
    expect_status(404, proposal, seller, request, primary)
    assert buyer.call("GET", room_path)["id"] == room["id"]
    print("PASS idempotent seller proposal, no synthetic buyer offer, buyer room and two-sided negotiation")


def digest_checks(config, buyer, seller, primary, alternate, token):
    disabled = buyer.call("POST", REQUESTS, criteria(token, alertsEnabled=True))
    schedule(config, disabled, held=True)
    disabled = buyer.call("PUT", path(disabled) + "/consent", {"alertsEnabled": False}, revision=disabled["revision"])
    assert digest_state(config, disabled) == {"waiting": None, "rows": 0}
    assert not digests(buyer, disabled)

    expired = buyer.call("POST", REQUESTS, criteria(token, alertsEnabled=True))
    schedule(config, expired, held=True)
    schedule(config, expired, expire=True)
    assert buyer.call("GET", path(expired))["state"] == "expired"
    assert not match_ids(buyer, expired) and seller_request(seller, expired) is None

    revised = buyer.call("POST", REQUESTS, criteria(token, alertsEnabled=True))
    schedule(config, revised, held=True)
    revised = edit(buyer, revised, maxPriceMinor=4700)
    schedule(config, revised)

    allowed = buyer.call("POST", REQUESTS, criteria(token, alertsEnabled=True))
    schedule(config, allowed)
    wait_for_digest(config, allowed, 2)
    wait_for_digest(config, expired, 0)
    wait_for_digest(config, revised, 0)
    assert not digests(buyer, expired) and not digests(buyer, revised)
    assert {row["id"] for row in digests(buyer, allowed)} == {primary["id"], alternate["id"]}
    schedule(config, allowed)
    wait_for_digest(config, allowed, 2)
    for operation in ("PUT", "DELETE"):
        buyer.call(operation, "/blocks/" + primary["seller"]["id"])
        if operation == "PUT":
            assert [row["id"] for row in digests(buyer, allowed)] == [alternate["id"]]
            assert seller_request(seller, allowed) is None

    studio = "/studio/listings/" + primary["id"]
    hidden = seller.call("POST", studio + "/hide", {}, revision=primary["revision"])
    assert [row["id"] for row in digests(buyer, allowed)] == [alternate["id"]]
    schedule(config, allowed)
    wait_for_digest(config, allowed, 2)
    relisted = seller.call("POST", studio + "/relist", {}, revision=hidden["revision"])
    schedule(config, allowed)
    wait_for_digest(config, allowed, 3)
    assert {row["id"]: row["revision"] for row in digests(buyer, allowed)} == {
        relisted["id"]: relisted["revision"], alternate["id"]: alternate["revision"],
    }
    allowed = buyer.call("PUT", path(allowed) + "/consent", {"alertsEnabled": False}, revision=allowed["revision"])
    assert not digests(buyer, allowed)
    print("PASS durable digest dedup, revision, withdrawal, blocks, deadline equality and opt-out suppression")


def change_membership(config, account, *, expire=False):
    end = "statement_timestamp()" if expire else "statement_timestamp() + interval '1 day'"
    assert db(config, f"""
        WITH changed AS (UPDATE membership SET status = 'active', expires_at = {end}, revoked_at = NULL
            WHERE account_id = '{UUID(account)}' AND community_id = '{CAMPUS}' RETURNING 1)
        SELECT to_json(count(*)) FROM changed;
    """) == 1


def revise_listing(seller, listing):
    studio = "/studio/listings/" + listing["id"]
    hidden = seller.call("POST", studio + "/hide", {}, revision=listing["revision"])
    return seller.call("POST", studio + "/relist", {}, revision=hidden["revision"])


def scoped_checks(config, buyer, buyer_id, seller, seller_id, outsider, moderator, token):
    grant_membership(config, buyer_id, seller_id)
    campus_item = publish(seller, moderator, "Campus lantern " + token, community=CAMPUS)
    private = buyer.call("POST", REQUESTS, criteria("Campus lantern " + token, publicScope=False,
                                                   campusIds=[CAMPUS], alertsEnabled=True))
    schedule(config, private, held=True)
    collected = buyer.call("POST", REQUESTS, criteria("Campus lantern " + token, publicScope=False,
                                                     campusIds=[CAMPUS], alertsEnabled=True))
    schedule(config, collected)
    wait_for_digest(config, collected, 1)
    mixed = buyer.call("POST", REQUESTS, criteria(token, campusIds=[CAMPUS]))
    public_seller_view = seller_request(outsider, mixed)
    assert public_seller_view and CAMPUS not in json.dumps(public_seller_view)
    assert mixed["criteria"]["title"] not in json.dumps(public_seller_view)
    assert match_ids(buyer, private) == [campus_item["id"]]
    assert seller_request(seller, private) is not None and seller_request(outsider, private) is None
    expect_status(404, proposal, outsider, private, campus_item)
    moderator.call("POST", f"/staff/memberships/{CAMPUS}/{buyer_id}", {"action": "revoke"})
    schedule(config, private)
    wait_for_digest(config, private, 0)
    assert not digests(buyer, private) and not match_ids(buyer, private) and seller_request(seller, private) is None
    assert not digests(buyer, collected)
    assert campus_item["id"] not in match_ids(buyer, mixed)
    assert seller_request(outsider, mixed)
    expect_status(404, proposal, seller, private, campus_item)
    opted_out = buyer.call("PUT", path(private) + "/consent", {"alertsEnabled": False}, revision=private["revision"])
    assert opted_out["criteria"]["alertsEnabled"] is False
    print("PASS campus membership, mixed scopes, protected seller projection and revoked queued alert")

    change_membership(config, buyer_id)
    assert match_ids(buyer, collected) == [campus_item["id"]]
    schedule(config, collected)
    wait_for_digest(config, collected, 1)
    assert not digests(buyer, collected), "A newly granted buyer membership revived a previously collected digest."
    campus_item = revise_listing(seller, campus_item)
    schedule(config, collected)
    wait_for_digest(config, collected, 2)
    assert [listing["revision"] for listing in digests(buyer, collected)] == [campus_item["revision"]]

    change_membership(config, seller_id, expire=True)
    assert not digests(buyer, collected) and not match_ids(buyer, collected)
    change_membership(config, seller_id)
    assert match_ids(buyer, collected) == [campus_item["id"]]
    schedule(config, collected)
    wait_for_digest(config, collected, 2)
    assert not digests(buyer, collected), "A restored seller membership revived the digest from its old interval."
    campus_item = revise_listing(seller, campus_item)
    schedule(config, collected)
    wait_for_digest(config, collected, 3)
    assert [listing["revision"] for listing in digests(buyer, collected)] == [campus_item["revision"]]
    buyer.call("PUT", path(collected) + "/consent", {"alertsEnabled": False}, revision=collected["revision"])
    assert not digests(buyer, collected)
    print("PASS collected campus digest stays cancelled across regrant, expiry and fresh listing revisions")


def main():
    config = settings(SCOPE, demo=True)
    guest = Client(SCOPE)
    assert guest.call("GET", "/session")["demoEnabled"], "Use the isolated synthetic test stack."
    expect_status(401, guest.call, "GET", REQUESTS)
    expect_status(401, guest.call, "GET", BOARD + "/selling")
    token = "want" + uuid4().hex[:12]
    buyer, buyer_id = register("Want Buyer", token)
    seller, seller_id = register("Want Seller", token)
    outsider, _ = register("Want Outsider", token)
    moderator = Client(SCOPE)
    moderator.demo("moderator")
    expect_status(403, moderator.call, "GET", BOARD + "/selling")
    request, primary, alternate = validate_and_rank(buyer, seller, outsider, moderator, token)
    proposal_and_trade(config, buyer, seller, request, primary, alternate)
    digest_checks(config, buyer, seller, primary, alternate, token)
    scoped_checks(config, buyer, buyer_id, seller, seller_id, outsider, moderator, token)


if __name__ == "__main__":
    main()
