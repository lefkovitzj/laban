from datetime import UTC, datetime

from sqlalchemy import select

from database import sessions
from models import (
    AccountRecord,
    InvitationRecord,
    InvitationStatus,
    ProjectMembership,
    ProjectRecord,
    ProjectRole,
)

from .projects import lock_project_for_owner, require_project_access


class InvitationError(Exception):
    pass


class InvitationRecipientNotFoundError(InvitationError):
    pass


class InvitationAlreadyMemberError(InvitationError):
    pass


class PendingInvitationExistsError(InvitationError):
    pass


class InvitationNotFoundError(InvitationError):
    pass


class InvitationResolvedError(InvitationError):
    pass


def send_invitation(project_id: int, inviter_id: int, email: str) -> tuple[InvitationRecord, AccountRecord]:
    with sessions.begin() as session:
        lock_project_for_owner(session, project_id, inviter_id)
        recipient = session.scalar(select(AccountRecord).where(AccountRecord.email == email))
        if recipient is None:
            raise InvitationRecipientNotFoundError
        if session.get(ProjectMembership, (project_id, recipient.id)) is not None:
            raise InvitationAlreadyMemberError
        pending = session.scalar(
            select(InvitationRecord.id).where(
                InvitationRecord.project_id == project_id,
                InvitationRecord.recipient_id == recipient.id,
                InvitationRecord.status == InvitationStatus.PENDING,
            )
        )
        if pending is not None:
            raise PendingInvitationExistsError
        invitation = InvitationRecord(
            project_id=project_id,
            recipient_id=recipient.id,
            inviter_id=inviter_id,
            status=InvitationStatus.PENDING,
        )
        session.add(invitation)
    return invitation, recipient


def pending_invitations(account_id: int) -> list[tuple[InvitationRecord, str, str]]:
    with sessions() as session:
        rows = session.execute(
            select(InvitationRecord, ProjectRecord.name, AccountRecord.display_name)
            .join(ProjectRecord, ProjectRecord.id == InvitationRecord.project_id)
            .join(AccountRecord, AccountRecord.id == InvitationRecord.inviter_id)
            .where(
                InvitationRecord.recipient_id == account_id,
                InvitationRecord.status == InvitationStatus.PENDING,
            )
            .order_by(InvitationRecord.created_at.desc(), InvitationRecord.id.desc())
        )
        return [(invitation, project, inviter) for invitation, project, inviter in rows]


def project_invitations(project_id: int, account_id: int) -> list[tuple[InvitationRecord, AccountRecord]]:
    with sessions() as session:
        require_project_access(session, project_id, account_id, owner_only=True)
        rows = session.execute(
            select(InvitationRecord, AccountRecord)
            .join(AccountRecord, AccountRecord.id == InvitationRecord.recipient_id)
            .where(
                InvitationRecord.project_id == project_id,
                InvitationRecord.status == InvitationStatus.PENDING,
            )
            .order_by(InvitationRecord.created_at.desc(), InvitationRecord.id.desc())
        )
        return [(invitation, recipient) for invitation, recipient in rows]


def _mark_resolved(invitation: InvitationRecord, decision: InvitationStatus) -> None:
    if invitation.status != InvitationStatus.PENDING:
        raise InvitationResolvedError
    invitation.status = decision
    invitation.resolved_at = datetime.now(UTC)


def respond_to_invitation(
    invitation_id: int, account_id: int, decision: InvitationStatus
) -> InvitationRecord:
    if decision not in (InvitationStatus.ACCEPTED, InvitationStatus.DECLINED):
        raise ValueError("Recipients can only accept or decline invitations.")
    with sessions.begin() as session:
        # Acquire the same project lock used by owners before changing invitation or access state.
        locked_project = session.scalar(
            select(ProjectRecord.id)
            .join(InvitationRecord, InvitationRecord.project_id == ProjectRecord.id)
            .where(InvitationRecord.id == invitation_id, InvitationRecord.recipient_id == account_id)
            .with_for_update(of=ProjectRecord)
        )
        if locked_project is None:
            raise InvitationNotFoundError
        invitation = session.get(InvitationRecord, invitation_id)
        if invitation is None or invitation.recipient_id != account_id:
            raise InvitationNotFoundError
        _mark_resolved(invitation, decision)
        if decision == InvitationStatus.ACCEPTED:
            membership = session.get(ProjectMembership, (invitation.project_id, account_id))
            if membership is None:
                session.add(
                    ProjectMembership(project_id=invitation.project_id, account_id=account_id, role=ProjectRole.MEMBER)
                )
    return invitation


def revoke_invitation(project_id: int, invitation_id: int, account_id: int) -> InvitationRecord:
    with sessions.begin() as session:
        lock_project_for_owner(session, project_id, account_id)
        invitation = session.get(InvitationRecord, invitation_id)
        if invitation is None or invitation.project_id != project_id:
            raise InvitationNotFoundError
        _mark_resolved(invitation, InvitationStatus.REVOKED)
    return invitation
