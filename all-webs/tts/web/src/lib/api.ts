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
  status: 'open' | 'resolved'
  created_at: string
}

const TOKEN_KEY = 'spoken_tts_auth_token'

export function getStoredToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) || ''
  } catch {
    return ''
  }
}

export function setStoredToken(token: string) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {}
}

export async function apiFetch<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken()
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
