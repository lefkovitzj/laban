from datetime import datetime
from enum import StrEnum

from sqlalchemy import BigInteger, DateTime, Enum, ForeignKey, Identity, Index, func
from sqlalchemy.orm import Mapped, mapped_column

from .base import Base


class InvitationStatus(StrEnum):
    PENDING = "pending"
    ACCEPTED = "accepted"
    DECLINED = "declined"
    REVOKED = "revoked"


class InvitationRecord(Base):
    __tablename__ = "project_invitations"

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    project_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("projects.id", ondelete="CASCADE"))
    recipient_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("accounts.id"), index=True)
    inviter_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("accounts.id"))
    status: Mapped[InvitationStatus] = mapped_column(
        Enum(
            InvitationStatus,
            name="invitation_status",
            native_enum=False,
            create_constraint=True,
            values_callable=lambda statuses: [status.value for status in statuses],
        )
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


Index(
    "uq_pending_project_invitation",
    InvitationRecord.project_id,
    InvitationRecord.recipient_id,
    unique=True,
    postgresql_where=InvitationRecord.status == InvitationStatus.PENDING,
)
