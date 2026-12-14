import { useState } from "react";

import { api } from "./api.js";

export default function InvitationInbox({ invitations, onAccepted }) {
  const { items, loadError, refresh } = invitations;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function respond(id, status) {
    setPending(true);
    setError("");
    try {
      await api(`/invitations/${id}`, { method: "PATCH", data: { status } });
      if (status === "accepted") onAccepted();
    } catch (error) {
      setError(error.message);
    } finally {
      refresh();
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="invitations-title">
      <header className="workspace-hero">
        <h2 id="invitations-title">Invitations</h2>
      </header>
      <div className="surface workspace-section">
        {loadError && (
          <p role="alert">
            {loadError} <button className="text-button" onClick={refresh}>Retry</button>
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        {items === null && !loadError && <p className="mt-2">Loading invitations…</p>}
        {items?.length === 0 && <p className="mt-2 muted">No pending invitations.</p>}
        {items?.length > 0 && (
          <ul className="mt-2 divide-y divide-workspace">
            {items.map((invitation) => (
              <li key={invitation.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="break-words font-semibold">{invitation.project_name}</p>
                  <p className="text-sm muted">Invited by {invitation.inviter_name}</p>
                </div>
                <div className="flex gap-3">
                  <button className="button button-primary button-compact" disabled={pending} onClick={() => respond(invitation.id, "accepted")}>
                    Accept
                  </button>
                  <button className="text-button" disabled={pending} onClick={() => respond(invitation.id, "declined")}>
                    Decline
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
