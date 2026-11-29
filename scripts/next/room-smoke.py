"""Exercise participant rooms, receipt races and WebSockets on isolated synthetic Next."""

from base64 import b64encode
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from hashlib import sha1
import json
from secrets import token_bytes
import socket
from threading import Barrier
from time import monotonic, sleep
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPCookieProcessor, Request
from uuid import UUID, uuid4

from fixture_client import Client
from stack import settings
from trade_fixture import ROOT, SCOPE, ZONE, accept, approve, db, expect_status, propose, publish, register


CAMPUS = "00000000-0000-4000-8000-000000000101"
OTHER_CAMPUS = "00000000-0000-4000-8000-000000000102"
ROOM_POSITIONS = {"headSequence", "lastReadSequence", "hiddenThroughSequence", "counterpartLastReadSequence"}
MESSAGE_FIELDS = {"id", "senderId", "clientMessageId", "text", "attachmentId", "createdAt", "readAt"}


class Live:
    """Minimal RFC 6455 client for the Next same-origin synthetic browser session."""

    def __init__(self, client):
        origin = urlsplit(client.origin)
        assert origin.scheme == "http" and origin.hostname == "127.0.0.1" and origin.port == 25173
        cookie = "; ".join(f"{c.name}={c.value}" for processor in client.opener.handlers
                           if isinstance(processor, HTTPCookieProcessor) for c in processor.cookiejar)
        key = b64encode(token_bytes(16)).decode("ascii")
        self.stream = socket.create_connection((origin.hostname, origin.port), timeout=5)
        self.buffer = bytearray()
        try:
            self.stream.sendall((
                f"GET /api/v2/live HTTP/1.1\r\nHost: {origin.netloc}\r\nUpgrade: websocket\r\n"
                f"Connection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: {key}\r\n"
                f"Origin: {client.origin}\r\nCookie: {cookie}\r\n\r\n").encode("ascii"))
            while b"\r\n\r\n" not in self.buffer:
                fragment = self.stream.recv(4096)
                assert fragment and len(self.buffer) < 16000, "Incomplete WebSocket handshake"
                self.buffer.extend(fragment)
            headers, rest = self.buffer.split(b"\r\n\r\n", 1)
            self.buffer = bytearray(rest)
            status = int(headers.splitlines()[0].split()[1])
            if status != 101:
                raise RuntimeError(f"WebSocket HTTP {status}")
            accept_key = b64encode(sha1((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode("ascii")).digest())
            assert b"sec-websocket-accept: " + accept_key.lower() in headers.lower()
            assert self.receive() == {"type": "connected"}
        except BaseException:
            self.stream.close()
            raise

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()

    def receive(self, timeout=5):
        until = monotonic() + timeout
        while monotonic() < until:
            self.stream.settimeout(max(0.01, until - monotonic()))
            first, second = self._read(2)
            assert first & 128 and not second & 128, "Unexpected WebSocket framing"
            size = second & 127
            if size == 126:
                size = int.from_bytes(self._read(2), "big")
            elif size == 127:
                size = int.from_bytes(self._read(8), "big")
            assert size <= 1024
            data = self._read(size)
            opcode = first & 15
            if opcode == 8:
                return {"close": int.from_bytes(data[:2], "big")}
            if opcode == 9:
                self._control(10, data)
                continue
            assert opcode == 1, "Expected a WebSocket text message"
            return json.loads(data)
        raise TimeoutError("Timed out receiving a WebSocket frame")

    def wait(self, expected):
        until = monotonic() + 8
        while monotonic() < until:
            frame = self.receive(until - monotonic())
            if frame == expected:
                return
            assert frame == {"type": "changes-available"}, f"Unexpected socket frame {frame!r}"
        raise AssertionError(f"WebSocket did not send {expected!r}")

    def close(self):
        if self.stream.fileno() != -1:
            try:
                self._control(8, b"\x03\xe8")
            except OSError:
                pass
            finally:
                self.stream.close()

    def _read(self, size):
        while len(self.buffer) < size:
            data = self.stream.recv(4096)
            assert data, "WebSocket closed without a frame"
            self.buffer.extend(data)
        result = bytes(self.buffer[:size])
        del self.buffer[:size]
        return result

    def _control(self, opcode, payload):
        mask = token_bytes(4)
        encoded = bytes(value ^ mask[index % 4] for index, value in enumerate(payload))
        self.stream.sendall(bytes([128 | opcode, 128 | len(payload)]) + mask + encoded)


def room_path(item, buyer, *, key=None):
    opened = buyer.call("POST", f"/listings/{item['id']}/rooms", {}, revision=item["revision"], key=key)
    return f"/rooms/{opened['id']}", opened


def message(client, room, text=None, *, attachment=None, key=None):
    key = key or str(uuid4())
    reply = client.call("POST", room + "/messages",
                        {"clientMessageId": key, "text": text, "attachmentId": attachment}, key=key)
    assert set(reply) == MESSAGE_FIELDS
    return reply


def sync(client, cursor=None, limit=30):
    query = {"limit": limit}
    if cursor:
        query["after"] = cursor
    return client.call("GET", "/sync?" + urlencode(query))


def rows(client, room, before=None, limit=30):
    query = {"limit": limit}
    if before:
        query["before"] = before
    reply = client.call("GET", room + "/messages?" + urlencode(query))
    assert all(set(row) == MESSAGE_FIELDS for row in reply["messages"])
    return reply


def room_in_list(client, room):
    return any(row["id"] == room.rsplit("/", 1)[1] for row in client.call("GET", "/me/rooms")["rooms"])


def acknowledge(client, path, *message_ids):
    return client.call("PUT", path + "/read", {"messageIds": list(message_ids)})


def eventually(predicate, description, timeout=8):
    until = monotonic() + timeout
    while monotonic() < until:
        result = predicate()
        if result:
            return result
        sleep(0.1)
    raise AssertionError(f"Timed out waiting for {description}")


def media(client, path, status, *, range_=None):
    headers = {"Accept": "image/jpeg"}
    if range_:
        headers["Range"] = range_
    request = Request(client.origin + "/api/v2" + path, headers=headers)
    try:
        with client.opener.open(request, timeout=10) as response:
            assert response.status == status
            assert "no-store" in response.headers["Cache-Control"] and "private" in response.headers["Cache-Control"]
            assert response.headers["Content-Type"] == "image/jpeg"
            return response.read(), response.headers
    except HTTPError as error:
        assert error.code == status, f"Unexpected media HTTP {error.code}"
        assert error.headers["Content-Type"] != "image/jpeg"
        return None, error.headers


def activity(config, token):
    buyer, buyer_id = register("Room Buyer", token)
    seller, seller_id = register("Room Seller", token)
    other, other_id = register("Room Competitor", token)
    staff, guest = Client(SCOPE), Client(SCOPE)
    staff.demo("moderator")
    listing = publish(seller, staff, "Room smoke " + token)
    start_key = str(uuid4())
    path, room = room_path(listing, buyer, key=start_key)
    room_id = UUID(room["id"])
    assert room == room_path(listing, buyer, key=start_key)[1]
    assert room["buyerId"] == buyer_id and room["sellerId"] == seller_id
    assert ROOM_POSITIONS.isdisjoint(room) and room["historyHiddenAt"] is None
    assert room["unreadCount"] == 0 and "send-message" in room["allowedActions"]
    assert rows(buyer, path)["messages"] == [] and room_in_list(buyer, path) and not room_in_list(seller, path)
    for nonparticipant, status in [(other, 404), (staff, 404), (guest, 401)]:
        expect_status(status, nonparticipant.call, "GET", path)
        expect_status(status, nonparticipant.call, "GET", path + "/messages")

    seller_cursor = sync(seller)["cursor"]
    expect_status(422, sync, other, seller_cursor)
    with ExitStack() as sockets:
        first_tab = sockets.enter_context(Live(seller))
        second_tab = sockets.enter_context(Live(seller))
        bystander = sockets.enter_context(Live(other))
        assert buyer.call("GET", path + "/presence")["counterpartOnline"]
        message_key = str(uuid4())
        with ThreadPoolExecutor(max_workers=2) as pool:
            replies = list(pool.map(lambda _: message(buyer, path, "First synthetic message", key=message_key), range(2)))
        first, duplicate = replies
        assert first == duplicate and first["readAt"] is None
        expect_status(409, message, buyer, path, "Different synthetic message", key=message_key)
        first_tab.wait({"type": "changes-available"})
        second_tab.wait({"type": "changes-available"})
        try:
            frame = bystander.receive(0.8)
        except TimeoutError:
            pass
        else:
            raise AssertionError(f"Unrelated viewer got a room hint {frame!r}")
        first_tab.close()
        assert buyer.call("GET", path + "/presence")["counterpartOnline"]

        changes = sync(seller, seller_cursor)
        detail = changes["events"]
        assert [event["id"] for event in detail] == [first["id"]]
        assert set(detail[0]) == {"id", "type", "roomId", "inboxId", "occurredAt"}
        assert sync(seller, seller_cursor)["events"] == detail
        assert sync(seller, changes["cursor"])["events"] == []
        assert seller.call("GET", path)["unreadCount"] == 1
        assert seller.call("GET", "/me/inbox")["items"] == []

        gate = Barrier(2, timeout=10)

        def read_prior():
            gate.wait()
            return acknowledge(seller, path, first["id"])

        def send_next():
            gate.wait()
            return message(buyer, path, "Second synthetic message")

        with ThreadPoolExecutor(max_workers=2) as pool:
            receipt, later = pool.submit(read_prior), pool.submit(send_next)
            receipt.result()
            second = later.result()
        second_tab.close()

    eventually(lambda: not buyer.call("GET", path + "/presence")["counterpartOnline"], "last tab to close", 3)
    assert seller.call("GET", path)["unreadCount"] == 1
    persisted = rows(buyer, path, limit=1)
    assert persisted["messages"][0]["id"] == second["id"] and persisted["messages"][0]["readAt"] is None
    assert rows(buyer, path, persisted["nextBefore"], 1)["messages"][0]["readAt"]
    expect_status(422, rows, seller, path, persisted["nextBefore"], 1)
    socket_reopen_after = changes["cursor"]
    with Live(seller):
        paged = sync(seller, socket_reopen_after, 1)
        assert paged["events"] and paged["hasMore"]
        followup = sync(seller, paged["cursor"], 1)
        assert followup["events"] and followup["events"][0]["id"] != paged["events"][0]["id"]

    hide_key = str(uuid4())
    first_hide = buyer.call("POST", path + "/hide", {}, key=hide_key)
    assert first_hide["historyHiddenAt"] and ROOM_POSITIONS.isdisjoint(first_hide)
    assert not room_in_list(buyer, path) and room_in_list(seller, path)
    assert rows(buyer, path)["messages"] == [] and len(rows(seller, path)["messages"]) == 2
    reply = message(seller, path, "After the viewer cutoff")
    assert room_in_list(buyer, path) and buyer.call("GET", path)["unreadCount"] == 1
    assert [row["id"] for row in rows(buyer, path)["messages"]] == [reply["id"]]
    replayed_hide = buyer.call("POST", path + "/hide", {}, key=hide_key)
    assert replayed_hide["historyHiddenAt"] == first_hide["historyHiddenAt"]
    assert [row["id"] for row in rows(buyer, path)["messages"]] == [reply["id"]]

    source = (ROOT / "deploy/next/fixtures/lamp.jpg").read_bytes()
    media_key = str(uuid4())
    photo = buyer.call("POST", path + "/media", upload=source, key=media_key)
    assert buyer.call("POST", path + "/media", upload=source, key=media_key) == photo
    file = path + "/media/" + photo["id"]
    media(buyer, file, 404)
    message(buyer, path, attachment=photo["id"])
    full, _ = media(seller, file, 200)
    assert full.startswith(b"\xff\xd8\xff")
    part, headers = media(seller, file, 206, range_="bytes=0-15")
    assert part == full[:16] and headers["Content-Range"] == f"bytes 0-15/{len(full)}"
    media(other, file, 404, range_="bytes=0-15")
    media(staff, file, 404)
    expect_status(422, message, buyer, path, attachment=photo["id"])

    blocked_cursor = sync(buyer)["cursor"]
    with Live(buyer) as left, Live(seller) as right:
        seller.call("PUT", f"/blocks/{buyer_id}", {})
        left.wait({"close": 1008})
        right.wait({"close": 1008})
    assert sync(buyer, blocked_cursor)["reset"]
    expect_status(403, message, buyer, path, "Blocked synthetic message")
    expect_status(403, message, seller, path, "Blocked synthetic reply")
    media(seller, file, 404, range_="bytes=0-15")
    assert buyer.call("GET", path + "/presence")["counterpartOnline"] is False
    seller.call("DELETE", f"/blocks/{buyer_id}")

    mine = propose(buyer, listing, 2900)
    competing = propose(other, listing, 2700)
    assert mine["roomId"] == room["id"] and competing["roomId"] != room["id"]
    other_room = "/rooms/" + competing["roomId"]
    expect_status(422, message, other, other_room, attachment=photo["id"])
    foreign = message(other, other_room, "Unread message in a different room")
    unread = seller.call("GET", path)["unreadCount"]
    assert acknowledge(seller, path, foreign["id"])["unreadCount"] == unread
    assert rows(other, other_room)["messages"][0]["readAt"] is None
    accepted = accept(seller, mine)
    assert accepted["tradeId"]
    assert buyer.call("GET", path)["tradeId"] == accepted["tradeId"]
    message(buyer, path, "Winning room can coordinate")
    expect_status(403, message, other, other_room, "Competing room is read-only")
    expect_status(403, message, seller, other_room, "Competing room is read-only")

    inbox = buyer.call("GET", "/me/inbox")
    buyer_item = next(i for i in inbox["items"] if i["type"] == "TradeReserved.v1" and i["roomId"] == room["id"])
    inbox_path = "/me/inbox/" + buyer_item["id"]
    assert buyer_item["readAt"] is None
    expect_status(404, seller.call, "POST", inbox_path + "/read", {})
    assert buyer.call("POST", inbox_path + "/read", {})["readAt"]
    assert buyer.call("POST", inbox_path + "/archive", {})["archivedAt"]
    assert buyer_item["id"] not in {i["id"] for i in buyer.call("GET", "/me/inbox")["items"]}
    assert any(i["type"] == "OfferOpened.v1" for i in seller.call("GET", "/me/inbox")["items"])
    assert any(i["type"] == "OfferItemClaimed.v1" for i in other.call("GET", "/me/inbox")["items"])

    with Live(seller) as live:
        seller.call("POST", "/session/disable", {})
        live.wait({"close": 1008})
    expect_status(401, seller.call, "GET", path)
    assert "send-message" not in buyer.call("GET", path)["allowedActions"]

    result = db(config, f"""
        SELECT jsonb_build_object(
          'messageCount', (SELECT count(*) FROM room_message WHERE room_id = '{room_id}'),
          'unreadSecond', (SELECT read_at IS NULL FROM room_message WHERE id = '{UUID(second["id"])}'),
          'messageChanges', (SELECT count(*) FROM recipient_change WHERE room_id = '{room_id}' AND event_id = '{UUID(first["id"])}'),
          'foreignChanges', (SELECT count(*) FROM recipient_change WHERE room_id = '{room_id}' AND account_id = '{UUID(other_id)}'),
          'inboxArchived', (SELECT read_at IS NOT NULL AND archived_at IS NOT NULL FROM inbox_item WHERE id = '{UUID(buyer_item["id"])}'));
    """)
    assert result == {"messageCount": 5, "unreadSecond": True, "messageChanges": 2, "foreignChanges": 0, "inboxArchived": True}


def reordered_delivery(config, token):
    buyer, _ = register("Delivery Buyer", token)
    seller, seller_id = register("Delivery Seller", token)
    staff = Client(SCOPE)
    staff.demo("moderator")
    listing = publish(seller, staff, "Out-of-order hints " + token)
    path, room = room_path(listing, buyer)
    room_id, recipient = UUID(room["id"]), UUID(seller_id)
    outbox = f"""FROM communication_outbox o JOIN recipient_change c USING(account_id,sequence)
                 WHERE c.room_id='{room_id}' AND c.account_id='{recipient}' AND c.event_type='RoomMessagePosted.v1'"""
    gate = "room_smoke_" + uuid4().hex
    db(config, f"""
        BEGIN;
        CREATE FUNCTION {gate}() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF NEW.account_id='{recipient}' AND EXISTS (SELECT 1 FROM recipient_change c
                WHERE c.account_id=NEW.account_id AND c.sequence=NEW.sequence AND c.room_id='{room_id}'
                  AND c.event_type='RoomMessagePosted.v1' AND c.message_sequence=1) THEN
                NEW.next_attempt_at := clock_timestamp() + interval '1 day';
            END IF;
            RETURN NEW;
        END $$;
        CREATE TRIGGER {gate} BEFORE INSERT ON communication_outbox FOR EACH ROW EXECUTE FUNCTION {gate}();
        COMMIT; SELECT to_jsonb(true);
    """)

    def dispatch_states():
        return db(config, "SELECT jsonb_agg(jsonb_build_array(o.state,o.attempts) ORDER BY o.sequence) " + outbox)

    def release_first(*, retry=False):
        eligible = "o.state='dispatched'" if retry else "o.state='pending'"
        db(config, f"""
            WITH changed AS (UPDATE communication_outbox o SET state='pending', delivered_at=NULL,
                next_attempt_at=clock_timestamp()
                FROM recipient_change c WHERE (o.account_id,o.sequence)=(c.account_id,c.sequence)
                  AND c.room_id='{room_id}' AND c.account_id='{recipient}' AND c.event_type='RoomMessagePosted.v1'
                  AND c.message_sequence=1 AND {eligible} RETURNING o.sequence)
            SELECT to_jsonb(count(*)) FROM changed;
        """)

    try:
        before = sync(seller)["cursor"]
        with Live(seller) as live:
            first = message(buyer, path, "First durable message")
            second = message(buyer, path, "Second durable message")
            live.wait({"type": "changes-available"})
            reordered = [["pending", 0], ["dispatched", 1]]
            eventually(lambda: dispatch_states() == reordered, "later hint to dispatch ahead of the first")
            page = sync(seller, before, limit=1)
            assert page["hasMore"] and [row["id"] for row in page["events"]] == [first["id"]]
            page = sync(seller, page["cursor"], limit=1)
            assert not page["hasMore"] and [row["id"] for row in page["events"]] == [second["id"]]

            release_first()
            live.wait({"type": "changes-available"})
            eventually(lambda: dispatch_states() == [["dispatched", 1], ["dispatched", 1]], "first hint to dispatch late")
            release_first(retry=True)
            live.wait({"type": "changes-available"})
            eventually(lambda: dispatch_states() == [["dispatched", 2], ["dispatched", 1]], "first hint to be retried")
            assert sync(seller, page["cursor"])["events"] == []
    finally:
        db(config, f"""
            BEGIN;
            DROP TRIGGER {gate} ON communication_outbox;
            DROP FUNCTION {gate}();
            UPDATE communication_outbox o SET next_attempt_at=clock_timestamp() FROM recipient_change c
                WHERE (o.account_id,o.sequence)=(c.account_id,c.sequence) AND c.room_id='{room_id}'
                  AND c.account_id='{recipient}' AND o.state='pending' AND o.next_attempt_at>clock_timestamp()+interval '20 hours';
            COMMIT; SELECT to_jsonb(true);
        """)

    latest = rows(seller, path, limit=1)
    assert latest["messages"][0]["id"] == second["id"] and seller.call("GET", path)["unreadCount"] == 2
    assert all(row["readAt"] is None for row in rows(buyer, path)["messages"])
    expect_status(422, acknowledge, seller, path)
    expect_status(400, acknowledge, seller, path, "invalid-message-id")
    assert acknowledge(seller, path, str(uuid4()))["unreadCount"] == 2
    seen = acknowledge(seller, path, second["id"])
    assert seen["unreadCount"] == 1 and ROOM_POSITIONS.isdisjoint(seen)
    watermark = f"""SELECT to_jsonb(last_read_sequence) FROM room_member_state
                    WHERE room_id='{room_id}' AND account_id='{recipient}'"""
    second_sequence = db(config, f"SELECT to_jsonb(sequence) FROM room_message WHERE id='{UUID(second['id'])}'")
    assert db(config, watermark) == second_sequence
    sender_view = {row["id"]: row for row in rows(buyer, path)["messages"]}
    assert not sender_view[first["id"]]["readAt"] and sender_view[second["id"]]["readAt"]
    assert rows(seller, path, limit=1)["messages"][0]["readAt"] == sender_view[second["id"]]["readAt"]
    assert acknowledge(seller, path, second["id"])["unreadCount"] == 1
    older = rows(seller, path, latest["nextBefore"], 1)["messages"][0]
    assert older["id"] == first["id"] and not older["readAt"]
    seen = acknowledge(seller, path, older["id"], older["id"])
    assert seen["unreadCount"] == 0 and ROOM_POSITIONS.isdisjoint(seen)
    assert db(config, watermark) == second_sequence
    assert all(row["readAt"] for row in rows(buyer, path)["messages"])
    assert db(config, f"""SELECT to_jsonb(count(*)) FROM recipient_change WHERE account_id='{recipient}'
                           AND room_id='{room_id}' AND event_type='RoomRead.v1'""") == 2


def campus_listing(seller, staff, title):
    listing = seller.call("POST", "/studio/listings", {
        "title": title, "description": "Synthetic campus conversation fixture.",
        "condition": "good", "defects": "Synthetic scratch.", "priceMinor": 4500, "categoryId": "home",
        "scope": "campus", "communityId": CAMPUS, "pickupZoneId": ZONE, "pickupPreference": "flexible",
    })
    path = "/studio/listings/" + listing["id"]
    listing = seller.call("POST", path + "/photos", revision=listing["revision"],
                          upload=(ROOT / "deploy/next/fixtures/lamp.jpg").read_bytes())
    return approve(staff, seller.call("POST", path + "/submit", {}, revision=listing["revision"]))


def publish_scope(seller, staff, listing_id, source, *, scope, community, title):
    path = "/studio/listings/" + listing_id
    draft = seller.call("GET", path)
    for photo in draft["photos"]:
        draft = seller.call("DELETE", path + "/photos/" + photo["id"], revision=draft["revision"])
    draft = seller.call("PATCH", path, {"scope": scope, "communityId": community, "title": title},
                        revision=draft["revision"])
    draft = seller.call("POST", path + "/photos", revision=draft["revision"], upload=source)
    return approve(staff, seller.call("POST", path + "/submit", {}, revision=draft["revision"]))


def assert_room_title(client, room_path, title, *, listing_id=None):
    detail = client.call("GET", room_path)
    summary = next(row for row in client.call("GET", "/me/rooms")["rooms"] if row["id"] == detail["id"])
    assert detail["title"] == summary["title"] == title
    assert detail["listingId"] == summary["listingId"] == listing_id
    assert ROOM_POSITIONS.isdisjoint(detail) and ROOM_POSITIONS.isdisjoint(summary)
    return detail


def scoped(config, token):
    buyer, buyer_id = register("Campus Room Buyer", token)
    seller, seller_id = register("Campus Room Seller", token)
    staff = Client(SCOPE)
    staff.demo("moderator")
    db(config, f"""
        INSERT INTO membership(account_id,community_id,status,evidence_class,evidence_source,issued_at,expires_at)
        SELECT a.id, c.id, 'active','demo_affiliation','synthetic_fixture',
               clock_timestamp()-interval '2 days', clock_timestamp()+interval '3 days'
        FROM (VALUES ('{UUID(buyer_id)}'::uuid),('{UUID(seller_id)}'::uuid)) a(id)
        CROSS JOIN (VALUES ('{CAMPUS}'::uuid),('{OTHER_CAMPUS}'::uuid)) c(id);
        SELECT to_jsonb(true);
    """)
    title = "Restricted room smoke " + token
    listing = campus_listing(seller, staff, title)
    source = (ROOT / "deploy/next/fixtures/lamp.jpg").read_bytes()
    path, _ = room_path(listing, buyer)
    assert_room_title(buyer, path, title, listing_id=listing["id"])
    photo = seller.call("POST", path + "/media", upload=source)
    image = message(seller, path, "Synthetic private campus content", attachment=photo["id"])
    asset = path + "/media/" + photo["id"]
    media(buyer, asset, 206, range_="bytes=0-7")
    assert rows(buyer, path)["messages"][0]["id"] == image["id"]
    assert acknowledge(buyer, path, image["id"])["unreadCount"] == 0
    reply = message(buyer, path, "Synthetic campus reply")
    assert rows(seller, path)["messages"][0]["id"] == reply["id"]
    assert acknowledge(seller, path, reply["id"])["unreadCount"] == 0
    trade = accept(seller, propose(buyer, listing, 3500))
    assert_room_title(buyer, path, title)
    trade_path = "/me/trades/" + trade["tradeId"]
    assert buyer.call("GET", trade_path)["snapshot"]["title"] == title
    unseen = message(seller, path, "Unseen campus follow-up")
    before = sync(buyer)["cursor"]
    with Live(buyer) as live:
        db(config, f"""
            UPDATE membership SET expires_at=clock_timestamp()-interval '1 second'
            WHERE account_id='{UUID(buyer_id)}' AND community_id='{CAMPUS}';
            SELECT to_jsonb(true);
        """)
        live.wait({"close": 1008})
    room = assert_room_title(buyer, path, "Listing conversation")
    assert buyer.call("GET", trade_path)["snapshot"]["title"] == "Reserved item"
    assert "send-message" not in room["allowedActions"] and room["unreadCount"] == 0
    assert room["historyHiddenAt"] is None
    assert rows(buyer, path)["messages"] == []
    media(buyer, asset, 404, range_="bytes=0-7")
    expect_status(403, message, buyer, path, "Expired membership message")
    assert sync(buyer, before)["reset"]
    assert len(rows(seller, path)["messages"]) == 3
    assert db(config, f"SELECT to_jsonb(read_at IS NULL) FROM room_message WHERE id='{UUID(unseen['id'])}'")

    db(config, f"""
        UPDATE membership SET expires_at=clock_timestamp()+interval '3 days'
        WHERE account_id='{UUID(buyer_id)}' AND community_id='{CAMPUS}';
        SELECT to_jsonb(true);
    """)
    assert_room_title(buyer, path, title)
    owner_path = "/studio/listings/" + listing["id"]
    review = staff.call("POST", "/review/listings/" + listing["id"] + "/takedown",
                        {"reason": "Synthetic scope privacy test."}, revision=seller.call("GET", owner_path)["revision"])
    assert review["editorial"] == "removed"
    assert_room_title(buyer, path, "Listing conversation")
    assert_room_title(seller, path, "Listing conversation")
    assert buyer.call("GET", trade_path)["snapshot"]["title"] == "Reserved item"
    assert db(config, f"SELECT snapshot->'title' FROM trade WHERE id='{UUID(trade['tradeId'])}'") == title

    old_title = "Original campus terms " + token
    listing = campus_listing(seller, staff, old_title)
    path, _ = room_path(listing, buyer)
    old_key = str(uuid4())
    staged = seller.call("POST", path + "/media", upload=source, key=old_key)
    linked = seller.call("POST", path + "/media", upload=source)
    old_message = message(seller, path, "Text with an existing campus attachment", attachment=linked["id"])
    old_asset = path + "/media/" + linked["id"]
    media(buyer, old_asset, 206, range_="bytes=0-7")
    accepted = accept(seller, propose(buyer, listing, 3000))
    path = "/rooms/" + accepted["roomId"]
    assert_room_title(buyer, path, old_title)
    trade_path = "/me/trades/" + accepted["tradeId"]
    view = seller.call("GET", trade_path)
    seller.call("POST", f"/trades/{view['id']}/cancel", {}, revision=view["version"])
    owner_path = "/studio/listings/" + listing["id"]
    draft = seller.call("GET", owner_path)
    for photo in draft["photos"]:
        draft = seller.call("DELETE", owner_path + "/photos/" + photo["id"], revision=draft["revision"])
    modified = seller.call("PATCH", owner_path, {"scope": "campus", "communityId": OTHER_CAMPUS,
                                                "title": "New community terms " + token},
                           revision=draft["revision"])
    assert modified["communityId"] == OTHER_CAMPUS and modified["editorial"] == "draft"
    assert_room_title(buyer, path, "Listing conversation")
    assert buyer.call("GET", trade_path)["snapshot"]["title"] == "Reserved item"

    published_title = "Public context " + token
    edited = seller.call("PATCH", owner_path, {"scope": "public", "communityId": None, "title": published_title},
                         revision=modified["revision"])
    edited = seller.call("POST", owner_path + "/photos", revision=edited["revision"], upload=source)
    republished = approve(staff, seller.call("POST", owner_path + "/submit", {}, revision=edited["revision"]))
    db(config, f"""
        UPDATE membership SET expires_at=clock_timestamp()-interval '1 second'
        WHERE account_id='{UUID(buyer_id)}' AND community_id='{CAMPUS}';
        SELECT to_jsonb(true);
    """)
    assert_room_title(buyer, path, published_title, listing_id=republished["id"])
    expect_status(409, seller.call, "POST", path + "/media", upload=source, key=old_key)
    expect_status(422, message, seller, path, attachment=staged["id"])
    media(seller, old_asset, 404, range_="bytes=0-7")
    media(buyer, old_asset, 404, range_="bytes=0-7")
    assert rows(buyer, path)["messages"] == []
    clipped = next(row for row in rows(seller, path)["messages"] if row["id"] == old_message["id"])
    assert clipped["text"] == old_message["text"] and clipped["attachmentId"] is None
    fresh = seller.call("POST", path + "/media", upload=source)
    assert fresh["id"] != staged["id"]
    public_photo = message(seller, path, attachment=fresh["id"])
    media(buyer, path + "/media/" + fresh["id"], 206, range_="bytes=0-7")

    public_before = message(seller, path, "Visible before a campus-only interval")
    start = rows(buyer, path, limit=1)
    assert start["messages"][0]["id"] == public_before["id"] and start["nextBefore"]
    db(config, f"""
        UPDATE membership SET expires_at=clock_timestamp()+interval '3 days'
        WHERE account_id='{UUID(buyer_id)}' AND community_id='{CAMPUS}';
        SELECT to_jsonb(true);
    """)
    publish_scope(seller, staff, listing["id"], source, scope="campus", community=CAMPUS,
                  title="Campus-only interval " + token)
    hidden = [message(seller, path, f"Unseen campus-only message {i}")["id"] for i in range(10)]
    db(config, f"""
        UPDATE membership SET expires_at=clock_timestamp()-interval '1 second'
        WHERE account_id='{UUID(buyer_id)}' AND community_id='{CAMPUS}';
        SELECT to_jsonb(true);
    """)
    publish_scope(seller, staff, listing["id"], source, scope="public", community=None,
                  title="Public again " + token)
    public_after = message(seller, path, "Visible after campus access ends")
    latest = rows(buyer, path, limit=1)
    assert latest["messages"][0]["id"] == public_after["id"]
    assert len(latest["nextBefore"]) == len(start["nextBefore"])
    authorized = [public_after["id"], public_before["id"], public_photo["id"]]
    assert [entry["id"] for entry in rows(buyer, path)["messages"]] == authorized
    assert [entry["id"] for entry in rows(buyer, path, latest["nextBefore"])["messages"]] == authorized[1:]
    assert acknowledge(buyer, path, *hidden)["unreadCount"] == 3
    assert acknowledge(buyer, path, public_before["id"])["unreadCount"] == 2


def main():
    config = settings(SCOPE, demo=True)
    assert db(config, "SELECT to_jsonb(current_database()='ctnext_test' AND demo) FROM instance_realm;")
    token = uuid4().hex[:12]
    activity(config, token)
    reordered_delivery(config, token)
    scoped(config, token)
    print("Verified empty rooms, exact UUID read receipts, receipt race, per-viewer hide and opaque paginated history.")
    print("Verified same-origin multi-tab hinting, actual reordered and retried dispatch, and duplicate-free reconnect catch-up.")
    print("Verified private byte ranges, block, membership expiry, takedown, and rejected attachment re-use after republishing.")
    print("Verified reservation and competing offer notices in a separate recipient-owned Inbox.")


if __name__ == "__main__":
    main()
