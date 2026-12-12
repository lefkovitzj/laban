import psycopg
from fastapi import FastAPI, HTTPException

app = FastAPI(
    title="Laban API",
    docs_url="/api/docs",
    redoc_url="/api/redoc",
    openapi_url="/api/openapi.json",
    swagger_ui_oauth2_redirect_url="/api/docs/oauth2-redirect",
)


@app.get("/api/health", summary="Check API liveness")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get(
    "/api/ready",
    summary="Check PostgreSQL readiness",
    responses={503: {"description": "Database unavailable"}},
)
def readiness() -> dict[str, str]:
    try:
        with psycopg.connect(connect_timeout=3) as connection:
            connection.execute("SELECT 1")
    except psycopg.Error as error:
        raise HTTPException(status_code=503, detail="Database unavailable") from error
    return {"status": "ready"}
