from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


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


def default_columns() -> list[BoardColumnInput]:
    return [
        BoardColumnInput(name="To Do"),
        BoardColumnInput(name="Doing", is_workflow_start=True),
        BoardColumnInput(name="Done", is_completion=True),
    ]


class BoardCreate(BoardSettings):
    columns: list[BoardColumnInput] = Field(default_factory=default_columns, min_length=1)

    @field_validator("columns")
    @classmethod
    def validate_columns(cls, columns: list[BoardColumnInput]) -> list[BoardColumnInput]:
        if len({column.name.casefold() for column in columns}) != len(columns):
            raise ValueError("Column names must be unique within a board.")
        if sum(column.is_workflow_start for column in columns) > 1:
            raise ValueError("Designate at most one workflow start column.")
        if sum(column.is_completion for column in columns) > 1:
            raise ValueError("Designate at most one completion column.")
        return columns


class BoardColumn(BoardColumnInput):
    model_config = ConfigDict(from_attributes=True)

    id: int
    position: int


class Board(BoardSettings):
    model_config = ConfigDict(from_attributes=True)

    id: int
    project_id: int
    columns: list[BoardColumn]
