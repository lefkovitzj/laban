from base64 import b64encode
from io import BytesIO
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from main import app
from models import AccountRecord, Base, ProjectMembership, ProjectRecord, ProjectRole
from models.projects import BackgroundImage, ProjectAppearance, ProjectBoardViews
from services import backgrounds, boards, projects

client = TestClient(app)
HEADERS = {"X-Laban-Request": "1"}
URL = "/api/projects/23/appearance"
IMAGES = "/api/projects/23/backgrounds/"


def image_data(format="PNG"):
    stream = BytesIO()
    Image.new("RGB", (20, 10), "blue").save(stream, format)
    return b64encode(stream.getvalue()).decode()


@pytest.fixture
def workspace(monkeypatch):
    engine = create_engine(
        "sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False}
    )
    tables = [
        AccountRecord,
        ProjectRecord,
        ProjectMembership,
        ProjectAppearance,
        ProjectBoardViews,
        BackgroundImage,
    ]
    Base.metadata.create_all(engine, tables=[table.__table__ for table in tables])
    sessions = sessionmaker(engine, expire_on_commit=False)
    monkeypatch.setattr(backgrounds, "sessions", sessions)
    monkeypatch.setattr(projects, "sessions", sessions)
    monkeypatch.setattr(boards, "sessions", sessions)
    with sessions.begin() as session:
        session.add(ProjectRecord(id=23, name="Work"))
        session.add(ProjectRecord(id=24, name="Home"))
        session.add(
            ProjectMembership(project_id=23, account_id=7, role=ProjectRole.OWNER)
        )
        session.add(
            ProjectMembership(project_id=23, account_id=8, role=ProjectRole.MEMBER)
        )
        session.add(
            ProjectMembership(project_id=24, account_id=7, role=ProjectRole.OWNER)
        )
    with (
        patch(
            "controllers.authentication.session_account",
            return_value=AccountRecord(id=7),
        ) as account,
        patch("controllers.projects.notify_project_updated") as notify,
    ):
        yield account, notify
    engine.dispose()


@pytest.mark.parametrize("format", ["PNG", "JPEG", "WEBP"])
def test_owner_upload_is_saved_and_readable_only_in_its_project(workspace, format):
    account, notify = workspace
    response = client.put(
        URL,
        json={"theme": "clay", "background_upload": image_data(format)},
        headers=HEADERS,
    )
    assert response.status_code == 200
    key = response.json()["background_image_key"]
    notify.assert_awaited_once_with(23)
    assert client.get("/api/projects/23").json() == response.json()
    assert client.get("/api/projects/24/backgrounds/" + key).status_code == 404
    account.return_value = AccountRecord(id=8)
    image = client.get(IMAGES + key)
    assert image.headers["content-type"] == "image/jpeg"
    assert "no-store" in image.headers["cache-control"]
    assert Image.open(BytesIO(image.content)).size == (20, 10)
    assert client.put(URL, json={"theme": "olive"}, headers=HEADERS).status_code == 403
    account.return_value = AccountRecord(id=9)
    assert client.get(IMAGES + key).status_code == 404
    assert client.put(URL, json={"theme": "olive"}, headers=HEADERS).status_code == 404
    assert (
        client.post(
            "/api/projects/23/boards",
            json={"name": "Test", "background_upload": image_data()},
            headers=HEADERS,
        ).status_code
        == 404
    )


def test_background_replacement_rolls_back_invalid_uploads_and_removes_old_image(
    workspace,
):
    key = client.put(
        URL, json={"background_upload": image_data()}, headers=HEADERS
    ).json()["background_image_key"]
    for data in ["invalid!", b64encode(b"<svg/>").decode(), image_data("GIF")]:
        assert (
            client.put(
                URL, json={"background_upload": data}, headers=HEADERS
            ).status_code
            == 422
        )
    assert client.get(IMAGES + key).status_code == 200
    assert (
        client.put(
            URL, json={"theme": "slate", "background_image_key": key}, headers=HEADERS
        ).status_code
        == 200
    )
    assert client.get(IMAGES + key).status_code == 200
    assert (
        client.put(
            URL, json={"theme": "slate", "background_image_key": None}, headers=HEADERS
        ).status_code
        == 200
    )
    assert client.get(IMAGES + key).status_code == 404


def test_backgrounds_require_authentication_and_application_header():
    assert client.get(IMAGES + "a" * 32).status_code == 401
    assert client.put(URL, json={}, headers=HEADERS).status_code == 401
    with patch(
        "controllers.authentication.session_account", return_value=AccountRecord(id=7)
    ):
        assert client.put(URL, json={"theme": "slate"}).status_code == 403


def test_cannot_assign_an_existing_image_to_another_board(workspace):
    key = client.put(
        URL, json={"background_upload": image_data()}, headers=HEADERS
    ).json()["background_image_key"]
    response = client.post(
        "/api/projects/23/boards",
        json={"name": "Test", "background_image_key": key},
        headers=HEADERS,
    )
    assert response.status_code == 422
    assert client.get(IMAGES + key).status_code == 200


@pytest.mark.parametrize("method, suffix", [("POST", ""), ("PUT", "/31/settings")])
def test_members_cannot_customize_board_appearance(workspace, method, suffix):
    account, _ = workspace
    account.return_value = AccountRecord(id=8)
    with patch("services.backgrounds.normalize_image") as decode:
        response = client.request(
            method,
            "/api/projects/23/boards" + suffix,
            json={"name": "Work", "theme": "clay", "background_upload": image_data()},
            headers=HEADERS,
        )
    assert response.status_code == 403
    decode.assert_not_called()
