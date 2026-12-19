from enum import StrEnum

from sqlalchemy import JSON, BigInteger, Enum, ForeignKey, Identity, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .base import Base


class ProjectRole(StrEnum):
    OWNER = "owner"
    MEMBER = "member"


class ProjectAppearance(Base):
    __tablename__ = "project_appearance"

    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True)
    theme: Mapped[str] = mapped_column(String(32))
    background_image_key: Mapped[str | None] = mapped_column(String(128))


class BackgroundImage(Base):
    __tablename__ = "background_images"

    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True)
    key: Mapped[str] = mapped_column(String(32), primary_key=True)
    content: Mapped[bytes]


class BoardView(StrEnum):
    KANBAN = "kanban"
    SCRUM = "scrum"
    CALENDAR = "calendar"
    TIMELINE = "timeline"
    STATS = "stats"


class ProjectBoardViews(Base):
    __tablename__ = "project_board_views"

    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True)
    enabled: Mapped[list[str]] = mapped_column(JSON)


class ProjectRecord(Base):
    __tablename__ = "projects"

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    appearance: Mapped[ProjectAppearance | None] = relationship(lazy="joined")
    board_views: Mapped[ProjectBoardViews | None] = relationship(lazy="joined")


class ProjectMembership(Base):
    __tablename__ = "project_memberships"

    project_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True
    )
    account_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("accounts.id"), primary_key=True, index=True
    )
    role: Mapped[ProjectRole] = mapped_column(
        Enum(
            ProjectRole,
            name="project_role",
            native_enum=False,
            create_constraint=True,
            values_callable=lambda roles: [role.value for role in roles],
        )
    )
