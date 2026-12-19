from collections.abc import Sequence

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from models import BoardColumnRecord, BoardRecord
from realtime import notify_board_created, notify_board_updated
from services import boards, cards
from views.boards import Board, BoardColumnInput, BoardCreate, BoardUpdate

from .accounts import require_app_request
from .authentication import CurrentAccount
from .projects import ResourceId, no_store

router = APIRouter(
    prefix="/api/projects/{project_id}/boards", tags=["boards"], dependencies=[Depends(no_store)]
)


BOARD_ERRORS = {
    cards.InvalidTagError: (422, "Choose tags from this project."),
    cards.TagConflictError: (409, "This tag name is taken or the tag changed. Review the project tags and try again."),
    cards.InvalidCollaborationError: (422, "Choose current project members and other cards in this project."),
    cards.CardNotFoundError: (404, "Card not found."),
    cards.CardChangedError: (409, "Card changed. Close and reopen it to review the latest version."),
    boards.ColumnOccupiedError: (409, "Move all cards out of a column before removing it."),
    boards.BoardNotFoundError: (404, "Board not found."),
    boards.BoardSettingsChangedError: (409, "Board settings changed while you were editing."),
    boards.BoardColumnNotFoundError: (422, "One or more columns do not belong to this board."),
}


async def board_error(_request: Request, error: boards.BoardError) -> JSONResponse:
    status, detail = BOARD_ERRORS[type(error)]
    return JSONResponse(
        status_code=status, content={"detail": detail}, headers={"Cache-Control": "no-store"}
    )


def _column_records(columns: Sequence[BoardColumnInput]) -> list[BoardColumnRecord]:
    return [
        BoardColumnRecord(position=position, **column.model_dump())
        for position, column in enumerate(columns)
    ]


@router.get("")
def index(project_id: ResourceId, account: CurrentAccount) -> list[Board]:
    return [Board.model_validate(board) for board in boards.list_boards(project_id, account.id)]


@router.post("", status_code=201, dependencies=[Depends(require_app_request)])
async def create(project_id: ResourceId, data: BoardCreate, account: CurrentAccount) -> Board:
    board = BoardRecord(
        **data.model_dump(exclude={"columns", "background_upload"}),
        columns=_column_records(data.columns),
    )
    created = await run_in_threadpool(boards.create_board, project_id, account.id, board, data.background_upload)
    await notify_board_created(project_id, created.id)
    return Board.model_validate(created)


@router.get("/{board_id}")
def read(project_id: ResourceId, board_id: ResourceId, account: CurrentAccount) -> Board:
    return Board.model_validate(boards.get_board(project_id, board_id, account.id))


@router.put("/{board_id}/settings", dependencies=[Depends(require_app_request)])
async def update_settings(
    project_id: ResourceId, board_id: ResourceId, data: BoardUpdate, account: CurrentAccount
) -> Board:
    updated = await run_in_threadpool(
        boards.update_board,
        project_id,
        board_id,
        account.id,
        **data.model_dump(exclude={"columns"}),
        columns=None if data.columns is None else _column_records(data.columns),
    )
    await notify_board_updated(project_id, board_id)
    return Board.model_validate(updated)
