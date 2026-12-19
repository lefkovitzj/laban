from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from main import app
from models import AccountRecord, ProjectMembership, ProjectRecord, ProjectRole
from services import projects

client = TestClient(app)
HEADERS = {"X-Laban-Request": "1"}
ACCOUNT = AccountRecord(id=7, email="owner@example.com", display_name="Owner", password_hash="unused")
PROJECT = ProjectRecord(id=23, name="Shared work")


def test_project_creation_uses_the_authenticated_account():
    with (
        patch("controllers.authentication.session_account", return_value=ACCOUNT),
        patch("services.projects.create_project", return_value=(PROJECT, ProjectRole.OWNER)) as create,
    ):
        response = client.post("/api/projects", json={"name": " Shared work "}, headers=HEADERS)

    create.assert_called_once_with(7, "Shared work")
    assert response.status_code == 201
    assert response.json() == {"id": 23, "name": "Shared work", "theme": "olive", "background_image_key": None, "role": "owner"}
    assert response.headers["cache-control"] == "no-store"


@pytest.mark.parametrize("data", [{"name": "   "}, {"name": "Work", "role": "owner"}])
def test_project_creation_rejects_invalid_input(data):
    with patch("controllers.authentication.session_account", return_value=ACCOUNT):
        response = client.post("/api/projects", json=data, headers=HEADERS)

    assert response.status_code == 422


def test_create_project_adds_an_owner_in_the_same_transaction():
    with patch("services.projects.sessions.begin") as begin:
        session = begin.return_value.__enter__.return_value
        session.flush.side_effect = lambda: setattr(session.add.call_args.args[0], "id", 23)

        project, role = projects.create_project(7, "Shared work")
        membership = session.add.call_args.args[0]

    assert project.id == 23
    assert role is ProjectRole.OWNER
    assert (membership.project_id, membership.account_id, membership.role) == (23, 7, ProjectRole.OWNER)
    begin.return_value.__exit__.assert_called_once_with(None, None, None)


def test_project_list_includes_the_callers_role():
    with (
        patch("controllers.authentication.session_account", return_value=ACCOUNT),
        patch("services.projects.list_projects", return_value=[(PROJECT, ProjectRole.MEMBER)]) as list_projects,
    ):
        response = client.get("/api/projects")

    list_projects.assert_called_once_with(7)
    assert response.json() == [{"id": 23, "name": "Shared work", "theme": "olive", "background_image_key": None, "role": "member"}]


@pytest.mark.parametrize(
    ("method", "path", "data"),
    [
        ("GET", "/api/projects", None),
        ("GET", "/api/projects/23", None),
        ("POST", "/api/projects", {"name": "Work"}),
        ("PATCH", "/api/projects/23", {"name": "New"}),
        ("GET", "/api/projects/23/members", None),
        ("PATCH", "/api/projects/23/members/7", {"role": "member"}),
        ("DELETE", "/api/projects/23/members/7", None),
    ],
)
def test_project_routes_require_authentication(method, path, data):
    response = client.request(method, path, headers=HEADERS, json=data)
    assert response.status_code == 401


def test_project_creation_requires_the_application_header():
    with patch("controllers.authentication.session_account", return_value=ACCOUNT):
        response = client.post("/api/projects", json={"name": "Work"})

    assert response.status_code == 403


@pytest.mark.parametrize(
    ("access", "error"),
    [(None, projects.ProjectNotFoundError), ((PROJECT, ProjectRole.MEMBER), projects.ProjectOwnerRequiredError)],
)
def test_project_access_distinguishes_outsiders_from_members(access, error):
    with patch("services.projects.sessions") as sessions:
        session = sessions.return_value.__enter__.return_value
        session.execute.return_value.one_or_none.return_value = access
        with pytest.raises(error):
            projects.require_project_access(session, 23, 7, owner_only=True)


def test_project_read_uses_not_found_for_outsiders():
    with (
        patch("controllers.authentication.session_account", return_value=ACCOUNT),
        patch("services.projects.get_project", side_effect=projects.ProjectNotFoundError),
    ):
        response = client.get("/api/projects/23")

    assert response.status_code == 404
    assert response.headers["cache-control"] == "no-store"


def test_member_cannot_rename_a_project():
    with (
        patch("controllers.authentication.session_account", return_value=ACCOUNT),
        patch("services.projects.rename_project", side_effect=projects.ProjectOwnerRequiredError),
    ):
        response = client.patch("/api/projects/23", json={"name": "Other"}, headers=HEADERS)

    assert response.status_code == 403


@pytest.mark.parametrize("operation", [projects.change_member_role, projects.remove_member])
def test_last_owner_cannot_be_demoted_or_removed(operation):
    membership = ProjectMembership(project_id=23, account_id=7, role=ProjectRole.OWNER)
    with patch("services.projects.sessions.begin") as begin:
        session = begin.return_value.__enter__.return_value
        session.scalar.side_effect = [23, False]
        session.execute.return_value.one_or_none.return_value = (PROJECT, ProjectRole.OWNER)
        session.get.return_value = membership
        args = (23, 7, 7, ProjectRole.MEMBER) if operation is projects.change_member_role else (23, 7, 7)
        with pytest.raises(projects.LastProjectOwnerError):
            operation(*args)

    assert membership.role is ProjectRole.OWNER
    session.delete.assert_not_called()


def test_role_changes_refresh_project_permissions_on_connected_devices():
    with (
        patch("controllers.authentication.session_account", return_value=ACCOUNT),
        patch("services.projects.change_member_role") as change,
        patch("controllers.projects.notify_project_updated") as notify,
    ):
        response = client.patch("/api/projects/23/members/8", json={"role": "member"}, headers=HEADERS)

    assert response.status_code == 204
    change.assert_called_once_with(23, 7, 8, ProjectRole.MEMBER)
    notify.assert_awaited_once_with(23)
