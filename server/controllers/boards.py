from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from models import BoardColumnRecord, BoardRecord
from realtime import notify_board_created
from services import boards
from views.boards import Board, BoardCreate, BoardSettings

from .accounts import require_app_request
from .authentication import CurrentAccount
from .projects import ResourceId, no_store

router = APIRouter(
    prefix="/api/projects/{project_id}/boards", tags=["boards"], dependencies=[Depends(no_store)]
)


async def board_error(_request: Request, _error: boards.BoardNotFoundError) -> JSONResponse:
    return JSONResponse(
        status_code=404, content={"detail": "Board not found."}, headers={"Cache-Control": "no-store"}
    )


@router.get("")
def index(project_id: ResourceId, account: CurrentAccount) -> list[Board]:
    return [Board.model_validate(board) for board in boards.list_boards(project_id, account.id)]


@router.post("", status_code=201, dependencies=[Depends(require_app_request)])
async def create(project_id: ResourceId, data: BoardCreate, account: CurrentAccount) -> Board:
    board = BoardRecord(
        **data.model_dump(exclude={"columns"}),
        columns=[
            BoardColumnRecord(position=position, **column.model_dump())
            for position, column in enumerate(data.columns)
        ],
    )
    created = await run_in_threadpool(boards.create_board, project_id, account.id, board)
    await notify_board_created(project_id, created.id)
    return Board.model_validate(created)


@router.get("/{board_id}")
def read(project_id: ResourceId, board_id: ResourceId, account: CurrentAccount) -> Board:
    return Board.model_validate(boards.get_board(project_id, board_id, account.id))


@router.put("/{board_id}/settings", dependencies=[Depends(require_app_request)])
def update_settings(
    project_id: ResourceId, board_id: ResourceId, data: BoardSettings, account: CurrentAccount
) -> Board:
    return Board.model_validate(boards.update_board(project_id, board_id, account.id, **data.model_dump()))
