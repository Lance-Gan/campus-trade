"""Generate the browser's trade and messaging wire types from the versioned OpenAPI document."""

import argparse
import json
from pathlib import Path
import re


ROOT = Path(__file__).resolve().parents[2]
CONTRACT = ROOT / "docs/api/next-trade-v2.json"
TYPES = ROOT / "frontend/next/trade-wire.generated.ts"


def validate_parameters(document):
    components = document["components"]["parameters"]
    for path, operations in document["paths"].items():
        for method, operation in operations.items():
            fields = []
            for parameter in operation.get("parameters", []):
                if "$ref" in parameter:
                    parameter = components[parameter["$ref"].split("/")[-1]]
                fields.append((parameter["in"], parameter["name"]))
            path_names = {name for place, name in fields if place == "path"}
            if len(fields) != len(set(fields)) or path_names != set(re.findall(r"{([^}]+)}", path)):
                raise ValueError(f"Invalid OpenAPI parameters for {method.upper()} {path}")


def wire_type(schema):
    if "$ref" in schema:
        return schema["$ref"].removeprefix("#/components/schemas/")
    if "enum" in schema:
        return " | ".join(json.dumps(value) for value in schema["enum"])
    if "anyOf" in schema:
        return " | ".join(wire_type(item) for item in schema["anyOf"])
    kind = schema["type"]
    if kind == "array":
        return "Array<" + wire_type(schema["items"]) + ">"
    if kind == "object":
        fields = []
        for name, field in schema.get("properties", {}).items():
            optional = "" if name in schema.get("required", []) else "?"
            fields.append(f"  {name}{optional}: {wire_type(field)}")
        return "{\n" + "\n".join(fields) + "\n}" if fields else "Record<string, never>"
    return {"string": "string", "boolean": "boolean", "integer": "number", "number": "number", "null": "null"}[kind]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    document = json.loads(CONTRACT.read_text())
    validate_parameters(document)
    lines = ["// Generated from docs/api/next-trade-v2.json by scripts/next/generate-api-types.py."]
    for name, schema in document["components"]["schemas"].items():
        lines.append("export type " + name + " = " + wire_type(schema))
    content = "\n\n".join(lines) + "\n"
    if args.check:
        if not TYPES.exists() or TYPES.read_text() != content:
            raise SystemExit("Trade wire types differ from the OpenAPI document. Run generate-api-types.py.")
    else:
        TYPES.write_text(content)


if __name__ == "__main__":
    main()
