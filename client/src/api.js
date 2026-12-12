export async function api(path, { method = "GET", data, signal } = {}) {
  const response = await fetch(`/api${path}`, {
    method,
    signal,
    headers: {
      ...(data === undefined ? {} : { "Content-Type": "application/json" }),
      ...(method === "GET" ? {} : { "X-Laban-Request": "1" }),
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  if (response.status === 204) return null;
  const result = await response.json();
  if (!response.ok) {
    const detail = Array.isArray(result.detail) ? result.detail[0]?.msg : result.detail;
    const error = new Error(detail || "The request could not be completed.");
    error.status = response.status;
    throw error;
  }
  return result;
}
