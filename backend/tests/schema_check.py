"""Validate payloads against ``contracts/schemas/`` (draft 2020-12, refs across files)."""

from __future__ import annotations

import json
from functools import lru_cache
from typing import Any

from jsonschema import Draft202012Validator
from referencing import Registry, Resource

from app.contracts import SCHEMAS_DIR


@lru_cache
def _registry() -> Registry:
    resources = []
    for path in SCHEMAS_DIR.glob("*.schema.json"):
        schema = json.loads(path.read_text(encoding="utf-8"))
        resource = Resource.from_contents(schema)
        resources.append((path.name, resource))
        resources.append((schema["$id"], resource))
    return Registry().with_resources(resources)


def errors(payload: Any, schema_name: str) -> list[str]:
    schema = json.loads((SCHEMAS_DIR / f"{schema_name}.schema.json").read_text(encoding="utf-8"))
    validator = Draft202012Validator(schema, registry=_registry())
    return [f"{list(e.absolute_path)}: {e.message}" for e in validator.iter_errors(payload)]


def assert_valid(payload: Any, schema_name: str) -> None:
    problems = errors(payload, schema_name)
    assert not problems, f"{schema_name}: {problems[:5]}"
