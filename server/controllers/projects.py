from typing import Annotated

from fastapi import APIRouter, Depends, Path, Request, Response
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from models import ProjectRecord, ProjectRole
from models.projects import BoardView
from realtime import notify_invitations, notify_project_updated
from services import backgrounds, projects
from views.projects import (
    AppearanceUpdate,
    BoardViewsUpdate,
    Project,
    ProjectInput,
    ProjectMember,
    ProjectRoleUpdate,
)

from .accounts import require_app_request
from .authentication import CurrentAccount

ResourceId = Annotated[int, Path(gt=0, le=2**63 - 1)]


def no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(prefix="/api/projects", tags=["projects"], dependencies=[Depends(no_store)])

PROJECT_ERRORS = {
    backgrounds.InvalidBackground: (422, "Choose a static JPEG, PNG or WebP up to 5 MiB and 16 megapixels."),
    backgrounds.BackgroundNotFound: (404, "Background not found."),
    projects.ProjectNotFoundError: (404, "Project not found."),
    projects.ProjectOwnerRequiredError: (403, "Only project owners can do that."),
    projects.ProjectMemberNotFoundError: (404, "Project member not found."),
    projects.LastProjectOwnerError: (409, "The project must have at least one owner."),
}


async def project_error(_request: Request, error: projects.ProjectError) -> JSONResponse:
    status_code, detail = PROJECT_ERRORS[type(error)]
    return JSONResponse(
        status_code=status_code, content={"detail": detail}, headers={"Cache-Control": "no-store"}
    )


def _project(project: ProjectRecord, role: ProjectRole) -> Project:
    appearance = project.appearance
    enabled = project.board_views.enabled if project.board_views else list(BoardView)
    # Older projects could have only calendar, timeline or stats enabled.
    if BoardView.KANBAN not in enabled and BoardView.SCRUM not in enabled:
        enabled = [BoardView.KANBAN, *enabled]
    return Project(
        id=project.id, name=project.name, role=role,
        enabled_views=enabled,
        theme=appearance.theme if appearance else "olive",
        background_image_key=appearance.background_image_key if appearance else None,
    )


@router.put("/{project_id}/views", dependencies=[Depends(require_app_request)])
async def board_views(project_id: ResourceId, data: BoardViewsUpdate, account: CurrentAccount) -> Project:
    project = await run_in_threadpool(projects.update_board_views, project_id, account.id, data.enabled_views)
    await notify_project_updated(project_id)
    return _project(project, ProjectRole.OWNER)


@router.put("/{project_id}/appearance", dependencies=[Depends(require_app_request)])
async def appearance(project_id: ResourceId, data: AppearanceUpdate, account: CurrentAccount) -> Project:
    project = await run_in_threadpool(backgrounds.update_appearance, project_id, account.id, **data.model_dump())
    await notify_project_updated(project_id)
    return _project(project, ProjectRole.OWNER)


@router.get("/{project_id}/backgrounds/{key}", response_class=Response)
def background(project_id: ResourceId, key: Annotated[str, Path(pattern=r"^[a-f0-9]{32}$")],
               account: CurrentAccount) -> Response:
    content = backgrounds.read_background(project_id, account.id, key)
    return Response(content, media_type="image/jpeg", headers={
        "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
        "Cross-Origin-Resource-Policy": "same-origin",
    })


@router.get("")
def index(account: CurrentAccount) -> list[Project]:
    return [
        _project(project, role)
        for project, role in projects.list_projects(account.id)
    ]


@router.post("", status_code=201, dependencies=[Depends(require_app_request)])
def create(data: ProjectInput, account: CurrentAccount) -> Project:
    project, role = projects.create_project(account.id, data.name)
    return _project(project, role)


@router.get("/{project_id}")
def read(project_id: ResourceId, account: CurrentAccount) -> Project:
    project, role = projects.get_project(project_id, account.id)
    return _project(project, role)


@router.patch("/{project_id}", dependencies=[Depends(require_app_request)])
def rename(project_id: ResourceId, data: ProjectInput, account: CurrentAccount) -> Project:
    project, role = projects.rename_project(project_id, account.id, data.name)
    return _project(project, role)


@router.get("/{project_id}/members")
def members(project_id: ResourceId, account: CurrentAccount) -> list[ProjectMember]:
    return [
        ProjectMember(id=member.id, display_name=member.display_name, email=member.email, role=role)
        for member, role in projects.list_members(project_id, account.id)
    ]


@router.patch("/{project_id}/members/{member_id}", status_code=204, dependencies=[Depends(require_app_request)])
async def set_role(project_id: ResourceId, member_id: ResourceId, data: ProjectRoleUpdate, account: CurrentAccount) -> None:
    await run_in_threadpool(projects.change_member_role, project_id, account.id, member_id, data.role)
    await notify_project_updated(project_id)


@router.delete("/{project_id}/members/{member_id}", status_code=204, dependencies=[Depends(require_app_request)])
async def remove_member(project_id: ResourceId, member_id: ResourceId, account: CurrentAccount) -> None:
    await run_in_threadpool(projects.remove_member, project_id, account.id, member_id)
    remaining = await run_in_threadpool(projects.project_member_ids, project_id)
    await notify_invitations({member_id, *remaining}, membership_changed=True)
