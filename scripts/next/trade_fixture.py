"""Synthetic HTTP and SQL fixtures shared by the Next transaction acceptance suites."""
import json
from pathlib import Path
from uuid import uuid4

from fixture_client import Client
from stack import compose


ROOT = Path(__file__).resolve().parents[2]
SCOPE = "test"
ZONE = "00000000-0000-4000-8000-000000000201"


def db(config, statement):
    assert config["CTNEXT_DATABASE"] == "ctnext_test" and config["CTNEXT_DEMO"] == "true"
    reply = compose(
        SCOPE, config, "exec", "-T", "db", "psql", "-XAtq", "-v", "ON_ERROR_STOP=1",
        "-U", "ctnext_test_owner", "-d", "ctnext_test", input=statement, text=True, capture_output=True,
    )
    return json.loads(reply.stdout)


def register(label, token):
    client = Client(SCOPE)
    reply = client.call("POST", "/session/register", {
        "email": f"trade-{label.lower().replace(' ', '-')}-{token}@demo.invalid",
        "password": uuid4().hex,
        "displayName": f"Trade Test {label}",
    })
    assert reply["demoEnabled"] and reply["viewer"]["demo"] and not reply["viewer"]["staff"]
    client.csrf = reply["csrfToken"]
    return client, reply["viewer"]["id"]


def publish(seller, staff, title, available_until=None):
    item = seller.call("POST", "/studio/listings", {
        "title": title,
        "description": "A synthetic reading lamp used to check offer and reservation records.",
        "condition": "good",
        "defects": "A cosmetic mark on the base.",
        "priceMinor": 4800,
        "categoryId": "home",
        "scope": "public",
        "pickupZoneId": ZONE,
        "pickupPreference": "flexible",
        "availableUntil": available_until,
    })
    owner = "/studio/listings/" + item["id"]
    photo = (ROOT / "deploy/next/fixtures/lamp.jpg").read_bytes()
    item = seller.call("POST", owner + "/photos", revision=item["revision"], upload=photo)
    waiting = seller.call("POST", owner + "/submit", {}, revision=item["revision"])
    return approve(staff, waiting)


def approve(staff, waiting):
    review = "/review/listings/" + waiting["id"]
    assigned = staff.call("POST", review + "/assign", {}, revision=waiting["revision"])
    published = staff.call("POST", review + "/approve", {"reason": "Checked synthetic fixture."},
                           revision=assigned["revision"])
    assert published["editorial"] == "approved"
    return published


def propose(buyer, item, amount, key=None):
    return buyer.call("POST", f"/listings/{item['id']}/offers", {"amountMinor": amount},
                      revision=item["revision"], key=key)


def accept(client, offer, key=None):
    return client.call("POST", f"/offers/{offer['id']}/accept", {}, revision=offer["revision"], key=key)


def expect_status(status, operation, *args, **kwargs):
    try:
        operation(*args, **kwargs)
    except RuntimeError as error:
        assert f"HTTP {status}," in str(error), str(error)
    else:
        raise AssertionError(f"Expected HTTP {status} from {operation.__name__}")
