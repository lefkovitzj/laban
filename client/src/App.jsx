import { useEffect, useState } from "react";

import Account from "./Account.jsx";
import Login from "./Login.jsx";
import Projects from "./Projects.jsx";
import Registration from "./Registration.jsx";
import { api } from "./api.js";

export default function App() {
  const [apiStatus, setApiStatus] = useState("Checking API…");
  const [account, setAccount] = useState(undefined);
  const [showRegistration, setShowRegistration] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [registeredEmail, setRegisteredEmail] = useState("");
  const [sessionError, setSessionError] = useState("");
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    async function checkApi() {
      try {
        const response = await fetch("/api/health", { signal: controller.signal });
        if (!controller.signal.aborted) {
          setApiStatus(response.ok ? "API online" : "API unavailable");
        }
      } catch {
        if (!controller.signal.aborted) {
          setApiStatus("API unavailable");
        }
      }
    }

    async function restoreSession() {
      try {
        const current = await api("/auth/me", { signal: controller.signal });
        if (!controller.signal.aborted) setAccount(current);
      } catch (error) {
        if (controller.signal.aborted) return;
        setAccount(null);
        if (error.status !== 401) setSessionError("Could not restore your session.");
      }
    }

    checkApi();
    restoreSession();
    return () => controller.abort();
  }, []);

  function onRegistered(newAccount) {
    setRegisteredEmail(newAccount.email);
    setShowRegistration(false);
  }

  function onSignedIn(current) {
    setRegisteredEmail("");
    setSessionError("");
    setAccount(current);
  }

  async function signOut() {
    setSigningOut(true);
    setSessionError("");
    try {
      await api("/auth/logout", { method: "POST" });
      setAccount(null);
      setShowAccount(false);
    } catch (error) {
      setSessionError(error.message);
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <main className="mx-auto max-w-3xl px-6 py-16">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-4xl font-semibold tracking-tight">Laban</h1>
        {account && (
          <nav aria-label="Account navigation" className="flex gap-4">
            <button className="font-medium underline" aria-expanded={showAccount} onClick={() => setShowAccount(!showAccount)}>
              Account
            </button>
            <button className="font-medium underline" onClick={signOut} disabled={signingOut}>Sign out</button>
          </nav>
        )}
      </header>
      <p className="mt-3 text-slate-600" role="status">{apiStatus}</p>
      {sessionError && <p className="mt-4" role="alert">{sessionError}</p>}
      {account === undefined && <p className="mt-4">Checking session…</p>}
      {account === null && (
        <>
          {showRegistration ? (
            <Registration onRegistered={onRegistered} />
          ) : (
            <>
              {registeredEmail && <p className="mt-4" aria-live="polite">Account created. Sign in to continue.</p>}
              <Login email={registeredEmail} onSignedIn={onSignedIn} />
            </>
          )}
          <button className="mt-6 block font-medium underline" onClick={() => setShowRegistration(!showRegistration)}>
            {showRegistration ? "Back to sign in" : "Register"}
          </button>
        </>
      )}
      {account && (
        showAccount ? <Account account={account} onSaved={setAccount} /> : (
          <>
            <p className="mt-4">Signed in as {account.display_name}.</p>
            <Projects key={account.id} accountId={account.id} />
          </>
        )
      )}
      <a className="mt-6 inline-block font-medium text-slate-900 underline" href="/api/docs">API documentation</a>
    </main>
  );
}
