import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { dataDir, get, nowIso, run, uid, type ApiKeyRow, type UserRow } from './db'

const SECRET_FILE = join(dataDir, '.reseller-secret')

function vaultSecret(): Buffer {
  if (existsSync(SECRET_FILE)) {
    const raw = readFileSync(SECRET_FILE, 'utf8').trim()
    if (/^[0-9a-f]{64}$/i.test(raw)) return Buffer.from(raw, 'hex')
  }
  const secret = randomBytes(32)
  writeFileSync(SECRET_FILE, secret.toString('hex'), { mode: 0o600 })
  try {
    chmodSync(SECRET_FILE, 0o600)
  } catch {
    // best effort on filesystems without POSIX modes
  }
  return secret
}

const KEY = vaultSecret()

/** AES-256-GCM at rest, same `enc:v1:` envelope the main router uses. */
export function encryptSecret(value: string): string {
  if (!value) return ''
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', KEY, iv)
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `enc:v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`
}

export function decryptSecret(value: string): string {
  if (!value) return ''
  if (!value.startsWith('enc:v1:')) return value
  const parts = value.split(':')
  if (parts.length !== 5) throw new Error('Malformed encrypted secret')
  const iv = Buffer.from(parts[2], 'base64')
  const tag = Buffer.from(parts[3], 'base64')
  const data = Buffer.from(parts[4], 'base64')
  const decipher = createDecipheriv('aes-256-gcm', KEY, iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

export const SESSION_COOKIE = 'rw2_session'
const SESSION_DAYS = 7

export interface SessionUser {
  user: UserRow
  sessionId: string
  token: string
}

export function createSession(userId: string, req: Request): { token: string; sessionId: string; expiresAt: Date } {
  const token = randomBytes(32).toString('base64url')
  const sessionId = uid()
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000)
  run(
    'INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at, user_agent, ip) VALUES (?, ?, ?, ?, ?, ?, ?)',
    sessionId,
    userId,
    sha256(token),
    expiresAt.toISOString(),
    nowIso(),
    (req.headers.get('user-agent') || '').slice(0, 300),
    clientIp(req),
  )
  // Keep a bounded number of sessions per user, oldest evicted first.
  const stale = get<{ id: string }>(
    'SELECT id FROM sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1 OFFSET 20',
    userId,
  )
  if (stale) run('DELETE FROM sessions WHERE id = ?', stale.id)
  return { token, sessionId, expiresAt }
}

export function sessionCookie(token: string, req: Request, maxAgeSeconds = SESSION_DAYS * 86400): string {
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : ''
  return `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}${secure}`
}

export function clearSessionCookie(req: Request): string {
  return sessionCookie('', req, 0)
}

export function parseCookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {}
  const header = req.headers.get('cookie') || ''
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index < 0) continue
    out[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim())
  }
  return out
}

export function clientIp(req: Request): string {
  return (
    req.headers.get('cf-connecting-ip') ||
    req.headers.get('x-real-ip') ||
    (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() ||
    'local'
  )
}

/** Dashboard access: a valid session cookie only. */
export function resolveSession(req: Request): SessionUser | null {
  const token = parseCookies(req)[SESSION_COOKIE]
  if (!token) return null
  const row = get<{
    id: string
    user_id: string
    expires_at: string
    token_hash: string
  }>('SELECT id, user_id, expires_at, token_hash FROM sessions WHERE token_hash = ?', sha256(token))
  if (!row) return null
  if (new Date(row.expires_at).getTime() < Date.now()) {
    run('DELETE FROM sessions WHERE id = ?', row.id)
    return null
  }
  const user = get<UserRow>('SELECT * FROM users WHERE id = ?', row.user_id)
  if (!user || user.status !== 'active') return null
  // Sliding renewal: refresh once less than half the lifetime is left.
  const remaining = new Date(row.expires_at).getTime() - Date.now()
  if (remaining < (SESSION_DAYS * 86400 * 1000) / 2) {
    run(
      'UPDATE sessions SET expires_at = ? WHERE id = ?',
      new Date(Date.now() + SESSION_DAYS * 86400 * 1000).toISOString(),
      row.id,
    )
  }
  return { user, sessionId: row.id, token }
}

export function destroySession(req: Request): void {
  const token = parseCookies(req)[SESSION_COOKIE]
  if (token) run('DELETE FROM sessions WHERE token_hash = ?', sha256(token))
}

export interface ApiKeyWithSecret {
  row: ApiKeyRow
  key: string
}

/** `rw2_` + 32 random bytes. Only a hash is indexed; the full key is encrypted. */
export function createApiKey(userId: string, name: string): ApiKeyWithSecret {
  const key = `rw2_${randomBytes(32).toString('base64url')}`
  const id = uid()
  run(
    `INSERT INTO api_keys (id, user_id, name, key_hash, key_enc, key_prefix, key_last4, status, created_at, requests, tokens)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, 0, 0)`,
    id,
    userId,
    name.trim() || 'Default',
    sha256(key),
    encryptSecret(key),
    key.slice(0, 12),
    key.slice(-4),
    nowIso(),
  )
  const row = get<ApiKeyRow>('SELECT * FROM api_keys WHERE id = ?', id) as ApiKeyRow
  return { row, key }
}

export function publicKey(row: ApiKeyRow): Record<string, unknown> {
  return {
    id: row.id,
    name: row.name,
    prefix: row.key_prefix,
    last4: row.key_last4,
    masked: `${row.key_prefix}…${row.key_last4}`,
    status: row.status,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    requests: row.requests,
    tokens: row.tokens,
  }
}

export function verifyPassword(password: string, hash: string): boolean {
  try {
    return Bun.password.verifySync(password, hash)
  } catch {
    return false
  }
}

export function hashPassword(password: string): string {
  return Bun.password.hashSync(password)
}

export function publicUser(user: UserRow, plan?: Record<string, unknown> | null): Record<string, unknown> {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    status: user.status,
    planId: user.plan_id,
    plan: plan ?? null,
    gatewayUserId: user.gateway_user_id,
    createdAt: user.created_at,
    lastLoginAt: user.last_login_at,
  }
}
