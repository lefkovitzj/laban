from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from main import app
from models import AccountRecord, BoardColumnRecord, BoardRecord, CardRecord
from services import boards, cards, projects
from views.cards import CardInput, CardUpdate

client = TestClient(app)
HEADERS = {"X-Laban-Request": "1"}
URL = "/api/projects/23/boards/31/cards"
ACCOUNT = AccountRecord(id=7, display_name="Member")


@pytest.fixture
def workspace():
    with (
        patch("controllers.authentication.session_account", return_value=ACCOUNT),
        patch("services.cards.sessions.begin") as begin,
        patch("services.cards.lock_project_for_member") as lock,
        patch("controllers.cards.notify_board_updated") as notify,
    ):
        session = begin.return_value.__enter__.return_value
        session.scalar.return_value = BoardRecord(
            id=31,
            name="Weekly",
            columns=[
                BoardColumnRecord(
                    id=41, name="Doing", is_workflow_start=True, is_completion=False
                ),
                BoardColumnRecord(
                    id=42, name="Done", is_workflow_start=False, is_completion=True
                ),
            ],
        )
        yield session, lock, notify


def card(number, column, position):
    return CardRecord(
        id=number,
        column_id=column,
        position=position,
        title="Work",
        description="",
        version=1,
    )


def test_card_creation_records_actor_and_dates(workspace):
    session, lock, notify = workspace

    def assign_id():
        session.add.call_args.args[0].id = 17

    session.flush.side_effect = assign_id
    response = client.post(
        URL,
        headers=HEADERS,
        json={"column_id": 41, "title": " Work ", "due_date": "2027-01-10"},
    )
    assert response.status_code == 201
    assert response.json()["title"] == "Work"
    assert response.json()["position"] == 0
    lock.assert_called_once_with(session, 23, 7)
    notify.assert_awaited_once_with(23, 31)
    event = session.add.call_args.args[0]
    assert (event.actor_id, event.card_id, event.action) == (7, 17, "created")
    assert event.before is None
    assert event.after["due_date"] == "2027-01-10"


def test_move_compacts_source_and_inserts_at_requested_destination(workspace):
    session, _, _ = workspace
    moving, next_card, done = card(1, 41, 0), card(2, 41, 1), card(3, 42, 0)
    session.get.return_value = moving
    session.scalars.return_value = [moving, next_card, done]
    response = client.put(
        f"{URL}/1",
        headers=HEADERS,
        json={
            "title": "Work",
            "column_id": 42,
            "position": 0,
            "version": 1,
        },
    )
    assert response.status_code == 200
    assert (moving.column_id, moving.position, next_card.position, done.position) == (
        42,
        0,
        0,
        1,
    )
    assert moving.version == next_card.version == done.version == 2
    event = session.add.call_args.args[0]
    assert event.action == "completed"
    assert event.before["status"] == "Doing"
    assert event.after["status"] == "Done"


def test_reorder_edit_and_deletion_retain_snapshots(workspace):
    session, _, _ = workspace
    first, second = card(1, 41, 0), card(2, 41, 1)
    session.get.return_value = second
    session.scalars.return_value = [first, second]
    data = CardUpdate(title="Review", column_id=41, position=0, version=1)
    cards.save_card(23, 31, ACCOUNT, data, card_id=2, version=1)
    assert (first.position, second.position) == (1, 0)
    assert session.add.call_args.args[0].before["title"] == "Work"
    response = client.delete(f"{URL}/2?version=2", headers=HEADERS)
    assert response.status_code == 204
    session.delete.assert_called_once_with(second)
    assert first.position == 0
    event = session.add.call_args.args[0]
    assert event.action == "deleted" and event.after is None
    assert event.before["title"] == "Review"


def test_stale_cross_board_and_unauthorized_changes_are_rejected(workspace):
    session, lock, notify = workspace
    session.get.return_value = card(1, 41, 0)
    assert client.delete(f"{URL}/1?version=2", headers=HEADERS).status_code == 409
    session.get.return_value.column_id = 99
    assert client.delete(f"{URL}/1?version=1", headers=HEADERS).status_code == 404
    with pytest.raises(boards.BoardColumnNotFoundError):
        cards.save_card(23, 31, ACCOUNT, CardInput(title="Work", column_id=99))
    lock.side_effect = projects.ProjectNotFoundError
    assert client.delete(f"{URL}/1?version=1", headers=HEADERS).status_code == 404
    notify.assert_not_awaited()
    session.add.assert_not_called()
    session.delete.assert_not_called()


def test_nonempty_column_cannot_be_removed(workspace):
    session, _, _ = workspace
    board = session.scalar.return_value
    session.scalars.return_value = [1]
    with pytest.raises(boards.ColumnOccupiedError):
        boards._update_columns(session, board, [board.columns[1]])
    assert len(board.columns) == 2


def test_invalid_dates_rejected_before_write(workspace):
    _, lock, _ = workspace
    response = client.post(
        URL,
        headers=HEADERS,
        json={
            "title": "Work",
            "column_id": 41,
            "start_date": "2027-01-11",
            "due_date": "2027-01-10",
        },
    )
    assert response.status_code == 422
    lock.assert_not_called()
