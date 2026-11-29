"""Check the chosen private S3 profile with a synthetic object in a disposable service."""
import json
from pathlib import Path
import secrets
import subprocess
import time


def command(*args):
    return subprocess.check_output(args, text=True).strip()


def main():
    root = Path(__file__).resolve().parents[2]
    image_line = next(line for line in (root / "deploy/next/compose.yaml").read_text().splitlines()
                      if "image: chrislusf/seaweedfs:" in line)
    image = image_line.split("image: ", 1)[1].strip()
    access = "ctnext-spike"
    credential = secrets.token_hex(24)
    bucket = "ctnext-test-media"
    container = command("docker", "run", "--rm", "-d", "--label", "org.campustrade.next=storage-spike",
                        "--tmpfs", "/data", "-p", "127.0.0.1::8333",
                        "-e", "AWS_ACCESS_KEY_ID=" + access, "-e", "AWS_SECRET_ACCESS_KEY=" + credential,
                        "-e", "S3_BUCKET=" + bucket, image, "mini", "-dir=/data")
    try:
        port = json.loads(command("docker", "inspect", "--format",
                                  '{{json (index .NetworkSettings.Ports "8333/tcp")}}', container))
        assert port[0]["HostIp"] == "127.0.0.1"
        url = f"http://127.0.0.1:{port[0]['HostPort']}/{bucket}"

        def request(path, *, signed=True, payload=None):
            args = ["curl", "-s", "--max-time", "5", "-w", "\\n%{http_code}"]
            if signed:
                args += ["--aws-sigv4", "aws:amz:us-east-1:s3", "--user", f"{access}:{credential}"]
            if payload is not None:
                args += ["-X", "PUT", "--data-binary", payload]
            response = subprocess.run([*args, url + path], capture_output=True, text=True)
            body, status = response.stdout.rsplit("\n", 1)
            return body, status

        for _ in range(60):
            if request("")[1] == "200":
                break
            time.sleep(1)
        else:
            raise RuntimeError("Isolated S3 bucket did not become ready")
        payload = "synthetic-campus-object"
        assert request("/probe", payload=payload)[1] == "200"
        assert request("/probe") == (payload, "200")
        _, denied = request("/probe", signed=False)
        assert denied in {"401", "403"}
        print(f"S3 signed PUT/GET 200, bytes matched; anonymous GET {denied}; disposable loopback endpoint.")
    finally:
        command("docker", "stop", container)


if __name__ == "__main__":
    main()
