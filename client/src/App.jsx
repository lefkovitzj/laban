import { useEffect, useState } from "react";
import { io } from "socket.io-client";

import Account from "./Account.jsx";
import InvitationInbox from "./InvitationInbox.jsx";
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
  const [invitationRevision, setInvitationRevision] = useState(0);
  const [membershipRevision, setMembershipRevision] = useState(0);
  const [boardRevisions, setBoardRevisions] = useState({});
  const accountId = account?.id;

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

  useEffect(() => {
    if (accountId === undefined) return;
    const socket = io({ path: "/api/socket.io", autoConnect: false });

    function refresh({ membershipChanged = true } = {}) {
      setInvitationRevision((current) => current + 1);
      if (membershipChanged) setMembershipRevision((current) => current + 1);
    }

    function refreshBoards({ projectId }) {
      setBoardRevisions((current) => ({ ...current, [projectId]: (current[projectId] ?? 0) + 1 }));
    }

    socket.on("connect", refresh);
    socket.on("invitations:changed", refresh);
    socket.on("boards:created", refreshBoards);
    socket.on("boards:updated", refreshBoards);
    socket.connect();
    return () => {
      socket.off("connect", refresh);
      socket.off("invitations:changed", refresh);
      socket.off("boards:created", refreshBoards);
      socket.off("boards:updated", refreshBoards);
      socket.disconnect();
    };
  }, [accountId]);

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
    <main className={`mx-auto px-6 py-16 ${account && !showAccount ? "max-w-6xl" : "max-w-3xl"}`}>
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
            <InvitationInbox
              revision={invitationRevision}
              onAccepted={() => setMembershipRevision((current) => current + 1)}
            />
            <Projects
              key={account.id}
              accountId={account.id}
              invitationRevision={invitationRevision}
              membershipRevision={membershipRevision}
              boardRevisions={boardRevisions}
            />
          </>
        )
      )}
      <a className="mt-6 inline-block font-medium text-slate-900 underline" href="/api/docs">API documentation</a>
    </main>
  );
}
