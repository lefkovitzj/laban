import json
from hashlib import sha256

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    ForeignKey,
    Identity,
    Index,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .base import Base


class BoardRecord(Base):
    __tablename__ = "boards"

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    project_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(100))
    theme: Mapped[str | None] = mapped_column(String(32))
    background_image_key: Mapped[str | None] = mapped_column(String(128))
    publish_to_google_calendar: Mapped[bool | None]
    columns: Mapped[list["BoardColumnRecord"]] = relationship(
        order_by="BoardColumnRecord.position",
        cascade="all, delete-orphan",
        passive_deletes=True,
        lazy="selectin",
    )

    @property
    def settings_version(self) -> str:
        settings = (
            self.name,
            self.theme,
            self.background_image_key,
            self.publish_to_google_calendar,
            [
                (column.id, column.name, column.position, column.is_workflow_start, column.is_completion)
                for column in self.columns
            ],
        )
        return sha256(json.dumps(settings).encode()).hexdigest()


class BoardColumnRecord(Base):
    __tablename__ = "board_columns"
    __table_args__ = (
        CheckConstraint("position >= 0", name="ck_board_column_position"),
        UniqueConstraint(
            "board_id", "position", name="uq_board_column_position", deferrable=True, initially="DEFERRED"
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    board_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("boards.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(100))
    position: Mapped[int] = mapped_column(Integer)
    is_workflow_start: Mapped[bool]
    is_completion: Mapped[bool]


Index(
    "uq_board_workflow_start",
    BoardColumnRecord.board_id,
    unique=True,
    postgresql_where=BoardColumnRecord.is_workflow_start,
)
Index(
    "uq_board_completion",
    BoardColumnRecord.board_id,
    unique=True,
    postgresql_where=BoardColumnRecord.is_completion,
)
