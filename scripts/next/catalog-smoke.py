"""Run listing, search, audience and private-media regressions on the disposable Next test edge."""
import argparse
from base64 import b64decode
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
from struct import pack
import time
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request
from uuid import UUID, uuid4

from fixture_client import Client
from stack import compose, settings


ROOT = Path(__file__).resolve().parents[2]
CAMPUS = "00000000-0000-4000-8000-000000000101"
OTHER_CAMPUS = "00000000-0000-4000-8000-000000000102"
ZONE = "00000000-0000-4000-8000-000000000201"
ISBN = "978-0-13-235088-4"
MARKER = b"SYNTHETIC PRIVATE PHOTO METADATA"
JPEG = (ROOT / "deploy/next/fixtures/lamp.jpg").read_bytes()
WEBP = b64decode("UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==")


def register(staff, suffix, name):
    client = Client("test")
    credentials = {"email": f"catalog-{suffix}@demo.invalid", "password": uuid4().hex}
    reply = client.call("POST", "/session/register", {"displayName": name, **credentials})
    assert reply["viewer"]["demo"]
    client.csrf = reply["csrfToken"]
    account_id = reply["viewer"]["id"]
    client.call("POST", "/memberships/" + CAMPUS, {})
    staff.call("POST", f"/staff/memberships/{CAMPUS}/{account_id}", {"action": "approve", "durationDays": 1})
    login(client, credentials)
    return client, account_id, credentials


def login(client, credentials):
    client.csrf = client.call("GET", "/session")["csrfToken"]
    client.csrf = client.call("POST", "/session/login", credentials)["csrfToken"]


def search(client, **params):
    return client.call("GET", "/listings?" + urlencode(params))


def status(code, request, *args, **options):
    try:
        request(*args, **options)
    except RuntimeError as error:
        assert f"HTTP {code}," in str(error), str(error)
        return
    raise AssertionError(f"Expected HTTP {code} for {args[:2]}")


def photo(client, url, status_code=200, **headers):
    request = Request(client.origin + url, headers=headers)
    try:
        with client.opener.open(request, timeout=10) as response:
            assert response.status == status_code, response.status
            assert "private" in response.headers["Cache-Control"] and "no-store" in response.headers["Cache-Control"]
            assert response.headers.get_content_type() == "image/jpeg"
            return response.read()
    except HTTPError as error:
        assert error.code == status_code, error.code
        payload = error.read()
        assert not payload.startswith(b"\xff\xd8")
        return payload


def image_with_metadata():
    tiff = b"II" + pack("<HIH", 42, 8, 1) + pack("<HHIHH", 0x112, 3, 1, 6, 0) + b"\0\0\0\0"
    metadata = b"Exif\0\0" + tiff + MARKER
    return JPEG[:2] + b"\xff\xe1" + pack(">H", len(metadata) + 2) + metadata + JPEG[2:]


def draft(seller, token, title, amount, scope="public", **extra):
    return seller.call("POST", "/studio/listings", {
        "title": title + " " + token, "description": "A synthetic test listing in its stated condition.",
        "condition": "good", "defects": "A small scuff on the cover.", "priceMinor": amount,
        "categoryId": "textbooks", "scope": scope, "communityId": CAMPUS if scope == "campus" else None,
        "pickupZoneId": ZONE, **extra,
    })


def owner_path(item):
    return "/studio/listings/" + item["id"]


def restore_owner(seller, item):
    return seller.call("GET", owner_path(item))


def submit(seller, item):
    return seller.call("POST", owner_path(item) + "/submit", {}, revision=item["revision"])


def assign(staff, item):
    return staff.call("POST", "/review/listings/" + item["id"] + "/assign", {}, revision=item["revision"])


def approve(staff, item):
    return staff.call("POST", "/review/listings/" + item["id"] + "/approve", {"reason": "Synthetic fixture checked."},
                      revision=item["revision"])


def upload(seller, item, source=JPEG, key=None):
    return seller.call("POST", owner_path(item) + "/photos", revision=item["revision"], upload=source, key=key)


def alerts_visible(buyer, search_id):
    return [row["listing"]["id"] for row in buyer.call("GET", "/me/search-alerts")["items"] if row["searchId"] == search_id]


def wait_for_alert(buyer, search_id, listing_id):
    for _ in range(15):
        if listing_id in alerts_visible(buyer, search_id):
            return
        time.sleep(1)
    raise AssertionError("No in-app search alert arrived before the verification deadline.")


def studio_check(guest, seller, buyer, outsider, staff, token):
    current = draft(seller, token, "Calderflow workbook", 4400, "campus", attributes={"isbn": ISBN})
    path = owner_path(current)
    status(404, buyer.call, "GET", path)
    status(404, guest.call, "GET", "/listings/" + current["id"])
    edited = seller.call("PATCH", path, {"description": "A synthetic updated draft with visible revision history."}, revision=current["revision"])
    status(412, seller.call, "PATCH", path, {"description": "A stale autosave."}, revision=current["revision"])
    assert restore_owner(seller, current)["description"] == edited["description"]

    status(422, upload, seller, edited, b"GIF89a invalid format")
    status(413, upload, seller, edited, b"q" * (8 * 1024 * 1024 + 1))
    assert restore_owner(seller, edited)["revision"] == edited["revision"]
    key = str(uuid4())
    fixture = image_with_metadata()
    with_photo = upload(seller, edited, fixture, key)
    assert upload(seller, edited, fixture, key)["photos"] == with_photo["photos"]
    status(409, upload, seller, edited, JPEG, key)
    first = with_photo["photos"][0]
    clean = photo(seller, first["url"])
    assert clean.startswith(b"\xff\xd8") and MARKER not in clean and b"Exif\0\0" not in clean
    assert photo(seller, first["thumbnailUrl"], 206, Range="bytes=0-1") == b"\xff\xd8"
    photo(guest, first["url"], 404, Range="bytes=0-1")
    photo(buyer, first["url"], 404)

    second = upload(seller, with_photo, WEBP)
    order = [second["photos"][1]["id"], first["id"]]
    sorted_draft = seller.call("PUT", path + "/photos", {"photoIds": order}, revision=second["revision"])
    assert [item["id"] for item in sorted_draft["photos"]] == order
    status(422, seller.call, "PUT", path + "/photos", {"photoIds": [order[0], order[0]]}, revision=sorted_draft["revision"])
    status(422, seller.call, "PATCH", path, {"scope": "public", "communityId": None}, revision=sorted_draft["revision"])

    waiting = submit(seller, sorted_draft)
    review_url = "/review/listings/" + waiting["id"]
    status(404, staff.call, "GET", review_url)
    review_photo_url = first["url"].replace("context=studio", "context=review")
    photo(staff, review_photo_url, 404)
    status(404, outsider.call, "GET", "/review/listings")
    row = next(item for item in staff.call("GET", "/review/listings")["items"] if item["id"] == waiting["id"])
    assert not row["assigned"] and "photos" not in row and "description" not in row
    assigned = assign(staff, waiting)
    assert assigned["revision"] == waiting["revision"]
    assert photo(staff, review_photo_url) == clean
    created = approve(staff, assigned)
    assert created["editorial"] == "approved"
    return created


def write_test_fixture(config, change):
    assert config["CTNEXT_DATABASE"] == "ctnext_test" and config["CTNEXT_DEMO"] == "true"
    result = compose("test", config, "exec", "-T", "db", "psql", "-XAtq", "-v", "ON_ERROR_STOP=1",
                     "-U", "ctnext_test_owner", "-d", "ctnext_test", input=change,
                     capture_output=True, text=True)
    assert result.stdout.strip() == "1", "The fixture change must affect exactly one synthetic record"


def boundary_cases(config, guest, staff):
    token = "ctboundary" + uuid4().hex[:10]
    seller, seller_id, _ = register(staff, "seller-" + token, "Catalog Boundary Seller")
    buyer, buyer_id, _ = register(staff, "buyer-" + token, "Catalog Boundary Buyer")

    def publish(title, amount, scope="public"):
        item = draft(seller, token, title, amount, scope)
        return approve(staff, assign(staff, submit(seller, upload(seller, item))))

    def assert_facet_counts(page, expected):
        assert page["total"] == expected
        for values in page["facets"].values():
            assert [facet["count"] for facet in values] == ([expected] if expected else [])

    campus = publish("Timebound campus workbook", 4400, "campus")
    campus_path = "/listings/" + campus["id"]
    detail = buyer.call("GET", campus_path)
    assert detail["title"] == campus["title"]
    image = detail["photos"][0]
    photo(buyer, image["url"])
    accessible = search(buyer, q=token, scope="campus", community=CAMPUS)
    assert [item["id"] for item in accessible["items"]] == [campus["id"]]
    assert_facet_counts(accessible, 1)

    # Set a future deadline on the newly issued fixture and let server time pass it.
    write_test_fixture(config, f"""
        WITH fixture AS (
            UPDATE membership m SET expires_at = clock_timestamp() + interval '5 seconds'
            FROM account a WHERE m.account_id = a.id AND a.id = '{UUID(buyer_id)}' AND a.demo
                AND m.community_id = '{UUID(CAMPUS)}' AND m.status = 'active' AND m.revoked_at IS NULL
                AND EXISTS (SELECT 1 FROM instance_realm WHERE singleton AND demo)
            RETURNING m.account_id
        ) SELECT count(*) FROM fixture;
    """)
    assert buyer.call("GET", "/memberships")[0]["status"] == "active"
    stop = time.monotonic() + 15
    while buyer.call("GET", "/memberships")[0]["status"] == "active":
        if time.monotonic() >= stop:
            raise AssertionError("The synthetic membership deadline did not elapse")
        time.sleep(0.2)
    assert buyer.call("GET", "/memberships")[0]["status"] == "expired"
    viewer = buyer.call("GET", "/session")["viewer"]
    assert viewer["id"] == buyer_id and not viewer["memberships"]
    hidden = search(buyer, q=token, scope="campus", community=CAMPUS)
    assert not hidden["items"] and campus["title"] not in json.dumps(hidden)
    assert_facet_counts(hidden, 0)
    try:
        with buyer.opener.open(buyer.origin + "/api/v2" + campus_path, timeout=10) as response:
            raise AssertionError(f"Expired member received listing detail with status {response.status}")
    except HTTPError as error:
        assert error.code == 404 and campus["title"].encode() not in error.read()
    assert campus["title"].encode() not in photo(buyer, image["url"], 404)
    photo(buyer, image["thumbnailUrl"], 404, Range="bytes=0-10")
    assert seller.call("GET", campus_path)["title"] == campus["title"]
    print("Elapsed membership deadline kept the session signed in and removed the private title, detail, photos, counts and facets.")

    sold = publish("Sold boundary workbook", 3200)
    available = publish("Available boundary workbook", 4100)
    page = search(guest, q=token, scope="explore", sort="price-asc")
    assert [item["id"] for item in page["items"]] == [sold["id"], available["id"]]
    assert_facet_counts(page, 2)
    exact_search = {"q": sold["title"], "scope": "explore", "minPriceMinor": 3200, "maxPriceMinor": 3200}
    exact = search(guest, **exact_search)
    assert [item["id"] for item in exact["items"]] == [sold["id"]]
    assert_facet_counts(exact, 1)

    # Seed the terminal listing projection directly, leaving completion workflow to T07.
    write_test_fixture(config, f"""
        WITH fixture AS (
            UPDATE listing SET sold = true, revision = revision + 1
            WHERE id = '{UUID(sold["id"])}' AND owner_id = '{UUID(seller_id)}' AND demo AND scope = 'public'
                AND editorial = 'approved' AND availability = 'listed' AND NOT reserved AND NOT sold
                AND EXISTS (SELECT 1 FROM instance_realm WHERE singleton AND demo)
            RETURNING id
        ) SELECT count(*) FROM fixture;
    """)
    assert restore_owner(seller, sold)["sold"]
    page = search(guest, q=token, scope="explore", sort="price-asc")
    assert [item["id"] for item in page["items"]] == [available["id"]]
    assert sold["title"] not in json.dumps(page)
    assert_facet_counts(page, 1)
    exact = search(guest, **exact_search)
    assert not exact["items"] and sold["title"] not in json.dumps(exact)
    assert_facet_counts(exact, 0)
    status(404, guest.call, "GET", "/listings/" + sold["id"])
    for item in (campus, available):
        seller.call("POST", owner_path(item) + "/hide", {}, revision=item["revision"])
    print("The sold match disappeared from search and facets while the available control stayed visible.")


def main():
    config = settings("test", demo=True)
    token = "ctcatalog" + uuid4().hex[:10]
    guest, staff, outsider = Client("test"), Client("test"), Client("test")
    staff.demo("moderator")
    outsider_reply = outsider.call("POST", "/session/login", {"email": "outsider@demo.invalid", "password": config["CTNEXT_DEMO_PASSWORD"]})
    outsider.csrf = outsider_reply["csrfToken"]
    seller, seller_id, seller_credentials = register(staff, "seller-" + token, "Catalog Test Seller")
    buyer, buyer_id, buyer_credentials = register(staff, "buyer-" + token, "Catalog Test Buyer")
    watch = buyer.call("POST", "/me/saved-searches", {"name": "Campus workbook", "scope": "campus", "community": CAMPUS,
                                                           "q": token, "category": "textbooks", "alerts": True})
    campus = studio_check(guest, seller, buyer, outsider, staff, token)
    campus_id = campus["id"]
    campus_path = "/listings/" + campus_id
    assert search(guest, scope="campus", community=CAMPUS, q=token, demo="true")["total"] == 0
    assert search(outsider, scope="campus", community=OTHER_CAMPUS, q=token)["total"] == 0
    assert search(outsider, scope="campus", community=CAMPUS, q=token, demo="true")["total"] == 0
    status(404, guest.call, "GET", campus_path + "?demo=true")
    status(404, outsider.call, "GET", campus_path + "?demo=true")
    studio_photo = campus["photos"][0]["url"]
    guess = studio_photo.partition("?")[0] + "?demo=true&variant=thumbnail"
    photo(guest, guess, 404, Range="bytes=0-10")
    photo(outsider, guess, 404)
    detail = buyer.call("GET", campus_path)
    photo(buyer, detail["photos"][0]["thumbnailUrl"], 206, Range="bytes=0-1")
    found = search(buyer, scope="campus", community=CAMPUS, q="9780132350884")
    assert found["items"][0]["id"] == campus_id
    typo = search(buyer, scope="campus", community=CAMPUS, q="calderfow")
    assert campus_id in [item["id"] for item in typo["items"][:5]]
    assert search(guest, scope="explore", q=token)["total"] == 0
    print("Studio revisions, upload validation and metadata stripping, assigned review and scoped media passed.")

    wait_for_alert(buyer, watch["id"], campus_id)
    with ThreadPoolExecutor(max_workers=4) as pool:
        commands = [("PUT", "/me/favorites/" + campus_id), ("POST", campus_path + "/views")] * 4
        list(pool.map(lambda command: buyer.call(*command), commands))
    assert restore_owner(seller, campus)["viewCount"] == 1
    assert [item["id"] for item in buyer.call("GET", "/me/favorites")["items"]].count(campus_id) == 1
    buyer.call("PUT", "/blocks/" + seller_id)
    status(404, buyer.call, "GET", campus_path)
    photo(buyer, detail["photos"][0]["url"], 404)
    assert not buyer.call("GET", "/me/favorites")["items"] and not alerts_visible(buyer, watch["id"])
    buyer.call("DELETE", "/blocks/" + seller_id)
    assert campus_id in alerts_visible(buyer, watch["id"])
    buyer.call("PATCH", "/me/saved-searches/" + watch["id"], {"alerts": False})
    assert not alerts_visible(buyer, watch["id"])
    buyer.call("PATCH", "/me/saved-searches/" + watch["id"], {"alerts": True})
    assert not alerts_visible(buyer, watch["id"])
    staff.call("POST", f"/staff/memberships/{CAMPUS}/{buyer_id}", {"action": "revoke"})
    login(buyer, buyer_credentials)
    assert search(buyer, scope="campus", community=CAMPUS, q=token)["total"] == 0
    status(404, buyer.call, "GET", campus_path)
    print("Unique views, favorites, in-app alert deduplication, opt-out, block and membership revocation passed.")

    public_items = []
    for title, amount in (("Plain notebook", 1200), ("Spiral notebook", 600), ("Design notebook", 9200)):
        pending = submit(seller, upload(seller, draft(seller, token, title, amount)))
        public_items.append(approve(staff, assign(staff, pending)))
    listing_ids = [item["id"] for item in public_items]
    page = search(guest, q=token, limit=1, sort="price-asc")
    assert page["total"] == 3 and page["facets"]["categories"] == [{"id": "textbooks", "count": 3}]
    assert page["items"][0]["id"] == listing_ids[1] and page["nextCursor"]
    second = search(guest, q=token, limit=1, sort="price-asc", cursor=page["nextCursor"])
    assert second["items"][0]["id"] == listing_ids[0]
    bounded = search(guest, q=token, minPriceMinor=500, maxPriceMinor=1200, sort="price-asc")
    assert [item["id"] for item in bounded["items"]] == [listing_ids[1], listing_ids[0]]
    assert search(guest, scope="nearby", zone=ZONE, radiusKm=1, q=token)["total"] == 3
    cursor = page["nextCursor"]
    status(422, search, guest, q=token + "another", limit=1, sort="price-asc", cursor=cursor)
    edited = seller.call("PATCH", owner_path(public_items[1]), {"priceMinor": 700}, revision=public_items[1]["revision"])
    assert edited["editorial"] == "draft" and edited["materialRevision"] > public_items[1]["materialRevision"]
    status(404, guest.call, "GET", "/listings/" + listing_ids[1])
    status(409, search, guest, q=token, limit=1, sort="price-asc", cursor=cursor)
    old_photo = edited["photos"][0]
    no_photos = seller.call("DELETE", owner_path(edited) + "/photos/" + old_photo["id"], revision=edited["revision"])
    moved = seller.call("PATCH", owner_path(edited), {"scope": "campus", "communityId": CAMPUS}, revision=no_photos["revision"])
    new_photo = upload(seller, moved)
    assert new_photo["photos"][0]["id"] != old_photo["id"]
    photo(seller, old_photo["url"], 404)
    photo(guest, old_photo["url"].partition("?")[0], 404)
    removed = staff.call("POST", "/review/listings/" + listing_ids[0] + "/takedown", {"reason": "Scoped takedown fixture"},
                         revision=public_items[0]["revision"])
    assert removed["editorial"] == "removed"
    photo(guest, removed["photos"][0]["url"].partition("?")[0], 404)
    assert search(guest, q=token)["total"] == 1
    print("Exact ISBN, typo matching, facets, price bounds, distance, cursor invalidation, material edit and takedown passed.")

    buyer.call("DELETE", "/me/saved-searches/" + watch["id"])
    hidden = seller.call("POST", owner_path(public_items[2]) + "/hide", {}, revision=public_items[2]["revision"])
    assert hidden["availability"] == "off_shelf" and search(guest, q=token)["total"] == 0
    relisted = seller.call("POST", owner_path(hidden) + "/relist", {}, revision=hidden["revision"])
    assert relisted["id"] == hidden["id"] and search(guest, q=token)["total"] == 1
    seller.call("POST", owner_path(relisted) + "/hide", {}, revision=relisted["revision"])
    seller.call("POST", owner_path(campus) + "/hide", {}, revision=campus["revision"])
    staff.call("POST", f"/staff/memberships/{CAMPUS}/{seller_id}", {"action": "revoke"})
    login(seller, seller_credentials)
    assert restore_owner(seller, new_photo)["photos"]
    changed_draft = seller.call("PATCH", owner_path(new_photo), {"defects": "An updated owner-only disclosure."}, revision=new_photo["revision"])
    status(403, submit, seller, changed_draft)
    boundary_cases(config, guest, staff)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--boundary-cases", action="store_true", help="Run just membership expiry and sold search.")
    if parser.parse_args().boundary_cases:
        config = settings("test", demo=True)
        guest, staff = Client("test"), Client("test")
        staff.demo("moderator")
        boundary_cases(config, guest, staff)
    else:
        main()
