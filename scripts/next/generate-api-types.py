"""Generate Next browser wire types from the versioned OpenAPI contracts."""

import argparse
import json
from pathlib import Path
import re


ROOT = Path(__file__).resolve().parents[2]
CONTRACTS = ROOT / "docs/api"
FRONTEND = ROOT / "frontend/next"


def validate_parameters(document):
    components = document["components"].get("parameters", {})
    for path, operations in document["paths"].items():
        for method, operation in operations.items():
            if method not in ("get", "post", "put", "patch", "delete", "options", "head", "trace"):
                continue
            effective = set()
            for group in (operations.get("parameters", []), operation.get("parameters", [])):
                fields = []
                for parameter in group:
                    if "$ref" in parameter:
                        parameter = components[parameter["$ref"].split("/")[-1]]
                    fields.append((parameter["in"], parameter["name"]))
                if len(fields) != len(set(fields)):
                    raise ValueError(f"Duplicate OpenAPI parameter for {method.upper()} {path}")
                effective.update(fields)
            path_names = {name for place, name in effective if place == "path"}
            if path_names != set(re.findall(r"{([^}]+)}", path)):
                raise ValueError(f"Invalid OpenAPI parameters for {method.upper()} {path}")


def wire_type(schema):
    if "$ref" in schema:
        return schema["$ref"].removeprefix("#/components/schemas/")
    if "enum" in schema:
        return " | ".join(json.dumps(value) for value in schema["enum"])
    if "anyOf" in schema:
        return " | ".join(wire_type(item) for item in schema["anyOf"])
    kind = schema["type"]
    if isinstance(kind, list):
        return " | ".join(wire_type({**schema, "type": entry}) for entry in kind)
    if kind == "array":
        return "Array<" + wire_type(schema["items"]) + ">"
    if kind == "object":
        fields = []
        for name, field in schema.get("properties", {}).items():
            optional = "" if name in schema.get("required", []) else "?"
            fields.append(f"  {name}{optional}: {wire_type(field)}")
        return "{\n" + "\n".join(fields) + "\n}" if fields else "Record<string, never>"
    return {"string": "string", "boolean": "boolean", "integer": "number", "number": "number", "null": "null"}[kind]


def generate(contract, area, check):
    document = json.loads(contract.read_text())
    validate_parameters(document)
    lines = [f"// Generated from docs/api/{contract.name} by scripts/next/generate-api-types.py."]
    for name, schema in document["components"]["schemas"].items():
        lines.append("export type " + name + " = " + wire_type(schema))
    content = "\n\n".join(lines) + "\n"
    target = FRONTEND / f"{area}-wire.generated.ts"
    if not target.exists() or target.read_text() != content:
        if check:
            raise SystemExit(f"{area} wire types differ from {contract.name}. Run generate-api-types.py --area {area}.")
        target.write_text(content)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--area", help="Generate or check just this contract, for example trade.")
    args = parser.parse_args()
    contracts = {}
    for path in sorted(CONTRACTS.glob("next-*-v2.json")):
        match = re.fullmatch(r"next-([a-z0-9]+(?:-[a-z0-9]+)*)-v2\.json", path.name)
        if match:
            contracts[match[1]] = path
    if "trade" not in contracts:
        raise SystemExit("Missing the shared Next trade and communication OpenAPI contract.")
    if args.area and args.area not in contracts:
        parser.error("Unknown contract area. Available: " + ", ".join(contracts))
    for area, path in contracts.items():
        if not args.area or args.area == area:
            generate(path, area, args.check)
    if args.check and not args.area:
        for target in FRONTEND.glob("*-wire.generated.ts"):
            if target.name.removesuffix("-wire.generated.ts") not in contracts:
                raise SystemExit(f"Missing the OpenAPI contract for {target.name}.")


if __name__ == "__main__":
    main()
