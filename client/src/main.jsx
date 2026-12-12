import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";

function App() {
  const [apiStatus, setApiStatus] = useState("Checking API…");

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
      <a
        className="mt-6 inline-block font-medium text-slate-900 underline"
        href="/api/docs"
      >
        API documentation
      </a>
    </main>
  );
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
