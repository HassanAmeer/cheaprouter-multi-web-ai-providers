import { Database } from 'bun:sqlite'
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import path from 'node:path'
import { applyTokenSaverToChatRequest, compressRtkText, loadRtkFilters, testCaveman } from './tokensaver'
import { anthropicToOpenAIRequest, createAnthropicStreamTranslator, openAIToAnthropicResponse } from './translate'

const DEFAULT_PORT = 20131
const PORT = Number(process.env.SQLITE_PORT || DEFAULT_PORT)
const DB_DIR = path.resolve(process.cwd(), 'data')
const DB_PATH = path.join(DB_DIR, 'finalrouter.db')
const WEB_DIST = path.resolve(import.meta.dir, '..', 'web', 'dist')
const APP_VERSION = (() => {
  try {
    return readFileSync(path.join(import.meta.dir, '..', 'VERSION'), 'utf8').trim() || '1.0'
  } catch {
    return '1.0'
  }
})()

mkdirSync(DB_DIR, { recursive: true })

// The dashboard bundle is served by this backend too, so a deployment runs one
// process: the Bun + SQLite server. `web/scripts/precompress.ts` writes `.br`
// and `.gz` siblings at build time; we pick the best variant the client accepts.
const STATIC_MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
}

function staticFileResponse(req: Request, filePath: string): Response {
  const ext = path.extname(filePath).toLowerCase()
  const headers = new Headers({ 'content-type': STATIC_MIME[ext] || 'application/octet-stream' })
  const isEntry = filePath.endsWith(`${path.sep}index.html`)
  headers.set('cache-control', isEntry ? 'no-cache' : 'public, max-age=31536000, immutable')

  const acceptEncoding = req.headers.get('accept-encoding') || ''
  let servedPath = filePath
  if (acceptEncoding.includes('br') && existsSync(`${filePath}.br`)) {
    servedPath = `${filePath}.br`
    headers.set('content-encoding', 'br')
  } else if (acceptEncoding.includes('gzip') && existsSync(`${filePath}.gz`)) {
    servedPath = `${filePath}.gz`
    headers.set('content-encoding', 'gzip')
  }
  if (servedPath !== filePath) headers.set('vary', 'accept-encoding')

  return new Response(Bun.file(servedPath), { headers })
}

function serveWebAsset(req: Request, pathname: string): Response | null {
  if (req.method !== 'GET' && req.method !== 'HEAD') return null
  // API prefixes are owned by the routes above: an unmatched one is a JSON
  // 404, never the SPA entry document.
  if (/^\/(api|v1|usage|admin|health)(\/|$)/.test(pathname)) return null
  let decoded: string
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return null
  }

  const filePath = path.resolve(WEB_DIST, decoded.replace(/^\/+/, '') || 'index.html')
  if (filePath !== WEB_DIST && !filePath.startsWith(`${WEB_DIST}${path.sep}`)) return null
  if (existsSync(filePath) && statSync(filePath).isFile()) return staticFileResponse(req, filePath)

  // Extensionless paths belong to the client-side router: answer with the
  // entry document. A missing asset with an extension stays a 404.
  if (!path.extname(decoded)) {
    const indexPath = path.join(WEB_DIST, 'index.html')
    if (existsSync(indexPath)) return staticFileResponse(req, indexPath)
  }
  return null
}

const db = new Database(DB_PATH, { create: true })

// Enable SQLite WAL mode and high-concurrency pragmas
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA busy_timeout = 5000;
  PRAGMA foreign_keys = ON;
`)

const journalRow = db.query('PRAGMA journal_mode;').get() as { journal_mode?: string } | null
const journalMode = journalRow?.journal_mode || 'unknown'

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    name TEXT NOT NULL,
    planTier TEXT NOT NULL DEFAULT 'free',
    planActivatedAt TEXT,
    planExpiresAt TEXT,
    tokenBudget INTEGER NOT NULL DEFAULT 0,
    tokensUsed INTEGER NOT NULL DEFAULT 0,
    rpmLimit INTEGER NOT NULL DEFAULT 60,
    isBanned INTEGER NOT NULL DEFAULT 0,
    subdomain TEXT DEFAULT '',
    customProviderKeysCount INTEGER NOT NULL DEFAULT 0,
    allowedModels TEXT,
    modelLimits TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS api_keys (
    id TEXT PRIMARY KEY,
    key TEXT NOT NULL,
    keyDisplay TEXT NOT NULL,
    name TEXT NOT NULL,
    userId TEXT,
    machineId TEXT,
    isActive INTEGER NOT NULL DEFAULT 1,
    rateLimitRpm INTEGER NOT NULL DEFAULT 60,
    rateLimitTpm INTEGER NOT NULL DEFAULT 100000,
    rateLimitConcurrency INTEGER NOT NULL DEFAULT 8,
    tokenQuota INTEGER NOT NULL DEFAULT 0,
    contextLimit INTEGER NOT NULL DEFAULT 0,
    usedTokens INTEGER NOT NULL DEFAULT 0,
    usedCount INTEGER NOT NULL DEFAULT 0,
    expiresAt TEXT,
    createdAt TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_api_keys_user_id ON api_keys(userId);

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS resources (
    collection TEXT NOT NULL,
    id TEXT NOT NULL,
    data TEXT NOT NULL,
    sortOrder INTEGER NOT NULL DEFAULT 0,
    updatedAt TEXT NOT NULL,
    PRIMARY KEY (collection, id)
  );

  CREATE TABLE IF NOT EXISTS usage_logs (
    id TEXT PRIMARY KEY,
    userId TEXT,
    apiKeyId TEXT,
    provider TEXT NOT NULL,
    model TEXT NOT NULL,
    promptTokens INTEGER NOT NULL DEFAULT 0,
    completionTokens INTEGER NOT NULL DEFAULT 0,
    cachedTokens INTEGER NOT NULL DEFAULT 0,
    savedTokens INTEGER NOT NULL DEFAULT 0,
    costMicros INTEGER NOT NULL DEFAULT 0,
    latencyMs INTEGER NOT NULL DEFAULT 0,
    status INTEGER NOT NULL DEFAULT 200,
    createdAt TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_usage_logs_created ON usage_logs(createdAt);

  CREATE TABLE IF NOT EXISTS cache_entries (
    id TEXT PRIMARY KEY,
    provider TEXT,
    model TEXT,
    promptHash TEXT,
    hits INTEGER NOT NULL DEFAULT 0,
    savedTokens INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS trace_logs (
    id TEXT PRIMARY KEY,
    time TEXT NOT NULL,
    method TEXT NOT NULL,
    path TEXT NOT NULL,
    status INTEGER NOT NULL,
    ok INTEGER NOT NULL DEFAULT 1,
    latencyMs INTEGER NOT NULL DEFAULT 0,
    userId TEXT,
    userName TEXT,
    plan TEXT,
    keyId TEXT,
    provider TEXT,
    model TEXT,
    requestHeaders TEXT,
    requestBody TEXT,
    responseHeaders TEXT,
    responseBody TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_trace_logs_time ON trace_logs(time);
`)

let cachedProviderCatalog: unknown = null

let consoleLogLevel: 'debug' | 'info' | 'warn' | 'error' = 'info'
const consoleLogBuffer: Array<{ time: string; level: string; line: string }> = []
const traceLogsBuffer: Array<{
  id: string
  time: string
  method: string
  path: string
  status: number
  ok: boolean
  latencyMs: number
  userId?: string
  userName?: string
  plan?: string
  keyId?: string
  provider?: string
  model?: string
  requestHeaders: Record<string, string>
  requestBody: unknown
  responseHeaders: Record<string, string>
  responseBody: unknown
}> = []
const consoleSseControllers = new Set<ReadableStreamDefaultController<Uint8Array>>()
const sseEncoder = new TextEncoder()

function broadcastConsoleEvent(payload: unknown) {
  const chunk = sseEncoder.encode(`data: ${JSON.stringify(payload)}\n\n`)
  for (const ctrl of consoleSseControllers) {
    try {
      ctrl.enqueue(chunk)
    } catch {
      consoleSseControllers.delete(ctrl)
    }
  }
}

function formatConsoleLine(trace: (typeof traceLogsBuffer)[number]) {
  const level = trace.status >= 500 ? 'error' : trace.status >= 400 ? 'warn' : 'info'
  return {
    time: trace.time,
    level,
    line: `${trace.method} ${trace.path} -> HTTP ${trace.status} (${trace.latencyMs}ms) | user=${trace.userId || 'guest'} plan=${trace.plan || 'None'} model=${trace.model || '-'}`,
  }
}

function hydrateTraceLogs() {
  try {
    const saved = db.query('SELECT * FROM trace_logs ORDER BY time DESC LIMIT 200').all() as Array<Record<string, unknown>>
    const parseJson = (v: unknown, fallback: unknown) => {
      if (typeof v !== 'string') return fallback
      try {
        return JSON.parse(v)
      } catch {
        return fallback
      }
    }
    if (saved.length > 0) {
      for (const r of saved) {
        traceLogsBuffer.push({
          id: String(r.id || ''),
          time: String(r.time || ''),
          method: String(r.method || 'POST'),
          path: String(r.path || '/v1/chat/completions'),
          status: Number(r.status || 200),
          ok: Boolean(r.ok),
          latencyMs: Number(r.latencyMs || 0),
          userId: r.userId ? String(r.userId) : undefined,
          userName: r.userName ? String(r.userName) : undefined,
          plan: r.plan ? String(r.plan) : undefined,
          keyId: r.keyId ? String(r.keyId) : undefined,
          provider: r.provider ? String(r.provider) : undefined,
          model: r.model ? String(r.model) : undefined,
          requestHeaders: parseJson(r.requestHeaders, {}) as Record<string, string>,
          requestBody: parseJson(r.requestBody, {}),
          responseHeaders: parseJson(r.responseHeaders, {}) as Record<string, string>,
          responseBody: parseJson(r.responseBody, {}),
        })
      }
    } else {
      const hist = db.query('SELECT * FROM usage_logs ORDER BY createdAt DESC LIMIT 200').all() as Array<Record<string, unknown>>
      for (const r of hist) {
        const status = Number(r.status || 200)
        traceLogsBuffer.push({
          id: String(r.id || ''),
          time: String(r.createdAt || ''),
          method: 'POST',
          path: '/v1/chat/completions',
          status,
          ok: status < 400,
          latencyMs: Number(r.latencyMs || 0),
          userId: r.userId ? String(r.userId) : undefined,
          keyId: r.apiKeyId ? String(r.apiKeyId) : undefined,
          provider: r.provider ? String(r.provider) : undefined,
          model: r.model ? String(r.model) : undefined,
          requestHeaders: {},
          requestBody: { note: 'Loaded from usage_logs history' },
          responseHeaders: {},
          responseBody: {
            prompt_tokens: Number(r.promptTokens || 0),
            completion_tokens: Number(r.completionTokens || 0),
            cached_tokens: Number(r.cachedTokens || 0),
            saved_tokens: Number(r.savedTokens || 0),
          },
        })
      }
    }
    for (let i = traceLogsBuffer.length - 1; i >= 0; i--) {
      consoleLogBuffer.push(formatConsoleLine(traceLogsBuffer[i]))
    }
  } catch {
    // non-fatal hydration error
  }
}

hydrateTraceLogs()

function pushTraceLog(trace: (typeof traceLogsBuffer)[number]) {
  traceLogsBuffer.unshift(trace)
  if (traceLogsBuffer.length > 200) traceLogsBuffer.length = 200

  try {
    db.prepare(
      `INSERT OR REPLACE INTO trace_logs (
        id, time, method, path, status, ok, latencyMs, userId, userName, plan, keyId, provider, model,
        requestHeaders, requestBody, responseHeaders, responseBody
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      trace.id,
      trace.time,
      trace.method,
      trace.path,
      trace.status,
      trace.ok ? 1 : 0,
      trace.latencyMs,
      trace.userId || null,
      trace.userName || null,
      trace.plan || null,
      trace.keyId || null,
      trace.provider || null,
      trace.model || null,
      JSON.stringify(trace.requestHeaders || {}),
      JSON.stringify(trace.requestBody ?? null),
      JSON.stringify(trace.responseHeaders || {}),
      JSON.stringify(trace.responseBody ?? null),
    )
    db.exec('DELETE FROM trace_logs WHERE id NOT IN (SELECT id FROM trace_logs ORDER BY time DESC LIMIT 200)')
  } catch {
    // non-fatal trace persistence error
  }

  const entry = formatConsoleLine(trace)
  consoleLogBuffer.push(entry)
  if (consoleLogBuffer.length > 200) consoleLogBuffer.shift()
  broadcastConsoleEvent({ type: 'line', entry })
}

function maskHeaders(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {}
  headers.forEach((v, k) => {
    if (k.toLowerCase() === 'authorization' && v.length > 16) {
      out[k] = `${v.slice(0, 12)}****${v.slice(-4)}`
    } else {
      out[k] = v
    }
  })
  return out
}

function toAsciiHeaderJson(data: unknown): string {
  return JSON.stringify(data).replace(/[\u007f-\uffff]/g, (ch) => {
    return `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`
  })
}

function json(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Plan-Id, X-External-Secret, X-Gateway-Debug',
      'Access-Control-Expose-Headers': '*',
      ...(extraHeaders || {}),
    },
  })
}

async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = await req.json()
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function listUsersWithStats() {
  const rows = db.query('SELECT * FROM users ORDER BY createdAt DESC').all() as Array<Record<string, unknown>>
  const keyCounts = db
    .query(`
      SELECT
        userId,
        COUNT(*) as total,
        SUM(CASE WHEN isActive = 1 THEN 1 ELSE 0 END) as active,
        SUM(CASE WHEN isActive != 1 THEN 1 ELSE 0 END) as inactive
      FROM api_keys
      WHERE userId IS NOT NULL AND userId != ''
      GROUP BY userId
    `)
    .all() as Array<{ userId: string; total: number; active: number; inactive: number }>

  const countMap = new Map(keyCounts.map((r) => [r.userId, r]))

  const customProviderRows = db
    .query("SELECT collection, data FROM resources WHERE collection LIKE 'user-custom-providers:%'")
    .all() as Array<{ collection: string; data: string }>
  const customProvCountMap = new Map<string, { active: number; inactive: number }>()
  for (const row of customProviderRows) {
    const uid = row.collection.slice('user-custom-providers:'.length)
    if (!uid) continue
    const entry = customProvCountMap.get(uid) ?? { active: 0, inactive: 0 }
    try {
      const parsed = JSON.parse(row.data) as { isActive?: number | boolean }
      if (parsed.isActive === 0 || parsed.isActive === false) {
        entry.inactive += 1
      } else {
        entry.active += 1
      }
    } catch {
      entry.active += 1
    }
    customProvCountMap.set(uid, entry)
  }

  const users = rows.map((u) => {
    const counts = countMap.get(String(u.id))
    const cpCounts = customProvCountMap.get(String(u.id))
    return {
      ...u,
      isBanned: Boolean(u.isBanned),
      allowedModels: typeof u.allowedModels === 'string' && u.allowedModels ? JSON.parse(u.allowedModels) : undefined,
      modelLimits: typeof u.modelLimits === 'string' && u.modelLimits ? JSON.parse(u.modelLimits) : undefined,
      keysCount: counts?.total ?? 0,
      activeKeysCount: counts?.active ?? 0,
      inactiveKeysCount: counts?.inactive ?? 0,
      activeCustomProvidersCount: cpCounts?.active ?? 0,
      inactiveCustomProvidersCount: cpCounts?.inactive ?? 0,
    }
  })

  const endUsers = users.filter((u) => typeof u.email === 'string' && u.email.includes('@'))
  const stats = {
    totalUsers: endUsers.length,
    activeUsers: endUsers.filter((u) => !u.isBanned).length,
    bannedUsers: endUsers.filter((u) => u.isBanned).length,
    totalBudget: endUsers.reduce((sum, u) => sum + Number(u.tokenBudget || 0), 0),
    totalTokensUsed: endUsers.reduce((sum, u) => sum + Number(u.tokensUsed || 0), 0),
  }

  return { users, stats }
}

function generateCrKey(): string {
  const rand = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
  return `cr-${rand}`
}

function maskKey(raw: string): string {
  const suffix = raw.length > 4 ? raw.slice(-4) : raw
  return `cr-••••••••••••${suffix}`
}

function getAllSettings(): Record<string, unknown> {
  const rows = db.query('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>
  const out: Record<string, unknown> = {}
  for (const r of rows) {
    try {
      out[r.key] = JSON.parse(r.value)
    } catch {
      out[r.key] = r.value
    }
  }
  return out
}

async function ensureSeeded(collection: string, _upstreamPath?: string, _extractKey?: string): Promise<Array<Record<string, unknown>>> {
  const existing = db
    .query('SELECT data FROM resources WHERE collection = ? ORDER BY sortOrder ASC, updatedAt DESC')
    .all(collection) as Array<{ data: string }>
  return existing.map((r) => JSON.parse(r.data) as Record<string, unknown>)
}

async function handleCollection(
  req: Request,
  url: URL,
  opts: {
    collection: string
    basePath: string
    wrapKey?: string
    itemKey?: string
  },
): Promise<Response | null> {
  const pathname = url.pathname
  const method = req.method.toUpperCase()
  const { collection, basePath, wrapKey, itemKey } = opts

  if (pathname === basePath) {
    if (method === 'GET') {
      const items = await ensureSeeded(collection, basePath, wrapKey)
      return json(wrapKey ? { [wrapKey]: items } : items)
    }
    if (method === 'POST') {
      await ensureSeeded(collection, basePath, wrapKey)
      const body = await readBody(req)
      const now = new Date().toISOString()
      const id = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : `${collection}-${Date.now()}`
      const item = { ...body, id, createdAt: body.createdAt || now, updatedAt: now }
      db.prepare('INSERT OR REPLACE INTO resources (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)').run(
        collection,
        id,
        JSON.stringify(item),
        0,
        now,
      )
      return json(itemKey ? { success: true, [itemKey]: item } : { success: true, ...item })
    }
  }

  if (pathname.startsWith(`${basePath}/`)) {
    const rest = pathname.slice(basePath.length + 1)
    if (rest.includes('/')) return null // Let specialized sub-actions fall through
    const id = decodeURIComponent(rest)
    await ensureSeeded(collection, basePath, wrapKey)

    if (method === 'PUT' || method === 'PATCH') {
      const row = db.query('SELECT data, sortOrder FROM resources WHERE collection = ? AND id = ?').get(collection, id) as {
        data: string
        sortOrder: number
      } | null
      if (!row) return json({ error: `${collection} item not found` }, 404)
      const existing = JSON.parse(row.data) as Record<string, unknown>
      const body = await readBody(req)
      const now = new Date().toISOString()
      const updated = { ...existing, ...body, id, updatedAt: now }
      db.prepare('UPDATE resources SET data = ?, updatedAt = ? WHERE collection = ? AND id = ?').run(
        JSON.stringify(updated),
        now,
        collection,
        id,
      )
      return json(itemKey ? { success: true, [itemKey]: updated } : { success: true, ...updated })
    }

    if (method === 'DELETE') {
      const res = db.prepare('DELETE FROM resources WHERE collection = ? AND id = ?').run(collection, id)
      if (res.changes === 0) return json({ error: `${collection} item not found` }, 404)
      return json({ success: true, id })
    }
  }

  return null
}

Bun.serve({
  port: PORT,
  async fetch(req) {
    if (req.method === 'OPTIONS') {
      return json({ ok: true })
    }

    const url = new URL(req.url)
    const pathname = url.pathname
    const method = req.method.toUpperCase()

    // Health check showing SQLite + WAL status
    if (pathname === '/health') {
      return json({ status: 'ok', backend: 'bun-sqlite', dbPath: DB_PATH, journalMode })
    }

    // OpenAI-compatible /v1/models and /v1/chat/completions for Playground & client verification
    if (pathname === '/v1/models' && method === 'GET') {
      const auth = req.headers.get('authorization') || ''
      const rawKey = auth.startsWith('Bearer ') ? auth.slice(7).trim() : auth.trim()
      const keyRow = rawKey
        ? (db.query('SELECT * FROM api_keys WHERE key = ?').get(rawKey) as Record<string, unknown> | null)
        : null
      const headerUserId =
        req.headers.get('x-gateway-debug') === '1' ? String(req.headers.get('x-user-id') || '').trim() : ''
      const resolvedUserId = keyRow?.userId ? String(keyRow.userId) : headerUserId
      const userRow = resolvedUserId
        ? (db.query('SELECT * FROM users WHERE id = ?').get(resolvedUserId) as Record<string, unknown> | null)
        : null
      const plans = await ensureSeeded('plans')
      const matchedPlan =
        (keyRow?.planId ? plans.find((p) => String(p.id) === String(keyRow.planId)) : null) ||
        (userRow?.planTier
          ? plans.find((p) => String(p.name || '').toLowerCase() === String(userRow.planTier).toLowerCase())
          : null)

      const curation = await ensureSeeded('curation-models')
      const allowedSet = new Set<string>()
      if (matchedPlan) {
        for (const m of (matchedPlan.allowedModels as string[]) || []) {
          if (m) allowedSet.add(String(m).toLowerCase())
        }
        for (const r of (matchedPlan.modelRules as Array<{ model?: string }>) || []) {
          if (r?.model) allowedSet.add(String(r.model).toLowerCase())
        }
      }

      const data = curation
        .filter((m) => m.isActive !== false)
        .filter((m) => {
          if (allowedSet.size === 0) return true
          const full = `${m.providerId}/${m.originalModelId}`.toLowerCase()
          const alias = String(m.customAlias || '').trim().toLowerCase()
          return allowedSet.has(full) || (alias !== '' && allowedSet.has(alias))
        })
        .map((m) => {
          const mid = String(m.originalModelId || '').trim()
          const customName = String(m.customName || '').trim() || String(m.displayName || '').trim() || mid
          const customAlias = String(m.customAlias || '').trim() || mid
          const customCtx = Number(m.customContextWindow) > 0 ? Number(m.customContextWindow) : Number(m.contextWindow || 0)
          return {
            id: customAlias,
            object: 'model',
            providerId: m.providerId,
            customName,
            customAlias,
            contextWindow: customCtx,
          }
        })

      return json(
        { object: 'list', data },
        200,
        {
          'X-Plan': String(matchedPlan?.name || 'All'),
          'X-User-Id': String(userRow?.id || 'guest'),
        },
      )
    }

    const V1_PROXY_SUBPATHS: Record<string, string> = {
      '/v1/chat/completions': '/chat/completions',
      '/v1/messages': '/messages',
      '/v1/responses': '/responses',
      '/v1/embeddings': '/embeddings',
      '/v1/images/generations': '/images/generations',
      '/v1/audio/speech': '/audio/speech',
      '/v1/audio/transcriptions': '/audio/transcriptions',
      '/v1/videos/generations': '/videos/generations',
      '/v1/systemone': '/systemone',
      '/v1/search': '/search',
      '/v1/web/fetch': '/web/fetch',
    }

    if (method === 'POST' && V1_PROXY_SUBPATHS[pathname]) {
      const upstreamSubpath = V1_PROXY_SUBPATHS[pathname]
      const started = Date.now()
      const auth = req.headers.get('authorization') || ''
      const rawKey = auth.startsWith('Bearer ') ? auth.slice(7).trim() : auth.trim()
      const reqContentType = (req.headers.get('content-type') || '').toLowerCase()
      const isMultipart = reqContentType.includes('multipart/form-data')

      let body: Record<string, unknown> = {}
      let formData: FormData | null = null
      if (isMultipart) {
        formData = await req.formData().catch(() => null)
        if (!formData) {
          return json({ error: { message: 'Invalid multipart/form-data body', type: 'invalid_request_error' } }, 400)
        }
        for (const [k, v] of formData.entries()) {
          if (typeof v === 'string') body[k] = v
        }
      } else {
        body = await readBody(req)
      }
      const requestedModel = String(body.model || '').trim()
      if (!requestedModel) {
        return json({ error: { message: 'model is required', type: 'invalid_request_error' } }, 400)
      }

      const keyRow = rawKey
        ? (db.query('SELECT * FROM api_keys WHERE key = ?').get(rawKey) as Record<string, unknown> | null)
        : null
      if (rawKey && !keyRow) {
        return json(
          { error: { message: 'Invalid API key', type: 'authentication_error' } },
          401,
          { 'X-Status': 'invalid_api_key' },
        )
      }
      if (rawKey && keyRow && keyRow.isActive === 0) {
        return json(
          { error: { message: 'API key is disabled', type: 'authentication_error' } },
          401,
          { 'X-Status': 'key_disabled', 'X-Key-Id': String(keyRow.id || '') },
        )
      }

      const isDebugRequest = req.headers.get('x-gateway-debug') === '1'
      const requireLogin = Boolean(getAllSettings().requireLogin)
      if (!keyRow && !isDebugRequest && requireLogin) {
        return json(
          {
            error: {
              message: 'API key required. Pass it as Authorization: Bearer <key>',
              type: 'authentication_error',
            },
          },
          401,
          { 'X-Status': 'api_key_required' },
        )
      }
      // x-user-id is only trusted for playground/debug requests; otherwise a
      // client could impersonate a user and inherit their plan limits.
      const headerUserId = isDebugRequest ? String(req.headers.get('x-user-id') || '').trim() : ''
      const resolvedUserId = keyRow?.userId ? String(keyRow.userId) : headerUserId
      const userRow = resolvedUserId
        ? (db.query('SELECT * FROM users WHERE id = ?').get(resolvedUserId) as Record<string, unknown> | null)
        : null
      if (userRow && userRow.isBanned) {
        return json(
          { error: { message: 'User account is banned', type: 'permission_error' } },
          403,
          { 'X-Status': 'user_banned', 'X-User-Id': String(userRow.id || '') },
        )
      }

      const plans = await ensureSeeded('plans')
      const matchedPlan =
        (keyRow?.planId ? plans.find((p) => String(p.id) === String(keyRow.planId)) : null) ||
        (userRow?.planTier
          ? plans.find((p) => String(p.name || '').toLowerCase() === String(userRow.planTier).toLowerCase())
          : null)

      const curation = await ensureSeeded('curation-models')
      const curationMatch = curation.find((m) => {
        const full = `${m.providerId}/${m.originalModelId}`.toLowerCase()
        const reqLow = requestedModel.toLowerCase()
        return (
          full === reqLow ||
          String(m.originalModelId || '').toLowerCase() === reqLow ||
          (m.customAlias && String(m.customAlias).toLowerCase() === reqLow)
        )
      })

      let resolvedProviderId = curationMatch
        ? String(curationMatch.providerId || '')
        : requestedModel.includes('/')
          ? requestedModel.split('/')[0]
          : ''
      let resolvedModelId = curationMatch
        ? String(curationMatch.originalModelId || '')
        : requestedModel.includes('/')
          ? requestedModel.slice(requestedModel.indexOf('/') + 1)
          : requestedModel

      if (!curationMatch && (!resolvedProviderId || resolvedProviderId.toLowerCase() === 'combo')) {
        const combos = await ensureSeeded('combos')
        const comboTargetName = resolvedProviderId.toLowerCase() === 'combo' ? resolvedModelId : requestedModel
        const matchedCombo = combos.find(
          (c) =>
            c.isActive !== false &&
            c.isActive !== 0 &&
            (String(c.name || '').toLowerCase() === comboTargetName.toLowerCase() ||
              String(c.id || '').toLowerCase() === comboTargetName.toLowerCase()),
        )
        const rawComboModels =
          typeof matchedCombo?.models === 'string'
            ? (() => {
                try {
                  return JSON.parse(matchedCombo.models)
                } catch {
                  return []
                }
              })()
            : matchedCombo?.models
        const comboModels = Array.isArray(rawComboModels) ? (rawComboModels as string[]) : []
        if (comboModels.length > 0 && comboModels[0].includes('/')) {
          const first = comboModels[0]
          resolvedProviderId = first.split('/')[0]
          resolvedModelId = first.slice(first.indexOf('/') + 1)
        }
      }

      if (matchedPlan) {
        const allowed = new Set<string>()
        for (const m of (matchedPlan.allowedModels as string[]) || []) {
          if (m) allowed.add(String(m).toLowerCase())
        }
        for (const r of (matchedPlan.modelRules as Array<{ model?: string }>) || []) {
          if (r?.model) allowed.add(String(r.model).toLowerCase())
        }
        if (allowed.size > 0) {
          const fullTarget = resolvedProviderId ? `${resolvedProviderId}/${resolvedModelId}`.toLowerCase() : requestedModel.toLowerCase()
          const aliasLower = String(curationMatch?.customAlias || '').trim().toLowerCase()
          const isAllowed =
            allowed.has(requestedModel.toLowerCase()) ||
            allowed.has(fullTarget) ||
            allowed.has(resolvedModelId.toLowerCase()) ||
            (aliasLower !== '' && allowed.has(aliasLower))
          if (!isAllowed) {
            return json(
              {
                error: {
                  message: `Model "${requestedModel}" is not allowed on plan "${matchedPlan.name}"`,
                  type: 'permission_error',
                },
              },
              403,
              {
                'X-Status': 'model_not_in_plan',
                'X-Plan': String(matchedPlan.name || ''),
                'X-User-Id': String(userRow?.id || 'guest'),
                'X-Key-Id': String(keyRow?.id || 'none'),
              },
            )
          }
        }
      }

      // Enforce per-plan / per-key RPM limit (0 = unlimited)
      const projectId = String(matchedPlan?.websiteId || userRow?.subdomain || userRow?.id || '').trim()
      const resolveCustomStatusError = async (statusCode: number): Promise<string | null> => {
        if (!projectId) return null
        const limits = await ensureSeeded('limits', '/api/limits', 'limits')
        const fullTarget = resolvedProviderId ? `${resolvedProviderId}/${resolvedModelId}`.toLowerCase() : requestedModel.toLowerCase()
        const aliasLower = String(curationMatch?.customAlias || '').trim().toLowerCase()
        const candidateKeys = new Set([fullTarget, requestedModel.toLowerCase(), resolvedModelId.toLowerCase(), aliasLower].filter(Boolean))
        const projectLimits = limits.filter((l) => String(l.userId || '').trim().toLowerCase() === projectId.toLowerCase())
        const matchedLim =
          projectLimits.find((l) => candidateKeys.has(String(l.targetId || '').trim().toLowerCase())) ||
          projectLimits[0]
        if (!matchedLim || (matchedLim.onExhaustion && String(matchedLim.onExhaustion) !== 'error')) return null
        const codeStr = String(statusCode)
        const map = matchedLim.customErrorMessages as Record<string, unknown> | undefined
        if (map && typeof map[codeStr] === 'string' && map[codeStr].trim()) {
          return map[codeStr].trim()
        }
        const configuredCode = String(matchedLim.customErrorStatus || '').trim()
        const configuredMsg = String(matchedLim.customErrorMessage || '').trim()
        if (configuredMsg && (configuredCode === codeStr || (!configuredCode && statusCode === 429))) {
          return configuredMsg
        }
        return null
      }

      const effectiveRpm = Number(matchedPlan?.rpmLimit ?? keyRow?.rateLimitRpm ?? 0)
      if (effectiveRpm > 0 && rawKey) {
        const nowMs = Date.now()
        const bucketKey = `${String(keyRow?.id || rawKey)}::${String(matchedPlan?.id || 'default')}`
        const g = globalThis as unknown as { __rpmBuckets?: Map<string, number[]> }
        if (!g.__rpmBuckets) g.__rpmBuckets = new Map()
        const recent = (g.__rpmBuckets.get(bucketKey) || []).filter((ts) => nowMs - ts < 60_000)
        if (recent.length >= effectiveRpm) {
          const custom429 = await resolveCustomStatusError(429)
          return json(
            {
              error: {
                message: custom429 || `Rate limit exceeded (${effectiveRpm} RPM) for plan "${matchedPlan?.name || 'default'}"`,
                type: 'rate_limit_error',
              },
            },
            429,
            {
              'X-Status': 'rate_limited',
              'X-Plan': String(matchedPlan?.name || 'None'),
              'X-Key-Id': String(keyRow?.id || 'manual'),
            },
          )
        }
        recent.push(nowMs)
        g.__rpmBuckets.set(bucketKey, recent)
      }

      // ── Entitlement enforcement ─────────────────────────────────────────
      // Expiry and token budgets were previously tracked but never enforced,
      // which let customers keep spending after their quota ran out.
      const nowMs = Date.now()
      const quotaHeaders: Record<string, string> = {
        'X-User-Id': String(userRow?.id || 'guest'),
        'X-Plan': String(matchedPlan?.name || 'None'),
        'X-Key-Id': String(keyRow?.id || 'manual'),
      }
      if (keyRow?.expiresAt) {
        const exp = new Date(String(keyRow.expiresAt)).getTime()
        if (Number.isFinite(exp) && exp > 0 && exp < nowMs) {
          return json(
            { error: { message: 'API key expired', type: 'authentication_error' } },
            401,
            { ...quotaHeaders, 'X-Status': 'key_expired' },
          )
        }
      }
      if (userRow?.planExpiresAt) {
        const exp = new Date(String(userRow.planExpiresAt)).getTime()
        if (Number.isFinite(exp) && exp > 0 && exp < nowMs) {
          return json(
            {
              error: {
                message: `Plan "${matchedPlan?.name || userRow.planTier || ''}" expired`,
                type: 'permission_error',
              },
            },
            403,
            { ...quotaHeaders, 'X-Status': 'plan_expired' },
          )
        }
      }
      const grantUid = userRow?.id ? String(userRow.id) : ''
      const grantRows = grantUid
        ? (db
            .query('SELECT data FROM resources WHERE collection = ?')
            .all(`user-grants:${grantUid}`) as Array<{ data: string }>)
        : []
      const targetFull = `${resolvedProviderId}/${resolvedModelId}`.toLowerCase()
      const activeGrants = grantRows
        .map((r) => {
          try {
            return JSON.parse(r.data) as Record<string, unknown>
          } catch {
            return null
          }
        })
        .filter((g): g is Record<string, unknown> => {
          if (!g) return false
          if (g.expiresAt && new Date(String(g.expiresAt)).getTime() < nowMs) return false
          const grantModel = String(g.model || '*').toLowerCase()
          return grantModel === '*' || grantModel === targetFull || grantModel === String(resolvedModelId).toLowerCase()
        })
      const bonusRemaining = activeGrants.reduce(
        (sum, g) => sum + Math.max(0, Number(g.bonusTokens || 0) - Number(g.usedTokens || 0)),
        0,
      )
      const userBudget = Number(userRow?.tokenBudget || 0)
      const userUsed = Number(userRow?.tokensUsed || 0)
      if (userBudget > 0 && userUsed >= userBudget + bonusRemaining) {
        return json(
          {
            error: {
              message: `Token budget exhausted (${userUsed}/${userBudget})`,
              type: 'quota_exceeded',
            },
          },
          403,
          { ...quotaHeaders, 'X-Status': 'quota_exhausted' },
        )
      }
      const keyQuota = Number(keyRow?.tokenQuota || 0)
      const keyUsed = Number(keyRow?.usedTokens || 0)
      if (keyQuota > 0 && keyUsed >= keyQuota) {
        return json(
          {
            error: {
              message: `API key token quota exhausted (${keyUsed}/${keyQuota})`,
              type: 'quota_exceeded',
            },
          },
          403,
          { ...quotaHeaders, 'X-Status': 'key_quota_exhausted' },
        )
      }

      const nodes = await ensureSeeded('provider-nodes')
      const conns = await ensureSeeded('connections')
      const node = nodes.find(
        (n) =>
          String(n.id || '').toLowerCase() === resolvedProviderId.toLowerCase() ||
          String(n.prefix || '').toLowerCase() === resolvedProviderId.toLowerCase() ||
          String(n.name || '').toLowerCase() === resolvedProviderId.toLowerCase(),
      )
      const providerConns = conns.filter(
        (c) =>
          c.isActive !== false &&
          (String(c.provider || '').toLowerCase() === resolvedProviderId.toLowerCase() ||
            String(c.name || '').toLowerCase().includes(resolvedProviderId.toLowerCase())),
      )
      const conn = providerConns[0]
      // Multiple accounts for the same provider are tried in order; the next
      // one is used when the upstream answers with a rotatable status (429,
      // 5xx, ...) or the network fails.
      const connCandidates: Array<Record<string, unknown> | null> =
        providerConns.length > 0 ? providerConns : [null]

      const isPlaygroundDebug = isDebugRequest
      const baseUrl = String(node?.baseUrl || conn?.baseUrl || '').trim()
      const upstreamKey = String(conn?.apiKey || node?.apiKey || '').trim()
      const publicHeaders: Record<string, string> = {
        'X-User-Id': String(userRow?.id || 'guest'),
        'X-User-Name': String(userRow?.name || 'Guest'),
        'X-Plan': String(matchedPlan?.name || 'None'),
        'X-Key-Id': String(keyRow?.id || 'manual'),
        'X-Model': requestedModel,
      }
      const verifyHeaders: Record<string, string> = {
        ...publicHeaders,
        'X-Provider': resolvedProviderId || 'direct',
        'X-Model': resolvedModelId || requestedModel,
      }

      if (!baseUrl) {
        const respHdrs = isPlaygroundDebug
          ? { ...verifyHeaders, 'X-Status': 'no_upstream_baseurl' }
          : { ...publicHeaders, 'X-Status': 'no_upstream_baseurl' }
        return json(
          {
            error: {
              message: `No upstream baseUrl configured for provider "${requestedModel}"`,
              type: 'upstream_not_configured',
            },
          },
          400,
          respHdrs,
        )
      }

      const cleanBase = baseUrl.replace(/\/+$/, '')
      // Decide whether the upstream speaks Anthropic or OpenAI format. An
      // explicit apiFormat/format on the node or connection wins; otherwise
      // Anthropic is assumed for anthropic-style hosts and OpenAI for generic
      // /v1 bases (the common case for resold providers).
      const explicitFormat = String(
        node?.apiFormat || node?.format || conn?.apiFormat || conn?.format || '',
      ).toLowerCase()
      const upstreamFormat =
        explicitFormat === 'openai' || explicitFormat === 'anthropic'
          ? explicitFormat
          : /anthropic|claude/i.test(cleanBase)
            ? 'anthropic'
            : 'openai'
      const translateToOpenAI = pathname === '/v1/messages' && upstreamFormat === 'openai' && !isMultipart
      const effectiveSubpath = translateToOpenAI ? '/chat/completions' : upstreamSubpath
      const endpoint = cleanBase.endsWith(effectiveSubpath) ? cleanBase : `${cleanBase}${effectiveSubpath}`
      verifyHeaders['X-Upstream-Url'] = endpoint
      if (translateToOpenAI) verifyHeaders['X-Format-Translation'] = 'anthropic->openai'
      const headers: Record<string, string> = {
        ...((node?.customHeaders as Record<string, string>) || {}),
      }
      if (!isMultipart) {
        headers['Content-Type'] = 'application/json'
      }
      const isKeyless = !upstreamKey
      if (!isKeyless) {
        headers.Authorization = `Bearer ${upstreamKey}`
      }
      const { project: _ignoredProject, plan: _ignoredPlan, ...cleanBody } = body
      const rawUpstreamPayload: Record<string, unknown> = {
        ...cleanBody,
        model: resolvedModelId,
      }
      const allSettings = getAllSettings()

      // Resolve active project ID for project-level system message injection
      let resolvedProjectId = String(req.headers.get('x-project-id') || '').trim()
      if (!resolvedProjectId && matchedPlan?.websiteId) {
        resolvedProjectId = String(matchedPlan.websiteId).trim()
      }
      if (!resolvedProjectId && userRow) {
        const uEmail = String(userRow.email || '')
        if (!uEmail.includes('@')) {
          resolvedProjectId = String(userRow.id || '').trim()
        } else if (userRow.subdomain) {
          const sub = String(userRow.subdomain).trim()
          const proj = db
            .query("SELECT id FROM users WHERE (id = ? OR subdomain = ?) AND (email IS NULL OR email NOT LIKE '%@%')")
            .get(sub, sub) as { id?: string } | null
          if (proj?.id) resolvedProjectId = String(proj.id).trim()
        }
      }
      if (!resolvedProjectId && keyRow?.userId) {
        const kUid = String(keyRow.userId).trim()
        const proj = db
          .query("SELECT id FROM users WHERE id = ? AND (email IS NULL OR email NOT LIKE '%@%')")
          .get(kUid) as { id?: string } | null
        if (proj?.id) resolvedProjectId = String(proj.id).trim()
      }

      const isChatLane =
        pathname === '/v1/chat/completions' || pathname === '/v1/messages' || pathname === '/v1/responses'
      if (isChatLane && !isMultipart && resolvedProjectId) {
        verifyHeaders['X-Project-Id'] = resolvedProjectId
        const sysCfg = allSettings[`projectSystemMessage_${resolvedProjectId}`] as
          | { enabled?: boolean; message?: string }
          | undefined
        const sysText = sysCfg?.enabled && typeof sysCfg.message === 'string' ? sysCfg.message.trim() : ''
        if (sysText) {
          if (Array.isArray(rawUpstreamPayload.messages)) {
            const msgs = rawUpstreamPayload.messages.map((m) => ({ ...(m as Record<string, unknown>) }))
            const sysIdx = msgs.findIndex((m) => m.role === 'system')
            if (sysIdx >= 0 && typeof msgs[sysIdx].content === 'string') {
              msgs[sysIdx].content = `${sysText}\n\n${msgs[sysIdx].content}`
            } else {
              msgs.unshift({ role: 'system', content: sysText })
            }
            rawUpstreamPayload.messages = msgs
          }
          if (pathname === '/v1/messages' && typeof rawUpstreamPayload.system === 'string') {
            rawUpstreamPayload.system = `${sysText}\n\n${rawUpstreamPayload.system}`
          } else if (pathname === '/v1/messages' && rawUpstreamPayload.system === undefined && !Array.isArray(rawUpstreamPayload.messages)) {
            rawUpstreamPayload.system = sysText
          }
          if (pathname === '/v1/responses') {
            rawUpstreamPayload.instructions =
              typeof rawUpstreamPayload.instructions === 'string' && rawUpstreamPayload.instructions.trim()
                ? `${sysText}\n\n${rawUpstreamPayload.instructions}`
                : sysText
          }
          verifyHeaders['X-Project-System-Message'] = 'applied'
        }
      }

      const payloadForUpstream = translateToOpenAI
        ? anthropicToOpenAIRequest(rawUpstreamPayload)
        : rawUpstreamPayload
      const tsApplied =
        isChatLane && !isMultipart
          ? applyTokenSaverToChatRequest(payloadForUpstream, allSettings)
          : { payload: payloadForUpstream, savedTokens: 0, originalTokens: 0 }
      const upstreamPayload = tsApplied.payload
      const tokenSaverSaved = tsApplied.savedTokens
      if (tokenSaverSaved > 0) {
        verifyHeaders['X-TokenSaver-Saved-Tokens'] = String(tokenSaverSaved)
      }
      let upstreamBody: string | FormData
      if (isMultipart && formData) {
        const forwardedForm = new FormData()
        for (const [k, v] of formData.entries()) {
          forwardedForm.append(k, k === 'model' ? resolvedModelId : v)
        }
        upstreamBody = forwardedForm
      } else {
        upstreamBody = JSON.stringify(upstreamPayload)
      }
      const proxyInfo = resolveProviderProxyUrls(resolvedProviderId, isKeyless)
      const maskedUpstreamToken = isKeyless
        ? null
        : upstreamKey.length > 10
          ? `${upstreamKey.slice(0, 6)}****${upstreamKey.slice(-4)}`
          : '****'
      verifyHeaders['X-Upstream-Model'] = resolvedModelId || requestedModel
      verifyHeaders['X-Upstream-Headers'] = toAsciiHeaderJson(maskHeaders(new Headers(headers)))
      verifyHeaders['X-Upstream-Payload'] = toAsciiHeaderJson(upstreamPayload)
      verifyHeaders['X-Upstream-Config'] = toAsciiHeaderJson({
        baseUrl: cleanBase,
        endpoint,
        method: 'POST',
        upstreamModel: resolvedModelId || requestedModel,
        authMode: isKeyless ? 'keyless' : 'bearer',
        upstreamToken: maskedUpstreamToken,
        connection: conn ? { id: conn.id ?? null, name: conn.name ?? null } : null,
        nodeId: node?.id ?? null,
        timeoutMs: 30000,
        proxy: proxyInfo.primaryProxyUrl
          ? {
              enabled: true,
              rotationTrigger: proxyInfo.rotationTrigger,
              fallbackCount: proxyInfo.fallbackProxyUrls.length,
            }
          : { enabled: false },
      })

      try {
        // Long-lived streams must not be killed by the short request timeout.
        const timeoutMs = body.stream === true ? 600_000 : 60_000
        const upstreamRes = await fetchUpstreamWithConnections(
          resolvedProviderId,
          endpoint,
          {
            method: 'POST',
            body: upstreamBody,
            signal: AbortSignal.timeout(timeoutMs),
          },
          connCandidates,
          node ?? null,
          isMultipart,
        )
        const latencyMs = Date.now() - started
        const respContentType = (upstreamRes.headers.get('content-type') || '').toLowerCase()
        const isBinaryAudio =
          upstreamRes.ok &&
          pathname === '/v1/audio/speech' &&
          !respContentType.includes('application/json')

        publicHeaders['X-Latency-Ms'] = String(latencyMs)
        publicHeaders['X-Status'] = upstreamRes.ok ? 'ok' : `upstream_${upstreamRes.status}`
        verifyHeaders['X-Latency-Ms'] = String(latencyMs)
        verifyHeaders['X-Status'] = upstreamRes.ok ? 'ok' : `upstream_${upstreamRes.status}`
        verifyHeaders['X-Upstream-Response-Headers'] = toAsciiHeaderJson(maskHeaders(upstreamRes.headers))
        verifyHeaders['X-Upstream-Response-Meta'] = toAsciiHeaderJson({
          status: upstreamRes.status,
          statusText: upstreamRes.statusText || '',
          ok: upstreamRes.ok,
          url: upstreamRes.url || endpoint,
          latencyMs,
          provider: resolvedProviderId || 'direct',
          model: resolvedModelId || requestedModel,
        })
        if (isBinaryAudio) {
          const audioBuf = await upstreamRes.arrayBuffer()
          try {
            db.prepare(
              'INSERT INTO usage_logs (id, userId, apiKeyId, provider, model, promptTokens, completionTokens, cachedTokens, savedTokens, costMicros, latencyMs, status, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)',
            ).run(
              `ul_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              userRow?.id ? String(userRow.id) : null,
              keyRow?.id ? String(keyRow.id) : null,
              resolvedProviderId || 'direct',
              resolvedModelId || requestedModel,
              Number(tsApplied.originalTokens ?? 0),
              0,
              0,
              tokenSaverSaved,
              latencyMs,
              upstreamRes.status,
              new Date().toISOString(),
            )
          } catch {
            // non-fatal usage logging error
          }
          pushTraceLog({
            id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            time: new Date().toISOString(),
            method,
            path: pathname,
            status: upstreamRes.status,
            ok: true,
            latencyMs,
            userId: verifyHeaders['X-User-Id'],
            userName: verifyHeaders['X-User-Name'],
            plan: verifyHeaders['X-Plan'],
            keyId: verifyHeaders['X-Key-Id'],
            provider: verifyHeaders['X-Provider'],
            model: verifyHeaders['X-Model'],
            requestHeaders: maskHeaders(req.headers),
            requestBody: body,
            responseHeaders: verifyHeaders,
            responseBody: { binaryAudioBytes: audioBuf.byteLength, contentType: respContentType || 'audio/mpeg' },
          })
          return new Response(audioBuf, {
            status: upstreamRes.status,
            headers: {
              'Content-Type': respContentType || 'audio/mpeg',
              ...(isPlaygroundDebug ? verifyHeaders : publicHeaders),
            },
          })
        }
        // Streaming responses are piped through instead of being buffered as
        // JSON. When we translated the request, the OpenAI SSE stream is
        // converted back into Anthropic SSE events for the client.
        if (respContentType.includes('text/event-stream') && upstreamRes.body) {
          const [clientBody, tapBody] = upstreamRes.body.tee()
          void recordStreamUsage(tapBody, {
            userId: userRow?.id,
            apiKeyId: keyRow?.id,
            provider: resolvedProviderId || 'direct',
            model: resolvedModelId || requestedModel,
            grantUid,
            grants: activeGrants,
            latencyMs,
          })
          const streamHeaders = {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            ...(isPlaygroundDebug ? verifyHeaders : publicHeaders),
          }
          if (translateToOpenAI) {
            const translator = createAnthropicStreamTranslator({
              model: resolvedModelId || requestedModel,
            })
            const decoder = new TextDecoder()
            const encoder = new TextEncoder()
            const translated = clientBody.pipeThrough(
              new TransformStream<Uint8Array, Uint8Array>({
                transform(chunk, controller) {
                  const out = translator.push(decoder.decode(chunk, { stream: true }))
                  if (out) controller.enqueue(encoder.encode(out))
                },
                flush(controller) {
                  const out = translator.end()
                  if (out) controller.enqueue(encoder.encode(out))
                },
              }),
            )
            return new Response(translated, { status: 200, headers: streamHeaders })
          }
          return new Response(clientBody, { status: upstreamRes.status, headers: streamHeaders })
        }
        const resPayload = await upstreamRes.json().catch(async () => ({
          error: { message: (await upstreamRes.text().catch(() => '')) || `HTTP ${upstreamRes.status}` },
        }))
        try {
          const usageObj = ((resPayload as Record<string, unknown>)?.usage || {}) as Record<string, unknown>
          const promptTokens = Number(usageObj.prompt_tokens ?? usageObj.input_tokens ?? tsApplied.originalTokens ?? 0)
          const completionTokens = Number(usageObj.completion_tokens ?? usageObj.output_tokens ?? 0)
          const totalTokensUsed = Number(usageObj.total_tokens ?? (promptTokens + completionTokens))
          const cachedTokens = Number((usageObj.prompt_tokens_details as Record<string, unknown> | undefined)?.cached_tokens ?? usageObj.cache_read_input_tokens ?? 0)
          const nowIso = new Date().toISOString()
          db.prepare(
            'INSERT INTO usage_logs (id, userId, apiKeyId, provider, model, promptTokens, completionTokens, cachedTokens, savedTokens, costMicros, latencyMs, status, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)',
          ).run(
            `ul_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            userRow?.id ? String(userRow.id) : null,
            keyRow?.id ? String(keyRow.id) : null,
            resolvedProviderId || 'direct',
            resolvedModelId || requestedModel,
            promptTokens,
            completionTokens,
            cachedTokens,
            tokenSaverSaved,
            latencyMs,
            upstreamRes.status,
            nowIso,
          )
          if (upstreamRes.ok && userRow?.id && totalTokensUsed > 0) {
            db.prepare('UPDATE users SET tokensUsed = COALESCE(tokensUsed, 0) + ?, updatedAt = ? WHERE id = ?').run(
              totalTokensUsed,
              nowIso,
              String(userRow.id),
            )
          }
          if (upstreamRes.ok && keyRow?.id) {
            db.prepare('UPDATE api_keys SET usedTokens = COALESCE(usedTokens, 0) + ?, usedCount = COALESCE(usedCount, 0) + 1 WHERE id = ?').run(
              totalTokensUsed,
              String(keyRow.id),
            )
          }
          if (upstreamRes.ok && totalTokensUsed > 0 && grantUid) {
            for (const grant of activeGrants) {
              const used = Number(grant.usedTokens || 0) + totalTokensUsed
              db.prepare('UPDATE resources SET data = ?, updatedAt = ? WHERE collection = ? AND id = ?').run(
                JSON.stringify({ ...grant, usedTokens: used, updatedAt: nowIso }),
                nowIso,
                `user-grants:${grantUid}`,
                String(grant.id),
              )
            }
          }
        } catch {
          // non-fatal usage logging error
        }
        pushTraceLog({
          id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          time: new Date().toISOString(),
          method,
          path: pathname,
          status: upstreamRes.status,
          ok: upstreamRes.ok,
          latencyMs,
          userId: verifyHeaders['X-User-Id'],
          userName: verifyHeaders['X-User-Name'],
          plan: verifyHeaders['X-Plan'],
          keyId: verifyHeaders['X-Key-Id'],
          provider: verifyHeaders['X-Provider'],
          model: verifyHeaders['X-Model'],
          requestHeaders: maskHeaders(req.headers),
          requestBody: body,
          responseHeaders: verifyHeaders,
          responseBody: resPayload,
        })
        let clientPayload: unknown = translateToOpenAI
          ? openAIToAnthropicResponse(resPayload as Record<string, unknown>, resolvedModelId || requestedModel)
          : resPayload
        if (!upstreamRes.ok) {
          const customErrMsg = await resolveCustomStatusError(upstreamRes.status)
          if (customErrMsg) {
            clientPayload = {
              error: {
                message: customErrMsg,
                type: 'custom_error',
                code: String(upstreamRes.status),
              },
            }
          }
        }
        return json(clientPayload, upstreamRes.status, isPlaygroundDebug ? verifyHeaders : publicHeaders)
      } catch (err) {
        const latencyMs = Date.now() - started
        publicHeaders['X-Latency-Ms'] = String(latencyMs)
        publicHeaders['X-Status'] = 'upstream_error'
        verifyHeaders['X-Latency-Ms'] = String(latencyMs)
        verifyHeaders['X-Status'] = 'upstream_error'
        const custom502 = await resolveCustomStatusError(502)
        const errBody = { error: { message: custom502 || (err instanceof Error ? err.message : 'Upstream request failed') } }
        try {
          db.prepare(
            'INSERT INTO usage_logs (id, userId, apiKeyId, provider, model, promptTokens, completionTokens, cachedTokens, savedTokens, costMicros, latencyMs, status, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)',
          ).run(
            `ul_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            userRow?.id ? String(userRow.id) : null,
            keyRow?.id ? String(keyRow.id) : null,
            resolvedProviderId || 'direct',
            resolvedModelId || requestedModel,
            0,
            0,
            0,
            0,
            latencyMs,
            502,
            new Date().toISOString(),
          )
        } catch {
          // non-fatal usage logging error
        }
        pushTraceLog({
          id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          time: new Date().toISOString(),
          method,
          path: pathname,
          status: 502,
          ok: false,
          latencyMs,
          userId: verifyHeaders['X-User-Id'],
          userName: verifyHeaders['X-User-Name'],
          plan: verifyHeaders['X-Plan'],
          keyId: verifyHeaders['X-Key-Id'],
          provider: verifyHeaders['X-Provider'],
          model: verifyHeaders['X-Model'],
          requestHeaders: maskHeaders(req.headers),
          requestBody: body,
          responseHeaders: verifyHeaders,
          responseBody: errBody,
        })
        return json(errBody, 502, isPlaygroundDebug ? verifyHeaders : publicHeaders)
      }
    }

    // Console Logs & Full Request/Response/Headers Traces
    if (pathname === '/api/translator/console-logs/level') {
      if (method === 'GET') {
        return json({ level: consoleLogLevel })
      }
      if (method === 'PUT' || method === 'POST') {
        const body = await readBody(req)
        const lvl = String(body.level || '').toLowerCase()
        if (lvl === 'debug' || lvl === 'info' || lvl === 'warn' || lvl === 'error') {
          consoleLogLevel = lvl
        }
        return json({ success: true, level: consoleLogLevel })
      }
    }

    if (pathname === '/api/translator/console-logs/traces' && method === 'GET') {
      const filter = url.searchParams.get('filter') || 'all'
      const items =
        filter === 'success'
          ? traceLogsBuffer.filter((t) => t.ok && t.status < 400)
          : filter === 'error'
            ? traceLogsBuffer.filter((t) => !t.ok || t.status >= 400)
            : traceLogsBuffer
      return json({
        traces: items,
        counts: {
          all: traceLogsBuffer.length,
          success: traceLogsBuffer.filter((t) => t.ok && t.status < 400).length,
          error: traceLogsBuffer.filter((t) => !t.ok || t.status >= 400).length,
        },
      })
    }

    if (pathname === '/api/translator/console-logs/stream' && method === 'GET') {
      let ctrlRef: ReadableStreamDefaultController<Uint8Array> | null = null
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          ctrlRef = controller
          consoleSseControllers.add(controller)
          controller.enqueue(sseEncoder.encode(`data: ${JSON.stringify({ type: 'init', entries: consoleLogBuffer })}\n\n`))
        },
        cancel() {
          if (ctrlRef) consoleSseControllers.delete(ctrlRef)
        },
      })
      return new Response(stream, {
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
          'Access-Control-Allow-Origin': '*',
        },
      })
    }

    if (pathname === '/api/translator/console-logs' && method === 'DELETE') {
      consoleLogBuffer.length = 0
      traceLogsBuffer.length = 0
      try {
        db.exec('DELETE FROM trace_logs;')
      } catch {
        // non-fatal
      }
      broadcastConsoleEvent({ type: 'clear' })
      return json({ success: true })
    }

    // Database Management: Overview, Export/Backup, Import, Seed Demo Data, Format
    if (pathname === '/api/database/overview' && method === 'GET') {
      const counts: Record<string, number> = {
        projects: (db.query("SELECT COUNT(*) as cnt FROM users WHERE email IS NULL OR email NOT LIKE '%@%'").get() as { cnt: number }).cnt,
        users: (db.query("SELECT COUNT(*) as cnt FROM users WHERE email LIKE '%@%'").get() as { cnt: number }).cnt,
        apiKeys: (db.query('SELECT COUNT(*) as cnt FROM api_keys').get() as { cnt: number }).cnt,
        settings: (db.query('SELECT COUNT(*) as cnt FROM settings').get() as { cnt: number }).cnt,
        usageLogs: (db.query('SELECT COUNT(*) as cnt FROM usage_logs').get() as { cnt: number }).cnt,
        cacheEntries: (db.query('SELECT COUNT(*) as cnt FROM cache_entries').get() as { cnt: number }).cnt,
      }
      const resCounts = db
        .query('SELECT collection, COUNT(*) as cnt FROM resources GROUP BY collection')
        .all() as Array<{ collection: string; cnt: number }>
      for (const r of resCounts) {
        counts[r.collection] = r.cnt
      }
      let dbBytes = 0
      let walBytes = 0
      try {
        dbBytes = statSync(DB_PATH).size
      } catch {}
      try {
        walBytes = statSync(`${DB_PATH}-wal`).size
      } catch {}
      return json({
        dbPath: DB_PATH,
        journalMode,
        dbBytes,
        walBytes,
        counts: {
          projects: counts.projects || 0,
          providers: counts['provider-nodes'] || 0,
          connections: counts.connections || 0,
          providerNodes: counts['provider-nodes'] || 0,
          combos: counts.combos || 0,
          pipeModels: (counts['custom-models'] || 0) + (counts['curation-models'] || 0),
          users: counts.users || 0,
          apiKeys: counts.apiKeys || 0,
          plans: counts.plans || 0,
          usageLogs: counts.usageLogs || 0,
          cacheEntries: counts.cacheEntries || 0,
          settings: counts.settings || 0,
        },
      })
    }

    if (pathname === '/api/database/export' && method === 'GET') {
      const users = db.query('SELECT * FROM users').all()
      const apiKeys = db.query('SELECT * FROM api_keys').all()
      const usageLogs = db.query('SELECT * FROM usage_logs').all()
      const traceLogs = db.query('SELECT * FROM trace_logs ORDER BY time DESC LIMIT 200').all()
      const cacheEntries = db.query('SELECT * FROM cache_entries').all()
      const settings = getAllSettings()
      const resourceRows = db.query('SELECT collection, id, data, sortOrder, updatedAt FROM resources').all() as Array<{
        collection: string
        id: string
        data: string
        sortOrder: number
        updatedAt: string
      }>
      const resources: Record<string, unknown[]> = {}
      for (const r of resourceRows) {
        if (!resources[r.collection]) resources[r.collection] = []
        resources[r.collection].push(JSON.parse(r.data))
      }
      return json({
        version: 2,
        exportedAt: new Date().toISOString(),
        journalMode,
        users,
        api_keys: apiKeys,
        usage_logs: usageLogs,
        trace_logs: traceLogs,
        cache_entries: cacheEntries,
        settings,
        resources,
      })
    }

    if (pathname === '/api/database/import' && method === 'POST') {
      const body = await readBody(req)
      const mode = body.mode === 'replace' ? 'replace' : 'merge'
      const now = new Date().toISOString()

      db.transaction(() => {
        if (mode === 'replace') {
          db.exec('DELETE FROM api_keys; DELETE FROM users; DELETE FROM settings; DELETE FROM resources; DELETE FROM usage_logs; DELETE FROM trace_logs; DELETE FROM cache_entries;')
        }
        if (Array.isArray(body.users)) {
          const insUser = db.prepare(`
            INSERT OR REPLACE INTO users (
              id, email, name, planTier, planActivatedAt, planExpiresAt,
              tokenBudget, tokensUsed, rpmLimit, isBanned, subdomain,
              customProviderKeysCount, allowedModels, modelLimits, createdAt, updatedAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          for (const raw of body.users) {
            if (!raw || typeof raw !== 'object') continue
            const u = raw as Record<string, unknown>
            insUser.run(
              String(u.id || `usr-${Date.now()}`),
              String(u.email || ''),
              String(u.name || ''),
              String(u.planTier || 'free'),
              u.planActivatedAt ? String(u.planActivatedAt) : null,
              u.planExpiresAt ? String(u.planExpiresAt) : null,
              Number(u.tokenBudget || 0),
              Number(u.tokensUsed || 0),
              Number(u.rpmLimit || 60),
              u.isBanned ? 1 : 0,
              String(u.subdomain || ''),
              Number(u.customProviderKeysCount || 0),
              u.allowedModels ? (typeof u.allowedModels === 'string' ? u.allowedModels : JSON.stringify(u.allowedModels)) : null,
              u.modelLimits ? (typeof u.modelLimits === 'string' ? u.modelLimits : JSON.stringify(u.modelLimits)) : null,
              String(u.createdAt || now),
              String(u.updatedAt || now),
            )
          }
        }
        if (Array.isArray(body.api_keys)) {
          const insKey = db.prepare(`
            INSERT OR REPLACE INTO api_keys (
              id, key, keyDisplay, name, userId, machineId, isActive,
              rateLimitRpm, rateLimitTpm, rateLimitConcurrency,
              tokenQuota, contextLimit, usedTokens, usedCount, expiresAt, createdAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          for (const raw of body.api_keys) {
            if (!raw || typeof raw !== 'object') continue
            const k = raw as Record<string, unknown>
            const rawKey = String(k.key || k.id || generateCrKey())
            insKey.run(
              String(k.id || rawKey),
              rawKey,
              String(k.keyDisplay || maskKey(rawKey)),
              String(k.name || 'Code Work'),
              k.userId ? String(k.userId) : null,
              k.machineId ? String(k.machineId) : null,
              k.isActive === 0 || k.isActive === false ? 0 : 1,
              Number(k.rateLimitRpm || 60),
              Number(k.rateLimitTpm || 100000),
              Number(k.rateLimitConcurrency || 8),
              Number(k.tokenQuota || 0),
              Number(k.contextLimit || 0),
              Number(k.usedTokens || 0),
              Number(k.usedCount || 0),
              k.expiresAt ? String(k.expiresAt) : null,
              String(k.createdAt || now),
            )
          }
        }
        if (body.settings && typeof body.settings === 'object' && !Array.isArray(body.settings)) {
          const insSet = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
          for (const [sk, sv] of Object.entries(body.settings as Record<string, unknown>)) {
            insSet.run(sk, JSON.stringify(sv))
          }
        }
        if (body.resources && typeof body.resources === 'object' && !Array.isArray(body.resources)) {
          const insRes = db.prepare('INSERT OR REPLACE INTO resources (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)')
          for (const [col, list] of Object.entries(body.resources as Record<string, unknown>)) {
            if (!Array.isArray(list)) continue
            list.forEach((item, idx) => {
              if (!item || typeof item !== 'object') return
              const obj = item as Record<string, unknown>
              const id = String(obj.id || `${col}-${idx + 1}`)
              insRes.run(col, id, JSON.stringify({ ...obj, id }), idx, now)
            })
          }
        }
        if (Array.isArray(body.usage_logs)) {
          const insLog = db.prepare(`
            INSERT OR REPLACE INTO usage_logs (
              id, userId, apiKeyId, provider, model, promptTokens, completionTokens,
              cachedTokens, savedTokens, costMicros, latencyMs, status, createdAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          for (const raw of body.usage_logs) {
            if (!raw || typeof raw !== 'object') continue
            const l = raw as Record<string, unknown>
            insLog.run(
              String(l.id || `ul_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
              l.userId ? String(l.userId) : null,
              l.apiKeyId ? String(l.apiKeyId) : null,
              String(l.provider || 'direct'),
              String(l.model || 'unknown'),
              Number(l.promptTokens || 0),
              Number(l.completionTokens || 0),
              Number(l.cachedTokens || 0),
              Number(l.savedTokens || 0),
              Number(l.costMicros || 0),
              Number(l.latencyMs || 0),
              Number(l.status || 200),
              String(l.createdAt || now),
            )
          }
        }
        if (Array.isArray(body.trace_logs)) {
          const insTrace = db.prepare(`
            INSERT OR REPLACE INTO trace_logs (
              id, time, method, path, status, ok, latencyMs, userId, userName, plan, keyId, provider, model,
              requestHeaders, requestBody, responseHeaders, responseBody
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          for (const raw of body.trace_logs) {
            if (!raw || typeof raw !== 'object') continue
            const t = raw as Record<string, unknown>
            insTrace.run(
              String(t.id || `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
              String(t.time || now),
              String(t.method || 'POST'),
              String(t.path || '/v1/chat/completions'),
              Number(t.status || 200),
              t.ok ? 1 : 0,
              Number(t.latencyMs || 0),
              t.userId ? String(t.userId) : null,
              t.userName ? String(t.userName) : null,
              t.plan ? String(t.plan) : null,
              t.keyId ? String(t.keyId) : null,
              t.provider ? String(t.provider) : null,
              t.model ? String(t.model) : null,
              typeof t.requestHeaders === 'string' ? t.requestHeaders : JSON.stringify(t.requestHeaders || {}),
              typeof t.requestBody === 'string' ? t.requestBody : JSON.stringify(t.requestBody ?? null),
              typeof t.responseHeaders === 'string' ? t.responseHeaders : JSON.stringify(t.responseHeaders || {}),
              typeof t.responseBody === 'string' ? t.responseBody : JSON.stringify(t.responseBody ?? null),
            )
          }
        }
        if (Array.isArray(body.cache_entries)) {
          const insCache = db.prepare(`
            INSERT OR REPLACE INTO cache_entries (
              id, provider, model, promptHash, hits, savedTokens, createdAt, updatedAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `)
          for (const raw of body.cache_entries) {
            if (!raw || typeof raw !== 'object') continue
            const c = raw as Record<string, unknown>
            insCache.run(
              String(c.id || `ce_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
              c.provider ? String(c.provider) : null,
              c.model ? String(c.model) : null,
              c.promptHash ? String(c.promptHash) : null,
              Number(c.hits || 0),
              Number(c.savedTokens || 0),
              String(c.createdAt || now),
              String(c.updatedAt || now),
            )
          }
        }
      })()

      return json({ success: true, mode })
    }

    if (pathname === '/api/database/seed' && method === 'POST') {
      return json({ success: false, error: 'Demo/mock seeding is disabled; using live SQLite database' }, 410)
    }

    if (pathname === '/api/database/format' && method === 'POST') {
      const body = await readBody(req)
      const formatAll = body.all === true
      const categories = Array.isArray(body.categories) ? (body.categories as string[]) : []

      db.transaction(() => {
        if (formatAll) {
          db.exec('DELETE FROM api_keys; DELETE FROM users; DELETE FROM settings; DELETE FROM resources; DELETE FROM usage_logs; DELETE FROM trace_logs; DELETE FROM cache_entries;')
          consoleLogBuffer.length = 0
          traceLogsBuffer.length = 0
          return
        }
        const colMap: Record<string, string[]> = {
          providers: ['connections', 'provider-nodes'],
          combos: ['combos'],
          pipeModels: ['custom-models', 'curation-models'],
          guardrails: ['guardrail-policies'],
          jailbreak: ['jailbreak-presets'],
          plans: ['plans'],
        }
        for (const cat of categories) {
          const cols = colMap[cat]
          if (cols) {
            for (const c of cols) {
              db.prepare('DELETE FROM resources WHERE collection = ?').run(c)
            }
          }
          if (cat === 'projects') {
            db.prepare('DELETE FROM resources WHERE collection = ?').run('websites')
            db.exec("DELETE FROM users WHERE email IS NULL OR email NOT LIKE '%@%';")
          }
          if (cat === 'users') {
            db.exec("DELETE FROM users WHERE email LIKE '%@%';")
          }
          if (cat === 'apiKeys') {
            db.exec('DELETE FROM api_keys;')
          }
          if (cat === 'usageLogs') {
            db.exec('DELETE FROM usage_logs; DELETE FROM trace_logs;')
            consoleLogBuffer.length = 0
            traceLogsBuffer.length = 0
          }
          if (cat === 'cacheEntries') {
            db.exec('DELETE FROM cache_entries;')
          }
          if (cat === 'settings') {
            db.exec('DELETE FROM settings;')
          }
        }
      })()

      db.exec('PRAGMA wal_checkpoint(TRUNCATE); VACUUM;')
      return json({ success: true, formatted: formatAll ? 'all' : categories })
    }

    // Users CRUD
    if (pathname === '/api/users') {
      if (method === 'GET') {
        return json(listUsersWithStats())
      }
      if (method === 'POST') {
        const body = await readBody(req)
        const now = new Date().toISOString()
        const id = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : `usr-${Date.now()}`
        db.prepare(`
          INSERT INTO users (
            id, email, name, planTier, planActivatedAt, planExpiresAt,
            tokenBudget, tokensUsed, rpmLimit, isBanned, subdomain,
            customProviderKeysCount, allowedModels, modelLimits, createdAt, updatedAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 0, ?, ?, ?, ?)
        `).run(
          id,
          String(body.email || ''),
          String(body.name || body.email || 'User'),
          String(body.planTier || 'free'),
          body.planActivatedAt ? String(body.planActivatedAt) : null,
          body.planExpiresAt ? String(body.planExpiresAt) : null,
          Number(body.tokenBudget || 0),
          Number(body.rpmLimit || 60),
          body.isBanned ? 1 : 0,
          String(body.subdomain || ''),
          body.allowedModels ? JSON.stringify(body.allowedModels) : null,
          body.modelLimits ? JSON.stringify(body.modelLimits) : null,
          now,
          now,
        )
        const { users } = listUsersWithStats()
        const created = users.find((u) => u.id === id)
        return json({ success: true, user: created })
      }
      if (method === 'PUT' || method === 'PATCH') {
        const body = await readBody(req)
        const id = String(body.id || '')
        if (!id) return json({ error: 'user id required' }, 400)
        const existing = db.query('SELECT * FROM users WHERE id = ?').get(id) as Record<string, unknown> | null
        if (!existing) return json({ error: 'user not found' }, 404)
        const now = new Date().toISOString()
        db.prepare(`
          UPDATE users SET
            email = ?, name = ?, planTier = ?, planActivatedAt = ?, planExpiresAt = ?,
            tokenBudget = ?, tokensUsed = ?, rpmLimit = ?, isBanned = ?, subdomain = ?,
            allowedModels = ?, modelLimits = ?, updatedAt = ?
          WHERE id = ?
        `).run(
          body.email !== undefined ? String(body.email) : String(existing.email),
          body.name !== undefined ? String(body.name) : String(existing.name),
          body.planTier !== undefined ? String(body.planTier) : String(existing.planTier),
          body.planActivatedAt !== undefined ? (body.planActivatedAt ? String(body.planActivatedAt) : null) : existing.planActivatedAt,
          body.planExpiresAt !== undefined ? (body.planExpiresAt ? String(body.planExpiresAt) : null) : existing.planExpiresAt,
          body.tokenBudget !== undefined ? Number(body.tokenBudget) : Number(existing.tokenBudget),
          body.tokensUsed !== undefined ? Number(body.tokensUsed) : Number(existing.tokensUsed || 0),
          body.rpmLimit !== undefined ? Number(body.rpmLimit) : Number(existing.rpmLimit),
          body.isBanned !== undefined ? (body.isBanned ? 1 : 0) : Number(existing.isBanned),
          body.subdomain !== undefined ? String(body.subdomain) : String(existing.subdomain || ''),
          body.allowedModels !== undefined ? JSON.stringify(body.allowedModels) : existing.allowedModels,
          body.modelLimits !== undefined ? JSON.stringify(body.modelLimits) : existing.modelLimits,
          now,
          id,
        )
        const { users } = listUsersWithStats()
        return json({ success: true, user: users.find((u) => u.id === id) })
      }
      if (method === 'DELETE') {
        const body = await readBody(req)
        const id = url.searchParams.get('id') || String(body.id || '')
        if (!id) return json({ error: 'user id required' }, 400)
        db.prepare('DELETE FROM api_keys WHERE userId = ?').run(id)
        db.prepare('DELETE FROM users WHERE id = ?').run(id)
        return json({ success: true })
      }
    }

    // User custom providers (/api/users/:id/custom-providers)
    if (pathname.startsWith('/api/users/') && pathname.includes('/custom-providers')) {
      const rest = pathname.slice('/api/users/'.length)
      const parts = rest.split('/')
      const userId = decodeURIComponent(parts[0] || '')
      const connId = parts[2] ? decodeURIComponent(parts[2]) : ''
      const collection = `user-custom-providers:${userId}`

      if (parts[1] === 'custom-providers') {
        if (!connId && method === 'GET') {
          const rows = db
            .query('SELECT data FROM resources WHERE collection = ? ORDER BY updatedAt DESC')
            .all(collection) as Array<{ data: string }>
          const keys = rows.map((r) => JSON.parse(r.data) as Record<string, unknown>)
          return json({ keys, count: keys.length })
        }
        if (!connId && method === 'POST') {
          const body = await readBody(req)
          const now = new Date().toISOString()
          const id = `ucp-${Date.now()}`
          const rawKey = String(body.apiKey || '')
          const suffix = rawKey.length > 4 ? rawKey.slice(-4) : rawKey
          const item = {
            id,
            providerId: String(body.providerId || ''),
            name: String(body.name || body.providerId || 'Custom Provider'),
            apiKeyMasked: rawKey ? `••••${suffix}` : '',
            hasApiKey: Boolean(rawKey),
            isActive: 1,
            createdAt: now,
            updatedAt: now,
          }
          db.prepare('INSERT OR REPLACE INTO resources (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)').run(
            collection,
            id,
            JSON.stringify(item),
            0,
            now,
          )
          const cntRow = db.query('SELECT COUNT(*) as cnt FROM resources WHERE collection = ?').get(collection) as { cnt: number }
          db.prepare('UPDATE users SET customProviderKeysCount = ? WHERE id = ?').run(cntRow.cnt, userId)
          return json({ ok: true, key: item })
        }
        if (connId && method === 'DELETE') {
          db.prepare('DELETE FROM resources WHERE collection = ? AND id = ?').run(collection, connId)
          const cntRow = db.query('SELECT COUNT(*) as cnt FROM resources WHERE collection = ?').get(collection) as { cnt: number }
          db.prepare('UPDATE users SET customProviderKeysCount = ? WHERE id = ?').run(cntRow.cnt, userId)
          return json({ ok: true })
        }
      }
    }

    // User per-model grants & bonus allocations (/api/users/:id/grants)
    if (pathname.startsWith('/api/users/') && pathname.includes('/grants')) {
      const rest = pathname.slice('/api/users/'.length)
      const [rawUserId, segment, rawGrantId] = rest.split('/')
      const userId = decodeURIComponent(rawUserId || '')
      const grantId = rawGrantId ? decodeURIComponent(rawGrantId) : ''
      if (userId && segment === 'grants') {
        const collection = `user-grants:${userId}`
        if (!grantId && method === 'GET') {
          const rows = db.query('SELECT data FROM resources WHERE collection = ? ORDER BY updatedAt DESC').all(collection) as Array<{ data: string }>
          return json({ grants: rows.map((r) => JSON.parse(r.data)) })
        }
        if (!grantId && method === 'POST') {
          const body = await readBody(req)
          const now = new Date()
          const nowIso = now.toISOString()
          const duration = String(body.duration || '30d')
          let expiresAt: string | null = null
          if (duration === '7d') {
            expiresAt = new Date(now.getTime() + 7 * 86_400_000).toISOString()
          } else if (duration === '30d') {
            expiresAt = new Date(now.getTime() + 30 * 86_400_000).toISOString()
          } else if (typeof body.expiresAt === 'string' && body.expiresAt.trim()) {
            expiresAt = body.expiresAt.trim()
          }
          const id = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : `grant-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
          const item = {
            id,
            userId,
            model: String(body.model || '*').trim() || '*',
            rpmLimit: Math.max(0, Number(body.rpmLimit) || 0),
            bonusTokens: Math.max(0, Math.floor(Number(body.bonusTokens) || 0)),
            usedTokens: 0,
            duration,
            expiresAt,
            note: String(body.note || '').trim(),
            createdAt: nowIso,
            updatedAt: nowIso,
          }
          db.prepare('INSERT OR REPLACE INTO resources (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)').run(
            collection,
            id,
            JSON.stringify(item),
            0,
            nowIso,
          )
          return json({ ok: true, grant: item })
        }
        if (grantId && method === 'DELETE') {
          db.prepare('DELETE FROM resources WHERE collection = ? AND id = ?').run(collection, grantId)
          return json({ ok: true, id: grantId })
        }
      }
    }

    // External Website Integration APIs (100% SQLite)
    if (pathname.startsWith('/api/external/')) {
      const allSettings = getAllSettings()
      const expectedSecret =
        process.env.EXTERNAL_API_SECRET ||
        (typeof allSettings.externalApiSecret === 'string' ? allSettings.externalApiSecret.trim() : '')
      if (expectedSecret) {
        const headerSecret = req.headers.get('x-api-secret') || ''
        const authHeader = req.headers.get('authorization') || ''
        const bearerSecret = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
        if (headerSecret !== expectedSecret && bearerSecret !== expectedSecret) {
          return json({ error: 'Unauthorized external API secret' }, 401)
        }
      }
    }

    if (pathname === '/api/external/plans' && method === 'GET') {
      const plans = await ensureSeeded('plans')
      const websiteId = url.searchParams.get('websiteId')?.trim()
      const filtered = websiteId
        ? plans.filter((p) => !p.websiteId || String(p.websiteId) === websiteId)
        : plans
      return json({ ok: true, websiteId: websiteId || null, plans: filtered })
    }

    if (
      (pathname === '/api/external/plans/redeem-coupon' || pathname === '/api/external/coupons/redeem') &&
      method === 'POST'
    ) {
      const body = await readBody(req)
      const normalizedCode = String(body.couponCode || body.code || '').trim().toUpperCase()
      if (!normalizedCode) {
        return json({ error: 'couponCode is required' }, 400)
      }
      const websiteId = typeof body.websiteId === 'string' ? body.websiteId.trim() : ''
      const plans = await ensureSeeded('plans')
      const candidates = websiteId
        ? plans.filter((p) => !p.websiteId || String(p.websiteId) === websiteId)
        : plans

      let matchedPlan: Record<string, unknown> | null = null
      let matchedCouponIdx = -1
      let limitReached = false

      for (const p of candidates) {
        if (!p.couponEnabled) continue
        const coupons = Array.isArray(p.coupons) ? (p.coupons as Array<Record<string, unknown>>) : []
        const idx = coupons.findIndex(
          (c) => String(c?.code || '').trim().toUpperCase() === normalizedCode && c?.enabled !== false,
        )
        if (idx === -1) continue
        const coupon = coupons[idx]
        const maxUses = Math.max(0, Math.floor(Number(coupon.maxUses) || 0))
        const usedCount = Math.max(0, Math.floor(Number(coupon.usedCount) || 0))
        if (maxUses > 0 && usedCount >= maxUses) {
          limitReached = true
          continue
        }
        matchedPlan = p
        matchedCouponIdx = idx
        break
      }

      if (!matchedPlan || matchedCouponIdx === -1) {
        return json(
          { error: limitReached ? 'Coupon usage limit reached' : 'Invalid or inactive coupon code' },
          limitReached ? 400 : 404,
        )
      }

      const now = new Date()
      const nowIso = now.toISOString()
      const coupons = Array.isArray(matchedPlan.coupons)
        ? (matchedPlan.coupons as Array<Record<string, unknown>>).map((c) => ({ ...c }))
        : []
      const targetCoupon = coupons[matchedCouponIdx]
      const nextUsedCount = Math.max(0, Math.floor(Number(targetCoupon.usedCount) || 0)) + 1
      const maxUses = Math.max(0, Math.floor(Number(targetCoupon.maxUses) || 0))
      targetCoupon.usedCount = nextUsedCount
      coupons[matchedCouponIdx] = targetCoupon

      const updatedPlan = {
        ...matchedPlan,
        coupons,
        updatedAt: nowIso,
      }
      db.prepare('INSERT OR REPLACE INTO resources (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)').run(
        'plans',
        String(matchedPlan.id),
        JSON.stringify(updatedPlan),
        0,
        nowIso,
      )

      let user: Record<string, unknown> | null = null
      let apiKeys: unknown[] = []
      const rawUserId = typeof body.userId === 'string' && body.userId.trim() ? body.userId.trim() : ''
      const rawEmail = typeof body.email === 'string' && body.email.trim() ? body.email.trim() : ''

      if (rawUserId || rawEmail) {
        let existing = rawUserId
          ? (db.query('SELECT * FROM users WHERE id = ?').get(rawUserId) as Record<string, unknown> | null)
          : (db.query('SELECT * FROM users WHERE email = ?').get(rawEmail) as Record<string, unknown> | null)
        const resolvedUserId = existing ? String(existing.id) : rawUserId || `usr-${Date.now()}`
        const expiresAt =
          matchedPlan.period === 'daily'
            ? new Date(now.getTime() + 86_400_000).toISOString()
            : matchedPlan.period === 'weekly'
              ? new Date(now.getTime() + 7 * 86_400_000).toISOString()
              : matchedPlan.period === 'monthly'
                ? new Date(now.getTime() + 30 * 86_400_000).toISOString()
                : null

        if (!existing) {
          db.prepare(`
            INSERT INTO users (id, email, name, planTier, planActivatedAt, planExpiresAt, tokenBudget, tokensUsed, rpmLimit, isBanned, subdomain, customProviderKeysCount, createdAt, updatedAt)
            VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, 0, ?, ?)
          `).run(
            resolvedUserId,
            rawEmail || `${resolvedUserId}@external.local`,
            String(body.name || rawEmail || 'User').trim(),
            String(matchedPlan.name || matchedPlan.id),
            nowIso,
            expiresAt,
            Number(matchedPlan.limitTokens || 0),
            Number(matchedPlan.rpmLimit || 0),
            websiteId || null,
            nowIso,
            nowIso,
          )
        } else {
          db.prepare(
            'UPDATE users SET planTier = ?, planActivatedAt = ?, planExpiresAt = ?, tokenBudget = ?, rpmLimit = ?, updatedAt = ? WHERE id = ?',
          ).run(
            String(matchedPlan.name || matchedPlan.id),
            nowIso,
            expiresAt,
            Number(matchedPlan.limitTokens || 0),
            Number(matchedPlan.rpmLimit || 0),
            nowIso,
            resolvedUserId,
          )
        }

        db.prepare('UPDATE api_keys SET planId = ?, rateLimitRpm = ?, tokenQuota = ? WHERE userId = ?').run(
          String(matchedPlan.id),
          Number(matchedPlan.rpmLimit || 0),
          Number(matchedPlan.limitTokens || 0),
          resolvedUserId,
        )
        user = db.query('SELECT * FROM users WHERE id = ?').get(resolvedUserId) as Record<string, unknown> | null
        apiKeys = db.query('SELECT * FROM api_keys WHERE userId = ? ORDER BY createdAt DESC').all(resolvedUserId)
      }

      return json({
        ok: true,
        purchased: true,
        couponCode: normalizedCode,
        usedCount: nextUsedCount,
        maxUses,
        remainingUses: maxUses > 0 ? Math.max(0, maxUses - nextUsedCount) : null,
        plan: updatedPlan,
        user,
        apiKeys,
      })
    }

    if (pathname === '/api/external/users/sync' && method === 'POST') {
      const body = await readBody(req)
      const now = new Date().toISOString()
      const email = String(body.email || '').trim()
      const name = String(body.name || email || 'User').trim()
      const explicitId = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : ''
      let existing = explicitId
        ? (db.query('SELECT * FROM users WHERE id = ?').get(explicitId) as Record<string, unknown> | null)
        : email
          ? (db.query('SELECT * FROM users WHERE email = ?').get(email) as Record<string, unknown> | null)
          : null
      const userId = existing ? String(existing.id) : explicitId || `usr-${Date.now()}`
      if (!existing) {
        db.prepare(`
          INSERT INTO users (id, email, name, planTier, tokenBudget, tokensUsed, rpmLimit, isBanned, subdomain, customProviderKeysCount, createdAt, updatedAt)
          VALUES (?, ?, ?, ?, ?, 0, ?, 0, ?, 0, ?, ?)
        `).run(
          userId,
          email || `${userId}@external.local`,
          name,
          String(body.planTier || 'Free'),
          Number(body.tokenBudget || 0),
          Number(body.rpmLimit || 0),
          body.websiteId ? String(body.websiteId) : null,
          now,
          now,
        )
        existing = db.query('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>
      } else {
        db.prepare('UPDATE users SET name = ?, updatedAt = ? WHERE id = ?').run(name || existing.name, now, userId)
        existing = db.query('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>
      }
      const apiKeys = db.query('SELECT * FROM api_keys WHERE userId = ? ORDER BY createdAt DESC').all(userId)
      return json({ ok: true, user: existing, apiKeys })
    }

    if (pathname.startsWith('/api/external/users/') && pathname.endsWith('/assign-plan') && method === 'POST') {
      const userId = decodeURIComponent(pathname.slice('/api/external/users/'.length, -'/assign-plan'.length))
      const body = await readBody(req)
      const planId = String(body.planId || '').trim()
      const plans = await ensureSeeded('plans')
      const plan = plans.find((p) => String(p.id || '') === planId || String(p.name || '').toLowerCase() === planId.toLowerCase())
      if (!plan) return json({ error: 'Plan not found' }, 404)
      const now = new Date()
      const nowIso = now.toISOString()
      const expiresAt =
        plan.period === 'daily'
          ? new Date(now.getTime() + 86_400_000).toISOString()
          : plan.period === 'weekly'
            ? new Date(now.getTime() + 7 * 86_400_000).toISOString()
            : plan.period === 'monthly'
              ? new Date(now.getTime() + 30 * 86_400_000).toISOString()
              : null
      db.prepare('UPDATE users SET planTier = ?, planActivatedAt = ?, planExpiresAt = ?, tokenBudget = ?, rpmLimit = ?, updatedAt = ? WHERE id = ?').run(
        String(plan.name || plan.id),
        nowIso,
        expiresAt,
        Number(plan.limitTokens || 0),
        Number(plan.rpmLimit || 0),
        nowIso,
        userId,
      )
      db.prepare('UPDATE api_keys SET planId = ?, rateLimitRpm = ?, tokenQuota = ? WHERE userId = ?').run(
        String(plan.id),
        Number(plan.rpmLimit || 0),
        Number(plan.limitTokens || 0),
        userId,
      )
      const user = db.query('SELECT * FROM users WHERE id = ?').get(userId)
      const apiKeys = db.query('SELECT * FROM api_keys WHERE userId = ? ORDER BY createdAt DESC').all(userId)
      return json({ ok: true, user, plan, apiKeys })
    }

    if (pathname.startsWith('/api/external/users/') && pathname.endsWith('/grant') && method === 'POST') {
      const userId = decodeURIComponent(pathname.slice('/api/external/users/'.length, -'/grant'.length))
      const body = await readBody(req)
      const now = new Date()
      const nowIso = now.toISOString()
      const duration = String(body.duration || '30d')
      const expiresAt =
        duration === '7d'
          ? new Date(now.getTime() + 7 * 86_400_000).toISOString()
          : duration === '30d'
            ? new Date(now.getTime() + 30 * 86_400_000).toISOString()
            : null
      const id = `grant-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
      const item = {
        id,
        userId,
        model: String(body.model || '*').trim() || '*',
        rpmLimit: Math.max(0, Number(body.rpmLimit) || 0),
        bonusTokens: Math.max(0, Math.floor(Number(body.bonusTokens) || 0)),
        usedTokens: 0,
        duration,
        expiresAt,
        note: String(body.note || '').trim(),
        createdAt: nowIso,
        updatedAt: nowIso,
      }
      db.prepare('INSERT OR REPLACE INTO resources (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)').run(
        `user-grants:${userId}`,
        id,
        JSON.stringify(item),
        0,
        nowIso,
      )
      return json({ ok: true, grant: item })
    }

    if (pathname.startsWith('/api/external/users/') && pathname.endsWith('/quota') && method === 'GET') {
      const userId = decodeURIComponent(pathname.slice('/api/external/users/'.length, -'/quota'.length))
      const user = db.query('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown> | null
      if (!user) return json({ error: 'User not found' }, 404)
      const apiKeys = db.query('SELECT * FROM api_keys WHERE userId = ? ORDER BY createdAt DESC').all(userId) as Array<Record<string, unknown>>
      const plans = await ensureSeeded('plans')
      const assignedPlan =
        plans.find((p) => apiKeys.some((k) => String(k.planId || '') === String(p.id || ''))) ||
        plans.find((p) => String(p.name || '').toLowerCase() === String(user.planTier || '').toLowerCase()) ||
        null
      const grantRows = db.query('SELECT data FROM resources WHERE collection = ? ORDER BY updatedAt DESC').all(`user-grants:${userId}`) as Array<{ data: string }>
      const grants = grantRows.map((r) => JSON.parse(r.data))
      const allLimits = await ensureSeeded('limits')
      const limits = allLimits.filter((l) => String(l.userId || '') === userId)
      return json({ ok: true, user, plan: assignedPlan, grants, limits, apiKeys })
    }

    if (pathname.startsWith('/api/external/users/') && pathname.endsWith('/keys') && method === 'POST') {
      const userId = decodeURIComponent(pathname.slice('/api/external/users/'.length, -'/keys'.length))
      const user = db.query('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown> | null
      if (!user) return json({ error: 'User not found' }, 404)
      const body = await readBody(req)
      const now = new Date().toISOString()
      const rawKey = typeof body.key === 'string' && body.key.trim() ? body.key.trim() : generateCrKey()
      const keyDisplay = maskKey(rawKey)
      const name = String(body.name || 'Website Key').trim()
      const planId = typeof body.planId === 'string' ? body.planId.trim() : null
      let rateLimitRpm = Number(body.rateLimitRpm || user.rpmLimit || 60)
      let tokenQuota = Number(body.tokenQuota || user.tokenBudget || 0)
      if (planId) {
        const plans = await ensureSeeded('plans')
        const plan = plans.find((p) => String(p.id || '') === planId)
        if (plan) {
          rateLimitRpm = Number(plan.rpmLimit || rateLimitRpm)
          tokenQuota = Number(plan.limitTokens || tokenQuota)
        }
      }
      db.prepare(`
        INSERT INTO api_keys (
          id, key, keyDisplay, name, userId, machineId, isActive,
          rateLimitRpm, rateLimitTpm, rateLimitConcurrency,
          tokenQuota, contextLimit, usedTokens, usedCount, expiresAt, createdAt
        ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, 0, 0, ?, 0, 0, 0, ?, ?)
      `).run(
        rawKey,
        rawKey,
        keyDisplay,
        name,
        userId,
        body.machineId ? String(body.machineId) : null,
        rateLimitRpm,
        tokenQuota,
        body.expiresAt ? String(body.expiresAt) : null,
        now,
      )
      if (planId) {
        try {
          db.prepare('UPDATE api_keys SET planId = ? WHERE id = ?').run(planId, rawKey)
        } catch {}
      }
      return json({ ok: true, id: rawKey, key: rawKey, keyDisplay, userId, planId, rateLimitRpm, tokenQuota })
    }

    // API Keys CRUD
    if (pathname === '/api/keys') {
      if (method === 'GET') {
        const rows = db.query('SELECT * FROM api_keys ORDER BY createdAt DESC').all()
        return json(rows)
      }
      if (method === 'POST') {
        const body = await readBody(req)
        const now = new Date().toISOString()
        const rawKey = typeof body.key === 'string' && body.key.trim() ? body.key.trim() : generateCrKey()
        const id = rawKey
        const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : 'Code Work'
        const userId = typeof body.userId === 'string' ? body.userId : null
        const machineId = typeof body.machineId === 'string' ? body.machineId : null
        const tokenQuota = Number(body.tokenQuota || 0)
        const contextLimit = Number(body.contextLimit || 0)

        db.prepare(`
          INSERT INTO api_keys (
            id, key, keyDisplay, name, userId, machineId, isActive,
            rateLimitRpm, rateLimitTpm, rateLimitConcurrency,
            tokenQuota, contextLimit, usedTokens, usedCount, createdAt
          ) VALUES (?, ?, ?, ?, ?, ?, 1, 60, 100000, 8, ?, ?, 0, 0, ?)
        `).run(id, rawKey, maskKey(rawKey), name, userId, machineId, tokenQuota, contextLimit, now)

        return json({ success: true, id, key: rawKey })
      }
    }

    if (pathname.startsWith('/api/keys/')) {
      const rest = pathname.slice('/api/keys/'.length)
      const parts = rest.split('/')
      const keyId = decodeURIComponent(parts[0] || '')
      const action = parts[1] || ''

      if (action === 'toggle' && method === 'PUT') {
        const row = db.query('SELECT isActive FROM api_keys WHERE id = ?').get(keyId) as { isActive: number } | null
        if (!row) return json({ error: 'api key not found' }, 404)
        const nextActive = row.isActive === 1 ? 0 : 1
        db.prepare('UPDATE api_keys SET isActive = ? WHERE id = ?').run(nextActive, keyId)
        return json({ success: true, isActive: nextActive === 1 })
      }

      if (action === 'active' && (method === 'PUT' || method === 'PATCH')) {
        const body = await readBody(req)
        const nextActive = body.isActive ? 1 : 0
        const res = db.prepare('UPDATE api_keys SET isActive = ? WHERE id = ?').run(nextActive, keyId)
        if (res.changes === 0) return json({ error: 'api key not found' }, 404)
        return json({ success: true, isActive: nextActive === 1 })
      }

      if (action === 'rotate' && method === 'POST') {
        const newKey = generateCrKey()
        const res = db.prepare('UPDATE api_keys SET key = ?, keyDisplay = ? WHERE id = ?').run(newKey, maskKey(newKey), keyId)
        if (res.changes === 0) return json({ error: 'api key not found' }, 404)
        return json({ status: 'ok', id: keyId, key: newKey })
      }

      if (action === 'models') {
        if (method === 'GET') {
          const row = db.query('SELECT data FROM resources WHERE collection = ? AND id = ?').get('api-key-models', keyId) as { data: string } | null
          const models = row ? (JSON.parse(row.data) as { models?: string[] }).models || [] : []
          return json({ id: keyId, models })
        }
        if (method === 'PUT' || method === 'POST') {
          const body = await readBody(req)
          const models = Array.isArray(body.models) ? body.models : []
          const now = new Date().toISOString()
          db.prepare('INSERT OR REPLACE INTO resources (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, 0, ?)').run(
            'api-key-models',
            keyId,
            JSON.stringify({ id: keyId, models }),
            now,
          )
          return json({ id: keyId, models })
        }
      }

      if (action === 'policy') {
        if (method === 'GET') {
          const row = db.query('SELECT data FROM resources WHERE collection = ? AND id = ?').get('api-key-policy', keyId) as { data: string } | null
          return json(row ? JSON.parse(row.data) : {})
        }
        if (method === 'PUT' || method === 'PATCH' || method === 'POST') {
          const body = await readBody(req)
          const now = new Date().toISOString()
          db.prepare('INSERT OR REPLACE INTO resources (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, 0, ?)').run(
            'api-key-policy',
            keyId,
            JSON.stringify(body),
            now,
          )
          return json({ success: true, ...body })
        }
      }

      if (action === 'budget') {
        if (method === 'GET') {
          const keyRow = db.query('SELECT * FROM api_keys WHERE id = ?').get(keyId) as Record<string, unknown> | null
          const row = db.query('SELECT data FROM resources WHERE collection = ? AND id = ?').get('api-key-budget', keyId) as { data: string } | null
          const saved = row ? (JSON.parse(row.data) as Record<string, unknown>) : {}
          const limitTokens = Number(saved.limitTokens ?? keyRow?.tokenQuota ?? 0)
          const spentTokens = Number(saved.spentTokens ?? keyRow?.usedTokens ?? 0)
          return json({
            id: keyId,
            limitMicros: Number(saved.limitMicros ?? 0),
            limitTokens,
            period: String(saved.period ?? 'monthly'),
            alertPct: Number(saved.alertPct ?? 80),
            hardCutoff: saved.hardCutoff !== false,
            armed: Boolean(saved.armed ?? (limitTokens > 0 || Number(saved.limitMicros ?? 0) > 0)),
            spentMicros: Number(saved.spentMicros ?? 0),
            spentTokens,
            remainingMicros: Math.max(0, Number(saved.limitMicros ?? 0) - Number(saved.spentMicros ?? 0)),
            remainingTokens: Math.max(0, limitTokens - spentTokens),
            status: 'ok',
          })
        }
        if (method === 'PUT' || method === 'POST') {
          const body = await readBody(req)
          const now = new Date().toISOString()
          db.prepare('INSERT OR REPLACE INTO resources (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, 0, ?)').run(
            'api-key-budget',
            keyId,
            JSON.stringify({ id: keyId, ...body }),
            now,
          )
          if (body.limitTokens !== undefined) {
            db.prepare('UPDATE api_keys SET tokenQuota = ? WHERE id = ?').run(Number(body.limitTokens) || 0, keyId)
          }
          return json({ success: true, id: keyId, ...body })
        }
      }

      if (action === 'reset-quota' && method === 'POST') {
        const res = db.prepare('UPDATE api_keys SET usedTokens = 0, usedCount = 0 WHERE id = ?').run(keyId)
        if (res.changes === 0) return json({ error: 'api key not found' }, 404)
        return json({ status: 'ok', id: keyId, usedTokens: 0 })
      }

      if (!action && (method === 'PUT' || method === 'PATCH')) {
        const body = await readBody(req)
        const existing = db.query('SELECT * FROM api_keys WHERE id = ?').get(keyId) as Record<string, unknown> | null
        if (!existing) return json({ error: 'api key not found' }, 404)
        const name = typeof body.name === 'string' ? body.name : String(existing.name || 'API Key')
        const expiresAt = body.expiresAt !== undefined ? (body.expiresAt ? String(body.expiresAt) : null) : existing.expiresAt
        db.prepare('UPDATE api_keys SET name = ?, expiresAt = ? WHERE id = ?').run(name, expiresAt, keyId)
        if (body.planId !== undefined) {
          try {
            db.prepare('UPDATE api_keys SET planId = ? WHERE id = ?').run(body.planId ? String(body.planId) : null, keyId)
          } catch {}
        }
        return json({ success: true, id: keyId, name, expiresAt })
      }

      if (!action && method === 'DELETE') {
        const res = db.prepare('DELETE FROM api_keys WHERE id = ?').run(keyId)
        if (res.changes === 0) return json({ error: 'api key not found' }, 404)
        return json({ success: true })
      }
    }

    // Settings (SQLite only)
    if (pathname === '/api/settings') {
      if (method === 'GET') {
        const all = { ...getAllSettings() }
        const hasPassword = Boolean(all.adminPasswordHash || all.adminPassword || process.env.ADMIN_PASSWORD)
        delete all.adminPasswordHash
        delete all.adminPassword
        delete all.authSessionToken
        delete all.currentPassword
        delete all.newPassword
        return json({
          customProvidersAllowed: true,
          requireLogin: false,
          hasPassword,
          ...all,
        })
      }
      if (method === 'PUT' || method === 'PATCH' || method === 'POST') {
        const body = await readBody(req)
        const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        if (typeof body.newPassword === 'string' && body.newPassword.length > 0) {
          if (body.newPassword.length < 4) {
            return json({ error: 'New password must be at least 4 characters' }, 400)
          }
          const all = getAllSettings()
          const storedHash = typeof all.adminPasswordHash === 'string' ? all.adminPasswordHash : ''
          const legacyPlain = typeof all.adminPassword === 'string' ? all.adminPassword : ''
          const curPw = String(body.currentPassword || '')
          if (storedHash) {
            const ok = await Bun.password.verify(curPw, storedHash)
            if (!ok) return json({ error: 'Current password is incorrect' }, 401)
          } else if (legacyPlain && curPw !== legacyPlain) {
            return json({ error: 'Current password is incorrect' }, 401)
          }
          const hashed = await Bun.password.hash(body.newPassword)
          upsert.run('adminPasswordHash', JSON.stringify(hashed))
          db.prepare('DELETE FROM settings WHERE key IN (?, ?, ?)').run('adminPassword', 'currentPassword', 'newPassword')
        }
        for (const [k, v] of Object.entries(body)) {
          if (k === 'currentPassword' || k === 'newPassword' || k === 'adminPassword' || k === 'adminPasswordHash' || k === 'authSessionToken') continue
          upsert.run(k, JSON.stringify(v))
        }
        const refreshed = { ...getAllSettings() }
        const hasPassword = Boolean(refreshed.adminPasswordHash || refreshed.adminPassword || process.env.ADMIN_PASSWORD)
        delete refreshed.adminPasswordHash
        delete refreshed.adminPassword
        delete refreshed.authSessionToken
        return json({ success: true, hasPassword, ...refreshed })
      }
    }

    // Disabled models persistence in SQLite
    if (pathname === '/api/models/disabled' && method === 'GET') {
      const all = getAllSettings()
      const disabled = (all.disabledModels as Record<string, string[]>) || {}
      return json({ disabledModels: disabled })
    }
    if (pathname.startsWith('/api/models/disabled/')) {
      const rest = pathname.slice('/api/models/disabled/'.length)
      const parts = rest.split('/')
      const provider = decodeURIComponent(parts[0] || '')
      const modelId = parts[1] ? decodeURIComponent(parts.slice(1).join('/')) : ''
      const all = getAllSettings()
      const disabled = { ...((all.disabledModels as Record<string, string[]>) || {}) }
      const current = new Set(disabled[provider] || [])

      if (method === 'POST' || method === 'PUT') {
        const body = await readBody(req)
        const m = String(body.model || body.modelId || modelId || '')
        if (m) current.add(m)
        disabled[provider] = Array.from(current)
        db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
          'disabledModels',
          JSON.stringify(disabled),
        )
        return json({ success: true, disabledModels: disabled })
      }
      if (method === 'DELETE') {
        if (modelId) current.delete(modelId)
        disabled[provider] = Array.from(current)
        db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
          'disabledModels',
          JSON.stringify(disabled),
        )
        return json({ success: true, disabledModels: disabled })
      }
    }

    // Live /models probing for provider-nodes & connections using SQLite credentials
    if (pathname === '/api/provider-nodes/discover-models' && method === 'POST') {
      const body = await readBody(req)
      let baseUrl = String(body.baseUrl || '').trim()
      let apiKey = String(body.apiKey || '').trim()
      const providerId = String(body.providerId || '').trim()
      const nodes = await ensureSeeded('provider-nodes')
      const matchedNode =
        nodes.find((n) => n.id === providerId || (baseUrl && String(n.baseUrl || '').trim() === baseUrl)) || null
      if (!baseUrl && matchedNode) baseUrl = String(matchedNode.baseUrl || '').trim()
      if (!apiKey && matchedNode) apiKey = String(matchedNode.apiKey || '').trim()
      if (!apiKey && baseUrl) {
        const conns = await ensureSeeded('connections')
        const matchedConn = conns.find((c) => c.provider === matchedNode?.id || c.provider === providerId)
        if (matchedConn?.apiKey) apiKey = String(matchedConn.apiKey).trim()
      }
      if (!baseUrl) {
        return json({ models: [], modelDetails: [], error: 'baseUrl is required' })
      }
      const probe = await probeUpstreamModelsLive(baseUrl, apiKey, body.customHeaders as Record<string, string> | undefined)
      return json(probe)
    }

    const providerModelsMatch = pathname.match(/^\/api\/providers\/([^/]+)\/models$/)
    if (providerModelsMatch && method === 'GET') {
      const connId = decodeURIComponent(providerModelsMatch[1])
      const conns = await ensureSeeded('connections')
      const conn = conns.find((c) => String(c.id) === connId)
      if (conn) {
        const nodes = await ensureSeeded('provider-nodes')
        const prov = String(conn.provider || '')
        const node = nodes.find(
          (n) =>
            String(n.id) === prov ||
            String(n.prefix || '').toLowerCase() === prov.toLowerCase() ||
            String(n.name || '').toLowerCase() === prov.toLowerCase()
        )
        const baseUrl = String(conn.baseUrl || node?.baseUrl || '').trim()
        const apiKey = String(conn.apiKey || node?.apiKey || '').trim()
        if (baseUrl) {
          const probe = await probeUpstreamModelsLive(baseUrl, apiKey)
          return json({
            connectionId: connId,
            provider: prov,
            models: probe.modelDetails.map((d) => ({
              id: d.id,
              name: d.id,
              ...(d.aliases?.length ? { aliases: d.aliases } : {}),
              ...(d.contextWindow > 0 ? { context_length: d.contextWindow, contextWindow: d.contextWindow } : {}),
              ...(d.maxOutput > 0 ? { max_completion_tokens: d.maxOutput, maxOutput: d.maxOutput } : {}),
              ...(d.inputPrice > 0 ? { inputPrice: d.inputPrice } : {}),
              ...(d.cachePrice > 0 ? { cachePrice: d.cachePrice } : {}),
              ...(d.outputPrice > 0 ? { outputPrice: d.outputPrice } : {}),
              ...(d.priceLabel ? { priceLabel: d.priceLabel } : {}),
              ...(d.quotaMultiplier > 0 ? { quotaMultiplier: d.quotaMultiplier } : {}),
            })),
          })
        }
      }
    }

    // Persist Pipe Models / Model Curation settings in SQLite + WAL
    if (pathname === '/api/models/curation') {
      const curationKey = (pid: string, mid: string) => `${pid.trim().toLowerCase()}::${mid.trim().toLowerCase()}`
      const ensureCustomFields = (m: Record<string, unknown>) => {
        const mid = String(m.originalModelId || '').trim()
        if (!String(m.customName || '').trim()) {
          m.customName = String(m.displayName || '').trim() || mid
        }
        if (!String(m.customAlias || '').trim()) {
          m.customAlias = mid
        }
        const origCtx = Number(m.origContextWindow ?? m.contextWindow) || 0
        if (!(Number(m.customContextWindow) > 0) && origCtx > 0) {
          m.customContextWindow = origCtx
        }
        const origMaxIn = Number(m.maxInputTokens) || 0
        if (!(Number(m.customMaxInputTokens) > 0) && origMaxIn > 0) {
          m.customMaxInputTokens = origMaxIn
        }
        const origCacheCtx = Number(m.maxCacheTokens) > 0 ? Number(m.maxCacheTokens) : origCtx
        if (!(Number(m.customCacheContext) > 0) && origCacheCtx > 0) {
          m.customCacheContext = origCacheCtx
        }
        const origMaxOut = Number(m.maxOutputTokens) || 0
        if (!(Number(m.customMaxOutputTokens) > 0) && origMaxOut > 0) {
          m.customMaxOutputTokens = origMaxOut
        }
        return m
      }
      const loadCuration = async () => {
        const existing = db
          .query('SELECT data FROM resources WHERE collection = ? ORDER BY sortOrder ASC, updatedAt DESC')
          .all('curation-models') as Array<{ data: string }>
        return existing.map((r) => ensureCustomFields(JSON.parse(r.data) as Record<string, unknown>))
      }
      const getProviders = (models: Array<Record<string, unknown>>) => {
        const seen = new Set<string>()
        for (const m of models) {
          const pid = String(m.providerId || '').trim()
          if (pid) seen.add(pid)
        }
        return Array.from(seen)
      }

      if (method === 'GET') {
        const models = await loadCuration()
        return json({ providers: getProviders(models), models })
      }
      if (method === 'POST') {
        const body = await readBody(req)
        const action = String(body.action || '')
        if (action === 'test') {
          const pid = String(body.providerId || '').trim()
          const mid = String(body.originalModelId || '').trim()
          const live = await probeModelChatLive(pid, mid, typeof body.prompt === 'string' ? body.prompt : undefined)
          return json(live)
        }

        const models = await loadCuration()
        const now = new Date().toISOString()
        const upsert = db.prepare('INSERT OR REPLACE INTO resources (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)')

        if (action === 'setAllActive') {
          const active = Boolean(body.isActive)
          models.forEach((m, idx) => {
            m.isActive = active
            m.updatedAt = now
            const id = String(m.id || curationKey(String(m.providerId || ''), String(m.originalModelId || '')))
            upsert.run('curation-models', id, JSON.stringify({ ...m, id }), idx, now)
          })
          return json({ ok: true, success: true, providers: getProviders(models), models })
        }

        const pid = String(body.providerId || '').trim()
        const mid = String(body.originalModelId || '').trim()
        const targetId = curationKey(pid, mid)
        let targetIdx = models.findIndex(
          (m) =>
            String(m.providerId || '').trim().toLowerCase() === pid.toLowerCase() &&
            String(m.originalModelId || '').trim().toLowerCase() === mid.toLowerCase(),
        )
        let target = targetIdx >= 0 ? models[targetIdx] : null
        if (!target && pid && mid && (action === 'save' || action === 'setActive' || action === 'setFree')) {
          target = {
            id: targetId,
            providerId: pid,
            providerName: pid,
            originalModelId: mid,
            displayName: mid,
            customName: typeof body.customName === 'string' ? body.customName : '',
            customAlias: typeof body.customAlias === 'string' ? body.customAlias : '',
            contextWindow: 0,
            inputPrice: 0,
            cachePrice: 0,
            outputPrice: 0,
            isActive: true,
            isFree: true,
          }
          targetIdx = models.length
          models.push(target)
        }

        if (target) {
          const prevAlias = String(target.customAlias || '').trim()
          if (action === 'setActive' && typeof body.isActive === 'boolean') {
            target.isActive = body.isActive
          } else if (action === 'setFree' && typeof body.isFree === 'boolean') {
            target.isFree = body.isFree
          } else if (action === 'save') {
            if (target.origInputPrice === undefined) target.origInputPrice = target.inputPrice ?? 0
            if (target.origCachePrice === undefined) target.origCachePrice = target.cachePrice ?? 0
            if (target.origOutputPrice === undefined) target.origOutputPrice = target.outputPrice ?? 0
            if (target.origContextWindow === undefined) target.origContextWindow = target.contextWindow ?? 0
            if (typeof body.customName === 'string' && body.customName.trim()) {
              target.customName = body.customName.trim()
            } else if (!String(target.customName || '').trim()) {
              target.customName = String(target.displayName || '').trim() || mid
            }
            if (typeof body.customAlias === 'string' && body.customAlias.trim()) {
              target.customAlias = body.customAlias.trim()
            } else if (!String(target.customAlias || '').trim()) {
              target.customAlias = mid
            }
            if (body.contextWindow !== undefined) target.contextWindow = Number(body.contextWindow) || 0
            if (body.customContextWindow !== undefined) target.customContextWindow = Number(body.customContextWindow) || 0
            if (body.maxInputTokens !== undefined) target.maxInputTokens = Number(body.maxInputTokens) || 0
            if (body.customMaxInputTokens !== undefined) target.customMaxInputTokens = Number(body.customMaxInputTokens) || 0
            if (body.maxCacheTokens !== undefined) target.maxCacheTokens = Number(body.maxCacheTokens) || 0
            if (body.customCacheContext !== undefined) target.customCacheContext = Number(body.customCacheContext) || 0
            if (body.maxOutputTokens !== undefined) target.maxOutputTokens = Number(body.maxOutputTokens) || 0
            if (body.customMaxOutputTokens !== undefined) target.customMaxOutputTokens = Number(body.customMaxOutputTokens) || 0
            if (body.inputPrice !== undefined) target.inputPrice = Number(body.inputPrice) || 0
            if (body.cachePrice !== undefined) target.cachePrice = Number(body.cachePrice) || 0
            if (body.outputPrice !== undefined) target.outputPrice = Number(body.outputPrice) || 0
            if (typeof body.isActive === 'boolean') target.isActive = body.isActive
            target.isFree = (Number(target.inputPrice) || 0) === 0 && (Number(target.outputPrice) || 0) === 0
          }
          target.updatedAt = now
          ensureCustomFields(target)
          upsert.run('curation-models', targetId, JSON.stringify({ ...target, id: targetId }), targetIdx >= 0 ? targetIdx : 0, now)

          if (action === 'save') {
            const newAlias = String(target.customAlias || '').trim()
            const newName = String(target.customName || '').trim()
            const canonicalTarget = pid.toLowerCase() === 'combo' ? mid : `${pid}/${mid}`
            const matchKeys = new Set(
              [prevAlias, canonicalTarget, mid]
                .map((s) => s.trim().toLowerCase())
                .filter(Boolean),
            )

            // Propagate updated alias/model reference to Plans
            const planRows = db
              .query('SELECT id, data, sortOrder FROM resources WHERE collection = ?')
              .all('plans') as Array<{ id: string; data: string; sortOrder: number }>
            for (const row of planRows) {
              const plan = JSON.parse(row.data) as Record<string, unknown>
              let changed = false
              if (Array.isArray(plan.allowedModels) && newAlias) {
                const updatedAllowed: string[] = []
                const seenAllowed = new Set<string>()
                for (const entry of plan.allowedModels) {
                  const s = String(entry || '').trim()
                  const nextVal = matchKeys.has(s.toLowerCase()) ? newAlias : s
                  if (nextVal !== s) changed = true
                  if (nextVal && !seenAllowed.has(nextVal.toLowerCase())) {
                    seenAllowed.add(nextVal.toLowerCase())
                    updatedAllowed.push(nextVal)
                  }
                }
                if (changed) plan.allowedModels = updatedAllowed
              }
              if (Array.isArray(plan.modelRules) && newAlias) {
                plan.modelRules = plan.modelRules.map((rule) => {
                  if (!rule || typeof rule !== 'object') return rule
                  const r = rule as Record<string, unknown>
                  const mStr = String(r.model || '').trim()
                  if (matchKeys.has(mStr.toLowerCase()) && mStr !== newAlias) {
                    changed = true
                    return { ...r, model: newAlias }
                  }
                  return r
                })
              }
              if (changed) {
                plan.updatedAt = now
                upsert.run('plans', row.id, JSON.stringify(plan), row.sortOrder ?? 0, now)
              }
            }

            // Propagate updated customName to Limits
            const limitRows = db
              .query('SELECT id, data, sortOrder FROM resources WHERE collection = ?')
              .all('limits') as Array<{ id: string; data: string; sortOrder: number }>
            for (const row of limitRows) {
              const lim = JSON.parse(row.data) as Record<string, unknown>
              const tid = String(lim.targetId || '').trim().toLowerCase()
              if (matchKeys.has(tid) && newName && String(lim.targetName || '') !== newName) {
                lim.targetName = newName
                lim.updatedAt = now
                upsert.run('limits', row.id, JSON.stringify(lim), row.sortOrder ?? 0, now)
              }
            }

            // Propagate updated alias to API Keys allowedModels
            if (newAlias) {
              const keyRows = db
                .query('SELECT id, allowedModels FROM api_keys WHERE allowedModels IS NOT NULL')
                .all() as Array<{ id: string; allowedModels: string }>
              const updateKey = db.prepare('UPDATE api_keys SET allowedModels = ? WHERE id = ?')
              for (const kr of keyRows) {
                try {
                  const arr = JSON.parse(kr.allowedModels) as unknown
                  if (!Array.isArray(arr)) continue
                  let keyChanged = false
                  const nextArr = arr.map((entry) => {
                    const s = String(entry || '').trim()
                    if (matchKeys.has(s.toLowerCase()) && s !== newAlias) {
                      keyChanged = true
                      return newAlias
                    }
                    return s
                  })
                  if (keyChanged) {
                    updateKey.run(JSON.stringify(nextArr), kr.id)
                  }
                } catch {}
              }
            }
          }
        }
        return json({ ok: true, success: true, providers: getProviders(models), models })
      }
    }

    // Persist limit policy upserts, toggles, and refills in SQLite + WAL
    if (pathname === '/api/limits' && method === 'POST') {
      const limits = await ensureSeeded('limits', '/api/limits', 'limits')
      const body = await readBody(req)
      const now = new Date().toISOString()
      const explicitId = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : ''
      const targetType = String(body.targetType || '').toLowerCase()
      const targetId = String(body.targetId || '').toLowerCase()
      const userId = String(body.userId || '').toLowerCase()
      const matched = explicitId
        ? limits.find((l) => String(l.id || '') === explicitId)
        : limits.find(
            (l) =>
              String(l.targetType || '').toLowerCase() === targetType &&
              String(l.targetId || '').toLowerCase() === targetId &&
              String(l.userId || '').toLowerCase() === userId,
          )
      const id = explicitId || (matched ? String(matched.id) : `limits-${Date.now()}`)
      const item = { ...(matched || {}), ...body, id, createdAt: matched?.createdAt || body.createdAt || now, updatedAt: now }
      db.prepare('INSERT OR REPLACE INTO resources (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)').run(
        'limits',
        id,
        JSON.stringify(item),
        0,
        now,
      )
      return json({ ok: true, success: true, limit: item })
    }
    if (pathname === '/api/limits/toggle' && method === 'POST') {
      const limits = await ensureSeeded('limits', '/api/limits', 'limits')
      const body = await readBody(req)
      const id = String(body.id || '')
      const target = limits.find((l) => String(l.id || '') === id)
      if (target) {
        const now = new Date().toISOString()
        target.isActive = Boolean(body.isActive)
        target.updatedAt = now
        db.prepare('INSERT OR REPLACE INTO resources (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)').run(
          'limits',
          id,
          JSON.stringify(target),
          0,
          now,
        )
      }
      return json({ ok: true })
    }

    if (pathname === '/api/limits/refill' && method === 'POST') {
      const limits = await ensureSeeded('limits', '/api/limits', 'limits')
      const body = await readBody(req)
      const id = String(body.id || '')
      const targetType = String(body.targetType || '').toLowerCase()
      const targetId = String(body.targetId || '').toLowerCase()
      const add = Number(body.tokensToAdd) || 0
      const target = id
        ? limits.find((l) => String(l.id || '') === id)
        : limits.find(
            (l) => String(l.targetType || '').toLowerCase() === targetType && String(l.targetId || '').toLowerCase() === targetId,
          )
      if (target) {
        const now = new Date().toISOString()
        const tid = String(target.id || '')
        target.totalTokenPool = (Number(target.totalTokenPool) || 0) + add
        target.updatedAt = now
        db.prepare('INSERT OR REPLACE INTO resources (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)').run(
          'limits',
          tid,
          JSON.stringify(target),
          0,
          now,
        )
      }
      return json({ ok: true })
    }

    // Persist Model Aliases & Auto-Disable in SQLite settings
    if (pathname === '/api/models/alias') {
      const all = getAllSettings()
      const aliases = { ...((all.modelAliases as Record<string, string>) || {}) }
      if (method === 'GET') {
        return json({ aliases })
      }
      if (method === 'PUT' || method === 'POST') {
        const body = await readBody(req)
        const model = String(body.model || '').trim()
        const alias = String(body.alias || '').trim()
        if (alias && model) {
          aliases[alias] = model
          db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
            'modelAliases',
            JSON.stringify(aliases),
          )
        }
        return json({ success: true, aliases })
      }
      if (method === 'DELETE') {
        const alias = url.searchParams.get('alias') || ''
        if (alias) {
          delete aliases[alias]
          db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
            'modelAliases',
            JSON.stringify(aliases),
          )
        }
        return json({ success: true, aliases })
      }
    }

    if (pathname === '/api/models/auto-disable') {
      const all = getAllSettings()
      if (method === 'GET') {
        return json((all.autoDisableModels as Record<string, unknown>) || { enabled: false })
      }
      if (method === 'POST' || method === 'PUT') {
        const body = await readBody(req)
        db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
          'autoDisableModels',
          JSON.stringify(body),
        )
        return json({ success: true, ...body })
      }
    }

    // Persist Provider Header Overrides in SQLite settings
    if (pathname.startsWith('/api/providers/') && pathname.endsWith('/overrides')) {
      const providerId = decodeURIComponent(pathname.slice('/api/providers/'.length, -'/overrides'.length))
      const all = getAllSettings()
      const allOverrides = { ...((all.providerOverrides as Record<string, Record<string, string>>) || {}) }
      if (method === 'GET') {
        const storedHeaders = allOverrides[providerId] ?? {}
        return json({
          provider: providerId,
          builtinHeaders: {},
          blockedHeaders: ['authorization', 'x-api-key', 'host', 'content-length'],
          headers: storedHeaders,
        })
      }
      if (method === 'PUT' || method === 'POST') {
        const body = await readBody(req)
        const headers = (body.headers && typeof body.headers === 'object' ? body.headers : {}) as Record<string, string>
        allOverrides[providerId] = headers
        db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
          'providerOverrides',
          JSON.stringify(allOverrides),
        )
        return json({ provider: providerId, headers })
      }
    }

    // Persist Provider Node Limits & Quota Reset in SQLite resources
    if (pathname.startsWith('/api/provider-nodes/') && pathname.endsWith('/limits') && (method === 'PUT' || method === 'PATCH')) {
      const id = decodeURIComponent(pathname.slice('/api/provider-nodes/'.length, -'/limits'.length))
      const row = db.query('SELECT data, sortOrder FROM resources WHERE collection = ? AND id = ?').get('provider-nodes', id) as {
        data: string
        sortOrder: number
      } | null
      if (!row) return json({ error: 'provider node not found' }, 404)
      const existing = JSON.parse(row.data) as Record<string, unknown>
      const body = await readBody(req)
      const now = new Date().toISOString()
      const nextLimits = { ...((existing.limits as Record<string, unknown>) || {}), ...body }
      const updated = { ...existing, limits: nextLimits, updatedAt: now }
      db.prepare('UPDATE resources SET data = ?, updatedAt = ? WHERE collection = ? AND id = ?').run(
        JSON.stringify(updated),
        now,
        'provider-nodes',
        id,
      )
      return json({ status: 'ok', id, limits: nextLimits })
    }

    if (pathname.startsWith('/api/provider-nodes/') && pathname.endsWith('/quota/reset') && method === 'POST') {
      const id = decodeURIComponent(pathname.slice('/api/provider-nodes/'.length, -'/quota/reset'.length))
      const row = db.query('SELECT data FROM resources WHERE collection = ? AND id = ?').get('provider-nodes', id) as { data: string } | null
      if (!row) return json({ error: 'provider node not found' }, 404)
      const existing = JSON.parse(row.data) as Record<string, unknown>
      const now = new Date().toISOString()
      const nextResetId = (Number(existing.quotaResetId) || 0) + 1
      const limits = { ...((existing.limits as Record<string, unknown>) || {}), usedTokens: 0, usedRequests: 0 }
      const updated = { ...existing, quotaResetId: nextResetId, limits, updatedAt: now }
      db.prepare('UPDATE resources SET data = ?, updatedAt = ? WHERE collection = ? AND id = ?').run(
        JSON.stringify(updated),
        now,
        'provider-nodes',
        id,
      )
      return json({ status: 'ok', id, quotaResetId: nextResetId, limits })
    }

    // Persist Connection Reorder & Combo Reorder in SQLite
    if (pathname.startsWith('/api/connections/') && pathname.endsWith('/reorder') && method === 'POST') {
      const id = decodeURIComponent(pathname.slice('/api/connections/'.length, -'/reorder'.length))
      const body = await readBody(req)
      const direction = body.direction === 'up' ? 'up' : 'down'
      const connections = await ensureSeeded('connections', '/api/connections')
      const idx = connections.findIndex((c) => String(c.id || '') === id)
      if (idx >= 0) {
        const swapIdx = direction === 'up' ? idx - 1 : idx + 1
        if (swapIdx >= 0 && swapIdx < connections.length) {
          const tmp = connections[idx]
          connections[idx] = connections[swapIdx]
          connections[swapIdx] = tmp
        }
        const now = new Date().toISOString()
        const upd = db.prepare('INSERT OR REPLACE INTO resources (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)')
        db.transaction(() => {
          connections.forEach((c, i) => {
            const cid = String(c.id || `conn-${i + 1}`)
            c.priority = i + 1
            upd.run('connections', cid, JSON.stringify({ ...c, id: cid }), i, now)
          })
        })()
      }
      return json({ status: 'ok', id, connections })
    }

    if (pathname === '/api/combos/reorder' && method === 'POST') {
      const body = await readBody(req)
      const order = Array.isArray(body.order) ? body.order.map((x) => String(x)) : Array.isArray(body.ids) ? body.ids.map((x) => String(x)) : []
      const combos = await ensureSeeded('combos', '/api/combos', 'combos')
      const byId = new Map(combos.map((c) => [String(c.id || ''), c]))
      const reordered: Array<Record<string, unknown>> = []
      for (const id of order) {
        const item = byId.get(id)
        if (item) {
          reordered.push(item)
          byId.delete(id)
        }
      }
      for (const rest of byId.values()) reordered.push(rest)
      const now = new Date().toISOString()
      const upd = db.prepare('INSERT OR REPLACE INTO resources (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)')
      db.transaction(() => {
        reordered.forEach((c, i) => {
          const cid = String(c.id || `combo-${i + 1}`)
          upd.run('combos', cid, JSON.stringify({ ...c, id: cid }), i, now)
        })
      })()
      return json({ combos: reordered })
    }

    // Persist Guardrail Policies in SQLite resources
    if (pathname === '/api/guardrails/policies') {
      const policies = await ensureSeeded('guardrail-policies', '/api/guardrails/policies')
      if (method === 'GET') {
        const scope = url.searchParams.get('scope')
        const scopeId = url.searchParams.get('scopeId')
        const filtered = policies.filter((p) => {
          if (scope && String(p.scope || '') !== scope) return false
          if (scopeId !== null && String(p.scopeId || '') !== scopeId) return false
          return true
        })
        return json(filtered)
      }
      if (method === 'POST') {
        const body = await readBody(req)
        const now = new Date().toISOString()
        const id = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : `guard-${Date.now()}`
        const item = { ...body, id, enabled: body.enabled ?? true, createdAt: now, updatedAt: now }
        db.prepare('INSERT OR REPLACE INTO resources (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)').run(
          'guardrail-policies',
          id,
          JSON.stringify(item),
          0,
          now,
        )
        return json(item)
      }
    }
    if (pathname.startsWith('/api/guardrails/policies/')) {
      const id = decodeURIComponent(pathname.slice('/api/guardrails/policies/'.length))
      if (method === 'PUT' || method === 'PATCH') {
        const row = db.query('SELECT data FROM resources WHERE collection = ? AND id = ?').get('guardrail-policies', id) as { data: string } | null
        const existing = row ? (JSON.parse(row.data) as Record<string, unknown>) : { id }
        const body = await readBody(req)
        const now = new Date().toISOString()
        const updated = { ...existing, ...body, id, updatedAt: now }
        db.prepare('INSERT OR REPLACE INTO resources (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)').run(
          'guardrail-policies',
          id,
          JSON.stringify(updated),
          0,
          now,
        )
        return json(updated)
      }
      if (method === 'DELETE') {
        db.prepare('DELETE FROM resources WHERE collection = ? AND id = ?').run('guardrail-policies', id)
        return json({ status: 'ok', id })
      }
    }

    // Persist Jailbreak config, presets, models & excludes in SQLite
    if (pathname === '/api/jailbreak') {
      const all = getAllSettings()
      if (method === 'GET') {
        return json(all.jailbreakDoc || { prompt: '', geminiSafety: false, keywords: [], excludes: [] })
      }
      if (method === 'PUT' || method === 'POST') {
        const body = await readBody(req)
        db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
          'jailbreakDoc',
          JSON.stringify(body),
        )
        return json({ success: true })
      }
    }
    if (pathname === '/api/jailbreak/presets') {
      const presets = await ensureSeeded('jailbreak-presets', '/api/jailbreak/presets')
      if (method === 'GET') return json(presets)
      if (method === 'PUT' || method === 'POST') {
        const body = await readBody(req)
        const now = new Date().toISOString()
        const id = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : `jb-${Date.now()}`
        const item = { ...body, id, updatedAt: now }
        db.prepare('INSERT OR REPLACE INTO resources (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)').run(
          'jailbreak-presets',
          id,
          JSON.stringify(item),
          Number(body.order) || 0,
          now,
        )
        return json({ success: true, id, preset: item })
      }
    }
    if (pathname === '/api/jailbreak/presets/order' && method === 'PUT') {
      const body = await readBody(req)
      const order = Array.isArray(body.order) ? body.order.map((x) => String(x)) : []
      const presets = await ensureSeeded('jailbreak-presets', '/api/jailbreak/presets')
      const now = new Date().toISOString()
      const upd = db.prepare('UPDATE resources SET sortOrder = ?, updatedAt = ? WHERE collection = ? AND id = ?')
      db.transaction(() => {
        order.forEach((pid, idx) => upd.run(idx, now, 'jailbreak-presets', pid))
      })()
      return json({ ok: true, count: presets.length })
    }
    if (pathname.startsWith('/api/jailbreak/presets/') && pathname.endsWith('/duplicate') && method === 'POST') {
      const id = decodeURIComponent(pathname.slice('/api/jailbreak/presets/'.length, -'/duplicate'.length))
      const row = db.query('SELECT data FROM resources WHERE collection = ? AND id = ?').get('jailbreak-presets', id) as { data: string } | null
      if (!row) return json({ error: 'preset not found' }, 404)
      const orig = JSON.parse(row.data) as Record<string, unknown>
      const body = await readBody(req)
      const newId = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : `${id}-copy-${Date.now()}`
      const now = new Date().toISOString()
      const copy = { ...orig, id: newId, name: `${String(orig.name || id)} (Copy)`, updatedAt: now }
      db.prepare('INSERT OR REPLACE INTO resources (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)').run(
        'jailbreak-presets',
        newId,
        JSON.stringify(copy),
        0,
        now,
      )
      return json({ ok: true, preset: copy })
    }
    if (pathname.startsWith('/api/jailbreak/presets/') && method === 'DELETE') {
      const id = decodeURIComponent(pathname.slice('/api/jailbreak/presets/'.length))
      db.prepare('DELETE FROM resources WHERE collection = ? AND id = ?').run('jailbreak-presets', id)
      return json({ success: true })
    }
    if (pathname === '/api/jailbreak/models') {
      const all = getAllSettings()
      const map = { ...((all.jailbreakModels as Record<string, unknown>) || {}) }
      if (method === 'GET') return json(map)
      if (method === 'PUT' || method === 'POST') {
        const body = await readBody(req)
        const id = String(body.id || '').trim()
        if (id) {
          map[id] = { presetId: body.presetId, enabled: body.enabled ?? true }
          db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
            'jailbreakModels',
            JSON.stringify(map),
          )
        }
        return json({ success: true })
      }
      if (method === 'DELETE') {
        const body = await readBody(req)
        const id = String(body.id || '').trim()
        if (id) {
          delete map[id]
          db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
            'jailbreakModels',
            JSON.stringify(map),
          )
        }
        return json({ ok: true, id })
      }
    }
    if (pathname === '/api/jailbreak/excludes') {
      const all = getAllSettings()
      if (method === 'GET') {
        return json({ excludes: (all.jailbreakExcludes as unknown[]) || [] })
      }
      if (method === 'PUT' || method === 'POST') {
        const body = await readBody(req)
        const excludes = Array.isArray(body.excludes) ? body.excludes : []
        db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
          'jailbreakExcludes',
          JSON.stringify(excludes),
        )
        return json({ excludes })
      }
    }

    // Persist CLI tool settings & require-login & logo in SQLite settings
    if (pathname.startsWith('/api/cli-tools/') && pathname.endsWith('-settings')) {
      const tool = decodeURIComponent(pathname.slice('/api/cli-tools/'.length, -'-settings'.length))
      const profile = url.searchParams.get('profile') || 'default'
      const settingKey = tool === 'hermes' ? `cliToolSettings:hermes:${profile}` : `cliToolSettings:${tool}`
      const all = getAllSettings()
      if (method === 'GET') {
        return json(all[settingKey] || { configured: false, baseUrl: '', model: '', apiKey: '' })
      }
      if (method === 'POST' || method === 'PUT') {
        const body = await readBody(req)
        const prev = (all[settingKey] as Record<string, unknown>) || {}
        const merged = { ...prev, ...body, configured: true, updatedAt: new Date().toISOString() }
        db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
          settingKey,
          JSON.stringify(merged),
        )
        return json({ ok: true, success: true, ...merged })
      }
      if (method === 'DELETE') {
        db.prepare('DELETE FROM settings WHERE key = ?').run(settingKey)
        return json({ ok: true, success: true, configured: false })
      }
    }

    if (pathname === '/api/settings/require-login') {
      const all = getAllSettings()
      if (method === 'GET') {
        return json({
          requireLogin: Boolean(all.requireLogin),
          tunnelDashboardAccess: Boolean(all.tunnelDashboardAccess),
          authenticated: true,
        })
      }
      if (method === 'POST' || method === 'PUT') {
        const body = await readBody(req)
        db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
          'requireLogin',
          JSON.stringify(Boolean(body.requireLogin)),
        )
        return json({ success: true, requireLogin: Boolean(body.requireLogin) })
      }
    }

    if (pathname === '/api/proxy-ip/config') {
      const all = getAllSettings()
      const current = (all.proxyIpConfig && typeof all.proxyIpConfig === 'object' ? all.proxyIpConfig : {}) as Record<string, unknown>
      const defaultConfig = {
        proxyEnabled: Boolean(current.proxyEnabled),
        proxyPoolId: typeof current.proxyPoolId === 'string' ? current.proxyPoolId : '',
        proxyUrl: typeof current.proxyUrl === 'string' ? current.proxyUrl : '',
        proxyList: Array.isArray(current.proxyList)
          ? current.proxyList
              .filter((x) => x && typeof x === 'object' && typeof (x as Record<string, unknown>).url === 'string')
              .map((x) => {
                const item = x as Record<string, unknown>
                return {
                  url: String(item.url).trim(),
                  label: typeof item.label === 'string' ? item.label.trim() : '',
                  enabled: item.enabled !== false,
                }
              })
          : [],
        rotationStrategy:
          current.rotationStrategy === 'round-robin' || current.rotationStrategy === 'random'
            ? current.rotationStrategy
            : 'failover',
        rotationTrigger: current.rotationTrigger === 'every_request' ? 'every_request' : 'on_limit',
        rotationOrder:
          current.rotationOrder === 'sequential' || current.rotationOrder === 'random'
            ? current.rotationOrder
            : 'loop',
        fallbackConditions: Array.isArray(current.fallbackConditions)
          ? current.fallbackConditions.map(String)
          : ['429', '403', '401', '5xx', 'network'],
        proxyProviders: Array.isArray(current.proxyProviders) ? current.proxyProviders.map(String) : [],
        autoFallbackOnLimit: current.autoFallbackOnLimit !== false,
        autoRotateKeylessOn429: current.autoRotateKeylessOn429 !== false,
        keylessRouteTarget:
          current.keylessRouteTarget === 'both' || current.keylessRouteTarget === 'warp'
            ? current.keylessRouteTarget
            : 'proxy',
        warpEnabled: Boolean(current.warpEnabled),
        warpMode: typeof current.warpMode === 'string' ? current.warpMode : 'proxy',
        warpSocksUrl: typeof current.warpSocksUrl === 'string' ? current.warpSocksUrl : 'socks5://127.0.0.1:40000',
        warpLicenseKey: typeof current.warpLicenseKey === 'string' ? current.warpLicenseKey : '',
        warpAcceptTos: Boolean(current.warpAcceptTos),
        warpProviders: Array.isArray(current.warpProviders) ? current.warpProviders.map(String) : [],
      }
      if (method === 'GET') {
        return json(defaultConfig)
      }
      if (method === 'PUT' || method === 'POST') {
        const body = await readBody(req)
        const nextConfig = {
          proxyEnabled: body.proxyEnabled !== undefined ? Boolean(body.proxyEnabled) : defaultConfig.proxyEnabled,
          proxyPoolId: typeof body.proxyPoolId === 'string' ? body.proxyPoolId : defaultConfig.proxyPoolId,
          proxyUrl: typeof body.proxyUrl === 'string' ? body.proxyUrl.trim() : defaultConfig.proxyUrl,
          proxyList: Array.isArray(body.proxyList)
            ? body.proxyList
                .filter((x) => x && typeof x === 'object' && typeof (x as Record<string, unknown>).url === 'string')
                .map((x) => {
                  const item = x as Record<string, unknown>
                  return {
                    url: String(item.url).trim(),
                    label: typeof item.label === 'string' ? item.label.trim() : '',
                    enabled: item.enabled !== false,
                  }
                })
                .filter((x) => x.url.length > 0)
            : defaultConfig.proxyList,
          rotationStrategy:
            body.rotationStrategy === 'random' || body.rotationStrategy === 'failover' || body.rotationStrategy === 'round-robin'
              ? body.rotationStrategy
              : defaultConfig.rotationStrategy,
          rotationTrigger:
            body.rotationTrigger === 'every_request' || body.rotationTrigger === 'on_limit'
              ? body.rotationTrigger
              : defaultConfig.rotationTrigger,
          rotationOrder:
            body.rotationOrder === 'loop' || body.rotationOrder === 'sequential' || body.rotationOrder === 'random'
              ? body.rotationOrder
              : defaultConfig.rotationOrder,
          fallbackConditions: Array.isArray(body.fallbackConditions)
            ? body.fallbackConditions.map(String)
            : defaultConfig.fallbackConditions,
          proxyProviders: Array.isArray(body.proxyProviders) ? body.proxyProviders.map(String) : defaultConfig.proxyProviders,
          autoFallbackOnLimit:
            body.autoFallbackOnLimit !== undefined ? Boolean(body.autoFallbackOnLimit) : defaultConfig.autoFallbackOnLimit,
          autoRotateKeylessOn429:
            body.autoRotateKeylessOn429 !== undefined
              ? Boolean(body.autoRotateKeylessOn429)
              : defaultConfig.autoRotateKeylessOn429,
          keylessRouteTarget:
            body.keylessRouteTarget === 'proxy' || body.keylessRouteTarget === 'warp' || body.keylessRouteTarget === 'both'
              ? body.keylessRouteTarget
              : defaultConfig.keylessRouteTarget,
          warpEnabled: body.warpEnabled !== undefined ? Boolean(body.warpEnabled) : defaultConfig.warpEnabled,
          warpMode: typeof body.warpMode === 'string' ? body.warpMode : defaultConfig.warpMode,
          warpSocksUrl: typeof body.warpSocksUrl === 'string' ? body.warpSocksUrl.trim() : defaultConfig.warpSocksUrl,
          warpLicenseKey: typeof body.warpLicenseKey === 'string' ? body.warpLicenseKey.trim() : defaultConfig.warpLicenseKey,
          warpAcceptTos: body.warpAcceptTos !== undefined ? Boolean(body.warpAcceptTos) : defaultConfig.warpAcceptTos,
          warpProviders: Array.isArray(body.warpProviders) ? body.warpProviders.map(String) : defaultConfig.warpProviders,
        }
        db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
          'proxyIpConfig',
          JSON.stringify(nextConfig),
        )
        return json({ ok: true, ...nextConfig })
      }
    }

    if (pathname === '/api/proxy-ip/warp/status' && method === 'GET') {
      const st = getWarpCliStatus()
      if (url.searchParams.get('withIp') === '1' && st.connected) {
        const all = getAllSettings()
        const cfg = (all.proxyIpConfig && typeof all.proxyIpConfig === 'object' ? all.proxyIpConfig : {}) as Record<string, unknown>
        const exitIp = await getWarpExitIp(cfg)
        return json({ ...st, exitIp })
      }
      return json(st)
    }

    if (pathname === '/api/proxy-ip/warp/install' && method === 'POST') {
      const current = getWarpCliStatus()
      if (current.installed) {
        return json({ ok: true, alreadyInstalled: true, ...current })
      }
      const installCmd =
        'curl -fsSL https://pkg.cloudflareclient.com/pubkey.gpg | sudo gpg --yes --dearmor --output /usr/share/keyrings/cloudflare-warp-archive-keyring.gpg && echo "deb [signed-by=/usr/share/keyrings/cloudflare-warp-archive-keyring.gpg] https://pkg.cloudflareclient.com/ $(lsb_release -cs) main" | sudo tee /etc/apt/sources.list.d/cloudflare-client.list && sudo apt-get update && sudo apt-get install -y cloudflare-warp'
      try {
        const sudoCheck = Bun.spawnSync(['sudo', '-n', 'true'], { stdout: 'pipe', stderr: 'pipe' })
        if (sudoCheck.exitCode !== 0) {
          return json(
            {
              ok: false,
              installed: false,
              needsSudo: true,
              command: installCmd,
              error: 'Root/sudo permission required to install cloudflare-warp. Run the command below in terminal.',
            },
            200,
          )
        }
        const res = Bun.spawnSync(['bash', '-lc', installCmd], { stdout: 'pipe', stderr: 'pipe' })
        const updated = getWarpCliStatus()
        if (res.exitCode !== 0 && !updated.installed) {
          return json({
            ok: false,
            installed: false,
            needsSudo: false,
            command: installCmd,
            error: new TextDecoder().decode(res.stderr).trim() || 'WARP CLI install failed',
          })
        }
        return json({ ok: true, ...updated })
      } catch (err) {
        return json({
          ok: false,
          installed: false,
          command: installCmd,
          error: err instanceof Error ? err.message : 'Install failed',
        })
      }
    }

    if (pathname === '/api/proxy-ip/warp/connect' && method === 'POST') {
      const status = getWarpCliStatus()
      if (!status.installed || !status.path) {
        return json({ ok: false, error: 'warp-cli is not installed' }, 400)
      }
      const all = getAllSettings()
      const cfg = (all.proxyIpConfig && typeof all.proxyIpConfig === 'object' ? all.proxyIpConfig : {}) as Record<string, unknown>
      const acceptTos = Boolean(cfg.warpAcceptTos)
      if (!acceptTos) {
        return json({
          ok: false,
          error: 'Please accept Cloudflare WARP Terms of Service & Policy in the UI before connecting.',
          ...status,
        })
      }
      const regShow = runWarpCli(status.path, ['registration', 'show'], true)
      if (regShow.exitCode !== 0) {
        let regNew = runWarpCli(status.path, ['registration', 'new'], true)
        if (regNew.exitCode !== 0) {
          const regErr = (new TextDecoder().decode(regNew.stderr) || new TextDecoder().decode(regNew.stdout)).trim()
          if (/old registration|registration delete/i.test(regErr)) {
            runWarpCli(status.path, ['registration', 'delete'], true)
            regNew = runWarpCli(status.path, ['registration', 'new'], true)
          }
        }
        if (regNew.exitCode !== 0) {
          const finalErr = (new TextDecoder().decode(regNew.stderr) || new TextDecoder().decode(regNew.stdout)).trim()
          return json({
            ok: false,
            error: finalErr || 'WARP registration failed',
            ...getWarpCliStatus(),
          })
        }
      }
      if (typeof cfg.warpLicenseKey === 'string' && cfg.warpLicenseKey.trim()) {
        runWarpCli(status.path, ['registration', 'license', cfg.warpLicenseKey.trim()], true)
      }
      const changed = applyWarpModeAndPort(status.path, cfg)
      if (changed) {
        await Bun.sleep(600)
      }
      const conn = runWarpCli(status.path, ['connect'], true)
      if (conn.exitCode === 0) {
        await Bun.sleep(600)
      }
      let next = getWarpCliStatus()
      if (conn.exitCode === 0) {
        for (let i = 0; i < 8 && !next.connected && (next.connecting || i < 2); i += 1) {
          await Bun.sleep(500)
          next = getWarpCliStatus()
        }
      }
      const exitIp = next.connected ? await getWarpExitIp(cfg) : null
      return json({
        ok: conn.exitCode === 0,
        exitIp,
        error: conn.exitCode !== 0 ? (new TextDecoder().decode(conn.stderr) || new TextDecoder().decode(conn.stdout)).trim() : undefined,
        ...next,
      })
    }

    if (pathname === '/api/proxy-ip/warp/disconnect' && method === 'POST') {
      const status = getWarpCliStatus()
      if (!status.installed || !status.path) {
        return json({ ok: false, error: 'warp-cli is not installed' }, 400)
      }
      const all = getAllSettings()
      const cfg = (all.proxyIpConfig && typeof all.proxyIpConfig === 'object' ? all.proxyIpConfig : {}) as Record<string, unknown>
      const disconn = runWarpCli(status.path, ['disconnect'], Boolean(cfg.warpAcceptTos))
      const next = getWarpCliStatus()
      return json({
        ok: disconn.exitCode === 0,
        error: disconn.exitCode !== 0 ? (new TextDecoder().decode(disconn.stderr) || new TextDecoder().decode(disconn.stdout)).trim() : undefined,
        ...next,
      })
    }

    if (pathname === '/api/proxy-ip/warp/rotate' && method === 'POST') {
      const status = getWarpCliStatus()
      if (!status.installed || !status.path) {
        return json({ ok: false, error: 'warp-cli is not installed' }, 400)
      }
      const all = getAllSettings()
      const cfg = (all.proxyIpConfig && typeof all.proxyIpConfig === 'object' ? all.proxyIpConfig : {}) as Record<string, unknown>
      const acceptTos = Boolean(cfg.warpAcceptTos)
      if (!acceptTos) {
        return json({
          ok: false,
          error: 'Please accept Cloudflare WARP Terms of Service & Policy in the UI before rotating.',
          ...status,
        })
      }
      const oldIp = status.connected ? await getWarpExitIp(cfg) : null
      runWarpCli(status.path, ['disconnect'], true)
      await Bun.sleep(500)
      const changed = applyWarpModeAndPort(status.path, cfg)
      if (changed) {
        await Bun.sleep(600)
      }
      const conn = runWarpCli(status.path, ['connect'], true)
      if (conn.exitCode === 0) {
        await Bun.sleep(1000)
      }
      const newIp = conn.exitCode === 0 ? await getWarpExitIp(cfg) : null
      return json({
        ok: conn.exitCode === 0,
        oldIp,
        newIp,
        exitIp: newIp,
        error: conn.exitCode !== 0 ? (new TextDecoder().decode(conn.stderr) || new TextDecoder().decode(conn.stdout)).trim() : undefined,
        ...getWarpCliStatus(),
      })
    }

    if (pathname.startsWith('/api/proxy-ip/resolve/') && method === 'GET') {
      const providerId = decodeURIComponent(pathname.slice('/api/proxy-ip/resolve/'.length))
      return json({ providerId, ...resolveProviderProxyUrls(providerId) })
    }

    if (pathname.startsWith('/api/plans/') && pathname.endsWith('/keys') && method === 'GET') {
      const planId = decodeURIComponent(pathname.slice('/api/plans/'.length, -'/keys'.length))
      const keys = db.query('SELECT * FROM api_keys WHERE planId = ? ORDER BY createdAt DESC').all(planId)
      return json({ keys })
    }

    // Persist all core resource collections in SQLite + WAL
    const collections = [
      { collection: 'connections', basePath: '/api/connections', itemKey: 'connection' },
      { collection: 'provider-nodes', basePath: '/api/provider-nodes', wrapKey: 'nodes', itemKey: 'node' },
      { collection: 'combos', basePath: '/api/combos', wrapKey: 'combos', itemKey: 'combo' },
      { collection: 'plans', basePath: '/api/plans', wrapKey: 'plans' },
      { collection: 'proxy-pools', basePath: '/api/proxy-pools', wrapKey: 'proxyPools', itemKey: 'proxyPool' },
      { collection: 'custom-models', basePath: '/api/models/custom', wrapKey: 'models', itemKey: 'model' },
      { collection: 'limits', basePath: '/api/limits', wrapKey: 'limits', itemKey: 'limit' },
      { collection: 'websites', basePath: '/api/websites', wrapKey: 'websites', itemKey: 'website' },
    ]
    for (const cfg of collections) {
      const res = await handleCollection(req, url, cfg)
      if (res) return res
    }

    // Auth Login / Logout / Status / Change Password (SQLite settings with Bun.password hashing & 30-min session)
    const SESSION_TTL_SECONDS = 30 * 60
    const SESSION_TTL_MS = SESSION_TTL_SECONDS * 1000

    if (pathname === '/api/auth/login' && method === 'POST') {
      const body = await readBody(req)
      const all = getAllSettings()
      const storedHash = typeof all.adminPasswordHash === 'string' ? all.adminPasswordHash : ''
      const legacyPlain = typeof all.adminPassword === 'string' ? all.adminPassword : ''
      const envPlain = process.env.ADMIN_PASSWORD || ''
      const password = String(body.password || '')
      const newPassword = typeof body.newPassword === 'string' ? body.newPassword : ''

      const verifyPw = async (candidate: string): Promise<boolean> => {
        if (storedHash) return await Bun.password.verify(candidate, storedHash)
        if (legacyPlain) return candidate === legacyPlain
        if (envPlain) return candidate === envPlain
        return true
      }

      const hasPassword = Boolean(storedHash || legacyPlain || envPlain)
      if (hasPassword && !(await verifyPw(password))) {
        return json({ error: 'Invalid password' }, 401)
      }
      if (newPassword) {
        if (newPassword.length < 4) {
          return json({ error: 'New password must be at least 4 characters' }, 400)
        }
        const hashed = await Bun.password.hash(newPassword)
        db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('adminPasswordHash', JSON.stringify(hashed))
        db.prepare('DELETE FROM settings WHERE key IN (?, ?, ?)').run('adminPassword', 'currentPassword', 'newPassword')
        db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('requireLogin', JSON.stringify(true))
      } else if (legacyPlain && password === legacyPlain) {
        const hashed = await Bun.password.hash(password)
        db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('adminPasswordHash', JSON.stringify(hashed))
        db.prepare('DELETE FROM settings WHERE key = ?').run('adminPassword')
      }

      const token = `sess-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`
      const expiresAt = Date.now() + SESSION_TTL_MS
      db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
        'authSession',
        JSON.stringify({ token, expiresAt }),
      )
      return new Response(JSON.stringify({ success: true, ok: true, authenticated: true, token, expiresAt }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Set-Cookie': `fr_session=${token}; Path=/; Max-Age=${SESSION_TTL_SECONDS}; HttpOnly; SameSite=Lax`,
          'Access-Control-Allow-Origin': '*',
        },
      })
    }
    if (pathname === '/api/auth/change-password' && method === 'POST') {
      const body = await readBody(req)
      const all = getAllSettings()
      const storedHash = typeof all.adminPasswordHash === 'string' ? all.adminPasswordHash : ''
      const legacyPlain = typeof all.adminPassword === 'string' ? all.adminPassword : ''
      const currentPassword = String(body.currentPassword || '')
      const newPassword = String(body.newPassword || '')
      if (!newPassword || newPassword.length < 4) {
        return json({ error: 'New password must be at least 4 characters' }, 400)
      }
      if (storedHash) {
        const ok = await Bun.password.verify(currentPassword, storedHash)
        if (!ok) return json({ error: 'Current password is incorrect' }, 401)
      } else if (legacyPlain && currentPassword !== legacyPlain) {
        return json({ error: 'Current password is incorrect' }, 401)
      }
      const hashed = await Bun.password.hash(newPassword)
      db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('adminPasswordHash', JSON.stringify(hashed))
      db.prepare('DELETE FROM settings WHERE key IN (?, ?, ?)').run('adminPassword', 'currentPassword', 'newPassword')
      return json({ success: true, ok: true })
    }
    if (pathname === '/api/auth/logout' && method === 'POST') {
      db.prepare('DELETE FROM settings WHERE key IN (?, ?)').run('authSession', 'authSessionToken')
      return new Response(JSON.stringify({ ok: true, authenticated: false }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Set-Cookie': 'fr_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax',
          'Access-Control-Allow-Origin': '*',
        },
      })
    }
    if (pathname === '/api/auth/status') {
      const all = getAllSettings()
      const hasPassword = Boolean(all.adminPasswordHash || all.adminPassword || process.env.ADMIN_PASSWORD)
      const cookie = req.headers.get('cookie') || ''
      const sess = all.authSession as { token?: string; expiresAt?: number } | undefined
      const sessionValid =
        Boolean(sess?.token) &&
        typeof sess?.expiresAt === 'number' &&
        sess.expiresAt > Date.now() &&
        cookie.includes(`fr_session=${sess.token}`)
      return json({
        authenticated: sessionValid,
        requireLogin: true,
        hasPassword,
        defaultPasswordActive: false,
        authMode: 'password',
        sessionExpiresAt: sessionValid ? sess?.expiresAt : null,
      })
    }

    // Live Provider & Model Tests (using SQLite provider-nodes & connections)
    if (pathname.startsWith('/api/providers/') && pathname.endsWith('/test') && method === 'POST') {
      const id = decodeURIComponent(pathname.slice('/api/providers/'.length, -'/test'.length))
      const conns = await ensureSeeded('connections')
      const nodes = await ensureSeeded('provider-nodes')
      const conn = conns.find((c) => String(c.id || '') === id)
      const node = nodes.find((n) => String(n.id || '') === id || (conn && String(n.id || '') === String(conn.provider || '')))
      const baseUrl = String(conn?.baseUrl || node?.baseUrl || '').trim()
      const apiKey = String(conn?.apiKey || node?.apiKey || '').trim()
      if (!baseUrl) {
        return json({ valid: false, id, error: 'No baseUrl configured for this provider' }, 400)
      }
      const probe = await probeUpstreamModelsLive(
        baseUrl,
        apiKey,
        (node?.customHeaders as Record<string, string>) || undefined,
        String(conn?.provider || node?.id || id),
      )
      return json({
        valid: !probe.error,
        id,
        latencyMs: probe.latencyMs,
        statusCode: probe.statusCode,
        modelCount: probe.models.length,
        ...(probe.error ? { error: probe.error } : {}),
      })
    }
    if (pathname === '/api/models/test' && method === 'POST') {
      const body = await readBody(req)
      const fullModel = String(body.model || '').trim()
      const slash = fullModel.indexOf('/')
      const providerId = slash > 0 ? fullModel.slice(0, slash) : ''
      const modelId = slash > 0 ? fullModel.slice(slash + 1) : fullModel
      const live = await probeModelChatLive(providerId, modelId, typeof body.message === 'string' ? body.message : undefined)
      return json(live)
    }

    // Pure SQLite / local endpoints (no mock upstream fallback)
    if (pathname === '/api/version') {
      return json({ version: APP_VERSION, backend: 'bun-sqlite' })
    }
    if (pathname === '/api/changelog') {
      return json({ changelog: '# FinalRouter\n\n- SQLite + WAL persistence enabled for all routes.\n' })
    }
    if (pathname === '/api/settings/database/stats') {
      let databaseSizeBytes = 0
      let reclaimableBytes = 0
      try {
        databaseSizeBytes = statSync(DB_PATH).size
      } catch {}
      const usageCount = (db.query('SELECT COUNT(*) as cnt FROM usage_logs').get() as { cnt: number }).cnt
      const cacheCount = (db.query('SELECT COUNT(*) as cnt FROM cache_entries').get() as { cnt: number }).cnt
      return json({ databaseSizeBytes, reclaimableBytes, dbPath: DB_PATH, journalMode, usageCount, cacheCount })
    }
    if (pathname === '/api/settings/database/vacuum' && method === 'POST') {
      db.exec('VACUUM;')
      let databaseSizeBytes = 0
      try {
        databaseSizeBytes = statSync(DB_PATH).size
      } catch {}
      return json({ success: true, databaseSizeBytes, reclaimableBytes: 0 })
    }
    if ((pathname === '/api/settings/database/prune' || pathname === '/api/settings/database/prune-usage') && method === 'POST') {
      const body = await readBody(req).catch(() => ({}))
      const days = Number((body as Record<string, unknown>).days || url.searchParams.get('days') || 30)
      const dryRun = url.searchParams.get('dryRun') === '1'
      const cutoff = new Date(Date.now() - Math.max(1, days) * 86_400_000).toISOString()
      const cntRow = db.query('SELECT COUNT(*) as cnt FROM usage_logs WHERE createdAt < ?').get(cutoff) as { cnt: number }
      if (!dryRun && cntRow.cnt > 0) {
        db.prepare('DELETE FROM usage_logs WHERE createdAt < ?').run(cutoff)
      }
      return json({ success: true, pruned: cntRow.cnt, deleted: dryRun ? 0 : cntRow.cnt, dryRun })
    }
    if (pathname === '/api/guardrails/logs') {
      const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit') || 100)))
      const rows = db
        .query('SELECT data FROM resources WHERE collection = ? ORDER BY updatedAt DESC LIMIT ?')
        .all('guardrail-logs', limit) as Array<{ data: string }>
      return json(rows.map((r) => JSON.parse(r.data)))
    }
    if (pathname === '/api/jailbreak/models/catalog') {
      const models = await ensureSeeded('jailbreak-models')
      return json({ models })
    }
    if (pathname === '/api/jailbreak/usage') {
      const rows = await ensureSeeded('jailbreak-usage')
      const usage = Object.fromEntries(rows.map((r) => [String(r.id || ''), r]))
      return json({ usage })
    }
    if (pathname === '/api/models/health') {
      const all = getAllSettings()
      return json({ ok: true, models: all.modelsHealth || {} })
    }
    if (pathname === '/api/models/meta') {
      const all = getAllSettings()
      return json({ ok: true, models: all.modelsMeta || {} })
    }
    if (pathname === '/api/models/deprecations') {
      const all = getAllSettings()
      return json({ ok: true, deprecations: all.modelsDeprecations || {} })
    }
    if (pathname === '/api/providers/catalog' && method === 'GET') {
      if (!cachedProviderCatalog) {
        const catalogPath = path.resolve(import.meta.dir, '../web/src/api/providerCatalogData.json')
        cachedProviderCatalog = JSON.parse(readFileSync(catalogPath, 'utf8'))
      }
      return json(cachedProviderCatalog)
    }
    if (pathname === '/api/providers' && method === 'GET') {
      const conns = await ensureSeeded('connections')
      const nodes = await ensureSeeded('provider-nodes')
      return json({ connections: conns, nodes })
    }
    if (pathname === '/api/providers/validate' && method === 'POST') {
      const body = await readBody(req)
      const apiKey = String(body.apiKey || '').trim()
      return json({ supported: true, valid: apiKey !== 'invalid' && apiKey.length > 0, provider: body.provider || '' })
    }
    if (pathname.startsWith('/api/providers/') && pathname.endsWith('/models') && method === 'GET') {
      const id = decodeURIComponent(pathname.slice('/api/providers/'.length, -'/models'.length))
      const conns = await ensureSeeded('connections')
      const nodes = await ensureSeeded('provider-nodes')
      const conn = conns.find((c) => String(c.id || '') === id || String(c.provider || '').toLowerCase() === id.toLowerCase())
      const node = nodes.find((n) => String(n.id || '') === id || String(n.prefix || '').toLowerCase() === id.toLowerCase())
      const baseUrl = String(conn?.baseUrl || node?.baseUrl || '').trim()
      const apiKey = String(conn?.apiKey || node?.apiKey || '').trim()
      if (baseUrl) {
        const probe = await probeUpstreamModelsLive(
          baseUrl,
          apiKey,
          (node?.customHeaders as Record<string, string>) || undefined,
          String(conn?.provider || node?.id || id),
        )
        return json({ provider: id, models: probe.modelDetails })
      }
      const modelIds = Array.isArray(node?.modelIds) ? node.modelIds : []
      return json({ provider: id, models: modelIds.map((mid) => ({ id: String(mid), name: String(mid) })) })
    }
    if (pathname.startsWith('/api/providers/') && pathname.endsWith('/export-keys') && method === 'GET') {
      const pid = decodeURIComponent(pathname.slice('/api/providers/'.length, -'/export-keys'.length)).toLowerCase()
      const conns = await ensureSeeded('connections')
      const matched = conns.filter((c) => String(c.provider || '').toLowerCase() === pid)
      return json({
        connections: matched.map((c) => ({
          id: String(c.id || ''),
          name: String(c.name || ''),
          authType: String(c.authType || 'apikey'),
          key: String(c.apiKey || ''),
        })),
      })
    }
    if (pathname === '/api/models/caps' && method === 'GET') {
      const curation = await ensureSeeded('curation-models')
      return json({ ok: true, caps: curation })
    }
    if (pathname === '/api/models/sync' && method === 'POST') {
      const nodes = await ensureSeeded('provider-nodes')
      let synced = 0
      let failed = 0
      for (const n of nodes) {
        const baseUrl = String(n.baseUrl || '').trim()
        if (!baseUrl) continue
        const probe = await probeUpstreamModelsLive(
          baseUrl,
          String(n.apiKey || ''),
          (n.customHeaders as Record<string, string>) || undefined,
          String(n.id || ''),
        )
        if (probe.error) failed++
        else synced++
      }
      return json({ success: true, provider: url.searchParams.get('provider') || 'all', synced, failed, revived: 0 })
    }
    if (pathname === '/api/tags') {
      const all = getAllSettings()
      return json({ tags: (all.tags as unknown[]) || [] })
    }
    if (pathname === '/api/combos/reconcile' && method === 'POST') {
      const combos = await ensureSeeded('combos')
      return json({ ok: true, combos })
    }
    if (pathname.startsWith('/api/combos/') && pathname.endsWith('/test-models') && method === 'POST') {
      const id = decodeURIComponent(pathname.slice('/api/combos/'.length, -'/test-models'.length))
      const body = await readBody(req)
      const models = Array.isArray(body.models) ? body.models.map((m) => String(m)) : []
      const results = await Promise.all(
        models.map(async (full) => {
          const slash = full.indexOf('/')
          const pid = slash > 0 ? full.slice(0, slash) : ''
          const mid = slash > 0 ? full.slice(slash + 1) : full
          const r = await probeModelChatLive(pid, mid)
          return { model: full, ok: r.ok, latencyMs: r.latencyMs, status: r.status, ...(r.error ? { error: r.error } : {}) }
        }),
      )
      const alive = results.filter((r) => r.ok).length
      return json({ comboId: id, summary: { total: results.length, alive, dead: results.length - alive }, results })
    }
    if (pathname.startsWith('/api/proxy-pools/') && pathname.endsWith('/test') && method === 'POST') {
      const id = decodeURIComponent(pathname.slice('/api/proxy-pools/'.length, -'/test'.length))
      const pools = await ensureSeeded('proxy-pools')
      const pool = pools.find((p) => String(p.id || '') === id)
      if (!pool) {
        return json({ ok: false, id, valid: false, error: 'Proxy pool not found or missing endpoint' }, 404)
      }
      let hostname = String(pool.host || pool.hostname || '').trim()
      let port = Number(pool.port || 0)
      const rawUrl = String(pool.url || pool.proxyUrl || '').trim()
      if ((!hostname || !port) && rawUrl) {
        try {
          const parsed = new URL(rawUrl.includes('://') ? rawUrl : `http://${rawUrl}`)
          hostname = hostname || parsed.hostname
          if (!port) {
            port = parsed.port
              ? Number(parsed.port)
              : parsed.protocol === 'https:'
                ? 443
                : parsed.protocol.startsWith('socks')
                  ? 1080
                  : 80
          }
        } catch {}
      }
      if (!hostname || !port || Number.isNaN(port) || port <= 0) {
        return json({ ok: false, id, valid: false, error: 'Proxy pool not found or missing endpoint' }, 400)
      }
      const result = await new Promise<{ ok: boolean; latencyMs?: number; error?: string }>((resolve) => {
        const start = Date.now()
        let settled = false
        const finish = (res: { ok: boolean; latencyMs?: number; error?: string }) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          resolve(res)
        }
        const timer = setTimeout(() => {
          finish({ ok: false, error: `TCP connect timeout after 3000ms (${hostname}:${port})` })
        }, 3000)
        Bun.connect({
          hostname,
          port,
          socket: {
            open(socket) {
              const latencyMs = Date.now() - start
              socket.end()
              finish({ ok: true, latencyMs })
            },
            data() {},
            error(_socket, err) {
              finish({ ok: false, error: err?.message || 'TCP socket error' })
            },
            connectError(_socket, err) {
              finish({ ok: false, error: err?.message || 'TCP connect error' })
            },
          },
        }).catch((err) => {
          finish({ ok: false, error: err instanceof Error ? err.message : String(err) })
        })
      })
      if (!result.ok) {
        return json({ ok: false, id, valid: false, error: result.error || 'TCP connect failed' })
      }
      return json({ ok: true, id, valid: true, latencyMs: result.latencyMs ?? 0 })
    }
    if (pathname === '/api/settings/logo') {
      const all = getAllSettings()
      if (method === 'GET') {
        return json({ logo: all.customLogo || null })
      }
      if (method === 'DELETE') {
        db.prepare('DELETE FROM settings WHERE key = ?').run('customLogo')
        return json({ ok: true })
      }
      const body = await readBody(req).catch(() => ({}))
      db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
        'customLogo',
        JSON.stringify(body),
      )
      return json({ ok: true })
    }
    if (pathname === '/api/settings/currency/refresh' && method === 'POST') {
      const body = await readBody(req)
      return json({ displayCurrency: body, source: 'sqlite', ratesStored: 0, ratesMissing: [] })
    }
    if (pathname === '/api/metrics') {
      const agg = db.query('SELECT COUNT(*) as requests FROM usage_logs').get() as { requests: number }
      return new Response(`# HELP finalrouter_requests_total Total requests\n# TYPE finalrouter_requests_total counter\nfinalrouter_requests_total ${agg.requests}\n`, {
        status: 200,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      })
    }

    if (pathname === '/api/providers/client') {
      const conns = await ensureSeeded('connections')
      return json({ providers: conns })
    }
    if (pathname === '/api/cli-tools/all-statuses') {
      const all = getAllSettings()
      return json({ statuses: all.cliToolStatuses || {} })
    }
    if (pathname === '/api/cli-tools/hermes-profiles') {
      const all = getAllSettings()
      return json({ profiles: Array.isArray(all.hermesProfiles) ? all.hermesProfiles : [] })
    }
    if (pathname === '/api/tokensaver/rtk/filters' && method === 'GET') {
      const all = getAllSettings()
      const disabled = new Set(Array.isArray(all.disabledRtkFilters) ? (all.disabledRtkFilters as string[]) : [])
      const filters = loadRtkFilters().map((f) => ({
        id: f.id,
        label: f.label,
        category: f.category,
        description: f.description,
        priority: f.priority,
        enabled: !disabled.has(f.id),
      }))
      return json({ filters })
    }
    if (pathname === '/api/tokensaver/rtk/test' && method === 'POST') {
      const body = await readBody(req)
      const text = typeof body.text === 'string' ? body.text : ''
      const config = (body.config && typeof body.config === 'object' ? body.config : {}) as Record<string, unknown>
      return json(compressRtkText(text, config))
    }
    if (pathname === '/api/tokensaver/caveman/test' && method === 'POST') {
      const body = await readBody(req)
      return json(
        testCaveman({
          text: typeof body.text === 'string' ? body.text : '',
          level: typeof body.level === 'string' ? body.level : 'full',
          language: typeof body.language === 'string' ? body.language : 'en',
          mode: typeof body.mode === 'string' ? body.mode : undefined,
          preserveKeywords: typeof body.preserveKeywords === 'string' ? body.preserveKeywords : undefined,
        }),
      )
    }
    if (pathname === '/api/headroom/start' && method === 'POST') {
      const status = { status: 'running', running: true, enabled: true, updatedAt: new Date().toISOString() }
      db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('headroomStatus', JSON.stringify(status))
      return json({ success: true, ...status })
    }
    if (pathname === '/api/headroom/stop' && method === 'POST') {
      const status = { status: 'stopped', running: false, enabled: false, updatedAt: new Date().toISOString() }
      db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('headroomStatus', JSON.stringify(status))
      return json({ success: true, ...status })
    }
    if (pathname === '/api/headroom/restart' && method === 'POST') {
      const status = { status: 'running', running: true, enabled: true, updatedAt: new Date().toISOString() }
      db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('headroomStatus', JSON.stringify(status))
      return json({ success: true, ...status })
    }
    if (pathname === '/api/headroom/extras') {
      const all = getAllSettings()
      const current = Array.isArray(all.headroomExtras) ? (all.headroomExtras as string[]) : []
      if (method === 'GET') {
        return json({ installed: current, available: ['llmlingua', 'tiktoken', 'redis'], log: '' })
      }
      const body = await readBody(req).catch(() => ({}))
      const reqExtras = Array.isArray(body.extras) ? body.extras.map(String) : []
      const next = method === 'DELETE' ? current.filter((e) => !reqExtras.includes(e)) : Array.from(new Set([...current, ...reqExtras]))
      db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('headroomExtras', JSON.stringify(next))
      return json({ ok: true, installed: next, available: ['llmlingua', 'tiktoken', 'redis'], log: '' })
    }
    if (pathname === '/api/headroom/status' || pathname === '/api/tunnel/status' || pathname === '/api/vault/status') {
      const all = getAllSettings()
      const key =
        pathname === '/api/headroom/status'
          ? 'headroomStatus'
          : pathname === '/api/tunnel/status'
            ? 'tunnelStatus'
            : 'vaultStatus'
      const fallback = { status: 'stopped', running: false, enabled: false }
      const val = all[key]
      return json(val && typeof val === 'object' ? val : fallback)
    }
    const getPeriodCutoff = (p: string | null): string | null => {
      const norm = (p || '').toLowerCase()
      const now = Date.now()
      if (norm === 'today' || norm === '24h' || norm === '1d') return new Date(now - 86_400_000).toISOString()
      if (norm === '7d') return new Date(now - 7 * 86_400_000).toISOString()
      if (norm === '14d') return new Date(now - 14 * 86_400_000).toISOString()
      if (norm === '30d' || norm === '1m') return new Date(now - 30 * 86_400_000).toISOString()
      if (norm === '90d' || norm === '3m') return new Date(now - 90 * 86_400_000).toISOString()
      return null
    }

    const normalizeSubdomainKey = (s: string) =>
      s.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '')

    const resolveUsageScope = (targetUserId: string | null) => {
      const pid = targetUserId && targetUserId !== 'all' ? targetUserId.trim() : ''
      if (!pid) return { userIds: null as string[] | null, allowedProviders: null as Set<string> | null }
      const ids = new Set<string>([pid])
      const projRow = db.query('SELECT id, subdomain FROM users WHERE id = ?').get(pid) as { id?: string; subdomain?: string } | null
      const projSubNorm = projRow?.subdomain ? normalizeSubdomainKey(String(projRow.subdomain)) : ''
      const allUsers = db.query('SELECT id, subdomain FROM users').all() as Array<{ id: string; subdomain?: string }>
      for (const r of allUsers) {
        if (!r.id || !r.subdomain) continue
        const uSubNorm = normalizeSubdomainKey(String(r.subdomain))
        if (r.subdomain === pid || (projSubNorm && uSubNorm === projSubNorm)) {
          ids.add(String(r.id))
        }
      }
      const allSettings = getAllSettings()
      const rawAllowed = allSettings[`projectProviders_${pid}`]
      let allowedProviders: Set<string> | null = null
      if (Array.isArray(rawAllowed) && rawAllowed.length > 0) {
        allowedProviders = new Set(rawAllowed.map((s) => String(s).toLowerCase()))
      }
      return { userIds: Array.from(ids), allowedProviders }
    }

    const queryScopedUsageRows = (period: string | null, targetUserId: string | null, limit?: number, offset?: number) => {
      const cutoff = getPeriodCutoff(period)
      const { userIds, allowedProviders } = resolveUsageScope(targetUserId)
      const clauses: string[] = []
      const params: Array<string | number> = []
      if (cutoff) {
        clauses.push('createdAt >= ?')
        params.push(cutoff)
      }
      if (userIds && userIds.length > 0) {
        clauses.push(`userId IN (${userIds.map(() => '?').join(',')})`)
        params.push(...userIds)
      }
      const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
      const sql = `SELECT * FROM usage_logs ${whereSql} ORDER BY createdAt DESC${limit ? ` LIMIT ${limit}` : ''}${offset ? ` OFFSET ${offset}` : ''}`
      const rawRows = db.query(sql).all(...params) as Array<Record<string, unknown>>
      const rows = allowedProviders
        ? rawRows.filter((r) => !r.provider || allowedProviders.has(String(r.provider).toLowerCase()))
        : rawRows
      return { rows, userIds, allowedProviders }
    }

    if (pathname === '/api/usage/stats') {
      const period = url.searchParams.get('period') || 'today'
      const views = url.searchParams.get('views') || ''
      const targetUserId = url.searchParams.get('userId')
      const { rows } = queryScopedUsageRows(period, targetUserId)

      let totalRequests = 0
      let totalPromptTokens = 0
      let totalCompletionTokens = 0
      let totalCachedTokens = 0
      let totalSavedTokens = 0
      let totalCost = 0
      let totalErrors = 0
      const byProvider: Record<string, { requests: number; errors: number; promptTokens: number; completionTokens: number; cachedTokens: number; cost: number }> = {}
      const byModel: Record<string, { requests: number; errors: number; promptTokens: number; completionTokens: number; cachedTokens: number; cost: number; provider: string }> = {}
      const byApiKey: Record<string, { requests: number; errors: number; promptTokens: number; completionTokens: number; cachedTokens: number; cost: number }> = {}

      for (const r of rows) {
        const status = Number(r.status || 200)
        const isErr = status >= 400
        const pTok = Number(r.promptTokens || 0)
        const cTok = Number(r.completionTokens || 0)
        const caTok = Number(r.cachedTokens || 0)
        const sTok = Number(r.savedTokens || 0)
        const cost = Number(r.costMicros || 0) / 1_000_000
        const prov = String(r.provider || 'direct')
        const mod = String(r.model || 'unknown')
        const modKey = mod.includes('/') ? mod : `${prov}/${mod}`
        const kId = String(r.apiKeyId || 'manual')

        totalRequests++
        totalPromptTokens += pTok
        totalCompletionTokens += cTok
        totalCachedTokens += caTok
        totalSavedTokens += sTok
        totalCost += cost
        if (isErr) totalErrors++

        if (!byProvider[prov]) byProvider[prov] = { requests: 0, errors: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, cost: 0 }
        byProvider[prov].requests++
        if (isErr) byProvider[prov].errors++
        byProvider[prov].promptTokens += pTok
        byProvider[prov].completionTokens += cTok
        byProvider[prov].cachedTokens += caTok
        byProvider[prov].cost += cost

        if (views !== 'none') {
          if (!byModel[modKey]) byModel[modKey] = { requests: 0, errors: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, cost: 0, provider: prov }
          byModel[modKey].requests++
          if (isErr) byModel[modKey].errors++
          byModel[modKey].promptTokens += pTok
          byModel[modKey].completionTokens += cTok
          byModel[modKey].cachedTokens += caTok
          byModel[modKey].cost += cost

          if (!byApiKey[kId]) byApiKey[kId] = { requests: 0, errors: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, cost: 0 }
          byApiKey[kId].requests++
          if (isErr) byApiKey[kId].errors++
          byApiKey[kId].promptTokens += pTok
          byApiKey[kId].completionTokens += cTok
          byApiKey[kId].cachedTokens += caTok
          byApiKey[kId].cost += cost
        }
      }

      const successRate = totalRequests > 0 ? Number((((totalRequests - totalErrors) / totalRequests) * 100).toFixed(1)) : 100
      const recentRequests = rows.slice(0, 20).map((r) => ({
        id: String(r.id || ''),
        timestamp: String(r.createdAt || ''),
        provider: String(r.provider || 'direct'),
        model: String(r.model || ''),
        status: Number(r.status || 200),
        latencyMs: Number(r.latencyMs || 0),
        promptTokens: Number(r.promptTokens || 0),
        completionTokens: Number(r.completionTokens || 0),
      }))
      const errorRow = rows.find((r) => Number(r.status || 200) >= 400)

      return json({
        ok: true,
        totalRequests,
        totalPromptTokens,
        totalCompletionTokens,
        totalCachedTokens,
        totalSavedTokens,
        totalCost,
        totalErrors,
        successRate,
        byProvider,
        byModel,
        byApiKey,
        recentRequests,
        activeRequests: [],
        errorProvider: errorRow ? String(errorRow.provider || '') : '',
      })
    }

    if (pathname === '/api/usage/dashboard') {
      const targetUserId = url.searchParams.get('userId')
      const { rows } = queryScopedUsageRows('all', targetUserId)

      const dailyMap = new Map<string, { date: string; requests: number; tokens: number; promptTokens: number; completionTokens: number; cost: number }>()
      const nodeMap = new Map<string, { provider: string; model?: string; requests: number; errors: number; latencySum: number; promptTokens: number; completionTokens: number; cost: number }>()
      const modelMap = new Map<string, { provider: string; model: string; requests: number; errors: number; latencySum: number; promptTokens: number; completionTokens: number; cost: number }>()
      const last7Cutoff = new Date(Date.now() - 7 * 86_400_000).toISOString()
      const topModel7d = new Map<string, { model: string; provider: string; tokens: number }>()

      let totalRequests = 0
      let totalTokens = 0
      let totalPrompt = 0
      let totalCached = 0
      let totalErrors = 0

      for (const r of rows) {
        const dt = String(r.createdAt || '').slice(0, 10)
        const pTok = Number(r.promptTokens || 0)
        const cTok = Number(r.completionTokens || 0)
        const caTok = Number(r.cachedTokens || 0)
        const tok = pTok + cTok
        const cost = Number(r.costMicros || 0) / 1_000_000
        const lat = Number(r.latencyMs || 0)
        const isErr = Number(r.status || 200) >= 400
        const prov = String(r.provider || 'direct')
        const mod = String(r.model || 'unknown')

        totalRequests++
        totalTokens += tok
        totalPrompt += pTok
        totalCached += caTok
        if (isErr) totalErrors++

        if (dt) {
          const d = dailyMap.get(dt) || { date: dt, requests: 0, tokens: 0, promptTokens: 0, completionTokens: 0, cost: 0 }
          d.requests++
          d.tokens += tok
          d.promptTokens += pTok
          d.completionTokens += cTok
          d.cost += cost
          dailyMap.set(dt, d)
        }

        const n = nodeMap.get(prov) || { provider: prov, requests: 0, errors: 0, latencySum: 0, promptTokens: 0, completionTokens: 0, cost: 0 }
        n.requests++
        if (isErr) n.errors++
        n.latencySum += lat
        n.promptTokens += pTok
        n.completionTokens += cTok
        n.cost += cost
        nodeMap.set(prov, n)

        const mk = `${prov}/${mod}`
        const m = modelMap.get(mk) || { provider: prov, model: mod, requests: 0, errors: 0, latencySum: 0, promptTokens: 0, completionTokens: 0, cost: 0 }
        m.requests++
        if (isErr) m.errors++
        m.latencySum += lat
        m.promptTokens += pTok
        m.completionTokens += cTok
        m.cost += cost
        modelMap.set(mk, m)

        if (String(r.createdAt || '') >= last7Cutoff) {
          const tm = topModel7d.get(mk) || { model: mod, provider: prov, tokens: 0 }
          tm.tokens += tok
          topModel7d.set(mk, tm)
        }
      }

      const daily = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date))
      let peakTokens = 0
      let peakDate = ''
      for (const d of daily) {
        if (d.tokens > peakTokens) {
          peakTokens = d.tokens
          peakDate = d.date
        }
      }
      let topModel: { model: string; provider: string; tokens: number } | null = null
      for (const tm of topModel7d.values()) {
        if (!topModel || tm.tokens > topModel.tokens) topModel = tm
      }

      const toHealth = (x: { provider: string; model?: string; requests: number; errors: number; latencySum: number; promptTokens: number; completionTokens: number; cost: number }) => ({
        name: x.provider,
        model: x.model,
        provider: x.provider,
        requests: x.requests,
        errors: x.errors,
        successRate: x.requests > 0 ? Number((((x.requests - x.errors) / x.requests) * 100).toFixed(1)) : 100,
        avgLatencyMs: x.requests > 0 ? Math.round(x.latencySum / x.requests) : null,
        avgTtftMs: null,
        avgSpeed: null,
        hasPerfData: x.requests > 0,
        score: x.requests > 0 ? Math.round(((x.requests - x.errors) / x.requests) * 100) : null,
        promptTokens: x.promptTokens,
        completionTokens: x.completionTokens,
        cost: x.cost,
      })

      return json({
        daily,
        nodes: Array.from(nodeMap.values()).map(toHealth),
        models: Array.from(modelMap.values()).map(toHealth),
        lifetime: {
          totalRequests,
          totalTokens,
          peakTokens,
          peakDate,
          currentStreak: daily.length > 0 ? 1 : 0,
          longestStreak: daily.length > 0 ? 1 : 0,
          topModel,
          cacheHitRate: totalPrompt > 0 ? Number(((totalCached / totalPrompt) * 100).toFixed(1)) : null,
          successRate: totalRequests > 0 ? Number((((totalRequests - totalErrors) / totalRequests) * 100).toFixed(1)) : null,
        },
      })
    }

    const formatRequestDetailItem = (r: Record<string, unknown>) => {
      const code = Number(r.status || 200)
      const latencyMs = Number(r.latencyMs || 0)
      const pTok = Number(r.promptTokens || 0)
      const cTok = Number(r.completionTokens || 0)
      const caTok = Number(r.cachedTokens || 0)
      const sTok = Number(r.savedTokens || 0)
      return {
        id: String(r.id || ''),
        timestamp: String(r.createdAt || ''),
        provider: String(r.provider || 'direct'),
        model: String(r.model || ''),
        status: code < 400 ? 'ok' : String(code),
        statusCode: code,
        latency: { total: latencyMs, ttft: null },
        latencyMs,
        tokens: {
          prompt_tokens: pTok,
          completion_tokens: cTok,
          cached_tokens: caTok,
          saved_tokens: sTok,
        },
        promptTokens: pTok,
        completionTokens: cTok,
        cachedTokens: caTok,
        savedTokens: sTok,
        cost: Number(r.costMicros || 0) / 1_000_000,
        apiKey: r.apiKeyId ? String(r.apiKeyId) : 'Default',
        apiKeyId: r.apiKeyId ? String(r.apiKeyId) : '',
        userId: r.userId ? String(r.userId) : '',
      }
    }

    if (pathname.startsWith('/api/usage/request-details/') && method === 'GET') {
      const id = decodeURIComponent(pathname.slice('/api/usage/request-details/'.length))
      const row = db.query('SELECT * FROM usage_logs WHERE id = ?').get(id) as Record<string, unknown> | null
      if (!row) return json({ error: 'Request detail not found' }, 404)
      return json({ ok: true, detail: formatRequestDetailItem(row) })
    }

    if (pathname === '/api/usage/request-details') {
      const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 50)))
      const offset = Math.max(0, Number(url.searchParams.get('offset') || 0))
      const windowParam = url.searchParams.get('window') || url.searchParams.get('period') || 'all'
      const targetUserId = url.searchParams.get('userId')
      const { rows } = queryScopedUsageRows(windowParam, targetUserId)
      const slice = rows.slice(offset, offset + limit).map(formatRequestDetailItem)
      return json({ ok: true, details: slice, total: rows.length, limit, offset })
    }
    if (pathname === '/api/cache/entries') {
      if (method === 'GET') {
        const rows = db.query('SELECT * FROM cache_entries ORDER BY updatedAt DESC LIMIT 200').all()
        return json({ ok: true, entries: rows })
      }
      if (method === 'DELETE') {
        const id = url.searchParams.get('id')
        if (id) {
          db.prepare('DELETE FROM cache_entries WHERE id = ?').run(id)
        } else {
          db.exec('DELETE FROM cache_entries;')
        }
        return json({ ok: true })
      }
    }
    if (pathname === '/api/usage/chart') {
      const period = url.searchParams.get('period') || '7d'
      const targetUserId = url.searchParams.get('userId')
      const { rows } = queryScopedUsageRows(period, targetUserId)
      const bucketMap = new Map<string, { label: string; tokens: number; cost: number; byModel: Record<string, number> }>()
      for (const r of rows) {
        const label = String(r.createdAt || '').slice(0, 10) || 'unknown'
        const tok = Number(r.promptTokens || 0) + Number(r.completionTokens || 0)
        const cost = Number(r.costMicros || 0) / 1_000_000
        const mod = String(r.model || 'unknown')
        const b = bucketMap.get(label) || { label, tokens: 0, cost: 0, byModel: {} }
        b.tokens += tok
        b.cost += cost
        b.byModel[mod] = (b.byModel[mod] || 0) + tok
        bucketMap.set(label, b)
      }
      const points = Array.from(bucketMap.values()).sort((a, b) => a.label.localeCompare(b.label))
      return json(points)
    }
    if (pathname === '/api/usage/api-keys') {
      const targetUserId = url.searchParams.get('userId')
      const { userIds } = resolveUsageScope(targetUserId)
      const rows = (
        userIds && userIds.length > 0
          ? db.query(`SELECT id, name, keyDisplay, userId, usedTokens, usedCount, tokenQuota, isActive FROM api_keys WHERE userId IN (${userIds.map(() => '?').join(',')}) ORDER BY usedTokens DESC, usedCount DESC LIMIT 10`).all(...userIds)
          : db.query('SELECT id, name, keyDisplay, userId, usedTokens, usedCount, tokenQuota, isActive FROM api_keys ORDER BY usedTokens DESC, usedCount DESC LIMIT 10').all()
      ) as Array<Record<string, unknown>>
      const keys = rows.map((r) => ({
        id: String(r.id || ''),
        name: String(r.name || ''),
        key: String(r.keyDisplay || ''),
        keyDisplay: String(r.keyDisplay || ''),
        active: r.isActive === 1,
        requests: Number(r.usedCount || 0),
        errors: 0,
        promptTokens: Number(r.usedTokens || 0),
        completionTokens: 0,
        cachedTokens: 0,
        cost: 0,
        lastUsed: '',
      }))
      const totals = {
        requests: keys.reduce((s, k) => s + k.requests, 0),
        promptTokens: keys.reduce((s, k) => s + k.promptTokens, 0),
        completionTokens: 0,
        cachedTokens: 0,
        cost: 0,
      }
      return json({
        ok: true,
        data: rows,
        keys,
        totals,
      })
    }
    if (pathname === '/api/analytics/compression') {
      const agg = db
        .query(
          'SELECT COUNT(*) as totalRequests, COALESCE(SUM(promptTokens),0) as originalTokens, COALESCE(SUM(savedTokens),0) as savedTokens FROM usage_logs',
        )
        .get() as Record<string, number>
      return json({ ok: true, ...agg, data: [] })
    }
    if (pathname.startsWith('/api/usage/') || pathname.startsWith('/api/analytics/') || pathname.startsWith('/api/cache')) {
      const agg = db
        .query(
          'SELECT COUNT(*) as totalRequests, COALESCE(SUM(savedTokens),0) as savedTokens, COALESCE(SUM(promptTokens + completionTokens),0) as totalTokens FROM usage_logs',
        )
        .get() as Record<string, number>
      return json({ ok: true, data: [], entries: [], stats: agg })
    }

    const webAsset = serveWebAsset(req, pathname)
    if (webAsset) return webAsset

    return json({ error: `Route not found: ${method} ${pathname}` }, 404)
  },
})

async function probeModelChatLive(
  providerId: string,
  modelId: string,
  prompt?: string,
): Promise<{ ok: boolean; response?: string; latencyMs: number; status: number; error?: string }> {
  const conns = await ensureSeeded('connections')
  const nodes = await ensureSeeded('provider-nodes')
  const pLow = providerId.toLowerCase()
  const conn = conns.find((c) => String(c.provider || '').toLowerCase() === pLow || String(c.id || '').toLowerCase() === pLow)
  const node = nodes.find(
    (n) =>
      String(n.id || '').toLowerCase() === pLow ||
      String(n.prefix || '').toLowerCase() === pLow ||
      String(n.name || '').toLowerCase() === pLow,
  )
  const baseUrl = String(conn?.baseUrl || node?.baseUrl || '').trim()
  const apiKey = String(conn?.apiKey || node?.apiKey || '').trim()
  if (!baseUrl) {
    return {
      ok: false,
      error: 'No baseUrl configured for this provider/model',
      latencyMs: 0,
      status: 400,
    }
  }
  const cleanBase = baseUrl.replace(/\/+$/, '')
  const endpoint = cleanBase.endsWith('/chat/completions') ? cleanBase : `${cleanBase}/chat/completions`
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((node?.customHeaders as Record<string, string>) || {}),
  }
  const isKeyless = !apiKey
  if (!isKeyless) {
    headers.Authorization = `Bearer ${apiKey}`
  }
  const start = Date.now()
  try {
    const res = await fetchWithProviderProxy(providerId, endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: modelId,
        max_tokens: 8,
        messages: [{ role: 'user', content: prompt || 'ping' }],
      }),
      signal: AbortSignal.timeout(12000),
    }, isKeyless)
    const latencyMs = Date.now() - start
    if (!res.ok) {
      const errText = await res.text().catch(() => '')
      return { ok: false, latencyMs, status: res.status, error: errText || `HTTP ${res.status}` }
    }
    const payload = (await res.json().catch(() => ({}))) as {
      choices?: Array<{ message?: { content?: string } }>
    }
    const text = payload?.choices?.[0]?.message?.content || 'OK'
    return { ok: true, response: text, latencyMs, status: res.status }
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      status: 502,
      error: err instanceof Error ? err.message : 'Upstream probe failed',
    }
  }
}

console.log(`SQLite+WAL backend listening on http://localhost:${PORT} (db: ${DB_PATH}, mode: ${journalMode})`)

function runWarpCli(binPath: string, args: string[], acceptTos: boolean) {
  const fullArgs = acceptTos ? ['--accept-tos', ...args] : args
  return Bun.spawnSync([binPath, ...fullArgs], { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })
}

function applyWarpModeAndPort(binPath: string, cfg: Record<string, unknown>): boolean {
  const mode = typeof cfg.warpMode === 'string' && cfg.warpMode ? cfg.warpMode : 'proxy'
  let port = 40000
  if (mode === 'proxy' && typeof cfg.warpSocksUrl === 'string' && cfg.warpSocksUrl.trim()) {
    try {
      const parsedWarpUrl = new URL(cfg.warpSocksUrl.trim())
      const p = parsedWarpUrl.port ? Number(parsedWarpUrl.port) : 0
      if (Number.isInteger(p) && p >= 1 && p <= 65535) port = p
    } catch {}
  }
  const settingsRes = runWarpCli(binPath, ['settings'], true)
  const settingsOut = settingsRes.exitCode === 0 ? new TextDecoder().decode(settingsRes.stdout) : ''
  const alreadyMatches =
    (mode === 'proxy' && new RegExp(`Mode:\\s*WarpProxy on port ${port}\\b`, 'i').test(settingsOut)) ||
    (mode === 'warp' && /Mode:\s*Warp$/im.test(settingsOut)) ||
    (mode === 'warp+doh' && /Mode:\s*WarpWithDnsOverHttps\b/i.test(settingsOut))
  if (alreadyMatches) return false

  runWarpCli(binPath, ['mode', mode], true)
  if (mode === 'proxy') {
    runWarpCli(binPath, ['proxy', 'port', String(port)], true)
  }
  return true
}

async function getWarpExitIp(cfg: Record<string, unknown>): Promise<string | null> {
  try {
    const mode = typeof cfg.warpMode === 'string' && cfg.warpMode ? cfg.warpMode : 'proxy'
    const warpSocksUrl =
      typeof cfg.warpSocksUrl === 'string' && cfg.warpSocksUrl.trim()
        ? cfg.warpSocksUrl.trim()
        : 'socks5://127.0.0.1:40000'
    const proxy = mode === 'proxy' ? await resolveFetchProxyUrl(warpSocksUrl) : undefined
    const init: RequestInit = proxy
      ? ({ signal: AbortSignal.timeout(5000), proxy } as RequestInit)
      : { signal: AbortSignal.timeout(5000) }
    const res = await fetch('https://api.ipify.org?format=json', init)
    if (!res.ok) return null
    const data = (await res.json()) as { ip?: unknown }
    return typeof data?.ip === 'string' && data.ip.trim() ? data.ip.trim() : null
  } catch {
    return null
  }
}

function getWarpCliStatus(): {
  installed: boolean
  path: string | null
  version: string | null
  connected: boolean
  connecting: boolean
  statusText: string
} {
  let binPath: string | null = null
  const which = Bun.spawnSync(['which', 'warp-cli'], { stdout: 'pipe', stderr: 'pipe' })
  if (which.exitCode === 0) {
    const p = new TextDecoder().decode(which.stdout).trim()
    if (p) binPath = p
  }
  if (!binPath) {
    for (const candidate of ['/usr/bin/warp-cli', '/usr/local/bin/warp-cli', `${process.env.HOME || ''}/.local/bin/warp-cli`]) {
      if (candidate && existsSync(candidate)) {
        binPath = candidate
        break
      }
    }
  }
  if (!binPath) {
    return { installed: false, path: null, version: null, connected: false, connecting: false, statusText: 'Not installed' }
  }
  const all = getAllSettings()
  const cfg = (all.proxyIpConfig && typeof all.proxyIpConfig === 'object' ? all.proxyIpConfig : {}) as Record<string, unknown>
  const acceptTos = Boolean(cfg.warpAcceptTos)
  const ver = Bun.spawnSync([binPath, '--version'], { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })
  const version = ver.exitCode === 0 ? new TextDecoder().decode(ver.stdout).trim() : null
  const st = runWarpCli(binPath, ['status'], acceptTos)
  let statusText = (new TextDecoder().decode(st.stdout) || new TextDecoder().decode(st.stderr)).trim() || 'Unknown'
  if (/accept terms of service/i.test(statusText)) {
    statusText = 'Terms of Service not accepted yet'
  }
  const connected = /\bconnected\b/i.test(statusText) && !/\bdisconnected\b/i.test(statusText)
  const connecting = !connected && /\bconnecting\b/i.test(statusText) && !/\bdisconnected\b/i.test(statusText)
  return { installed: true, path: binPath, version, connected, connecting, statusText }
}

const providerRotationIdx = new Map<string, number>()

function resolveProviderProxyUrls(providerId?: string, isKeyless = false): {
  primaryProxyUrl: string | null
  fallbackProxyUrls: string[]
  autoFallbackOnLimit: boolean
  rotationStrategy: string
  rotationTrigger: 'on_limit' | 'every_request'
  rotationOrder: 'loop' | 'sequential' | 'random'
  source: 'proxy' | 'warp' | 'none'
} {
  const all = getAllSettings()
  const cfg = (all.proxyIpConfig && typeof all.proxyIpConfig === 'object' ? all.proxyIpConfig : {}) as Record<string, unknown>
  const proxyEnabled = Boolean(cfg.proxyEnabled)
  const warpEnabled = Boolean(cfg.warpEnabled)
  const autoFallbackOnLimit = cfg.autoFallbackOnLimit !== false
  const autoRotateKeylessOn429 = false
  const keylessRouteTarget =
    cfg.keylessRouteTarget === 'both' || cfg.keylessRouteTarget === 'warp' ? cfg.keylessRouteTarget : 'proxy'
  const rotationStrategy =
    cfg.rotationStrategy === 'round-robin' || cfg.rotationStrategy === 'random' ? cfg.rotationStrategy : 'failover'
  const rotationTrigger: 'on_limit' | 'every_request' =
    cfg.rotationTrigger === 'every_request' ? 'every_request' : 'on_limit'
  const rotationOrder: 'loop' | 'sequential' | 'random' =
    cfg.rotationOrder === 'sequential' || cfg.rotationOrder === 'random' ? cfg.rotationOrder : 'loop'
  const fallbackConditions = Array.isArray(cfg.fallbackConditions)
    ? cfg.fallbackConditions.map(String)
    : ['429', '403', '401', '5xx', 'network']
  const proxyProviders = Array.isArray(cfg.proxyProviders) ? cfg.proxyProviders.map(String) : []
  const warpProviders = Array.isArray(cfg.warpProviders) ? cfg.warpProviders.map(String) : []

  const proxyCandidates: string[] = []
  const rawList = Array.isArray(cfg.proxyList) ? (cfg.proxyList as Array<Record<string, unknown>>) : []
  for (const item of rawList) {
    if (item && item.enabled !== false && typeof item.url === 'string' && item.url.trim()) {
      const u = item.url.trim()
      if (!proxyCandidates.includes(u)) proxyCandidates.push(u)
    }
  }
  const singleProxyUrl = typeof cfg.proxyUrl === 'string' ? cfg.proxyUrl.trim() : ''
  if (singleProxyUrl && !proxyCandidates.includes(singleProxyUrl)) proxyCandidates.push(singleProxyUrl)

  const poolId = typeof cfg.proxyPoolId === 'string' ? cfg.proxyPoolId.trim() : ''
  if (poolId) {
    const row = db.query('SELECT data FROM resources WHERE collection = ? AND id = ?').get('proxy-pools', poolId) as { data: string } | null
    if (row?.data) {
      try {
        const pool = JSON.parse(row.data) as { proxyUrl?: string }
        if (pool.proxyUrl) {
          const u = String(pool.proxyUrl).trim()
          if (u && !proxyCandidates.includes(u)) proxyCandidates.push(u)
        }
      } catch {}
    }
  }
  const warpUrl = typeof cfg.warpSocksUrl === 'string' && cfg.warpSocksUrl.trim() ? cfg.warpSocksUrl.trim() : 'socks5://127.0.0.1:40000'

  const pid = String(providerId || '').trim()
  const allowKeylessProxy = isKeyless && autoRotateKeylessOn429 && (keylessRouteTarget === 'proxy' || keylessRouteTarget === 'both')
  const allowKeylessWarp = isKeyless && autoRotateKeylessOn429 && (keylessRouteTarget === 'warp' || keylessRouteTarget === 'both')

  const hasProxy = Boolean(proxyEnabled && proxyCandidates.length > 0 && (!pid || proxyProviders.includes(pid) || allowKeylessProxy))
  const hasWarp = Boolean(warpEnabled && warpUrl && (!pid || warpProviders.includes(pid) || allowKeylessWarp))

  let rotatedProxies: string[] = []
  if (hasProxy) {
    if (rotationOrder === 'random' && proxyCandidates.length > 1) {
      const startIdx = Math.floor(Math.random() * proxyCandidates.length)
      rotatedProxies = [...proxyCandidates.slice(startIdx), ...proxyCandidates.slice(0, startIdx)]
    } else if (rotationOrder === 'loop' && proxyCandidates.length > 1) {
      const key = pid || '__global__'
      const idx = (providerRotationIdx.get(key) ?? 0) % proxyCandidates.length
      providerRotationIdx.set(key, (idx + 1) % proxyCandidates.length)
      rotatedProxies = [...proxyCandidates.slice(idx), ...proxyCandidates.slice(0, idx)]
    } else {
      rotatedProxies = [...proxyCandidates]
    }
  }

  const fallbackProxyUrls: string[] = [...rotatedProxies]
  if (hasWarp && warpUrl && !fallbackProxyUrls.includes(warpUrl)) {
    fallbackProxyUrls.push(warpUrl)
  }

  if (rotatedProxies.length > 0) {
    return { primaryProxyUrl: rotatedProxies[0], fallbackProxyUrls, autoFallbackOnLimit, rotationStrategy, rotationTrigger, rotationOrder, fallbackConditions, source: 'proxy' }
  }
  if (hasWarp && warpUrl) {
    return { primaryProxyUrl: warpUrl, fallbackProxyUrls, autoFallbackOnLimit, rotationStrategy, rotationTrigger, rotationOrder, fallbackConditions, source: 'warp' }
  }
  return { primaryProxyUrl: null, fallbackProxyUrls, autoFallbackOnLimit, rotationStrategy, rotationTrigger, rotationOrder, fallbackConditions, source: 'none' }
}

function shouldRotateOnStatus(status: number, conditions: string[]): boolean {
  if (status === 429 && conditions.includes('429')) return true
  if (status === 403 && conditions.includes('403')) return true
  if (status === 401 && conditions.includes('401')) return true
  if (status >= 500 && status <= 599 && conditions.includes('5xx')) return true
  return false
}

const socksBridgeCache = new Map<string, Promise<string>>()

function isSocksProxyUrl(proxyUrl: string): boolean {
  return /^socks5h?:\/\//i.test(proxyUrl)
}

function parseHostPort(authority: string, defaultPort: number): { host: string; port: number } {
  if (authority.startsWith('[')) {
    const endIdx = authority.indexOf(']')
    if (endIdx !== -1) {
      const host = authority.slice(1, endIdx)
      const rest = authority.slice(endIdx + 1)
      const port = rest.startsWith(':') ? Number(rest.slice(1)) : defaultPort
      return { host, port: Number.isInteger(port) && port > 0 ? port : defaultPort }
    }
  }
  const colonIdx = authority.lastIndexOf(':')
  if (colonIdx !== -1) {
    const host = authority.slice(0, colonIdx)
    const port = Number(authority.slice(colonIdx + 1))
    return { host, port: Number.isInteger(port) && port > 0 ? port : defaultPort }
  }
  return { host: authority, port: defaultPort }
}

function openSocks5Tunnel(
  socksHost: string,
  socksPort: number,
  targetHost: string,
  targetPort: number,
  username?: string,
  password?: string,
): Promise<{ socket: net.Socket; initialData: Buffer }> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: socksHost, port: socksPort })
    let buf = Buffer.alloc(0)
    let settled = false
    let waitingNeed = 0
    let waitingResolve: (() => void) | null = null
    let waitingReject: ((err: Error) => void) | null = null

    const fail = (err: Error) => {
      if (settled) return
      settled = true
      if (waitingReject) {
        const rej = waitingReject
        waitingResolve = null
        waitingReject = null
        rej(err)
      }
      socket.destroy()
      reject(err)
    }

    const onData = (chunk: Buffer) => {
      buf = buf.length === 0 ? chunk : Buffer.concat([buf, chunk])
      if (waitingResolve && buf.length >= waitingNeed) {
        const res = waitingResolve
        waitingResolve = null
        waitingReject = null
        waitingNeed = 0
        res()
      }
    }

    const onError = (err: Error) => fail(err)
    const onClose = () => fail(new Error('SOCKS5 socket closed before handshake completed'))

    socket.on('data', onData)
    socket.once('error', onError)
    socket.once('close', onClose)

    const readBytes = (n: number): Promise<Buffer> => {
      if (buf.length >= n) {
        const out = buf.subarray(0, n)
        buf = buf.subarray(n)
        return Promise.resolve(out)
      }
      return new Promise((res, rej) => {
        waitingNeed = n
        waitingResolve = () => {
          const out = buf.subarray(0, n)
          buf = buf.subarray(n)
          res(out)
        }
        waitingReject = rej
      })
    }

    socket.once('connect', async () => {
      try {
        const hasAuth = Boolean(username || password)
        const greeting = hasAuth ? Buffer.from([0x05, 0x02, 0x00, 0x02]) : Buffer.from([0x05, 0x01, 0x00])
        socket.write(greeting)

        const methodReply = await readBytes(2)
        if (methodReply[0] !== 0x05) {
          throw new Error(`Invalid SOCKS5 version: ${methodReply[0]}`)
        }
        const method = methodReply[1]
        if (method === 0xff) {
          throw new Error('SOCKS5 proxy rejected all authentication methods')
        }
        if (method === 0x02) {
          if (!hasAuth) {
            throw new Error('SOCKS5 proxy requested username/password authentication')
          }
          const userBuf = Buffer.from(username || '', 'utf8')
          const passBuf = Buffer.from(password || '', 'utf8')
          if (userBuf.length > 255 || passBuf.length > 255) {
            throw new Error('SOCKS5 credentials exceed 255 bytes')
          }
          const authReq = Buffer.concat([
            Buffer.from([0x01, userBuf.length]),
            userBuf,
            Buffer.from([passBuf.length]),
            passBuf,
          ])
          socket.write(authReq)
          const authReply = await readBytes(2)
          if (authReply[1] !== 0x00) {
            throw new Error(`SOCKS5 authentication failed with status ${authReply[1]}`)
          }
        } else if (method !== 0x00) {
          throw new Error(`Unsupported SOCKS5 auth method: ${method}`)
        }

        let addrBytes: Buffer
        if (net.isIPv4(targetHost)) {
          addrBytes = Buffer.from([0x01, ...targetHost.split('.').map((part) => Number(part))])
        } else {
          const hostBuf = Buffer.from(targetHost, 'utf8')
          if (hostBuf.length > 255) {
            throw new Error('SOCKS5 target hostname exceeds 255 bytes')
          }
          addrBytes = Buffer.concat([Buffer.from([0x03, hostBuf.length]), hostBuf])
        }
        const portBuf = Buffer.alloc(2)
        portBuf.writeUInt16BE(targetPort, 0)
        const connectReq = Buffer.concat([Buffer.from([0x05, 0x01, 0x00]), addrBytes, portBuf])
        socket.write(connectReq)

        const connectHead = await readBytes(4)
        if (connectHead[0] !== 0x05) {
          throw new Error(`Invalid SOCKS5 connect reply version: ${connectHead[0]}`)
        }
        if (connectHead[1] !== 0x00) {
          throw new Error(`SOCKS5 CONNECT failed with reply code ${connectHead[1]}`)
        }
        const atyp = connectHead[3]
        if (atyp === 0x01) {
          await readBytes(6)
        } else if (atyp === 0x04) {
          await readBytes(18)
        } else if (atyp === 0x03) {
          const lenBuf = await readBytes(1)
          await readBytes(lenBuf[0] + 2)
        } else {
          throw new Error(`Unsupported SOCKS5 ATYP in reply: ${atyp}`)
        }

        if (settled) return
        settled = true
        socket.off('data', onData)
        socket.off('error', onError)
        socket.off('close', onClose)
        const initialData = buf
        buf = Buffer.alloc(0)
        resolve({ socket, initialData })
      } catch (err) {
        fail(err instanceof Error ? err : new Error(String(err)))
      }
    })
  })
}

function pipeSockets(a: net.Socket, b: net.Socket, initialBToA?: Buffer): void {
  if (initialBToA && initialBToA.length > 0 && a.writable) {
    a.write(initialBToA)
  }
  a.pipe(b)
  b.pipe(a)
  const cleanup = () => {
    if (!a.destroyed) a.destroy()
    if (!b.destroyed) b.destroy()
  }
  a.on('error', cleanup)
  b.on('error', cleanup)
  a.on('close', cleanup)
  b.on('close', cleanup)
}

function getHttpBridgeForSocksProxy(socksUrl: string): Promise<string> {
  const cached = socksBridgeCache.get(socksUrl)
  if (cached) return cached

  const promise = new Promise<string>((resolve, reject) => {
    let parsed: URL
    try {
      parsed = new URL(socksUrl)
    } catch (err) {
      socksBridgeCache.delete(socksUrl)
      reject(err instanceof Error ? err : new Error('Invalid SOCKS5 URL'))
      return
    }

    const socksHost = parsed.hostname.replace(/^\[|\]$/g, '')
    const socksPort = parsed.port ? Number(parsed.port) : 1080
    const username = parsed.username ? decodeURIComponent(parsed.username) : undefined
    const password = parsed.password ? decodeURIComponent(parsed.password) : undefined

    const server = http.createServer(async (req, res) => {
      try {
        const targetUrl = new URL(req.url || '/', req.headers.host ? `http://${req.headers.host}` : undefined)
        const targetHost = targetUrl.hostname.replace(/^\[|\]$/g, '')
        const targetPort = targetUrl.port ? Number(targetUrl.port) : 80
        const { socket: socksSocket } = await openSocks5Tunnel(
          socksHost,
          socksPort,
          targetHost,
          targetPort,
          username,
          password,
        )

        const forwardHeaders: Record<string, string | string[] | undefined> = { ...req.headers }
        delete forwardHeaders['proxy-connection']
        delete forwardHeaders['proxy-authorization']
        if (!forwardHeaders.host) {
          forwardHeaders.host = targetUrl.host
        }

        const proxyReq = http.request(
          {
            hostname: targetHost,
            port: targetPort,
            path: `${targetUrl.pathname}${targetUrl.search}`,
            method: req.method || 'GET',
            headers: forwardHeaders,
            agent: false,
            createConnection: () => socksSocket,
          } as http.RequestOptions,
          (proxyRes) => {
            res.writeHead(proxyRes.statusCode || 502, proxyRes.headers)
            proxyRes.pipe(res)
          },
        )
        proxyReq.on('error', () => {
          if (!res.headersSent) {
            res.writeHead(502, { 'Content-Type': 'text/plain' })
          }
          res.end('Bad Gateway')
        })
        req.pipe(proxyReq)
      } catch {
        if (!res.headersSent) {
          res.writeHead(502, { 'Content-Type': 'text/plain' })
        }
        res.end('Bad Gateway')
      }
    })

    server.on('connect', async (req, clientSocket, head) => {
      try {
        const { host, port } = parseHostPort(req.url || '', 443)
        const { socket: socksSocket, initialData } = await openSocks5Tunnel(
          socksHost,
          socksPort,
          host,
          port,
          username,
          password,
        )
        if (!clientSocket.writable) {
          socksSocket.destroy()
          return
        }
        clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        if (head && head.length > 0) {
          socksSocket.write(head)
        }
        pipeSockets(clientSocket as net.Socket, socksSocket, initialData)
      } catch {
        if (clientSocket.writable) {
          clientSocket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n')
        }
        clientSocket.destroy()
      }
    })

    server.once('error', (err) => {
      socksBridgeCache.delete(socksUrl)
      reject(err)
    })

    server.listen(0, '127.0.0.1', () => {
      server.unref()
      const addr = server.address()
      if (!addr || typeof addr === 'string') {
        socksBridgeCache.delete(socksUrl)
        reject(new Error('Failed to bind local SOCKS5 HTTP bridge'))
        return
      }
      resolve(`http://127.0.0.1:${addr.port}`)
    })
  })

  socksBridgeCache.set(socksUrl, promise)
  return promise
}

async function resolveFetchProxyUrl(proxyUrl: string | null): Promise<string | null> {
  if (!proxyUrl) return null
  if (isSocksProxyUrl(proxyUrl)) {
    return getHttpBridgeForSocksProxy(proxyUrl)
  }
  return proxyUrl
}

async function fetchWithProviderProxy(
  providerId: string | undefined,
  targetUrl: string,
  init: RequestInit,
  isKeyless = false,
): Promise<Response> {
  const { primaryProxyUrl, fallbackProxyUrls, autoFallbackOnLimit, rotationTrigger, fallbackConditions } =
    resolveProviderProxyUrls(providerId, isKeyless)
  const shouldRotate = autoFallbackOnLimit || isKeyless || rotationTrigger === 'on_limit'
  const startProxy = rotationTrigger === 'every_request' ? primaryProxyUrl : null
  let res: Response | null = null
  try {
    const resolvedStartProxy = await resolveFetchProxyUrl(startProxy)
    const firstOpts = resolvedStartProxy ? ({ ...init, proxy: resolvedStartProxy } as RequestInit) : init
    res = await fetch(targetUrl, firstOpts)
    if (!shouldRotate || !shouldRotateOnStatus(res.status, fallbackConditions)) {
      return res
    }
  } catch (err) {
    if (!shouldRotate || !fallbackConditions.includes('network') || fallbackProxyUrls.length === 0) throw err
  }
  for (const altProxy of fallbackProxyUrls) {
    if (!altProxy || altProxy === startProxy) continue
    try {
      const resolvedAltProxy = await resolveFetchProxyUrl(altProxy)
      const retryRes = await fetch(targetUrl, { ...init, proxy: resolvedAltProxy } as RequestInit)
      if (retryRes.ok || !shouldRotateOnStatus(retryRes.status, fallbackConditions)) {
        return retryRes
      }
      res = retryRes
    } catch {}
  }
  if (res) return res
  return fetch(targetUrl, init)
}

/**
 * Sends an upstream request, rotating through the provider's connections when
 * one of them is rate limited, unauthorized or failing. Each attempt rebuilds
 * the auth headers from that connection's key.
 */
async function fetchUpstreamWithConnections(
  providerId: string,
  endpoint: string,
  init: { method: string; body: string | FormData; signal: AbortSignal },
  candidates: Array<Record<string, unknown> | null>,
  node: Record<string, unknown> | null,
  isMultipart: boolean,
): Promise<Response> {
  const settings = getAllSettings()
  const proxyCfg = (settings.proxyIpConfig && typeof settings.proxyIpConfig === 'object'
    ? settings.proxyIpConfig
    : {}) as Record<string, unknown>
  const fallbackConditions = Array.isArray(proxyCfg.fallbackConditions)
    ? proxyCfg.fallbackConditions.map(String)
    : ['429', '403', '401', '5xx', 'network']
  const autoFallback = proxyCfg.autoFallbackOnLimit !== false
  let lastResponse: Response | null = null
  let lastError: unknown = null

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i]
    const upstreamKey = String(candidate?.apiKey || node?.apiKey || '').trim()
    const headers: Record<string, string> = {
      ...((node?.customHeaders as Record<string, string>) || {}),
    }
    if (!isMultipart) headers['Content-Type'] = 'application/json'
    if (upstreamKey) headers.Authorization = `Bearer ${upstreamKey}`
    const hasNext = autoFallback && i < candidates.length - 1
    try {
      const res = await fetchWithProviderProxy(
        providerId,
        endpoint,
        { ...init, headers },
        !upstreamKey,
      )
      if (res.ok || !hasNext || !shouldRotateOnStatus(res.status, fallbackConditions)) {
        return res
      }
      lastResponse = res
    } catch (err) {
      lastError = err
      if (!hasNext || !fallbackConditions.includes('network')) throw err
    }
  }
  if (lastResponse) return lastResponse
  throw lastError instanceof Error ? lastError : new Error('Upstream request failed')
}

/**
 * Taps a streamed upstream response, extracts token usage from SSE events and
 * records it. Best effort: failures never disturb the client's stream.
 */
async function recordStreamUsage(
  stream: ReadableStream<Uint8Array>,
  ctx: {
    userId?: unknown
    apiKeyId?: unknown
    provider: string
    model: string
    grantUid: string
    grants: Array<Record<string, unknown>>
    latencyMs: number
  },
): Promise<void> {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let promptTokens = 0
  let completionTokens = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''
      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed.startsWith('data:')) continue
        const data = trimmed.slice(5).trim()
        if (!data || data === '[DONE]') continue
        try {
          const obj = JSON.parse(data) as Record<string, unknown>
          const usage = obj.usage as Record<string, unknown> | undefined
          if (usage) {
            promptTokens = Number(usage.prompt_tokens ?? usage.input_tokens ?? promptTokens)
            completionTokens = Number(usage.completion_tokens ?? usage.output_tokens ?? completionTokens)
          } else if (obj.type === 'message_delta') {
            const u = obj.usage as Record<string, unknown> | undefined
            if (u) completionTokens = Number(u.output_tokens ?? completionTokens)
          }
        } catch {
          // ignore malformed chunk
        }
      }
    }
  } catch {
    // usage is best effort; ignore stream read errors
  } finally {
    try {
      reader.releaseLock()
    } catch {
      // ignore
    }
  }

  const total = promptTokens + completionTokens
  const nowIso = new Date().toISOString()
  try {
    db.prepare(
      'INSERT INTO usage_logs (id, userId, apiKeyId, provider, model, promptTokens, completionTokens, cachedTokens, savedTokens, costMicros, latencyMs, status, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?)',
    ).run(
      `ul_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      ctx.userId ? String(ctx.userId) : null,
      ctx.apiKeyId ? String(ctx.apiKeyId) : null,
      ctx.provider,
      ctx.model,
      promptTokens,
      completionTokens,
      ctx.latencyMs,
      200,
      nowIso,
    )
    if (ctx.userId && total > 0) {
      db.prepare('UPDATE users SET tokensUsed = COALESCE(tokensUsed, 0) + ?, updatedAt = ? WHERE id = ?').run(
        total,
        nowIso,
        String(ctx.userId),
      )
    }
    if (ctx.apiKeyId) {
      db.prepare(
        'UPDATE api_keys SET usedTokens = COALESCE(usedTokens, 0) + ?, usedCount = COALESCE(usedCount, 0) + 1 WHERE id = ?',
      ).run(total, String(ctx.apiKeyId))
    }
    if (ctx.grantUid) {
      for (const grant of ctx.grants) {
        const used = Number(grant.usedTokens || 0) + total
        db.prepare('UPDATE resources SET data = ?, updatedAt = ? WHERE collection = ? AND id = ?').run(
          JSON.stringify({ ...grant, usedTokens: used, updatedAt: nowIso }),
          nowIso,
          `user-grants:${ctx.grantUid}`,
          String(grant.id),
        )
      }
    }
  } catch {
    // non-fatal usage logging error
  }
}

function parseFlexFloat(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0
  if (typeof raw === 'string') {
    const n = Number.parseFloat(raw.trim())
    return Number.isFinite(n) ? n : 0
  }
  return 0
}

function normPer1M(v: number, perTokenHint: boolean): number {
  if (v <= 0) return 0
  return perTokenHint || v < 0.005 ? v * 1_000_000 : v
}

async function probeUpstreamModelsLive(
  baseUrl: string,
  apiKey: string,
  customHeaders?: Record<string, string>,
  providerId?: string,
): Promise<{
  models: string[]
  modelDetails: Array<{
    id: string
    aliases?: string[]
    contextWindow: number
    maxOutput: number
    inputPrice: number
    cachePrice: number
    outputPrice: number
    priceLabel?: string
    quotaMultiplier: number
  }>
  latencyMs: number
  statusCode: number
  error?: string
}> {
  const cleanBase = baseUrl.replace(/\/+$/, '')
  const endpoint = cleanBase.endsWith('/models') ? cleanBase : `${cleanBase}/models`
  const headers: Record<string, string> = { Accept: 'application/json', ...(customHeaders || {}) }
  const isKeyless = !apiKey
  if (!isKeyless) {
    headers.Authorization = `Bearer ${apiKey}`
  }
  const start = Date.now()
  try {
    const res = await fetchWithProviderProxy(providerId, endpoint, { headers, signal: AbortSignal.timeout(12000) }, isKeyless)
    const latencyMs = Date.now() - start
    if (!res.ok) {
      const errText = await res.text().catch(() => '')
      return { models: [], modelDetails: [], latencyMs, statusCode: res.status, error: errText || `HTTP ${res.status}` }
    }
    const payload = (await res.json()) as { data?: Array<Record<string, unknown>>; models?: Array<Record<string, unknown>> }
    const list = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload?.models) ? payload.models : []
    const modelDetails: Array<{
      id: string
      aliases?: string[]
      contextWindow: number
      maxOutput: number
      inputPrice: number
      cachePrice: number
      outputPrice: number
      priceLabel?: string
      quotaMultiplier: number
    }> = []
    for (const m of list) {
      const id = String(m.id || m.name || m.model || '').trim()
      if (!id) continue
      const topProv = (m.top_provider && typeof m.top_provider === 'object' ? m.top_provider : {}) as Record<string, unknown>
      const contextWindow =
        Number(
          m.context_length ||
            m.context_window ||
            m.contextWindow ||
            m.max_model_len ||
            m.input_token_limit ||
            m.max_input_tokens ||
            topProv.context_length ||
            0,
        ) || 0
      const maxOutput =
        Number(
          m.max_completion_tokens ||
            m.max_output_tokens ||
            m.output_token_limit ||
            m.maxOutput ||
            m.max_tokens ||
            topProv.max_completion_tokens ||
            0,
        ) || 0
      const pricing = (m.pricing && typeof m.pricing === 'object' ? m.pricing : {}) as Record<string, unknown>
      const inputPrice =
        parseFlexFloat(m.inputPrice ?? m.input_price) ||
        normPer1M(parseFlexFloat(pricing.prompt ?? pricing.promptTextTokens), true) ||
        parseFlexFloat(pricing.input_per_1m) ||
        normPer1M(parseFlexFloat(pricing.input), false)
      const cachePrice =
        parseFlexFloat(m.cachePrice ?? m.cache_price) ||
        normPer1M(parseFlexFloat(pricing.input_cache_read ?? pricing.cache_read ?? pricing.promptCachedTokens), true) ||
        parseFlexFloat(pricing.cache_per_1m) ||
        normPer1M(parseFlexFloat(pricing.cache), false)
      const outputPrice =
        parseFlexFloat(m.outputPrice ?? m.output_price) ||
        normPer1M(parseFlexFloat(pricing.completion ?? pricing.completionTextTokens), true) ||
        parseFlexFloat(pricing.output_per_1m) ||
        normPer1M(parseFlexFloat(pricing.output), false)
      const aliases = Array.isArray(m.aliases) ? m.aliases.map((a) => String(a)) : undefined
      const priceLabel = typeof m.price_label === 'string' && m.price_label.trim() ? m.price_label.trim() : typeof m.priceLabel === 'string' && m.priceLabel.trim() ? m.priceLabel.trim() : undefined
      const quotaMultiplier = parseFlexFloat(m.quota_multiplier ?? m.quotaMultiplier)
      modelDetails.push({
        id,
        ...(aliases?.length ? { aliases } : {}),
        contextWindow,
        maxOutput,
        inputPrice,
        cachePrice,
        outputPrice,
        ...(priceLabel ? { priceLabel } : {}),
        quotaMultiplier,
      })
    }
    return {
      models: modelDetails.map((d) => d.id),
      modelDetails,
      latencyMs,
      statusCode: res.status,
    }
  } catch (err) {
    return {
      models: [],
      modelDetails: [],
      latencyMs: Date.now() - start,
      statusCode: 0,
      error: err instanceof Error ? err.message : String(err),
    }
  }
}
