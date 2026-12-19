from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from database import LegacyCardDetails, _migrate_card_details
from main import app
from models import AccountRecord, BoardColumnRecord, BoardRecord, CardRecord
from models.cards import ProjectTag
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
        ready=False,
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
    session.scalars.side_effect = [[second, first], []]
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


def test_collaboration_updates_and_activity_include_only_the_new_comment(workspace):
    from datetime import UTC, datetime

    session, _, notify = workspace
    item = card(1, 41, 0)
    session.get.return_value = item
    members = [ACCOUNT, AccountRecord(id=8, display_name="Alex")]
    tags = [
        ProjectTag(id=4, title="Home", color="#daf38a", version=1),
        ProjectTag(id=5, title="Urgent", color="#ff1234", version=1),
    ]
    session.scalars.side_effect = [[item], tags, members, [2], members]

    def assign_comment_id():
        item.comments[-1].id = 12
        item.comments[-1].created_at = datetime.now(UTC)

    session.flush.side_effect = assign_comment_id
    response = client.put(
        f"{URL}/1",
        headers=HEADERS,
        json={
            "title": "Work",
            "column_id": 41,
            "version": 1,
            "assignee_ids": [8, 7, 8],
            "tag_ids": [4, 4, 5],
            "blocker_ids": [2],
            "comment": " Ready ",
            "description": "Draft https://example.org/draft",
        },
    )
    assert response.status_code == 200
    data = response.json()
    assert data["assignee_ids"] == [7, 8]
    assert data["tags"] == [
        {"id": 4, "title": "Home", "color": "#daf38a", "version": 1},
        {"id": 5, "title": "Urgent", "color": "#ff1234", "version": 1},
    ]
    assert data["blocker_ids"] == [2] and "related_ids" not in data
    assert data["description"] == "Draft https://example.org/draft"
    assert "attachment" not in data
    assert data["comments"][0]["actor_id"] == 7
    assert data["comments"][0]["body"] == "Ready"
    event = session.add.call_args.args[0]
    assert event.before["assignees"] == []
    assert event.after["assignees"] == ["Member", "Alex"]
    assert event.after["comment"] == "Ready"
    assert "comments" not in event.after
    notify.assert_awaited_once_with(23, 31)


@pytest.mark.parametrize(
    "invalid",
    [
        {"related_ids": [1]},
        {"blocker_ids": [99]},
        {"assignee_ids": [99]},
        {"attachment": "javascript:alert(1)"},
        {"tag_ids": [99]},
        {"tags": [{"title": "Work", "color": "red"}]},
        {"comment": " "},
    ],
)
def test_invalid_collaboration_is_rejected(workspace, invalid):
    session, _, notify = workspace
    session.get.return_value = card(1, 41, 0)
    session.scalars.return_value = []
    response = client.put(
        f"{URL}/1",
        headers=HEADERS,
        json={
            "title": "Work",
            "column_id": 41,
            "version": 1,
            **invalid,
        },
    )
    assert response.status_code == 422
    session.add.assert_not_called()
    notify.assert_not_awaited()


def test_assignee_options_require_access_and_hide_member_emails():
    with (
        patch("controllers.authentication.session_account", return_value=ACCOUNT),
        patch("services.cards.sessions") as sessions,
        patch("services.cards.require_project_access") as access,
    ):
        session = sessions.return_value.__enter__.return_value
        session.scalars.return_value = [ACCOUNT]
        response = client.get("/api/projects/23/assignees")
        access.assert_called_once_with(session, 23, 7)
        assert response.json() == [{"id": 7, "display_name": "Member"}]
        access.side_effect = projects.ProjectNotFoundError
        assert client.get("/api/projects/23/assignees").status_code == 404


def test_deleting_a_blocker_updates_dependent_history_and_rejects_stale_edits(
    workspace,
):
    from models.cards import CardLink

    session, _, _ = workspace
    target, source = card(1, 41, 0), card(2, 42, 0)
    source.links = [CardLink(target_id=1, blocker=True)]
    session.get.return_value = target
    session.scalars.side_effect = [[target], [source]]
    cards.save_card(23, 31, ACCOUNT, None, card_id=1, version=1)
    event = session.add.call_args_list[0].args[0]
    assert event.card_id == source.id
    assert event.before["blocker_ids"] == [1] and event.after["blocker_ids"] == []
    session.get.return_value = source
    with pytest.raises(cards.CardChangedError):
        cards.save_card(23, 31, ACCOUNT, None, card_id=2, version=1)


def test_removing_member_logs_assignment_change(workspace):
    from models.cards import CardAssignment

    session, _, _ = workspace
    item = card(1, 41, 0)
    item.assignments = [CardAssignment(project_id=23, account_id=8)]
    session.execute.return_value = [(item, session.scalar.return_value)]
    session.scalars.return_value = [AccountRecord(id=8, display_name="Alex")]
    session.get.return_value = ACCOUNT
    with patch("services.projects._member_for_change"):
        projects.remove_member(23, 7, 8)
    event = session.add.call_args.args[0]
    assert item.version == 2 and item.assignee_ids == []
    assert event.before["assignees"] == ["Alex"]
    assert event.after["assignees"] == []


def test_legacy_tags_are_shared_only_within_their_project(workspace):
    session, _, _ = workspace
    first, second, other = (card(i, 41, i) for i in range(3))
    home = LegacyCardDetails(tags=[{"title": "Home", "color": "#ffee00"}])
    duplicate = LegacyCardDetails(tags=["home"])
    separate = LegacyCardDetails(tags=["Home"])
    session.execute.return_value.all.return_value = [
        (first, 31, home),
        (second, 31, duplicate),
        (other, 32, separate),
    ]
    _migrate_card_details(session)
    assert first.tags[0] is second.tags[0]
    assert second.tags[0].color == "#ffee00"
    assert first.tags[0] is not other.tags[0]
    assert other.tags[0].project_id == 32
    assert home.tags == duplicate.tags == separate.tags == []


TAG_URL = "/api/projects/23/boards/31/tags"


def test_tag_update_changes_every_linked_card_and_records_history(workspace):
    session, lock, notify = workspace
    board = session.scalar.return_value
    session.scalar.side_effect = [board, None, board, board]
    tag = ProjectTag(
        id=4, project_id=23, title="Home", title_key="home", version=1, color="#daf38a"
    )
    session.get.return_value = tag
    items = [card(1, 41, 0), card(2, 42, 0)]
    for item in items:
        item.tags = [tag]
    session.scalars.return_value = items
    response = client.put(
        f"{TAG_URL}/4",
        headers=HEADERS,
        json={"title": " Kitchen ", "color": "#ffaabb", "version": 1},
    )
    assert response.json() == {
        "id": 4,
        "version": 2,
        "title": "Kitchen",
        "color": "#ffaabb",
    }
    lock.assert_called_once_with(session, 23, 7)
    notify.assert_awaited_once_with(23, 31)
    assert all(item.tags[0].title == "Kitchen" for item in items)
    events = [call.args[0] for call in session.add.call_args_list[1:]]
    assert [event.card_id for event in events] == [1, 2]
    for event in events:
        assert event.before["tags"][0]["title"] == "Home"
        assert event.after["tags"][0]["color"] == "#ffaabb"


def test_tag_writes_reject_other_projects_conflicts_and_invalid_colors(workspace):
    session, _, notify = workspace
    tag = ProjectTag(id=9, project_id=24, version=2)
    session.get.return_value = tag
    data = {"title": "Work", "version": 1}
    assert client.put(f"{TAG_URL}/9", headers=HEADERS, json=data).status_code == 422
    tag.project_id = 23
    assert client.put(f"{TAG_URL}/9", headers=HEADERS, json=data).status_code == 409
    session.scalar.side_effect = [session.scalar.return_value, 9]
    assert (
        client.post(TAG_URL, headers=HEADERS, json={"title": "WORK"}).status_code == 409
    )
    assert (
        client.post(
            TAG_URL, headers=HEADERS, json={"title": "Work", "color": "red"}
        ).status_code
        == 422
    )
    notify.assert_not_awaited()


@pytest.mark.parametrize(
    "description, expected",
    [
        ("", "https://example.org/file"),
        ("Draft", "Draft\n\nhttps://example.org/file"),
        ("See https://example.org/file", "See https://example.org/file"),
    ],
)
def test_legacy_attachment_moves_to_description_once(workspace, description, expected):
    session, _, _ = workspace
    item = card(1, 41, 0)
    item.description = description
    details = LegacyCardDetails(tags=[], attachment="https://example.org/file")
    session.execute.return_value.all.return_value = [(item, 31, details)]
    _migrate_card_details(session)
    _migrate_card_details(session)
    assert item.description == expected
    assert details.attachment is None
    assert item.version == (1 if description == expected else 2)


def test_legacy_related_links_become_description_references_in_both_directions(
    workspace,
):
    from database import _migrate_related_cards
    from models.cards import CardLink

    session, _, _ = workspace
    first, second = card(1, 41, 0), card(2, 41, 1)
    first.description = "See #2."
    second.description = "Existing text"
    link = CardLink(card_id=1, target_id=2, blocker=False)
    session.scalars.side_effect = [[link], [first, second]]
    _migrate_related_cards(session)
    assert first.description == "See #2." and first.version == 1
    assert second.description == "Existing text\n\n#1" and second.version == 2
    session.delete.assert_called_once_with(link)


def test_board_timings_keep_first_start_and_latest_completion_without_recounting_reopened_work():
    from datetime import UTC, datetime

    def at(day):
        return datetime(2026, 3, day, tzinfo=UTC)

    with (
        patch("controllers.authentication.session_account", return_value=ACCOUNT),
        patch("services.cards.sessions") as sessions,
        patch("services.cards.require_project_access") as access,
    ):
        session = sessions.return_value.__enter__.return_value
        session.scalar.return_value = BoardRecord(
            id=31, columns=[BoardColumnRecord(id=42, is_completion=True)]
        )
        session.execute.return_value = [
            (1, at(1), "created", False, False, "40"),
            (1, at(2), "moved", True, False, "41"),
            (1, at(3), "completed", False, True, "42"),
            (1, at(4), "reopened", True, False, "41"),
            (1, at(5), "completed", False, True, "42"),
            (2, at(1), "created", False, True, "42"),
            (2, at(6), "reopened", True, False, "41"),
            (3, at(7), "completed", False, True, "99"),
        ]
        response = client.get("/api/projects/23/boards/31/timings")
        access.assert_called_once_with(session, 23, 7)
        assert response.status_code == 200
        assert response.headers["cache-control"] == "no-store"
        first, reopened, previous_boundary = response.json()
        assert first == {
            "card_id": 1,
            "created_at": "2026-03-01T00:00:00Z",
            "started_at": "2026-03-02T00:00:00Z",
            "completed_at": "2026-03-05T00:00:00Z",
        }
        assert reopened["completed_at"] is None
        assert previous_boundary["completed_at"] is None
        assert previous_boundary["created_at"] is None


def test_board_timings_require_project_access_and_a_matching_board():
    with (
        patch("controllers.authentication.session_account", return_value=ACCOUNT),
        patch("services.cards.sessions") as sessions,
        patch("services.cards.require_project_access") as access,
    ):
        session = sessions.return_value.__enter__.return_value
        access.side_effect = projects.ProjectNotFoundError
        assert client.get("/api/projects/23/boards/31/timings").status_code == 404
        access.side_effect = None
        session.scalar.return_value = None
        assert client.get("/api/projects/23/boards/31/timings").status_code == 404
        session.execute.assert_not_called()


def test_board_card_list_exposes_last_activity_without_adding_it_to_writable_card_fields():
    from datetime import UTC, datetime

    item = card(1, 41, 0)
    item.last_activity_at = datetime(2026, 4, 3, 12, tzinfo=UTC)
    with (
        patch("controllers.authentication.session_account", return_value=ACCOUNT),
        patch("services.cards.sessions") as sessions,
        patch("services.cards.require_project_access") as access,
    ):
        session = sessions.return_value.__enter__.return_value
        session.scalar.return_value = BoardRecord(
            id=31, columns=[BoardColumnRecord(id=41)]
        )
        session.scalars.return_value = [item]
        response = client.get(URL)
        access.assert_called_once_with(session, 23, 7)
        assert response.json()[0]["last_activity_at"] == "2026-04-03T12:00:00Z"
        assert "last_activity_at" not in CardUpdate.model_fields


BACKLOG = "/api/projects/23/backlog/cards"


def test_backlog_creation_is_ranked_without_a_board(workspace):
    session, lock, notify = workspace
    first = card(1, None, 0)
    first.backlog_project_id = 23
    session.scalars.return_value = [first]

    def assign_id():
        session.add.call_args.args[0].id = 2

    session.flush.side_effect = assign_id
    response = client.post(
        BACKLOG, headers=HEADERS, json={"title": "Plan", "column_id": None, "ready": True}
    )
    assert response.status_code == 201
    lock.assert_called_once_with(session, 23, 7)
    session.scalar.assert_not_called()
    notify.assert_awaited_once_with(23, None)
    created = session.add.call_args_list[0].args[0]
    assert created.backlog_project_id == 23 and created.position == 1
    assert response.json()["ready"] is True
    event = session.add.call_args.args[0]
    assert event.after["board_id"] is None and event.after["status"] == "Ready"


def test_backlog_transfer_and_reordering_preserve_identity_history_and_tags(workspace):
    session, _, _ = workspace
    moving, sibling, waiting = card(1, 41, 0), card(2, 41, 1), card(3, None, 0)
    waiting.backlog_project_id = 23
    moving.tags = [ProjectTag(id=4, project_id=23, title="Work", color="#ffaa00", version=1)]
    session.get.return_value = moving
    session.scalars.return_value = [moving, sibling, waiting]

    def move(path, version, column_id, **changes):
        return client.put(
            f"{path}/1", headers=HEADERS,
            json={"title": "Work", "version": version, "column_id": column_id, **changes},
        )

    assert move(URL, 1, None).status_code == 200
    assert moving.backlog_project_id == 23 and moving.column_id is None
    assert moving.position == 1 and sibling.position == 0
    event = session.add.call_args.args[0]
    assert (event.before["board"], event.after["board"]) == ("Weekly", "Backlog")
    session.scalars.return_value = [waiting, moving]
    assert move(BACKLOG, 1, None, position=0).status_code == 409
    assert move(BACKLOG, 2, None, position=0, ready=True).status_code == 200
    assert moving.ready and moving.position == 0 and waiting.position == 1
    session.scalars.return_value = [moving, waiting, sibling]
    response = move(BACKLOG, 3, 41, ready=True)
    assert response.status_code == 200
    assert moving.id == 1 and moving.column_id == 41 and moving.backlog_project_id is None
    assert not moving.ready and moving.position == 1 and waiting.position == 0
    assert response.json()["tags"][0]["id"] == 4
    event = session.add.call_args.args[0]
    assert (event.before["board"], event.after["board"]) == ("Backlog", "Weekly")


def test_backlog_rejects_wrong_project_card_and_destination(workspace):
    session, lock, notify = workspace
    waiting = card(1, None, 0)
    waiting.backlog_project_id = 24
    session.get.return_value = waiting
    assert client.delete(f"{BACKLOG}/1?version=1", headers=HEADERS).status_code == 404
    waiting.backlog_project_id = 23
    session.scalar.return_value = None
    response = client.put(
        f"{BACKLOG}/1", headers=HEADERS, json={"title": "Work", "version": 1, "column_id": 99}
    )
    assert response.status_code == 422
    lock.side_effect = projects.ProjectNotFoundError
    assert client.delete(f"{BACKLOG}/1?version=1", headers=HEADERS).status_code == 404
    session.delete.assert_not_called()
    notify.assert_not_awaited()


def test_backlog_deletion_compacts_rank_and_records_history(workspace):
    session, _, _ = workspace
    first, second = card(1, None, 0), card(2, None, 1)
    first.backlog_project_id = second.backlog_project_id = 23
    session.get.return_value = first
    session.scalars.side_effect = [[first, second], []]
    assert client.delete(f"{BACKLOG}/1?version=1", headers=HEADERS).status_code == 204
    session.delete.assert_called_once_with(first)
    assert second.position == 0 and second.version == 2
    assert session.add.call_args.args[0].before["board"] == "Backlog"


def test_project_tag_edit_records_both_board_and_backlog_history(workspace):
    session, _, notify = workspace
    tag = ProjectTag(id=4, project_id=23, title="Work", title_key="work", color="#ffffff", version=1)
    board = session.scalar.return_value
    session.scalar.side_effect = [None, board]
    session.get.return_value = tag
    items = [card(1, None, 0), card(2, 41, 0)]
    items[0].backlog_project_id = 23
    for item in items:
        item.tags = [tag]
    session.scalars.return_value = items
    response = client.put(
        "/api/projects/23/tags/4", headers=HEADERS, json={"title": "Planning", "version": 1}
    )
    assert response.status_code == 200
    events = [call.args[0] for call in session.add.call_args_list[1:]]
    assert [event.after["board"] for event in events] == ["Backlog", "Weekly"]
    assert all(event.after["tags"][0]["title"] == "Planning" for event in events)
    notify.assert_awaited_once_with(23, None)
