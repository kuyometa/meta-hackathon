"""Muse Glimmer adapter: the self-hosted llama.cpp server on Computer 1 (ADR-0002, #13).

The server exposes an OpenAI-compatible ``/v1/chat/completions``. It is local and needs no
key. Requests can carry ``response_format: json_schema``; llama.cpp turns the schema into a
grammar, and the backend still validates every reply.

Measured on Computer 1 (#13): ~3.7 tokens/s, so a full analysis takes minutes. Live calls
therefore use a short timeout and fall back; complete answers are recorded offline in
the Glimmer windows and served as cached (see ``app.agent.recordings``).

The served model is text-only (no vision projector is loaded), so an image is never sent.
"""

from __future__ import annotations

from typing import Any

import httpx

CONNECT_TIMEOUT_S = 3.0


class GlimmerError(Exception):
    """Transport, HTTP or reply-shape failure. The message is safe to log."""


class GlimmerClient:
    def __init__(
        self,
        base_url: str,
        model: str,
        *,
        max_tokens: int = 1500,
        http: httpx.Client | None = None,
    ) -> None:
        if not base_url.startswith(("http://", "https://")):
            raise ValueError("GLIMMER_BASE_URL must be an http(s) URL")
        self._url = base_url.rstrip("/") + "/chat/completions"
        self.model = model
        self.max_tokens = max_tokens
        self._http = http or httpx.Client(follow_redirects=False)

    def __repr__(self) -> str:
        return f"GlimmerClient(model={self.model!r})"

    def chat(
        self,
        system: str,
        user: str,
        *,
        timeout_s: float,
        schema: dict[str, Any] | None = None,
        max_tokens: int | None = None,
    ) -> str:
        """One completion; returns the message text. Raises ``GlimmerError`` on any failure."""
        body: dict[str, Any] = {
            "model": self.model,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            "temperature": 0.2,
            "max_tokens": max_tokens or self.max_tokens,
            "stream": False,
            # No hidden reasoning: at ~4 tok/s every thinking token costs time. Glimmer's
            # chat template reads ``reasoning_strength`` and defaults to "high" without it;
            # ``reasoning_effort`` and ``--reasoning-budget 0`` are ignored (#28, measured on
            # Computer 1). llama.cpp passes these to the template; others ignore them.
            "chat_template_kwargs": {"reasoning_strength": "minimal", "enable_thinking": False},
        }
        if schema is not None:
            body["response_format"] = {
                "type": "json_schema",
                "json_schema": {"name": "reply", "strict": True, "schema": schema},
            }
        else:
            body["response_format"] = {"type": "json_object"}
        timeout = httpx.Timeout(timeout_s, connect=min(CONNECT_TIMEOUT_S, timeout_s))
        try:
            response = self._http.post(self._url, json=body, timeout=timeout)
        except httpx.TimeoutException as exc:
            raise GlimmerError("Glimmer timed out") from exc
        except httpx.HTTPError as exc:
            raise GlimmerError(f"Glimmer is unreachable ({type(exc).__name__})") from exc
        if response.status_code != 200:
            raise GlimmerError(f"Glimmer returned HTTP {response.status_code}")
        try:
            choice = response.json()["choices"][0]
            content = choice["message"]["content"]
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise GlimmerError("Glimmer reply has no message content") from exc
        if not isinstance(content, str) or not content.strip():
            raise GlimmerError("Glimmer reply is empty")
        if choice.get("finish_reason") == "length":
            raise GlimmerError("Glimmer reply was cut off at max_tokens")
        return content


class GlimmerAttributeModel:
    """The #56 ``AttributeModel`` on top of :class:`GlimmerClient` (text only)."""

    SYSTEM = "You return JSON only."

    def __init__(self, client: GlimmerClient) -> None:
        self._client = client

    def complete(self, prompt: str, *, image: str | None, timeout_s: float) -> str:
        del image  # the served model has no vision projector; the prompt has the labels
        return self._client.chat(self.SYSTEM, prompt, timeout_s=timeout_s)
