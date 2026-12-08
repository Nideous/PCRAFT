export const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";

/**
 * POST JSON to the PCraft backend. Throws an Error with a human-readable
 * message (the server's `error` field when available).
 */
export async function postJson(path, body, { timeoutMs = 60000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${API_URL}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    let data = null;
    try {
      data = await res.json();
    } catch {
      /* non-JSON response */
    }

    if (!res.ok) {
      throw new Error(data?.error || `Request failed (${res.status}). Please try again.`);
    }
    return data;
  } catch (err) {
    if (err.name === "AbortError") throw new Error("The request timed out. Please try again.");
    if (err instanceof TypeError) {
      throw new Error("Can't reach the PCraft server. Make sure the backend is running.");
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
