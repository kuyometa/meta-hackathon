"""Record Glimmer output offline in a Glimmer window on Computer 1 (#28, #13).

Start llama-server, run one of these, then stop the server and free VRAM::

    python -m app.agent.record analysis --twin twin.json --run run.json
    python -m app.agent.record attributes --objects room-analysis.json

``--twin`` / ``--run`` are JSON files saved from the API (``GET /rooms/{id}`` and the
``/modules/earthquake/run`` response); without them the contract demo fixtures are used.
Output is validated before it is written, to ``GLIMMER_RECORDINGS_DIR`` (default
``DATA_DIR/glimmer``, git-ignored). The API then serves an analysis as
``muse_glimmer`` / ``cached`` for a run that matches the recorded one. Nothing here runs
in the API process or in tests against a real server.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path
from typing import Any

from app.adapters.glimmer import GlimmerAttributeModel, GlimmerClient
from app.agent.recordings import RecordingStore, run_key
from app.agent.runtime import AgentUnavailable, glimmer_payload
from app.attributes import estimate
from app.config import Settings, get_settings
from app.contracts import fixture


def _load(path: str | None, default: str) -> dict[str, Any]:
    if path is None:
        return fixture(default)
    return json.loads(Path(path).read_text(encoding="utf-8"))


def _client(settings: Settings, max_tokens: int) -> GlimmerClient:
    if not settings.glimmer_enabled:
        raise SystemExit("Set GLIMMER_BASE_URL and GLIMMER_MODEL first.")
    return GlimmerClient(
        settings.glimmer_base_url or "", settings.glimmer_model or "", max_tokens=max_tokens
    )


def record_analysis(args: argparse.Namespace, settings: Settings) -> int:
    twin = _load(args.twin, "demo-room")
    run = _load(args.run, "earthquake.run")
    client = _client(settings, args.max_tokens)
    try:
        payload, latency = glimmer_payload(
            client, twin, run, timeout_s=args.timeout, max_tokens=args.max_tokens
        )
    except AgentUnavailable as exc:
        print(f"FAILED: {exc}", file=sys.stderr)
        return 1
    meta = {"latencyMs": latency, "model": client.model, "runId": run["runId"]}
    path = RecordingStore(settings.recordings_dir).save(run, payload, meta)
    print(f"OK analysis runKey={run_key(run)[:12]} latency={latency / 1000:.1f}s -> {path}")
    return 0


def record_attributes(args: argparse.Namespace, settings: Settings) -> int:
    objects = _load(args.objects, "room-analysis.demo")["objects"]
    client = _client(settings, args.max_tokens)
    model = GlimmerAttributeModel(client)
    started = time.perf_counter()
    result = estimate(objects, model=model, timeout_s=args.timeout)
    run = result.model_run
    if run["status"] != "ok":
        print(f"FAILED: glimmer-attributes status {run['status']}: {result.warnings}")
        return 1
    out = settings.recordings_dir / "attributes.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    record = {
        "latencyMs": round((time.perf_counter() - started) * 1000),
        "model": client.model,
        "modelRun": {**run, "status": "cached"},
        "objects": result.objects,
    }
    out.write_text(json.dumps(record, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"OK attributes objects={len(result.objects)} -> {out}")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.agent.record")
    sub = parser.add_subparsers(dest="what", required=True)
    for name in ("analysis", "attributes"):
        p = sub.add_parser(name)
        p.add_argument("--timeout", type=float, default=None, help="seconds (default 600)")
        p.add_argument("--max-tokens", type=int, default=3000)
    sub.choices["analysis"].add_argument("--twin")
    sub.choices["analysis"].add_argument("--run")
    sub.choices["attributes"].add_argument("--objects")
    args = parser.parse_args(argv)
    settings = get_settings()
    args.timeout = args.timeout or settings.glimmer_record_timeout_s
    if args.what == "analysis":
        return record_analysis(args, settings)
    return record_attributes(args, settings)


if __name__ == "__main__":
    raise SystemExit(main())
