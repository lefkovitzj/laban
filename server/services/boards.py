from sqlalchemy import select
from sqlalchemy.orm import Session

from database import sessions
from models import BoardRecord

from .projects import lock_project_for_member, require_project_access


class BoardNotFoundError(Exception):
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


def create_board(project_id: int, account_id: int, board: BoardRecord) -> BoardRecord:
    with sessions.begin() as session:
        lock_project_for_member(session, project_id, account_id)
        board.project_id = project_id
        session.add(board)
    return board


def update_board(
    project_id: int,
    board_id: int,
    account_id: int,
    *,
    name: str,
    theme: str | None,
    background_image_key: str | None,
    publish_to_google_calendar: bool | None,
) -> BoardRecord:
    with sessions.begin() as session:
        lock_project_for_member(session, project_id, account_id)
        board = _find_board(session, project_id, board_id)
        board.name = name
        board.theme = theme
        board.background_image_key = background_image_key
        board.publish_to_google_calendar = publish_to_google_calendar
    return board
