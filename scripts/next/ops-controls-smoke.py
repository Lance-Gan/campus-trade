"""Exercise scoped editorial and case-bound account controls on the synthetic ctnext-test stack."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from importlib import import_module
from threading import Barrier
from uuid import UUID, uuid4

from fixture_client import Client
from stack import compose, settings
from trade_fixture import ROOT, SCOPE, ZONE, db, expect_status


rooms = import_module("room-smoke")
SOUTH = "00000000-0000-4000-8000-000000000101"
NORTH = "00000000-0000-4000-8000-000000000102"
PUBLIC = "?scope=public"
CAMPUS = "?scope=campus&communityId=" + SOUTH
OTHER = "?scope=campus&communityId=" + NORTH
CONTROLS = "/ops/controls"
FEED = "/community/notices"


def login(email, password):
    client = Client(SCOPE)
    session = client.call("POST", "/session/login", {"email": email, "password": password})
    assert session["viewer"]["demo"]
    client.csrf = session["csrfToken"]
    return client


def scoped_staff(config, token, campus):
    """A separately provisioned reviewer, never a grant change to a shared demo identity."""
    actor = uuid4()
    email = f"controls-{token}-{'campus' if campus else 'public'}@demo.invalid"
    grant = f"('notice-manage','{SOUTH}'::uuid)" if campus else (
        "('notice-manage',NULL::uuid),('account-contain',NULL::uuid),('trust-case',NULL::uuid)")
    assert db(config, f"""
        BEGIN;
        INSERT INTO account(id,display_name,principal_kind,demo) VALUES ('{actor}','Synthetic operations reviewer','staff',true);
        INSERT INTO credential(account_id,email,password_hash) SELECT '{actor}','{email}',c.password_hash
          FROM credential c JOIN account a ON a.id=c.account_id
          WHERE a.demo AND a.principal_kind='staff' AND c.email='moderator@demo.invalid';
        INSERT INTO staff_grant(account_id,capability,community_id,expires_at)
          SELECT '{actor}',g.cap,g.campus,statement_timestamp()+interval '2 hours' FROM (VALUES {grant}) g(cap,campus);
        COMMIT;
        SELECT to_jsonb(count(*)) FROM account WHERE id='{actor}' AND active AND demo;
        """) == 1
    return login(email, config["CTNEXT_DEMO_PASSWORD"]), actor, email


def race(*operations):
    start = Barrier(len(operations), timeout=10)

    def call(operation):
        start.wait()
        try:
            return 200, operation()
        except RuntimeError as error:
            for status in (409, 412):
                if f"HTTP {status}," in str(error):
                    return status, None
            raise

    with ThreadPoolExecutor(max_workers=len(operations)) as workers:
        return list(workers.map(call, operations))


def notices(config, token, staff, officer, campus_staff, member, guest, outsider):
    body = {"title": "Synthetic controls " + token, "body": "Synthetic public notice " + token, "state": "DRAFT"}
    public_key = str(uuid4())
    post = CONTROLS + "/notices"
    public = staff.call("POST", post + PUBLIC, body, key=public_key)
    resource = post + "/" + public["id"]
    assert staff.call("POST", post + PUBLIC, body, key=public_key) == public
    expect_status(409, staff.call, "POST", post + CAMPUS, body, key=public_key)
    expect_status(409, staff.call, "POST", post + PUBLIC, {**body, "title": "Different terms"}, key=public_key)
    assert public["id"] not in str(guest.call("GET", FEED + PUBLIC))
    campus_data = {**body, "state": "PUBLISHED", "body": "Campus-only notice " + token}
    campus = campus_staff.call("POST", post + CAMPUS, campus_data)
    assert campus["id"] in str(member.call("GET", FEED + CAMPUS))
    for client in (guest, outsider):
        expect_status(404, client.call, "GET", FEED + CAMPUS)
    assert campus["id"] not in str(guest.call("GET", FEED + PUBLIC))
    assert campus["id"] not in str(outsider.call("GET", FEED + OTHER))
    only = campus_staff.call("GET", CONTROLS + CAMPUS)
    assert only["canManageNotices"] and not only["canManageTaxonomy"] and not only["canEndSessions"]
    assert not only["categories"] and not only["cases"]
    expect_status(404, campus_staff.call, "GET", CONTROLS + PUBLIC)
    expect_status(404, campus_staff.call, "GET", CONTROLS + OTHER)
    expect_status(404, campus_staff.call, "PATCH", resource + CAMPUS, campus_data, revision=1)
    expect_status(404, staff.call, "PATCH", post + "/" + campus["id"] + PUBLIC, campus_data, revision=1)
    expect_status(422, staff.call, "GET", CONTROLS + PUBLIC + "&communityId=" + SOUTH)
    expect_status(404, member.call, "GET", CONTROLS + CAMPUS)
    expect_status(401, guest.call, "GET", CONTROLS + PUBLIC)
    publication = {**body, "state": "PUBLISHED"}
    writers = race(*[(lambda client=client: client.call("PATCH", resource + PUBLIC, publication, revision=1))
                      for client in (staff, officer)])
    assert sorted(code for code, _ in writers) == [200, 412], writers
    feed = next(row for row in guest.call("GET", FEED + PUBLIC) if row["id"] == public["id"])
    assert set(feed) == {"id", "title", "body", "publishedAt"} and feed["body"] == publication["body"]
    staff.call("PATCH", resource + PUBLIC, {**publication, "state": "WITHDRAWN"}, revision=2)
    assert public["id"] not in str(guest.call("GET", FEED + PUBLIC))
    events = db(config, f"""SELECT jsonb_build_object(
        'states',(SELECT jsonb_agg(state ORDER BY version) FROM ops_notice_revision WHERE notice_id='{UUID(public["id"])}'),
        'audit',(SELECT jsonb_agg(action ORDER BY id) FROM identity_staff_audit WHERE resource_id='{UUID(public["id"])}'),
        'reasons',(SELECT count(*) FROM identity_staff_audit WHERE resource_id='{UUID(public["id"])}'
                     AND reason_code='NOTICE_EDITORIAL' AND community_id IS NULL AND receipt_id IS NOT NULL))""")
    assert events == {"states": ["DRAFT", "PUBLISHED", "WITHDRAWN"], "audit": ["notice-draft", "notice-publish", "notice-withdraw"], "reasons": 3}
    campus_staff.call("PATCH", post + "/" + campus["id"] + CAMPUS, {**campus_data, "state": "WITHDRAWN"}, revision=1)
    assert campus["id"] not in str(member.call("GET", FEED + CAMPUS))
    print("Notice audiences, opaque scope denials, concurrent CAS, receipt replay, immutable revisions and bounded audit fields passed.")


def taxonomy(config, token, staff, campus_staff, buyer, seller, guest):
    path = CONTROLS + "/categories"
    slug = "".join(chr(ord("a") + int(ch, 16)) for ch in token)
    first = {"code": "supplies-" + slug, "name": "Supplies " + token}
    second = {"code": "paper-" + slug, "name": "Paper " + token}
    expect_status(404, campus_staff.call, "POST", path + CAMPUS, first)
    expect_status(422, staff.call, "POST", path + PUBLIC, {**first, "code": "supplies-123"})
    new = staff.call("POST", path + PUBLIC, first)
    paper = staff.call("POST", path + PUBLIC, second)
    get = lambda: staff.call("GET", CONTROLS + PUBLIC)["categories"]
    supplies = next(row for row in get() if row["id"] == new["id"])
    paper_id = paper["id"]
    moved = {**{"name": second["name"], "active": True}, "position": supplies["position"]}
    staff.call("PATCH", path + "/" + paper_id + PUBLIC, moved, revision=paper["version"])
    after = get()
    shifted = next(row for row in after if row["id"] == new["id"])
    assert shifted["version"] == supplies["version"] + 1 and shifted["position"] == supplies["position"] + 1
    expect_status(412, staff.call, "PATCH", path + "/" + new["id"] + PUBLIC, moved, revision=supplies["version"])
    expect_status(409, staff.call, "POST", path + PUBLIC, first)
    expect_status(409, staff.call, "PATCH", path + "/" + new["id"] + PUBLIC,
                  {**moved, "name": second["name"].upper()}, revision=shifted["version"])
    draft = seller.call("POST", "/studio/listings", {"categoryId": first["code"], "title": "Synthetic category " + token,
        "description": "Synthetic paper supplies.", "condition": "good", "defects": "None declared.", "priceMinor": 100,
        "scope": "public", "pickupZoneId": ZONE, "pickupPreference": "flexible"})
    owner = "/studio/listings/" + draft["id"]
    photo = seller.call("POST", owner + "/photos", revision=draft["revision"], upload=(ROOT / "deploy/next/fixtures/lamp.jpg").read_bytes())
    wanted = {"title": "Supplies wanted", "keywords": "", "categoryIds": [first["code"]], "minPriceMinor": 0, "maxPriceMinor": 500,
              "conditions": ["good"], "publicScope": True, "campusIds": [], "pickupZoneIds": [ZONE], "radiusZoneId": None,
              "radiusKm": None, "deadline": (datetime.now(timezone.utc) + timedelta(days=5)).isoformat(), "alertsEnabled": False}
    request = buyer.call("POST", "/want-board/requests", wanted)
    assert first["code"] in [row["id"] for row in guest.call("GET", "/catalog/options")["categories"]]
    assert first["code"] in [row["id"] for row in buyer.call("GET", "/want-board/options")["categories"]]
    edit = {"name": first["name"] + " revised", "position": shifted["position"], "active": False}
    retired = staff.call("PATCH", path + "/" + new["id"] + PUBLIC, edit, revision=shifted["version"])
    assert first["code"] not in [row["id"] for row in guest.call("GET", "/catalog/options")["categories"]]
    assert first["code"] not in [row["id"] for row in buyer.call("GET", "/want-board/options")["categories"]]
    expect_status(422, seller.call, "POST", "/studio/listings", {"categoryId": first["code"]})
    expect_status(422, seller.call, "POST", owner + "/submit", {}, revision=photo["revision"])
    expect_status(422, buyer.call, "POST", "/want-board/requests", wanted)
    kept = buyer.call("PUT", "/want-board/requests/" + request["id"], {**wanted, "title": "Existing supplies request"}, revision=request["revision"])
    assert kept["criteria"]["categoryIds"] == [first["code"]] and seller.call("GET", owner)["categoryId"] == first["code"]
    reactivated = staff.call("PATCH", path + "/" + new["id"] + PUBLIC, {**edit, "active": True}, revision=retired["version"])
    assert any(row["name"] == edit["name"] for row in guest.call("GET", "/catalog/options")["categories"])
    staff.call("PATCH", path + "/" + new["id"] + PUBLIC, edit, revision=reactivated["version"])
    row = next(row for row in get() if row["id"] == paper_id)
    staff.call("PATCH", path + "/" + row["id"] + PUBLIC,
               {"name": row["name"], "active": False, "position": row["position"]}, revision=row["version"])
    assert db(config, f"SELECT to_jsonb(count(DISTINCT id)) FROM category WHERE control_id='{UUID(new['id'])}' AND NOT active;") == 1
    print("Stable category references, order and displaced versions, retirement, reactivation, Studio and Want Board validation passed.")


def containment(config, token, staff, officer, campus_staff, seller, buyer, seller_id, email, password):
    trade_fixture = import_module("trade_fixture")
    item = trade_fixture.publish(seller, staff, "Containment fixture " + token)
    trade = buyer.call("POST", "/listings/" + item["id"] + "/reserve", {}, revision=item["revision"])
    msg = rooms.message(seller, "/rooms/" + trade["roomId"], "Synthetic statement admitting the agreement was refused.")
    case = buyer.call("POST", "/reports", {"tradeId": trade["id"], "issue": "REFUSAL", "statement": "Please review the documented agreement.",
                    "attachment": {"kind": "ROOM_EXCERPT", "sourceId": msg["id"], "consent": True}})
    route = CONTROLS + "/cases/" + case["id"] + "/end-sessions"
    action = {"confirmed": True, "reasonCode": "CASE_SAFEGUARD"}
    case_path = "/ops/trust-cases/" + case["id"]
    member_path = "/cases/" + case["id"]
    assigned = staff.call("POST", case_path + "/assign", {}, revision=case["version"])
    expect_status(404, staff.call, "POST", route + PUBLIC, action, revision=assigned["version"])
    evidence = next(e for e in staff.call("GET", case_path)["evidence"] if e["kind"] == "ROOM_EXCERPT")
    decided = staff.call("POST", "/ops/cases/" + case["id"] + "/decisions", {"outcome": "CONFIRM", "evidenceId": evidence["id"],
                         "reason": "The subject's signed statement confirms the refusal."}, revision=assigned["version"])
    version = decided["version"]
    meta = next(row for row in staff.call("GET", CONTROLS + PUBLIC)["cases"] if row["id"] == case["id"])
    assert set(meta) == {"id", "version", "decidedAt", "sessionsEnded"} and not meta["sessionsEnded"]
    assert case["id"] not in str(officer.call("GET", CONTROLS + PUBLIC)["cases"])
    for user, audience in ((officer, PUBLIC), (buyer, PUBLIC), (campus_staff, CAMPUS), (staff, CAMPUS)):
        expect_status(404, user.call, "POST", route + audience, action, revision=version)
    expect_status(422, staff.call, "POST", route + PUBLIC, {**action, "confirmed": False}, revision=version)
    expect_status(422, staff.call, "POST", route + PUBLIC, {**action, "reasonCode": "UNBOUNDED_REASON"}, revision=version)
    expect_status(412, staff.call, "POST", route + PUBLIC, action, revision=version-1)
    second_session = login(email, password)
    a, b = str(uuid4()), str(uuid4())
    with rooms.Live(seller) as socket:
        results = race(*[(lambda key=key: staff.call("POST", route + PUBLIC, action, revision=version, key=key)) for key in (a, b)])
        assert sorted(code for code, _ in results) == [200, 409], results
        socket.wait({"close": 1008})
    for old in (seller, second_session):
        assert old.call("GET", "/session")["viewer"] is None
        expect_status(401, old.call, "GET", "/me/seller/inventory")
    restored = login(email, password)
    key = a if results[0][0] == 200 else b
    assert staff.call("POST", route + PUBLIC, action, revision=version, key=key) == {"id": case["id"], "version": version}
    assert restored.call("GET", "/session")["viewer"]["id"] == seller_id
    expect_status(409, staff.call, "POST", route + PUBLIC, action, revision=version)
    assert db(config, f"""SELECT jsonb_build_array((SELECT count(*) FROM ops_case_session_end WHERE case_id='{UUID(case['id'])}'),
        (SELECT count(*) FROM identity_staff_audit WHERE capability='account-contain' AND action='end-sessions'
          AND reason_code='CASE_SAFEGUARD' AND community_id IS NULL AND resource_id='{UUID(case['id'])}' AND receipt_id IS NOT NULL))""") == [1, 1]
    assert restored.call("GET", member_path)["canAppeal"]
    appealed = restored.call("POST", member_path + "/appeals", {"reason": "Independent review requested after sign-in."}, revision=version)
    assert appealed["state"] == "APPEALED"
    expect_status(404, staff.call, "POST", route + PUBLIC, action, revision=version, key=key)
    print("Assigned human finding, role/confirmation/stale denials, exactly-once session reset, live disconnect, safe replay and fresh-login appeal passed.")
    return restored


def disabled(config, staff, campus_staff, campus_email, member, member_id, member_email, password):
    member.call("POST", "/memberships/" + SOUTH, {})
    review = "/staff/memberships/" + SOUTH + "/" + member_id
    staff.call("POST", review, {"action": "approve", "durationDays": 3})
    active = login(member_email, password)
    active.call("GET", FEED + CAMPUS)
    staff.call("POST", review, {"action": "revoke"})
    expect_status(404, active.call, "GET", FEED + CAMPUS)
    for actor, email, secret in ((active, member_email, password), (campus_staff, campus_email, config["CTNEXT_DEMO_PASSWORD"])):
        old = login(email, secret)
        assert actor.call("POST", "/session/disable", {})["viewer"] is None
        for path in (CONTROLS + PUBLIC, "/ops/center/scopes", "/me/seller/inventory"):
            expect_status(401, old.call, "GET", path)
        expect_status(401, Client(SCOPE).call, "POST", "/session/login", {"email": email, "password": secret})
    print("Scoped campus revocation and disabled member/staff denials on controls, Operations Centre, Seller Centre and sign-in passed.")


def revoked_while_waiting(config, staff, identifier, email, token):
    other_session = login(email, config["CTNEXT_DEMO_PASSWORD"])
    key = str(uuid4())
    ordered = import_module("trade-race-smoke").ordered
    ordered(config, "account", str(identifier),
            lambda: other_session.call("POST", "/session/logout-all", {}),
            lambda: expect_status(401, staff.call, "POST", CONTROLS + "/notices" + PUBLIC,
                                  {"title": "Pending write " + token, "body": "Synthetic pending notice.", "state": "DRAFT"}, key=key))
    assert db(config, f"SELECT to_jsonb(count(*)) FROM ops_control_receipt WHERE actor_id='{identifier}' AND command_key='{UUID(key)}'") == 0
    assert db(config, f"SELECT to_jsonb(count(*)) FROM ops_notice_revision WHERE title='Pending write {token}'") == 0
    print("Two authenticated requests queued at the staff account lock; logout-all committed first and the pending notice write left no notice or receipt.")


def main():
    config = settings(SCOPE, demo=True)
    assert db(config, "SELECT to_jsonb(current_database()='ctnext_test' AND demo) FROM instance_realm;")
    token = uuid4().hex[:10]
    staff, buyer, seller, guest = (Client(SCOPE) for _ in range(4))
    staff.demo("moderator")
    buyer.demo("buyer")
    outsider = login("outsider@demo.invalid", config["CTNEXT_DEMO_PASSWORD"])
    campus_staff, _, campus_email = scoped_staff(config, token, True)
    officer, officer_id, officer_email = scoped_staff(config, token, False)
    email, password = f"controls-member-{token}@demo.invalid", uuid4().hex
    session = seller.call("POST", "/session/register", {"email": email, "password": password, "displayName": "Synthetic controls member"})
    seller.csrf, seller_id = session["csrfToken"], session["viewer"]["id"]
    notices(config, token, staff, officer, campus_staff, buyer, guest, outsider)
    taxonomy(config, token, staff, campus_staff, buyer, seller, guest)
    restored = containment(config, token, staff, officer, campus_staff, seller, buyer, seller_id, email, password)
    disabled(config, staff, campus_staff, campus_email, restored, seller_id, email, password)
    revoked_while_waiting(config, officer, officer_id, officer_email, token)
    # Exercise append-only grants as the runtime principal, independent of API authorization.
    proof = compose(SCOPE, config, "exec", "-T", "db", "psql", "-qXAt", "-v", "ON_ERROR_STOP=1", "-U", "ctnext_test_app",
                    "-d", "ctnext_test", input="""
        SELECT bool_and(NOT has_table_privilege(current_user, rel, 'UPDATE') AND NOT has_table_privilege(current_user, rel, 'DELETE'))
        FROM unnest(ARRAY['ops_notice_revision','ops_control_receipt','ops_case_session_end','identity_staff_audit']) rel;
        """, text=True, capture_output=True)
    assert proof.stdout.strip() == "t"
    print("Independent runtime-role immutability checks passed for notice history, command receipts, containment and staff audit.")


if __name__ == "__main__":
    main()
