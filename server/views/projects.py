from pydantic import BaseModel, ConfigDict, Field

from models import ProjectRole


class ProjectInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    name: str = Field(min_length=1, max_length=100)


class Project(ProjectInput):
    id: int
    role: ProjectRole


class ProjectMember(BaseModel):
    id: int
    display_name: str
    email: str
    role: ProjectRole


class ProjectRoleUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: ProjectRole
