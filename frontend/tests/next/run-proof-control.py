"""Create and remove one browser acceptance marker in the isolated synthetic database."""

import argparse
import json
from pathlib import Path
import subprocess
import sys
from uuid import UUID

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "scripts" / "next"))
from stack import compose, settings

GUARD = """
BEGIN;
DO $realm$
BEGIN
    IF current_database() <> 'ctnext_test'
       OR NOT EXISTS (SELECT FROM instance_realm WHERE singleton AND demo) THEN
        RAISE EXCEPTION 'Browser proof requires the dedicated synthetic test database';
    END IF;
END;
$realm$;
"""

COMMANDS = {
    "create": """
        INSERT INTO community(id, name, kind, demo)
        VALUES (:'proof_id'::uuid, :'proof_name', 'local_association', true)
        RETURNING id;
    """,
    "delete": """
        DELETE FROM community
        WHERE id = :'proof_id'::uuid AND name = :'proof_name'
          AND kind = 'local_association' AND demo
        RETURNING id;
    """,
}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("operation", choices=COMMANDS)
    parser.add_argument("run_id", type=UUID)
    args = parser.parse_args()

    proof_id = str(args.run_id)
    name = "ZZ Browser acceptance run " + proof_id
    values = settings("test", demo=True)
    try:
        result = compose(
            "test", values, "exec", "-T", "db", "psql", "-XqAt",
            "-U", "postgres", "-d", values["CTNEXT_DATABASE"],
            "-v", "ON_ERROR_STOP=1", "-v", "proof_id=" + proof_id,
            "-v", "proof_name=" + name,
            input=GUARD + COMMANDS[args.operation] + "\nCOMMIT;\n",
            capture_output=True, text=True,
        )
    except (OSError, subprocess.CalledProcessError):
        raise SystemExit("Browser proof control failed. Check that the isolated synthetic test database is running.") from None

    if result.stdout.strip() != proof_id:
        raise SystemExit("Browser proof control did not confirm the exact challenge row.")
    print(json.dumps({"id": proof_id, "name": name, "kind": "local_association", "demo": True}))


if __name__ == "__main__":
    main()
