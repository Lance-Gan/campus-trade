"""Render both Next resource sets with dummy settings, without contacting a daemon."""
import json
import os
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[2]
COMPOSE = ROOT / "deploy/next/compose.yaml"


def inspect(scope):
    project = f"ctnext-{scope}"
    database = f"ctnext_{scope}"
    bucket = f"{project}-media"
    env = {
        "PATH": os.environ["PATH"], "HOME": os.environ["HOME"],
        "CTNEXT_DATABASE": database, "CTNEXT_BUCKET": bucket,
        "CTNEXT_DB_BOOTSTRAP_PASSWORD": "config-validation-only",
        "CTNEXT_S3_ACCESS_KEY": "config-validation-only",
        "CTNEXT_S3_SECRET_KEY": "config-validation-only",
    }
    result = subprocess.run(["docker", "compose", "--env-file", os.devnull, "-p", project,
                             "-f", str(COMPOSE), "config", "--format", "json"],
                            env=env, check=True, text=True, capture_output=True)
    manifest = json.loads(result.stdout)
    assert manifest["name"] == project
    assert set(manifest["services"]) == {"db", "objects"}
    assert manifest["services"]["db"]["environment"]["POSTGRES_DB"] == database
    assert manifest["services"]["objects"]["environment"]["S3_BUCKET"] == bucket
    assert manifest["networks"]["default"]["internal"] is True
    assert manifest["networks"]["default"]["name"] == f"{project}_default"
    assert set(manifest["volumes"]) == {"db", "objects"}
    for name, volume in manifest["volumes"].items():
        assert volume["name"] == f"{project}_{name}" and not volume.get("external")
    for name, service in manifest["services"].items():
        assert not any(service.get(key) for key in ("ports", "container_name", "network_mode"))
        assert set(service["networks"]) == {"default"}
        assert len(service["volumes"]) == 1
        mount = service["volumes"][0]
        assert mount["type"] == "volume" and mount["source"] == name
    return {database, bucket, manifest["networks"]["default"]["name"],
            *(volume["name"] for volume in manifest["volumes"].values())}


if __name__ == "__main__":
    assert inspect("dev").isdisjoint(inspect("test"))
    print("Two disjoint namespaces, private networks, dedicated DB/buckets, no host ports or bind mounts.")
