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
    <section aria-labelledby="account-title">
      <header className="workspace-hero">
        <h2 id="account-title">Account</h2>
      </header>
      <div className="surface workspace-section">
        <form className="grid max-w-lg gap-4" onSubmit={submit} onChange={() => setSaved(false)}>
          <label className="grid gap-1">
            Display name
            <input className="field" name="display_name" autoComplete="name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} maxLength={100} required />
          </label>
          <label className="grid gap-1">
            Email
            <input className="field" name="email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={254} required />
          </label>
          {emailChanged && (
            <label className="grid gap-1">
              Current password
              <input className="field" name="current_password" type="password" autoComplete="current-password" maxLength={128} required />
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          {saved && <p aria-live="polite">Account saved.</p>}
          <button className="button button-primary justify-self-start" disabled={pending}>
            Save account
          </button>
        </form>
      </div>
    </section>
  );
}
