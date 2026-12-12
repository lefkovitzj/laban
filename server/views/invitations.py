from typing import Literal

from pydantic import BaseModel, ConfigDict

from .accounts import EmailInput


class InviteAccount(EmailInput):
    model_config = ConfigDict(extra="forbid")


class InvitationDecision(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["accepted", "declined"]


class ReceivedInvitation(BaseModel):
    id: int
    project_id: int
    project_name: str
    inviter_name: str


class SentInvitation(BaseModel):
    id: int
    recipient_email: str
    recipient_name: str
