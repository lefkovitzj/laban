import { useState } from "react";

import { api } from "./api.js";
import useInvitations from "./useInvitations.js";

export default function InvitationInbox({ revision, onAccepted }) {
  const { items, loadError, refresh } = useInvitations("/invitations", revision);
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
    <section className="mt-6 rounded border border-slate-200 p-4" aria-labelledby="invitations-title">
      <h2 id="invitations-title" className="text-xl font-semibold">Invitations</h2>
      {loadError && (
        <p role="alert">
          {loadError} <button className="underline" onClick={refresh}>Retry</button>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {items === null && !loadError && <p className="mt-2">Loading invitations…</p>}
      {items?.length === 0 && <p className="mt-2 text-slate-600">No pending invitations.</p>}
      {items?.length > 0 && (
        <ul className="mt-2 divide-y divide-slate-200">
          {items.map((invitation) => (
            <li key={invitation.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="break-words font-semibold">{invitation.project_name}</p>
                <p className="text-sm text-slate-600">Invited by {invitation.inviter_name}</p>
              </div>
              <div className="flex gap-3">
                <button className="rounded bg-slate-900 px-3 py-1 text-white" disabled={pending} onClick={() => respond(invitation.id, "accepted")}>
                  Accept
                </button>
                <button className="underline" disabled={pending} onClick={() => respond(invitation.id, "declined")}>
                  Decline
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
