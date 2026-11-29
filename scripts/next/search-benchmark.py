"""Measure scoped search through the loopback test edge, using a disposable, owned corpus."""
import argparse
import concurrent.futures
from contextlib import contextmanager
import json
import math
from pathlib import Path
import subprocess
import threading
import time
from urllib.parse import urlencode
from uuid import uuid4

from fixture_client import Client
from stack import ROOT, compose, settings

CAMPUS = "00000000-0000-4000-8000-000000000101"
SELLER = "c7be0000-0000-4000-8000-000000000000"
ITEM_PREFIX = "c7be0000-0000-4001-8000-"
ZONE = "00000000-0000-4000-8000-000000000201"

# Expected targets were labelled before scoring. The surrounding inventory includes
# similar categories, materials and terms, and the five ISBN queries ignore formatting.
JUDGMENTS = [
    ("Turntable with walnut plinth", "turntabel", "typo"),
    ("Compact binoculars with case", "binoculrs", "typo"),
    ("Analog oscilloscope", "osciloscope", "typo"),
    ("Watercolour travel palette", "watercolur", "typo"),
    ("Badminton practice net", "badmiton", "typo"),
    ("Drafting parallel ruler", "paralell ruler", "typo"),
    ("Tripod ball head", "tripdo", "typo"),
    ("Mandolin vegetable slicer", "mandollin", "typo"),
    ("Ceramic espresso tamper", "expresso tamper", "typo"),
    ("Pocket metronome for piano", "metronom", "typo"),
    ("Handwoven macrame wall hanging", "macramme", "typo"),
    ("Portable harmonium", "harmonuim", "typo"),
    ("Calligraphy pen case", "caligraphy", "typo"),
    ("Dressmaking mannequin", "manequin", "typo"),
    ("Reflective panniers", "paniers", "typo"),
    ("Carabiner chalk bag", "carabner", "typo"),
    ("Corduroy ottoman", "cordoroy", "typo"),
    ("Mechanical planimeter", "planimter", "typo"),
    ("Microfibre bathrobe", "microfibre bathrbe", "typo"),
    ("Acoustic ukulele", "ukelele", "typo"),
    ("Induction hob with carrying case", "induction hob", "terms"),
    ("Aluminium easel for painting", "aluminium easel", "terms"),
    ("Compact electric bass amplifier", "bass amplifier", "terms"),
    ("Linen duvet cover", "linen duvet", "terms"),
    ("Swivel stool with footrest", "stool footrest", "terms"),
    ("Foldable kayak trolley", "kayak trolley", "terms"),
    ("Japanese rice cooker", "rice cooker", "terms"),
    ("Steel bicycle repair stand", "bicycle repair", "terms"),
    ("Field microscope with slides", "microscope slides", "terms"),
    ("Digital calipers with case", "digital calipers", "terms"),
    ("Bouldering crash pad", "bouldering pad", "terms"),
    ("Brass saxophone mouthpiece", "saxophone mouthpiece", "terms"),
    ("Studio lighting diffuser", "lighting diffuser", "terms"),
    ("Espalier trellis for balcony", "balcony trellis", "terms"),
    ("Stainless moka pot", "moka pot", "terms"),
    ("Economics course reader", "978-1-4028-9462-6", "isbn"),
    ("Engineering materials handbook", "978-0-306-40615-7", "isbn"),
    ("History of graphic design", "978-0-262-03384-8", "isbn"),
    ("Introduction to botany", "978-0-13-110362-7", "isbn"),
    ("Illustrated guide to anatomy", "978-0-201-63361-0", "isbn"),
]


def sql(text):
    result = compose("test", settings("test"), "exec", "-T", "db", "psql", "-XqAt", "-v",
                     "ON_ERROR_STOP=1", "-U", "ctnext_test_owner", "-d", "ctnext_test",
                     input=text, text=True, capture_output=True)
    return result.stdout.strip()


def item_id(number):
    return ITEM_PREFIX + f"{number:012d}"


@contextmanager
def corpus():
    settings("test", demo=True)
    if sql(f"SELECT EXISTS (SELECT FROM account WHERE id='{SELLER}')") != "f":
        raise RuntimeError("The benchmark owner already exists. Another run may be active.")
    # Insert as a single transaction. Only this run can own these IDs.
    setup = f"""
    BEGIN;
    DO $benchmark$ BEGIN
        IF current_database() <> 'ctnext_test' OR NOT EXISTS (
            SELECT FROM instance_realm WHERE singleton AND demo
        ) THEN RAISE EXCEPTION 'Expected the isolated synthetic benchmark database'; END IF;
    END $benchmark$;
    INSERT INTO account(id,display_name,demo) VALUES ('{SELLER}','Synthetic search fixture',true);
    INSERT INTO membership(account_id,community_id,status,evidence_class,evidence_source,issued_at,expires_at)
        VALUES ('{SELLER}','{CAMPUS}','active','demo_affiliation','synthetic_fixture',
                now()-interval '1 hour',now()+interval '1 day');
    INSERT INTO listing(id,owner_id,scope,community_id,editorial,category_id,condition,pickup_zone_id,
        price_minor,title,description,defects,demo,published_at)
    SELECT ('{ITEM_PREFIX}'||lpad(i::text,12,'0'))::uuid,'{SELLER}',
        CASE WHEN i>40000 THEN 'campus' ELSE 'public' END,
        CASE WHEN i>40000 THEN '{CAMPUS}'::uuid ELSE NULL END,'approved',
        (ARRAY['home','sports','electronics','other','textbooks','furniture','clothing'])[1+i%7],
        (ARRAY['fair','good','like-new'])[1+i%3],
        ('00000000-0000-4000-8000-000000000'||(201+i%4)::text)::uuid,
        300 + ((i*37)%22000),
        CASE WHEN i>40000 THEN 'Northbank-only ' ELSE '' END ||
        (ARRAY['Oak','Green','Metal','Portable','Adjustable','Compact','Vintage','Student'])[1+i%8]||' '||
        (ARRAY['desk lamp','garden chair','bicycle helmet','office stool','city backpack','paperback novel',
        'studio headphones','shelving unit','sport bottle','coffee grinder','bedside table'])[1+i%11]||' '||(i%97),
        'Benchmarked synthetic description. Local pickup by arrangement.',
        'Light signs of wear.',true,now()-interval '7 days'-i*interval '1 second'
    FROM generate_series(1,50000) AS g(i);
    """
    for idx, (title, query, kind) in enumerate(JUDGMENTS, 1):
        isbn = query.replace("-", "") if kind == "isbn" else ""
        assert "'" not in title and "'" not in isbn
        setup += f"UPDATE listing SET title='{title}',attributes=jsonb_build_object('isbn','{isbn}'::text) WHERE id='{item_id(idx)}';\n"
    sql(setup + "COMMIT;")
    try:
        sql("ANALYZE listing;")
        yield
    finally:
        remove_corpus()


def remove_corpus():
    if settings("test", demo=True)["CTNEXT_DATABASE"] != "ctnext_test":
        raise RuntimeError("The synthetic test database is required.")
    sql(f"""BEGIN;
                DO $benchmark$ BEGIN
                    IF current_database() <> 'ctnext_test' OR NOT EXISTS (
                        SELECT FROM instance_realm WHERE singleton AND demo
                    ) THEN RAISE EXCEPTION 'Expected the isolated synthetic benchmark database'; END IF;
                    PERFORM 1 FROM account WHERE id='{SELLER}' AND demo AND display_name='Synthetic search fixture' FOR UPDATE;
                    IF NOT FOUND OR (SELECT count(*) FROM listing WHERE owner_id='{SELLER}') <> 50000 OR EXISTS (
                        SELECT 1 FROM generate_series(1,50000) g(i)
                        LEFT JOIN listing l ON l.id=('{ITEM_PREFIX}'||lpad(i::text,12,'0'))::uuid
                            AND l.owner_id='{SELLER}' AND l.demo AND NOT l.sold AND NOT l.reserved
                        WHERE l.id IS NULL
                    ) THEN RAISE EXCEPTION 'Benchmark corpus identity mismatch'; END IF;
                END $benchmark$;
                UPDATE listing SET editorial='draft' WHERE owner_id='{SELLER}';
                DELETE FROM listing_inventory i USING listing l WHERE i.listing_id=l.id AND l.owner_id='{SELLER}';
                DELETE FROM catalog_inventory_item i USING listing l WHERE i.id=l.id AND l.owner_id='{SELLER}';
                DELETE FROM listing WHERE owner_id='{SELLER}';
                DELETE FROM membership WHERE account_id='{SELLER}';
                DELETE FROM recipient_stream WHERE account_id='{SELLER}' AND NOT EXISTS (
                    SELECT FROM recipient_change WHERE account_id='{SELLER}');
                DELETE FROM account WHERE id='{SELLER}'; COMMIT; ANALYZE listing;""")


def search(client, **filters):
    return client.call("GET", "/listings?" + urlencode(filters))


def assert_private_counts(page):
    assert page["total"] == 0 and not page["items"] and not page["radarZones"] and all(not f for f in page["facets"].values()), page["total"]


def sessions():
    clients = [Client("test") for _ in range(30)]
    # Each worker has its own cookie jar: ten guests, ten campus member sessions and
    # ten separately registered members without campus access.
    for index in range(10, 20):
        clients[index].demo("buyer")
    for index in range(20, 30):
        reply = clients[index].call("POST", "/session/register", {"email": f"benchmark-{uuid4()}@demo.invalid",
            "password": uuid4().hex, "displayName": "Search reader"})
        clients[index].csrf = reply["csrfToken"]
    return clients


def percentile(samples, p):
    return round(sorted(samples)[math.ceil(len(samples)*p)-1], 2)


def measure(clients, rounds, breakdown=None):
    barrier = threading.Barrier(len(clients))
    def worker(index):
        client = clients[index]
        workload = [
            ("typo", {"q": JUDGMENTS[(index*3)%20][1]}),
            ("sports text", {"q": "bicycle helmet", "category": "sports"}),
            ("isbn", {"q": JUDGMENTS[35+index%5][1]}),
            ("home filters", {"category": "home", "condition": "good", "maxPriceMinor": 4500}),
            ("terms", {"q": JUDGMENTS[20+index%15][1]}),
            ("nearby", {"scope": "nearby", "zone": ZONE, "q": "backpack", "maxPriceMinor": 7000}),
            ("price sort", {"q": "office stool", "sort": "price-asc", "minPriceMinor": 3200}),
            ("campus permitted" if 10 <= index < 20 else "campus denied",
             {"scope": "campus", "community": CAMPUS, "q": "Northbank-only", "category": "home", "maxPriceMinor": 4500}),
            ("typo", {"q": JUDGMENTS[(index*7)%20][1]}),
            ("electronics category", {"category": "electronics", "sort": "newest"}),
        ]
        search(client, q=JUDGMENTS[index%40][1], limit=5)
        barrier.wait(timeout=90)
        timings = []
        for turn in range(rounds):
            label, filters = workload[(index+turn)%len(workload)]
            started = time.perf_counter()
            results = search(client, limit=12, **filters)
            timings.append((label, (time.perf_counter()-started)*1000))
            if filters.get("scope") == "campus" and not 10 <= index < 20:
                assert_private_counts(results)
            elif filters.get("scope") != "campus":
                assert all(row["scope"] == "public" for row in results["items"])
        return timings
    with concurrent.futures.ThreadPoolExecutor(max_workers=30) as pool:
        measured = [sample for group in pool.map(worker, range(30)) for sample in group]
    if breakdown is not None:
        for label, duration in measured:
            breakdown.setdefault(label, []).append(duration)
    return [duration for _, duration in measured]


def run(rounds, plan_file):
    clients = sessions()
    with corpus():
        assert sql(f"SELECT count(*)||'/'||count(*) FILTER(WHERE scope='campus') FROM listing WHERE owner_id='{SELLER}'") == "50000/10000"
        hits = {"typo": 0, "terms": 0, "isbn": 0}
        missed = []
        for idx, (_, query, kind) in enumerate(JUDGMENTS, 1):
            result = search(clients[0], q=query, limit=5)
            if item_id(idx) in [item["id"] for item in result["items"]]:
                hits[kind] += 1
            else:
                missed.append(query)
        for client in (clients[0], clients[22]):
            assert_private_counts(search(client, scope="campus", community=CAMPUS, q="Northbank-only"))
        permitted = search(clients[10], scope="campus", community=CAMPUS, q="Northbank-only", limit=4)
        assert permitted["total"] == 10000 and all(sum(entry["count"] for entry in facet)==10000
                for facet in permitted["facets"].values())
        next_page = search(clients[10],scope="campus",community=CAMPUS,q="Northbank-only",limit=4,cursor=permitted["nextCursor"])
        assert not {row["id"] for row in permitted["items"]} & {row["id"] for row in next_page["items"]}
        if plan_file:
            import os
            subprocess.run([str(ROOT/"backend/mvnw"), "-q", "-ntp", "-f", str(ROOT/"backend/next/pom.xml"),
                            "-Dtest=CatalogSearchPlanTest", "test"], env={**os.environ, "CTNEXT_SEARCH_PLAN":str(plan_file)}, check=True)
        started = time.perf_counter()
        workloads = {}
        timings = measure(clients, rounds, breakdown=workloads)
        result = {"rows":50000, "restricted":10000, "sessions":30, "requests":len(timings),
                  "topFiveHits":hits, "judgments":{"typo":20,"terms":15,"isbn":5}, "missed":missed,
                  "p50Ms":percentile(timings,.5), "p95Ms":percentile(timings,.95), "p99Ms":percentile(timings,.99),
                  "wallSecondsIncludingWarmup":round(time.perf_counter()-started, 3),
                  "workloads":{label:{"requests":len(samples), "p95Ms":percentile(samples,.95)}
                               for label, samples in sorted(workloads.items())}}
        print(json.dumps(result, indent=2), flush=True)
        if hits["typo"] < 16 or hits["isbn"] != 5 or result["p95Ms"] > 300:
            raise SystemExit("Scoped relevance or p95 gate missed.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rounds", type=int, default=20)
    parser.add_argument("--plan-file", type=Path)
    args = parser.parse_args()
    run(args.rounds, args.plan_file)
