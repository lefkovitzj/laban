from enum import StrEnum

from sqlalchemy import BigInteger, Enum, ForeignKey, Identity, String
from sqlalchemy.orm import Mapped, mapped_column

from .base import Base


class ProjectRole(StrEnum):
    OWNER = "owner"
    MEMBER = "member"


class ProjectRecord(Base):
    __tablename__ = "projects"

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    name: Mapped[str] = mapped_column(String(100))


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
