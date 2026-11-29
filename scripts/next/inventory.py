"""Catalog the resolved Next build and its isolated local Compose images."""
import argparse
from collections import Counter
import json
import os
from pathlib import Path
import subprocess
import tempfile

from stack import ROOT, compose, settings

SCANNER = "anchore/syft:v1.30.0@sha256:bd5357d2cd087f03af748dac24df48bfbc1723080d78f75f69aca1f2d429060e"
SERVICES = ("db", "objects", "api", "edge")


def save_bom(destination, contents):
    bom = json.loads(contents)
    if bom.get("bomFormat") != "CycloneDX":
        raise ValueError(f"Expected a CycloneDX inventory for {destination.stem}.")
    with tempfile.NamedTemporaryFile(dir=destination.parent, delete=False) as file:
        temporary = Path(file.name)
        file.write(contents)
    temporary.replace(destination)
    components = bom.get("components", [])
    licenses = Counter()
    missing = 0
    for item in components:
        classifications = []
        for entry in item.get("licenses", []):
            details = entry.get("license", {})
            value = entry.get("expression") or details.get("id") or details.get("name")
            if value:
                classifications.append(value)
        licenses.update(classifications)
        missing += not classifications
    print(json.dumps({"artifact": destination.stem, "components": len(components),
                      "withoutDeclaredLicense": missing, "licenses": dict(licenses)}, sort_keys=True), flush=True)


def catalog_packages(destination):
    backend = ROOT / "backend"
    with tempfile.TemporaryDirectory(dir=destination) as temporary:
        subprocess.run([str(backend / "mvnw"), "-B", "-ntp", "-f", "next/pom.xml",
                        "-DincludeTestScope=true", "-DoutputFormat=json", f"-DoutputDirectory={temporary}",
                        "org.cyclonedx:cyclonedx-maven-plugin:2.9.1:makeAggregateBom"], cwd=backend, check=True)
        save_bom(destination / "maven.json", (Path(temporary) / "bom.json").read_bytes())
    npm_bom = subprocess.check_output(["npm", "sbom", "--package-lock-only", "--sbom-format=cyclonedx"],
                                      cwd=ROOT / "frontend")
    save_bom(destination / "npm.json", npm_bom)


def catalog_images(destination, scope, services):
    values = settings(scope)
    docker_env = {key: os.environ[key] for key in ("PATH", "HOME", "TMPDIR") if key in os.environ}
    identities = {}
    for service in services:
        container = compose(scope, values, "ps", "-q", service, text=True, capture_output=True).stdout.strip()
        if not container:
            raise ValueError(f"Start {service} in the selected Next stack before inventory.")
        image = subprocess.check_output(["docker", "inspect", "--format", "{{.Image}}", container],
                                        env=docker_env, text=True).strip()
        metadata = subprocess.check_output(["docker", "image", "inspect", "--format",
                                            '{"id":{{json .Id}},"repoDigests":{{json .RepoDigests}},'
                                            '"os":{{json .Os}},"architecture":{{json .Architecture}}}', image],
                                           env=docker_env)
        identities[service] = json.loads(metadata)
        with tempfile.TemporaryDirectory(prefix="ctnext-image-") as temporary:
            archive = Path(temporary) / "image.tar"
            subprocess.run(["docker", "image", "save", "-o", str(archive), image], env=docker_env, check=True)
            bom = subprocess.check_output(["docker", "run", "--rm", "--pull", "never", "--network", "none",
                                           "--read-only", "--tmpfs", "/tmp", "-e", "SYFT_CHECK_FOR_APP_UPDATE=false",
                                           "-e", "XDG_CACHE_HOME=/tmp",
                                           "--mount", f"type=bind,src={archive.resolve()},dst=/input.tar,readonly",
                                           SCANNER, "scan", "docker-archive:/input.tar", "-o", "cyclonedx-json"],
                                          env=docker_env)
        save_bom(destination / f"{service}.json", bom)
    manifest = "images.json" if services == SERVICES else f"image-{services[0]}.json"
    (destination / manifest).write_text(json.dumps(identities, indent=2, sort_keys=True) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scope", choices=["dev", "test"])
    parser.add_argument("destination", type=Path)
    parser.add_argument("--part", choices=["all", "packages", "images"], default="all")
    parser.add_argument("--service", choices=SERVICES, help="Catalog one image with --part images.")
    args = parser.parse_args()
    if args.service and args.part != "images":
        parser.error("--service requires --part images")
    destination = args.destination.resolve()
    destination.mkdir(parents=True, exist_ok=True)
    if args.part != "images":
        catalog_packages(destination)
    if args.part != "packages":
        catalog_images(destination, args.scope, (args.service,) if args.service else SERVICES)
