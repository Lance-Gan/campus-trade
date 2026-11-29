"""Exercise T07 through real HTTP and independent reads from the isolated synthetic test database."""

from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from importlib import import_module
from selectors import DefaultSelector, EVENT_READ
import subprocess
from threading import Barrier
from time import monotonic, sleep
from uuid import UUID, uuid4

from fixture_client import Client
from stack import compose, settings
from trade_fixture import SCOPE, ZONE, accept, db, expect_status, propose, publish, register

# Reuse the companion suite's PostgreSQL lock witness.
race_fixtures = import_module("trade-race-smoke")


def clock():
    return datetime.now(timezone.utc)


def instant(value):
    return datetime.fromisoformat(value)


def get_trade(client, trade):
    return client.call("GET", f"/me/trades/{trade['id']}")


def event_types(client, trade):
    rows = client.call("GET", f"/me/trades/{trade['id']}/events")
    assert len({row["eventId"] for row in rows}) == len(rows)
    return [row["type"] for row in rows]


def reserve(client, listing, key=None):
    return client.call("POST", f"/listings/{listing['id']}/reserve", {}, revision=listing["revision"], key=key)


def change(client, trade, operation, body=None, key=None):
    return client.call("POST", f"/trades/{trade['id']}/{operation}", body or {}, revision=trade["version"], key=key)


def negotiate(client, offer, operation, body=None, key=None):
    return client.call("POST", f"/offers/{offer['id']}/{operation}", body or {}, revision=offer["revision"], key=key)


def status(operation):
    try:
        return 200, operation()
    except RuntimeError as error:
        code = str(error).partition(": HTTP ")[2].partition(",")[0]
        if code not in ("409", "412"):
            raise
        return int(code), None


def simultaneous(*commands):
    gate = Barrier(len(commands), timeout=10)

    def run(command):
        gate.wait()
        return status(command)

    with ThreadPoolExecutor(max_workers=len(commands)) as pool:
        return list(pool.map(run, commands))


def witness(config, listing_id):
    listing = UUID(listing_id)
    return db(config, f"""
        SELECT jsonb_build_object(
            'retained',(SELECT coalesce(jsonb_agg(jsonb_build_object('state',state,'id',id,'offer',offer_id,
                'origin',origin,'snapshot',snapshot) ORDER BY id),'[]') FROM trade
                WHERE listing_id=l.id AND state IN ('RESERVED','LEGACY_PENDING_CONFIRM','HANDOFF_REPORTED','COMPLETED')),
            'offers',(SELECT coalesce(jsonb_object_agg(o.id,o.state),'{{}}') FROM deal_offer o WHERE o.listing_id=l.id),
            'reserved',l.reserved,'sold',l.sold,
            'consumed', EXISTS(SELECT 1 FROM consumed_listing c WHERE c.listing_id=l.id),
            'reservedEvents',(SELECT count(*) FROM trade_event e JOIN trade t ON t.id=e.trade_id
                WHERE t.listing_id=l.id AND e.event_type='TradeReserved.v1'),
            'reservedNotices',(SELECT count(*) FROM inbox_item i JOIN deal_room r ON r.id=i.room_id
                WHERE r.listing_id=l.id AND i.event_type='TradeReserved.v1')
        ) FROM listing l WHERE l.id='{listing}' AND l.demo;
    """)


def bump_deadline(config, trade, offset_seconds):
    assert isinstance(offset_seconds, int) and -100 <= offset_seconds <= 100
    deadline = db(config, f"""
        WITH changed AS (
            UPDATE trade t SET deadline=clock_timestamp()+{offset_seconds}*interval '1 second'
            FROM listing l WHERE t.id='{UUID(trade['id'])}' AND t.listing_id=l.id
                AND l.id='{UUID(trade['listingId'])}' AND l.demo AND t.state='RESERVED'
            RETURNING t.deadline
        ) SELECT to_jsonb(deadline) FROM changed;
    """)
    return instant(deadline)


def wait_for(predicate, description, timeout=17):
    deadline = monotonic() + timeout
    while monotonic() < deadline:
        found = predicate()
        if found:
            return found
        sleep(0.25)
    raise AssertionError(f"Timed out waiting for {description}")


def make_review_due(config, case_id):
    assert db(config, f"""
        WITH changed AS (
            UPDATE trade_dispute c SET opened_at=clock_timestamp()-interval '1 hour',
                review_due_at=clock_timestamp()-interval '1 second'
            FROM trade t JOIN listing l ON l.id=t.listing_id
            WHERE c.id='{UUID(case_id)}' AND t.id=c.trade_id AND l.demo RETURNING c.id
        ) SELECT to_jsonb(count(*)) FROM changed;
    """) == 1


@contextmanager
def set_cutoff_while_command_waits(config, trade):
    trade_id, listing_id = UUID(trade["id"]), UUID(trade["listingId"])
    container = compose(SCOPE, config, "ps", "-q", "db", text=True, capture_output=True).stdout.strip()
    assert container and all(char in "0123456789abcdef" for char in container)
    with subprocess.Popen(["docker", "exec", "-i", container, "psql", "-XAtq", "-v", "ON_ERROR_STOP=1",
                           "-U", "ctnext_test_owner", "-d", "ctnext_test"], stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as process:
        outcome = b"ROLLBACK;\n"
        try:
            process.stdin.write(f"""
                BEGIN;
                SELECT pg_backend_pid() FROM trade t JOIN listing l ON l.id=t.listing_id
                WHERE t.id='{trade_id}' AND l.id='{listing_id}' AND l.demo AND t.state='RESERVED' FOR UPDATE OF t;
            """.encode())
            process.stdin.flush()
            with DefaultSelector() as selector:
                selector.register(process.stdout, EVENT_READ)
                assert selector.select(timeout=8), "The fixture trade could not be locked"
                yield int(process.stdout.readline())
            outcome = f"""
                UPDATE trade SET deadline=clock_timestamp() WHERE id='{trade_id}' AND listing_id='{listing_id}';
                COMMIT;
            """.encode()
        finally:
            process.communicate(outcome, timeout=8)
            assert process.returncode == 0


def offer_transitions(config, seller, buyer, outsider, staff, token):
    listing = publish(seller, staff, f"Negotiated revision {token}")
    expect_status(403, propose, seller, listing, 3500)
    expect_status(422, buyer.call, "POST", f"/listings/{listing['id']}/offers",
                  {"amountMinor": 3.5}, revision=listing["revision"])
    expiring = buyer.call("POST", f"/listings/{listing['id']}/offers", {
        "amountMinor": 3200, "expiresAt": (clock() + timedelta(seconds=2)).isoformat(),
    }, revision=listing["revision"])
    wait_for(lambda: buyer.call("GET", f"/me/offers/{expiring['id']}")["state"] == "EXPIRED", "offer expiry")
    expect_status(409, accept, seller, expiring)
    assert db(config, f"""
        SELECT to_jsonb(count(*)) FROM deal_offer_event
        WHERE offer_id='{UUID(expiring['id'])}' AND event_type='OfferExpired.v1';
    """) == 1
    offered = propose(buyer, listing, 3500)
    detail = f"/me/offers/{offered['id']}"
    expect_status(404, outsider.call, "GET", detail)
    assert buyer.call("GET", detail)["allowedActions"] == ["withdraw"]
    expect_status(403, negotiate, buyer, offered, "reject")
    expect_status(403, negotiate, seller, offered, "withdraw")
    rejected = negotiate(seller, offered, "reject")
    assert rejected["state"] == "REJECTED" and not rejected["allowedActions"]
    offered = propose(buyer, listing, 3600)
    assert negotiate(buyer, offered, "withdraw")["state"] == "WITHDRAWN"

    original = propose(buyer, listing, 3700)
    key = str(uuid4())
    counter = negotiate(seller, original, "counter", {"amountMinor": 3900}, key)
    response = negotiate(seller, original, "counter", {"amountMinor": 3900, "currency": "AUD"}, key)
    assert response == counter and counter["requestId"]
    expect_status(409, negotiate, seller, original, "counter", {"amountMinor": 3901}, key)
    assert (counter["proposerSide"], counter["addresseeSide"], counter["predecessorId"]) == ("SELLER", "BUYER", original["id"])
    assert counter["roomId"] == original["roomId"] and counter["offerNumber"] == original["offerNumber"] + 1
    expect_status(409, accept, seller, original)
    expect_status(403, accept, seller, counter)
    expect_status(412, accept, buyer, {**counter, "revision": counter["revision"] + 1})
    negotiated_terms = "Pickup in the public library foyer with the lamp unplugged."
    next_counter = negotiate(buyer, counter, "counter", {"amountMinor": 3850, "terms": f"  {negotiated_terms}  "})
    assert next_counter["terms"] == negotiated_terms
    accepted = accept(seller, next_counter)
    assert accepted["amountMinor"] == 3850 and accepted["tradeState"] == "RESERVED"
    history = buyer.call("GET", f"/rooms/{original['roomId']}/offers")
    assert [entry["state"] for entry in history] == ["ACCEPTED", "SUPERSEDED", "SUPERSEDED", "WITHDRAWN", "REJECTED", "EXPIRED"]
    expect_status(404, outsider.call, "GET", f"/rooms/{original['roomId']}/offers")
    records = witness(config, listing["id"])
    assert records["retained"][0]["snapshot"]["amountMinor"] == 3850
    assert records["retained"][0]["snapshot"]["terms"] == negotiated_terms
    assert records["reservedEvents"] == 1 and records["reservedNotices"] == 2
    assert records["reserved"] and not records["consumed"]

    buyer_trade = get_trade(buyer, {"id": accepted["tradeId"]})
    assert buyer_trade["snapshot"]["title"] == listing["title"] and buyer_trade["snapshot"]["terms"] == negotiated_terms
    assert buyer_trade["snapshot"]["buyerAlias"] and buyer_trade["snapshot"]["mediaClassification"] == "PUBLIC_LISTING"
    key = str(uuid4())
    cancelled = change(buyer, buyer_trade, "cancel", key=key)
    assert cancelled["state"] == "CANCELLED" and change(buyer, buyer_trade, "cancel", key=key) == cancelled
    expect_status(412, change, buyer, buyer_trade, "cancel")
    owner = seller.call("GET", f"/studio/listings/{listing['id']}")
    edited = seller.call("PATCH", f"/studio/listings/{listing['id']}", {"title": f"Edited after cancellation {token}"},
                         revision=owner["revision"])
    assert edited["title"] != listing["title"]
    archived = get_trade(seller, cancelled)["snapshot"]
    assert archived["title"] == listing["title"] and archived["terms"] == negotiated_terms
    assert event_types(buyer, cancelled) == ["TradeReserved.v1", "TradeCancelled.v1"]
    hidden = change(buyer, cancelled, "hide")
    assert hidden["hidden"] and not get_trade(seller, hidden)["hidden"]
    assert hidden["id"] not in {row["id"] for row in buyer.call("GET", "/me/trades")}
    assert hidden["id"] in {row["id"] for row in seller.call("GET", "/me/trades")}
    expect_status(404, get_trade, outsider, hidden)
    seller_id = seller.call("GET", "/session")["viewer"]["id"]
    buyer.call("PUT", f"/blocks/{seller_id}", {})
    try:
        assert get_trade(buyer, hidden)["snapshot"]["terms"] is None
        assert buyer.call("GET", f"/me/offers/{accepted['id']}")["terms"] is None
    finally:
        buyer.call("DELETE", f"/blocks/{seller_id}")
    print("Revision history, roles, replay, immutable price/title, cancellation and one-sided hiding verified.")


def competing_claims(config, seller, primary, competitor, staff, token):
    listing = publish(seller, staff, f"Direct against accept {token}")
    offer = propose(primary, listing, 3450)
    result = simultaneous(lambda: accept(seller, offer), lambda: reserve(competitor, listing))
    assert Counter(code for code, _ in result) == {200: 1, 409: 1}
    winning = witness(config, listing["id"])
    assert len(winning["retained"]) == winning["reservedEvents"] == 1 and winning["reservedNotices"] == 2
    trade = winning["retained"][0]
    if result[0][0] == 200:
        assert trade["offer"] == offer["id"] and trade["snapshot"]["amountMinor"] == 3450
    else:
        assert trade["offer"] is None and trade["snapshot"]["amountMinor"] == listing["priceMinor"]
    assert "OPEN" not in winning["offers"].values()

    listing = publish(seller, staff, f"Direct against counter {token}")
    offer = propose(primary, listing, 3100)
    key = str(uuid4())
    result = simultaneous(lambda: negotiate(seller, offer, "counter", {"amountMinor": 3800}),
                          lambda: reserve(competitor, listing, key))
    direct = result[1][1]
    assert result[1][0] == 200 and result[0][0] in (200, 409)
    assert reserve(competitor, listing, key) == direct
    winning = witness(config, listing["id"])
    assert len(winning["retained"]) == winning["reservedEvents"] == 1 and winning["retained"][0]["offer"] is None
    assert "OPEN" not in winning["offers"].values()
    if result[0][0] == 200:
        assert winning["offers"][offer["id"]] == "SUPERSEDED"
        assert winning["offers"][result[0][1]["id"]] == "ITEM_CLAIMED"
    else:
        assert winning["offers"][offer["id"]] == "ITEM_CLAIMED"
    seller_view = get_trade(seller, direct)
    item_path = f"/studio/listings/{listing['id']}"
    reserved_revision = seller.call("GET", item_path)["revision"]
    seller.call("POST", item_path + "/hide", {}, revision=reserved_revision)
    assert change(seller, seller_view, "cancel")["state"] == "CANCELLED"
    assert not witness(config, listing["id"])["reserved"]
    expect_status(404, competitor.call, "GET", f"/listings/{listing['id']}")

    listing = publish(seller, staff, f"Accept against counter {token}")
    offer = propose(primary, listing, 3750)
    result = simultaneous(lambda: accept(seller, offer),
                          lambda: negotiate(seller, offer, "counter", {"amountMinor": 3900}))
    assert Counter(code for code, _ in result) == {200: 1, 409: 1}
    winning = witness(config, listing["id"])
    if result[0][0] == 200:
        assert len(winning["retained"]) == winning["reservedEvents"] == 1
    else:
        assert not winning["retained"] and winning["reservedEvents"] == 0
        assert Counter(winning["offers"].values()) == {"SUPERSEDED": 1, "OPEN": 1}
    print("Barrier-started direct reservation, acceptance and counter races reconciled with claims, events and Inbox.")


def proposal(client, trade, start):
    return change(client, trade, "propose-meeting", {"pickupZoneId": ZONE, "startsAt": start.isoformat()})


def deadline_races(config, seller, seller_id, buyer, buyer_id, staff, token):
    account = min(seller_id, buyer_id)
    for worker_first in (False, True):
        listing = publish(seller, staff, f"Pickup confirmation expiry {worker_first} {token}")
        trade = reserve(buyer, listing)
        meeting = proposal(seller, get_trade(seller, trade), clock() + timedelta(hours=1))
        def confirmation():
            return status(lambda: change(buyer, meeting, "confirm-meeting", {"meetingRevision": meeting["meeting"]["revision"]}))

        with ThreadPoolExecutor(max_workers=1) as pool:
            with race_fixtures.hold_guard(config, "account", account) as held:
                cutoff = bump_deadline(config, trade, -1 if worker_first else 4)
                if worker_first:
                    race_fixtures.wait_queue(config, held, 1)
                result = pool.submit(confirmation)
                race_fixtures.wait_queue(config, held, 2 if worker_first else 1)
            response, outcome = result.result()
        if not worker_first:
            assert response == 200, (response, outcome)
            assert instant(outcome["deadline"]) > cutoff
            wait_for(lambda: clock() >= cutoff, "original reservation cutoff")
            assert get_trade(buyer, trade)["state"] == "RESERVED"
            assert event_types(buyer, trade).count("TradeAppointmentConfirmed.v1") == 1
            assert "TradeExpired.v1" not in event_types(buyer, trade)
            continue

        expiry_cause = db(config, f"""
            SELECT coalesce(jsonb_agg(causation_id), '[]') FROM trade_event
            WHERE trade_id='{UUID(trade['id'])}' AND event_type='TradeExpired.v1';
        """)
        assert expiry_cause and ((response == 409 and expiry_cause[0] is not None)
                                 or (response == 412 and expiry_cause[0] is None)), (response, expiry_cause)

        state = get_trade(buyer, trade)
        assert state["state"] == "EXPIRED" and "confirm-meeting" not in state["allowedActions"]
        assert event_types(buyer, trade).count("TradeExpired.v1") == 1
        assert "TradeAppointmentConfirmed.v1" not in event_types(buyer, trade)
        checked = witness(config, listing["id"])
        assert not checked["retained"] and not checked["reserved"]

    listing = publish(seller, staff, f"Confirmation cutoff after guard wait {token}")
    trade = reserve(buyer, listing)
    proposed = proposal(seller, get_trade(seller, trade), clock() + timedelta(hours=1))
    with ThreadPoolExecutor(max_workers=1) as pool:
        with set_cutoff_while_command_waits(config, trade) as held:
            result = pool.submit(status, lambda: change(buyer, proposed, "confirm-meeting",
                                                       {"meetingRevision": proposed["meeting"]["revision"]}))
            race_fixtures.wait_queue(config, held, 1)
        assert result.result()[0] == 409
    assert get_trade(buyer, trade)["state"] == "EXPIRED"

    listing = publish(seller, staff, f"Handoff cutoff after guard wait {token}")
    trade = reserve(buyer, listing)
    with ThreadPoolExecutor(max_workers=1) as pool:
        with set_cutoff_while_command_waits(config, trade) as held:
            result = pool.submit(status, lambda: change(seller, trade, "handoff"))
            race_fixtures.wait_queue(config, held, 1)
        assert result.result()[0] == 409
    assert event_types(seller, trade) == ["TradeReserved.v1", "TradeExpired.v1"]

    listing = publish(seller, staff, f"Historical dispute after deadline {token}")
    trade = reserve(buyer, listing)
    with ThreadPoolExecutor(max_workers=1) as pool:
        with set_cutoff_while_command_waits(config, trade) as held:
            result = pool.submit(change, buyer, trade, "open-dispute", {"issue": "HANDOFF"})
            race_fixtures.wait_queue(config, held, 1)
        historical = result.result()
    assert historical["state"] == "EXPIRED" and historical["disputes"][0]["historical"] and not historical["disputeHold"]
    assert event_types(buyer, trade) == ["TradeReserved.v1", "TradeExpired.v1", "TradeDisputeOpened.v1"]
    assert not witness(config, listing["id"])["retained"]
    fresh = buyer.call("GET", f"/listings/{listing['id']}")
    assert reserve(buyer, fresh)["id"] != historical["id"]
    print("PostgreSQL lock witnesses proved expiry races and a historical report after cutoff did not reinstate a claim.")


def completed_trade(config, seller, buyer, outsider, staff, token):
    listing = publish(seller, staff, f"Attended pickup {token}")
    trade = reserve(buyer, listing)
    cap = instant(trade["hardDeadline"])
    expect_status(422, proposal, buyer, trade, cap)
    proposed = proposal(buyer, trade, cap - timedelta(minutes=20))
    meeting = proposed["meeting"]
    assert instant(meeting["confirmationDeadline"]) == cap
    expect_status(403, change, buyer, proposed, "confirm-meeting", {"meetingRevision": meeting["revision"]})
    counter = proposal(seller, get_trade(seller, trade), cap - timedelta(minutes=25))
    assert counter["meeting"]["revision"] == meeting["revision"] + 1
    expect_status(409, change, buyer, counter, "confirm-meeting", {"meetingRevision": meeting["revision"]})
    confirmed = change(buyer, counter, "confirm-meeting", {"meetingRevision": counter["meeting"]["revision"]})
    assert confirmed["meeting"]["status"] == "CONFIRMED" and instant(confirmed["deadline"]) == cap
    confirm_rev = confirmed["confirmedMeeting"]["revision"]
    attested_body = {"meetingRevision": confirm_rev, "outcome": "PRESENT"}
    expect_status(409, change, buyer, confirmed, "attendance", attested_body)
    expect_status(403, change, buyer, confirmed, "handoff")
    expect_status(404, change, outsider, confirmed, "handoff")
    assert db(config, f"""
        WITH moved AS (
            UPDATE trade_meeting m SET starts_at=clock_timestamp()-interval '10 minutes',
                confirmed_at=clock_timestamp()-interval '11 minutes'
            FROM trade t JOIN listing l ON l.id=t.listing_id
            WHERE m.trade_id=t.id AND t.id='{UUID(trade['id'])}' AND l.demo AND m.revision={int(confirm_rev)}
            RETURNING m.trade_id
        ) SELECT to_jsonb(count(*)) FROM moved;
    """) == 1
    replacement = proposal(seller, get_trade(seller, trade), cap - timedelta(minutes=15))
    confirmed = change(buyer, replacement, "confirm-meeting", {"meetingRevision": replacement["meeting"]["revision"]})
    assert confirmed["confirmedMeeting"]["revision"] != confirm_rev
    assert confirmed["attendanceMeeting"]["revision"] == confirm_rev
    key = str(uuid4())
    statement = change(buyer, confirmed, "attendance", attested_body, key)
    assert change(buyer, confirmed, "attendance", attested_body, key) == statement
    assert "MeetingAttendanceAttested.v1" not in event_types(seller, trade)
    expect_status(409, change, buyer, statement, "attendance", {"meetingRevision": confirm_rev, "outcome": "OTHER_ABSENT"})
    statement = change(seller, get_trade(seller, trade), "attendance", attested_body)
    assert event_types(seller, trade).count("MeetingAttendanceAttested.v1") == 1
    assert event_types(buyer, trade).count("MeetingAttendanceAttested.v1") == 1
    handoff = change(seller, statement, "handoff")
    assert handoff["state"] == "HANDOFF_REPORTED"
    expect_status(409, change, buyer, handoff, "cancel")
    expect_status(403, change, seller, handoff, "complete")
    room = f"/rooms/{handoff['roomId']}"
    seller_before = seller.call("GET", room)["updatedAt"]
    buyer_before = buyer.call("GET", room)["updatedAt"]
    assert db(config, f"""
        WITH moved AS (
            UPDATE trade t SET handoff_reported_at=clock_timestamp()-interval '73 hours'
            FROM listing l WHERE t.listing_id=l.id AND l.demo AND t.id='{UUID(trade['id'])}'
            RETURNING t.id
        ) SELECT to_jsonb(count(*)) FROM moved;
    """) == 1
    wait_for(lambda: any(f["tradeId"] == trade["id"] and f["kind"] == "UNACKNOWLEDGED_HANDOFF"
                        for f in staff.call("GET", "/ops/trade-followups")), "handoff follow-up")
    assert event_types(buyer, trade).count("TradeReceiptReminder.v1") == 1
    assert "TradeReceiptReminder.v1" not in event_types(seller, trade)
    assert "TradeCaseReviewDue.v1" not in event_types(buyer, trade)
    assert seller.call("GET", room)["updatedAt"] == seller_before
    assert instant(buyer.call("GET", room)["updatedAt"]) > instant(buyer_before)
    assert get_trade(buyer, trade)["state"] == "HANDOFF_REPORTED"
    finished = change(buyer, get_trade(buyer, trade), "complete")
    assert finished["state"] == "COMPLETED" and finished["reviewEligible"] and finished["receiptConfirmedAt"]
    state = witness(config, listing["id"])
    assert state["consumed"] and state["sold"] and not state["reserved"]
    expect_status(409, reserve, outsider, listing)
    evidence = db(config, f"""
        SELECT jsonb_build_object(
            'attendance',(SELECT count(*) FROM trade_attendance WHERE trade_id=t.id AND outcome='PRESENT'),
            'reminders',(SELECT count(*) FROM trade_event WHERE trade_id=t.id AND event_key='receipt-reminder'),
            'complete',(SELECT payload FROM trade_event WHERE trade_id=t.id AND event_type='TradeCompleted.v1'))
        FROM trade t WHERE t.id='{UUID(trade['id'])}';
    """)
    assert evidence["attendance"] == 2 and evidence["reminders"] == 1
    assert evidence["complete"]["reviewEligible"] and evidence["complete"]["decisionBasis"] == "MUTUAL_RECEIPT"
    print("Cap, appointment counter/confirm, private attendance, handoff timers, completion and permanent consumption verified.")


def held_case(config, seller, buyer, outsider, staff, token):
    listing = publish(seller, staff, f"Evidence hold {token}")
    trade = reserve(buyer, listing)
    held = change(buyer, trade, "open-dispute", {"issue": "ITEM_CONDITION"})
    case = held["disputes"][0]
    assert held["state"] == "RESERVED" and held["disputeHold"] and not case["historical"]
    assert instant(case["reviewDueAt"]) > instant(case["openedAt"])
    bump_deadline(config, held, -1)
    assert get_trade(seller, held)["state"] == "RESERVED"
    expect_status(409, change, seller, held, "handoff")
    duplicate = change(seller, held, "open-dispute", {"issue": "ITEM_CONDITION"})
    assert duplicate["disputes"] == held["disputes"]
    path = f"/ops/trade-disputes/{case['id']}"
    expect_status(404, staff.call, "GET", path)
    expect_status(404, outsider.call, "GET", "/ops/trade-disputes")
    expect_status(404, outsider.call, "GET", "/ops/trade-disputes/escalations")
    staff_id = staff.call("GET", "/session")["viewer"]["id"]
    assert db(config, f"""
        SELECT jsonb_build_array(c.accountable_queue,c.duty_owner_id,c.assigned_to,
            (SELECT count(*) FROM trade_dispute_routing r WHERE r.dispute_id=c.id AND r.action='DUTY_ROUTED'))
        FROM trade_dispute c WHERE c.id='{UUID(case['id'])}';
    """) == ["trade-dispute-duty", staff_id, None, 1]
    make_review_due(config, case["id"])
    wait_for(lambda: any(row["id"] == case["id"] for row in staff.call("GET", "/ops/trade-disputes/escalations")),
             "lead escalation")
    assert db(config, f"""
        SELECT jsonb_build_array(e.lead_queue,e.lead_id,
            (SELECT count(*) FROM trade_dispute_routing r WHERE r.dispute_id=e.dispute_id AND r.action='ESCALATED'))
        FROM trade_dispute_escalation e WHERE e.dispute_id='{UUID(case['id'])}';
    """) == ["trade-dispute-lead", staff_id, 1]
    expect_status(404, staff.call, "GET", path)
    scoped = next(row for row in staff.call("GET", "/ops/trade-disputes") if row["id"] == case["id"])
    assert not scoped["assignedToMe"] and not scoped["reason"] and not scoped["evidenceNote"]
    assigned = staff.call("POST", path + "/assign", {}, revision=scoped["version"])
    assert assigned["assignedToMe"] and assigned["version"] > scoped["version"]
    decision = {"outcome": "COMPLETE", "basis": "VERIFIED_HANDOFF",
                "reason": "Synthetic reviewer recorded corroborating handoff evidence.",
                "evidenceNote": "Verified both fixture statements and isolated case record."}
    key = str(uuid4())
    resolved = staff.call("POST", path + "/resolve", decision, revision=assigned["version"], key=key)
    assert staff.call("POST", path + "/resolve", decision, revision=assigned["version"], key=key) == resolved
    expect_status(409, staff.call, "POST", path + "/resolve", {**decision, "reason": "A new reason from test."},
                  revision=assigned["version"], key=key)
    assert resolved["state"] == "RESOLVED"
    assert staff.call("GET", path)["evidenceNote"] == decision["evidenceNote"]
    expect_status(404, buyer.call, "GET", path)
    completed = get_trade(buyer, held)
    assert completed["state"] == "COMPLETED" and not completed["reviewEligible"] and not completed["disputeHold"]
    assert not completed["receiptConfirmedAt"] and witness(config, listing["id"])["consumed"]
    assert event_types(seller, held).count("TradeDisputeOpened.v1") == 1
    assert event_types(seller, held).count("TradeDisputeResolved.v1") == 1
    print("A timely hold survived its deadline and required an assigned, audited decision without native review credit.")


def restricted_claim(config, seller, buyer, staff, token):
    listing = publish(seller, staff, f"Post-reservation moderation {token}")
    trade = reserve(buyer, listing)
    review = f"/review/listings/{listing['id']}"
    revision = staff.call("GET", review)["revision"]
    staff.call("POST", review + "/takedown", {"reason": "Synthetic scope and restriction test."}, revision=revision)
    wait_for(lambda: "TradeQuarantined.v1" in event_types(buyer, trade), "trade quarantine")
    held = get_trade(buyer, trade)
    assert held["restrictionHold"] and held["disputeHold"] and len(held["disputes"]) == 1
    expect_status(409, change, buyer, held, "cancel")
    case = next(item for item in staff.call("GET", "/ops/trade-disputes") if item["id"] == held["disputes"][0]["id"])
    path = f"/ops/trade-disputes/{case['id']}"
    assigned = staff.call("POST", path + "/assign", {}, revision=case["version"])
    decision = {"outcome": "RECORD_ONLY", "basis": "DOCUMENTED_REVIEW",
                "reason": "Synthetic fixture is quarantined while the claim is reviewed.",
                "evidenceNote": "The synthetic listing was taken down before handoff."}
    expect_status(409, staff.call, "POST", path + "/resolve", decision, revision=assigned["version"])
    assert staff.call("GET", path)["state"] == "OPEN"
    assert len(witness(config, listing["id"])["retained"]) == 1
    resolved = staff.call("POST", path + "/resolve", {**decision, "outcome": "CANCEL", "basis": "VERIFIED_NON_HANDOFF"},
                          revision=assigned["version"])
    assert resolved["state"] == "RESOLVED" and get_trade(buyer, trade)["state"] == "CANCELLED"
    assert not witness(config, listing["id"])["retained"]
    expect_status(404, buyer.call, "GET", f"/listings/{listing['id']}")
    print("A quarantined claim rejected record-only closure, then an evidenced release kept the listing removed.")


def import_legacy(config, listing, buyer_id, seller_id, state, age_hours, community_id=None, restricted=False):
    assert state in ("LEGACY_PENDING_CONFIRM", "RESERVED", "HANDOFF_REPORTED") and isinstance(age_hours, int)
    listing = UUID(listing["id"])
    scope = "'public'" if community_id is None else f"'campus','communityId','{UUID(community_id)}'"
    assert isinstance(restricted, bool)
    return db(config, f"""
        WITH item AS (
            SELECT l.* FROM listing l WHERE l.id='{listing}' AND l.demo AND l.owner_id='{UUID(seller_id)}'
        ), room AS (
            INSERT INTO deal_room(listing_id,buyer_id,seller_id)
            SELECT id,'{UUID(buyer_id)}',owner_id FROM item RETURNING *
        ), imported AS (
            INSERT INTO trade(room_id,listing_id,buyer_id,seller_id,state,origin,hold_policy,import_anchor,import_reference,
                reserved_at,deadline,snapshot,restriction_hold)
            SELECT r.id,r.listing_id,r.buyer_id,r.seller_id,'{state}','LEGACY','legacy-import-v1',
                statement_timestamp()-{age_hours}*interval '1 hour','t07-fixture:{listing}',
                statement_timestamp()-{age_hours}*interval '1 hour',
                statement_timestamp()+(48-{age_hours})*interval '1 hour',
                jsonb_build_object('title',i.title,'scope',{scope},'amountMinor',2350,'currency','AUD'),{str(restricted).lower()}
            FROM room r JOIN item i ON i.id=r.listing_id RETURNING id,listing_id
        ), marked AS (
            UPDATE listing SET reserved=true,revision=revision+1 WHERE id IN (SELECT listing_id FROM imported) RETURNING id
        )
        SELECT jsonb_build_object('id',imported.id,'listingId',marked.id) FROM imported JOIN marked ON marked.id=imported.listing_id;
    """)


def legacy_holds(config, seller, seller_id, buyer, buyer_id, staff, token):
    listing = publish(seller, staff, f"Imported confirmation {token}")
    imported = import_legacy(config, listing, buyer_id, seller_id, "LEGACY_PENDING_CONFIRM", 1)
    pending = get_trade(seller, imported)
    assert pending["origin"] == "LEGACY" and pending["offerId"] is None
    assert instant(pending["deadline"]) - instant(pending["reservedAt"]) == timedelta(hours=48)
    assert instant(pending["hardDeadline"]) - instant(pending["reservedAt"]) == timedelta(days=7)
    expect_status(403, change, buyer, pending, "confirm-legacy")
    confirmed = change(seller, pending, "confirm-legacy")
    assert confirmed["state"] == "RESERVED" and confirmed["deadline"] == pending["deadline"]
    assert change(buyer, confirmed, "cancel")["state"] == "CANCELLED"

    listing = publish(seller, staff, f"Imported expiry {token}")
    imported = import_legacy(config, listing, buyer_id, seller_id, "LEGACY_PENDING_CONFIRM", 49)
    wait_for(lambda: "TradeExpired.v1" in event_types(buyer, imported), "legacy hold expiry")
    assert get_trade(buyer, imported)["state"] == "EXPIRED" and not witness(config, listing["id"])["reserved"]

    listing = publish(seller, staff, f"Imported receipt {token}")
    imported = import_legacy(config, listing, buyer_id, seller_id, "HANDOFF_REPORTED", 360)
    reported = get_trade(buyer, imported)
    assert reported["state"] == "HANDOFF_REPORTED" and not reported["handoffReportedAt"]
    expect_status(409, change, seller, reported, "cancel")
    wait_for(lambda: any(row["tradeId"] == imported["id"] and row["kind"] == "LEGACY_REVIEW"
                        for row in staff.call("GET", "/ops/trade-followups")), "legacy handoff referral")
    assert "TradeReceiptReminder.v1" not in event_types(buyer, imported)
    assert "TradeCaseReviewDue.v1" not in event_types(buyer, imported)
    completed = change(buyer, get_trade(buyer, imported), "complete")
    assert completed["state"] == "COMPLETED" and not completed["reviewEligible"]
    state = witness(config, listing["id"])
    assert state["consumed"] and state["offers"] == {} and state["reservedEvents"] == 0
    print("Legacy fixtures preserved T+48h and T+7d, expired one pending hold and referred an unacknowledged 14-day handoff.")


def unstaffed_hold(config, seller, seller_id, buyer, buyer_id, staff, token):
    campus = uuid4()
    assert db(config, f"""
        INSERT INTO community(id,name,kind,demo) VALUES ('{campus}','Synthetic unstaffed trade campus','campus',true);
        SELECT to_jsonb(true);
    """)
    listing = publish(seller, staff, f"Imported restricted hold {token}")
    imported = import_legacy(config, listing, buyer_id, seller_id, "LEGACY_PENDING_CONFIRM", 49,
                             community_id=str(campus), restricted=True)

    def current_case():
        cases = get_trade(buyer, imported)["disputes"]
        return cases[0] if cases else None

    case = wait_for(current_case, "operations case for an imported restriction hold")
    assert get_trade(buyer, imported)["state"] == "LEGACY_PENDING_CONFIRM"
    make_review_due(config, case["id"])

    def routed():
        return db(config, f"""
            SELECT coalesce((SELECT jsonb_build_array(c.accountable_queue,c.duty_owner_id,e.lead_queue,e.lead_id,c.assigned_to)
                FROM trade_dispute c JOIN trade_dispute_escalation e ON e.dispute_id=c.id
                WHERE c.id='{UUID(case['id'])}'), 'null'::jsonb);
        """)

    assert wait_for(routed, "named lead queue without a staffed grant") == [
        "trade-dispute-duty", None, "trade-dispute-lead", None, None,
    ]
    assert case["id"] not in {row["id"] for row in staff.call("GET", "/ops/trade-disputes/escalations")}
    expect_status(404, staff.call, "GET", f"/ops/trade-disputes/{case['id']}")
    assert len(witness(config, listing["id"])["retained"]) == 1
    print("An unstaffed campus retained its imported claim and routed the case to the scoped duty and lead queues.")


def revoked_private_read(config, seller, staff, token):
    buyer, buyer_id = register("Logout witness", token)
    listing = publish(seller, staff, f"Private read guard {token}")
    trade = reserve(buyer, listing)
    assert get_trade(buyer, trade)["id"] == trade["id"]
    race_fixtures.ordered(config, "account", buyer_id,
                          lambda: buyer.call("POST", "/session/logout", {}),
                          lambda: expect_status(401, get_trade, buyer, trade))
    assert get_trade(seller, trade)["state"] == "RESERVED"
    print("Account-locked logout revoked an already queued private read while preserving the other party's view.")


def old_receipts(config, seller, seller_id, buyer, buyer_id, staff, token):
    listing = publish(seller, staff, f"T04 receipt compatibility {token}")
    propose_key, accept_key = str(uuid4()), str(uuid4())
    offer = propose(buyer, listing, 3670, propose_key)

    def remove_later_fields(account_id, command, key, fingerprint):
        assert command in ("propose", "accept")
        assert db(config, f"""
            WITH changed AS (
                UPDATE trade_command_receipt r SET fingerprint='{fingerprint}',
                    response=(r.response::jsonb-ARRAY['roomId','predecessorId','offerNumber','proposerSide','addresseeSide',
                        'allowedActions','listingRevision','tradeState','requestId','terms'])::text
                FROM deal_offer o JOIN listing l ON l.id=o.listing_id
                WHERE r.actor_id='{UUID(account_id)}' AND r.command='{command}' AND r.key='{UUID(key)}'
                    AND r.offer_id=o.id AND l.id='{UUID(listing['id'])}' AND l.demo RETURNING r.request_id
            ) SELECT to_jsonb(request_id) FROM changed;
        """)

    remove_later_fields(buyer_id, "propose", propose_key, f"{UUID(listing['id'])}/{int(listing['revision'])}/3670")
    assert propose(buyer, listing, 3670, propose_key) == offer
    accepted = accept(seller, offer, accept_key)
    remove_later_fields(seller_id, "accept", accept_key, f"{UUID(offer['id'])}/{int(offer['revision'])}")
    assert accept(seller, offer, accept_key) == accepted
    assert witness(config, listing["id"])["reservedEvents"] == 1

    listing = publish(seller, staff, f"Expired response receipt {token}")
    key = str(uuid4())
    offered = propose(buyer, listing, 3690, key)
    assert negotiate(buyer, offered, "withdraw")["state"] == "WITHDRAWN"
    assert db(config, f"""
        WITH moved AS (
            UPDATE trade_command_receipt r SET created_at=clock_timestamp()-interval '31 days'
            FROM deal_offer o JOIN listing l ON l.id=o.listing_id
            WHERE r.actor_id='{UUID(buyer_id)}' AND r.command='propose' AND r.key='{UUID(key)}'
                AND r.offer_id=o.id AND l.id='{UUID(listing['id'])}' AND l.demo RETURNING r.offer_id
        ) SELECT to_jsonb(count(*)) FROM moved;
    """) == 1
    replayed = propose(buyer, listing, 3690, key)
    assert replayed["id"] == offered["id"] and replayed["requestId"] == offered["requestId"]
    assert replayed["state"] == "WITHDRAWN"
    expect_status(409, propose, buyer, listing, 3691, key)
    assert witness(config, listing["id"])["offers"] == {offered["id"]: "WITHDRAWN"}
    print("Literal T04 receipts replayed with their stable request IDs; pruned receipts could not submit an offer twice.")


def main():
    config = settings(SCOPE, demo=True)
    assert db(config, "SELECT to_jsonb(current_database()='ctnext_test' AND demo) FROM instance_realm;")
    token = uuid4().hex[:12]
    staff = Client(SCOPE)
    assert staff.demo("moderator")["viewer"]["staff"]
    seller, seller_id = register("Lifecycle Seller", token)
    buyer, buyer_id = register("Lifecycle Buyer", token)
    outsider, _ = register("Lifecycle Competitor", token)
    offer_transitions(config, seller, buyer, outsider, staff, token)
    competing_claims(config, seller, buyer, outsider, staff, token)
    deadline_races(config, seller, seller_id, buyer, buyer_id, staff, token)
    completed_trade(config, seller, buyer, outsider, staff, token)
    held_case(config, seller, buyer, outsider, staff, token)
    restricted_claim(config, seller, buyer, staff, token)
    legacy_holds(config, seller, seller_id, buyer, buyer_id, staff, token)
    unstaffed_hold(config, seller, seller_id, buyer, buyer_id, staff, token)
    revoked_private_read(config, seller, staff, token)
    old_receipts(config, seller, seller_id, buyer, buyer_id, staff, token)


if __name__ == "__main__":
    main()
