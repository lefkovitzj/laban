from argon2 import PasswordHasher
from psycopg.errors import UniqueViolation
from sqlalchemy.exc import IntegrityError, OperationalError

from database import sessions
from models import AccountRecord

passwords = PasswordHasher()


class EmailAlreadyRegisteredError(Exception):
    pass


class RegistrationUnavailableError(Exception):
    pass


def register_account(email: str, display_name: str, password: str) -> AccountRecord:
    record = AccountRecord(
        email=email,
        display_name=display_name,
        password_hash=passwords.hash(password),
    )
    try:
        with sessions.begin() as session:
            session.add(record)
    except IntegrityError as error:
        if not isinstance(error.orig, UniqueViolation):
            raise
        raise EmailAlreadyRegisteredError from error
    except OperationalError as error:
        raise RegistrationUnavailableError from error
    return record
