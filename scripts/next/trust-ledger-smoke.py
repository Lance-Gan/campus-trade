"""Exercise the real PostgreSQL consumer and public HTTP projection using synthetic historical envelopes."""
from datetime import datetime, timedelta, timezone
from json import dumps
import sys
from uuid import uuid4

from fixture_client import Client
from stack import settings
from trade_fixture import db, expect_status, register


def uid():
    return str(uuid4())


def literal(value):
    return "'" + str(value).replace("'", "''") + "'"


def fact(subject, partner, role="SELLER", dimension="FULFILLMENT", operation="COMPLETE", value=True):
    return dict(subject=subject, partner=partner, role=role, dimension=dimension, operation=operation, value=value)


def envelope(trade, facts, when, *, source="trade", revision=1, stream=None, previous=None, case=None):
    return dict(source=source, event=uid(), trade=trade, stream=stream or trade, revision=revision,
                previous=previous, facts=facts, effectiveAt=when.isoformat(), actor=uid(), cause=uid(),
                caseId=case, evidenceId=uid() if case else None, reason="SYNTHETIC_LEDGER_CHECK", rule="v1")


def deliver(body):
    return "trust_deliver(" + literal(dumps(body)) + "::jsonb)"


def history_fixture(config, subject, count, partners, timestamp):
    rows = []
    for index in range(count):
        partner = partners[index % len(partners)]
        when = timestamp - timedelta(minutes=index)
        rows.append(envelope(uid(), [fact(subject, partner), fact(partner, subject, "BUYER")], when))
    db(config, "SELECT to_json(array_agg(result)) FROM (VALUES " +
       ",".join("(" + deliver(row) + ")" for row in rows) + ") input(result)")
    return rows


def summary(client, subject, role="SELLER"):
    return client.call("GET", "/members/" + subject + "/trust?role=" + role)


def run(browser=False):
    config = settings("test", True)
    guest = Client("test")
    owner, subject = register("history", uid())
    cutoff = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    yesterday = cutoff - timedelta(days=1)
    own = "/me/trust/history"
    before = summary(guest, subject)
    assert before["score"] is None and before["eligibleTrades"] == before["verifiedReviews"] == 0
    partners = [uid() for _ in range(10)]
    rows = history_fixture(config, subject, 5, partners, yesterday)
    public = summary(guest, subject)
    assert (public["score"], public["eligibleTrades"], public["counterparties"], public["strength"]) == (78, 5, 5, "LIMITED"), public
    assert summary(guest, subject, "BUYER")["verifiedTrades"] == 0
    if browser:
        print(dumps({"subject": subject, "score": public["score"]}))
        return
    def submit(body, result="APPLIED"):
        assert db(config, "SELECT to_json(" + deliver(body) + ")") == result
    def current():
        return summary(guest, subject)
    for row in rows[:4]:
        submit(envelope(row["trade"], [fact(subject, row["facts"][0]["partner"], dimension="AS_DESCRIBED",
                         operation="REVIEW_RELEASED")], yesterday, source="casework", stream=uid()))
    target = rows[-1]
    partner = target["facts"][0]["partner"]
    case = uid()
    def ruling(revision, previous, dimension, action):
        return envelope(target["trade"], [fact(subject, partner, dimension=dimension, operation=action,
                        value=None if action=="CASE_REVERSED" else False)], yesterday,
                        source="casework", revision=revision, stream=case, previous=previous, case=case)
    decision = ruling(1, None, "AS_DESCRIBED", "CASE_DECIDED")
    corrected = ruling(2, decision["event"], "FULFILLMENT", "CASE_DECIDED")
    reversal = ruling(3, corrected["event"], "FULFILLMENT", "CASE_REVERSED")
    submit(reversal, "PENDING")
    submit(decision)
    assert current()["score"] == 73, current()
    history = owner.call("GET", own)
    assert all(row["reason"] == "SYNTHETIC_LEDGER_CHECK" for row in history["items"])
    submit(corrected)
    assert current()["score"] == 73
    assert current()["verifiedReviews"] == 4
    assert len(owner.call("GET",own)["items"]) == len(history["items"])+2
    submit(decision)
    submit({**decision, "actor": uid()}, "QUARANTINED")
    for mutation in ({"subject":uid()},{"dimension":"MEETUP"}):
        submit({**decision,"facts":[{**decision["facts"][0],**mutation}]},"QUARANTINED")
    submit({**corrected, "event": uid()}, "QUARANTINED")
    # Transport order alone never authorizes an unrelated reversal.
    other_case = uid()
    unrelated = {**decision, "stream":other_case, "caseId":other_case,"event":uid()}
    submit(unrelated)
    invalid = {**ruling(4,reversal["event"],"AS_DESCRIBED","CASE_REVERSED"),"target":unrelated["event"]}
    submit(invalid,"QUARANTINED")
    unknown_case = uid()
    start = {**decision,"stream":unknown_case,"caseId":unknown_case,"event":uid()}
    submit(start)
    missing_target = {**ruling(2,start["event"],"AS_DESCRIBED","CASE_REVERSED"),
                      "stream":unknown_case,"caseId":unknown_case,"target":uid()}
    submit(missing_target,"PENDING")
    assert not db(config,f"""SELECT to_json(EXISTS(SELECT FROM trust_applied
        WHERE event_id IN ('{invalid["event"]}','{missing_target["event"]}')))""")
    # Two authoritative trade event types can share the same T07 aggregate revision.
    sibling = {**rows[1],"event":uid(),"facts":[],"reason":"SYNTHETIC_SIBLING"}
    submit(sibling)
    assert db(config,f"""SELECT to_json(count(*)) FROM trust_source s JOIN trust_applied a USING(source,event_id)
        WHERE s.stream_id='{rows[1]["stream"]}' AND s.revision=1""")==2
    assert current()["score"] == 73
    assert db(config, f"SELECT to_json(count(*)) FROM trust_delivery_conflict WHERE event_id={literal(decision['event'])}") == 3
    assert guest.call("GET","/members/"+subject+"/trust/reviews?role=SELLER") == []
    # A single participant's response cannot be inferred in the other participant's history.
    meeting_trade = rows[0]["trade"]
    witness = rows[0]["facts"][0]["partner"]
    observation = fact(subject,witness,"SELLER","MEETUP","ATTEST",True)
    observation["meetingRevision"] = 1
    individual = envelope(meeting_trade,[observation],yesterday,revision=2)
    submit(individual)
    timeline = owner.call("GET",own)
    assert individual["event"] not in dumps(timeline)
    assert owner.call("GET",own+"?before="+individual["event"])["items"] == []
    counter = fact(witness,subject,"BUYER","MEETUP","ATTEST",False)
    counter["meetingRevision"] = 1
    submit(envelope(meeting_trade,[counter],yesterday,revision=3))
    assert not any(d["dimension"]=="MEETUP" for d in current()["dimensions"])
    expect_status(401, guest.call, "GET", own)
    assert all(key not in dumps(current()) for key in (subject, partner, case, "evidenceId", "actor"))
    # Compare a shadow rule and roll back using current corrected evidence, in one isolated transaction.
    recovered = db(config,f"""BEGIN;
        DELETE FROM trust_observation WHERE event_id='{rows[1]["event"]}' AND subject_id='{subject}';
        DO $$ BEGIN PERFORM trust_replay('v1',false); END $$;
        SELECT to_json(count(*)) FROM trust_observation
        WHERE event_id='{rows[1]["event"]}' AND subject_id='{subject}'; ROLLBACK;""")
    assert recovered==1
    version = "fixture-" + uid()
    sql = f"""BEGIN;
    INSERT INTO trust_rule VALUES({literal(version)},1,1,40,35,25,60,40,'Synthetic rollback exercise');
    DO $$ BEGIN PERFORM trust_replay({literal(version)},false);
      IF (SELECT version FROM trust_active_rule)<>'v1' THEN RAISE EXCEPTION 'shadow leaked'; END IF;
      PERFORM trust_replay({literal(version)},true);
      IF (trust_summary('{subject}','SELLER')->>'score')::int=73 THEN RAISE EXCEPTION 'rule failed to change'; END IF;
      PERFORM trust_replay('v1',true); END $$;
    SELECT trust_summary('{subject}','SELLER'); ROLLBACK;"""
    assert db(config, sql)["score"] == 73
    subject20 = uid()
    history_fixture(config, subject20, 20, partners, yesterday)
    sql_summary = lambda who, day: db(config, f"""SELECT trust_score('{who}','SELLER','{day.date()}','v1',
        (SELECT watermark FROM trust_clock WHERE singleton))""")
    mature = sql_summary(subject20,cutoff)
    assert (mature["score"],mature["eligibleTrades"],mature["counterparties"],mature["strength"]) == (92,20,10,"MORE_HISTORY")
    history_fixture(config, subject20, 3, partners[:1], yesterday)
    capped=sql_summary(subject20,cutoff)
    assert (capped["eligibleTrades"],capped["verifiedTrades"],capped["score"]) == (20,23,92)
    boundary=uid()
    for delta in (timedelta(days=-365),timedelta(days=-365,microseconds=-1),timedelta(0),timedelta(microseconds=-1)):
        submit(envelope(uid(),[fact(boundary,uid())],cutoff+delta))
    assert sql_summary(boundary,cutoff)["eligibleTrades"]==2
    assert sql_summary(boundary,cutoff+timedelta(days=1))["eligibleTrades"]==2
    # A long handoff can finish inside the window while one of its two attestations has aged out.
    old_peer=uid()
    straddled=uid()
    entry=uid()
    earlier=fact(straddled,old_peer,"SELLER","MEETUP","ATTEST",True)
    later=fact(old_peer,straddled,"BUYER","MEETUP","ATTEST",True)
    earlier["meetingRevision"]=later["meetingRevision"]=1
    submit(envelope(entry,[earlier],cutoff-timedelta(days=366)))
    submit(envelope(entry,[later],cutoff-timedelta(days=364),revision=2))
    submit(envelope(entry,[fact(straddled,old_peer),fact(old_peer,straddled,"BUYER")],yesterday,revision=3))
    assert [d["dimension"] for d in sql_summary(straddled,cutoff)["dimensions"]]==["FULFILLMENT"]
    buyer_dims=db(config,f"SELECT trust_score('{old_peer}','BUYER','{cutoff.date()}','v1',(SELECT watermark FROM trust_clock))")["dimensions"]
    assert [d["dimension"] for d in buyer_dims]==["FULFILLMENT"]
    empty=uid()
    cancel=envelope(uid(),[],yesterday)
    submit(cancel)
    assert not sql_summary(empty,cutoff)["dimensions"]
    meeting=uid()
    buyer=uid()
    no_show=ruling(1,None,"MEETUP","CASE_DECIDED")
    no_show.update(trade=meeting,stream=uid())
    no_show["caseId"]=no_show["stream"]
    no_show["facts"]=[fact(buyer,subject,"BUYER","MEETUP","CASE_DECIDED",False)]
    submit(no_show)
    meter=summary(guest,subject)
    assert meter["score"]==73
    dim=db(config,f"SELECT trust_score('{buyer}','BUYER','{cutoff.date()}','v1',(SELECT watermark FROM trust_clock))")["dimensions"]
    assert [(d["dimension"],d["positives"],d["observations"]) for d in dim]==[("MEETUP",0,1)]
    assert db(config, """SELECT to_json(NOT has_function_privilege(current_database()||'_app','trust_deliver(jsonb)','EXECUTE')
      AND NOT has_function_privilege(current_database()||'_app','trust_replay(text,boolean)','EXECUTE')
      AND NOT has_table_privilege(current_database()||'_app','trust_source','UPDATE'))""")
    print("PASS PostgreSQL and HTTP: cold gate, 78/73/92, roles, partner cap, UTC boundaries, no-show, private history, pending reversal, duplicate and branch quarantine, shadow activation, corrected rollback.")


if __name__ == "__main__":
    run("--browser-fixture" in sys.argv)
