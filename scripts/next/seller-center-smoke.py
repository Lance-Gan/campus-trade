#!/usr/bin/env python3
"""Reconcile private Seller Centre metrics and pages on the isolated synthetic stack."""

from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode
from uuid import UUID, uuid4

from fixture_client import Client
from stack import settings
from trade_fixture import SCOPE, ZONE, accept, approve, db, expect_status, propose, publish, register


REPORT = "/me/seller/metrics"
INVENTORY = "/me/seller/inventory"
METRICS = {
    "published-listings": "publishedListings",
    "accepted-reservations": "acceptedReservations",
    "completed-trades": "completedTrades",
    "cohort-accepted": "cohortAccepted",
    "cohort-completed": "cohortCompleted",
    "items-recirculated": "itemsRecirculated",
}


def query(path, **params):
    return path + "?" + urlencode(params)


def change(client, trade, operation):
    return client.call("POST", f"/trades/{trade['id']}/{operation}", {}, revision=trade["version"])


def reconcile(seller, report, days=30):
    cutoff = report["observationCutoff"]
    result = {}
    for metric, field in METRICS.items():
        path = f"{REPORT}/{metric}"
        params = {"days": days, "observationCutoff": cutoff, "limit": 1}
        rows = []
        cursors = set()
        while True:
            page = seller.call("GET", query(path, **params))
            assert len(page["items"]) <= 1, page
            rows.extend(page["items"])
            cursor = page["nextCursor"]
            if cursor is None:
                break
            assert cursor == page["items"][0]["id"] and cursor not in cursors, page
            cursors.add(cursor)
            params["before"] = cursor
        assert len({row["id"] for row in rows}) == len(rows), rows
        assert sum(row["quantity"] for row in rows) == report[field], (metric, report, rows)
        for row in rows:
            path_to_row = query(path + "/" + row["id"], days=days, observationCutoff=cutoff)
            assert seller.call("GET", path_to_row) == row
        result[metric] = rows
    return result


def exercise_live(seller, buyer, staff, seller_id, token):
    draft = seller.call("POST", "/studio/listings", {"title": "Seller draft " + token})
    listed = publish(seller, staff, "Seller listed " + token)
    listing_path = "/studio/listings/" + listed["id"]
    edit = seller.call("PATCH", listing_path, {"title": "Seller republished " + token}, revision=listed["revision"])
    listed = approve(staff, seller.call("POST", listing_path + "/submit", {}, revision=edit["revision"]))
    held_listing = publish(seller, staff, "Seller reserved " + token)
    held = accept(seller, propose(buyer, held_listing, 4000))
    sold_listing = publish(seller, staff, "Seller sold " + token)
    sold = buyer.call("POST", f"/listings/{sold_listing['id']}/reserve", {}, revision=sold_listing["revision"])
    sold = change(buyer, change(seller, sold, "handoff"), "complete")
    assert sold["state"] == "COMPLETED", sold
    for stage, item in {"drafts": draft, "listed": listed, "reserved": held_listing, "sold": sold_listing}.items():
        page = seller.call("GET", query(INVENTORY, stage=stage))
        assert [row["id"] for row in page["items"]] == [item["id"]], (stage, page)
        if stage == "reserved":
            assert page["items"][0]["tradeId"] == held["tradeId"]
        if stage == "sold":
            assert page["items"][0]["tradeId"] == sold["id"]
        assert buyer.call("GET", query(INVENTORY, stage=stage))["items"] == []
        expect_status(404, buyer.call, "GET", query(INVENTORY, stage=stage, before=item["id"]))
    assert any(row["id"] == held["id"] for row in seller.call("GET", "/me/offers?direction=received"))

    report = seller.call("GET", REPORT)
    assert report["demo"] and [report[field] for field in METRICS.values()] == [3, 2, 1, 0, 0, 1], report
    rows = reconcile(seller, report)
    assert {row["id"] for row in rows["published-listings"]} == {listed["id"], held_listing["id"], sold_listing["id"]}
    accepted_id = next(row["id"] for row in rows["accepted-reservations"] if row["tradeId"] == sold["id"])
    private_path = query(REPORT + "/accepted-reservations/" + accepted_id, observationCutoff=report["observationCutoff"])
    assert buyer.call("GET", "/me/trades/" + sold["id"])["side"] == "BUYER"
    expect_status(404, buyer.call, "GET", private_path)
    expect_status(404, buyer.call, "GET", query(REPORT + "/accepted-reservations", observationCutoff=report["observationCutoff"], before=accepted_id))
    assert all(buyer.call("GET", REPORT)[name] == 0 for name in METRICS.values())
    assert datetime.fromisoformat(report["cohortEnd"]) == datetime.fromisoformat(report["observationCutoff"]) - timedelta(days=7)

    change(seller, sold, "hide")
    hidden = seller.call("GET", query(REPORT + "/completed-trades", observationCutoff=report["observationCutoff"]))["items"][0]
    assert hidden["hidden"] and hidden["title"] is None and hidden["listingId"] is None and hidden["tradeId"] is None
    assert buyer.call("GET", "/me/trades/" + sold["id"])["hidden"] is False
    assert seller.call("GET", query(REPORT, observationCutoff=report["observationCutoff"])) == report

    held_trade = seller.call("GET", "/me/trades/" + held["tradeId"])
    assert change(seller, held_trade, "cancel")["state"] == "CANCELLED"
    held_path = "/studio/listings/" + held_listing["id"]
    current = seller.call("GET", held_path)
    renamed = seller.call("PATCH", held_path, {"title": "Seller renamed " + token}, revision=current["revision"])
    held_event = next(row for row in rows["accepted-reservations"] if row["tradeId"] == held["tradeId"])
    observed = {"observationCutoff": report["observationCutoff"]}
    historical = seller.call("GET", query(REPORT + "/accepted-reservations/" + held_event["id"], **observed))
    publication = seller.call("GET", query(REPORT + "/published-listings/" + held_listing["id"], **observed))
    assert historical == held_event and historical["title"] == held_listing["title"], historical
    assert publication["title"] == renamed["title"] and publication["title"] != historical["title"], publication
    block = "/blocks/" + seller_id
    buyer.call("PUT", block, {})
    try:
        canonical = seller.call("GET", "/me/trades/" + held["tradeId"])
        withheld = seller.call("GET", query(REPORT + "/accepted-reservations/" + held_event["id"], **observed))
        assert canonical["snapshot"]["title"] == "Reserved item", canonical
        assert withheld == {**historical, "title": "Reserved item"}, withheld
        assert seller.call("GET", query(REPORT, **observed)) == report
    finally:
        buyer.call("DELETE", block)
    assert seller.call("GET", query(REPORT + "/accepted-reservations/" + held_event["id"], **observed)) == historical
    print("Live publication, republishing, offer acceptance, mutual completion, inventory, cursor ownership, hidden history, captured trade titles and block redaction passed.")


def history(config, seller_id, buyer_id):
    seller_id, buyer_id = UUID(seller_id), UUID(buyer_id)
    cutoff = db(config, "SELECT to_jsonb(date_trunc('second', statement_timestamp()) - interval '48 hours');")
    cutoff = datetime.fromisoformat(cutoff).astimezone(timezone.utc).isoformat()
    publication, boundary = uuid4(), uuid4()
    result = db(config, f"""
        BEGIN;
        SET LOCAL TIME ZONE 'UTC';
        CREATE TEMP TABLE seller_timing ON COMMIT DROP AS
        SELECT v.*, gen_random_uuid() AS trade_id, gen_random_uuid() AS listing_id, gen_random_uuid() AS room_id,
            '{cutoff}'::timestamptz + acceptance_day * INTERVAL '1 day' AS accepted,
            '{cutoff}'::timestamptz + completion_day * INTERVAL '1 day' AS completed
        FROM (VALUES
            ('early', -31, -8, 'MUTUAL_RECEIPT'),
            ('bundle', -30, -5, 'MUTUAL_RECEIPT'),
            ('cancelled', -15, NULL, NULL),
            ('cutoff', -12, 0, 'MUTUAL_RECEIPT'),
            ('case', -7, -6, 'CASE_DECISION'),
            ('late', 0, NULL, NULL)
        ) v(label, acceptance_day, completion_day, basis);
        INSERT INTO listing(id,owner_id,title,editorial,published_at,demo,pickup_zone_id)
        SELECT listing_id,'{seller_id}'::uuid,'Timing '||label,'approved',statement_timestamp(),true,'{ZONE}'::uuid FROM seller_timing
        UNION ALL SELECT '{publication}','{seller_id}','Published twice','approved','{cutoff}'::timestamptz-interval '30 days',true,'{ZONE}'
        UNION ALL SELECT '{boundary}','{seller_id}','Exactly at cutoff','approved','{cutoff}',true,'{ZONE}';
        INSERT INTO catalog_publication(listing_id, material_revision, published_at)
        SELECT id,material_revision,published_at FROM listing WHERE id IN ('{publication}','{boundary}');
        UPDATE listing SET scope='campus', community_id=(SELECT id FROM community WHERE demo ORDER BY id LIMIT 1),
            revision=2, material_revision=2, published_at='{cutoff}'::timestamptz-interval '1 second'
        WHERE id='{publication}';
        INSERT INTO catalog_publication(listing_id, material_revision, published_at)
        SELECT id,material_revision,published_at FROM listing WHERE id='{publication}';
        INSERT INTO deal_room(id,listing_id,buyer_id,seller_id)
        SELECT room_id,listing_id,'{buyer_id}','{seller_id}' FROM seller_timing;
        INSERT INTO trade(id,listing_id,buyer_id,seller_id,room_id,state,snapshot,reserved_at,deadline,
            version,handoff_reported_at,receipt_confirmed_at,completed_at,completion_basis)
        SELECT trade_id,listing_id,'{buyer_id}','{seller_id}',room_id,
            CASE WHEN completed IS NULL THEN 'CANCELLED' ELSE 'COMPLETED' END,
            CASE label WHEN 'bundle' THEN '{{"scope":"public","bundleItems":[{{"name":"Lamp","defects":"Small mark"}},{{"name":"Chair","defects":"Worn fabric"}}]}}'::jsonb
                WHEN 'case' THEN '{{"scope":"campus"}}'::jsonb ELSE '{{"scope":"public"}}'::jsonb END,
            accepted,accepted+interval '24 hours',CASE WHEN completed IS NULL THEN 2 ELSE 3 END,
            CASE WHEN completed IS NOT NULL THEN accepted+interval '30 minutes' END,
            CASE WHEN basis='MUTUAL_RECEIPT' THEN completed END,completed,basis FROM seller_timing;
        INSERT INTO trade_event(trade_id,aggregate_version,event_type,actor_id,occurred_at,payload)
        SELECT trade_id,1,'TradeReserved.v1','{buyer_id}'::uuid,accepted,'{{"origin":"NATIVE"}}'::jsonb FROM seller_timing
        UNION ALL SELECT trade_id,2,'TradeCancelled.v1','{seller_id}',accepted+interval '1 hour','{{}}'
            FROM seller_timing WHERE completed IS NULL
        UNION ALL SELECT trade_id,2,'TradeHandoffReported.v1','{seller_id}',accepted+interval '30 minutes','{{"origin":"NATIVE"}}'
            FROM seller_timing WHERE completed IS NOT NULL
        UNION ALL SELECT trade_id,3,'TradeCompleted.v1','{buyer_id}',completed,
            jsonb_build_object('origin','NATIVE','decisionBasis',basis,'reviewEligible',basis='MUTUAL_RECEIPT',
                'sellerHandoffAt',accepted+interval '30 minutes','buyerReceiptAt',CASE WHEN basis='MUTUAL_RECEIPT' THEN completed END)
            FROM seller_timing WHERE completed IS NOT NULL;
        UPDATE listing l SET sold=true FROM seller_timing f WHERE l.id=f.listing_id AND f.completed IS NOT NULL;
        SELECT jsonb_build_object('publication', '{publication}', 'frozenScopes',
            (SELECT jsonb_agg(scope ORDER BY material_revision) FROM reporting_publication_fact WHERE listing_id='{publication}'),
            'unknownTradeScope', (SELECT r.scope FROM reporting_trade_fact r JOIN seller_timing f USING (trade_id) WHERE f.label='case'),
            'sources', (SELECT jsonb_object_agg(f.label,jsonb_build_object('accepted',a.id,'completed',c.id))
                FROM seller_timing f JOIN trade_event a ON a.trade_id=f.trade_id AND a.event_type='TradeReserved.v1'
                LEFT JOIN trade_event c ON c.trade_id=f.trade_id AND c.event_type='TradeCompleted.v1'));
        COMMIT;
    """)
    assert result["frozenScopes"] == ["public", "campus"] and result["unknownTradeScope"] is None, result
    return cutoff, result


def exercise_timing(config, seller, seller_id, buyer_id):
    cutoff, expected = history(config, seller_id, buyer_id)
    report = seller.call("GET", query(REPORT, observationCutoff=cutoff))
    assert [report[field] for field in METRICS.values()] == [1, 4, 3, 3, 1, 3], report
    rows = reconcile(seller, report)
    publication = rows["published-listings"][0]
    assert publication["id"] == expected["publication"] and publication["materialRevision"] == 1
    assert publication["occurredAt"] == report["windowStart"], publication
    sources = expected["sources"]
    for metric, event, fixtures in [
        ("accepted-reservations", "accepted", ("bundle", "cancelled", "cutoff", "case")),
        ("completed-trades", "completed", ("early", "bundle", "case")),
        ("cohort-accepted", "accepted", ("bundle", "cancelled", "cutoff")),
        ("cohort-completed", "completed", ("bundle",)),
        ("items-recirculated", "completed", ("early", "bundle")),
    ]:
        assert {record["id"] for record in rows[metric]} == {sources[fixture][event] for fixture in fixtures}, (metric, rows[metric])
    cutoff_row = next(row for row in rows["cohort-accepted"] if row["id"] == sources["cutoff"]["accepted"])
    assert cutoff_row["completedAt"] is None
    assert cutoff_row["title"] == "Trade record", cutoff_row
    assert {row["id"]: row["quantity"] for row in rows["items-recirculated"]} == {
        sources["early"]["completed"]: 1, sources["bundle"]["completed"]: 2,
    }
    short = seller.call("GET", query(REPORT, days=3, observationCutoff=cutoff))
    assert short["cohortEnd"] == short["windowStart"] and short["cohortAccepted"] == short["cohortCompleted"] == 0
    expect_status(422, seller.call, "GET", query(REPORT, observationCutoff=(datetime.now(timezone.utc) + timedelta(days=1)).isoformat()))
    print("Grouped source event IDs, revision deduplication, exact cutoff boundaries, 1/3 closed cohort and 3 mutual items passed.")


def main():
    config = settings(SCOPE, demo=True)
    token = uuid4().hex[:10]
    guest, staff = Client(SCOPE), Client(SCOPE)
    staff.demo("moderator")
    expect_status(401, guest.call, "GET", REPORT)
    expect_status(403, staff.call, "GET", REPORT)
    seller, seller_id = register("Seller centre seller", token)
    buyer, buyer_id = register("Seller centre buyer", token)
    exercise_live(seller, buyer, staff, seller_id, token)
    exercise_timing(config, seller, seller_id, buyer_id)


if __name__ == "__main__":
    main()
