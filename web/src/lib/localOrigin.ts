// Origin used when `window` is unavailable (SSR, unit tests, prerender).
// The Bun + SQLite backend serves both the dashboard and the API, so its
// default port is the canonical local origin.
export const DEFAULT_LOCAL_PORT = 20131
export const LOCAL_ORIGIN = `http://localhost:${DEFAULT_LOCAL_PORT}`

/** The real browser origin, or LOCAL_ORIGIN outside the browser. */
export function currentOrigin(): string {
  return typeof window !== 'undefined' ? window.location.origin : LOCAL_ORIGIN
}
