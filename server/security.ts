import { timingSafeEqual } from 'node:crypto'

export interface AdminSession {
  token: string
  expiresAt: number
  createdAt: number
}

const MAX_SESSIONS = 20

/** Read one cookie value without pulling in a cookie-parser dependency. */
export function parseCookie(header: string, name: string): string {
  if (!header) return ''
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx === -1) continue
    if (part.slice(0, idx).trim() !== name) continue
    try {
      return decodeURIComponent(part.slice(idx + 1).trim())
    } catch {
      return part.slice(idx + 1).trim()
    }
  }
  return ''
}

/** Drop malformed/expired entries and de-duplicate sessions by token. */
export function normalizeSessions(value: unknown, now = Date.now()): AdminSession[] {
  const raw = Array.isArray(value) ? value : []
  const byToken = new Map<string, AdminSession>()
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const token = String(rec.token || '').trim()
    const expiresAt = Number(rec.expiresAt)
    const createdAt = Number(rec.createdAt) || 0
    if (!token || !Number.isFinite(expiresAt) || expiresAt <= now) continue
    byToken.set(token, { token, expiresAt, createdAt })
  }
  return [...byToken.values()].sort((a, b) => a.expiresAt - b.expiresAt)
}

/** Old installs stored a single `authSession` object; migrate it on read. */
export function legacySessions(value: unknown, now = Date.now()): AdminSession[] {
  if (!value || typeof value !== 'object') return []
  const rec = value as Record<string, unknown>
  const token = String(rec.token || '').trim()
  const expiresAt = Number(rec.expiresAt)
  if (!token || !Number.isFinite(expiresAt) || expiresAt <= now) return []
  return [{ token, expiresAt, createdAt: Number(rec.createdAt) || 0 }]
}

export function addSession(
  sessions: AdminSession[],
  session: AdminSession,
  max = MAX_SESSIONS,
): AdminSession[] {
  const next = sessions.filter((s) => s.token !== session.token)
  next.push(session)
  next.sort((a, b) => a.expiresAt - b.expiresAt)
  return next.slice(Math.max(0, next.length - max))
}

export function removeSession(sessions: AdminSession[], token: string): AdminSession[] {
  if (!token) return sessions
  return sessions.filter((s) => s.token !== token)
}

/** Accepts an array or a comma-separated string (env/settings). */
export function parseAllowedOrigins(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : []
  const out: string[] = []
  for (const item of raw) {
    const origin = String(item || '').trim().replace(/\/+$/, '')
    if (origin && !out.includes(origin)) out.push(origin)
  }
  return out
}

function wildcardMatch(pattern: string, origin: string): boolean {
  if (!pattern.includes('*')) return pattern === origin
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')
  return new RegExp(`^${escaped}$`, 'i').test(origin)
}

/**
 * Returns the value to put in Access-Control-Allow-Origin, or null when the
 * caller is not on the allowlist. A bare `*` is only returned when explicitly
 * configured; matched patterns echo the real origin.
 */
export function resolveCorsOrigin(origin: string | null | undefined, allowed: string[]): string | null {
  const value = String(origin || '').trim().replace(/\/+$/, '')
  if (!value || allowed.length === 0) return null
  if (allowed.includes('*')) return '*'
  return allowed.some((pattern) => wildcardMatch(pattern, value)) ? value : null
}

export function corsHeaders(origin: string | null): Record<string, string> {
  if (!origin) return {}
  return {
    'Access-Control-Allow-Origin': origin,
    ...(origin === '*' ? {} : { Vary: 'Origin' }),
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers':
      'Content-Type, Authorization, X-Api-Key, X-Plan-Id, X-External-Secret, X-Gateway-Debug, X-Api-Secret, X-Provider, X-Provider-Id, X-Project-Id, X-User-Id',
  }
}

/** Length-safe comparison for shared secrets. Empty values never match. */
export function secretsMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(String(provided || ''))
  const b = Buffer.from(String(expected || ''))
  if (a.length === 0 || a.length !== b.length) return false
  return timingSafeEqual(a, b)
}
