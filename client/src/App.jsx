import { useEffect, useState } from "react";
import Registration from "./Registration.jsx";

export default function App() {
  const [apiStatus, setApiStatus] = useState("Checking API…");
  const [registration, setRegistration] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    async function checkApi() {
      try {
        const response = await fetch("/api/health", {
          signal: controller.signal,
        });
        setApiStatus(response.ok ? "API online" : "API unavailable");
      } catch {
        if (!controller.signal.aborted) {
          setApiStatus("API unavailable");
        }
      }
    }

    checkApi();
    return () => controller.abort();
  }, []);

  return (
    <main className="mx-auto max-w-3xl px-6 py-16">
      <h1 className="text-4xl font-semibold tracking-tight">Laban</h1>
      <p className="mt-3 text-slate-600" role="status">
        {apiStatus}
      </p>
      <button className="mt-6 block font-medium underline" onClick={() => setRegistration("form")}>
        Register
      </button>
      {registration === "form" && <Registration onRegistered={() => setRegistration("complete")} />}
      {registration === "complete" && <p className="mt-4">Account created.</p>}
      <a
        className="mt-6 inline-block font-medium text-slate-900 underline"
        href="/api/docs"
      >
        API documentation
      </a>
    </main>
  );
}
