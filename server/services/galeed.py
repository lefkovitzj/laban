from sqlalchemy import select

from models import (
    AccountRecord,
    ActivityRecord,
    BoardRecord,
    CardRecord,
    ProjectMembership,
)
from views.cards import Card


def members(project_id: int):
    return (
        select(AccountRecord)
        .join(ProjectMembership, ProjectMembership.account_id == AccountRecord.id)
        .where(ProjectMembership.project_id == project_id)
        .order_by(AccountRecord.display_name, AccountRecord.id)
    )


def snapshot(board: BoardRecord, card: CardRecord) -> dict:
    column = next(c for c in board.columns if c.id == card.column_id)
    return {
        **Card.model_validate(card).model_dump(mode="json", exclude={"comments"}),
        "board_id": board.id,
        "board": board.name,
        "status": column.name,
        "is_workflow_start": column.is_workflow_start,
        "is_completion": column.is_completion,
    }


def record(session, project_id, actor, card, action, before, after):
    if any(state and state["assignee_ids"] for state in (before, after)):
        names = {
            member.id: member.display_name
            for member in session.scalars(members(project_id))
        }
        for state in (before, after):
            if state:
                state["assignees"] = [
                    names.get(uid, str(uid)) for uid in state["assignee_ids"]
                ]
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
