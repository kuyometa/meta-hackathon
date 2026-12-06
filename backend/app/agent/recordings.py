"""Recorded Glimmer analyses, served as ``source: muse_glimmer``, ``modelRun.status: cached``.

Glimmer runs on Computer 1 only in short offline windows (#13, #28). Each window records
a validated analysis for one run. The API serves a recording only when the run it is
asked about **matches** the recorded run (same module, scenario, interventions, events,
findings and verifier status), so a recording is never shown for a different result.
Recordings live in ``DATA_DIR`` (git-ignored), or in a hand-off folder.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.agent import output
from app.agent.runtime import PROVIDER, context, envelope

log = logging.getLogger(__name__)

_KEY = re.compile(r"^[0-9a-f]{64}$")


def run_key(run: dict[str, Any]) -> str:
    """Identity of a run's result, independent of its runId and of when it was served."""
    content = {
        "moduleId": run["moduleId"],
        "engine": run.get("engine"),
        "scenario": run.get("scenario"),
        "interventions": run.get("interventions", []),
        "events": [
            [e["objectId"], e["event"], e.get("targetId"), e.get("severity")]
            for e in run.get("events", [])
        ],
        "findings": [[f["objectId"], f["rule"]] for f in run.get("findings", [])],
        "verification": sorted([v["objectId"], v["status"]] for v in run.get("verification") or []),
        "blockedRoutes": sorted((run.get("summary") or {}).get("blockedRoutes", [])),
    }
    blob = json.dumps(content, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()


class RecordingStore:
    """Recordings in ``directory`` (written here), plus read-only hand-off folders.

    A hand-off folder (e.g. ``contracts/fixtures/demo-v3/agent/``, #160) has an
    ``index.json`` listing ``{runId, runKey, file}``; its records are looked up by runKey.
    A local recording for the same run wins.
    """

    def __init__(self, directory: Path, handoffs: list[Path] | None = None) -> None:
        self._dir = directory
        self._handoff: dict[str, Path] = {}
        for folder in handoffs or []:
            index = folder / "index.json"
            if not index.is_file():
                continue
            for entry in json.loads(index.read_text(encoding="utf-8")).get("recordings", []):
                if _KEY.match(entry.get("runKey", "")) and "/" not in entry["file"]:
                    self._handoff.setdefault(entry["runKey"], folder / entry["file"])

    def _path(self, key: str) -> Path:
        if not _KEY.match(key):
            raise ValueError("invalid recording key")
        return self._dir / f"analysis.{key}.json"

    def save(self, run: dict[str, Any], payload: dict[str, Any], meta: dict[str, Any]) -> Path:
        key = run_key(run)
        record = {
            "runKey": key,
            "moduleId": run["moduleId"],
            "recordedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            **meta,
            "payload": payload,
        }
        self._dir.mkdir(parents=True, exist_ok=True)
        path = self._path(key)
        path.write_text(json.dumps(record, indent=2, ensure_ascii=False), encoding="utf-8")
        return path

    def serve(self, twin: dict[str, Any], run: dict[str, Any]) -> dict[str, Any] | None:
        """The recorded analysis for this run, re-checked against it, or ``None``."""
        key = run_key(run)
        path = self._path(key)
        if not path.is_file():
            path = self._handoff.get(key, path)
        if not path.is_file():
            return None
        try:
            record = json.loads(path.read_text(encoding="utf-8"))
            ctx = context(twin, run)
            # Re-validate: the room may have changed ids since the recording was made.
            checked = output.parse(json.dumps(_model_part(record["payload"])), ctx)
        except (OSError, ValueError, KeyError) as exc:
            log.warning("ignoring Glimmer recording %s: %s", path.name, exc)
            return None
        model_run = {
            "provider": PROVIDER,
            "status": "cached",
            "latencyMs": record.get("latencyMs"),
        }
        return envelope(twin, run, output.to_payload(checked, ctx), model_run)


def _model_part(payload: dict[str, Any]) -> dict[str, Any]:
    """Strip the server-added fields so the model part can be re-validated as is."""
    return {
        "headline": payload["headline"],
        "observations": [
            {k: v for k, v in o.items() if k != "verification"} for o in payload["observations"]
        ],
        "recommendations": [
            {k: v for k, v in r.items() if k != "id"} for r in payload["recommendations"]
        ],
        "followUpQuestion": payload.get("followUpQuestion"),
    }
