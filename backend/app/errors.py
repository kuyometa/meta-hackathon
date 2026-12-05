"""Spec §7 error envelope and exception handlers.

Every error response has the shape
``{"error": {"code", "message", "retryable", "fallbackAvailable", "requestId"}}``
and never contains stack traces, keys, request bodies or other internals.
"""

from __future__ import annotations

import logging
import secrets
from typing import cast

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger("safetwin.errors")

REQUEST_ID_HEADER = "X-Request-ID"


def new_request_id() -> str:
    return f"req_{secrets.token_hex(8)}"


def request_id_of(request: Request) -> str:
    request_id = getattr(request.state, "request_id", None)
    if not request_id:
        request_id = new_request_id()
        request.state.request_id = request_id
    return request_id


class ApiError(Exception):
    """Raise from handlers to return a spec error envelope."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        *,
        retryable: bool = False,
        fallback_available: bool = False,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.retryable = retryable
        self.fallback_available = fallback_available


def error_body(
    code: str, message: str, request_id: str, *, retryable: bool, fallback_available: bool
) -> dict:
    return {
        "error": {
            "code": code,
            "message": message,
            "retryable": retryable,
            "fallbackAvailable": fallback_available,
            "requestId": request_id,
        }
    }


def _respond(
    request: Request,
    status_code: int,
    code: str,
    message: str,
    *,
    retryable: bool = False,
    fallback_available: bool = False,
) -> JSONResponse:
    request_id = request_id_of(request)
    return JSONResponse(
        status_code=status_code,
        content=error_body(
            code,
            message,
            request_id,
            retryable=retryable,
            fallback_available=fallback_available,
        ),
        headers={REQUEST_ID_HEADER: request_id},
    )


_HTTP_STATUS_CODES = {
    400: ("INVALID_INPUT", "The request is invalid."),
    404: ("NOT_FOUND", "The requested resource was not found."),
    405: ("METHOD_NOT_ALLOWED", "This method is not allowed for this resource."),
    413: ("PAYLOAD_TOO_LARGE", "The upload is too large."),
    415: ("UNSUPPORTED_MEDIA_TYPE", "This content type is not supported."),
    422: ("UNPROCESSABLE", "The request could not be processed."),
    429: ("RATE_LIMITED", "Too many requests. Please try again shortly."),
}


async def _api_error_handler(request: Request, exc: Exception) -> JSONResponse:
    exc = cast(ApiError, exc)
    return _respond(
        request,
        exc.status_code,
        exc.code,
        exc.message,
        retryable=exc.retryable,
        fallback_available=exc.fallback_available,
    )


async def _http_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    exc = cast(StarletteHTTPException, exc)
    code, message = _HTTP_STATUS_CODES.get(
        exc.status_code, ("HTTP_ERROR", "The request could not be completed.")
    )
    return _respond(request, exc.status_code, code, message, retryable=exc.status_code == 429)


async def _validation_error_handler(request: Request, exc: Exception) -> JSONResponse:
    exc = cast(RequestValidationError, exc)
    # Only field locations are exposed, never the submitted values.
    fields = sorted(
        {".".join(str(p) for p in err.get("loc", ()) if p != "body") for err in exc.errors()} - {""}
    )
    message = "The request is invalid."
    if fields:
        message = f"The request is invalid: check {', '.join(fields[:5])}."
    return _respond(request, 400, "INVALID_INPUT", message)


async def _unhandled_error_handler(request: Request, exc: Exception) -> JSONResponse:
    request_id = request_id_of(request)
    # Log the exception type and request id only: no bodies, photos or prompts (spec §7).
    logger.error(
        "unhandled error %s on %s %s [%s]",
        type(exc).__name__,
        request.method,
        request.url.path,
        request_id,
    )
    return _respond(
        request,
        500,
        "INTERNAL_ERROR",
        "Something went wrong. Please try again.",
        retryable=True,
    )


def install_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(ApiError, _api_error_handler)
    app.add_exception_handler(StarletteHTTPException, _http_exception_handler)
    app.add_exception_handler(RequestValidationError, _validation_error_handler)
    app.add_exception_handler(Exception, _unhandled_error_handler)
