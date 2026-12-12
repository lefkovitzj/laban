from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from models import InvitationStatus
from realtime import notify_invitations
from services import invitations
from views.invitations import (
    InvitationDecision,
    InviteAccount,
    ReceivedInvitation,
    SentInvitation,
)

from .accounts import require_app_request
from .authentication import CurrentAccount
from .projects import ResourceId


def _no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(prefix="/api", tags=["invitations"], dependencies=[Depends(_no_store)])

INVITATION_ERRORS = {
    invitations.InvitationRecipientNotFoundError: (404, "No registered account uses that email."),
    invitations.InvitationAlreadyMemberError: (409, "That account already belongs to this project."),
    invitations.PendingInvitationExistsError: (409, "That account already has a pending invitation."),
    invitations.InvitationNotFoundError: (404, "Invitation not found."),
    invitations.InvitationResolvedError: (409, "This invitation is no longer pending."),
}


async def invitation_error(_request: Request, error: invitations.InvitationError) -> JSONResponse:
    status_code, detail = INVITATION_ERRORS[type(error)]
    return JSONResponse(
        status_code=status_code, content={"detail": detail}, headers={"Cache-Control": "no-store"}
    )


@router.get("/invitations")
def inbox(account: CurrentAccount) -> list[ReceivedInvitation]:
    return [
        ReceivedInvitation(
            id=invitation.id,
            project_id=invitation.project_id,
            project_name=project_name,
            inviter_name=inviter_name,
        )
        for invitation, project_name, inviter_name in invitations.pending_invitations(account.id)
    ]


@router.patch("/invitations/{invitation_id}", status_code=204, dependencies=[Depends(require_app_request)])
async def respond(invitation_id: ResourceId, data: InvitationDecision, account: CurrentAccount) -> None:
    decision = InvitationStatus(data.status)
    invitation = await run_in_threadpool(invitations.respond_to_invitation, invitation_id, account.id, decision)
    await notify_invitations(
        {account.id, invitation.inviter_id}, membership_changed=decision == InvitationStatus.ACCEPTED
    )


@router.get("/projects/{project_id}/invitations")
def outbox(project_id: ResourceId, account: CurrentAccount) -> list[SentInvitation]:
    return [
        SentInvitation(id=invitation.id, recipient_email=recipient.email, recipient_name=recipient.display_name)
        for invitation, recipient in invitations.project_invitations(project_id, account.id)
    ]


@router.post("/projects/{project_id}/invitations", status_code=201, dependencies=[Depends(require_app_request)])
async def send(project_id: ResourceId, data: InviteAccount, account: CurrentAccount) -> SentInvitation:
    invitation, recipient = await run_in_threadpool(invitations.send_invitation, project_id, account.id, data.email)
    await notify_invitations({account.id, recipient.id})
    return SentInvitation(id=invitation.id, recipient_email=recipient.email, recipient_name=recipient.display_name)


@router.delete(
    "/projects/{project_id}/invitations/{invitation_id}",
    status_code=204,
    dependencies=[Depends(require_app_request)],
)
async def revoke(project_id: ResourceId, invitation_id: ResourceId, account: CurrentAccount) -> None:
    invitation = await run_in_threadpool(invitations.revoke_invitation, project_id, invitation_id, account.id)
    await notify_invitations({account.id, invitation.inviter_id, invitation.recipient_id})
