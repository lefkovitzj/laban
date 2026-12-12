import asyncio
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

from main import app
from models import AccountRecord, InvitationRecord, InvitationStatus
from realtime import connect, notify_invitations
from services import invitations

client = TestClient(app)
HEADERS = {"X-Laban-Request": "1"}
OWNER = AccountRecord(id=7, email="owner@example.com", display_name="Owner", password_hash="unused")
RECIPIENT = AccountRecord(
    id=8, email="member@example.com", display_name="Member", password_hash="unused"
)
INVITATION = InvitationRecord(id=9, project_id=23, inviter_id=7, recipient_id=8, status=InvitationStatus.PENDING)


def test_sending_an_invitation_uses_the_authenticated_owner_and_notifies_both_accounts():
    with (
        patch("controllers.authentication.session_account", return_value=OWNER),
        patch("services.invitations.send_invitation", return_value=(INVITATION, RECIPIENT)) as send,
        patch("controllers.invitations.notify_invitations", new_callable=AsyncMock) as notify,
    ):
        response = client.post(
            "/api/projects/23/invitations", json={"email": "MEMBER@example.com"}, headers=HEADERS
        )

    assert response.status_code == 201
    assert response.json() == {"id": 9, "recipient_email": "member@example.com", "recipient_name": "Member"}
    send.assert_called_once_with(23, 7, "member@example.com")
    notify.assert_awaited_once_with({7, 8})


def test_inbox_is_scoped_to_the_signed_in_recipient():
    with (
        patch("controllers.authentication.session_account", return_value=RECIPIENT),
        patch(
            "services.invitations.pending_invitations", return_value=[(INVITATION, "Shared work", "Owner")]
        ) as pending,
    ):
        response = client.get("/api/invitations")

    assert response.json() == [{"id": 9, "project_id": 23, "project_name": "Shared work", "inviter_name": "Owner"}]
    assert response.headers["cache-control"] == "no-store"
    pending.assert_called_once_with(8)


@pytest.mark.parametrize("status", [InvitationStatus.ACCEPTED, InvitationStatus.DECLINED])
def test_recipient_can_respond_and_the_server_notifies_after_committing(status):
    with (
        patch("controllers.authentication.session_account", return_value=RECIPIENT),
        patch("services.invitations.respond_to_invitation", return_value=INVITATION) as respond,
        patch("controllers.invitations.notify_invitations", new_callable=AsyncMock) as notify,
    ):
        response = client.patch("/api/invitations/9", json={"status": status}, headers=HEADERS)

    assert response.status_code == 204
    respond.assert_called_once_with(9, 8, status)
    notify.assert_awaited_once_with({7, 8}, membership_changed=status == InvitationStatus.ACCEPTED)


def test_resolved_invitation_cannot_be_accepted_again():
    with (
        patch("controllers.authentication.session_account", return_value=RECIPIENT),
        patch("services.invitations.respond_to_invitation", side_effect=invitations.InvitationResolvedError),
        patch("controllers.invitations.notify_invitations", new_callable=AsyncMock) as notify,
    ):
        response = client.patch("/api/invitations/9", json={"status": "accepted"}, headers=HEADERS)

    assert response.status_code == 409
    notify.assert_not_awaited()


def test_owners_can_revoke_pending_invitations():
    with (
        patch("controllers.authentication.session_account", return_value=OWNER),
        patch("services.invitations.revoke_invitation", return_value=INVITATION) as revoke,
        patch("controllers.invitations.notify_invitations", new_callable=AsyncMock) as notify,
    ):
        response = client.delete("/api/projects/23/invitations/9", headers=HEADERS)

    assert response.status_code == 204
    revoke.assert_called_once_with(23, 9, 7)
    notify.assert_awaited_once_with({7, 8})


def test_invitations_require_a_session_and_mutations_require_the_application_header():
    assert client.get("/api/invitations").status_code == 401
    assert client.get("/api/projects/23/invitations").status_code == 401
    with patch("controllers.authentication.session_account", return_value=OWNER):
        assert client.post("/api/projects/23/invitations", json={"email": "member@example.com"}).status_code == 403
        assert client.delete("/api/projects/23/invitations/9").status_code == 403
        assert client.patch("/api/invitations/9", json={"status": "accepted"}).status_code == 403


def test_socket_room_is_derived_from_session_and_ignores_client_account_claims():
    with (
        patch("realtime.session_account_for_digest", return_value=RECIPIENT),
        patch("realtime.socket_server.save_session", new_callable=AsyncMock),
        patch("realtime.socket_server.enter_room", new_callable=AsyncMock) as enter,
    ):
        assert asyncio.run(connect("sid", {"HTTP_COOKIE": "laban_session=valid"}, {"accountId": 7}))
        assert not asyncio.run(connect("no-cookie", {}, {"accountId": 7}))

    enter.assert_awaited_once_with("sid", "account:8")


def test_notifications_skip_revoked_sessions():
    with (
        patch("realtime.socket_server.manager.get_participants", return_value=[("sid", "engine-sid")]),
        patch("realtime.socket_server.get_session", new_callable=AsyncMock, return_value={"digest": b"invalid"}),
        patch("realtime.session_account_for_digest", return_value=None),
        patch("realtime.socket_server.disconnect", new_callable=AsyncMock) as disconnect,
        patch("realtime.socket_server.emit", new_callable=AsyncMock) as emit,
    ):
        asyncio.run(notify_invitations({8}))

    disconnect.assert_awaited_once_with("sid")
    emit.assert_awaited_once_with("invitations:changed", {"membershipChanged": False}, to="account:8")
