"""In-process reconstruction jobs (contract v1.1 ``reconstruction-job``)."""

from __future__ import annotations

import copy
import secrets
import threading
from collections import OrderedDict
from concurrent.futures import Executor, ThreadPoolExecutor
from typing import Any

MAX_JOBS = 100
MAX_ACTIVE_JOBS = 2


def new_job_id() -> str:
    return f"job_{secrets.token_hex(8)}"


def new_job(session_id: str) -> dict[str, Any]:
    return {
        "apiVersion": "v1",
        "jobId": new_job_id(),
        "sessionId": session_id,
        "status": "queued",
        "stage": "queued",
        "progress": 0.0,
        "objectsTotal": 0,
        "objectsDone": 0,
        "source": "live",
        "modelRun": {"provider": "fal-ai/sam-3", "status": "ok", "latencyMs": None},
        "result": None,
        "error": None,
        "warnings": [],
    }


class JobStore:
    def __init__(self) -> None:
        self._jobs: OrderedDict[str, dict[str, Any]] = OrderedDict()
        self._lock = threading.Lock()

    def add(self, job: dict[str, Any]) -> None:
        with self._lock:
            self._jobs[job["jobId"]] = copy.deepcopy(job)
            while len(self._jobs) > MAX_JOBS:
                self._jobs.popitem(last=False)

    def get(self, job_id: str) -> dict[str, Any] | None:
        with self._lock:
            job = self._jobs.get(job_id)
            return copy.deepcopy(job) if job else None

    def update(self, job_id: str, **fields: Any) -> None:
        with self._lock:
            job = self._jobs.get(job_id)
            if job is not None:
                job.update(copy.deepcopy(fields))

    def active_count(self) -> int:
        with self._lock:
            return sum(j["status"] in {"queued", "running"} for j in self._jobs.values())


def default_executor() -> Executor:
    # One worker: fal jobs run one at a time (cost guard, and SAM 3D takes ~2.5 min).
    return ThreadPoolExecutor(max_workers=1, thread_name_prefix="reconstruct")
