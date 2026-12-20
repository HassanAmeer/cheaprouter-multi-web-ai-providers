import { Database } from 'bun:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'

const root = resolve(import.meta.dir, '..')
export const dataDir = process.env.RESELLER_DATA_DIR
  ? resolve(process.env.RESELLER_DATA_DIR)
  : join(root, 'data')
mkdirSync(dataDir, { recursive: true })

export const dbPath = process.env.RESELLER_DB_PATH
  ? resolve(process.env.RESELLER_DB_PATH)
  : join(dataDir, 'reseller-web2.db')
mkdirSync(dirname(dbPath), { recursive: true })

export const db = new Database(dbPath, { create: true })
db.exec('PRAGMA journal_mode = WAL;')
db.exec('PRAGMA foreign_keys = ON;')
db.exec('PRAGMA busy_timeout = 5000;')

export type Param = string | number | bigint | boolean | null | Uint8Array

export function all<T>(sql: string, ...params: Param[]): T[] {
  return db.prepare(sql).all(...params) as T[]
}

export function get<T>(sql: string, ...params: Param[]): T | null {
  return (db.prepare(sql).get(...params) as T | null) ?? null
}

export function run(sql: string, ...params: Param[]): { changes: number; lastInsertRowid: number | bigint } {
  return db.prepare(sql).run(...params)
}

export function uid(): string {
  return randomUUID()
}

export function nowIso(): string {
  return new Date().toISOString()
}

export function getSetting<T = unknown>(key: string, fallback: T | null = null): T | null {
  const row = get<{ value: string }>('SELECT value FROM settings WHERE key = ?', key)
  if (!row) return fallback
  try {
    return JSON.parse(row.value) as T
  } catch {
    return row.value as unknown as T
  }
}

export function setSetting(key: string, value: unknown): void {
  run(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    JSON.stringify(value),
  )
}

export function allSettings(): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const row of all<{ key: string; value: string }>('SELECT key, value FROM settings')) {
    try {
      out[row.key] = JSON.parse(row.value)
    } catch {
      out[row.key] = row.value
    }
  }
  return out
}

export function writeAudit(actorId: string, action: string, detail = ''): void {
  run(
    'INSERT INTO audit_logs (id, actor_id, action, detail, created_at) VALUES (?, ?, ?, ?, ?)',
    uid(),
    actorId,
    action,
    detail,
    nowIso(),
  )
}

export interface UserRow {
  id: string
  email: string
  name: string
  password_hash: string
  role: 'admin' | 'user'
  status: 'active' | 'disabled'
  plan_id: string | null
  created_at: string
  last_login_at: string | null
  gateway_user_id: string | null
  notes: string
}

export interface PlanRow {
  id: string
  name: string
  slug: string
  price_cents: number
  monthly_tokens: number
  rpm: number
  max_keys: number
  allowed_models: string
  features: string
  popular: number
  sort_order: number
  status: string
  created_at: string
}

export interface ApiKeyRow {
  id: string
  user_id: string
  name: string
  key_hash: string
  key_enc: string
  key_prefix: string
  key_last4: string
  status: string
  created_at: string
  last_used_at: string | null
  requests: number
  tokens: number
}

export interface ProviderRow {
  id: string
  user_id: string
  name: string
  type: string
  base_url: string
  api_key_enc: string
  api_key_hint: string
  models: string
  status: string
  created_at: string
}

export interface ModelRow {
  id: string
  name: string
  provider: string
  category: string
  context: number
  input_price: number
  output_price: number
  status: string
  description: string
  created_at: string
}

export interface ContactRow {
  id: string
  name: string
  email: string
  company: string
  plan: string
  message: string
  status: string
  created_at: string
}

export interface UsageRow {
  id: string
  user_id: string
  api_key_id: string | null
  model: string
  provider: string
  requests: number
  input_tokens: number
  output_tokens: number
  total_tokens: number
  cost_cents: number
  source: string
  created_at: string
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  status TEXT NOT NULL DEFAULT 'active',
  plan_id TEXT,
  created_at TEXT NOT NULL,
  last_login_at TEXT,
  gateway_user_id TEXT,
  notes TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  user_agent TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  price_cents INTEGER NOT NULL DEFAULT 0,
  monthly_tokens INTEGER NOT NULL DEFAULT 0,
  rpm INTEGER NOT NULL DEFAULT 60,
  max_keys INTEGER NOT NULL DEFAULT 3,
  allowed_models TEXT NOT NULL DEFAULT '[]',
  features TEXT NOT NULL DEFAULT '[]',
  popular INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT 'Default',
  key_hash TEXT NOT NULL UNIQUE,
  key_enc TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_last4 TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  requests INTEGER NOT NULL DEFAULT 0,
  tokens INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_api_keys_user ON api_keys(user_id);
CREATE INDEX IF NOT EXISTS idx_api_keys_hash ON api_keys(key_hash);
CREATE TABLE IF NOT EXISTS providers (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'openai',
  base_url TEXT NOT NULL DEFAULT '',
  api_key_enc TEXT NOT NULL DEFAULT '',
  api_key_hint TEXT NOT NULL DEFAULT '',
  models TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_providers_user ON providers(user_id);
CREATE TABLE IF NOT EXISTS usage_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  api_key_id TEXT,
  model TEXT NOT NULL DEFAULT '',
  provider TEXT NOT NULL DEFAULT '',
  requests INTEGER NOT NULL DEFAULT 1,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  cost_cents INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'webhook',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_usage_user_date ON usage_events(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_usage_key ON usage_events(api_key_id);
CREATE TABLE IF NOT EXISTS models (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  provider TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'text',
  context INTEGER NOT NULL DEFAULT 0,
  input_price REAL NOT NULL DEFAULT 0,
  output_price REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS contact_requests (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  company TEXT NOT NULL DEFAULT '',
  plan TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
`

const PLANS: Array<Omit<PlanRow, 'id' | 'created_at'>> = [
  {
    name: 'Free',
    slug: 'free',
    price_cents: 0,
    monthly_tokens: 100_000,
    rpm: 30,
    max_keys: 2,
    allowed_models: '[]',
    features: JSON.stringify(['100K tokens / month', '30 requests / minute', '2 API keys', 'Community support']),
    popular: 0,
    sort_order: 10,
    status: 'active',
  },
  {
    name: 'Starter',
    slug: 'starter',
    price_cents: 900,
    monthly_tokens: 2_000_000,
    rpm: 60,
    max_keys: 5,
    allowed_models: '[]',
    features: JSON.stringify(['2M tokens / month', '60 requests / minute', '5 API keys', 'Email support']),
    popular: 0,
    sort_order: 20,
    status: 'active',
  },
  {
    name: 'Pro',
    slug: 'pro',
    price_cents: 2900,
    monthly_tokens: 10_000_000,
    rpm: 120,
    max_keys: 10,
    allowed_models: '[]',
    features: JSON.stringify(['10M tokens / month', '120 requests / minute', '10 API keys', 'Priority support']),
    popular: 1,
    sort_order: 30,
    status: 'active',
  },
  {
    name: 'Business',
    slug: 'business',
    price_cents: 9900,
    monthly_tokens: 50_000_000,
    rpm: 300,
    max_keys: 25,
    allowed_models: '[]',
    features: JSON.stringify(['50M tokens / month', '300 requests / minute', '25 API keys', 'Dedicated manager']),
    popular: 0,
    sort_order: 40,
    status: 'active',
  },
]

const MODELS: Array<Omit<ModelRow, 'id' | 'created_at'>> = [
  { name: 'openai/gpt-4o', provider: 'openai', category: 'vision', context: 128000, input_price: 2.5, output_price: 10, status: 'active', description: 'Flagship multimodal model for text, vision and tools.' },
  { name: 'openai/gpt-4o-mini', provider: 'openai', category: 'text', context: 128000, input_price: 0.15, output_price: 0.6, status: 'active', description: 'Fast, low-cost general purpose model.' },
  { name: 'openai/o3', provider: 'openai', category: 'reasoning', context: 200000, input_price: 2, output_price: 8, status: 'active', description: 'Reasoning model for hard multi-step tasks.' },
  { name: 'openai/text-embedding-3-small', provider: 'openai', category: 'embedding', context: 8191, input_price: 0.02, output_price: 0, status: 'active', description: 'Cheap embeddings for search and RAG.' },
  { name: 'openai/dall-e-3', provider: 'openai', category: 'image', context: 0, input_price: 0, output_price: 0, status: 'active', description: 'Text to image generation.' },
  { name: 'openai/whisper-1', provider: 'openai', category: 'stt', context: 0, input_price: 0.006, output_price: 0, status: 'active', description: 'Speech to text transcription.' },
  { name: 'openai/tts-1', provider: 'openai', category: 'tts', context: 0, input_price: 15, output_price: 0, status: 'active', description: 'Text to speech synthesis.' },
  { name: 'anthropic/claude-sonnet-4', provider: 'anthropic', category: 'text', context: 200000, input_price: 3, output_price: 15, status: 'active', description: 'Balanced frontier model for coding and analysis.' },
  { name: 'anthropic/claude-opus-4', provider: 'anthropic', category: 'reasoning', context: 200000, input_price: 15, output_price: 75, status: 'active', description: 'Most capable Claude for deep reasoning.' },
  { name: 'anthropic/claude-haiku-3-5', provider: 'anthropic', category: 'text', context: 200000, input_price: 0.8, output_price: 4, status: 'active', description: 'Fast and affordable Claude model.' },
  { name: 'google/gemini-2.5-pro', provider: 'google', category: 'vision', context: 1000000, input_price: 1.25, output_price: 10, status: 'active', description: 'Long-context multimodal Gemini model.' },
  { name: 'google/gemini-2.5-flash', provider: 'google', category: 'text', context: 1000000, input_price: 0.3, output_price: 2.5, status: 'active', description: 'Fast multimodal model with a huge context window.' },
  { name: 'google/text-embedding-004', provider: 'google', category: 'embedding', context: 2048, input_price: 0, output_price: 0, status: 'active', description: 'Gemini embedding model.' },
  { name: 'meta/llama-3.3-70b', provider: 'meta', category: 'text', context: 128000, input_price: 0.6, output_price: 0.7, status: 'active', description: 'Open-weight general purpose model.' },
  { name: 'meta/llama-4-scout', provider: 'meta', category: 'vision', context: 256000, input_price: 0.2, output_price: 0.6, status: 'active', description: 'Open-weight multimodal model.' },
  { name: 'mistral/mistral-large', provider: 'mistral', category: 'text', context: 128000, input_price: 2, output_price: 6, status: 'active', description: 'Mistral flagship instruction model.' },
  { name: 'mistral/mistral-embed', provider: 'mistral', category: 'embedding', context: 8192, input_price: 0.1, output_price: 0, status: 'active', description: 'Multilingual embedding model.' },
  { name: 'deepseek/deepseek-chat', provider: 'deepseek', category: 'text', context: 128000, input_price: 0.27, output_price: 1.1, status: 'active', description: 'Strong coding and chat model at a low price.' },
  { name: 'deepseek/deepseek-reasoner', provider: 'deepseek', category: 'reasoning', context: 128000, input_price: 0.55, output_price: 2.19, status: 'active', description: 'Reasoning model with visible chain of thought.' },
  { name: 'qwen/qwen-max', provider: 'qwen', category: 'text', context: 32000, input_price: 1.6, output_price: 6.4, status: 'active', description: 'Alibaba flagship Qwen model.' },
  { name: 'qwen/qwen-vl-max', provider: 'qwen', category: 'vision', context: 32000, input_price: 1.6, output_price: 6.4, status: 'active', description: 'Vision-language Qwen model.' },
  { name: 'xai/grok-4', provider: 'xai', category: 'reasoning', context: 256000, input_price: 3, output_price: 15, status: 'active', description: 'xAI frontier reasoning model.' },
  { name: 'cohere/command-r-plus', provider: 'cohere', category: 'text', context: 128000, input_price: 2.5, output_price: 10, status: 'active', description: 'RAG-optimised enterprise model.' },
  { name: 'cohere/embed-english-v3', provider: 'cohere', category: 'embedding', context: 512, input_price: 0.1, output_price: 0, status: 'active', description: 'English embedding model.' },
  { name: 'stability/sdxl', provider: 'stability', category: 'image', context: 0, input_price: 0, output_price: 0, status: 'active', description: 'Open image generation model.' },
  { name: 'elevenlabs/eleven-multilingual-v2', provider: 'elevenlabs', category: 'tts', context: 0, input_price: 0, output_price: 0, status: 'active', description: 'Multilingual text to speech.' },
  { name: 'runway/gen-4-turbo', provider: 'runway', category: 'video', context: 0, input_price: 0, output_price: 0, status: 'active', description: 'Text and image to video generation.' },
  { name: 'tavily/tavily-search', provider: 'tavily', category: 'search', context: 0, input_price: 0, output_price: 0, status: 'active', description: 'Web search API for AI agents.' },
  { name: 'jina/jina-reader', provider: 'jina', category: 'fetch', context: 0, input_price: 0, output_price: 0, status: 'active', description: 'Fetch and clean web pages for models.' },
  { name: 'suno/suno-v4', provider: 'suno', category: 'music', context: 0, input_price: 0, output_price: 0, status: 'active', description: 'AI music generation.' },
]

function seed(): void {
  const createdAt = nowIso()
  if (!get('SELECT id FROM plans LIMIT 1')) {
    for (const plan of PLANS) {
      run(
        `INSERT INTO plans (id, name, slug, price_cents, monthly_tokens, rpm, max_keys, allowed_models, features, popular, sort_order, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        uid(), plan.name, plan.slug, plan.price_cents, plan.monthly_tokens, plan.rpm, plan.max_keys,
        plan.allowed_models, plan.features, plan.popular, plan.sort_order, plan.status, createdAt,
      )
    }
  }
  if (!get('SELECT id FROM models LIMIT 1')) {
    for (const model of MODELS) {
      run(
        `INSERT INTO models (id, name, provider, category, context, input_price, output_price, status, description, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        uid(), model.name, model.provider, model.category, model.context, model.input_price,
        model.output_price, model.status, model.description, createdAt,
      )
    }
  }
  const defaults: Record<string, unknown> = {
    siteName: 'Reseller Web2',
    siteTagline: 'AI models, one clean API',
    supportEmail: 'support@reseller.local',
    gatewayBaseUrl: 'https://api.tokendeal.cloud',
    gatewayWebsiteId: '',
    gatewayProjectKey: '',
    allowedOrigins: [],
    registrationEnabled: true,
    defaultPlanSlug: 'free',
    contactDealOnly: true,
    currency: 'USD',
  }
  for (const [key, value] of Object.entries(defaults)) {
    if (get('SELECT key FROM settings WHERE key = ?', key)) continue
    setSetting(key, value)
  }
  // One canonical gateway endpoint for this deployment. Older installs kept
  // localhost or the old router host here, which made the docs hand users a
  // link their keys could not reach.
  const CANONICAL_GATEWAY = 'https://api.tokendeal.cloud'
  const gatewayRow = get<{ value: string }>('SELECT value FROM settings WHERE key = ?', 'gatewayBaseUrl')
  if (gatewayRow) {
    let current = ''
    try {
      current = String(JSON.parse(gatewayRow.value) ?? '').trim()
    } catch {
      current = String(gatewayRow.value || '').trim()
    }
    const legacyGateway =
      !current ||
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(current) ||
      /^https?:\/\/router\.tokendeal\.cloud$/i.test(current)
    if (legacyGateway) setSetting('gatewayBaseUrl', CANONICAL_GATEWAY)
  }
  if (!get('SELECT key FROM settings WHERE key = ?', 'webhookSecret')) {
    setSetting('webhookSecret', Buffer.from(randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '')).toString('hex'))
  }
  if (!get('SELECT id FROM users WHERE role = ?', 'admin')) {
    const adminEmail = process.env.RESELLER_ADMIN_EMAIL || 'admin@reseller.local'
    const adminPassword = process.env.RESELLER_ADMIN_PASSWORD || '1234'
    const plan = get<{ id: string }>('SELECT id FROM plans ORDER BY sort_order DESC LIMIT 1')
    run(
      `INSERT INTO users (id, email, name, password_hash, role, status, plan_id, created_at, notes)
       VALUES (?, ?, ?, ?, 'admin', 'active', ?, ?, '')`,
      uid(), adminEmail, 'Administrator', Bun.password.hashSync(adminPassword),
      plan?.id ?? null, createdAt,
    )
  }
}

db.exec(SCHEMA)
seed()
