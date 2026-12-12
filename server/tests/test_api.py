from unittest.mock import patch

import psycopg
from fastapi.testclient import TestClient

from main import app

client = TestClient(app)


def test_health_does_not_require_postgresql():
    with patch("main.psycopg.connect") as connect:
        response = client.get("/api/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}
    connect.assert_not_called()


def test_readiness_checks_postgresql():
    with patch("main.psycopg.connect") as connect:
        response = client.get("/api/ready")

    assert response.status_code == 200
    assert response.json() == {"status": "ready"}
    connect.return_value.__enter__.return_value.execute.assert_called_once_with("SELECT 1")


def test_readiness_returns_503_when_postgresql_is_unavailable():
    with patch("main.psycopg.connect", side_effect=psycopg.OperationalError):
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
