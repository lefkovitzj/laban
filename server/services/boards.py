from sqlalchemy import select
from sqlalchemy.orm import Session

from database import sessions
from models import BoardColumnRecord, BoardRecord, CardRecord

from .backgrounds import replace_background
from .projects import lock_project_for_owner, require_project_access


class BoardError(Exception):
    pass


class ColumnOccupiedError(BoardError):
    pass


class BoardNotFoundError(BoardError):
    pass


class BoardSettingsChangedError(BoardError):
    pass


class BoardColumnNotFoundError(BoardError):
    pass


def _find_board(session: Session, project_id: int, board_id: int) -> BoardRecord:
    board = session.scalar(
        select(BoardRecord).where(BoardRecord.project_id == project_id, BoardRecord.id == board_id)
    )
    if board is None:
        raise BoardNotFoundError
    return board


def list_boards(project_id: int, account_id: int) -> list[BoardRecord]:
    with sessions() as session:
        require_project_access(session, project_id, account_id)
        result = session.scalars(
            select(BoardRecord).where(BoardRecord.project_id == project_id).order_by(BoardRecord.id)
        )
        return list(result)


def get_board(project_id: int, board_id: int, account_id: int) -> BoardRecord:
    with sessions() as session:
        require_project_access(session, project_id, account_id)
        return _find_board(session, project_id, board_id)


def create_board(project_id: int, account_id: int, board: BoardRecord, background_upload: str | None = None) -> BoardRecord:
    with sessions.begin() as session:
        lock_project_for_owner(session, project_id, account_id)
        board.background_image_key = replace_background(
            session, project_id, None, board.background_image_key, background_upload
        )
        board.project_id = project_id
        session.add(board)
    return board


def _update_columns(session: Session, board: BoardRecord, drafts: list[BoardColumnRecord]) -> None:
    existing = {column.id: column for column in board.columns}
    retained = {draft.id: draft for draft in drafts if draft.id is not None}
    if retained.keys() - existing.keys():
        raise BoardColumnNotFoundError
    removed = existing.keys() - retained.keys()
    if removed and list(session.scalars(select(CardRecord.id).where(CardRecord.column_id.in_(removed)).limit(1))):
        raise ColumnOccupiedError

    # Clear outgoing markers first so the partial unique indexes allow the new holders.
    release_markers = False
    for column in board.columns:
        draft = retained.get(column.id)
        if column.is_workflow_start and (draft is None or not draft.is_workflow_start):
            column.is_workflow_start = False
            release_markers = True
        if column.is_completion and (draft is None or not draft.is_completion):
            column.is_completion = False
            release_markers = True
    if release_markers:
        session.flush()

    columns = []
    for draft in drafts:
        column = existing.get(draft.id)
        if column is None:
            columns.append(draft)
            continue
        column.name = draft.name
        column.position = draft.position
        column.is_workflow_start = draft.is_workflow_start
        column.is_completion = draft.is_completion
        columns.append(column)
    board.columns = columns


def update_board(
    project_id: int,
    board_id: int,
    account_id: int,
    *,
    name: str,
    theme: str | None,
    background_image_key: str | None,
    publish_to_google_calendar: bool | None,
    background_upload: str | None = None,
    settings_version: str | None = None,
    columns: list[BoardColumnRecord] | None = None,
) -> BoardRecord:
    with sessions.begin() as session:
        lock_project_for_owner(session, project_id, account_id)
        board = _find_board(session, project_id, board_id)
        if (settings_version is not None or columns is not None) and board.settings_version != settings_version:
            raise BoardSettingsChangedError
        if columns is not None:
            _update_columns(session, board, columns)
        board.name = name
        board.theme = theme
        board.background_image_key = replace_background(
            session, project_id, board.background_image_key, background_image_key, background_upload
        )
        board.publish_to_google_calendar = publish_to_google_calendar
    return board
