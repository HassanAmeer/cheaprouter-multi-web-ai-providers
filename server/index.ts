import { Database } from 'bun:sqlite'
import { mkdirSync, statSync } from 'node:fs'
import path from 'node:path'

const PORT = Number(process.env.SQLITE_PORT || 20131)
const UPSTREAM_URL = process.env.UPSTREAM_URL || 'http://localhost:20130'
const DB_DIR = path.resolve(process.cwd(), 'data')
const DB_PATH = path.join(DB_DIR, 'finalrouter.db')

mkdirSync(DB_DIR, { recursive: true })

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
`)

// Seed initial users only when the database is empty
const userCountRow = db.query('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number }
if (userCountRow.cnt === 0) {
  const insertUser = db.prepare(`
    INSERT INTO users (
      id, email, name, planTier, planActivatedAt, planExpiresAt,
      tokenBudget, tokensUsed, rpmLimit, isBanned, subdomain,
      customProviderKeysCount, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  insertUser.run(
    'usr-1',
    'acme.dev',
    'Acme App',
    'pro',
    '2026-12-01T00:00:00Z',
    '2027-01-01T00:00:00Z',
    8000000,
    3120000,
    120,
    0,
    'https://api.acme.dev/v1',
    1,
    '2026-10-12T00:00:00Z',
    '2026-12-14T08:00:00Z',
  )
  insertUser.run(
    'usr-2',
    'shopportal.io',
    'Shop Portal',
    'starter',
    '2026-11-15T00:00:00Z',
    '2026-12-15T00:00:00Z',
    4000000,
    1240500,
    60,
    0,
    'https://api.shopportal.io/v1',
    0,
    '2026-11-01T00:00:00Z',
    '2026-12-14T08:00:00Z',
  )
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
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
  const users = rows.map((u) => {
    const counts = countMap.get(String(u.id))
    return {
      ...u,
      isBanned: Boolean(u.isBanned),
      allowedModels: typeof u.allowedModels === 'string' && u.allowedModels ? JSON.parse(u.allowedModels) : undefined,
      modelLimits: typeof u.modelLimits === 'string' && u.modelLimits ? JSON.parse(u.modelLimits) : undefined,
      keysCount: counts?.total ?? 0,
      activeKeysCount: counts?.active ?? 0,
      inactiveKeysCount: counts?.inactive ?? 0,
    }
  })

  const stats = {
    totalUsers: users.length,
    activeUsers: users.filter((u) => !u.isBanned).length,
    bannedUsers: users.filter((u) => u.isBanned).length,
    totalBudget: users.reduce((sum, u) => sum + Number(u.tokenBudget || 0), 0),
    totalTokensUsed: users.reduce((sum, u) => sum + Number(u.tokensUsed || 0), 0),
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

async function ensureSeeded(collection: string, upstreamPath: string, extractKey?: string): Promise<Array<Record<string, unknown>>> {
  const existing = db
    .query('SELECT data FROM resources WHERE collection = ? ORDER BY sortOrder ASC, updatedAt DESC')
    .all(collection) as Array<{ data: string }>
  if (existing.length > 0) {
    return existing.map((r) => JSON.parse(r.data) as Record<string, unknown>)
  }

  try {
    const res = await fetch(`${UPSTREAM_URL}${upstreamPath}`)
    if (res.ok) {
      const payload = (await res.json()) as unknown
      const items = Array.isArray(payload)
        ? payload
        : extractKey && payload && typeof payload === 'object'
          ? (payload as Record<string, unknown>)[extractKey]
          : []
      if (Array.isArray(items) && items.length > 0) {
        const insert = db.prepare('INSERT OR REPLACE INTO resources (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)')
        const now = new Date().toISOString()
        items.forEach((item, idx) => {
          if (item && typeof item === 'object') {
            const obj = item as Record<string, unknown>
            const id = String(obj.id || `${collection}-${idx + 1}`)
            insert.run(collection, id, JSON.stringify({ ...obj, id }), idx, now)
          }
        })
        return items as Array<Record<string, unknown>>
      }
    }
  } catch {
    // Upstream optional; empty collection is fine
  }
  return []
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

async function proxyUpstream(req: Request, url: URL): Promise<Response> {
  try {
    const target = `${UPSTREAM_URL}${url.pathname}${url.search}`
    const headers = new Headers(req.headers)
    headers.delete('host')
    const init: RequestInit = {
      method: req.method,
      headers,
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      init.body = await req.arrayBuffer()
    }
    const res = await fetch(target, init)
    return new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers: res.headers,
    })
  } catch {
    return json({ error: 'Upstream server unavailable' }, 502)
  }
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

    // Database Management: Overview, Export/Backup, Import, Seed Demo Data, Format
    if (pathname === '/api/database/overview' && method === 'GET') {
      const counts: Record<string, number> = {
        users: (db.query('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number }).cnt,
        apiKeys: (db.query('SELECT COUNT(*) as cnt FROM api_keys').get() as { cnt: number }).cnt,
        settings: (db.query('SELECT COUNT(*) as cnt FROM settings').get() as { cnt: number }).cnt,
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
          projects: counts.websites || 0,
          providers: (counts.connections || 0) + (counts['provider-nodes'] || 0),
          connections: counts.connections || 0,
          providerNodes: counts['provider-nodes'] || 0,
          combos: counts.combos || 0,
          limits: counts.limits || 0,
          pipeModels: counts['custom-models'] || 0,
          users: counts.users || 0,
          apiKeys: counts.apiKeys || 0,
          plans: counts.plans || 0,
          proxyPools: counts['proxy-pools'] || 0,
          settings: counts.settings || 0,
        },
      })
    }

    if (pathname === '/api/database/export' && method === 'GET') {
      const users = db.query('SELECT * FROM users').all()
      const apiKeys = db.query('SELECT * FROM api_keys').all()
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
        version: 1,
        exportedAt: new Date().toISOString(),
        journalMode,
        users,
        api_keys: apiKeys,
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
          db.exec('DELETE FROM api_keys; DELETE FROM users; DELETE FROM settings; DELETE FROM resources;')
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
      })()

      return json({ success: true, mode })
    }

    if (pathname === '/api/database/seed' && method === 'POST') {
      const body = await readBody(req)
      const categories = Array.isArray(body.categories) ? (body.categories as string[]) : []
      const seeded: Record<string, number> = {}
      const now = new Date().toISOString()

      const seedMap: Array<{ key: string; collection: string; upstreamPath: string; extractKey?: string }> = [
        { key: 'projects', collection: 'websites', upstreamPath: '/api/websites', extractKey: 'websites' },
        { key: 'providers', collection: 'connections', upstreamPath: '/api/connections' },
        { key: 'providers', collection: 'provider-nodes', upstreamPath: '/api/provider-nodes', extractKey: 'nodes' },
        { key: 'combos', collection: 'combos', upstreamPath: '/api/combos', extractKey: 'combos' },
        { key: 'limits', collection: 'limits', upstreamPath: '/api/limits', extractKey: 'limits' },
        { key: 'pipeModels', collection: 'custom-models', upstreamPath: '/api/models/custom', extractKey: 'models' },
        { key: 'plans', collection: 'plans', upstreamPath: '/api/plans', extractKey: 'plans' },
        { key: 'proxyPools', collection: 'proxy-pools', upstreamPath: '/api/proxy-pools', extractKey: 'proxyPools' },
      ]

      for (const item of seedMap) {
        if (!categories.includes(item.key)) continue
        const rows = await ensureSeeded(item.collection, item.upstreamPath, item.extractKey)
        seeded[item.collection] = rows.length
      }

      if (categories.includes('users')) {
        const cnt = (db.query('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number }).cnt
        if (cnt === 0) {
          const insUser = db.prepare(`
            INSERT INTO users (
              id, email, name, planTier, planActivatedAt, planExpiresAt,
              tokenBudget, tokensUsed, rpmLimit, isBanned, subdomain,
              customProviderKeysCount, createdAt, updatedAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          insUser.run('usr-1', 'acme.dev', 'Acme App', 'pro', '2026-12-01T00:00:00Z', '2027-01-01T00:00:00Z', 8000000, 3120000, 120, 0, 'https://api.acme.dev/v1', 1, now, now)
          insUser.run('usr-2', 'shopportal.io', 'Shop Portal', 'starter', '2026-11-15T00:00:00Z', '2026-12-15T00:00:00Z', 4000000, 1240500, 60, 0, 'https://api.shopportal.io/v1', 0, now, now)
        }
        const keyCnt = (db.query('SELECT COUNT(*) as cnt FROM api_keys').get() as { cnt: number }).cnt
        if (keyCnt === 0) {
          const k1 = generateCrKey()
          const k2 = generateCrKey()
          const insKey = db.prepare(`
            INSERT INTO api_keys (
              id, key, keyDisplay, name, userId, isActive,
              rateLimitRpm, rateLimitTpm, rateLimitConcurrency,
              tokenQuota, contextLimit, usedTokens, usedCount, createdAt
            ) VALUES (?, ?, ?, ?, ?, 1, 60, 100000, 8, 0, 0, 125000, 42, ?)
          `)
          insKey.run(k1, k1, maskKey(k1), 'Code Work', 'usr-1', now)
          insKey.run(k2, k2, maskKey(k2), 'Code Work', 'usr-2', now)
        }
        seeded.users = (db.query('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number }).cnt
        seeded.apiKeys = (db.query('SELECT COUNT(*) as cnt FROM api_keys').get() as { cnt: number }).cnt
      }

      if (categories.includes('settings')) {
        db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').run('customProvidersAllowed', 'true')
        seeded.settings = (db.query('SELECT COUNT(*) as cnt FROM settings').get() as { cnt: number }).cnt
      }

      return json({ success: true, seeded })
    }

    if (pathname === '/api/database/format' && method === 'POST') {
      const body = await readBody(req)
      const formatAll = body.all === true
      const categories = Array.isArray(body.categories) ? (body.categories as string[]) : []

      db.transaction(() => {
        if (formatAll) {
          db.exec('DELETE FROM api_keys; DELETE FROM users; DELETE FROM settings; DELETE FROM resources;')
          return
        }
        const colMap: Record<string, string[]> = {
          projects: ['websites'],
          providers: ['connections', 'provider-nodes'],
          combos: ['combos'],
          limits: ['limits'],
          pipeModels: ['custom-models'],
          plans: ['plans'],
          proxyPools: ['proxy-pools'],
        }
        for (const cat of categories) {
          const cols = colMap[cat]
          if (cols) {
            for (const c of cols) {
              db.prepare('DELETE FROM resources WHERE collection = ?').run(c)
            }
          }
          if (cat === 'users') {
            db.exec('DELETE FROM api_keys; DELETE FROM users;')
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
            tokenBudget = ?, rpmLimit = ?, isBanned = ?, subdomain = ?,
            allowedModels = ?, modelLimits = ?, updatedAt = ?
          WHERE id = ?
        `).run(
          body.email !== undefined ? String(body.email) : String(existing.email),
          body.name !== undefined ? String(body.name) : String(existing.name),
          body.planTier !== undefined ? String(body.planTier) : String(existing.planTier),
          body.planActivatedAt !== undefined ? (body.planActivatedAt ? String(body.planActivatedAt) : null) : existing.planActivatedAt,
          body.planExpiresAt !== undefined ? (body.planExpiresAt ? String(body.planExpiresAt) : null) : existing.planExpiresAt,
          body.tokenBudget !== undefined ? Number(body.tokenBudget) : Number(existing.tokenBudget),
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

      if (!action && method === 'DELETE') {
        const res = db.prepare('DELETE FROM api_keys WHERE id = ?').run(keyId)
        if (res.changes === 0) return json({ error: 'api key not found' }, 404)
        return json({ success: true })
      }
    }

    // Settings (including apiKeyExpiries)
    if (pathname === '/api/settings') {
      if (method === 'GET') {
        const upstreamRes = await proxyUpstream(req, url)
        let base: Record<string, unknown> = {}
        if (upstreamRes.ok) {
          try {
            base = (await upstreamRes.json()) as Record<string, unknown>
          } catch {
            base = {}
          }
        }
        return json({ ...base, ...getAllSettings() })
      }
      if (method === 'PUT' || method === 'PATCH' || method === 'POST') {
        const body = await readBody(req)
        const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        for (const [k, v] of Object.entries(body)) {
          upsert.run(k, JSON.stringify(v))
        }
        return json({ success: true, ...getAllSettings() })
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

    // Forward all other API/proxy endpoints to the existing Go mock server
    return proxyUpstream(req, url)
  },
})

console.log(`SQLite+WAL backend listening on http://localhost:${PORT} (db: ${DB_PATH}, mode: ${journalMode})`)
