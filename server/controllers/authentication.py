import os
from typing import Annotated

from fastapi import APIRouter, Cookie, Depends, HTTPException, Response

from models import AccountRecord
from services.accounts import EmailAlreadyRegisteredError
from services.authentication import (
    SESSION_LIFETIME,
    AccountChangedError,
    CurrentPasswordRequiredError,
    InvalidCredentialsError,
    LoginRateLimitError,
    session_account,
    sign_in,
    sign_out,
    update_account,
)
from views.accounts import Account, Login, ProfileUpdate

from .accounts import require_app_request

router = APIRouter(prefix="/api/auth", tags=["accounts"])
SESSION_COOKIE = "laban_session"
COOKIE_PATH = "/api"
SessionToken = Annotated[str | None, Cookie(alias=SESSION_COOKIE)]


def _cookie_is_secure() -> bool:
    return os.getenv("DEV_MODE", "").lower() != "true"


def _rate_limit_response(error: LoginRateLimitError) -> HTTPException:
    return HTTPException(
        status_code=429,
        detail="Too many attempts. Try again later.",
        headers={"Retry-After": str(error.retry_after)},
    )


def require_account(token: SessionToken = None) -> AccountRecord:
    account = session_account(token)
    if account is None:
        raise HTTPException(status_code=401, detail="Sign in to continue.")
    return account


CurrentAccount = Annotated[AccountRecord, Depends(require_account)]


@router.post("/login", dependencies=[Depends(require_app_request)])
def log_in(credentials: Login, response: Response, token: SessionToken = None) -> Account:
    try:
        account, new_token = sign_in(credentials.email, credentials.password, token)
    except InvalidCredentialsError:
        raise HTTPException(status_code=401, detail="Email or password is incorrect.") from None
    except LoginRateLimitError as error:
        raise _rate_limit_response(error) from None

    response.set_cookie(
        key=SESSION_COOKIE,
        value=new_token,
        max_age=int(SESSION_LIFETIME.total_seconds()),
        path=COOKIE_PATH,
        secure=_cookie_is_secure(),
        httponly=True,
        samesite="lax",
    )
    response.headers["Cache-Control"] = "no-store"
    return Account.model_validate(account)


@router.post("/logout", status_code=204, dependencies=[Depends(require_app_request)])
def log_out(response: Response, token: SessionToken = None) -> None:
    sign_out(token)
    response.delete_cookie(
        SESSION_COOKIE,
        path=COOKIE_PATH,
        secure=_cookie_is_secure(),
        httponly=True,
        samesite="lax",
    )
    response.headers["Cache-Control"] = "no-store"


@router.get("/me")
def current_account(account: CurrentAccount, response: Response) -> Account:
    response.headers["Cache-Control"] = "no-store"
    return Account.model_validate(account)


@router.patch("/me", dependencies=[Depends(require_app_request)])
def edit_account(profile: ProfileUpdate, account: CurrentAccount, response: Response) -> Account:
    try:
        updated = update_account(account, profile.email, profile.display_name, profile.current_password)
    except CurrentPasswordRequiredError:
        raise HTTPException(status_code=400, detail="Enter your current password to change email.") from None
    except InvalidCredentialsError:
        raise HTTPException(status_code=401, detail="Current password is incorrect.") from None
    except EmailAlreadyRegisteredError:
        raise HTTPException(status_code=409, detail="An account already uses that email.") from None
    except AccountChangedError:
        raise HTTPException(status_code=409, detail="Account changed. Refresh the page and try again.") from None
    except LoginRateLimitError as error:
        raise _rate_limit_response(error) from None
    response.headers["Cache-Control"] = "no-store"
    return Account.model_validate(updated)
