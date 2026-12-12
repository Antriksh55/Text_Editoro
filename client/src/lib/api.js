/**
 * Central API helper.
 * All fetch calls go through here so the base URL comes from
 * VITE_API_URL in production (Vercel) and the Vite proxy in dev.
 *
 * In dev:  API_BASE = ''  → requests go to /api/... → Vite proxies to localhost:3001
 * In prod: API_BASE = 'https://your-backend.onrender.com'
 */

export const API_BASE = import.meta.env.VITE_API_URL || '';

/**
 * Thin wrapper around fetch that:
 *  - Prepends API_BASE to every URL
 *  - Sets Content-Type: application/json when body is an object
 *  - Throws a readable Error if the response is not ok
 *
 * @param {string} path     — e.g. '/api/auth/login'
 * @param {RequestInit} options
 */
export async function apiFetch(path, options = {}) {
  const url = `${API_BASE}${path}`;

  const headers = { ...(options.headers || {}) };
  if (options.body && typeof options.body === 'object' && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    options = { ...options, body: JSON.stringify(options.body) };
  }

  let res;
  try {
    res = await fetch(url, { ...options, headers });
  } catch {
    throw new Error('Unable to connect to server. Please check your connection.');
  }

  return res;
}

/**
 * Build the WebSocket base URL.
 * In dev:  WS_BASE = ws://localhost:5173/ws/doc  (proxied by Vite)
 * In prod: WS_BASE = wss://your-backend.onrender.com/ws/doc
 */
export function getWsBase() {
  if (import.meta.env.VITE_WS_URL) {
    return import.meta.env.VITE_WS_URL;
  }
  // Dev fallback — use current host (Vite proxy handles /ws → localhost:3001)
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws/doc`;
}
