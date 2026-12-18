from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field, model_validator


class CardInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=50000)
    start_date: date | None = None
    due_date: date | None = None
    column_id: int = Field(gt=0, le=2**63 - 1, strict=True)
    position: int | None = Field(default=None, ge=0, strict=True)

    @model_validator(mode="after")
    def validate_dates(self) -> "CardInput":
        if self.start_date and self.due_date and self.start_date > self.due_date:
            raise ValueError("Due date cannot precede start date.")
        return self


class CardUpdate(CardInput):
    version: int = Field(gt=0, strict=True)


class Card(CardUpdate):
    model_config = ConfigDict(from_attributes=True)
    id: int
    position: int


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
