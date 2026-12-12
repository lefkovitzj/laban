from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

from main import app
from models import AccountRecord
from services.authentication import InvalidCredentialsError, LoginRateLimitError

HEADERS = {"X-Laban-Request": "1"}
CREDENTIALS = {"email": "ALICE@example.com", "password": "abc123"}
ACCOUNT = AccountRecord(id=3, email="alice@example.com", display_name="Alice", password_hash="private")
ACCOUNT_RESPONSE = {"id": 3, "email": "alice@example.com", "display_name": "Alice"}


def test_login_sets_a_secure_cookie_and_only_returns_public_account_fields(monkeypatch):
    monkeypatch.delenv("DEV_MODE", raising=False)
    client = TestClient(app, base_url="https://testserver")

    with patch("controllers.authentication.sign_in", return_value=(ACCOUNT, "session-token")) as sign_in:
        response = client.post("/api/auth/login", json=CREDENTIALS, headers=HEADERS)

    sign_in.assert_called_once_with("alice@example.com", "abc123", None)
    assert response.status_code == 200
    assert response.json() == ACCOUNT_RESPONSE
    assert response.headers["cache-control"] == "no-store"
    cookie = response.headers["set-cookie"]
    assert "laban_session=session-token" in cookie
    assert "HttpOnly" in cookie
    assert "Secure" in cookie
    assert "SameSite=lax" in cookie


def test_development_login_sets_a_cookie_over_local_http(monkeypatch):
    monkeypatch.setenv("DEV_MODE", "true")
    client = TestClient(app)

    with patch("controllers.authentication.sign_in", return_value=(ACCOUNT, "session-token")):
        response = client.post("/api/auth/login", json=CREDENTIALS, headers=HEADERS)

    assert response.status_code == 200
    assert "Secure" not in response.headers["set-cookie"]


def test_login_rejects_invalid_credentials():
    with patch("controllers.authentication.sign_in", side_effect=InvalidCredentialsError):
        response = TestClient(app).post("/api/auth/login", json=CREDENTIALS, headers=HEADERS)

    assert response.status_code == 401
    assert response.json() == {"detail": "Email or password is incorrect."}
    assert "set-cookie" not in response.headers


def test_login_returns_retry_after_when_rate_limited():
    with patch("controllers.authentication.sign_in", side_effect=LoginRateLimitError(120)):
        response = TestClient(app).post("/api/auth/login", json=CREDENTIALS, headers=HEADERS)

    assert response.status_code == 429
    assert response.headers["retry-after"] == "120"


def test_authenticated_requests_restore_and_revoke_the_cookie_session(monkeypatch):
    monkeypatch.delenv("DEV_MODE", raising=False)
    client = TestClient(app, base_url="https://testserver")
    client.cookies.set("laban_session", "session-token", path="/api")

    with patch("controllers.authentication.session_account", return_value=ACCOUNT) as account:
        response = client.get("/api/auth/me")

    account.assert_called_once_with("session-token")
    assert response.status_code == 200
    assert response.json() == ACCOUNT_RESPONSE
    assert response.headers["cache-control"] == "no-store"

    with patch("controllers.authentication.sign_out") as sign_out:
        response = client.post("/api/auth/logout", headers=HEADERS)

    sign_out.assert_called_once_with("session-token")
    assert response.status_code == 204
    assert "Max-Age=0" in response.headers["set-cookie"]


def test_account_update_uses_the_signed_in_account():
    client = TestClient(app, base_url="https://testserver")
    client.cookies.set("laban_session", "session-token", path="/api")
    data = {"email": "NEW@example.com", "display_name": " New Name ", "current_password": "abc123"}
    updated = AccountRecord(id=3, email="new@example.com", display_name="New Name", password_hash="private")

    with (
        patch("controllers.authentication.session_account", return_value=ACCOUNT),
        patch("controllers.authentication.update_account", return_value=updated) as update,
    ):
        response = client.patch("/api/auth/me", json=data, headers=HEADERS)

    update.assert_called_once_with(ACCOUNT, "new@example.com", "New Name", "abc123")
    assert response.status_code == 200
    assert response.json() == {"id": 3, "email": "new@example.com", "display_name": "New Name"}


def test_account_endpoints_reject_anonymous_requests():
    client = TestClient(app)

    assert client.get("/api/auth/me").status_code == 401
    assert client.patch(
        "/api/auth/me", headers=HEADERS, json={"email": "alice@example.com", "display_name": "Alice"}
    ).status_code == 401


def test_authentication_writes_require_the_application_header():
    client = TestClient(app)

    assert client.post("/api/auth/login", json=CREDENTIALS).status_code == 403
    assert client.post("/api/auth/logout").status_code == 403
    assert client.patch(
        "/api/auth/me", json={"email": "alice@example.com", "display_name": "Alice"}
    ).status_code == 403


def test_login_returns_service_unavailable_when_postgresql_is_down():
    with patch("controllers.authentication.sign_in", side_effect=OperationalError(None, None, OSError())):
        response = TestClient(app).post("/api/auth/login", json=CREDENTIALS, headers=HEADERS)

    assert response.status_code == 503
    assert response.json() == {"detail": "Database unavailable"}
