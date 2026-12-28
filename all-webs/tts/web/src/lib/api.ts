export interface UserProfile {
  id: string
  email: string
  name: string
  role: 'user' | 'admin'
  status: 'active' | 'suspended'
  plan_id: string
  plan_name: string
  plan_price: number
  chars_used: number
  chars_limit: number
  clones_used: number
  clones_limit: number
  created_at: string
  updated_at: string
}

export interface PlanItem {
  id: string
  name: string
  price_monthly: number
  chars_limit: number
  clones_limit: number
  tagline: string
  features: string[]
  is_featured: boolean
}

export interface ApiKeyItem {
  id: string
  name: string
  key_prefix: string
  scope: 'all' | 'tts' | 'stt'
  status: string
  last_used_at: string | null
  expires_at?: string | null
  created_at: string
  raw_key?: string
}

export interface UsageLogItem {
  id: string
  user_id: string
  user_email?: string
  user_name?: string
  kind: 'tts' | 'stt' | 'stream' | 'clone'
  model: string
  voice: string | null
  chars_count: number
  duration_ms: number
  status: string
  created_at: string
}

export interface ContactMessageItem {
  id: string
  user_id: string | null
  name: string
  email: string
  subject: string
  message: string
  image_url?: string | null
  sender_role?: 'user' | 'admin'
  status: 'open' | 'resolved'
  created_at: string
}

export type SessionScope = 'user' | 'admin'

const USER_TOKEN_KEY = 'spoken_tts_user_token'
const ADMIN_TOKEN_KEY = 'spoken_tts_admin_token'
const LEGACY_TOKEN_KEY = 'spoken_tts_auth_token'

function tokenKeyFor(scope: SessionScope): string {
  return scope === 'admin' ? ADMIN_TOKEN_KEY : USER_TOKEN_KEY
}

export function getStoredToken(scope: SessionScope = 'user'): string {
  try {
    const val = localStorage.getItem(tokenKeyFor(scope)) || ''
    if (!val && scope === 'user') {
      return localStorage.getItem(LEGACY_TOKEN_KEY) || ''
    }
    return val
  } catch {
    return ''
  }
}

export function setStoredToken(token: string, scope: SessionScope = 'user') {
  try {
    const key = tokenKeyFor(scope)
    if (token) localStorage.setItem(key, token)
    else localStorage.removeItem(key)
    if (scope === 'user') localStorage.removeItem(LEGACY_TOKEN_KEY)
  } catch {}
}

export function inferScope(path: string): SessionScope {
  return path.startsWith('/api/admin') ? 'admin' : 'user'
}

export async function uploadChatImage(file: File, scope: SessionScope = 'user'): Promise<string> {
  const token = getStoredToken(scope)
  const fd = new FormData()
  fd.append('file', file)
  const headers = new Headers()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const res = await fetch('/api/uploads/chat-image', {
    method: 'POST',
    headers,
    body: fd,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(data?.error || `Upload failed (${res.status})`)
  }
  return String(data.url || '')
}

export async function apiFetch<T = any>(path: string, init: RequestInit = {}, scope?: SessionScope): Promise<T> {
  const resolvedScope = scope ?? inferScope(path)
  const token = getStoredToken(resolvedScope)
  const headers = new Headers(init.headers || {})
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json')
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  const res = await fetch(path, { ...init, headers })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(data?.error?.message || data?.error || `Request failed (${res.status})`)
  }
  return data as T
}

export function fmtNumber(n: number): string {
  return Number(n || 0).toLocaleString()
}

export function fmtDate(iso?: string | null): string {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return iso
  }
}
