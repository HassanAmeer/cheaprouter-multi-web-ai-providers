import { Database } from 'bun:sqlite'
import { mkdirSync, statSync } from 'node:fs'
import path from 'node:path'

const PORT = Number(process.env.SQLITE_PORT || 20131)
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
          pipeModels: (counts['custom-models'] || 0) + (counts['curation-models'] || 0),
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
          pipeModels: ['custom-models', 'curation-models'],
          guardrails: ['guardrail-policies'],
          jailbreak: ['jailbreak-presets'],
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

    // Settings (SQLite only)
    if (pathname === '/api/settings') {
      if (method === 'GET') {
        return json({
          customProvidersAllowed: true,
          requireLogin: false,
          ...getAllSettings(),
        })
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

    // Live /models probing for provider-nodes & connections using SQLite credentials
    if (pathname === '/api/provider-nodes/discover-models' && method === 'POST') {
      const body = await readBody(req)
      let baseUrl = String(body.baseUrl || '').trim()
      let apiKey = String(body.apiKey || '').trim()
      const providerId = String(body.providerId || '').trim()
      const nodes = getCollection('provider-nodes')
      const matchedNode =
        nodes.find((n) => n.id === providerId || (baseUrl && String(n.baseUrl || '').trim() === baseUrl)) || null
      if (!baseUrl && matchedNode) baseUrl = String(matchedNode.baseUrl || '').trim()
      if (!apiKey && matchedNode) apiKey = String(matchedNode.apiKey || '').trim()
      if (!apiKey && baseUrl) {
        const conns = getCollection('connections')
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
      const conns = getCollection('connections')
      const conn = conns.find((c) => String(c.id) === connId)
      if (conn) {
        const nodes = getCollection('provider-nodes')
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
      const loadCuration = async () => {
        const existing = db
          .query('SELECT data FROM resources WHERE collection = ? ORDER BY sortOrder ASC, updatedAt DESC')
          .all('curation-models') as Array<{ data: string }>
        return existing.map((r) => JSON.parse(r.data) as Record<string, unknown>)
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
          return json({ ok: true, response: 'OK (SQLite)', latencyMs: 120, status: 200 })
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
          if (action === 'setActive' && typeof body.isActive === 'boolean') {
            target.isActive = body.isActive
          } else if (action === 'setFree' && typeof body.isFree === 'boolean') {
            target.isFree = body.isFree
          } else if (action === 'save') {
            if (target.origInputPrice === undefined) target.origInputPrice = target.inputPrice ?? 0
            if (target.origCachePrice === undefined) target.origCachePrice = target.cachePrice ?? 0
            if (target.origOutputPrice === undefined) target.origOutputPrice = target.outputPrice ?? 0
            if (target.origContextWindow === undefined) target.origContextWindow = target.contextWindow ?? 0
            if (typeof body.customName === 'string') target.customName = body.customName
            if (typeof body.customAlias === 'string') target.customAlias = body.customAlias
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
          upsert.run('curation-models', targetId, JSON.stringify({ ...target, id: targetId }), targetIdx >= 0 ? targetIdx : 0, now)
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

    // Pure SQLite / local endpoints (no mock upstream fallback)
    if (pathname === '/api/version') {
      return json({ version: '2.4.0', backend: 'bun-sqlite' })
    }
    if (pathname === '/api/changelog') {
      return json({ changelog: '# FinalRouter\n\n- SQLite + WAL persistence enabled for all routes.\n' })
    }
    if (pathname === '/api/auth/status') {
      const all = getAllSettings()
      return json({ authenticated: true, requireLogin: Boolean(all.requireLogin) })
    }
    if (pathname === '/api/settings/database/stats') {
      let databaseSizeBytes = 0
      let reclaimableBytes = 0
      try {
        databaseSizeBytes = statSync(DB_PATH).size
      } catch {}
      return json({ databaseSizeBytes, reclaimableBytes, dbPath: DB_PATH, journalMode })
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
      return json({ success: true, pruned: 0, deleted: 0 })
    }
    if (pathname === '/api/guardrails/logs') {
      return json([])
    }
    if (pathname === '/api/jailbreak/models/catalog') {
      return json({ models: [] })
    }
    if (pathname === '/api/jailbreak/usage') {
      return json({ usage: {} })
    }
    if (pathname === '/api/models/health' || pathname === '/api/models/meta' || pathname === '/api/models/deprecations') {
      return json({ ok: true, models: {}, deprecations: {} })
    }
    if (pathname === '/api/providers/client') {
      return json({ providers: [] })
    }
    if (pathname === '/api/cli-tools/all-statuses') {
      return json({ statuses: {} })
    }
    if (pathname === '/api/cli-tools/hermes-profiles') {
      return json({ profiles: ['default'] })
    }
    if (pathname === '/api/headroom/status' || pathname === '/api/tunnel/status' || pathname === '/api/vault/status') {
      return json({ status: 'ok', running: false, enabled: false })
    }
    if (pathname.startsWith('/api/usage/') || pathname.startsWith('/api/analytics/') || pathname.startsWith('/api/cache')) {
      return json({ ok: true, data: [], entries: [], stats: {} })
    }

    return json({ error: `Route not found: ${method} ${pathname}` }, 404)
  },
})

console.log(`SQLite+WAL backend listening on http://localhost:${PORT} (db: ${DB_PATH}, mode: ${journalMode})`)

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
  if (apiKey && !apiKey.startsWith('sk-demo')) {
    headers.Authorization = `Bearer ${apiKey}`
  }
  const start = Date.now()
  try {
    const res = await fetch(endpoint, { headers, signal: AbortSignal.timeout(12000) })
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
