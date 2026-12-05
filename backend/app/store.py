"""In-memory session store (MVP: no database, no auth).

A session holds the confirmed twin and the module runs made on it. Nothing is written to
disk. A session may hold its room photo in memory until its reconstruction job ends (then
it is dropped). The store is bounded: when it is full, the least recently used session
is dropped, photo included.
"""

from __future__ import annotations

import copy
import secrets
import threading
from collections import OrderedDict
from dataclasses import dataclass, field
from typing import Any

from app.photos import Photo

MAX_SESSIONS = 200
MAX_RUNS_PER_SESSION = 50


def new_session_id() -> str:
    return f"sess_{secrets.token_hex(8)}"


@dataclass
class Session:
    session_id: str
    twin: dict[str, Any] | None = None
    runs: OrderedDict[str, dict[str, Any]] = field(default_factory=OrderedDict)
    # The room photo, in memory only, for this session's reconstruction (contract v1.1).
    photo: Photo | None = None
    job_id: str | None = None


class SessionStore:
    def __init__(self, max_sessions: int = MAX_SESSIONS) -> None:
        self._sessions: OrderedDict[str, Session] = OrderedDict()
        self._lock = threading.Lock()
        self._max = max_sessions

    def _touch(self, session: Session) -> Session:
        self._sessions.move_to_end(session.session_id)
        while len(self._sessions) > self._max:
            self._sessions.popitem(last=False)
        return session

    def get(self, session_id: str) -> Session | None:
        with self._lock:
            session = self._sessions.get(session_id)
            return self._touch(session) if session else None

    def put_twin(self, session_id: str, twin: dict[str, Any]) -> Session:
        with self._lock:
            session = self._sessions.get(session_id) or Session(session_id)
            session.twin = copy.deepcopy(twin)
            self._sessions[session_id] = session
            return self._touch(session)

    def twin(self, session_id: str) -> dict[str, Any] | None:
        session = self.get(session_id)
        return copy.deepcopy(session.twin) if session and session.twin else None

    def add_run(self, session_id: str, run: dict[str, Any]) -> None:
        with self._lock:
            session = self._sessions.get(session_id)
            if session is None:
                return
            session.runs[run["runId"]] = copy.deepcopy(run)
            session.runs.move_to_end(run["runId"])
            while len(session.runs) > MAX_RUNS_PER_SESSION:
                session.runs.popitem(last=False)

    def set_photo(self, session_id: str, photo: Photo | None) -> None:
        """Hold a new photo (or drop it with ``None``); a new photo starts a fresh job."""
        with self._lock:
            session = self._sessions.get(session_id)
            if session is not None:
                session.photo = photo
                if photo is not None:
                    session.job_id = None

    def set_job(self, session_id: str, job_id: str) -> None:
        with self._lock:
            session = self._sessions.get(session_id)
            if session is not None:
                session.job_id = job_id

    def run(self, session_id: str, run_id: str) -> dict[str, Any] | None:
        session = self.get(session_id)
        if session is None or run_id not in session.runs:
            return None
        return copy.deepcopy(session.runs[run_id])
