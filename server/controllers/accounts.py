from fastapi import APIRouter, Depends, Header, HTTPException

from services.accounts import (
    EmailAlreadyRegisteredError,
    RegistrationUnavailableError,
    register_account,
)
from views.accounts import Account, Registration

router = APIRouter(prefix="/api/auth", tags=["accounts"])


def require_app_request(x_laban_request: str | None = Header(default=None)) -> None:
    # Cross-origin pages cannot set this header without a successful CORS preflight.
    if x_laban_request != "1":
        raise HTTPException(status_code=403, detail="Missing application request header.")


@router.post("/register", status_code=201, dependencies=[Depends(require_app_request)])
def register(registration: Registration) -> Account:
    try:
        record = register_account(registration.email, registration.display_name, registration.password)
    except EmailAlreadyRegisteredError:
        raise HTTPException(status_code=409, detail="An account already uses that email.") from None
    except RegistrationUnavailableError:
        raise HTTPException(status_code=503, detail="Account registration is temporarily unavailable.") from None
    return Account.model_validate(record)
