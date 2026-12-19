from collections.abc import Sequence
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .projects import BackgroundUpload


class BoardSettings(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    name: str = Field(min_length=1, max_length=100)
    theme: Literal["olive", "slate", "clay"] | None = Field(
        default=None, description="Null inherits the project theme."
    )
    background_image_key: str | None = Field(
        default=None,
        pattern=r"^[a-zA-Z0-9_-]{1,128}$",
        description="An uploaded image identifier. Null inherits the project background.",
    )
    publish_to_google_calendar: bool | None = Field(
        default=None, description="Null inherits the project's calendar publishing choice."
    )


class BoardColumnInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")

    name: str = Field(min_length=1, max_length=100)
    is_workflow_start: bool = False
    is_completion: bool = False


class BoardColumnUpdate(BoardColumnInput):
    id: int | None = Field(default=None, gt=0, le=2**63 - 1, strict=True)


def validate_columns(columns: Sequence[BoardColumnInput]) -> None:
    if len({column.name.casefold() for column in columns}) != len(columns):
        raise ValueError("Column names must be unique within a board.")
    if sum(column.is_workflow_start for column in columns) > 1:
        raise ValueError("Designate at most one workflow start column.")
    if sum(column.is_completion for column in columns) > 1:
        raise ValueError("Designate at most one completion column.")


def default_columns() -> list[BoardColumnInput]:
    return [
        BoardColumnInput(name="To Do"),
        BoardColumnInput(name="Doing", is_workflow_start=True),
        BoardColumnInput(name="Done", is_completion=True),
    ]


class BoardCreate(BoardSettings, BackgroundUpload):
    columns: list[BoardColumnInput] = Field(default_factory=default_columns, min_length=1)

    @field_validator("columns")
    @classmethod
    def validate_columns(cls, columns: list[BoardColumnInput]) -> list[BoardColumnInput]:
        validate_columns(columns)
        return columns


class BoardUpdate(BoardSettings, BackgroundUpload):
    settings_version: str | None = Field(default=None, pattern=r"^[0-9a-f]{64}$")
    columns: list[BoardColumnUpdate] | None = Field(
        default=None,
        min_length=1,
        description="Ordered layout. Omit an existing column to remove it and omit an ID to create a column.",
    )

    @model_validator(mode="after")
    def validate_layout(self) -> "BoardUpdate":
        if self.columns is not None:
            if self.settings_version is None:
                raise ValueError("A board settings version is required to edit columns.")
            validate_columns(self.columns)
            ids = [column.id for column in self.columns if column.id is not None]
            if len(set(ids)) != len(ids):
                raise ValueError("Each existing column may appear only once.")
        return self


class BoardColumn(BoardColumnInput):
    model_config = ConfigDict(from_attributes=True)

    id: int
    position: int


class Board(BoardSettings):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    settings_version: str
    columns: list[BoardColumn]
