"""Rehearse recovery of the synthetic Next test database and its attached private media."""

import argparse
from contextlib import ExitStack, contextmanager
from datetime import datetime
from hashlib import sha256
from importlib import import_module
import json
import os
import re
import secrets
import selectors
import subprocess
from time import monotonic, sleep
from urllib.parse import quote
from uuid import UUID, uuid4

from fixture_client import Client
from stack import compose, settings
from trade_fixture import publish, register


SCOPE = "test"
DB = "ctnext_test"
BUCKET = "ctnext-test-media"
ORIGIN = "http://127.0.0.1:25173"
SELLER = "00000000-0000-4000-8000-000000000002"
BUYER = "00000000-0000-4000-8000-000000000001"
OUTSIDER = "00000000-0000-4000-8000-000000000004"
PUBLIC_TITLE = "Amber mushroom table lamp"
PRIVATE_TITLE = "Campus studio reading pair"
TABLE_KEYS = {
    "account": "id", "community": "id", "membership": "account_id, community_id",
    "pickup_zone": "id", "listing": "id", "listing_photo": "listing_id, media_id",
    "listing_media": "id", "deal_offer": "id", "trade": "id", "trade_event": "id",
    "trade_command_receipt": "actor_id, command, key", "offer_submission": "buyer_id, key_digest",
    "deal_room": "id", "deal_offer_event": "id", "consumed_listing": "listing_id",
    "trade_meeting": "trade_id, revision", "trade_attendance": "trade_id, meeting_revision, attestor_id",
    "trade_dispute": "id", "trade_dispute_decision": "dispute_id", "trade_followup": "trade_id, kind",
    "trade_dispute_escalation": "dispute_id", "trade_dispute_routing": "id",
    "trade_history_hidden": "trade_id, viewer_id", "room_member_state": "room_id, account_id",
    "room_media": "id", "room_message": "id", "communication_command": "actor_id, family, key",
    "inbox_item": "id", "recipient_stream": "account_id", "recipient_change": "account_id, sequence",
    "communication_outbox": "account_id, sequence", "communication_outbox_audit": "id",
    "communication_cursor_key": "singleton",
    "want_request": "id", "want_listing_proposal": "request_id, request_revision, listing_id, listing_revision",
    "want_match_alert": "request_id, listing_id, listing_revision",
    "catalog_inventory_item": "id", "listing_inventory": "listing_id, item_id",
    "trade_meeting_reminder": "trade_id, meeting_revision, recipient_id, kind",
    "trust_review": "id", "trust_review_version": "review_id, revision", "trust_case": "id",
    "trust_case_evidence": "id", "trust_evidence_content": "evidence_id", "trust_case_custody": "id",
    "trust_case_ruling": "id", "trust_case_appeal": "id", "trust_review_redaction": "ruling_id",
    "trust_casework_event": "id", "trust_case_command": "actor_id, family, key",
    "trust_risk_signal": "trade_id, kind", "trust_signal_triage": "id",
    "trust_source": "source, event_id", "trust_applied": "source, event_id", "trust_clock": "singleton",
    "trust_observation": "source, event_id, subject_id, role, dimension, operation",
    "trust_delivery_conflict": "source, event_id, received_hash", "trust_rule": "version", "trust_active_rule": "singleton",
    "trust_projection": "subject_id, role, cutoff_day, rule_version, watermark", "trust_dirty": "subject_id",
    "trust_aging": "singleton", "category": "id", "catalog_publication": "listing_id, material_revision",
    "identity_staff_audit": "id", "operations_export": "id", "ops_notice": "id",
    "ops_notice_revision": "notice_id, version", "ops_case_session_end": "finding_id",
    "ops_control_receipt": "actor_id, command_key", "reporting_trade_fact": "trade_id",
    "reporting_reuse_fact": "trade_id", "reporting_publication_fact": "listing_id, material_revision",
}
TABLE_ROWS = "\nUNION ALL\n".join(
    f"""SELECT '{table}' AS name, count(*) AS count,
        encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(source) ORDER BY {keys})::text, '[]'), 'UTF8')), 'hex') AS digest
        FROM {table} source"""
    for table, keys in TABLE_KEYS.items()
)


def buyer_timeline(trade_id=None):
    selected = f"AND t.id='{UUID(trade_id)}'" if trade_id else ""
    return f"""
        SELECT to_jsonb(record) FROM (
            SELECT t.id, jsonb_agg(jsonb_build_object(
                'eventId', e.id, 'type', e.event_type, 'version', e.aggregate_version, 'occurredAt', e.occurred_at
            ) ORDER BY e.aggregate_version, e.occurred_at, e.id) AS events
            FROM trade t JOIN trade_event e ON e.trade_id = t.id
            WHERE t.buyer_id='{BUYER}' {selected}
              AND trade_event_visible_to_participant(e.event_type,e.actor_id,'{BUYER}',t.buyer_id)
            GROUP BY t.id ORDER BY t.reserved_at DESC, t.id LIMIT 1
        ) record
    """


MANIFEST = f"""
SELECT jsonb_build_object(
    'demo', (SELECT demo FROM instance_realm WHERE singleton),
    'tables', (SELECT jsonb_object_agg(name, jsonb_build_object('count', count, 'digest', digest))
        FROM ({TABLE_ROWS}) tables),
    'visibility', (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', l.id, 'title', l.title, 'guest', listing_visible(l.id, NULL),
        'buyer', listing_visible(l.id, '{BUYER}'), 'outsider', listing_visible(l.id, '{OUTSIDER}'),
        'guestPreview', listing_visible(l.id, NULL, true)
    ) ORDER BY l.id), '[]') FROM listing l WHERE l.demo AND (
        (l.title IN ('{PUBLIC_TITLE}', '{PRIVATE_TITLE}') AND l.owner_id = '{SELLER}')
        OR EXISTS (SELECT 1 FROM trade t WHERE t.listing_id = l.id)
    )),
    'buyerTimeline', ({{timeline}}),
    'buyerAttachment', (SELECT jsonb_build_object('id', m.id, 'roomId', r.id, 'messageId', msg.id)
        FROM room_media m JOIN room_message msg ON msg.attachment_id=m.id
        JOIN deal_room r ON r.id=m.room_id JOIN room_member_state member ON member.room_id=r.id AND member.account_id='{BUYER}'
        WHERE m.state='attached' AND communication_can_send(r) AND communication_room_media_current(m,r)
          AND communication_message_visible(msg,r,member.account_id,member.hidden_through_sequence)
        ORDER BY msg.created_at DESC, msg.id DESC LIMIT 1)
)
"""
MEDIA = """
WITH assets AS (
    SELECT m.id, m.listing_id, NULL::uuid AS room_id, m.original_cleared,
           m.display_key, m.thumbnail_key, m.display_bytes, m.thumbnail_bytes
    FROM listing_media m JOIN listing_photo p ON p.media_id = m.id AND p.listing_id = m.listing_id
    JOIN listing l ON l.id = m.listing_id AND l.demo WHERE m.state = 'ready'
    UNION ALL
    SELECT m.id, NULL, m.room_id, true,
           'rooms/' || m.room_id || '/' || m.id || '/display.jpg',
           'rooms/' || m.room_id || '/' || m.id || '/thumbnail.jpg', m.display_bytes, m.thumbnail_bytes
    FROM room_media m JOIN room_message msg ON msg.attachment_id=m.id AND msg.room_id=m.room_id
    JOIN deal_room r ON r.id=m.room_id JOIN listing l ON l.id=r.listing_id AND l.demo
    WHERE m.state='attached' AND msg.redacted_at IS NULL
)
SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'listingId', listing_id, 'roomId', room_id, 'originalCleared', original_cleared,
    'display', display_key, 'displayBytes', display_bytes, 'thumbnail', thumbnail_key, 'thumbnailBytes', thumbnail_bytes
) ORDER BY id), '[]') FROM assets
"""
OBJECT_COMMAND = r'''
set -eu
umask 077
config=$(mktemp)
trap 'rm -f "$config"' EXIT
if [ "$1" = signed ]; then
    printf 'user="%s:%s"\naws-sigv4="aws:amz:us-east-1:s3"\n' "$AWS_ACCESS_KEY_ID" "$AWS_SECRET_ACCESS_KEY" > "$config"
fi
method=$2
url=$3
shift 3
curl --silent --show-error --max-time 8 --config "$config" --request "$method" --write-out '\n%{http_code}' "$@" "$url"
'''


class DockerError(RuntimeError):
    pass


def docker_process(*args, variables=None, **options):
    environment = {key: os.environ[key] for key in ("PATH", "HOME", "TMPDIR") if key in os.environ}
    environment.update(variables or {})
    return subprocess.Popen(["docker", *args], env=environment, **options)


def docker(*args, data=None, variables=None, timeout=45):
    with docker_process(*args, variables=variables, stdin=subprocess.PIPE,
                        stdout=subprocess.PIPE, stderr=subprocess.PIPE) as process:
        try:
            output, error = process.communicate(data, timeout=timeout)
        except subprocess.TimeoutExpired:
            process.kill()
            process.communicate()
            raise
        if process.returncode:
            # Backup files, SQL initialization and HTTP headers may contain credentials.
            diagnostic = ""
            if args[0] in ("create", "start"):
                diagnostic = error.decode(errors="replace").strip()
                for secret in (variables or {}).values():
                    diagnostic = diagnostic.replace(secret, "[redacted]")
            raise DockerError(f"Docker {args[0]} exited with status {process.returncode}. {diagnostic}".strip())
        return output + error if args[0] == "logs" else output


def psql(container, sql, *, user="postgres"):
    return docker("exec", "-i", container, "psql", "-XAtq", "-v", "ON_ERROR_STOP=1",
                  "-U", user, "-d", DB, data=sql.encode())


def backup(container, manifest_sql, release_guard):
    with docker_process("exec", "-i", container, "psql", "-XAtq", "-v", "ON_ERROR_STOP=1",
                        "-U", "postgres", "-d", DB, stdin=subprocess.PIPE,
                        stdout=subprocess.PIPE, stderr=subprocess.PIPE) as transaction:
        try:
            transaction.stdin.write(b"BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\nSELECT pg_export_snapshot();\n")
            transaction.stdin.flush()
            with selectors.DefaultSelector() as fd:
                fd.register(transaction.stdout, selectors.EVENT_READ)
                if not fd.select(timeout=10):
                    raise RuntimeError("The source database did not export its snapshot")
                snapshot = transaction.stdout.readline().decode().strip()
            if not re.fullmatch(r"[0-9a-fA-F-]+", snapshot):
                raise RuntimeError("The source database did not return a snapshot identifier")
            release_guard()  # The open exporter now owns the point-in-time view independently of fixture locks.
            dump = docker("exec", container, "pg_dump", "-U", "postgres", "-d", DB,
                          "--format=custom", "--snapshot=" + snapshot, timeout=90)
            query = manifest_sql + ";\n" + MEDIA + ";\nCOMMIT;\n"
            output, _ = transaction.communicate(input=query.encode(), timeout=30)
            if transaction.returncode:
                raise RuntimeError("Could not reconcile the source snapshot")
        finally:
            if transaction.poll() is None:
                transaction.kill()
        manifest, media = map(json.loads, output.splitlines())
        return dump, manifest, media


def split_http(output):
    payload, status = output.rsplit(b"\n", 1)
    return int(status), payload


def object_request(container, key="", *, signed=True, payload=None):
    path = quote(key, safe="/")
    url = f"http://127.0.0.1:8333/{BUCKET}" + ("/" + path if path else "")
    method = "GET" if payload is None else "PUT"
    put_options = () if payload is None else ("--header", "Content-Type: image/jpeg", "--data-binary", "@-")
    return split_http(docker("exec", "-i", container, "sh", "-c", OBJECT_COMMAND, "sh",
                             "signed" if signed else "unsigned", method, url, *put_options, data=payload))


def capture_media(container, media):
    assert media and all(record["originalCleared"] for record in media), "Wait for quarantine cleanup before backup"
    objects = {}
    for record in media:
        for variant in ("display", "thumbnail"):
            key = record[variant]
            status, body = object_request(container, key)
            assert status == 200 and len(body) == record[variant + "Bytes"] and body.startswith(b"\xff\xd8")
            assert key not in objects
            objects[key] = (body, sha256(body).hexdigest())
    return objects


def test_source(config):
    source = {}
    for service in ("db", "objects", "api"):
        container = compose(SCOPE, config, "ps", "-q", service, capture_output=True, text=True).stdout.strip()
        assert re.fullmatch(r"[0-9a-f]{12,64}", container)
        labels = json.loads(docker("inspect", "--format", "{{json .Config.Labels}}", container))
        assert labels["com.docker.compose.project"] == "ctnext-test" and labels["com.docker.compose.service"] == service
        image = docker("inspect", "--format", "{{.Image}}", container).decode().strip()
        assert re.fullmatch(r"sha256:[0-9a-f]{64}", image)
        source[service] = (container, image)
    return source


def start(stack, network, name, image, *args, mounts=(), variables=None, memory="384m"):
    variables = variables or {}
    options = [option for key in variables for option in ("--env", key)]
    storage = [option for binding in mounts for option in ("--tmpfs", binding)]
    ident = docker("create", "--pull=never", "--name", network + "-" + name,
                   "--label", "org.campustrade.next=restore-smoke", "--network", network, "--network-alias", name,
                   "--memory", memory, *storage, *options, image, *args, variables=variables).decode().strip()
    assert re.fullmatch(r"[0-9a-f]{64}", ident)
    stack.callback(docker, "rm", "-f", ident)
    assert json.loads(docker("inspect", "--format", "{{json .HostConfig.PortBindings}}", ident)) in (None, {})
    docker("start", ident)
    return ident


def wait_ready(operation, service):
    deadline = monotonic() + 30
    while monotonic() < deadline:
        try:
            if operation():
                return
        except DockerError:
            pass
        sleep(0.4)
    raise RuntimeError(f"The disposable {service} did not become ready")


def request(probe, path, *, cookie=None, csrf=None, body=None):
    options = [f'url = "http://api:8080/api/v2{path}"', 'write-out = "\\n%{http_code}"']
    if cookie:
        options += [f'cookie = "{cookie}"', f'cookie-jar = "{cookie}"']
    if body is not None:
        options += ['header = "Content-Type: application/json"', f'header = "Origin: {ORIGIN}"',
                    f'header = "X-CSRF-Token: {csrf}"', "data = " + json.dumps(json.dumps(body))]
    return split_http(docker("exec", "-i", probe, "curl", "--silent", "--show-error", "--max-time", "8",
                             "--config", "-", data="\n".join(options).encode()))


@contextmanager
def catch_up_fixture(config):
    token = uuid4().hex[:12]
    seller, _ = register("Recovery seller", token)
    buyer, moderator = Client(SCOPE), Client(SCOPE)
    buyer.demo("buyer")
    moderator.demo("moderator")
    listing = publish(seller, moderator, "Recovery reservation " + token)
    trade = buyer.call("POST", f"/listings/{listing['id']}/reserve", {}, revision=listing["revision"])
    # Commit the restriction but hold the row needed by the worker until the read snapshot is exported.
    with import_module("trade-race-smoke").hold_guard(config, "listing", listing["id"]):
        seller.call("POST", "/session/disable", {})
        yield trade["id"]


def check_timeline(pg, probe, cookie, timeline, require_catch_up):
    route = f"/me/trades/{timeline['id']}/events"
    assert request(probe, route)[0] == 401, "A guest could access the restored participant timeline"
    query = buyer_timeline(timeline["id"])

    def ledger():
        return json.loads(psql(pg, query))["events"]

    if require_catch_up:
        types = ["TradeReserved.v1", "TradeQuarantined.v1", "TradeDisputeOpened.v1"]
        wait_ready(lambda: [event["type"] for event in ledger()] == types, "reservation catch-up")
    before = ledger()
    backed_up = timeline["events"]
    assert before[:len(backed_up)] == backed_up, "The restored worker altered the backed-up event history"

    # Compare all pages, including the tail. Workers may append between these two ledger reads.
    page_size = 2 if require_catch_up else 100
    received = []
    seen_ids = set()
    cursor = ""
    deadline = monotonic() + 60
    while True:
        assert monotonic() < deadline, "Restored participant timeline pagination did not finish within a minute"
        status, body = request(probe, f"{route}?limit={page_size}{cursor}", cookie=cookie)
        assert status == 200, f"Participant timeline returned HTTP {status}"
        page = json.loads(body)
        assert isinstance(page, list) and len(page) <= page_size
        for event in page:
            assert event["eventId"] not in seen_ids, "Participant timeline repeated an event while paging"
            seen_ids.add(event["eventId"])
        received.extend(page)
        if len(page) < page_size:
            break
        cursor = f"&after={UUID(page[-1]['eventId'])}"
    after = ledger()
    assert len(before) <= len(received) <= len(after), "Participant HTTP history count disagrees with the ledger"
    assert after[:len(before)] == before, "Restored history changed during the participant read"
    for actual, expected in zip(received, after):
        assert actual.keys() == expected.keys(), "Participant event fields disagree with the ledger projection"
        for field in ("eventId", "version", "type"):
            assert actual[field] == expected[field], f"Participant event {field} disagrees with the restored ledger"
        assert datetime.fromisoformat(actual["occurredAt"].replace("Z", "+00:00")) == datetime.fromisoformat(
            expected["occurredAt"]), "Participant event timestamp disagrees with the restored ledger"
    if require_catch_up:
        assert after == before and [event["type"] for event in after] == types, (
            "Expected exactly one reservation, quarantine and dispute through the final ledger read"
        )


def check_gateway(pg, probe, fixtures, media, objects, manifest, require_catch_up):
    cookie = "/tmp/restore-test-cookie"
    status, body = request(probe, "/session", cookie=cookie)
    assert status == 200
    status, body = request(probe, "/session/demo", cookie=cookie, csrf=json.loads(body)["csrfToken"], body={"role": "buyer"})
    assert status == 200 and json.loads(body)["viewer"]["id"] == BUYER
    for title, listing_id in fixtures.items():
        cookie_option = {} if title == PUBLIC_TITLE else {"cookie": cookie}
        status, body = request(probe, f"/listings/{listing_id}", **cookie_option)
        assert status == 200
        photo = json.loads(body)["photos"][0]
        row = next(record for record in media if record["listingId"] == listing_id and record["id"] == photo["id"])
        for url_key, variant in (("url", "display"), ("thumbnailUrl", "thumbnail")):
            url = photo[url_key]
            assert url.startswith("/api/v2/media/")
            status, body = request(probe, url.removeprefix("/api/v2"), **cookie_option)
            assert status == 200 and sha256(body).hexdigest() == objects[row[variant]][1]
            if title == PRIVATE_TITLE:
                assert request(probe, url.removeprefix("/api/v2"))[0] == 404
        if title == PRIVATE_TITLE:
            assert request(probe, f"/listings/{listing_id}")[0] == 404
    timeline = manifest["buyerTimeline"]
    if timeline:
        check_timeline(pg, probe, cookie, timeline, require_catch_up)
    attachment = manifest["buyerAttachment"]
    if attachment:
        staff_cookie = "/tmp/restore-staff-cookie"
        _, session = request(probe, "/session", cookie=staff_cookie)
        status, body = request(probe, "/session/demo", cookie=staff_cookie, csrf=json.loads(session)["csrfToken"],
                               body={"role": "moderator"})
        assert status == 200 and json.loads(body)["viewer"]["staff"]
        row = next(record for record in media if record["id"] == attachment["id"] and record["roomId"] == attachment["roomId"])
        path = f"/rooms/{row['roomId']}/media/{row['id']}"
        for variant, suffix in (("display", ""), ("thumbnail", "?thumbnail=true")):
            status, body = request(probe, path + suffix, cookie=cookie)
            assert status == 200 and sha256(body).hexdigest() == objects[row[variant]][1]
            assert request(probe, path + suffix, cookie=staff_cookie)[0] == 404
            assert request(probe, path + suffix)[0] in (401, 404)


def restore(source, dump, manifest, media, objects, fixtures, attempt, manifest_sql, require_catch_up):
    name = "ctnext-test-restore-" + uuid4().hex[:10]
    database_secret, api_secret, access, object_secret = (secrets.token_hex(20) for _ in range(4))
    with ExitStack() as cleanup:
        network = docker("network", "create", "--internal", "--label", "org.campustrade.next=restore-smoke", name).decode().strip()
        cleanup.callback(docker, "network", "rm", network)
        pg = start(cleanup, name, "db", source["db"][1], mounts=("/var/lib/postgresql:size=256m",), variables={
            "POSTGRES_PASSWORD": database_secret, "POSTGRES_DB": DB,
        })
        store = start(cleanup, name, "objects", source["objects"][1], "mini", "-dir=/data",
                      mounts=("/data:size=128m",), variables={
                          "AWS_ACCESS_KEY_ID": access, "AWS_SECRET_ACCESS_KEY": object_secret, "S3_BUCKET": BUCKET,
                      })
        wait_ready(lambda: docker("exec", pg, "pg_isready", "-h", "127.0.0.1", "-U", "postgres", "-d", DB),
                   "PostgreSQL")
        psql(pg, f"CREATE ROLE {DB}_owner NOLOGIN; CREATE ROLE {DB}_app LOGIN PASSWORD '{api_secret}';")
        docker("exec", "-i", pg, "pg_restore", "--exit-on-error", "--single-transaction",
               "-U", "postgres", "-d", DB, data=dump, timeout=90)
        assert json.loads(psql(pg, manifest_sql)) == manifest
        assert json.loads(psql(pg, MEDIA + ";")) == media
        wait_ready(lambda: object_request(store)[0] == 200, "private object bucket")
        for key, (body, digest) in objects.items():
            assert object_request(store, key, payload=body)[0] == 200
            status, copied = object_request(store, key)
            assert status == 200 and sha256(copied).hexdigest() == digest
        campus = next(record for record in media if record["listingId"] == fixtures[PRIVATE_TITLE])
        assert object_request(store, campus["display"], signed=False)[0] in (401, 403)
        api_settings = {
            "CTNEXT_SCOPE": SCOPE, "CTNEXT_ORIGIN": ORIGIN, "CTNEXT_DATABASE": DB,
            "CTNEXT_APP_PASSWORD": api_secret, "CTNEXT_S3_ENDPOINT": "http://objects:8333",
            "CTNEXT_BUCKET": BUCKET, "CTNEXT_S3_ACCESS_KEY": access, "CTNEXT_S3_SECRET_KEY": object_secret,
            "CTNEXT_DEMO": "true", "CTNEXT_DEMO_PASSWORD": secrets.token_hex(20),
        }
        api = start(cleanup, name, "api", source["api"][1], memory="768m", variables=api_settings)
        try:
            wait_ready(lambda: request(store, "/health")[0] == 200, "Next API")
        except RuntimeError as error:
            log = docker("logs", "--tail", "60", api).decode(errors="replace")
            useful = "\n".join(line for line in log.splitlines() if re.search("Exception|Error|Tomcat started|Started CampusTrade", line))
            for secret in api_settings.values():
                useful = useful.replace(secret, "[redacted]")
            raise RuntimeError(f"{error}\n{useful}") from error
        check_gateway(pg, store, fixtures, media, objects, manifest, require_catch_up)
    print(f"Restore {attempt}: matching SQL IDs/counts/row digests, asset checksums and guest/campus media policy.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--require-room", action="store_true",
                        help="Require a participant attachment, completed listing and timeline in the restored fixture.")
    parser.add_argument("--require-export", action="store_true", help="Require a persisted staff export and audit receipt.")
    parser.add_argument("--require-catch-up", action="store_true",
                        help="Back up a pending account restriction and verify the worker resumes it after each restore.")
    args = parser.parse_args()
    config = settings(SCOPE, demo=True)
    source = test_source(config)
    with ExitStack() as snapshot:
        trade_id = snapshot.enter_context(catch_up_fixture(config)) if args.require_catch_up else None
        manifest_sql = MANIFEST.format(timeline=buyer_timeline(trade_id))
        dump, manifest, media = backup(source["db"][0], manifest_sql, snapshot.close)
    if args.require_catch_up:
        timeline = manifest["buyerTimeline"]
        assert timeline["id"] == trade_id and [event["type"] for event in timeline["events"]] == ["TradeReserved.v1"], (
            "The snapshot must precede processing the disabled seller's reservation"
        )
    assert manifest["demo"] and manifest["tables"]["trade"]["count"] and manifest["tables"]["trade_event"]["count"], (
        "The synthetic test stack needs its seeded listings and at least one exercised reservation"
    )
    if args.require_export:
        assert manifest["tables"]["operations_export"]["count"] and manifest["tables"]["identity_staff_audit"]["count"], (
            "Exercise a successful scoped operations export before checking receipt recovery"
        )
    if args.require_room:
        assert manifest["buyerAttachment"] and manifest["buyerTimeline"], "Exercise the buyer attachment and timeline first"
        assert manifest["tables"]["consumed_listing"]["count"], "Exercise permanent completion before recovery"
    fixtures = {}
    for listing in manifest["visibility"]:
        title = listing["title"]
        if title in (PUBLIC_TITLE, PRIVATE_TITLE):
            assert title not in fixtures
            fixtures[title] = listing["id"]
            expected = (True, True, True) if title == PUBLIC_TITLE else (False, True, False)
            assert (listing["guest"], listing["buyer"], listing["outsider"]) == expected
    assert set(fixtures) == {PUBLIC_TITLE, PRIVATE_TITLE}
    objects = capture_media(source["objects"][0], media)
    for attempt in (1, 2):
        restore(source, dump, manifest, media, objects, fixtures, attempt, manifest_sql, args.require_catch_up)
    counts = {table: info["count"] for table, info in manifest["tables"].items()}
    print(f"Source counts: {json.dumps(counts, sort_keys=True)}")
    print(f"Restored {len(objects)} media objects, {sum(len(body) for body, _ in objects.values())} bytes per pass.")
    if manifest["buyerTimeline"]:
        print("Restored participant event identities, versions and timestamps matched the ledger and denied guests.")
    if args.require_catch_up:
        print("Both restored workers appended exactly one quarantine and one dispute to the backed-up reservation.")
    if manifest["buyerAttachment"]:
        print("Restored room photo and thumbnail matched the participant response; guest and unrelated staff were denied.")
    object_manifest = json.dumps({key: digest for key, (_, digest) in objects.items()}, sort_keys=True).encode()
    print(f"Media manifest SHA-256: {sha256(object_manifest).hexdigest()}")


if __name__ == "__main__":
    main()
