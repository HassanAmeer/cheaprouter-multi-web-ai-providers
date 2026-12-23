// reseller-web2: a standalone AI reseller website.
//
// It owns its SQLite database and its own admin/user panels, and it talks to the
// main router's per-website external API when that gateway is configured. The
// frontend is plain ES modules served from web/ so the site needs no build step.
import { existsSync, statSync } from 'node:fs'
import { extname, resolve, sep } from 'node:path'
import { timingSafeEqual, randomUUID, getRandomValues } from 'node:crypto'
import {
  all,
  get,
  run,
  uid,
  nowIso,
  getSetting,
  setSetting,
  allSettings,
  writeAudit,
  dbPath,
  type ApiKeyRow,
  type ContactRow,
  type ModelRow,
  type PlanRow,
  type ProviderRow,
  type UserRow,
} from './db'
import {
  clearSessionCookie,
  clientIp,
  createApiKey,
  createSession,
  decryptSecret,
  destroySession,
  encryptSecret,
  hashPassword,
  publicKey,
  publicUser,
  resolveSession,
  sessionCookie,
  sha256,
  verifyPassword,
  type SessionUser,
} from './auth'
import {
  gatewayConfig,
  gatewayConfigured,
  gatewayCreateKey,
  gatewayModels,
  gatewayRevokeKey,
  gatewayAssignPlan,
  gatewayPlans,
  gatewaySyncUser,
  panelAddCustomProvider,
  panelAssignPlan,
  panelBanUser,
  panelCreateApiKey,
  panelCreatePlan,
  panelCreateUser,
  panelDeleteCustomProvider,
  panelDeletePlan,
  panelDeleteUser,
  panelEditPlan,
  panelGetCustomProviders,
  panelListApiKeys,
  panelListUsers,
  panelModels,
  panelPlans,
  panelPlanUsage,
  panelProjectDetail,
  panelRedeemCoupon,
  panelRequestDetails,
  panelUpdateCustomProvider,
  panelUpdateUser,
  panelUserDetail,
} from './gateway'

const VERSION = '1.0'
const PORT = Number(process.env.RESELLER_PORT || process.env.PORT || 20132)
const HOST = process.env.RESELLER_HOST || '0.0.0.0'
const WEB_DIR = resolve(import.meta.dir, '../web')

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extra,
    },
  })
}

function fail(message: string, status = 400, extra: Record<string, string> = {}): Response {
  return json({ error: message }, status, extra)
}

async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const value = await req.json()
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

function str(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value
  if (value === null || value === undefined) return fallback
  return String(value)
}

function num(value: unknown, fallback = 0): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function parseArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item || '').trim()).filter(Boolean)
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value)
      if (Array.isArray(parsed)) return parsed.map((item) => String(item || '').trim()).filter(Boolean)
    } catch {
      return value.split(',').map((item) => item.trim()).filter(Boolean)
    }
  }
  return []
}

function safeJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T
  } catch {
    return fallback
  }
}

function clampLimit(value: unknown, fallback = 50, max = 200): number {
  const parsed = Math.floor(num(value, fallback))
  return Math.min(Math.max(parsed, 1), max)
}

function monthStart(): string {
  const now = new Date()
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
}

function planPublic(row: PlanRow): Record<string, unknown> {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    priceCents: row.price_cents,
    price: row.price_cents / 100,
    monthlyTokens: row.monthly_tokens,
    rpm: row.rpm,
    maxKeys: row.max_keys,
    allowedModels: safeJson<string[]>(row.allowed_models, []),
    features: safeJson<string[]>(row.features, []),
    popular: Boolean(row.popular),
    sortOrder: row.sort_order,
    status: row.status,
  }
}

function modelPublic(row: ModelRow): Record<string, unknown> {
  return {
    id: row.id,
    name: row.name,
    provider: row.provider,
    category: row.category,
    context: row.context,
    inputPrice: row.input_price,
    outputPrice: row.output_price,
    status: row.status,
    description: row.description,
    createdAt: row.created_at,
  }
}

function userPlan(user: UserRow): PlanRow | null {
  return user.plan_id ? get<PlanRow>('SELECT * FROM plans WHERE id = ?', user.plan_id) : null
}

// The main router is the source of truth for a project's plans. Mirror them
// into the local table so existing user/plan joins, registration and key
// limits keep working, while the public and dashboard plan lists show the
// project's plans instead of this site's old seeded placeholders.
const GATEWAY_PLAN_SYNC_TTL_MS = 60_000
let gatewayPlanSyncedAt = 0
let gatewayPlanSyncInFlight: Promise<{ ok: boolean; count: number; error?: string }> | null = null
let gatewayPlanLastResult: { ok: boolean; count: number; error?: string } = { ok: false, count: 0 }

function planSlugFromName(name: string, fallback: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug || `plan-${fallback}`
}

async function syncGatewayPlans(force = false): Promise<{ ok: boolean; count: number; error?: string }> {
  if (!gatewayConfigured()) return { ok: false, count: 0, error: 'Gateway not configured' }
  if (!force && Date.now() - gatewayPlanSyncedAt < GATEWAY_PLAN_SYNC_TTL_MS) return gatewayPlanLastResult
  if (gatewayPlanSyncInFlight) return gatewayPlanSyncInFlight
  gatewayPlanSyncInFlight = (async () => {
    const res = await gatewayPlans()
    if (!res.ok) {
      gatewayPlanLastResult = { ok: false, count: 0, error: res.error || 'Could not load project plans' }
      return gatewayPlanLastResult
    }
    const list = Array.isArray(res.data?.plans) ? res.data.plans : []
    if (list.length === 0) {
      gatewayPlanLastResult = { ok: false, count: 0, error: 'The project has no plans configured' }
      return gatewayPlanLastResult
    }
    const seen = new Set<string>()
    let sortOrder = 0
    for (const raw of list) {
      const plan = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
      const name = String(plan.name || '').trim()
      if (!name || seen.has(name.toLowerCase())) continue
      seen.add(name.toLowerCase())
      sortOrder += 10
      const monthlyTokens = Math.max(
        0,
        Math.floor(Number(plan.limitTokens ?? plan.tokenQuota ?? plan.monthlyTokens) || 0),
      )
      const rpm = Math.max(0, Math.floor(Number(plan.rpmLimit ?? plan.rpm) || 0))
      const allowedModels = Array.isArray(plan.allowedModels) ? JSON.stringify(plan.allowedModels) : '[]'
      const existing =
        get<PlanRow>('SELECT * FROM plans WHERE lower(name) = lower(?)', name) ||
        (plan.id ? get<PlanRow>('SELECT * FROM plans WHERE id = ?', String(plan.id)) : null)
      if (existing) {
        run(
          `UPDATE plans SET name = ?, monthly_tokens = ?, rpm = ?, allowed_models = ?, status = 'active', sort_order = ? WHERE id = ?`,
          name,
          monthlyTokens,
          rpm || existing.rpm,
          allowedModels === '[]' ? existing.allowed_models : allowedModels,
          sortOrder,
          existing.id,
        )
      } else {
        let slug = planSlugFromName(name, String(plan.id || sortOrder))
        if (get('SELECT id FROM plans WHERE slug = ?', slug)) slug = `${slug}-${sortOrder}`
        run(
          `INSERT INTO plans (id, name, slug, price_cents, monthly_tokens, rpm, max_keys, allowed_models, features, popular, sort_order, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
          uid(),
          name,
          slug,
          0,
          monthlyTokens,
          rpm || 60,
          3,
          allowedModels,
          JSON.stringify([
            monthlyTokens ? `${monthlyTokens.toLocaleString()} tokens` : 'Project token limits',
            rpm ? `${rpm} requests / minute` : 'Project rate limits',
            `${String(plan.period || 'monthly')} period`,
          ]),
          plan.isRecommended ? 1 : 0,
          sortOrder,
          nowIso(),
        )
      }
    }
    for (const row of all<PlanRow>("SELECT * FROM plans WHERE status = 'active'")) {
      if (!seen.has(row.name.toLowerCase())) run("UPDATE plans SET status = 'inactive' WHERE id = ?", row.id)
    }
    gatewayPlanSyncedAt = Date.now()
    gatewayPlanLastResult = { ok: true, count: seen.size }
    return gatewayPlanLastResult
  })().finally(() => {
    gatewayPlanSyncInFlight = null
  })
  return gatewayPlanSyncInFlight
}

interface UsageTotals {
  requests: number
  tokens: number
  inputTokens: number
  outputTokens: number
  costCents: number
}

const EMPTY_TOTALS: UsageTotals = { requests: 0, tokens: 0, inputTokens: 0, outputTokens: 0, costCents: 0 }

function usageTotals(userId: string | null, since = monthStart()): UsageTotals {
  const row = userId
    ? get<UsageTotals>(
        `SELECT COALESCE(SUM(requests),0) AS requests, COALESCE(SUM(total_tokens),0) AS tokens,
                COALESCE(SUM(input_tokens),0) AS inputTokens, COALESCE(SUM(output_tokens),0) AS outputTokens,
                COALESCE(SUM(cost_cents),0) AS costCents
         FROM usage_events WHERE user_id = ? AND created_at >= ?`,
        userId,
        since,
      )
    : get<UsageTotals>(
        `SELECT COALESCE(SUM(requests),0) AS requests, COALESCE(SUM(total_tokens),0) AS tokens,
                COALESCE(SUM(input_tokens),0) AS inputTokens, COALESCE(SUM(output_tokens),0) AS outputTokens,
                COALESCE(SUM(cost_cents),0) AS costCents
         FROM usage_events WHERE created_at >= ?`,
        since,
      )
  return row ?? EMPTY_TOTALS
}

function usageSeries(userId: string | null, days = 14): Array<Record<string, number | string>> {
  const start = new Date()
  start.setUTCHours(0, 0, 0, 0)
  start.setUTCDate(start.getUTCDate() - (days - 1))
  const rows = userId
    ? all<{ day: string; requests: number; tokens: number; cost: number }>(
        `SELECT substr(created_at,1,10) AS day, COALESCE(SUM(requests),0) AS requests,
                COALESCE(SUM(total_tokens),0) AS tokens, COALESCE(SUM(cost_cents),0) AS cost
         FROM usage_events WHERE user_id = ? AND created_at >= ? GROUP BY day`,
        userId,
        start.toISOString(),
      )
    : all<{ day: string; requests: number; tokens: number; cost: number }>(
        `SELECT substr(created_at,1,10) AS day, COALESCE(SUM(requests),0) AS requests,
                COALESCE(SUM(total_tokens),0) AS tokens, COALESCE(SUM(cost_cents),0) AS cost
         FROM usage_events WHERE created_at >= ? GROUP BY day`,
        start.toISOString(),
      )
  const byDay = new Map(rows.map((row) => [row.day, row]))
  const out: Array<Record<string, number | string>> = []
  for (let index = 0; index < days; index += 1) {
    const date = new Date(start.getTime() + index * 86400000).toISOString().slice(0, 10)
    const row = byDay.get(date)
    out.push({
      date,
      requests: row?.requests ?? 0,
      tokens: row?.tokens ?? 0,
      costCents: row?.cost ?? 0,
    })
  }
  return out
}

function topModels(userId: string | null, days = 30, limit = 5): Array<Record<string, unknown>> {
  const since = new Date(Date.now() - days * 86400000).toISOString()
  return userId
    ? all(
        `SELECT model, COALESCE(SUM(requests),0) AS requests, COALESCE(SUM(total_tokens),0) AS tokens
         FROM usage_events WHERE user_id = ? AND created_at >= ? AND model != ''
         GROUP BY model ORDER BY tokens DESC LIMIT ?`,
        userId,
        since,
        limit,
      )
    : all(
        `SELECT model, COALESCE(SUM(requests),0) AS requests, COALESCE(SUM(total_tokens),0) AS tokens
         FROM usage_events WHERE created_at >= ? AND model != ''
         GROUP BY model ORDER BY tokens DESC LIMIT ?`,
        since,
        limit,
      )
}

function quotaFor(user: UserRow): Record<string, unknown> {
  const plan = userPlan(user)
  const totals = usageTotals(user.id)
  const limit = plan?.monthly_tokens ?? 0
  return {
    used: totals.tokens,
    limit,
    remaining: limit > 0 ? Math.max(limit - totals.tokens, 0) : 0,
    percent: limit > 0 ? Math.min(Math.round((totals.tokens / limit) * 100), 100) : 0,
    rpm: plan?.rpm ?? 0,
  }
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

interface Ctx {
  user: UserRow | null
  session: SessionUser | null
}

type Handler = (req: Request, params: string[], ctx: Ctx) => Response | Promise<Response>
type AuthLevel = 'none' | 'user' | 'admin'

interface RouteEntry {
  method: string
  pattern: RegExp
  auth: AuthLevel
  handler: Handler
}

const routes: RouteEntry[] = []

function route(method: string, path: string, auth: AuthLevel, handler: Handler): void {
  const pattern = new RegExp(
    `^${path
      .split('/')
      .map((part) => (part.startsWith(':') ? '([^/]+)' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
      .join('/')}$`,
  )
  routes.push({ method, pattern, auth, handler })
}

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

/** Blocks obvious SSRF targets for user-supplied provider URLs. */
function isPrivateUrl(raw: string): boolean {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return true
  }
  if (!['http:', 'https:'].includes(url.protocol)) return true
  const host = url.hostname.toLowerCase()
  if (host === 'localhost' || host.endsWith('.localhost') || host === '0.0.0.0' || host === '::1') return true
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return true
  const match = host.match(/^172\.(\d+)\./)
  if (match && Number(match[1]) >= 16 && Number(match[1]) <= 31) return true
  return false
}

const loginFailures = new Map<string, { count: number; resetAt: number }>()
const LOGIN_WINDOW_MS = 15 * 60 * 1000
const LOGIN_MAX_FAILURES = 10

function loginBlocked(key: string): boolean {
  const entry = loginFailures.get(key)
  if (!entry) return false
  if (entry.resetAt < Date.now()) {
    loginFailures.delete(key)
    return false
  }
  return entry.count >= LOGIN_MAX_FAILURES
}

function recordLoginFailure(key: string): void {
  const entry = loginFailures.get(key)
  if (!entry || entry.resetAt < Date.now()) {
    loginFailures.set(key, { count: 1, resetAt: Date.now() + LOGIN_WINDOW_MS })
    return
  }
  entry.count += 1
}

function sameSecret(a: string, b: string): boolean {
  const left = Buffer.from(sha256(a))
  const right = Buffer.from(sha256(b))
  return left.length === right.length && timingSafeEqual(left, right)
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

route('GET', '/api/health', 'none', () =>
  json({ ok: true, version: VERSION, db: 'sqlite', uptime: Math.round(process.uptime()) }),
)

route('GET', '/api/public/site', 'none', async () => {
  await syncGatewayPlans()
  const plans = all<PlanRow>('SELECT * FROM plans WHERE status = ? ORDER BY sort_order', 'active')
  const modelCount = get<{ count: number }>('SELECT COUNT(*) AS count FROM models WHERE status = ?', 'active')
  const providerCount = get<{ count: number }>('SELECT COUNT(DISTINCT provider) AS count FROM models')
  const userCount = get<{ count: number }>("SELECT COUNT(*) AS count FROM users WHERE role = 'user'")
  const categories = all<{ category: string }>('SELECT DISTINCT category FROM models ORDER BY category')
  return json({
    name: getSetting('siteName', 'Reseller Web2'),
    tagline: getSetting('siteTagline', 'AI models, one clean API'),
    supportEmail: getSetting('supportEmail', ''),
    version: VERSION,
    registrationEnabled: Boolean(getSetting('registrationEnabled', true)),
    contactDealOnly: Boolean(getSetting('contactDealOnly', true)),
    gatewayConfigured: gatewayConfigured(),
    stats: {
      models: modelCount?.count ?? 0,
      providers: providerCount?.count ?? 0,
      users: userCount?.count ?? 0,
    },
    categories: categories.map((row) => row.category),
    plans: plans.map(planPublic),
  })
})

route('GET', '/api/public/plans', 'none', async () => {
  await syncGatewayPlans()
  return json({
    plans: all<PlanRow>('SELECT * FROM plans WHERE status = ? ORDER BY sort_order', 'active').map(planPublic),
  })
})

route('GET', '/api/public/models', 'none', () =>
  json({
    models: all<ModelRow>('SELECT * FROM models WHERE status = ? ORDER BY name', 'active').map(modelPublic),
  }),
)

route('POST', '/api/public/contact', 'none', async (req) => {
  const body = await readBody(req)
  const name = str(body.name).trim()
  const email = str(body.email).trim().toLowerCase()
  const message = str(body.message).trim()
  if (name.length < 2) return fail('Please enter your name')
  if (!EMAIL_PATTERN.test(email)) return fail('Please enter a valid email')
  if (message.length < 5) return fail('Please tell us what you need')
  const id = uid()
  run(
    'INSERT INTO contact_requests (id, name, email, company, plan, message, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    id,
    name,
    email,
    str(body.company).trim(),
    str(body.plan).trim(),
    message,
    'new',
    nowIso(),
  )
  return json({ success: true, id }, 201)
})

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

route('POST', '/api/auth/register', 'none', async (req) => {
  if (!getSetting('registrationEnabled', true)) return fail('Registration is disabled', 403)
  const body = await readBody(req)
  const name = str(body.name).trim()
  const email = str(body.email).trim().toLowerCase()
  const password = str(body.password)
  if (name.length < 2) return fail('Please enter your name')
  if (!EMAIL_PATTERN.test(email)) return fail('Please enter a valid email')
  if (password.length < 6) return fail('Password must be at least 6 characters')
  if (get<UserRow>('SELECT * FROM users WHERE email = ?', email)) {
    return fail('An account with this email already exists', 409)
  }
  const defaultSlug = str(getSetting('defaultPlanSlug', 'free'), 'free')
  await syncGatewayPlans()
  const plan =
    get<PlanRow>('SELECT * FROM plans WHERE slug = ? AND status = ?', defaultSlug, 'active') ||
    get<PlanRow>("SELECT * FROM plans WHERE status = 'active' ORDER BY sort_order LIMIT 1")
  const userId = uid()
  run(
    `INSERT INTO users (id, email, name, password_hash, role, status, plan_id, created_at, notes)
     VALUES (?, ?, ?, ?, 'user', 'active', ?, ?, '')`,
    userId,
    email,
    name,
    hashPassword(password),
    plan?.id ?? null,
    nowIso(),
  )
  const { key } = createApiKey(userId, 'Default')
  const session = createSession(userId, req)
  let gatewayWarning = ''
  const config = gatewayConfig()
  if (gatewayConfigured(config)) {
    const sync = await gatewaySyncUser({
      email,
      name,
      plan: plan?.name,
      planTier: plan?.name,
      tokenBudget: plan?.monthly_tokens ?? 0,
      rpmLimit: plan?.rpm ?? 0,
    })
    const gatewayUserId = sync.data?.userId || sync.data?.user?.id || sync.data?.id
    if (sync.ok && gatewayUserId) {
      run('UPDATE users SET gateway_user_id = ? WHERE id = ?', gatewayUserId, userId)
      // Reuse the reseller key so the same `rw2_` key authenticates against
      // both this website and the main router's OpenAI-compatible API.
      const created = await gatewayCreateKey(gatewayUserId, 'Default', key, {
        rateLimitRpm: plan?.rpm,
        tokenQuota: plan?.monthly_tokens,
      })
      if (!created.ok) gatewayWarning = created.error || 'Gateway key was not created'
    } else {
      gatewayWarning = sync.error || 'Gateway user sync failed'
    }
  }
  writeAudit(userId, 'register', email)
  const user = get<UserRow>('SELECT * FROM users WHERE id = ?', userId) as UserRow
  return json(
    {
      user: publicUser(user, plan ? planPublic(plan) : null),
      apiKey: key,
      apiKeyNotice: 'Save this API key now. It is shown in full only once.',
      gatewayWarning,
    },
    201,
    { 'Set-Cookie': sessionCookie(session.token, req) },
  )
})

route('POST', '/api/auth/login', 'none', async (req) => {
  const body = await readBody(req)
  const email = str(body.email).trim().toLowerCase()
  const password = str(body.password)
  const throttleKey = `${clientIp(req)}:${email}`
  if (loginBlocked(throttleKey)) return fail('Too many attempts. Try again in 15 minutes.', 429)
  const user = get<UserRow>('SELECT * FROM users WHERE email = ?', email)
  if (!user || !verifyPassword(password, user.password_hash)) {
    recordLoginFailure(throttleKey)
    return fail('Invalid email or password', 401)
  }
  if (user.status !== 'active') return fail('This account is disabled', 403)
  loginFailures.delete(throttleKey)
  run('UPDATE users SET last_login_at = ? WHERE id = ?', nowIso(), user.id)
  const session = createSession(user.id, req)
  const plan = userPlan(user)
  return json(
    { user: publicUser(user, plan ? planPublic(plan) : null) },
    200,
    { 'Set-Cookie': sessionCookie(session.token, req) },
  )
})

route('POST', '/api/auth/logout', 'none', (req) => {
  destroySession(req)
  return json({ success: true }, 200, { 'Set-Cookie': clearSessionCookie(req) })
})

route('GET', '/api/auth/me', 'user', (_req, _params, ctx) => {
  const plan = userPlan(ctx.user as UserRow)
  return json({ user: publicUser(ctx.user as UserRow, plan ? planPublic(plan) : null) })
})

// ---------------------------------------------------------------------------
// User dashboard
// ---------------------------------------------------------------------------

route('GET', '/api/user/overview', 'user', (_req, _params, ctx) => {
  const user = ctx.user as UserRow
  const plan = userPlan(user)
  const totals = usageTotals(user.id)
  return json({
    user: publicUser(user, plan ? planPublic(plan) : null),
    plan: plan ? planPublic(plan) : null,
    usage: totals,
    quota: quotaFor(user),
    keyCount: get<{ count: number }>(
      "SELECT COUNT(*) AS count FROM api_keys WHERE user_id = ? AND status = 'active'",
      user.id,
    )?.count ?? 0,
    providerCount: get<{ count: number }>('SELECT COUNT(*) AS count FROM providers WHERE user_id = ?', user.id)?.count ?? 0,
    series: usageSeries(user.id, 14),
    topModels: topModels(user.id, 30, 5),
    recent: all(
      'SELECT * FROM usage_events WHERE user_id = ? ORDER BY created_at DESC LIMIT 5',
      user.id,
    ),
  })
})

route('GET', '/api/user/keys', 'user', (_req, _params, ctx) => {
  const user = ctx.user as UserRow
  const plan = userPlan(user)
  const rows = all<ApiKeyRow>('SELECT * FROM api_keys WHERE user_id = ? ORDER BY created_at DESC', user.id)
  return json({
    keys: rows.map(publicKey),
    maxKeys: plan?.max_keys ?? 2,
    activeCount: rows.filter((row) => row.status === 'active').length,
  })
})

route('POST', '/api/user/keys', 'user', async (req, _params, ctx) => {
  const user = ctx.user as UserRow
  const plan = userPlan(user)
  const active = get<{ count: number }>(
    "SELECT COUNT(*) AS count FROM api_keys WHERE user_id = ? AND status = 'active'",
    user.id,
  )?.count ?? 0
  if (active >= (plan?.max_keys ?? 2)) {
    return fail(`Your plan allows ${plan?.max_keys ?? 2} active keys. Revoke one first.`, 403)
  }
  const body = await readBody(req)
  const { row, key } = createApiKey(user.id, str(body.name, 'API key'))
  let gatewayWarning = ''
  if (user.gateway_user_id && gatewayConfigured()) {
    const created = await gatewayCreateKey(user.gateway_user_id, row.name, key, {
      rateLimitRpm: plan?.rpm,
      tokenQuota: plan?.monthly_tokens,
    })
    if (!created.ok) gatewayWarning = created.error || 'Gateway key was not created'
  }
  return json(
    {
      key,
      apiKey: publicKey(row),
      notice: 'Save this key now. It is shown in full only once.',
      gatewayWarning,
    },
    201,
  )
})

route('POST', '/api/user/keys/:id/rotate', 'user', async (_req, params, ctx) => {
  const user = ctx.user as UserRow
  const row = get<ApiKeyRow>('SELECT * FROM api_keys WHERE id = ? AND user_id = ?', params[0], user.id)
  if (!row) return fail('API key not found', 404)
  const oldKey = decryptSecret(row.key_enc)
  const bytes = new Uint8Array(32)
  getRandomValues(bytes)
  const key = `rw2_${Buffer.from(bytes).toString('base64url')}`
  run(
    'UPDATE api_keys SET key_hash = ?, key_enc = ?, key_prefix = ?, key_last4 = ? WHERE id = ?',
    sha256(key),
    encryptSecret(key),
    key.slice(0, 12),
    key.slice(-4),
    row.id,
  )
  // Keep the router in sync with the rotated key. The previous router key is
  // left untouched because the external API has no revoke endpoint yet.
  let gatewayWarning = ''
  if (user.gateway_user_id && gatewayConfigured()) {
    const plan = userPlan(user)
    const created = await gatewayCreateKey(user.gateway_user_id, row.name, key, {
      rateLimitRpm: plan?.rpm,
      tokenQuota: plan?.monthly_tokens,
    })
    if (!created.ok) gatewayWarning = created.error || 'Gateway key was not created'
    else {
      const revoked = await gatewayRevokeKey(user.gateway_user_id, oldKey)
      if (!revoked.ok) gatewayWarning = revoked.error || 'Old gateway key was not revoked'
    }
  }
  return json({
    key,
    apiKey: publicKey(get<ApiKeyRow>('SELECT * FROM api_keys WHERE id = ?', row.id) as ApiKeyRow),
    notice: 'Save this key now. It is shown in full only once.',
    gatewayWarning,
  })
})

route('GET', '/api/user/keys/:id/reveal', 'user', (_req, params, ctx) => {
  const user = ctx.user as UserRow
  const row = get<ApiKeyRow>('SELECT * FROM api_keys WHERE id = ? AND user_id = ?', params[0], user.id)
  if (!row) return fail('API key not found', 404)
  if (row.status !== 'active') return fail('This key is revoked', 400)
  return json({ key: decryptSecret(row.key_enc) })
})

route('PATCH', '/api/user/keys/:id', 'user', async (req, params, ctx) => {
  const user = ctx.user as UserRow
  const row = get<ApiKeyRow>('SELECT * FROM api_keys WHERE id = ? AND user_id = ?', params[0], user.id)
  if (!row) return fail('API key not found', 404)
  const body = await readBody(req)
  const name = body.name === undefined ? row.name : str(body.name, row.name).trim() || row.name
  let status = row.status
  if (body.status !== undefined) {
    const requested = str(body.status)
    if (!['active', 'revoked'].includes(requested)) return fail('status must be active or revoked')
    status = requested
  }
  if (status !== 'active' && row.status === 'active') {
    const otherActive = get<{ count: number }>(
      "SELECT COUNT(*) AS count FROM api_keys WHERE user_id = ? AND status = 'active' AND id != ?",
      user.id,
      row.id,
    )?.count ?? 0
    if (otherActive === 0) return fail('Keep at least one active key so your API access stays usable', 400)
  }
  run('UPDATE api_keys SET name = ?, status = ? WHERE id = ?', name, status, row.id)
  let gatewayWarning = ''
  if (status === 'revoked' && row.status === 'active' && user.gateway_user_id && gatewayConfigured()) {
    const revoked = await gatewayRevokeKey(user.gateway_user_id, decryptSecret(row.key_enc))
    if (!revoked.ok) gatewayWarning = revoked.error || 'Gateway key was not revoked'
  }
  return json({
    success: true,
    apiKey: publicKey(get<ApiKeyRow>('SELECT * FROM api_keys WHERE id = ?', row.id) as ApiKeyRow),
    gatewayWarning,
  })
})

route('DELETE', '/api/user/keys/:id', 'user', async (_req, params, ctx) => {
  const user = ctx.user as UserRow
  const row = get<ApiKeyRow>('SELECT * FROM api_keys WHERE id = ? AND user_id = ?', params[0], user.id)
  if (!row) return fail('API key not found', 404)
  if (row.status === 'active') {
    const otherActive = get<{ count: number }>(
      "SELECT COUNT(*) AS count FROM api_keys WHERE user_id = ? AND status = 'active' AND id != ?",
      user.id,
      row.id,
    )?.count ?? 0
    if (otherActive === 0) return fail('Keep at least one active key so your API access stays usable', 400)
  }
  let gatewayWarning = ''
  if (row.status === 'active' && user.gateway_user_id && gatewayConfigured()) {
    const revoked = await gatewayRevokeKey(user.gateway_user_id, decryptSecret(row.key_enc))
    if (!revoked.ok) gatewayWarning = revoked.error || 'Gateway key was not revoked'
  }
  run('DELETE FROM api_keys WHERE id = ?', row.id)
  return json({ success: true, gatewayWarning })
})

function providerPublic(row: ProviderRow): Record<string, unknown> {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    baseUrl: row.base_url,
    apiKeyHint: row.api_key_hint,
    hasKey: Boolean(row.api_key_enc),
    models: safeJson<string[]>(row.models, []),
    status: row.status,
    createdAt: row.created_at,
  }
}

route('GET', '/api/user/providers', 'user', (_req, _params, ctx) => {
  const user = ctx.user as UserRow
  return json({
    providers: all<ProviderRow>('SELECT * FROM providers WHERE user_id = ? ORDER BY created_at DESC', user.id).map(
      providerPublic,
    ),
  })
})

route('POST', '/api/user/providers', 'user', async (req, _params, ctx) => {
  const user = ctx.user as UserRow
  const body = await readBody(req)
  const name = str(body.name).trim()
  const baseUrl = str(body.baseUrl).trim()
  if (name.length < 2) return fail('Provider name is required')
  if (!baseUrl) return fail('Base URL is required')
  if (isPrivateUrl(baseUrl) && user.role !== 'admin') {
    return fail('This base URL points to a private or invalid host. Ask an admin to add it.')
  }
  const apiKey = str(body.apiKey).trim()
  const id = uid()
  run(
    `INSERT INTO providers (id, user_id, name, type, base_url, api_key_enc, api_key_hint, models, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
    id,
    user.id,
    name,
    str(body.type, 'openai'),
    baseUrl.replace(/\/+$/, ''),
    apiKey ? encryptSecret(apiKey) : '',
    apiKey ? `…${apiKey.slice(-4)}` : '',
    JSON.stringify(parseArray(body.models)),
    nowIso(),
  )
  return json({ success: true, provider: providerPublic(get<ProviderRow>('SELECT * FROM providers WHERE id = ?', id) as ProviderRow) }, 201)
})

route('PATCH', '/api/user/providers/:id', 'user', async (req, params, ctx) => {
  const user = ctx.user as UserRow
  const row = get<ProviderRow>('SELECT * FROM providers WHERE id = ? AND user_id = ?', params[0], user.id)
  if (!row) return fail('Provider not found', 404)
  const body = await readBody(req)
  const baseUrl = body.baseUrl === undefined ? row.base_url : str(body.baseUrl).trim().replace(/\/+$/, '')
  if (!baseUrl) return fail('Base URL is required')
  if (isPrivateUrl(baseUrl) && user.role !== 'admin') {
    return fail('This base URL points to a private or invalid host. Ask an admin to add it.')
  }
  const apiKey = str(body.apiKey).trim()
  const models = body.models === undefined ? row.models : JSON.stringify(parseArray(body.models))
  run(
    'UPDATE providers SET name = ?, type = ?, base_url = ?, api_key_enc = ?, api_key_hint = ?, models = ?, status = ? WHERE id = ?',
    str(body.name, row.name).trim() || row.name,
    str(body.type, row.type),
    baseUrl,
    apiKey ? encryptSecret(apiKey) : row.api_key_enc,
    apiKey ? `…${apiKey.slice(-4)}` : row.api_key_hint,
    models,
    str(body.status, row.status),
    row.id,
  )
  return json({ success: true, provider: providerPublic(get<ProviderRow>('SELECT * FROM providers WHERE id = ?', row.id) as ProviderRow) })
})

route('DELETE', '/api/user/providers/:id', 'user', (_req, params, ctx) => {
  const user = ctx.user as UserRow
  const changes = run('DELETE FROM providers WHERE id = ? AND user_id = ?', params[0], user.id).changes
  if (!changes) return fail('Provider not found', 404)
  return json({ success: true })
})

route('GET', '/api/user/usage', 'user', (req, _params, ctx) => {
  const user = ctx.user as UserRow
  const url = new URL(req.url)
  const days = Math.min(Math.max(num(url.searchParams.get('days'), 30), 1), 365)
  const limit = clampLimit(url.searchParams.get('limit'), 25, 100)
  const offset = Math.max(Math.floor(num(url.searchParams.get('offset'), 0)), 0)
  const since = new Date(Date.now() - days * 86400000).toISOString()
  const total = get<{ count: number }>(
    'SELECT COUNT(*) AS count FROM usage_events WHERE user_id = ? AND created_at >= ?',
    user.id,
    since,
  )?.count ?? 0
  return json({
    days,
    summary: usageTotals(user.id, since),
    series: usageSeries(user.id, Math.min(days, 60)),
    topModels: topModels(user.id, days, 8),
    events: all(
      'SELECT * FROM usage_events WHERE user_id = ? AND created_at >= ? ORDER BY created_at DESC LIMIT ? OFFSET ?',
      user.id,
      since,
      limit,
      offset,
    ),
    total,
    limit,
    offset,
  })
})

route('GET', '/api/user/plans', 'user', async (_req, _params, ctx) => {
  const user = ctx.user as UserRow
  await syncGatewayPlans()
  return json({
    currentPlanId: user.plan_id,
    plans: all<PlanRow>('SELECT * FROM plans WHERE status = ? ORDER BY sort_order', 'active').map(planPublic),
  })
})

route('POST', '/api/user/plan-request', 'user', async (req, _params, ctx) => {
  const user = ctx.user as UserRow
  const body = await readBody(req)
  const planId = str(body.planId)
  const plan = planId ? get<PlanRow>('SELECT * FROM plans WHERE id = ?', planId) : null
  if (planId && !plan) return fail('Plan not found', 404)
  const message = str(body.message).trim()
  const id = uid()
  run(
    'INSERT INTO contact_requests (id, name, email, company, plan, message, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    id,
    user.name,
    user.email,
    '',
    plan?.name ?? 'Custom',
    message || `Please contact me about the ${plan?.name ?? 'custom'} plan.`,
    'new',
    nowIso(),
  )
  return json({ success: true, id, message: 'Request received. Our team will contact you.' }, 201)
})

route('GET', '/api/user/profile', 'user', (_req, _params, ctx) => {
  const user = ctx.user as UserRow
  const plan = userPlan(user)
  return json({ user: publicUser(user, plan ? planPublic(plan) : null) })
})

route('PUT', '/api/user/profile', 'user', async (req, _params, ctx) => {
  const user = ctx.user as UserRow
  const body = await readBody(req)
  const name = body.name === undefined ? user.name : str(body.name).trim()
  const email = body.email === undefined ? user.email : str(body.email).trim().toLowerCase()
  if (name.length < 2) return fail('Please enter your name')
  if (!EMAIL_PATTERN.test(email)) return fail('Please enter a valid email')
  const other = get<{ id: string }>('SELECT id FROM users WHERE email = ? AND id != ?', email, user.id)
  if (other) return fail('Another account already uses this email', 409)
  let passwordHash = user.password_hash
  const newPassword = str(body.newPassword)
  if (newPassword) {
    if (newPassword.length < 6) return fail('New password must be at least 6 characters')
    if (!verifyPassword(str(body.currentPassword), user.password_hash)) {
      return fail('Current password is incorrect', 401)
    }
    passwordHash = hashPassword(newPassword)
  }
  run('UPDATE users SET name = ?, email = ?, password_hash = ? WHERE id = ?', name, email, passwordHash, user.id)
  const updated = get<UserRow>('SELECT * FROM users WHERE id = ?', user.id) as UserRow
  const plan = userPlan(updated)
  return json({ success: true, user: publicUser(updated, plan ? planPublic(plan) : null) })
})

route('GET', '/api/user/project', 'user', (_req, _params, ctx) => {
  const user = ctx.user as UserRow
  const config = gatewayConfig()
  const keys = all<ApiKeyRow>(
    "SELECT * FROM api_keys WHERE user_id = ? AND status = 'active' ORDER BY created_at DESC",
    user.id,
  )
  return json({
    gatewayConfigured: gatewayConfigured(config),
    baseUrl: config.baseUrl,
    websiteId: config.websiteId,
    apiBaseUrl: config.baseUrl ? `${config.baseUrl}/v1` : '',
    projectKeyPresent: Boolean(config.projectKey),
    gatewayUserId: user.gateway_user_id,
    keys: keys.map(publicKey),
    webhookPath: '/api/webhooks/usage',
    docsPath: '/docs',
  })
})

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

route('GET', '/api/admin/overview', 'admin', () => {
  const since7 = new Date(Date.now() - 7 * 86400000).toISOString()
  const totals = usageTotals(null)
  const revenue = get<{ revenue: number }>(
    `SELECT COALESCE(SUM(p.price_cents),0) AS revenue FROM users u JOIN plans p ON p.id = u.plan_id
     WHERE u.role = 'user' AND u.status = 'active'`,
  )?.revenue ?? 0
  return json({
    counts: {
      users: get<{ count: number }>("SELECT COUNT(*) AS count FROM users WHERE role = 'user'")?.count ?? 0,
      admins: get<{ count: number }>("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'")?.count ?? 0,
      keys: get<{ count: number }>("SELECT COUNT(*) AS count FROM api_keys WHERE status = 'active'")?.count ?? 0,
      providers: get<{ count: number }>('SELECT COUNT(*) AS count FROM providers')?.count ?? 0,
      models: get<{ count: number }>('SELECT COUNT(*) AS count FROM models')?.count ?? 0,
      newUsers7d: get<{ count: number }>('SELECT COUNT(*) AS count FROM users WHERE created_at >= ?', since7)?.count ?? 0,
      openRequests: get<{ count: number }>("SELECT COUNT(*) AS count FROM contact_requests WHERE status = 'new'")?.count ?? 0,
    },
    usage: totals,
    monthlyRevenueCents: revenue,
    gatewayConfigured: gatewayConfigured(),
    series: usageSeries(null, 14),
    topModels: topModels(null, 30, 5),
    recentUsers: all(
      `SELECT u.id, u.name, u.email, u.status, u.created_at, p.name AS plan
       FROM users u LEFT JOIN plans p ON p.id = u.plan_id ORDER BY u.created_at DESC LIMIT 5`,
    ),
    recentRequests: all('SELECT * FROM contact_requests ORDER BY created_at DESC LIMIT 5'),
  })
})

route('GET', '/api/admin/users', 'admin', (req) => {
  const url = new URL(req.url)
  const q = str(url.searchParams.get('q')).trim().toLowerCase()
  const status = str(url.searchParams.get('status'))
  const role = str(url.searchParams.get('role'))
  const limit = clampLimit(url.searchParams.get('limit'), 25, 100)
  const offset = Math.max(Math.floor(num(url.searchParams.get('offset'), 0)), 0)
  const where: string[] = []
  const params: Array<string | number> = []
  if (q) {
    where.push('(lower(u.email) LIKE ? OR lower(u.name) LIKE ?)')
    params.push(`%${q}%`, `%${q}%`)
  }
  if (status) {
    where.push('u.status = ?')
    params.push(status)
  }
  if (role) {
    where.push('u.role = ?')
    params.push(role)
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const total = get<{ count: number }>(`SELECT COUNT(*) AS count FROM users u ${clause}`, ...params)?.count ?? 0
  const users = all(
    `SELECT u.id, u.email, u.name, u.role, u.status, u.plan_id, u.notes, p.name AS plan, u.created_at, u.last_login_at,
            u.gateway_user_id,
            (SELECT COUNT(*) FROM api_keys k WHERE k.user_id = u.id) AS key_count,
            (SELECT COALESCE(SUM(total_tokens),0) FROM usage_events e WHERE e.user_id = u.id) AS tokens
     FROM users u LEFT JOIN plans p ON p.id = u.plan_id
     ${clause} ORDER BY u.created_at DESC LIMIT ? OFFSET ?`,
    ...params,
    limit,
    offset,
  )
  return json({ users, total, limit, offset })
})

route('PATCH', '/api/admin/users/:id', 'admin', async (req, params, ctx) => {
  const actor = ctx.user as UserRow
  const target = get<UserRow>('SELECT * FROM users WHERE id = ?', params[0])
  if (!target) return fail('User not found', 404)
  const body = await readBody(req)
  const role = body.role === undefined ? target.role : str(body.role)
  const status = body.status === undefined ? target.status : str(body.status)
  if (!['admin', 'user'].includes(role)) return fail('Invalid role')
  if (!['active', 'disabled'].includes(status)) return fail('Invalid status')
  if (target.id === actor.id && (role !== 'admin' || status !== 'active')) {
    return fail('You cannot demote or disable your own account', 400)
  }
  const email = body.email === undefined ? target.email : str(body.email).trim().toLowerCase()
  if (!EMAIL_PATTERN.test(email)) return fail('Invalid email')
  const duplicate = get<{ id: string }>('SELECT id FROM users WHERE email = ? AND id != ?', email, target.id)
  if (duplicate) return fail('Another account already uses this email', 409)
  let planId = body.planId === undefined ? target.plan_id : str(body.planId) || null
  if (planId) {
    if (!get<PlanRow>('SELECT * FROM plans WHERE id = ?', planId)) return fail('Plan not found', 404)
  } else if (body.planId !== undefined) {
    planId = null
  }
  let passwordHash = target.password_hash
  const password = str(body.password)
  if (password) {
    if (password.length < 6) return fail('Password must be at least 6 characters')
    passwordHash = hashPassword(password)
  }
  run(
    'UPDATE users SET name = ?, email = ?, role = ?, status = ?, plan_id = ?, password_hash = ?, notes = ? WHERE id = ?',
    str(body.name, target.name).trim() || target.name,
    email,
    role,
    status,
    planId,
    passwordHash,
    body.notes === undefined ? target.notes : str(body.notes),
    target.id,
  )
  writeAudit(actor.id, 'admin.user.update', `${target.email} -> role=${role} status=${status}`)
  const updated = get<UserRow>('SELECT * FROM users WHERE id = ?', target.id) as UserRow
  const plan = userPlan(updated)
  let gatewayWarning = ''
  if (planId && planId !== target.plan_id && updated.gateway_user_id && gatewayConfigured() && plan) {
    const assigned = await gatewayAssignPlan(updated.gateway_user_id, plan.name)
    if (!assigned.ok) gatewayWarning = assigned.error || 'Gateway plan was not updated'
  }
  return json({
    success: true,
    user: publicUser(updated, plan ? planPublic(plan) : null),
    gatewayWarning,
  })
})

route('DELETE', '/api/admin/users/:id', 'admin', (_req, params, ctx) => {
  const actor = ctx.user as UserRow
  if (params[0] === actor.id) return fail('You cannot disable your own account', 400)
  const changes = run("UPDATE users SET status = 'disabled' WHERE id = ?", params[0]).changes
  if (!changes) return fail('User not found', 404)
  writeAudit(actor.id, 'admin.user.disable', params[0])
  return json({ success: true })
})

route('GET', '/api/admin/plans', 'admin', async () => {
  await syncGatewayPlans()
  return json({ plans: all<PlanRow>('SELECT * FROM plans ORDER BY sort_order').map((row) => ({ ...planPublic(row), createdAt: row.created_at })) })
})

route('POST', '/api/admin/plans', 'admin', async (req, _params, ctx) => {
  const actor = ctx.user as UserRow
  const body = await readBody(req)
  const name = str(body.name).trim()
  const slug = str(body.slug).trim().toLowerCase() || name.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  if (name.length < 2) return fail('Plan name is required')
  if (!/^[a-z0-9-]{2,40}$/.test(slug)) return fail('Slug must be 2-40 letters, numbers or dashes')
  if (get<PlanRow>('SELECT * FROM plans WHERE slug = ?', slug)) return fail('A plan with this slug exists', 409)
  const id = uid()
  run(
    `INSERT INTO plans (id, name, slug, price_cents, monthly_tokens, rpm, max_keys, allowed_models, features, popular, sort_order, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    name,
    slug,
    Math.max(Math.floor(num(body.priceCents)), 0),
    Math.max(Math.floor(num(body.monthlyTokens)), 0),
    Math.max(Math.floor(num(body.rpm, 60)), 1),
    Math.max(Math.floor(num(body.maxKeys, 3)), 1),
    JSON.stringify(parseArray(body.allowedModels)),
    JSON.stringify(parseArray(body.features)),
    body.popular ? 1 : 0,
    Math.floor(num(body.sortOrder, 100)),
    str(body.status, 'active') === 'inactive' ? 'inactive' : 'active',
    nowIso(),
  )
  writeAudit(actor.id, 'admin.plan.create', name)
  return json({ success: true, plan: planPublic(get<PlanRow>('SELECT * FROM plans WHERE id = ?', id) as PlanRow) }, 201)
})

route('PATCH', '/api/admin/plans/:id', 'admin', async (req, params, ctx) => {
  const actor = ctx.user as UserRow
  const row = get<PlanRow>('SELECT * FROM plans WHERE id = ?', params[0])
  if (!row) return fail('Plan not found', 404)
  const body = await readBody(req)
  const slug = body.slug === undefined ? row.slug : str(body.slug).trim().toLowerCase()
  if (!/^[a-z0-9-]{2,40}$/.test(slug)) return fail('Slug must be 2-40 letters, numbers or dashes')
  const duplicate = get<{ id: string }>('SELECT id FROM plans WHERE slug = ? AND id != ?', slug, row.id)
  if (duplicate) return fail('Another plan uses this slug', 409)
  run(
    `UPDATE plans SET name = ?, slug = ?, price_cents = ?, monthly_tokens = ?, rpm = ?, max_keys = ?,
            allowed_models = ?, features = ?, popular = ?, sort_order = ?, status = ? WHERE id = ?`,
    str(body.name, row.name).trim() || row.name,
    slug,
    body.priceCents === undefined ? row.price_cents : Math.max(Math.floor(num(body.priceCents)), 0),
    body.monthlyTokens === undefined ? row.monthly_tokens : Math.max(Math.floor(num(body.monthlyTokens)), 0),
    body.rpm === undefined ? row.rpm : Math.max(Math.floor(num(body.rpm)), 1),
    body.maxKeys === undefined ? row.max_keys : Math.max(Math.floor(num(body.maxKeys)), 1),
    body.allowedModels === undefined ? row.allowed_models : JSON.stringify(parseArray(body.allowedModels)),
    body.features === undefined ? row.features : JSON.stringify(parseArray(body.features)),
    body.popular === undefined ? row.popular : body.popular ? 1 : 0,
    body.sortOrder === undefined ? row.sort_order : Math.floor(num(body.sortOrder)),
    body.status === undefined ? row.status : str(body.status) === 'inactive' ? 'inactive' : 'active',
    row.id,
  )
  writeAudit(actor.id, 'admin.plan.update', row.name)
  return json({ success: true, plan: planPublic(get<PlanRow>('SELECT * FROM plans WHERE id = ?', row.id) as PlanRow) })
})

route('DELETE', '/api/admin/plans/:id', 'admin', (_req, params, ctx) => {
  const actor = ctx.user as UserRow
  const row = get<PlanRow>('SELECT * FROM plans WHERE id = ?', params[0])
  if (!row) return fail('Plan not found', 404)
  const inUse = get<{ count: number }>('SELECT COUNT(*) AS count FROM users WHERE plan_id = ?', row.id)?.count ?? 0
  if (inUse > 0) return fail(`This plan is assigned to ${inUse} user(s). Reassign them first.`, 400)
  run('DELETE FROM plans WHERE id = ?', row.id)
  writeAudit(actor.id, 'admin.plan.delete', row.name)
  return json({ success: true })
})

route('GET', '/api/admin/models', 'admin', () =>
  json({ models: all<ModelRow>('SELECT * FROM models ORDER BY name').map(modelPublic) }),
)

route('POST', '/api/admin/models', 'admin', async (req, _params, ctx) => {
  const actor = ctx.user as UserRow
  const body = await readBody(req)
  const name = str(body.name).trim()
  if (name.length < 2) return fail('Model name is required')
  if (get<ModelRow>('SELECT * FROM models WHERE name = ?', name)) return fail('This model already exists', 409)
  const id = uid()
  run(
    `INSERT INTO models (id, name, provider, category, context, input_price, output_price, status, description, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    name,
    str(body.provider).trim(),
    str(body.category, 'text'),
    Math.max(Math.floor(num(body.context)), 0),
    Math.max(num(body.inputPrice), 0),
    Math.max(num(body.outputPrice), 0),
    str(body.status, 'active') === 'inactive' ? 'inactive' : 'active',
    str(body.description),
    nowIso(),
  )
  writeAudit(actor.id, 'admin.model.create', name)
  return json({ success: true, model: modelPublic(get<ModelRow>('SELECT * FROM models WHERE id = ?', id) as ModelRow) }, 201)
})

route('PATCH', '/api/admin/models/:id', 'admin', async (req, params, ctx) => {
  const actor = ctx.user as UserRow
  const row = get<ModelRow>('SELECT * FROM models WHERE id = ?', params[0])
  if (!row) return fail('Model not found', 404)
  const body = await readBody(req)
  const name = body.name === undefined ? row.name : str(body.name).trim()
  if (name.length < 2) return fail('Model name is required')
  const duplicate = get<{ id: string }>('SELECT id FROM models WHERE name = ? AND id != ?', name, row.id)
  if (duplicate) return fail('Another model uses this name', 409)
  run(
    `UPDATE models SET name = ?, provider = ?, category = ?, context = ?, input_price = ?, output_price = ?, status = ?, description = ?
     WHERE id = ?`,
    name,
    body.provider === undefined ? row.provider : str(body.provider),
    body.category === undefined ? row.category : str(body.category),
    body.context === undefined ? row.context : Math.max(Math.floor(num(body.context)), 0),
    body.inputPrice === undefined ? row.input_price : Math.max(num(body.inputPrice), 0),
    body.outputPrice === undefined ? row.output_price : Math.max(num(body.outputPrice), 0),
    body.status === undefined ? row.status : str(body.status) === 'inactive' ? 'inactive' : 'active',
    body.description === undefined ? row.description : str(body.description),
    row.id,
  )
  writeAudit(actor.id, 'admin.model.update', name)
  return json({ success: true, model: modelPublic(get<ModelRow>('SELECT * FROM models WHERE id = ?', row.id) as ModelRow) })
})

route('DELETE', '/api/admin/models/:id', 'admin', (_req, params, ctx) => {
  const actor = ctx.user as UserRow
  const row = get<ModelRow>('SELECT * FROM models WHERE id = ?', params[0])
  if (!row) return fail('Model not found', 404)
  run('DELETE FROM models WHERE id = ?', row.id)
  writeAudit(actor.id, 'admin.model.delete', row.name)
  return json({ success: true })
})

route('POST', '/api/admin/models/import-gateway', 'admin', async (_req, _params, ctx) => {
  const actor = ctx.user as UserRow
  const result = await gatewayModels()
  if (!result.ok) return fail(result.error || 'Gateway models could not be fetched', 502)
  const list = result.data?.data ?? result.data?.models ?? []
  let imported = 0
  for (const item of list) {
    const name = str(item.id ?? item.name).trim()
    if (!name) continue
    const provider = name.includes('/') ? name.split('/')[0] : str(item.owned_by ?? item.provider)
    if (get<ModelRow>('SELECT * FROM models WHERE name = ?', name)) continue
    run(
      `INSERT INTO models (id, name, provider, category, context, input_price, output_price, status, description, created_at)
       VALUES (?, ?, ?, 'text', 0, 0, 0, 'active', '', ?)`,
      uid(),
      name,
      provider,
      nowIso(),
    )
    imported += 1
  }
  writeAudit(actor.id, 'admin.model.import', String(imported))
  return json({ success: true, imported, found: list.length })
})

route('GET', '/api/admin/requests', 'admin', (req) => {
  const url = new URL(req.url)
  const status = str(url.searchParams.get('status'))
  const rows = status
    ? all<ContactRow>('SELECT * FROM contact_requests WHERE status = ? ORDER BY created_at DESC', status)
    : all<ContactRow>('SELECT * FROM contact_requests ORDER BY created_at DESC')
  return json({ requests: rows })
})

route('PATCH', '/api/admin/requests/:id', 'admin', async (req, params, ctx) => {
  const actor = ctx.user as UserRow
  const body = await readBody(req)
  const status = str(body.status)
  if (!['new', 'contacted', 'won', 'closed'].includes(status)) return fail('Invalid status')
  const requestRow = get<ContactRow>('SELECT * FROM contact_requests WHERE id = ?', params[0])
  if (!requestRow) return fail('Request not found', 404)
  const changes = run('UPDATE contact_requests SET status = ? WHERE id = ?', status, params[0]).changes
  if (!changes) return fail('Request not found', 404)
  let gatewayWarning = ''
  if (status === 'won') {
    const target = get<UserRow>('SELECT * FROM users WHERE email = ?', requestRow.email)
    const plan = get<PlanRow>(
      'SELECT * FROM plans WHERE lower(name) = lower(?) OR lower(slug) = lower(?)',
      requestRow.plan,
      requestRow.plan,
    )
    if (target && plan) {
      run('UPDATE users SET plan_id = ? WHERE id = ?', plan.id, target.id)
      if (target.gateway_user_id && gatewayConfigured()) {
        const assigned = await gatewayAssignPlan(target.gateway_user_id, plan.name)
        if (!assigned.ok) gatewayWarning = assigned.error || 'Gateway plan was not updated'
      }
    }
  }
  writeAudit(actor.id, 'admin.request.update', `${params[0]} -> ${status}`)
  return json({ success: true, gatewayWarning })
})

route('DELETE', '/api/admin/requests/:id', 'admin', (_req, params) => {
  const changes = run('DELETE FROM contact_requests WHERE id = ?', params[0]).changes
  if (!changes) return fail('Request not found', 404)
  return json({ success: true })
})

route('GET', '/api/admin/providers', 'admin', () => {
  const rows = all(
    `SELECT p.id, p.name, p.type, p.base_url, p.api_key_hint, p.models, p.status, p.created_at,
            u.email AS user_email, u.name AS user_name
     FROM providers p LEFT JOIN users u ON u.id = p.user_id ORDER BY p.created_at DESC`,
  )
  return json({
    providers: rows.map((row) => {
      const record = row as Record<string, unknown>
      return { ...record, models: safeJson<string[]>(String(record.models || '[]'), []) }
    }),
  })
})

route('GET', '/api/admin/usage', 'admin', (req) => {
  const url = new URL(req.url)
  const days = Math.min(Math.max(num(url.searchParams.get('days'), 30), 1), 365)
  const since = new Date(Date.now() - days * 86400000).toISOString()
  return json({
    days,
    summary: usageTotals(null, since),
    series: usageSeries(null, Math.min(days, 60)),
    topModels: topModels(null, days, 8),
    topUsers: all(
      `SELECT u.id, u.email, u.name, COALESCE(SUM(e.requests),0) AS requests, COALESCE(SUM(e.total_tokens),0) AS tokens
       FROM usage_events e JOIN users u ON u.id = e.user_id
       WHERE e.created_at >= ? GROUP BY u.id ORDER BY tokens DESC LIMIT 8`,
      since,
    ),
    recent: all('SELECT * FROM usage_events WHERE created_at >= ? ORDER BY created_at DESC LIMIT 50', since),
  })
})

route('GET', '/api/admin/settings', 'admin', () => {
  const settings = allSettings()
  return json({
    settings: {
      siteName: settings.siteName ?? '',
      siteTagline: settings.siteTagline ?? '',
      supportEmail: settings.supportEmail ?? '',
      gatewayBaseUrl: settings.gatewayBaseUrl ?? '',
      gatewayWebsiteId: settings.gatewayWebsiteId ?? '',
      gatewayProjectKeySet: Boolean(settings.gatewayProjectKey),
      gatewaySecretSet: Boolean(settings.gatewaySecret),
      allowedOrigins: safeJson<string[]>(JSON.stringify(settings.allowedOrigins ?? []), []),
      registrationEnabled: Boolean(settings.registrationEnabled),
      defaultPlanSlug: settings.defaultPlanSlug ?? 'free',
      contactDealOnly: Boolean(settings.contactDealOnly),
      currency: settings.currency ?? 'USD',
    },
    webhookSecret: String(settings.webhookSecret ?? ''),
    gatewayConfigured: gatewayConfigured(),
    dbPath,
  })
})

route('PUT', '/api/admin/settings', 'admin', async (req, _params, ctx) => {
  const actor = ctx.user as UserRow
  const body = await readBody(req)
  const simple: Array<[string, (value: unknown) => unknown]> = [
    ['siteName', (value) => str(value).trim()],
    ['siteTagline', (value) => str(value).trim()],
    ['supportEmail', (value) => str(value).trim()],
    ['gatewayBaseUrl', (value) => str(value).trim().replace(/\/+$/, '')],
    ['gatewayWebsiteId', (value) => str(value).trim()],
    ['defaultPlanSlug', (value) => str(value).trim()],
    ['currency', (value) => str(value).trim() || 'USD'],
    ['registrationEnabled', (value) => Boolean(value)],
    ['contactDealOnly', (value) => Boolean(value)],
    ['allowedOrigins', (value) => parseArray(value)],
  ]
  for (const [key, normalize] of simple) {
    if (body[key] !== undefined) setSetting(key, normalize(body[key]))
  }
  const projectKey = str(body.gatewayProjectKey).trim()
  if (projectKey) setSetting('gatewayProjectKey', projectKey)
  if (body.clearGatewayProjectKey) setSetting('gatewayProjectKey', '')
  const gatewaySecret = str(body.gatewaySecret).trim()
  if (gatewaySecret) setSetting('gatewaySecret', gatewaySecret)
  if (body.clearGatewaySecret) setSetting('gatewaySecret', '')
  writeAudit(actor.id, 'admin.settings.update', Object.keys(body).join(','))
  return json({ success: true })
})

route('POST', '/api/admin/settings/rotate-webhook', 'admin', (_req, _params, ctx) => {
  const actor = ctx.user as UserRow
  const secret = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '')
  setSetting('webhookSecret', secret)
  writeAudit(actor.id, 'admin.webhook.rotate')
  return json({ success: true, webhookSecret: secret })
})

// ---------------------------------------------------------------------------
// Usage webhook for the main router project
// ---------------------------------------------------------------------------

route('POST', '/api/webhooks/usage', 'none', async (req) => {
  const expected = String(getSetting('webhookSecret', '') || '')
  const provided =
    req.headers.get('x-webhook-secret') ||
    (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  if (!expected) return fail('Webhook secret is not configured', 503)
  if (!provided || !sameSecret(provided, expected)) return fail('Invalid webhook secret', 401)
  const body = await readBody(req)
  let userId = str(body.userId).trim()
  let keyId: string | null = null
  const rawKey = str(body.apiKey || body.key).trim()
  if (rawKey) {
    const keyRow = get<ApiKeyRow>('SELECT * FROM api_keys WHERE key_hash = ?', sha256(rawKey))
    if (!keyRow) return fail('Unknown API key', 404)
    if (keyRow.status !== 'active') return fail('API key is revoked', 403)
    userId = keyRow.user_id
    keyId = keyRow.id
  }
  if (!userId || !get<{ id: string }>('SELECT id FROM users WHERE id = ?', userId)) {
    return fail('userId or apiKey is required', 400)
  }
  const requests = Math.max(Math.floor(num(body.requests, 1)), 0)
  const inputTokens = Math.max(Math.floor(num(body.inputTokens ?? body.promptTokens)), 0)
  const outputTokens = Math.max(Math.floor(num(body.outputTokens ?? body.completionTokens)), 0)
  const totalTokens = Math.max(Math.floor(num(body.totalTokens, inputTokens + outputTokens)), 0)
  const costCents = Math.max(Math.round(num(body.costCents)), 0)
  const createdAt = (() => {
    const parsed = new Date(str(body.at))
    return Number.isNaN(parsed.getTime()) ? nowIso() : parsed.toISOString()
  })()
  const id = uid()
  run(
    `INSERT INTO usage_events (id, user_id, api_key_id, model, provider, requests, input_tokens, output_tokens, total_tokens, cost_cents, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'webhook', ?)`,
    id,
    userId,
    keyId,
    str(body.model),
    str(body.provider),
    requests,
    inputTokens,
    outputTokens,
    totalTokens,
    costCents,
    createdAt,
  )
  if (keyId) {
    run(
      'UPDATE api_keys SET requests = requests + ?, tokens = tokens + ?, last_used_at = ? WHERE id = ?',
      requests,
      totalTokens,
      createdAt,
      keyId,
    )
  }
  return json({ success: true, id }, 201)
})

// ---------------------------------------------------------------------------
// New `/panel/*` Gateway Proxy Routes (from /dashboard/api-reference)
// ---------------------------------------------------------------------------

// Public / Landing
route('GET', '/api/panel/project-detail', 'none', async (req) => {
  const url = new URL(req.url)
  const period = (url.searchParams.get('period') || '30d') as 'today' | '7d' | '30d' | '90d' | 'all'
  const res = await panelProjectDetail(period)
  if (!res.ok) return fail(res.error || 'Could not load project details', res.status || 502)
  return json(res.data)
})

route('GET', '/api/panel/models', 'none', async () => {
  const res = await panelModels()
  if (!res.ok) {
    // Fall back to local SQLite models when gateway is unavailable
    return json({ source: 'local', data: all<ModelRow>('SELECT * FROM models WHERE status = ? ORDER BY name', 'active').map(modelPublic) })
  }
  return json(res.data)
})

route('GET', '/api/panel/plans', 'none', async () => {
  const res = await panelPlans()
  if (!res.ok) {
    return json({ source: 'local', plans: all<PlanRow>('SELECT * FROM plans WHERE status = ? ORDER BY sort_order', 'active').map(planPublic) })
  }
  return json(res.data)
})

// User Dashboard (scoped to current logged-in user's gateway_user_id)
function resolveGatewayUid(user: UserRow): string {
  return user.gateway_user_id || user.id
}

route('GET', '/api/panel/me/planusage', 'user', async (_req, _params, ctx) => {
  const user = ctx.user as UserRow
  const res = await panelPlanUsage(resolveGatewayUid(user))
  if (!res.ok) return fail(res.error || 'Could not load plan usage', res.status || 502)
  return json(res.data)
})

route('GET', '/api/panel/me/requests', 'user', async (req, _params, ctx) => {
  const user = ctx.user as UserRow
  const url = new URL(req.url)
  const res = await panelRequestDetails(resolveGatewayUid(user), {
    window: url.searchParams.get('window') || '30d',
    limit: Math.min(Math.max(num(url.searchParams.get('limit'), 50), 1), 200),
    offset: Math.max(num(url.searchParams.get('offset'), 0), 0),
  })
  if (!res.ok) return fail(res.error || 'Could not load request details', res.status || 502)
  return json(res.data)
})

route('GET', '/api/panel/me/keys', 'user', async (_req, _params, ctx) => {
  const user = ctx.user as UserRow
  const res = await panelListApiKeys(resolveGatewayUid(user))
  if (!res.ok) return fail(res.error || 'Could not list gateway keys', res.status || 502)
  return json({ keys: res.data })
})

route('POST', '/api/panel/me/keys', 'user', async (req, _params, ctx) => {
  const user = ctx.user as UserRow
  const body = await readBody(req)
  const res = await panelCreateApiKey({
    userId: resolveGatewayUid(user),
    name: str(body.name, 'Default Key').trim() || 'Default Key',
    expiresAt: body.expiresAt ? str(body.expiresAt) : null,
    isActive: body.isActive !== false,
  })
  if (!res.ok) return fail(res.error || 'Could not create gateway key', res.status || 502)
  return json(res.data, 201)
})

route('GET', '/api/panel/me/providers', 'user', async (_req, _params, ctx) => {
  const user = ctx.user as UserRow
  const res = await panelGetCustomProviders(resolveGatewayUid(user))
  if (!res.ok) return fail(res.error || 'Could not load custom providers', res.status || 502)
  return json(res.data)
})

route('POST', '/api/panel/me/providers', 'user', async (req, _params, ctx) => {
  const user = ctx.user as UserRow
  const body = await readBody(req)
  const res = await panelAddCustomProvider(resolveGatewayUid(user), body)
  if (!res.ok) return fail(res.error || 'Could not add custom provider', res.status || 502)
  return json(res.data, 201)
})

route('PUT', '/api/panel/me/providers/:connId', 'user', async (req, params, ctx) => {
  const user = ctx.user as UserRow
  const body = await readBody(req)
  const res = await panelUpdateCustomProvider(resolveGatewayUid(user), params[0], body)
  if (!res.ok) return fail(res.error || 'Could not update custom provider', res.status || 502)
  return json(res.data)
})

route('DELETE', '/api/panel/me/providers/:connId', 'user', async (_req, params, ctx) => {
  const user = ctx.user as UserRow
  const res = await panelDeleteCustomProvider(resolveGatewayUid(user), params[0])
  if (!res.ok) return fail(res.error || 'Could not delete custom provider', res.status || 502)
  return json(res.data)
})

route('POST', '/api/panel/me/redeem-coupon', 'user', async (req, _params, ctx) => {
  const user = ctx.user as UserRow
  const body = await readBody(req)
  const couponCode = str(body.couponCode).trim()
  if (!couponCode) return fail('Coupon code is required')
  const res = await panelRedeemCoupon(resolveGatewayUid(user), couponCode)
  if (!res.ok) return fail(res.error || 'Could not redeem coupon', res.status || 502)
  return json(res.data)
})

// Admin Panel
route('GET', '/api/panel/admin/users', 'admin', async () => {
  const res = await panelListUsers()
  if (!res.ok) return fail(res.error || 'Could not list gateway users', res.status || 502)
  return json(res.data)
})

route('GET', '/api/panel/admin/users/:uid', 'admin', async (_req, params) => {
  const res = await panelUserDetail(params[0])
  if (!res.ok) return fail(res.error || 'Could not load gateway user', res.status || 502)
  return json(res.data)
})

route('POST', '/api/panel/admin/users', 'admin', async (req) => {
  const body = await readBody(req)
  const name = str(body.name).trim()
  const email = str(body.email).trim().toLowerCase()
  if (!name || !EMAIL_PATTERN.test(email)) return fail('Valid name and email are required')
  const res = await panelCreateUser({ name, email })
  if (!res.ok) return fail(res.error || 'Could not create gateway user', res.status || 502)
  return json(res.data, 201)
})

route('POST', '/api/panel/admin/users/update', 'admin', async (req) => {
  const body = await readBody(req)
  const res = await panelUpdateUser(body)
  if (!res.ok) return fail(res.error || 'Could not update gateway user', res.status || 502)
  return json(res.data)
})

route('POST', '/api/panel/admin/users/ban', 'admin', async (req) => {
  const body = await readBody(req)
  const id = str(body.id).trim()
  if (!id) return fail('User id is required')
  const res = await panelBanUser(id, Boolean(body.isBanned))
  if (!res.ok) return fail(res.error || 'Could not update ban status', res.status || 502)
  return json(res.data)
})

route('DELETE', '/api/panel/admin/users/:uid', 'admin', async (_req, params) => {
  const res = await panelDeleteUser(params[0])
  if (!res.ok) return fail(res.error || 'Could not delete gateway user', res.status || 502)
  return json(res.data)
})

route('PATCH', '/api/panel/admin/users/assign-plan', 'admin', async (req) => {
  const body = await readBody(req)
  const id = str(body.id).trim()
  const planId = str(body.planId || (body.planSetup as Record<string, unknown> | undefined)?.planId).trim()
  if (!id || !planId) return fail('id and planId are required')
  const res = await panelAssignPlan(id, planId)
  if (!res.ok) return fail(res.error || 'Could not assign plan', res.status || 502)
  return json(res.data)
})

route('POST', '/api/panel/admin/plans', 'admin', async (req) => {
  const body = await readBody(req)
  const res = await panelCreatePlan(body)
  if (!res.ok) return fail(res.error || 'Could not create plan', res.status || 502)
  return json(res.data, 201)
})

route('PUT', '/api/panel/admin/plans/:planId', 'admin', async (req, params) => {
  const body = await readBody(req)
  const res = await panelEditPlan(params[0], body)
  if (!res.ok) return fail(res.error || 'Could not edit plan', res.status || 502)
  return json(res.data)
})

route('DELETE', '/api/panel/admin/plans/:planId', 'admin', async (_req, params) => {
  const res = await panelDeletePlan(params[0])
  if (!res.ok) return fail(res.error || 'Could not delete plan', res.status || 502)
  return json(res.data)
})

// ---------------------------------------------------------------------------
// Static frontend
// ---------------------------------------------------------------------------

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
}

function serveFile(pathname: string): Response | null {
  const relative = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '')
  const target = resolve(WEB_DIR, relative)
  if (target !== WEB_DIR && !target.startsWith(WEB_DIR + sep)) return null
  if (!existsSync(target) || !statSync(target).isFile()) return null
  const ext = extname(target).toLowerCase()
  return new Response(Bun.file(target), {
    headers: {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=3600',
    },
  })
}

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin')
  if (!origin) return {}
  const self = new URL(req.url)
  const allowed = new Set<string>([`${self.protocol}//${self.host}`])
  for (const entry of parseArray(getSetting('allowedOrigins', []))) {
    allowed.add(entry.replace(/\/+$/, ''))
  }
  if (!allowed.has(origin.replace(/\/+$/, ''))) return {}
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Webhook-Secret',
    Vary: 'Origin',
  }
}

function harden(response: Response): Response {
  const headers = new Headers(response.headers)
  headers.set('X-Content-Type-Options', 'nosniff')
  headers.set('X-Frame-Options', 'DENY')
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  if (!headers.has('Content-Security-Policy')) {
    headers.set(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    )
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

async function handle(req: Request): Promise<Response> {
  const url = new URL(req.url)
  const pathname = url.pathname

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(req) })
  }

  if (pathname.startsWith('/api/')) {
    const allowedMethods = new Set<string>()
    for (const entry of routes) {
      if (!entry.pattern.test(pathname)) continue
      allowedMethods.add(entry.method)
      if (entry.method !== req.method) continue
      const params = (pathname.match(entry.pattern) ?? []).slice(1).map((part) => decodeURIComponent(part))
      const session = entry.auth === 'none' ? null : resolveSession(req)
      const user = session?.user ?? null
      if (entry.auth !== 'none' && !user) {
        return json({ error: 'Authentication required' }, 401)
      }
      if (entry.auth === 'admin' && user?.role !== 'admin') {
        return json({ error: 'Admin access required' }, 403)
      }
      return entry.handler(req, params, { user, session })
    }
    if (allowedMethods.size > 0) {
      return json({ error: `Method ${req.method} not allowed` }, 405, {
        Allow: [...allowedMethods].join(', '),
      })
    }
    return json({ error: 'Not found' }, 404)
  }

  const file = serveFile(pathname)
  if (file) return file
  if (req.method === 'GET' || req.method === 'HEAD') {
    const index = serveFile('/index.html')
    if (index) return index
  }
  return new Response('Not found', { status: 404 })
}

const server = Bun.serve({
  port: PORT,
  hostname: HOST,
  async fetch(req) {
    const cors = corsHeaders(req)
    try {
      const response = await handle(req)
      for (const [key, value] of Object.entries(cors)) {
        if (!response.headers.has(key)) response.headers.set(key, value)
      }
      return harden(response)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unexpected error'
      console.error('[reseller-web2]', message)
      const response = json({ error: 'Internal server error' }, 500)
      for (const [key, value] of Object.entries(cors)) response.headers.set(key, value)
      return harden(response)
    }
  },
  error(error) {
    console.error('[reseller-web2]', error)
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  },
})

console.log(`reseller-web2 v${VERSION} listening on http://${HOST}:${server.port}`)
console.log(`SQLite database: ${dbPath}`)
console.log(`Dashboard: http://localhost:${server.port}/  Admin: /admin  Docs: /docs`)
