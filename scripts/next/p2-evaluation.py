"""Evaluate optional P2 features. Live checks touch only newly created synthetic fixtures."""

import argparse
from datetime import datetime
from itertools import permutations
import json
from pathlib import Path
import runpy
import subprocess
from tempfile import TemporaryDirectory
from urllib.parse import urlencode
from uuid import UUID, uuid4

from fixture_client import Client
from stack import compose, settings
from trade_fixture import ROOT, SCOPE, approve, db, expect_status, publish, register


RANKING_ITEMS = [
    {"id": "helmet", "title": "Road bicycle helmet", "category": "sports", "price": 4500},
    {"id": "cap", "title": "Road cycling cap", "category": "sports", "price": 1200},
    {"id": "desk-chair", "title": "Mesh office chair", "category": "furniture", "price": 3100},
    {"id": "bedside", "title": "Walnut bedside table", "category": "furniture", "price": 3300},
    {"id": "sling", "title": "Canvas camera sling", "category": "other", "price": 2800},
    {"id": "daypack", "title": "Canvas daypack", "category": "sports", "price": 3500},
    {"id": "sofa", "title": "Two seat fabric sofa", "category": "furniture", "price": 6500},
    {"id": "power-strip", "title": "Four way power strip", "category": "electronics", "price": 650},
    {"id": "stand", "title": "Oak entertainment unit", "category": "furniture", "price": 6000},
    {"id": "console-table", "title": "Pine console table", "category": "furniture", "price": 4900},
    {"id": "mechanics", "title": "Engineering mechanics handbook", "category": "textbooks", "price": 1200,
     "isbn": "9780306406157"},
    {"id": "campus", "title": "Campus calculus workbook", "category": "textbooks", "price": 800, "scope": "campus"},
    {"id": "monitor", "title": "USB-C computer monitor", "category": "electronics", "price": 15000},
    {"id": "curler", "title": "Ceramic curling iron", "category": "other", "price": 2000, "blocked": True},
    {"id": "microwave", "title": "Countertop microwave oven", "category": "home", "price": 4500, "condition": "fair"},
    {"id": "trellis", "title": "Balcony trellis frame", "category": "home", "price": 2500, "available": False},
    {"id": "rice-cooker", "title": "Compact rice cooker", "category": "home", "price": 3000, "area": "fitzroy"},
]

RANKING_JUDGMENTS = [
    ("ordinary", "office chair", "desk-chair", {}),
    ("ordinary", "bicycle helmte", "helmet", {}),
    ("ordinary", "bedside table", "bedside", {}),
    ("ordinary", "isbn 9780306406157", "mechanics", {"isbn": "9780306406157", "text": "978-0-306-40615-7"}),
    ("ordinary", "calculus workbook", "campus", {"scope": "campus", "affiliated": True}),
    ("paraphrase", "cycling lid", "helmet", {"category": "sports"}),
    ("paraphrase", "nightstand", "bedside", {"category": "furniture"}),
    ("paraphrase", "rucksack", "daypack", {"category": "sports"}),
    ("paraphrase", "settee", "sofa", {"category": "furniture"}),
    ("paraphrase", "extension bar", "power-strip", {"category": "electronics"}),
    ("paraphrase", "tv bench", "stand", {"category": "furniture"}),
    ("excluded", "calculus workbook", None, {"scope": "campus"}),
    ("excluded", "study screen", None, {"category": "electronics", "budget": 5000}),
    ("excluded", "hair curler", None, {}),
    ("excluded", "microwave oven", None, {"condition": "like-new"}),
    ("excluded", "garden lattice", None, {}),
    ("excluded", "rice cooker", None, {"area": "carlton"}),
    ("ambiguous", "living room gaming station", None, {}),
]

TERM_ALIASES = {
    "cycling lid": "bicycle helmet", "nightstand": "bedside table", "rucksack": "daypack",
    "settee": "sofa", "extension bar": "power strip", "tv bench": "entertainment unit",
    "study screen": "computer monitor", "hair curler": "curling iron", "garden lattice": "trellis",
    "living room gaming station": "console",
}

IMAGE_PROBE = r"""
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import javax.imageio.ImageIO;

class ImageProbe {
    record Photo(String name, byte[] original, BufferedImage pixels, long hash) {}

    static BufferedImage resize(BufferedImage input, int width, int height) {
        var out = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = out.createGraphics();
        try {
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
            g.drawImage(input, 0, 0, width, height, null);
        } finally {
            g.dispose();
        }
        return out;
    }

    static int luminance(int rgb) {
        return 299 * ((rgb >>> 16) & 255) + 587 * ((rgb >>> 8) & 255) + 114 * (rgb & 255);
    }

    static long fingerprint(BufferedImage input) {
        var tiny = resize(input, 9, 8);
        long hash = 0;
        for (int y = 0; y < 8; y++) {
            for (int x = 0; x < 8; x++) {
                hash = (hash << 1) | (luminance(tiny.getRGB(x, y)) > luminance(tiny.getRGB(x + 1, y)) ? 1 : 0);
            }
        }
        return hash;
    }

    static byte[] png(BufferedImage input) throws Exception {
        var output = new ByteArrayOutputStream();
        if (!ImageIO.write(input, "png", output)) throw new IllegalStateException("No PNG writer");
        return output.toByteArray();
    }

    static BufferedImage mirror(BufferedImage input) {
        int width = input.getWidth(), height = input.getHeight();
        var output = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = output.createGraphics();
        try {
            g.drawImage(input, width, 0, -width, height, null);
        } finally {
            g.dispose();
        }
        return output;
    }

    static void compare(List<Photo> allowed, String name, String variant, byte[] bytes, BufferedImage pixels) {
        String exact = allowed.stream().filter(photo -> Arrays.equals(photo.original(), bytes))
            .map(Photo::name).findFirst().orElse("");
        long query = fingerprint(pixels);
        String nearest = "";
        int best = 65, next = 65;
        for (Photo photo : allowed) {
            int distance = Long.bitCount(query ^ photo.hash());
            if (distance < best) {
                next = best;
                best = distance;
                nearest = photo.name();
            } else {
                next = Math.min(distance, next);
            }
        }
        String matched = best <= 8 && next > best ? nearest : "";
        System.out.printf("%s|%s|%s|%s%n", name, variant, exact, matched);
    }

    public static void main(String[] args) throws Exception {
        var photos = new ArrayList<Photo>();
        var directory = Path.of(args[0]);
        for (String name : List.of("backpack", "bicycle", "books", "chair", "headphones", "lamp")) {
            var path = directory.resolve(name + ".jpg");
            var pixels = ImageIO.read(path.toFile());
            photos.add(new Photo(name, Files.readAllBytes(path), pixels, fingerprint(pixels)));
        }
        List<Photo> allowed = photos.stream().filter(photo -> !photo.name().equals("lamp")).toList();
        for (Photo photo : photos) {
            var image = photo.pixels();
            int w = image.getWidth(), h = image.getHeight();
            var half = resize(image, w / 2, h / 2);
            var crop = image.getSubimage(w / 6, h / 6, w - 2 * (w / 6), h - 2 * (h / 6));
            var reflected = mirror(image);
            compare(allowed, photo.name(), "original", photo.original(), image);
            compare(allowed, photo.name(), "re-encode", png(image), image);
            compare(allowed, photo.name(), "resize", png(half), half);
            compare(allowed, photo.name(), "crop", png(crop), crop);
            compare(allowed, photo.name(), "mirror", png(reflected), reflected);
        }
    }
}
"""


def json_literal(value):
    return "'" + json.dumps(value).replace("'", "''") + "'::jsonb"


def eligible_listing(query, item):
    return (
        item["available"] and not item["blocked"] and item["scope"] == query["scope"]
        and (item["scope"] != "campus" or query["affiliated"])
        and all(query[field] is None or query[field] == item[field] for field in ("category", "condition", "area"))
        and (query["budget"] is None or item["price"] <= query["budget"])
    )


def discover(config):
    item_defaults = {"scope": "public", "condition": "good", "area": "carlton", "available": True, "blocked": False, "isbn": ""}
    query_defaults = {"scope": "public", "affiliated": False, "budget": None,
                      "condition": None, "category": None, "area": None, "isbn": ""}
    items = [{**item_defaults, **item} for item in RANKING_ITEMS]
    queries = [{**query_defaults, "id": index, "text": text, "alias": TERM_ALIASES.get(text), **terms}
               for index, (_, text, _, terms) in enumerate(RANKING_JUDGMENTS)]
    answers = db(config, f"""
        BEGIN READ ONLY;
        SET LOCAL pg_trgm.word_similarity_threshold = 0.50;
        WITH items AS (
            SELECT l.*, lower(l.title) AS title_key,
                setweight(to_tsvector('simple', l.title), 'A') || setweight(to_tsvector('simple', l.category), 'B') AS vector
            FROM jsonb_to_recordset({json_literal(items)}) l(
                id text,title text,category text,price integer,scope text,condition text,area text,available boolean,blocked boolean,isbn text)
        ), queries AS (
            SELECT * FROM jsonb_to_recordset({json_literal(queries)}) q(
                id integer,text text,alias text,scope text,affiliated boolean,budget integer,condition text,category text,area text,isbn text)
        )
        SELECT jsonb_agg(to_jsonb(result) ORDER BY id, lane) FROM (
            SELECT q.id, query.lane, ARRAY(
                SELECT l.id FROM items l WHERE l.available AND NOT l.blocked AND l.scope=q.scope
                    AND (l.scope<>'campus' OR q.affiliated)
                    AND (q.category IS NULL OR l.category=q.category) AND (q.condition IS NULL OR l.condition=q.condition)
                    AND (q.area IS NULL OR l.area=q.area) AND (q.budget IS NULL OR l.price<=q.budget)
                    AND ((q.isbn<>'' AND l.isbn=q.isbn)
                        OR l.vector @@ websearch_to_tsquery('simple',query.text)
                        OR l.title_key %> query.text)
                ORDER BY (round(1000 * ts_rank_cd(l.vector, websearch_to_tsquery('simple',query.text))) +
                    round(100 * word_similarity(query.text,l.title_key)) +
                    CASE WHEN l.title_key=query.text THEN 2000 ELSE 0 END +
                    CASE WHEN q.isbn<>'' AND l.isbn=q.isbn THEN 10000 ELSE 0 END) DESC, l.id LIMIT 5
            ) AS items
            FROM queries q CROSS JOIN LATERAL (VALUES ('lexical',q.text),('alias',coalesce(q.alias,q.text))) query(lane,text)
        ) result;
        ROLLBACK;
    """)
    results = {(row["id"], row["lane"]): row["items"] for row in answers}
    measurements = {}
    for index, (group, text, target, _) in enumerate(RANKING_JUDGMENTS):
        eligible_ids = {item["id"] for item in items if eligible_listing(queries[index], item)}
        lexical = results[index, "lexical"]
        alias = results[index, "alias"]
        assert set(lexical + alias) <= eligible_ids
        if target:
            assert target in eligible_ids
        observed = measurements.setdefault(group, {"judgments": 0, "lexical_correct": 0, "guarded_alias_correct": 0})
        observed["judgments"] += 1
        # The fallback runs only on an empty lexical result. For absent targets,
        # an empty result is the success criterion.
        matched = lambda rows: target in rows if target else not rows
        observed["lexical_correct"] += matched(lexical)
        observed["guarded_alias_correct"] += matched(lexical or alias)
        if group in {"excluded", "ambiguous"} and lexical != (lexical or alias):
            observed.setdefault("changed_queries", []).append(text)
    return measurements


def swap_races():
    def simulate(actions, claims):
        result = {"schedules": 0, "with_partial": 0, "stranded_claims": 0}
        for ordering in permutations(claims):
            if not all(ordering.index(earlier) < ordering.index(later) for earlier, later in actions):
                continue
            occupied = {}
            for operation in ordering:
                owner, units = claims[operation]
                if not any(unit in occupied for unit in units):
                    occupied.update((unit, owner) for unit in units)
            partial = sum(sum(actor == owner for actor in occupied.values()) == 1 for owner in {"swap-a", "swap-b"})
            result["schedules"] += 1
            result["with_partial"] += partial > 0
            result["stranded_claims"] += partial
        return result

    first_swap = {"a1": ("swap-a", "A"), "a2": ("swap-a", "B")}
    reverse_swap = {"b1": ("swap-b", "B"), "b2": ("swap-b", "A")}
    # Each split counter counts stranded individual claims, so a deadlock-like
    # outcome can leave both attempts holding one unit.
    return {
        "cashless_swap_against_single_purchase": {
            "split": simulate([("a1", "a2")], {**first_swap, "buy": ("buyer", "B")}),
            "atomic": simulate([], {"swap": ("swap-a", "AB"), "buy": ("buyer", "B")}),
        },
        "simultaneous_reverse_swaps": {
            "split": simulate([("a1", "a2"), ("b1", "b2")], {**first_swap, **reverse_swap}),
            "atomic": simulate([], {"a": ("swap-a", "AB"), "b": ("swap-b", "AB")}),
        },
    }


def photo_retrieval():
    with TemporaryDirectory() as directory:
        script = Path(directory) / "ImageProbe.java"
        script.write_text(IMAGE_PROBE, encoding="utf-8")
        run = subprocess.run(["java", "-Djava.awt.headless=true", str(script), str(ROOT / "deploy/next/fixtures")],
                             capture_output=True, text=True, check=True)
    variants = {}
    withheld = {"attempts": 0, "exact_wrong_match": 0, "fingerprint_wrong_match": 0}
    for row in run.stdout.splitlines():
        name, variant, exact, result = row.split("|")
        if name == "lamp":
            withheld["attempts"] += 1
            withheld["exact_wrong_match"] += bool(exact)
            withheld["fingerprint_wrong_match"] += bool(result)
        else:
            counts = variants.setdefault(variant, {"queries": 0, "exact_correct": 0, "fingerprint_correct": 0,
                                                   "fingerprint_wrong_match": 0})
            counts["queries"] += 1
            counts["exact_correct"] += name == exact
            counts["fingerprint_correct"] += name == result
            counts["fingerprint_wrong_match"] += bool(result) and name != result
    assert len(variants) == 5 and all(counts["queries"] == 5 for counts in variants.values())
    assert withheld["attempts"] == 5
    return {"per_transformation": variants, "withheld_source": withheld}


def received_units(record):
    if (record["origin"], record["state"], record["basis"]) != ("NATIVE", "COMPLETED", "MUTUAL_RECEIPT"):
        return 0
    if not all(record[field] for field in ("handoff", "receipt", "completed")):
        return 0
    handoff, receipt, completed = (datetime.fromisoformat(record[field]) for field in ("handoff", "receipt", "completed"))
    if not handoff <= receipt == completed:
        return 0
    if not record["hasManifest"]:
        return 1
    manifest = record["manifest"]
    if not isinstance(manifest, list) or not 2 <= len(manifest) <= 8:
        return 0
    if not all(isinstance(item, dict) and all(isinstance(item.get(field), str) and item[field].strip()
                                                for field in ("name", "defects")) for item in manifest):
        return 0
    return len(manifest)


def facts(config, seller, scenarios):
    pairs = [{"label": label, "id": str(UUID(trade["id"]))} for label, trade in scenarios.items()]
    return db(config, f"""
        WITH chosen AS (SELECT * FROM jsonb_to_recordset({json_literal(pairs)}) AS source(label text, id uuid))
        SELECT jsonb_object_agg(c.label, jsonb_build_object('origin',t.origin,'state',t.state,
            'basis',t.completion_basis,'handoff',t.handoff_reported_at,'receipt',t.receipt_confirmed_at,
            'completed',t.completed_at,'hasManifest',t.snapshot ? 'bundleItems',
            'manifest',t.snapshot->'bundleItems','sold',l.sold,
            'listedUnits',(SELECT count(*) FROM listing_inventory i WHERE i.listing_id=l.id),
            'completeEvents',(SELECT count(*) FROM trade_event e WHERE e.trade_id=t.id AND e.event_type='TradeCompleted.v1')))
        FROM chosen c JOIN trade t USING (id) JOIN listing l ON l.id=t.listing_id
        WHERE t.seller_id='{UUID(seller)}' AND l.owner_id=t.seller_id AND l.demo;
    """)


def reuse_facts(config, seller_id):
    return db(config, f"""
        SELECT coalesce(jsonb_object_agg(trade_id::text,item_count),'{{}}') FROM reporting_reuse_fact
        WHERE demo AND seller_id='{UUID(seller_id)}';
    """)


def verify_reuse_facts(config, witness):
    cases = witness["cases"]
    observed = facts(config, witness["seller"], cases)
    assert {label: received_units(record) for label, record in observed.items()} == {
        label: case["units"] for label, case in cases.items()
    }
    expected = {case["id"]: case["units"] for case in cases.values() if case["units"] > 0}
    recorded = reuse_facts(config, witness["seller"])
    assert recorded == expected, recorded
    return {"fact_rows": len(recorded), "total_units": sum(recorded.values())}


def event_proof(config, witness):
    case = witness["cases"]["completed_three_unit_bundle"]
    ident = UUID(case["id"])
    seller = UUID(witness["seller"])
    expected = case["units"]
    assert expected == 3
    events = f"trade_event WHERE trade_id='{ident}'"
    reserved = "TradeReserved.v1"
    handed_off = "TradeHandoffReported.v1"
    completed = "TradeCompleted.v1"
    mutations = {
        "missing_handoff": (handed_off, ""),
        "handoff_by_buyer": (handed_off, f"actor_id=(SELECT buyer_id FROM trade WHERE id='{ident}')"),
        "completion_by_seller": (completed, f"actor_id='{seller}'"),
        "handoff_time_mismatch": (handed_off, "occurred_at=occurred_at+interval '1 microsecond'"),
        "receipt_time_mismatch": (completed, "occurred_at=occurred_at+interval '1 microsecond'"),
        "missing_reservation": (reserved, ""),
        "reservation_by_nonparticipant": (reserved, """actor_id=(SELECT id FROM account
            WHERE demo AND principal_kind='staff' ORDER BY id LIMIT 1)"""),
        "reservation_after_handoff": (reserved, f"""occurred_at=(SELECT occurred_at+interval '1 microsecond'
            FROM {events} AND event_type='{handed_off}')"""),
        "reservation_version_after_handoff": (reserved, f"""aggregate_version=(SELECT aggregate_version+1
            FROM {events} AND event_type='{handed_off}')"""),
        "handoff_version_after_receipt": (handed_off, f"""aggregate_version=(SELECT aggregate_version+1
            FROM {events} AND event_type='{completed}')"""),
        "receipt_without_mutual_basis": (completed, "payload=payload-'decisionBasis'"),
        "historical_null_reservation_actor": (reserved, "actor_id=NULL, causation_id=NULL, payload='{}'::jsonb"),
    }
    fingerprint = f"""
        SELECT jsonb_build_object('fingerprint', encode(sha256(
            convert_to(jsonb_agg(to_jsonb(e) ORDER BY e.id)::text,'UTF8')),'hex'))
        FROM (SELECT * FROM {events}) e;
    """

    def count(label):
        return f"""
            SELECT jsonb_build_object('case','{label}',
                'v37_units',coalesce((SELECT item_count FROM reporting_reuse_candidate WHERE trade_id='{ident}'),0),
                'v38_units',coalesce((SELECT item_count FROM reporting_reuse_fact WHERE trade_id='{ident}'),0));
        """

    statements = [f"""
        BEGIN;
        SET LOCAL lock_timeout = '5s';
        SET LOCAL statement_timeout = '10s';
        DO $fixture$
        BEGIN
            IF current_database() <> 'ctnext_test' OR NOT EXISTS (
                SELECT 1 FROM instance_realm WHERE singleton AND demo
            ) THEN RAISE EXCEPTION 'Expected the isolated synthetic test database'; END IF;
            IF NOT EXISTS (
                SELECT 1 FROM trade t JOIN listing l ON l.id=t.listing_id
                JOIN account s ON s.id=t.seller_id JOIN account b ON b.id=t.buyer_id
                WHERE t.id='{ident}' AND t.seller_id='{seller}' AND l.demo AND s.demo AND b.demo
                  AND l.title LIKE 'P2 reuse % reading bundle' AND t.origin='NATIVE'
                  AND s.display_name='Trade Test P2 reuse seller' AND b.display_name='Trade Test P2 reuse buyer'
            ) THEN RAISE EXCEPTION 'Expected the owned P2 synthetic bundle witness'; END IF;
        END $fixture$;
    """, fingerprint, count("valid")]
    for label, (event_type, assignment) in mutations.items():
        event_filter = f"WHERE trade_id='{ident}' AND event_type='{event_type}'"
        mutation = f"UPDATE trade_event SET {assignment}" if assignment else "DELETE FROM trade_event"
        statements.append(f"""
            SAVEPOINT event_probe;
            WITH changed AS ({mutation} {event_filter} RETURNING 1)
            SELECT jsonb_build_object('mutation','{label}','rows',count(*)) FROM changed;
            {count(label)}
            ROLLBACK TO SAVEPOINT event_probe;
            RELEASE SAVEPOINT event_probe;
        """)
    statements.extend([count("after_savepoints"), "ROLLBACK;"])
    reply = compose(SCOPE, config, "exec", "-T", "db", "psql", "-XAtq", "-v", "ON_ERROR_STOP=1",
                    "-U", "ctnext_test_owner", "-d", "ctnext_test", input="\n".join(statements),
                    text=True, capture_output=True)
    observed = [json.loads(line) for line in reply.stdout.splitlines()]
    assert {row["mutation"]: row["rows"] for row in observed if "mutation" in row} == dict.fromkeys(mutations, 1)
    counts = {row["case"]: [row["v37_units"], row["v38_units"]] for row in observed if "case" in row}
    expected_counts = {label: [expected, 0] for label in mutations}
    for label in ("valid", "historical_null_reservation_actor", "after_savepoints"):
        expected_counts[label] = [expected, expected]
    assert counts == expected_counts, {"expected": expected_counts, "observed": counts}
    assert db(config, fingerprint) == observed[0]
    assert verify_reuse_facts(config, witness) == {"fact_rows": 2, "total_units": 4}
    return {"units_by_case": counts, "order": ["v37_state_only", "v38_participant_events"], "rollback_verified": True}


def verify_seller_http(seller, buyer, rows):
    metrics = "/me/seller/metrics"
    report = seller.call("GET", metrics)
    assert report["itemsRecirculated"] == sum(rows.values()) and report["demo"]
    assert buyer.call("GET", metrics)["itemsRecirculated"] == 0
    parameters = "?" + urlencode({"observationCutoff": report["observationCutoff"]})
    evidence = metrics + "/items-recirculated"
    entries = seller.call("GET", evidence + parameters)["items"]
    assert rows == {entry["tradeId"]: entry["quantity"] for entry in entries}
    record_path = evidence + "/" + entries[0]["id"] + parameters
    assert seller.call("GET", record_path) == entries[0]
    expect_status(401, Client(SCOPE).call, "GET", metrics)
    expect_status(404, buyer.call, "GET", record_path)
    return {"seller_units": report["itemsRecirculated"], "drill_down_rows": len(entries),
            "buyer_own_units": 0, "guest_status": 401, "buyer_foreign_record_status": 404}


def second_life(config, witness, http=False):
    trade = runpy.run_path(str(ROOT / "scripts/next/trade-lifecycle-smoke.py"))
    bundle_tools = runpy.run_path(str(ROOT / "scripts/next/bundle-meetup-smoke.py"))
    reserve, change = trade["reserve"], trade["change"]
    draft, owner, studio, photo, represent = (bundle_tools[name] for name in ("listing", "owner", "studio", "photo", "represent"))
    token = uuid4().hex[:10]
    seller, seller_id = register("P2 reuse seller", token)
    buyer, buyer_id = register("P2 reuse buyer", token)
    staff = Client(SCOPE)
    staff.demo("moderator")
    prefix = "P2 reuse " + token + " "
    checkpoints = {}

    relisted = publish(seller, staff, prefix + "component")
    abandoned = change(buyer, reserve(buyer, relisted), "cancel")
    relisted = studio(seller, seller.call("GET", owner(relisted)), "hide")
    relisted = studio(seller, relisted, "relist")
    assert relisted["representation"]["items"][0]["itemId"] == relisted["id"]
    checkpoints["after_relisting"] = received_units(facts(config, seller_id, {"relisted": abandoned})["relisted"])
    assert checkpoints["after_relisting"] == 0
    studio(seller, relisted, "hide")

    chair = seller.call("POST", "/studio/inventory", {"name": prefix + "chair"})
    books = seller.call("POST", "/studio/inventory", {"name": prefix + "books"})
    bundle = draft(seller, prefix + "reading bundle")
    for fixture in ("lamp", "chair"):
        bundle = photo(seller, bundle, fixture)
    units = [
        {"itemId": relisted["id"], "photoId": bundle["photos"][0]["id"], "defects": "A cosmetic mark on the base."},
        {"itemId": chair["id"], "photoId": bundle["photos"][1]["id"], "defects": "A faint mark on the fabric."},
    ]
    bundle = approve(staff, studio(seller, represent(seller, bundle, "bundle", units), "submit"))
    old_bundle = change(buyer, reserve(buyer, bundle), "cancel")
    changed = photo(seller, seller.call("GET", owner(bundle)), "books")
    units.append({"itemId": books["id"], "photoId": changed["photos"][2]["id"], "defects": "Creased covers."})
    bundle = approve(staff, studio(seller, represent(seller, changed, "bundle", units), "submit"))
    reserved = reserve(buyer, bundle)
    reported = change(seller, reserved, "handoff")
    checkpoints["after_bundle_seller_report"] = received_units(facts(config, seller_id, {"reported": reported})["reported"])
    assert checkpoints["after_bundle_seller_report"] == 0
    receipt_key = str(uuid4())
    completed_bundle = change(buyer, reported, "complete", key=receipt_key)
    assert change(buyer, reported, "complete", key=receipt_key) == completed_bundle
    assert len(completed_bundle["snapshot"]["bundleItems"]) == 3
    expect_status(409, studio, seller, seller.call("GET", owner(relisted)), "relist")

    single = publish(seller, staff, prefix + "completed single")
    completed_single = change(buyer, change(seller, reserve(buyer, single), "handoff"), "complete")

    adjudicated = publish(seller, staff, prefix + "case closure")
    reported = change(seller, reserve(buyer, adjudicated), "handoff")
    held = change(buyer, reported, "open-dispute", {"issue": "HANDOFF"})
    case_id = held["disputes"][0]["id"]
    queue = staff.call("GET", "/ops/trade-disputes")
    case = next(entry for entry in queue if entry["id"] == case_id)
    path = "/ops/trade-disputes/" + case_id
    assignment = staff.call("POST", path + "/assign", {}, revision=case["version"])
    staff.call("POST", path + "/resolve", {
        "outcome": "COMPLETE", "basis": "VERIFIED_HANDOFF",
        "reason": "Synthetic evaluation fixture adjudication.",
        "evidenceNote": "The assigned reviewer recorded corroborating fixture evidence.",
    }, revision=assignment["version"])

    imported_listing = publish(seller, staff, prefix + "imported")
    imported = trade["import_legacy"](config, imported_listing, buyer_id, seller_id, "LEGACY_PENDING_CONFIRM", 1)
    confirmed_legacy = change(seller, trade["get_trade"](seller, imported), "confirm-legacy")
    completed_legacy = change(buyer, change(seller, confirmed_legacy, "handoff"), "complete")

    scenarios = {
        "cancelled_relisted_single": abandoned,
        "cancelled_two_unit_bundle_revision": old_bundle,
        "completed_three_unit_bundle": completed_bundle,
        "completed_single": completed_single,
        "staff_completion_after_seller_report": reported,
        "legacy_with_both_timestamps": completed_legacy,
    }
    observed = facts(config, seller_id, scenarios)
    expected = {label: 0 for label in scenarios}
    expected.update(completed_three_unit_bundle=3, completed_single=1)
    units_by_case = {label: received_units(record) for label, record in observed.items()}
    assert units_by_case == expected
    assert len(observed["cancelled_two_unit_bundle_revision"]["manifest"]) == 2
    assert observed["cancelled_two_unit_bundle_revision"]["listedUnits"] == 3
    assert observed["staff_completion_after_seller_report"]["basis"] == "CASE_DECISION"
    assert observed["staff_completion_after_seller_report"]["handoff"] and not observed["staff_completion_after_seller_report"]["receipt"]
    assert observed["legacy_with_both_timestamps"]["basis"] == "MUTUAL_RECEIPT"
    assert observed["completed_three_unit_bundle"]["completeEvents"] == 1

    completed = [value for value in observed.values() if value["state"] == "COMPLETED"]
    measurements = {
        "units_by_scenario": units_by_case, "checkpoints": checkpoints,
        "all_completed_trade_count": len(completed),
        "all_completed_current_listing_units": sum(row["listedUnits"] for row in completed),
        "native_mutual_trade_count": sum(1 for row in completed if received_units(row)),
        "native_mutual_frozen_units": sum(units_by_case.values()),
    }
    if witness:
        with witness.open("x") as output:
            json.dump({"seller": seller_id, "cases": {label: {"id": row["id"], "units": expected[label]}
                                                     for label, row in scenarios.items()}}, output, indent=2)
            output.write("\n")
    if http:
        payload = {"seller": seller_id, "cases": {label: {"id": row["id"], "units": expected[label]}
                                                  for label, row in scenarios.items()}}
        measurements["live_view"] = verify_reuse_facts(config, payload)
        measurements["seller_http"] = verify_seller_http(seller, buyer, reuse_facts(config, seller_id))
    return measurements


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--second-life", action="store_true", help="Create and check a synthetic transfer cohort.")
    parser.add_argument("--ranking", action="store_true", help="Compare SQL text search and a bounded alias fallback.")
    parser.add_argument("--swap-model", action="store_true", help="Enumerate split and atomic claim schedules.")
    parser.add_argument("--photos", action="store_true", help="Compare local byte matching and image fingerprints with Java.")
    parser.add_argument("--verify-facts", type=Path, help="Reconcile a prior synthetic witness against the reporting fact view.")
    parser.add_argument("--event-proof", type=Path, action="append", help="Compare V37 and V38 in rollback-only tests on a P2 witness.")
    parser.add_argument("--seller-http", action="store_true", help="Check the seller metric and evidence routes during --second-life.")
    parser.add_argument("--witness-file", type=Path, help="Write new fixture IDs for later migration reconciliation.")
    args = parser.parse_args()
    if not (args.second_life or args.ranking or args.swap_model or args.photos or args.verify_facts or args.event_proof):
        parser.error("Choose an experiment.")
    if (args.witness_file or args.seller_http) and not args.second_life:
        parser.error("The witness output and seller HTTP check require --second-life.")
    result = {}
    if args.second_life or args.ranking or args.verify_facts or args.event_proof:
        config = settings(SCOPE, demo=True)
        assert db(config, "SELECT to_jsonb(current_database()='ctnext_test' AND demo) FROM instance_realm WHERE singleton;")
    if args.second_life:
        result["second_life"] = second_life(config, args.witness_file, args.seller_http)
    if args.verify_facts:
        result["reuse_facts"] = verify_reuse_facts(config, json.loads(args.verify_facts.read_text()))
    if args.event_proof:
        result["event_proof"] = [event_proof(config, json.loads(path.read_text())) for path in args.event_proof]
    if args.ranking:
        result["ranking"] = discover(config)
    if args.swap_model:
        result["swap_model"] = swap_races()
    if args.photos:
        result["photo_retrieval"] = photo_retrieval()
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
