import { useEffect, useState } from "react";
import { io } from "socket.io-client";

import Account from "./Account.jsx";
import InvitationInbox from "./InvitationInbox.jsx";
import Login from "./Login.jsx";
import Projects from "./Projects.jsx";
import Registration from "./Registration.jsx";
import { api } from "./api.js";
import useInvitations from "./useInvitations.js";

export default function App() {
  const [apiStatus, setApiStatus] = useState("Checking API…");
  const [account, setAccount] = useState(undefined);
  const [showRegistration, setShowRegistration] = useState(false);
  const [page, setPage] = useState(null);
  const [registeredEmail, setRegisteredEmail] = useState("");
  const [sessionError, setSessionError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [invitationRevision, setInvitationRevision] = useState(0);
  const [membershipRevision, setMembershipRevision] = useState(0);
  const [boardRevisions, setBoardRevisions] = useState({});
  const accountId = account?.id;
  const invitations = useInvitations(account ? "/invitations" : null, invitationRevision);
  const pendingCount = invitations.items?.length ?? 0;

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
    socket.on("projects:updated", refresh);
    socket.on("boards:created", refreshBoards);
    socket.on("boards:updated", refreshBoards);
    socket.connect();
    return () => {
      socket.off("connect", refresh);
      socket.off("invitations:changed", refresh);
      socket.off("projects:updated", refresh);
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
      setPage(null);
    } catch (error) {
      setSessionError(error.message);
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div className="site-shell">
      <header className="site-header">
        <h1 className="brand">
          <button onClick={() => setPage(null)} type="button" disabled={!account}>
            <span aria-hidden="true">◈</span> Laban
          </button>
        </h1>
        {account && (
          <nav aria-label="Account navigation" className="site-actions">
            <span className="signed-in muted">Signed in as {account.display_name}.</span>
            <button className="button" aria-current={page === "invitations" ? "page" : undefined}
              aria-label={pendingCount > 0 ? `Invitations (${pendingCount} pending)` : "Invitations"}
              onClick={() => setPage(page === "invitations" ? null : "invitations")}>
              Invitations{pendingCount > 0 && <span className="invitation-count" aria-hidden="true">{pendingCount}</span>}
            </button>
            <button className="button" onClick={signOut} disabled={signingOut}>Sign out</button>
            <button className="button" aria-current={page === "account" ? "page" : undefined}
              onClick={() => setPage(page === "account" ? null : "account")}>Account</button>
          </nav>
        )}
      </header>
      {sessionError && <p className="site-error" role="alert">{sessionError}</p>}
      {account ? (
        <Projects key={account.id} accountId={account.id} invitationRevision={invitationRevision}
          membershipRevision={membershipRevision} boardRevisions={boardRevisions} onShowWorkspace={() => setPage(null)}
          pageContent={page === "account" ? (
            <Account account={account} onSaved={setAccount} />
          ) : page === "invitations" ? (
            <InvitationInbox invitations={invitations} onAccepted={() => {
              setMembershipRevision((current) => current + 1);
            }} />
          ) : undefined}
        />
      ) : (
        <main className="auth-layout">
          <section className="workspace-hero auth-hero">
            <h2>Weekly planner</h2>
          </section>
          <section className="surface">
            {account === undefined ? <p className="muted">Checking session…</p> : showRegistration ? (
              <Registration onRegistered={onRegistered} />
            ) : (
              <>
                {registeredEmail && <p className="mb-4" aria-live="polite">Account created. Sign in to continue.</p>}
                <Login email={registeredEmail} onSignedIn={onSignedIn} />
              </>
            )}
            {account === null && (
              <button className="text-button mt-5" onClick={() => setShowRegistration(!showRegistration)}>
                {showRegistration ? "Back to sign in" : "Register"}
              </button>
            )}
          </section>
        </main>
      )}
      <footer className="site-footer">
        <span>Laban project</span>
        <div>
          <span role="status">{apiStatus}</span>
          <a href="/api/docs">API documentation</a>
        </div>
      </footer>
    </div>
  );
}
