from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

from main import app

client = TestClient(app)


def test_health_does_not_require_postgresql():
    with patch("database.engine.connect") as connect:
        response = client.get("/api/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
    connect.assert_not_called()


def test_readiness_checks_postgresql():
    with patch("database.engine.connect") as connect:
        response = client.get("/api/ready")

    assert response.status_code == 200
    assert response.json() == {"status": "ready"}
    connection = connect.return_value.__enter__.return_value
    connection.execute.assert_called_once()
    assert str(connection.execute.call_args.args[0]) == "SELECT 1"


def test_readiness_returns_503_when_postgresql_is_unavailable():
    with patch("database.engine.connect", side_effect=OperationalError(None, None, OSError())):
        response = client.get("/api/ready")

    assert response.status_code == 503
    assert response.json() == {"detail": "Database unavailable"}


def test_api_docs_list_the_health_and_readiness_operations():
    docs = client.get("/api/docs")
    assert docs.status_code == 200
    assert "/api/openapi.json" in docs.text

    response = client.get("/api/openapi.json")
    assert response.status_code == 200
    paths = response.json()["paths"]
    assert "get" in paths["/api/health"]
    assert "503" in paths["/api/ready"]["get"]["responses"]
