from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from models import ProjectRole


class ProjectInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    name: str = Field(min_length=1, max_length=100)


class Appearance(BaseModel):
    model_config = ConfigDict(extra="forbid")

    theme: Literal["olive", "slate", "clay"] = "olive"
    background_image_key: str | None = Field(default=None, pattern=r"^[a-f0-9]{32}$")


class BackgroundUpload(BaseModel):
    background_upload: str | None = Field(default=None, max_length=6_990_508)


class AppearanceUpdate(Appearance, BackgroundUpload):
    pass


class Project(ProjectInput, Appearance):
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
