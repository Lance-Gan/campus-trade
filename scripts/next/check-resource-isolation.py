"""Render development and test without credentials, a daemon or existing environment files."""
from pathlib import Path
import json
import os
import subprocess

ROOT = Path(__file__).resolve().parents[2]


def inspect(scope):
    project = f"ctnext-{scope}"
    database = f"ctnext_{scope}"
    bucket = f"{project}-media"
    port = 15173 if scope == "dev" else 25173
    env = {"PATH": os.environ["PATH"], "HOME": os.environ["HOME"], "CTNEXT_SCOPE": scope,
           "CTNEXT_DATABASE": database, "CTNEXT_BUCKET": bucket, "CTNEXT_EDGE_PORT": str(port),
           "CTNEXT_ORIGIN": f"http://127.0.0.1:{port}"}
    for key in ("DB_BOOTSTRAP_PASSWORD", "MIGRATION_PASSWORD", "APP_PASSWORD", "S3_ACCESS_KEY", "S3_SECRET_KEY"):
        env["CTNEXT_" + key] = "render-only"
    result = subprocess.check_output(["docker", "compose", "--env-file", os.devnull, "-p", project,
                                      "-f", str(ROOT / "deploy/next/compose.yaml"), "config", "--format", "json"],
                                     env=env, text=True)
    cfg = json.loads(result)
    services = cfg["services"]
    assert set(services) == {"api", "edge", "db", "objects", "migrate"}
    assert cfg["name"] == project and cfg["networks"]["default"]["internal"]
    assert set(cfg["volumes"]) == {"db", "objects"}
    for name in ("db", "objects"):
        assert cfg["volumes"][name]["name"] == f"{project}_{name}" and not cfg["volumes"][name].get("external")
        mounts = services[name]["volumes"]
        assert len(mounts) == 1 and mounts[0]["type"] == "volume" and mounts[0]["source"] == name
    for name, service in services.items():
        assert "container_name" not in service and not service.get("network_mode")
        assert not any(mount["type"] == "bind" for mount in service.get("volumes", []))
        if name != "edge":
            assert not service.get("ports") and set(service["networks"]) == {"default"}
    assert services["edge"]["ports"][0]["host_ip"] == "127.0.0.1"
    assert services["edge"]["ports"][0]["published"] == str(port)
    assert services["db"]["environment"]["POSTGRES_DB"] == database
    assert services["objects"]["environment"]["S3_BUCKET"] == bucket
    assert {"-s3.port.iceberg=0", "-s3.port.lance=0"} <= set(services["objects"]["command"])
    assert not {"CTNEXT_DB_BOOTSTRAP_PASSWORD", "CTNEXT_MIGRATION_PASSWORD"} & services["api"]["environment"].keys()
    return {database, bucket, str(port), *(v["name"] for v in cfg["volumes"].values()),
            *(v["name"] for v in cfg["networks"].values())}


if __name__ == "__main__":
    assert inspect("dev").isdisjoint(inspect("test"))
    print("Independent DB users, buckets, named resources and loopback edges. Internal services stay private.")
