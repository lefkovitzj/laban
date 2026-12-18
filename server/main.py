import os
from pathlib import Path

import uvicorn
from dotenv import dotenv_values
from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from sqlalchemy.exc import OperationalError

from controllers.accounts import router as accounts_router
from controllers.authentication import router as authentication_router
from controllers.boards import board_error
from controllers.boards import router as boards_router
from controllers.cards import router as cards_router
from controllers.invitations import invitation_error
from controllers.invitations import router as invitations_router
from controllers.projects import project_error
from controllers.projects import router as projects_router
from controllers.system import database_error, validation_error
from controllers.system import router as system_router
from database import initialize_schema
from realtime import socket_app
from services.boards import BoardError
from services.invitations import InvitationError
from services.projects import ProjectError

ENV_PATH = Path(__file__).resolve().parents[1] / ".env"

app = FastAPI(
    title="Laban API",
    docs_url="/api/docs",
    redoc_url="/api/redoc",
    openapi_url="/api/openapi.json",
    swagger_ui_oauth2_redirect_url="/api/docs/oauth2-redirect",
)
app.include_router(accounts_router)
app.include_router(authentication_router)
app.include_router(projects_router)
app.include_router(boards_router)
app.include_router(cards_router)
app.include_router(invitations_router)
app.include_router(system_router)
app.mount("/api/socket.io", socket_app)
app.add_exception_handler(RequestValidationError, validation_error)
app.add_exception_handler(OperationalError, database_error)
app.add_exception_handler(ProjectError, project_error)
app.add_exception_handler(BoardError, board_error)
app.add_exception_handler(InvitationError, invitation_error)


def prepare_development_database() -> None:
    config = dotenv_values(ENV_PATH)
    os.environ.setdefault("PGHOST", "127.0.0.1")
    os.environ.setdefault("PGPORT", "5432")
    os.environ.setdefault("PGDATABASE", config.get("POSTGRES_DB") or "laban")
    os.environ.setdefault("PGUSER", config.get("POSTGRES_USER") or "laban")
    if password := config.get("POSTGRES_PASSWORD"):
        os.environ.setdefault("PGPASSWORD", password)

    try:
        initialize_schema()
    except OperationalError as error:
        raise SystemExit(
            f"Could not connect to the development database.\n{error}\n\n"
            "To start the Compose database from the repo root:\n"
            "  docker compose up -d --wait db"
        ) from None


def run() -> None:
    dev_mode = os.getenv("DEV_MODE", "").lower() == "true"
    if dev_mode:
        prepare_development_database()
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=dev_mode)


if __name__ == "__main__":
    run()
