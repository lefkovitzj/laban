from unittest.mock import patch

from fastapi.testclient import TestClient
from psycopg.errors import UniqueViolation
from sqlalchemy.exc import IntegrityError, OperationalError

from main import app
from services.accounts import passwords

client = TestClient(app)
HEADERS = {"X-Laban-Request": "1"}
DETAILS = {
    "email": "ALICE@example.com",
    "display_name": " Alice ",
    "password": " abc! ",
}


def test_registration_accepts_a_six_character_password_and_hashes_it():
    with patch("services.accounts.sessions.begin") as begin:
        transaction = begin.return_value
        session = transaction.__enter__.return_value
        transaction.__exit__.side_effect = lambda *_: setattr(session.add.call_args.args[0], "id", 1)
        response = client.post("/api/auth/register", json=DETAILS, headers=HEADERS)
        session.add.assert_called_once()
        record = session.add.call_args.args[0]

    assert response.status_code == 201
    assert response.json() == {"email": "alice@example.com", "display_name": "Alice", "id": 1}
    assert (record.email, record.display_name) == ("alice@example.com", "Alice")
    assert passwords.verify(record.password_hash, DETAILS["password"])


def test_duplicate_registration_returns_conflict():
    with patch("services.accounts.sessions.begin") as begin:
        begin.return_value.__exit__.side_effect = IntegrityError(None, None, UniqueViolation())
        response = client.post("/api/auth/register", json=DETAILS, headers=HEADERS)

    assert response.status_code == 409


def test_registration_returns_503_when_postgresql_is_unavailable():
    with patch("services.accounts.sessions.begin") as begin:
        begin.return_value.__exit__.side_effect = OperationalError(None, None, OSError())
        response = client.post("/api/auth/register", json=DETAILS, headers=HEADERS)

    assert response.status_code == 503


def test_registration_requires_application_header():
    assert client.post("/api/auth/register", json=DETAILS).status_code == 403


def test_registration_validation_does_not_echo_a_password():
    password = "xQ9!_"
    response = client.post(
        "/api/auth/register", json={**DETAILS, "password": password}, headers=HEADERS
    )
    assert response.status_code == 422
    assert password not in response.text
