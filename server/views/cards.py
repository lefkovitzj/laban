from datetime import date, datetime
from typing import Annotated

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

Identifier = Annotated[int, Field(strict=True, gt=0, le=2**63 - 1)]


class Assignee(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    display_name: str


class Comment(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    actor_id: int
    actor: str
    body: str
    created_at: datetime


class TagInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    title: str = Field(min_length=1, max_length=50)
    color: str = Field(default="#daf38a", pattern=r"^#[0-9a-fA-F]{6}$")


class TagUpdate(TagInput):
    version: int = Field(gt=0, strict=True)


class Tag(TagUpdate):
    model_config = ConfigDict(from_attributes=True)
    id: int


class CardFields(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=100000)
    start_date: date | None = None
    due_date: date | None = None
    column_id: Identifier | None
    ready: bool = Field(default=False, strict=True)
    position: int | None = Field(default=None, ge=0, strict=True)

    assignee_ids: list[Identifier] = Field(default_factory=list)
    blocker_ids: list[Identifier] = Field(default_factory=list)

    @field_validator("assignee_ids", "blocker_ids")
    @classmethod
    def unique_ids(cls, values):
        return sorted(set(values))

    @model_validator(mode="after")
    def validate_dates(self) -> "CardFields":
        if self.start_date and self.due_date and self.start_date > self.due_date:
            raise ValueError("Due date cannot precede start date.")
        return self


class CardInput(CardFields):
    tag_ids: list[Identifier] = Field(default_factory=list, max_length=50)
    comment: str | None = Field(default=None, min_length=1, max_length=1000)


class CardUpdate(CardInput):
    version: int = Field(gt=0, strict=True)


class Card(CardFields):
    tags: list[Tag]
    version: int
    comments: list[Comment]
    model_config = ConfigDict(from_attributes=True)
    id: int
    position: int


class BoardCard(Card):
    last_activity_at: datetime | None


class Activity(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    card_id: int
    actor_id: int
    actor: str
    occurred_at: datetime
    action: str
    before: dict | None
    after: dict | None


class CardTiming(BaseModel):
    card_id: int
    created_at: datetime | None = None
    started_at: datetime | None = None
    completed_at: datetime | None = None
