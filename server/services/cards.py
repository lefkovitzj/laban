from sqlalchemy import select

from database import sessions
from models import AccountRecord, ActivityRecord, BoardRecord, CardRecord
from views.cards import Card, CardInput, CardUpdate

from .boards import BoardColumnNotFoundError, BoardError, _find_board
from .projects import lock_project_for_member, require_project_access


class CardNotFoundError(BoardError):
    pass


class CardChangedError(BoardError):
    pass


def list_cards(project_id: int, board_id: int, account_id: int) -> list[CardRecord]:
    with sessions() as session:
        require_project_access(session, project_id, account_id)
        board = _find_board(session, project_id, board_id)
        return list(session.scalars(_ordered_cards([c.id for c in board.columns])))


def _ordered_cards(column_ids):
    return (
        select(CardRecord)
        .where(CardRecord.column_id.in_(column_ids))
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


def _snapshot(board: BoardRecord, card: CardRecord) -> dict:
    column = next(c for c in board.columns if c.id == card.column_id)
    return {
        **Card.model_validate(card).model_dump(mode="json"),
        "board_id": board.id,
        "board": board.name,
        "status": column.name,
        "is_workflow_start": column.is_workflow_start,
        "is_completion": column.is_completion,
    }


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
    board_id: int,
    actor: AccountRecord,
    data: CardInput | CardUpdate | None,
    *,
    card_id: int | None = None,
    version: int | None = None,
) -> CardRecord:
    with sessions.begin() as session:
        lock_project_for_member(session, project_id, actor.id)
        board = _find_board(session, project_id, board_id)
        columns = {column.id for column in board.columns}
        if data and data.column_id not in columns:
            raise BoardColumnNotFoundError

        affected = {data.column_id} if data else set()
        before = None
        if card_id is None:
            card = CardRecord(version=1)
        else:
            card = session.get(CardRecord, card_id)
            if card is None or card.column_id not in columns:
                raise CardNotFoundError
            if card.version != version:
                raise CardChangedError
            before = _snapshot(board, card)
            affected.add(card.column_id)

        rows = list(session.scalars(_ordered_cards(affected)))
        if data is None:
            _reorder(rows, card, None, deleting=True)
            session.delete(card)
            action, after = "deleted", None
        else:
            position = data.position
            if before and position is None and card.column_id == data.column_id:
                position = card.position
            for field, value in data.model_dump(
                exclude={"position", "version"}
            ).items():
                setattr(card, field, value)
            _reorder(rows, card, position, deleting=False)
            action = "created"
            if before:
                if before == _snapshot(board, card):
                    return card
                card.version += 1
                action = "edited"
                if (before["column_id"], before["position"]) != (
                    card.column_id,
                    card.position,
                ):
                    action = "moved"
            session.add(card)
            session.flush()
            after = _snapshot(board, card)
            if after["is_completion"] and not (before and before["is_completion"]):
                action = "completed" if before else "created"
            elif before and before["is_completion"] and not after["is_completion"]:
                action = "reopened"

        session.add(
            ActivityRecord(
                project_id=project_id,
                card_id=card.id,
                actor_id=actor.id,
                actor=actor.display_name,
                action=action,
                before=before,
                after=after,
            )
        )
    return card
