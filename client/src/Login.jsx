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
    <form className="grid max-w-sm gap-4" onSubmit={submit}>
      <h2 className="text-xl font-semibold">Sign in</h2>
      <label className="grid gap-1">
        Email
        <input className="field" name="email" type="email" autoComplete="username" defaultValue={email} maxLength={254} required />
      </label>
      <label className="grid gap-1">
        Password
        <input className="field" name="password" type="password" autoComplete="current-password" maxLength={128} required />
      </label>
      {error && <p role="alert">{error}</p>}
      <button className="button button-primary justify-self-start" disabled={pending}>
        Sign in
      </button>
    </form>
  );
}
