import asyncio
from unittest.mock import AsyncMock, call, patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.dialects import postgresql

from main import app
from models import (
    AccountRecord,
    BoardColumnRecord,
    BoardRecord,
    ProjectRecord,
    ProjectRole,
)
from realtime import notify_board_created, notify_board_updated, socket_server
from services import boards, projects

client = TestClient(app)
HEADERS = {"X-Laban-Request": "1"}
ACCOUNT = AccountRecord(id=7, email="member@example.com", display_name="Member", password_hash="unused")
BOARDS_URL = "/api/projects/23/boards"


def assign_board_ids(project_id, _account_id, board, _upload):
    board.id = 31
    board.project_id = project_id
    for column_id, column in enumerate(board.columns, start=41):
        column.id = column_id
    return board


def test_board_creation_uses_default_columns_and_the_authenticated_account():
    with (
        patch("controllers.authentication.session_account", return_value=ACCOUNT),
        patch("services.boards.create_board", side_effect=assign_board_ids) as create,
        patch("controllers.boards.notify_board_created", new_callable=AsyncMock) as notify,
    ):
        response = client.post(BOARDS_URL, json={"name": " Weekly work "}, headers=HEADERS)

    assert create.call_args.args[:2] == (23, 7)
    notify.assert_awaited_once_with(23, 31)
    assert response.status_code == 201
    assert response.headers["cache-control"] == "no-store"
    data = response.json()
    assert data.pop("settings_version") == create.call_args.args[2].settings_version
    assert data == {
        "id": 31,
        "project_id": 23,
        "name": "Weekly work",
        "theme": None,
        "background_image_key": None,
        "publish_to_google_calendar": None,
        "columns": [
            {"id": 41, "position": 0, "name": "To Do", "is_workflow_start": False, "is_completion": False},
            {"id": 42, "position": 1, "name": "Doing", "is_workflow_start": True, "is_completion": False},
            {"id": 43, "position": 2, "name": "Done", "is_workflow_start": False, "is_completion": True},
        ],
    }


def test_boards_receive_independent_ordered_columns_and_optional_settings():
    with (
        patch("controllers.authentication.session_account", return_value=ACCOUNT),
        patch("services.boards.create_board", side_effect=assign_board_ids) as create,
        patch("controllers.boards.notify_board_created", new_callable=AsyncMock),
    ):
        first = client.post(
            BOARDS_URL,
            json={
                "name": "Weekly work",
                "theme": "slate",
                "background_image_key": "uploaded-image",
                "publish_to_google_calendar": False,
                "columns": [{"name": "Review", "is_completion": True}, {"name": " Intake "}],
            },
            headers=HEADERS,
        )
        second = client.post(
            BOARDS_URL, json={"name": "Notes", "columns": [{"name": "Ideas"}]}, headers=HEADERS
        )

    assert first.status_code == second.status_code == 201
    assert [column["name"] for column in first.json()["columns"]] == ["Review", "Intake"]
    assert first.json()["columns"][0]["is_completion"] is True
    assert first.json()["theme"] == "slate"
    assert first.json()["background_image_key"] == "uploaded-image"
    assert first.json()["publish_to_google_calendar"] is False
    assert [column["name"] for column in second.json()["columns"]] == ["Ideas"]
    assert create.call_args_list[0].args[2].columns[0] is not create.call_args_list[1].args[2].columns[0]


@pytest.mark.parametrize(
    "data",
    [
        {"name": "   "},
        {"name": "Work", "columns": []},
        {"name": "Work", "columns": [{"name": "Review"}, {"name": " review "}]},
        {"name": "Work", "columns": [{"name": " "}]},
        {
            "name": "Work",
            "columns": [
                {"name": "Intake", "is_workflow_start": True},
                {"name": "Review", "is_workflow_start": True},
            ],
        },
        {
            "name": "Work",
            "columns": [
                {"name": "Review", "is_completion": True},
                {"name": "Done", "is_completion": True},
            ],
        },
        {"name": "Work", "background_image_key": "../../other"},
        {"name": "Work", "theme": "unknown"},
    ],
)
def test_board_creation_rejects_invalid_settings_and_columns(data):
    with (
        patch("controllers.authentication.session_account", return_value=ACCOUNT),
        patch("services.boards.create_board") as create,
    ):
        response = client.post(BOARDS_URL, json=data, headers=HEADERS)

    assert response.status_code == 422
    create.assert_not_called()


@pytest.mark.parametrize(
    ("method", "suffix", "data"),
    [
        ("GET", "", None),
        ("POST", "", {"name": "Work"}),
        ("GET", "/31", None),
        ("PUT", "/31/settings", {"name": "Work"}),
    ],
)
def test_board_routes_require_authentication(method, suffix, data):
    response = client.request(method, BOARDS_URL + suffix, headers=HEADERS, json=data)
    assert response.status_code == 401


@pytest.mark.parametrize(("method", "suffix"), [("POST", ""), ("PUT", "/31/settings")])
def test_board_writes_require_the_application_header(method, suffix):
    with patch("controllers.authentication.session_account", return_value=ACCOUNT):
        response = client.request(method, BOARDS_URL + suffix, json={"name": "Work"})

    assert response.status_code == 403


def test_board_list_returns_an_empty_list_for_a_project_with_no_boards():
    with (
        patch("controllers.authentication.session_account", return_value=ACCOUNT),
        patch("services.boards.list_boards", return_value=[]) as list_boards,
    ):
        response = client.get(BOARDS_URL)

    list_boards.assert_called_once_with(23, 7)
    assert response.status_code == 200
    assert response.json() == []


def test_board_lookup_scopes_the_board_to_the_project():
    with patch("services.boards.sessions") as sessions, patch("services.boards.require_project_access") as access:
        session = sessions.return_value.__enter__.return_value
        session.scalar.return_value = None

        with pytest.raises(boards.BoardNotFoundError):
            boards.get_board(23, 31, 7)

    access.assert_called_once_with(session, 23, 7)
    query = session.scalar.call_args.args[0].compile(dialect=postgresql.dialect())
    assert "WHERE boards.project_id =" in str(query)
    assert "AND boards.id =" in str(query)
    assert query.params == {"project_id_1": 23, "id_1": 31}


def test_outsider_cannot_look_up_a_board():
    with (
        patch("services.boards.sessions") as sessions,
        patch("services.boards.require_project_access", side_effect=projects.ProjectNotFoundError),
    ):
        session = sessions.return_value.__enter__.return_value
        with pytest.raises(projects.ProjectNotFoundError):
            boards.get_board(23, 31, 7)

    session.scalar.assert_not_called()


def test_board_lookup_returns_not_found_when_board_belongs_to_another_project():
    with (
        patch("controllers.authentication.session_account", return_value=ACCOUNT),
        patch("services.boards.get_board", side_effect=boards.BoardNotFoundError),
    ):
        response = client.get(BOARDS_URL + "/31")

    assert response.status_code == 404
    assert response.json() == {"detail": "Board not found."}
    assert response.headers["cache-control"] == "no-store"


def test_board_creation_adds_the_board_and_columns_in_one_transaction():
    board = BoardRecord(name="Work", columns=[BoardColumnRecord(name="Queue", position=0)])
    with patch("services.boards.sessions.begin") as begin, patch("services.boards.lock_project_for_owner") as lock:
        session = begin.return_value.__enter__.return_value

        assert boards.create_board(23, 7, board) is board

    lock.assert_called_once_with(session, 23, 7)
    session.add.assert_called_once_with(board)
    assert board.project_id == 23
    assert board.columns[0].name == "Queue"
    begin.return_value.__exit__.assert_called_once_with(None, None, None)


def test_board_creation_does_not_publish_when_the_write_fails():
    with (
        patch("controllers.authentication.session_account", return_value=ACCOUNT),
        patch("services.boards.create_board", side_effect=projects.ProjectNotFoundError),
        patch("controllers.boards.notify_board_created", new_callable=AsyncMock) as notify,
    ):
        response = client.post(BOARDS_URL, json={"name": "Work"}, headers=HEADERS)

    assert response.status_code == 404
    notify.assert_not_awaited()


@pytest.mark.parametrize(("host", "origin", "allowed"), [
    ("127.0.0.1:8000", "http://127.0.0.1:8000", True),
    ("localhost:8000", "http://localhost:8000", True),
    ("[::1]:8000", "http://[::1]:8000", True),
    ("laban.example.com", "https://laban.example.com", True),
    ("laban.example.com", "http://laban.example.com", False),
    ("localhost:8000", "http://localhost:5173", False),
    ("localhost:8000", "https://other.example.com", False),
])
def test_socket_transport_accepts_same_origin_loopback_http_in_a_standard_deployment(monkeypatch, host, origin, allowed):
    monkeypatch.delenv("DEV_MODE", raising=False)
    origins = socket_server.eio._cors_allowed_origins({"HTTP_HOST": host, "HTTP_ORIGIN": origin})
    assert (origin in origins) is allowed


@pytest.mark.parametrize(
    ("notify", "event"), [(notify_board_created, "boards:created"), (notify_board_updated, "boards:updated")]
)
def test_board_events_reach_each_live_session_of_current_project_members(notify, event):
    rooms = {
        "account:7": [("first", "engine-1"), ("second", "engine-2"), ("expired", "engine-3")],
        "account:8": [("other-member", "engine-4")],
        "account:9": [("outsider", "engine-5")],
    }
    accounts = {
        b"first": ACCOUNT,
        b"second": ACCOUNT,
        b"other-member": AccountRecord(id=8),
        b"outsider": AccountRecord(id=9),
    }
    with (
        patch("realtime.project_member_ids", return_value=[7, 8]) as members,
        patch("realtime.socket_server.manager.get_participants", side_effect=lambda _, room: rooms[room]) as sockets,
        patch("realtime.socket_server.get_session", side_effect=lambda sid: {"digest": sid.encode()}) as get_session,
        patch("realtime.session_account_for_digest", side_effect=accounts.get),
        patch("realtime.socket_server.disconnect", new_callable=AsyncMock) as disconnect,
        patch("realtime.socket_server.emit", new_callable=AsyncMock) as emit,
    ):
        asyncio.run(notify(23, 31))

    members.assert_called_once_with(23)
    assert sockets.call_args_list == [call("/", "account:7"), call("/", "account:8")]
    assert call("outsider") not in get_session.await_args_list
    disconnect.assert_awaited_once_with("expired")
    assert emit.await_args_list == [
        call(event, {"projectId": 23, "boardId": 31}, to=sid)
        for sid in ("first", "second", "other-member")
    ]


def test_updating_board_settings_preserves_column_identity():
    column = BoardColumnRecord(id=41, name="Queue", position=0, is_workflow_start=False, is_completion=False)
    board = BoardRecord(id=31, project_id=23, name="Work", theme="clay", columns=[column])
    with patch("services.boards.sessions.begin") as begin, patch("services.boards.lock_project_for_owner") as lock:
        session = begin.return_value.__enter__.return_value
        session.scalar.return_value = board

        updated = boards.update_board(
            23, 31, 7, name="Renamed", theme=None, background_image_key=None, publish_to_google_calendar=True
        )

    lock.assert_called_once_with(session, 23, 7)
    assert updated.name == "Renamed"
    assert updated.theme is None
    assert updated.publish_to_google_calendar is True
    assert updated.columns == [column]


def test_board_settings_update_reorders_and_renames_saved_columns_atomically():
    doing = BoardColumnRecord(id=41, position=0, name="Doing", is_workflow_start=True, is_completion=False)
    done = BoardColumnRecord(id=42, position=1, name="Done", is_workflow_start=False, is_completion=True)
    removed = BoardColumnRecord(id=43, position=2, name="Unused", is_workflow_start=False, is_completion=False)
    board = BoardRecord(id=31, project_id=23, name="Work", columns=[doing, done, removed])
    version = board.settings_version
    url = f"{BOARDS_URL}/31/settings"
    with (
        patch("controllers.authentication.session_account", return_value=ACCOUNT),
        patch("services.boards.sessions.begin") as begin,
        patch("services.boards.lock_project_for_owner") as lock,
        patch("controllers.boards.notify_board_updated", new_callable=AsyncMock) as notify,
    ):
        session = begin.return_value.__enter__.return_value
        session.scalar.return_value = board

        def check_markers_released():
            assert doing.is_workflow_start is False
            assert done.is_completion is False
            assert [column.id for column in board.columns] == [41, 42, 43]

        def commit(*_):
            assert board.columns[-1].id is None
            board.columns[-1].id = 44

        session.flush.side_effect = check_markers_released
        begin.return_value.__exit__.side_effect = commit
        response = client.put(url, headers=HEADERS, json={
            "name": "Renamed",
            "settings_version": version,
            "columns": [
                {"id": 42, "name": "Review", "is_workflow_start": True},
                {"id": 41, "name": "Published"},
                {"name": "Closed", "is_completion": True},
            ],
        })

    assert response.status_code == 200
    assert response.json()["settings_version"] != version
    assert response.json()["name"] == "Renamed"
    assert [(column.id, column.name, column.position) for column in board.columns] == [
        (42, "Review", 0), (41, "Published", 1), (44, "Closed", 2),
    ]
    assert board.columns[0] is done and board.columns[1] is doing
    assert done.is_workflow_start is True and board.columns[2].is_completion is True
    lock.assert_called_once_with(session, 23, 7)
    session.flush.assert_called_once_with()
    notify.assert_awaited_once_with(23, 31)


@pytest.mark.parametrize(
    ("columns", "version"),
    [
        ([], "a" * 64),
        ([{"name": "Queue"}, {"name": " queue "}], "a" * 64),
        ([{"id": 41, "name": "Queue"}, {"id": 41, "name": "Closed"}], "a" * 64),
        ([{"name": "Queue"}], None),
    ],
)
def test_board_update_rejects_invalid_layouts(columns, version):
    with (
        patch("controllers.authentication.session_account", return_value=ACCOUNT),
        patch("services.boards.update_board") as update,
    ):
        response = client.put(
            f"{BOARDS_URL}/31/settings", headers=HEADERS,
            json={"name": "Work", "settings_version": version, "columns": columns},
        )

    assert response.status_code == 422
    update.assert_not_called()


@pytest.mark.parametrize(("stale", "status"), [(True, 409), (False, 422)])
def test_board_update_rejects_stale_settings_or_columns_from_another_board(stale, status):
    column = BoardColumnRecord(id=41, position=0, name="Doing", is_workflow_start=True, is_completion=False)
    board = BoardRecord(id=31, project_id=23, name="Work", columns=[column])
    with (
        patch("controllers.authentication.session_account", return_value=ACCOUNT),
        patch("services.boards.sessions.begin") as begin,
        patch("services.boards.lock_project_for_owner"),
        patch("controllers.boards.notify_board_updated", new_callable=AsyncMock) as notify,
    ):
        session = begin.return_value.__enter__.return_value
        session.scalar.return_value = board
        response = client.put(f"{BOARDS_URL}/31/settings", headers=HEADERS, json={
            "name": "Renamed",
            "settings_version": "0" * 64 if stale else board.settings_version,
            "columns": [{"id": 99, "name": "Out of scope"}],
        })

    assert response.status_code == status
    assert board.name == "Work"
    assert board.columns == [column]
    assert column.is_workflow_start
    session.flush.assert_not_called()
    notify.assert_not_awaited()


@pytest.mark.parametrize(("method", "suffix"), [("POST", ""), ("PUT", "/31/settings")])
def test_members_cannot_create_boards_or_update_settings(method, suffix):
    with (
        patch("controllers.authentication.session_account", return_value=ACCOUNT),
        patch("services.boards.sessions.begin") as begin,
        patch("controllers.boards.notify_board_created") as created,
        patch("controllers.boards.notify_board_updated") as updated,
    ):
        session = begin.return_value.__enter__.return_value
        session.execute.return_value.one_or_none.return_value = (ProjectRecord(id=23), ProjectRole.MEMBER)
        response = client.request(method, BOARDS_URL + suffix, json={"name": "Work"}, headers=HEADERS)

    assert response.status_code == 403
    assert response.json() == {"detail": "Only project owners can do that."}
    session.add.assert_not_called()
    created.assert_not_awaited()
    updated.assert_not_awaited()
