import { useEffect, useState } from "react";

import { api } from "./api.js";

export default function useList(path, revision) {
  const [items, setItems] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    api(path, { signal }).then((data) => {
      if (signal.aborted) return;
      setItems(data);
      setLoaded(true);
      setError("");
    }).catch((err) => {
      if (signal.aborted) return;
      if ([401, 403, 404].includes(err.status)) setItems([]);
      setError(err.message);
    });
    return () => controller.abort();
  }, [path, revision, attempt]);
  const reload = () => setAttempt((value) => value + 1);
  return { items, setItems, loaded, reload, warning: error && (
    <p role="alert">{error} <button type="button" className="text-button" onClick={reload}>Retry</button></p>
  ) };
}
