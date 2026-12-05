"""Room photo intake for ``POST /rooms/analyze`` (multipart, ≤ 10 MB, JPEG or PNG).

The body is parsed with the standard library's MIME parser (no extra package). The
photo is held in backend memory for that session's reconstruction only, never written
to disk or logs (contract v1.1, spec §11).
"""

from __future__ import annotations

import base64
import hashlib
from dataclasses import dataclass
from email.parser import BytesParser
from email.policy import HTTP

from fastapi import Request

from app.errors import ApiError

MAX_UPLOAD_BYTES = 10 * 1024 * 1024
_MAX_FIELD_BYTES = 200
_MAGIC = {b"\xff\xd8\xff": "image/jpeg", b"\x89PNG\r\n\x1a\n": "image/png"}


@dataclass(frozen=True)
class Photo:
    data: bytes
    mime: str

    @property
    def sha256(self) -> str:
        return hashlib.sha256(self.data).hexdigest()

    def data_uri(self) -> str:
        return f"data:{self.mime};base64,{base64.b64encode(self.data).decode('ascii')}"


@dataclass(frozen=True)
class AnalyzeForm:
    photo: Photo | None
    session_id: str | None
    use_demo: bool


def _too_large() -> ApiError:
    return ApiError(413, "PAYLOAD_TOO_LARGE", "The photo is too large (max 10 MB).")


async def read_body(request: Request) -> bytes:
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > MAX_UPLOAD_BYTES:
        raise _too_large()
    chunks, received = [], 0
    async for chunk in request.stream():
        received += len(chunk)
        if received > MAX_UPLOAD_BYTES:
            raise _too_large()
        chunks.append(chunk)
    return b"".join(chunks)


def sniff_mime(data: bytes) -> str | None:
    return next((mime for magic, mime in _MAGIC.items() if data.startswith(magic)), None)


async def read_analyze_form(request: Request) -> AnalyzeForm:
    content_type = request.headers.get("content-type", "")
    if not content_type.startswith("multipart/form-data"):
        raise ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Send the photo as multipart/form-data.")
    body = await read_body(request)
    header = f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode("latin-1")
    message = BytesParser(policy=HTTP).parsebytes(header + body)
    if not message.is_multipart():
        raise ApiError(400, "INVALID_INPUT", "The upload is not valid multipart form data.")

    fields: dict[str, bytes] = {}
    for part in message.iter_parts():
        name = part.get_param("name", header="content-disposition")
        if isinstance(name, str) and name not in fields:
            fields[name] = part.get_payload(decode=True) or b""

    photo = None
    image = fields.get("image")
    if image:
        mime = sniff_mime(image)
        if mime is None:
            raise ApiError(422, "UNPROCESSABLE", "The photo must be a JPEG or PNG image.")
        photo = Photo(image, mime)

    session_id = _text(fields.get("sessionId"))
    use_demo = (_text(fields.get("useDemo")) or "").lower() in {"true", "1", "yes"}
    if photo is None and not use_demo:
        raise ApiError(400, "INVALID_INPUT", "Add a photo, or set useDemo=true.")
    return AnalyzeForm(photo=photo, session_id=session_id or None, use_demo=use_demo)


def _text(raw: bytes | None) -> str | None:
    if raw is None:
        return None
    if len(raw) > _MAX_FIELD_BYTES:
        raise ApiError(400, "INVALID_INPUT", "A form field is too long.")
    return raw.decode("utf-8", errors="replace").strip()
