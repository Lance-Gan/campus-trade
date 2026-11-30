#!/usr/bin/env python3
"""Verify the scoped operations desk through the isolated edge and its independent source ledger."""
import argparse
import csv
from datetime import date, datetime
from hashlib import sha256
from io import StringIO
import json
from urllib.parse import urlencode
from urllib.request import Request
from uuid import UUID, uuid4

from fixture_client import Client
from stack import settings
from trade_fixture import ROOT, SCOPE, ZONE, db, expect_status, publish, register

BASE = "/ops/center/"


def fetch(client, resource, **params):
    return client.call("GET", BASE + resource + "?" + urlencode(params))


def review_fixture():
    seller = Client(SCOPE)
    seller.demo("seller")
    title = "Operations review lamp " + uuid4().hex[:8]
    listing = seller.call("POST", "/studio/listings", {
        "title": title, "description": "A synthetic lamp for the staff queue check.",
        "condition": "good", "defects": "Small mark on the base.", "priceMinor": 2300,
        "categoryId": "home", "scope": "public", "pickupZoneId": ZONE, "pickupPreference": "flexible",
    })
    path = "/studio/listings/" + listing["id"]
    uploaded = seller.call("POST", path + "/photos", revision=listing["revision"],
                           upload=(ROOT / "deploy/next/fixtures/lamp.jpg").read_bytes())
    submitted = seller.call("POST", path + "/submit", {}, revision=uploaded["revision"])
    return submitted, title


def pages(staff, **params):
    first = fetch(staff, "queue", scope="public", **params)
    rows = list(first["items"])
    for page in range(1, (first["matching"] + 24) // 25):
        rows.extend(fetch(staff, "queue", scope="public", page=page, **params)["items"])
    return rows


def assigned_listing(staff, verify=False):
    item, title = review_fixture()
    if verify:
        pending = next(row for row in pages(staff, kind="listing", filter="unassigned") if row["id"] == item["id"])
        assert pending["subject"] == "Listing for review" and pending["href"] == "/review/" + item["id"] and pending["version"] == item["revision"]
    review = "/review/listings/" + item["id"]
    assigned = staff.call("POST", review + "/assign", {}, revision=item["revision"])
    row = next(row for row in pages(staff, kind="listing", filter="mine") if row["id"] == item["id"])
    assert row["subject"] == title and row["href"] == "/review/" + item["id"]
    return assigned


def report_source(config, scope, period):
    first = date.fromisoformat(period["from"])
    last = date.fromisoformat(period["through"])
    cutoff = datetime.fromisoformat(period["cutoff"].replace("Z", "+00:00")).isoformat()
    public = scope == "public"
    publication = "p.report_scope='public'" if public else f"p.report_scope='campus' AND p.report_community_id='{UUID(scope)}'"
    audience = "t.snapshot->>'scope'='public'" if public else f"t.snapshot->>'scope'='campus' AND t.snapshot->>'communityId'='{UUID(scope)}'"
    return db(config, f"""
        WITH bounds AS (SELECT '{first} 00:00 UTC'::timestamptz lo,
                least(('{last}'::date+1)::timestamp AT TIME ZONE 'UTC','{cutoff}'::timestamptz) hi),
        event_history AS (
            SELECT min(p.published_at) at,'published' kind FROM catalog_publication p, bounds
            WHERE p.report_demo AND {publication} AND p.published_at>=lo AND p.published_at<hi GROUP BY p.listing_id
            UNION ALL
            SELECT e.occurred_at,
                CASE WHEN e.event_type='TradeReserved.v1' THEN 'accepted' ELSE 'completed' END
            FROM trade_event e JOIN trade t ON e.trade_id=t.id JOIN account a ON a.id=t.seller_id
            WHERE a.demo AND t.origin='NATIVE' AND {audience} AND e.event_type IN ('TradeReserved.v1','TradeCompleted.v1')
              AND NOT EXISTS (SELECT FROM trade_event prior WHERE prior.trade_id=e.trade_id
                  AND prior.event_type=e.event_type AND (prior.aggregate_version,prior.id)<(e.aggregate_version,e.id))
        ), by_hour AS (SELECT date_trunc('hour',at AT TIME ZONE 'UTC') AS event_hour,
            count(*) FILTER(WHERE kind='published') published,count(*) FILTER(WHERE kind='accepted') accepted,
            count(*) FILTER(WHERE kind='completed') completed FROM event_history,bounds WHERE at>=lo AND at<hi GROUP BY 1)
        SELECT coalesce(jsonb_object_agg(to_char(event_hour,'YYYY-MM-DD"T"HH24'),jsonb_build_array(published,accepted,completed)),'{{}}') FROM by_hour
    """)


def verify_metrics(config, staff, scope, query=None):
    period = fetch(staff, "report", scope=scope, **(query or {}))["period"]
    day = period["through"]
    report = fetch(staff, "report", scope=scope, **period, day=day)
    assert report["period"] == period
    actual = report_source(config, scope, period)
    assert len(report["hours"]) == 24
    for hour in report["hours"]:
        assert [hour[k] for k in ("published", "accepted", "completed")] == actual.get(hour["start"][:13], [0, 0, 0])
    for row in report["days"]:
        amounts = [values for hour, values in actual.items() if hour[:10] == row["start"][:10]]
        assert [row[k] for k in ("published", "accepted", "completed")] == [sum(v[i] for v in amounts) for i in range(3)]
    return report


def csv_export(staff, body):
    request = Request(staff.origin + "/api/v2" + BASE + "export", data=json.dumps(body).encode(), method="POST",
                      headers={"Origin": staff.origin, "Content-Type": "application/json", "X-CSRF-Token": staff.csrf})
    with staff.opener.open(request, timeout=20) as reply:
        assert reply.status == 200 and "no-store" in reply.headers["Cache-Control"]
        data = reply.read()
        digest = sha256(data).hexdigest()
        assert reply.headers["X-Export-SHA256"] == digest and reply.headers.get_content_type() == "text/csv"
        return str(UUID(reply.headers["X-Export-Receipt"])), digest, list(csv.DictReader(StringIO(data.decode())))


def limited(config, caps):
    ident = uuid4()
    email = f"ops-{ident}@demo.invalid"
    assert set(caps) <= {"operations-metrics", "operations-export", "listing-review", "trade-dispute"}
    grants = ",".join(f"('{ident}','{cap}',statement_timestamp()+interval '1 hour')" for cap in caps)
    assert db(config, f"""BEGIN;
        INSERT INTO account(id,display_name,principal_kind,demo) VALUES('{ident}','Synthetic public analyst','staff',true);
        INSERT INTO credential(account_id,email,password_hash) SELECT '{ident}','{email}',password_hash
            FROM credential WHERE email='moderator@demo.invalid';
        INSERT INTO staff_grant(account_id,capability,expires_at) VALUES {grants}; COMMIT;
        SELECT to_jsonb(count(*)) FROM credential WHERE account_id='{ident}'""") == 1
    client = Client(SCOPE)
    session = client.call("POST", "/session/login", {"email": email, "password": config["CTNEXT_DEMO_PASSWORD"]})
    assert session["viewer"]["id"] == str(ident)
    client.csrf = session["csrfToken"]
    return client, ident


def late_publication(config, source, cutoff):
    # A steward fixture commits an earlier publication after the browser has observed its UTC report.
    # Its present editorial state is private, as it would be after a material edit.
    stamp = datetime.fromisoformat(cutoff.replace("Z", "+00:00")).isoformat()
    ident = uuid4()
    assert db(config, f"""BEGIN;
        INSERT INTO listing(id,owner_id,title,editorial,published_at,demo,pickup_zone_id)
        SELECT '{ident}',owner_id,'Late synthetic publication','approved','{stamp}'::timestamptz-interval '1 microsecond',
            true,pickup_zone_id FROM listing WHERE id='{UUID(source)}' AND demo AND scope='public'
            AND title LIKE 'Operations review lamp %';
        INSERT INTO catalog_publication(listing_id,material_revision,published_at)
        SELECT id,material_revision,published_at FROM listing WHERE id='{ident}';
        UPDATE listing SET editorial='draft',revision=revision+1,material_revision=material_revision+1,published_at=NULL
        WHERE id='{ident}'; COMMIT;
        SELECT to_jsonb(count(*)) FROM catalog_publication WHERE listing_id='{ident}'""") == 1


def backlog(config, source, finish=False):
    source = UUID(source)
    tag = 'Operations backlog ' + str(source)
    if finish:
        assert db(config, f"""WITH released AS (UPDATE listing SET editorial='draft', revision=revision+1
            WHERE title='{tag}' AND demo AND editorial='pending' RETURNING id) SELECT to_jsonb(count(*)) FROM released""") == 51
        return
    assert db(config, f"""WITH staged AS (INSERT INTO listing(id,owner_id,title,editorial,demo,pickup_zone_id,updated_at)
        SELECT gen_random_uuid(),l.owner_id,'{tag}','pending',true,l.pickup_zone_id,l.updated_at-interval '1 day'
        FROM listing l CROSS JOIN generate_series(1,51) WHERE l.id='{source}' AND l.demo
            AND l.editorial='pending' AND l.title LIKE 'Operations review lamp %' RETURNING id)
        SELECT to_jsonb(count(*)) FROM staged""") == 51


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--browser-fixture", action="store_true")
    parser.add_argument("--late-publication", nargs=2, metavar=("TEST_LISTING","CUTOFF"))
    parser.add_argument("--finish-backlog", type=UUID)
    args = parser.parse_args()
    config = settings(SCOPE, True)
    if args.finish_backlog:
        backlog(config, str(args.finish_backlog), finish=True)
        return
    if args.late_publication:
        late_publication(config, *args.late_publication)
        return
    staff = Client(SCOPE)
    staff_id = UUID(staff.demo("moderator")["viewer"]["id"])
    listing = assigned_listing(staff, verify=not args.browser_fixture)
    if args.browser_fixture:
        next_item, _ = review_fixture()
        backlog(config, next_item["id"])
        assert not any(row["id"] == next_item["id"] for row in staff.call("GET", "/review/listings?editorial=pending")["items"])
        print(json.dumps({"title": listing["title"], "id": listing["id"], "backlogItem":next_item["id"]}))
        return
    assert db(config, f"""SELECT to_jsonb(count(*)) FROM identity_staff_audit WHERE staff_id='{staff_id}'
        AND resource_id='{UUID(listing["id"])}' AND action='queue-read' AND reason_code='ASSIGNED_WORK_REVIEW'""") >= 1
    guest = Client(SCOPE)
    expect_status(401, fetch, guest, "scopes")
    token = uuid4().hex[:10]
    seller, _ = register("Operations seller", token)
    buyer, _ = register("Operations buyer", token)
    expect_status(404, fetch, buyer, "report", scope="public")
    for suffix in ("Scopes", "Activity"):
        item = publish(seller, staff, f"Operations {suffix} calibration {token}")
        trade = buyer.call("POST", "/listings/" + item["id"] + "/reserve", {}, revision=item["revision"])
        path = "/trades/" + trade["id"]
        if suffix == "Scopes":
            handoff = seller.call("POST", path + "/handoff", {}, revision=trade["version"])
            completed = buyer.call("POST", path + "/complete", {}, revision=handoff["version"])
            assert completed["state"] == "COMPLETED"
        else:
            contested = buyer.call("POST", path + "/open-dispute", {"issue": "HANDOFF"}, revision=trade["version"])
            case = contested["disputes"][0]
            assert db(config, f"""WITH changed AS (UPDATE trade_dispute SET opened_at=clock_timestamp()-interval '2 hours',
                review_due_at=clock_timestamp()-interval '1 hour' WHERE id='{UUID(case["id"])}' RETURNING id)
                SELECT to_jsonb(count(*)) FROM changed""") == 1
            overdue = next(r for r in pages(staff, kind="trade", filter="overdue") if r["id"] == case["id"])
            assert overdue["overdue"] and overdue["href"] == "/review/trade-cases/" + case["id"]
            substitute, reviewer = limited(config, ["trade-dispute"])
            path = "/ops/trade-disputes/" + case["id"]
            pending = next(d for d in substitute.call("GET","/ops/trade-disputes") if d["id"] == case["id"])
            substitute.call("POST",path + "/assign",{},revision=pending["version"])
            assert any(r["id"] == case["id"] for r in pages(substitute,kind="trade",filter="mine"))
            assert db(config, f"""WITH expired AS (UPDATE staff_grant SET expires_at=clock_timestamp()-interval '1 second'
                WHERE account_id='{reviewer}' RETURNING account_id) SELECT to_jsonb(count(*)) FROM expired""") == 1
            assert any(r["id"] == case["id"] for r in pages(staff,kind="trade",filter="unassigned"))
    grants = fetch(staff, "scopes")
    campus = next(g["scope"] for g in grants if g["capability"] == "operations-metrics" and g["scope"] != "public")
    expect_status(404, fetch, staff, "report", scope=str(uuid4()))
    expect_status(404, fetch, staff, "report", scope="campus")
    expect_status(400, fetch, staff, "report", scope="public", **{"from":"2020-01-01","through":"2020-04-03"})
    report = verify_metrics(config, staff, "public")
    verify_metrics(config, staff, campus)
    quiet = verify_metrics(config, staff, "public", {"from":"2001-01-01", "through":"2001-01-02"})
    assert not any(row["published"] or row["accepted"] or row["completed"] for row in quiet["days"])
    body = {**report["period"], "scope":"public", "purpose":"RECONCILIATION", "snapshotDigest":report["snapshotDigest"]}
    expect_status(400, staff.call, "POST", BASE + "export", {**body, "purpose":"OTHER"})
    expect_status(409, staff.call, "POST", BASE + "export", {**body, "snapshotDigest":"0"*64})
    # Scope and cutoff remain part of the receipt even when both daily tables are all zeros.
    quiet_campus = fetch(staff,"report",scope=campus,**quiet["period"])
    assert quiet_campus["days"] == quiet["days"] and quiet_campus["snapshotDigest"] != quiet["snapshotDigest"]
    expect_status(409,staff.call,"POST",BASE+"export",{**quiet["period"],"scope":campus,
        "purpose":"SERVICE_REVIEW","snapshotDigest":quiet["snapshotDigest"]})
    receipt, digest, rows = csv_export(staff, body)
    for row, daily in zip(rows, report["days"], strict=True):
        assert list(row) == ["receipt_id","scope","realm","observed_at_utc","day_utc","published_listings","accepted_reservations","completed_trades"]
        assert list(row.values()) == [receipt,"public","synthetic",body["cutoff"],daily["start"][:10],
            str(daily["published"]),str(daily["accepted"]),str(daily["completed"])]
    assert db(config, f"""SELECT jsonb_build_array(e.sha256,e.row_count,a.reason_code) FROM operations_export e
        JOIN identity_staff_audit a ON a.resource_id=e.id AND a.staff_id=e.performed_by
        WHERE e.id='{UUID(receipt)}' AND e.demo AND e.community_id IS NULL""") == [digest,len(rows),"RECONCILIATION"]
    assert any(r["receipt"]==receipt and r["sha256"]==digest for r in fetch(staff,"audit",scope="public"))
    assert all(r["receipt"]!=receipt for r in fetch(staff,"audit",scope=campus))
    assert db(config, """SELECT to_jsonb(bool_and(NOT has_table_privilege(current_database() || '_app',t,p)))
        FROM unnest(ARRAY['operations_export','identity_staff_audit']) t CROSS JOIN unnest(ARRAY['UPDATE','DELETE','TRUNCATE']) p""")
    analyst, ident = limited(config, ["operations-metrics"])
    assert {g["scope"] for g in fetch(analyst, "scopes")} == {"public"}
    assert fetch(analyst, "report", scope="public")["days"]
    for resource, scope in [("audit","public"),("queue","public"),("report",campus)]:
        expect_status(404, fetch, analyst, resource, scope=scope)
    expect_status(404, analyst.call, "POST", BASE+"export", body)
    assert db(config, f"""WITH cut AS (UPDATE staff_grant SET revoked_at=clock_timestamp()
        WHERE account_id='{ident}' RETURNING account_id) SELECT to_jsonb(count(*)) FROM cut""") == 1
    expect_status(401, fetch, analyst, "scopes")
    assert db(config, f"SELECT to_jsonb(count(*)) FROM operations_export WHERE performed_by='{ident}'") == 0
    print(f"Scoped public/campus and zero-day counts reconciled to source publications/native events; 24 UTC hours and {len(rows)} CSV rows matched.")
    print("Assigned listing reads audited, overdue dispute found, restricted and revoked staff denied, immutable CSV receipt and digest matched.")


if __name__ == "__main__":
    main()
