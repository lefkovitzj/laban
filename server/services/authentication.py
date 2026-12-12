from datetime import UTC, datetime, timedelta
from hashlib import sha256
from math import ceil
from secrets import token_urlsafe

from argon2.exceptions import VerifyMismatchError
from psycopg.errors import UniqueViolation
from sqlalchemy import case, delete, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError

from database import sessions
from models import AccountRecord, LoginAttempt, LoginSession

from .accounts import EmailAlreadyRegisteredError, passwords

SESSION_LIFETIME = timedelta(days=7)
ATTEMPT_WINDOW = timedelta(minutes=15)
ATTEMPT_LIMIT = 5
DUMMY_PASSWORD_HASH = passwords.hash(token_urlsafe(32))


class InvalidCredentialsError(Exception):
    pass


class CurrentPasswordRequiredError(Exception):
    pass


class AccountChangedError(Exception):
    pass


class LoginRateLimitError(Exception):
    def __init__(self, retry_after: int):
        self.retry_after = retry_after


def _reserve_attempt(email: str, now: datetime) -> None:
    expired = LoginAttempt.window_started_at <= now - ATTEMPT_WINDOW
    attempt = insert(LoginAttempt).values(email=email, window_started_at=now, count=1)
    statement = attempt.on_conflict_do_update(
        index_elements=[LoginAttempt.email],
        set_={
            "window_started_at": case((expired, now), else_=LoginAttempt.window_started_at),
            "count": case(
                (expired, 1),
                else_=func.least(LoginAttempt.count + 1, ATTEMPT_LIMIT + 1),
            ),
        },
    ).returning(LoginAttempt.count, LoginAttempt.window_started_at)
    with sessions.begin() as session:
        count, window_started_at = session.execute(statement).one()
    if count > ATTEMPT_LIMIT:
        raise LoginRateLimitError(ceil((window_started_at + ATTEMPT_WINDOW - now).total_seconds()))


def _verify_password(password: str, password_hash: str) -> None:
    try:
        passwords.verify(password_hash, password)
    except VerifyMismatchError:
        raise InvalidCredentialsError from None


def session_token_digest(token: str) -> bytes:
    return sha256(token.encode()).digest()


def sign_in(email: str, password: str, previous_token: str | None) -> tuple[AccountRecord, str]:
    _reserve_attempt(email, datetime.now(UTC))
    with sessions() as session:
        account = session.scalar(select(AccountRecord).where(AccountRecord.email == email))

    _verify_password(password, account.password_hash if account else DUMMY_PASSWORD_HASH)
    if account is None:
        raise InvalidCredentialsError

    token = token_urlsafe(32)
    now = datetime.now(UTC)
    with sessions.begin() as session:
        account = session.scalar(
            select(AccountRecord)
            .where(
                AccountRecord.id == account.id,
                AccountRecord.email == email,
                AccountRecord.password_hash == account.password_hash,
            )
            .with_for_update()
        )
        if account is None:
            raise InvalidCredentialsError
        expired_sessions = LoginSession.expires_at <= now
        if previous_token:
            expired_sessions = or_(
                expired_sessions, LoginSession.token_digest == session_token_digest(previous_token)
            )
        session.execute(delete(LoginSession).where(expired_sessions))
        session.execute(
            delete(LoginAttempt).where(
                or_(LoginAttempt.email == email, LoginAttempt.window_started_at <= now - ATTEMPT_WINDOW)
            )
        )
        session.add(
            LoginSession(
                token_digest=session_token_digest(token), account_id=account.id, expires_at=now + SESSION_LIFETIME
            )
        )
    return account, token


def session_account(token: str | None) -> AccountRecord | None:
    if not token:
        return None
    return session_account_for_digest(session_token_digest(token))


def session_account_for_digest(digest: bytes) -> AccountRecord | None:
    with sessions() as session:
        return session.scalar(
            select(AccountRecord)
            .join(LoginSession, LoginSession.account_id == AccountRecord.id)
            .where(LoginSession.token_digest == digest, LoginSession.expires_at > datetime.now(UTC))
        )


def sign_out(token: str | None) -> None:
    if token:
        with sessions.begin() as session:
            session.execute(delete(LoginSession).where(LoginSession.token_digest == session_token_digest(token)))


def update_account(
    account: AccountRecord, email: str, display_name: str, current_password: str | None
) -> AccountRecord:
    changing_email = email != account.email
    if changing_email:
        if not current_password:
            raise CurrentPasswordRequiredError
        _reserve_attempt(account.email, datetime.now(UTC))
        _verify_password(current_password, account.password_hash)

    try:
        with sessions.begin() as session:
            updated = session.scalar(
                update(AccountRecord)
                .where(
                    AccountRecord.id == account.id,
                    AccountRecord.email == account.email,
                    AccountRecord.password_hash == account.password_hash,
                )
                .values(email=email, display_name=display_name)
                .returning(AccountRecord)
            )
            if updated is None:
                raise AccountChangedError
            if changing_email:
                session.execute(delete(LoginAttempt).where(LoginAttempt.email == account.email))
    except IntegrityError as error:
        if not isinstance(error.orig, UniqueViolation):
            raise
        raise EmailAlreadyRegisteredError from error
    return updated
