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
from app.agent.output import output_schema
from app.agent.recordings import RecordingStore, run_key
from app.agent.runtime import SYSTEM, AgentUnavailable, build_prompt, glimmer_payload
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
    if args.dry_run:
        return _dry_run(twin, run, args.max_tokens)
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


def _dry_run(twin: dict[str, Any], run: dict[str, Any], max_tokens: int) -> int:
    """Size of the exact analysis request, without calling Glimmer (plan a window on it)."""
    prompt = build_prompt(twin, run)
    schema = json.dumps(output_schema(), separators=(",", ":"))
    chars = len(SYSTEM) + len(prompt)
    print(
        f"runKey={run_key(run)[:12]} prompt chars={chars} (~{chars // 4} tokens), "
        f"schema chars={len(schema)}, max_tokens={max_tokens} "
        f"(~{max_tokens / 3.7 / 60:.1f} min at 3.7 tok/s worst case)"
    )
    return 0


def record_attributes(args: argparse.Namespace, settings: Settings) -> int:
    """Record attribute estimates in batches; every good batch is saved at once.

    At ~3.7 tok/s one call for a whole room does not fit in a Glimmer window, so objects
    are sent ``--batch-size`` at a time. Results are merged into ``attributes.json`` by
    object id after each batch, and objects already recorded are skipped on the next run,
    so a window that closes mid-way loses at most the batch in flight.
    """
    objects = _load(args.objects, "room-analysis.demo")["objects"]
    client = _client(settings, args.max_tokens)
    model = GlimmerAttributeModel(client)
    out = settings.recordings_dir / "attributes.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    record = json.loads(out.read_text("utf-8")) if out.is_file() else {"objects": []}
    done = {o["id"] for o in record["objects"]}
    todo = [o for o in objects if o["id"] not in done]
    size = max(1, args.batch_size)
    failed = 0
    for i in range(0, len(todo), size):
        batch = todo[i : i + size]
        started = time.perf_counter()
        result = estimate(batch, model=model, timeout_s=args.timeout)
        latency = round((time.perf_counter() - started) * 1000)
        ids = ", ".join(o["id"] for o in batch)
        if result.model_run["status"] != "ok":
            failed += len(batch)
            print(f"FAILED batch [{ids}] after {latency / 1000:.0f}s: {result.warnings}")
            continue
        record["objects"] = record["objects"] + result.objects  # todo excludes done ids
        done.update(o["id"] for o in batch)
        record["model"] = client.model
        record["modelRun"] = {**result.model_run, "status": "cached"}
        record.setdefault("batches", []).append(
            {"ids": [o["id"] for o in batch], "latencyMs": latency}
        )
        out.write_text(json.dumps(record, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"OK batch [{ids}] in {latency / 1000:.0f}s -> {out}")
    missing = [o["id"] for o in objects if o["id"] not in done]
    print(f"recorded {len(objects) - len(missing)}/{len(objects)}; missing: {missing or 'none'}")
    return 0 if not missing else 1


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.agent.record")
    sub = parser.add_subparsers(dest="what", required=True)
    for name in ("analysis", "attributes"):
        p = sub.add_parser(name)
        p.add_argument("--timeout", type=float, default=None, help="seconds (default 600)")
        p.add_argument("--max-tokens", type=int, default=2000)
    sub.choices["analysis"].add_argument("--twin")
    sub.choices["analysis"].add_argument("--run")
    sub.choices["analysis"].add_argument(
        "--dry-run", action="store_true", help="print the request size; no model call"
    )
    sub.choices["attributes"].add_argument("--objects")
    sub.choices["attributes"].add_argument(
        "--batch-size", type=int, default=3, help="objects per Glimmer call (default 3)"
    )
    args = parser.parse_args(argv)
    settings = get_settings()
    args.timeout = args.timeout or settings.glimmer_record_timeout_s
    if args.what == "analysis":
        return record_analysis(args, settings)
    return record_attributes(args, settings)


if __name__ == "__main__":
    raise SystemExit(main())
