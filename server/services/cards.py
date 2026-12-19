from sqlalchemy import func, select
from sqlalchemy.orm import lazyload, with_expression

from database import sessions
from models import (
    AccountRecord,
    ActivityRecord,
    BoardColumnRecord,
    BoardRecord,
    CardRecord,
)
from models.cards import CardAssignment, CardComment, CardLink, ProjectTag
from views.cards import CardInput, CardTiming, CardUpdate, TagInput, TagUpdate

from .boards import BoardColumnNotFoundError, BoardError, _find_board
from .galeed import members, record, snapshot
from .projects import lock_project_for_member, require_project_access


class CardNotFoundError(BoardError):
    pass


class CardChangedError(BoardError):
    pass


class InvalidCollaborationError(BoardError):
    pass


class TagConflictError(BoardError):
    pass


class InvalidTagError(BoardError):
    pass


def list_tags(project_id: int, board_id: int | None, account_id: int):
    with sessions() as session:
        require_project_access(session, project_id, account_id)
        if board_id is not None:
            _find_board(session, project_id, board_id)
        return list(
            session.scalars(
                select(ProjectTag)
                .where(ProjectTag.project_id == project_id)
                .order_by(ProjectTag.id)
            )
        )


def save_tag(
    project_id: int,
    board_id: int | None,
    actor: AccountRecord,
    data: TagInput | TagUpdate,
    tag_id: int | None = None,
):
    with sessions.begin() as session:
        lock_project_for_member(session, project_id, actor.id)
        if board_id is not None:
            _find_board(session, project_id, board_id)
        key = data.title.casefold()
        tag = ProjectTag(project_id=project_id)
        if tag_id is not None:
            tag = session.get(ProjectTag, tag_id)
            if tag is None or tag.project_id != project_id:
                raise InvalidTagError
            if tag.version != data.version:
                raise TagConflictError
            if (tag.title, tag.color) == (data.title, data.color):
                return tag

        duplicate = session.scalar(
            select(ProjectTag.id).where(
                ProjectTag.project_id == project_id, ProjectTag.title_key == key
            )
        )
        if duplicate is not None and duplicate != tag_id:
            raise TagConflictError

        affected = []
        if tag_id is not None:
            query = select(CardRecord).where(CardRecord.tags.any(ProjectTag.id == tag_id))
            for card in session.scalars(query):
                board = _column_board(session, project_id, card.column_id)
                affected.append((card, board, snapshot(board, card)))
            tag.version += 1
        tag.title, tag.title_key, tag.color = data.title, key, data.color
        session.add(tag)
        # Cards reference stable IDs. Editing the shared definition leaves open card drafts valid.
        for card, board, before in affected:
            record(
                session,
                project_id,
                actor,
                card,
                "edited tags on",
                before,
                snapshot(board, card),
            )
    return tag


def assignees(project_id: int, account_id: int):
    with sessions() as session:
        require_project_access(session, project_id, account_id)
        return list(session.scalars(members(project_id)))


def _column_board(session, project_id, column_id):
    if column_id is None:
        return None
    board = session.scalar(
        select(BoardRecord)
        .join(BoardColumnRecord, BoardColumnRecord.board_id == BoardRecord.id)
        .where(BoardRecord.project_id == project_id, BoardColumnRecord.id == column_id)
    )
    if board is None:
        raise BoardColumnNotFoundError
    return board


def _project_cards(project_id):
    columns = select(BoardColumnRecord.id).join(BoardRecord).where(BoardRecord.project_id == project_id)
    return (CardRecord.backlog_project_id == project_id) | CardRecord.column_id.in_(columns)


def _collaboration(session, project_id, card, data):
    fields = data.model_fields_set
    if "tag_ids" in fields and set(data.tag_ids) != {tag.id for tag in card.tags}:
        tags = (
            list(
                session.scalars(
                    select(ProjectTag)
                    .where(ProjectTag.project_id == project_id, ProjectTag.id.in_(data.tag_ids))
                    .order_by(ProjectTag.id)
                )
            )
            if data.tag_ids
            else []
        )
        if len(tags) != len(set(data.tag_ids)):
            raise InvalidTagError
        card.tags = tags
    if "assignee_ids" in fields and data.assignee_ids != card.assignee_ids:
        if data.assignee_ids:
            accounts = session.scalars(members(project_id))
            if set(data.assignee_ids) - {member.id for member in accounts}:
                raise InvalidCollaborationError
        existing = {item.account_id: item for item in card.assignments}
        card.assignments = [
            existing.get(uid)
            or CardAssignment(project_id=project_id, account_id=uid)
            for uid in data.assignee_ids
        ]

    if "blocker_ids" not in fields or data.blocker_ids == card.blocker_ids:
        return
    targets = set(data.blocker_ids)
    if card.id in targets:
        raise InvalidCollaborationError
    if targets:
        ids = session.scalars(
            select(CardRecord.id).where(
                _project_cards(project_id),
                CardRecord.id.in_(targets),
            )
        )
        if targets != set(ids):
            raise InvalidCollaborationError
    existing = {link.target_id: link for link in card.links}
    card.links = [
        existing.get(target) or CardLink(target_id=target, blocker=True)
        for target in data.blocker_ids
    ]


def list_cards(project_id: int, board_id: int | None, account_id: int) -> list[CardRecord]:
    with sessions() as session:
        require_project_access(session, project_id, account_id)
        board = _find_board(session, project_id, board_id) if board_id is not None else None
        latest = (
            select(func.max(ActivityRecord.occurred_at))
            .where(ActivityRecord.project_id == project_id, ActivityRecord.card_id == CardRecord.id)
            .correlate(CardRecord)
            .scalar_subquery()
        )
        query = _ordered_cards(project_id, [c.id for c in board.columns] if board else [None]).options(
            with_expression(CardRecord.last_activity_at, latest)
        )
        return list(session.scalars(query))


def _ordered_cards(project_id, column_ids):
    location = CardRecord.column_id.in_([value for value in column_ids if value is not None])
    if None in column_ids:
        location = location | (CardRecord.backlog_project_id == project_id)
    return (
        select(CardRecord)
        .where(location)
        .order_by(CardRecord.column_id, CardRecord.position)
    )


def activity(
    project_id: int, account_id: int, card_id: int | None
) -> list[ActivityRecord]:
    with sessions() as session:
        require_project_access(session, project_id, account_id)
        query = select(ActivityRecord).where(ActivityRecord.project_id == project_id)
        if card_id is not None:
            query = query.where(ActivityRecord.card_id == card_id)
        return list(session.scalars(query.order_by(ActivityRecord.id.desc())))


def _reorder(
    rows: list[CardRecord], card: CardRecord, position: int | None, deleting: bool
):
    siblings = [
        row for row in rows if row is not card and row.column_id == card.column_id
    ]
    if not deleting:
        siblings.insert(
            len(siblings) if position is None else min(position, len(siblings)), card
        )
    others = [
        row for row in rows if row is not card and row.column_id != card.column_id
    ]
    for group in (siblings, others):
        for index, row in enumerate(group):
            if row.position != index:
                row.position = index
                if row is not card:
                    row.version += 1


def save_card(
    project_id: int,
    board_id: int | None,
    actor: AccountRecord,
    data: CardInput | CardUpdate | None,
    *,
    card_id: int | None = None,
    version: int | None = None,
) -> CardRecord:
    with sessions.begin() as session:
        lock_project_for_member(session, project_id, actor.id)
        board = _find_board(session, project_id, board_id) if board_id is not None else None
        columns = {column.id for column in board.columns} if board else set()
        destination = board
        if data:
            if data.column_id is None:
                if board and card_id is None:
                    raise BoardColumnNotFoundError
                destination = None
            elif not board and card_id is not None:
                destination = _column_board(session, project_id, data.column_id)
            elif data.column_id not in columns:
                raise BoardColumnNotFoundError

        affected = {data.column_id} if data else set()
        before = None
        if card_id is None:
            card = CardRecord(version=1, ready=False)
        else:
            card = session.get(CardRecord, card_id)
            if card is None or (
                card.column_id not in columns if board else card.backlog_project_id != project_id
            ):
                raise CardNotFoundError
            if card.version != version:
                raise CardChangedError
            before = snapshot(board, card)
            affected.add(card.column_id)

        rows = list(session.scalars(_ordered_cards(project_id, affected).options(lazyload("*"))))
        if data is None:
            incoming = (
                select(CardRecord)
                .join(CardLink, CardLink.card_id == CardRecord.id)
                .where(CardLink.target_id == card.id, _project_cards(project_id))
                .distinct()
            )
            for source in list(session.scalars(incoming)):
                source_board = _column_board(session, project_id, source.column_id)
                previous = snapshot(source_board, source)
                source.links = [
                    link for link in source.links if link.target_id != card.id
                ]
                source.version += 1
                record(
                    session,
                    project_id,
                    actor,
                    source,
                    "unlinked",
                    previous,
                    snapshot(source_board, source),
                )
            _reorder(rows, card, None, deleting=True)
            session.delete(card)
            action, after = "deleted", None
        else:
            position = data.position
            if before and position is None and card.column_id == data.column_id:
                position = card.position
            with session.no_autoflush:
                _collaboration(session, project_id, card, data)
            card.backlog_project_id = project_id if destination is None else None
            card.ready = data.ready if destination is None else False
            for field in (
                "title",
                "description",
                "column_id",
                "start_date",
                "due_date",
            ):
                setattr(card, field, getattr(data, field))
            _reorder(rows, card, position, deleting=False)
            action = "created"
            if before:
                if not data.comment and before == snapshot(destination, card):
                    return card
                card.version += 1
                action = "edited"
                if (before["column_id"], before["position"]) != (
                    card.column_id,
                    card.position,
                ):
                    action = "moved"
            if data.comment:
                card.comments.append(
                    CardComment(
                        actor_id=actor.id, actor=actor.display_name, body=data.comment
                    )
                )
            session.add(card)
            session.flush()
            after = snapshot(destination, card)
            if data.comment:
                after["comment"] = data.comment
                if before and action == "edited":
                    action = "commented on"
            if after["is_completion"] and not (before and before["is_completion"]):
                action = "completed" if before else "created"
            elif before and before["is_completion"] and not after["is_completion"]:
                action = "reopened"

        record(session, project_id, actor, card, action, before, after)
    return card


def workflow_timings(
    project_id: int, board_id: int, account_id: int
) -> list[CardTiming]:
    """Project Galeed transitions onto current cards without returning private event payloads."""
    with sessions() as session:
        require_project_access(session, project_id, account_id)
        board = _find_board(session, project_id, board_id)
        event = ActivityRecord
        after = event.after
        # Reordering and field edits in an active column do not start a new interval.
        query = (
            select(
                event.card_id,
                event.occurred_at,
                event.action,
                after["is_workflow_start"].as_boolean(),
                after["is_completion"].as_boolean(),
                after["column_id"].as_string(),
            )
            .join(CardRecord, CardRecord.id == event.card_id)
            .where(
                event.project_id == project_id,
                CardRecord.column_id.in_([column.id for column in board.columns]),
                after["board_id"].as_string() == str(board_id),
                (event.action == "created")
                | (
                    event.before["column_id"].as_string().is_distinct_from(after["column_id"].as_string())
                ),
            )
            .order_by(event.id)
        )
        completion = next((str(c.id) for c in board.columns if c.is_completion), None)
        timings = {}
        for card_id, at, action, started, finished, column_id in session.execute(query):
            if card_id not in timings:
                timings[card_id] = CardTiming(card_id=card_id)
            timing = timings[card_id]
            if action == "created":
                timing.created_at = at
            if started and timing.started_at is None:
                timing.started_at = at
            # A reopened card retains its first start but loses the previous completion.
            timing.completed_at = at if finished and column_id == completion else None
        return list(timings.values())
