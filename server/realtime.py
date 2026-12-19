import logging
import os
from http.cookies import CookieError, SimpleCookie
from urllib.parse import urlsplit

import socketio
from starlette.concurrency import run_in_threadpool

from controllers.authentication import SESSION_COOKIE
from services.authentication import session_account_for_digest, session_token_digest
from services.projects import project_member_ids

INVITATIONS_CHANGED = "invitations:changed"
BOARD_CREATED = "boards:created"
BOARD_UPDATED = "boards:updated"
logger = logging.getLogger(__name__)
LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "::1"}


def _same_origin(origin: str | None, environ: dict) -> bool:
    host = environ.get("HTTP_HOST")
    if not host:
        return False
    if origin == f"https://{host}":
        return True
    if origin != f"http://{host}":
        return False
    if os.getenv("DEV_MODE", "").lower() == "true":
        return True
    # Compose exposes the app on loopback over HTTP for local access.
    try:
        return urlsplit(origin).hostname in LOOPBACK_HOSTS
    except ValueError:
        return False


socket_server = socketio.AsyncServer(async_mode="asgi", cors_allowed_origins=_same_origin)
socket_app = socketio.ASGIApp(socket_server, socketio_path=None)


def _account_room(account_id: int) -> str:
    return f"account:{account_id}"


@socket_server.event
async def connect(sid: str, environ: dict, _auth: dict | None = None) -> bool:
    try:
        cookie = SimpleCookie(environ.get("HTTP_COOKIE", "")).get(SESSION_COOKIE)
    except CookieError:
        return False
    if not cookie or not cookie.value:
        return False

    digest = session_token_digest(cookie.value)
    account = await run_in_threadpool(session_account_for_digest, digest)
    if account is None:
        return False
    await socket_server.save_session(sid, {"digest": digest})
    await socket_server.enter_room(sid, _account_room(account.id))
    return True


async def _is_active_account_connection(sid: str, account_id: int) -> bool:
    try:
        connection = await socket_server.get_session(sid)
    except KeyError:
        return False
    digest = connection.get("digest")
    account = await run_in_threadpool(session_account_for_digest, digest) if digest else None
    if account is None or account.id != account_id:
        await socket_server.disconnect(sid)
        return False
    return True


async def notify_invitations(account_ids: set[int], *, membership_changed: bool = False) -> None:
    try:
        for account_id in account_ids:
            room = _account_room(account_id)
            for sid, _ in socket_server.manager.get_participants("/", room):
                await _is_active_account_connection(sid, account_id)
            await socket_server.emit(
                INVITATIONS_CHANGED, {"membershipChanged": membership_changed}, to=room
            )
    except Exception:
        # The invitation is already committed. Reconnecting clients fetch the pending list.
        logger.exception("Unable to publish an invitation update")


async def notify_board_created(project_id: int, board_id: int) -> None:
    await _notify_project(BOARD_CREATED, project_id, board_id)


async def notify_board_updated(project_id: int, board_id: int | None) -> None:
    await _notify_project(BOARD_UPDATED, project_id, board_id)


async def notify_project_updated(project_id: int) -> None:
    await _notify_project("projects:updated", project_id)


async def _notify_project(event: str, project_id: int, board_id: int | None = None) -> None:
    payload = {"projectId": project_id}
    if board_id is not None:
        payload["boardId"] = board_id
    try:
        account_ids = await run_in_threadpool(project_member_ids, project_id)
        for account_id in account_ids:
            room = _account_room(account_id)
            for sid, _ in socket_server.manager.get_participants("/", room):
                if await _is_active_account_connection(sid, account_id):
                    await socket_server.emit(event, payload, to=sid)
    except Exception:
        # Reconnecting clients fetch fresh projects and boards.
        logger.exception("Unable to publish workspace event %s", event)
