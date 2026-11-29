"""Cookie-and-CSRF client for the explicit, loopback-only synthetic Next fixture."""
from http.cookiejar import CookieJar
import json
from urllib.error import HTTPError
from urllib.request import build_opener, HTTPCookieProcessor, Request
from uuid import uuid4


class Client:
    def __init__(self, scope):
        if scope not in ("dev", "test"):
            raise ValueError("A Next resource scope is required.")
        self.origin = "http://127.0.0.1:" + ("15173" if scope == "dev" else "25173")
        self.opener = build_opener(HTTPCookieProcessor(CookieJar()))
        self.csrf = self.call("GET", "/session")["csrfToken"]

    def call(self, method, path, body=None, *, revision=None, key=None, upload=None):
        headers = {"Accept": "application/json", "Origin": self.origin}
        data = None
        if method != "GET":
            headers.update({"X-CSRF-Token": self.csrf, "Idempotency-Key": key or str(uuid4())})
        if revision is not None:
            headers["If-Match"] = f'"{revision}"'
        if upload:
            boundary = "ctnext-" + uuid4().hex
            headers["Content-Type"] = f"multipart/form-data; boundary={boundary}"
            data = (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="fixture.jpg"\r\n'
                    'Content-Type: image/jpeg\r\n\r\n').encode() + upload + f"\r\n--{boundary}--\r\n".encode()
        elif body is not None:
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        request = Request(self.origin + "/api/v2" + path, data=data, headers=headers, method=method)
        try:
            with self.opener.open(request, timeout=20) as response:
                raw = response.read()
                return json.loads(raw) if raw else None
        except HTTPError as error:
            try:
                problem = json.loads(error.read(1024))
                reason = problem.get("detail") or problem.get("message") or problem.get("error")
            except ValueError:
                reason = None
            raise RuntimeError(f"{method} {path}: HTTP {error.code}, {reason or error.reason}") from None

    def demo(self, role):
        reply = self.call("POST", "/session/demo", {"role": role})
        self.csrf = reply["csrfToken"]
        return reply
