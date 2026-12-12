import { useState } from "react";
import { api } from "./api.js";

export default function Login({ email, onSignedIn }) {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setError("");
    setPending(true);
    try {
      onSignedIn(await api("/auth/login", { method: "POST", data }));
    } catch (error) {
      setError(error.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="mt-6 grid max-w-sm gap-4" onSubmit={submit}>
      <h2 className="text-xl font-semibold">Sign in</h2>
      <label className="grid gap-1">
        Email
        <input className="rounded border border-slate-400 p-2" name="email" type="email" autoComplete="username" defaultValue={email} maxLength={254} required />
      </label>
      <label className="grid gap-1">
        Password
        <input className="rounded border border-slate-400 p-2" name="password" type="password" autoComplete="current-password" maxLength={128} required />
      </label>
      {error && <p role="alert">{error}</p>}
      <button className="justify-self-start rounded bg-slate-900 px-4 py-2 text-white" disabled={pending}>
        Sign in
      </button>
    </form>
  );
}
