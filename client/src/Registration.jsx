import { useState } from "react";
import { api } from "./api.js";

export default function Registration({ onRegistered }) {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setError("");
    setPending(true);
    try {
      const account = await api("/auth/register", { method: "POST", data });
      onRegistered(account);
    } catch (error) {
      setError(error.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="mt-6 grid max-w-sm gap-4" onSubmit={submit}>
      <h2 className="text-xl font-semibold">Create an account</h2>
      <label className="grid gap-1">
        Display name
        <input className="rounded border border-slate-400 p-2" name="display_name" autoComplete="name" maxLength={100} required />
      </label>
      <label className="grid gap-1">
        Email
        <input className="rounded border border-slate-400 p-2" name="email" type="email" autoComplete="email" maxLength={254} required />
      </label>
      <label className="grid gap-1">
        Password
        <input className="rounded border border-slate-400 p-2" name="password" type="password" autoComplete="new-password" minLength={6} maxLength={128} required aria-describedby="registration-password-help" />
      </label>
      <p className="text-sm text-slate-600" id="registration-password-help">Use at least 6 characters.</p>
      {error && <p role="alert">{error}</p>}
      <button className="justify-self-start rounded bg-slate-900 px-4 py-2 text-white" disabled={pending}>
        Create account
      </button>
    </form>
  );
}
