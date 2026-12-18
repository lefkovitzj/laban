from fastapi import APIRouter, Depends, Query
from starlette.concurrency import run_in_threadpool

from realtime import notify_board_updated
from services import cards
from views.cards import (
    Activity,
    Assignee,
    BoardCard,
    Card,
    CardInput,
    CardTiming,
    CardUpdate,
    Tag,
    TagInput,
    TagUpdate,
)

from .accounts import require_app_request
from .authentication import CurrentAccount
from .projects import ResourceId, no_store

router = APIRouter(
    prefix="/api/projects/{project_id}",
    tags=["cards"],
    dependencies=[Depends(no_store)],
)
path = "/boards/{board_id}/cards"
write = [Depends(require_app_request)]


@router.get("/activity")
def activity(
    project_id: ResourceId,
    account: CurrentAccount,
    card_id: int | None = Query(None, gt=0, le=2**63 - 1),
) -> list[Activity]:
    return [
        Activity.model_validate(event)
        for event in cards.activity(project_id, account.id, card_id)
    ]


@router.get(path)
def index(
    project_id: ResourceId, board_id: ResourceId, account: CurrentAccount
) -> list[BoardCard]:
    return [
        BoardCard.model_validate(card)
        for card in cards.list_cards(project_id, board_id, account.id)
    ]


@router.post(path, status_code=201, dependencies=write)
async def create(
    project_id: ResourceId,
    board_id: ResourceId,
    account: CurrentAccount,
    data: CardInput,
) -> Card:
    card = await run_in_threadpool(cards.save_card, project_id, board_id, account, data)
    await notify_board_updated(project_id, board_id)
    return Card.model_validate(card)


@router.put(path + "/{card_id}", dependencies=write)
async def update(
    project_id: ResourceId,
    board_id: ResourceId,
    card_id: ResourceId,
    account: CurrentAccount,
    data: CardUpdate,
) -> Card:
    card = await run_in_threadpool(
        cards.save_card,
        project_id,
        board_id,
        account,
        data,
        card_id=card_id,
        version=data.version,
    )
    await notify_board_updated(project_id, board_id)
    return Card.model_validate(card)


@router.delete(path + "/{card_id}", status_code=204, dependencies=write)
async def delete(
    project_id: ResourceId,
    board_id: ResourceId,
    card_id: ResourceId,
    account: CurrentAccount,
    version: int = Query(gt=0),
) -> None:
    await run_in_threadpool(
        cards.save_card,
        project_id,
        board_id,
        account,
        None,
        card_id=card_id,
        version=version,
    )
    await notify_board_updated(project_id, board_id)


@router.get("/assignees")
def assignees(project_id: ResourceId, account: CurrentAccount) -> list[Assignee]:
    return [
        Assignee.model_validate(member)
        for member in cards.assignees(project_id, account.id)
    ]


@router.get("/boards/{board_id}/tags")
def tags(
    project_id: ResourceId, board_id: ResourceId, account: CurrentAccount
) -> list[Tag]:
    return [
        Tag.model_validate(tag)
        for tag in cards.list_tags(project_id, board_id, account.id)
    ]


@router.post("/boards/{board_id}/tags", status_code=201, dependencies=write)
async def create_tag(
    project_id: ResourceId,
    board_id: ResourceId,
    account: CurrentAccount,
    data: TagInput,
) -> Tag:
    tag = await run_in_threadpool(cards.save_tag, project_id, board_id, account, data)
    await notify_board_updated(project_id, board_id)
    return Tag.model_validate(tag)


@router.put("/boards/{board_id}/tags/{tag_id}", dependencies=write)
async def update_tag(
    project_id: ResourceId,
    board_id: ResourceId,
    tag_id: ResourceId,
    account: CurrentAccount,
    data: TagUpdate,
) -> Tag:
    tag = await run_in_threadpool(
        cards.save_tag, project_id, board_id, account, data, tag_id
    )
    await notify_board_updated(project_id, board_id)
    return Tag.model_validate(tag)


@router.get("/boards/{board_id}/timings")
def timings(
    project_id: ResourceId, board_id: ResourceId, account: CurrentAccount
) -> list[CardTiming]:
    return cards.workflow_timings(project_id, board_id, account.id)
