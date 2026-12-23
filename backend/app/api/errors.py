from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.domain.errors import FridgeNotFoundError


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


def _field_path(error: dict[str, Any]) -> str | None:
    if error["type"] == "empty_note":
        return "text"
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
    @app.exception_handler(ApiError)
    async def api_error(request: Request, exc: ApiError) -> JSONResponse:
        return error_response(exc.status_code, exc.code, exc.field)

    @app.exception_handler(FridgeNotFoundError)
    async def fridge_not_found(request: Request, exc: FridgeNotFoundError) -> JSONResponse:
        return error_response(404, "fridge_not_found")

    @app.exception_handler(RequestValidationError)
    async def invalid_request(request: Request, exc: RequestValidationError) -> JSONResponse:
        return error_response(422, "invalid_note", _field_path(exc.errors()[0]))
