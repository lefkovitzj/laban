import { useState } from "react";

import { api } from "./api.js";
import useInvitations from "./useInvitations.js";

export default function ProjectInvitations({ projectId, revision }) {
  const path = `/projects/${projectId}/invitations`;
  const { items, loadError, refresh } = useInvitations(path, revision);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function send(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setPending(true);
    setNotice("");
    setError("");
    try {
      await api(path, { method: "POST", data: Object.fromEntries(new FormData(form)) });
      form.reset();
      setNotice("Invitation sent.");
    } catch (error) {
      setError(error.message);
    } finally {
      refresh();
      setPending(false);
    }
  }

  async function revoke(invitationId) {
    setPending(true);
    setNotice("");
    setError("");
    try {
      await api(`${path}/${invitationId}`, { method: "DELETE" });
      setNotice("Invitation revoked.");
    } catch (error) {
      setError(error.message);
    } finally {
      refresh();
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="project-invitations-title">
      <h3 id="project-invitations-title" className="text-xl font-semibold">Project invitations</h3>
      <form className="mt-3 grid max-w-sm gap-2" onSubmit={send}>
        <label className="grid gap-1">
          Account email
          <input className="rounded border border-slate-400 p-2" name="email" type="email" maxLength={254} required />
        </label>
        <button className="justify-self-start rounded bg-slate-900 px-4 py-2 text-white" disabled={pending}>
          Send invitation
        </button>
      </form>
      {notice && <p className="mt-3" aria-live="polite">{notice}</p>}
      {error && <p className="mt-3" role="alert">{error}</p>}
      {loadError && (
        <p className="mt-3" role="alert">
          {loadError} <button className="underline" onClick={refresh}>Retry</button>
        </p>
      )}
      {items === null && !loadError && <p className="mt-3">Loading project invitations…</p>}
      {items?.length === 0 && <p className="mt-3 text-slate-600">No pending project invitations.</p>}
      {items?.length > 0 && (
        <ul className="mt-3 divide-y divide-slate-200">
          {items.map((invitation) => (
            <li key={invitation.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="font-medium">{invitation.recipient_name}</p>
                <p className="break-words text-sm text-slate-600">{invitation.recipient_email}</p>
              </div>
              <button className="underline" disabled={pending} onClick={() => revoke(invitation.id)}>Revoke invitation</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
