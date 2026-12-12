from fastapi import APIRouter, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import OperationalError

from database import database_is_ready

router = APIRouter()


async def validation_error(_request: Request, error: RequestValidationError) -> JSONResponse:
    details = [
        {key: issue[key] for key in ("type", "loc", "msg")}
        for issue in error.errors()
    ]
    return JSONResponse(status_code=422, content={"detail": details})


async def database_error(_request: Request, _error: OperationalError) -> JSONResponse:
    return JSONResponse(status_code=503, content={"detail": "Database unavailable"})


@router.get("/api/health", summary="Check API liveness")
def health() -> dict[str, str]:
    return {"status": "ok"}


@router.get(
    "/api/ready",
    summary="Check PostgreSQL readiness",
    responses={503: {"description": "Database unavailable"}},
)
def readiness() -> dict[str, str]:
    if not database_is_ready():
        raise HTTPException(status_code=503, detail="Database unavailable")
    return {"status": "ready"}
