"""Publish synthetic fixture inventory through the same studio and review API as the browser."""
import argparse
import hashlib
from pathlib import Path
from uuid import NAMESPACE_URL, UUID, uuid5

from fixture_client import Client
from stack import compose, settings

ROOT = Path(__file__).resolve().parents[2]
CAMPUS = "00000000-0000-4000-8000-000000000101"
# Oldest first: the most recent public result is the orange reading lamp.
ITEMS = [
    ("backpack", "Forest canvas daypack", "clothing", 2800, "good", "Light fading on the shoulder strap.", "A green canvas pack for library trips. Two side pockets and padded straps.", 204),
    ("chair", "Bentwood dining chair", "furniture", 4500, "good", "A few scuffs on the front legs.", "Curved timber back and a solid seat. Easy pickup near the library.", 203),
    ("headphones", "Over-ear studio headphones", "electronics", 6800, "good", "Small mark on the left ear cup.", "Comfortable over-ear headphones with soft pads and a warm sound.", 201),
    ("books", "Design reference book set", "textbooks", 3200, "good", "Pencil notes on the inside cover.", "Two hardcover design reference books useful for a first-year studio.", 202),
    ("bicycle", "Forest green city bicycle", "sports", 18500, "good", "Cosmetic wear near the rear rack.", "An upright step-through bicycle with full mudguards and a rear rack.", 203),
    ("lamp", "Amber mushroom table lamp", "home", 4800, "like-new", "No known defects.", "A glossy amber reading lamp with a soft glow. Compact enough for a bedside table.", 201),
    ("books", "Campus studio reading pair", "textbooks", 2400, "fair", "Pencil notes throughout one book.", "A campus-only demonstration listing for the design studio reading group.", 202),
]


def main(scope):
    values = settings(scope)
    if values["CTNEXT_DEMO"] != "true":
        raise SystemExit("A dedicated synthetic environment is required.")
    seller, staff = Client(scope), Client(scope)
    seller.demo("seller")
    staff.demo("moderator")
    for asset, title, category, amount, condition, defects, description, zone in ITEMS:
        campus = title == "Campus studio reading pair"
        fields = {
            "title": title, "description": description, "condition": condition, "defects": defects,
            "priceMinor": amount, "categoryId": category, "scope": "campus" if campus else "public",
            "communityId": CAMPUS if campus else None, "availableUntil": None,
            "pickupZoneId": f"00000000-0000-4000-8000-000000000{zone}",
            "pickupPreference": "flexible", "attributes": {},
        }
        key = str(uuid5(NAMESPACE_URL, f"campustrade-next/{scope}/inventory/v1/{title}"))
        item = seller.call("POST", "/studio/listings", fields, key=key)
        # A shared demo seller can edit or retire their examples. Never republish those revisions.
        if item["materialRevision"] > 2 or any(item.get(k) != v for k, v in fields.items()):
            continue
        source = (ROOT / "deploy/next/fixtures" / (asset + ".jpg")).read_bytes()
        photo_key = str(uuid5(NAMESPACE_URL, key + "/photo"))
        resource = "/studio/listings/" + item["id"]
        if item["editorial"] == "draft":
            if not item["photos"]:
                item = seller.call("POST", resource + "/photos", revision=item["revision"],
                                   upload=source, key=photo_key)
        if not original_photo(scope, values, item["id"], source):
            raise RuntimeError(f"Unexpected photo provenance for fixture {title!r}.")
        if item["editorial"] == "draft":
            item = seller.call("POST", resource + "/submit", {}, revision=item["revision"])
        if item["editorial"] == "pending":
            review = "/review/listings/" + item["id"]
            item = staff.call("POST", review + "/assign", {}, revision=item["revision"])
            item = staff.call("POST", review + "/approve", {"reason": "Reviewed synthetic fixture."},
                              revision=item["revision"])
        if campus and item["editorial"] == "approved" and item["materialRevision"] == 2:
            mark_preview(scope, values, item)
    print("Synthetic inventory reconciled through the local studio and review queue.")


def original_photo(scope, values, listing_id, source):
    digest = hashlib.sha256(source).hexdigest()
    sql = f"""SELECT EXISTS (SELECT FROM listing_photo p JOIN listing_media m ON m.id=p.media_id
        WHERE p.listing_id='{UUID(listing_id)}' AND p.position=0
        AND m.input_hash=decode('{digest}','hex') AND m.state='ready');"""
    result = compose(scope, values, "exec", "-T", "db", "psql", "-XAtq", "-U", values["CTNEXT_DATABASE"] + "_owner",
                     "-d", values["CTNEXT_DATABASE"], "-c", sql, text=True, capture_output=True)
    return result.stdout.strip() == "t"


def mark_preview(scope, values, item):
    # The migration role alone provisions the allowlist. Never whitelist subsequent owner revisions.
    listing_id = str(UUID(item["id"]))
    revision = int(item["materialRevision"])
    sql = f"""UPDATE listing SET preview_revision=material_revision WHERE id='{listing_id}' AND scope='campus' AND demo
        AND editorial='approved' AND preview_revision IS NULL AND material_revision={revision}
        AND owner_id='00000000-0000-4000-8000-000000000002';"""
    compose(scope, values, "exec", "-T", "db", "psql", "-Xq", "-v", "ON_ERROR_STOP=1", "-U", values["CTNEXT_DATABASE"] + "_owner",
            "-d", values["CTNEXT_DATABASE"], input=sql, text=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scope", choices=["dev", "test"])
    main(parser.parse_args().scope)
