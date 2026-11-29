#!/usr/bin/env python3
"""Build and operate only the isolated CampusTrade Next local stack."""
import argparse
import os
from pathlib import Path
import secrets
import subprocess
import sys
import time
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[2]
COMPOSE = ROOT / "deploy/next/compose.yaml"


def settings(scope, demo=False, create=False):
    path = ROOT / f".env.next-{scope}.local"
    if create and not path.exists():
        values = {name: secrets.token_hex(24) for name in (
            "CTNEXT_DB_BOOTSTRAP_PASSWORD", "CTNEXT_MIGRATION_PASSWORD", "CTNEXT_APP_PASSWORD",
            "CTNEXT_S3_ACCESS_KEY", "CTNEXT_S3_SECRET_KEY", "CTNEXT_DEMO_PASSWORD")}
        values["CTNEXT_DEMO"] = str(demo).lower()
        with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as file:
            file.writelines(f"{key}={value}\n" for key, value in values.items())
    if not path.is_file():
        raise SystemExit(f"Run stack.py up {scope} first.")
    if path.is_symlink() or path.stat().st_mode & 0o077:
        raise SystemExit(f"Use a private regular file (mode 0600) for {path.name}.")
    fields = {}
    for line in path.read_text().splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        key, _, value = line.partition("=")
        if key.startswith("CTNEXT_"):
            fields[key] = value
    if demo and fields.get("CTNEXT_DEMO") != "true":
        raise SystemExit("This resource set is not a synthetic demo instance.")
    port = 15173 if scope == "dev" else 25173
    fields.update(CTNEXT_DATABASE=f"ctnext_{scope}", CTNEXT_BUCKET=f"ctnext-{scope}-media",
                  CTNEXT_SCOPE=scope, CTNEXT_ORIGIN=f"http://127.0.0.1:{port}", CTNEXT_EDGE_PORT=str(port))
    return fields


def compose(scope, values, *args, **options):
    # Explicit allowlist avoids inheriting COMPOSE_FILE, service endpoints or credentials.
    env = {key: os.environ[key] for key in ("PATH", "HOME", "TMPDIR") if key in os.environ}
    env.update(values)
    return subprocess.run(["docker", "compose", "--env-file", os.devnull, "-p", f"ctnext-{scope}",
                           "-f", str(COMPOSE), *args], env=env, check=True, **options)


def build():
    subprocess.run([str(ROOT / "backend/mvnw"), "-B", "-ntp", "-f", "next/pom.xml", "package"],
                   cwd=ROOT / "backend", check=True)
    web = ROOT / "frontend"
    subprocess.run([str(web / "node_modules/.bin/tsc"), "-p", "tsconfig.next.json"], cwd=web, check=True)
    subprocess.run([str(web / "node_modules/.bin/vite"), "build", "next", "--config", "vite.config.ts",
                    "--mode", "next"], cwd=web, check=True)


def wait_ready(origin):
    for _ in range(100):
        try:
            with urllib.request.urlopen(origin + "/api/v2/health", timeout=2) as reply:
                if reply.status == 200 and b"campustrade-next" in reply.read():
                    return
        except (OSError, urllib.error.HTTPError):
            pass
        time.sleep(1)
    raise SystemExit("Next did not become ready. Inspect the dedicated api and migrate logs.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["build", "up", "services", "stop", "status", "seed"])
    parser.add_argument("scope", choices=["dev", "test"])
    parser.add_argument("--demo", action="store_true", help="Initialize a synthetic-only local instance.")
    parser.add_argument("--built", action="store_true", help="Use already packaged Java and web assets.")
    args = parser.parse_args()
    if args.action == "build":
        build()
        return
    values = settings(args.scope, args.demo, args.action in {"up", "services"})
    if args.action == "services":
        compose(args.scope, values, "up", "-d", "db", "objects")
    elif args.action == "up":
        if not args.built:
            build()
        compose(args.scope, values, "build", "api", "edge")
        compose(args.scope, values, "up", "-d")
        wait_ready(values["CTNEXT_ORIGIN"])
        if values["CTNEXT_DEMO"] == "true":
            seed(args.scope)
        print("CampusTrade Next:", values["CTNEXT_ORIGIN"])
    elif args.action == "seed":
        if values["CTNEXT_DEMO"] != "true":
            raise SystemExit("Seeding requires a synthetic-only resource set.")
        seed(args.scope)
    elif args.action == "stop":
        compose(args.scope, values, "stop")
    else:
        compose(args.scope, values, "ps", "-a")


def seed(scope):
    subprocess.run([sys.executable, str(ROOT / "scripts/next/seed.py"), scope], check=True)


if __name__ == "__main__":
    main()
