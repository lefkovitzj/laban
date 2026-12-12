import { useState } from "react";
import { api } from "./api.js";

export default function Account({ account, onSaved }) {
  const [email, setEmail] = useState(account.email);
  const [displayName, setDisplayName] = useState(account.display_name);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);
  const emailChanged = email.trim().toLowerCase() !== account.email;

  async function submit(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setError("");
    setSaved(false);
    setPending(true);
    try {
      const updated = await api("/auth/me", { method: "PATCH", data });
      onSaved(updated);
      setEmail(updated.email);
      setDisplayName(updated.display_name);
      setSaved(true);
    } catch (error) {
      setError(error.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="mt-6 grid max-w-sm gap-4" onSubmit={submit} onChange={() => setSaved(false)}>
      <h2 className="text-xl font-semibold">Account</h2>
      <label className="grid gap-1">
        Display name
        <input className="rounded border border-slate-400 p-2" name="display_name" autoComplete="name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} maxLength={100} required />
      </label>
      <label className="grid gap-1">
        Email
        <input className="rounded border border-slate-400 p-2" name="email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={254} required />
      </label>
      {emailChanged && (
        <label className="grid gap-1">
          Current password
          <input className="rounded border border-slate-400 p-2" name="current_password" type="password" autoComplete="current-password" maxLength={128} required />
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      {saved && <p aria-live="polite">Account saved.</p>}
      <button className="justify-self-start rounded bg-slate-900 px-4 py-2 text-white" disabled={pending}>
        Save account
      </button>
    </form>
  );
}
