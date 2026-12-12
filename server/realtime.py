import logging
import os
from http.cookies import CookieError, SimpleCookie

import socketio
from starlette.concurrency import run_in_threadpool

from controllers.authentication import SESSION_COOKIE
from services.authentication import session_account_for_digest, session_token_digest

INVITATIONS_CHANGED = "invitations:changed"
logger = logging.getLogger(__name__)


def _same_origin(origin: str | None, environ: dict) -> bool:
    host = environ.get("HTTP_HOST")
    if not host:
        return False
    if os.getenv("DEV_MODE", "").lower() == "true" and origin == f"http://{host}":
        return True
    return origin == f"https://{host}"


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


async def notify_invitations(account_ids: set[int], *, membership_changed: bool = False) -> None:
    try:
        for account_id in account_ids:
            room = _account_room(account_id)
            for sid, _ in socket_server.manager.get_participants("/", room):
                try:
                    connection = await socket_server.get_session(sid)
                except KeyError:
                    continue
                account = await run_in_threadpool(session_account_for_digest, connection["digest"])
                if account is None or account.id != account_id:
                    await socket_server.disconnect(sid)
            await socket_server.emit(
                INVITATIONS_CHANGED, {"membershipChanged": membership_changed}, to=room
            )
    except Exception:
        # The invitation is already committed. Reconnecting clients fetch the pending list.
        logger.exception("Unable to publish an invitation update")
