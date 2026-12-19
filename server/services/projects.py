from sqlalchemy import exists, select
from sqlalchemy.orm import Session

from database import sessions
from models import (
    AccountRecord,
    BoardColumnRecord,
    BoardRecord,
    CardRecord,
    ProjectMembership,
    ProjectRecord,
    ProjectRole,
)
from models.cards import CardAssignment
from models.projects import BoardView, ProjectBoardViews

from .galeed import record, snapshot


class ProjectError(Exception):
    pass


class ProjectNotFoundError(ProjectError):
    pass


class ProjectOwnerRequiredError(ProjectError):
    pass


class ProjectMemberNotFoundError(ProjectError):
    pass


class LastProjectOwnerError(ProjectError):
    pass


def require_project_access(
    session: Session, project_id: int, account_id: int, *, owner_only: bool = False
) -> tuple[ProjectRecord, ProjectRole]:
    access = session.execute(
        select(ProjectRecord, ProjectMembership.role)
        .join(ProjectMembership, ProjectMembership.project_id == ProjectRecord.id)
        .where(ProjectRecord.id == project_id, ProjectMembership.account_id == account_id)
    ).one_or_none()
    if access is None:
        raise ProjectNotFoundError
    project, role = access
    if owner_only and role != ProjectRole.OWNER:
        raise ProjectOwnerRequiredError
    return project, role


def lock_project_for_member(
    session: Session, project_id: int, account_id: int, *, owner_only: bool = False
) -> ProjectRecord:
    # Serialize with membership changes and recheck access after obtaining the lock.
    project_id_locked = session.scalar(
        select(ProjectRecord.id)
        .join(ProjectMembership, ProjectMembership.project_id == ProjectRecord.id)
        .where(ProjectRecord.id == project_id, ProjectMembership.account_id == account_id)
        .with_for_update(of=ProjectRecord)
    )
    if project_id_locked is None:
        raise ProjectNotFoundError
    project, _ = require_project_access(session, project_id, account_id, owner_only=owner_only)
    return project


def lock_project_for_owner(session: Session, project_id: int, account_id: int) -> ProjectRecord:
    return lock_project_for_member(session, project_id, account_id, owner_only=True)


def create_project(account_id: int, name: str) -> tuple[ProjectRecord, ProjectRole]:
    project = ProjectRecord(name=name)
    with sessions.begin() as session:
        session.add(project)
        session.flush()
        session.add(
            ProjectMembership(project_id=project.id, account_id=account_id, role=ProjectRole.OWNER)
        )
    return project, ProjectRole.OWNER


def list_projects(account_id: int) -> list[tuple[ProjectRecord, ProjectRole]]:
    with sessions() as session:
        rows = session.execute(
            select(ProjectRecord, ProjectMembership.role)
            .join(ProjectMembership, ProjectMembership.project_id == ProjectRecord.id)
            .where(ProjectMembership.account_id == account_id)
            .order_by(ProjectRecord.name, ProjectRecord.id)
        )
        return [(project, role) for project, role in rows]


def get_project(project_id: int, account_id: int) -> tuple[ProjectRecord, ProjectRole]:
    with sessions() as session:
        return require_project_access(session, project_id, account_id)


def rename_project(project_id: int, account_id: int, name: str) -> tuple[ProjectRecord, ProjectRole]:
    with sessions.begin() as session:
        project = lock_project_for_owner(session, project_id, account_id)
        project.name = name
    return project, ProjectRole.OWNER


def update_board_views(project_id: int, account_id: int, enabled: set[BoardView]) -> ProjectRecord:
    with sessions.begin() as session:
        project = lock_project_for_owner(session, project_id, account_id)
        if project.board_views is None:
            project.board_views = ProjectBoardViews()
        project.board_views.enabled = [view.value for view in BoardView if view in enabled]
    return project


def list_members(project_id: int, account_id: int) -> list[tuple[AccountRecord, ProjectRole]]:
    with sessions() as session:
        require_project_access(session, project_id, account_id, owner_only=True)
        rows = session.execute(
            select(AccountRecord, ProjectMembership.role)
            .join(ProjectMembership, ProjectMembership.account_id == AccountRecord.id)
            .where(ProjectMembership.project_id == project_id)
            .order_by(AccountRecord.display_name, AccountRecord.id)
        )
        return [(account, role) for account, role in rows]


def project_member_ids(project_id: int) -> list[int]:
    with sessions() as session:
        result = session.scalars(
            select(ProjectMembership.account_id).where(ProjectMembership.project_id == project_id)
        )
        return list(result)


def _member_for_change(
    session: Session, project_id: int, account_id: int, member_id: int, *, removing_owner: bool
) -> ProjectMembership:
    lock_project_for_owner(session, project_id, account_id)
    membership = session.get(ProjectMembership, (project_id, member_id))
    if membership is None:
        raise ProjectMemberNotFoundError
    if removing_owner and membership.role == ProjectRole.OWNER:
        another_owner = session.scalar(
            select(
                exists().where(
                    ProjectMembership.project_id == project_id,
                    ProjectMembership.account_id != member_id,
                    ProjectMembership.role == ProjectRole.OWNER,
                )
            )
        )
        if not another_owner:
            raise LastProjectOwnerError
    return membership


def change_member_role(project_id: int, account_id: int, member_id: int, role: ProjectRole) -> None:
    with sessions.begin() as session:
        membership = _member_for_change(
            session, project_id, account_id, member_id, removing_owner=role == ProjectRole.MEMBER
        )
        membership.role = role


def remove_member(project_id: int, account_id: int, member_id: int) -> None:
    with sessions.begin() as session:
        membership = _member_for_change(session, project_id, account_id, member_id, removing_owner=True)
        assigned = select(CardRecord, BoardRecord).select_from(CardRecord).join(
            CardAssignment, CardAssignment.card_id == CardRecord.id
        ).outerjoin(BoardColumnRecord, BoardColumnRecord.id == CardRecord.column_id).outerjoin(
            BoardRecord, BoardRecord.id == BoardColumnRecord.board_id
        ).where(CardAssignment.project_id == project_id, CardAssignment.account_id == member_id)
        actor = session.get(AccountRecord, account_id)
        for card, board in session.execute(assigned):
            before = snapshot(board, card)
            card.assignments = [item for item in card.assignments if item.account_id != member_id]
            card.version += 1
            record(session, project_id, actor, card, "updated", before, snapshot(board, card))
        session.delete(membership)
