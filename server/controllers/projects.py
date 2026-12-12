from typing import Annotated

from fastapi import APIRouter, Depends, Path, Request, Response
from fastapi.responses import JSONResponse

from services import projects
from views.projects import Project, ProjectInput, ProjectMember, ProjectRoleUpdate

from .accounts import require_app_request
from .authentication import CurrentAccount

ResourceId = Annotated[int, Path(gt=0, le=2**63 - 1)]


def _no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(prefix="/api/projects", tags=["projects"], dependencies=[Depends(_no_store)])

PROJECT_ERRORS = {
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


@router.get("")
def index(account: CurrentAccount) -> list[Project]:
    return [
        Project(id=project.id, name=project.name, role=role)
        for project, role in projects.list_projects(account.id)
    ]


@router.post("", status_code=201, dependencies=[Depends(require_app_request)])
def create(data: ProjectInput, account: CurrentAccount) -> Project:
    project, role = projects.create_project(account.id, data.name)
    return Project(id=project.id, name=project.name, role=role)


@router.get("/{project_id}")
def read(project_id: ResourceId, account: CurrentAccount) -> Project:
    project, role = projects.get_project(project_id, account.id)
    return Project(id=project.id, name=project.name, role=role)


@router.patch("/{project_id}", dependencies=[Depends(require_app_request)])
def rename(project_id: ResourceId, data: ProjectInput, account: CurrentAccount) -> Project:
    project, role = projects.rename_project(project_id, account.id, data.name)
    return Project(id=project.id, name=project.name, role=role)


@router.get("/{project_id}/members")
def members(project_id: ResourceId, account: CurrentAccount) -> list[ProjectMember]:
    return [
        ProjectMember(id=member.id, display_name=member.display_name, email=member.email, role=role)
        for member, role in projects.list_members(project_id, account.id)
    ]


@router.patch("/{project_id}/members/{member_id}", status_code=204, dependencies=[Depends(require_app_request)])
def set_role(project_id: ResourceId, member_id: ResourceId, data: ProjectRoleUpdate, account: CurrentAccount) -> None:
    projects.change_member_role(project_id, account.id, member_id, data.role)


@router.delete("/{project_id}/members/{member_id}", status_code=204, dependencies=[Depends(require_app_request)])
def remove_member(project_id: ResourceId, member_id: ResourceId, account: CurrentAccount) -> None:
    projects.remove_member(project_id, account.id, member_id)
