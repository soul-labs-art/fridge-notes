from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.domain.errors import (
    FridgeNotFoundError,
    NoteNotFoundError,
    NotYourNoteError,
    RateLimitedError,
    TextRejectedError,
)


class ApiError(Exception):
    def __init__(self, status_code: int, code: str, field: str | None = None) -> None:
        super().__init__(code)
        self.status_code = status_code
        self.code = code
        self.field = field


def error_response(status_code: int, code: str, field: str | None = None) -> JSONResponse:
    error: dict[str, str] = {"code": code}
    if field:
        error["field"] = field
    return JSONResponse(status_code=status_code, content={"error": error})


def rate_limited_response(retry_after: int) -> JSONResponse:
    return JSONResponse(
        status_code=429,
        content={"error": {"code": "rate_limited", "retry_after": retry_after}},
        headers={"Retry-After": str(retry_after)},
    )


def _field_path(error: dict[str, Any]) -> str | None:
    if error["type"] == "empty_note":
        return "texts"
    if error["type"] == "json_invalid":
        return None
    path = ""
    for part in error["loc"][1:]:  # the first item is where it came from: body, query...
        if isinstance(part, int):
            path += f"[{part}]"
        else:
            path += f".{part}" if path else str(part)
    return path or None


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(Exception)
    async def internal_error(request: Request, exc: Exception) -> JSONResponse:
        return error_response(500, "server_unavailable")

    @app.exception_handler(ApiError)
    async def api_error(request: Request, exc: ApiError) -> JSONResponse:
        return error_response(exc.status_code, exc.code, exc.field)

    @app.exception_handler(FridgeNotFoundError)
    async def fridge_not_found(request: Request, exc: FridgeNotFoundError) -> JSONResponse:
        return error_response(404, "fridge_not_found")

    @app.exception_handler(NoteNotFoundError)
    async def note_not_found(request: Request, exc: NoteNotFoundError) -> JSONResponse:
        return error_response(404, "note_not_found")

    @app.exception_handler(NotYourNoteError)
    async def not_your_note(request: Request, exc: NotYourNoteError) -> JSONResponse:
        return error_response(403, "not_your_note")

    @app.exception_handler(RateLimitedError)
    async def rate_limited(request: Request, exc: RateLimitedError) -> JSONResponse:
        return rate_limited_response(exc.retry_after)

    @app.exception_handler(TextRejectedError)
    async def text_rejected(request: Request, exc: TextRejectedError) -> JSONResponse:
        return error_response(422, "text_rejected")

    @app.exception_handler(RequestValidationError)
    async def invalid_request(request: Request, exc: RequestValidationError) -> JSONResponse:
        return error_response(422, "invalid_note", _field_path(exc.errors()[0]))
