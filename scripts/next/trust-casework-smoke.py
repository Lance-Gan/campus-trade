"""Verified review, evidence custody and independent appeal contracts on the isolated synthetic stack."""
from importlib import import_module
from uuid import UUID, uuid4

from fixture_client import Client
from stack import compose, settings
from trade_fixture import SCOPE, db, expect_status, publish, register

trades = import_module("trade-lifecycle-smoke")
rooms = import_module("room-smoke")
SELLER_FEEDBACK = {"experience": "DIFFICULT", "description": "NOT_ASSESSED", "note": None, "publicNote": False}


def review(client, trade, body, revision=0, key=None):
    return client.call("POST", f"/trades/{trade['id']}/reviews", body, revision=revision, key=key)


def reviews(client, trade):
    return client.call("GET", f"/trades/{trade['id']}/reviews")


def witness(config, trade):
    return db(config, f"""
        SELECT jsonb_build_object(
          'reviews',(SELECT count(*) FROM trust_review WHERE trade_id=t.id),
          'versions',(SELECT count(*) FROM trust_review_version v JOIN trust_review r ON r.id=v.review_id WHERE r.trade_id=t.id),
          'sources',(SELECT count(*) FROM trust_casework_event WHERE trade_id=t.id AND kind='REVIEW_RELEASED'),
          'notices',(SELECT count(*) FROM inbox_item WHERE room_id=t.room_id AND event_type='ReviewReleased.v1'),
          'rulings',(SELECT count(*) FROM trust_casework_event WHERE trade_id=t.id AND case_id IS NOT NULL),
          'flags',(SELECT coalesce(jsonb_agg(kind ORDER BY kind),'[]') FROM trust_risk_signal WHERE trade_id=t.id)
        ) FROM trade t JOIN listing l ON l.id=t.listing_id WHERE t.id='{UUID(trade['id'])}' AND l.demo;
    """)


def close(seller, buyer, trade):
    handoff = trades.change(seller, trade, "handoff")
    return trades.change(buyer, handoff, "complete")


def blind(config, staff, seller, seller_id, buyer, outsider, guest, token):
    trade = trades.reserve(buyer, publish(seller, staff, "Trust review " + token))
    room = "/rooms/" + trade["roomId"]
    consented = rooms.message(seller, room, "Synthetic statement: I knew the lamp description omitted the damage.")
    original = {"experience": "MIXED", "description": "DISCREPANCY", "note": "Sealed " + token, "publicNote": False}
    public = "/members/" + seller_id + "/trust/reviews?role=SELLER"
    assert reviews(buyer, trade)["state"] == "INELIGIBLE"
    expect_status(409, review, buyer, trade, original)
    expect_status(404, reviews, outsider, trade)
    expect_status(401, reviews, guest, trade)
    trade = close(seller, buyer, trade)
    before = reviews(seller, trade)
    key = str(uuid4())
    first = review(buyer, trade, original, key=key)
    assert first["state"] == "SEALED" and review(buyer, trade, original, key=key) == first
    assert reviews(seller, trade) == before and not guest.call("GET", public)
    assert reviews(buyer, trade)["mine"]["note"] == original["note"]
    initial = witness(config, trade)
    assert (initial["reviews"], initial["versions"], initial["sources"], initial["notices"]) == (1, 1, 0, 0)
    expect_status(409, review, buyer, trade, {**original, "experience": "SMOOTH"}, key=key)
    expect_status(412, review, buyer, trade, original)
    opted = {"experience": "SMOOTH", "description": "AS_DISCLOSED", "note": "Public note " + token, "publicNote": True}
    assert review(buyer, trade, opted, revision=1)["version"] == 2
    assert reviews(seller, trade) == before and not guest.call("GET", public)
    competing = {**opted, "note": "Edited in the release race " + token}
    edit, release = trades.simultaneous(lambda: review(buyer, trade, competing, revision=2),
                                       lambda: review(seller, trade, SELLER_FEEDBACK))
    assert release[0] == 200 and release[1]["state"] == "RELEASED" and edit[0] in (200, 409)
    mine, received = reviews(buyer, trade), reviews(seller, trade)
    assert mine["mine"]["releasedAt"] == received["mine"]["releasedAt"] and mine["received"]["experience"] == "DIFFICULT"
    expected_note = competing["note"] if edit[0] == 200 else opted["note"]
    assert received["received"]["note"] == expected_note
    row, = guest.call("GET", public)
    assert set(row) == {"month", "experience", "description", "note"} and row["note"] == expected_note
    expect_status(409, review, buyer, trade, original, revision=mine["version"])
    final = witness(config, trade)
    assert (final["reviews"], final["versions"], final["sources"], final["notices"]) == (2, 3 + (edit[0] == 200), 2, 2)
    assert db(config, f"""SELECT to_jsonb(count(*)) FROM trust_casework_event e JOIN trust_observation o
        ON o.event_id=e.id AND o.source='casework' WHERE e.trade_id='{UUID(trade['id'])}'
        AND (e.kind,e.role,e.dimension,e.observed)=('REVIEW_RELEASED','SELLER','AS_DESCRIBED',true)""") == 1
    immutable = compose(SCOPE, config, "exec", "-T", "db", "psql", "-qXAt", "-v", "ON_ERROR_STOP=1",
                        "-U", "ctnext_test_app", "-d", "ctnext_test", text=True, capture_output=True, input=f"""
        BEGIN;
        DO $$ BEGIN
            BEGIN
                UPDATE trust_review SET released_at=NULL WHERE id='{UUID(first["id"])}';
                RAISE EXCEPTION 'The runtime rewound a released review';
            EXCEPTION WHEN check_violation THEN NULL; END;
            BEGIN
                UPDATE trust_review_version SET note='rewritten' WHERE review_id='{UUID(first["id"])}';
                RAISE EXCEPTION 'The runtime rewrote a sealed version';
            EXCEPTION WHEN insufficient_privilege THEN NULL; END;
        END $$;
        ROLLBACK;
        SELECT 'true'::jsonb;
        """)
    assert immutable.stdout.strip() == "true"
    print("Blind counterpart and public projections, idempotent edits, simultaneous publication, two durable notices and one favourable evaluation passed.")
    return trade, consented


def adjudicate(config, staff, independent, seller, buyer, outsider, trade, message, token):
    options = buyer.call("GET", f"/trades/{trade['id']}/trust-evidence-options")
    attachment = {"kind": "ROOM_EXCERPT", "sourceId": message["id"], "consent": True}
    assert any(o["sourceId"] == message["id"] and o["kind"] == "ROOM_EXCERPT" for o in options)
    intake = {"tradeId": trade["id"], "issue": "MISDESCRIPTION", "statement": "Synthetic report " + token}
    expect_status(422, buyer.call, "POST", "/reports", {**intake, "attachment": {**attachment, "consent": False}})
    expect_status(404, outsider.call, "POST", "/reports", intake)
    opened = buyer.call("POST", "/reports", {**intake, "attachment": attachment})
    member = "/cases/" + opened["id"]
    admin = "/ops/trust-cases/" + opened["id"]
    decisions = "/ops/cases/" + opened["id"] + "/decisions"
    assert opened["state"] == "OPEN" and witness(config, trade)["rulings"] == 0
    assert all(c["id"] != opened["id"] for c in seller.call("GET", "/me/trust/cases"))
    for client, path in [(seller, member), (outsider, member), (staff, admin), (independent, admin)]:
        expect_status(404, client.call, "GET", path)
    expect_status(404, independent.call, "POST", admin + "/assign", {}, revision=1)
    expect_status(409, buyer.call, "POST", "/reports", {**intake, "issue": "REFUSAL"})
    assigned = staff.call("POST", admin + "/assign", {}, revision=1)
    detail = staff.call("GET", admin)
    assert detail["assignedUntil"] and detail["staff"] and len(detail["evidence"]) == 2
    assert {c["action"] for c in detail["custody"]} >= {"DEPOSITED", "READ", "ASSIGNED"}
    report = next(e for e in detail["evidence"] if e["kind"] == "REPORT")
    excerpt = next(e for e in detail["evidence"] if e["kind"] == "ROOM_EXCERPT")
    assert "omitted" in excerpt["excerpt"]
    decision = {"outcome": "CONFIRM", "evidenceId": excerpt["id"], "reason": "The documented statement confirms the item discrepancy."}
    expect_status(422, staff.call, "POST", decisions, {**decision, "evidenceId": report["id"]}, revision=assigned["version"])
    assert witness(config, trade)["rulings"] == 0
    key = str(uuid4())
    decided = staff.call("POST", decisions, decision, revision=assigned["version"], key=key)
    assert staff.call("POST", decisions, decision, revision=assigned["version"], key=key) == decided
    assert decided["state"] == "DECIDED" and witness(config, trade)["rulings"] == 1
    subject = seller.call("GET", member)
    assert not subject["evidence"] and not subject["custody"] and not subject["needsHumanReview"]
    assert subject["canAppeal"] and subject["rulings"][0]["reason"] == decision["reason"]
    expect_status(404, outsider.call, "POST", member + "/appeals", {"reason": "Synthetic unrelated request."}, revision=decided["version"])
    appeal_body = {"reason": "A second look is needed at the documented facts."}
    appeal = seller.call("POST", member + "/appeals", appeal_body, revision=decided["version"])
    assert appeal["state"] == "APPEALED"
    expect_status(404, staff.call, "GET", admin)
    expect_status(404, staff.call, "POST", admin + "/assign", {}, revision=appeal["version"])
    assigned = independent.call("POST", admin + "/assign", {}, revision=appeal["version"])
    appeal_evidence = next(e for e in independent.call("GET", admin)["evidence"] if e["kind"] == "APPEAL")
    overturn = {"outcome": "OVERTURN", "evidenceId": appeal_evidence["id"], "reason": "The independent review overturned the original finding."}
    final = independent.call("POST", decisions, overturn, revision=assigned["version"])
    history = seller.call("GET", member)["rulings"]
    assert [r["outcome"] for r in history] == ["OVERTURN", "CONFIRM"] and history[0]["reason"] == overturn["reason"]
    chain = db(config, f"""SELECT jsonb_agg(jsonb_build_object('id',id,'previous',previous_event_id,'kind',kind,
        'revision',revision,'observed',observed,'dimension',dimension) ORDER BY revision) FROM trust_casework_event
        WHERE case_id='{UUID(opened['id'])}'""")
    assert chain[0]["observed"] is False and chain[1]["observed"] is None and chain[1]["previous"] == chain[0]["id"]
    assert chain[1]["kind"] == "CASE_REVERSED" and chain[1]["dimension"] == "AS_DESCRIBED"
    fresh = buyer.call("POST", member + "/appeals", {"reason": "Please reopen to consider fresh authenticated records."}, revision=final["version"])
    assigned = staff.call("POST", admin + "/assign", {}, revision=fresh["version"])
    reopened = staff.call("POST", decisions, {**overturn, "outcome": "REOPEN", "reason": "Fresh adjudication is required."}, revision=assigned["version"])
    assert reopened["state"] == "REOPENED" and witness(config, trade)["rulings"] == 2
    fresh_decision = staff.call("POST", decisions, decision, revision=reopened["version"])
    assert fresh_decision["state"] == "DECIDED" and witness(config, trade)["rulings"] == 3
    fresh = seller.call("POST", member + "/appeals", appeal_body, revision=fresh_decision["version"])
    assigned = independent.call("POST", admin + "/assign", {}, revision=fresh["version"])
    upheld = independent.call("POST", decisions, {**overturn, "outcome": "UPHOLD", "reason": "Independent review confirms the fresh decision."},
                              revision=assigned["version"])
    assert witness(config, trade)["rulings"] == 3
    fresh = seller.call("POST", member + "/appeals", appeal_body, revision=upheld["version"])
    assigned = staff.call("POST", admin + "/assign", {}, revision=fresh["version"])
    changed = staff.call("POST", decisions, {**decision, "outcome": "CORRECT", "dimension": "FULFILLMENT",
                         "reason": "The corroborated record supports a finding about the agreement."}, revision=assigned["version"])
    def next_cutoff():
        profile = db(config, f"""SELECT trust_score(seller_id,'SELLER',(statement_timestamp() AT TIME ZONE 'UTC')::date+1,'v1',
            (SELECT watermark FROM trust_clock)) FROM trade WHERE id='{UUID(trade['id'])}'""")
        return {d["dimension"]: (d["positives"], d["observations"]) for d in profile["dimensions"]}
    assert next_cutoff() == {"FULFILLMENT": (0, 1), "AS_DESCRIBED": (1, 1)}
    fresh = seller.call("POST", member + "/appeals", appeal_body, revision=changed["version"])
    assigned = independent.call("POST", admin + "/assign", {}, revision=fresh["version"])
    undone = independent.call("POST", decisions, overturn, revision=assigned["version"])
    assert next_cutoff() == {"FULFILLMENT": (1, 1), "AS_DESCRIBED": (0, 1)}
    def next_ruling(author, reviewer, last, finding):
        filed = author.call("POST", member + "/appeals", appeal_body, revision=last["version"])
        claimed = reviewer.call("POST", admin + "/assign", {}, revision=filed["version"])
        return reviewer.call("POST", decisions, finding, revision=claimed["version"])
    # The predecessor is now a reversal, while the effective finding being challenged is the earlier decision.
    undone = next_ruling(seller, staff, undone, overturn)
    assert next_cutoff() == {"FULFILLMENT": (1, 1), "AS_DESCRIBED": (1, 1)}
    assert db(config, f"""SELECT to_jsonb(target_event_id<>previous_event_id) FROM trust_casework_event
        WHERE case_id='{UUID(opened['id'])}' ORDER BY revision DESC LIMIT 1""") is True
    again = next_ruling(buyer, independent, undone, {**overturn, "outcome": "REOPEN"})
    again = independent.call("POST", decisions, decision, revision=again["version"])
    again = next_ruling(seller, staff, again, {**decision, "outcome": "CORRECT", "dimension": "FULFILLMENT"})
    again = next_ruling(seller, independent, again, {**overturn, "outcome": "REOPEN"})
    dismissed = independent.call("POST", decisions, {**overturn, "outcome": "DISMISS"}, revision=again["version"])
    assert db(config, f"""SELECT to_jsonb(count(*)) FROM trust_casework_event
        WHERE causation_id='{UUID(dismissed['requestId'])}' AND kind='CASE_REVERSED'""") == 2
    assert next_cutoff() == {"FULFILLMENT": (1, 1), "AS_DESCRIBED": (1, 1)}
    print("Report neutrality, assignment-only custody, uphold, successive targeted overturns, fresh adjudication and full dismissal after reopening passed.")


def limited_staff(config, token):
    staff = uuid4()
    email = "trust-public-" + token + "@demo.invalid"
    assert db(config, f"""
        BEGIN;
        INSERT INTO account(id,display_name,principal_kind,demo) VALUES ('{staff}','Synthetic scope reviewer','staff',true);
        INSERT INTO credential(account_id,email,password_hash)
        SELECT '{staff}','{email}',c.password_hash FROM credential c JOIN account a ON a.id=c.account_id
        WHERE a.demo AND a.principal_kind='staff' AND c.email='moderator@demo.invalid';
        INSERT INTO staff_grant(account_id,capability,expires_at) VALUES ('{staff}','trust-case',statement_timestamp()+interval '1 hour');
        COMMIT;
        SELECT to_jsonb(count(*)) FROM credential WHERE account_id='{staff}';
        """) == 1
    return login_reviewer(config, token, staff), staff


def login_reviewer(config, token, staff):
    client = Client(SCOPE)
    session = client.call("POST", "/session/login", {
        "email": "trust-public-" + token + "@demo.invalid", "password": config["CTNEXT_DEMO_PASSWORD"]})
    assert session["viewer"]["id"] == str(staff)
    client.csrf = session["csrfToken"]
    return client


def privacy(config, staff, independent, seller, seller_id, buyer, buyer_id, outsider, guest, trade, token):
    public = "/members/" + seller_id + "/trust/reviews?role=SELLER"
    written = reviews(seller, trade)["received"]
    raw = written["note"]
    assert raw
    assert any(r["note"] == raw for r in guest.call("GET", public))
    content = seller.call("POST", "/reports", {"tradeId": trade["id"], "issue": "REVIEW_CONTENT",
        "statement": "Please assess the consented public review text.", "attachment":
        {"kind": "RELEASED_REVIEW", "sourceId": written["id"], "consent": True}})
    case = "/ops/trust-cases/" + content["id"]
    public_only, operator = limited_staff(config, token)
    assigned = public_only.call("POST", case + "/assign", {}, revision=content["version"])
    detail = public_only.call("GET", case)
    excerpt = next(e for e in detail["evidence"] if e["kind"] == "RELEASED_REVIEW")
    assert raw in excerpt["excerpt"]
    block = "/blocks/" + buyer_id
    seller.call("PUT", block, {})
    try:
        assert reviews(seller, trade)["received"]["note"] is None
        assert raw not in str(seller.call("GET", f"/trades/{trade['id']}/trust-evidence-options"))
        assert raw not in str(seller.call("GET", "/cases/" + content["id"])["evidence"])
        assert raw in str(public_only.call("GET", case)["evidence"])
        limited = seller.call("POST", "/reports", {"tradeId": trade["id"], "issue": "REFUSAL",
            "statement": "A second synthetic report tests consent while blocked.", "attachment":
            {"kind": "RELEASED_REVIEW", "sourceId": written["id"], "consent": True}})
        assert raw not in str(seller.call("GET", "/cases/" + limited["id"])["evidence"])
    finally:
        seller.call("DELETE", block)
    assert raw not in str(seller.call("GET", "/cases/" + limited["id"])["evidence"])
    finding = {"outcome": "REDACT", "reason": "The supplied text requires privacy redaction.", "evidenceId": excerpt["id"]}
    done = public_only.call("POST", "/ops/cases/" + content["id"] + "/decisions", finding, revision=assigned["version"])
    assert raw not in str(guest.call("GET", public)) and reviews(seller, trade)["received"]["note"] is None
    assert raw not in str(seller.call("GET", "/cases/" + content["id"])["evidence"])
    assert buyer.call("GET", "/cases/" + content["id"])["canAppeal"] and witness(config, trade)["sources"] == 2
    appeal = buyer.call("POST", "/cases/" + content["id"] + "/appeals", {"reason": "The original text was authorised."}, revision=done["version"])
    assigned = independent.call("POST", case + "/assign", {}, revision=appeal["version"])
    independent.call("POST", "/ops/cases/" + content["id"] + "/decisions", {**finding, "outcome": "OVERTURN"}, revision=assigned["version"])
    assert any(r["note"] == raw for r in guest.call("GET", public))
    # Synthetic affiliations and grants belong only to the newly registered fixture accounts.
    assert db(config, f"""
        WITH added AS (INSERT INTO membership(account_id,community_id,status,evidence_class,evidence_source,issued_at,expires_at)
        SELECT id,'{rooms.CAMPUS}','active','demo_affiliation','synthetic_fixture',statement_timestamp(),statement_timestamp()+interval '1 day'
        FROM account WHERE demo AND id IN ('{UUID(buyer_id)}','{UUID(seller_id)}') RETURNING account_id)
        SELECT to_jsonb(count(*)) FROM added;
        """) == 2
    campus = close(seller, buyer, trades.reserve(buyer, rooms.campus_listing(seller, staff, "Private review " + token)))
    note = "Campus private text " + token
    expect_status(422, review, buyer, campus, {**SELLER_FEEDBACK, "note": note, "publicNote": True})
    review(buyer, campus, {**SELLER_FEEDBACK, "note": note})
    review(seller, campus, SELLER_FEEDBACK)
    assert reviews(seller, campus)["received"]["note"] == note and note not in str(guest.call("GET", public))
    expect_status(404, reviews, outsider, campus)
    opened = buyer.call("POST", "/reports", {"tradeId": campus["id"], "issue": "MISDESCRIPTION", "statement": "Synthetic private intake."})
    private_case = "/ops/trust-cases/" + opened["id"]
    assert opened["id"] not in [c["id"] for c in public_only.call("GET", "/ops/trust-cases")]
    expect_status(404, public_only.call, "POST", private_case + "/assign", {}, revision=opened["version"])
    expect_status(404, public_only.call, "GET", private_case)
    assert opened["id"] in [c["id"] for c in staff.call("GET", "/ops/trust-cases")]
    # Let only this run's operator obtain and then lose a grant on precisely this campus.
    assert db(config, f"""WITH grant_row AS (INSERT INTO staff_grant(account_id,capability,community_id,expires_at)
        VALUES ('{operator}','trust-case','{rooms.CAMPUS}',statement_timestamp()+interval '1 hour') RETURNING account_id)
        SELECT to_jsonb(count(*)) FROM grant_row""") == 1
    expect_status(401, public_only.call, "GET", private_case)
    public_only = login_reviewer(config, token, operator)
    public_only.call("POST", private_case + "/assign", {}, revision=opened["version"])
    assert public_only.call("GET", private_case)["staff"]
    assert db(config, f"""WITH revoked AS (UPDATE staff_grant SET revoked_at=clock_timestamp() WHERE account_id='{operator}'
        AND capability='trust-case' AND community_id='{rooms.CAMPUS}' RETURNING account_id) SELECT to_jsonb(count(*)) FROM revoked""") == 1
    expect_status(401, public_only.call, "GET", private_case)
    public_only = login_reviewer(config, token, operator)
    expect_status(404, public_only.call, "GET", private_case)
    print("Opt-in public redaction and reinstatement, private campus text, exact public/campus grant and revocation passed.")


def historical(config, staff, seller, seller_id, buyer_id, token, offset, basis="MUTUAL_RECEIPT"):
    """Create a new synthetic timeline at its original times so replay never sees a mutated native event."""
    assert -60 <= offset <= 60 and basis in ("MUTUAL_RECEIPT", "CASE_DECISION")
    listing = publish(seller, staff, "Review clock fixture " + token)
    trade, room = uuid4(), uuid4()
    finish = f"statement_timestamp()-interval '336 hours'+{offset}*interval '1 second'"
    seller_uuid, buyer_uuid, listing_uuid = UUID(seller_id), UUID(buyer_id), UUID(listing["id"])
    result = db(config, f"""
        BEGIN;
        INSERT INTO deal_room(id,listing_id,buyer_id,seller_id)
        SELECT '{room}',l.id,'{buyer_uuid}',l.owner_id FROM listing l JOIN account a ON a.id='{buyer_uuid}' AND a.demo
        WHERE l.id='{listing_uuid}' AND l.demo AND l.owner_id='{seller_uuid}';
        INSERT INTO trade(id,listing_id,buyer_id,seller_id,room_id,state,snapshot,reserved_at,deadline,
            version,handoff_reported_at,receipt_confirmed_at,completed_at,completion_basis)
        SELECT '{trade}',listing_id,buyer_id,seller_id,id,'COMPLETED','{{"scope":"public"}}',
            {finish}-interval '1 hour',{finish}+interval '1 hour',3,{finish}-interval '1 minute',{finish},{finish},'{basis}'
        FROM deal_room WHERE id='{room}';
        INSERT INTO trade_event(trade_id,aggregate_version,event_type,actor_id,occurred_at,payload) VALUES
            ('{trade}',1,'TradeReserved.v1','{buyer_uuid}',{finish}-interval '1 hour','{{"origin":"NATIVE"}}'),
            ('{trade}',2,'TradeHandoffReported.v1','{seller_uuid}',{finish}-interval '1 minute','{{"origin":"NATIVE"}}'),
            ('{trade}',3,'TradeCompleted.v1','{buyer_uuid}',{finish},
                jsonb_build_object('origin','NATIVE','decisionBasis','{basis}','reviewEligible',{'true' if basis == 'MUTUAL_RECEIPT' else 'false'},
                    'sellerHandoffAt',{finish}-interval '1 minute','buyerReceiptAt',{finish}));
        UPDATE listing SET sold=true,reserved=false WHERE id='{listing_uuid}' AND demo;
        COMMIT;
        SELECT jsonb_build_object('id',id,'roomId',room_id) FROM trade WHERE id='{trade}';
        """)
    assert result["id"] == str(trade)
    return result


def time_and_risk(config, staff, seller, seller_id, buyer, buyer_id, guest, token):
    single = historical(config, staff, seller, seller_id, buyer_id, token + "s", 8)
    assert review(buyer, single, SELLER_FEEDBACK)["state"] == "SEALED"
    empty = historical(config, staff, seller, seller_id, buyer_id, token + "e", -30)
    assert reviews(seller, empty)["state"] == "CLOSED" and witness(config, empty)["notices"] == 0
    administrative = historical(config, staff, seller, seller_id, buyer_id, token + "a", 50, "CASE_DECISION")
    assert reviews(buyer, administrative)["state"] == "INELIGIBLE"
    legacy_item = publish(seller, staff, "Imported review entitlement " + token)
    legacy = trades.import_legacy(config, legacy_item, buyer_id, seller_id, "LEGACY_PENDING_CONFIRM", 1)
    assert reviews(buyer, legacy)["state"] == "INELIGIBLE"
    legacy = trades.change(seller, trades.get_trade(seller, legacy), "confirm-legacy")
    legacy = close(seller, buyer, legacy)
    assert reviews(seller, legacy)["state"] == "INELIGIBLE"
    expect_status(409, review, seller, administrative, SELLER_FEEDBACK)
    trades.wait_for(lambda: witness(config, single)["sources"] == 1, "single review released by the worker", timeout=22)
    assert witness(config, single)["notices"] == 2 and reviews(seller, single)["state"] == "RELEASED"
    assert "POSSIBLE_RETALIATION" in witness(config, single)["flags"]
    expect_status(409, review, seller, single, SELLER_FEEDBACK)
    # Reverse participant roles on a native trade, making a repeated/reciprocal pair in the retained window.
    repeated = close(buyer, seller, trades.reserve(seller, publish(buyer, staff, "Reciprocal review " + token)))
    review(seller, repeated, {**SELLER_FEEDBACK, "experience": "DIFFICULT"})
    review(buyer, repeated, SELLER_FEEDBACK)
    seen = witness(config, repeated)
    assert {"REPEATED_PAIR", "RECIPROCAL_EXCHANGES"} <= set(seen["flags"])
    assert seen["rulings"] == 0 and all(set(r) == {"month", "description", "experience", "note"}
        for r in guest.call("GET", "/members/" + buyer_id + "/trust/reviews?role=SELLER"))
    signal = db(config, f"SELECT to_jsonb(id) FROM trust_signal_triage WHERE trade_id='{UUID(repeated['id'])}';")
    mine = [r for r in staff.call("GET", "/ops/trust-signals") if r["id"] == signal]
    assert mine and all(set(r) == {"id", "kind", "reviewUntil"} for r in mine)
    expect_status(404, buyer.call, "GET", "/ops/trust-signals")
    expect_status(401, guest.call, "GET", "/ops/trust-signals")
    before = witness(config, repeated)
    staff.call("POST", "/ops/trust-signals/" + signal + "/review", {"disposition": "CLEARED"}, revision=1)
    assert witness(config, repeated) == before
    assert not any(r["id"] == signal for r in staff.call("GET", "/ops/trust-signals"))
    print("Fourteen-day one-sided/empty release, staff/import exclusions, private reciprocal, repeat and retaliation signals, and scoped human triage passed.")


def shared_partners(config, staff, seller, buyer, first_peer, token):
    second_peer, _ = register("Review Peer", token)
    feedback = {**SELLER_FEEDBACK, "experience": "SMOOTH"}
    # Two distinct neighbours trade with both ends of this pair through normal native handoff/receipt.
    for peer_index, peer in enumerate((first_peer, second_peer)):
        for seller_index, owner in enumerate((seller, buyer)):
            item = publish(owner, staff, f"Neighbour exchange {peer_index}-{seller_index} {token}")
            trade = close(owner, peer, trades.reserve(peer, item))
            review(peer, trade, feedback)
            review(owner, trade, feedback)
    anchor = close(seller, buyer, trades.reserve(buyer, publish(seller, staff, "Shared neighbour check " + token)))
    review(seller, anchor, feedback)
    review(buyer, anchor, feedback)
    proof = witness(config, anchor)
    assert {"SHARED_PARTNERS", "REVIEW_BURST"} <= set(proof["flags"]) and proof["rulings"] == 0
    print("Two shared pseudonymous neighbours and a bounded release burst generated private human-review signals.")


def reclassified_notes(config, staff, seller, seller_id, buyer, guest, token):
    discovery = import_module("discovery-boundaries-smoke")
    original = discovery.area(config, "Trust original " + token)
    later = discovery.area(config, "Trust later " + token)
    fixture = discovery.publish(seller, staff, "Review scope " + token, zone=original)
    trade = close(seller, buyer, trades.reserve(buyer, fixture))
    note = "Original public-area note " + token
    feedback = {"experience": "MIXED", "description": "NOT_ASSESSED", "note": note, "publicNote": True}
    public = "/members/" + seller_id + "/trust/reviews?role=SELLER"
    review(buyer, trade, feedback)
    def current_zone(zone):
        assert db(config, f"""WITH changed AS (UPDATE listing SET pickup_zone_id='{UUID(zone)}'
            WHERE id='{UUID(fixture['id'])}' AND demo RETURNING id) SELECT to_jsonb(count(*)) FROM changed""") == 1
    def restrict(zone):
        assert db(config, f"""WITH changed AS (UPDATE pickup_zone SET community_id='{rooms.CAMPUS}'
            WHERE id='{UUID(zone)}' AND demo AND community_id IS NULL RETURNING id) SELECT to_jsonb(count(*)) FROM changed""") == 1
    current_zone(later)
    restrict(later)
    assert not reviews(buyer, trade)["canPublishNote"]
    expect_status(422, review, buyer, trade, feedback, revision=1)
    review(seller, trade, SELLER_FEEDBACK)
    public_rows = guest.call("GET", public)
    assert note not in str(public_rows) and public_rows[0]["experience"] == "MIXED"
    current_zone(discovery.ZONE)
    assert any(r["note"] == note for r in guest.call("GET", public))
    restrict(original)
    assert not reviews(buyer, trade)["canPublishNote"] and note not in str(guest.call("GET", public))
    assert reviews(seller, trade)["received"]["note"] == note
    print("Reclassifying either the current pickup area or the accepted area suppressed opted-in public text and kept structured feedback.")


def main():
    config = settings(SCOPE, demo=True)
    assert db(config, "SELECT to_jsonb(current_database()='ctnext_test' AND demo) FROM instance_realm;")
    token = uuid4().hex[:10]
    buyer, buyer_id = register("Review Buyer", token)
    seller, seller_id = register("Review Seller", token)
    outsider, _ = register("Review Outsider", token)
    staff, independent, guest = Client(SCOPE), Client(SCOPE), Client(SCOPE)
    assert staff.demo("moderator")["viewer"]["staff"] and independent.demo("appeal-reviewer")["viewer"]["staff"]
    trade, message = blind(config, staff, seller, seller_id, buyer, outsider, guest, token)
    adjudicate(config, staff, independent, seller, buyer, outsider, trade, message, token)
    time_and_risk(config, staff, seller, seller_id, buyer, buyer_id, guest, token)
    privacy(config, staff, independent, seller, seller_id, buyer, buyer_id, outsider, guest, trade, token)
    shared_partners(config, staff, seller, buyer, outsider, token)
    reclassified_notes(config, staff, seller, seller_id, buyer, guest, token)


if __name__ == "__main__":
    main()
