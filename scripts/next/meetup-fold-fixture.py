"""Create one synthetic reservation whose seven-day window spans the next Melbourne clock fold."""
from datetime import date, datetime, time, timedelta, timezone
import json
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from fixture_client import Client
from stack import settings
from trade_fixture import db, publish


def main():
    config = settings("test", True)
    seller = Client("test")
    seller_id = UUID(seller.demo("seller")["viewer"]["id"])
    buyer = Client("test")
    buyer_id = UUID(buyer.demo("buyer")["viewer"]["id"])
    staff = Client("test")
    staff.demo("moderator")
    listing = publish(seller, staff, "Melbourne time fixture " + uuid4().hex[:10])
    item = UUID(listing["id"])
    now = datetime.now(timezone.utc)
    for year in (now.year, now.year + 1):
        april = date(year,4,1)
        sunday = april + timedelta(days=(6-april.weekday()) % 7)
        local = datetime.combine(sunday,time(2,30),tzinfo=ZoneInfo("Australia/Melbourne"))
        if local > now + timedelta(days=2):
            break
    first = local.replace(fold=0).astimezone(timezone.utc)
    second = local.replace(fold=1).astimezone(timezone.utc)
    assert second-first == timedelta(hours=1)
    anchor = (first-timedelta(hours=24)).isoformat()
    result = db(config, f"""
        WITH r AS (INSERT INTO deal_room(listing_id,buyer_id,seller_id)
            SELECT id,'{buyer_id}',owner_id FROM listing WHERE id='{item}' AND owner_id='{seller_id}' AND demo RETURNING *),
        t AS (INSERT INTO trade(room_id,listing_id,buyer_id,seller_id,state,origin,hold_policy,import_anchor,
                import_reference,reserved_at,deadline,snapshot)
            SELECT r.id,r.listing_id,r.buyer_id,r.seller_id,'RESERVED','LEGACY','legacy-import-v1','{anchor}',
                'dst-fixture:{item}','{anchor}','{anchor}'::timestamptz+interval '48 hours',
                jsonb_build_object('scope','public','title',l.title,'currency','AUD','amountMinor',l.price_minor,
                    'pickupZoneId',l.pickup_zone_id) FROM r JOIN listing l ON l.id=r.listing_id RETURNING *),
        marked AS (UPDATE listing SET reserved=true,revision=revision+1 WHERE id IN (SELECT listing_id FROM t) RETURNING id)
        SELECT jsonb_build_object('room',t.room_id,'trade',t.id) FROM t JOIN marked ON marked.id=t.listing_id""")
    def wire(instant):
        return instant.isoformat(timespec="milliseconds").replace("+00:00","Z")
    print(json.dumps({**result,"local":local.strftime("%Y-%m-%dT%H:%M"),"first":wire(first),"second":wire(second)}))


if __name__ == "__main__":
    main()
