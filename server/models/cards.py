from datetime import date, datetime

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Identity,
    String,
    Table,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, query_expression, relationship

from .base import Base


class ProjectTag(Base):
    __tablename__ = "project_tags"
    __table_args__ = (UniqueConstraint("project_id", "title_key"),)

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(50))
    title_key: Mapped[str]
    color: Mapped[str] = mapped_column(String(7))
    version: Mapped[int] = mapped_column(default=1)


card_tags = Table(
    "card_tags",
    Base.metadata,
    Column("card_id", ForeignKey("cards.id", ondelete="CASCADE"), primary_key=True),
    Column(
        "tag_id",
        ForeignKey("project_tags.id", ondelete="CASCADE"),
        primary_key=True,
        index=True,
    ),
)


class CardRecord(Base):
    __tablename__ = "cards"
    __table_args__ = (
        CheckConstraint("position >= 0"),
        CheckConstraint("(column_id IS NULL) <> (backlog_project_id IS NULL)", name="ck_card_location"),
        CheckConstraint("NOT ready OR backlog_project_id IS NOT NULL", name="ck_backlog_ready"),
        UniqueConstraint("backlog_project_id", "position", deferrable=True, initially="DEFERRED"),
        CheckConstraint("start_date <= due_date"),
        UniqueConstraint(
            "column_id", "position", deferrable=True, initially="DEFERRED"
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    last_activity_at: Mapped[datetime | None] = query_expression()
    backlog_project_id: Mapped[int | None] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    ready: Mapped[bool] = mapped_column(server_default="false")
    column_id: Mapped[int | None] = mapped_column(
        ForeignKey("board_columns.id", ondelete="CASCADE")
    )
    position: Mapped[int]
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str]
    start_date: Mapped[date | None]
    due_date: Mapped[date | None]
    version: Mapped[int]
    assignments: Mapped[list["CardAssignment"]] = relationship(
        lazy="selectin", cascade="all, delete-orphan"
    )
    links: Mapped[list["CardLink"]] = relationship(
        foreign_keys="CardLink.card_id", lazy="selectin", cascade="all, delete-orphan"
    )
    comments: Mapped[list["CardComment"]] = relationship(
        order_by="CardComment.id", lazy="selectin", cascade="all, delete-orphan"
    )

    tags: Mapped[list[ProjectTag]] = relationship(
        secondary=card_tags, lazy="selectin", order_by=ProjectTag.id
    )

    @property
    def assignee_ids(self):
        return sorted(item.account_id for item in self.assignments)

    @property
    def blocker_ids(self):
        return sorted(item.target_id for item in self.links if item.blocker)


class ActivityRecord(Base):
    __tablename__ = "activity"

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), index=True
    )
    # Keep the original references and snapshots even after deletion.
    card_id: Mapped[int] = mapped_column(BigInteger, index=True)
    actor_id: Mapped[int] = mapped_column(BigInteger)
    actor: Mapped[str]
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.clock_timestamp()
    )
    action: Mapped[str]
    before: Mapped[dict | None] = mapped_column(JSONB)
    after: Mapped[dict | None] = mapped_column(JSONB)


class CardAssignment(Base):
    __tablename__ = "card_assignments"
    __table_args__ = (
        ForeignKeyConstraint(
            ["project_id", "account_id"],
            ["project_memberships.project_id", "project_memberships.account_id"],
            ondelete="CASCADE",
        ),
    )

    card_id: Mapped[int] = mapped_column(
        ForeignKey("cards.id", ondelete="CASCADE"), primary_key=True
    )
    account_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    project_id: Mapped[int] = mapped_column(BigInteger)


class CardLink(Base):
    __tablename__ = "card_links"
    __table_args__ = (CheckConstraint("card_id <> target_id"),)

    card_id: Mapped[int] = mapped_column(
        ForeignKey("cards.id", ondelete="CASCADE"), primary_key=True
    )
    target_id: Mapped[int] = mapped_column(
        ForeignKey("cards.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    blocker: Mapped[bool] = mapped_column(primary_key=True)


class CardComment(Base):
    __tablename__ = "card_comments"

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    card_id: Mapped[int] = mapped_column(
        ForeignKey("cards.id", ondelete="CASCADE"), index=True
    )
    actor_id: Mapped[int] = mapped_column(BigInteger)
    actor: Mapped[str]
    body: Mapped[str]
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.clock_timestamp()
    )
