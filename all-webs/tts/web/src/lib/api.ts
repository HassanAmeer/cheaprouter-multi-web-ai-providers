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

export interface ChatConversationItem {
  thread_id: string
  user_id: string | null
  user_name: string
  user_email: string
  plan_id: string | null
  user_status: string | null
  last_message: string
  last_image_url: string | null
  last_sender_role: 'user' | 'admin'
  last_message_at: string
  last_message_id: string
  subject: string
  message_count: number
  open_count: number
  status: 'open' | 'resolved'
}

export const CHAT_IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif'
export const ALLOWED_CHAT_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif']
export const MAX_CHAT_IMAGE_BYTES = 5 * 1024 * 1024

export function validateChatImageFile(file: File): string | null {
  const mime = (file.type || '').toLowerCase()
  if (!ALLOWED_CHAT_IMAGE_TYPES.includes(mime)) {
    return 'Only image files (PNG, JPG, WebP, GIF) are allowed.'
  }
  if (file.size > MAX_CHAT_IMAGE_BYTES) {
    return 'Image must be 5 MB or smaller.'
  }
  return null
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
  const validationError = validateChatImageFile(file)
  if (validationError) {
    throw new Error(validationError)
  }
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

export type SocialPlatform =
  | 'youtube'
  | 'facebook'
  | 'twitter'
  | 'instagram'
  | 'tiktok'
  | 'discord'
  | 'telegram'
  | 'github'
  | 'linkedin'
  | 'whatsapp'
  | 'globe'

export interface SocialLinkItem {
  id: string
  platform: SocialPlatform
  label: string
  url: string
  enabled: boolean
  show_footer: boolean
}

export type ContactButtonType = 'whatsapp' | 'email' | 'group' | 'join' | 'phone' | 'link'

export interface ContactButtonItem {
  id: string
  type: ContactButtonType
  label: string
  url: string
  enabled: boolean
  show_header: boolean
  show_footer: boolean
  show_chat: boolean
}

export interface NavLinkItem {
  id: string
  label: string
  url: string
  enabled: boolean
  show_header: boolean
  show_footer: boolean
}

export interface SiteSettings {
  social_links: SocialLinkItem[]
  contact_buttons: ContactButtonItem[]
  nav_links: NavLinkItem[]
  updated_at?: string
}

export type AdPlacement = 'header' | 'banner' | 'bottom'
export type AdIconKey =
  | 'sparkles'
  | 'megaphone'
  | 'bolt'
  | 'gift'
  | 'flame'
  | 'star'
  | 'radio'
  | 'tag'
  | 'shield'
  | 'globe'
  | 'none'

export interface AdItem {
  id: string
  placement: AdPlacement
  title: string
  subtitle: string
  badge: string
  icon_key: AdIconKey
  image_url: string | null
  cta_text: string
  cta_url: string
  active: boolean
  sort_order: number
  created_at?: string
  updated_at?: string
}

export interface SiteConfigResponse {
  settings: SiteSettings
  ads: AdItem[]
}

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  social_links: [],
  contact_buttons: [],
  nav_links: [],
}

export const SOCIAL_PLATFORM_OPTIONS: Array<{ value: SocialPlatform; label: string }> = [
  { value: 'youtube', label: 'YouTube' },
  { value: 'facebook', label: 'Facebook' },
  { value: 'twitter', label: 'X / Twitter' },
  { value: 'instagram', label: 'Instagram' },
  { value: 'tiktok', label: 'TikTok' },
  { value: 'discord', label: 'Discord' },
  { value: 'telegram', label: 'Telegram' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'github', label: 'GitHub' },
  { value: 'linkedin', label: 'LinkedIn' },
  { value: 'globe', label: 'Website' },
]

export const CONTACT_TYPE_OPTIONS: Array<{ value: ContactButtonType; label: string; placeholder: string }> = [
  { value: 'whatsapp', label: 'WhatsApp', placeholder: 'https://wa.me/923001234567 or +923001234567' },
  { value: 'email', label: 'Email', placeholder: 'mailto:support@spokentts.com or email' },
  { value: 'group', label: 'Group / Community', placeholder: 'https://t.me/yourgroup' },
  { value: 'join', label: 'Join Button', placeholder: 'https://discord.gg/invite' },
  { value: 'phone', label: 'Phone Call', placeholder: 'tel:+923001234567' },
  { value: 'link', label: 'Custom Link', placeholder: 'https://... or /docs' },
]

export const AD_ICON_OPTIONS: Array<{ value: AdIconKey; label: string }> = [
  { value: 'sparkles', label: 'Sparkles' },
  { value: 'megaphone', label: 'Megaphone' },
  { value: 'bolt', label: 'Bolt' },
  { value: 'gift', label: 'Gift' },
  { value: 'flame', label: 'Flame' },
  { value: 'star', label: 'Star' },
  { value: 'radio', label: 'Radio' },
  { value: 'tag', label: 'Tag / Offer' },
  { value: 'shield', label: 'Shield' },
  { value: 'globe', label: 'Globe' },
  { value: 'none', label: 'No Icon' },
]

export function safeHref(raw?: string | null): string {
  const val = String(raw || '').trim()
  if (!val) return '#'
  if (/^(https?:\/\/|mailto:|tel:|\/|#)/i.test(val)) return val
  return '#'
}

export function isExternalHref(raw?: string | null): boolean {
  return /^https?:\/\//i.test(String(raw || '').trim())
}

export async function uploadAdImage(file: File): Promise<string> {
  const validationError = validateChatImageFile(file)
  if (validationError) {
    throw new Error(validationError)
  }
  const token = getStoredToken('admin')
  const fd = new FormData()
  fd.append('file', file)
  const headers = new Headers()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const res = await fetch('/api/admin/ads/upload-image', {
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
