import { useEffect, useState } from "react";

import { api } from "./api.js";

export default function useInvitations(path, revision) {
  const [items, setItems] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (path === null) {
      setItems(null);
      setLoadError("");
      return;
    }
    const controller = new AbortController();

    async function load() {
      try {
        const pending = await api(path, { signal: controller.signal });
        if (!controller.signal.aborted) {
          setItems(pending);
          setLoadError("");
        }
      } catch (error) {
        if (!controller.signal.aborted) setLoadError(error.message);
      }
    }

    load();
    return () => controller.abort();
  }, [path, revision, attempt]);

  function refresh() {
    setLoadError("");
    setAttempt((current) => current + 1);
  }

  return { items, loadError, refresh };
}
