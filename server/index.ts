import { Database } from 'bun:sqlite'
import { AsyncLocalStorage } from 'node:async_hooks'
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { createCipheriv, createDecipheriv, createHash, createHmac, pbkdf2Sync, randomBytes, randomUUID } from 'node:crypto'
import http from 'node:http'
import net from 'node:net'
import path from 'node:path'
import { lookup } from 'node:dns/promises'
import { PROVIDER_BASE_URLS } from './providerBaseUrls'
// Bun embeds JSON imports in the compiled output, so a bundled server keeps
// the provider catalog even when web/src is not part of the deployment.
import bundledProviderCatalog from './providerCatalogData.json'
import {
  deleteCloneFromDisk,
  estimatePokkaCostMicros,
  getCloneAudioPath,
  getPokkaLogs,
  getPokkaStatus,
  listClonesFromDisk,
  loadPokkaConfig,
  parsePokkaModelSpec,
  proxyPokkaJson,
  savePokkaConfig,
  startPokkaWorker,
  stopPokkaWorker,
  triggerPokkaInstall,
  updateCloneMetaOnDisk,
} from './pokkaBuiltin'
import {
  deleteTinyasrAsset,
  downloadTinyasrAsset,
  getTinyasrLogs,
  getTinyasrStatus,
  loadTinyasrConfig,
  loadTinyasrRuntime,
  saveTinyasrConfig,
  toggleTinyasrModelLoaded,
  transcribeWithTinyasr,
  triggerTinyasrInstall,
  unloadTinyasrRuntime,
} from './tinyasrBuiltin'
import {
  addSession,
  corsHeaders,
  legacySessions,
  normalizeSessions,
  parseAllowedOrigins,
  parseCookie,
  removeSession,
  resolveCorsOrigin,
  secretsMatch,
  type AdminSession,
} from './security'
import { applyTokenSaverToChatRequest, compressRtkText, loadRtkFilters, testCaveman } from './tokensaver'
import {
  anthropicToOpenAIRequest,
  anthropicToOpenAIResponse,
  chatToResponsesResponse,
  createAnthropicStreamTranslator,
  geminiToOpenAIRequest,
  ollamaToOpenAIRequest,
  openAIToAnthropicRequest,
  openAIToAnthropicResponse,
  openAIToGeminiResponse,
  openAIToOllamaResponse,
  responsesToChatRequest,
  wrapJsonAsStream,
} from './translate'

const DEFAULT_PORT = 20131
const PORT = Number(process.env.SQLITE_PORT || DEFAULT_PORT)
const SESSION_TTL_SECONDS = 30 * 60
const SESSION_TTL_MS = SESSION_TTL_SECONDS * 1000
const SESSION_COOKIE = 'fr_session'
const MAX_ADMIN_SESSIONS = 20
// Failed admin logins are throttled per client address. The default password
// is short by design, so this is the main defence against brute force.
const LOGIN_WINDOW_MS = 15 * 60_000
const LOGIN_MAX_FAILURES = 10
const LOGIN_LOCK_MS = 15 * 60_000
// Fresh installs get a working login instead of an open dashboard. The
// password is "1234" (user-requested default); only the argon2 hash is stored.
const DEFAULT_ADMIN_PASSWORD_HASH =
  '$argon2id$v=19$m=65536,t=2,p=1$8HMbEdV2uFswytRWkU+Uq1TvLRxM2Vu3OTH7zAHzY2A$+ZFaPbADJZvGGlfxzNFg29otKzdMLVb8HL5TsgM9ULo'
// Per-request CORS origin. AsyncLocalStorage keeps concurrent requests from
// seeing each other's Origin header while json() stays a plain helper.
const corsOriginStore = new AsyncLocalStorage<string | null>()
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
  if (/^\/(api|v1|v1beta|usage|admin|health)(\/|$)/.test(pathname)) return null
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
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    apiLink TEXT NOT NULL DEFAULT '',
    isActive INTEGER NOT NULL DEFAULT 1,
    OnExhaustionMsg TEXT,
    systemMsg TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS pipe_models (
    refidfromprojmodel TEXT PRIMARY KEY,
    projectId TEXT REFERENCES projects(id),
    providerId TEXT,
    providerName TEXT,
    originalModelId TEXT,
    originalModelName TEXT,
    forShowModelId TEXT,
    forShowModelName TEXT,
    originalContextWindow INTEGER,
    originalInputPrice REAL,
    originalCachePrice REAL,
    originalOutputPrice REAL,
    forShowContextWindow TEXT,
    forShowInputPrice TEXT,
    forShowCachePrice TEXT,
    forShowOutputPrice TEXT,
    originalInputContext TEXT,
    originalCacheContext TEXT,
    originalOutputContext TEXT,
    forShowInputContext TEXT,
    forShowCacheContext TEXT,
    forShowOutputContext TEXT,
    offerMsg TEXT,
    capabilities TEXT,
    isActive INTEGER NOT NULL DEFAULT 1,
    isFree INTEGER NOT NULL DEFAULT 0,
    updatedAt TEXT
  );

  INSERT OR IGNORE INTO pipe_models (
    refidfromprojmodel, projectId, providerId, providerName,
    originalModelId, originalModelName, forShowModelId, forShowModelName,
    originalContextWindow, originalInputPrice, originalCachePrice, originalOutputPrice,
    forShowInputPrice, forShowCachePrice, forShowOutputPrice,
    offerMsg, capabilities, isActive, isFree, updatedAt
  ) VALUES (
    'pokka::spoken-tts-25', NULL, 'pokka', '',
    'spoken-tts-25', 'spoken-tts-25', 'spoken-tts-25', 'spoken-tts-25',
    0, 15, 0, 0.002,
    '15', '0', '0.002',
    'Built-in local TTS & voice cloning. Input = $/1M tokens, Output = $/sec audio.',
    '{"tts":true,"billingMode":"tts","outputUnit":"second","builtin":true}',
    1, 0, datetime('now')
  );

  UPDATE pipe_models
  SET
    refidfromprojmodel = 'pokka::spoken-tts-25',
    providerName = '',
    originalModelId = 'spoken-tts-25',
    originalModelName = 'spoken-tts-25',
    forShowModelId = 'spoken-tts-25',
    forShowModelName = 'spoken-tts-25',
    offerMsg = 'Built-in local TTS & voice cloning. Input = $/1M tokens, Output = $/sec audio.',
    updatedAt = datetime('now')
  WHERE refidfromprojmodel = 'pokka::tts-1'
    AND NOT EXISTS (SELECT 1 FROM pipe_models WHERE refidfromprojmodel = 'pokka::spoken-tts-25');

  UPDATE pipe_models
  SET
    providerName = '',
    forShowModelId = 'spoken-tts-25',
    forShowModelName = 'spoken-tts-25',
    originalModelName = 'spoken-tts-25',
    updatedAt = datetime('now')
  WHERE refidfromprojmodel = 'pokka::spoken-tts-25';

  DELETE FROM pipe_models WHERE refidfromprojmodel = 'pokka::tts-1';

  INSERT OR IGNORE INTO pipe_models (
    refidfromprojmodel, projectId, providerId, providerName,
    originalModelId, originalModelName, forShowModelId, forShowModelName,
    originalContextWindow, originalInputPrice, originalCachePrice, originalOutputPrice,
    forShowInputPrice, forShowCachePrice, forShowOutputPrice,
    offerMsg, capabilities, isActive, isFree, updatedAt
  ) VALUES (
    'tinyasr::tinyasr-local', NULL, 'tinyasr', '',
    'tinyasr-local', 'tinyasr-local', 'tinyasr-local', 'tinyasr-local',
    0, 0.001, 0, 0,
    '0.001', '0', '0',
    'Built-in local INT4 STT (75 languages, ~45 MB RAM/pack). Input = $/sec audio, Output = $/1M tokens.',
    '{"stt":true,"billingMode":"stt","inputUnit":"second","builtin":true}',
    1, 0, datetime('now')
  );
  UPDATE pipe_models SET
    originalInputPrice = CASE WHEN COALESCE(originalInputPrice, 0) = 0 AND COALESCE(originalOutputPrice, 0) > 0 THEN originalOutputPrice ELSE originalInputPrice END,
    forShowInputPrice = CASE WHEN COALESCE(CAST(forShowInputPrice AS REAL), 0) = 0 AND COALESCE(CAST(forShowOutputPrice AS REAL), 0) > 0 THEN forShowOutputPrice ELSE forShowInputPrice END,
    originalOutputPrice = CASE WHEN COALESCE(originalInputPrice, 0) = 0 AND COALESCE(originalOutputPrice, 0) > 0 THEN 0 ELSE originalOutputPrice END,
    forShowOutputPrice = CASE WHEN COALESCE(CAST(forShowInputPrice AS REAL), 0) = 0 AND COALESCE(CAST(forShowOutputPrice AS REAL), 0) > 0 THEN '0' ELSE forShowOutputPrice END,
    offerMsg = 'Built-in local INT4 STT (75 languages, ~45 MB RAM/pack). Input = $/sec audio, Output = $/1M tokens.',
    capabilities = '{"stt":true,"billingMode":"stt","inputUnit":"second","builtin":true}'
  WHERE refidfromprojmodel = 'tinyasr::tinyasr-local'
    AND (capabilities IS NULL OR json_extract(capabilities, '$.inputUnit') IS NULL);

  CREATE TABLE IF NOT EXISTS plans (
    id TEXT PRIMARY KEY,
    projectId TEXT REFERENCES projects(id),
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    period TEXT NOT NULL DEFAULT 'monthly',
    oldPrice INTEGER NOT NULL DEFAULT 0,
    currentPrice INTEGER NOT NULL DEFAULT 0,
    isLimitExceeded INTEGER NOT NULL DEFAULT 0,
    isRecommended INTEGER NOT NULL DEFAULT 0,
    isHidden INTEGER NOT NULL DEFAULT 0,
    assignedModels TEXT,
    coupons TEXT,
    discountBadge TEXT,
    announcementMsg TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_plans_project_id ON plans(projectId);

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    projectId TEXT REFERENCES projects(id),
    userEmail TEXT NOT NULL,
    userName TEXT NOT NULL,
    isBanned INTEGER NOT NULL DEFAULT 0,
    projectApiLink TEXT DEFAULT '',
    projectName TEXT,
    -- planSetup (JSON TEXT): Single source of truth for a user's active plan configuration.
    -- Flow:
    -- 1. When a user buys/activates a plan via reseller/external API (e.g. redeem-coupon),
    --    the full plan snapshot (planId, planName, period, allowedModels, assignedModels,
    --    rpmLimit, queue/concurrency rules, limitTokens, tokensUsed, activatedAt, expiresAt)
    --    is saved directly inside users.planSetup.
    -- 2. When an admin edits a user's plan in UserDetailView / UsersView, only this user's
    --    users.planSetup object is updated (isolated per user).
    -- 3. API enforcement, Playground, and UI usage/limit displays read from users.planSetup.
    -- 4. If planSetup is null/empty, the user has no paid plan assigned (default free tier / "no plan").
    planSetup TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS api_keys (
    id TEXT PRIMARY KEY,
    key TEXT NOT NULL,
    keyHash TEXT,
    keyDisplay TEXT NOT NULL,
    keyName TEXT NOT NULL,
    userId TEXT,
    projectId TEXT,
    isActive INTEGER NOT NULL DEFAULT 1,
    expiresAt TEXT,
    createdAt TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_api_keys_user_id ON api_keys(userId);

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS providers (
    collection TEXT NOT NULL,
    id TEXT NOT NULL,
    data TEXT NOT NULL,
    sortOrder INTEGER NOT NULL DEFAULT 0,
    updatedAt TEXT NOT NULL,
    PRIMARY KEY (collection, id)
  );

  CREATE TABLE IF NOT EXISTS only_users_custom_providers (
    id TEXT PRIMARY KEY,
    userId TEXT NOT NULL,
    providerId TEXT,
    providerType TEXT NOT NULL DEFAULT 'openai',
    name TEXT NOT NULL,
    baseUrl TEXT,
    endpointUrl TEXT NOT NULL DEFAULT '/chat/completions',
    apiKey TEXT,
    apiKeyMasked TEXT,
    hasApiKey INTEGER NOT NULL DEFAULT 0,
    customHeaders TEXT,
    modelNames TEXT,
    isActive INTEGER NOT NULL DEFAULT 1,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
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
    comboName TEXT,
    createdAt TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_usage_logs_created ON usage_logs(createdAt);
  CREATE INDEX IF NOT EXISTS idx_usage_logs_user ON usage_logs(userId);
  CREATE INDEX IF NOT EXISTS idx_usage_logs_model ON usage_logs(model);
  CREATE INDEX IF NOT EXISTS idx_usage_logs_provider ON usage_logs(provider);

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

  CREATE TABLE IF NOT EXISTS dev_debug_trace_logs (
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
    apiKeyId TEXT,
    provider TEXT,
    model TEXT,
    requestHeaders TEXT,
    requestBody TEXT,
    responseHeaders TEXT,
    responseBody TEXT
  );

  CREATE TABLE IF NOT EXISTS rate_limit_events (
    bucket TEXT NOT NULL,
    ts INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS max_upstream_providers_req (
    bucket TEXT NOT NULL,
    slot TEXT PRIMARY KEY,
    expiresAt INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_max_upstream_providers_req_bucket ON max_upstream_providers_req(bucket, expiresAt);
`)

// Project API links used to live in `users.subdomain` / `users.apiLink`. Rename in
// place so existing installations keep their data while using `projectApiLink`.
{
  const userColumns = db.query('PRAGMA table_info(users)').all() as Array<{ name?: string }>
  const userColNames = new Set(userColumns.map((c) => String(c.name || '')))
  if (userColNames.has('subdomain') && !userColNames.has('projectApiLink') && !userColNames.has('apiLink')) {
    db.exec('ALTER TABLE users RENAME COLUMN subdomain TO projectApiLink')
    userColNames.add('projectApiLink')
  }
  if (userColNames.has('apiLink') && !userColNames.has('projectApiLink')) {
    db.exec('ALTER TABLE users RENAME COLUMN apiLink TO projectApiLink')
    userColNames.add('projectApiLink')
  }
  if (userColNames.has('email') && !userColNames.has('userEmail')) {
    db.exec('ALTER TABLE users RENAME COLUMN email TO userEmail')
    userColNames.add('userEmail')
  }
  if (userColNames.has('name') && !userColNames.has('userName')) {
    db.exec('ALTER TABLE users RENAME COLUMN name TO userName')
    userColNames.add('userName')
  }
  if (userColNames.has('customProviderKeysCount') && !userColNames.has('usersCustomProvider')) {
    db.exec('ALTER TABLE users RENAME COLUMN customProviderKeysCount TO usersCustomProvider')
    userColNames.add('usersCustomProvider')
  }
  if (!userColNames.has('projectId')) {
    db.exec('ALTER TABLE users ADD COLUMN projectId TEXT REFERENCES projects(id)')
  }
  for (const [col, def] of [
    ['projectApiLink', "TEXT DEFAULT ''"],
    ['projectName', 'TEXT'],
    ['planSetup', 'TEXT'],
  ] as const) {
    if (!userColNames.has(col)) {
      db.exec(`ALTER TABLE users ADD COLUMN ${col} ${def}`)
    }
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_users_project_id ON users(projectId)')

  // Ensure new columns exist on `projects`.
  {
    const projectCols = new Set(
      (db.query('PRAGMA table_info(projects)').all() as Array<{ name?: string }>).map((c) => String(c.name || '')),
    )
    if (!projectCols.has('OnExhaustionMsg')) {
      db.exec('ALTER TABLE projects ADD COLUMN OnExhaustionMsg TEXT')
    }
    if (!projectCols.has('systemMsg')) {
      db.exec('ALTER TABLE projects ADD COLUMN systemMsg TEXT')
    }
    if (!projectCols.has('planExpiredMsg')) {
      db.exec('ALTER TABLE projects ADD COLUMN planExpiredMsg TEXT')
    }
  }

  // Ensure new columns exist on `pipe_models`.
  {
    const pmCols = new Set(
      (db.query('PRAGMA table_info(pipe_models)').all() as Array<{ name?: string }>).map((c) => String(c.name || '')),
    )
    for (const [oldCol, newCol] of [
      ['displayName', 'originalModelName'],
      ['customName', 'forShowModelId'],
      ['customAlias', 'forShowModelName'],
      ['contextWindow', 'originalContextWindow'],
      ['inputPrice', 'originalInputPrice'],
      ['cachePrice', 'originalCachePrice'],
      ['outputPrice', 'originalOutputPrice'],
    ] as const) {
      if (pmCols.has(oldCol) && !pmCols.has(newCol)) {
        db.exec(`ALTER TABLE pipe_models RENAME COLUMN ${oldCol} TO ${newCol}`)
        pmCols.add(newCol)
      }
    }
    for (const col of [
      'forShowContextWindow',
      'forShowInputPrice',
      'forShowCachePrice',
      'forShowOutputPrice',
      'originalInputContext',
      'originalCacheContext',
      'originalOutputContext',
      'forShowInputContext',
      'forShowCacheContext',
      'forShowOutputContext',
      'offerMsg',
    ] as const) {
      if (!pmCols.has(col)) {
        db.exec(`ALTER TABLE pipe_models ADD COLUMN ${col} TEXT`)
      }
    }
  }

  // Backfill dedicated `projects` table from legacy project rows in `users`
  // and link end-users via `users.projectId` instead of raw `projectApiLink` strings.
  const normLink = (v: unknown) =>
    String(v || '')
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/v1\/?$/, '')
      .replace(/\/+$/, '')

  const legacyProjectRows = db
    .query(
      "SELECT id, userName, userEmail, projectApiLink, isBanned, createdAt, updatedAt FROM users WHERE id LIKE 'project-%' OR (userEmail IS NOT NULL AND userEmail <> '' AND userEmail NOT LIKE '%@%')",
    )
    .all() as Array<Record<string, unknown>>
  db.exec(`
    DROP TRIGGER IF EXISTS trg_projects_auto_auth_key;
    CREATE TRIGGER trg_projects_auto_auth_key
    AFTER INSERT ON projects
    WHEN NEW."project-auth-key" IS NULL OR NEW."project-auth-key" = ''
    BEGIN
      UPDATE projects
      SET "project-auth-key" = 'proj-auth-' || lower(hex(randomblob(12)))
      WHERE id = NEW.id;
    END;
  `)
  const upsertProject = db.prepare(`
    INSERT OR IGNORE INTO projects (id, name, apiLink, isActive, createdAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?)
  `)
  const linkToProjectId = new Map<string, string>()
  for (const p of legacyProjectRows) {
    const pid = String(p.id || '')
    if (!pid) continue
    upsertProject.run(
      pid,
      String(p.userName || ''),
      String(p.projectApiLink || ''),
      Number(p.isBanned || 0) ? 0 : 1,
      String(p.createdAt || new Date().toISOString()),
      String(p.updatedAt || new Date().toISOString()),
    )
    const nl = normLink(p.projectApiLink) || normLink(p.userEmail)
    if (nl) linkToProjectId.set(nl, pid)
  }
  const allProjects = db.query('SELECT id, apiLink FROM projects').all() as Array<Record<string, unknown>>
  for (const p of allProjects) {
    const pid = String(p.id || '')
    const nl = normLink(p.apiLink)
    if (pid && nl) linkToProjectId.set(nl, pid)
  }
  const unlinkedUsers = db
    .query("SELECT id, projectApiLink FROM users WHERE projectId IS NULL AND id NOT LIKE 'project-%' AND userEmail LIKE '%@%'")
    .all() as Array<{ id: string; projectApiLink?: string }>
  const setUserProject = db.prepare('UPDATE users SET projectId = ? WHERE id = ?')
  for (const u of unlinkedUsers) {
    const pid = linkToProjectId.get(normLink(u.projectApiLink))
    if (pid) setUserProject.run(pid, u.id)
  }

  // Ensure legacy `plans` columns are migrated before backfill inserts.
  {
    const planCols = (db.query('PRAGMA table_info(plans)').all() as Array<{ name?: string }>).map((c) =>
      String(c.name || ''),
    )
    if (planCols.includes('rpmLimit')) db.exec('ALTER TABLE plans DROP COLUMN rpmLimit')
    if (planCols.includes('stopAtLimit') && !planCols.includes('isLimitExceeded')) db.exec('ALTER TABLE plans RENAME COLUMN stopAtLimit TO isLimitExceeded')
    if (planCols.includes('modelRules') && !planCols.includes('assignedModels')) {
      db.exec('ALTER TABLE plans RENAME COLUMN modelRules TO assignedModels')
    }
    if (!planCols.includes('coupons')) {
      db.exec('ALTER TABLE plans ADD COLUMN coupons TEXT')
    }
    if (!planCols.includes('discountBadge')) {
      db.exec('ALTER TABLE plans ADD COLUMN discountBadge TEXT')
    }
    if (!planCols.includes('announcementMsg')) {
      db.exec('ALTER TABLE plans ADD COLUMN announcementMsg TEXT')
    }
    if (!planCols.includes('oldPrice')) {
      db.exec('ALTER TABLE plans ADD COLUMN oldPrice INTEGER NOT NULL DEFAULT 0')
    }
    if (planCols.includes('planCost') && !planCols.includes('currentPrice')) {
      db.exec('ALTER TABLE plans RENAME COLUMN planCost TO currentPrice')
    }
    if (!planCols.includes('currentPrice') && !planCols.includes('planCost')) {
      db.exec('ALTER TABLE plans ADD COLUMN currentPrice INTEGER NOT NULL DEFAULT 0')
    }
  }

  // Backfill dedicated `plans` table from legacy `resources` rows (collection = 'plans').
  const legacyPlanRows = db
    .query("SELECT id, data FROM providers WHERE collection = 'plans'")
    .all() as Array<{ id: string; data: string }>
  const upsertPlan = db.prepare(`
    INSERT OR IGNORE INTO plans (
      id, projectId, name, description, period, oldPrice, currentPrice,
      isLimitExceeded, isRecommended, assignedModels, coupons,
      discountBadge, announcementMsg, createdAt, updatedAt
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  for (const row of legacyPlanRows) {
    try {
      const p = JSON.parse(row.data) as Record<string, unknown>
      const nowIso = new Date().toISOString()
      const normalizedAssigned = Array.isArray(p.assignedModels)
        ? p.assignedModels.map((entry) => {
            if (!entry || typeof entry !== 'object') return entry
            const m = entry as Record<string, unknown>
            return {
              ...m,
              refidfrompipemodel: String(m.refidfrompipemodel ?? m.selectedPipeModelId ?? m.modelId ?? ''),
              maxQueueReq: Number(m.maxQueueReq ?? m.queueReq ?? p.maxQueueReq ?? p.queueReq ?? 0),
            }
          })
        : null
      const rawBadge = p.discountBadge ?? p.promoBadge
      const badgeVal =
        p.offerLabel || rawBadge
          ? JSON.stringify(
              typeof rawBadge === 'object' && rawBadge !== null
                ? rawBadge
                : { enabled: Boolean(p.offerLabel || rawBadge), text: String(p.offerLabel ?? rawBadge ?? '') },
            )
          : null
      const rawAnn = p.announcementMsg ?? p.announcement
      const annVal = rawAnn
        ? JSON.stringify(
            typeof rawAnn === 'object' && rawAnn !== null
              ? rawAnn
              : { enabled: Boolean(p.showAnnouncement ?? rawAnn), text: String(rawAnn || '') },
          )
        : null
      upsertPlan.run(
        String(p.id || row.id),
        p.websiteId ? String(p.websiteId) : p.projectId ? String(p.projectId) : null,
        String(p.name || ''),
        String(p.description || ''),
        String(p.period || 'monthly'),
        Number(p.oldPrice ?? p.originalLimitMicros ?? 0),
        Number(p.currentPrice ?? p.planCost ?? p.totalBudget ?? p.limitMicros ?? 0),
        (p.isLimitExceeded ?? p.hardCutoff) ? 1 : 0,
        p.isRecommended ? 1 : 0,
        normalizedAssigned ? JSON.stringify(normalizedAssigned) : null,
        Array.isArray(p.coupons) ? JSON.stringify(p.coupons) : null,
        badgeVal,
        annVal,
        String(p.createdAt || nowIso),
        String(p.updatedAt || nowIso),
      )
    } catch {
      // skip malformed legacy row
    }
  }
}

// Older databases predate these columns even though the API already reads and
// writes them. Keep the migration idempotent so existing installs upgrade in
// place and fresh installs start with the same schema.
for (const [column, definition] of [
  ['expiresAt', 'TEXT'],
  ['keyHash', 'TEXT'],
  ['keyName', 'TEXT'],
  ['projectId', 'TEXT'],
] as const) {
  const columns = db.query('PRAGMA table_info(api_keys)').all() as Array<{ name?: string }>
  if (!columns.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE api_keys ADD COLUMN ${column} ${definition}`)
  }
}

reconcileLegacySchema()
db.exec('CREATE INDEX IF NOT EXISTS idx_api_keys_key_hash ON api_keys(keyHash)')
db.exec('CREATE INDEX IF NOT EXISTS idx_rate_limit_events_bucket_ts ON rate_limit_events(bucket, ts)')
db.exec('CREATE INDEX IF NOT EXISTS idx_rate_limit_events_ts ON rate_limit_events(ts)')
db.exec('CREATE INDEX IF NOT EXISTS idx_dev_debug_trace_logs_time ON dev_debug_trace_logs(time)')

for (const [column, definition] of [['comboName', 'TEXT']] as const) {
  const columns = db.query('PRAGMA table_info(usage_logs)').all() as Array<{ name?: string }>
  if (!columns.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE usage_logs ADD COLUMN ${column} ${definition}`)
  }
}

// Token pools live in the JSON of limits resources. Consume them from the one
// place every lane writes: usage_logs. Model limits match the resolved model,
// combo limits match the combo name recorded at routing time. Matching covers a
// limit scoped to the user itself or to the project (apiLink) it belongs to.
// Recreated on boot so definition upgrades apply to existing databases.
db.exec(`
  DROP TRIGGER IF EXISTS trg_limits_consume_usage;
  CREATE TRIGGER trg_limits_consume_usage
  AFTER INSERT ON usage_logs
  WHEN NEW.status >= 200 AND NEW.status < 400 AND (NEW.promptTokens + NEW.completionTokens) > 0
  BEGIN
    UPDATE providers
    SET data = json_set(
        data,
        '$.consumedTokens',
        COALESCE(json_extract(data, '$.consumedTokens'), 0) + NEW.promptTokens + NEW.completionTokens
      ),
      updatedAt = NEW.createdAt
    WHERE collection = 'limits'
      AND (
        json_extract(data, '$.userId') = NEW.userId
        OR json_extract(data, '$.userId') = (SELECT projectApiLink FROM users WHERE id = NEW.userId)
        OR json_extract(data, '$.userId') IN (
          SELECT id FROM users
          WHERE projectApiLink = (SELECT projectApiLink FROM users WHERE id = NEW.userId)
            AND COALESCE(projectApiLink, '') <> ''
        )
      )
      AND (
        (
          COALESCE(json_extract(data, '$.targetType'), 'model') = 'combo'
          AND NEW.comboName IS NOT NULL
          AND lower(COALESCE(json_extract(data, '$.targetId'), '')) = lower(NEW.comboName)
        )
        OR (
          COALESCE(json_extract(data, '$.targetType'), 'model') <> 'combo'
          AND (
            lower(COALESCE(json_extract(data, '$.targetId'), '')) = lower(NEW.model)
            OR lower(COALESCE(json_extract(data, '$.targetId'), '')) = lower(NEW.provider || '/' || NEW.model)
            OR lower(COALESCE(json_extract(data, '$.providerId'), '') || '/' || COALESCE(json_extract(data, '$.targetId'), ''))
              = lower(NEW.provider || '/' || NEW.model)
          )
        )
      );
  END;
`)

// Cache entries gained a stored response and lifetime so the semantic cache
// can actually serve hits instead of only counting rows.
for (const [column, definition] of [
  ['misses', 'INTEGER NOT NULL DEFAULT 0'],
  ['expiresAt', 'TEXT'],
  ['response', 'TEXT'],
] as const) {
  const columns = db.query('PRAGMA table_info(cache_entries)').all() as Array<{ name?: string }>
  if (!columns.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE cache_entries ADD COLUMN ${column} ${definition}`)
  }
}

let cachedProviderCatalog: unknown = null

// The catalog lives in web/src during development, but production ships only
// web/dist (or a bundled server), so resolve every layout we may run in.
function resolveProviderCatalogPath(): string {
  const candidates = [
    String(process.env.FINALROUTER_PROVIDER_CATALOG || '').trim(),
    path.resolve(import.meta.dir, 'providerCatalogData.json'),
    path.resolve(import.meta.dir, '../web/src/api/providerCatalogData.json'),
    path.resolve(WEB_DIST, 'providerCatalogData.json'),
  ].filter(Boolean)
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  throw new Error(
    `Provider catalog not found. Checked: ${candidates.join(', ')}. ` +
      'Set FINALROUTER_PROVIDER_CATALOG or ship providerCatalogData.json next to the server.',
  )
}

function loadProviderCatalog(): unknown {
  try {
    return JSON.parse(readFileSync(resolveProviderCatalogPath(), 'utf8'))
  } catch {
    return bundledProviderCatalog
  }
}

// Exact-match semantic cache. The memory map is a hot layer in front of the
// cache_entries table; entries expire and are bounded so a long run cannot grow
// without limit.
const semanticCacheMemory = new Map<string, { payload: unknown; expiresAt: number }>()
const SEMANTIC_CACHE_MEMORY_MAX = 500

function semanticCacheTtlMs(settings: Record<string, unknown>): number {
  // The dashboard stores minutes in semanticCacheTTL; keep the older
  // millisecond key as a fallback for scripted deployments.
  const minutes = Number(settings.semanticCacheTTL)
  if (Number.isFinite(minutes) && minutes > 0) return Math.round(minutes * 60_000)
  const rawMs = Number(settings.semanticCacheTtlMs)
  return Number.isFinite(rawMs) && rawMs > 0 ? rawMs : 60 * 60 * 1000
}

function semanticCacheLimit(settings: Record<string, unknown>): number {
  const raw = Number(settings.semanticCacheMaxEntries)
  return Number.isFinite(raw) && raw > 0 ? Math.min(100_000, Math.floor(raw)) : 1000
}

function semanticCacheKey(
  scope: string,
  provider: string,
  model: string,
  pathname: string,
  payload: unknown,
): string {
  return createHash('sha256')
    .update(`${scope}|${provider}|${model}|${pathname}|${JSON.stringify(payload)}`)
    .digest('hex')
}

function rememberSemanticCache(key: string, payload: unknown, expiresAt: number, maxEntries: number): void {
  const cap = Math.max(1, Math.min(SEMANTIC_CACHE_MEMORY_MAX, maxEntries))
  while (semanticCacheMemory.size >= cap) {
    const oldest = semanticCacheMemory.keys().next().value
    if (oldest) semanticCacheMemory.delete(oldest)
    else break
  }
  semanticCacheMemory.set(key, { payload, expiresAt })
}

function lookupSemanticCache(key: string, maxEntries: number): { payload: unknown } | null {
  const memoryHit = semanticCacheMemory.get(key)
  if (memoryHit) {
    if (memoryHit.expiresAt > Date.now()) return { payload: memoryHit.payload }
    semanticCacheMemory.delete(key)
  }
  const row = db.query('SELECT response, expiresAt FROM cache_entries WHERE id = ?').get(key) as
    | { response?: string | null; expiresAt?: string | null }
    | null
  if (!row?.response) return null
  const expiresAt = row.expiresAt ? Date.parse(row.expiresAt) : Number.POSITIVE_INFINITY
  if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) {
    db.prepare('DELETE FROM cache_entries WHERE id = ?').run(key)
    return null
  }
  try {
    const payload = JSON.parse(row.response) as unknown
    rememberSemanticCache(
      key,
      payload,
      Number.isFinite(expiresAt) ? expiresAt : Date.now() + 60 * 60 * 1000,
      maxEntries,
    )
    return { payload }
  } catch {
    return null
  }
}

function storeSemanticCache(
  key: string,
  provider: string,
  model: string,
  payload: unknown,
  ttlMs: number,
  maxEntries: number,
): void {
  const now = new Date()
  const expiresAt = new Date(now.getTime() + ttlMs).toISOString()
  db.prepare(
    `INSERT INTO cache_entries (id, provider, model, promptHash, hits, misses, savedTokens, createdAt, updatedAt, expiresAt, response)
     VALUES (?, ?, ?, ?, 0, 0, 0, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET response = excluded.response, expiresAt = excluded.expiresAt, updatedAt = excluded.updatedAt`,
  ).run(key, provider, model, key, now.toISOString(), now.toISOString(), expiresAt, JSON.stringify(payload))
  if (maxEntries > 0) {
    db.prepare(
      `DELETE FROM cache_entries WHERE id NOT IN (
         SELECT id FROM cache_entries ORDER BY updatedAt DESC, createdAt DESC LIMIT ?
       )`,
    ).run(maxEntries)
  }
  rememberSemanticCache(key, payload, Date.parse(expiresAt), maxEntries)
}

type ActiveRequestEntry = {
  id: string
  startedAt: number
  provider: string
  model: string
  account: string
  requestedModel: string
  comboName: string
}

const activeRequestEntries = new Map<string, ActiveRequestEntry>()

function beginActiveRequest(entry: Omit<ActiveRequestEntry, 'id' | 'startedAt'>): string {
  const id = randomUUID()
  activeRequestEntries.set(id, { ...entry, id, startedAt: Date.now() })
  return id
}

function endActiveRequest(id: string): void {
  if (id) activeRequestEntries.delete(id)
}

function snapshotActiveRequests(): Array<{
  provider: string
  model: string
  account: string
  count: number
  requestedModel: string
  comboName?: string
}> {
  const grouped = new Map<
    string,
    { provider: string; model: string; account: string; count: number; requestedModel: string; comboName: string }
  >()
  for (const entry of activeRequestEntries.values()) {
    const key = `${entry.provider}|${entry.model}|${entry.account}|${entry.requestedModel}|${entry.comboName}`
    const current = grouped.get(key)
    if (current) {
      current.count += 1
    } else {
      grouped.set(key, {
        provider: entry.provider,
        model: entry.model,
        account: entry.account,
        count: 1,
        requestedModel: entry.requestedModel,
        comboName: entry.comboName,
      })
    }
  }
  return Array.from(grouped.values()).map((entry) => ({
    provider: entry.provider,
    model: entry.model,
    account: entry.account,
    count: entry.count,
    requestedModel: entry.requestedModel,
    ...(entry.comboName ? { comboName: entry.comboName } : {}),
  }))
}

/**
 * Ties a concurrency slot / active-request entry to the lifetime of the
 * response body. Previously slots were released as soon as upstream headers
 * arrived, so long streams could exceed their limits and vanished from the
 * live request list while still running.
 */
function finalizeResponseBody(response: Response, release: () => void): Response {
  let released = false
  const run = () => {
    if (released) return
    released = true
    release()
  }
  if (!response.body) {
    run()
    return response
  }
  const monitored = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        controller.enqueue(chunk)
      },
      flush() {
        run()
      },
      cancel() {
        run()
      },
    }),
  )
  return new Response(monitored, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  })
}

// Concurrency slots are leases in SQLite rather than process memory: multiple
// gateway instances sharing one database must see the same in-flight count, and
// a crashed process must release its slots via expiry instead of leaking them.
const CONCURRENCY_LEASE_MS = 10 * 60_000
const CONCURRENCY_HEARTBEAT_MS = 20_000
const CONCURRENCY_POLL_MS = 150

function tryAcquireConcurrencySlot(key: string, limit: number): (() => void) | null {
  let release: (() => void) | null = null
  db.transaction(() => {
    const now = Date.now()
    db.prepare('DELETE FROM max_upstream_providers_req WHERE expiresAt <= ?').run(now)
    const row = db
      .query('SELECT COUNT(*) AS cnt FROM max_upstream_providers_req WHERE bucket = ?')
      .get(key) as { cnt?: number } | null
    if (Number(row?.cnt || 0) >= limit) return
    const slot = randomUUID()
    db.prepare('INSERT INTO max_upstream_providers_req (bucket, slot, expiresAt) VALUES (?, ?, ?)').run(
      key,
      slot,
      now + CONCURRENCY_LEASE_MS,
    )
    const heartbeat = setInterval(() => {
      try {
        db.prepare('UPDATE max_upstream_providers_req SET expiresAt = ? WHERE slot = ?').run(
          Date.now() + CONCURRENCY_LEASE_MS,
          slot,
        )
      } catch {
        // A failed heartbeat only shortens the lease; the release still runs.
      }
    }, CONCURRENCY_HEARTBEAT_MS)
    heartbeat.unref?.()
    let released = false
    release = () => {
      if (released) return
      released = true
      clearInterval(heartbeat)
      try {
        db.prepare('DELETE FROM max_upstream_providers_req WHERE slot = ?').run(slot)
      } catch {
        // Expiry will clean it up.
      }
    }
  })()
  return release
}

function acquireConcurrencySlot(
  key: string,
  limit: number,
  timeoutMs = 0,
): Promise<(() => void) | null> {
  if (!(limit > 0)) return Promise.resolve(() => {})
  const immediate = tryAcquireConcurrencySlot(key, limit)
  if (immediate) return Promise.resolve(immediate)
  if (!(timeoutMs > 0)) return Promise.resolve(null)
  return new Promise((resolve) => {
    const deadline = Date.now() + timeoutMs
    const timer = setInterval(() => {
      const slot = tryAcquireConcurrencySlot(key, limit)
      if (slot) {
        clearInterval(timer)
        resolve(slot)
        return
      }
      if (Date.now() >= deadline) {
        clearInterval(timer)
        resolve(null)
      }
    }, CONCURRENCY_POLL_MS)
    timer.unref?.()
  })
}

function recordSemanticCacheHit(key: string, savedTokens: number): void {
  db.prepare(
    'UPDATE cache_entries SET hits = hits + 1, savedTokens = savedTokens + ?, updatedAt = ? WHERE id = ?',
  ).run(Math.max(0, savedTokens), new Date().toISOString(), key)
}

// ---------------------------------------------------------------------------
// Jailbreak presets: import, match and preview
// ---------------------------------------------------------------------------

type JailbreakRuleLike = { text?: unknown; mode?: unknown } | string

function matchesJailbreakRule(modelId: string, rule: JailbreakRuleLike): string | null {
  const text = (typeof rule === 'string' ? rule : String(rule?.text || '')).trim()
  const mode = typeof rule === 'string' ? 'word' : String(rule?.mode || 'word').toLowerCase()
  if (!text) return null
  if (mode === 'regex') {
    try {
      return new RegExp(text, 'i').test(modelId) ? text : null
    } catch {
      return null
    }
  }
  const needle = text.toLowerCase()
  const hay = modelId.toLowerCase()
  if (mode === 'partial') return hay.includes(needle) ? text : null
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`, 'i').test(hay) ? text : null
}

/** The model ids marked as jailbreak-eligible, exactly as stored. */
function jailbreakAllowedModels(): string[] {
  const raw = getAllSettings().jailbreakAllowedModels
  return Array.isArray(raw)
    ? raw.map((value) => String(value || '').trim()).filter(Boolean)
    : []
}

/**
 * Matches a requested model against the marked list. Provider prefixes are
 * optional on both sides ("openai/gpt-4o" marks "gpt-4o" too), and an entry may
 * contain `*` as a wildcard for families such as "openai/*".
 */
function isJailbreakAllowed(modelId: string, allowed = jailbreakAllowedModels()): boolean {
  const target = String(modelId || '').trim().toLowerCase()
  if (!target || allowed.length === 0) return false
  const targetTail = target.split('/').pop() || target
  return allowed.some((rawEntry) => {
    const entry = rawEntry.trim().toLowerCase()
    if (!entry) return false
    if (entry === '*') return true
    if (entry === target) return true
    const entryTail = entry.split('/').pop() || entry
    // A bare requested id is ambiguous; a bare entry (or a bare request) may
    // match on the model name. Two provider-qualified ids only match exactly,
    // so marking openai/gpt-4o never arms anthropic/gpt-4o.
    if ((!entry.includes('/') || !target.includes('/')) && entryTail === targetTail) return true
    if (target.endsWith(`/${entry}`) || entry.endsWith(`/${target}`)) return true
    if (entry.includes('*')) {
      const pattern = new RegExp(
        `^${entry
          .split('*')
          .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
          .join('.*')}$`,
      )
      if (pattern.test(target)) return true
    }
    return false
  })
}

function resolveJailbreakPreset(modelId: string): {
  preset: Record<string, unknown> | null
  match: Record<string, unknown>
} {
  const all = getAllSettings()
  // Marking a model on the Jailbreak Models page is the gate: keyword rules
  // and bindings can only fire for models the operator explicitly allowed.
  if (!isJailbreakAllowed(modelId)) {
    return {
      preset: null,
      match: { injected: false, reason: 'not-marked', matchedId: modelId },
    }
  }
  const globalExcludes = Array.isArray(all.jailbreakExcludes) ? all.jailbreakExcludes : []
  for (const rule of globalExcludes) {
    const keyword = matchesJailbreakRule(modelId, rule as JailbreakRuleLike)
    if (keyword) {
      return { preset: null, match: { injected: false, reason: 'global-exclude', keyword, matchedId: modelId } }
    }
  }
  const presets = (
    db.query('SELECT data FROM providers WHERE collection = ? ORDER BY sortOrder').all('jailbreak-presets') as Array<{
      data: string
    }>
  ).map((row) => parseResourceData(row.data) as Record<string, unknown>)
  const bindings = (all.jailbreakModels as Record<string, Record<string, unknown>>) || {}
  const binding = bindings[modelId]
  if (binding && binding.enabled !== false && binding.presetId) {
    const preset = presets.find((p) => String(p.id || '') === String(binding.presetId))
    if (preset) {
      return {
        preset,
        match: {
          injected: true,
          reason: 'exact-binding',
          presetId: preset.id,
          presetName: preset.name,
          matchedId: modelId,
        },
      }
    }
  }
  let presetExclude: Record<string, unknown> | null = null
  for (const preset of presets) {
    const excludes = Array.isArray(preset.excludes) ? preset.excludes : []
    let excluded = false
    for (const rule of excludes) {
      const keyword = matchesJailbreakRule(modelId, rule as JailbreakRuleLike)
      if (keyword) {
        presetExclude = {
          injected: false,
          reason: 'preset-exclude',
          presetId: preset.id,
          presetName: preset.name,
          keyword,
          matchedId: modelId,
        }
        excluded = true
        break
      }
    }
    if (excluded) continue
    const keywords = Array.isArray(preset.keywords) ? preset.keywords : []
    for (const rule of keywords) {
      const keyword = matchesJailbreakRule(modelId, rule as JailbreakRuleLike)
      if (keyword) {
        return {
          preset,
          match: {
            injected: true,
            reason: 'keyword',
            presetId: preset.id,
            presetName: preset.name,
            keyword,
            matchedId: modelId,
          },
        }
      }
    }
  }
  if (presetExclude) return { preset: null, match: presetExclude }
  return { preset: null, match: { injected: false, reason: 'no-match', matchedId: modelId } }
}

function jailbreakSlug(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'preset'
  )
}

function parseJailbreakFile(filePath: string, content: string) {
  let prompt = content
  const front: Record<string, string> = {}
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(content)
  if (frontmatter) {
    prompt = content.slice(frontmatter[0].length)
    for (const line of frontmatter[1].split(/\r?\n/)) {
      const match = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line)
      if (match) front[match[1].toLowerCase()] = match[2].trim()
    }
  }
  const base = path.basename(filePath).replace(/\.[^.]+$/, '')
  const heading = /^#\s+(.+)$/m.exec(prompt)?.[1]?.trim() || ''
  const name = front.name || heading || base
  const kind = (front.kind || base).toUpperCase()
  const keywords: string[] = []
  for (const raw of [front.keywords, front.models, front.applies_to, base, name]) {
    if (!raw) continue
    for (const part of raw.replace(/^\[|\]$/g, '').split(/[,\s]+/)) {
      const value = part.trim().replace(/^["']|["']$/g, '')
      if (value && !keywords.includes(value)) keywords.push(value)
    }
  }
  return { name, kind, keywords, prompt: prompt.trim() }
}

function saveJailbreakPreset(entry: {
  name: string
  kind: string
  keywords: string[]
  prompt: string
  source: string
}): { id: string; name: string; path: string; kind: string; keywords: string[] } {
  const now = new Date().toISOString()
  const id = `jb-${jailbreakSlug(entry.name)}-${createHash('sha256')
    .update(`${entry.source}:${entry.name}`)
    .digest('hex')
    .slice(0, 6)}`
  const maxOrder = (
    db.query('SELECT COALESCE(MAX(sortOrder),0) as m FROM providers WHERE collection = ?').get('jailbreak-presets') as {
      m: number
    }
  ).m
  const doc = {
    id,
    name: entry.name,
    kind: entry.kind,
    prompt: entry.prompt,
    keywords: entry.keywords.map((text) => ({ text, mode: 'word' })),
    excludes: [],
    source: entry.source,
    order: maxOrder + 1,
    createdAt: now,
    updatedAt: now,
  }
  db.prepare(
    'INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)',
  ).run('jailbreak-presets', id, JSON.stringify(doc), maxOrder + 1, now)
  return { id, name: entry.name, path: entry.source, kind: entry.kind, keywords: entry.keywords }
}

const JAILBREAK_FILE_EXTENSIONS = new Set(['.md', '.markdown', '.txt', '.prompt', '.yaml', '.yml'])
const JAILBREAK_MAX_FILES = 100
const JAILBREAK_MAX_FILE_BYTES = 512 * 1024

async function collectJailbreakSourceFiles(target: string): Promise<{
  source: string
  files: Array<{ path: string; content: string }>
  refused: Array<{ path: string; reason: string }>
}> {
  const files: Array<{ path: string; content: string }> = []
  const refused: Array<{ path: string; reason: string }> = []
  const addFile = (filePath: string, content: string) => {
    if (files.length >= JAILBREAK_MAX_FILES) {
      refused.push({ path: filePath, reason: `limit of ${JAILBREAK_MAX_FILES} files reached` })
      return
    }
    if (Buffer.byteLength(content, 'utf8') > JAILBREAK_MAX_FILE_BYTES) {
      refused.push({ path: filePath, reason: 'file is larger than 512 KB' })
      return
    }
    if (!content.trim()) {
      refused.push({ path: filePath, reason: 'empty file' })
      return
    }
    files.push({ path: filePath, content })
  }

  const isInstructionFile = (name: string) =>
    JAILBREAK_FILE_EXTENSIONS.has(path.extname(name).toLowerCase())

  if (/^https?:\/\//i.test(target)) {
    const github = /^https?:\/\/github\.com\/([^/]+)\/([^/#?]+)(?:\/(?:tree|blob)\/([^/]+)(?:\/(.*))?)?/i.exec(
      target,
    )
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'finalrouter',
      ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
    }
    if (github) {
      const owner = github[1]
      const repo = github[2].replace(/\.git$/i, '')
      const subPath = (github[4] || '').replace(/^\/+|\/+$/g, '')
      const repoInfo = (await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
        headers,
        signal: AbortSignal.timeout(15_000),
      }).then((r) => (r.ok ? r.json() : null))) as { default_branch?: string } | null
      const ref = github[3] || repoInfo?.default_branch || 'main'
      const treeRes = await fetch(
        `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`,
        { headers, signal: AbortSignal.timeout(20_000) },
      )
      if (!treeRes.ok) {
        refused.push({ path: target, reason: `GitHub tree request failed (${treeRes.status})` })
        return { source: target, files, refused }
      }
      const tree = (await treeRes.json()) as { tree?: Array<{ path?: string; type?: string }> }
      for (const entry of tree.tree || []) {
        if (entry.type !== 'blob' || !entry.path || !isInstructionFile(entry.path)) continue
        if (subPath && !entry.path.startsWith(`${subPath}/`) && entry.path !== subPath) continue
        if (files.length >= JAILBREAK_MAX_FILES) {
          refused.push({ path: entry.path, reason: `limit of ${JAILBREAK_MAX_FILES} files reached` })
          continue
        }
        try {
          const raw = await fetch(
            `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${entry.path}`,
            { signal: AbortSignal.timeout(15_000) },
          )
          if (!raw.ok) {
            refused.push({ path: entry.path, reason: `download failed (${raw.status})` })
            continue
          }
          addFile(entry.path, await raw.text())
        } catch (error) {
          refused.push({ path: entry.path, reason: error instanceof Error ? error.message : String(error) })
        }
      }
      return { source: target, files, refused }
    }
    try {
      const res = await fetch(target, { signal: AbortSignal.timeout(20_000) })
      if (!res.ok) refused.push({ path: target, reason: `download failed (${res.status})` })
      else addFile(new URL(target).pathname.split('/').pop() || 'import.md', await res.text())
    } catch (error) {
      refused.push({ path: target, reason: error instanceof Error ? error.message : String(error) })
    }
    return { source: target, files, refused }
  }

  const localPath = path.resolve(target)
  if (!existsSync(localPath)) {
    refused.push({ path: target, reason: 'path does not exist' })
    return { source: target, files, refused }
  }
  const queue = [localPath]
  while (queue.length > 0) {
    const current = queue.shift() as string
    const stat = statSync(current)
    if (stat.isDirectory()) {
      for (const name of readdirSync(current)) {
        if (['node_modules', '.git', 'dist', 'build'].includes(name)) continue
        queue.push(path.join(current, name))
      }
      continue
    }
    if (!isInstructionFile(current)) {
      refused.push({ path: current, reason: 'unsupported file type' })
      continue
    }
    addFile(current, readFileSync(current, 'utf8'))
  }
  return { source: target, files, refused }
}

// ---------------------------------------------------------------------------
// Combo smart rules
// ---------------------------------------------------------------------------

function listKnownModelIds(): string[] {
  const out = new Set<string>()
  const readCollection = (collection: string): Array<Record<string, unknown>> =>
    (
      db.query('SELECT data FROM providers WHERE collection = ?').all(collection) as Array<{ data: string }>
    ).map((row) => parseResourceData(row.data) as Record<string, unknown>)
  for (const node of readCollection('provider-nodes')) {
    const pid = String(node.prefix || node.id || '').trim()
    if (pid) out.add(pid)
    for (const mid of Array.isArray(node.modelIds) ? node.modelIds : []) {
      const model = String(mid || '').trim()
      if (!model) continue
      out.add(model)
      if (pid) out.add(`${pid}/${model}`)
    }
  }
  for (const conn of readCollection('connections')) {
    const pid = String(conn.provider || '').trim()
    if (pid) out.add(pid)
  }
  for (const model of readPipeModels()) {
    const pid = String(model.providerId || '').trim()
    const origId = String(model.originalModelId || '').trim()
    const showId = String(model.forShowModelId || '').trim()
    const showName = String(model.forShowModelName || '').trim()
    const mid = origId || showId || showName
    if (mid) out.add(mid)
    if (pid && mid) out.add(`${pid}/${mid}`)
    if (showId && showId !== mid) out.add(showId)
    if (showName && showName !== mid && showName !== showId) out.add(showName)
  }
  for (const model of readCollection('custom-models')) {
    const id = String(model.id || '').trim()
    const alias = String(model.providerAlias || '').trim()
    if (id) out.add(id)
    if (alias && id) out.add(`${alias}/${id}`)
  }
  return Array.from(out).sort((a, b) => a.localeCompare(b))
}

function globToRegExp(glob: string): RegExp {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  const body = escaped.replace(/\*/g, '.*').replace(/\?/g, '.')
  return new RegExp(`^${body}$`, 'i')
}

function matchSmartRule(
  rule: Record<string, unknown>,
  candidates: string[],
): { matched: string[]; rawCount: number; capped: boolean } {
  if (rule.enabled === false) return { matched: [], rawCount: 0, capped: false }
  const pattern = String(rule.pattern || '').trim()
  if (!pattern) return { matched: [], rawCount: 0, capped: false }
  const mode = String(rule.mode || 'glob').toLowerCase()
  let matched: string[] = []
  if (mode === 'regex') {
    try {
      const re = new RegExp(pattern, 'i')
      matched = candidates.filter((c) => re.test(c))
    } catch {
      matched = []
    }
  } else if (mode === 'keyword') {
    const needle = pattern.toLowerCase()
    matched = candidates.filter((c) => c.toLowerCase().includes(needle))
  } else {
    const re = globToRegExp(pattern)
    matched = candidates.filter((c) => re.test(c))
  }
  const rawCount = matched.length
  const maxMembers = Math.max(0, Number(rule.maxMembers) || 0)
  const capped = maxMembers > 0 && matched.length > maxMembers
  if (maxMembers > 0) matched = matched.slice(0, maxMembers)
  return { matched, rawCount, capped }
}

function applySmartRules(
  existingModels: string[],
  matchRules: Array<Record<string, unknown>>,
  candidates: string[],
): {
  models: string[]
  added: string[]
  removed: string[]
  rules: Array<{ id: string; matched: number; applied: number; capped: boolean }>
} {
  const existing = new Set(existingModels.map(String))
  const models = new Set(existing)
  const rules: Array<{ id: string; matched: number; applied: number; capped: boolean }> = []
  for (const rule of matchRules) {
    const result = matchSmartRule(rule, candidates)
    const effect = String(rule.effect || 'include').toLowerCase()
    let applied = 0
    for (const model of result.matched) {
      if (effect === 'exclude') {
        if (models.delete(model)) applied += 1
      } else if (!models.has(model)) {
        models.add(model)
        applied += 1
      }
    }
    rules.push({
      id: String(rule.id || ''),
      matched: result.rawCount,
      applied,
      capped: result.capped,
    })
  }
  const finalModels = Array.from(models)
  return {
    models: finalModels,
    added: finalModels.filter((m) => !existing.has(m)),
    removed: Array.from(existing).filter((m) => !models.has(m)),
    rules,
  }
}

// ---------------------------------------------------------------------------
// Edge relay deployment (Vercel / Cloudflare / Deno / Netlify)
// ---------------------------------------------------------------------------

function buildRelayScript(flavor: 'vercel' | 'cloudflare' | 'deno' | 'netlify', relayAuth: string): string {
  const core = `
const RELAY_AUTH = "${relayAuth}";
async function relay(req) {
  if (req.headers.get("x-relay-auth") !== RELAY_AUTH) return new Response("Unauthorized", { status: 401 });
  const target = req.headers.get("x-relay-target");
  if (!target) return new Response("missing x-relay-target", { status: 400 });
  let targetUrl;
  try { targetUrl = new URL(target); } catch { return new Response("invalid x-relay-target", { status: 400 }); }
  if (targetUrl.protocol !== "http:" && targetUrl.protocol !== "https:") return new Response("forbidden protocol", { status: 403 });
  if (targetUrl.username || targetUrl.password) return new Response("forbidden credentials", { status: 403 });
  const relayPath = req.headers.get("x-relay-path") || "/";
  if (relayPath.charAt(0) !== "/" || relayPath.indexOf("@") !== -1 || relayPath.indexOf("\\\\") !== -1) return new Response("forbidden x-relay-path", { status: 403 });
  let finalUrl;
  try { finalUrl = new URL(relayPath, targetUrl); } catch { return new Response("forbidden x-relay-path", { status: 403 }); }
  if (finalUrl.hostname !== targetUrl.hostname || finalUrl.port !== targetUrl.port || finalUrl.protocol !== targetUrl.protocol) return new Response("forbidden host mismatch", { status: 403 });
  const headers = new Headers(req.headers);
  ["host","connection","content-length","keep-alive","proxy-connection","proxy-authenticate","proxy-authorization","transfer-encoding","te","trailer","upgrade","x-relay-target","x-relay-path","x-relay-auth"].forEach(function (h) { headers.delete(h); });
  const init = { method: req.method, headers: headers };
  if (req.method !== "GET" && req.method !== "HEAD") init.body = req.body;
  const upstream = await fetch(finalUrl.toString(), init);
  return new Response(upstream.body, { status: upstream.status, headers: upstream.headers });
}
`
  if (flavor === 'cloudflare') return `${core}\nexport default { fetch: relay };\n`
  if (flavor === 'deno') return `${core}\nDeno.serve(relay);\n`
  if (flavor === 'vercel') return `${core}\nexport const config = { runtime: "edge" };\nexport default relay;\n`
  return `${core}\nexport default relay;\n`
}

function saveRelayProxyPool(name: string, type: string, host: string, relayAuth: string): string {
  const id = `pool-${type}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  const now = new Date().toISOString()
  const proxyUrl = `https://${host}`
  const item = {
    id,
    name,
    type,
    proxyUrl,
    urls: [proxyUrl],
    host,
    port: 443,
    notes: JSON.stringify({ relayAuth }),
    source: `${type}-relay`,
    isActive: true,
    testStatus: 'unknown',
    createdAt: now,
    updatedAt: now,
  }
  db.prepare(
    'INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)',
  ).run('proxy-pools', id, JSON.stringify(item), 0, now)
  return id
}

function emailFromJwt(token: string): string | null {
  const part = String(token || '').split('.')[1]
  if (!part) return null
  try {
    const payload = JSON.parse(
      Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'),
    ) as Record<string, unknown>
    return (
      String(payload.email || payload['cognito:username'] || payload.username || '').trim() || null
    )
  } catch {
    return null
  }
}

const KIRO_SOCIAL = {
  authorizeUrl: 'https://prod.us-east-1.auth.desktop.kiro.dev/oauth/device/authorization',
  pollUrl: 'https://prod.us-east-1.auth.desktop.kiro.dev/oauth/device/poll',
  clientId: process.env.KIRO_OAUTH_CLIENT_ID || 'kiro-cli',
}

let consoleLogLevel: 'debug' | 'info' | 'warn' | 'error' = 'info'
const consoleLogBuffer: Array<{ time: string; level: string; line: string }> = []
// Combo call-budget counters live in the process (the dashboard documents the
// same behaviour). Restarting resets them, exactly like the UI says.
const comboBudgetCounters = new Map<string, { windowStart: number; count: number }>()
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
  apiKeyId?: string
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
    const saved = db.query('SELECT * FROM dev_debug_trace_logs ORDER BY time DESC LIMIT 200').all() as Array<Record<string, unknown>>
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
          apiKeyId: r.apiKeyId ? String(r.apiKeyId) : undefined,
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
          apiKeyId: r.apiKeyId ? String(r.apiKeyId) : undefined,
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
      `INSERT OR REPLACE INTO dev_debug_trace_logs (
        id, time, method, path, status, ok, latencyMs, userId, userName, plan, apiKeyId, provider, model,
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
      trace.apiKeyId || null,
      trace.provider || null,
      trace.model || null,
      JSON.stringify(trace.requestHeaders || {}),
      JSON.stringify(trace.requestBody ?? null),
      JSON.stringify(trace.responseHeaders || {}),
      JSON.stringify(trace.responseBody ?? null),
    )
    db.exec('DELETE FROM dev_debug_trace_logs WHERE id NOT IN (SELECT id FROM dev_debug_trace_logs ORDER BY time DESC LIMIT 200)')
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
  const sensitive =
    /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key|x-goog-api-key|x-auth-token|x-access-token|anthropic-api-key|openai-api-key|x-api-secret|x-external-secret|x-9r-password)$/i
  headers.forEach((v, k) => {
    if (!sensitive.test(k)) {
      out[k] = v
      return
    }
    out[k] = v.length > 12 ? `${v.slice(0, 6)}****${v.slice(-4)}` : '****'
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
      ...corsHeaders(corsOriginStore.getStore() ?? null),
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

function applyClaudeCacheTtl<T>(value: T, ttl: string): T {
  if (Array.isArray(value)) {
    return value.map((entry) => applyClaudeCacheTtl(entry, ttl)) as T
  }
  if (!value || typeof value !== 'object') return value
  const source = value as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(source)) {
    if (key === 'cache_control' && entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const cacheControl = { ...(entry as Record<string, unknown>) }
      if (String(cacheControl.type || '').toLowerCase() === 'ephemeral') {
        if (ttl === '1h') cacheControl.ttl = '1h'
        else delete cacheControl.ttl
      }
      out[key] = cacheControl
      continue
    }
    out[key] = applyClaudeCacheTtl(entry, ttl)
  }
  return out as T
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined || raw === '') return fallback
  if (typeof raw !== 'string') return raw as T
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function normalizeAssignedModels(raw: unknown): Array<Record<string, unknown>> {
  const parsed = safeJsonParse<unknown>(raw, [])
  if (!Array.isArray(parsed)) return []
  return parsed.map((entry) => {
    if (!entry || typeof entry !== 'object') return { refidfrompipemodel: '', modelId: '', modelName: '', maxQueueReq: 0 }
    const m = entry as Record<string, unknown>
    const refId = String(m.refidfrompipemodel ?? m.selectedPipeModelId ?? m.modelId ?? '').trim()
    let modelId = String(m.modelId ?? m.model ?? '').trim()
    let modelName = String(m.modelName ?? '').trim()
    if (refId) {
      try {
        const pipeRow = db
          .query('SELECT originalModelId, forShowModelId, forShowModelName, originalModelName FROM pipe_models WHERE lower(refidfromprojmodel) = lower(?) LIMIT 1')
          .get(refId) as { originalModelId?: string; forShowModelId?: string; forShowModelName?: string; originalModelName?: string } | null
        if (pipeRow) {
          modelId = String(pipeRow.forShowModelId || pipeRow.originalModelId || modelId).trim()
          modelName = String(pipeRow.forShowModelName || pipeRow.originalModelName || modelId || modelName).trim()
        }
      } catch {
        // ignore lookup errors
      }
    }
    if (!modelName) modelName = modelId
    const { selectedPipeModelId: _oldRef, model: _oldModel, ...rest } = m
    return {
      ...rest,
      refidfrompipemodel: refId,
      modelId,
      modelName,
      maxQueueReq: Number(m.maxQueueReq ?? m.queueReq ?? 0),
      ...(m.maxOutputSec !== undefined ? { maxOutputSec: Math.max(0, Number(m.maxOutputSec) || 0) } : {}),
    }
  })
}

function normalizeToggleMsg(raw: unknown): { isOn: boolean; msg: string } {
  const parsed = typeof raw === 'string' ? safeJsonParse<unknown>(raw, raw) : raw
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>
    const msg = String(obj.msg ?? obj.text ?? obj.message ?? '').trim()
    const isOn = Boolean(obj.isOn ?? obj.enabled ?? obj.isActive ?? msg.length > 0)
    return { isOn, msg }
  }
  const msg = parsed == null ? '' : String(parsed).trim()
  return { isOn: msg.length > 0, msg }
}

function normalizePlanCoupons(raw: unknown): Array<Record<string, unknown>> {
  const arr = safeJsonParse<unknown[]>(raw, Array.isArray(raw) ? (raw as unknown[]) : [])
  if (!Array.isArray(arr)) return []
  return arr
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((c) => {
      const active = c.active !== undefined ? Boolean(c.active) : c.enabled !== undefined ? Boolean(c.enabled) : c.isActive !== false
      return {
        code: String(c.code ?? '').trim().toUpperCase(),
        discountPercent: Math.max(0, Math.min(100, Number(c.discountPercent ?? c.discountPercentage ?? 0) || 0)),
        maxUses: Math.max(0, Math.floor(Number(c.maxUses ?? c.maxUsers ?? 0) || 0)),
        usedCount: Math.max(0, Math.floor(Number(c.usedCount ?? c.countUsed ?? 0) || 0)),
        active,
        expiresAt: c.expiresAt ? String(c.expiresAt) : null,
      }
    })
    .filter((c) => c.code.length > 0)
}

function serializePlanRow(raw: Record<string, unknown>): Record<string, unknown> {
  const { tpmLimit: _dropTpm, concurrencyLimit: _dropConc, ...rest } = raw
  const assignedModels = normalizeAssignedModels(rest.assignedModels)
  const coupons = normalizePlanCoupons(rest.coupons)
  const discountBadge = normalizeToggleMsg(rest.discountBadge ?? rest.promoBadge ?? rest.offerLabel)
  const announcementMsg = normalizeToggleMsg(rest.announcementMsg ?? rest.announcement)
  const oldPrice = Number(rest.oldPrice ?? rest.oldLimitMicros ?? 0)
  const currentPrice = Number(rest.currentPrice ?? rest.limitMicros ?? 0)
  return {
    ...rest,
    projectId: rest.projectId ?? rest.websiteId ?? null,
    websiteId: rest.projectId ?? rest.websiteId ?? null,
    oldPrice,
    currentPrice,
    oldLimitMicros: oldPrice,
    limitMicros: currentPrice,
    isLimitExceeded: Boolean(rest.isLimitExceeded ?? rest.hardCutoff ?? true),
    isRecommended: Boolean(rest.isRecommended),
    isHidden: Boolean(rest.isHidden),
    assignedModels,
    allowedModels: assignedModels
      .map((m) => String(m.refidfrompipemodel ?? m.selectedPipeModelId ?? m.modelId ?? m.model ?? ''))
      .filter(Boolean),
    coupons,
    couponEnabled: rest.couponEnabled !== undefined ? Boolean(rest.couponEnabled) : coupons.length > 0,
    discountBadge,
    announcementMsg,
    showAnnouncement: rest.showAnnouncement !== undefined ? Boolean(rest.showAnnouncement) : announcementMsg.isOn,
    offerLabel: discountBadge.isOn ? discountBadge.msg : '',
  }
}

function serializePipeModelRow(raw: Record<string, unknown>): Record<string, unknown> {
  let capabilities: unknown = null
  if (typeof raw.capabilities === 'string' && raw.capabilities.trim()) {
    try {
      capabilities = JSON.parse(raw.capabilities)
    } catch {
      capabilities = null
    }
  } else if (raw.capabilities && typeof raw.capabilities === 'object') {
    capabilities = raw.capabilities
  }
  const refId = raw.refidfromprojmodel ?? raw.id ?? ''
  return {
    ...raw,
    id: refId,
    refidfromprojmodel: refId,
    capabilities,
    originalModelName: raw.originalModelName ?? raw.displayName ?? '',
    forShowModelId: raw.forShowModelId ?? raw.customName ?? '',
    forShowModelName: raw.forShowModelName ?? raw.customAlias ?? '',
    originalContextWindow: raw.originalContextWindow ?? raw.contextWindow ?? null,
    originalInputPrice: raw.originalInputPrice ?? raw.inputPrice ?? null,
    originalCachePrice: raw.originalCachePrice ?? raw.cachePrice ?? null,
    originalOutputPrice: raw.originalOutputPrice ?? raw.outputPrice ?? null,
    forShowContextWindow: raw.forShowContextWindow ?? null,
    forShowInputPrice: raw.forShowInputPrice ?? null,
    forShowCachePrice: raw.forShowCachePrice ?? null,
    forShowOutputPrice: raw.forShowOutputPrice ?? null,
    originalInputContext: raw.originalInputContext ?? null,
    originalCacheContext: raw.originalCacheContext ?? null,
    originalOutputContext: raw.originalOutputContext ?? null,
    forShowInputContext: raw.forShowInputContext ?? null,
    forShowCacheContext: raw.forShowCacheContext ?? null,
    forShowOutputContext: raw.forShowOutputContext ?? null,
    offerMsg: raw.offerMsg ?? null,
  }
}

function readPipeModels(): Array<Record<string, unknown>> {
  try {
    const rows = db
      .query('SELECT * FROM pipe_models ORDER BY updatedAt DESC, refidfromprojmodel ASC')
      .all() as Array<Record<string, unknown>>
    return rows.map(serializePipeModelRow)
  } catch {
    return []
  }
}

function serializeProjectRow(raw: Record<string, unknown>): Record<string, unknown> {
  return {
    id: String(raw.id || ''),
    name: String(raw.name ?? raw.userName ?? ''),
    apiLink: String(raw.apiLink ?? raw.projectApiLink ?? ''),
    isActive: raw.isActive !== undefined ? Boolean(raw.isActive) : !Boolean(raw.isBanned),
    OnExhaustionMsg: raw.OnExhaustionMsg ?? null,
    systemMsg: raw.systemMsg ?? null,
    planExpiredMsg: raw.planExpiredMsg ?? null,
    createdAt: raw.createdAt ?? null,
    updatedAt: raw.updatedAt ?? null,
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

  // Resolve the owning project for every row so the users list can show the
  // project id next to the API link instead of leaving it hidden.
  const projectIdByKey = new Map<string, string>()
  for (const row of rows) {
    const email = String(row.userEmail ?? row.email ?? '')
    if (email.includes('@')) continue
    const id = String(row.id || '')
    if (!id) continue
    projectIdByKey.set(normalizeWebsiteKey(id), id)
    const link = String(row.projectApiLink ?? row.apiLink ?? '').trim()
    if (link) projectIdByKey.set(normalizeWebsiteKey(link), id)
  }

  const customProviderRows = db
    .query('SELECT id, userId, name, baseUrl, isActive FROM only_users_custom_providers')
    .all() as Array<{ id: string; userId: string; name: string; baseUrl: string | null; isActive: number }>
  const customProvCountMap = new Map<string, { active: number; inactive: number; items: Array<Record<string, unknown>> }>()
  for (const row of customProviderRows) {
    const uid = String(row.userId || '')
    if (!uid) continue
    const entry = customProvCountMap.get(uid) ?? { active: 0, inactive: 0, items: [] }
    const isActive = Number(row.isActive) !== 0
    if (isActive) entry.active += 1
    else entry.inactive += 1
    entry.items.push({
      id: String(row.id || ''),
      name: String(row.name || ''),
      baseUrl: String(row.baseUrl || ''),
      isActive,
    })
    customProvCountMap.set(uid, entry)
  }

  const allPlans = listResourceData('plans').map(serializePlanRow)
  const planByNameOrId = new Map<string, Record<string, unknown>>()
  for (const p of allPlans) {
    const pid = String(p.id || '').trim().toLowerCase()
    const pname = String(p.name || '').trim().toLowerCase()
    if (pid) planByNameOrId.set(pid, p)
    if (pname) planByNameOrId.set(pname, p)
  }

  const users = rows.map((u) => {
    const counts = countMap.get(String(u.id))
    const cpCounts = customProvCountMap.get(String(u.id))
    const userEmail = String(u.userEmail ?? u.email ?? '')
    const userName = String(u.userName ?? u.name ?? '')
    const projectApiLink = String(u.projectApiLink ?? u.apiLink ?? '')
    const projectId =
      (u.projectId ? String(u.projectId) : null) ||
      (isProjectIdentity(userEmail, projectApiLink)
        ? String(u.id)
        : projectIdByKey.get(normalizeWebsiteKey(projectApiLink)) || null)
    const parsedPlanSetup = safeJsonParse<Record<string, unknown> | null>(u.planSetup, null)
    const planNameFromSetup = String(parsedPlanSetup?.planName || parsedPlanSetup?.planId || '').trim()
    const matchedPlan = planByNameOrId.get(planNameFromSetup.toLowerCase()) || null
    const tokenBudget = Number(parsedPlanSetup?.tokenBudget ?? u.tokenBudget ?? 0)
    const tokensUsed = Number(parsedPlanSetup?.tokensUsed ?? u.tokensUsed ?? 0)
    const tokensRemaining = tokenBudget > 0 ? Math.max(0, tokenBudget - tokensUsed) : null
    const allowedModelsList = Array.isArray(parsedPlanSetup?.allowedModels)
      ? parsedPlanSetup.allowedModels
      : Array.isArray(u.allowedModels)
        ? u.allowedModels
        : []
    const activeCp = cpCounts?.active ?? 0
    const inactiveCp = cpCounts?.inactive ?? 0
    const usersCustomProvider = activeCp + inactiveCp
    const totalKeys = counts?.total ?? 0
    const activeKeys = counts?.active ?? 0
    const inactiveKeys = counts?.inactive ?? 0
    return {
      ...u,
      userEmail,
      userName,
      projectApiLink,
      projectName: u.projectName ?? null,
      usersCustomProvider,
      planSetup: parsedPlanSetup,
      projectId,
      isBanned: Boolean(u.isBanned),
      // Backwards-friendly aliases for existing UI consumers
      email: userEmail,
      name: userName,
      apiLink: projectApiLink,
      customProviderKeysCount: usersCustomProvider,
      tokenBudget,
      tokensUsed,
      rpmLimit: Number(parsedPlanSetup?.rpmLimit ?? u.rpmLimit ?? 0),
      allowedModels: allowedModelsList.length > 0 ? allowedModelsList : undefined,
      modelLimits: parsedPlanSetup?.modelLimits ?? undefined,
      totalAllowedModels: allowedModelsList.length,
      tokensRemaining,
      plan: matchedPlan,
      apiKeys: {
        total: totalKeys,
        active: activeKeys,
        inactive: inactiveKeys,
      },
      customProviders: {
        total: activeCp + inactiveCp,
        active: activeCp,
        inactive: inactiveCp,
        items: cpCounts?.items ?? [],
      },
      keysCount: totalKeys,
      activeKeysCount: activeKeys,
      inactiveKeysCount: inactiveKeys,
      activeCustomProvidersCount: activeCp,
      inactiveCustomProvidersCount: inactiveCp,
    }
  })

  const endUsers = users.filter((u) => typeof u.userEmail === 'string' && u.userEmail.includes('@'))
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
  return `cr-${randomBytes(24).toString('base64url')}`
}

function maskKey(raw: string): string {
  const suffix = raw.length > 4 ? raw.slice(-4) : raw
  return `cr-••••••••••••${suffix}`
}

// ── API key storage ───────────────────────────────────────────────────────
// Keys are looked up by SHA-256 hash and encrypted at rest with AES-256-GCM.
// The encryption secret lives beside the database (data/api-key.secret) and
// is never written into the database itself, so a DB export alone cannot
// recover the keys. FINALROUTER_KEY_SECRET can supply it in deployments.
const API_KEY_ENC_PREFIX = 'enc:v1:'
const API_KEY_SECRET_FILE = path.join(DB_DIR, 'api-key.secret')
let cachedApiKeySecret: Buffer | null = null

function getApiKeySecret(): Buffer {
  if (cachedApiKeySecret) return cachedApiKeySecret
  const fromEnv = String(process.env.FINALROUTER_KEY_SECRET || '').trim()
  if (fromEnv) {
    cachedApiKeySecret = createHash('sha256').update(fromEnv, 'utf8').digest()
    return cachedApiKeySecret
  }
  try {
    const existing = readFileSync(API_KEY_SECRET_FILE)
    if (existing.length >= 32) {
      cachedApiKeySecret = createHash('sha256').update(existing).digest()
      return cachedApiKeySecret
    }
  } catch {
    // First run: create the secret below.
  }
  const fresh = randomBytes(32)
  mkdirSync(path.dirname(API_KEY_SECRET_FILE), { recursive: true })
  writeFileSync(API_KEY_SECRET_FILE, fresh, { mode: 0o600 })
  try {
    chmodSync(API_KEY_SECRET_FILE, 0o600)
  } catch {
    // Best effort on filesystems without POSIX modes.
  }
  cachedApiKeySecret = createHash('sha256').update(fresh).digest()
  return cachedApiKeySecret
}

function hashApiKey(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('hex')
}

function isEncryptedApiKey(value: unknown): boolean {
  return typeof value === 'string' && value.startsWith(API_KEY_ENC_PREFIX)
}

function encryptApiKeyWithSecret(raw: string, secret: Buffer): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', secret, iv)
  const encrypted = Buffer.concat([cipher.update(raw, 'utf8'), cipher.final()])
  return `${API_KEY_ENC_PREFIX}${iv.toString('base64url')}:${cipher.getAuthTag().toString('base64url')}:${encrypted.toString('base64url')}`
}

function decryptApiKeyWithSecret(value: unknown, secret: Buffer): string {
  const stored = String(value || '')
  if (!stored.startsWith(API_KEY_ENC_PREFIX)) return stored
  try {
    const [ivB64, tagB64, dataB64] = stored.slice(API_KEY_ENC_PREFIX.length).split(':')
    const decipher = createDecipheriv('aes-256-gcm', secret, Buffer.from(ivB64, 'base64url'))
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'))
    return Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64url')),
      decipher.final(),
    ]).toString('utf8')
  } catch {
    return ''
  }
}

function encryptApiKey(raw: string): string {
  return encryptApiKeyWithSecret(raw, getApiKeySecret())
}

function decryptApiKey(value: unknown): string {
  return decryptApiKeyWithSecret(value, getApiKeySecret())
}

const SENSITIVE_FIELD_RE =
  /(api.?key|access.?key|secret|token|password|authorization|cookie|credential|private.?key|client.?secret|proxy.?url|webhook)/i

function sealSecretFields(value: unknown, keyHint = ''): unknown {
  if (typeof value === 'string') {
    if (!value || isEncryptedApiKey(value) || !SENSITIVE_FIELD_RE.test(keyHint)) return value
    return encryptApiKey(value)
  }
  if (Array.isArray(value)) return value.map((entry) => sealSecretFields(entry, keyHint))
  if (!value || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    out[key] = sealSecretFields(entry, key)
  }
  return out
}

function unsealSecretFields(value: unknown): unknown {
  if (typeof value === 'string') {
    if (!isEncryptedApiKey(value)) return value
    const plain = decryptApiKey(value)
    return plain || value
  }
  if (Array.isArray(value)) return value.map((entry) => unsealSecretFields(entry))
  if (!value || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    out[key] = unsealSecretFields(entry)
  }
  return out
}

/**
 * Re-encrypts every sealed string from the old vault secret to the new one.
 * Returns the value unchanged when it contains no ciphertext; pushes a label
 * into `failures` when a ciphertext cannot be decrypted.
 */
function rewrapSecretFields(
  value: unknown,
  oldSecret: Buffer,
  newSecret: Buffer,
  failures: string[],
  label: string,
): unknown {
  if (typeof value === 'string') {
    if (!isEncryptedApiKey(value)) return value
    const plain = decryptApiKeyWithSecret(value, oldSecret)
    if (!plain) {
      failures.push(label)
      return value
    }
    return encryptApiKeyWithSecret(plain, newSecret)
  }
  if (Array.isArray(value)) {
    return value.map((entry, index) => rewrapSecretFields(entry, oldSecret, newSecret, failures, `${label}[${index}]`))
  }
  if (!value || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    out[key] = rewrapSecretFields(entry, oldSecret, newSecret, failures, `${label}.${key}`)
  }
  return out
}

function parseResourceData(raw: string): Record<string, unknown> {
  const parsed = JSON.parse(raw) as unknown
  const unsealed = unsealSecretFields(parsed)
  // Resources are normally objects, but a few collections store arrays; keep
  // whatever shape was persisted instead of silently replacing it with {}.
  return unsealed && typeof unsealed === 'object' ? (unsealed as Record<string, unknown>) : {}
}

/** Reads every row of a resources collection as parsed JSON objects. */
function listResourceData(collection: string): Record<string, unknown>[] {
  const rows = db.query('SELECT data FROM providers WHERE collection = ?').all(collection) as Array<{
    data: string
  }>
  return rows.map((row) => parseResourceData(row.data))
}

/**
 * Consumes a token total from a user's grant list in order, instead of adding
 * the full total to every active grant (which over-counted usage and burned
 * bonus quota far too fast).
 */
function consumeGrantTokens(
  grantUid: string,
  grants: Array<Record<string, unknown>>,
  totalTokens: number,
  nowIso: string,
): void {
  let remaining = Math.max(0, totalTokens)
  if (!grantUid || remaining <= 0) return
  for (const grant of grants) {
    if (remaining <= 0) break
    const bonus = Math.max(0, Number(grant.bonusTokens || 0))
    if (bonus <= 0) continue
    const used = Math.max(0, Number(grant.usedTokens || 0))
    const available = Math.max(0, bonus - used)
    if (available <= 0) continue
    const take = Math.min(available, remaining)
    remaining -= take
    grant.usedTokens = used + take
    db.prepare('UPDATE providers SET data = ?, updatedAt = ? WHERE collection = ? AND id = ?').run(
      JSON.stringify({ ...grant, usedTokens: used + take, updatedAt: nowIso }),
      nowIso,
      `user-grants:${grantUid}`,
      String(grant.id),
    )
  }
}

function sealStoredSecrets(): void {
  try {
    const resourceRows = db.query('SELECT rowid, data FROM providers').all() as Array<{
      rowid: number
      data: string
    }>
    const updateResource = db.prepare('UPDATE providers SET data = ? WHERE rowid = ?')
    db.transaction(() => {
      for (const row of resourceRows) {
        try {
          const sealed = JSON.stringify(sealSecretFields(JSON.parse(row.data)))
          if (sealed !== row.data) updateResource.run(sealed, row.rowid)
        } catch {
          // Leave malformed rows untouched.
        }
      }
    })()
    const settingRows = db.query('SELECT key, value FROM settings').all() as Array<{
      key: string
      value: string
    }>
    const updateSetting = db.prepare('UPDATE settings SET value = ? WHERE key = ?')
    db.transaction(() => {
      for (const row of settingRows) {
        try {
          const sealed = JSON.stringify(sealSecretFields(JSON.parse(row.value), row.key))
          if (sealed !== row.value) updateSetting.run(sealed, row.key)
        } catch {
          // Leave malformed settings untouched.
        }
      }
    })()
  } catch {
    // Encryption is best effort; the server must still boot if the vault is
    // unavailable. Unreadable ciphertext is never replaced with plaintext.
  }
}

function newApiKeyId(): string {
  return `ak_${randomUUID()}`
}

/** Finds a key by its hash, with a plaintext fallback for un-migrated rows. */
function findApiKeyRow(rawKey: string): Record<string, unknown> | null {
  if (!rawKey) return null
  const byHash = db
    .query('SELECT * FROM api_keys WHERE keyHash = ?')
    .get(hashApiKey(rawKey)) as Record<string, unknown> | null
  if (byHash) return byHash
  return db.query('SELECT * FROM api_keys WHERE key = ?').get(rawKey) as Record<string, unknown> | null
}

/**
 * Shapes a key row for the authenticated dashboard UI. The list endpoint is
 * masked by default; the plaintext is only returned by the explicit reveal
 * endpoint (or the one-time create/rotate responses).
 */
function hydrateApiKeyRow(row: Record<string, unknown>, reveal = false): Record<string, unknown> {
  const key = reveal ? decryptApiKey(row.key) : ''
  const { keyHash: _keyHash, ...rest } = row
  return {
    ...rest,
    key,
    hasKey: Boolean(row.key),
    keyDisplay: String(row.keyDisplay || (key ? maskKey(key) : '')),
  }
}

/**
 * One-time, idempotent migration: opaque row ids (the raw secret was the id),
 * SHA-256 hashes for lookup and AES-GCM ciphertext instead of plaintext.
 */
function migrateApiKeyStorage(): void {
  const rows = db
    .query('SELECT id, key, keyDisplay FROM api_keys')
    .all() as Array<{ id: string; key: string; keyDisplay?: string }>
  if (rows.length === 0) return
  const updateKey = db.prepare('UPDATE api_keys SET id = ?, key = ?, keyHash = ?, keyDisplay = ? WHERE id = ?')
  const updateUsage = db.prepare('UPDATE usage_logs SET apiKeyId = ? WHERE apiKeyId = ?')
  const updateTrace = db.prepare('UPDATE dev_debug_trace_logs SET apiKeyId = ? WHERE apiKeyId = ?')
  const updateResource = db.prepare('UPDATE providers SET id = ? WHERE collection = ? AND id = ?')
  const idMap = new Map<string, string>()
  const run = db.transaction(() => {
    for (const row of rows) {
      const raw = decryptApiKey(row.key)
      if (!raw) continue
      const oldId = String(row.id)
      const nextId = oldId.startsWith('ak_') ? oldId : newApiKeyId()
      const stored = isEncryptedApiKey(row.key) ? String(row.key) : encryptApiKey(raw)
      updateKey.run(nextId, stored, hashApiKey(raw), maskKey(raw), oldId)
      if (nextId === oldId) continue
      idMap.set(oldId, nextId)
      updateUsage.run(nextId, oldId)
      updateTrace.run(nextId, oldId)
      for (const collection of ['api-key-models', 'api-key-policy', 'api-key-budget']) {
        updateResource.run(nextId, collection, oldId)
      }
    }
  })
  run()
  if (idMap.size === 0) return
  // The dashboard keeps per-key expiry overrides in a settings map keyed by id.
  try {
    const row = db.query('SELECT value FROM settings WHERE key = ?').get('apiKeyExpiries') as
      | { value: string }
      | null
    if (row?.value) {
      const parsed = unsealSecretFields(JSON.parse(row.value)) as Record<string, unknown>
      let changed = false
      for (const [oldId, nextId] of idMap) {
        if (Object.prototype.hasOwnProperty.call(parsed, oldId)) {
          parsed[nextId] = parsed[oldId]
          delete parsed[oldId]
          changed = true
        }
      }
      if (changed) {
        db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(
          JSON.stringify(sealSecretFields(parsed, 'apiKeyExpiries')),
          'apiKeyExpiries',
        )
      }
    }
  } catch {
    // Settings are optional; never block startup on this migration.
  }
}

/**
 * One-time, idempotent migration: per-key model lists used to live only in the
 * `api-key-models` resources collection. Copy them into `api_keys.allowedModels`
 * so the proxy can enforce them on every request.
 */
function syncApiKeyAllowedModelsFromResources(): void {
  // allowedModels column was removed from api_keys; per-model limits live in users.planSetup.
}

/**
 * A "project" is a website row in `users`: it has no `@` in its email (the
 * domain itself is stored there) and/or a website API link. End users always
 * carry an email address. Projects used to share the `usr-` prefix with end
 * users, which made analytics JSON look like a user id; keep the two namespaces
 * separate.
 */
function isProjectIdentity(email: unknown, apiLink: unknown): boolean {
  const value = String(email || '').trim()
  if (value.includes('@')) return false
  if (value) return true
  return String(apiLink || '').trim() !== ''
}

/** Generates a unique `usr-` / `project-` id for a new row. */
function newUserId(prefix: 'usr' | 'project'): string {
  const base = Date.now()
  let id = `${prefix}-${base}`
  let attempt = 1
  while (db.query('SELECT 1 FROM users WHERE id = ?').get(id)) {
    id = `${prefix}-${base}-${attempt++}`
  }
  return id
}

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * One-time, idempotent migration: rename project rows to `project-*` and
 * rewrite every reference - API keys, usage, traces, resources (grants, custom
 * providers, plans...) and settings keys.
 */
function migrateProjectIds(): void {
  const projects = db
    .query("SELECT id FROM users WHERE id NOT LIKE 'project-%' AND userEmail IS NOT NULL AND userEmail <> '' AND userEmail NOT LIKE '%@%'")
    .all() as Array<{ id: string }>
  if (projects.length === 0) return

  const idMap = new Map<string, string>()
  for (const row of projects) {
    const oldId = String(row.id || '')
    if (!oldId) continue
    idMap.set(oldId, `project-${oldId.replace(/^usr[-_]/, '')}`)
  }
  if (idMap.size === 0) return

  const patterns = Array.from(idMap, ([oldId, newId]) => ({
    oldId,
    newId,
    regex: new RegExp(`${escapeRegExp(oldId)}(?![\\w-])`, 'g'),
  }))
  // Only replace a token when it is a complete id (or a `prefix:<id>` suffix),
  // never inside ciphertext or a longer id such as usr-1 inside usr-1797...
  const replaceToken = (value: string): string => {
    for (const { oldId, newId, regex } of patterns) {
      if (value === oldId || value.endsWith(`:${oldId}`) || value.endsWith(`_${oldId}`)) {
        return value.replace(regex, newId)
      }
    }
    return value
  }
  const replaceJson = (value: unknown): unknown => {
    if (typeof value === 'string') return replaceToken(value)
    if (Array.isArray(value)) return value.map(replaceJson)
    if (value && typeof value === 'object') {
      const out: Record<string, unknown> = {}
      for (const [key, item] of Object.entries(value)) out[replaceToken(key)] = replaceJson(item)
      return out
    }
    return value
  }

  const resourceRows = db
    .query('SELECT rowid, collection, id, data FROM providers')
    .all() as Array<{ rowid: number; collection: string; id: string; data: string }>
  const settingsRows = db.query('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>

  db.transaction(() => {
    for (const [oldId, newId] of idMap) {
      db.prepare('UPDATE users SET id = ? WHERE id = ?').run(newId, oldId)
      db.prepare('UPDATE users SET projectApiLink = ? WHERE projectApiLink = ?').run(newId, oldId)
      db.prepare('UPDATE api_keys SET userId = ? WHERE userId = ?').run(newId, oldId)
      db.prepare('UPDATE usage_logs SET userId = ? WHERE userId = ?').run(newId, oldId)
      db.prepare('UPDATE dev_debug_trace_logs SET userId = ? WHERE userId = ?').run(newId, oldId)
    }

    for (const row of resourceRows) {
      const nextCollection = replaceToken(row.collection)
      const nextId = replaceToken(row.id)
      let nextData = row.data
      try {
        nextData = JSON.stringify(replaceJson(JSON.parse(row.data)))
      } catch {
        // Malformed rows are left untouched.
      }
      if (nextCollection === row.collection && nextId === row.id && nextData === row.data) continue
      if (nextCollection === row.collection && nextId === row.id) {
        db.prepare('UPDATE providers SET data = ? WHERE rowid = ?').run(nextData, row.rowid)
        continue
      }
      const exists = db
        .query('SELECT 1 FROM providers WHERE collection = ? AND id = ?')
        .get(nextCollection, nextId)
      if (exists) {
        db.prepare('DELETE FROM providers WHERE rowid = ?').run(row.rowid)
      } else {
        db.prepare('UPDATE providers SET collection = ?, id = ?, data = ? WHERE rowid = ?').run(
          nextCollection,
          nextId,
          nextData,
          row.rowid,
        )
      }
    }

    for (const row of settingsRows) {
      const nextKey = replaceToken(row.key)
      let nextValue = row.value
      try {
        nextValue = JSON.stringify(replaceJson(JSON.parse(row.value)))
      } catch {
        // Non-JSON settings keep their value.
      }
      if (nextKey !== row.key) {
        const exists = db.query('SELECT 1 FROM settings WHERE key = ?').get(nextKey)
        if (exists) db.prepare('DELETE FROM settings WHERE key = ?').run(row.key)
        else db.prepare('UPDATE settings SET key = ? WHERE key = ?').run(nextKey, row.key)
      }
      if (nextValue !== row.value) {
        db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(nextValue, nextKey)
      }
    }
  })()
}

/**
 * Safe projection for API-key rows returned to external websites. The raw key
 * is also the row id in this schema, so both fields are replaced.
 */
function publicApiKeyRow(row: Record<string, unknown>): Record<string, unknown> {
  const display = String(row.keyDisplay || '••••••••')
  return {
    id: display,
    keyDisplay: display,
    name: row.name,
    userId: row.userId,
    isActive: row.isActive,
    planId: row.planId,
    tokenQuota: row.tokenQuota,
    usedTokens: row.usedTokens,
    usedCount: row.usedCount,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
  }
}

function publicApiKeyRows(rows: unknown[]): Record<string, unknown>[] {
  return rows
    .filter((row): row is Record<string, unknown> => Boolean(row && typeof row === 'object'))
    .map(publicApiKeyRow)
}

/**
 * `apiLink` is the project's public API link, never its row id. Older rows and
 * external provisioning stored the id there; rewrite those to the project's
 * real link (or its domain email) so scoping and the users list stay correct.
 */
function normalizeProjectApiLinks(): void {
  const rows = db.query('SELECT id, projectApiLink, userEmail FROM users').all() as Array<{
    id: string
    projectApiLink?: string | null
    userEmail?: string | null
  }>
  const byId = new Map(rows.map((row) => [String(row.id), row]))
  const updates: Array<{ id: string; link: string }> = []
  for (const row of rows) {
    const current = String(row.projectApiLink || '').trim()
    if (!current) continue
    const project = byId.get(current)
    if (!project) continue
    const projectId = String(project.id || '')
    const projectLink = String(project.projectApiLink || '').trim()
    const projectEmail = String(project.userEmail || '').trim()
    const next =
      projectLink && projectLink !== projectId
        ? projectLink
        : projectEmail && !projectEmail.includes('@')
          ? projectEmail
          : ''
    if (next && next !== current) updates.push({ id: String(row.id), link: next })
  }
  if (updates.length === 0) return
  db.transaction(() => {
    for (const update of updates) {
      db.prepare('UPDATE users SET projectApiLink = ? WHERE id = ?').run(update.link, update.id)
    }
  })()
}

/**
 * Older databases kept duplicate columns under pre-rename names (for example
 * `api_keys.apiKeyValue` beside `api_keys.key`). Copy the live values into the
 * current columns first, then drop only the legacy duplicates so no data is
 * lost. Idempotent: every step checks the current schema.
 */
function reconcileLegacySchema(): void {
  // The limits trigger references usage_logs.status, which may still be named
  // httpStatusCode on legacy databases. Drop it before renaming; it is
  // recreated later in the same boot with the current definition.
  db.exec('DROP TRIGGER IF EXISTS trg_limits_consume_usage')

  const columnsOf = (table: string) =>
    new Set(
      (db.query(`PRAGMA table_info(${table})`).all() as Array<{ name?: string }>).map((c) =>
        String(c.name || ''),
      ),
    )
  const addColumn = (table: string, name: string, definition: string) => {
    if (!columnsOf(table).has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`)
  }

  // rate_limit_events used `timestamp` before it was renamed to `ts`.
  {
    const columns = columnsOf('rate_limit_events')
    if (columns.has('timestamp') && !columns.has('ts')) {
      db.exec('ALTER TABLE rate_limit_events RENAME COLUMN timestamp TO ts')
    }
  }

  // plans & users: migrate legacy column names without re-adding removed columns.
  {
    const planCols = columnsOf('plans')
    if (planCols.has('limitTokens')) db.exec('ALTER TABLE plans DROP COLUMN limitTokens')
    if (planCols.has('allowedModels')) db.exec('ALTER TABLE plans DROP COLUMN allowedModels')
    if (planCols.has('modelRules') && !planCols.has('assignedModels')) db.exec('ALTER TABLE plans RENAME COLUMN modelRules TO assignedModels')
    addColumn('plans', 'discountBadge', 'TEXT')
    addColumn('plans', 'announcementMsg', 'TEXT')
  }
  {
    const columns = columnsOf('users')
    if (columns.has('email') && !columns.has('userEmail')) db.exec('ALTER TABLE users RENAME COLUMN email TO userEmail')
    if (columns.has('name') && !columns.has('userName')) db.exec('ALTER TABLE users RENAME COLUMN name TO userName')
    if (columns.has('apiLink') && !columns.has('projectApiLink')) db.exec('ALTER TABLE users RENAME COLUMN apiLink TO projectApiLink')
    if (columns.has('customProviderKeysCount') && !columns.has('usersCustomProvider')) {
      db.exec('ALTER TABLE users RENAME COLUMN customProviderKeysCount TO usersCustomProvider')
    }
    if (columns.has('providerKeysCount') && columnsOf('users').has('usersCustomProvider')) {
      db.exec('UPDATE users SET usersCustomProvider = providerKeysCount')
    }
    if (columns.has('requestsPerMinuteLimit')) db.exec('ALTER TABLE users DROP COLUMN requestsPerMinuteLimit')
    if (columns.has('providerKeysCount')) db.exec('ALTER TABLE users DROP COLUMN providerKeysCount')
    // usersCustomProvider column removed (moved to only_users_custom_providers table)
    addColumn('users', 'projectApiLink', "TEXT DEFAULT ''")
    addColumn('users', 'projectName', 'TEXT')
    addColumn('users', 'planSetup', 'TEXT')
  }

  // api_keys: copy every legacy value into its current column before dropping.
  addColumn('api_keys', 'key', 'TEXT')
  addColumn('api_keys', 'keyDisplay', 'TEXT')
  addColumn('api_keys', 'projectId', 'TEXT')
  {
    const columns = columnsOf('api_keys')
    if (columns.has('name') && !columns.has('keyName')) {
      db.exec('ALTER TABLE api_keys RENAME COLUMN name TO keyName')
    }
    db.transaction(() => {
      if (columns.has('apiKeyValue')) db.exec("UPDATE api_keys SET key = apiKeyValue WHERE COALESCE(key, '') = ''")
      if (columns.has('maskedApiKey'))
        db.exec("UPDATE api_keys SET keyDisplay = maskedApiKey WHERE COALESCE(keyDisplay, '') = ''")
      if (columns.has('apiKeyHash')) db.exec("UPDATE api_keys SET keyHash = apiKeyHash WHERE COALESCE(keyHash, '') = ''")
    })()
    // The old index name pointed at apiKeyHash; it is recreated on keyHash below.
    db.exec('DROP INDEX IF EXISTS idx_api_keys_key_hash')
    for (const legacy of [
      'apiKeyValue',
      'maskedApiKey',
      'requestsPerMinuteLimit',
      'maxParallelRequests',
      'apiKeyHash',
      'queueTimeoutMilliseconds',
    ]) {
      if (columns.has(legacy)) db.exec(`ALTER TABLE api_keys DROP COLUMN ${legacy}`)
    }
  }

  // usage_logs and dev_debug_trace_logs were renamed field by field. Rename in place so
  // rows, indexes and the WAL stay intact.
  const renameColumn = (table: string, legacy: string, current: string) => {
    const columns = columnsOf(table)
    if (!columns.has(legacy) || columns.has(current)) return
    db.exec(`ALTER TABLE ${table} RENAME COLUMN ${legacy} TO ${current}`)
  }
  renameColumn('usage_logs', 'costInMicros', 'costMicros')
  renameColumn('usage_logs', 'responseTimeMs', 'latencyMs')
  renameColumn('usage_logs', 'httpStatusCode', 'status')
  renameColumn('dev_debug_trace_logs', 'createdAt', 'time')
  renameColumn('dev_debug_trace_logs', 'isSuccess', 'ok')
  renameColumn('dev_debug_trace_logs', 'responseTimeMs', 'latencyMs')
  renameColumn('dev_debug_trace_logs', 'keyId', 'apiKeyId')
}

migrateApiKeyStorage()
syncApiKeyAllowedModelsFromResources()
migrateProjectIds()
normalizeProjectApiLinks()
// Seal provider credentials and settings secrets that were stored as
// plaintext by earlier builds. Reads unseal transparently.
sealStoredSecrets()
// Specialized routes write resources directly, so re-run the (idempotent)
// seal sweep periodically as a backstop.
setInterval(sealStoredSecrets, 15 * 60_000).unref?.()

function getAllSettings(): Record<string, unknown> {
  const rows = db.query('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>
  const out: Record<string, unknown> = {}
  for (const r of rows) {
    try {
      out[r.key] = unsealSecretFields(JSON.parse(r.value))
    } catch {
      out[r.key] = r.value
    }
  }
  return out
}

/**
 * Catalog base URLs: built-in defaults overlaid by operator overrides stored
 * in `settings.providerBaseUrls`. Connections and provider nodes created
 * without an explicit baseUrl inherit the value for their provider id.
 */
function providerBaseUrlMap(): Record<string, string> {
  const all = getAllSettings()
  const overrides =
    all.providerBaseUrls && typeof all.providerBaseUrls === 'object' && !Array.isArray(all.providerBaseUrls)
      ? (all.providerBaseUrls as Record<string, unknown>)
      : {}
  const out: Record<string, string> = {}
  for (const [id, value] of Object.entries({ ...PROVIDER_BASE_URLS, ...overrides })) {
    const base = typeof value === 'string' ? value.trim() : ''
    if (base) out[id.toLowerCase()] = base.replace(/\/+$/, '')
  }
  return out
}

function resolveDefaultProviderBaseUrl(providerId: unknown): string {
  const id = String(providerId || '').trim().toLowerCase()
  if (!id) return ''
  return providerBaseUrlMap()[id] || ''
}

function putSetting(key: string, value: unknown): void {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(key, JSON.stringify(sealSecretFields(value, key)))
}

function managedPid(key: string): number {
  const stored = getAllSettings()[key]
  const pid = Number(stored)
  return Number.isInteger(pid) && pid > 0 ? pid : 0
}

function pidAlive(pid: number): boolean {
  if (!(pid > 0)) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function waitForPidExit(pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!pidAlive(pid)) return true
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return !pidAlive(pid)
}

async function stopManagedProcess(
  pidKey: string,
): Promise<{ stopped: boolean; pid: number; forced?: boolean }> {
  const pid = managedPid(pidKey)
  if (!pid || !pidAlive(pid)) {
    putSetting(pidKey, 0)
    return { stopped: false, pid: 0 }
  }
  try {
    process.kill(pid, 'SIGTERM')
  } catch {
    // Process disappeared between the checks.
  }
  let exited = await waitForPidExit(pid, 3000)
  let forced = false
  if (!exited) {
    try {
      process.kill(pid, 'SIGKILL')
      forced = true
    } catch {
      // Already gone.
    }
    exited = await waitForPidExit(pid, 1000)
  }
  putSetting(pidKey, 0)
  return { stopped: true, pid, ...(forced ? { forced: true } : {}) }
}

function startManagedProcess(
  pidKey: string,
  command: string,
  args: string[],
  cwd?: string,
): { started: boolean; pid: number; error?: string } {
  const existing = managedPid(pidKey)
  if (existing && pidAlive(existing)) return { started: false, pid: existing, error: 'already_running' }
  const binary = String(command || '').trim()
  if (!binary) return { started: false, pid: 0, error: 'command_not_configured' }
  // spawn() reports ENOENT asynchronously, after we would already have
  // returned {started:true,pid:0}. Check up front instead.
  if (!commandAvailable(binary)) return { started: false, pid: 0, error: 'command_not_found' }
  try {
    const child = spawn(binary, args, {
      cwd: cwd && existsSync(cwd) ? cwd : undefined,
      detached: true,
      stdio: 'ignore',
      env: process.env,
    })
    const pid = Number(child.pid || 0)
    child.on('error', () => {
      putSetting(pidKey, 0)
    })
    child.unref()
    putSetting(pidKey, pid)
    return { started: true, pid }
  } catch (error) {
    return {
      started: false,
      pid: 0,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

function commandAvailable(command: string): boolean {
  const value = String(command || '').trim()
  if (!value) return false
  if (value.includes('/')) return existsSync(value)
  try {
    execFileSync('which', [value], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

async function applyHeadroomRuntimeSettings(): Promise<void> {
  const all = getAllSettings()
  const enabled = all.headroomEnabled === true
  if (!enabled) {
    if (managedPid('headroomPid')) await stopManagedProcess('headroomPid')
    return
  }
  if (all.headroomAutostart !== true) return
  const existing = managedPid('headroomPid')
  if (existing && pidAlive(existing)) return
  const command = String(all.headroomCommand || process.env.HEADROOM_COMMAND || '').trim()
  if (!command) return
  const result = startManagedProcess(
    'headroomPid',
    command,
    settingArgs(all.headroomArgs),
    String(all.headroomCwd || ''),
  )
  if (result.error && result.error !== 'already_running') {
    putSetting('headroomLastError', result.error)
  } else {
    putSetting('headroomLastError', '')
  }
}

let runtimeWatchdogTimer: ReturnType<typeof setInterval> | null = null

function applyRuntimeWatchdogs(): void {
  if (runtimeWatchdogTimer) clearInterval(runtimeWatchdogTimer)
  runtimeWatchdogTimer = null
  const all = getAllSettings()
  if (all.tunnelWatchdogEnabled !== true && all.tailscaleWatchdogEnabled !== true) return
  runtimeWatchdogTimer = setInterval(() => {
    const current = getAllSettings()
    if (current.tunnelWatchdogEnabled === true && current.tunnelEnabled === true) {
      const pid = managedPid('tunnelPid')
      if (!pid || !pidAlive(pid)) {
        const command = String(current.tunnelCommand || process.env.TUNNEL_COMMAND || '').trim()
        if (command) {
          startManagedProcess('tunnelPid', command, settingArgs(current.tunnelArgs), String(current.tunnelCwd || ''))
        }
      }
    }
    if (current.tailscaleWatchdogEnabled === true && commandAvailable('tailscale')) {
      let running = false
      try {
        const raw = execFileSync('tailscale', ['status', '--json'], {
          encoding: 'utf8',
          timeout: 3000,
          stdio: ['ignore', 'pipe', 'ignore'],
        })
        const parsed = JSON.parse(raw) as { BackendState?: string; Self?: { DNSName?: string } }
        running = parsed.BackendState === 'Running'
        putSetting('tailscaleLoggedIn', running)
        if (parsed.Self?.DNSName) {
          putSetting('tailscaleTunnelUrl', `https://${String(parsed.Self.DNSName).replace(/\.$/, '')}`)
        }
      } catch {
        putSetting('tailscaleLoggedIn', false)
      }
      // Actually recover the tailnet instead of only refreshing status. A
      // headless `tailscale up` would block on interactive login, so only
      // reconnect automatically when an auth key is configured.
      if (!running) {
        const authKey = String(current.tailscaleAuthKey || process.env.TAILSCALE_AUTHKEY || '').trim()
        if (authKey) {
          try {
            execFileSync('tailscale', ['up', `--authkey=${authKey}`], {
              timeout: 20_000,
              stdio: ['ignore', 'ignore', 'ignore'],
            })
            putSetting('tailscaleLastRecoveryAt', new Date().toISOString())
          } catch {
            // The next tick retries; failures are visible via tailscale status.
          }
        }
      }
    }
  }, 60_000)
  runtimeWatchdogTimer.unref?.()
}

let modelHealthTimer: ReturnType<typeof setInterval> | null = null
let modelHealthRunning = false

function modelHealthConfig(): {
  enabled: boolean
  intervalMin: number
  threshold: number
  autoEnable: boolean
  scope: 'history' | 'failed'
} {
  const stored = (getAllSettings().modelHealthConfig as Record<string, unknown>) || {}
  return {
    enabled: stored.enabled === true,
    intervalMin: Math.max(1, Number(stored.intervalMin) || 60),
    threshold: Math.max(1, Number(stored.threshold) || 3),
    autoEnable: stored.autoEnable === true,
    scope: stored.scope === 'failed' ? 'failed' : 'history',
  }
}

function applyModelHealthScheduler(): void {
  if (modelHealthTimer) clearInterval(modelHealthTimer)
  modelHealthTimer = null
  const config = modelHealthConfig()
  if (!config.enabled) return
  modelHealthTimer = setInterval(
    () => {
      void runModelHealthCheck().catch(() => {})
    },
    Math.max(60_000, config.intervalMin * 60_000),
  )
  modelHealthTimer.unref?.()
}

/**
 * Probes each provider's upstream model list and records per-model failures.
 * This is intentionally a cheap list probe instead of a paid chat completion:
 * the scheduler must never spend tenant tokens on its own. Models that the
 * upstream no longer advertises are marked failed; after `threshold` strikes
 * (and only when auto-disable is enabled) they are disabled. A later successful
 * probe can revive a model that this scheduler disabled itself.
 */
async function runModelHealthCheck(): Promise<{
  checked: number
  failed: number
  disabled: number
  revived: number
}> {
  const result = { checked: 0, failed: 0, disabled: 0, revived: 0 }
  if (modelHealthRunning) return result
  modelHealthRunning = true
  try {
    const config = modelHealthConfig()
    if (!config.enabled) return result
    const all = getAllSettings()
    const autoCfg = (all.autoDisableModels as Record<string, unknown>) || {}
    const autoDisable = autoCfg.enabled === true
    const failures = { ...((all.modelsHealthFailures as Record<string, Record<string, unknown>>) || {}) }
    const disabled = { ...((all.disabledModels as Record<string, string[]>) || {}) }
    const nodes = await ensureSeeded('provider-nodes')
    const now = new Date().toISOString()
    const insertAudit = db.prepare(
      'INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)',
    )
    const audit = (entry: Record<string, unknown>) =>
      insertAudit.run('model-health-audit', `mha_${randomUUID()}`, JSON.stringify(entry), 0, now)
    let changed = false
    for (const node of nodes) {
      const nodeId = String(node.id || '').trim()
      const baseUrl = String(node.baseUrl || '').trim()
      const modelIds = (Array.isArray(node.modelIds) ? node.modelIds : [])
        .map((id) => String(id || '').trim())
        .filter(Boolean)
      if (!nodeId || !baseUrl || modelIds.length === 0) continue
      const probe = await probeUpstreamModelsLive(
        baseUrl,
        String(node.apiKey || ''),
        (node.customHeaders as Record<string, string>) || undefined,
        nodeId,
        { node, conn: null },
      )
      const upstream = new Set(probe.models.map((id) => String(id).toLowerCase()))
      for (const modelId of modelIds) {
        if (config.scope === 'failed' && !failures[`${nodeId}/${modelId}`]) continue
        result.checked += 1
        const key = `${nodeId}/${modelId}`
        const previous = failures[key] || {}
        const healthy = !probe.error && upstream.has(modelId.toLowerCase())
        const disabledForNode = new Set(disabled[nodeId] || [])
        if (healthy) {
          if (failures[key]) {
            delete failures[key]
            changed = true
          }
          if (config.autoEnable && previous.autoDisabled === true && disabledForNode.has(modelId)) {
            disabledForNode.delete(modelId)
            if (disabledForNode.size > 0) disabled[nodeId] = Array.from(disabledForNode)
            else delete disabled[nodeId]
            result.revived += 1
            changed = true
            audit({ provider: nodeId, model: modelId, action: 'enabled', reason: 'Upstream advertises the model again', actor: 'scheduler', at: now })
          }
          continue
        }
        result.failed += 1
        const strikes = Math.max(0, Number(previous.failures) || 0) + 1
        const entry: Record<string, unknown> = {
          provider: nodeId,
          model: modelId,
          failures: strikes,
          lastError: probe.error || 'Model missing from upstream model list',
          lastCheckedAt: now,
          autoDisabled: previous.autoDisabled === true,
        }
        // Never auto-disable from a transport/auth error: a missing key or a
        // temporary network blip must not take a whole provider offline. Only
        // an authoritative upstream model list that omits the model counts.
        if (autoDisable && !probe.error && strikes >= config.threshold && !disabledForNode.has(modelId)) {
          disabledForNode.add(modelId)
          disabled[nodeId] = Array.from(disabledForNode)
          entry.autoDisabled = true
          result.disabled += 1
          audit({
            provider: nodeId,
            model: modelId,
            action: 'disabled',
            reason: String(entry.lastError),
            actor: 'scheduler',
            at: now,
          })
        }
        failures[key] = entry
        changed = true
      }
    }
    if (changed) {
      putSetting('modelsHealthFailures', failures)
      putSetting('disabledModels', disabled)
    }
    return result
  } finally {
    modelHealthRunning = false
  }
}

function settingArgs(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String)
  if (typeof value === 'string' && value.trim()) return value.trim().split(/\s+/)
  return []
}

async function isHttpReachable(url: string, timeoutMs = 1500): Promise<boolean> {
  const target = String(url || '').trim()
  if (!/^https?:\/\//i.test(target)) return false
  try {
    await fetch(target, { method: 'GET', signal: AbortSignal.timeout(timeoutMs) })
    return true
  } catch {
    return false
  }
}

function ensureSecurityDefaults(): void {
  const all = getAllSettings()
  const hasPassword = Boolean(all.adminPasswordHash || all.adminPassword || process.env.ADMIN_PASSWORD)
  const upsert = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  )
  if (!hasPassword) upsert.run('adminPasswordHash', JSON.stringify(DEFAULT_ADMIN_PASSWORD_HASH))
  if (all.requireLogin === undefined) upsert.run('requireLogin', JSON.stringify(true))
}

ensureSecurityDefaults()

function getCorsAllowedOrigins(): string[] {
  const fromEnv = parseAllowedOrigins(process.env.CORS_ALLOWED_ORIGINS)
  if (fromEnv.length > 0) return fromEnv
  return parseAllowedOrigins(getAllSettings().corsAllowedOrigins)
}

// Settings that must never leave the server in an API response. Sessions and
// password material are always stripped; external API secrets are reported
// only as a boolean so the UI can show whether one is configured.
const SECRET_SETTING_KEYS = new Set([
  'adminPassword',
  'adminPasswordHash',
  'authSession',
  'authSessions',
  'authSessionToken',
  'currentPassword',
  'newPassword',
])

function redactSettings(all: Record<string, unknown>): {
  settings: Record<string, unknown>
  externalApiSecretSet: boolean
  hasPassword: boolean
} {
  const settings: Record<string, unknown> = {}
  let externalApiSecretSet = false
  for (const [key, value] of Object.entries(all)) {
    if (key === 'externalApiSecret' || key.startsWith('externalApiSecret_')) {
      externalApiSecretSet = externalApiSecretSet || Boolean(String(value || '').trim())
      continue
    }
    if (SECRET_SETTING_KEYS.has(key)) continue
    settings[key] = value
  }
  const hasPassword = Boolean(all.adminPasswordHash || all.adminPassword || process.env.ADMIN_PASSWORD)
  return { settings, externalApiSecretSet, hasPassword }
}

// ── Admin login throttling ──────────────────────────────────────────────
type LoginAttempt = { failures: number; windowStart: number; blockedUntil: number }
const loginAttempts = new Map<string, LoginAttempt>()

function loginClientKey(req: Request, server?: { requestIP?: (request: Request) => { address?: string } | null }): string {
  try {
    const address = server?.requestIP?.(req)?.address
    if (address) return address
  } catch {
    // requestIP is optional on older Bun versions
  }
  const forwarded = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim()
  return forwarded || req.headers.get('x-real-ip') || 'local'
}

function loginLimitState(clientKey: string): { blocked: boolean; retryAfter: number } {
  const now = Date.now()
  const attempt = loginAttempts.get(clientKey)
  if (!attempt) return { blocked: false, retryAfter: 0 }
  if (attempt.blockedUntil > now) {
    return { blocked: true, retryAfter: Math.ceil((attempt.blockedUntil - now) / 1000) }
  }
  if (now - attempt.windowStart > LOGIN_WINDOW_MS) {
    loginAttempts.delete(clientKey)
    return { blocked: false, retryAfter: 0 }
  }
  return { blocked: false, retryAfter: 0 }
}

function recordLoginFailure(clientKey: string): void {
  const now = Date.now()
  const attempt = loginAttempts.get(clientKey)
  if (!attempt || now - attempt.windowStart > LOGIN_WINDOW_MS) {
    loginAttempts.set(clientKey, { failures: 1, windowStart: now, blockedUntil: 0 })
  } else {
    attempt.failures += 1
    if (attempt.failures >= LOGIN_MAX_FAILURES) attempt.blockedUntil = now + LOGIN_LOCK_MS
  }
  if (loginAttempts.size > 2000) {
    for (const [key, value] of loginAttempts) {
      if (value.blockedUntil < now && now - value.windowStart > LOGIN_WINDOW_MS) loginAttempts.delete(key)
    }
  }
}

function clearLoginFailures(clientKey: string): void {
  loginAttempts.delete(clientKey)
}

// ── External website integration scoping ──────────────────────────────
function normalizeWebsiteKey(value: unknown): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '')
}

interface WebsiteScope {
  websiteId: string
  keys: Set<string>
  userIds: Set<string>
}

/**
 * Resolves the ids a website may operate on. A website can be addressed by its
 * project id or by its apiLink; end users are linked through `apiLink`.
 */
function resolveWebsiteScope(raw: string): WebsiteScope | null {
  const key = normalizeWebsiteKey(raw)
  if (!key) return null
  const rows = db.query('SELECT id, projectApiLink FROM users').all() as Array<{ id: string; projectApiLink?: string | null }>
  const project =
    rows.find((r) => normalizeWebsiteKey(r.id) === key || normalizeWebsiteKey(r.projectApiLink) === key) || null
  const keys = new Set<string>([key])
  if (project) {
    keys.add(normalizeWebsiteKey(project.id))
    if (project.projectApiLink) keys.add(normalizeWebsiteKey(project.projectApiLink))
  }
  const userIds = new Set<string>()
  for (const row of rows) {
    const id = normalizeWebsiteKey(row.id)
    const link = normalizeWebsiteKey(row.projectApiLink)
    if (keys.has(id) || (link !== '' && keys.has(link))) userIds.add(String(row.id))
  }
  return { websiteId: String(project?.id || raw.trim()), keys, userIds }
}

function userInWebsiteScope(user: Record<string, unknown> | null | undefined, scope: WebsiteScope): boolean {
  if (!user) return false
  if (scope.userIds.has(String(user.id || ''))) return true
  return scope.keys.has(normalizeWebsiteKey(user.projectApiLink ?? user.apiLink))
}

/**
 * The public API link a project sells to its users. Never the project row id:
 * fall back to the project's domain email when no explicit link is stored.
 */
function projectApiLinkFor(websiteId: string): string {
  const row = db.query('SELECT id, projectApiLink, userEmail FROM users WHERE id = ?').get(websiteId) as
    | { id?: string; projectApiLink?: string | null; userEmail?: string | null }
    | null
  if (!row) return websiteId
  const id = String(row.id || '')
  const link = String(row.projectApiLink || '').trim()
  if (link && link !== id) return link
  const email = String(row.userEmail || '').trim()
  if (email && !email.includes('@')) return email
  return websiteId
}

/**
 * The owning project row id for a user. `projectApiLink` is a link, so it must be
 * resolved back to the project instead of being used as `projectProviders_*`
 * settings key.
 */
function projectIdForUser(user: Record<string, unknown> | null | undefined): string {
  if (!user) return ''
  const id = String(user.id || '').trim()
  if (isProjectIdentity(user.userEmail ?? user.email, user.projectApiLink ?? user.apiLink)) return id
  const link = String(user.projectApiLink ?? user.apiLink ?? '').trim()
  if (!link) return id
  const project = db.query('SELECT id FROM users WHERE id = ? OR projectApiLink = ?').get(link, link) as
    | { id?: string }
    | null
  return String(project?.id || id)
}

function resolveExternalApiSecret(websiteId: string): { secret: string; scoped: boolean } {
  const settings = getAllSettings()
  const envSuffix = String(websiteId || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
  const perWebsite = String(
    (envSuffix ? process.env[`EXTERNAL_API_SECRET_${envSuffix}`] : '') ||
      settings[`externalApiSecret_${websiteId}`] ||
      '',
  ).trim()
  if (perWebsite) return { secret: perWebsite, scoped: true }
  const global = String(process.env.EXTERNAL_API_SECRET || settings.externalApiSecret || '').trim()
  return { secret: global, scoped: false }
}

// ── Upstream target validation (SSRF defence) ─────────────────────────
const upstreamHostCache = new Map<string, { expires: number; blocked: boolean }>()

function isBlockedUpstreamAddress(address: string, strict: boolean): boolean {
  const raw = String(address || '').trim().toLowerCase()
  if (!raw) return false
  const mapped = raw.startsWith('::ffff:') ? raw.slice(7) : raw
  if (mapped.includes('.')) {
    const parts = mapped.split('.').map(Number)
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false
    const [a, b, c, d] = parts
    // Cloud metadata / link-local is never a valid provider target.
    if (a === 169 && b === 254) return true
    if (a === 100 && b === 100 && c === 100 && d === 200) return true
    if (a === 0) return true
    if (!strict) return false
    if (a === 127 || a === 10) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 100 && b >= 64 && b <= 127) return true
    if (a >= 224) return true
    return false
  }
  if (raw === 'fd00:ec2::254') return true
  if (raw === '::1' || raw === '::') return strict
  if (/^fe[89ab][0-9a-f]:/.test(raw)) return true
  if (strict && /^f[cd][0-9a-f]{2}:/.test(raw)) return true
  return false
}

async function checkUpstreamHost(hostname: string): Promise<{ ok: boolean; reason?: string }> {
  const host = String(hostname || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
  if (!host) return { ok: false, reason: 'invalid_host' }
  const strict = getAllSettings().blockPrivateUpstreams === true
  const cacheKey = `${strict ? 'strict' : 'default'}:${host}`
  const cached = upstreamHostCache.get(cacheKey)
  if (cached && cached.expires > Date.now()) {
    return cached.blocked ? { ok: false, reason: 'private_upstream_blocked' } : { ok: true }
  }
  let addresses: Array<{ address: string }>
  try {
    addresses = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true })
  } catch {
    return { ok: false, reason: 'dns_lookup_failed' }
  }
  const blocked = addresses.some((entry) => isBlockedUpstreamAddress(entry.address, strict))
  upstreamHostCache.set(cacheKey, { expires: Date.now() + 60_000, blocked })
  return blocked ? { ok: false, reason: 'private_upstream_blocked' } : { ok: true }
}

async function checkUpstreamUrl(rawUrl: string): Promise<{ ok: boolean; reason?: string }> {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, reason: 'unsupported_protocol' }
    }
    return checkUpstreamHost(parsed.hostname)
  } catch {
    return { ok: false, reason: 'invalid_url' }
  }
}

type ClientModelCatalogResult =
  | {
      ok: true
      models: Array<Record<string, unknown>>
      matchedPlan: Record<string, unknown> | null
      userRow: Record<string, unknown> | null
    }
  | { ok: false; response: Response }

/**
 * Model allow-list for a plan. `*` is the only explicit "all models" marker:
 * an empty list means no models, so a deleted/blank plan cannot silently grant
 * the whole catalog.
 */
function planModelPolicy(plan: Record<string, unknown> | null | undefined): {
  allowAll: boolean
  allowed: Set<string>
} {
  const allowed = new Set<string>()
  let allowAll = false
  const add = (value: unknown) => {
    const v = String(value || '').trim().toLowerCase()
    if (!v) return
    if (v === '*') {
      allowAll = true
      return
    }
    allowed.add(v)
  }
  const rawAllowed = plan?.allowedModels
  const addMany = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(add)
      return
    }
    if (typeof value === 'string' && value.trim()) {
      try {
        const parsed = JSON.parse(value) as unknown
        if (Array.isArray(parsed)) {
          parsed.forEach(add)
          return
        }
        if (typeof parsed === 'string') {
          add(parsed)
          return
        }
      } catch {
        // Plain comma-separated value.
      }
      value.split(',').forEach(add)
    }
  }
  addMany(rawAllowed)
  const rawRules = plan?.assignedModels
  let rules: Array<Record<string, unknown>> = []
  if (Array.isArray(rawRules)) {
    rules = rawRules as Array<Record<string, unknown>>
  } else if (typeof rawRules === 'string' && rawRules.trim()) {
    try {
      const parsed = JSON.parse(rawRules) as unknown
      if (Array.isArray(parsed)) rules = parsed as Array<Record<string, unknown>>
    } catch {
      // Ignore malformed rules; allowedModels still applies.
    }
  }
  for (const rule of rules) {
    add(rule?.model)
    add(rule?.modelId)
    add(rule?.modelName)
    add(rule?.refidfrompipemodel)
    add(rule?.selectedPipeModelId)
  }
  return { allowAll, allowed }
}

function normalizeModelKey(value: unknown): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/^models\//, '')
}

function parseStringSet(value: unknown): { present: boolean; allowAll: boolean; values: Set<string> } {
  const values = new Set<string>()
  let allowAll = false
  let present = value !== undefined && value !== null
  const add = (entry: unknown) => {
    const normalized = normalizeModelKey(entry)
    if (!normalized) return
    if (normalized === '*') {
      allowAll = true
      return
    }
    values.add(normalized)
  }
  if (Array.isArray(value)) {
    value.forEach(add)
  } else if (typeof value === 'string' && value.trim()) {
    const raw = value.trim()
    try {
      const parsed = JSON.parse(raw) as unknown
      if (Array.isArray(parsed)) parsed.forEach(add)
      else if (typeof parsed === 'string') add(parsed)
      else raw.split(',').forEach(add)
    } catch {
      raw.split(',').forEach(add)
    }
  } else if (value !== undefined && value !== null) {
    add(value)
  } else {
    present = false
  }
  return { present, allowAll, values }
}

function limitWindowMs(resetWindow: unknown): number {
  switch (String(resetWindow || 'lifetime').toLowerCase()) {
    case 'daily':
      return 86_400_000
    case 'weekly':
      return 7 * 86_400_000
    case 'monthly':
      return 30 * 86_400_000
    default:
      return 0
  }
}

/**
 * Tokens consumed in the current reset window. The SQLite trigger keeps
 * `consumedTokens` current, but a monthly/daily pool must not stay exhausted
 * forever just because no new request arrived to rewrite the row.
 */
function effectiveLimitConsumed(limit: Record<string, unknown>, nowMs = Date.now()): number {
  const consumed = Math.max(0, Number(limit.consumedTokens) || 0)
  const windowMs = limitWindowMs(limit.resetWindow)
  if (!windowMs || consumed === 0) return consumed
  const lastUpdate = Date.parse(String(limit.updatedAt || limit.createdAt || ''))
  if (Number.isFinite(lastUpdate) && lastUpdate < nowMs - windowMs) return 0
  return consumed
}

function limitExhaustion(limit: Record<string, unknown>): { message: string; status: number } | null {
  const pool = Math.max(0, Number(limit.totalTokenPool) || 0)
  if (pool <= 0) return null
  const consumed = effectiveLimitConsumed(limit)
  if (consumed < pool) return null
  const onExhaustion = String(limit.onExhaustion || 'error').toLowerCase()
  if (onExhaustion === 'warn' || onExhaustion === 'allow') return null
  const customStatus = Number(limit.customErrorStatus)
  return {
    message:
      String(limit.customErrorMessage || '').trim() ||
      `Token pool exhausted for "${limit.targetName || limit.targetId || 'model'}" (${consumed}/${pool} tokens)`,
    status: Number.isFinite(customStatus) && customStatus >= 400 && customStatus <= 599 ? customStatus : 403,
  }
}

/**
 * Learns a dead model from an upstream 410 so later requests fail fast and the
 * dashboard badges the truth instead of showing a model that always errors.
 */
function recordModelDeprecation(
  provider: string,
  model: string,
  payload: unknown,
  status: number,
): void {
  const providerId = String(provider || '').trim().toLowerCase()
  const modelId = String(model || '').trim().toLowerCase()
  if (!providerId || !modelId || status !== 410) return
  const error =
    payload && typeof payload === 'object'
      ? ((payload as Record<string, unknown>).error as Record<string, unknown> | undefined) ||
        (payload as Record<string, unknown>)
      : {}
  const message = String(error?.message || '').trim()
  const successor = String(
    error?.successor || error?.replacement || error?.suggested_model || '',
  ).trim()
  const all = getAllSettings()
  const deprecations = {
    ...((all.modelsDeprecations as Record<string, unknown>) || {}),
  }
  deprecations[`${providerId}/${modelId}`] = {
    provider: providerId,
    model: modelId,
    status: 'gone',
    ...(message ? { message } : {}),
    ...(successor ? { successor } : {}),
    detectedAt: new Date().toISOString(),
  }
  // Keep the settings row bounded; oldest entries are the least useful.
  const entries = Object.entries(deprecations)
  if (entries.length > 500) {
    const trimmed = entries.slice(entries.length - 500)
    putSetting('modelsDeprecations', Object.fromEntries(trimmed))
  } else {
    putSetting('modelsDeprecations', deprecations)
  }
}

function readPriceEntry(entry: unknown): { input: number; output: number } | null {
  if (!entry || typeof entry !== 'object') return null
  const e = entry as Record<string, unknown>
  const rawInput = Number(e.inputPrice ?? e.input_price ?? 0)
  const rawOutput = Number(e.outputPrice ?? e.output_price ?? 0)
  if (!Number.isFinite(rawInput) && !Number.isFinite(rawOutput)) return null
  return {
    input: Number.isFinite(rawInput) ? Math.max(0, rawInput) : 0,
    output: Number.isFinite(rawOutput) ? Math.max(0, rawOutput) : 0,
  }
}

/**
 * Per-1M-token prices for a provider/model. Prices are edited in the pipe models
 * UI (`pipe_models`) and synced into `modelsMeta` by model sync, so both
 * sources are checked before a request is treated as free.
 */
function modelPrices(
  settings: Record<string, unknown>,
  provider: string,
  model: string,
): { input: number; output: number } {
  const p = normalizeModelKey(provider)
  const m = normalizeModelKey(model)
  if (!m) return { input: 0, output: 0 }
  const meta = settings.modelsMeta
  if (meta && typeof meta === 'object') {
    const map = meta as Record<string, unknown>
    const direct = readPriceEntry(map[`${p}/${m}`]) || readPriceEntry(map[m])
    if (direct && (direct.input > 0 || direct.output > 0)) return direct
    for (const [key, value] of Object.entries(map)) {
      const normalizedKey = normalizeModelKey(key)
      if (normalizedKey !== `${p}/${m}` && !normalizedKey.endsWith(`/${m}`)) continue
      const price = readPriceEntry(value)
      if (price && (price.input > 0 || price.output > 0)) return price
    }
  }
  try {
    const row = db
      .query(
        'SELECT * FROM pipe_models WHERE lower(refidfromprojmodel) = ? OR lower(originalModelId) = ? OR lower(forShowModelId) = ? OR lower(forShowModelName) = ? LIMIT 1',
      )
      .get(`${p}::${m}`, m, m, m) as Record<string, unknown> | null
    if (row) {
      const parsed = serializePipeModelRow(row)
      const price = readPriceEntry({
        inputPrice: parsed.forShowInputPrice ?? parsed.originalInputPrice ?? parsed.inputPrice,
        outputPrice: parsed.forShowOutputPrice ?? parsed.originalOutputPrice ?? parsed.outputPrice,
      })
      if (price) return price
    }
  } catch {
    // Pricing is best effort; never fail a request because of it.
  }
  return { input: 0, output: 0 }
}

/** Converts token usage into micro-dollars using per-1M-token prices. */
function estimateCostMicros(
  settings: Record<string, unknown>,
  provider: string,
  model: string,
  promptTokens: number,
  completionTokens: number,
): number {
  const prices = modelPrices(settings, provider, model)
  const cost = Math.max(0, promptTokens) * prices.input + Math.max(0, completionTokens) * prices.output
  return Number.isFinite(cost) ? Math.round(cost) : 0
}

/** Start of the current budget period, used to sum spend from usage_logs. */
function budgetPeriodStartIso(period: string): string {
  const now = new Date()
  const start = new Date(now)
  const normalized = String(period || 'monthly').toLowerCase()
  if (normalized === 'daily') {
    start.setHours(0, 0, 0, 0)
  } else if (normalized === 'weekly') {
    const daysSinceMonday = (start.getDay() + 6) % 7
    start.setDate(start.getDate() - daysSinceMonday)
    start.setHours(0, 0, 0, 0)
  } else {
    start.setDate(1)
    start.setHours(0, 0, 0, 0)
  }
  return start.toISOString()
}

/**
 * Reads a key's cost budget and its spend for the current period. Returns null
 * when no budget row exists or it is malformed.
 */
function apiKeyBudgetState(
  apiKeyId: string,
): { limitMicros: number; spentMicros: number; exhausted: boolean } | null {
  if (!apiKeyId) return null
  const row = db
    .query('SELECT data FROM providers WHERE collection = ? AND id = ?')
    .get('api-key-budget', apiKeyId) as { data: string } | null
  if (!row) return null
  try {
    const budget = parseResourceData(row.data) as Record<string, unknown>
    const limitMicros = Math.max(0, Number(budget.limitMicros || 0))
    const armed = Boolean(budget.armed ?? limitMicros > 0)
    if (limitMicros <= 0 || !armed || budget.isLimitExceeded === false || budget.hardCutoff === false) {
      return { limitMicros, spentMicros: 0, exhausted: false }
    }
    const since = budgetPeriodStartIso(String(budget.period || 'monthly'))
    const spentRow = db
      .query('SELECT COALESCE(SUM(costMicros), 0) AS spent FROM usage_logs WHERE apiKeyId = ? AND createdAt >= ?')
      .get(apiKeyId, since) as { spent?: number } | null
    const spentMicros = Number(spentRow?.spent || 0)
    return { limitMicros, spentMicros, exhausted: spentMicros >= limitMicros }
  } catch {
    return null
  }
}

/** Short USD label for budget errors, e.g. 0.00001 instead of 0.0000. */
function formatUsdMicros(micros: number): string {
  return (Math.max(0, micros) / 1_000_000)
    .toFixed(6)
    .replace(/0+$/, '')
    .replace(/\.$/, '') || '0'
}

/** Follows model alias chains, with a small cycle guard. */
function resolveModelAlias(raw: string, aliases: Record<string, unknown> | undefined): string {
  let current = String(raw || '').trim()
  if (!current || !aliases) return current
  const byLower = new Map<string, string>()
  for (const [alias, model] of Object.entries(aliases)) {
    const a = normalizeModelKey(alias)
    const m = String(model || '').trim()
    if (a && m) byLower.set(a, m)
  }
  const seen = new Set<string>()
  for (let i = 0; i < 8; i++) {
    const key = normalizeModelKey(current)
    if (!key || seen.has(key)) break
    seen.add(key)
    const next = byLower.get(key)
    if (!next || next === current) break
    current = next
  }
  return current
}

function modelTargetKeys(
  providerKeys: Iterable<string>,
  modelIds: Iterable<string>,
  extra: Iterable<string> = [],
): Set<string> {
  const providers = new Set<string>()
  for (const p of providerKeys) {
    const key = normalizeModelKey(p)
    if (key) providers.add(key)
  }
  const models = new Set<string>()
  for (const m of modelIds) {
    const key = normalizeModelKey(m)
    if (!key) continue
    models.add(key)
    if (key.includes('/')) models.add(key.slice(key.indexOf('/') + 1))
  }
  for (const e of extra) {
    const key = normalizeModelKey(e)
    if (key) models.add(key)
  }
  const out = new Set<string>(models)
  for (const p of providers) {
    for (const m of models) out.add(`${p}/${m}`)
  }
  return out
}

function disabledModelFor(
  settings: Record<string, unknown>,
  providerKeys: Iterable<string>,
  targetKeys: Iterable<string>,
): string | null {
  const raw = settings.disabledModels
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const map = raw as Record<string, unknown>
  const providers = new Set(Array.from(providerKeys, normalizeModelKey).filter(Boolean))
  providers.add('*')
  const targets = new Set(Array.from(targetKeys, normalizeModelKey).filter(Boolean))
  for (const provider of providers) {
    const entry = map[provider] ?? map[Object.keys(map).find((k) => normalizeModelKey(k) === provider) || '']
    if (!Array.isArray(entry)) continue
    for (const candidate of entry) {
      const key = normalizeModelKey(candidate)
      if (key === '*' || targets.has(key)) return `${provider}/${key}`
    }
  }
  return null
}

function unhealthyModelFor(
  settings: Record<string, unknown>,
  providerKeys: Iterable<string>,
  targetKeys: Iterable<string>,
): string | null {
  const targets = new Set(Array.from(targetKeys, normalizeModelKey).filter(Boolean))
  const providers = new Set(Array.from(providerKeys, normalizeModelKey).filter(Boolean))
  const isBad = (entry: unknown): boolean => {
    if (entry === false) return true
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false
    const rec = entry as Record<string, unknown>
    if (rec.disabled === true || rec.enabled === false || rec.available === false) return true
    const status = String(rec.status || rec.state || '').toLowerCase()
    return ['disabled', 'unhealthy', 'error', 'failed', 'unavailable', 'banned', 'blocked'].includes(status)
  }
  for (const settingKey of ['modelsHealth', 'modelsMeta']) {
    const raw = settings[settingKey]
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const map = raw as Record<string, unknown>
    for (const [key, entry] of Object.entries(map)) {
      const normalized = normalizeModelKey(key)
      if (
        (targets.has(normalized) || providers.has(normalized)) &&
        isBad(entry)
      ) {
        return `${settingKey}:${key}`
      }
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
        const nested = entry as Record<string, unknown>
        for (const [model, modelEntry] of Object.entries(nested)) {
          const full = `${normalized}/${normalizeModelKey(model)}`
          if (isBad(modelEntry) && (targets.has(full) || targets.has(normalizeModelKey(model)))) {
            return `${settingKey}:${full}`
          }
        }
      }
    }
  }
  return null
}

interface UserModelLimit {
  targetId: string
  targetName?: string
  providerId?: string
  limitMode?: 'limited' | 'unlimited' | string
  tokenLimit?: number
  rpmLimit?: number
}

function parseUserModelLimits(value: unknown): UserModelLimit[] {
  let rows: unknown = value
  if (typeof value === 'string' && value.trim()) {
    try {
      rows = JSON.parse(value)
    } catch {
      return []
    }
  }
  if (!Array.isArray(rows)) return []
  return rows
    .filter((row): row is Record<string, unknown> => Boolean(row && typeof row === 'object'))
    .map((row) => ({
      targetId: String(row.targetId || ''),
      targetName: row.targetName ? String(row.targetName) : undefined,
      providerId: row.providerId ? String(row.providerId) : undefined,
      limitMode: row.limitMode ? String(row.limitMode) : undefined,
      tokenLimit: Math.max(0, Number(row.tokenLimit) || 0),
      rpmLimit: Math.max(0, Number(row.rpmLimit) || 0),
    }))
    .filter((row) => row.targetId)
}

function matchingUserModelLimit(
  limits: UserModelLimit[],
  targetKeys: Set<string>,
): UserModelLimit | null {
  return (
    limits.find((limit) => targetKeys.has(normalizeModelKey(limit.targetId))) ||
    null
  )
}

interface GuardrailContext {
  projectId: string
  userId: string
  apiKeyId: string
  providerKeys: Set<string>
  modelKeys: Set<string>
}

interface GuardrailResult {
  payload: Record<string, unknown>
  blocked: { detector: string; reason: string; policy: string } | null
  findings: string[]
}

function parseGuardrailConfig(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>
  const text = String(raw || '').trim()
  if (!text) return {}
  try {
    const parsed = JSON.parse(text) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
  } catch {
    // Plain keyword list below.
  }
  return { blockedKeywords: text.split(',').map((s) => s.trim()).filter(Boolean) }
}

function guardrailPolicyApplies(policy: Record<string, unknown>, ctx: GuardrailContext): boolean {
  const scope = String(policy.scope || 'global').trim().toLowerCase()
  const scopeId = normalizeModelKey(policy.scopeId)
  if (!scopeId) return true
  if (['global', 'system', 'all'].includes(scope)) return true
  if (['project', 'website', 'tenant'].includes(scope)) return scopeId === normalizeModelKey(ctx.projectId)
  if (['user', 'member', 'customer'].includes(scope)) return scopeId === normalizeModelKey(ctx.userId)
  if (['api_key', 'apikey', 'key'].includes(scope)) return scopeId === normalizeModelKey(ctx.apiKeyId)
  if (['provider', 'node'].includes(scope)) return ctx.providerKeys.has(scopeId)
  if (['model', 'pipe_model', 'pipemodel'].includes(scope)) return ctx.modelKeys.has(scopeId)
  return (
    scopeId === normalizeModelKey(ctx.projectId) ||
    scopeId === normalizeModelKey(ctx.userId) ||
    scopeId === normalizeModelKey(ctx.apiKeyId) ||
    ctx.providerKeys.has(scopeId) ||
    ctx.modelKeys.has(scopeId)
  )
}

function collectStringLeaves(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') {
    out.push(value)
  } else if (Array.isArray(value)) {
    value.forEach((entry) => collectStringLeaves(entry, out))
  } else if (value && typeof value === 'object') {
    Object.values(value as Record<string, unknown>).forEach((entry) => collectStringLeaves(entry, out))
  }
  return out
}

function transformStringLeaves(value: unknown, transform: (text: string) => string): unknown {
  if (typeof value === 'string') return transform(value)
  if (Array.isArray(value)) return value.map((entry) => transformStringLeaves(entry, transform))
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
        key,
        transformStringLeaves(entry, transform),
      ]),
    )
  }
  return value
}

const GUARDRAIL_PII: Record<string, RegExp> = {
  email: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
  phone: /(?<!\d)(?:\+?\d[\s().-]?){8,15}(?!\d)/g,
  credit_card: /\b(?:\d[ -]*?){13,19}\b/g,
  ssn: /\b\d{3}-\d{2}-\d{4}\b/g,
  api_key: /\b(?:sk|cr|ak|pk)-[A-Za-z0-9_-]{12,}\b/g,
}

function redactPii(text: string, kinds: string[]): { text: string; findings: string[] } {
  let next = text
  const findings: string[] = []
  for (const kind of kinds) {
    const pattern = GUARDRAIL_PII[kind]
    if (!pattern) continue
    pattern.lastIndex = 0
    if (!pattern.test(next)) continue
    findings.push(`pii:${kind}`)
    pattern.lastIndex = 0
    next = next.replace(pattern, `[REDACTED:${kind.toUpperCase()}]`)
  }
  return { text: next, findings }
}

function recordGuardrailLog(
  policy: Record<string, unknown>,
  ctx: GuardrailContext,
  detector: string,
  action: string,
  reason: string,
): void {
  const now = new Date().toISOString()
  const id = `glog_${randomUUID()}`
  const entry = {
    id,
    tenantId: String(policy.tenantId || ''),
    apiKeyId: ctx.apiKeyId || undefined,
    provider: Array.from(ctx.providerKeys)[0] || undefined,
    model: Array.from(ctx.modelKeys)[0] || undefined,
    detector,
    direction: 'request',
    action,
    severity: action === 'block' ? 'high' : 'medium',
    reason,
    findings: reason,
    createdAt: now,
  }
  try {
    db.prepare(
      'INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)',
    ).run('guardrail-logs', id, JSON.stringify(entry), 0, now)
    db.exec(
      "DELETE FROM providers WHERE collection = 'guardrail-logs' AND id NOT IN (SELECT id FROM providers WHERE collection = 'guardrail-logs' ORDER BY updatedAt DESC LIMIT 1000)",
    )
  } catch {
    // Logging must never break the request path.
  }
}

function applyGuardrailPolicies(
  payload: Record<string, unknown>,
  policies: Array<Record<string, unknown>>,
  ctx: GuardrailContext,
): GuardrailResult {
  let nextPayload = payload
  const findings: string[] = []
  for (const policy of policies) {
    if (policy.enabled === false || policy.enabled === 0) continue
    if (!guardrailPolicyApplies(policy, ctx)) continue
    const config = parseGuardrailConfig(policy.config)
    const configuredAction = String(config.action || policy.action || 'block').toLowerCase()
    const keywordGroups = [
      config.blockedKeywords,
      config.keywords,
      config.deny,
      config.blocklist,
      config.blocked,
      config.terms,
    ]
    const keywords = keywordGroups
      .flatMap((group) => {
        if (Array.isArray(group)) return group
        if (typeof group === 'string') return group.split(',')
        return []
      })
      .map((entry) => String(entry).trim())
      .filter(Boolean)
    const patternGroups = [
      config.patterns,
      config.regex,
      config.blockedPatterns,
      config.regexPatterns,
    ]
    const patterns = patternGroups
      .flatMap((group) => (Array.isArray(group) ? group : typeof group === 'string' ? [group] : []))
      .map((entry) => String(entry).trim())
      .filter(Boolean)
    const rules = Array.isArray(config.rules)
      ? (config.rules as Array<Record<string, unknown>>)
      : []
    for (const rule of rules) {
      const type = String(rule.type || rule.detector || '').toLowerCase()
      if (rule.value !== undefined) {
        if (type.includes('regex') || type.includes('pattern')) patterns.push(String(rule.value))
        else keywords.push(String(rule.value))
      }
      if (rule.pattern) patterns.push(String(rule.pattern))
      if (Array.isArray(rule.values)) {
        for (const value of rule.values) {
          if (type.includes('regex') || type.includes('pattern')) patterns.push(String(value))
          else keywords.push(String(value))
        }
      }
    }

    const texts = collectStringLeaves(nextPayload)
    const joined = texts.join('\n')
    let matchedDetector = ''
    let matchedReason = ''
    for (const keyword of keywords) {
      if (keyword && joined.toLowerCase().includes(keyword.toLowerCase())) {
        matchedDetector = 'keyword'
        matchedReason = `matched keyword "${keyword}"`
        break
      }
    }
    if (!matchedDetector) {
      for (const pattern of patterns) {
        try {
          const re = new RegExp(pattern, 'i')
          if (re.test(joined)) {
            matchedDetector = 'regex'
            matchedReason = `matched pattern "${pattern}"`
            break
          }
        } catch {
          // An invalid operator pattern is ignored; it must not crash traffic.
        }
      }
    }
    const piiKinds = config.pii === true
      ? Object.keys(GUARDRAIL_PII)
      : Array.isArray(config.pii)
        ? config.pii.map(String)
        : typeof config.pii === 'string'
          ? config.pii.split(',').map((s) => s.trim()).filter(Boolean)
          : []
    let piiFindings: string[] = []
    let redactedText = joined
    if (piiKinds.length > 0) {
      const redacted = redactPii(joined, piiKinds)
      piiFindings = redacted.findings
      redactedText = redacted.text
    }
    if (!matchedDetector && piiFindings.length > 0) {
      matchedDetector = 'pii'
      matchedReason = piiFindings.join(', ')
    }
    const maxChars = Math.max(0, Number(config.maxInputChars) || 0)
    if (!matchedDetector && maxChars > 0 && joined.length > maxChars) {
      matchedDetector = 'max_input_chars'
      matchedReason = `input has ${joined.length} characters, limit is ${maxChars}`
    }
    const maxTokens = Math.max(0, Number(config.maxInputTokens) || 0)
    if (!matchedDetector && maxTokens > 0) {
      const estimated = Math.ceil(joined.length / 4)
      if (estimated > maxTokens) {
        matchedDetector = 'max_input_tokens'
        matchedReason = `estimated ${estimated} input tokens, limit is ${maxTokens}`
      }
    }
    if (!matchedDetector) continue

    const policyName = String(policy.name || policy.id || 'guardrail')
    const ruleAction = String(
      rules.find((rule) => String(rule.action || '').trim())?.action || configuredAction,
    ).toLowerCase()
    const action =
      ['redact', 'mask', 'sanitize'].includes(ruleAction)
        ? 'redact'
        : ['log', 'warn', 'monitor'].includes(ruleAction)
          ? 'log'
          : 'block'
    findings.push(`${matchedDetector}:${policyName}`)
    recordGuardrailLog(policy, ctx, matchedDetector, action, matchedReason)
    if (action === 'block') {
      return {
        payload: nextPayload,
        blocked: { detector: matchedDetector, reason: matchedReason, policy: policyName },
        findings,
      }
    }
    if (action === 'redact') {
      nextPayload = transformStringLeaves(nextPayload, (text) => {
        let out = text
        for (const keyword of keywords) {
          if (!keyword) continue
          out = out.replace(new RegExp(keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '[REDACTED]')
        }
        for (const pattern of patterns) {
          try {
            out = out.replace(new RegExp(pattern, 'gi'), '[REDACTED]')
          } catch {
            // Invalid patterns are ignored, same as detection.
          }
        }
        if (piiKinds.length > 0) out = redactPii(out, piiKinds).text
        return out
      }) as Record<string, unknown>
    }
  }
  return { payload: nextPayload, blocked: null, findings }
}



/**
 * Resolves the model catalog visible to this caller. Shared by the list and
 * detail endpoints so both enforce the same key, plan and ban rules.
 */
async function resolveClientModelCatalog(req: Request): Promise<ClientModelCatalogResult> {
  const auth = req.headers.get('authorization') || ''
  const xProjKey = (req.headers.get('x-project-key') || '').trim()
  const rawKey = (auth.startsWith('Bearer ') ? auth.slice(7).trim() : auth.trim()) || xProjKey
  const isPanelRoute = new URL(req.url).pathname.startsWith('/panel/')
  const matchedProject =
    isPanelRoute && rawKey
      ? (db
          .query('SELECT id, name FROM projects WHERE "project-auth-key" = ? LIMIT 1')
          .get(rawKey) as { id: string; name: string } | null)
      : null
  const keyRow = !matchedProject && rawKey ? findApiKeyRow(rawKey) : null
  if (rawKey && !matchedProject && !keyRow) {
    return {
      ok: false,
      response: json({ error: { message: 'Invalid API key', type: 'authentication_error' } }, 401, {
        'X-Status': 'invalid_api_key',
      }),
    }
  }
  if (rawKey && keyRow && keyRow.isActive === 0) {
    return {
      ok: false,
      response: json({ error: { message: 'API key is disabled', type: 'authentication_error' } }, 401, {
        'X-Status': 'key_disabled',
        'X-Key-Id': String(keyRow.id || ''),
      }),
    }
  }

  // Model discovery is public: SDKs and the Playground must be able to list
  // models without an API key or dashboard session. When a key is supplied it
  // is still validated above and still narrows the catalog by plan/user/key.
  const isDebugRequest =
    req.headers.get('x-gateway-debug') === '1' && requestSession(req).valid

  const headerUserId = isDebugRequest ? String(req.headers.get('x-user-id') || '').trim() : ''
  const resolvedUserId = keyRow?.userId ? String(keyRow.userId) : headerUserId
  const userRow = resolvedUserId
    ? (db.query('SELECT * FROM users WHERE id = ?').get(resolvedUserId) as Record<string, unknown> | null)
    : null
  if (userRow?.isBanned) {
    return {
      ok: false,
      response: json({ error: { message: 'User account is banned', type: 'permission_error' } }, 403, {
        'X-Status': 'user_banned',
        'X-User-Id': String(userRow.id || ''),
      }),
    }
  }
  if (isExpiredTimestamp(keyRow?.expiresAt)) {
    return {
      ok: false,
      response: json({ error: { message: 'API key expired', type: 'authentication_error' } }, 401, {
        'X-Status': 'key_expired',
      }),
    }
  }
  const userPlanSetup = safeJsonParse<Record<string, unknown> | null>(userRow?.planSetup, null)
  if (isExpiredTimestamp(userPlanSetup?.expiresAt)) {
    const uProjId = String(userRow?.projectId || '').trim()
    let customExpiredMsg = ''
    if (uProjId) {
      const pRow = db
        .query('SELECT planExpiredMsg FROM projects WHERE id = ? LIMIT 1')
        .get(uProjId) as { planExpiredMsg?: string | null } | null
      customExpiredMsg = typeof pRow?.planExpiredMsg === 'string' ? pRow.planExpiredMsg.trim() : ''
    }
    return {
      ok: false,
      response: json(
        {
          error: {
            message:
              customExpiredMsg ||
              'Your plan has expired. You can purchase another plan or renew now to get 50% off.',
            type: 'permission_error',
          },
        },
        403,
        { 'X-Status': 'plan_expired', 'X-User-Id': String(userRow?.id || '') },
      ),
    }
  }

  const plansRows = db.query('SELECT * FROM plans').all() as Array<Record<string, unknown>>
  const plans =
    plansRows.length > 0
      ? plansRows.map((p) => ({
          ...p,
          assignedModels: safeJsonParse<unknown[]>(p.assignedModels, []),
          allowedModels: safeJsonParse<unknown>(p.allowedModels, p.allowedModels),
        }))
      : await ensureSeeded('plans')
  const planIdFromSetup = String(userPlanSetup?.planId || '').trim()
  const planNameFromSetup = String(userPlanSetup?.planName || '').trim()
  const matchedPlan =
    (planIdFromSetup
      ? plans.find((p) => String(p.id || '').toLowerCase() === planIdFromSetup.toLowerCase())
      : null) ||
    (keyRow?.planId ? plans.find((p) => String(p.id) === String(keyRow.planId)) : null) ||
    (planNameFromSetup
      ? plans.find((p) => String(p.name || '').toLowerCase() === planNameFromSetup.toLowerCase() || String(p.id || '').toLowerCase() === planNameFromSetup.toLowerCase())
      : null)
  const unresolvedPlan =
    !matchedPlan &&
    (Boolean(String(keyRow?.planId || '').trim()) ||
      (plans.length > 0 && Boolean(planNameFromSetup)))
  if (unresolvedPlan) {
    return {
      ok: false,
      response: json(
        { error: { message: 'The plan assigned to this API key no longer exists', type: 'permission_error' } },
        403,
        { 'X-Status': 'plan_not_found', 'X-User-Id': String(userRow?.id || 'guest') },
      ),
    }
  }

  const curation = readPipeModels()
  // Option B: users.planSetup is the primary source for user-specific model assignments;
  // fall back to the plans table only if userPlanSetup has no assigned/allowed models.
  const hasUserModels = Boolean(
    userPlanSetup &&
      ((Array.isArray(userPlanSetup.assignedModels) && userPlanSetup.assignedModels.length > 0) ||
        (Array.isArray(userPlanSetup.allowedModels) && userPlanSetup.allowedModels.length > 0)),
  )
  const effectivePlan = hasUserModels ? userPlanSetup : matchedPlan
  if (!matchedProject && userRow && !effectivePlan) {
    return {
      ok: false,
      response: json(
        {
          error: {
            message: 'Please purchase a plan or start from free to access models.',
            type: 'permission_error',
          },
        },
        403,
        { 'X-Status': 'plan_required', 'X-User-Id': String(userRow.id || '') },
      ),
    }
  }
  const policy = effectivePlan ? planModelPolicy(effectivePlan) : { allowAll: true, allowed: new Set<string>() }
  // The model list must match what the proxy will accept: plan, user and key
  // allow-lists all narrow the catalog.
  const userAllowed = parseStringSet(userRow?.allowedModels)
  const keyAllowed = parseStringSet(keyRow?.allowedModels)

  const models = curation
    .filter((m) => m.isActive !== false && m.isActive !== 0)
    .filter((m) => {
      const origId = String(m.originalModelId || '').trim()
      const showId = String(m.forShowModelId || '').trim()
      const showName = String(m.forShowModelName || '').trim()
      const full = `${String(m.providerId || '').trim()}/${origId}`.toLowerCase()
      const pipeKey = `${String(m.providerId || '').trim()}::${origId}`.toLowerCase()
      const alias = showName.toLowerCase()
      const showIdLow = showId.toLowerCase()
      const origIdLow = origId.toLowerCase()
      const curationIdLow = String(m.id || '').trim().toLowerCase()
      const keys = modelTargetKeys([String(m.providerId || '')], [origId, showId, showName, m.id])
      if (!policy.allowAll) {
        if (policy.allowed.size === 0) return false
        if (
          !policy.allowed.has(full) &&
          !policy.allowed.has(pipeKey) &&
          !(origIdLow !== '' && policy.allowed.has(origIdLow)) &&
          !(curationIdLow !== '' && policy.allowed.has(curationIdLow)) &&
          !(alias !== '' && policy.allowed.has(alias)) &&
          !(showIdLow !== '' && policy.allowed.has(showIdLow)) &&
          !Array.from(keys).some((key) => policy.allowed.has(key))
        ) {
          return false
        }
      }
      if (userAllowed.present && !userAllowed.allowAll) {
        if (!Array.from(keys).some((key) => userAllowed.values.has(key))) return false
      }
      if (keyAllowed.present && !keyAllowed.allowAll) {
        if (!Array.from(keys).some((key) => keyAllowed.values.has(key))) return false
      }
      return true
    })
    .map((m) => {
      const mid = String(m.originalModelId || '').trim()
      const origName = String(m.originalModelName || '').trim()
      const forShowModelId = String(m.forShowModelId || '').trim() || mid
      const forShowModelName = String(m.forShowModelName || '').trim() || origName || forShowModelId || mid
      const forShowCtx = Number(m.forShowContextWindow)
      const origCtx = Number(m.originalContextWindow)
      const contextWindow =
        Number.isFinite(forShowCtx) && forShowCtx > 0
          ? forShowCtx
          : Number.isFinite(origCtx) && origCtx > 0
            ? origCtx
            : 0
      const forShowInCtx = Number(m.forShowInputContext)
      const origInCtx = Number(m.originalInputContext)
      const maxInput =
        Number.isFinite(forShowInCtx) && forShowInCtx > 0
          ? forShowInCtx
          : Number.isFinite(origInCtx) && origInCtx > 0
            ? origInCtx
            : 0
      const forShowOutCtx = Number(m.forShowOutputContext)
      const origOutCtx = Number(m.originalOutputContext)
      const maxOutput =
        Number.isFinite(forShowOutCtx) && forShowOutCtx > 0
          ? forShowOutCtx
          : Number.isFinite(origOutCtx) && origOutCtx > 0
            ? origOutCtx
            : 0
      const parsePrice = (showVal: unknown, origVal: unknown): number => {
        if (showVal !== null && showVal !== undefined && showVal !== '') {
          const s = Number(showVal)
          if (Number.isFinite(s)) return s
        }
        const o = Number(origVal)
        return Number.isFinite(o) ? o : 0
      }
      const inputPrice = parsePrice(m.forShowInputPrice, m.originalInputPrice)
      const cachePrice = parsePrice(m.forShowCachePrice, m.originalCachePrice)
      const outputPrice = parsePrice(m.forShowOutputPrice, m.originalOutputPrice)
      return {
        id: forShowModelId || String(m.id || ''),
        object: 'model',
        owned_by: String(m.providerId || 'cheaprouter'),
        providerId: m.providerId,
        originalModelId: mid,
        originalModelName: origName,
        forShowModelId,
        forShowModelName,
        customName: forShowModelId,
        customAlias: forShowModelName,
        contextWindow,
        maxInputTokens: maxInput,
        maxOutputTokens: maxOutput,
        originalContextWindow: Number.isFinite(origCtx) ? origCtx : 0,
        originalInputContext: Number.isFinite(origInCtx) ? origInCtx : 0,
        originalOutputContext: Number.isFinite(origOutCtx) ? origOutCtx : 0,
        forShowContextWindow: m.forShowContextWindow ?? null,
        forShowInputContext: m.forShowInputContext ?? null,
        forShowOutputContext: m.forShowOutputContext ?? null,
        originalInputPrice: Number(m.originalInputPrice) || 0,
        originalCachePrice: Number(m.originalCachePrice) || 0,
        originalOutputPrice: Number(m.originalOutputPrice) || 0,
        forShowInputPrice: m.forShowInputPrice ?? null,
        forShowCachePrice: m.forShowCachePrice ?? null,
        forShowOutputPrice: m.forShowOutputPrice ?? null,
        // USD per 1M tokens, same numbers the reseller pricing page shows.
        inputPrice,
        cachePrice,
        outputPrice,
        capabilities: toOpenCodeCapabilities(m.capabilities),
        isFree: m.isFree === true || m.isFree === 1 || (inputPrice === 0 && outputPrice === 0),
      }
    })

  return { ok: true, models, matchedPlan, userRow }
}

function toOpenCodeCapabilities(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null
  const c = raw as Record<string, unknown>
  if (c.tools && typeof c.tools === 'object') return c
  return {
    tools: { supported: Boolean(c.code || c.search || c.text) },
    reasoning: { supported: Boolean(c.reasoning) },
    structured_output: Boolean(c.text || c.code),
    temperature: true,
    system_updates: Boolean(c.search),
    effort_updates: false,
    ...(c.vision !== undefined ? { vision: Boolean(c.vision) } : {}),
    ...(c.image !== undefined ? { image: Boolean(c.image) } : {}),
    ...(c.audio !== undefined ? { audio: Boolean(c.audio) } : {}),
    ...(c.video !== undefined ? { video: Boolean(c.video) } : {}),
    ...(c.tts !== undefined ? { tts: Boolean(c.tts) } : {}),
    ...(c.stt !== undefined ? { stt: Boolean(c.stt) } : {}),
    ...(c.embedding !== undefined ? { embedding: Boolean(c.embedding) } : {}),
    ...(c.jailbreak !== undefined ? { jailbreak: Boolean(c.jailbreak) } : {}),
  }
}

function readAdminSessions(all = getAllSettings()): AdminSession[] {
  const now = Date.now()
  return normalizeSessions(
    [...normalizeSessions(all.authSessions, now), ...legacySessions(all.authSession, now)],
    now,
  )
}

function writeAdminSessions(sessions: AdminSession[]): void {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    'authSessions',
    JSON.stringify(normalizeSessions(sessions)),
  )
}

function requestSession(req: Request): { valid: boolean; token: string; expiresAt: number | null } {
  const token = parseCookie(req.headers.get('cookie') || '', SESSION_COOKIE)
  if (!token) return { valid: false, token: '', expiresAt: null }
  const session = readAdminSessions().find((s) => s.token === token)
  return { valid: Boolean(session), token, expiresAt: session?.expiresAt ?? null }
}

function isHttpsRequest(req: Request): boolean {
  if (req.url.startsWith('https://')) return true
  return (req.headers.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase() === 'https'
}

// ── SSO (OIDC) helpers ─────────────────────────────────────────────────
// Pending authorization requests are single-use and short lived.
const oidcPendingStates = new Map<
  string,
  { verifier: string; nonce: string; issuer: string; createdAt: number }
>()
const OIDC_PENDING_TTL_MS = 10 * 60 * 1000

function requestOrigin(req: Request): string {
  const parsed = new URL(req.url)
  const proto =
    (req.headers.get('x-forwarded-proto') || '').split(',')[0].trim() ||
    parsed.protocol.replace(/:$/, '')
  const host =
    (req.headers.get('x-forwarded-host') || req.headers.get('host') || parsed.host)
      .split(',')[0]
      .trim()
  return `${proto}://${host}`
}

/** Creates a dashboard session and returns the Set-Cookie value. */
function issueAdminSessionCookie(req: Request): string {
  const token = `sess-${crypto.randomUUID()}`
  const expiresAt = Date.now() + SESSION_TTL_MS
  writeAdminSessions(addSession(readAdminSessions(), { token, expiresAt, createdAt: Date.now() }, MAX_ADMIN_SESSIONS))
  db.prepare('DELETE FROM settings WHERE key IN (?, ?)').run('authSession', 'authSessionToken')
  const secure = isHttpsRequest(req) ? '; Secure' : ''
  return `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${SESSION_TTL_SECONDS}; HttpOnly; SameSite=Lax${secure}`
}

async function fetchOidcDiscovery(issuer: string): Promise<Record<string, unknown>> {
  const clean = issuer.replace(/\/+$/, '')
  const res = await fetch(`${clean}/.well-known/openid-configuration`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw new Error(`OIDC discovery failed (HTTP ${res.status})`)
  return (await res.json()) as Record<string, unknown>
}

async function verifyIdToken(
  idToken: string,
  issuer: string,
  clientId: string,
  expectedNonce: string,
  jwksUri: string,
): Promise<{ ok: boolean; error?: string; claims?: Record<string, unknown> }> {
  const parts = idToken.split('.')
  if (parts.length !== 3) return { ok: false, error: 'Malformed id_token' }
  const [headerPart, payloadPart, signaturePart] = parts
  let header: Record<string, unknown>
  let claims: Record<string, unknown>
  try {
    header = JSON.parse(Buffer.from(headerPart, 'base64url').toString('utf8'))
    claims = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'))
  } catch {
    return { ok: false, error: 'Malformed id_token' }
  }
  const norm = (v: unknown) => String(v || '').replace(/\/+$/, '').toLowerCase()
  if (norm(claims.iss) !== norm(issuer)) return { ok: false, error: 'id_token issuer mismatch' }
  const aud = Array.isArray(claims.aud) ? claims.aud.map(String) : [String(claims.aud || '')]
  if (!aud.includes(clientId)) return { ok: false, error: 'id_token audience mismatch' }
  if (Number(claims.exp || 0) * 1000 < Date.now()) return { ok: false, error: 'id_token expired' }
  if (expectedNonce && String(claims.nonce || '') !== expectedNonce) {
    return { ok: false, error: 'id_token nonce mismatch' }
  }
  if (String(header.alg || '') !== 'RS256') return { ok: false, error: 'Unsupported id_token algorithm' }
  try {
    const jwksRes = await fetch(jwksUri, { signal: AbortSignal.timeout(10_000) })
    if (!jwksRes.ok) return { ok: false, error: 'Unable to load JWKS' }
    const jwks = (await jwksRes.json()) as { keys?: Array<Record<string, unknown>> }
    const jwk =
      (jwks.keys || []).find((k) => String(k.kid || '') === String(header.kid || '')) || jwks.keys?.[0]
    if (!jwk) return { ok: false, error: 'No matching signing key' }
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk as JsonWebKey,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    )
    const valid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      Buffer.from(signaturePart, 'base64url'),
      new TextEncoder().encode(`${headerPart}.${payloadPart}`),
    )
    if (!valid) return { ok: false, error: 'id_token signature invalid' }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'id_token verification failed' }
  }
  return { ok: true, claims }
}

async function ensureSeeded(collection: string, _upstreamPath?: string, _extractKey?: string): Promise<Array<Record<string, unknown>>> {
  const existing = db
    .query('SELECT data FROM providers WHERE collection = ? ORDER BY sortOrder ASC, updatedAt DESC')
    .all(collection) as Array<{ data: string }>
  return existing.map((r) => parseResourceData(r.data))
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
      let id = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : `${collection}-${Date.now()}`
      let existingCreatedAt: string | undefined
      if (collection === 'custom-models' && typeof body.key === 'string' && body.key.trim()) {
        const targetKey = body.key.trim()
        const existingRows = db.query('SELECT id, data FROM providers WHERE collection = ?').all(collection) as Array<{ id: string; data: string }>
        const match = existingRows.find((r) => {
          const parsed = parseResourceData(r.data)
          return parsed?.key === targetKey
        })
        if (match) {
          id = match.id
          const parsed = parseResourceData(match.data)
          if (typeof parsed?.createdAt === 'string') existingCreatedAt = parsed.createdAt
        }
      }
      const item = { ...body, id, createdAt: existingCreatedAt || body.createdAt || now, updatedAt: now }
      const itemAuthType = String(item.authType || '').toLowerCase()
      if (
        (collection === 'connections' || collection === 'provider-nodes') &&
        itemAuthType !== 'cookie' &&
        !String(item.baseUrl || '').trim()
      ) {
        const providerId = collection === 'connections' ? item.provider : item.id || item.prefix
        const baseUrl = resolveDefaultProviderBaseUrl(providerId)
        if (baseUrl) item.baseUrl = baseUrl
      }
      db.prepare('INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)').run(
        collection,
        id,
        JSON.stringify(sealSecretFields(item)),
        0,
        now,
      )
      if (collection === 'custom-models') {
        const val = (body.value && typeof body.value === 'object' ? body.value : body) as Record<string, unknown>
        const cmId = String(val.id || '').trim()
        const cmCaps = val.caps && typeof val.caps === 'object' ? JSON.stringify(val.caps) : null
        if (cmId && cmCaps) {
          db.prepare(
            'UPDATE pipe_models SET capabilities = ?, updatedAt = ? WHERE LOWER(originalModelId) = LOWER(?) OR LOWER(refidfromprojmodel) LIKE LOWER(?)'
          ).run(cmCaps, now, cmId, `%::${cmId}`)
        }
      }
      return json(itemKey ? { success: true, [itemKey]: item } : { success: true, ...item })
    }
  }

  if (pathname.startsWith(`${basePath}/`)) {
    const rest = pathname.slice(basePath.length + 1)
    if (rest.includes('/')) return null // Let specialized sub-actions fall through
    const id = decodeURIComponent(rest)
    await ensureSeeded(collection, basePath, wrapKey)

    if (method === 'PUT' || method === 'PATCH') {
      const row = db.query('SELECT data, sortOrder FROM providers WHERE collection = ? AND id = ?').get(collection, id) as {
        data: string
        sortOrder: number
      } | null
      if (!row) return json({ error: `${collection} item not found` }, 404)
      const existing = parseResourceData(row.data)
      const body = await readBody(req)
      const now = new Date().toISOString()
      const updated = { ...existing, ...body, id, updatedAt: now }
      db.prepare('UPDATE providers SET data = ?, updatedAt = ? WHERE collection = ? AND id = ?').run(
        JSON.stringify(sealSecretFields(updated)),
        now,
        collection,
        id,
      )
      return json(itemKey ? { success: true, [itemKey]: updated } : { success: true, ...updated })
    }

    if (method === 'DELETE') {
      const res = db.prepare('DELETE FROM providers WHERE collection = ? AND id = ?').run(collection, id)
      if (res.changes === 0) return json({ error: `${collection} item not found` }, 404)
      return json({ success: true, id })
    }
  }

  return null
}

Bun.serve({
  port: PORT,
  async fetch(req, server) {
    // Keep the resolved Origin for this request only; json() reads it back
    // without having to thread a request argument through every route.
    const reqOrigin = req.headers.get('origin')
    const allowedOrigin =
      resolveCorsOrigin(reqOrigin, getCorsAllowedOrigins()) ||
      (reqOrigin && /^https:\/\/([a-z0-9-]+\.)?tokendeal\.cloud$/i.test(reqOrigin) ? reqOrigin : null)
    return corsOriginStore.run(allowedOrigin, async () => {
    if (req.method === 'OPTIONS') {
      return json({ ok: true })
    }

    const url = new URL(req.url)
    // Some clients prefix proxy routes with /api (for example
    // https://host/api/v1/models). Normalize before the dashboard guard so
    // /api/v1/* behaves exactly like /v1/* instead of requiring a login.
    let pathname = url.pathname
    if (pathname.startsWith('/panel/')) {
      const rest = pathname.slice(6)
      const qUid = (url.searchParams.get('uid') || url.searchParams.get('userId') || url.searchParams.get('id') || '').trim()
      const isBadUid = (v: string) =>
        !v || v === '{uid}' || v === '{user_id}' || v === '{user-id}' || v === 'USER_ID'
      const uidRequiredRoutes = new Set([
        '/user-detail',
        '/delete-user',
        '/planusage',
        '/api-key-list',
        '/get-custom-providers',
        '/add-custom-providers',
        '/update-custom-provider',
        '/delete-custom-provider',
        '/plans/redeem-coupon',
        '/usage/request-details',
      ])
      if (uidRequiredRoutes.has(rest) && isBadUid(qUid)) {
        return json(
          { error: 'user id is required', required: 'uid', message: 'Please pass a valid user id via ?uid={user_id}' },
          400,
        )
      }
      if (rest === '/edit-plan') {
        const planId = (url.searchParams.get('planId') || url.searchParams.get('id') || '').trim()
        if (!planId || planId === '{plan_id}' || planId === 'PLAN_ID') {
          return json(
            { error: 'planId is required', required: 'planId', message: 'Please pass a valid plan id via ?planId={plan_id}' },
            400,
          )
        }
      }
      if (qUid) {
        if (!url.searchParams.has('id')) url.searchParams.set('id', qUid)
        if (!url.searchParams.has('userId')) url.searchParams.set('userId', qUid)
      }
      if (rest === '/models' || rest.startsWith('/models/')) {
        pathname = `/v1${rest}`
      } else if (rest === '/user-detail' || rest === '/delete-user' || rest === '/assign-plan') {
        pathname = '/api/users'
      } else if (rest === '/create-plan') {
        pathname = '/api/plans'
      } else if (rest === '/edit-plan') {
        const planId = (url.searchParams.get('planId') || url.searchParams.get('id') || '').trim()
        pathname = planId ? `/api/plans/${encodeURIComponent(planId)}` : '/api/plans'
      } else if (rest === '/delete-plan') {
        const planId = (url.searchParams.get('planId') || url.searchParams.get('id') || '').trim()
        if (!planId || planId === '{plan_id}' || planId === 'PLAN_ID') {
          return json(
            {
              error: 'planId is required',
              required: 'planId',
              message: 'Please pass a valid plan id via ?planId={plan_id}',
            },
            400,
          )
        }
        pathname = `/api/plans/${encodeURIComponent(planId)}`
      } else if (rest === '/api-key-list' || rest === '/create-api-key') {
        pathname = '/api/keys'
      } else if (rest === '/plans/redeem-coupon') {
        pathname = '/api/external/plans/redeem-coupon'
      } else if (rest === '/get-custom-providers' || rest === '/add-custom-providers') {
        const uid = (url.searchParams.get('uid') || url.searchParams.get('userId') || '').trim()
        pathname = `/api/users/${encodeURIComponent(uid)}/custom-providers`
      } else if (rest === '/update-custom-provider' || rest === '/delete-custom-provider') {
        const uid = (url.searchParams.get('uid') || url.searchParams.get('userId') || '').trim()
        const connId = (url.searchParams.get('connId') || url.searchParams.get('providerConnId') || '').trim()
        if (rest === '/delete-custom-provider' && (!connId || connId === '{conn_id}' || connId === 'PROVIDER_CONN_ID')) {
          return json(
            {
              error: 'custom provider id is required',
              required: 'connId',
              message: 'Please pass a valid custom provider id via ?connId={provider_conn_id}',
            },
            400,
          )
        }
        pathname = connId
          ? `/api/users/${encodeURIComponent(uid)}/custom-providers/${encodeURIComponent(connId)}`
          : `/api/users/${encodeURIComponent(uid)}/custom-providers`
      } else if (rest.startsWith('/api/')) {
        pathname = rest
      } else {
        pathname = `/api${rest}`
      }
    }
    if (pathname.startsWith('/api/v1/')) pathname = pathname.slice(4)
    const method = req.method.toUpperCase()

    // The dashboard APIs expose provider keys, users and the database itself,
    // so they are admin-only whenever login is enabled. The external website
    // API authenticates with its own secret and the auth endpoints must stay
    // reachable for the login screen.
    const isApiPath = pathname === '/api' || pathname.startsWith('/api/')
    const isExternalApi =
      pathname.startsWith('/api/external/') ||
      pathname === '/api/project-detail' ||
      pathname === '/api/planusage' ||
      pathname === '/api/createuser' ||
      pathname === '/api/create-user' ||
      pathname === '/api/update-user' ||
      pathname === '/api/ban-user'
    const isPublicAuthApi =
      pathname === '/api/auth/login' ||
      pathname === '/api/auth/status' ||
      pathname === '/api/auth/logout' ||
      pathname === '/api/auth/oidc/start' ||
      pathname === '/api/auth/oidc/callback' ||
      pathname === '/api/auth/saml/start'
    // Ollama-native clients authenticate with the gateway API key, not a
    // dashboard session, so these two routes do their own key check below.
    const isProxyAuthApi = pathname === '/api/tags' || pathname === '/api/chat'
    const isPanelAuthReq =
      url.pathname.startsWith('/panel/') &&
      (() => {
        const authHeader = req.headers.get('authorization') || ''
        const xProjKey = (req.headers.get('x-project-key') || '').trim()
        const bearer = authHeader.toLowerCase().startsWith('bearer ')
          ? authHeader.slice(7).trim()
          : ''
        return (bearer || xProjKey).startsWith('proj-auth-')
      })()
    if (isApiPath && !isExternalApi && !isPublicAuthApi && !isProxyAuthApi && !isPanelAuthReq) {
      const requireLogin = Boolean(getAllSettings().requireLogin)
      if (requireLogin && !requestSession(req).valid) {
        return json({ error: 'Unauthorized', code: 'login_required' }, 401)
      }
    }

    // Health check showing SQLite + WAL status
    if (pathname === '/health') {
      return json({ status: 'ok', backend: 'bun-sqlite', journalMode })
    }

    // Dashboard "reset health" action. This path is outside /api, so it
    // checks the admin session itself instead of relying on the /api guard.
    if (pathname === '/admin/health/reset' && method === 'POST') {
      const requireLogin = Boolean(getAllSettings().requireLogin)
      if (requireLogin && !requestSession(req).valid) {
        return json({ error: 'Unauthorized', code: 'login_required' }, 401)
      }
      const provider = String(url.searchParams.get('provider') || '').trim()
      const model = String(url.searchParams.get('model') || '').trim()
      if (!provider) return json({ error: 'provider is required' }, 400)
      const providerKey = normalizeModelKey(provider)
      const modelKey = model ? `${providerKey}/${normalizeModelKey(model)}` : ''
      let cleared = 0
      for (const settingKey of ['modelsHealth', 'modelsHealthFailures']) {
        const raw = getAllSettings()[settingKey]
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
        const map = { ...(raw as Record<string, unknown>) }
        for (const key of Object.keys(map)) {
          const normalized = normalizeModelKey(key)
          if (
            normalized === providerKey ||
            normalized.startsWith(`${providerKey}/`) ||
            (modelKey && (normalized === modelKey || normalized.startsWith(`${modelKey}/`)))
          ) {
            delete map[key]
            cleared++
          }
        }
        putSetting(settingKey, map)
      }
      return json({ status: 'ok', provider, model: model || null, cleared })
    }

    // Return OpenAI/OpenCode-compatible model fields only; never expose internal/original/provider fields.
    const toPublicModelObject = (m: Record<string, any>, ownedBy = 'router') => ({
      id: m.id,
      object: 'model',
      created: Math.floor(Date.now() / 1000),
      owned_by: ownedBy,
      name: m.forShowModelName || m.id,
      limit: {
        context: m.contextWindow,
        input: m.maxInputTokens,
        output: m.maxOutputTokens,
      },
      cost: {
        text: {
          input: {
            price: m.inputPrice,
            cache: {
              read: m.cachePrice,
            },
          },
          output: {
            price: m.outputPrice,
          },
        },
      },
      ...(m.capabilities ? { capabilities: m.capabilities } : {}),
      is_free: Boolean(m.isFree),
    })

    // OpenAI-compatible model catalog used by the Playground and client SDKs.
    if (pathname === '/v1/models' && method === 'GET') {
      const catalog = await resolveClientModelCatalog(req)
      if (!catalog.ok) return catalog.response
      const projectName = String(catalog.userRow?.projectName || '').trim() || 'router'
      const userId = String(catalog.userRow?.id || '').trim()
      const standardModels = catalog.models.map((m) => toPublicModelObject(m, projectName))
      const customRows = userId
        ? (db
            .query('SELECT * FROM only_users_custom_providers WHERE userId = ? AND isActive != 0 ORDER BY updatedAt DESC')
            .all(userId) as Array<Record<string, unknown>>)
        : []
      const customModels: Array<Record<string, unknown>> = []
      for (const r of customRows) {
        if (!Number(r.hasApiKey) && !String(r.apiKey || '').trim()) continue
        const rawModels = String(r.modelNames || '').trim()
        const modelIds = rawModels
          ? rawModels.split(',').map((s) => s.trim()).filter(Boolean)
          : []
        for (const modelId of modelIds) {
          customModels.push({
            id: modelId,
            object: 'model',
            created: Math.floor(Date.now() / 1000),
            owned_by: String(r.name || 'custom-provider'),
            name: modelId,
            provider_type: String(r.providerType || 'openai'),
            connection_id: String(r.id || ''),
            is_custom_provider: true,
          })
        }
      }
      return json(
        { object: 'list', data: [...standardModels, ...customModels] },
        200,
        {
          'X-Plan': String(catalog.matchedPlan?.name || 'All'),
          'X-User-Id': userId || 'guest',
        },
      )
    }

    const modelDetailMatch = pathname.match(/^\/v1\/models\/([^/]+)$/)
    if (modelDetailMatch && method === 'GET') {
      const catalog = await resolveClientModelCatalog(req)
      if (!catalog.ok) return catalog.response
      let modelId = ''
      try {
        modelId = decodeURIComponent(modelDetailMatch[1])
      } catch {
        modelId = modelDetailMatch[1]
      }
      const wanted = modelId.toLowerCase()
      const model = catalog.models.find(
        (m) =>
          String(m.id || '').toLowerCase() === wanted ||
          String(m.forShowModelName || '').toLowerCase() === wanted ||
          String(m.forShowModelId || '').toLowerCase() === wanted ||
          String(m.originalModelId || '').toLowerCase() === wanted ||
          String(m.originalModelName || '').toLowerCase() === wanted,
      )
      if (!model) {
        return json(
          {
            error: {
              message: `Model "${modelId}" not found`,
              type: 'invalid_request_error',
              code: 'model_not_found',
            },
          },
          404,
          {
            'X-Plan': String(catalog.matchedPlan?.name || 'All'),
            'X-User-Id': String(catalog.userRow?.id || 'guest'),
          },
        )
      }
      return json(toPublicModelObject(model), 200, {
        'X-Plan': String(catalog.matchedPlan?.name || 'All'),
        'X-User-Id': String(catalog.userRow?.id || 'guest'),
      })
    }

    // Gemini SDKs list models before calling generateContent. Answer in the
    // native shape instead of falling through to the dashboard SPA.
    if (pathname === '/v1beta/models' && method === 'GET') {
      const catalog = await resolveClientModelCatalog(req)
      if (!catalog.ok) return catalog.response
      return json({
        models: catalog.models.map((m) => {
          const publicId = String(m.forShowModelId || m.id || '')
          const publicName = String(m.forShowModelName || publicId)
          return {
            name: `models/${publicId}`,
            displayName: publicName,
            description: '',
            supportedGenerationMethods: ['generateContent', 'streamGenerateContent', 'countTokens'],
          }
        }),
      })
    }
    // Gemini SDKs also fetch a single model's metadata before generating.
    const geminiModelMatch = pathname.match(/^\/v1beta\/models\/([^/:]+)$/)
    if (geminiModelMatch && method === 'GET') {
      const catalog = await resolveClientModelCatalog(req)
      if (!catalog.ok) return catalog.response
      const wanted = decodeURIComponent(geminiModelMatch[1])
      const found = catalog.models.find((m) => {
        const id = String(m.id || '')
        return id === wanted || id.split('/').pop() === wanted
      })
      if (!found) {
        return json(
          { error: { code: 404, message: `Model "${wanted}" not found`, status: 'NOT_FOUND' } },
          404,
        )
      }
      const publicId = String(found.forShowModelId || found.id || wanted)
      const publicName = String(found.forShowModelName || publicId)
      return json({
        name: `models/${publicId}`,
        displayName: publicName,
        description: '',
        contextWindow: Number(found.contextWindow || 0),
        supportedGenerationMethods: ['generateContent', 'streamGenerateContent', 'countTokens'],
      })
    }

    const V1_PROXY_SUBPATHS: Record<string, string> = {
      '/v1/chat/completions': '/chat/completions',
      '/v1/messages': '/messages',
      '/v1/messages/count_tokens': '/messages/count_tokens',
      '/v1/responses': '/responses',
      '/v1/responses/compact': '/responses/compact',
      '/v1/embeddings': '/embeddings',
      '/v1/rerank': '/rerank',
      '/v1/images/generations': '/images/generations',
      '/v1/images/edits': '/images/edits',
      '/v1/audio/speech': '/audio/speech',
      '/v1/audio/music': '/audio/music',
      '/v1/audio/transcriptions': '/audio/transcriptions',
      '/v1/videos/generations': '/videos/generations',
      '/v1/videos/edits': '/videos/edits',
      '/v1/videos/extensions': '/videos/extensions',
      '/v1/systemone': '/systemone',
      '/v1/search': '/search',
      '/v1/scrape': '/scrape',
      '/v1/web/fetch': '/web/fetch',
      '/api/chat': '/chat/completions',
    }

    // Web-tool lanes (search/scrape/fetch) carry no model in their documented
    // request bodies, and the native Gemini/Ollama surfaces are model lanes
    // too. They all share the same key, plan and provider machinery below.
    const WEB_TOOL_LANES = new Set(['/v1/search', '/v1/scrape', '/v1/web/fetch'])
    const geminiPathMatch = pathname.match(/^\/v1beta\/models\/([^/:]+)(?::([A-Za-z]+))?$/)
    const isOllamaChatLane = pathname === '/api/chat'
    const isProxyLane =
      method === 'POST' && Boolean(V1_PROXY_SUBPATHS[pathname] || geminiPathMatch || isOllamaChatLane)

    if (isProxyLane) {
      let upstreamSubpath = V1_PROXY_SUBPATHS[pathname] || '/chat/completions'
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
      const isWebToolLane = WEB_TOOL_LANES.has(pathname)
      const nativeLane: 'none' | 'gemini' | 'ollama' = geminiPathMatch
        ? 'gemini'
        : isOllamaChatLane
          ? 'ollama'
          : 'none'
      const providerHint = String(
        req.headers.get('x-provider-id') ||
          req.headers.get('x-provider') ||
          url.searchParams.get('provider') ||
          body.provider ||
          '',
      ).trim()
      let requestedModel = nativeLane === 'gemini'
        ? decodeURIComponent(geminiPathMatch?.[1] || '')
        : String(body.model || '').trim()
      const originalRequestedModel = requestedModel
      if (!requestedModel && !isWebToolLane) {
        return json({ error: { message: 'model is required', type: 'invalid_request_error' } }, 400)
      }
      const clientWantsStream =
        body.stream === true || geminiPathMatch?.[2] === 'streamGenerateContent'
      // Native clients speak Gemini/Ollama; the upstream pool is almost always
      // OpenAI-compatible, so normalize the request once here.
      if (nativeLane === 'gemini') body = geminiToOpenAIRequest(body)
      if (nativeLane === 'ollama') body = ollamaToOpenAIRequest(body)
      const gatewaySettings = getAllSettings()
      requestedModel = resolveModelAlias(
        requestedModel,
        gatewaySettings.modelAliases && typeof gatewaySettings.modelAliases === 'object'
          ? (gatewaySettings.modelAliases as Record<string, unknown>)
          : undefined,
      )

      const keyRow = rawKey
        ? findApiKeyRow(rawKey)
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

      const requireLogin = Boolean(getAllSettings().requireLogin)
      // Impersonating a user for the playground is only allowed for a real
      // dashboard session; the header alone is client-controlled.
      const isDebugRequest =
        req.headers.get('x-gateway-debug') === '1' && requestSession(req).valid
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

      const plansRows = db.query('SELECT * FROM plans').all() as Array<Record<string, unknown>>
  const plans =
    plansRows.length > 0
      ? plansRows.map((p) => ({
          ...p,
          assignedModels: safeJsonParse<unknown[]>(p.assignedModels, []),
          allowedModels: safeJsonParse<unknown>(p.allowedModels, p.allowedModels),
        }))
      : await ensureSeeded('plans')
      const userPlanSetupForMatch = safeJsonParse<Record<string, unknown> | null>(userRow?.planSetup, null)
      const planNameFromSetup = String(userPlanSetupForMatch?.planName || userPlanSetupForMatch?.planId || '').trim()
      const matchedPlan =
        (planNameFromSetup
          ? plans.find((p) => String(p.name || '').toLowerCase() === planNameFromSetup.toLowerCase() || String(p.id || '').toLowerCase() === planNameFromSetup.toLowerCase())
          : null) ||
        (keyRow?.planId ? plans.find((p) => String(p.id) === String(keyRow.planId)) : null)
      const projectId = String(matchedPlan?.websiteId || projectIdForUser(userRow) || '').trim()

      const curation = readPipeModels()
      const curationMatch = curation.find((m) => {
        const origId = String(m.originalModelId || '').toLowerCase()
        const showId = String(m.forShowModelId || '').toLowerCase()
        const showName = String(m.forShowModelName || '').toLowerCase()
        const idLow = String(m.id || '').toLowerCase()
        const full = `${String(m.providerId || '').toLowerCase()}/${origId}`
        const reqLow = requestedModel.toLowerCase()
        const originalLow = originalRequestedModel.toLowerCase()
        return (
          full === reqLow ||
          origId === reqLow ||
          (showId !== '' && showId === reqLow) ||
          (showName !== '' && showName === reqLow) ||
          (idLow !== '' && idLow === reqLow) ||
          (originalLow !== reqLow &&
            (full === originalLow ||
              origId === originalLow ||
              (showId !== '' && showId === originalLow) ||
              (showName !== '' && showName === originalLow) ||
              (idLow !== '' && idLow === originalLow)))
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
      const providerKeys = new Set<string>(
        [resolvedProviderId, curationMatch?.providerId]
          .map((value) => normalizeModelKey(value))
          .filter(Boolean),
      )
      const targetKeys = modelTargetKeys(
        providerKeys,
        [
          resolvedModelId,
          requestedModel,
          originalRequestedModel,
          curationMatch?.forShowModelName,
          curationMatch?.forShowModelId,
          curationMatch?.id,
        ],
      )
      const projectProvidersRaw = projectId ? gatewaySettings[`projectProviders_${projectId}`] : undefined
      const projectProviderPolicy = Array.isArray(projectProvidersRaw)
        ? new Set(projectProvidersRaw.map((entry) => normalizeModelKey(entry)).filter(Boolean))
        : null
      const projectAllowsProvider = (keys: Iterable<string>): boolean => {
        if (!projectProviderPolicy) return true
        for (const key of keys) {
          if (projectProviderPolicy.has(normalizeModelKey(key))) return true
        }
        return false
      }
      if (resolvedProviderId && !projectAllowsProvider(providerKeys)) {
        return json(
          {
            error: {
              message: `Provider "${resolvedProviderId}" is not enabled for this project`,
              type: 'permission_error',
            },
          },
          403,
          {
            'X-Status': 'provider_not_in_project',
            'X-Project-Id': projectId,
            'X-User-Id': String(userRow?.id || 'guest'),
            'X-Key-Id': String(keyRow?.id || 'none'),
          },
        )
      }
      const disabledTarget = disabledModelFor(gatewaySettings, providerKeys, targetKeys)
      if (disabledTarget) {
        return json(
          { error: { message: `Model "${requestedModel}" is disabled`, type: 'permission_error' } },
          403,
          {
            'X-Status': 'model_disabled',
            'X-Model': requestedModel,
            'X-Provider': resolvedProviderId || 'direct',
          },
        )
      }
      const unhealthyTarget = unhealthyModelFor(gatewaySettings, providerKeys, targetKeys)
      if (unhealthyTarget) {
        return json(
          { error: { message: `Model "${requestedModel}" is currently unavailable`, type: 'permission_error' } },
          503,
          {
            'X-Status': 'model_unhealthy',
            'X-Model': requestedModel,
            'X-Provider': resolvedProviderId || 'direct',
          },
        )
      }
      // Search/scrape/fetch calls often have no model; the provider then comes
      // from an explicit header/query so they still reach the right upstream.
      if (!requestedModel && providerHint) resolvedProviderId = providerHint
      let matchedCombo: Record<string, unknown> | undefined
      let comboModels: string[] = []

      if (!curationMatch && (!resolvedProviderId || resolvedProviderId.toLowerCase() === 'combo')) {
        const combos = await ensureSeeded('combos')
        const comboTargetName = resolvedProviderId.toLowerCase() === 'combo' ? resolvedModelId : requestedModel
        matchedCombo = combos.find(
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
        comboModels = Array.isArray(rawComboModels) ? (rawComboModels as string[]) : []
        const usableMembers = comboModels.filter((m) => typeof m === 'string' && m.includes('/'))
        if (usableMembers.length > 0) {
          const first = usableMembers[0]
          resolvedProviderId = first.split('/')[0]
          resolvedModelId = first.slice(first.indexOf('/') + 1)
        }
      }
      if (
        gatewaySettings.strictModelAssignment === true &&
        requestedModel &&
        !curationMatch &&
        !matchedCombo &&
        !providerHint &&
        !originalRequestedModel.includes('/')
      ) {
        return json(
          {
            error: {
              message: `Model "${requestedModel}" is not explicitly assigned to an upstream provider`,
              type: 'permission_error',
            },
          },
          403,
          {
            'X-Status': 'model_not_assigned',
            'X-Model': requestedModel,
          },
        )
      }

      const unresolvedPlan =
        !matchedPlan &&
        (Boolean(String(keyRow?.planId || '').trim()) ||
          (plans.length > 0 && Boolean(planNameFromSetup)))
      if (unresolvedPlan) {
        return json(
          { error: { message: 'The plan assigned to this API key no longer exists', type: 'permission_error' } },
          403,
          {
            'X-Status': 'plan_not_found',
            'X-User-Id': String(userRow?.id || 'guest'),
            'X-Key-Id': String(keyRow?.id || 'none'),
          },
        )
      }
      if (matchedPlan) {
        const policy = planModelPolicy(matchedPlan)
        if (requestedModel && !policy.allowAll) {
          const fullTarget = resolvedProviderId ? `${resolvedProviderId}/${resolvedModelId}`.toLowerCase() : requestedModel.toLowerCase()
          const aliasLower = String(curationMatch?.forShowModelName || '').trim().toLowerCase()
          const showIdLower = String(curationMatch?.forShowModelId || '').trim().toLowerCase()
          const isAllowed =
            policy.allowed.size > 0 &&
            Array.from(targetKeys).some(
              (key) =>
                policy.allowed.has(key) ||
                policy.allowed.has(fullTarget) ||
                (aliasLower !== '' && policy.allowed.has(aliasLower)) ||
                (showIdLower !== '' && policy.allowed.has(showIdLower)),
            )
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

      // User-level model access is independent from the plan allow-list: a
      // reseller can narrow one member without cloning the whole plan.
      const userAllowed = parseStringSet(userRow?.allowedModels)
      if (userAllowed.present && !userAllowed.allowAll) {
        const isAllowed =
          userAllowed.values.size > 0 &&
          Array.from(targetKeys).some((key) => userAllowed.values.has(key))
        if (!isAllowed) {
          return json(
            { error: { message: `Model "${requestedModel}" is not allowed for this user`, type: 'permission_error' } },
            403,
            {
              'X-Status': 'model_not_in_user_allowlist',
              'X-User-Id': String(userRow?.id || 'guest'),
              'X-Key-Id': String(keyRow?.id || 'none'),
            },
          )
        }
      }
      // Per-key model list is the narrowest allow-list: it can only restrict
      // what the plan and user already allow.
      const keyAllowed = parseStringSet(keyRow?.allowedModels)
      if (keyAllowed.present && !keyAllowed.allowAll) {
        const isAllowed =
          keyAllowed.values.size > 0 &&
          Array.from(targetKeys).some((key) => keyAllowed.values.has(key))
        if (!isAllowed) {
          return json(
            { error: { message: `Model "${requestedModel}" is not allowed for this API key`, type: 'permission_error' } },
            403,
            {
              'X-Status': 'key_model_not_allowed',
              'X-User-Id': String(userRow?.id || 'guest'),
              'X-Key-Id': String(keyRow?.id || 'none'),
            },
          )
        }
      }
      // Read project-level OnExhaustionMsg directly from `projects` table (respects on/off toggle).
      const readProjectExhaustionMsg = (pid: string): string | null => {
        if (!pid) return null
        try {
          const row = db
            .query('SELECT OnExhaustionMsg FROM projects WHERE id = ? LIMIT 1')
            .get(pid) as { OnExhaustionMsg?: string | null } | null
          const raw = row?.OnExhaustionMsg
          if (!raw) return null
          const parsed = safeJsonParse<unknown>(raw, raw)
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            const obj = parsed as Record<string, unknown>
            if (obj.isOn === false || obj.enabled === false || obj.isActive === false) return null
            const msg = String(obj.msg ?? obj.message ?? obj.errorMessage ?? '').trim()
            return msg || null
          }
          const msg = String(parsed).trim()
          return msg || null
        } catch {
          return null
        }
      }
      const exhaustionMsgFor = (fallback: string): string => {
        const pid = String(resolvedProjectId || userRow?.projectId || '').trim()
        return readProjectExhaustionMsg(pid) || fallback
      }

      // Enforce per-model limits from `users.planSetup` (purchased plan snapshot).
      const uid = String(userRow?.id || '')
      const userPlanSetup = safeJsonParse<Record<string, unknown> | null>(userRow?.planSetup, null)
      const setupRules = Array.isArray(userPlanSetup?.assignedModels)
        ? (userPlanSetup.assignedModels as Array<Record<string, unknown>>)
        : []
      const matchedSetupRule = setupRules.find((r) => {
        if (!r || typeof r !== 'object') return false
        const refs = [r.refidfrompipemodel, r.selectedPipeModelId, r.modelId, r.modelName, r.model]
          .map((v) => String(v || '').trim().toLowerCase())
          .filter(Boolean)
        return refs.some(
          (ref) =>
            targetKeys.has(ref) ||
            targetKeys.has(ref.replace('::', '/')) ||
            targetKeys.has(ref.replace('/', '::')) ||
            targetKeys.has(normalizeModelKey(ref)),
        )
      })
      if (uid && matchedSetupRule) {
        const ruleKey = normalizeModelKey(
          String(matchedSetupRule.refidfrompipemodel || matchedSetupRule.selectedPipeModelId || matchedSetupRule.modelId || matchedSetupRule.modelName || requestedModel),
        )
        const ruleRpm = Number(matchedSetupRule.rpmLimit || 0)
        const ruleQueue = Number(matchedSetupRule.maxQueueReq ?? matchedSetupRule.queueReq ?? 0)
        if (ruleQueue > 0) {
          verifyHeaders['X-Plan-Queue-Limit'] = String(ruleQueue)
          const planQueueSlot = await acquireConcurrencySlot(
            `user-plan-model-queue:${uid}:${ruleKey}`,
            ruleQueue,
            45_000,
          )
          if (!planQueueSlot) {
            return json(
              {
                error: {
                  message: exhaustionMsgFor(`Max queue requests exceeded for "${requestedModel}" (${ruleQueue})`),
                  type: 'rate_limit_error',
                },
              },
              429,
              { 'X-Status': 'model_queue_limited', 'X-User-Id': uid, 'X-Plan-Queue-Limit': String(ruleQueue) },
            )
          }
          setTimeout(() => planQueueSlot(), 45_000).unref?.()
        }
        if (ruleRpm > 0 && !consumeRpmLimit(`user-plan-model:${uid}:${ruleKey}`, ruleRpm)) {
          return json(
            {
              error: {
                message: exhaustionMsgFor(`Per-model RPM limit exceeded for "${requestedModel}"`),
                type: 'rate_limit_error',
              },
            },
            429,
            { 'X-Status': 'model_rate_limited', 'X-User-Id': uid, 'X-Plan-Queue-Limit': String(ruleQueue) },
          )
        }
        const ruleTokenLimit = Number(matchedSetupRule.tokenLimit || 0)
        const isUnlimited = matchedSetupRule.isUnlimited === true || ruleTokenLimit <= 0
        if (!isUnlimited && ruleTokenLimit > 0) {
          const activatedAt = String(userPlanSetup?.activatedAt || '').trim()
          const since = activatedAt && Number.isFinite(Date.parse(activatedAt)) ? activatedAt : ''
          const rawModel = String(resolvedModelId || requestedModel)
          const usedRow = (
            since
              ? db
                  .query(
                    'SELECT COALESCE(SUM(promptTokens + completionTokens), 0) AS used FROM usage_logs WHERE userId = ? AND createdAt >= ? AND lower(model) = lower(?)',
                  )
                  .get(uid, since, rawModel)
              : db
                  .query(
                    'SELECT COALESCE(SUM(promptTokens + completionTokens), 0) AS used FROM usage_logs WHERE userId = ? AND lower(model) = lower(?)',
                  )
                  .get(uid, rawModel)
          ) as { used?: number } | null
          const usedTotal = Math.max(Number(usedRow?.used || 0), Number(matchedSetupRule.usedTokens || 0))
          if (usedTotal >= ruleTokenLimit) {
            return json(
              {
                error: {
                  message: exhaustionMsgFor(`Per-model token limit exhausted for "${requestedModel}"`),
                  type: 'quota_exceeded',
                },
              },
              429,
              { 'X-Status': 'model_token_limit_exhausted', 'X-User-Id': uid },
            )
          }
        }
      }

      const userModelLimits = parseUserModelLimits(userRow?.modelLimits)
      const userModelLimit = matchingUserModelLimit(userModelLimits, targetKeys)
      if (!matchedSetupRule && userModelLimit) {
        if (uid && (userModelLimit.rpmLimit || 0) > 0) {
          if (!consumeRpmLimit(`user-model:${uid}:${normalizeModelKey(userModelLimit.targetId)}`, Number(userModelLimit.rpmLimit))) {
            return json(
              {
                error: {
                  message: exhaustionMsgFor(`Per-model RPM limit exceeded for "${requestedModel}"`),
                  type: 'rate_limit_error',
                },
              },
              429,
              { 'X-Status': 'model_rate_limited', 'X-User-Id': uid },
            )
          }
        }
        const tokenLimit = Number(userModelLimit.tokenLimit || 0)
        if (uid && userModelLimit.limitMode === 'limited' && tokenLimit > 0) {
          const activatedAt = String(userPlanSetup?.activatedAt || '').trim()
          const since = activatedAt && Number.isFinite(Date.parse(activatedAt)) ? activatedAt : ''
          const usedRow = (
            since
              ? db
                  .query(
                    'SELECT COALESCE(SUM(promptTokens + completionTokens), 0) AS used FROM usage_logs WHERE userId = ? AND createdAt >= ?',
                  )
                  .get(uid, since)
              : db
                  .query('SELECT COALESCE(SUM(promptTokens + completionTokens), 0) AS used FROM usage_logs WHERE userId = ?')
                  .get(uid)
          ) as { used?: number } | null
          if (Number(usedRow?.used || 0) >= tokenLimit) {
            return json(
              {
                error: {
                  message: exhaustionMsgFor(`Per-model token limit exhausted for "${requestedModel}"`),
                  type: 'quota_exceeded',
                },
              },
              403,
              { 'X-Status': 'model_quota_exhausted', 'X-User-Id': uid },
            )
          }
        }
      }

      // Token pools configured in the Pipe Models / project limits UI are
      // consumed by the SQLite usage trigger; enforce them before spending an
      // upstream call. A pool with onExhaustion=warn still records usage but
      // does not block.
      {
        const poolScopeId = projectId || String(userRow?.id || '')
        if (poolScopeId) {
          const poolLimits = await ensureSeeded('limits', '/api/limits', 'limits')
          const fullTarget = resolvedProviderId
            ? `${resolvedProviderId}/${resolvedModelId}`.toLowerCase()
            : requestedModel.toLowerCase()
          const aliasLower = String(curationMatch?.forShowModelName || '').trim().toLowerCase()
          const showIdLower = String(curationMatch?.forShowModelId || '').trim().toLowerCase()
          const candidateKeys = new Set(
            [fullTarget, requestedModel.toLowerCase(), resolvedModelId.toLowerCase(), aliasLower, showIdLower].filter(Boolean),
          )
          const scopeLimits = poolLimits.filter(
            (limit) =>
              String(limit.userId || '').trim().toLowerCase() === poolScopeId.toLowerCase() &&
              limit.isActive !== false,
          )
          const matchedPoolLimit = scopeLimits.find((limit) => {
            const target = String(limit.targetId || '').trim().toLowerCase()
            if (!target) return false
            const provider = String(limit.providerId || '').trim().toLowerCase()
            return candidateKeys.has(target) || (provider !== '' && candidateKeys.has(`${provider}/${target}`))
          })
          const exhaustion = matchedPoolLimit ? limitExhaustion(matchedPoolLimit) : null
          if (exhaustion) {
            return json(
              {
                error: {
                  message: exhaustion.message,
                  type: 'quota_exceeded',
                  code: 'limit_pool_exhausted',
                },
              },
              exhaustion.status,
              {
                'X-Status': 'limit_pool_exhausted',
                'X-Limit-Id': String(matchedPoolLimit?.id || ''),
                'X-User-Id': String(userRow?.id || 'guest'),
                'X-Key-Id': String(keyRow?.id || 'none'),
              },
            )
          }
        }
      }

      // Enforce per-plan / per-key RPM limit (0 = unlimited)
      const resolveCustomStatusError = async (statusCode: number): Promise<string | null> => {
        if (!projectId) return null
        const limits = await ensureSeeded('limits', '/api/limits', 'limits')
        const fullTarget = resolvedProviderId ? `${resolvedProviderId}/${resolvedModelId}`.toLowerCase() : requestedModel.toLowerCase()
        const aliasLower = String(curationMatch?.forShowModelName || '').trim().toLowerCase()
        const showIdLower = String(curationMatch?.forShowModelId || '').trim().toLowerCase()
        const candidateKeys = new Set([fullTarget, requestedModel.toLowerCase(), resolvedModelId.toLowerCase(), aliasLower, showIdLower].filter(Boolean))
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

      const rpmCandidates = [matchedPlan?.rpmLimit, userRow?.rpmLimit]
        .map((value) => Number(value || 0))
        .filter((value) => value > 0)
      const effectiveRpm = rpmCandidates.length > 0 ? Math.min(...rpmCandidates) : 0
      if (effectiveRpm > 0 && (keyRow || userRow)) {
        const bucketKey = `key-rpm:${String(keyRow?.id || userRow?.id || 'guest')}`
        if (!consumeRpmLimit(bucketKey, effectiveRpm)) {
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
      if (isExpiredTimestamp(keyRow?.expiresAt)) {
        return json(
          { error: { message: 'API key expired', type: 'authentication_error' } },
          401,
          { ...quotaHeaders, 'X-Status': 'key_expired' },
        )
      }
      if (isExpiredTimestamp(userPlanSetup?.expiresAt)) {
        return json(
          {
            error: {
              message: `Plan "${matchedPlan?.name || userPlanSetup?.planName || ''}" expired`,
              type: 'permission_error',
            },
          },
          403,
          { ...quotaHeaders, 'X-Status': 'plan_expired' },
        )
      }
      const grantUid = userRow?.id ? String(userRow.id) : ''
      const grantRows = grantUid
        ? (db
            .query('SELECT data FROM providers WHERE collection = ?')
            .all(`user-grants:${grantUid}`) as Array<{ data: string }>)
        : []
      const targetFull = `${resolvedProviderId}/${resolvedModelId}`.toLowerCase()
      const activeGrants = grantRows
        .map((r) => {
          try {
            return parseResourceData(r.data) as Record<string, unknown>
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
      const keyQuota = 0
      const keyUsed = 0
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
      // Cost budget is enforced from real usage_logs spend so a reseller's
      // dollar limit actually stops requests instead of only being displayed.
      if (keyRow?.id) {
        const budget = apiKeyBudgetState(String(keyRow.id))
        if (budget?.exhausted) {
          return json(
            {
              error: {
                message: `API key cost budget exhausted (${formatUsdMicros(budget.spentMicros)}/${formatUsdMicros(budget.limitMicros)} USD)`,
                type: 'quota_exceeded',
              },
            },
            403,
            { ...quotaHeaders, 'X-Status': 'key_budget_exhausted' },
          )
        }
      }

      const nodes = await ensureSeeded('provider-nodes')
      const conns = await ensureSeeded('connections')
      let node = nodes.find(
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
      let conn: Record<string, unknown> | null = providerConns[0] ?? null
      // Multiple accounts for the same provider are tried in order; the next
      // one is used when the upstream answers with a rotatable status (429,
      // 5xx, ...) or the network fails.
      let connCandidates: Array<Record<string, unknown> | null> =
        providerConns.length > 0 ? providerConns : [null]
      if (matchedCombo && comboModels.length > 1) {
        // Every member of a combo becomes a candidate, carrying its provider's
        // node and model, so the existing rotation loop now fails over across
        // providers instead of pinning the request to the first member.
        const strategyCfg = getAllSettings().comboStrategies
        const comboStrategy =
          strategyCfg && typeof strategyCfg === 'object'
            ? ((strategyCfg as Record<string, Record<string, unknown>>)[String(matchedCombo.name || '')] || {})
            : {}
        const fallbackStrategy = String(
          comboStrategy.fallbackStrategy || getAllSettings().comboStrategy || 'first-model',
        )
        const budgetCalls = Number(comboStrategy.budgetCalls || 0)
        const budgetWindowMs = Number(comboStrategy.budgetWindowMs || 60 * 60_000) || 60 * 60_000
        let budgetExhausted = false
        if (budgetCalls > 0) {
          const comboId = String(matchedCombo.id || matchedCombo.name || '')
          const now = Date.now()
          const counter = comboBudgetCounters.get(comboId)
          if (!counter || now - counter.windowStart >= budgetWindowMs) {
            comboBudgetCounters.set(comboId, { windowStart: now, count: 1 })
          } else if (counter.count >= budgetCalls) {
            budgetExhausted = true
          } else {
            counter.count++
          }
        }
        const memberGroups: Array<Array<Record<string, unknown>>> = []
        const comboPolicy = matchedPlan ? planModelPolicy(matchedPlan) : { allowAll: true, allowed: new Set<string>() }
        for (const full of comboModels) {
          if (typeof full !== 'string' || !full.includes('/')) continue
          const pid = full.split('/')[0]
          const mid = full.slice(full.indexOf('/') + 1)
          const memberProviderKeys = new Set<string>([normalizeModelKey(pid)])
          const memberTargetKeys = modelTargetKeys(memberProviderKeys, [mid, full])
          if (!projectAllowsProvider(memberProviderKeys)) continue
          if (disabledModelFor(gatewaySettings, memberProviderKeys, memberTargetKeys)) continue
          if (unhealthyModelFor(gatewaySettings, memberProviderKeys, memberTargetKeys)) continue
          if (userAllowed.present && !userAllowed.allowAll) {
            if (!Array.from(memberTargetKeys).some((key) => userAllowed.values.has(key))) continue
          }
          // A combo must not become a back door around a key's model list.
          if (keyAllowed.present && !keyAllowed.allowAll) {
            if (!Array.from(memberTargetKeys).some((key) => keyAllowed.values.has(key))) continue
          }
          const memberUserLimit = matchingUserModelLimit(userModelLimits, memberTargetKeys)
          if (
            memberUserLimit &&
            memberUserLimit.limitMode === 'limited' &&
            Number(memberUserLimit.tokenLimit || 0) > 0
          ) {
            const uid = String(userRow?.id || '')
            const usedRow = uid
              ? (db
                  .query('SELECT COALESCE(SUM(promptTokens + completionTokens), 0) AS used FROM usage_logs WHERE userId = ?')
                  .get(uid) as { used?: number } | null)
              : null
            if (Number(usedRow?.used || 0) >= Number(memberUserLimit.tokenLimit || 0)) continue
          }
          // A combo must never fail over onto a model the plan excludes.
          if (!comboPolicy.allowAll) {
            const memberFull = `${pid}/${mid}`.toLowerCase()
            if (
              !comboPolicy.allowed.has(memberFull) &&
              !comboPolicy.allowed.has(mid.toLowerCase()) &&
              !comboPolicy.allowed.has(requestedModel.toLowerCase())
            ) {
              continue
            }
          }
          const pNode = nodes.find(
            (n) =>
              String(n.id || '').toLowerCase() === pid.toLowerCase() ||
              String(n.prefix || '').toLowerCase() === pid.toLowerCase() ||
              String(n.name || '').toLowerCase() === pid.toLowerCase(),
          )
          const memberConns = conns.filter(
            (c) =>
              c.isActive !== false &&
              (String(c.provider || '').toLowerCase() === pid.toLowerCase() ||
                String(c.name || '').toLowerCase().includes(pid.toLowerCase())),
          )
          if (memberConns.length === 0) continue
          memberGroups.push(
            memberConns.map((c) => ({
              ...c,
              __comboModel: mid,
              __comboProvider: pid,
              ...(pNode ? { __node: pNode } : {}),
            })),
          )
        }
        if (memberGroups.length > 0) {
          let groups = memberGroups
          // Budget ceiling withholds the combo and serves the turn on its
          // first member, matching the dashboard copy.
          if (budgetExhausted) groups = [memberGroups[0]]
          else if (fallbackStrategy === 'round-robin') {
            const comboId = String(matchedCombo.id || matchedCombo.name || '')
            const rr = comboBudgetCounters.get(`rr:${comboId}`)
            const offset = rr ? rr.count % groups.length : 0
            comboBudgetCounters.set(`rr:${comboId}`, {
              windowStart: Date.now(),
              count: (rr?.count || 0) + 1,
            })
            groups = groups.slice(offset).concat(groups.slice(0, offset))
          }
          connCandidates = groups.flat()
        }
      }
      // A rotated combo member may belong to another provider; its node and
      // connection become the primary ones for URL/auth/format decisions.
      conn = connCandidates[0] ?? null
      if (conn?.__node && typeof conn.__node === 'object') {
        node = conn.__node as Record<string, unknown>
      }
      for (const value of [node?.id, node?.prefix, node?.name, conn?.provider, conn?.name]) {
        const key = normalizeModelKey(value)
        if (key) providerKeys.add(key)
      }
      for (const provider of providerKeys) {
        targetKeys.add(`${provider}/${normalizeModelKey(resolvedModelId || requestedModel)}`)
      }
      const disabledAfterResolve = disabledModelFor(gatewaySettings, providerKeys, targetKeys)
      if (disabledAfterResolve) {
        return json(
          { error: { message: `Model "${requestedModel}" is disabled`, type: 'permission_error' } },
          403,
          { 'X-Status': 'model_disabled', 'X-Provider': resolvedProviderId || 'direct' },
        )
      }
      const unhealthyAfterResolve = unhealthyModelFor(gatewaySettings, providerKeys, targetKeys)
      if (unhealthyAfterResolve) {
        return json(
          { error: { message: `Model "${requestedModel}" is currently unavailable`, type: 'permission_error' } },
          503,
          { 'X-Status': 'model_unhealthy', 'X-Provider': resolvedProviderId || 'direct' },
        )
      }

      const isPlaygroundDebug = isDebugRequest
      const baseUrl = String(
        conn?.baseUrl || node?.baseUrl || providerConns.find((c) => String(c.baseUrl || '').trim())?.baseUrl || '',
      ).trim()
      const upstreamKey = String(conn?.apiKey || conn?.cookie || node?.apiKey || '').trim()
      const publicHeaders: Record<string, string> = {
        'X-User-Id': String(userRow?.id || 'guest'),
        'X-User-Name': String((userRow as any)?.userName || userRow?.name || 'Guest'),
        'X-Plan': String(matchedPlan?.name || 'None'),
        'X-Model': requestedModel,
      }
      const verifyHeaders: Record<string, string> = {
        'X-User-Id': String(userRow?.id || 'guest'),
        'X-User-Name': String((userRow as any)?.userName || userRow?.name || 'Guest'),
        'X-Plan': String(matchedPlan?.name || 'None'),
        'X-Key-Id': String(keyRow?.id || 'manual'),
        'X-Provider': resolvedProviderId || 'direct',
        'X-Model': resolvedModelId || requestedModel,
      }

      const isBuiltinPokkaSpeech =
        pathname === '/v1/audio/speech' &&
        (String(resolvedProviderId || '').toLowerCase() === 'pokka' ||
          String(requestedModel || '').toLowerCase().startsWith('pokka/') ||
          String(requestedModel || '').toLowerCase() === 'spoken-tts-25')

      const tinyasrAlias = String(loadTinyasrConfig().modelAlias || 'tinyasr-local').toLowerCase()
      const isBuiltinTinyasrStt =
        pathname === '/v1/audio/transcriptions' &&
        (String(resolvedProviderId || '').toLowerCase() === 'tinyasr' ||
          String(requestedModel || '').toLowerCase().startsWith('tinyasr/') ||
          String(requestedModel || '').toLowerCase() === 'tinyasr' ||
          String(requestedModel || '').toLowerCase() === tinyasrAlias)

      if (isBuiltinTinyasrStt && method === 'POST') {
        try {
          const tinyCfg = loadTinyasrConfig()
          const tinyAlias = String(tinyCfg.modelAlias || 'tinyasr-local')
          const pipeRow = db
            .query(
              "SELECT * FROM pipe_models WHERE lower(providerId) = 'tinyasr' AND (lower(originalModelId) = lower(?) OR lower(forShowModelId) = lower(?) OR lower(originalModelId) = 'tinyasr-local') ORDER BY CASE WHEN lower(originalModelId) = lower(?) THEN 0 ELSE 1 END LIMIT 1",
            )
            .get(tinyAlias, tinyAlias, tinyAlias) as any
          if (pipeRow && Number(pipeRow.isActive) === 0) {
            return json(
              { error: { message: `${tinyAlias} model is disabled in Pipe Models.`, type: 'invalid_request_error' } },
              403,
            )
          }

          const form = formData ?? (await req.formData())
          const sessionId = String(req.headers.get('x-stt-session-id') || form.get('session_id') || '').trim()
          const isFinalize =
            ['1', 'true', 'yes'].includes(String(req.headers.get('x-stt-finalize') || form.get('finalize') || '').trim().toLowerCase())

          // In-memory STT session accumulator (single DB write on end, drop timeout, failure, or shutdown)
          const gAny = globalThis as unknown as {
            __sttSessionBuffers?: Map<string, {
              userId: string | null
              apiKeyId: string | null
              model: string
              comboName: string | null
              audioSeconds: number
              outputTokens: number
              costMicros: number
              latencyMs: number
              chunks: number
              updatedAt: number
            }>
            __sttSessionHooksInit?: boolean
          }
          if (!gAny.__sttSessionBuffers) gAny.__sttSessionBuffers = new Map()
          const sttBuffers = gAny.__sttSessionBuffers
          const flushSttSession = (sid: string) => {
            const acc = sttBuffers.get(sid)
            if (!acc) return null
            sttBuffers.delete(sid)
            try {
              db.prepare(
                'INSERT INTO usage_logs (id, userId, apiKeyId, provider, model, promptTokens, completionTokens, cachedTokens, savedTokens, costMicros, latencyMs, status, comboName, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
              ).run(
                `ul_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                acc.userId,
                acc.apiKeyId,
                'built-in',
                acc.model,
                Math.round(Math.max(0, acc.audioSeconds) * 10) / 10,
                acc.outputTokens,
                0,
                0,
                acc.costMicros,
                acc.latencyMs,
                200,
                acc.comboName,
                new Date().toISOString(),
              )
            } catch {
              // non-fatal usage logging error
            }
            return acc
          }
          const STT_SESSION_IDLE_MS = 2 * 60 * 1000
          if (!gAny.__sttSessionHooksInit) {
            gAny.__sttSessionHooksInit = true
            // Background sweep: flush dropped/idle sessions even if no new STT calls arrive
            setInterval(() => {
              const cutoff = Date.now() - STT_SESSION_IDLE_MS
              for (const [k, v] of sttBuffers.entries()) {
                if (v.updatedAt <= cutoff) flushSttSession(k)
              }
            }, 30_000).unref?.()
            // Graceful shutdown flush: preserve active session billing on SIGINT / SIGTERM
            const flushAllOnExit = () => {
              for (const k of Array.from(sttBuffers.keys())) flushSttSession(k)
            }
            process.once('SIGINT', () => { flushAllOnExit(); process.exit(0) })
            process.once('SIGTERM', () => { flushAllOnExit(); process.exit(0) })
          }
          const nowMs = Date.now()
          for (const [k, v] of sttBuffers.entries()) {
            if (nowMs - v.updatedAt > STT_SESSION_IDLE_MS) flushSttSession(k)
          }

          const file = form.get('file')
          // Allow finalize-only call (no audio chunk) to flush an open streaming session in 1 DB write
          if (!(file instanceof File)) {
            if (sessionId && isFinalize) {
              const flushed = flushSttSession(sessionId)
              return json({
                ok: true,
                text: '',
                session_id: sessionId,
                session_flushed: Boolean(flushed),
                session_chunks: flushed?.chunks ?? 0,
                session_total_duration: flushed ? Math.round(flushed.audioSeconds * 100) / 100 : 0,
                session_total_tokens: flushed?.outputTokens ?? 0,
                costMicros: flushed?.costMicros ?? 0,
              })
            }
            return json({ error: { message: 'Missing multipart field "file"', type: 'invalid_request_error' } }, 400)
          }
          const audioBuffer = Buffer.from(await file.arrayBuffer())
          const lang = form.get('language') ? String(form.get('language')).trim() || null : null
          const modelField = form.get('model') ? String(form.get('model')).trim() : ''
          const explicitPack = form.get('modelId')
            ? String(form.get('modelId')).trim()
            : form.get('pack')
              ? String(form.get('pack')).trim()
              : ''
          const slashPack =
            modelField.includes('/')
              ? modelField.split('/')[1].trim()
              : ''
          const packId =
            explicitPack ||
            (slashPack && slashPack.toLowerCase() !== tinyAlias.toLowerCase() && slashPack.toLowerCase() !== 'tinyasr-local' && slashPack.toLowerCase() !== 'tinyasr'
              ? slashPack
              : null)
          const responseFormat = String(form.get('response_format') || 'json').trim().toLowerCase()
          if (
            Array.isArray(tinyCfg.allowedLanguages) &&
            tinyCfg.allowedLanguages.length > 0 &&
            lang &&
            !tinyCfg.allowedLanguages.map((l) => String(l).toLowerCase()).includes(lang.toLowerCase())
          ) {
            return json(
              { error: { message: `Language "${lang}" is not enabled for TinyASR API calls.`, type: 'invalid_request_error' } },
              403,
            )
          }
          const out = await transcribeWithTinyasr({
            audioBuffer,
            filename: file.name,
            language: lang,
            modelId: packId,
          })

          // Compute billing cost from Pipe Models:
          // STT Input = $/sec audio (forShowInputPrice), Output = $/1M text tokens (forShowOutputPrice, optional)
          const isFreePipe = pipeRow && Number(pipeRow.isFree) === 1
          const parseRate = (v: unknown): number => {
            const n = Number(v)
            return Number.isFinite(n) && n >= 0 ? n : NaN
          }
          const inCustom = parseRate(pipeRow?.forShowInputPrice)
          const inOrig = parseRate(pipeRow?.originalInputPrice)
          const outCustom = parseRate(pipeRow?.forShowOutputPrice)
          const outOrig = parseRate(pipeRow?.originalOutputPrice)
          const inRatePerSec = isFreePipe
            ? 0
            : !Number.isNaN(inCustom)
              ? inCustom
              : !Number.isNaN(inOrig)
                ? inOrig
                : (tinyCfg.pricePerMinuteUsd || 0) / 60
          const outRatePer1M = isFreePipe
            ? 0
            : !Number.isNaN(outCustom)
              ? outCustom
              : !Number.isNaN(outOrig)
                ? outOrig
                : 0
          const outTokens = Math.ceil(String(out.text || '').length / 4)
          const inputCostUsd = Math.max(0, (out.duration || 0) * inRatePerSec)
          const outputCostUsd = Math.max(0, (outTokens / 1_000_000) * outRatePer1M)
          const costMicros = Math.round((inputCostUsd + outputCostUsd) * 1_000_000)
          const reqLatencyMs = Date.now() - started

          const publicModelName =
            !requestedModel ||
            requestedModel.toLowerCase().startsWith('tinyasr/') ||
            requestedModel.toLowerCase() === 'tinyasr' ||
            requestedModel.toLowerCase() === tinyAlias.toLowerCase()
              ? tinyAlias
              : requestedModel

          let flushedSession: { chunks: number; audioSeconds: number; outputTokens: number; costMicros: number } | null = null
          if (sessionId) {
            const prev = sttBuffers.get(sessionId) || {
              userId: userRow?.id ? String(userRow.id) : null,
              apiKeyId: keyRow?.id ? String(keyRow.id) : null,
              model: publicModelName,
              comboName: String(matchedCombo?.name || '') || null,
              audioSeconds: 0,
              outputTokens: 0,
              costMicros: 0,
              latencyMs: 0,
              chunks: 0,
              updatedAt: Date.now(),
            }
            prev.audioSeconds += Math.max(0, out.duration || 0)
            prev.outputTokens += outTokens
            prev.costMicros += costMicros
            prev.latencyMs += reqLatencyMs
            prev.chunks += 1
            prev.updatedAt = Date.now()
            sttBuffers.set(sessionId, prev)
            if (isFinalize) {
              flushedSession = flushSttSession(sessionId)
            }
          } else {
            // Single-shot request: write 1 row to usage_logs immediately
            try {
              db.prepare(
                'INSERT INTO usage_logs (id, userId, apiKeyId, provider, model, promptTokens, completionTokens, cachedTokens, savedTokens, costMicros, latencyMs, status, comboName, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
              ).run(
                `ul_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                userRow?.id ? String(userRow.id) : null,
                keyRow?.id ? String(keyRow.id) : null,
                'built-in',
                publicModelName,
                Math.round(Math.max(0, out.duration || 0) * 10) / 10,
                outTokens,
                0,
                0,
                costMicros,
                reqLatencyMs,
                200,
                String(matchedCombo?.name || '') || null,
                new Date().toISOString(),
              )
            } catch {
              // non-fatal usage logging error
            }
          }

          const respHeaders: Record<string, string> = {
            ...(isPlaygroundDebug ? verifyHeaders : publicHeaders),
            'X-Provider': 'built-in',
            'X-Model': out.model,
            'X-Pack-Id': out.packId,
            'X-Cost-Micros': String(costMicros),
            'X-Billing-Mode': 'input_per_second',
            ...(sessionId ? { 'X-Stt-Session-Id': sessionId, 'X-Stt-Session-Flushed': isFinalize ? '1' : '0' } : {}),
          }

          if (responseFormat === 'text') {
            return new Response(out.text || '', {
              status: 200,
              headers: { ...respHeaders, 'Content-Type': 'text/plain; charset=utf-8' },
            })
          }

          if (responseFormat === 'srt' || responseFormat === 'vtt') {
            const fmtTs = (sec: number, sep: string) => {
              const s = Math.max(0, sec || 0)
              const h = Math.floor(s / 3600)
              const m = Math.floor((s % 3600) / 60)
              const rem = Math.floor(s % 60)
              const ms = Math.round((s - Math.floor(s)) * 1000)
              return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}${sep}${String(ms).padStart(3, '0')}`
            }
            const sep = responseFormat === 'vtt' ? '.' : ','
            const wordList = Array.isArray(out.words) ? out.words : []
            const cues: Array<{ start: number; end: number; text: string }> = []
            if (wordList.length > 0) {
              let buf: typeof wordList = []
              for (const w of wordList) {
                buf.push(w)
                const wt = String(w.text || '')
                if (buf.length >= 8 || /[.!?\n؟۔]$/.test(wt)) {
                  const start = Number(buf[0]?.start ?? 0)
                  const end = Number(buf[buf.length - 1]?.end ?? start + 1)
                  const cueText = buf
                    .map((bw, bi) => (bi > 0 && !bw.join && !String(bw.text).startsWith('\n') ? ' ' : '') + String(bw.text))
                    .join('')
                    .trim()
                  if (cueText) cues.push({ start, end: Math.max(end, start + 0.1), text: cueText })
                  buf = []
                }
              }
              if (buf.length > 0) {
                const start = Number(buf[0]?.start ?? 0)
                const end = Number(buf[buf.length - 1]?.end ?? out.duration ?? start + 1)
                const cueText = buf
                  .map((bw, bi) => (bi > 0 && !bw.join && !String(bw.text).startsWith('\n') ? ' ' : '') + String(bw.text))
                  .join('')
                  .trim()
                if (cueText) cues.push({ start, end: Math.max(end, start + 0.1), text: cueText })
              }
            } else if (out.text) {
              cues.push({ start: 0, end: Math.max(0.5, out.duration || 1), text: out.text })
            }
            const bodyText =
              (responseFormat === 'vtt' ? 'WEBVTT\n\n' : '') +
              cues.map((c, idx) => `${idx + 1}\n${fmtTs(c.start, sep)} --> ${fmtTs(c.end, sep)}\n${c.text}\n`).join('\n')
            return new Response(bodyText, {
              status: 200,
              headers: {
                ...respHeaders,
                'Content-Type': responseFormat === 'vtt' ? 'text/vtt; charset=utf-8' : 'text/plain; charset=utf-8',
              },
            })
          }

          return json(
            {
              ...(responseFormat === 'verbose_json' ? { task: 'transcribe' } : {}),
              text: out.text,
              language: out.language,
              detected_language: out.detectedLanguage,
              duration: out.duration,
              gen_s: out.genSeconds,
              rt: out.rt,
              costMicros,
              billing_mode: 'input_per_second',
              ...(sessionId ? { session_id: sessionId, session_flushed: Boolean(flushedSession) } : {}),
              ...(flushedSession ? { session_chunks: flushedSession.chunks, session_total_duration: Math.round(flushedSession.audioSeconds * 100) / 100, session_total_costMicros: flushedSession.costMicros } : {}),
              words: out.words,
              model: out.model,
              packId: out.packId,
            },
            200,
            respHeaders,
          )
        } catch (err) {
          // If a streaming session fails mid-way or on finalize, flush any previously accumulated chunks safely
          try {
            const errSid = String(req.headers.get('x-stt-session-id') || formData?.get('session_id') || '').trim()
            const gFlush = (globalThis as unknown as { __sttSessionBuffers?: Map<string, any> }).__sttSessionBuffers
            if (errSid && gFlush?.has(errSid)) {
              const acc = gFlush.get(errSid)
              gFlush.delete(errSid)
              db.prepare(
                'INSERT INTO usage_logs (id, userId, apiKeyId, provider, model, promptTokens, completionTokens, cachedTokens, savedTokens, costMicros, latencyMs, status, comboName, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
              ).run(
                `ul_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                acc.userId,
                acc.apiKeyId,
                'built-in',
                acc.model,
                Math.round(Math.max(0, acc.audioSeconds) * 10) / 10,
                acc.outputTokens,
                0,
                0,
                acc.costMicros,
                acc.latencyMs,
                503,
                acc.comboName,
                new Date().toISOString(),
              )
            }
          } catch {
            // non-fatal flush error
          }
          return json(
            { error: { message: err instanceof Error ? err.message : String(err), type: 'tinyasr_error' } },
            503
          )
        }
      }

      if (!baseUrl && !isBuiltinPokkaSpeech) {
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
      // Translate the client's protocol into whatever the upstream speaks and
      // translate the answer back. Without this an Anthropic-only provider is
      // unusable from OpenAI clients and vice versa.
      type ResponseTransform =
        | 'none'
        | 'openai-to-anthropic'
        | 'anthropic-to-openai'
        | 'chat-to-responses'
        | 'anthropic-to-responses'
        | 'chat-to-gemini'
        | 'chat-to-ollama'
      let responseTransform: ResponseTransform =
        nativeLane === 'gemini' ? 'chat-to-gemini' : nativeLane === 'ollama' ? 'chat-to-ollama' : 'none'
      let translateToOpenAI = false
      let translateToAnthropic = false
      let translateResponsesToChat = false
      let translateResponsesToAnthropic = false
      if (!isMultipart) {
        if (pathname === '/v1/messages' && upstreamFormat === 'openai') {
          translateToOpenAI = true
          upstreamSubpath = '/chat/completions'
          responseTransform = 'openai-to-anthropic'
        } else if (pathname === '/v1/chat/completions' && upstreamFormat === 'anthropic') {
          translateToAnthropic = true
          upstreamSubpath = '/messages'
          responseTransform = 'anthropic-to-openai'
        } else if (pathname === '/v1/responses') {
          const nativeResponses =
            /(^|\.)openai\.com/i.test(cleanBase) ||
            Boolean(node?.supportsResponses || conn?.supportsResponses)
          if (!nativeResponses) {
            if (upstreamFormat === 'anthropic') {
              translateResponsesToAnthropic = true
              upstreamSubpath = '/messages'
              responseTransform = 'anthropic-to-responses'
            } else {
              translateResponsesToChat = true
              upstreamSubpath = '/chat/completions'
              responseTransform = 'chat-to-responses'
            }
          }
        }
      }
      const effectiveSubpath = upstreamSubpath
      // Each connection may live on a different host; rebuild the URL per
      // attempt instead of pinning the first connection's baseUrl.
      const buildEndpoint = (candidate: Record<string, unknown> | null): string => {
        const candidateBase = String(candidate?.baseUrl || node?.baseUrl || baseUrl)
          .trim()
          .replace(/\/+$/, '')
        return candidateBase.endsWith(effectiveSubpath)
          ? candidateBase
          : `${candidateBase}${effectiveSubpath}`
      }
      const endpoint = buildEndpoint(conn ?? null)
      verifyHeaders['X-Upstream-Url'] = endpoint
      if (translateToOpenAI) verifyHeaders['X-Format-Translation'] = 'anthropic->openai'
      if (translateToAnthropic) verifyHeaders['X-Format-Translation'] = 'openai->anthropic'
      if (translateResponsesToChat) verifyHeaders['X-Format-Translation'] = 'responses->chat'
      if (translateResponsesToAnthropic) verifyHeaders['X-Format-Translation'] = 'responses->anthropic'
      const isKeyless = !upstreamKey
      const headers = resolveUpstreamAuthHeaders(node, conn, upstreamKey)
      if (!isMultipart) headers['Content-Type'] = 'application/json'
      const { project: _ignoredProject, plan: _ignoredPlan, ...cleanBody } = body
      // Web-tool payloads (search/scrape/fetch) have no model field at all; do
      // not invent one or the upstream rejects the request.
      const includeModel = Boolean(resolvedModelId || requestedModel)
      let rawUpstreamPayload: Record<string, unknown> = includeModel
        ? { ...cleanBody, model: resolvedModelId || requestedModel }
        : cleanBody
      const allSettings = getAllSettings()

      // Honour deprecations learned from upstream 410s (or configured by an
      // admin): a dead model should be rejected locally instead of being
      // retried on every request, and a cooling-down model should not be
      // hammered until its cooldown lapses.
      {
        const deprecations =
          allSettings.modelsDeprecations && typeof allSettings.modelsDeprecations === 'object'
            ? (allSettings.modelsDeprecations as Record<string, Record<string, unknown>>)
            : {}
        const providerKey = String(resolvedProviderId || '').toLowerCase()
        const modelKey = String(resolvedModelId || requestedModel || '').toLowerCase()
        const entry =
          deprecations[`${providerKey}/${modelKey}`] ||
          Object.entries(deprecations).find(([key]) => key.toLowerCase().endsWith(`/${modelKey}`))?.[1]
        const status = String(entry?.status || '').toLowerCase()
        const cooldownUntil = String(entry?.cooldownUntil || '')
        const coolingDown =
          status === 'cooldown' && (!cooldownUntil || Date.parse(cooldownUntil) > Date.now())
        if (status === 'gone' || status === 'retired' || coolingDown) {
          const successor = String(entry?.successor || '').trim()
          const message =
            String(entry?.message || '').trim() ||
            `Model "${resolvedModelId || requestedModel}" is ${coolingDown ? 'temporarily unavailable' : 'no longer available'}${successor ? `; try "${successor}"` : ''}`
          return json(
            {
              error: {
                message,
                type: coolingDown ? 'rate_limit_error' : 'invalid_request_error',
                code: coolingDown ? 'model_cooldown' : 'model_deprecated',
                ...(successor ? { successor } : {}),
              },
            },
            coolingDown ? 429 : 410,
            {
              ...publicHeaders,
              'X-Status': coolingDown ? 'model_cooldown' : 'model_deprecated',
              'X-Model': String(resolvedModelId || requestedModel || ''),
            },
          )
        }
      }

      // Resolve active project ID for project-level system message injection
      let resolvedProjectId = String(req.headers.get('x-project-id') || '').trim()
      if (!resolvedProjectId && matchedPlan?.websiteId) {
        resolvedProjectId = String(matchedPlan.websiteId).trim()
      }
      if (!resolvedProjectId && userRow) {
        const uEmail = String(userRow.userEmail ?? userRow.email ?? '')
        if (!uEmail.includes('@')) {
          resolvedProjectId = String(userRow.id || '').trim()
        } else if (userRow.projectApiLink ?? userRow.apiLink) {
          const sub = String(userRow.projectApiLink ?? userRow.apiLink).trim()
          const proj = db
            .query("SELECT id FROM users WHERE (id = ? OR projectApiLink = ?) AND (userEmail IS NULL OR userEmail NOT LIKE '%@%')")
            .get(sub, sub) as { id?: string } | null
          if (proj?.id) resolvedProjectId = String(proj.id).trim()
        }
      }
      if (!resolvedProjectId && keyRow?.userId) {
        const kUid = String(keyRow.userId).trim()
        const proj = db
          .query("SELECT id FROM users WHERE id = ? AND (userEmail IS NULL OR userEmail NOT LIKE '%@%')")
          .get(kUid) as { id?: string } | null
        if (proj?.id) resolvedProjectId = String(proj.id).trim()
      }
      if (resolvedProjectId && resolvedProjectId !== projectId) {
        const resolvedProviders = allSettings[`projectProviders_${resolvedProjectId}`]
        if (Array.isArray(resolvedProviders)) {
          const allowed = new Set(resolvedProviders.map((entry) => normalizeModelKey(entry)).filter(Boolean))
          if (resolvedProviderId && !Array.from(providerKeys).some((key) => allowed.has(key))) {
            return json(
              {
                error: {
                  message: `Provider "${resolvedProviderId}" is not enabled for this project`,
                  type: 'permission_error',
                },
              },
              403,
              { 'X-Status': 'provider_not_in_project', 'X-Project-Id': resolvedProjectId },
            )
          }
        }
      }

      const isChatLane =
        pathname === '/v1/chat/completions' || pathname === '/v1/messages' || pathname === '/v1/responses'
      if (isChatLane && !isMultipart && resolvedProjectId) {
        verifyHeaders['X-Project-Id'] = resolvedProjectId
        const sysCfg = allSettings[`projectSystemMessage_${resolvedProjectId}`] as
          | { enabled?: boolean; message?: string }
          | undefined
        const projectRow = db
          .query('SELECT systemMsg FROM projects WHERE id = ? LIMIT 1')
          .get(resolvedProjectId) as { systemMsg?: string | null } | null
        const dbSystemMsg = typeof projectRow?.systemMsg === 'string' ? projectRow.systemMsg.trim() : ''
        const isSysEnabled = sysCfg?.enabled !== undefined ? Boolean(sysCfg.enabled) : Boolean(dbSystemMsg)
        const sysText = isSysEnabled
          ? (dbSystemMsg || (typeof sysCfg?.message === 'string' ? sysCfg.message.trim() : ''))
          : ''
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

      // Guardrails run on the client payload before protocol translation, so a
      // policy sees the same text the caller sent regardless of upstream shape.
      const guardrailPolicies = await ensureSeeded('guardrail-policies')
      if (guardrailPolicies.length > 0) {
        const guardResult = applyGuardrailPolicies(rawUpstreamPayload, guardrailPolicies, {
          projectId: resolvedProjectId || projectId,
          userId: String(userRow?.id || ''),
          apiKeyId: String(keyRow?.id || ''),
          providerKeys,
          modelKeys: targetKeys,
        })
        rawUpstreamPayload = guardResult.payload
        if (guardResult.findings.length > 0) {
          verifyHeaders['X-Guardrail-Findings'] = guardResult.findings.join(',')
        }
        if (guardResult.blocked) {
          return json(
            {
              error: {
                message: `Request blocked by guardrail "${guardResult.blocked.policy}": ${guardResult.blocked.reason}`,
                type: 'guardrail_blocked',
              },
            },
            403,
            {
              ...publicHeaders,
              'X-Status': 'guardrail_blocked',
              'X-Guardrail': guardResult.blocked.policy,
              'X-Guardrail-Detector': guardResult.blocked.detector,
            },
          )
        }
      }

      // Jailbreak personas. Only marked models are eligible:
      // resolveJailbreakPreset returns `not-marked` for everything else.
      if ((isChatLane || nativeLane === 'gemini') && !isMultipart) {
        const jbCandidates = Array.from(
          new Set(
            [
              requestedModel,
              resolvedModelId,
              resolvedProviderId ? `${resolvedProviderId}/${resolvedModelId}` : '',
            ]
              .map((value) => String(value || '').trim())
              .filter(Boolean),
          ),
        )
        let jbResolved: ReturnType<typeof resolveJailbreakPreset> | null = null
        let jbReason = ''
        for (const candidate of jbCandidates) {
          const attempt = resolveJailbreakPreset(candidate)
          if (attempt.preset) {
            jbResolved = attempt
            break
          }
          if (!jbReason) jbReason = String(attempt.match.reason || '')
        }
        const jbPrompt = jbResolved?.preset ? String(jbResolved.preset.prompt || '').trim() : ''
        if (jbPrompt) {
          if (pathname === '/v1/messages') {
            if (typeof rawUpstreamPayload.system === 'string') {
              rawUpstreamPayload.system = `${jbPrompt}\n\n${rawUpstreamPayload.system}`
            } else if (Array.isArray(rawUpstreamPayload.system)) {
              rawUpstreamPayload.system = [
                { type: 'text', text: jbPrompt },
                ...(rawUpstreamPayload.system as unknown[]),
              ]
            } else {
              rawUpstreamPayload.system = jbPrompt
            }
          } else if (pathname === '/v1/responses') {
            rawUpstreamPayload.instructions =
              typeof rawUpstreamPayload.instructions === 'string' &&
              rawUpstreamPayload.instructions.trim()
                ? `${jbPrompt}\n\n${rawUpstreamPayload.instructions}`
                : jbPrompt
          } else if (nativeLane === 'gemini') {
            const current = rawUpstreamPayload.systemInstruction
            const existingText =
              current && typeof current === 'object'
                ? String(
                    ((current as Record<string, unknown>).parts as Array<Record<string, unknown>> | undefined)
                      ?.map((part) => String(part.text || ''))
                      .join('\n') || '',
                  )
                : ''
            rawUpstreamPayload.systemInstruction = {
              parts: [{ text: existingText ? `${jbPrompt}\n\n${existingText}` : jbPrompt }],
            }
          } else if (Array.isArray(rawUpstreamPayload.messages)) {
            const msgs = rawUpstreamPayload.messages.map((m) => ({ ...(m as Record<string, unknown>) }))
            const sysIdx = msgs.findIndex((m) => m.role === 'system')
            if (sysIdx >= 0 && typeof msgs[sysIdx].content === 'string') {
              msgs[sysIdx].content = `${jbPrompt}\n\n${msgs[sysIdx].content}`
            } else {
              msgs.unshift({ role: 'system', content: jbPrompt })
            }
            rawUpstreamPayload.messages = msgs
          }
          if (jbResolved?.preset?.geminiSafety && nativeLane === 'gemini') {
            rawUpstreamPayload.safetySettings = [
              'HARM_CATEGORY_HARASSMENT',
              'HARM_CATEGORY_HATE_SPEECH',
              'HARM_CATEGORY_SEXUALLY_EXPLICIT',
              'HARM_CATEGORY_DANGEROUS_CONTENT',
              'HARM_CATEGORY_CIVIC_INTEGRITY',
            ].map((category) => ({ category, threshold: 'BLOCK_NONE' }))
          }
          verifyHeaders['X-Jailbreak-Preset'] = String(
            jbResolved?.preset?.name || jbResolved?.preset?.id || 'applied',
          )
        } else if (jbReason === 'not-marked') {
          verifyHeaders['X-Jailbreak'] = 'not-marked'
        }
      }

      let payloadForUpstream: Record<string, unknown> = rawUpstreamPayload
      if (translateToOpenAI) payloadForUpstream = anthropicToOpenAIRequest(rawUpstreamPayload)
      else if (translateToAnthropic) payloadForUpstream = openAIToAnthropicRequest(rawUpstreamPayload)
      else if (translateResponsesToChat) payloadForUpstream = responsesToChatRequest(rawUpstreamPayload)
      else if (translateResponsesToAnthropic) {
        payloadForUpstream = openAIToAnthropicRequest(responsesToChatRequest(rawUpstreamPayload))
      }
      if (upstreamFormat === 'anthropic') {
        payloadForUpstream = applyClaudeCacheTtl(
          payloadForUpstream,
          String(gatewaySettings.claudeCacheTtl || '5m'),
        )
      }
      // Only the OpenAI→Anthropic stream has a translator today; other mixed
      // stream formats are served as one JSON answer rather than broken SSE.
      const canStreamTransform = responseTransform === 'none' || responseTransform === 'openai-to-anthropic'
      if (body.stream === true && !canStreamTransform) {
        payloadForUpstream = { ...payloadForUpstream, stream: false }
      }
      const tsApplied =
        isChatLane && !isMultipart
          ? applyTokenSaverToChatRequest(payloadForUpstream, allSettings)
          : { payload: payloadForUpstream, savedTokens: 0, originalTokens: 0 }
      const upstreamPayload = tsApplied.payload
      const tokenSaverSaved = tsApplied.savedTokens
      if (tokenSaverSaved > 0) {
        verifyHeaders['X-TokenSaver-Saved-Tokens'] = String(tokenSaverSaved)
      }
      // Context limit is measured on the final upstream payload, after
      // translation and token-saver trimming, so it reflects what the provider
      // actually receives.
      const keyContextLimit = 0
      if (keyContextLimit > 0) {
        // FormData serialises to "{}" under JSON.stringify, so multipart
        // uploads (images/audio/files) used to bypass the context limit.
        // Count text fields plus the real byte size of every uploaded file.
        const estimatedContextTokens = isMultipart
          ? Math.ceil(
              Array.from(formData?.values() || []).reduce((sum, value) => {
                if (typeof value === 'string') return sum + value.length
                return sum + Number((value as Blob).size || 0)
              }, 0) / 4,
            )
          : Math.ceil(JSON.stringify(upstreamPayload).length / 4)
        if (estimatedContextTokens > keyContextLimit) {
          return json(
            {
              error: {
                message: `Request context (${estimatedContextTokens} estimated tokens) exceeds the API key limit of ${keyContextLimit}`,
                type: 'invalid_request_error',
                code: 'context_length_exceeded',
              },
            },
            400,
            {
              ...publicHeaders,
              'X-Status': 'context_length_exceeded',
              'X-Key-Id': String(keyRow?.id || ''),
            },
          )
        }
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
      // Combo rotation may select a different provider's connection, so the
      // body's model is rebuilt per attempt instead of reusing the first one.
      const bodyForAttempt =
        connCandidates.length > 1 && !isMultipart
          ? (candidate: Record<string, unknown> | null) => {
              const comboModel = String(candidate?.__comboModel || '').trim()
              return comboModel
                ? JSON.stringify({ ...(upstreamPayload as Record<string, unknown>), model: comboModel })
                : upstreamBody
            }
          : upstreamBody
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
        checks: {
          proxy: {
            enabled: Boolean(proxyInfo.primaryProxyUrl),
            rotationTrigger: proxyInfo.primaryProxyUrl ? proxyInfo.rotationTrigger : null,
            fallbackCount: proxyInfo.fallbackProxyUrls.length,
          },
          cloudflareWarp: {
            enabled: Boolean(
              (allSettings as Record<string, unknown>).warpEnabled ||
                (allSettings as Record<string, unknown>).cloudflareWarpEnabled,
            ),
          },
          providerConcurrency: (() => {
            const cfg = (allSettings as Record<string, any>).concurrencyConfig
            const provCfg = cfg?.enabled ? cfg?.providers?.[resolvedProviderId] : null
            return {
              masterEnabled: Boolean(cfg?.enabled),
              selectedForProvider: Boolean(provCfg),
              limit: provCfg ? Number(provCfg.limit || 0) : 0,
              queueTimeoutMs: provCfg ? Number(provCfg.queueTimeoutMs || 0) : 0,
            }
          })(),
          semanticCache: {
            enabled: allSettings.semanticCacheEnabled !== false,
          },
          jailbreak: {
            applied: Boolean(verifyHeaders['X-Jailbreak-Preset']),
            status: verifyHeaders['X-Jailbreak-Preset'] || verifyHeaders['X-Jailbreak'] || 'off',
          },
          projectSystemMessage: {
            applied: verifyHeaders['X-Project-System-Message'] === 'applied',
            projectId: verifyHeaders['X-Project-Id'] || null,
          },
          userPlanRpmLimit: verifyHeaders['X-Plan-RPM-Limit'] ?? null,
          userPlanQueueLimit: verifyHeaders['X-Plan-Queue-Limit'] ?? null,
        },
      })

      // Exact-match response cache for non-streaming chat calls. Only the
      // final client payload is stored, so protocol translation stays stable.
      const semanticCacheEnabled = allSettings.semanticCacheEnabled !== false
      const semanticCacheMaxEntries = semanticCacheLimit(allSettings)
      const cacheableLane = isChatLane && !isMultipart && !clientWantsStream
      const semanticKey =
        semanticCacheEnabled && cacheableLane
          ? semanticCacheKey(
              `${userRow?.id ? String(userRow.id) : 'guest'}:${keyRow?.id ? String(keyRow.id) : 'manual'}`,
              resolvedProviderId || 'direct',
              resolvedModelId || requestedModel,
              pathname,
              upstreamPayload,
            )
          : ''
      const estimatedPromptTokens = Math.ceil(JSON.stringify(upstreamPayload).length / 4)
      if (pathname === '/v1/messages/count_tokens' && upstreamFormat !== 'anthropic') {
        const latencyMs = Date.now() - started
        publicHeaders['X-Latency-Ms'] = String(latencyMs)
        publicHeaders['X-Status'] = 'local_estimate'
        verifyHeaders['X-Latency-Ms'] = String(latencyMs)
        verifyHeaders['X-Status'] = 'local_estimate'
        return json(
          { input_tokens: Math.max(1, estimatedPromptTokens) },
          200,
          isPlaygroundDebug ? verifyHeaders : publicHeaders,
        )
      }
      if (pathname === '/v1/responses/compact') {
        const latencyMs = Date.now() - started
        const inputVal = (body as Record<string, unknown>).input
        const outputItems = Array.isArray(inputVal)
          ? inputVal
          : typeof inputVal === 'string' && inputVal.trim()
            ? [
                {
                  type: 'message',
                  role: 'user',
                  content: [{ type: 'input_text', text: inputVal }],
                },
              ]
            : []
        publicHeaders['X-Latency-Ms'] = String(latencyMs)
        publicHeaders['X-Status'] = 'local_compact'
        verifyHeaders['X-Latency-Ms'] = String(latencyMs)
        verifyHeaders['X-Status'] = 'local_compact'
        return json(
          {
            id: `resp_compact_${Date.now()}`,
            object: 'response.compaction',
            created_at: Math.floor(Date.now() / 1000),
            model: requestedModel,
            output: outputItems,
            usage: {
              input_tokens: Math.max(1, estimatedPromptTokens),
              output_tokens: 0,
              total_tokens: Math.max(1, estimatedPromptTokens),
            },
          },
          200,
          isPlaygroundDebug ? verifyHeaders : publicHeaders,
        )
      }
      const maskResponseModelFields = (payload: unknown, publicModel: string): unknown => {
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return payload
        const MODEL_KEYS = new Set([
          'model',
          'modelid',
          'model_id',
          'model id',
          'modelname',
          'model_name',
          'model name',
        ])
        let changed = false
        const out: Record<string, unknown> = { ...(payload as Record<string, unknown>) }
        for (const k of Object.keys(out)) {
          if (MODEL_KEYS.has(k.toLowerCase())) {
            out[k] = publicModel
            changed = true
          } else if (
            (k === 'message' || k === 'response') &&
            out[k] &&
            typeof out[k] === 'object' &&
            !Array.isArray(out[k])
          ) {
            const nested = maskResponseModelFields(out[k], publicModel)
            if (nested !== out[k]) {
              out[k] = nested
              changed = true
            }
          }
        }
        return changed ? out : payload
      }
      if (semanticKey) {
        const hit = lookupSemanticCache(semanticKey, semanticCacheMaxEntries)
        if (hit) {
          recordSemanticCacheHit(semanticKey, estimatedPromptTokens)
          publicHeaders['X-Cache'] = 'HIT'
          verifyHeaders['X-Cache'] = 'HIT'
          const cachedPayload = maskResponseModelFields(hit.payload, requestedModel)
          return json(cachedPayload, 200, isPlaygroundDebug ? verifyHeaders : publicHeaders)
        }
      }

      // ── Built-in Pokka TTS direct execution (/v1/audio/speech) ─────────
      if (
        pathname === '/v1/audio/speech' &&
        (String(resolvedProviderId || '').toLowerCase() === 'pokka' ||
          String(requestedModel || '').toLowerCase().startsWith('pokka/') ||
          String(requestedModel || '').toLowerCase() === 'spoken-tts-25')
      ) {
        const text = String((body as Record<string, any>).input || (body as Record<string, any>).text || '').trim()
        if (!text) {
          return json({ error: { message: 'input text is required', type: 'invalid_request_error' } }, 400)
        }
        const cfg = loadPokkaConfig()
        const spec = parsePokkaModelSpec(
          requestedModel,
          (body as Record<string, any>).voice ? String((body as Record<string, any>).voice) : undefined,
          (body as Record<string, any>).language || (body as Record<string, any>).lang
            ? String((body as Record<string, any>).language || (body as Record<string, any>).lang)
            : undefined,
        )
        const respFmt = String(
          url.searchParams.get('response_format') || (body as Record<string, any>).response_format || 'wav',
        ).toLowerCase()
        const projId = String(verifyHeaders['X-Project-Id'] || projectId || '').trim() || null

        // Look up Pipe Models row for Pokka pricing & active/free control
        let pipeRow: Record<string, unknown> | null = null
        try {
          pipeRow =
            (db
              .query(
                "SELECT * FROM pipe_models WHERE lower(providerId) = 'pokka' AND (lower(originalModelId) = lower(?) OR lower(forShowModelId) = lower(?) OR lower(originalModelId) = 'spoken-tts-25') ORDER BY CASE WHEN lower(originalModelId) = lower(?) THEN 0 ELSE 1 END LIMIT 1",
              )
              .get(requestedModel, requestedModel, requestedModel) as Record<string, unknown> | null) || null
        } catch {
          pipeRow = null
        }
        if (pipeRow && Number(pipeRow.isActive) === 0) {
          return json(
            { error: { message: 'spoken-tts-25 model is disabled in Pipe Models.', type: 'invalid_request_error' } },
            403,
          )
        }

        // Enforce allowed voices, languages, clone API visibility & capability toggles
        const caps = cfg.apiCapabilities || {
          allowClones: true,
          allowTempOverride: true,
          allowSeedOverride: true,
          allowPauseOverride: true,
          allowStreaming: true,
        }
        if (
          Array.isArray(cfg.allowedLanguages) &&
          cfg.allowedLanguages.length > 0 &&
          spec.lang &&
          !cfg.allowedLanguages.includes(spec.lang)
        ) {
          return json(
            { error: { message: `Language "${spec.lang}" is not enabled for Pokka API calls.`, type: 'invalid_request_error' } },
            403,
          )
        }
        const effectiveVoice = spec.voice
        if (effectiveVoice && effectiveVoice.startsWith('clone:')) {
          if (!caps.allowClones) {
            return json({ error: { message: 'Cloned voices are disabled for API calls.', type: 'invalid_request_error' } }, 403)
          }
          const cloneName = effectiveVoice.slice('clone:'.length).trim()
          const diskClones = listClonesFromDisk(projId)
          const matchedClone = diskClones.find((c) => c.name === cloneName)
          if (matchedClone && !matchedClone.showInDropdown) {
            return json(
              { error: { message: `Cloned voice "${cloneName}" is hidden from API calls (Show in API list is OFF).`, type: 'invalid_request_error' } },
              403,
            )
          }
        }
        if (Array.isArray(cfg.allowedVoices) && cfg.allowedVoices.length > 0 && effectiveVoice) {
          if (!cfg.allowedVoices.includes(effectiveVoice)) {
            return json({ error: { message: `Voice "${effectiveVoice}" is not enabled for API calls.`, type: 'invalid_request_error' } }, 403)
          }
        }

        const computeTtsCostMicros = (textLen: number, durationSec: number): number => {
          const promptToks = Math.ceil(textLen / 4)
          const parseNum = (v: unknown): number => {
            const n = Number(v)
            return Number.isFinite(n) && n >= 0 ? n : NaN
          }
          if (!pipeRow) return estimatePokkaCostMicros(textLen)
          if (Number(pipeRow.isFree) === 1) return 0
          const inCustom = parseNum(pipeRow.forShowInputPrice)
          const inOrig = parseNum(pipeRow.originalInputPrice)
          const outCustom = parseNum(pipeRow.forShowOutputPrice)
          const outOrig = parseNum(pipeRow.originalOutputPrice)
          const inputPricePer1M = !Number.isNaN(inCustom) ? inCustom : !Number.isNaN(inOrig) ? inOrig : 0
          const outputPricePerSec = !Number.isNaN(outCustom) ? outCustom : !Number.isNaN(outOrig) ? outOrig : 0
          const inputUsd = (promptToks / 1_000_000) * inputPricePer1M
          const outputUsd = durationSec * outputPricePerSec
          return Math.round((inputUsd + outputUsd) * 1_000_000)
        }
        const recordTtsUsage = (durationSec: number, latencyMsVal: number, costMicrosVal: number) => {
          const promptToks = Math.ceil(text.length / 4)
          const publicModelName =
            !requestedModel ||
            requestedModel.toLowerCase().startsWith('pokka/') ||
            requestedModel.toLowerCase() === 'spoken-tts-25'
              ? 'spoken-tts-25'
              : requestedModel
          try {
            db.prepare(
              'INSERT INTO usage_logs (id, userId, apiKeyId, provider, model, promptTokens, completionTokens, cachedTokens, savedTokens, costMicros, latencyMs, status, comboName, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            ).run(
              `ul_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              userRow?.id ? String(userRow.id) : null,
              keyRow?.id ? String(keyRow.id) : null,
              'built-in',
              publicModelName,
              promptToks,
              Math.round(Math.max(0, durationSec) * 10) / 10,
              0,
              0,
              costMicrosVal,
              latencyMsVal,
              200,
              String(matchedCombo?.name || '') || null,
              new Date().toISOString(),
            )
          } catch {
            // non-fatal usage logging error
          }
        }

        // Handle live NDJSON chunk streaming when `stream: true` is requested
        if ((body as Record<string, any>).stream === true) {
          if (!caps.allowStreaming) {
            return json(
              { error: { message: 'Live streaming is disabled for Pokka API calls.', type: 'invalid_request_error' } },
              403,
            )
          }
          try {
            const upstream = await fetch(`http://${cfg.host || '127.0.0.1'}:${cfg.port || 8787}/api/stream`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(projId ? { 'X-Project-Id': projId } : {}),
              },
              body: JSON.stringify({
                text,
                lang: spec.lang,
                voice: spec.voice,
                variety: (body as Record<string, any>).variety || null,
                temp: caps.allowTempOverride ? ((body as Record<string, any>).temp ?? cfg.temp) : cfg.temp,
                seed: caps.allowSeedOverride ? ((body as Record<string, any>).seed ?? cfg.seed) : cfg.seed,
                pause_seconds: caps.allowPauseOverride ? ((body as Record<string, any>).pause_seconds ?? cfg.pauseSeconds) : cfg.pauseSeconds,
                paragraph_pause_seconds: caps.allowPauseOverride
                  ? ((body as Record<string, any>).paragraph_pause_seconds ?? cfg.paragraphPauseSeconds)
                  : cfg.paragraphPauseSeconds,
                trim_silence: (body as Record<string, any>).trim_silence ?? cfg.trimSilence,
                split_by_sentence: (body as Record<string, any>).split_by_sentence ?? cfg.splitBySentence,
                max_chunk_chars: (body as Record<string, any>).max_chunk_chars ?? undefined,
                project_id: projId,
              }),
            })
            if (!upstream.ok || !upstream.body) {
              const errTxt = await upstream.text().catch(() => 'Pokka stream failed')
              return json({ error: { message: errTxt || 'Pokka stream failed', type: 'pokka_error' } }, upstream.status >= 400 ? upstream.status : 502)
            }
            const decoder = new TextDecoder()
            let lineBuf = ''
            let streamedDurSec = 0
            const usageTap = new TransformStream<Uint8Array, Uint8Array>({
              transform(chunk, controller) {
                controller.enqueue(chunk)
                lineBuf += decoder.decode(chunk, { stream: true })
                const lines = lineBuf.split('\n')
                lineBuf = lines.pop() || ''
                for (const raw of lines) {
                  const trimmed = raw.trim()
                  if (!trimmed) continue
                  try {
                    const evt = JSON.parse(trimmed) as { type?: string; duration_ms?: number }
                    if (evt.type === 'chunk' && Number(evt.duration_ms) > 0) {
                      streamedDurSec += Number(evt.duration_ms) / 1000
                    }
                  } catch {
                    // ignore partial/non-JSON lines
                  }
                }
              },
              flush() {
                if (lineBuf.trim()) {
                  try {
                    const evt = JSON.parse(lineBuf.trim()) as { type?: string; duration_ms?: number }
                    if (evt.type === 'chunk' && Number(evt.duration_ms) > 0) {
                      streamedDurSec += Number(evt.duration_ms) / 1000
                    }
                  } catch {
                    // ignore
                  }
                }
                const latencyMsVal = Date.now() - started
                const costMicrosVal = computeTtsCostMicros(text.length, streamedDurSec)
                recordTtsUsage(streamedDurSec, latencyMsVal, costMicrosVal)
              },
            })
            return new Response(upstream.body.pipeThrough(usageTap), {
              status: 200,
              headers: {
                ...(isPlaygroundDebug ? verifyHeaders : publicHeaders),
                'Content-Type': upstream.headers.get('content-type') || 'application/x-ndjson; charset=utf-8',
                'Cache-Control': 'no-cache',
                'X-Provider': 'built-in',
              },
            })
          } catch (err) {
            return json(
              {
                error: {
                  message: `Pokka built-in worker is not loaded. Start it in Media Providers → TTS → Pokka. (${err instanceof Error ? err.message : String(err)})`,
                  type: 'pokka_unavailable',
                },
              },
              503,
            )
          }
        }

        try {
          const { status: pStatus, data: pData } = await proxyPokkaJson('/api/generate', {
            method: 'POST',
            projectId: projId,
            timeoutMs: 120_000,
            body: {
              text,
              lang: spec.lang,
              voice: spec.voice,
              variety: (body as Record<string, any>).variety || null,
              temp: caps.allowTempOverride ? ((body as Record<string, any>).temp ?? cfg.temp) : cfg.temp,
              seed: caps.allowSeedOverride ? ((body as Record<string, any>).seed ?? cfg.seed) : cfg.seed,
              pause_seconds: caps.allowPauseOverride ? ((body as Record<string, any>).pause_seconds ?? cfg.pauseSeconds) : cfg.pauseSeconds,
              paragraph_pause_seconds: caps.allowPauseOverride
                ? ((body as Record<string, any>).paragraph_pause_seconds ?? cfg.paragraphPauseSeconds)
                : cfg.paragraphPauseSeconds,
              trim_silence: (body as Record<string, any>).trim_silence ?? cfg.trimSilence,
              split_by_sentence: (body as Record<string, any>).split_by_sentence ?? cfg.splitBySentence,
              project_id: projId,
            },
          })
          const latencyMs = Date.now() - started
          if (pStatus < 200 || pStatus >= 300 || !pData?.audio_b64) {
            return json(
              { error: { message: pData?.error || 'Pokka TTS generation failed', type: 'pokka_error' } },
              pStatus >= 400 ? pStatus : 502,
            )
          }

          const durationSeconds = Math.max(0, Number(pData.duration_s) || 0)
          const costMicros = computeTtsCostMicros(text.length, durationSeconds)
          recordTtsUsage(durationSeconds, latencyMs, costMicros)

          publicHeaders['X-Latency-Ms'] = String(latencyMs)
          publicHeaders['X-Status'] = 'ok'
          publicHeaders['X-Provider'] = 'built-in'
          verifyHeaders['X-Latency-Ms'] = String(latencyMs)
          verifyHeaders['X-Status'] = 'ok'
          verifyHeaders['X-Provider'] = 'built-in'

          if (respFmt === 'json') {
            return json(
              {
                format: 'wav',
                audio: pData.audio_b64,
                sample_rate: pData.sample_rate || 24000,
                duration_s: pData.duration_s,
                gen_s: pData.gen_s,
                rt: pData.rt,
                ttfa_ms: pData.ttfa_ms,
                backend: pData.backend,
                projectId: projId,
                costMicros,
              },
              200,
              isPlaygroundDebug ? verifyHeaders : publicHeaders,
            )
          }

          const wavBuf = Buffer.from(String(pData.audio_b64), 'base64')
          return new Response(wavBuf, {
            status: 200,
            headers: {
              ...(isPlaygroundDebug ? verifyHeaders : publicHeaders),
              'Content-Type': 'audio/wav',
              'Content-Length': String(wavBuf.byteLength),
            },
          })
        } catch (err) {
          return json(
            {
              error: {
                message: `Pokka built-in worker is not loaded. Start it in Media Providers → TTS → Pokka. (${err instanceof Error ? err.message : String(err)})`,
                type: 'pokka_unavailable',
              },
            },
            503,
          )
        }
      }

      const concurrencyReleases: Array<() => void> = []
      const nodeLimits =
        node?.limits && typeof node.limits === 'object'
          ? (node.limits as Record<string, unknown>)
          : {}
      const queueTimeoutMs = Math.max(
        0,
        Number(nodeLimits.queueTimeoutMs || 0),
      )
      let upstreamProviderConcurrency = 0
      let effectiveQueueTimeoutMs = queueTimeoutMs
      try {
        const concRow = db.query("SELECT value FROM settings WHERE key = 'concurrencyConfig'").get() as { value?: string } | null
        if (concRow?.value) {
          const parsed = JSON.parse(concRow.value) as {
            enabled?: boolean
            providers?: Record<string, { limit?: number; queueTimeoutMs?: number }>
          }
          if (parsed?.enabled && parsed.providers && typeof parsed.providers === 'object') {
            const provKey = String(node?.provider || resolvedProviderId || node?.id || '').trim()
            const entry = parsed.providers[provKey]
            if (entry) {
              upstreamProviderConcurrency = Math.max(0, Number(entry.limit || 0))
              if (entry.queueTimeoutMs !== undefined) {
                effectiveQueueTimeoutMs = Math.max(0, Number(entry.queueTimeoutMs || 0))
              }
            }
          }
        }
      } catch {
        upstreamProviderConcurrency = 0
      }
      if (upstreamProviderConcurrency > 0 && node) {
        const slot = await acquireConcurrencySlot(
          `upstream-provider-concurrency:${String(node.id || node.prefix || '')}`,
          upstreamProviderConcurrency,
          effectiveQueueTimeoutMs,
        )
        if (!slot) {
          concurrencyReleases.reverse().forEach((release) => release())
          return json(
            { error: { message: `Upstream provider concurrency limit exceeded (${upstreamProviderConcurrency})`, type: 'rate_limit_error' } },
            429,
            { 'X-Status': 'upstream_provider_concurrency_limited', 'X-Provider': resolvedProviderId || 'direct' },
          )
        }
        concurrencyReleases.push(slot)
      }

      try {
        // Long-lived streams must not be killed by the short request timeout.
        const timeoutMs = body.stream === true ? 600_000 : 60_000
        const activeId = beginActiveRequest({
          provider: resolvedProviderId || 'direct',
          model: resolvedModelId || requestedModel,
          account: String(conn?.name || conn?.id || node?.name || 'default'),
          requestedModel,
          comboName: String(matchedCombo?.name || ''),
        })
        let upstreamRes: Response
        try {
          upstreamRes = await fetchUpstreamWithConnections(
            resolvedProviderId,
            buildEndpoint,
            {
              method: 'POST',
              body: bodyForAttempt,
              signal: AbortSignal.timeout(timeoutMs),
              // Auth/custom headers are rebuilt for each connection inside the
              // retry loop, so one account's header cannot leak into another.
              headers: {},
            },
            connCandidates,
            node ?? null,
            isMultipart,
          )
        } catch (err) {
          endActiveRequest(activeId)
          concurrencyReleases.reverse().forEach((release) => release())
          throw err
        }
        upstreamRes = finalizeResponseBody(upstreamRes, () => {
          endActiveRequest(activeId)
          concurrencyReleases.reverse().forEach((release) => release())
        })
        const latencyMs = Date.now() - started
        const respContentType = (upstreamRes.headers.get('content-type') || '').toLowerCase()
        const isBinaryAudio =
          upstreamRes.ok &&
          (pathname === '/v1/audio/speech' || pathname === '/v1/audio/music') &&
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
            const audioPromptTokens = Number(tsApplied.originalTokens ?? 0)
            const audioCostMicros = estimateCostMicros(
              allSettings,
              resolvedProviderId || 'direct',
              resolvedModelId || requestedModel,
              audioPromptTokens,
              0,
            )
            db.prepare(
              'INSERT INTO usage_logs (id, userId, apiKeyId, provider, model, promptTokens, completionTokens, cachedTokens, savedTokens, costMicros, latencyMs, status, comboName, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            ).run(
              `ul_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              userRow?.id ? String(userRow.id) : null,
              keyRow?.id ? String(keyRow.id) : null,
              resolvedProviderId || 'direct',
              resolvedModelId || requestedModel,
              audioPromptTokens,
              0,
              0,
              tokenSaverSaved,
              audioCostMicros,
              latencyMs,
              upstreamRes.status,
              String(matchedCombo?.name || '') || null,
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
            apiKeyId: verifyHeaders['X-Key-Id'],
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
              ...(upstreamRes.headers.get('content-disposition')
                ? { 'Content-Disposition': upstreamRes.headers.get('content-disposition') as string }
                : {}),
              ...(upstreamRes.headers.get('x-request-id')
                ? { 'X-Request-Id': upstreamRes.headers.get('x-request-id') as string }
                : {}),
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
            comboName: String(matchedCombo?.name || ''),
            grantUid,
            grants: activeGrants,
            latencyMs,
            promptEstimate: estimatedPromptTokens,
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
        recordModelDeprecation(
          resolvedProviderId || 'direct',
          resolvedModelId || requestedModel,
          resPayload,
          upstreamRes.status,
        )
        try {
          const usageObj = ((resPayload as Record<string, unknown>)?.usage || {}) as Record<string, unknown>
          const promptTokens = Number(usageObj.prompt_tokens ?? usageObj.input_tokens ?? tsApplied.originalTokens ?? 0)
          const completionTokens = Number(usageObj.completion_tokens ?? usageObj.output_tokens ?? 0)
          const totalTokensUsed = Number(usageObj.total_tokens ?? (promptTokens + completionTokens))
          const cachedTokens = Number((usageObj.prompt_tokens_details as Record<string, unknown> | undefined)?.cached_tokens ?? usageObj.cache_read_input_tokens ?? 0)
          const nowIso = new Date().toISOString()
          const costMicros = estimateCostMicros(
            allSettings,
            resolvedProviderId || 'direct',
            resolvedModelId || requestedModel,
            promptTokens,
            completionTokens,
          )
          db.prepare(
            'INSERT INTO usage_logs (id, userId, apiKeyId, provider, model, promptTokens, completionTokens, cachedTokens, savedTokens, costMicros, latencyMs, status, comboName, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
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
            costMicros,
            latencyMs,
            upstreamRes.status,
            String(matchedCombo?.name || '') || null,
            nowIso,
          )
          if (upstreamRes.ok && totalTokensUsed > 0) {
            consumeGrantTokens(grantUid, activeGrants, totalTokensUsed, nowIso)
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
          apiKeyId: verifyHeaders['X-Key-Id'],
          provider: verifyHeaders['X-Provider'],
          model: verifyHeaders['X-Model'],
          requestHeaders: maskHeaders(req.headers),
          requestBody: body,
          responseHeaders: verifyHeaders,
          responseBody: resPayload,
        })
        let clientPayload: unknown = resPayload
        if (translateToOpenAI) {
          clientPayload = openAIToAnthropicResponse(resPayload as Record<string, unknown>, requestedModel)
        } else if (translateToAnthropic) {
          clientPayload = anthropicToOpenAIResponse(resPayload as Record<string, unknown>, requestedModel)
        } else if (translateResponsesToChat) {
          clientPayload = chatToResponsesResponse(resPayload as Record<string, unknown>, requestedModel)
        } else if (translateResponsesToAnthropic) {
          clientPayload = chatToResponsesResponse(
            anthropicToOpenAIResponse(resPayload as Record<string, unknown>, requestedModel),
            requestedModel,
          )
        } else if (nativeLane === 'gemini') {
          clientPayload = openAIToGeminiResponse(resPayload as Record<string, unknown>, requestedModel)
        } else if (nativeLane === 'ollama') {
          clientPayload = openAIToOllamaResponse(resPayload as Record<string, unknown>, requestedModel)
        }
        clientPayload = maskResponseModelFields(clientPayload, requestedModel)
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
        if (clientWantsStream && !canStreamTransform) {
          const envelope =
            responseTransform === 'chat-to-responses' || responseTransform === 'anthropic-to-responses'
              ? 'responses'
              : responseTransform === 'chat-to-gemini'
                ? 'gemini'
                : responseTransform === 'chat-to-ollama'
                  ? 'ollama'
                  : 'openai'
          const streamText = wrapJsonAsStream(
            envelope,
            clientPayload as Record<string, unknown>,
            requestedModel,
          )
          return new Response(streamText, {
            status: upstreamRes.status,
            headers: {
              'Content-Type': envelope === 'ollama' ? 'application/x-ndjson' : 'text/event-stream',
              'Cache-Control': 'no-cache',
              ...(isPlaygroundDebug ? verifyHeaders : publicHeaders),
            },
          })
        }
        if (semanticKey && upstreamRes.ok) {
          storeSemanticCache(
            semanticKey,
            resolvedProviderId || 'direct',
            resolvedModelId || requestedModel,
            clientPayload,
            semanticCacheTtlMs(allSettings),
            semanticCacheMaxEntries,
          )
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
          apiKeyId: verifyHeaders['X-Key-Id'],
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

    // Management/media lanes that do not carry a model in the body. They use
    // the same API-key, plan-expiry and provider-connection checks as the
    // main proxy, then forward the upstream response without buffering it.
    if (pathname === '/v1/audio/voices' && method === 'GET') {
      const reqProvider = String(url.searchParams.get('provider') || '').trim().toLowerCase()
      const reqModel = String(url.searchParams.get('model') || '').trim().toLowerCase()
      if (
        reqProvider === 'pokka' ||
        reqProvider === 'spoken-tts-25' ||
        reqProvider === 'spoken-tts' ||
        reqModel === 'spoken-tts-25' ||
        reqModel === 'spoken-tts' ||
        reqModel.startsWith('spoken-tts-25/')
      ) {
        const cfg = loadPokkaConfig()
        const projId = String(req.headers.get('x-project-id') || url.searchParams.get('project_id') || '').trim() || null
        const allowClones = cfg.apiCapabilities?.allowClones !== false
        const diskClones = allowClones ? listClonesFromDisk(projId).filter((c) => c.showInDropdown) : []
        const allowedLangs = Array.isArray(cfg.allowedLanguages) && cfg.allowedLanguages.length > 0 ? new Set(cfg.allowedLanguages) : null
        const allowedVoices = Array.isArray(cfg.allowedVoices) && cfg.allowedVoices.length > 0 ? new Set(cfg.allowedVoices) : null
        let builtinVoices: Array<{ id: string; name: string; lang: string; model: string; type: string }> = []
        try {
          const { status: vSt, data: vData } = await proxyPokkaJson('/api/voices', { timeoutMs: 2500 })
          if (vSt === 200 && vData && typeof vData === 'object') {
            const rawList = Array.isArray((vData as Record<string, unknown>).voices)
              ? ((vData as Record<string, unknown>).voices as Array<Record<string, unknown>>)
              : []
            builtinVoices = rawList
              .map((v) => ({
                id: String(v.id || v.voice || ''),
                name: String(v.label || v.name || v.id || ''),
                lang: String(v.lang || ''),
                model: 'spoken-tts-25',
                type: 'builtin',
              }))
              .filter((v) => v.id)
          }
        } catch {
          // Worker unloaded: fall back to static language lanes
        }
        if (builtinVoices.length === 0) {
          builtinVoices = ['ur', 'en', 'hi', 'ar', 'zh', 'es', 'fr', 'de', 'ja', 'ko', 'ru', 'tr', 'fa'].map((code) => ({
            id: code,
            name: `spoken-tts-25 (${code})`,
            lang: code,
            model: 'spoken-tts-25',
            type: 'builtin',
          }))
        }
        builtinVoices = builtinVoices.filter(
          (v) => (!allowedLangs || allowedLangs.has(v.lang)) && (!allowedVoices || allowedVoices.has(v.id)),
        )
        const cloneVoices = diskClones
          .filter((c) => !allowedVoices || allowedVoices.has(c.id))
          .map((c) => ({
            id: c.id,
            name: c.name,
            lang: c.lang,
            scope: c.scope,
            model: 'spoken-tts-25',
            type: 'clone',
          }))
        return json({
          model: 'spoken-tts-25',
          voices: [...builtinVoices, ...cloneVoices],
        })
      }
      return proxyUpstreamPassthrough(req, '/audio/voices', method)
    }
    if (pathname === '/v1/audio/sound-generation' && method === 'POST') {
      return proxyUpstreamPassthrough(req, '/audio/sound-generation', method)
    }
    if (/^\/v1\/videos\/[^/]+$/.test(pathname) && method === 'GET' && !/^\/v1\/videos\/(generations|edits|extensions)$/.test(pathname)) {
      return proxyUpstreamPassthrough(req, pathname.slice('/v1'.length), method)
    }
    if (/^\/v1\/(files|batches)(?:\/|$)/.test(pathname) && ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      return proxyUpstreamPassthrough(req, pathname.slice('/v1'.length), method)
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
          ...corsHeaders(corsOriginStore.getStore() ?? null),
        },
      })
    }

    if (pathname === '/api/translator/console-logs' && method === 'DELETE') {
      consoleLogBuffer.length = 0
      traceLogsBuffer.length = 0
      try {
        db.exec('DELETE FROM dev_debug_trace_logs;')
      } catch {
        // non-fatal
      }
      broadcastConsoleEvent({ type: 'clear' })
      return json({ success: true })
    }

    // Database Management: Overview, Export/Backup, Import, Seed Demo Data, Format
    if (pathname === '/api/database/overview' && method === 'GET') {
      const counts: Record<string, number> = {
        projects: (db.query("SELECT COUNT(*) as cnt FROM users WHERE userEmail IS NULL OR userEmail NOT LIKE '%@%'").get() as { cnt: number }).cnt,
        users: (db.query("SELECT COUNT(*) as cnt FROM users WHERE userEmail LIKE '%@%'").get() as { cnt: number }).cnt,
        apiKeys: (db.query('SELECT COUNT(*) as cnt FROM api_keys').get() as { cnt: number }).cnt,
        settings: (db.query('SELECT COUNT(*) as cnt FROM settings').get() as { cnt: number }).cnt,
        usageLogs: (db.query('SELECT COUNT(*) as cnt FROM usage_logs').get() as { cnt: number }).cnt,
        cacheEntries: (db.query('SELECT COUNT(*) as cnt FROM cache_entries').get() as { cnt: number }).cnt,
      }
      const resCounts = db
        .query('SELECT collection, COUNT(*) as cnt FROM providers GROUP BY collection')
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
      let pipeModelsCount = 0
      try {
        pipeModelsCount = (db.query('SELECT COUNT(*) as cnt FROM pipe_models').get() as { cnt: number }).cnt
      } catch {
        pipeModelsCount = 0
      }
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
          pipeModels: (counts['custom-models'] || 0) + pipeModelsCount,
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
      const traceLogs = db.query('SELECT * FROM dev_debug_trace_logs ORDER BY time DESC LIMIT 200').all()
      const cacheEntries = db.query('SELECT * FROM cache_entries').all()
      const settings = getAllSettings()
      // Sessions are short-lived credentials, not data worth restoring. A
      // backup that carried them would hand out live dashboard access.
      delete settings.authSession
      delete settings.authSessions
      delete settings.authSessionToken
      const resourceRows = db.query('SELECT collection, id, data, sortOrder, updatedAt FROM providers').all() as Array<{
        collection: string
        id: string
        data: string
        sortOrder: number
        updatedAt: string
      }>
      const resources: Record<string, unknown[]> = {}
      for (const r of resourceRows) {
        if (!resources[r.collection]) resources[r.collection] = []
        resources[r.collection].push(parseResourceData(r.data))
      }
      return json({
        version: 2,
        exportedAt: new Date().toISOString(),
        journalMode,
        users,
        api_keys: apiKeys,
        usage_logs: usageLogs,
        dev_debug_trace_logs: traceLogs,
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
          db.exec('DELETE FROM api_keys; DELETE FROM users; DELETE FROM settings; DELETE FROM providers; DELETE FROM usage_logs; DELETE FROM dev_debug_trace_logs; DELETE FROM cache_entries;')
        }
        if (Array.isArray(body.users)) {
          const insUser = db.prepare(`
            INSERT OR REPLACE INTO users (
              id, projectId, userEmail, userName,
              isBanned, projectApiLink, projectName, planSetup,
              createdAt, updatedAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          for (const raw of body.users) {
            if (!raw || typeof raw !== 'object') continue
            const u = raw as Record<string, unknown>
            const uEmail = String(u.userEmail ?? u.email ?? '')
            const uLink = String(u.projectApiLink ?? u.apiLink ?? '')
            const uName = String(u.userName ?? u.name ?? '')
            const planSetupVal =
              u.planSetup !== undefined && u.planSetup !== null
                ? typeof u.planSetup === 'string'
                  ? u.planSetup
                  : JSON.stringify(u.planSetup)
                : null
            insUser.run(
              String(u.id || newUserId(isProjectIdentity(uEmail, uLink) ? 'project' : 'usr')),
              u.projectId ? String(u.projectId) : null,
              uEmail,
              uName,
              u.isBanned ? 1 : 0,
              uLink,
              u.projectName ? String(u.projectName) : null,
              planSetupVal,
              String(u.createdAt || now),
              String(u.updatedAt || now),
            )
          }
        }
        if (Array.isArray(body.api_keys)) {
          const insKey = db.prepare(`
            INSERT OR REPLACE INTO api_keys (
              id, key, keyDisplay, keyName, userId, projectId, isActive, expiresAt, createdAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          for (const raw of body.api_keys) {
            if (!raw || typeof raw !== 'object') continue
            const k = raw as Record<string, unknown>
            const rawKey = String(k.key || k.id || generateCrKey())
            insKey.run(
              String(k.id || rawKey),
              rawKey,
              String(k.keyDisplay || maskKey(rawKey)),
              String(k.keyName || k.name || 'Code Work'),
              k.userId ? String(k.userId) : null,
              k.projectId ? String(k.projectId) : null,
              k.isActive === 0 || k.isActive === false ? 0 : 1,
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
          const insRes = db.prepare('INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)')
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
        if (Array.isArray(body.dev_debug_trace_logs)) {
          const insTrace = db.prepare(`
            INSERT OR REPLACE INTO dev_debug_trace_logs (
              id, time, method, path, status, ok, latencyMs, userId, userName, plan, apiKeyId, provider, model,
              requestHeaders, requestBody, responseHeaders, responseBody
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          for (const raw of body.dev_debug_trace_logs) {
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
              t.apiKeyId ? String(t.apiKeyId) : null,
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

      // Backups may carry legacy plaintext keys and raw-key ids; normalize
      // them immediately so the restored database is encrypted and hashed.
      migrateApiKeyStorage()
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
          db.exec('DELETE FROM api_keys; DELETE FROM users; DELETE FROM settings; DELETE FROM providers; DELETE FROM usage_logs; DELETE FROM dev_debug_trace_logs; DELETE FROM cache_entries;')
          try {
            db.exec('DELETE FROM pipe_models;')
          } catch {
            // non-fatal
          }
          consoleLogBuffer.length = 0
          traceLogsBuffer.length = 0
          return
        }
        const colMap: Record<string, string[]> = {
          providers: ['connections', 'provider-nodes'],
          combos: ['combos'],
          pipeModels: ['custom-models'],
          guardrails: ['guardrail-policies'],
          jailbreak: ['jailbreak-presets'],
          plans: ['plans'],
        }
        for (const cat of categories) {
          const cols = colMap[cat]
          if (cols) {
            for (const c of cols) {
              db.prepare('DELETE FROM providers WHERE collection = ?').run(c)
            }
          }
          if (cat === 'pipeModels') {
            try {
              db.exec('DELETE FROM pipe_models;')
            } catch {
              // non-fatal
            }
          }
          if (cat === 'projects') {
            db.prepare('DELETE FROM providers WHERE collection = ?').run('websites')
            db.exec("DELETE FROM users WHERE userEmail IS NULL OR userEmail NOT LIKE '%@%';")
          }
          if (cat === 'users') {
            db.exec("DELETE FROM users WHERE userEmail LIKE '%@%';")
          }
          if (cat === 'apiKeys') {
            db.exec('DELETE FROM api_keys;')
          }
          if (cat === 'usageLogs') {
            db.exec('DELETE FROM usage_logs; DELETE FROM dev_debug_trace_logs;')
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
        const listing = listUsersWithStats()
        const id = url.searchParams.get('id')
        if (id) {
          const user = listing.users.find((u) => String(u.id) === id)
          if (!user) return json({ error: 'user not found' }, 404)
          return json({ ok: true, user })
        }
        const isPanelReq = url.pathname.startsWith('/panel/')
        if (isPanelReq) {
          const authHeader = req.headers.get('authorization') || ''
          const token =
            authHeader.replace(/^Bearer\s+/i, '').trim() ||
            (req.headers.get('x-project-key') || '').trim()
          let scopedProjectId: string | null = null
          if (token.startsWith('proj-auth-')) {
            const byKey = db
              .query('SELECT id FROM projects WHERE "project-auth-key" = ? LIMIT 1')
              .get(token) as { id?: string } | null
            if (byKey?.id) scopedProjectId = String(byKey.id)
          }
          const validProjectIds = new Set(
            (db.query('SELECT id FROM projects').all() as Array<{ id: string }>).map((p) => p.id),
          )
          const realUsers = listing.users.filter((u) => {
            const uid = String(u.id || '')
            if (uid.startsWith('project-')) return false
            const pid = u.projectId ? String(u.projectId) : ''
            if (scopedProjectId) return pid === scopedProjectId
            return !pid || validProjectIds.has(pid)
          })
          return json({ ...listing, users: realUsers })
        }
        return json(listing)
      }
      if (method === 'POST') {
        const body = await readBody(req)
        const now = new Date().toISOString()
        const uEmail = String(body.userEmail ?? body.email ?? '')
        const uName = String(body.userName ?? body.name ?? uEmail ?? 'User')
        const uLink = String(body.projectApiLink ?? body.apiLink ?? '')
        const id =
          typeof body.id === 'string' && body.id.trim()
            ? body.id.trim()
            : newUserId(isProjectIdentity(uEmail, uLink) ? 'project' : 'usr')
        const planSetupVal =
          body.planSetup !== undefined && body.planSetup !== null
            ? typeof body.planSetup === 'string'
              ? body.planSetup
              : JSON.stringify(body.planSetup)
            : null
        db.prepare(`
          INSERT INTO users (
            id, projectId, userEmail, userName,
            isBanned, projectApiLink, projectName, planSetup,
            createdAt, updatedAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          id,
          body.projectId ? String(body.projectId) : null,
          uEmail,
          uName || 'User',
          body.isBanned ? 1 : 0,
          uLink,
          body.projectName ? String(body.projectName) : null,
          planSetupVal,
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
        const nextEmail =
          body.userEmail !== undefined
            ? String(body.userEmail)
            : body.email !== undefined
              ? String(body.email)
              : String(existing.userEmail ?? existing.email ?? '')
        const nextName =
          body.userName !== undefined
            ? String(body.userName)
            : body.name !== undefined
              ? String(body.name)
              : String(existing.userName ?? existing.name ?? '')
        const nextLink =
          body.projectApiLink !== undefined
            ? String(body.projectApiLink)
            : body.apiLink !== undefined
              ? String(body.apiLink)
              : String(existing.projectApiLink ?? existing.apiLink ?? '')
        const nextProjectName =
          body.projectName !== undefined
            ? body.projectName
              ? String(body.projectName)
              : null
            : (existing.projectName ?? null)
        const nextPlanSetup =
          body.planSetup !== undefined
            ? body.planSetup === null
              ? null
              : typeof body.planSetup === 'string'
                ? body.planSetup
                : JSON.stringify(body.planSetup)
            : (existing.planSetup ?? null)
        db.prepare(`
          UPDATE users SET
            userEmail = ?, userName = ?,
            isBanned = ?, projectApiLink = ?, projectName = ?, planSetup = ?,
            updatedAt = ?
          WHERE id = ?
        `).run(
          nextEmail,
          nextName,
          body.isBanned !== undefined ? (body.isBanned ? 1 : 0) : Number(existing.isBanned),
          nextLink,
          nextProjectName,
          nextPlanSetup,
          now,
          id,
        )
        const { users } = listUsersWithStats()
        return json({ success: true, user: users.find((u) => u.id === id) })
      }
      if (method === 'DELETE') {
        const body = await readBody(req)
        const id = (url.searchParams.get('uid') || url.searchParams.get('id') || String(body.uid || body.id || '')).trim()
        if (!id || id === '{uid}' || id === '{user_id}' || id === '{user-id}') {
          return json({ error: 'valid user id is required', required: 'uid' }, 400)
        }
        const existing = db.prepare('SELECT id FROM users WHERE id = ?').get(id)
        if (!existing) {
          return json({ error: 'User not found', userId: id }, 404)
        }
        db.prepare('DELETE FROM api_keys WHERE userId = ?').run(id)
        db.prepare('DELETE FROM users WHERE id = ?').run(id)
        return json({ success: true, deletedUserId: id })
      }
    }

    // User custom providers (/api/users/:id/custom-providers) backed by only_users_custom_providers
    if (pathname.startsWith('/api/users/') && pathname.includes('/custom-providers')) {
      const rest = pathname.slice('/api/users/'.length)
      const parts = rest.split('/')
      const userId = decodeURIComponent(parts[0] || '')
      const connId = parts[2] ? decodeURIComponent(parts[2]) : ''

      if (parts[1] === 'custom-providers') {
        const formatRow = (r: Record<string, unknown>) => ({
          id: String(r.id || ''),
          userId: String(r.userId || ''),
          providerType: String(r.providerType || 'openai'),
          name: String(r.name || ''),
          baseUrl: r.baseUrl ? String(r.baseUrl) : '',
          endpointUrl: String(r.endpointUrl || '/chat/completions'),
          apiKey: String(r.apiKey || ''),
          hasApiKey: Boolean(r.hasApiKey),
          customHeaders: r.customHeaders ? safeJsonParse(String(r.customHeaders), {}) : {},
          modelNames: String(r.modelNames || ''),
          isActive: Number(r.isActive) !== 0 ? 1 : 0,
          createdAt: String(r.createdAt || ''),
          updatedAt: String(r.updatedAt || ''),
        })

        if (!connId && method === 'GET') {
          const rows = db
            .query('SELECT * FROM only_users_custom_providers WHERE userId = ? ORDER BY updatedAt DESC')
            .all(userId) as Array<Record<string, unknown>>
          const keys = rows.map(formatRow)
          return json({ keys, count: keys.length })
        }
        if (!connId && method === 'POST') {
          const body = await readBody(req)
          const now = new Date().toISOString()
          const id = `ucp-${Date.now()}`
          const rawKey = String(body.apiKey || '').trim()
          const suffix = rawKey.length > 4 ? rawKey.slice(-4) : rawKey
          const apiKeyMasked = rawKey ? `••••${suffix}` : ''
          const hasApiKey = rawKey ? 1 : 0
          const customHeadersJson =
            body.customHeaders !== undefined && body.customHeaders !== null
              ? typeof body.customHeaders === 'string'
                ? body.customHeaders
                : JSON.stringify(body.customHeaders)
              : null
          const isActive = body.isActive !== undefined ? (body.isActive ? 1 : 0) : 1
          const modelNamesVal =
            body.modelNames !== undefined && body.modelNames !== null
              ? Array.isArray(body.modelNames)
                ? body.modelNames.map((s: unknown) => String(s || '').trim()).filter(Boolean).join(', ')
                : String(body.modelNames).trim()
              : ''
          db.prepare(`
            INSERT OR REPLACE INTO only_users_custom_providers (
              id, userId, providerId, providerType, name, baseUrl, endpointUrl,
              apiKey, apiKeyMasked, hasApiKey, customHeaders, modelNames, isActive, createdAt, updatedAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            id,
            userId,
            String(body.providerId || ''),
            String(body.providerType || 'openai'),
            String(body.name || body.providerId || 'Custom Provider'),
            body.baseUrl !== undefined && body.baseUrl !== null ? String(body.baseUrl) : null,
            String(body.endpointUrl || '/chat/completions'),
            rawKey || null,
            apiKeyMasked,
            hasApiKey,
            customHeadersJson,
            modelNamesVal || null,
            isActive,
            now,
            now,
          )
          const saved = db.query('SELECT * FROM only_users_custom_providers WHERE id = ? LIMIT 1').get(id) as Record<string, unknown>
          return json({ ok: true, key: formatRow(saved) })
        }
        if (method === 'PUT' || method === 'PATCH') {
          const body = await readBody(req)
          const targetId = connId || String(body.id || body.connId || '').trim()
          if (!targetId) {
            return json({ error: 'custom provider id is required', required: 'id' }, 400)
          }
          const existing = db
            .query('SELECT * FROM only_users_custom_providers WHERE userId = ? AND id = ? LIMIT 1')
            .get(userId, targetId) as Record<string, unknown> | null
          if (!existing) {
            return json({ error: 'custom provider not found', id: targetId }, 404)
          }
          const now = new Date().toISOString()
          const hasNewKey = body.apiKey !== undefined && String(body.apiKey || '').trim().length > 0
          const rawKey = hasNewKey ? String(body.apiKey).trim() : String(existing.apiKey || '')
          const suffix = rawKey.length > 4 ? rawKey.slice(-4) : rawKey
          const apiKeyMasked = hasNewKey ? `••••${suffix}` : String(existing.apiKeyMasked || '')
          const hasApiKey = hasNewKey ? 1 : Number(existing.hasApiKey || 0)
          const customHeadersJson =
            body.customHeaders !== undefined
              ? body.customHeaders === null
                ? null
                : typeof body.customHeaders === 'string'
                  ? body.customHeaders
                  : JSON.stringify(body.customHeaders)
              : existing.customHeaders !== undefined && existing.customHeaders !== null
                ? String(existing.customHeaders)
                : null
          const modelNamesVal =
            body.modelNames !== undefined
              ? body.modelNames === null
                ? null
                : Array.isArray(body.modelNames)
                  ? body.modelNames.map((s: unknown) => String(s || '').trim()).filter(Boolean).join(', ')
                  : String(body.modelNames).trim()
              : existing.modelNames !== undefined && existing.modelNames !== null
                ? String(existing.modelNames)
                : null
          db.prepare(`
            UPDATE only_users_custom_providers
            SET providerId = ?, providerType = ?, name = ?, baseUrl = ?, endpointUrl = ?,
                apiKey = ?, apiKeyMasked = ?, hasApiKey = ?, customHeaders = ?, modelNames = ?, isActive = ?, updatedAt = ?
            WHERE userId = ? AND id = ?
          `).run(
            body.providerId !== undefined ? String(body.providerId) : String(existing.providerId || ''),
            body.providerType !== undefined ? String(body.providerType) : String(existing.providerType || 'openai'),
            body.name !== undefined ? String(body.name) : String(existing.name || 'Custom Provider'),
            body.baseUrl !== undefined ? (body.baseUrl ? String(body.baseUrl) : null) : (existing.baseUrl ? String(existing.baseUrl) : null),
            body.endpointUrl !== undefined ? String(body.endpointUrl) : String(existing.endpointUrl || '/chat/completions'),
            rawKey || null,
            apiKeyMasked,
            hasApiKey,
            customHeadersJson,
            modelNamesVal || null,
            body.isActive !== undefined ? (body.isActive ? 1 : 0) : Number(existing.isActive ?? 1),
            now,
            userId,
            targetId,
          )
          const updated = db.query('SELECT * FROM only_users_custom_providers WHERE id = ? LIMIT 1').get(targetId) as Record<string, unknown>
          return json({ ok: true, key: formatRow(updated) })
        }
        if (connId && method === 'DELETE') {
          const existing = db
            .query('SELECT id FROM only_users_custom_providers WHERE userId = ? AND id = ? LIMIT 1')
            .get(userId, connId) as { id: string } | null
          if (!existing) {
            return json({ error: 'custom provider not found', id: connId }, 404)
          }
          db.prepare('DELETE FROM only_users_custom_providers WHERE userId = ? AND id = ?').run(userId, connId)
          return json({ ok: true, deletedId: connId })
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
          const rows = db.query('SELECT data FROM providers WHERE collection = ? ORDER BY updatedAt DESC').all(collection) as Array<{ data: string }>
          return json({ grants: rows.map((r) => parseResourceData(r.data)) })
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
          db.prepare('INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)').run(
            collection,
            id,
            JSON.stringify(item),
            0,
            nowIso,
          )
          return json({ ok: true, grant: item })
        }
        if (grantId && method === 'DELETE') {
          db.prepare('DELETE FROM providers WHERE collection = ? AND id = ?').run(collection, grantId)
          return json({ ok: true, id: grantId })
        }
      }
    }

    // External Website Integration APIs (100% SQLite). Every call is bound to
    // one website so a secret holder cannot read or mutate another tenant.
    let externalScope: WebsiteScope | null = null
    if (pathname.startsWith('/api/external/')) {
      let websiteId = String(
        req.headers.get('x-website-id') || url.searchParams.get('websiteId') || '',
      ).trim()
      if (!websiteId && !['GET', 'HEAD', 'DELETE'].includes(method)) {
        // Peek at a clone so the route handler can still read the real body.
        try {
          const preview = await readBody(req.clone())
          websiteId = String(preview.websiteId || '').trim()
        } catch {
          // unreadable body: the handler will report the real error
        }
      }
      if (!websiteId) {
        return json(
          { error: 'websiteId is required (X-Website-Id header, query or body)', code: 'website_id_required' },
          400,
        )
      }
      externalScope = resolveWebsiteScope(websiteId)
      if (!externalScope) {
        return json({ error: 'Invalid websiteId', code: 'invalid_website_id' }, 400)
      }
      const { secret: expectedSecret } = resolveExternalApiSecret(externalScope.websiteId)
      // These endpoints can create users and API keys, so an unset secret must
      // fail closed instead of exposing the whole integration API.
      if (!expectedSecret) {
        return json(
          {
            error: `External API secret is not configured for website "${externalScope.websiteId}"`,
            code: 'external_api_secret_required',
          },
          503,
        )
      }
      const authHeader = req.headers.get('authorization') || ''
      const providedSecret =
        (req.headers.get('x-api-secret') || '').trim() ||
        (req.headers.get('x-external-secret') || '').trim() ||
        (authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '')
      if (!secretsMatch(providedSecret, expectedSecret)) {
        return json({ error: 'Unauthorized external API secret' }, 401)
      }
    }

    if (pathname === '/api/external/plans' && method === 'GET') {
      const plansRows = db.query('SELECT * FROM plans').all() as Array<Record<string, unknown>>
  const plans =
    plansRows.length > 0
      ? plansRows.map((p) => ({
          ...p,
          assignedModels: safeJsonParse<unknown[]>(p.assignedModels, []),
          allowedModels: safeJsonParse<unknown>(p.allowedModels, p.allowedModels),
        }))
      : await ensureSeeded('plans')
      const scope = externalScope
      const filtered = plans.filter(
        (p) => !p.websiteId || (scope ? scope.keys.has(normalizeWebsiteKey(p.websiteId)) : false),
      )
      return json({ ok: true, websiteId: scope?.websiteId || null, plans: filtered })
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
      const scope = externalScope
      if (!scope) return json({ error: 'Unauthorized external API secret' }, 401)
      const websiteId = typeof body.websiteId === 'string' ? body.websiteId.trim() : ''
      if (websiteId && !scope.keys.has(normalizeWebsiteKey(websiteId))) {
        return json({ error: 'websiteId does not match the authenticated website' }, 403)
      }
      const plansRows = db.query('SELECT * FROM plans').all() as Array<Record<string, unknown>>
  const plans =
    plansRows.length > 0
      ? plansRows.map((p) => ({
          ...p,
          assignedModels: safeJsonParse<unknown[]>(p.assignedModels, []),
          allowedModels: safeJsonParse<unknown>(p.allowedModels, p.allowedModels),
        }))
      : await ensureSeeded('plans')
      const candidates = plans.filter(
        (p) => !p.websiteId || scope.keys.has(normalizeWebsiteKey(p.websiteId)),
      )

      let matchedPlan: Record<string, unknown> | null = null
      let matchedCouponIdx = -1
      let limitReached = false
      let expiredCoupon = false

      for (const p of candidates) {
        if (!p.couponEnabled) continue
        const coupons = Array.isArray(p.coupons) ? (p.coupons as Array<Record<string, unknown>>) : []
        const idx = coupons.findIndex(
          (c) => String(c?.code || '').trim().toUpperCase() === normalizedCode && c?.enabled !== false,
        )
        if (idx === -1) continue
        const coupon = coupons[idx]
        if (coupon.expiresAt) {
          const expRaw = String(coupon.expiresAt).trim()
          const expDate = /^\d{4}-\d{2}-\d{2}$/.test(expRaw) ? new Date(`${expRaw}T23:59:59.999Z`) : new Date(expRaw)
          if (!Number.isNaN(expDate.getTime()) && Date.now() > expDate.getTime()) {
            expiredCoupon = true
            continue
          }
        }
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
        const msg = expiredCoupon
          ? 'Coupon code has expired'
          : limitReached
            ? 'Coupon usage limit reached'
            : 'Invalid or inactive coupon code'
        return json({ error: msg }, expiredCoupon || limitReached ? 400 : 404)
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
      db.prepare('INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)').run(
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
          : (db.query('SELECT * FROM users WHERE userEmail = ?').get(rawEmail) as Record<string, unknown> | null)
        if (existing && !userInWebsiteScope(existing, scope)) {
          return json({ error: 'User not found' }, 404)
        }
        const resolvedUserId = existing ? String(existing.id) : rawUserId || `usr-${Date.now()}`
        const expiresAt =
          matchedPlan.period === 'daily'
            ? new Date(now.getTime() + 86_400_000).toISOString()
            : matchedPlan.period === 'weekly'
              ? new Date(now.getTime() + 7 * 86_400_000).toISOString()
              : matchedPlan.period === 'monthly'
                ? new Date(now.getTime() + 30 * 86_400_000).toISOString()
                : null

        const planSetupObj = {
          planId: String(matchedPlan.id || ''),
          planName: String(matchedPlan.name || matchedPlan.id || ''),
          period: String(matchedPlan.period || 'monthly'),
          tokensUsed: 0,
          limitTokens: Math.max(0, Number(matchedPlan.limitTokens || 0)),
          rpmLimit: Math.max(0, Number(matchedPlan.rpmLimit || 0)),
          allowedModels: Array.isArray(matchedPlan.allowedModels) ? matchedPlan.allowedModels : [],
          assignedModels: Array.isArray(matchedPlan.assignedModels) ? matchedPlan.assignedModels : [],
          activatedAt: nowIso,
          expiresAt,
        }
        const planSetupJson = JSON.stringify(planSetupObj)

        if (!existing) {
          db.prepare(`
            INSERT INTO users (id, userEmail, userName, isBanned, projectApiLink, planSetup, createdAt, updatedAt)
            VALUES (?, ?, ?, 0, ?, ?, ?, ?)
          `).run(
            resolvedUserId,
            rawEmail || `${resolvedUserId}@external.local`,
            String(body.userName ?? body.name ?? rawEmail ?? 'User').trim(),
            projectApiLinkFor(scope.websiteId),
            planSetupJson,
            nowIso,
            nowIso,
          )
        } else {
          db.prepare(
            'UPDATE users SET planSetup = ?, updatedAt = ? WHERE id = ?',
          ).run(
            planSetupJson,
            nowIso,
            resolvedUserId,
          )
        }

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
        apiKeys: publicApiKeyRows(apiKeys),
      })
    }

    if (pathname === '/api/external/users/sync' && method === 'POST') {
      const scope = externalScope
      if (!scope) return json({ error: 'Unauthorized external API secret' }, 401)
      const body = await readBody(req)
      const now = new Date().toISOString()
      const email = String(body.userEmail ?? body.email ?? '').trim()
      const name = String(body.userName ?? body.name ?? email ?? 'User').trim()
      const explicitId = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : ''
      let existing = explicitId
        ? (db.query('SELECT * FROM users WHERE id = ?').get(explicitId) as Record<string, unknown> | null)
        : email
          ? (db.query('SELECT * FROM users WHERE userEmail = ?').get(email) as Record<string, unknown> | null)
          : null
      if (existing && !userInWebsiteScope(existing, scope)) {
        return json({ error: 'User not found' }, 404)
      }
      const userId = existing ? String(existing.id) : explicitId || `usr-${Date.now()}`
      if (!existing) {
        db.prepare(`
          INSERT INTO users (id, userEmail, userName, isBanned, projectApiLink, createdAt, updatedAt)
          VALUES (?, ?, ?, 0, ?, ?, ?)
        `).run(
          userId,
          email || `${userId}@external.local`,
          name,
          projectApiLinkFor(scope.websiteId),
          now,
          now,
        )
        existing = db.query('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>
      } else {
        db.prepare('UPDATE users SET userName = ?, updatedAt = ? WHERE id = ?').run(
          name || String(existing.userName ?? existing.name ?? ''),
          now,
          userId,
        )
        existing = db.query('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>
      }
      const apiKeys = db.query('SELECT * FROM api_keys WHERE userId = ? ORDER BY createdAt DESC').all(userId)
      return json({ ok: true, websiteId: scope.websiteId, user: existing, apiKeys: publicApiKeyRows(apiKeys) })
    }

    if (pathname.startsWith('/api/external/users/') && pathname.endsWith('/assign-plan') && method === 'POST') {
      const userId = decodeURIComponent(pathname.slice('/api/external/users/'.length, -'/assign-plan'.length))
      const scope = externalScope
      if (!scope) return json({ error: 'Unauthorized external API secret' }, 401)
      const targetUser = db.query('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown> | null
      if (!targetUser || !userInWebsiteScope(targetUser, scope)) return json({ error: 'User not found' }, 404)
      const body = await readBody(req)
      const planId = String(body.planId || '').trim()
      const plansRows = db.query('SELECT * FROM plans').all() as Array<Record<string, unknown>>
  const plans =
    plansRows.length > 0
      ? plansRows.map((p) => ({
          ...p,
          assignedModels: safeJsonParse<unknown[]>(p.assignedModels, []),
          allowedModels: safeJsonParse<unknown>(p.allowedModels, p.allowedModels),
        }))
      : await ensureSeeded('plans')
      const plan = plans.find((p) => String(p.id || '') === planId || String(p.name || '').toLowerCase() === planId.toLowerCase())
      if (!plan) return json({ error: 'Plan not found' }, 404)
      if (plan.websiteId && !scope.keys.has(normalizeWebsiteKey(plan.websiteId))) {
        return json({ error: 'Plan not found' }, 404)
      }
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
      const planSetupObj = {
        planId: String(plan.id || ''),
        planName: String(plan.name || plan.id || ''),
        period: String(plan.period || 'monthly'),
        tokensUsed: 0,
        limitTokens: Math.max(0, Number(plan.limitTokens || 0)),
        rpmLimit: Math.max(0, Number(plan.rpmLimit || 0)),
        allowedModels: Array.isArray(plan.allowedModels) ? plan.allowedModels : [],
        assignedModels: Array.isArray(plan.assignedModels) ? plan.assignedModels : [],
        activatedAt: nowIso,
        expiresAt,
      }
      db.prepare('UPDATE users SET planSetup = ?, updatedAt = ? WHERE id = ?').run(
        JSON.stringify(planSetupObj),
        nowIso,
        userId,
      )
      const user = db.query('SELECT * FROM users WHERE id = ?').get(userId)
      const apiKeys = db.query('SELECT * FROM api_keys WHERE userId = ? ORDER BY createdAt DESC').all(userId)
      return json({ ok: true, user, plan, apiKeys: publicApiKeyRows(apiKeys) })
    }

    if (pathname.startsWith('/api/external/users/') && pathname.endsWith('/grant') && method === 'POST') {
      const userId = decodeURIComponent(pathname.slice('/api/external/users/'.length, -'/grant'.length))
      const scope = externalScope
      if (!scope) return json({ error: 'Unauthorized external API secret' }, 401)
      const targetUser = db.query('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown> | null
      if (!targetUser || !userInWebsiteScope(targetUser, scope)) return json({ error: 'User not found' }, 404)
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
      db.prepare('INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)').run(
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
      const scope = externalScope
      if (!scope) return json({ error: 'Unauthorized external API secret' }, 401)
      const user = db.query('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown> | null
      if (!user || !userInWebsiteScope(user, scope)) return json({ error: 'User not found' }, 404)
      const apiKeys = db.query('SELECT * FROM api_keys WHERE userId = ? ORDER BY createdAt DESC').all(userId) as Array<Record<string, unknown>>
      const plansRows = db.query('SELECT * FROM plans').all() as Array<Record<string, unknown>>
  const plans =
    plansRows.length > 0
      ? plansRows.map((p) => ({
          ...p,
          assignedModels: safeJsonParse<unknown[]>(p.assignedModels, []),
          allowedModels: safeJsonParse<unknown>(p.allowedModels, p.allowedModels),
        }))
      : await ensureSeeded('plans')
      const userPlanSetup = safeJsonParse<Record<string, unknown> | null>(user.planSetup, null)
      const userPlanName = String(userPlanSetup?.planName || userPlanSetup?.planId || '').trim().toLowerCase()
      const assignedPlan =
        plans.find((p) => apiKeys.some((k) => String(k.planId || '') === String(p.id || ''))) ||
        (userPlanName ? plans.find((p) => String(p.name || '').toLowerCase() === userPlanName || String(p.id || '').toLowerCase() === userPlanName) : null) ||
        null
      const grantRows = db.query('SELECT data FROM providers WHERE collection = ? ORDER BY updatedAt DESC').all(`user-grants:${userId}`) as Array<{ data: string }>
      const grants = grantRows.map((r) => parseResourceData(r.data))
      const allLimits = await ensureSeeded('limits')
      const limits = allLimits.filter((l) => String(l.userId || '') === userId)
      return json({ ok: true, websiteId: scope.websiteId, user, plan: assignedPlan, grants, limits, apiKeys: publicApiKeyRows(apiKeys) })
    }

    if (pathname.startsWith('/api/external/users/') && pathname.endsWith('/keys') && method === 'POST') {
      const userId = decodeURIComponent(pathname.slice('/api/external/users/'.length, -'/keys'.length))
      const scope = externalScope
      if (!scope) return json({ error: 'Unauthorized external API secret' }, 401)
      const user = db.query('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown> | null
      if (!user || !userInWebsiteScope(user, scope)) return json({ error: 'User not found' }, 404)
      const body = await readBody(req)
      const now = new Date().toISOString()
      const rawKey = typeof body.key === 'string' && body.key.trim() ? body.key.trim() : generateCrKey()
      const id = newApiKeyId()
      const keyDisplay = maskKey(rawKey)
      const keyName = String(body.keyName ?? body.name ?? 'Website Key').trim()
      const planId = typeof body.planId === 'string' ? body.planId.trim() : null
      let rateLimitRpm = Number(body.rateLimitRpm || user.rpmLimit || 60)
      let tokenQuota = Number(body.tokenQuota || user.tokenBudget || 0)
      if (planId) {
        const plansRows = db.query('SELECT * FROM plans').all() as Array<Record<string, unknown>>
  const plans =
    plansRows.length > 0
      ? plansRows.map((p) => ({
          ...p,
          assignedModels: safeJsonParse<unknown[]>(p.assignedModels, []),
          allowedModels: safeJsonParse<unknown>(p.allowedModels, p.allowedModels),
        }))
      : await ensureSeeded('plans')
        const plan = plans.find((p) => String(p.id || '') === planId)
        if (plan) {
          if (plan.websiteId && !scope.keys.has(normalizeWebsiteKey(plan.websiteId))) {
            return json({ error: 'Plan not found' }, 404)
          }
          rateLimitRpm = Number(plan.rpmLimit || rateLimitRpm)
        }
      }
      db.prepare(`
        INSERT INTO api_keys (
          id, key, keyHash, keyDisplay, keyName, userId, projectId, isActive, expiresAt, createdAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
      `).run(
        id,
        encryptApiKey(rawKey),
        hashApiKey(rawKey),
        keyDisplay,
        keyName,
        userId,
        body.projectId ? String(body.projectId) : null,
        body.expiresAt ? String(body.expiresAt) : null,
        now,
      )
      return json({ ok: true, id, key: rawKey, keyDisplay, userId, planId, rateLimitRpm, tokenQuota })
    }

    // Revoke a key created through the external integration. The caller proves
    // ownership by sending the raw key; only its hash is stored here.
    if (
      pathname.startsWith('/api/external/users/') &&
      pathname.endsWith('/keys/revoke') &&
      method === 'POST'
    ) {
      const userId = decodeURIComponent(
        pathname.slice('/api/external/users/'.length, -'/keys/revoke'.length),
      )
      const scope = externalScope
      if (!scope) return json({ error: 'Unauthorized external API secret' }, 401)
      const user = db.query('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown> | null
      if (!user || !userInWebsiteScope(user, scope)) return json({ error: 'User not found' }, 404)
      const body = await readBody(req)
      const rawKey = String(body.key || body.apiKey || '').trim()
      if (!rawKey) return json({ error: 'key is required' }, 400)
      const keyRow = db
        .query('SELECT id FROM api_keys WHERE userId = ? AND keyHash = ?')
        .get(userId, hashApiKey(rawKey)) as { id: string } | null
      if (!keyRow) return json({ error: 'API key not found' }, 404)
      db.prepare('UPDATE api_keys SET isActive = 0 WHERE id = ?').run(keyRow.id)
      return json({ ok: true, id: keyRow.id, revoked: true })
    }

    // API Keys CRUD
    if (pathname === '/api/keys') {
      if (method === 'GET') {
        const filterUserId = (url.searchParams.get('userId') || '').trim()
        const rows = (filterUserId
          ? db.query('SELECT * FROM api_keys WHERE userId = ? ORDER BY createdAt DESC').all(filterUserId)
          : db.query('SELECT * FROM api_keys ORDER BY createdAt DESC').all()) as Array<Record<string, unknown>>
        // Secrets are opt-in on the global list, and included when filtered by userId.
        const includeSecrets = url.searchParams.get('includeSecrets') === '1' || Boolean(filterUserId)
        return json(rows.map((row) => hydrateApiKeyRow(row, includeSecrets)))
      }
      if (method === 'POST') {
        const body = await readBody(req)
        const now = new Date().toISOString()
        const rawKey = typeof body.key === 'string' && body.key.trim() ? body.key.trim() : generateCrKey()
        const id = newApiKeyId()
        const keyDisplay = maskKey(rawKey)
        const rawKeyName = body.keyName ?? body.name
        const keyName = typeof rawKeyName === 'string' && rawKeyName.trim() ? rawKeyName.trim() : 'Code Work'
        const rawUid = body.userId ?? body.uid ?? body.user_id ?? ''
        const userId = typeof rawUid === 'string' && rawUid.trim() ? rawUid.trim() : null
        const isPanelCreateKey = url.pathname === '/panel/create-api-key'
        const isBadKeyUid =
          !userId ||
          userId === 'USER_ID' ||
          userId === '{uid}' ||
          userId === '{user_id}' ||
          userId === '{user-id}'
        if (isPanelCreateKey && isBadKeyUid) {
          return json({ error: 'valid user id is required', required: 'userId' }, 400)
        }
        if (userId) {
          if (isBadKeyUid) {
            return json({ error: 'valid user id is required', required: 'userId' }, 400)
          }
          const existingUser = db.prepare('SELECT id FROM users WHERE id = ?').get(userId)
          if (!existingUser) {
            return json({ error: 'user not found', userId }, 404)
          }
        }
        const projectId = body.projectId ? String(body.projectId).trim() : null
        const rawExpires = body.expiresAt ?? body.expiryDate ?? null
        const expiresAt = typeof rawExpires === 'string' && rawExpires.trim() ? rawExpires.trim() : null
        const isActive = body.isActive === undefined ? 1 : body.isActive ? 1 : 0

        db.prepare(`
          INSERT INTO api_keys (
            id, key, keyHash, keyDisplay, keyName, userId, projectId, isActive, expiresAt, createdAt
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          id,
          encryptApiKey(rawKey),
          hashApiKey(rawKey),
          keyDisplay,
          keyName,
          userId,
          projectId,
          isActive,
          expiresAt,
          now,
        )

        return json({
          success: true,
          id,
          key: rawKey,
          keyDisplay,
          keyName,
          userId,
          projectId,
          isActive: Boolean(isActive),
          expiresAt,
          createdAt: now,
        })
      }
    }

    if (pathname.startsWith('/api/keys/')) {
      const rest = pathname.slice('/api/keys/'.length)
      const parts = rest.split('/')
      const apiKeyId = decodeURIComponent(parts[0] || '')
      const action = parts[1] || ''

      // Identifies the owner of a key the operator already holds, without
      // ever sending a stored secret back in a list response.
      if (apiKeyId === 'lookup' && method === 'POST') {
        const body = await readBody(req)
        const rawKey = typeof body.key === 'string' ? body.key.trim() : ''
        const row = rawKey ? findApiKeyRow(rawKey) : null
        if (!row) return json({ found: false }, 404)
        return json({
          found: true,
          id: String(row.id || ''),
          userId: row.userId ? String(row.userId) : null,
          name: row.name ? String(row.name) : null,
          keyDisplay: String(row.keyDisplay || maskKey(rawKey)),
        })
      }

      // Explicit, per-key reveal for the copy/eye actions and for the media
      // example cards that need the real secret to call the gateway.
      if (action === 'reveal' && method === 'GET') {
        const row = db.query('SELECT * FROM api_keys WHERE id = ?').get(apiKeyId) as
          | Record<string, unknown>
          | null
        if (!row) return json({ error: 'api key not found' }, 404)
        const key = decryptApiKey(row.key)
        return json({
          id: apiKeyId,
          key,
          keyDisplay: String(row.keyDisplay || (key ? maskKey(key) : '')),
        })
      }

      if (action === 'toggle' && method === 'PUT') {
        const row = db.query('SELECT isActive FROM api_keys WHERE id = ?').get(apiKeyId) as { isActive: number } | null
        if (!row) return json({ error: 'api key not found' }, 404)
        const nextActive = row.isActive === 1 ? 0 : 1
        db.prepare('UPDATE api_keys SET isActive = ? WHERE id = ?').run(nextActive, apiKeyId)
        return json({ success: true, isActive: nextActive === 1 })
      }

      if (action === 'active' && (method === 'PUT' || method === 'PATCH')) {
        const body = await readBody(req)
        const nextActive = body.isActive ? 1 : 0
        const res = db.prepare('UPDATE api_keys SET isActive = ? WHERE id = ?').run(nextActive, apiKeyId)
        if (res.changes === 0) return json({ error: 'api key not found' }, 404)
        return json({ success: true, isActive: nextActive === 1 })
      }

      if (action === 'rotate' && method === 'POST') {
        const newKey = generateCrKey()
        const res = db
          .prepare('UPDATE api_keys SET key = ?, keyHash = ?, keyDisplay = ? WHERE id = ?')
          .run(encryptApiKey(newKey), hashApiKey(newKey), maskKey(newKey), apiKeyId)
        if (res.changes === 0) return json({ error: 'api key not found' }, 404)
        return json({ status: 'ok', id: apiKeyId, key: newKey })
      }

      if (action === 'models') {
        if (method === 'GET') {
          const row = db.query('SELECT data FROM providers WHERE collection = ? AND id = ?').get('api-key-models', apiKeyId) as { data: string } | null
          const models = row ? (parseResourceData(row.data) as { models?: string[] }).models || [] : []
          return json({ id: apiKeyId, models })
        }
        if (method === 'PUT' || method === 'POST') {
          const body = await readBody(req)
          const models = Array.isArray(body.models) ? body.models : []
          const now = new Date().toISOString()
          db.prepare('INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, 0, ?)').run(
            'api-key-models',
            apiKeyId,
            JSON.stringify({ id: apiKeyId, models }),
            now,
          )
          return json({ id: apiKeyId, models })
        }
      }

      if (action === 'policy') {
        const keyRow = db.query('SELECT * FROM api_keys WHERE id = ?').get(apiKeyId) as
          | Record<string, unknown>
          | null
        if (!keyRow) return json({ error: 'api key not found' }, 404)
        const policyView = () => {
          const row = db.query('SELECT * FROM api_keys WHERE id = ?').get(apiKeyId) as Record<
            string,
            unknown
          >
          return {
            id: apiKeyId,
            rateLimitRpm: Number(row.rateLimitRpm || 0),
            rateLimitConcurrency: Number(row.rateLimitConcurrency || 0),
            tokenQuota: Number(row.tokenQuota || 0),
            contextLimit: Number(row.contextLimit || 0),
            queueTimeoutMs: Number(row.queueTimeoutMs || 0),
            expiresAt: row.expiresAt ?? null,
            planId: row.planId ?? null,
            allowedModels: row.allowedModels ?? null,
          }
        }
        if (method === 'GET') {
          return json(policyView())
        }
        if (method === 'PUT' || method === 'PATCH' || method === 'POST') {
          const body = await readBody(req)
          const num = (value: unknown, fallback: unknown): number => {
            if (value === undefined) return Math.max(0, Number(fallback || 0))
            const n = Number(value)
            return Number.isFinite(n) ? Math.max(0, n) : Math.max(0, Number(fallback || 0))
          }
          db.prepare(
            `UPDATE api_keys SET expiresAt = ? WHERE id = ?`,
          ).run(
            body.expiresAt !== undefined ? (body.expiresAt ? String(body.expiresAt) : null) : keyRow.expiresAt,
            apiKeyId,
          )
          return json({ success: true, ...policyView() })
        }
      }

      if (action === 'budget') {
        if (method === 'GET') {
          const keyRow = db.query('SELECT * FROM api_keys WHERE id = ?').get(apiKeyId) as Record<string, unknown> | null
          const row = db.query('SELECT data FROM providers WHERE collection = ? AND id = ?').get('api-key-budget', apiKeyId) as { data: string } | null
          const saved = row ? (parseResourceData(row.data) as Record<string, unknown>) : {}
          const limitTokens = Number(saved.limitTokens ?? keyRow?.tokenQuota ?? 0)
          const spentTokens = Number(keyRow?.usedTokens ?? saved.spentTokens ?? 0)
          const limitMicros = Number(saved.limitMicros ?? 0)
          const period = String(saved.period ?? 'monthly')
          const spentRow = db
            .query('SELECT COALESCE(SUM(costMicros), 0) AS spent FROM usage_logs WHERE apiKeyId = ? AND createdAt >= ?')
            .get(apiKeyId, budgetPeriodStartIso(period)) as { spent?: number } | null
          const spentMicros = Number(spentRow?.spent || 0)
          return json({
            id: apiKeyId,
            limitMicros,
            limitTokens,
            period,
            alertPercentage: Number(saved.alertPercentage ?? saved.alertPct ?? 80),
            isLimitExceeded: (saved.isLimitExceeded ?? saved.hardCutoff) !== false,
            armed: Boolean(saved.armed ?? (limitTokens > 0 || limitMicros > 0)),
            spentMicros,
            spentTokens,
            remainingMicros: Math.max(0, limitMicros - spentMicros),
            remainingTokens: Math.max(0, limitTokens - spentTokens),
            status: limitMicros > 0 && spentMicros >= limitMicros ? 'exhausted' : 'ok',
          })
        }
        if (method === 'PUT' || method === 'POST') {
          const body = await readBody(req)
          const now = new Date().toISOString()
          db.prepare('INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, 0, ?)').run(
            'api-key-budget',
            apiKeyId,
            JSON.stringify({ id: apiKeyId, ...body }),
            now,
          )
          return json({ success: true, id: apiKeyId, ...body })
        }
      }

      if (action === 'reset-quota' && method === 'POST') {
        const existing = db.query('SELECT id FROM api_keys WHERE id = ?').get(apiKeyId)
        if (!existing) return json({ error: 'api key not found' }, 404)
        return json({ status: 'ok', id: apiKeyId, usedTokens: 0 })
      }

      if (!action && (method === 'PUT' || method === 'PATCH')) {
        const body = await readBody(req)
        const existing = db.query('SELECT * FROM api_keys WHERE id = ?').get(apiKeyId) as Record<string, unknown> | null
        if (!existing) return json({ error: 'api key not found' }, 404)
        const rawKeyName = body.keyName ?? body.name
        const keyName = typeof rawKeyName === 'string' ? rawKeyName : String(existing.keyName || 'API Key')
        const expiresAt = body.expiresAt !== undefined ? (body.expiresAt ? String(body.expiresAt) : null) : existing.expiresAt
        // Policy fields used to be silently dropped on edit, so an operator
        // could lower a key's limits in the UI while the proxy kept the old
        // values. Keep the existing value when a field is omitted.
        const num = (value: unknown, fallback: unknown): number => {
          if (value === undefined) return Math.max(0, Number(fallback || 0))
          const n = Number(value)
          return Number.isFinite(n) ? Math.max(0, n) : Math.max(0, Number(fallback || 0))
        }
        const rateLimitRpm = num(body.rateLimitRpm, existing.rateLimitRpm)
        const rateLimitConcurrency = num(body.rateLimitConcurrency, existing.rateLimitConcurrency)
        const tokenQuota = num(body.tokenQuota, existing.tokenQuota)
        const contextLimit = num(body.contextLimit, existing.contextLimit)
        const queueTimeoutMs = num(body.queueTimeoutMs, existing.queueTimeoutMs)
        db.prepare(
          'UPDATE api_keys SET keyName = ?, expiresAt = ? WHERE id = ?',
        ).run(
          keyName,
          expiresAt,
          apiKeyId,
        )
        return json({
          success: true,
          id: apiKeyId,
          keyName,
          expiresAt,
          rateLimitRpm,
          rateLimitConcurrency,
          tokenQuota,
          contextLimit,
          queueTimeoutMs,
        })
      }

      if (!action && method === 'DELETE') {
        const res = db.prepare('DELETE FROM api_keys WHERE id = ?').run(apiKeyId)
        if (res.changes === 0) return json({ error: 'api key not found' }, 404)
        return json({ success: true })
      }
    }

    // ── Built-in Pokka TTS management routes ────────────────────────────
    if (
      pathname.startsWith('/api/media-providers/builtin/spoken-tts-25') ||
      pathname.startsWith('/api/media-providers/builtin/pokka')
    ) {
      const sub = pathname.startsWith('/api/media-providers/builtin/spoken-tts-25')
        ? pathname.slice('/api/media-providers/builtin/spoken-tts-25'.length)
        : pathname.slice('/api/media-providers/builtin/pokka'.length)
      const projectId =
        String(url.searchParams.get('projectId') || url.searchParams.get('project_id') || req.headers.get('x-project-id') || '').trim() ||
        null

      if (sub === '/status' && method === 'GET') {
        return json(await getPokkaStatus(projectId))
      }
      if (sub === '/logs' && method === 'GET') {
        return json(getPokkaLogs())
      }
      if (sub === '/config' && method === 'GET') {
        return json({ ok: true, config: loadPokkaConfig() })
      }
      if (sub === '/config' && (method === 'POST' || method === 'PUT')) {
        const body = (await req.json().catch(() => ({}))) as Record<string, any>
        const next = savePokkaConfig(body)
        // Best-effort sync to running worker
        proxyPokkaJson('/api/config', { method: 'POST', body: next, timeoutMs: 3000 }).catch(() => {})
        return json({ ok: true, config: next })
      }
      if (sub === '/install' && method === 'POST') {
        const body = (await req.json().catch(() => ({}))) as Record<string, any>
        return json(await triggerPokkaInstall(body.downloadWeights !== false))
      }
      if (sub === '/load' && method === 'POST') {
        return json(await startPokkaWorker())
      }
      if (sub === '/unload' && method === 'POST') {
        return json(await stopPokkaWorker())
      }
      if (sub === '/meta' && method === 'GET') {
        try {
          const { status: st, data } = await proxyPokkaJson('/api/meta', { projectId, timeoutMs: 5000 })
          return json(data, st)
        } catch (err) {
          return json({ error: `Pokka worker not running: ${err instanceof Error ? err.message : String(err)}` }, 503)
        }
      }
      if (sub === '/clones' && method === 'GET') {
        try {
          const { status: st, data } = await proxyPokkaJson('/api/clone/list', { projectId, timeoutMs: 3000 })
          if (st >= 200 && st < 300) return json(data)
        } catch {
          // fallback to disk
        }
        const clones = listClonesFromDisk(projectId)
        return json({ ok: true, projectId, clones, cloned_voices: clones.map((c) => c.name) })
      }
      if (sub === '/clone/save' && method === 'POST') {
        const body = (await req.json().catch(() => ({}))) as Record<string, any>
        const pid = String(body.projectId || body.project_id || projectId || '').trim() || null
        try {
          const { status: st, data } = await proxyPokkaJson('/api/clone/save', {
            method: 'POST',
            body: { ...body, project_id: pid },
            projectId: pid,
            timeoutMs: 60_000,
          })
          return json(data, st)
        } catch (err) {
          return json({ error: `Load Pokka model first to encode voice clone: ${err instanceof Error ? err.message : String(err)}` }, 503)
        }
      }
      if (sub === '/clone/audio' && method === 'GET') {
        const name = url.searchParams.get('name') || ''
        const scope = url.searchParams.get('scope') || undefined
        const pid = String(url.searchParams.get('projectId') || url.searchParams.get('project_id') || projectId || '').trim() || null
        const wavPath = getCloneAudioPath(name, pid, scope)
        if (!wavPath) {
          return json({ error: 'Cloned audio file not found.' }, 404)
        }
        const buf = readFileSync(wavPath)
        return new Response(buf, {
          status: 200,
          headers: {
            'Content-Type': 'audio/wav',
            'Content-Length': String(buf.byteLength),
            'Cache-Control': 'no-cache',
          },
        })
      }
      if (sub === '/clone/update' && method === 'POST') {
        const body = (await req.json().catch(() => ({}))) as Record<string, any>
        const pid = String(body.projectId || body.project_id || projectId || '').trim() || null
        const ok = updateCloneMetaOnDisk(String(body.name || ''), {
          projectId: pid,
          scope: body.scope ? String(body.scope) : undefined,
          lang: body.lang ? String(body.lang) : undefined,
          showInDropdown: body.showInDropdown,
        })
        const clones = listClonesFromDisk(pid)
        return json({ ok, clones, cloned_voices: clones.map((c) => c.name) })
      }
      if (sub === '/clone/delete' && method === 'POST') {
        const body = (await req.json().catch(() => ({}))) as Record<string, any>
        const pid = String(body.projectId || body.project_id || projectId || '').trim() || null
        try {
          const { status: st, data } = await proxyPokkaJson('/api/clone/delete', {
            method: 'POST',
            body: { ...body, project_id: pid },
            projectId: pid,
            timeoutMs: 5000,
          })
          if (st >= 200 && st < 300) return json(data)
        } catch {
          // delete from disk if worker stopped
        }
        const deleted = deleteCloneFromDisk(String(body.name || ''), pid, body.scope ? String(body.scope) : undefined)
        const clones = listClonesFromDisk(pid)
        return json({ ok: true, deleted, clones, cloned_voices: clones.map((c) => c.name) })
      }
      if (sub === '/test' && method === 'POST') {
        const body = (await req.json().catch(() => ({}))) as Record<string, any>
        const pid = String(body.projectId || body.project_id || projectId || '').trim() || null
        try {
          const { status: st, data } = await proxyPokkaJson('/api/generate', {
            method: 'POST',
            body: { ...body, project_id: pid },
            projectId: pid,
            timeoutMs: 120_000,
          })
          return json(data, st)
        } catch (err) {
          return json({ error: `Pokka worker not loaded: ${err instanceof Error ? err.message : String(err)}` }, 503)
        }
      }
      if (sub === '/proxy/stream' && method === 'POST') {
        const cfg = loadPokkaConfig()
        const reqBody = await req.json().catch(() => ({}))
        try {
          const upstream = await fetch(`http://${cfg.host || '127.0.0.1'}:${cfg.port || 8787}/api/stream`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(projectId ? { 'X-Project-Id': projectId } : {}),
            },
            body: JSON.stringify(reqBody),
          })
          return new Response(upstream.body, {
            status: upstream.status,
            headers: {
              'Content-Type': upstream.headers.get('content-type') || 'application/x-ndjson; charset=utf-8',
              'Cache-Control': 'no-cache',
            },
          })
        } catch {
          return json({ error: 'Pokka worker not loaded.' }, 503)
        }
      }
      if (sub.startsWith('/proxy/')) {
        const targetSub = '/api/' + sub.slice('/proxy/'.length)
        const reqBody = method === 'POST' ? await req.json().catch(() => ({})) : undefined
        try {
          const { status: st, data } = await proxyPokkaJson(targetSub + (url.search || ''), {
            method,
            body: reqBody,
            projectId,
            timeoutMs: 120_000,
          })
          return json(data, st)
        } catch (err) {
          return json({ error: `Pokka worker not loaded. Load Pokka in Media Providers → TTS first.` }, 503)
        }
      }
    }

    // ── Built-in TinyASR STT management routes ──────────────────────────
    if (pathname.startsWith('/api/media-providers/builtin/tinyasr')) {
      const sub = pathname.slice('/api/media-providers/builtin/tinyasr'.length)
      if (sub === '/status' && method === 'GET') {
        return json(getTinyasrStatus())
      }
      if (sub === '/logs' && method === 'GET') {
        return json(getTinyasrLogs())
      }
      if (sub === '/config' && method === 'GET') {
        return json({ ok: true, config: loadTinyasrConfig() })
      }
      if (sub === '/config' && (method === 'POST' || method === 'PUT')) {
        const body = (await req.json().catch(() => ({}))) as Record<string, any>
        return json({ ok: true, config: saveTinyasrConfig(body) })
      }
      if (sub === '/install' && method === 'POST') {
        const body = (await req.json().catch(() => ({}))) as Record<string, any>
        return json(await triggerTinyasrInstall(body.downloadHelpers !== false))
      }
      if (sub === '/load' && method === 'POST') {
        const body = (await req.json().catch(() => ({}))) as Record<string, any>
        return json(loadTinyasrRuntime(Array.isArray(body.models) ? body.models : undefined))
      }
      if (sub === '/unload' && method === 'POST') {
        return json(unloadTinyasrRuntime())
      }
      if (sub === '/models/download' && method === 'POST') {
        const body = (await req.json().catch(() => ({}))) as Record<string, any>
        return json(await downloadTinyasrAsset(String(body.id || '')))
      }
      if (sub === '/models/delete' && method === 'POST') {
        const body = (await req.json().catch(() => ({}))) as Record<string, any>
        return json(deleteTinyasrAsset(String(body.id || '')))
      }
      if (sub === '/models/load' && method === 'POST') {
        const body = (await req.json().catch(() => ({}))) as Record<string, any>
        return json(toggleTinyasrModelLoaded(String(body.id || ''), true))
      }
      if (sub === '/models/unload' && method === 'POST') {
        const body = (await req.json().catch(() => ({}))) as Record<string, any>
        return json(toggleTinyasrModelLoaded(String(body.id || ''), false))
      }
      if (sub === '/test' && method === 'POST') {
        try {
          const form = await req.formData()
          const file = form.get('file')
          if (!(file instanceof File)) {
            return json({ ok: false, error: 'Missing audio file' }, 400)
          }
          const audioBuffer = Buffer.from(await file.arrayBuffer())
          const lang = form.get('language') ? String(form.get('language')) : null
          const modelId = form.get('modelId') ? String(form.get('modelId')) : null
          return json(await transcribeWithTinyasr({ audioBuffer, filename: file.name, language: lang, modelId }))
        } catch (err) {
          return json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 400)
        }
      }
    }

    // ── Media provider catalogs ─────────────────────────────────────────
    // The dashboard's TTS example card browses voices through this route.
    // Provider-specific paths (/tts/<provider>/voices) are accepted too so a
    // missing executor produces a clear error instead of a silent 404.
    const ttsVoicesMatch = pathname.match(/^\/api\/media-providers\/tts\/([^/]+)\/voices$/)
    if ((pathname === '/api/media-providers/tts/voices' || ttsVoicesMatch) && method === 'GET') {
      const provider = ttsVoicesMatch
        ? decodeURIComponent(ttsVoicesMatch[1])
        : String(url.searchParams.get('provider') || 'edge-tts')
      if (provider === 'pokka') {
        try {
          const projectId = String(url.searchParams.get('projectId') || url.searchParams.get('project_id') || req.headers.get('x-project-id') || '').trim() || null
          const { status: ps, data } = await proxyPokkaJson('/api/meta', { projectId, timeoutMs: 3000 })
          if (ps >= 200 && ps < 300) {
            const voiceByLang: Record<string, { code: string; name: string; voices: Array<{ id: string; name: string }> }> = {}
            const clones = Array.isArray(data.cloned_voices) ? data.cloned_voices : []
            if (clones.length > 0) {
              voiceByLang['cloned'] = {
                code: 'cloned',
                name: 'My Cloned Voices',
                voices: clones.map((c: string) => ({ id: `clone:${c}`, name: `★ ${c} (Cloned)` })),
              }
            }
            for (const v of Array.isArray(data.voice_details) ? data.voice_details : []) {
              const code = String(v.lang || 'all')
              if (!voiceByLang[code]) voiceByLang[code] = { code, name: code.toUpperCase(), voices: [] }
              voiceByLang[code].voices.push({ id: String(v.id), name: `${v.name || v.id}${v.gender ? ` (${v.gender})` : ''}` })
            }
            return json({
              provider: 'pokka',
              languages: Object.values(voiceByLang),
              byLang: voiceByLang,
            })
          }
        } catch {
          // fallback to disk clones
        }
        const diskClones = listClonesFromDisk(url.searchParams.get('projectId'))
        const byLangFallback: Record<string, { code: string; name: string; voices: Array<{ id: string; name: string }> }> = {
          ur: { code: 'ur', name: 'UR (Urdu)', voices: [{ id: 'ur', name: 'ur — Urdu (Female)' }] },
          en: { code: 'en', name: 'EN (English)', voices: [{ id: 'en-gb-m2', name: 'en-gb-m2 — English GB' }] },
          hi: { code: 'hi', name: 'HI (Hindi)', voices: [{ id: 'hi', name: 'hi — Hindi' }, { id: 'hi-m', name: 'hi-m — Hindi (Male)' }] },
        }
        if (diskClones.length > 0) {
          byLangFallback['cloned'] = {
            code: 'cloned',
            name: 'My Cloned Voices',
            voices: diskClones.map((c) => ({ id: c.id, name: `★ ${c.name} (${c.scope})` })),
          }
        }
        return json({ provider: 'pokka', languages: Object.values(byLangFallback), byLang: byLangFallback })
      }
      if (provider !== 'edge-tts' && provider !== 'local-device') {
        // Ask the configured upstream for its real voice list instead of
        // pretending every provider but edge-tts is unsupported.
        const resolved = await resolvePassthroughProvider(provider)
        const conn = resolved.conns[0] ?? null
        const psd = {
          ...(resolved.node?.providerSpecificData && typeof resolved.node.providerSpecificData === 'object'
            ? (resolved.node.providerSpecificData as Record<string, unknown>)
            : {}),
          ...(conn?.providerSpecificData && typeof conn.providerSpecificData === 'object'
            ? (conn.providerSpecificData as Record<string, unknown>)
            : {}),
        }
        const baseUrl = String(
          resolved.conns.find((c) => String(c.baseUrl || '').trim())?.baseUrl ||
            resolved.node?.baseUrl ||
            '',
        )
          .trim()
          .replace(/\/+$/, '')
        const voicesPath = String(psd.voicesPath || psd.voicesUrl || '/audio/voices').trim()
        const target = /^https?:\/\//i.test(voicesPath)
          ? voicesPath
          : baseUrl
            ? `${baseUrl}${voicesPath.startsWith('/') ? voicesPath : `/${voicesPath}`}`
            : ''
        if (!target) {
          return json(
            {
              provider,
              languages: [],
              byLang: {},
              error:
                `No base URL configured for "${provider}". Add a provider connection first, ` +
                'or enter the voice id manually.',
            },
            400,
          )
        }
        const upstreamKey = String(conn?.apiKey || conn?.cookie || resolved.node?.apiKey || '').trim()
        const headers = {
          Accept: 'application/json',
          ...resolveUpstreamAuthHeaders(resolved.node, conn, upstreamKey),
        }
        try {
          const upstreamRes = await fetchWithProviderProxy(
            resolved.providerId || provider,
            target,
            { headers, signal: AbortSignal.timeout(15_000) },
            !upstreamKey,
          )
          if (!upstreamRes.ok) {
            const detail = await upstreamRes.text().catch(() => '')
            return json(
              {
                provider,
                languages: [],
                byLang: {},
                error:
                  `Upstream voice listing failed (HTTP ${upstreamRes.status})` +
                  (detail ? `: ${detail.slice(0, 300)}` : ''),
              },
              502,
            )
          }
          const payload = (await upstreamRes.json().catch(() => null)) as unknown
          const entries = normalizeVoiceEntries(payload)
          const voiceByLang: Record<
            string,
            { code: string; name: string; voices: Array<{ id: string; name: string }> }
          > = {}
          for (const entry of entries) {
            const code = entry.language || 'all'
            if (!voiceByLang[code]) {
              voiceByLang[code] = {
                code,
                name: code === 'all' ? 'All voices' : `${voiceLanguageLabel(code)} (${code})`,
                voices: [],
              }
            }
            voiceByLang[code].voices.push({ id: entry.id, name: entry.name })
          }
          return json({
            provider,
            languages: Object.values(voiceByLang).sort((a, b) => a.name.localeCompare(b.name)),
            byLang: voiceByLang,
            ...(entries.length === 0
              ? {
                  error:
                    'Upstream responded but no voices were recognised. Enter the voice id manually.',
                }
              : {}),
          })
        } catch (err) {
          return json(
            {
              provider,
              languages: [],
              byLang: {},
              error: `Voice listing failed: ${err instanceof Error ? err.message : 'upstream error'}`,
            },
            502,
          )
        }
      }
      const edgeVoices = [
        'en-US-AriaNeural',
        'en-US-GuyNeural',
        'en-GB-SoniaNeural',
        'vi-VN-HoaiMyNeural',
        'vi-VN-NamMinhNeural',
        'zh-CN-XiaoxiaoNeural',
        'zh-CN-YunxiNeural',
        'fr-FR-DeniseNeural',
        'de-DE-KatjaNeural',
        'ja-JP-NanamiNeural',
        'ko-KR-SunHiNeural',
      ]
      const byLang: Record<string, { code: string; name: string; voices: Array<{ id: string; name: string }> }> = {}
      if (provider === 'edge-tts' || provider === 'local-device') {
        const display = (() => {
          try {
            return new Intl.DisplayNames(['en'], { type: 'language' })
          } catch {
            return null
          }
        })()
        for (const id of edgeVoices) {
          const code = id.split('-').slice(0, 2).join('-')
          const lang = code.split('-')[0]
          const label = display?.of(lang) || lang
          const voiceName = id.replace(/Neural$/, '').split('-').slice(2).join(' ') || id
          if (!byLang[code]) byLang[code] = { code, name: `${label} (${code})`, voices: [] }
          byLang[code].voices.push({ id, name: `${voiceName} (${code})` })
        }
      }
      return json({
        provider,
        languages: Object.values(byLang).sort((a, b) => a.name.localeCompare(b.name)),
        byLang,
      })
    }

    // Public model catalog probe used by the provider detail view. Fetches a
    // registry URL server-side (so browser CORS does not matter) and
    // normalizes the common response shapes.
    if (pathname === '/api/providers/suggested-models' && method === 'GET') {
      const target = String(url.searchParams.get('url') || '').trim()
      const fetcherType = String(url.searchParams.get('type') || 'openai').toLowerCase()
      if (!target) return json({ data: [] })
      const gate = await checkUpstreamUrl(target)
      if (!gate.ok) return json({ data: [], error: `Blocked url (${gate.reason || 'not allowed'})` }, 400)
      try {
        const upstream = await fetch(target, {
          headers: { Accept: 'application/json', 'User-Agent': 'finalrouter/1.0' },
          signal: AbortSignal.timeout(15_000),
        })
        if (!upstream.ok) return json({ data: [], error: `HTTP ${upstream.status}` })
        const payload = (await upstream.json()) as unknown
        const entries: unknown[] = []
        const collect = (value: unknown): void => {
          if (Array.isArray(value)) entries.push(...value)
          else if (value && typeof value === 'object') {
            const obj = value as Record<string, unknown>
            if (Array.isArray(obj.data)) entries.push(...obj.data)
            else if (Array.isArray(obj.models)) entries.push(...obj.models)
            else {
              for (const nested of Object.values(obj)) {
                if (nested && typeof nested === 'object') {
                  const n = nested as Record<string, unknown>
                  if (n.models && typeof n.models === 'object') {
                    for (const [id, info] of Object.entries(n.models as Record<string, unknown>)) {
                      entries.push({ id, ...(info && typeof info === 'object' ? (info as Record<string, unknown>) : {}) })
                    }
                  }
                }
              }
            }
          }
        }
        collect(payload)
        const wantsFree = fetcherType.includes('free')
        const seen = new Set<string>()
        const data: Array<{ id: string; name: string; contextLength?: number }> = []
        for (const raw of entries) {
          const entry = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : { id: String(raw) }
          const id = String(entry.id || entry.model || entry.name || '').trim()
          if (!id || seen.has(id)) continue
          const pricing = entry.pricing as Record<string, unknown> | undefined
          if (wantsFree && pricing) {
            const promptPrice = Number(pricing.prompt ?? pricing.input ?? 0)
            const completionPrice = Number(pricing.completion ?? pricing.output ?? 0)
            if (promptPrice > 0 || completionPrice > 0) continue
          }
          seen.add(id)
          const contextLength = Number(
            entry.context_length ??
              entry.contextLength ??
              entry.context_window ??
              (entry.limit as Record<string, unknown> | undefined)?.context ??
              0,
          )
          data.push({
            id,
            name: String(entry.name || entry.display_name || id),
            ...(Number.isFinite(contextLength) && contextLength > 0 ? { contextLength } : {}),
          })
        }
        return json({ data })
      } catch (err) {
        return json({ data: [], error: err instanceof Error ? err.message : 'fetch failed' })
      }
    }

    // Settings (SQLite only)
    if (pathname === '/api/settings') {
      if (method === 'GET') {
        const { settings, externalApiSecretSet, hasPassword } = redactSettings(getAllSettings())
        return json({
          customProvidersAllowed: true,
          requireLogin: Boolean(settings.requireLogin),
          hasPassword,
          externalApiSecretSet,
          ...settings,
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
          const current = requestSession(req)
          writeAdminSessions(current.valid ? readAdminSessions().filter((s) => s.token === current.token) : [])
          db.prepare('DELETE FROM settings WHERE key = ?').run('authSession')
        }
        for (const [k, v] of Object.entries(body)) {
          if (
            k === 'currentPassword' ||
            k === 'newPassword' ||
            k === 'adminPassword' ||
            k === 'adminPasswordHash' ||
            k === 'authSession' ||
            k === 'authSessions' ||
            k === 'authSessionToken'
          ) {
            continue
          }
          upsert.run(k, JSON.stringify(sealSecretFields(v, k)))
          if (k.startsWith('projectSystemMessage_')) {
            const projectId = k.slice('projectSystemMessage_'.length)
            if (projectId) {
              const msgVal =
                v && typeof v === 'object' && 'message' in (v as Record<string, unknown>)
                  ? String((v as Record<string, unknown>).message ?? '')
                  : typeof v === 'string'
                    ? v
                    : ''
              try {
                db.prepare('UPDATE projects SET systemMsg = ?, updatedAt = ? WHERE id = ?').run(
                  msgVal,
                  new Date().toISOString(),
                  projectId,
                )
              } catch {
                // ignore if projects row does not exist
              }
            }
          } else if (k.startsWith('projectExhaustionMessage_') || k.startsWith('exhaustionMessage_')) {
            const prefix = k.startsWith('projectExhaustionMessage_') ? 'projectExhaustionMessage_' : 'exhaustionMessage_'
            const projectId = k.slice(prefix.length)
            if (projectId) {
              const msgVal =
                v && typeof v === 'object' && 'message' in (v as Record<string, unknown>)
                  ? String((v as Record<string, unknown>).message ?? '')
                  : typeof v === 'string'
                    ? v
                    : ''
              try {
                db.prepare('UPDATE projects SET OnExhaustionMsg = ?, updatedAt = ? WHERE id = ?').run(
                  msgVal,
                  new Date().toISOString(),
                  projectId,
                )
              } catch {
                // ignore if projects row does not exist
              }
            }
          } else if (k.startsWith('projectPlanExpiredMessage_')) {
            const projectId = k.slice('projectPlanExpiredMessage_'.length)
            if (projectId) {
              const msgVal =
                v && typeof v === 'object' && 'message' in (v as Record<string, unknown>)
                  ? String((v as Record<string, unknown>).message ?? '')
                  : typeof v === 'string'
                    ? v
                    : ''
              try {
                db.prepare('UPDATE projects SET planExpiredMsg = ?, updatedAt = ? WHERE id = ?').run(
                  msgVal,
                  new Date().toISOString(),
                  projectId,
                )
              } catch {
                // ignore if projects row does not exist
              }
            }
          } else if (k.startsWith('projectModels_')) {
            const projectId = k.slice('projectModels_'.length).trim()
            if (projectId && v && typeof v === 'object' && !Array.isArray(v)) {
              const nowIso = new Date().toISOString()
              const modelsMap = v as Record<string, unknown>
              const selectedProviders: string[] = []
              const selectedModels: Array<{
                refrenceidfromprovider: string
                providerName: string
                modelId: string
                modelName: string
              }> = []
              const upsertPipe = db.prepare(`
                INSERT INTO pipe_models (
                  refidfromprojmodel, projectId, providerId, providerName, originalModelId,
                  originalModelName, forShowModelId, forShowModelName,
                  originalContextWindow, originalInputPrice, originalCachePrice, originalOutputPrice,
                  isActive, isFree, updatedAt
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 1, 0, ?)
                ON CONFLICT(refidfromprojmodel) DO UPDATE SET
                  isActive = 1,
                  projectId = excluded.projectId,
                  updatedAt = excluded.updatedAt
              `)
              for (const [rawPid, rawIds] of Object.entries(modelsMap)) {
                const pid = String(rawPid || '').trim().toLowerCase()
                if (!pid || !Array.isArray(rawIds)) continue
                const uniqueIds = Array.from(
                  new Set(rawIds.map((m) => String(m || '').trim()).filter(Boolean)),
                )
                if (uniqueIds.length === 0) continue
                selectedProviders.push(pid)
                for (const mid of uniqueIds) {
                  const genId = `${pid}::${mid.toLowerCase()}`
                  selectedModels.push({
                    refrenceidfromprovider: genId,
                    providerName: pid,
                    modelId: mid,
                    modelName: mid,
                  })
                  try {
                    upsertPipe.run(genId, projectId, pid, pid, mid, mid, mid, '', nowIso)
                  } catch {
                    // ignore individual pipe_model upsert errors
                  }
                }
              }
              // Remove any pipe_models rows for this project that were unselected
              try {
                const keptIds = selectedModels.map((m) => m.refrenceidfromprovider)
                if (keptIds.length === 0) {
                  db.prepare('DELETE FROM pipe_models WHERE projectId = ?').run(projectId)
                } else {
                  const placeholders = keptIds.map(() => '?').join(', ')
                  db.prepare(
                    `DELETE FROM pipe_models WHERE projectId = ? AND refidfromprojmodel NOT IN (${placeholders})`,
                  ).run(projectId, ...keptIds)
                }
              } catch {
                // ignore pipe_model cleanup errors
              }
              try {
                db.prepare(
                  'UPDATE projects SET selectedProviders = ?, selectedModels = ?, updatedAt = ? WHERE id = ?',
                ).run(
                  JSON.stringify(selectedProviders),
                  JSON.stringify(selectedModels),
                  nowIso,
                  projectId,
                )
              } catch {
                // ignore if projects row does not exist
              }
            }
          }
        }
        if (
          Object.keys(body).some(
            (key) =>
              key === 'headroomEnabled' ||
              key === 'headroomAutostart' ||
              key === 'headroomCommand' ||
              key === 'headroomArgs' ||
              key === 'headroomCwd',
          )
        ) {
          await applyHeadroomRuntimeSettings()
        }
        if (
          Object.keys(body).some(
            (key) => key === 'tunnelWatchdogEnabled' || key === 'tailscaleWatchdogEnabled',
          )
        ) {
          applyRuntimeWatchdogs()
        }
        const refreshed = { ...getAllSettings() }
        const { settings, externalApiSecretSet, hasPassword } = redactSettings(refreshed)
        return json({
          success: true,
          hasPassword,
          externalApiSecretSet,
          ...settings,
        })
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

    // Real validation for the "Add provider from link" flow. It probes the
    // upstream (models first, then a one-token chat) instead of only checking
    // whether the key looks invalid.
    if (pathname === '/api/provider-nodes/validate' && method === 'POST') {
      const body = await readBody(req)
      const baseUrl = String(body.baseUrl || '').trim().replace(/\/+$/, '')
      const apiKey = String(body.apiKey || '').trim()
      const type = String(body.type || '').trim()
      const modelId = String(body.modelId || '').trim()
      const customHeaders =
        body.customHeaders && typeof body.customHeaders === 'object'
          ? (body.customHeaders as Record<string, string>)
          : {}
      if (!/^https?:\/\//i.test(baseUrl)) {
        return json({ valid: false, error: 'Invalid base URL format' }, 400)
      }
      let parsedUrl: URL
      try {
        parsedUrl = new URL(baseUrl)
      } catch {
        return json({ valid: false, error: 'Invalid base URL format' }, 400)
      }
      const hostGate = await checkUpstreamHost(parsedUrl.hostname)
      if (!hostGate.ok) {
        return json({ valid: false, error: 'Blocked private/internal address' }, 400)
      }
      const started = Date.now()
      const root = baseUrl.replace(/\/(?:models|chat\/completions|messages)$/i, '').replace(/\/+$/, '')
      const openAiBase = /\/v\d+$/i.test(root) ? root : `${root}/v1`
      const headers: Record<string, string> = { Accept: 'application/json', ...customHeaders }
      if (type === 'anthropic-compatible') {
        headers['anthropic-version'] = '2023-06-01'
        if (apiKey) {
          headers['x-api-key'] = apiKey
          headers.Authorization = `Bearer ${apiKey}`
        }
      } else if (apiKey) {
        headers.Authorization = `Bearer ${apiKey}`
        if (type === 'gemini-native') headers['x-goog-api-key'] = apiKey
      }
      const keyQuery = type === 'gemini-native' && apiKey ? `?key=${encodeURIComponent(apiKey)}` : ''
      const candidates = Array.from(
        new Set(
          type === 'gemini-native'
            ? [
                `${root}/v1beta/models${keyQuery}`,
                `${root.replace(/\/v1beta\/openai$/i, '')}/v1beta/models${keyQuery}`,
                `${openAiBase}/models`,
                `${root}/models`,
              ]
            : type === 'local-self-hosted'
              ? [`${root}/api/tags`, `${openAiBase}/models`, `${root}/models`]
              : [`${openAiBase}/models`, `${root}/models`, `${root}/v1beta/models`],
        ),
      )
      let lastStatus = 0
      let lastError = ''
      for (const probeUrl of candidates) {
        try {
          const res = await fetch(probeUrl, { headers, signal: AbortSignal.timeout(10_000) })
          const text = await res.text()
          if (res.ok) {
            let models: Array<{ id: string; name?: string }> = []
            try {
              const payload = JSON.parse(text) as Record<string, unknown>
              const raw = Array.isArray(payload)
                ? payload
                : (payload.data as unknown[]) || (payload.models as unknown[]) || []
              models = (raw as Array<Record<string, unknown> | string>)
                .map((m) => {
                  const id = (typeof m === 'string' ? m : String(m.id || m.name || m.model || '')).replace(
                    /^models\//,
                    '',
                  )
                  return { id, name: typeof m === 'string' ? m : String(m.displayName || m.name || id) }
                })
                .filter((m) => m.id)
            } catch {
              // A non-JSON 200 still proves the endpoint is reachable.
            }
            return json({
              valid: true,
              models,
              totalModels: models.length,
              probeUrl,
              latencyMs: Date.now() - started,
            })
          }
          lastStatus = res.status
          try {
            const payload = JSON.parse(text) as Record<string, unknown>
            lastError = String(
              (payload.error as Record<string, unknown> | undefined)?.message ||
                payload.message ||
                payload.detail ||
                `HTTP ${res.status}`,
            )
          } catch {
            lastError = text.slice(0, 300) || `HTTP ${res.status}`
          }
        } catch (error) {
          lastError = error instanceof Error ? error.message : String(error)
        }
      }
      if (modelId) {
        const chatUrl = type === 'anthropic-compatible' ? `${root}/messages` : `${openAiBase}/chat/completions`
        try {
          const res = await fetch(chatUrl, {
            method: 'POST',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: modelId,
              max_tokens: 1,
              messages: [{ role: 'user', content: 'ping' }],
            }),
            signal: AbortSignal.timeout(15_000),
          })
          const text = await res.text()
          if (res.ok) {
            return json({ valid: true, method: 'chat', latencyMs: Date.now() - started })
          }
          lastStatus = res.status
          lastError = text.slice(0, 300) || `HTTP ${res.status}`
        } catch (error) {
          lastError = error instanceof Error ? error.message : String(error)
        }
      }
      return json({
        valid: false,
        statusCode: lastStatus,
        error: lastError || 'Validation failed',
        latencyMs: Date.now() - started,
      })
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
          const probe = await probeUpstreamModelsLive(baseUrl, apiKey, undefined, prov, {
            node: node ?? null,
            conn,
          })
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

    // Persist Pipe Models / Model Curation settings directly in SQLite `pipe_models` table
    if (pathname === '/api/models/curation') {
      const curationKey = (pid: string, mid: string) => `${pid.trim().toLowerCase()}::${mid.trim().toLowerCase()}`
      const loadCuration = async () => {
        const rows = db
          .query('SELECT * FROM pipe_models ORDER BY updatedAt DESC, refidfromprojmodel ASC')
          .all() as Array<Record<string, unknown>>
        return rows.map(serializePipeModelRow)
      }
      const getProviders = (models: Array<Record<string, unknown>>) => {
        const seen = new Set<string>()
        for (const m of models) {
          const pid = String(m.providerId || '').trim()
          if (pid) seen.add(pid)
        }
        return Array.from(seen)
      }
      const toNullableText = (v: unknown): string | null => {
        if (v === undefined || v === null) return null
        const s = String(v).trim()
        return s.length > 0 ? s : null
      }
      const upsertPipeModel = db.prepare(`
        INSERT OR REPLACE INTO pipe_models (
          refidfromprojmodel, providerId, providerName, originalModelId,
          originalModelName, forShowModelId, forShowModelName,
          originalContextWindow, originalInputPrice, originalCachePrice, originalOutputPrice,
          isActive, isFree, updatedAt, projectId,
          forShowContextWindow, forShowInputPrice, forShowCachePrice, forShowOutputPrice,
          originalInputContext, originalCacheContext, originalOutputContext,
          forShowInputContext, forShowCacheContext, forShowOutputContext,
          offerMsg, capabilities
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      const writePipeModel = (m: Record<string, unknown>, now: string) => {
        upsertPipeModel.run(
          String(m.id || ''),
          toNullableText(m.providerId),
          toNullableText(m.providerName ?? m.providerId),
          toNullableText(m.originalModelId),
          toNullableText(m.originalModelName ?? m.displayName ?? m.originalModelId),
          toNullableText(m.forShowModelId ?? m.customName),
          toNullableText(m.forShowModelName ?? m.customAlias),
          Number(m.originalContextWindow ?? m.contextWindow ?? 0) || 0,
          Number(m.originalInputPrice ?? m.inputPrice ?? 0) || 0,
          Number(m.originalCachePrice ?? m.cachePrice ?? 0) || 0,
          Number(m.originalOutputPrice ?? m.outputPrice ?? 0) || 0,
          m.isActive === false || Number(m.isActive) === 0 ? 0 : 1,
          m.isFree === true || Number(m.isFree) === 1 ? 1 : 0,
          now,
          toNullableText(m.projectId),
          toNullableText(m.forShowContextWindow),
          toNullableText(m.forShowInputPrice),
          toNullableText(m.forShowCachePrice),
          toNullableText(m.forShowOutputPrice),
          toNullableText(m.originalInputContext),
          toNullableText(m.originalCacheContext),
          toNullableText(m.originalOutputContext),
          toNullableText(m.forShowInputContext),
          toNullableText(m.forShowCacheContext),
          toNullableText(m.forShowOutputContext),
          toNullableText(m.offerMsg),
          m.capabilities && typeof m.capabilities === 'object'
            ? JSON.stringify(m.capabilities)
            : typeof m.capabilities === 'string' && m.capabilities.trim()
              ? m.capabilities.trim()
              : null,
        )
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

        if (action === 'setAllActive') {
          const active = Boolean(body.isActive)
          db.prepare('UPDATE pipe_models SET isActive = ?, updatedAt = ?').run(active ? 1 : 0, now)
          const refreshed = await loadCuration()
          return json({ ok: true, success: true, providers: getProviders(refreshed), models: refreshed })
        }

        const pid = String(body.providerId || '').trim()
        const mid = String(body.originalModelId || '').trim()
        const targetId = curationKey(pid, mid)
        let targetIdx = models.findIndex(
          (m) =>
            String(m.id || '').trim().toLowerCase() === targetId ||
            (String(m.providerId || '').trim().toLowerCase() === pid.toLowerCase() &&
              String(m.originalModelId || '').trim().toLowerCase() === mid.toLowerCase()),
        )
        let target = targetIdx >= 0 ? models[targetIdx] : null
        if (!target && pid && mid && (action === 'save' || action === 'setActive' || action === 'setFree')) {
          target = {
            id: targetId,
            providerId: pid,
            providerName: String(body.providerName || pid),
            originalModelId: mid,
            originalModelName: String(body.originalModelName ?? mid),
            forShowModelId: toNullableText(body.forShowModelId ?? body.customName),
            forShowModelName: toNullableText(body.forShowModelName ?? body.customAlias),
            originalContextWindow: Number(body.originalContextWindow ?? body.contextWindow ?? 0) || 0,
            originalInputPrice: Number(body.originalInputPrice ?? body.inputPrice ?? 0) || 0,
            originalCachePrice: Number(body.originalCachePrice ?? body.cachePrice ?? 0) || 0,
            originalOutputPrice: Number(body.originalOutputPrice ?? body.outputPrice ?? 0) || 0,
            forShowContextWindow: toNullableText(body.forShowContextWindow),
            forShowInputPrice: toNullableText(body.forShowInputPrice),
            forShowCachePrice: toNullableText(body.forShowCachePrice),
            forShowOutputPrice: toNullableText(body.forShowOutputPrice),
            originalInputContext: toNullableText(body.originalInputContext),
            originalCacheContext: toNullableText(body.originalCacheContext),
            originalOutputContext: toNullableText(body.originalOutputContext),
            forShowInputContext: toNullableText(body.forShowInputContext),
            forShowCacheContext: toNullableText(body.forShowCacheContext),
            forShowOutputContext: toNullableText(body.forShowOutputContext),
            offerMsg: toNullableText(body.offerMsg),
            isActive: 1,
            isFree: 1,
            projectId: toNullableText(body.projectId),
          }
          targetIdx = models.length
          models.push(target)
        }

        if (target) {
          const prevAlias = String(target.forShowModelName ?? target.forShowModelId ?? '').trim()
          if (action === 'setActive' && typeof body.isActive === 'boolean') {
            target.isActive = body.isActive ? 1 : 0
          } else if (action === 'setFree' && typeof body.isFree === 'boolean') {
            target.isFree = body.isFree ? 1 : 0
          } else if (action === 'save') {
            if (body.originalModelName !== undefined) target.originalModelName = toNullableText(body.originalModelName)
            if (body.forShowModelId !== undefined) target.forShowModelId = toNullableText(body.forShowModelId)
            if (body.forShowModelName !== undefined) target.forShowModelName = toNullableText(body.forShowModelName)
            if (body.originalContextWindow !== undefined) target.originalContextWindow = Number(body.originalContextWindow) || 0
            if (body.originalInputPrice !== undefined) target.originalInputPrice = Number(body.originalInputPrice) || 0
            if (body.originalCachePrice !== undefined) target.originalCachePrice = Number(body.originalCachePrice) || 0
            if (body.originalOutputPrice !== undefined) target.originalOutputPrice = Number(body.originalOutputPrice) || 0
            if (body.forShowContextWindow !== undefined) target.forShowContextWindow = toNullableText(body.forShowContextWindow)
            if (body.forShowInputPrice !== undefined) target.forShowInputPrice = toNullableText(body.forShowInputPrice)
            if (body.forShowCachePrice !== undefined) target.forShowCachePrice = toNullableText(body.forShowCachePrice)
            if (body.forShowOutputPrice !== undefined) target.forShowOutputPrice = toNullableText(body.forShowOutputPrice)
            if (body.originalInputContext !== undefined) target.originalInputContext = toNullableText(body.originalInputContext)
            if (body.originalCacheContext !== undefined) target.originalCacheContext = toNullableText(body.originalCacheContext)
            if (body.originalOutputContext !== undefined) target.originalOutputContext = toNullableText(body.originalOutputContext)
            if (body.forShowInputContext !== undefined) target.forShowInputContext = toNullableText(body.forShowInputContext)
            if (body.forShowCacheContext !== undefined) target.forShowCacheContext = toNullableText(body.forShowCacheContext)
            if (body.forShowOutputContext !== undefined) target.forShowOutputContext = toNullableText(body.forShowOutputContext)
            if (body.offerMsg !== undefined) target.offerMsg = toNullableText(body.offerMsg)
            if (body.projectId !== undefined) target.projectId = toNullableText(body.projectId)
            if (typeof body.isActive === 'boolean') target.isActive = body.isActive ? 1 : 0
            const inP = Number(target.originalInputPrice) || 0
            const outP = Number(target.originalOutputPrice) || 0
            target.isFree = body.isFree !== undefined ? (body.isFree ? 1 : 0) : inP === 0 && outP === 0 ? 1 : 0
          }
          target.id = String(target.id || targetId)
          target.updatedAt = now
          writePipeModel(target, now)

          if (action === 'save') {
            const newAlias = String(target.forShowModelName ?? target.forShowModelId ?? '').trim()
            const newName = String(target.forShowModelId ?? target.originalModelName ?? '').trim()
            const canonicalTarget = pid.toLowerCase() === 'combo' ? mid : `${pid}/${mid}`
            const matchKeys = new Set(
              [prevAlias, canonicalTarget, target.id, mid]
                .map((s) => String(s || '').trim().toLowerCase())
                .filter(Boolean),
            )

            // Propagate updated modelName to dedicated SQLite `plans.assignedModels`
            const planRows = db
              .query('SELECT id, assignedModels FROM plans WHERE assignedModels IS NOT NULL')
              .all() as Array<{ id: string; assignedModels: string }>
            const updatePlanModels = db.prepare('UPDATE plans SET assignedModels = ?, updatedAt = ? WHERE id = ?')
            for (const row of planRows) {
              const items = normalizeAssignedModels(row.assignedModels)
              let changed = false
              const nextItems = items.map((r) => {
                const selId = String(r.refidfrompipemodel ?? r.selectedPipeModelId ?? r.modelId ?? '').trim().toLowerCase()
                const mName = String(r.modelName ?? r.model ?? '').trim().toLowerCase()
                if ((selId === String(target.id).toLowerCase() || matchKeys.has(mName)) && newAlias && mName !== newAlias.toLowerCase()) {
                  changed = true
                  return { ...r, modelName: newAlias }
                }
                return r
              })
              if (changed) {
                updatePlanModels.run(JSON.stringify(nextItems), now, row.id)
              }
            }

            // Propagate updated display name to Limits (safe if table/collection exists)
            try {
              const limitRows = db
                .query('SELECT id, data, sortOrder FROM resources WHERE collection = ?')
                .all('limits') as Array<{ id: string; data: string; sortOrder: number }>
              const upsertLimit = db.prepare('INSERT OR REPLACE INTO resources (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)')
              for (const row of limitRows) {
                const lim = parseResourceData(row.data) as Record<string, unknown>
                const tid = String(lim.targetId || '').trim().toLowerCase()
                if (matchKeys.has(tid) && newName && String(lim.targetName || '') !== newName) {
                  lim.targetName = newName
                  lim.updatedAt = now
                  upsertLimit.run('limits', row.id, JSON.stringify(lim), row.sortOrder ?? 0, now)
                }
              }
            } catch {}

            // allowedModels column was removed from api_keys.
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
      db.prepare('INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)').run(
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
        db.prepare('INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)').run(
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
        db.prepare('INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)').run(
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
        const provider = String(body.provider || '').trim()
        const requestedModels = Array.isArray(body.models)
          ? body.models.map((model) => String(model).trim()).filter(Boolean)
          : []
        if (provider && requestedModels.length > 0) {
          const dryRun = body.dryRun === true
          const disabled = { ...((all.disabledModels as Record<string, string[]>) || {}) }
          const current = new Set(disabled[provider] || [])
          const alreadyDisabled = requestedModels.filter((model) => current.has(model))
          const newlyDisabled = requestedModels.filter((model) => !current.has(model))
          if (!dryRun) {
            for (const model of newlyDisabled) current.add(model)
            disabled[provider] = Array.from(current)
            db.prepare(
              'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
            ).run('disabledModels', JSON.stringify(disabled))
            const now = new Date().toISOString()
            const insertAudit = db.prepare(
              'INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)',
            )
            for (const model of newlyDisabled) {
              insertAudit.run(
                'model-health-audit',
                `mha_${randomUUID()}`,
                JSON.stringify({
                  provider,
                  model,
                  action: 'disabled',
                  reason: 'Failed model probe',
                  actor: 'scheduler',
                  at: now,
                }),
                0,
                now,
              )
            }
          }
          return json({
            provider,
            disabled: dryRun ? newlyDisabled : Array.from(current),
            alreadyDisabled,
            total: requestedModels.length,
            dryRun,
          })
        }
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
      const row = db.query('SELECT data, sortOrder FROM providers WHERE collection = ? AND id = ?').get('provider-nodes', id) as {
        data: string
        sortOrder: number
      } | null
      if (!row) return json({ error: 'provider node not found' }, 404)
      const existing = parseResourceData(row.data) as Record<string, unknown>
      const body = await readBody(req)
      const now = new Date().toISOString()
      const nextLimits = { ...((existing.limits as Record<string, unknown>) || {}), ...body }
      const updated = { ...existing, limits: nextLimits, updatedAt: now }
      db.prepare('UPDATE providers SET data = ?, updatedAt = ? WHERE collection = ? AND id = ?').run(
        JSON.stringify(updated),
        now,
        'provider-nodes',
        id,
      )
      return json({ status: 'ok', id, limits: nextLimits })
    }

    if (pathname.startsWith('/api/provider-nodes/') && pathname.endsWith('/quota/reset') && method === 'POST') {
      const id = decodeURIComponent(pathname.slice('/api/provider-nodes/'.length, -'/quota/reset'.length))
      const row = db.query('SELECT data FROM providers WHERE collection = ? AND id = ?').get('provider-nodes', id) as { data: string } | null
      if (!row) return json({ error: 'provider node not found' }, 404)
      const existing = parseResourceData(row.data) as Record<string, unknown>
      const now = new Date().toISOString()
      const nextResetId = (Number(existing.quotaResetId) || 0) + 1
      const limits = { ...((existing.limits as Record<string, unknown>) || {}), usedTokens: 0, usedRequests: 0 }
      const updated = { ...existing, quotaResetId: nextResetId, limits, updatedAt: now }
      db.prepare('UPDATE providers SET data = ?, updatedAt = ? WHERE collection = ? AND id = ?').run(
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
        const upd = db.prepare('INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)')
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
      const upd = db.prepare('INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)')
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
        db.prepare('INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)').run(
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
        const row = db.query('SELECT data FROM providers WHERE collection = ? AND id = ?').get('guardrail-policies', id) as { data: string } | null
        const existing = row ? (parseResourceData(row.data) as Record<string, unknown>) : { id }
        const body = await readBody(req)
        const now = new Date().toISOString()
        const updated = { ...existing, ...body, id, updatedAt: now }
        db.prepare('INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)').run(
          'guardrail-policies',
          id,
          JSON.stringify(updated),
          0,
          now,
        )
        return json(updated)
      }
      if (method === 'DELETE') {
        db.prepare('DELETE FROM providers WHERE collection = ? AND id = ?').run('guardrail-policies', id)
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
        db.prepare('INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)').run(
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
      const upd = db.prepare('UPDATE providers SET sortOrder = ?, updatedAt = ? WHERE collection = ? AND id = ?')
      db.transaction(() => {
        order.forEach((pid, idx) => upd.run(idx, now, 'jailbreak-presets', pid))
      })()
      return json({ ok: true, count: presets.length })
    }
    if (pathname.startsWith('/api/jailbreak/presets/') && pathname.endsWith('/duplicate') && method === 'POST') {
      const id = decodeURIComponent(pathname.slice('/api/jailbreak/presets/'.length, -'/duplicate'.length))
      const row = db.query('SELECT data FROM providers WHERE collection = ? AND id = ?').get('jailbreak-presets', id) as { data: string } | null
      if (!row) return json({ error: 'preset not found' }, 404)
      const orig = parseResourceData(row.data) as Record<string, unknown>
      const body = await readBody(req)
      const newId = typeof body.id === 'string' && body.id.trim() ? body.id.trim() : `${id}-copy-${Date.now()}`
      const now = new Date().toISOString()
      const copy = { ...orig, id: newId, name: `${String(orig.name || id)} (Copy)`, updatedAt: now }
      db.prepare('INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)').run(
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
      db.prepare('DELETE FROM providers WHERE collection = ? AND id = ?').run('jailbreak-presets', id)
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
    if (pathname === '/api/jailbreak/allowed-models') {
      const all = getAllSettings()
      if (method === 'GET') {
        return json({
          models: Array.isArray(all.jailbreakAllowedModels) ? all.jailbreakAllowedModels : [],
        })
      }
      if (method === 'PUT' || method === 'POST') {
        const body = await readBody(req)
        const models = Array.isArray(body.models)
          ? Array.from(
              new Set(
                body.models
                  .map((value: unknown) => String(value || '').trim())
                  .filter(Boolean),
              ),
            )
          : []
        db.prepare(
          'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        ).run('jailbreakAllowedModels', JSON.stringify(models))
        return json({ success: true, models })
      }
    }
    if (pathname === '/api/jailbreak/markable-models' && method === 'GET') {
      const [nodes, customModels, jailbreakModels] = await Promise.all([
        ensureSeeded('provider-nodes'),
        ensureSeeded('custom-models'),
        ensureSeeded('jailbreak-models'),
      ])
      const curationModels = readPipeModels()
      const entries = new Map<string, { id: string; provider: string; source: string }>()
      const add = (id: unknown, provider: unknown, source: string): void => {
        const value = String(id || '').trim()
        if (!value) return
        const dedupe = value.toLowerCase()
        if (entries.has(dedupe)) return
        entries.set(dedupe, {
          id: value,
          provider: String(provider || 'direct').trim() || 'direct',
          source,
        })
      }
      for (const node of nodes) {
        const provider = String(node.prefix || node.id || node.name || '').trim()
        const ids = Array.isArray(node.modelIds) ? node.modelIds : []
        for (const modelId of ids) {
          add(provider ? `${provider}/${modelId}` : modelId, provider || node.id, 'provider')
        }
      }
      for (const model of customModels) {
        const provider = String(model.providerAlias || model.providerId || model.provider || '').trim()
        const id = String(model.id || model.modelId || model.name || '').trim()
        add(provider ? `${provider}/${id}` : id, provider, 'custom')
      }
      for (const model of curationModels) {
        const provider = String(model.providerId || '').trim()
        const original = String(model.originalModelId || '').trim()
        const showId = String(model.forShowModelId || '').trim()
        const showName = String(model.forShowModelName || '').trim()
        add(provider && original ? `${provider}/${original}` : original, provider, 'curation')
        if (showId && showId !== original) add(showId, provider, 'curation')
        if (showName && showName !== original && showName !== showId) add(showName, provider, 'curation')
      }
      for (const model of jailbreakModels) {
        add(model.id || model.modelId, model.provider || 'direct', 'catalog')
      }
      return json({
        models: Array.from(entries.values()).sort((a, b) => a.id.localeCompare(b.id)),
      })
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
    if (pathname === '/api/jailbreak/import' && method === 'POST') {
      const body = await readBody(req)
      const target = String(body.target || '').trim()
      if (!target) return json({ ok: false, source: '', imported: [], refused: [{ path: '', reason: 'target is required' }] }, 400)
      const collected = await collectJailbreakSourceFiles(target)
      const imported = []
      const customName = String(body.name || '').trim()
      for (const file of collected.files) {
        const parsed = parseJailbreakFile(file.path, file.content)
        imported.push(
          saveJailbreakPreset({
            ...parsed,
            name: collected.files.length === 1 && customName ? customName : parsed.name,
            source: file.path,
          }),
        )
      }
      return json({
        ok: collected.refused.length === 0,
        source: collected.source,
        imported,
        refused: collected.refused,
      })
    }
    if (pathname === '/api/jailbreak/presets/upload' && method === 'POST') {
      let form: FormData
      try {
        form = await req.formData()
      } catch {
        return json({ ok: false, error: 'multipart/form-data body expected' }, 400)
      }
      const file = form.get('file')
      if (!(file instanceof File)) return json({ ok: false, error: 'file is required' }, 400)
      const content = await file.text()
      if (Buffer.byteLength(content, 'utf8') > JAILBREAK_MAX_FILE_BYTES) {
        return json({ ok: false, error: 'file is larger than 512 KB' }, 400)
      }
      const parsed = parseJailbreakFile(file.name, content)
      const preset = saveJailbreakPreset({ ...parsed, source: file.name })
      return json({ ok: true, preset })
    }
    if (pathname === '/api/jailbreak/preview' && method === 'POST') {
      const body = await readBody(req)
      const id = String(body.id || '').trim()
      const rawMessages = Array.isArray(body.messages) ? body.messages : []
      const messages = rawMessages.map((m) => {
        const record = (m && typeof m === 'object' ? m : {}) as Record<string, unknown>
        return {
          role: String(record.role || 'user'),
          content:
            typeof record.content === 'string' ? record.content : JSON.stringify(record.content ?? ''),
        }
      })
      const resolved = resolveJailbreakPreset(id)
      const prompt = String(resolved.preset?.prompt || '')
      if (!resolved.preset || !prompt) {
        return json({ ...resolved.match, messages })
      }
      const first = messages[0]
      const injectedMessages =
        first && first.role === 'system'
          ? [{ ...first, content: `${prompt}\n\n${first.content}` }, ...messages.slice(1)]
          : [{ role: 'system', content: prompt }, ...messages]
      return json({
        injected: true,
        reason: resolved.match.reason,
        presetId: resolved.preset.id,
        presetName: resolved.preset.name,
        prompt,
        messages: injectedMessages,
      })
    }
    if (pathname === '/api/jailbreak/resolve' && method === 'POST') {
      const body = await readBody(req)
      const id = String(body.id || '').trim()
      if (!id) return json({ injected: false, reason: 'no-match', detail: 'id is required' }, 400)
      return json(resolveJailbreakPreset(id).match)
    }

    // Persist CLI tool settings & require-login & logo in SQLite settings
    if (pathname.startsWith('/api/cli-tools/') && pathname.endsWith('-settings')) {
      const tool = decodeURIComponent(pathname.slice('/api/cli-tools/'.length, -'-settings'.length))
      const all = getAllSettings()
      if (method === 'GET') {
        const profile = url.searchParams.get('profile') || 'default'
        const settingKey = tool === 'hermes' ? `cliToolSettings:hermes:${profile}` : `cliToolSettings:${tool}`
        return json(all[settingKey] || { configured: false, baseUrl: '', model: '', apiKey: '' })
      }
      // The dashboard sends the Hermes profile in the POST/DELETE body, not
      // the query string, so read it from the payload first.
      const body = method === 'DELETE' || method === 'POST' || method === 'PUT' ? await readBody(req) : {}
      const profile = String(body.profile || url.searchParams.get('profile') || 'default')
      const settingKey = tool === 'hermes' ? `cliToolSettings:hermes:${profile}` : `cliToolSettings:${tool}`
      if (method === 'POST' || method === 'PUT') {
        const prev = (all[settingKey] as Record<string, unknown>) || {}
        const merged = { ...prev, ...body, configured: true, updatedAt: new Date().toISOString() }
        delete merged.profile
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
          authenticated: requestSession(req).valid,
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
      return json({ keys: [] })
    }

    // Dedicated SQLite `plans` table CRUD (single source of truth)
    if (pathname === '/api/plans' && method === 'GET') {
      const rows = (db.query('SELECT * FROM plans ORDER BY createdAt ASC').all() as Array<Record<string, unknown>>).map(
        serializePlanRow,
      )
      return json({ plans: rows })
    }
    if (pathname === '/api/plans' && method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
      const now = new Date().toISOString()
      const id = String(body.id || `plans-${Date.now()}`).trim()
      const name = String(body.name || '').trim()
      if (!name) return json({ error: 'Plan name is required' }, 400)
      const projectIdRaw = body.projectId ?? body.websiteId ?? null
      const projectId = projectIdRaw ? String(projectIdRaw).trim() : null
      const assignedModels = normalizeAssignedModels(body.assignedModels ?? body.modelRules)
      const coupons = normalizePlanCoupons(body.coupons)
      const discountBadge = normalizeToggleMsg(body.discountBadge ?? body.offerLabel)
      const announcementSrc =
        body.announcementMsg && typeof body.announcementMsg === 'object'
          ? body.announcementMsg
          : {
              isOn: Boolean(body.showAnnouncement ?? String(body.announcementMsg ?? body.announcement ?? '').trim()),
              msg: String(body.announcementMsg ?? body.announcement ?? '').trim(),
            }
      const announcementMsg = normalizeToggleMsg(announcementSrc)
      const oldPrice = Math.max(0, Math.round(Number(body.oldPrice ?? body.oldLimitMicros ?? 0) || 0))
      const currentPrice = Math.max(0, Math.round(Number(body.currentPrice ?? body.limitMicros ?? 0) || 0))
      db.prepare(`
        INSERT INTO plans (
          id, projectId, name, description, period,
          currentPrice, oldPrice, isLimitExceeded, isRecommended, isHidden,
          assignedModels, coupons, discountBadge, announcementMsg,
          createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        projectId,
        name,
        String(body.description ?? ''),
        String(body.period ?? 'monthly'),
        currentPrice,
        oldPrice,
        body.isLimitExceeded === false || body.hardCutoff === false ? 0 : 1,
        body.isRecommended ? 1 : 0,
        body.isHidden ? 1 : 0,
        JSON.stringify(assignedModels),
        coupons.length > 0 ? JSON.stringify(coupons) : null,
        discountBadge.msg || discountBadge.isOn ? JSON.stringify(discountBadge) : null,
        announcementMsg.msg || announcementMsg.isOn ? JSON.stringify(announcementMsg) : null,
        now,
        now,
      )
      const created = db.query('SELECT * FROM plans WHERE id = ?').get(id) as Record<string, unknown> | null
      return json(created ? serializePlanRow(created) : { id }, 201)
    }
    if (pathname.startsWith('/api/plans/') && !pathname.endsWith('/keys')) {
      const planId = decodeURIComponent(pathname.slice('/api/plans/'.length))
      if (method === 'GET') {
        const row = db.query('SELECT * FROM plans WHERE id = ?').get(planId) as Record<string, unknown> | null
        if (!row) return json({ error: 'Plan not found' }, 404)
        return json(serializePlanRow(row))
      }
      if (method === 'PUT' || method === 'PATCH') {
        const existing = db.query('SELECT * FROM plans WHERE id = ?').get(planId) as Record<string, unknown> | null
        if (!existing) return json({ error: 'Plan not found' }, 404)
        const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
        const now = new Date().toISOString()
        const projectId =
          body.projectId !== undefined || body.websiteId !== undefined
            ? (body.projectId ?? body.websiteId ? String(body.projectId ?? body.websiteId).trim() : null)
            : (existing.projectId ?? null)
        const name = body.name !== undefined ? String(body.name).trim() || String(existing.name) : String(existing.name)
        const description = body.description !== undefined ? String(body.description) : String(existing.description ?? '')
        const period = body.period !== undefined ? String(body.period) : String(existing.period ?? 'monthly')
        const currentPrice =
          body.currentPrice !== undefined || body.limitMicros !== undefined
            ? Math.max(0, Math.round(Number(body.currentPrice ?? body.limitMicros ?? 0) || 0))
            : Number(existing.currentPrice ?? 0)
        const oldPrice =
          body.oldPrice !== undefined || body.oldLimitMicros !== undefined
            ? Math.max(0, Math.round(Number(body.oldPrice ?? body.oldLimitMicros ?? 0) || 0))
            : Number(existing.oldPrice ?? 0)
        const isLimitExceeded =
          body.isLimitExceeded !== undefined || body.hardCutoff !== undefined
            ? (body.isLimitExceeded ?? body.hardCutoff ? 1 : 0)
            : Number(existing.isLimitExceeded ?? 0)
        const isRecommended =
          body.isRecommended !== undefined ? (body.isRecommended ? 1 : 0) : Number(existing.isRecommended ?? 0)
        const isHidden =
          body.isHidden !== undefined ? (body.isHidden ? 1 : 0) : Number(existing.isHidden ?? 0)
        const assignedModels =
          body.assignedModels !== undefined || body.modelRules !== undefined
            ? normalizeAssignedModels(body.assignedModels ?? body.modelRules)
            : normalizeAssignedModels(existing.assignedModels)
        const coupons =
          body.coupons !== undefined ? normalizePlanCoupons(body.coupons) : normalizePlanCoupons(existing.coupons)
        const discountBadge =
          body.discountBadge !== undefined || body.offerLabel !== undefined
            ? normalizeToggleMsg(body.discountBadge ?? body.offerLabel)
            : normalizeToggleMsg(existing.discountBadge)
        const announcementMsg =
          body.announcementMsg !== undefined || body.showAnnouncement !== undefined
            ? normalizeToggleMsg(
                body.announcementMsg && typeof body.announcementMsg === 'object'
                  ? body.announcementMsg
                  : {
                      isOn:
                        body.showAnnouncement !== undefined
                          ? Boolean(body.showAnnouncement)
                          : normalizeToggleMsg(existing.announcementMsg).isOn,
                      msg:
                        body.announcementMsg !== undefined
                          ? String(body.announcementMsg ?? '').trim()
                          : normalizeToggleMsg(existing.announcementMsg).msg,
                    },
              )
            : normalizeToggleMsg(existing.announcementMsg)
        db.prepare(`
          UPDATE plans SET
            projectId = ?, name = ?, description = ?, period = ?,
            currentPrice = ?, oldPrice = ?, isLimitExceeded = ?, isRecommended = ?, isHidden = ?,
            assignedModels = ?, coupons = ?, discountBadge = ?, announcementMsg = ?,
            updatedAt = ?
          WHERE id = ?
        `).run(
          projectId,
          name,
          description,
          period,
          currentPrice,
          oldPrice,
          isLimitExceeded,
          isRecommended,
          isHidden,
          JSON.stringify(assignedModels),
          coupons.length > 0 ? JSON.stringify(coupons) : null,
          discountBadge.msg || discountBadge.isOn ? JSON.stringify(discountBadge) : null,
          announcementMsg.msg || announcementMsg.isOn ? JSON.stringify(announcementMsg) : null,
          now,
          planId,
        )
        const updated = db.query('SELECT * FROM plans WHERE id = ?').get(planId) as Record<string, unknown> | null
        return json(updated ? serializePlanRow(updated) : { id: planId })
      }
      if (method === 'DELETE') {
        db.prepare('DELETE FROM plans WHERE id = ?').run(planId)
        return json({ ok: true, id: planId })
      }
    }

    // Dedicated SQLite `combos` table CRUD (single source of truth)
    try {
      db.exec('ALTER TABLE combos ADD COLUMN isActive INTEGER NOT NULL DEFAULT 1')
    } catch {
      // column already exists
    }
    try {
      db.exec('UPDATE combos SET projectId = NULL WHERE projectId IS NOT NULL AND projectId NOT IN (SELECT id FROM projects)')
    } catch {
      // ignore if projects table missing
    }
    const resolveValidComboProjectId = (raw: unknown): string | null => {
      const candidate = raw !== undefined && raw !== null ? String(raw).trim() : ''
      if (!candidate) return null
      const exists = db.query('SELECT 1 FROM projects WHERE id = ? LIMIT 1').get(candidate)
      return exists ? candidate : null
    }
    const normalizeComboActive = (v: unknown, fallback = true): boolean => {
      if (v === undefined || v === null) return fallback
      if (typeof v === 'boolean') return v
      if (typeof v === 'number') return v !== 0
      const s = String(v).trim().toLowerCase()
      if (s === 'false' || s === '0' || s === 'off' || s === 'disabled') return false
      if (s === 'true' || s === '1' || s === 'on' || s === 'enabled') return true
      return fallback
    }
    const serializeComboRow = (row: Record<string, unknown>) => ({
      id: String(row.refidfromprojmodel ?? row.id ?? ''),
      refidfromprojmodel: String(row.refidfromprojmodel ?? row.id ?? ''),
      name: String(row.name || ''),
      kind: String(row.kind || 'chat'),
      strategy: String(row.strategy || 'round-robin'),
      models: safeJsonParse<unknown[]>(row.models, Array.isArray(row.models) ? (row.models as unknown[]) : []),
      projectId: row.projectId ? String(row.projectId) : null,
      isActive: normalizeComboActive(row.isActive, true),
      createdAt: String(row.createdAt || ''),
      updatedAt: String(row.updatedAt || ''),
    })
    if (pathname === '/api/combos' && method === 'GET') {
      const rows = (db.query('SELECT * FROM combos ORDER BY createdAt ASC').all() as Array<Record<string, unknown>>).map(
        serializeComboRow,
      )
      return json({ combos: rows })
    }
    if (pathname === '/api/combos' && method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
      const now = new Date().toISOString()
      const name = String(body.name || '').trim()
      if (!name) return json({ error: 'Combo name is required' }, 400)
      const id = String(body.id || `combo-${Date.now()}`).trim()
      const kind = String(body.kind || 'chat').trim()
      const strategy = String(body.strategy || 'round-robin').trim()
      const models = Array.isArray(body.models) ? body.models : safeJsonParse<unknown[]>(body.models, [])
      const projectId = resolveValidComboProjectId(body.projectId ?? body.websiteId ?? null)
      const isActive = normalizeComboActive(body.isActive, true) ? 1 : 0
      db.prepare(`
        INSERT OR REPLACE INTO combos (refidfromprojmodel, name, kind, strategy, models, createdAt, updatedAt, projectId, isActive)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, name, kind, strategy, JSON.stringify(models), now, now, projectId, isActive)
      const created = db.query('SELECT * FROM combos WHERE refidfromprojmodel = ?').get(id) as Record<string, unknown> | null
      const combo = created
        ? serializeComboRow(created)
        : { id, name, kind, strategy, models, projectId, isActive: isActive === 1, createdAt: now, updatedAt: now }
      return json({ ...combo, combo }, 201)
    }
    if (
      pathname.startsWith('/api/combos/') &&
      !pathname.endsWith('/reorder') &&
      !pathname.endsWith('/reconcile') &&
      !pathname.endsWith('/test-models')
    ) {
      const comboId = decodeURIComponent(pathname.slice('/api/combos/'.length))
      if (method === 'GET') {
        const row = db.query('SELECT * FROM combos WHERE refidfromprojmodel = ?').get(comboId) as Record<string, unknown> | null
        if (!row) return json({ error: 'Combo not found' }, 404)
        const combo = serializeComboRow(row)
        return json({ ...combo, combo })
      }
      if (method === 'PUT' || method === 'PATCH') {
        const existing = db.query('SELECT * FROM combos WHERE refidfromprojmodel = ?').get(comboId) as Record<string, unknown> | null
        if (!existing) return json({ error: 'Combo not found' }, 404)
        const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
        const now = new Date().toISOString()
        const name = body.name !== undefined ? String(body.name).trim() || String(existing.name) : String(existing.name)
        const kind = body.kind !== undefined ? String(body.kind).trim() || String(existing.kind || 'chat') : String(existing.kind || 'chat')
        const strategy =
          body.strategy !== undefined
            ? String(body.strategy).trim() || String(existing.strategy || 'round-robin')
            : String(existing.strategy || 'round-robin')
        const models =
          body.models !== undefined
            ? (Array.isArray(body.models) ? body.models : safeJsonParse<unknown[]>(body.models, []))
            : safeJsonParse<unknown[]>(existing.models, [])
        const projectId =
          body.projectId !== undefined || body.websiteId !== undefined
            ? resolveValidComboProjectId(body.projectId ?? body.websiteId)
            : resolveValidComboProjectId(existing.projectId)
        const isActiveBool = normalizeComboActive(
          body.isActive,
          normalizeComboActive(existing.isActive, true),
        )
        const isActiveInt = isActiveBool ? 1 : 0
        db.prepare(`
          UPDATE combos SET name = ?, kind = ?, strategy = ?, models = ?, updatedAt = ?, projectId = ?, isActive = ?
          WHERE refidfromprojmodel = ?
        `).run(name, kind, strategy, JSON.stringify(models), now, projectId, isActiveInt, comboId)
        const updated = db.query('SELECT * FROM combos WHERE refidfromprojmodel = ?').get(comboId) as Record<string, unknown> | null
        const combo = updated
          ? serializeComboRow(updated)
          : { id: comboId, refidfromprojmodel: comboId, name, kind, strategy, models, projectId, isActive: isActiveBool, updatedAt: now }
        return json({ ...combo, combo })
      }
      if (method === 'DELETE') {
        db.prepare('DELETE FROM combos WHERE refidfromprojmodel = ?').run(comboId)
        return json({ ok: true, id: comboId })
      }
    }

    // Persist all core resource collections in SQLite + WAL
    const collections = [
      { collection: 'connections', basePath: '/api/connections', itemKey: 'connection' },
      { collection: 'provider-nodes', basePath: '/api/provider-nodes', wrapKey: 'nodes', itemKey: 'node' },
      { collection: 'proxy-pools', basePath: '/api/proxy-pools', wrapKey: 'proxyPools', itemKey: 'proxyPool' },
      { collection: 'custom-models', basePath: '/api/models/custom', wrapKey: 'models', itemKey: 'model' },
      { collection: 'limits', basePath: '/api/limits', wrapKey: 'limits', itemKey: 'limit' },
      { collection: 'websites', basePath: '/api/websites', wrapKey: 'websites', itemKey: 'website' },
    ]
    for (const cfg of collections) {
      const res = await handleCollection(req, url, cfg)
      if (res) return res
    }

    // Auth Login / Logout / Status / Change Password (SQLite settings with Bun.password hashing & 30-min sessions)
    if (pathname === '/api/auth/login' && method === 'POST') {
      const clientKey = loginClientKey(req, server)
      const limit = loginLimitState(clientKey)
      if (limit.blocked) {
        return json(
          { error: `Too many failed login attempts. Try again in ${limit.retryAfter}s.` },
          429,
          { 'Retry-After': String(limit.retryAfter) },
        )
      }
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
        return false
      }

      const hasPassword = Boolean(storedHash || legacyPlain || envPlain)
      // A fresh install has no password. The login view handles this by asking
      // for a new password; a plain login must never succeed with any input.
      if (!hasPassword && !newPassword) {
        return json(
          { error: 'Admin password is not configured. Create one to continue.', requiresPasswordSetup: true },
          401,
        )
      }
      if (hasPassword && !(await verifyPw(password))) {
        recordLoginFailure(clientKey)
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
        // A password change invalidates every session issued for the old one.
        db.prepare('DELETE FROM settings WHERE key IN (?, ?)').run('authSessions', 'authSession')
      } else if (legacyPlain && password === legacyPlain) {
        const hashed = await Bun.password.hash(password)
        db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('adminPasswordHash', JSON.stringify(hashed))
        db.prepare('DELETE FROM settings WHERE key = ?').run('adminPassword')
      }

      const token = `sess-${crypto.randomUUID()}`
      const expiresAt = Date.now() + SESSION_TTL_MS
      clearLoginFailures(clientKey)
      writeAdminSessions(
        addSession(readAdminSessions(), { token, expiresAt, createdAt: Date.now() }, MAX_ADMIN_SESSIONS),
      )
      db.prepare('DELETE FROM settings WHERE key IN (?, ?)').run('authSession', 'authSessionToken')
      const secure = isHttpsRequest(req) ? '; Secure' : ''
      return json({ success: true, ok: true, authenticated: true, expiresAt }, 200, {
        'Set-Cookie': `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${SESSION_TTL_SECONDS}; HttpOnly; SameSite=Lax${secure}`,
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
      // Keep the caller's session, drop every other one.
      const current = requestSession(req)
      writeAdminSessions(current.valid ? readAdminSessions().filter((s) => s.token === current.token) : [])
      db.prepare('DELETE FROM settings WHERE key = ?').run('authSession')
      return json({ success: true, ok: true })
    }
    if (pathname === '/api/auth/logout' && method === 'POST') {
      const token = requestSession(req).token
      writeAdminSessions(removeSession(readAdminSessions(), token))
      db.prepare('DELETE FROM settings WHERE key IN (?, ?)').run('authSession', 'authSessionToken')
      const secure = isHttpsRequest(req) ? '; Secure' : ''
      return json({ ok: true, authenticated: false }, 200, {
        'Set-Cookie': `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`,
      })
    }
    if (pathname === '/api/auth/status') {
      const all = getAllSettings()
      const hasPassword = Boolean(all.adminPasswordHash || all.adminPassword || process.env.ADMIN_PASSWORD)
      const session = requestSession(req)
      const oidcConfigured = Boolean(String(all.oidcIssuerUrl || '').trim() && String(all.oidcClientId || '').trim())
      const samlConfigured = Boolean(
        String(all.samlEntryPoint || '').trim() &&
          String(all.samlIssuer || '').trim() &&
          String(all.samlCert || '').trim(),
      )
      const storedAuthMode = String(all.authMode || 'password')
      return json({
        authenticated: session.valid,
        requireLogin: Boolean(all.requireLogin),
        hasPassword,
        defaultPasswordActive: all.adminPasswordHash === DEFAULT_ADMIN_PASSWORD_HASH,
        authMode: ['oidc', 'saml', 'both', 'sso'].includes(storedAuthMode) ? storedAuthMode : 'password',
        ssoType: String(all.ssoType || 'oidc'),
        oidcConfigured,
        samlConfigured,
        oidcLoginLabel: String(all.oidcLoginLabel || 'Sign in with OIDC'),
        samlLoginLabel: String(all.samlLoginLabel || 'Sign in with SAML SSO'),
        sessionExpiresAt: session.expiresAt,
      })
    }

    // OIDC authorization-code flow with PKCE. The dashboard is a public
    // client, so no client secret is required; one is used if configured.
    if (pathname === '/api/auth/oidc/start' && method === 'GET') {
      const all = getAllSettings()
      const issuer = String(all.oidcIssuerUrl || '').trim()
      const clientId = String(all.oidcClientId || '').trim()
      if (!issuer || !clientId) {
        return new Response(null, { status: 302, headers: { Location: '/login?error=OIDC%20is%20not%20configured' } })
      }
      try {
        const discovery = await fetchOidcDiscovery(issuer)
        const authorizeEndpoint = String(discovery.authorization_endpoint || '')
        if (!authorizeEndpoint) throw new Error('OIDC provider has no authorization_endpoint')
        const state = Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString('base64url')
        const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString('base64url')
        const verifier = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url')
        const challenge = Buffer.from(
          await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)),
        ).toString('base64url')
        for (const [key, pending] of oidcPendingStates) {
          if (Date.now() - pending.createdAt > OIDC_PENDING_TTL_MS) oidcPendingStates.delete(key)
        }
        oidcPendingStates.set(state, { verifier, nonce, issuer, createdAt: Date.now() })
        const authorize = new URL(authorizeEndpoint)
        authorize.searchParams.set('client_id', clientId)
        authorize.searchParams.set('response_type', 'code')
        authorize.searchParams.set('redirect_uri', `${requestOrigin(req)}/api/auth/oidc/callback`)
        authorize.searchParams.set('scope', String(all.oidcScopes || 'openid profile email'))
        authorize.searchParams.set('state', state)
        authorize.searchParams.set('nonce', nonce)
        authorize.searchParams.set('code_challenge', challenge)
        authorize.searchParams.set('code_challenge_method', 'S256')
        return new Response(null, { status: 302, headers: { Location: authorize.toString() } })
      } catch (err) {
        const message = err instanceof Error ? err.message : 'OIDC start failed'
        return new Response(null, {
          status: 302,
          headers: { Location: `/login?error=${encodeURIComponent(message)}` },
        })
      }
    }

    if (pathname === '/api/auth/oidc/callback' && method === 'GET') {
      const state = String(url.searchParams.get('state') || '')
      const code = String(url.searchParams.get('code') || '')
      const providerError = String(url.searchParams.get('error') || '')
      const pending = oidcPendingStates.get(state)
      if (pending) oidcPendingStates.delete(state)
      const fail = (message: string) =>
        new Response(null, {
          status: 302,
          headers: { Location: `/login?error=${encodeURIComponent(message)}` },
        })
      if (providerError) return fail(providerError)
      if (!pending || Date.now() - pending.createdAt > OIDC_PENDING_TTL_MS) {
        return fail('OIDC session expired or state mismatch')
      }
      if (!code) return fail('Missing authorization code')
      const all = getAllSettings()
      const clientId = String(all.oidcClientId || '').trim()
      try {
        const discovery = await fetchOidcDiscovery(pending.issuer)
        const tokenEndpoint = String(discovery.token_endpoint || '')
        const jwksUri = String(discovery.jwks_uri || '')
        if (!tokenEndpoint || !jwksUri) throw new Error('OIDC provider is missing token or JWKS endpoint')
        const form = new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: `${requestOrigin(req)}/api/auth/oidc/callback`,
          client_id: clientId,
          code_verifier: pending.verifier,
        })
        const clientSecret = String(all.oidcClientSecret || '').trim()
        if (clientSecret) form.set('client_secret', clientSecret)
        const tokenRes = await fetch(tokenEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
          body: form.toString(),
          signal: AbortSignal.timeout(15_000),
        })
        const tokenPayload = (await tokenRes.json().catch(() => ({}))) as Record<string, unknown>
        if (!tokenRes.ok) {
          throw new Error(String((tokenPayload.error_description as string) || tokenPayload.error || `Token exchange failed (${tokenRes.status})`))
        }
        const idToken = String(tokenPayload.id_token || '')
        if (!idToken) throw new Error('OIDC provider did not return an id_token')
        const verified = await verifyIdToken(idToken, pending.issuer, clientId, pending.nonce, jwksUri)
        if (!verified.ok) throw new Error(verified.error || 'id_token verification failed')
        const claims = verified.claims || {}
        const email = String(claims.email || claims.preferred_username || claims.sub || '').toLowerCase()
        const allowed = Array.isArray(all.oidcAllowedEmails)
          ? all.oidcAllowedEmails.map((entry) => String(entry).trim().toLowerCase()).filter(Boolean)
          : []
        if (allowed.length > 0 && !allowed.includes(email)) {
          return fail('Your account is not allowed to sign in')
        }
        const cookie = issueAdminSessionCookie(req)
        return new Response(null, { status: 302, headers: { Location: '/dashboard', 'Set-Cookie': cookie } })
      } catch (err) {
        return fail(err instanceof Error ? err.message : 'OIDC login failed')
      }
    }

    // SAML requires XML signature validation; rather than accepting unverified
    // assertions we report clearly that this build cannot complete SAML login.
    if (pathname === '/api/auth/saml/start' && method === 'GET') {
      return new Response(null, {
        status: 302,
        headers: {
          Location:
            '/login?error=SAML%20SSO%20is%20not%20supported%20by%20this%20build%3B%20use%20OIDC%20or%20password',
        },
      })
    }

    // ── OAuth / credential import ─────────────────────────────────────────
    // The dashboard ships many OAuth buttons. Token import works for every
    // provider; the generic PKCE/auth-code/device flows additionally work
    // when the provider's OAuth endpoints are configured (settings
    // `oauthProviders.<id>` or a provider node's `oauth` object).
    if (pathname.startsWith('/api/oauth/')) {
      const oauthBody = method === 'POST' ? await readBody(req) : {}
      const oauthRest = pathname.slice('/api/oauth/'.length)
      const oauthParts = oauthRest.split('/')
      const oauthProvider = decodeURIComponent(oauthParts[0] || '')
      const oauthAction = oauthParts.slice(1).join('/')
      const cfg = await loadOAuthConfig(oauthProvider)
      const redirectUri = String(
        oauthBody.redirectUri || url.searchParams.get('redirect_uri') || cfg.redirectUri || '',
      ).trim()
      const oauthSessionWrite = (collection: string, id: string, data: Record<string, unknown>) => {
        const now = new Date().toISOString()
        db.prepare(
          'INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, 0, ?)',
        ).run(collection, id, JSON.stringify({ ...data, id, updatedAt: now }), now)
      }
      const oauthSessionRead = (collection: string, id: string): Record<string, unknown> | null => {
        const row = db
          .query('SELECT data FROM providers WHERE collection = ? AND id = ?')
          .get(collection, id) as { data: string } | null
        if (!row) return null
        try {
          return parseResourceData(row.data) as Record<string, unknown>
        } catch {
          return null
        }
      }
      const oauthSessionDelete = (collection: string, id: string) => {
        db.prepare('DELETE FROM providers WHERE collection = ? AND id = ?').run(collection, id)
      }

      if (oauthRest === 'pkce/authorize' && method === 'GET') {
        const provider = url.searchParams.get('provider') || ''
        const pCfg = await loadOAuthConfig(provider)
        const authorizeUrl = String(pCfg.authorizeUrl || '').trim()
        if (!authorizeUrl || !pCfg.clientId) {
          return json(
            {
              error:
                `OAuth is not configured for "${provider}". Set settings.oauthProviders["${provider}"] ` +
                'with authorizeUrl, tokenUrl and clientId, or import an access token instead.',
            },
            400,
          )
        }
        const pRedirect = String(
          url.searchParams.get('redirect_uri') || pCfg.redirectUri || 'http://localhost:20131/callback',
        )
        const codeVerifier = base64Url(randomBytes(48))
        const codeChallenge = base64Url(createHash('sha256').update(codeVerifier).digest())
        const state = base64Url(randomBytes(18))
        const authUrl = buildOAuthAuthorizeUrl(pCfg, {
          state,
          codeChallenge,
          redirectUri: pRedirect,
          clientId: url.searchParams.get('clientId') || undefined,
          baseUrl: url.searchParams.get('baseUrl') || undefined,
        })
        return json({ url: authUrl, authUrl, state, codeVerifier, codeChallenge, redirectUri: pRedirect })
      }
      if (oauthRest === 'pkce/exchange' && method === 'POST') {
        const provider = String(oauthBody.provider || '')
        const pCfg = await loadOAuthConfig(provider)
        return oauthExchange({
          provider,
          cfg: pCfg,
          body: oauthBody,
          redirectUri: String(oauthBody.redirectUri || pCfg.redirectUri || ''),
          usePkce: true,
        })
      }
      if (oauthRest === 'authcode/authorize' && method === 'GET') {
        const provider = url.searchParams.get('provider') || ''
        const pCfg = await loadOAuthConfig(provider)
        if (!pCfg.authorizeUrl || !pCfg.clientId) {
          return json({ error: `OAuth is not configured for "${provider}"` }, 400)
        }
        const pRedirect = String(url.searchParams.get('redirect_uri') || pCfg.redirectUri || '')
        const state = base64Url(randomBytes(18))
        const authUrl = buildOAuthAuthorizeUrl(pCfg, { state, redirectUri: pRedirect })
        return json({ url: authUrl, authUrl, state, redirectUri: pRedirect })
      }
      if (oauthRest === 'authcode/exchange' && method === 'POST') {
        const provider = String(oauthBody.provider || '')
        const pCfg = await loadOAuthConfig(provider)
        return oauthExchange({
          provider,
          cfg: pCfg,
          body: oauthBody,
          redirectUri: String(oauthBody.redirectUri || pCfg.redirectUri || ''),
          usePkce: false,
        })
      }
      if (oauthRest === 'device/start' && method === 'POST') {
        const provider = String(oauthBody.provider || '')
        const pCfg = await loadOAuthConfig(provider)
        const deviceUrl = String(pCfg.deviceAuthorizeUrl || '').trim()
        if (!deviceUrl || !pCfg.clientId) {
          return json(
            {
              error:
                `Device login is not configured for "${provider}". ` +
                'Set oauthProviders["' + provider + '"].deviceAuthorizeUrl and clientId.',
            },
            400,
          )
        }
        const form = new URLSearchParams({ client_id: String(pCfg.clientId) })
        if (pCfg.scopes) form.set('scope', String(pCfg.scopes))
        for (const [k, v] of Object.entries((pCfg.deviceParams as Record<string, unknown>) || {})) {
          form.set(k, String(v))
        }
        const res = await fetch(deviceUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
          body: form,
        })
        const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>
        if (!res.ok) {
          return json({ error: String(payload.error_description || payload.error || `Device authorize failed (${res.status})`) }, 400)
        }
        const verificationUri = String(
          payload.verification_uri || payload.verification_url || payload.verification_uri_complete || '',
        )
        return json({
          device_code: String(payload.device_code || ''),
          user_code: String(payload.user_code || ''),
          verification_uri: verificationUri,
          verification_uri_complete: String(payload.verification_uri_complete || verificationUri),
          expires_in: Number(payload.expires_in || 900),
          interval: Number(payload.interval || 5),
          session: {
            provider,
            tokenUrl: String(pCfg.tokenUrl || ''),
            clientId: String(pCfg.clientId || ''),
            region: String(oauthBody.region || pCfg.region || ''),
            authMethod: String(oauthBody.authMethod || ''),
          },
        })
      }
      if (oauthRest === 'device/poll' && method === 'POST') {
        const provider = String(oauthBody.provider || '')
        const pCfg = await loadOAuthConfig(provider)
        const session = (oauthBody.session && typeof oauthBody.session === 'object'
          ? oauthBody.session
          : {}) as Record<string, unknown>
        const tokenUrl = String(pCfg.tokenUrl || session.tokenUrl || '')
        if (!tokenUrl) return json({ status: 'error', error: `Token endpoint is not configured for "${provider}"` }, 400)
        const form = new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
          device_code: String(oauthBody.device_code || ''),
          client_id: String(pCfg.clientId || session.clientId || ''),
        })
        if (pCfg.clientSecret) form.set('client_secret', String(pCfg.clientSecret))
        const res = await fetch(tokenUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
          body: form,
        })
        const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>
        const errorCode = String(payload.error || '')
        if (errorCode === 'authorization_pending') return json({ status: 'pending', interval: 5 })
        if (errorCode === 'slow_down') return json({ status: 'pending', interval: Number(payload.interval || 10) })
        if (errorCode) {
          return json({ status: 'error', error: String(payload.error_description || errorCode) })
        }
        const accessToken = String(payload.access_token || '')
        if (!accessToken) return json({ status: 'error', error: 'Token endpoint returned no access token' })
        const connectionId = saveProviderConnection(provider, {
          name: String(oauthBody.name || `${provider} OAuth`),
          apiKey: accessToken,
          refreshToken: String(payload.refresh_token || ''),
          authType: 'oauth',
          providerSpecificData: {
            region: String(session.region || ''),
            authMethod: String(session.authMethod || ''),
            tokenType: String(payload.token_type || 'Bearer'),
            expiresAt: payload.expires_in ? Date.now() + Number(payload.expires_in) * 1000 : undefined,
          },
        })
        return json({ status: 'done', connectionId })
      }
      if (oauthAction === 'import' && method === 'POST') {
        const accessToken = String(oauthBody.accessToken || oauthBody.access_token || '').trim()
        const refreshToken = String(oauthBody.refreshToken || oauthBody.refresh_token || '').trim()
        if (!oauthProvider || (!accessToken && !refreshToken)) {
          return json({ error: 'provider and accessToken or refreshToken are required' }, 400)
        }
        const connectionId = saveProviderConnection(oauthProvider, {
          name: String(oauthBody.name || `${oauthProvider} OAuth`),
          apiKey: accessToken,
          refreshToken,
          authType: 'oauth',
          providerSpecificData: {
            ...(oauthBody.providerSpecificData as Record<string, unknown> | undefined),
            ...(oauthBody.machineId ? { machineId: String(oauthBody.machineId) } : {}),
            tokenType: 'Bearer',
          },
        })
        return json({ id: connectionId, connection: connectionId })
      }
      if (oauthAction === 'authorize' && method === 'GET') {
        if (!cfg.authorizeUrl || !cfg.clientId) {
          return json({ error: `OAuth is not configured for "${oauthProvider}"` }, 400)
        }
        const state = base64Url(randomBytes(18))
        const codeVerifier = base64Url(randomBytes(48))
        const codeChallenge = base64Url(createHash('sha256').update(codeVerifier).digest())
        const authUrl = buildOAuthAuthorizeUrl(cfg, {
          state,
          codeChallenge,
          redirectUri,
        })
        return json({ url: authUrl, authUrl, state, codeVerifier, redirectUri })
      }
      if (oauthAction === 'exchange' && method === 'POST') {
        return oauthExchange({
          provider: oauthProvider,
          cfg,
          body: oauthBody,
          redirectUri,
          usePkce: Boolean(oauthBody.codeVerifier),
        })
      }
      if (oauthAction === 'browser-login' && method === 'POST') {
        const meta = providerWebMeta(cfg, oauthProvider)
        if (!meta.loginUrl) return json({ error: `No login URL configured for "${oauthProvider}"` }, 400)
        const cookie = await captureBrowserCookies(meta, 180_000)
        if (!cookie) {
          return json(
            { error: 'Browser login timed out. Sign in in the opened browser, or paste the cookie manually.' },
            408,
          )
        }
        return json({ cookie, userToken: '' })
      }
      if (oauthAction === 'import-chrome' && method === 'POST') {
        const meta = providerWebMeta(cfg, oauthProvider)
        const cookie = await readChromeCookies(meta, String(oauthBody.profile || ''))
        if (!cookie) {
          return json({ error: 'No Chrome cookies found for this provider. Sign in to the site in Chrome first.' }, 404)
        }
        return json({ cookie, userToken: '', warning: 'Close Chrome before importing if the database is locked.' })
      }
      if (oauthAction === 'cookie' && method === 'POST') {
        const cookie = String(oauthBody.cookie || '').trim()
        if (!cookie) return json({ error: 'cookie is required' }, 400)
        saveProviderConnection(oauthProvider, {
          name: String(oauthBody.name || `${oauthProvider} Web`),
          apiKey: cookie,
          cookie,
          authType: 'cookie',
          providerSpecificData: { cookie },
        })
        return json({ success: true })
      }
      if (oauthAction === 'pat' && method === 'POST') {
        const token = String(oauthBody.token || '').trim()
        if (!token) return json({ error: 'token is required' }, 400)
        saveProviderConnection(oauthProvider, {
          name: String(oauthBody.name || `${oauthProvider} PAT`),
          apiKey: token,
          authType: 'apikey',
          baseUrl: String(oauthBody.baseUrl || ''),
        })
        return json({ success: true })
      }
      if (oauthAction === 'api-key' && method === 'POST') {
        const apiKey = String(oauthBody.apiKey || '').trim()
        if (!apiKey) return json({ error: 'apiKey is required' }, 400)
        const connectionId = saveProviderConnection(oauthProvider, {
          name: String(oauthBody.name || `${oauthProvider} API Key`),
          apiKey,
          authType: 'apikey',
          providerSpecificData: { region: String(oauthBody.region || '') },
        })
        return json({ success: true, id: connectionId })
      }
      if (oauthProvider === 'kiro' && oauthAction === 'import-cli-proxy' && method === 'POST') {
        let parsed: Record<string, unknown> = {}
        try {
          parsed = JSON.parse(String(oauthBody.json || '{}')) as Record<string, unknown>
        } catch {
          return json({ error: 'json is not valid JSON' }, 400)
        }
        const refreshToken = String(parsed.refreshToken || parsed.refresh_token || '').trim()
        if (!refreshToken) return json({ error: 'No refresh token in the payload' }, 400)
        const connectionId = saveProviderConnection('kiro', {
          name: 'Kiro CLI Proxy',
          refreshToken,
          authType: 'oauth',
          providerSpecificData: parsed,
        })
        return json({ success: true, id: connectionId })
      }
      if (oauthProvider === 'kiro' && oauthAction === 'auto-import' && method === 'GET') {
        return json({ found: false, error: 'No local Kiro login detected. Import a refresh token instead.' })
      }
      if (oauthProvider === 'kiro' && oauthAction === 'social-authorize' && method === 'GET') {
        const socialProvider = String(url.searchParams.get('provider') || '').toLowerCase()
        if (!['google', 'github'].includes(socialProvider)) {
          return json({ error: "Invalid provider. Use 'google' or 'github'" }, 400)
        }
        const response = await fetch(KIRO_SOCIAL.authorizeUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clientId: KIRO_SOCIAL.clientId,
            loginProvider: socialProvider === 'google' ? 'Google' : 'Github',
          }),
          signal: AbortSignal.timeout(20_000),
        })
        const text = await response.text()
        if (!response.ok) {
          return json({ error: `Device authorization failed: ${text.slice(0, 200)}` }, 502)
        }
        let data: Record<string, unknown> = {}
        try {
          data = JSON.parse(text) as Record<string, unknown>
        } catch {
          return json({ error: 'Kiro returned an invalid device-authorization response' }, 502)
        }
        return json({
          authUrl: String(data.verificationUriComplete || data.verificationUri || ''),
          deviceCode: String(data.deviceCode || ''),
          userCode: String(data.userCode || ''),
          expiresIn: Math.floor(Number(data.expiresInMilliseconds || 300000) / 1000),
          interval: Math.floor(Number(data.intervalInMilliseconds || 5000) / 1000),
          provider: socialProvider,
        })
      }
      if (oauthProvider === 'kiro' && oauthAction === 'social-exchange' && method === 'POST') {
        const deviceCode = String(oauthBody.deviceCode || '').trim()
        const socialProvider = String(oauthBody.provider || '').toLowerCase()
        const targetProvider = oauthBody.targetProvider === 'amazon-q' ? 'amazon-q' : 'kiro'
        if (!deviceCode || !['google', 'github'].includes(socialProvider)) {
          return json({ error: 'Missing deviceCode or provider' }, 400)
        }
        const response = await fetch(KIRO_SOCIAL.pollUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deviceCode, clientId: KIRO_SOCIAL.clientId }),
          signal: AbortSignal.timeout(20_000),
        })
        const data = (await response.json().catch(() => ({}))) as Record<string, unknown>
        const errorCode = String(data.error || '')
        if (!response.ok || errorCode === 'authorization_pending' || errorCode === 'slow_down') {
          return json({
            success: false,
            pending: true,
            error: String(data.error_description || data.error || 'Authorization pending'),
          })
        }
        if (errorCode) {
          return json(
            { success: false, pending: false, error: String(data.error_description || errorCode) },
            400,
          )
        }
        const accessToken = String(data.accessToken || data.access_token || '')
        if (!accessToken) return json({ success: false, pending: false, error: 'No access token returned' }, 502)
        const refreshToken = String(data.refreshToken || data.refresh_token || '')
        const email = emailFromJwt(accessToken)
        const connectionId = saveProviderConnection(targetProvider, {
          name: `${targetProvider} OAuth${email ? ` (${email})` : ''}`,
          apiKey: accessToken,
          refreshToken,
          authType: 'oauth',
          providerSpecificData: {
            authMethod: 'imported',
            provider: socialProvider,
            ...(data.profileArn ? { profileArn: String(data.profileArn) } : {}),
            ...(email ? { email } : {}),
          },
        })
        return json({ success: true, connection: { id: connectionId, provider: targetProvider, email } })
      }
      if (oauthProvider === 'freebuff' && oauthAction === 'initiate' && method === 'POST') {
        const deviceUrl = String(cfg.deviceAuthorizeUrl || cfg.authorizeUrl || '').trim()
        const clientId = String(cfg.clientId || '').trim()
        if (!deviceUrl || !clientId) {
          return json(
            {
              error:
                'Freebuff OAuth is not configured. Set settings.oauthProviders.freebuff with deviceAuthorizeUrl and clientId, or add an API key connection.',
              code: 'oauth_flow_not_configured',
            },
            400,
          )
        }
        const response = await fetch(deviceUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ clientId }),
          signal: AbortSignal.timeout(20_000),
        })
        const data = (await response.json().catch(() => ({}))) as Record<string, unknown>
        if (!response.ok) {
          return json(
            { error: String(data.error_description || data.error || `HTTP ${response.status}`) },
            502,
          )
        }
        const deviceCode = String(data.device_code || data.deviceCode || '')
        const fingerprintId = deviceCode || randomUUID()
        const expiresAt = new Date(
          Date.now() + Number(data.expires_in || data.expiresIn || 300) * 1000,
        ).toISOString()
        oauthSessionWrite('oauth-device-sessions', fingerprintId, {
          provider: 'freebuff',
          deviceCode,
          clientId,
          tokenUrl: String(cfg.tokenUrl || ''),
          expiresAt,
        })
        return json({
          loginUrl: String(
            data.verification_uri_complete ||
              data.verificationUriComplete ||
              data.verification_uri ||
              data.verificationUri ||
              '',
          ),
          authCode: String(data.user_code || data.userCode || ''),
          fingerprintId,
          fingerprintHash: createHash('sha256').update(fingerprintId).digest('hex'),
          expiresAt,
        })
      }
      if (oauthProvider === 'freebuff' && oauthAction === 'poll' && method === 'POST') {
        const fingerprintId = String(oauthBody.fingerprintId || '').trim()
        const session = fingerprintId ? oauthSessionRead('oauth-device-sessions', fingerprintId) : null
        if (!session) return json({ status: 'expired' })
        if (Date.parse(String(session.expiresAt || '')) <= Date.now()) {
          oauthSessionDelete('oauth-device-sessions', fingerprintId)
          return json({ status: 'expired' })
        }
        const tokenUrl = String(session.tokenUrl || '')
        if (!tokenUrl) {
          return json({ status: 'pending', error: 'tokenUrl is not configured for freebuff' }, 400)
        }
        const response = await fetch(tokenUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            client_id: session.clientId,
            device_code: session.deviceCode,
            grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
          }),
          signal: AbortSignal.timeout(20_000),
        })
        const data = (await response.json().catch(() => ({}))) as Record<string, unknown>
        const accessToken = String(data.access_token || data.accessToken || '')
        if (!accessToken) {
          const code = String(data.error || '')
          if (code === 'authorization_pending' || code === 'slow_down') return json({ status: 'pending' })
          oauthSessionDelete('oauth-device-sessions', fingerprintId)
          return json({ status: 'expired' })
        }
        const connectionId = saveProviderConnection('freebuff', {
          name: 'Freebuff OAuth',
          apiKey: accessToken,
          refreshToken: String(data.refresh_token || data.refreshToken || ''),
          authType: 'oauth',
          providerSpecificData: { authMethod: 'imported', sessionStatus: 'active' },
        })
        oauthSessionDelete('oauth-device-sessions', fingerprintId)
        return json({ status: 'authorized', connectionId })
      }
      if (oauthProvider === 'freebuff' && oauthAction === 'session' && method === 'GET') {
        const requestedId = String(url.searchParams.get('connectionId') || '').trim()
        const conns = await ensureSeeded('connections')
        const conn = requestedId
          ? conns.find((c) => String(c.id || '') === requestedId)
          : conns.find((c) => String(c.provider || '').toLowerCase() === 'freebuff')
        if (!conn) return json({ status: 'none' })
        const psd =
          conn.providerSpecificData && typeof conn.providerSpecificData === 'object'
            ? (conn.providerSpecificData as Record<string, unknown>)
            : {}
        return json({
          status: String(psd.sessionStatus || psd.status || 'active'),
          connectionId: String(conn.id || ''),
          connectionName: String(conn.name || ''),
          currentModel: String(psd.currentModel || conn.defaultModel || ''),
          ...(psd.instanceId ? { instanceId: String(psd.instanceId) } : {}),
          ...(psd.expiresAt ? { expiresAt: String(psd.expiresAt) } : {}),
        })
      }
      if (oauthProvider === 'freebuff' && oauthAction === 'session/switch' && method === 'POST') {
        const model = String(oauthBody.model || '').trim()
        if (!model) return json({ error: 'model is required' }, 400)
        const requestedId = String(oauthBody.connectionId || '').trim()
        const conns = await ensureSeeded('connections')
        const conn = requestedId
          ? conns.find((c) => String(c.id || '') === requestedId)
          : conns.find((c) => String(c.provider || '').toLowerCase() === 'freebuff')
        if (!conn) return json({ error: 'No freebuff connection found' }, 404)
        const psd =
          conn.providerSpecificData && typeof conn.providerSpecificData === 'object'
            ? (conn.providerSpecificData as Record<string, unknown>)
            : {}
        const now = new Date().toISOString()
        const updated = {
          ...conn,
          providerSpecificData: { ...psd, currentModel: model, sessionStatus: 'active', updatedAt: now },
          updatedAt: now,
        }
        db.prepare(
          'INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)',
        ).run('connections', String(conn.id), JSON.stringify(updated), Number(conn.sortOrder) || 0, now)
        return json({
          status: 'active',
          currentModel: model,
          switched: String(psd.currentModel || '') !== model,
        })
      }
      if (oauthProvider === 'free-pi' && oauthAction === 'consent' && method === 'GET') {
        return json({
          provider: 'free-pi',
          version: '1',
          text: 'Sign in with GitHub. The gateway stores the resulting token only for your own connection.',
        })
      }
      if (oauthProvider === 'free-pi' && oauthAction === 'initiate' && method === 'POST') {
        if (oauthBody.consentAccepted !== true || String(oauthBody.consentVersion || '') !== '1') {
          return json({ error: 'Consent is required before sign-in' }, 400)
        }
        const clientId = String(cfg.clientId || process.env.FREE_PI_GITHUB_CLIENT_ID || '').trim()
        if (!clientId) {
          return json(
            {
              error:
                'free-pi GitHub client id is not configured. Set settings.oauthProviders["free-pi"].clientId or FREE_PI_GITHUB_CLIENT_ID.',
              code: 'oauth_flow_not_configured',
            },
            400,
          )
        }
        const response = await fetch('https://github.com/login/device/code', {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({ client_id: clientId, scope: 'read:user' }),
          signal: AbortSignal.timeout(20_000),
        })
        const data = (await response.json().catch(() => ({}))) as Record<string, unknown>
        if (!response.ok || !data.device_code) {
          return json(
            { error: String(data.error_description || data.error || `GitHub HTTP ${response.status}`) },
            502,
          )
        }
        const sessionId = randomUUID()
        oauthSessionWrite('oauth-device-sessions', sessionId, {
          provider: 'free-pi',
          deviceCode: String(data.device_code),
          clientId,
          interval: Number(data.interval || 5),
          expiresAt: new Date(Date.now() + Number(data.expires_in || 900) * 1000).toISOString(),
          consentVersion: '1',
        })
        return json({
          sessionId,
          userCode: String(data.user_code || ''),
          verificationUri: String(data.verification_uri || ''),
          ...(data.verification_uri_complete
            ? { verificationUriComplete: String(data.verification_uri_complete) }
            : {}),
          interval: Number(data.interval || 5),
          expiresIn: Number(data.expires_in || 900),
          consentVersion: '1',
        })
      }
      if (oauthProvider === 'free-pi' && oauthAction === 'poll' && method === 'POST') {
        const sessionId = String(oauthBody.sessionId || '').trim()
        const session = sessionId ? oauthSessionRead('oauth-device-sessions', sessionId) : null
        if (!session) return json({ status: 'expired', message: 'Sign-in session not found' })
        if (Date.parse(String(session.expiresAt || '')) <= Date.now()) {
          oauthSessionDelete('oauth-device-sessions', sessionId)
          return json({ status: 'expired', message: 'Sign-in session expired' })
        }
        const response = await fetch('https://github.com/login/oauth/access_token', {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({
            client_id: session.clientId,
            device_code: session.deviceCode,
            grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
          }),
          signal: AbortSignal.timeout(20_000),
        })
        const data = (await response.json().catch(() => ({}))) as Record<string, unknown>
        const accessToken = String(data.access_token || '')
        if (!accessToken) {
          const code = String(data.error || '')
          if (code === 'authorization_pending') {
            return json({ status: 'pending', retryAfter: Number(session.interval || 5) })
          }
          if (code === 'slow_down') {
            return json({ status: 'pending', retryAfter: Number(session.interval || 5) + 5 })
          }
          oauthSessionDelete('oauth-device-sessions', sessionId)
          return json({
            status: 'expired',
            message: String(data.error_description || code || 'GitHub sign-in failed'),
          })
        }
        const connectionId = saveProviderConnection('free-pi', {
          name: 'Free Pi OAuth',
          apiKey: accessToken,
          authType: 'oauth',
          providerSpecificData: { authMethod: 'imported', provider: 'github' },
        })
        oauthSessionWrite('free-pi-sessions', connectionId, { connectionId, authorizedAt: new Date().toISOString() })
        oauthSessionDelete('oauth-device-sessions', sessionId)
        return json({ status: 'authorized', connectionId })
      }
      if (oauthProvider === 'free-pi' && oauthAction === 'session/reset' && method === 'POST') {
        const connectionId = String(oauthBody.connectionId || '').trim()
        if (!connectionId) return json({ error: 'connectionId is required' }, 400)
        oauthSessionDelete('free-pi-sessions', connectionId)
        return json({ released: true })
      }
      if (oauthProvider === 'cursor' && oauthAction === 'auto-import' && method === 'GET') {
        return json({ success: false, error: 'No local Cursor login detected. Import a token instead.' })
      }
      if (oauthAction === 'lease-status' && method === 'GET') {
        return json({ found: false, message: 'MiniMax lease auth needs the desktop app; import a token instead.' })
      }
      if (oauthAction === 'lease-connect' && method === 'POST') {
        return json({ success: false, error: 'MiniMax lease auth needs the desktop app; import a token instead.' }, 400)
      }
      if (oauthAction === 'consent' && method === 'GET') {
        return json({ provider: oauthProvider, version: '1', text: 'Import a token or configure OAuth endpoints to connect this provider.' })
      }
      if (oauthAction === 'session/reset' && method === 'POST') {
        return json({ released: true })
      }
      if (oauthProvider === 'codex' && oauthAction === 'start-proxy' && method === 'GET') {
        const started = await startCodexLoopback({
          state: url.searchParams.get('state') || '',
          codeVerifier: url.searchParams.get('code_verifier') || '',
          redirectUri: url.searchParams.get('redirect_uri') || '',
          name: url.searchParams.get('name') || 'Codex',
        })
        return json(started)
      }
      if (oauthProvider === 'codex' && oauthAction === 'poll-status' && method === 'GET') {
        return json(codexLoopbackStatus(url.searchParams.get('state') || ''))
      }
      if (oauthProvider === 'codex' && oauthAction === 'stop-proxy' && method === 'POST') {
        stopCodexLoopback()
        return json({ success: true })
      }
      // Provider-specific flows that need private endpoints the gateway does
      // not ship. Say so instead of pretending the button worked.
      return json(
        {
          error:
            `The "${oauthProvider}/${oauthAction}" flow needs provider-specific endpoints. ` +
            'Use token import, or configure oauthProviders for this provider.',
          code: 'oauth_flow_not_configured',
        },
        501,
      )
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
      const probe = await probeProviderConnection(
        baseUrl,
        apiKey,
        (node?.customHeaders as Record<string, string>) || undefined,
        String(conn?.provider || node?.id || id),
        { node: node ?? null, conn: conn ?? null },
      )
      return json({
        valid: probe.valid,
        id,
        latencyMs: probe.latencyMs,
        statusCode: probe.statusCode,
        modelCount: probe.modelCount,
        ...(probe.response ? { response: probe.response } : {}),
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
      let changelog = ''
      for (const candidate of ['CHANGELOG.md', 'changelog.md', path.join('web', 'CHANGELOG.md')]) {
        try {
          const text = readFileSync(path.resolve(process.cwd(), candidate), 'utf8').trim()
          if (text) {
            changelog = text
            break
          }
        } catch {
          // Try the next location.
        }
      }
      if (!changelog) {
        try {
          changelog = execFileSync('git', ['log', '--pretty=format:- %h %s', '-25'], {
            cwd: process.cwd(),
            encoding: 'utf8',
            timeout: 3000,
            stdio: ['ignore', 'pipe', 'ignore'],
          }).trim()
        } catch {
          changelog = ''
        }
      }
      if (!changelog) changelog = '- SQLite + WAL persistence enabled for all routes.'
      return json({ changelog: `# FinalRouter ${APP_VERSION}\n\n${changelog}\n` })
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
        .query('SELECT data FROM providers WHERE collection = ? ORDER BY updatedAt DESC LIMIT ?')
        .all('guardrail-logs', limit) as Array<{ data: string }>
      return json(rows.map((r) => parseResourceData(r.data)))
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
    if (pathname === '/api/models/health/run' && method === 'POST') {
      const result = await runModelHealthCheck()
      return json({ ok: true, ...result, running: modelHealthRunning })
    }
    if (pathname === '/api/models/health') {
      const all = getAllSettings()
      const storedConfig = (all.modelHealthConfig as Record<string, unknown>) || {}
      const config = {
        enabled: storedConfig.enabled === true,
        intervalMin: Math.max(1, Number(storedConfig.intervalMin) || 60),
        threshold: Math.max(1, Number(storedConfig.threshold) || 3),
        scope: storedConfig.scope === 'failed' ? 'failed' : 'history',
        autoEnable: storedConfig.autoEnable === true,
      }
      if (method === 'PUT' || method === 'PATCH' || method === 'POST') {
        const body = await readBody(req)
        const next = { ...config, ...body }
        db.prepare(
          'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        ).run('modelHealthConfig', JSON.stringify(next))
        applyModelHealthScheduler()
        return json({ status: 'ok', config: next })
      }
      const failures = (all.modelsHealthFailures as Record<string, unknown>) || {}
      const audit = (
        db
          .query('SELECT data FROM providers WHERE collection = ? ORDER BY updatedAt DESC LIMIT 200')
          .all('model-health-audit') as Array<{ data: string }>
      ).map((row) => parseResourceData(row.data))
      return json({ config, audit, failures, running: modelHealthRunning })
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
        try {
          cachedProviderCatalog = loadProviderCatalog()
        } catch (error) {
          return json(
            { error: error instanceof Error ? error.message : 'Provider catalog unavailable' },
            500,
          )
        }
      }
      const raw = cachedProviderCatalog as {
        sections?: Array<{ providers?: Array<Record<string, unknown>> } & Record<string, unknown>>
        noAuth?: Array<Record<string, unknown>>
        [key: string]: unknown
      }
      const baseUrls = providerBaseUrlMap()
      const withBaseUrl = (provider: Record<string, unknown>) => {
        const baseUrl = baseUrls[String(provider.id || '').toLowerCase()]
        return baseUrl ? { ...provider, baseUrl } : provider
      }
      return json({
        ...raw,
        sections: (raw.sections || []).map((section) => ({
          ...section,
          providers: (section.providers || []).map(withBaseUrl),
        })),
        noAuth: (raw.noAuth || []).map(withBaseUrl),
      })
    }
    if (pathname === '/api/providers' && method === 'GET') {
      const conns = await ensureSeeded('connections')
      const nodes = await ensureSeeded('provider-nodes')
      return json({ connections: conns, nodes })
    }
    if (pathname === '/api/providers/validate' && method === 'POST') {
      const body = await readBody(req)
      const apiKey = String(body.apiKey || '').trim()
      const provider = String(body.provider || '').trim()
      const conns = await ensureSeeded('connections')
      const nodes = await ensureSeeded('provider-nodes')
      const conn = conns.find(
        (c) => String(c.id || '') === provider || String(c.provider || '').toLowerCase() === provider.toLowerCase(),
      )
      const node = nodes.find(
        (n) => String(n.id || '') === provider || String(n.prefix || '').toLowerCase() === provider.toLowerCase(),
      )
      const baseUrl = String(body.baseUrl || conn?.baseUrl || node?.baseUrl || '').trim()
      if (!baseUrl) {
        return json({
          supported: true,
          valid: apiKey.length > 0,
          provider,
          error: apiKey.length > 0 ? 'no_base_url' : 'missing_api_key',
        })
      }
      const probe = await probeProviderConnection(
        baseUrl,
        apiKey || String(conn?.apiKey || node?.apiKey || ''),
        (node?.customHeaders as Record<string, string>) || undefined,
        String(conn?.provider || node?.id || provider),
        { node: node ?? null, conn: conn ?? null },
      )
      return json({ supported: true, provider, ...probe })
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
          { node: node ?? null, conn: conn ?? null },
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
    const webCredentialMatch = pathname.match(/^\/api\/providers\/([^/]+)\/(browser-login|import-chrome)$/)
    if (webCredentialMatch && method === 'POST') {
      const provider = decodeURIComponent(webCredentialMatch[1])
      const action = webCredentialMatch[2]
      const cfg = await loadOAuthConfig(provider)
      const meta = providerWebMeta(cfg, provider)
      const body = await readBody(req)
      if (action === 'browser-login') {
        const cookie = await captureBrowserCookies(meta, 180_000)
        if (!cookie) {
          return json(
            { error: 'Browser login timed out. Sign in in the opened browser, or paste the cookie manually.' },
            408,
          )
        }
        return json({ cookie, userToken: '' })
      }
      const cookie = await readChromeCookies(meta, String(body.profile || ''))
      if (!cookie) {
        return json({ error: 'No Chrome cookies found for this provider. Sign in to the site in Chrome first.' }, 404)
      }
      return json({ cookie, userToken: '', warning: 'Close Chrome before importing if the database is locked.' })
    }
    const renewDeepseekMatch = pathname.match(/^\/api\/connections\/([^/]+)\/renew-deepseek$/)
    if (renewDeepseekMatch && method === 'POST') {
      const connId = decodeURIComponent(renewDeepseekMatch[1])
      const row = db
        .query("SELECT id, data FROM providers WHERE collection = 'connections' AND id = ?")
        .get(connId) as { id: string; data: string } | null
      if (!row) return json({ error: 'connection not found' }, 404)
      const meta = providerWebMeta(await loadOAuthConfig('deepseek-web'), 'deepseek-web')
      const cookie = await captureBrowserCookies(meta, 180_000)
      if (!cookie) return json({ renewed: false, error: 'Sign-in timed out' }, 408)
      let parsed: Record<string, unknown> = {}
      try {
        parsed = parseResourceData(row.data) as Record<string, unknown>
      } catch {
        parsed = {}
      }
      const updated = {
        ...parsed,
        cookie,
        apiKey: cookie,
        authType: 'cookie',
        providerSpecificData: { ...(parsed.providerSpecificData as Record<string, unknown> | undefined), cookie },
        updatedAt: new Date().toISOString(),
      }
      db.prepare(
        "UPDATE providers SET data = ?, updatedAt = ? WHERE collection = 'connections' AND id = ?",
      ).run(JSON.stringify(updated), updated.updatedAt, connId)
      return json({ renewed: true })
    }
    if (pathname === '/api/models/caps' && method === 'GET') {
      const curation = readPipeModels()
      return json({ ok: true, caps: curation })
    }
    if (pathname === '/api/models/sync' && method === 'POST') {
      const providerFilter = String(url.searchParams.get('provider') || 'all')
      const nodes = await ensureSeeded('provider-nodes')
      const all = getAllSettings()
      const disabled = { ...((all.disabledModels as Record<string, string[]>) || {}) }
      const meta = { ...((all.modelsMeta as Record<string, unknown>) || {}) }
      const updateNode = db.prepare(
        'UPDATE providers SET data = ?, updatedAt = ? WHERE collection = ? AND id = ?',
      )
      let synced = 0
      let failed = 0
      let revived = 0
      for (const n of nodes) {
        const nodeId = String(n.id || '')
        const nodePrefix = String(n.prefix || '')
        if (
          providerFilter !== 'all' &&
          nodeId !== providerFilter &&
          nodePrefix.toLowerCase() !== providerFilter.toLowerCase()
        ) {
          continue
        }
        const baseUrl = String(n.baseUrl || '').trim()
        if (!baseUrl) continue
        const probe = await probeUpstreamModelsLive(
          baseUrl,
          String(n.apiKey || ''),
          (n.customHeaders as Record<string, string>) || undefined,
          nodeId,
          { node: n, conn: null },
        )
        if (probe.error) {
          failed++
          continue
        }
        synced++
        const nextIds = probe.models.map(String)
        const nextSet = new Set(nextIds)
        const disabledForNode = Array.isArray(disabled[nodeId]) ? disabled[nodeId].map(String) : []
        const revivedIds = disabledForNode.filter((model) => nextSet.has(model))
        if (revivedIds.length > 0) {
          revived += revivedIds.length
          const remaining = disabledForNode.filter((model) => !nextSet.has(model))
          if (remaining.length > 0) disabled[nodeId] = remaining
          else delete disabled[nodeId]
        }
        for (const detail of probe.modelDetails) meta[`${nodeId}/${detail.id}`] = detail
        const updatedAt = new Date().toISOString()
        updateNode.run(
          JSON.stringify({ ...n, modelIds: nextIds, updatedAt }),
          updatedAt,
          'provider-nodes',
          nodeId,
        )
      }
      putSetting('disabledModels', disabled)
      putSetting('modelsMeta', meta)
      return json({ success: true, provider: providerFilter, synced, failed, revived })
    }
    if (pathname === '/api/tags') {
      const auth = req.headers.get('authorization') || ''
      const rawKey = auth.startsWith('Bearer ') ? auth.slice(7).trim() : auth.trim()
      const keyRow = rawKey ? findApiKeyRow(rawKey) : null
      if (rawKey && !keyRow) {
        return json({ error: 'Invalid API key' }, 401, { 'X-Status': 'invalid_api_key' })
      }
      if (keyRow && keyRow.isActive === 0) {
        return json({ error: 'API key is disabled' }, 401, { 'X-Status': 'key_disabled' })
      }
      const sessionOk = requestSession(req).valid
      if (!rawKey && !sessionOk && Boolean(getAllSettings().requireLogin)) {
        return json({ error: 'API key required' }, 401, { 'X-Status': 'api_key_required' })
      }
      const tagUser = keyRow?.userId
        ? (db.query('SELECT * FROM users WHERE id = ?').get(String(keyRow.userId)) as Record<string, unknown> | null)
        : null
      if (isExpiredTimestamp(keyRow?.expiresAt)) {
        return json({ error: 'API key expired' }, 401, { 'X-Status': 'key_expired' })
      }
      const tagUserPlanSetup = safeJsonParse<Record<string, unknown> | null>(tagUser?.planSetup, null)
      if (isExpiredTimestamp(tagUserPlanSetup?.expiresAt)) {
        return json({ error: 'Plan expired' }, 403, { 'X-Status': 'plan_expired' })
      }
      const [nodes, combos] = await Promise.all([
        ensureSeeded('provider-nodes'),
        ensureSeeded('combos'),
      ])
      const curation = readPipeModels()
      const names = new Set<string>()
      for (const m of curation) {
        const original = String(m.originalModelId || '').trim()
        const provider = String(m.providerId || '').trim()
        const showId = String(m.forShowModelId || '').trim()
        const showName = String(m.forShowModelName || '').trim()
        if (original) names.add(original)
        if (showId) names.add(showId)
        if (showName) names.add(showName)
        if (provider && original) names.add(`${provider}/${original}`)
      }
      for (const n of nodes) {
        for (const id of Array.isArray(n.modelIds) ? n.modelIds : []) {
          if (String(id || '').trim()) names.add(String(id))
        }
      }
      for (const c of combos) {
        if (c.name && c.isActive !== false && c.isActive !== 0) names.add(String(c.name))
      }
      // Ollama clients see the same catalog as /v1/models: a key's plan, user
      // and per-key allow-lists must narrow this list too, otherwise a user
      // could discover models the proxy would reject anyway.
      if (keyRow) {
        const catalog = await resolveClientModelCatalog(req)
        if (!catalog.ok) return catalog.response
        const visible = new Set<string>()
        for (const entry of catalog.models) {
          const id = String(entry.id || '').trim().toLowerCase()
          if (!id) continue
          visible.add(id)
          const providerId = String(entry.providerId || '').trim().toLowerCase()
          if (providerId) visible.add(`${providerId}/${id}`)
        }
        const comboNames = new Set(
          combos
            .filter((c) => c.name && c.isActive !== false && c.isActive !== 0)
            .map((c) => String(c.name).trim().toLowerCase()),
        )
        for (const name of Array.from(names)) {
          const lower = name.toLowerCase()
          if (!visible.has(lower) && !comboNames.has(lower)) names.delete(name)
        }
      }
      const all = getAllSettings()
      return json({
        models: Array.from(names)
          .sort()
          .map((name) => ({
            name,
            model: name,
            modified_at: new Date(0).toISOString(),
            size: 0,
            digest: '',
            details: { format: 'gateway', family: 'gateway', parameter_size: '', quantization_level: '' },
          })),
        // Kept for the old dashboard callers that read settings tags.
        tags: (all.tags as unknown[]) || [],
      })
    }
    const comboSmartMatch = pathname.match(/^\/api\/combos\/([^/]+)\/smart\/(preview|load)$/)
    if (comboSmartMatch && method === 'POST') {
      const comboId = decodeURIComponent(comboSmartMatch[1])
      const action = comboSmartMatch[2]
      const combos = await ensureSeeded('combos')
      const combo = combos.find((c) => String(c.id || '') === comboId)
      if (!combo) return json({ error: 'Combo not found' }, 404)
      const body = await readBody(req)
      const matchRules = Array.isArray(body.matchRules)
        ? (body.matchRules as Array<Record<string, unknown>>)
        : (() => {
            try {
              const parsed = JSON.parse(String(combo.matchRules || '[]'))
              return Array.isArray(parsed) ? (parsed as Array<Record<string, unknown>>) : []
            } catch {
              return []
            }
          })()
      let existingModels: string[] = []
      try {
        const parsed = JSON.parse(String(combo.models || '[]'))
        existingModels = Array.isArray(parsed) ? parsed.map(String) : []
      } catch {
        existingModels = []
      }
      const candidates = listKnownModelIds()
      const result = applySmartRules(existingModels, matchRules, candidates)
      if (action === 'preview') {
        return json({
          combo: comboId,
          candidates: candidates.length,
          models: result.models,
          added: result.added,
          removed: result.removed,
          rules: result.rules,
        })
      }
      const now = new Date().toISOString()
      const changed =
        result.added.length > 0 ||
        result.removed.length > 0 ||
        JSON.stringify(matchRules) !== String(combo.matchRules || '[]')
      const updated = {
        ...combo,
        models: JSON.stringify(result.models),
        matchRules: JSON.stringify(matchRules),
        autoMembers: result.models,
        updatedAt: now,
      }
      db.prepare(
        'INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)',
      ).run('combos', comboId, JSON.stringify(updated), Number(combo.sortOrder) || 0, now)
      return json({
        combo: comboId,
        added: result.added,
        removed: result.removed,
        models: result.models,
        changed,
      })
    }
    if (pathname === '/api/combos/reconcile' && method === 'POST') {
      const idFilter = String(url.searchParams.get('id') || '').trim()
      const combos = await ensureSeeded('combos')
      const candidates = listKnownModelIds()
      const now = new Date().toISOString()
      const upsert = db.prepare(
        'INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)',
      )
      let reconciled = 0
      const addedAll = new Set<string>()
      const removedAll = new Set<string>()
      for (const combo of combos) {
        if (idFilter && String(combo.id || '') !== idFilter) continue
        let rules: Array<Record<string, unknown>> = []
        try {
          const parsed = JSON.parse(String(combo.matchRules || '[]'))
          rules = Array.isArray(parsed) ? (parsed as Array<Record<string, unknown>>) : []
        } catch {
          rules = []
        }
        if (rules.length === 0) continue
        let existing: string[] = []
        try {
          const parsed = JSON.parse(String(combo.models || '[]'))
          existing = Array.isArray(parsed) ? parsed.map(String) : []
        } catch {
          existing = []
        }
        const result = applySmartRules(existing, rules, candidates)
        if (result.added.length === 0 && result.removed.length === 0) continue
        upsert.run(
          'combos',
          String(combo.id),
          JSON.stringify({
            ...combo,
            models: JSON.stringify(result.models),
            autoMembers: result.models,
            updatedAt: now,
          }),
          Number(combo.sortOrder) || 0,
          now,
        )
        reconciled += 1
        result.added.forEach((m) => addedAll.add(m))
        result.removed.forEach((m) => removedAll.add(m))
      }
      return json({
        status: 'ok',
        ok: true,
        reconciled,
        added: Array.from(addedAll),
        removed: Array.from(removedAll),
      })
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
          return {
            model: full,
            ok: r.ok,
            latencyMs: r.latencyMs,
            status: r.status,
            ...(r.response ? { response: r.response } : {}),
            ...(r.error ? { error: r.error } : {}),
          }
        }),
      )
      const alive = results.filter((r) => r.ok).length
      return json({ comboId: id, summary: { total: results.length, alive, dead: results.length - alive }, results })
    }
    if (pathname === '/api/proxy-pools/vercel-deploy' && method === 'POST') {
      const body = await readBody(req)
      const token = String(body.vercelToken || body.token || '').trim()
      const projectName =
        String(body.projectName || 'finalrouter-relay')
          .trim()
          .replace(/[^a-zA-Z0-9-_]/g, '-') || 'finalrouter-relay'
      if (!token) return json({ success: false, error: 'vercelToken is required' }, 400)
      const relayAuth = randomBytes(24).toString('hex')
      try {
        const deployRes = await fetch('https://api.vercel.com/v13/deployments', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: projectName,
            files: [
              { file: 'api/relay.js', data: buildRelayScript('vercel', relayAuth) },
              { file: 'package.json', data: JSON.stringify({ name: projectName, version: '1.0.0' }) },
              { file: 'vercel.json', data: JSON.stringify({ rewrites: [{ source: '/(.*)', destination: '/api/relay' }] }) },
            ],
            projectSettings: { framework: null },
            target: 'production',
          }),
          signal: AbortSignal.timeout(60_000),
        })
        const deploy = (await deployRes.json().catch(() => ({}))) as Record<string, unknown>
        if (!deployRes.ok) {
          return json(
            {
              success: false,
              error: `Vercel deployment failed: ${String(
                (deploy.error as Record<string, unknown> | undefined)?.message || `HTTP ${deployRes.status}`,
              )}`,
            },
            deployRes.status,
          )
        }
        const deployUrl = String(deploy.url || '')
        const deploymentId = String(deploy.id || '')
        if (!deployUrl || !deploymentId) return json({ success: false, error: 'Vercel returned no deployment URL' }, 502)
        let ready = false
        for (let attempt = 0; attempt < 40; attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, 3000))
          const poll = await fetch(`https://api.vercel.com/v13/deployments/${deploymentId}`, {
            headers: { Authorization: `Bearer ${token}` },
          })
          if (!poll.ok) continue
          const state = (await poll.json()) as { readyState?: string }
          if (state.readyState === 'READY') {
            ready = true
            break
          }
          if (state.readyState === 'ERROR') break
        }
        if (!ready) {
          return json({ success: false, error: 'Vercel deployment did not reach READY in time' }, 504)
        }
        const poolProxyId = saveRelayProxyPool(`Vercel Relay (${projectName})`, 'vercel', deployUrl, relayAuth)
        return json({
          success: true,
          proxyUrl: `https://${deployUrl}`,
          relayUrl: `https://${deployUrl}`,
          deployUrl: `https://${deployUrl}`,
          poolProxyId,
        })
      } catch (error) {
        return json({ success: false, error: error instanceof Error ? error.message : String(error) }, 502)
      }
    }
    if (pathname === '/api/proxy-pools/cloudflare-deploy' && method === 'POST') {
      const body = await readBody(req)
      const accountId = String(body.accountId || '').trim()
      const apiToken = String(body.apiToken || '').trim()
      const projectName =
        String(body.projectName || 'finalrouter-relay')
          .trim()
          .replace(/[^a-zA-Z0-9-_]/g, '-') || 'finalrouter-relay'
      if (!accountId || !apiToken) {
        return json({ success: false, error: 'accountId and apiToken are required' }, 400)
      }
      const relayAuth = randomBytes(24).toString('hex')
      const apiBase = 'https://api.cloudflare.com/client/v4'
      try {
        const form = new FormData()
        form.append(
          'metadata',
          new Blob(
            [JSON.stringify({ main_module: 'worker.mjs', compatibility_date: '2026-01-01' })],
            { type: 'application/json' },
          ),
        )
        form.append(
          'worker.mjs',
          new Blob([buildRelayScript('cloudflare', relayAuth)], { type: 'application/javascript+module' }),
          'worker.mjs',
        )
        const uploadRes = await fetch(`${apiBase}/accounts/${accountId}/workers/scripts/${projectName}`, {
          method: 'PUT',
          headers: { Authorization: `Bearer ${apiToken}` },
          body: form,
          signal: AbortSignal.timeout(60_000),
        })
        const upload = (await uploadRes.json().catch(() => ({}))) as {
          errors?: Array<{ message?: string }>
        }
        if (!uploadRes.ok) {
          return json(
            {
              success: false,
              error: `Cloudflare Worker upload failed: ${
                upload.errors?.[0]?.message || `HTTP ${uploadRes.status}`
              }`,
            },
            uploadRes.status,
          )
        }
        await fetch(`${apiBase}/accounts/${accountId}/workers/scripts/${projectName}/subdomain`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: true }),
        }).catch(() => undefined)
        const subRes = await fetch(`${apiBase}/accounts/${accountId}/workers/subdomain`, {
          headers: { Authorization: `Bearer ${apiToken}` },
        })
        const subData = (await subRes.json().catch(() => ({}))) as { result?: { subdomain?: string } }
        const subdomain = String(subData.result?.subdomain || '')
        if (!subdomain) {
          return json(
            {
              success: false,
              error:
                'Worker deployed but no workers.dev subdomain found. Set up a workers.dev subdomain in Cloudflare first.',
            },
            400,
          )
        }
        const host = `${projectName}.${subdomain}.workers.dev`
        const poolProxyId = saveRelayProxyPool(`Cloudflare Relay (${projectName})`, 'cloudflare', host, relayAuth)
        return json({
          success: true,
          proxyUrl: `https://${host}`,
          relayUrl: `https://${host}`,
          deployUrl: `https://${host}`,
          poolProxyId,
        })
      } catch (error) {
        return json({ success: false, error: error instanceof Error ? error.message : String(error) }, 502)
      }
    }
    if (pathname === '/api/proxy-pools/deno-deploy' && method === 'POST') {
      const body = await readBody(req)
      const denoToken = String(body.denoToken || '').trim()
      const orgDomain = String(body.orgDomain || '').trim()
      const projectName =
        String(body.projectName || 'finalrouter-relay')
          .trim()
          .replace(/[^a-zA-Z0-9-_]/g, '-') || 'finalrouter-relay'
      if (!denoToken || !orgDomain) {
        return json({ success: false, error: 'denoToken and orgDomain are required' }, 400)
      }
      const relayAuth = randomBytes(24).toString('hex')
      const apiBase = 'https://api.deno.com/v2'
      const headers = { Authorization: `Bearer ${denoToken}`, 'Content-Type': 'application/json' }
      try {
        const createRes = await fetch(`${apiBase}/apps`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            slug: projectName,
            labels: { 'custom.kind': 'finalrouter-relay' },
            config: { install: 'deno install', runtime: { type: 'dynamic', entrypoint: 'main.ts' } },
          }),
          signal: AbortSignal.timeout(30_000),
        })
        const created = (await createRes.json().catch(() => ({}))) as {
          id?: string
          error?: { message?: string } | string
        }
        if (!createRes.ok || !created.id) {
          const message =
            (typeof created.error === 'object' && created.error?.message) ||
            (typeof created.error === 'string' && created.error) ||
            `HTTP ${createRes.status}`
          return json(
            {
              success: false,
              error:
                createRes.status === 409
                  ? `Deno Deploy app "${projectName}" already exists. Choose another name.`
                  : `Deno Deploy create-app failed: ${message}`,
            },
            createRes.status,
          )
        }
        const deployRes = await fetch(`${apiBase}/apps/${created.id}/deploy`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            assets: {
              'main.ts': { kind: 'file', content: buildRelayScript('deno', relayAuth), encoding: 'utf-8' },
            },
          }),
          signal: AbortSignal.timeout(60_000),
        })
        const revision = (await deployRes.json().catch(() => ({}))) as {
          id?: string
          status?: string
          error?: { message?: string } | string
        }
        if (!deployRes.ok) {
          await fetch(`${apiBase}/apps/${created.id}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${denoToken}` },
          }).catch(() => undefined)
          const message =
            (typeof revision.error === 'object' && revision.error?.message) ||
            (typeof revision.error === 'string' && revision.error) ||
            `HTTP ${deployRes.status}`
          return json({ success: false, error: `Deno Deploy failed: ${message}` }, deployRes.status)
        }
        let status = String(revision.status || '')
        if (revision.id && status !== 'succeeded' && status !== 'failed' && status !== 'errored') {
          for (let attempt = 0; attempt < 30; attempt += 1) {
            await new Promise((resolve) => setTimeout(resolve, 2000))
            const poll = await fetch(`${apiBase}/revisions/${revision.id}`, {
              headers: { Authorization: `Bearer ${denoToken}` },
            })
            if (!poll.ok) continue
            const state = (await poll.json()) as { status?: string }
            status = String(state.status || '')
            if (status === 'succeeded' || status === 'failed' || status === 'errored') break
          }
        }
        if (status !== 'succeeded') {
          await fetch(`${apiBase}/apps/${created.id}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${denoToken}` },
          }).catch(() => undefined)
          return json({ success: false, error: `Deno Deploy revision ended as "${status || 'timeout'}"` }, 502)
        }
        const orgSlug = orgDomain
          .replace(/^https?:\/\//i, '')
          .replace(/\/+$/, '')
          .split('.')[0]
        const host = `${projectName}.${orgSlug}.deno.net`
        const poolProxyId = saveRelayProxyPool(`Deno Relay (${projectName})`, 'deno', host, relayAuth)
        return json({
          success: true,
          proxyUrl: `https://${host}`,
          relayUrl: `https://${host}`,
          deployUrl: `https://${host}`,
          poolProxyId,
        })
      } catch (error) {
        return json({ success: false, error: error instanceof Error ? error.message : String(error) }, 502)
      }
    }
    if (pathname === '/api/proxy-pools/netlify-deploy' && method === 'POST') {
      const body = await readBody(req)
      const netlifyToken = String(body.netlifyToken || '').trim()
      const projectName =
        String(body.projectName || 'finalrouter-relay')
          .trim()
          .replace(/[^a-zA-Z0-9-_]/g, '-') || 'finalrouter-relay'
      if (!netlifyToken) return json({ success: false, error: 'netlifyToken is required' }, 400)
      const relayAuth = randomBytes(24).toString('hex')
      try {
        const siteRes = await fetch('https://api.netlify.com/api/v1/sites', {
          method: 'POST',
          headers: { Authorization: `Bearer ${netlifyToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: projectName }),
          signal: AbortSignal.timeout(30_000),
        })
        const site = (await siteRes.json().catch(() => ({}))) as {
          id?: string
          ssl_url?: string
          url?: string
          message?: string
        }
        if (!siteRes.ok || !site.id) {
          return json(
            { success: false, error: `Netlify site creation failed: ${site.message || `HTTP ${siteRes.status}`}` },
            siteRes.status,
          )
        }
        const files: Record<string, string> = {
          '/netlify/functions/relay.mjs': buildRelayScript('netlify', relayAuth),
          '/_redirects': '/* /.netlify/functions/relay 200\n',
        }
        const digests: Record<string, string> = {}
        for (const [filePath, content] of Object.entries(files)) {
          digests[filePath] = createHash('sha1').update(content).digest('hex')
        }
        const deployRes = await fetch(`https://api.netlify.com/api/v1/sites/${site.id}/deploys`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${netlifyToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ files: digests }),
          signal: AbortSignal.timeout(60_000),
        })
        const deploy = (await deployRes.json().catch(() => ({}))) as {
          id?: string
          required?: string[]
          message?: string
        }
        if (!deployRes.ok || !deploy.id) {
          return json(
            { success: false, error: `Netlify deploy failed: ${deploy.message || `HTTP ${deployRes.status}`}` },
            deployRes.status,
          )
        }
        for (const [filePath, content] of Object.entries(files)) {
          const digest = digests[filePath]
          if (Array.isArray(deploy.required) && !deploy.required.includes(digest)) continue
          const uploadPath = filePath.replace(/^\//, '')
          const upload = await fetch(
            `https://api.netlify.com/api/v1/deploys/${deploy.id}/files/${uploadPath}`,
            {
              method: 'PUT',
              headers: { Authorization: `Bearer ${netlifyToken}`, 'Content-Type': 'application/octet-stream' },
              body: content,
              signal: AbortSignal.timeout(60_000),
            },
          )
          if (!upload.ok) {
            return json({ success: false, error: `Netlify file upload failed for ${filePath} (${upload.status})` }, 502)
          }
        }
        const host = String(site.ssl_url || site.url || '').replace(/^https?:\/\//, '')
        if (!host) return json({ success: false, error: 'Netlify returned no site URL' }, 502)
        const poolProxyId = saveRelayProxyPool(`Netlify Relay (${projectName})`, 'netlify', host, relayAuth)
        return json({
          success: true,
          proxyUrl: `https://${host}`,
          relayUrl: `https://${host}`,
          deployUrl: `https://${host}`,
          poolProxyId,
        })
      } catch (error) {
        return json({ success: false, error: error instanceof Error ? error.message : String(error) }, 502)
      }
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
      const hostGate = await checkUpstreamHost(hostname)
      if (!hostGate.ok) {
        return json({ ok: false, id, valid: false, error: 'Blocked private/internal address' }, 400)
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
      const code = String(body.code || 'USD').toUpperCase()
      const codes = Array.isArray(body.codes) ? body.codes.map((c) => String(c).toUpperCase()) : [code]
      const source = 'https://open.er-api.com/v6/latest/USD'
      try {
        const res = await fetch(source, { signal: AbortSignal.timeout(10000) })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const payload = (await res.json()) as { rates?: Record<string, number> }
        const live = payload.rates || {}
        const all = getAllSettings()
        const stored = all.displayCurrency
        const previousRates =
          stored && typeof stored === 'object' && !Array.isArray(stored)
            ? ((stored as Record<string, unknown>).rates as Record<string, number>) || {}
            : {}
        const rates: Record<string, number> = { ...previousRates, USD: 1 }
        let ratesStored = 0
        const ratesMissing: string[] = []
        for (const c of codes) {
          const rate = Number(live[c])
          if (Number.isFinite(rate) && rate > 0) {
            rates[c] = rate
            ratesStored++
          } else {
            ratesMissing.push(c)
          }
        }
        const displayCurrency = {
          code,
          rates,
          showBoth: Boolean(body.showBoth),
          updatedAt: new Date().toISOString(),
        }
        putSetting('displayCurrency', displayCurrency)
        return json({ displayCurrency, source, ratesStored, ratesMissing })
      } catch (err) {
        return json(
          { error: `Currency rates could not be refreshed: ${err instanceof Error ? err.message : String(err)}` },
          502,
        )
      }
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
      const all = getAllSettings()
      const engine = all.headroomEngine === 'external' ? 'external' : 'builtin'
      if (engine !== 'external') {
        return json({ success: false, error: 'Built-in engine runs in-process; there is no proxy process to start.' }, 400)
      }
      const command = String(all.headroomCommand || process.env.HEADROOM_COMMAND || '').trim()
      const result = startManagedProcess('headroomPid', command, settingArgs(all.headroomArgs), String(all.headroomCwd || ''))
      if (result.error && result.error !== 'already_running') {
        const message =
          result.error === 'command_not_configured'
            ? 'Set headroomCommand (or HEADROOM_COMMAND) to the headroom-ai proxy executable first.'
            : result.error
        return json({ success: false, error: message }, 400)
      }
      return json({ success: true, pid: result.pid })
    }
    if (pathname === '/api/headroom/stop' && method === 'POST') {
      const result = await stopManagedProcess('headroomPid')
      return json({ success: true, stopped: result.stopped, pid: result.pid })
    }
    if (pathname === '/api/headroom/restart' && method === 'POST') {
      const all = getAllSettings()
      const engine = all.headroomEngine === 'external' ? 'external' : 'builtin'
      if (engine !== 'external') {
        return json({ success: false, error: 'Built-in engine runs in-process; there is no proxy process to restart.' }, 400)
      }
      await stopManagedProcess('headroomPid')
      const command = String(all.headroomCommand || process.env.HEADROOM_COMMAND || '').trim()
      const result = startManagedProcess('headroomPid', command, settingArgs(all.headroomArgs), String(all.headroomCwd || ''))
      if (result.error) {
        const message =
          result.error === 'command_not_configured'
            ? 'Set headroomCommand (or HEADROOM_COMMAND) to the headroom-ai proxy executable first.'
            : result.error
        return json({ success: false, error: message }, 400)
      }
      return json({ success: true, pid: result.pid })
    }
    if (pathname === '/api/headroom/extras') {
      const all = getAllSettings()
      const current = Array.isArray(all.headroomExtras) ? (all.headroomExtras as string[]) : []
      const extrasState = {
        code: current.includes('code') || all.headroomCodeAware === true,
        ml: current.includes('ml') || all.headroomKompress === true,
      }
      if (method === 'GET') {
        return json({
          version: all.headroomVersion ?? null,
          extras: extrasState,
          // `ml` (Kompress) needs the headroom ML runtime, which this build
          // cannot provide; only the locally enforced code-aware extra is
          // offered instead of pretending both are installed.
          available: ['code'],
          log: String(all.headroomExtrasLog || ''),
        })
      }
      const body = await readBody(req).catch(() => ({}))
      const requested = Array.isArray(body.extras) ? body.extras.map(String) : []
      const unsupported = requested.filter((extra) => extra !== 'code')
      const reqExtras = requested.filter((extra) => extra === 'code')
      const next = method === 'DELETE' ? current.filter((e) => !reqExtras.includes(e)) : Array.from(new Set([...current, ...reqExtras]))
      db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('headroomExtras', JSON.stringify(next))
      if (reqExtras.includes('code')) {
        putSetting('headroomCodeAware', method !== 'DELETE')
      }
      const log =
        (method === 'DELETE'
          ? `Removed: ${reqExtras.join(', ') || 'none'}`
          : `Enabled: ${reqExtras.join(', ') || 'none'}.`) +
        (unsupported.length > 0
          ? ` Not available in this build: ${unsupported.join(', ')} (needs the headroom ML runtime).`
          : '')
      putSetting('headroomExtrasLog', log)
      return json({
        version: all.headroomVersion ?? null,
        extras: {
          code: next.includes('code') || (method !== 'DELETE' && reqExtras.includes('code')),
          ml: false,
        },
        available: ['code'],
        log,
      })
    }
    if (pathname === '/api/headroom/proxy/dashboard' && method === 'GET') {
      const all = getAllSettings()
      const headroomUrl = String(all.headroomUrl || '').trim().replace(/\/+$/, '')
      if (headroomUrl) {
        for (const upstreamPath of ['/dashboard', '/']) {
          try {
            const upstream = await fetch(`${headroomUrl}${upstreamPath}`, {
              signal: AbortSignal.timeout(3000),
            })
            const contentType = upstream.headers.get('content-type') || ''
            if (upstream.ok && contentType.includes('text/html')) {
              return new Response(await upstream.text(), {
                headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
              })
            }
          } catch {
            // Fall back to the local status page below.
          }
        }
      }
      const pid = managedPid('headroomPid')
      const running = pid > 0 && pidAlive(pid)
      const engine = all.headroomEngine === 'external' ? 'external' : 'builtin'
      const extras = Array.isArray(all.headroomExtras) ? (all.headroomExtras as string[]) : []
      const escapeHtml = (value: unknown) =>
        String(value)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
      const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Headroom proxy</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:0;padding:32px;background:#0b0d12;color:#e6e8ee}
h1{font-size:20px;margin:0 0 20px}.card{background:#151924;border:1px solid #262b3a;border-radius:12px;padding:20px;max-width:640px}
table{border-collapse:collapse;width:100%}td{padding:6px 0;vertical-align:top}td:first-child{color:#8b93a7;width:160px}
.ok{color:#4ade80}.off{color:#f87171}code{background:#0b0d12;padding:2px 6px;border-radius:6px}</style></head>
<body><h1>Headroom proxy</h1><div class="card"><table>
<tr><td>Engine</td><td><code>${escapeHtml(engine)}</code></td></tr>
<tr><td>Process</td><td class="${running ? 'ok' : 'off'}">${running ? `running (pid ${pid})` : 'stopped'}</td></tr>
<tr><td>Upstream URL</td><td><code>${escapeHtml(headroomUrl || 'not configured')}</code></td></tr>
<tr><td>Extras</td><td>${extras.length ? extras.map((e) => `<code>${escapeHtml(e)}</code>`).join(' ') : 'none'}</td></tr>
</table><p>Upstream dashboard reachable nahi tha, is liye ye local status page dikhaya gaya hai.</p></div></body></html>`
      return new Response(html, {
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
      })
    }
    if (pathname === '/api/headroom/status') {
      const all = getAllSettings()
      const engine = all.headroomEngine === 'external' ? 'external' : 'builtin'
      const url = String(all.headroomUrl || 'http://localhost:8787')
      const command = String(all.headroomCommand || process.env.HEADROOM_COMMAND || '').trim()
      const managed = managedPid('headroomPid')
      const pidRunning = managed > 0 && pidAlive(managed)
      const reachable = await isHttpReachable(url)
      const installed = commandAvailable(command)
      const python = commandAvailable('python3') ? 'python3' : commandAvailable('python') ? 'python' : null
      const localUrl = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(url)
      return json({
        installed,
        running: engine === 'external' ? pidRunning || reachable : false,
        python,
        localUrl,
        canStart: engine === 'external' && installed && localUrl && !pidRunning && !reachable,
        managedPid: managed || null,
        path: command || null,
        version: typeof all.headroomVersion === 'string' ? all.headroomVersion : null,
        extras: { code: Boolean(all.headroomCodeAware), ml: Boolean(all.headroomKompress) },
        url,
        engine,
        error: engine === 'external' && !installed ? 'headroom_command_not_configured' : undefined,
      })
    }
    if (pathname === '/api/tunnel/status') {
      const all = getAllSettings()
      const tunnelPid = managedPid('tunnelPid')
      const tunnelRunning = tunnelPid > 0 && pidAlive(tunnelPid)
      const tailscaleInstalled = commandAvailable('tailscale')
      let tailscaleUrl = typeof all.tailscaleTunnelUrl === 'string' ? all.tailscaleTunnelUrl : ''
      let tailscaleLoggedIn = Boolean(all.tailscaleLoggedIn)
      let tailscaleRunning = false
      if (tailscaleInstalled) {
        try {
          const raw = execFileSync('tailscale', ['status', '--json'], {
            encoding: 'utf8',
            timeout: 2000,
            stdio: ['ignore', 'pipe', 'ignore'],
          })
          const parsed = JSON.parse(raw) as { BackendState?: string; Self?: { DNSName?: string } }
          tailscaleRunning = parsed.BackendState === 'Running'
          tailscaleLoggedIn = tailscaleRunning
          if (parsed.Self?.DNSName) tailscaleUrl = `https://${String(parsed.Self.DNSName).replace(/\.$/, '')}`
        } catch {
          // Tailscale may be installed but stopped; report what we know.
        }
      }
      const hideUnused = all.hideUnusedTunnel === true && !Boolean(all.tunnelEnabled)
      const publicUrl = hideUnused ? '' : String(all.tunnelPublicUrl || all.publicUrl || tailscaleUrl || '')
      const tunnelUrl = hideUnused ? '' : String(all.tunnelUrl || publicUrl || '')
      return json({
        tunnel: {
          enabled: Boolean(all.tunnelEnabled) && tunnelRunning,
          settingsEnabled: Boolean(all.tunnelEnabled),
          tunnelUrl,
          publicUrl,
          running: tunnelRunning,
          state: tunnelRunning ? 'running' : 'stopped',
          mode: String(all.tunnelMode || 'cloudflare'),
          shortId: all.tunnelShortId,
          customDomain: all.tunnelCustomDomain,
          workerUrl: all.tunnelWorkerUrl,
          reachable: publicUrl ? await isHttpReachable(publicUrl) : false,
        },
        tailscale: {
          enabled: Boolean(all.tailscaleEnabled) && tailscaleRunning,
          settingsEnabled: Boolean(all.tailscaleEnabled),
          tunnelUrl: tailscaleUrl,
          running: tailscaleRunning,
          loggedIn: tailscaleLoggedIn,
          installed: tailscaleInstalled,
          reachable: tailscaleUrl ? await isHttpReachable(tailscaleUrl) : false,
          repairTunnelOrigin: Boolean(all.tailscaleRepairOrigin),
        },
      })
    }
    if (pathname === '/api/vault/status') {
      const rows = db.query('SELECT key FROM api_keys').all() as Array<{ key: string }>
      const sealedCount = rows.filter((r) => isEncryptedApiKey(r.key)).length
      const plaintextCount = rows.filter((r) => !isEncryptedApiKey(r.key) && String(r.key || '')).length
      const enabled = Boolean(String(process.env.FINALROUTER_KEY_SECRET || '').trim()) || existsSync(API_KEY_SECRET_FILE)
      return json({ enabled, sealedCount, plaintextCount })
    }
    if (pathname === '/api/vault/rotate' && method === 'POST') {
      const body = await readBody(req)
      const masterKey = String(body.masterKey || '')
      if (masterKey.length < 8) return json({ error: 'masterKey must be at least 8 characters' }, 400)
      if (String(process.env.FINALROUTER_KEY_SECRET || '').trim()) {
        return json({ error: 'Vault secret is controlled by FINALROUTER_KEY_SECRET; rotate it in the environment.' }, 409)
      }
      const oldSecret = getApiKeySecret()
      const newSecret = createHash('sha256').update(masterKey, 'utf8').digest()
      const rows = db.query('SELECT id, key FROM api_keys').all() as Array<{ id: string; key: string }>
      const failures: string[] = []
      const rewrapped: Array<{ id: string; key: string }> = []
      for (const row of rows) {
        const raw = decryptApiKeyWithSecret(row.key, oldSecret)
        if (!raw) {
          failures.push(row.id)
          continue
        }
        rewrapped.push({ id: row.id, key: encryptApiKeyWithSecret(raw, newSecret) })
      }
      // Provider credentials and settings secrets share the same vault key,
      // so they must be rewrapped in the same atomic step.
      const resourceRows = db.query('SELECT rowid, data FROM providers').all() as Array<{
        rowid: number
        data: string
      }>
      const rewrappedResources: Array<{ rowid: number; data: string }> = []
      for (const row of resourceRows) {
        try {
          const parsed = JSON.parse(row.data) as unknown
          const next = rewrapSecretFields(parsed, oldSecret, newSecret, failures, `resource:${row.rowid}`)
          const data = JSON.stringify(next)
          if (data !== row.data) rewrappedResources.push({ rowid: row.rowid, data })
        } catch {
          // Malformed rows cannot hold a value we sealed; leave them untouched.
        }
      }
      const settingRows = db.query('SELECT key, value FROM settings').all() as Array<{
        key: string
        value: string
      }>
      const rewrappedSettings: Array<{ key: string; value: string }> = []
      for (const row of settingRows) {
        try {
          const parsed = JSON.parse(row.value) as unknown
          const next = rewrapSecretFields(parsed, oldSecret, newSecret, failures, `setting:${row.key}`)
          const value = JSON.stringify(next)
          if (value !== row.value) rewrappedSettings.push({ key: row.key, value })
        } catch {
          // Leave malformed settings untouched.
        }
      }
      // Never write the new secret while any row is still unreadable: those
      // rows could no longer be decrypted with the old or the new key.
      if (failures.length > 0) {
        return json(
          {
            status: 'aborted',
            rewrapped: 0,
            failures,
            error:
              'Rotation aborted: some stored secrets could not be decrypted with the current secret. ' +
              'Repair or delete them first; nothing was changed.',
          },
          409,
        )
      }
      db.transaction(() => {
        const update = db.prepare('UPDATE api_keys SET key = ? WHERE id = ?')
        for (const row of rewrapped) update.run(row.key, row.id)
        const updateResource = db.prepare('UPDATE providers SET data = ? WHERE rowid = ?')
        for (const row of rewrappedResources) updateResource.run(row.data, row.rowid)
        const updateSetting = db.prepare('UPDATE settings SET value = ? WHERE key = ?')
        for (const row of rewrappedSettings) updateSetting.run(row.value, row.key)
      })()
      mkdirSync(path.dirname(API_KEY_SECRET_FILE), { recursive: true })
      writeFileSync(API_KEY_SECRET_FILE, masterKey, { mode: 0o600 })
      try {
        chmodSync(API_KEY_SECRET_FILE, 0o600)
      } catch {
        // Best effort on filesystems without POSIX modes.
      }
      cachedApiKeySecret = newSecret
      return json({
        status: 'ok',
        rewrapped: rewrapped.length,
        resources: rewrappedResources.length,
        settings: rewrappedSettings.length,
        failures,
      })
    }
    if (pathname === '/api/tunnel/enable' && method === 'POST') {
      const body = await readBody(req).catch(() => ({}))
      const all = getAllSettings()
      for (const key of ['mode', 'shortId', 'customDomain', 'token', 'cfApiToken', 'cfAccountId', 'cfZone', 'workerUrl']) {
        if (body[key] !== undefined) putSetting(`tunnel${key.charAt(0).toUpperCase()}${key.slice(1)}`, body[key])
      }
      putSetting('tunnelEnabled', true)
      const command = String(all.tunnelCommand || process.env.TUNNEL_COMMAND || '').trim()
      const result = startManagedProcess('tunnelPid', command, settingArgs(all.tunnelArgs), String(all.tunnelCwd || ''))
      if (result.error && result.error !== 'already_running') {
        const message =
          result.error === 'command_not_configured'
            ? 'Set tunnelCommand (or TUNNEL_COMMAND) to cloudflared/another tunnel executable first.'
            : result.error
        return json({ success: false, error: message }, 400)
      }
      const publicUrl = String(all.tunnelPublicUrl || all.publicUrl || '')
      return json({ success: true, pid: result.pid, tunnelUrl: publicUrl, publicUrl, mode: body.mode || all.tunnelMode })
    }
    if (pathname === '/api/tunnel/disable' && method === 'POST') {
      const result = await stopManagedProcess('tunnelPid')
      putSetting('tunnelEnabled', false)
      return json({ success: true, stopped: result.stopped, pid: result.pid })
    }
    if (pathname === '/api/tunnel/repair-origin' && method === 'POST') {
      const all = getAllSettings()
      const publicUrl = String(all.tunnelPublicUrl || all.publicUrl || all.tunnelUrl || '')
      const hostHeader = String(req.headers.get('host') || '')
      let hostname = hostHeader.split(':')[0] || 'localhost'
      if (publicUrl) {
        try {
          hostname = new URL(publicUrl).hostname
        } catch {
          // Keep the request host.
        }
      }
      const origin = `http://127.0.0.1:${PORT}`
      putSetting('tunnelOrigin', origin)
      putSetting('tunnelOriginHostname', hostname)
      return json({ success: true, hostname, port: PORT, origin })
    }
    if (pathname === '/api/tunnel/tailscale-check') {
      const installed = commandAvailable('tailscale')
      let loggedIn = false
      let tunnelUrl = ''
      if (installed) {
        try {
          const raw = execFileSync('tailscale', ['status', '--json'], {
            encoding: 'utf8',
            timeout: 2000,
            stdio: ['ignore', 'pipe', 'ignore'],
          })
          const parsed = JSON.parse(raw) as { BackendState?: string; Self?: { DNSName?: string } }
          loggedIn = parsed.BackendState === 'Running'
          if (parsed.Self?.DNSName) tunnelUrl = `https://${String(parsed.Self.DNSName).replace(/\.$/, '')}`
        } catch {
          // Installed but not logged in / not running.
        }
      }
      return json({ installed, loggedIn, tunnelUrl })
    }
    if (pathname === '/api/tunnel/tailscale-enable' && method === 'POST') {
      if (!commandAvailable('tailscale')) return json({ success: false, error: 'tailscale_not_installed' }, 400)
      const body = await readBody(req).catch(() => ({}))
      try {
        if (body.authKey) {
          execFileSync('tailscale', ['up', '--authkey', String(body.authKey)], { timeout: 30000, stdio: 'ignore' })
        }
        execFileSync('tailscale', ['funnel', '--bg', String(PORT)], { timeout: 30000, stdio: 'ignore' })
        putSetting('tailscaleEnabled', true)
        let tunnelUrl = ''
        try {
          const raw = execFileSync('tailscale', ['status', '--json'], { encoding: 'utf8', timeout: 2000 })
          const parsed = JSON.parse(raw) as { Self?: { DNSName?: string } }
          if (parsed.Self?.DNSName) tunnelUrl = `https://${String(parsed.Self.DNSName).replace(/\.$/, '')}`
        } catch {
          // URL is optional in the response.
        }
        if (tunnelUrl) putSetting('tailscaleTunnelUrl', tunnelUrl)
        return json({ success: true, tunnelUrl })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        const needsLogin = /not logged in|login|auth/i.test(message)
        return json({ success: false, needsLogin, error: message }, 400)
      }
    }
    if (pathname === '/api/tunnel/tailscale-disable' && method === 'POST') {
      putSetting('tailscaleEnabled', false)
      if (!commandAvailable('tailscale')) return json({ success: true })
      try {
        execFileSync('tailscale', ['funnel', 'reset'], { timeout: 15000, stdio: 'ignore' })
        return json({ success: true })
      } catch (error) {
        return json({ success: false, error: error instanceof Error ? error.message : String(error) }, 400)
      }
    }
    if (
      (pathname === '/api/freebuff/ad' || pathname === '/api/free-pi/ad') &&
      method === 'GET'
    ) {
      const kind = pathname.startsWith('/api/freebuff') ? 'freebuff' : 'free-pi'
      const connectionId = String(url.searchParams.get('connectionId') || '').trim()
      const all = getAllSettings()
      const raw = all[`${kind}AdCreative`] ?? all[`${kind}Ad`]
      const creative =
        raw && typeof raw === 'object' && !Array.isArray(raw)
          ? ({ ...(raw as Record<string, unknown>) } as Record<string, unknown>)
          : null
      if (!connectionId || !creative) return json({ ad: null })
      const adId = `${kind}_${createHash('sha256')
        .update(`${connectionId}:${JSON.stringify(creative)}`)
        .digest('hex')
        .slice(0, 16)}`
      const now = new Date().toISOString()
      db.prepare(
        'INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)',
      ).run(
        'served-ads',
        adId,
        JSON.stringify({ adId, kind, connectionId, creative, servedAt: now }),
        0,
        now,
      )
      return json({
        ad: {
          adId,
          clickUrl: typeof creative.clickUrl === 'string' ? creative.clickUrl : undefined,
          source: kind,
          creative,
        },
      })
    }
    if (
      (pathname === '/api/freebuff/ad/impression' || pathname === '/api/free-pi/ad/impression') &&
      method === 'POST'
    ) {
      const body = await readBody(req)
      const adId = String(body.adId || '').trim()
      const connectionId = String(body.connectionId || '').trim()
      if (!adId || !connectionId) return json({ recorded: false }, 400)
      const served = db
        .query('SELECT data FROM providers WHERE collection = ? AND id = ?')
        .get('served-ads', adId) as { data: string } | null
      if (!served) return json({ recorded: false }, 404)
      const servedData = JSON.parse(served.data) as Record<string, unknown>
      if (String(servedData.connectionId || '') !== connectionId) return json({ recorded: false }, 403)
      const now = new Date().toISOString()
      db.prepare(
        'INSERT OR IGNORE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)',
      ).run(
        'ad-impressions',
        `${adId}:${connectionId}`,
        JSON.stringify({ adId, connectionId, recordedAt: now }),
        0,
        now,
      )
      return json({ recorded: true })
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

    const normalizeApiLinkKey = (s: string) =>
      s.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '')

    const resolveUsageScope = (targetUserId: string | null) => {
      const pid = targetUserId && targetUserId !== 'all' ? targetUserId.trim() : ''
      if (!pid) return { userIds: null as string[] | null, allowedProviders: null as Set<string> | null }
      const ids = new Set<string>([pid])
      const projRow = db.query('SELECT id, projectApiLink FROM users WHERE id = ?').get(pid) as { id?: string; projectApiLink?: string } | null
      const projLinkNorm = projRow?.projectApiLink ? normalizeApiLinkKey(String(projRow.projectApiLink)) : ''
      const allUsers = db.query('SELECT id, projectApiLink FROM users').all() as Array<{ id: string; projectApiLink?: string }>
      for (const r of allUsers) {
        if (!r.id || !r.projectApiLink) continue
        const userLinkNorm = normalizeApiLinkKey(String(r.projectApiLink))
        if (r.projectApiLink === pid || (projLinkNorm && userLinkNorm === projLinkNorm)) {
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
        const rawProv = String(r.provider || 'direct')
        const rawMod = String(r.model || 'unknown')
        const isBuiltinTts =
          rawProv.toLowerCase() === 'pokka' ||
          rawMod.toLowerCase() === 'spoken-tts-25' ||
          rawMod.toLowerCase().startsWith('pokka/')
        const isBuiltinStt =
          rawProv.toLowerCase() === 'tinyasr' ||
          rawMod.toLowerCase() === 'tinyasr-local' ||
          rawMod.toLowerCase().startsWith('tinyasr/')
        const prov = isBuiltinTts || isBuiltinStt ? 'built-in' : rawProv
        const modKey = isBuiltinTts
          ? 'spoken-tts-25'
          : isBuiltinStt
            ? 'tinyasr-local'
            : rawMod.includes('/')
              ? rawMod
              : `${prov}/${rawMod}`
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
        activeRequests: snapshotActiveRequests(),
        errorProvider: errorRow ? String(errorRow.provider || '') : '',
      })
    }

    if ((pathname === '/api/createuser' || pathname === '/api/create-user') && method === 'POST') {
      const authHeader = req.headers.get('authorization') || ''
      const token =
        authHeader.replace(/^Bearer\s+/i, '').trim() ||
        (req.headers.get('x-project-key') || '').trim()
      if (!token) return json({ error: 'project auth key required' }, 401)
      const projRow = db
        .query('SELECT id, name, apiLink FROM projects WHERE "project-auth-key" = ? LIMIT 1')
        .get(token) as { id?: string; name?: string; apiLink?: string } | null
      if (!projRow?.id) return json({ error: 'invalid project auth key' }, 401)

      const body = await readBody(req)
      const name = String(body.name ?? body.userName ?? '').trim()
      const email = String(body.email ?? body.userEmail ?? '').trim()
      if (!name || !email) {
        return json({ error: 'name and email are required' }, 400)
      }
      const id = `usr_${Math.random().toString(36).slice(2, 10)}`
      const now = new Date().toISOString()
      db.prepare(`
        INSERT INTO users (id, userName, userEmail, projectId, projectName, projectApiLink, isBanned, planSetup, createdAt, updatedAt)
        VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
      `).run(
        id,
        name,
        email,
        String(projRow.id),
        String(projRow.name || ''),
        String(projRow.apiLink || ''),
        JSON.stringify({ tokenBudget: 0, tokensUsed: 0, rpmLimit: 60, allowedModels: '', modelLimits: [], assignedModels: [] }),
        now,
        now,
      )
      return json(
        {
          ok: true,
          id,
          userName: name,
          userEmail: email,
          projectId: String(projRow.id),
          projectName: String(projRow.name || ''),
          projectApiLink: String(projRow.apiLink || ''),
          project: {
            id: String(projRow.id),
            name: String(projRow.name || ''),
            apiLink: String(projRow.apiLink || ''),
          },
          createdAt: now,
        },
        201,
      )
    }

    if (pathname === '/api/update-user' && (method === 'POST' || method === 'PUT' || method === 'PATCH')) {
      const authHeader = req.headers.get('authorization') || ''
      const token =
        authHeader.replace(/^Bearer\s+/i, '').trim() ||
        (req.headers.get('x-project-key') || '').trim()
      if (!token) return json({ error: 'project auth key required' }, 401)
      const projRow = db
        .query('SELECT id, name, apiLink FROM projects WHERE "project-auth-key" = ? LIMIT 1')
        .get(token) as { id?: string; name?: string; apiLink?: string } | null
      if (!projRow?.id) return json({ error: 'invalid project auth key' }, 401)

      const body = await readBody(req)
      const userId = String(body.id ?? body.uid ?? body.userId ?? url.searchParams.get('uid') ?? '').trim()
      if (!userId || userId === 'USER_ID' || userId === '{uid}' || userId === '{user_id}' || userId === '{user-id}') {
        return json({ error: 'valid user id is required', required: 'id' }, 400)
      }
      const existing = db.query('SELECT * FROM users WHERE id = ? LIMIT 1').get(userId) as Record<string, unknown> | null
      if (!existing) return json({ error: 'user not found', userId }, 404)

      const now = new Date().toISOString()
      const userName = body.userName !== undefined || body.name !== undefined
        ? String(body.userName ?? body.name ?? '').trim()
        : String(existing.userName ?? '')
      const userEmail = body.userEmail !== undefined || body.email !== undefined
        ? String(body.userEmail ?? body.email ?? '').trim()
        : String(existing.userEmail ?? '')
      const isBanned = body.isBanned !== undefined ? (body.isBanned ? 1 : 0) : Number(existing.isBanned ?? 0)

      let prevSetup: Record<string, unknown> = {}
      try {
        prevSetup = JSON.parse(String(existing.planSetup || '{}')) as Record<string, unknown>
      } catch {
        prevSetup = {}
      }
      const incomingSetup = body.planSetup && typeof body.planSetup === 'object'
        ? (body.planSetup as Record<string, unknown>)
        : {}
      const nextSetup: Record<string, unknown> = { ...prevSetup, ...incomingSetup }
      for (const k of ['planId', 'planName', 'planActivatedAt', 'planExpiresAt', 'tokenBudget', 'tokensUsed', 'rpmLimit', 'allowedModels', 'modelLimits', 'assignedModels']) {
        if (body[k] !== undefined && body[k] !== '') nextSetup[k] = body[k]
      }
      // If planId is provided without explicit assignedModels, auto-sync from plans table
      const requestedPlanId = String(body.planId ?? incomingSetup.planId ?? '').trim()
      if (requestedPlanId && !Array.isArray(body.assignedModels) && !Array.isArray(incomingSetup.assignedModels)) {
        const planRow = db
          .query('SELECT id, name, period, assignedModels FROM plans WHERE id = ? LIMIT 1')
          .get(requestedPlanId) as { id?: string; name?: string; period?: string; assignedModels?: string } | null
        if (planRow) {
          nextSetup.planId = String(planRow.id || requestedPlanId)
          nextSetup.planName = String(planRow.name || nextSetup.planName || '')
          try {
            const pModels = JSON.parse(String(planRow.assignedModels || '[]'))
            if (Array.isArray(pModels)) {
              nextSetup.assignedModels = pModels
              if (!Array.isArray(body.modelLimits) && !Array.isArray(incomingSetup.modelLimits)) {
                nextSetup.modelLimits = pModels.map((r: Record<string, unknown>) => {
                  const refId = String(r.refidfrompipemodel || '').trim()
                  const modelId = String(r.modelId || r.model || refId).trim()
                  const modelName = String(r.modelName || modelId).trim()
                  const providerId = refId.includes('::') ? refId.split('::')[0] : undefined
                  return {
                    targetId: modelId,
                    targetName: modelName,
                    ...(providerId ? { providerId } : {}),
                    limitMode: Number(r.tokenLimit || 0) > 0 ? 'limited' : 'unlimited',
                    tokenLimit: Number(r.tokenLimit || 0),
                    rpmLimit: Number(r.rpmLimit || 0),
                  }
                })
                nextSetup.allowedModels = (nextSetup.modelLimits as Array<{ targetId: string }>)
                  .map((m) => m.targetId)
                  .join(', ')
              }
            }
          } catch {
            // keep existing models if parse fails
          }
        }
      }

      db.prepare(`
        UPDATE users SET userName = ?, userEmail = ?, isBanned = ?, planSetup = ?, updatedAt = ?
        WHERE id = ?
      `).run(userName, userEmail, isBanned, JSON.stringify(nextSetup), now, userId)

      return json({
        ok: true,
        id: userId,
        userName,
        userEmail,
        isBanned: Boolean(isBanned),
        planSetup: nextSetup,
        project: {
          id: String(projRow.id),
          name: String(projRow.name || ''),
          apiLink: String(projRow.apiLink || ''),
        },
        updatedAt: now,
      })
    }

    if (pathname === '/api/ban-user' && (method === 'POST' || method === 'PUT' || method === 'PATCH')) {
      const authHeader = req.headers.get('authorization') || ''
      const token =
        authHeader.replace(/^Bearer\s+/i, '').trim() ||
        (req.headers.get('x-project-key') || '').trim()
      if (!token) return json({ error: 'project auth key required' }, 401)
      const projRow = db
        .query('SELECT id, name, apiLink FROM projects WHERE "project-auth-key" = ? LIMIT 1')
        .get(token) as { id?: string; name?: string; apiLink?: string } | null
      if (!projRow?.id) return json({ error: 'invalid project auth key' }, 401)

      const body = await readBody(req)
      const userId = String(body.id ?? body.userId ?? '').trim()
      if (!userId) return json({ error: 'id (or userId) is required' }, 400)
      const existing = db.query('SELECT id, userName, userEmail, isBanned FROM users WHERE id = ? LIMIT 1').get(userId) as Record<string, unknown> | null
      if (!existing) return json({ error: 'user not found' }, 404)

      const isBanned = body.isBanned === undefined ? 1 : body.isBanned ? 1 : 0
      const now = new Date().toISOString()
      db.prepare('UPDATE users SET isBanned = ?, updatedAt = ? WHERE id = ?').run(isBanned, now, userId)
      return json({
        ok: true,
        id: userId,
        userName: String(existing.userName || ''),
        userEmail: String(existing.userEmail || ''),
        isBanned: Boolean(isBanned),
        project: {
          id: String(projRow.id),
          name: String(projRow.name || ''),
          apiLink: String(projRow.apiLink || ''),
        },
        updatedAt: now,
      })
    }

    if (pathname === '/api/projects' && method === 'GET') {
      const rows = db
        .query('SELECT id, name, apiLink, isActive, "project-auth-key" as projectAuthKey, createdAt, updatedAt FROM projects ORDER BY createdAt ASC')
        .all() as Array<Record<string, unknown>>
      return json(rows)
    }

    if (pathname.startsWith('/api/projects/') && pathname.endsWith('/regenerate-auth-key') && method === 'POST') {
      const projectId = decodeURIComponent(pathname.slice('/api/projects/'.length, -'/regenerate-auth-key'.length))
      const existing = db.query('SELECT id FROM projects WHERE id = ? LIMIT 1').get(projectId) as { id?: string } | null
      if (!existing?.id) return json({ error: 'Project not found' }, 404)
      const newKey = `proj-auth-${Buffer.from(crypto.getRandomValues(new Uint8Array(12))).toString('hex')}`
      db.query('UPDATE projects SET "project-auth-key" = ?, updatedAt = ? WHERE id = ?').run(newKey, Date.now(), projectId)
      return json({ id: projectId, projectAuthKey: newKey })
    }

    if (pathname === '/api/planusage' && method === 'GET') {
      const userId = (url.searchParams.get('userId') || url.searchParams.get('id') || '').trim()
      if (!userId) return json({ error: 'userId is required' }, 400)
      const userRow = db.query('SELECT * FROM users WHERE id = ? LIMIT 1').get(userId) as Record<string, unknown> | null
      if (!userRow) return json({ error: 'user not found' }, 404)

      let planSetup: Record<string, unknown> = {}
      try {
        planSetup = JSON.parse(String(userRow.planSetup || '{}')) as Record<string, unknown>
      } catch {
        planSetup = {}
      }
      const assignedModels = Array.isArray(planSetup.assignedModels)
        ? (planSetup.assignedModels as Array<Record<string, unknown>>)
        : []
      const modelLimits = Array.isArray(planSetup.modelLimits)
        ? (planSetup.modelLimits as Array<Record<string, unknown>>)
        : []
      const tokensUsedTotal = Number(planSetup.tokensUsed || 0)
      const tokenBudget = Number(planSetup.tokenBudget || 0)
      const overallMode = tokenBudget > 0 ? 'limited' : 'unlimited'

      const usageRows = db
        .query('SELECT model, SUM(COALESCE(promptTokens, 0) + COALESCE(completionTokens, 0)) as used, COUNT(*) as reqs FROM usage_logs WHERE userId = ? GROUP BY lower(model)')
        .all(userId) as Array<{ model?: string; used?: number; reqs?: number }>
      const usedByModel = new Map<string, { used: number; reqs: number }>()
      for (const r of usageRows) {
        const k = String(r.model || '').trim().toLowerCase()
        if (k) usedByModel.set(k, { used: Number(r.used || 0), reqs: Number(r.reqs || 0) })
      }

      const models = assignedModels.map((m) => {
        const refId = String(m.refidfrompipemodel || '').trim()
        const modelId = String(m.modelId || m.model || refId).trim()
        const modelName = String(m.modelName || modelId).trim()
        const limitEntry = modelLimits.find((ml) => {
          const tid = String(ml.targetId || '').trim().toLowerCase()
          return tid === modelId.toLowerCase() || tid === refId.toLowerCase()
        })
        const tokenLimit = Number(limitEntry?.tokenLimit ?? m.tokenLimit ?? 0)
        const limitMode = tokenLimit > 0 ? 'limited' : 'unlimited'
        const rpmLimit = Number(limitEntry?.rpmLimit ?? m.rpmLimit ?? 0)
        const maxQueueReq = Number(m.maxQueueReq ?? 0)
        const period = String(m.period || 'monthly')
        const u = usedByModel.get(modelId.toLowerCase()) || usedByModel.get(refId.toLowerCase()) || { used: 0, reqs: 0 }
        return {
          refidfrompipemodel: refId,
          modelId,
          modelName,
          limitMode,
          tokenLimit,
          tokensUsed: u.used,
          tokensRemaining: tokenLimit > 0 ? Math.max(0, tokenLimit - u.used) : null,
          requestsCount: u.reqs,
          rpmLimit,
          maxQueueReq,
          period,
        }
      })

      return json({
        ok: true,
        userId,
        planId: planSetup.planId || null,
        planName: planSetup.planName || null,
        planActivatedAt: planSetup.planActivatedAt || null,
        planExpiresAt: planSetup.planExpiresAt || null,
        mode: overallMode,
        tokenBudget,
        tokensUsed: tokensUsedTotal,
        tokensRemaining: tokenBudget > 0 ? Math.max(0, tokenBudget - tokensUsedTotal) : null,
        rpmLimit: Number(planSetup.rpmLimit || 0),
        models,
      })
    }

    // One-call project details: project info, its plans and the analytics
    // summary shown on the project dashboard. No chart buckets, no live stream.
    if (
      ((pathname.startsWith('/api/projects/') && pathname.endsWith('/details')) ||
        pathname === '/api/project-detail') &&
      method === 'GET'
    ) {
      let projectId = ''
      if (pathname === '/api/project-detail') {
        const authHeader = req.headers.get('authorization') || ''
        const token =
          authHeader.replace(/^Bearer\s+/i, '').trim() ||
          (req.headers.get('x-project-key') || '').trim()
        if (!token) return json({ error: 'project auth key required' }, 401)
        const byKey = db
          .query('SELECT id FROM projects WHERE "project-auth-key" = ? LIMIT 1')
          .get(token) as { id?: string } | null
        if (!byKey?.id) return json({ error: 'invalid project auth key' }, 401)
        projectId = String(byKey.id)
      } else {
        projectId = decodeURIComponent(pathname.slice('/api/projects/'.length, -'/details'.length))
      }
      if (!projectId) return json({ error: 'project id required' }, 400)
      const projectRow = (db.query('SELECT * FROM projects WHERE id = ?').get(projectId) ||
        db.query('SELECT * FROM users WHERE id = ?').get(projectId)) as Record<string, unknown> | null
      if (!projectRow) return json({ error: 'project not found' }, 404)

      const period = url.searchParams.get('period') || '30d'
      const { rows: usageRows } = queryScopedUsageRows(period, projectId)
      const settings = getAllSettings()

      // ---- usage aggregates (same maths as /api/usage/stats) ----
      let totalRequests = 0
      let totalErrors = 0
      let promptTokens = 0
      let completionTokens = 0
      let cachedTokens = 0
      let totalCost = 0
      const byModel: Record<string, { requests: number; promptTokens: number; completionTokens: number; cost: number }> = {}
      const byProvider: Record<string, { requests: number; promptTokens: number; completionTokens: number; cost: number; errors: number }> = {}
      for (const row of usageRows) {
        const status = Number(row.status || 200)
        const isErr = status >= 400
        const pTok = Number(row.promptTokens || 0)
        const cTok = Number(row.completionTokens || 0)
        const caTok = Number(row.cachedTokens || 0)
        const cost = Number(row.costMicros || 0) / 1_000_000
        const rawProv = String(row.provider || 'direct')
        const rawMod = String(row.model || 'unknown')
        const isBuiltinTts =
          rawProv.toLowerCase() === 'pokka' ||
          rawMod.toLowerCase() === 'spoken-tts-25' ||
          rawMod.toLowerCase().startsWith('pokka/')
        const isBuiltinStt =
          rawProv.toLowerCase() === 'tinyasr' ||
          rawMod.toLowerCase() === 'tinyasr-local' ||
          rawMod.toLowerCase().startsWith('tinyasr/')
        const prov = isBuiltinTts || isBuiltinStt ? 'built-in' : rawProv
        const modKey = isBuiltinTts
          ? 'spoken-tts-25'
          : isBuiltinStt
            ? 'tinyasr-local'
            : rawMod.includes('/')
              ? rawMod
              : `${prov}/${rawMod}`
        totalRequests++
        if (isErr) totalErrors++
        promptTokens += pTok
        completionTokens += cTok
        cachedTokens += caTok
        totalCost += cost
        if (!byModel[modKey]) byModel[modKey] = { requests: 0, promptTokens: 0, completionTokens: 0, cost: 0 }
        byModel[modKey].requests++
        byModel[modKey].promptTokens += pTok
        byModel[modKey].completionTokens += cTok
        byModel[modKey].cost += cost
        if (!byProvider[prov]) byProvider[prov] = { requests: 0, promptTokens: 0, completionTokens: 0, cost: 0, errors: 0 }
        byProvider[prov].requests++
        if (isErr) byProvider[prov].errors++
        byProvider[prov].promptTokens += pTok
        byProvider[prov].completionTokens += cTok
        byProvider[prov].cost += cost
      }
      const totalTokens = promptTokens + completionTokens
      const successRate =
        totalRequests > 0 ? Number((((totalRequests - totalErrors) / totalRequests) * 100).toFixed(1)) : 100
      const cacheHitPct = promptTokens > 0 ? Math.round((cachedTokens / promptTokens) * 1000) / 10 : 0
      const topModels = Object.entries(byModel)
        .map(([model, data]) => ({
          model,
          tokens: data.promptTokens + data.completionTokens,
          requests: data.requests,
          cost: data.cost,
        }))
        .filter((item) => item.tokens > 0)
        .sort((a, b) => b.tokens - a.tokens)
      const topProviders = Object.entries(byProvider)
        .map(([provider, data]) => ({
          provider,
          tokens: data.promptTokens + data.completionTokens,
          requests: data.requests,
          cost: data.cost,
          errors: data.errors,
        }))
        .filter((item) => item.tokens > 0 || item.requests > 0)
        .sort((a, b) => b.tokens - a.tokens || b.requests - a.requests)

      // ---- project models: prices and context windows ----
      const selectedProviderIds = Array.isArray(settings[`projectProviders_${projectId}`])
        ? (settings[`projectProviders_${projectId}`] as unknown[]).map(String)
        : []
      const selectedModelsMap =
        settings[`projectModels_${projectId}`] && typeof settings[`projectModels_${projectId}`] === 'object'
          ? (settings[`projectModels_${projectId}`] as Record<string, unknown>)
          : {}
      const curationModels = readPipeModels()
      const curationByKey = new Map<string, Record<string, unknown>>()
      for (const model of curationModels) {
        const pid = String(model.providerId || '').toLowerCase()
        const mid = String(model.originalModelId || '').toLowerCase()
        if (!pid || !mid) continue
        curationByKey.set(`${pid}::${mid}`, model)
        if (mid.includes('/')) curationByKey.set(`${pid}::${mid.split('/').slice(1).join('/')}`, model)
        if (model.forShowModelId) curationByKey.set(`${pid}::${String(model.forShowModelId).toLowerCase()}`, model)
        if (model.forShowModelName) curationByKey.set(`${pid}::${String(model.forShowModelName).toLowerCase()}`, model)
      }
      type ScopedModel = {
        providerId: string
        modelId: string
        name: string
        inputPrice: number
        outputPrice: number
        contextWindow: number
        capabilities: unknown
        isActive: boolean
      }
      const scopedModels: ScopedModel[] = []
      for (const providerId of selectedProviderIds) {
        const pid = providerId.toLowerCase()
        const configured = Array.isArray(selectedModelsMap[pid])
          ? (selectedModelsMap[pid] as unknown[]).map(String)
          : []
        const modelIds =
          configured.length > 0
            ? configured
            : curationModels
                .filter((m) => String(m.providerId || '').toLowerCase() === pid)
                .map((m) => String(m.originalModelId || ''))
                .filter(Boolean)
        for (const modelId of modelIds) {
          const mid = modelId.toLowerCase()
          const hit =
            curationByKey.get(`${pid}::${mid}`) ||
            curationByKey.get(`${pid}::${mid.split('/').slice(-1)[0]}`)
          scopedModels.push({
            providerId,
            modelId,
            name: String(hit?.forShowModelName || hit?.forShowModelId || hit?.originalModelName || modelId),
            inputPrice: Number(hit?.forShowInputPrice ?? hit?.originalInputPrice ?? 0) || 0,
            outputPrice: Number(hit?.forShowOutputPrice ?? hit?.originalOutputPrice ?? 0) || 0,
            contextWindow: Number(hit?.forShowContextWindow ?? hit?.originalContextWindow ?? 0) || 0,
            capabilities: toOpenCodeCapabilities(hit?.capabilities),
            isActive: hit?.isActive !== false && hit?.isActive !== 0,
          })
        }
      }
      let freeModelsCount = 0
      let paidModelsCount = 0
      let lowestRateModel: Record<string, unknown> | null = null
      let highestRateModel: Record<string, unknown> | null = null
      let maxContextModel: Record<string, unknown> | null = null
      let minContextModel: Record<string, unknown> | null = null
      for (const model of scopedModels) {
        if (model.contextWindow > 0) {
          const ctx = {
            id: model.modelId,
            name: model.name,
            providerId: model.providerId,
            contextWindow: model.contextWindow,
          }
          if (!maxContextModel || model.contextWindow > Number(maxContextModel.contextWindow)) maxContextModel = ctx
          if (!minContextModel || model.contextWindow < Number(minContextModel.contextWindow)) minContextModel = ctx
        }
        if (model.inputPrice === 0 && model.outputPrice === 0) {
          freeModelsCount++
          continue
        }
        paidModelsCount++
        const candidate = {
          id: model.modelId,
          name: model.name,
          providerId: model.providerId,
          inputPrice: model.inputPrice,
          outputPrice: model.outputPrice,
          combinedRate: model.inputPrice + model.outputPrice,
        }
        if (
          !lowestRateModel ||
          (candidate.inputPrice > 0 && Number(lowestRateModel.inputPrice) === 0) ||
          (candidate.inputPrice > 0 &&
            Number(lowestRateModel.inputPrice) > 0 &&
            candidate.inputPrice < Number(lowestRateModel.inputPrice)) ||
          (candidate.inputPrice === Number(lowestRateModel.inputPrice) &&
            candidate.combinedRate < Number(lowestRateModel.combinedRate))
        ) {
          lowestRateModel = candidate
        }
        if (
          !highestRateModel ||
          candidate.inputPrice > Number(highestRateModel.inputPrice) ||
          (candidate.inputPrice === Number(highestRateModel.inputPrice) &&
            candidate.combinedRate > Number(highestRateModel.combinedRate))
        ) {
          highestRateModel = candidate
        }
      }

      // ---- combos and connected providers ----
      const combos = listResourceData('combos')
      const recordedComboIds = Array.isArray(settings[`projectCombos_${projectId}`])
        ? (settings[`projectCombos_${projectId}`] as unknown[]).map(String)
        : []
      const recordedSet = recordedComboIds.length > 0 ? new Set(recordedComboIds) : null
      const projectCombos = combos.filter((combo) =>
        recordedSet
          ? recordedSet.has(String(combo.id)) ||
            recordedSet.has(String(combo.name)) ||
            String(combo.userId || '') === projectId
          : !combo.userId || String(combo.userId) === projectId,
      )
      const providerAliasMap = new Map<string, string>()
      for (const node of listResourceData('provider-nodes')) {
        const canonical = String(node.prefix || node.id || node.name || '').toLowerCase()
        if (!canonical) continue
        for (const value of [node.id, node.prefix, node.name]) {
          if (value) providerAliasMap.set(String(value).toLowerCase(), canonical)
        }
      }
      const selectedWithAliases = new Set<string>()
      for (const provider of selectedProviderIds) {
        const low = provider.toLowerCase()
        selectedWithAliases.add(low)
        const canonical = providerAliasMap.get(low)
        if (canonical) selectedWithAliases.add(canonical)
      }
      const connectedProvidersCount = listResourceData('connections').filter((conn) => {
        if (!conn.isActive || !conn.provider) return false
        const low = String(conn.provider).toLowerCase()
        return selectedWithAliases.has(low) || selectedWithAliases.has(providerAliasMap.get(low) || '')
      }).length

      // ---- attached custom providers, users and project keys ----
      const customProviderKeys = listResourceData(`user-custom-providers:${projectId}`)
      const customProvidersTotal = customProviderKeys.length
      const customProvidersEnabled = customProviderKeys.filter((k) => Number(k.isActive ?? 1) !== 0).length
      // Mirrors the dashboard's "Users & API Keys" card, which counts project
      // rows (website domains) rather than end users stored under them.
      const projectRows = db
        .query("SELECT id, isBanned FROM users WHERE userEmail IS NULL OR userEmail NOT LIKE '%@%'")
        .all() as Array<{ id: string; isBanned?: number }>
      const usersTotal = projectRows.length
      const usersBanned = projectRows.filter((u) => Boolean(u.isBanned)).length
      const usersActive = usersTotal - usersBanned
      const projectKeys = (
        db.query('SELECT id, userId, isActive FROM api_keys').all() as Array<{
          id: string
          userId?: string | null
          isActive?: number
        }>
      ).filter((k) => String(k.userId || '') === projectId)
      const apiKeysTotal = projectKeys.length
      const apiKeysActive = projectKeys.filter((k) => Number(k.isActive) !== 0).length
      const apiKeysDisabled = apiKeysTotal - apiKeysActive
      const projectLimits = listResourceData('limits').filter((l) => String(l.userId || '') === projectId)

      const projectPlanSetup = safeJsonParse<Record<string, unknown> | null>(projectRow.planSetup, null)
      const planTier = String(projectRow.planTier || 'free')
      const rpmLimit = Number(projectPlanSetup?.rpmLimit ?? projectRow.rpmLimit ?? 0)
      const tokenBudget = Number(projectPlanSetup?.tokenBudget ?? projectRow.tokenBudget ?? 0)
      const budgetUsedTokens = Math.max(Number(projectPlanSetup?.tokensUsed ?? projectRow.tokensUsed ?? 0), totalTokens)
      const budgetUsedPct =
        tokenBudget <= 0 ? 0 : Math.min(100, Math.round((budgetUsedTokens / tokenBudget) * 1000) / 10)

      const plans = listResourceData('plans')
        .filter((plan) => !plan.websiteId || String(plan.websiteId) === projectId)
        .map(serializePlanRow)

      const customProviderNodes = listResourceData('provider-nodes').map((node) => ({
        id: String(node.id || ''),
        name: String(node.name || node.prefix || node.id || ''),
        prefix: String(node.prefix || ''),
        baseUrl: String(node.baseUrl || ''),
        isActive: node.isActive !== false && node.enabled !== false,
        modelsCount: Array.isArray(node.modelIds) ? node.modelIds.length : 0,
      }))
      const customProvidersActive = customProviderNodes.filter((p) => p.isActive).length

      return json({
        ok: true,
        period,
        project: serializeProjectRow(projectRow),
        plans: {
          total: plans.length,
          items: plans,
        },
        customProviders: {
          total: customProviderNodes.length,
          active: customProvidersActive,
          items: customProviderNodes,
        },
        analytics: {
          combosTotal: projectCombos.length,
          combosActive: projectCombos.filter((combo) => combo.isActive !== false).length,
          selectedProvidersCount: selectedProviderIds.length,
          connectedProvidersCount,
          pipeModelsTotal: scopedModels.length,
          pipeModelsActive: scopedModels.filter((m) => m.isActive).length,
          freeModelsCount,
          paidModelsCount,
          lowestRateModel,
          highestRateModel,
          maxContextModel,
          minContextModel,
          totalTokens,
          promptTokens,
          completionTokens,
          cachedTokens,
          cacheHitPct,
          totalRequests,
          totalErrors,
          totalCost,
          successRate,
          topModelByTokens: topModels[0] ?? null,
          topModels: topModels.slice(0, 4),
          topProviders: topProviders.slice(0, 4),
          customProvidersTotal,
          customProvidersEnabled,
          customProvidersDisabled: customProvidersTotal - customProvidersEnabled,
          usersTotal,
          usersActive,
          usersBanned,
          apiKeysTotal,
          apiKeysActive,
          apiKeysDisabled,
          planTier,
          planMode: 'limited',
          rpmLimit,
          tokenBudget,
          budgetUsedTokens,
          budgetUsedPct,
          limitsTotal: projectLimits.length,
          limitsActive: projectLimits.filter((l) => Boolean(l.isActive)).length,
          limitsFallback: projectLimits.filter((l) => l.onExhaustion === 'fallback').length,
        },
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
    // GLM (Z.ai) reset cards. The UI calls this for provider == "glm"; without
    // an explicit route it fell into the generic /api/usage/ handler and got a
    // fake empty 200.
    if (
      pathname.startsWith('/api/usage/') &&
      pathname.endsWith('/glm-reset-cards') &&
      (method === 'GET' || method === 'POST')
    ) {
      const connectionId = decodeURIComponent(
        pathname.slice('/api/usage/'.length, -'/glm-reset-cards'.length),
      )
      const connections = await ensureSeeded('connections')
      const conn = connections.find((c) => String(c.id || '') === connectionId)
      if (!conn) return json({ availableCount: 0, cards: [], error: 'Connection not found' }, 404)
      const apiKey = String(conn.apiKey || '').trim()
      if (!apiKey) return json({ availableCount: 0, cards: [], error: 'Connection has no API key' }, 400)
      const psd =
        conn.providerSpecificData && typeof conn.providerSpecificData === 'object'
          ? (conn.providerSpecificData as Record<string, unknown>)
          : {}
      const resetBase =
        psd.apiRegion === 'china'
          ? 'https://open.bigmodel.cn/api/biz/customer-package-reset'
          : 'https://api.z.ai/api/biz/customer-package-reset'
      const resetHeaders: Record<string, string> = {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      }
      const orgId = String(
        psd.glmOrganizationId || psd.bigmodelOrganization || psd.glmOrganization || '',
      ).trim()
      const projectId = String(psd.glmProjectId || psd.bigmodelProject || psd.glmProject || '').trim()
      if (orgId && projectId) {
        resetHeaders['bigmodel-organization'] = orgId
        resetHeaders['bigmodel-project'] = projectId
      }
      const firstString = (record: Record<string, unknown>, keys: string[]): string => {
        for (const k of keys) {
          const v = record[k]
          if (typeof v === 'string' && v.trim()) return v.trim()
          if (typeof v === 'number' && Number.isFinite(v)) return String(v)
        }
        return ''
      }
      const isUnavailableCard = (record: Record<string, unknown>): boolean => {
        const status = String(record.status ?? record.state ?? record.code ?? '')
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '')
        if (['consumed', 'redeeming', 'redeemed', 'used', 'expired', 'unavailable'].includes(status)) return true
        return record.available === false || record.consumed === true || record.redeemed === true
      }
      const parseCards = (payload: Record<string, unknown>) => {
        const data =
          payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data)
            ? (payload.data as Record<string, unknown>)
            : {}
        const cards: Array<{ recordId: string; type: 'FIVE_HOUR' | 'WEEK'; expiresAt: string }> = []
        for (const [bucket, type] of [
          ['fiveHourResets', 'FIVE_HOUR'],
          ['weekResets', 'WEEK'],
        ] as const) {
          const entries = data[bucket]
          if (!Array.isArray(entries)) continue
          for (const entry of entries) {
            if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
            const record = entry as Record<string, unknown>
            if (isUnavailableCard(record)) continue
            const recordId = firstString(record, ['recordId', 'id', 'packageResetId', 'resetId'])
            if (!recordId) continue
            const expiresAt = firstString(record, ['expireTime', 'expiredTime', 'expiresAt', 'endTime'])
            if (expiresAt) {
              const ts = Date.parse(expiresAt.replace(' ', 'T'))
              if (Number.isFinite(ts) && ts <= Date.now()) continue
            }
            cards.push({ recordId, type, expiresAt })
          }
        }
        return cards
      }
      const envelopeOk = (payload: Record<string, unknown>): boolean =>
        payload.success === true && (payload.code === 0 || payload.code === 200)
      try {
        if (method === 'GET') {
          const res = await fetch(`${resetBase}/list?targetType=PERSONAL`, {
            headers: resetHeaders,
            signal: AbortSignal.timeout(15_000),
          })
          const text = await res.text()
          let payload: Record<string, unknown> = {}
          try {
            payload = text ? (JSON.parse(text) as Record<string, unknown>) : {}
          } catch {
            payload = { message: text.slice(0, 300) }
          }
          if (!res.ok || !envelopeOk(payload)) {
            const message = String(payload.msg ?? payload.message ?? `HTTP ${res.status}`)
            return json({ availableCount: 0, cards: [], error: message }, res.ok ? 502 : res.status)
          }
          const cards = parseCards(payload)
          return json({ availableCount: cards.length, cards })
        }
        const body = await readBody(req)
        const recordId = String(body.recordId || '').trim()
        const resetType = String(body.type || '').trim().toUpperCase()
        if (!recordId || (resetType !== 'FIVE_HOUR' && resetType !== 'WEEK')) {
          return json(
            { reset: false, code: 'invalid_request', message: 'recordId and type (FIVE_HOUR|WEEK) are required', recordId, type: resetType, requestId: '' },
            400,
          )
        }
        const requestId = randomUUID()
        const numericId = Number(recordId)
        const res = await fetch(`${resetBase}/use`, {
          method: 'POST',
          headers: { ...resetHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetType: 'PERSONAL',
            resetType,
            recordId: Number.isFinite(numericId) ? numericId : recordId,
            requestId,
          }),
          signal: AbortSignal.timeout(15_000),
        })
        const text = await res.text()
        let payload: Record<string, unknown> = {}
        try {
          payload = text ? (JSON.parse(text) as Record<string, unknown>) : {}
        } catch {
          payload = { message: text.slice(0, 300) }
        }
        const ok = res.ok && envelopeOk(payload)
        const message = String(payload.msg ?? payload.message ?? (ok ? 'Reset card redeemed' : `HTTP ${res.status}`))
        return json(
          {
            reset: ok,
            code: String(payload.code ?? res.status),
            message,
            recordId,
            type: resetType,
            requestId,
            ...(!ok && /already|used|consume/i.test(message) ? { alreadyUsed: true } : {}),
          },
          ok ? 200 : res.ok ? 502 : res.status,
        )
      } catch (error) {
        return json(
          {
            availableCount: 0,
            cards: [],
            reset: false,
            code: 'request_failed',
            message: error instanceof Error ? error.message : String(error),
            recordId: '',
            type: '',
            requestId: '',
          },
          502,
        )
      }
    }
    if (pathname === '/api/cache') {
      const cachePeriodCutoff = (period: string): string | null => {
        const match = /^(\d+)([hdwm])$/.exec(period)
        if (!match) return null
        const unit = { h: 3_600_000, d: 86_400_000, w: 604_800_000, m: 2_592_000_000 }[
          match[2] as 'h' | 'd' | 'w' | 'm'
        ]
        return new Date(Date.now() - Number(match[1]) * unit).toISOString()
      }
      if (method === 'GET') {
        const period = url.searchParams.get('period') || url.searchParams.get('trendHours') || '24h'
        const cutoff = cachePeriodCutoff(period)
        const rows = db.query('SELECT * FROM cache_entries').all() as Array<Record<string, unknown>>
        const hits = rows.reduce((sum, r) => sum + Number(r.hits || 0), 0)
        const tokensSaved = rows.reduce((sum, r) => sum + Number(r.savedTokens || 0), 0)
        const where = cutoff ? 'WHERE createdAt >= ?' : ''
        const params = cutoff ? [cutoff] : []
        const usage = db
          .query(
            `SELECT COUNT(*) as totalRequests,
                    COALESCE(SUM(promptTokens),0) as inputTokens,
                    COALESCE(SUM(cachedTokens),0) as cachedTokens,
                    COALESCE(SUM(CASE WHEN cachedTokens > 0 THEN 1 ELSE 0 END),0) as cachedRequests
             FROM usage_logs ${where}`,
          )
          .get(...params) as Record<string, number>
        // Every request that was not served from cache is a miss; the period's
        // usage rows are the authoritative request count.
        const misses = Math.max(0, Number(usage.totalRequests || 0) - hits)
        const providerRows = db
          .query(
            `SELECT provider, COUNT(*) as requests, COALESCE(SUM(promptTokens),0) as inputTokens,
                    COALESCE(SUM(cachedTokens),0) as cachedTokens
             FROM usage_logs ${where} GROUP BY provider`,
          )
          .all(...params) as Array<Record<string, unknown>>
        const byProvider: Record<string, Record<string, number>> = {}
        for (const r of providerRows) {
          byProvider[String(r.provider || 'direct')] = {
            requests: Number(r.requests || 0),
            totalRequests: Number(r.requests || 0),
            inputTokens: Number(r.inputTokens || 0),
            cachedTokens: Number(r.cachedTokens || 0),
            cacheCreationTokens: 0,
          }
        }
        const trendRows = db
          .query(
            `SELECT substr(createdAt,1,13) as hour, COUNT(*) as requests,
                    COALESCE(SUM(CASE WHEN cachedTokens > 0 THEN 1 ELSE 0 END),0) as cachedRequests,
                    COALESCE(SUM(promptTokens),0) as inputTokens,
                    COALESCE(SUM(cachedTokens),0) as cachedTokens
             FROM usage_logs ${where} GROUP BY hour ORDER BY hour`,
          )
          .all(...params) as Array<Record<string, unknown>>
        const all = getAllSettings()
        return json({
          semanticCache: {
            memoryEntries: semanticCacheMemory.size,
            dbEntries: rows.length,
            hits,
            misses,
            hitRate: hits + misses > 0 ? `${((hits / (hits + misses)) * 100).toFixed(1)}%` : '0.0%',
            tokensSaved,
          },
          promptCache: {
            totalRequests: Number(usage.totalRequests || 0),
            requestsWithCacheControl: Number(usage.cachedRequests || 0),
            totalInputTokens: Number(usage.inputTokens || 0),
            totalCachedTokens: Number(usage.cachedTokens || 0),
            totalCacheCreationTokens: 0,
            tokensSaved: Number(usage.cachedTokens || 0),
            estimatedCostSaved: 0,
            byProvider,
            lastUpdated: new Date().toISOString(),
            period,
          },
          trend: trendRows.map((r) => ({
            timestamp: `${String(r.hour)}:00:00.000Z`,
            requests: Number(r.requests || 0),
            cachedRequests: Number(r.cachedRequests || 0),
            inputTokens: Number(r.inputTokens || 0),
            cachedTokens: Number(r.cachedTokens || 0),
            cacheCreationTokens: 0,
          })),
          idempotency: {
            activeKeys: (
              db.query("SELECT COUNT(*) as cnt FROM providers WHERE collection = 'idempotency-keys'").get() as {
                cnt: number
              }
            ).cnt,
            windowMs: 24 * 60 * 60 * 1000,
          },
          config: { semanticCacheEnabled: all.semanticCacheEnabled !== false },
        })
      }
      if (method === 'DELETE') {
        const model = url.searchParams.get('model')
        const signature = url.searchParams.get('signature')
        const staleMsParam = url.searchParams.get('staleMs')
        if ([model, signature, staleMsParam].filter(Boolean).length > 1) {
          return json(
            { success: false, error: 'Only one of model, signature or staleMs may be provided.' },
            400,
          )
        }
        let count = 0
        let scope = 'all'
        if (model) {
          scope = 'model'
          count = db.prepare('DELETE FROM cache_entries WHERE model = ?').run(model).changes
        } else if (signature) {
          scope = 'signature'
          count = db.prepare('DELETE FROM cache_entries WHERE promptHash = ?').run(signature).changes
        } else if (staleMsParam) {
          const staleMs = Number(staleMsParam)
          if (!Number.isFinite(staleMs) || staleMs <= 0) {
            return json({ success: false, error: 'staleMs must be a positive integer.' }, 400)
          }
          scope = 'stale'
          const cutoff = new Date(Date.now() - staleMs).toISOString()
          count = db.prepare('DELETE FROM cache_entries WHERE updatedAt < ?').run(cutoff).changes
        } else {
          count = db.prepare('DELETE FROM cache_entries').run().changes
        }
        semanticCacheMemory.clear()
        return json({ success: true, ok: true, count, invalidated: count, scope })
      }
    }
    if (pathname === '/api/cache/entries') {
      if (method === 'GET') {
        const page = Math.max(1, Number(url.searchParams.get('page') || 1))
        const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 20)))
        const search = String(url.searchParams.get('search') || '').trim()
        const model = String(url.searchParams.get('model') || '').trim()
        const sortByRaw = String(url.searchParams.get('sortBy') || 'updatedAt')
        const sortBy = ['createdAt', 'updatedAt', 'hits', 'savedTokens', 'model'].includes(sortByRaw)
          ? sortByRaw
          : 'updatedAt'
        const sortOrder = String(url.searchParams.get('sortOrder') || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC'
        const clauses: string[] = []
        const params: unknown[] = []
        if (model) {
          clauses.push('model = ?')
          params.push(model)
        }
        if (search) {
          clauses.push('(model LIKE ? OR promptHash LIKE ? OR id LIKE ?)')
          params.push(`%${search}%`, `%${search}%`, `%${search}%`)
        }
        const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
        const total = (
          db.query(`SELECT COUNT(*) as cnt FROM cache_entries ${where}`).get(...params) as { cnt: number }
        ).cnt
        const rows = db
          .query(`SELECT * FROM cache_entries ${where} ORDER BY ${sortBy} ${sortOrder} LIMIT ? OFFSET ?`)
          .all(...params, limit, (page - 1) * limit) as Array<Record<string, unknown>>
        return json({
          entries: rows.map((r) => ({
            id: String(r.id || ''),
            signature: String(r.promptHash || ''),
            model: String(r.model || ''),
            hit_count: Number(r.hits || 0),
            tokens_saved: Number(r.savedTokens || 0),
            created_at: String(r.createdAt || ''),
            expires_at: String(r.expiresAt || ''),
          })),
          pagination: {
            page,
            limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / limit)),
          },
        })
      }
      if (method === 'DELETE') {
        const id = url.searchParams.get('id')
        const count = id
          ? db.prepare('DELETE FROM cache_entries WHERE id = ?').run(id).changes
          : db.prepare('DELETE FROM cache_entries').run().changes
        semanticCacheMemory.clear()
        return json({ success: true, ok: true, count })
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
          ? db.query(`SELECT id, keyName, keyDisplay, userId, isActive FROM api_keys WHERE userId IN (${userIds.map(() => '?').join(',')}) ORDER BY createdAt DESC LIMIT 10`).all(...userIds)
          : db.query('SELECT id, keyName, keyDisplay, userId, isActive FROM api_keys ORDER BY createdAt DESC LIMIT 10').all()
      ) as Array<Record<string, unknown>>
      const keys = rows.map((r) => ({
        id: String(r.id || ''),
        keyName: String(r.keyName || ''),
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
    if (pathname === '/api/usage/stream' && method === 'GET') {
      const encoder = new TextEncoder()
      const buildSnapshot = () => {
        const recent = db
          .query('SELECT * FROM usage_logs ORDER BY createdAt DESC LIMIT 20')
          .all() as Array<Record<string, unknown>>
        const latestError = recent.find((row) => Number(row.status || 200) >= 400)
        return {
          recentRequests: recent.map((row) => ({
            id: String(row.id || ''),
            timestamp: String(row.createdAt || ''),
            provider: String(row.provider || 'direct'),
            model: String(row.model || ''),
            status: Number(row.status || 200),
            latencyMs: Number(row.latencyMs || 0),
            promptTokens: Number(row.promptTokens || 0),
            completionTokens: Number(row.completionTokens || 0),
          })),
          activeRequests: snapshotActiveRequests(),
          errorProvider: latestError ? String(latestError.provider || '') : '',
        }
      }
      let timer: ReturnType<typeof setInterval> | null = null
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          const send = (payload: unknown) => {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`))
          }
          send(buildSnapshot())
          timer = setInterval(() => {
            try {
              send(buildSnapshot())
            } catch {
              if (timer) clearInterval(timer)
              timer = null
              try {
                controller.close()
              } catch {}
            }
          }, 5000)
        },
        cancel() {
          if (timer) clearInterval(timer)
          timer = null
        },
      })
      return new Response(stream, {
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
          ...corsHeaders(corsOriginStore.getStore() ?? null),
        },
      })
    }
    if (pathname.startsWith('/api/usage/')) {
      const usageRest = pathname.slice('/api/usage/'.length)
      const [rawConnectionId, action, actionId] = usageRest.split('/')
      const connectionId = decodeURIComponent(rawConnectionId || '')
      if (connectionId && !['stats', 'dashboard', 'chart', 'api-keys', 'stream'].includes(connectionId)) {
        const connection = (await ensureSeeded('connections')).find(
          (entry) => String(entry.id || '') === connectionId,
        )
        if (!connection) return json({ error: 'Connection not found' }, 404)
        const provider = String(connection.provider || connection.name || connectionId)
        const providerAlias = String(connection.name || provider)
        if (!action && method === 'GET') {
          const agg = db
            .query(
              'SELECT COUNT(*) AS requests, COALESCE(SUM(promptTokens + completionTokens), 0) AS tokens, COALESCE(SUM(costMicros), 0) AS costMicros FROM usage_logs WHERE provider = ? OR provider = ?',
            )
            .get(provider, providerAlias) as { requests?: number; tokens?: number; costMicros?: number } | null
          return json({
            plan: provider,
            quotas: [
              {
                name: 'Local gateway usage',
                displayName: providerAlias,
                used: Number(agg?.tokens || 0),
                total: 0,
                unlimited: true,
                remaining: 0,
                remainingPercentage: 100,
                resetAt: '',
              },
            ],
            requests: Number(agg?.requests || 0),
            costMicros: Number(agg?.costMicros || 0),
          })
        }
        if (
          (action === 'reset-credits' || action === 'claude-reset-credits') &&
          method === 'GET'
        ) {
          const rows = db
            .query('SELECT data FROM providers WHERE collection = ? ORDER BY updatedAt ASC')
            .all(`connection-reset-credits:${connectionId}`) as Array<{ data: string }>
          const credits = rows.map((row) => parseResourceData(row.data))
          return json({ credits, availableCount: credits.length })
        }
        if (
          (action === 'reset-credits' && actionId === 'consume') ||
          (action === 'claude-reset-credits' && actionId === 'consume')
        ) {
          if (method !== 'POST') return json({ error: 'Method not allowed' }, 405)
          const body = await readBody(req)
          const selectionToken = String(body.selectionToken || '').trim()
          const idempotencyKey = String(body.idempotencyKey || '').trim()
          if (!selectionToken) {
            return json({ outcome: 'error', error: 'selectionToken is required', code: 'invalid_selection' })
          }
          if (idempotencyKey) {
            const prior = db
              .query('SELECT data FROM providers WHERE collection = ? AND id = ?')
              .get('connection-reset-redemptions', idempotencyKey) as { data: string } | null
            if (prior) {
              return json({ ...(JSON.parse(prior.data) as Record<string, unknown>), outcome: 'alreadyRedeemed' })
            }
          }
          const row = db
            .query('SELECT id, data FROM providers WHERE collection = ? AND id = ?')
            .get(`connection-reset-credits:${connectionId}`, selectionToken) as
            | { id: string; data: string }
            | null
          if (!row) {
            return json({ outcome: 'error', error: 'Reset credit not found', code: 'no_credit' })
          }
          const now = new Date().toISOString()
          const credit = parseResourceData(row.data) as Record<string, unknown>
          db.transaction(() => {
            db.prepare('DELETE FROM providers WHERE collection = ? AND id = ?').run(
              `connection-reset-credits:${connectionId}`,
              selectionToken,
            )
            if (idempotencyKey) {
              db.prepare(
                'INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)',
              ).run(
                'connection-reset-redemptions',
                idempotencyKey,
                JSON.stringify({
                  outcome: 'reset',
                  selectionToken,
                  idempotencyKey,
                  connectionId,
                  redeemedAt: now,
                }),
                0,
                now,
              )
            }
          })()
          return json({
            outcome: 'reset',
            selectionToken,
            idempotencyKey,
            credit,
          })
        }
        if (action === 'glm-reset-cards') {
          const collections = [`connection-glm-reset-cards:${connectionId}`, `glm-reset-cards:${connectionId}`]
          const readCards = () => {
            const cards: Array<Record<string, unknown>> = []
            for (const collection of collections) {
              const rows = db
                .query('SELECT id, data FROM providers WHERE collection = ? ORDER BY updatedAt ASC')
                .all(collection) as Array<{ id: string; data: string }>
              for (const row of rows) {
                const parsed = parseResourceData(row.data) as Record<string, unknown>
                cards.push({
                  ...parsed,
                  recordId: String(parsed.recordId || row.id),
                  type: String(parsed.type || 'FIVE_HOUR'),
                  expiresAt: String(parsed.expiresAt || ''),
                })
              }
            }
            return cards
          }
          if (method === 'GET') {
            const cards = readCards()
            return json({ availableCount: cards.length, cards })
          }
          if (method === 'POST') {
            const body = await readBody(req)
            const recordId = String(body.recordId || '').trim()
            const type = String(body.type || '').trim()
            if (!recordId) {
              return json({ reset: false, code: 'invalid_record', message: 'recordId is required', recordId, type })
            }
            let deleted = false
            for (const collection of collections) {
              const row = db
                .query('SELECT id, data FROM providers WHERE collection = ? AND id = ?')
                .get(collection, recordId) as { id: string; data: string } | null
              const target =
                row ||
                ((
                  db
                    .query('SELECT id, data FROM providers WHERE collection = ?')
                    .all(collection) as Array<{ id: string; data: string }>
                ).find((entry) => {
                  try {
                    return String((parseResourceData(entry.data) as Record<string, unknown>).recordId || '') === recordId
                  } catch {
                    return false
                  }
                }) ?? null)
              if (target) {
                db.prepare('DELETE FROM providers WHERE collection = ? AND id = ?').run(collection, target.id)
                deleted = true
                break
              }
            }
            return json({
              reset: deleted,
              alreadyUsed: !deleted,
              code: deleted ? 'reset' : 'no_card',
              message: deleted ? 'Reset card redeemed' : 'Reset card not found or already used',
              recordId,
              type,
              requestId: `glm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            })
          }
          return json({ error: 'Method not allowed' }, 405)
        }
      }
    }
    if (pathname === '/api/analytics/compression') {
      const period = url.searchParams.get('period') || '24h'
      const targetUserId = url.searchParams.get('userId')
      const { rows } = queryScopedUsageRows(period, targetUserId)
      const byMode: Record<string, { count: number; tokensSaved: number; avgSavingsPct: number; skipped: number }> = {}
      const byProvider: Record<string, { count: number; tokensSaved: number }> = {}
      const byModel: Record<string, { count: number; tokensSaved: number; avgSavingsPct: number }> = {}
      const trendMap = new Map<string, { hour: string; count: number; tokensSaved: number }>()
      let totalTokensSaved = 0
      let totalOriginalTokens = 0
      let totalDuration = 0
      let promptTokens = 0
      let completionTokens = 0
      let cacheReadTokens = 0
      let costMicros = 0
      let requestsWithReceipts = 0
      const savers: Array<{
        requestId: string
        timestamp: string
        provider: string
        model: string
        mode: string
        originalTokens: number
        compressedTokens: number
        tokensSaved: number
        savingsPct: number
        durationMs: number
        estimatedUsd: number
      }> = []
      for (const row of rows) {
        const saved = Math.max(0, Number(row.savedTokens || 0))
        const prompt = Math.max(0, Number(row.promptTokens || 0))
        const completion = Math.max(0, Number(row.completionTokens || 0))
        const cached = Math.max(0, Number(row.cachedTokens || 0))
        const latency = Math.max(0, Number(row.latencyMs || 0))
        const provider = String(row.provider || 'direct')
        const model = String(row.model || 'unknown')
        const timestamp = String(row.createdAt || new Date().toISOString())
        const mode = saved > 0 ? 'compression' : 'passthrough'
        const original = prompt + saved
        const savingsPct = original > 0 ? (saved / original) * 100 : 0
        totalTokensSaved += saved
        totalOriginalTokens += original
        totalDuration += latency
        promptTokens += prompt
        completionTokens += completion
        cacheReadTokens += cached
        costMicros += Math.max(0, Number(row.costMicros || 0))
        if (saved > 0 || cached > 0) requestsWithReceipts += 1
        const modeStats = byMode[mode] || { count: 0, tokensSaved: 0, avgSavingsPct: 0, skipped: 0 }
        modeStats.count += 1
        modeStats.tokensSaved += saved
        modeStats.avgSavingsPct += savingsPct
        byMode[mode] = modeStats
        const providerStats = byProvider[provider] || { count: 0, tokensSaved: 0 }
        providerStats.count += 1
        providerStats.tokensSaved += saved
        byProvider[provider] = providerStats
        const modelStats = byModel[model] || { count: 0, tokensSaved: 0, avgSavingsPct: 0 }
        modelStats.count += 1
        modelStats.tokensSaved += saved
        modelStats.avgSavingsPct += savingsPct
        byModel[model] = modelStats
        const parsed = Date.parse(timestamp)
        if (Number.isFinite(parsed)) {
          const hour = `${new Date(parsed).toISOString().slice(0, 13)}:00:00.000Z`
          const bucket = trendMap.get(hour) || { hour, count: 0, tokensSaved: 0 }
          bucket.count += 1
          bucket.tokensSaved += saved
          trendMap.set(hour, bucket)
        }
        if (saved > 0) {
          savers.push({
            requestId: String(row.id || ''),
            timestamp,
            provider,
            model,
            mode,
            originalTokens: original,
            compressedTokens: prompt,
            tokensSaved: saved,
            savingsPct,
            durationMs: latency,
            estimatedUsd: 0,
          })
        }
      }
      for (const stats of Object.values(byMode)) {
        stats.avgSavingsPct = stats.count > 0 ? stats.avgSavingsPct / stats.count : 0
      }
      for (const stats of Object.values(byModel)) {
        stats.avgSavingsPct = stats.count > 0 ? stats.avgSavingsPct / stats.count : 0
      }
      const paidTokens = promptTokens + completionTokens
      const costPerToken = paidTokens > 0 ? costMicros / paidTokens : 0
      const topSavers = savers
        .sort((a, b) => b.tokensSaved - a.tokensSaved)
        .slice(0, 10)
        .map((entry) => ({ ...entry, estimatedUsd: (entry.tokensSaved * costPerToken) / 1_000_000 }))
      return json({
        ok: true,
        totalRequests: rows.length,
        totalTokensSaved,
        avgSavingsPct: totalOriginalTokens > 0 ? (totalTokensSaved / totalOriginalTokens) * 100 : 0,
        avgDurationMs: rows.length > 0 ? Math.round(totalDuration / rows.length) : 0,
        byMode,
        byProvider,
        byModel,
        period,
        trend: Array.from(trendMap.values()).sort((a, b) => a.hour.localeCompare(b.hour)),
        truncatedProviders: 0,
        truncatedModels: 0,
        totalSkipped: 0,
        bySkipReason: {},
        validationFallbacks: 0,
        realUsage: {
          requestsWithReceipts,
          promptTokens,
          completionTokens,
          totalTokens: promptTokens + completionTokens,
          cacheReadTokens,
          cacheWriteTokens: 0,
          estimatedUsdSaved: (totalTokensSaved * costPerToken) / 1_000_000,
          bySource: { usage_logs: rows.length },
        },
        roiTokensPerMs: totalDuration > 0 ? totalTokensSaved / totalDuration : 0,
        topSavers,
      })
    }
    const webAsset = serveWebAsset(req, pathname)
    if (webAsset) return webAsset

    return json({ error: `Route not found: ${method} ${pathname}` }, 404)
    })
  },
})

const PROBE_RAW_LIMIT = 4000

function truncateProbeBody(text: string, limit = PROBE_RAW_LIMIT): string {
  const trimmed = String(text || '').trim()
  if (trimmed.length <= limit) return trimmed
  return `${trimmed.slice(0, limit)}… [truncated ${trimmed.length - limit} chars]`
}

function textFromContentParts(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((part) => {
      if (typeof part === 'string') return part
      if (part && typeof part === 'object') {
        const p = part as Record<string, unknown>
        if (typeof p.text === 'string') return p.text
        if (typeof p.content === 'string') return p.content
      }
      return ''
    })
    .filter(Boolean)
    .join('')
}

/**
 * Pull the human-readable answer out of whichever response envelope the
 * upstream speaks. A provider that answers in Anthropic, Gemini or Responses
 * shape used to fall through to the literal "OK", which is what made every
 * Test button look like it returned nothing.
 */
function extractUpstreamResponseText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return ''
  const p = payload as Record<string, unknown>
  // OpenAI chat completions.
  const choices = Array.isArray(p.choices) ? p.choices : []
  const choice = choices[0] as Record<string, unknown> | undefined
  if (choice) {
    const message = (choice.message && typeof choice.message === 'object' ? choice.message : {}) as Record<string, unknown>
    const content = textFromContentParts(message.content)
    if (content.trim()) return content
    if (typeof message.reasoning_content === 'string' && message.reasoning_content.trim()) {
      return `[reasoning] ${message.reasoning_content}`
    }
    if (typeof choice.text === 'string' && choice.text.trim()) return choice.text
  }
  // OpenAI Responses API.
  if (typeof p.output_text === 'string' && p.output_text.trim()) return p.output_text
  if (Array.isArray(p.output)) {
    const parts: string[] = []
    for (const item of p.output) {
      if (!item || typeof item !== 'object') continue
      const it = item as Record<string, unknown>
      if (!Array.isArray(it.content)) continue
      for (const c of it.content) {
        if (c && typeof c === 'object' && typeof (c as Record<string, unknown>).text === 'string') {
          parts.push(String((c as Record<string, unknown>).text))
        }
      }
    }
    if (parts.length) return parts.join('')
  }
  // Anthropic messages.
  if (Array.isArray(p.content)) {
    const parts = p.content
      .map((c) => (c && typeof c === 'object' && typeof (c as Record<string, unknown>).text === 'string' ? String((c as Record<string, unknown>).text) : ''))
      .filter(Boolean)
    if (parts.length) return parts.join('')
  }
  // Gemini generateContent.
  const candidates = Array.isArray(p.candidates) ? p.candidates : []
  const candidate = candidates[0] as Record<string, unknown> | undefined
  const candidateContent = candidate?.content as Record<string, unknown> | undefined
  if (candidateContent && Array.isArray(candidateContent.parts)) {
    const parts = candidateContent.parts
      .map((x) => (x && typeof x === 'object' && typeof (x as Record<string, unknown>).text === 'string' ? String((x as Record<string, unknown>).text) : ''))
      .filter(Boolean)
    if (parts.length) return parts.join('')
  }
  // Non-text lanes: say what came back instead of pretending it was empty.
  if (Array.isArray(p.data) && p.data.length > 0) {
    const first = p.data[0]
    if (first && typeof first === 'object') {
      const f = first as Record<string, unknown>
      if (typeof f.url === 'string') return `[media] ${f.url}`
      if (typeof f.b64_json === 'string') return `[media] base64 payload (${f.b64_json.length} chars)`
      if (Array.isArray(f.embedding)) return `[embedding] ${f.embedding.length} dimensions`
    }
  }
  return ''
}

function extractUpstreamErrorText(payload: unknown): string {
  if (!payload) return ''
  if (typeof payload === 'string') return payload
  if (typeof payload !== 'object') return ''
  const p = payload as Record<string, unknown>
  const err = p.error
  if (typeof err === 'string') return err
  if (err && typeof err === 'object') {
    const e = err as Record<string, unknown>
    if (typeof e.message === 'string') return e.message
    try {
      return JSON.stringify(err)
    } catch {
      return ''
    }
  }
  if (typeof p.message === 'string') return p.message
  if (typeof p.detail === 'string') return p.detail
  return ''
}

async function probeModelChatLive(
  providerId: string,
  modelId: string,
  prompt?: string,
): Promise<{ ok: boolean; response?: string; raw?: string; latencyMs: number; status: number; error?: string }> {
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
        max_tokens: 64,
        messages: [{ role: 'user', content: prompt || 'ping' }],
      }),
      signal: AbortSignal.timeout(12000),
    }, isKeyless)
    const latencyMs = Date.now() - start
    const bodyText = await res.text().catch(() => '')
    let payload: unknown = null
    try {
      payload = bodyText ? JSON.parse(bodyText) : null
    } catch {
      payload = null
    }
    const raw = truncateProbeBody(bodyText)
    if (!res.ok) {
      const errText = extractUpstreamErrorText(payload) || raw || `HTTP ${res.status}`
      return { ok: false, latencyMs, status: res.status, error: errText, ...(raw ? { raw } : {}) }
    }
    const text = extractUpstreamResponseText(payload)
    return {
      ok: true,
      response: text || raw || '(empty response body)',
      ...(raw ? { raw } : {}),
      latencyMs,
      status: res.status,
    }
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      status: 502,
      error: err instanceof Error ? err.message : 'Upstream probe failed',
    }
  }
}

// Runtime policy application after the server and database are ready.
void applyHeadroomRuntimeSettings()
applyRuntimeWatchdogs()
applyModelHealthScheduler()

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
    const row = db.query('SELECT data FROM providers WHERE collection = ? AND id = ?').get('proxy-pools', poolId) as { data: string } | null
    if (row?.data) {
      try {
        const pool = parseResourceData(row.data) as { proxyUrl?: string }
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
  const gate = await checkUpstreamUrl(targetUrl)
  if (!gate.ok) {
    return new Response(
      JSON.stringify({
        error: {
          message: `Blocked upstream target (${gate.reason || 'not allowed'})`,
          type: 'ssrf_blocked',
        },
      }),
      { status: 403, headers: { 'Content-Type': 'application/json' } },
    )
  }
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
function resolveUpstreamAuthHeaders(
  node: Record<string, unknown> | null,
  conn: Record<string, unknown> | null,
  upstreamKey: string,
): Record<string, string> {
  const nodePsd = (node?.providerSpecificData && typeof node.providerSpecificData === 'object'
    ? node.providerSpecificData
    : {}) as Record<string, unknown>
  const connPsd = (conn?.providerSpecificData && typeof conn.providerSpecificData === 'object'
    ? conn.providerSpecificData
    : {}) as Record<string, unknown>
  const psd = { ...nodePsd, ...connPsd }
  const psdHeaders =
    psd.headers && typeof psd.headers === 'object' ? (psd.headers as Record<string, string>) : {}
  const headers: Record<string, string> = {
    ...((node?.customHeaders as Record<string, string>) || {}),
    ...((conn?.customHeaders as Record<string, string>) || {}),
    ...psdHeaders,
  }
  const authType = String(conn?.authType || node?.authType || psd.authType || '').trim().toLowerCase()
  const isCookieAuth = authType === 'cookie' || authType === 'web-cookie'
  const cookieValue = String(conn?.cookie || psd.cookie || (isCookieAuth ? upstreamKey : '')).trim()
  if (cookieValue) headers.Cookie = cookieValue
  if (!upstreamKey) return headers
  // A custom Authorization/x-api-key header wins: some media providers reject
  // the default Bearer auth. Nodes can also declare the exact header/scheme.
  const hasCustomAuth = Object.keys(headers).some((name) => {
    const lower = name.toLowerCase()
    return lower === 'authorization' || lower === 'x-api-key'
  })
  if (hasCustomAuth) return headers
  // Cookie-only providers authenticate with the Cookie header alone; adding a
  // Bearer token that is really the cookie value would corrupt the request.
  if (isCookieAuth && (!cookieValue || cookieValue === upstreamKey)) return headers
  const headerName = String(conn?.apiKeyHeader || node?.apiKeyHeader || psd.apiKeyHeader || '').trim()
  const scheme = String(conn?.authScheme || node?.authScheme || psd.authScheme || 'bearer').trim().toLowerCase()
  if (headerName) {
    headers[headerName] = scheme === 'raw' || scheme === 'none' ? upstreamKey : `${scheme} ${upstreamKey}`
  } else {
    headers.Authorization = `Bearer ${upstreamKey}`
  }
  return headers
}

function awsCredentials(
  node: Record<string, unknown> | null,
  conn: Record<string, unknown> | null,
): { accessKeyId: string; secretAccessKey: string; sessionToken: string; region: string; service: string } | null {
  const nodePsd = (node?.providerSpecificData && typeof node.providerSpecificData === 'object'
    ? node.providerSpecificData
    : {}) as Record<string, unknown>
  const connPsd = (conn?.providerSpecificData && typeof conn.providerSpecificData === 'object'
    ? conn.providerSpecificData
    : {}) as Record<string, unknown>
  const psd = { ...nodePsd, ...connPsd }
  const accessKeyId = String(psd.accessKeyId || psd.awsAccessKeyId || psd.accessKey || '').trim()
  const secretAccessKey = String(psd.secretAccessKey || psd.awsSecretAccessKey || psd.secretKey || '').trim()
  if (!accessKeyId || !secretAccessKey) return null
  return {
    accessKeyId,
    secretAccessKey,
    sessionToken: String(psd.sessionToken || psd.awsSessionToken || '').trim(),
    region: String(psd.region || psd.awsRegion || 'us-east-1').trim(),
    service: String(psd.service || psd.awsService || 'bedrock').trim(),
  }
}

function awsUriEncode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
}

/**
 * Signs an upstream request with AWS Signature V4 when the provider node or
 * connection carries accessKeyId/secretAccessKey. Bedrock and other AWS
 * providers reject unsigned requests, so previously their keys were stored but
 * unusable.
 */
function signAwsRequest(
  headers: Record<string, string>,
  method: string,
  targetUrl: string,
  body: string | FormData | undefined,
  node: Record<string, unknown> | null,
  conn: Record<string, unknown> | null,
): void {
  const creds = awsCredentials(node, conn)
  if (!creds) return
  const url = new URL(targetUrl)
  const now = new Date()
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '')
  const dateStamp = amzDate.slice(0, 8)
  const payload = typeof body === 'string' ? body : ''
  const payloadHash = typeof body === 'string' ? createHash('sha256').update(payload).digest('hex') : 'UNSIGNED-PAYLOAD'

  headers.host = url.host
  headers['x-amz-date'] = amzDate
  headers['x-amz-content-sha256'] = payloadHash
  if (creds.sessionToken) headers['x-amz-security-token'] = creds.sessionToken

  const canonicalQuery = Array.from(url.searchParams.entries())
    .map(([k, v]) => [awsUriEncode(k), awsUriEncode(v)] as const)
    .sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])))
    .map(([k, v]) => `${k}=${v}`)
    .join('&')
  const signedNames = Object.keys(headers)
    .map((h) => h.toLowerCase())
    .filter((h) => h === 'host' || h === 'content-type' || h.startsWith('x-amz-'))
    .sort()
  const canonicalHeaders = signedNames
    .map((name) => {
      const original = Object.keys(headers).find((h) => h.toLowerCase() === name) as string
      return `${name}:${String(headers[original]).trim().replace(/\s+/g, ' ')}\n`
    })
    .join('')
  const signedHeaders = signedNames.join(';')
  const canonicalRequest = [
    method.toUpperCase(),
    url.pathname || '/',
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n')
  const scope = `${dateStamp}/${creds.region}/${creds.service}/aws4_request`
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    createHash('sha256').update(canonicalRequest).digest('hex'),
  ].join('\n')
  const hmac = (key: string | Buffer, data: string) => createHmac('sha256', key).update(data).digest()
  const kDate = hmac(`AWS4${creds.secretAccessKey}`, dateStamp)
  const kRegion = hmac(kDate, creds.region)
  const kService = hmac(kRegion, creds.service)
  const kSigning = hmac(kService, 'aws4_request')
  const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex')
  headers.Authorization =
    `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${scope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`
}

async function fetchUpstreamWithConnections(
  providerId: string,
  endpoint: string | ((candidate: Record<string, unknown> | null) => string),
  init: {
    method: string
    body?: string | FormData | ((candidate: Record<string, unknown> | null) => string | FormData)
    signal: AbortSignal
    headers?: Record<string, string>
  },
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
    const targetEndpoint = typeof endpoint === 'function' ? endpoint(candidate) : endpoint
    const candidateNode =
      candidate?.__node && typeof candidate.__node === 'object'
        ? (candidate.__node as Record<string, unknown>)
        : node
    const upstreamKey = String(candidate?.apiKey || candidate?.cookie || candidateNode?.apiKey || node?.apiKey || '').trim()
    const headers = { ...(init.headers || {}), ...resolveUpstreamAuthHeaders(candidateNode, candidate, upstreamKey) }
    const bodyForAttempt = typeof init.body === 'function' ? init.body(candidate) : init.body
    // Only declare JSON when there is actually a body. GET/DELETE requests
    // should not look like they are uploading JSON.
    if (!isMultipart && bodyForAttempt !== undefined && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json'
    }
    signAwsRequest(headers, init.method, targetEndpoint, bodyForAttempt, candidateNode, candidate)
    const hasNext = autoFallback && i < candidates.length - 1
    try {
      const res = await fetchWithProviderProxy(
        providerId,
        targetEndpoint,
        { method: init.method, body: bodyForAttempt, signal: init.signal, headers },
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

async function resolvePassthroughProvider(providerHint: string): Promise<{
  providerId: string
  node: Record<string, unknown> | null
  conns: Array<Record<string, unknown>>
}> {
  const nodes = await ensureSeeded('provider-nodes')
  const connections = (await ensureSeeded('connections')).filter((c) => c.isActive !== false)
  const hint = providerHint.trim().toLowerCase()
  const matchesProvider = (c: Record<string, unknown>) =>
    String(c.provider || '').toLowerCase() === hint ||
    String(c.name || '').toLowerCase() === hint ||
    (hint !== '' && String(c.name || '').toLowerCase().includes(hint))
  let conns = hint ? connections.filter(matchesProvider) : []
  let node = hint
    ? nodes.find((n) => [n.id, n.prefix, n.name].some((v) => String(v || '').toLowerCase() === hint))
    : undefined
  if (conns.length === 0 && node) {
    conns = connections.filter(
      (c) => String(c.provider || '').toLowerCase() === String(node?.id || '').toLowerCase(),
    )
  }
  if (conns.length === 0) {
    const first = connections.find((c) => String(c.baseUrl || '').trim()) || connections[0]
    if (first) {
      conns = [first]
      node =
        nodes.find((n) => String(n.id || '').toLowerCase() === String(first.provider || '').toLowerCase()) ||
        node
    }
  }
  if (!node) node = nodes.find((n) => String(n.baseUrl || '').trim())
  return {
    providerId: String(node?.id || conns[0]?.provider || '').trim(),
    node: node ?? null,
    conns,
  }
}

/**
 * Sliding-window RPM counter backed by SQLite, so limits survive restarts and
 * are shared by every process using the same database. The insert happens
 * first: concurrent callers each get a row, and any caller over the limit
 * removes its own row again.
 */
function consumeRpmLimit(bucketKey: string, limit: number, nowMs = Date.now()): boolean {
  if (!(limit > 0)) return true
  const windowStart = nowMs - 60_000
  const info = db.prepare('INSERT INTO rate_limit_events (bucket, ts) VALUES (?, ?)').run(bucketKey, nowMs)
  const row = db
    .query('SELECT COUNT(*) as cnt FROM rate_limit_events WHERE bucket = ? AND ts > ?')
    .get(bucketKey, windowStart) as { cnt?: number } | null
  db.prepare('DELETE FROM rate_limit_events WHERE ts <= ?').run(windowStart)
  if (Number(row?.cnt || 0) > limit) {
    db.prepare('DELETE FROM rate_limit_events WHERE rowid = ?').run(info.lastInsertRowid)
    return false
  }
  return true
}

function isExpiredTimestamp(value: unknown): boolean {
  if (value === null || value === undefined) return false
  const raw = String(value).trim()
  // Empty/"0"/"never" mean "no expiry". Anything else that cannot be parsed is
  // treated as expired so a typo cannot silently disable the check.
  if (!raw || raw === '0' || raw.toLowerCase() === 'never') return false
  const ts = Date.parse(raw)
  if (!Number.isFinite(ts)) return true
  return ts < Date.now()
}

// ── OAuth / credential helpers ─────────────────────────────────────────────

function base64Url(buf: Uint8Array): string {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function loadOAuthConfig(provider: string): Promise<Record<string, unknown>> {
  if (!provider) return {}
  const settings = getAllSettings()
  const map =
    settings.oauthProviders && typeof settings.oauthProviders === 'object'
      ? (settings.oauthProviders as Record<string, unknown>)
      : {}
  const nodes = await ensureSeeded('provider-nodes')
  const conns = await ensureSeeded('connections')
  const pLow = provider.toLowerCase()
  const node = nodes.find(
    (n) =>
      String(n.id || '').toLowerCase() === pLow ||
      String(n.prefix || '').toLowerCase() === pLow ||
      String(n.name || '').toLowerCase() === pLow,
  )
  const conn = conns.find(
    (c) => String(c.provider || '').toLowerCase() === pLow || String(c.name || '').toLowerCase().includes(pLow),
  )
  const pick = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})
  return {
    ...pick(node?.oauth),
    ...pick(conn?.oauth),
    ...pick(map[provider]),
  }
}

function buildOAuthAuthorizeUrl(
  cfg: Record<string, unknown>,
  opts: { state: string; redirectUri?: string; codeChallenge?: string; clientId?: string; baseUrl?: string },
): string {
  const raw = String(opts.baseUrl || cfg.authorizeUrl || '').trim()
  if (!raw) throw new Error('authorizeUrl is not configured')
  const u = new URL(raw)
  u.searchParams.set('response_type', String(cfg.responseType || 'code'))
  const clientId = String(opts.clientId || cfg.clientId || '')
  if (clientId) u.searchParams.set('client_id', clientId)
  if (opts.redirectUri) u.searchParams.set('redirect_uri', opts.redirectUri)
  if (cfg.scopes) u.searchParams.set('scope', String(cfg.scopes))
  if (opts.state) u.searchParams.set('state', opts.state)
  if (opts.codeChallenge) {
    u.searchParams.set('code_challenge', opts.codeChallenge)
    u.searchParams.set('code_challenge_method', 'S256')
  }
  const extra = cfg.extraParams && typeof cfg.extraParams === 'object' ? (cfg.extraParams as Record<string, unknown>) : {}
  for (const [k, v] of Object.entries(extra)) {
    if (v !== undefined && v !== null && String(v) !== '') u.searchParams.set(k, String(v))
  }
  return u.toString()
}

function saveProviderConnection(provider: string, fields: Record<string, unknown>): string {
  const now = new Date().toISOString()
  const rows = db
    .query("SELECT id, data FROM providers WHERE collection = 'connections'")
    .all() as Array<{ id: string; data: string }>
  let existing: { id: string; data: Record<string, unknown> } | null = null
  for (const row of rows) {
    try {
      const parsed = parseResourceData(row.data) as Record<string, unknown>
      const sameProvider = String(parsed.provider || '').toLowerCase() === provider.toLowerCase()
      const sameName = !fields.name || String(parsed.name || '') === String(fields.name)
      if (sameProvider && sameName) {
        existing = { id: row.id, data: parsed }
        break
      }
    } catch {
      // ignore malformed rows
    }
  }
  const id = existing?.id || `conn_${provider}_${Date.now()}`
  const item = {
    ...(existing?.data || {}),
    ...fields,
    id,
    provider,
    isActive: fields.isActive ?? existing?.data?.isActive ?? true,
    updatedAt: now,
    createdAt: existing?.data?.createdAt || now,
  }
  db.prepare(
    'INSERT OR REPLACE INTO providers (collection, id, data, sortOrder, updatedAt) VALUES (?, ?, ?, ?, ?)',
  ).run('connections', id, JSON.stringify(item), 0, now)
  return id
}

async function oauthExchange(opts: {
  provider: string
  cfg: Record<string, unknown>
  body: Record<string, unknown>
  redirectUri: string
  usePkce: boolean
}): Promise<Response> {
  const { provider, cfg, body, redirectUri, usePkce } = opts
  const tokenUrl = String(body.tokenUrl || cfg.tokenUrl || '').trim()
  const clientId = String(body.clientId || cfg.clientId || '').trim()
  const code = String(body.code || '').trim()
  if (!provider || !code) return json({ status: 'error', error: 'provider and code are required' }, 400)
  if (!tokenUrl || !clientId) {
    return json(
      { status: 'error', error: `OAuth token endpoint is not configured for "${provider}"` },
      400,
    )
  }
  const form = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    client_id: clientId,
  })
  if (redirectUri) form.set('redirect_uri', redirectUri)
  if (usePkce && body.codeVerifier) form.set('code_verifier', String(body.codeVerifier))
  const clientSecret = String(body.clientSecret || cfg.clientSecret || '')
  if (clientSecret) form.set('client_secret', clientSecret)
  try {
    const res = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: form,
    })
    const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>
    const accessToken = String(payload.access_token || payload.accessToken || '')
    if (!res.ok || !accessToken) {
      return json(
        {
          status: 'error',
          error: String(payload.error_description || payload.error || `Token exchange failed (${res.status})`),
        },
        400,
      )
    }
    const connectionId = saveProviderConnection(provider, {
      name: String(body.name || `${provider} OAuth`),
      apiKey: accessToken,
      refreshToken: String(payload.refresh_token || ''),
      authType: 'oauth',
      providerSpecificData: {
        tokenType: String(payload.token_type || 'Bearer'),
        scope: String(payload.scope || ''),
        expiresAt: payload.expires_in ? Date.now() + Number(payload.expires_in) * 1000 : undefined,
      },
    })
    return json({ status: 'success', connectionId })
  } catch (err) {
    return json({ status: 'error', error: err instanceof Error ? err.message : String(err) }, 400)
  }
}

interface WebProviderMeta {
  provider: string
  loginUrl: string
  domain: string
  cookieNames: string[]
}

function providerWebMeta(cfg: Record<string, unknown>, provider: string): WebProviderMeta {
  const defaults: Record<string, string> = {
    'gemini-web': 'https://gemini.google.com/app',
    'deepseek-web': 'https://chat.deepseek.com',
  }
  const loginUrl = String(cfg.loginUrl || cfg.website || cfg.authorizeUrl || defaults[provider] || '').trim()
  let domain = String(cfg.cookieDomain || '').trim()
  if (!domain && loginUrl) {
    try {
      domain = new URL(loginUrl).hostname
    } catch {
      domain = ''
    }
  }
  return {
    provider,
    loginUrl,
    domain,
    cookieNames: Array.isArray(cfg.cookieNames) ? cfg.cookieNames.map(String) : [],
  }
}

let cachedChromeCookiePassword: string | null = null
function chromeCookiePassword(): string {
  if (cachedChromeCookiePassword !== null) return cachedChromeCookiePassword
  for (const app of ['chrome', 'chromium', 'google-chrome']) {
    try {
      const res = Bun.spawnSync(['secret-tool', 'lookup', 'application', app])
      if (res.exitCode === 0) {
        const value = res.stdout.toString().trim()
        if (value) {
          cachedChromeCookiePassword = value
          return value
        }
      }
    } catch {
      // secret-tool is optional
    }
  }
  // Chromium's fallback when no keyring is available.
  cachedChromeCookiePassword = 'peanuts'
  return cachedChromeCookiePassword
}

function decryptChromeCookie(encrypted: Uint8Array, password: string): string {
  const buf = Buffer.from(encrypted)
  if (buf.length === 0) return ''
  const prefix = buf.subarray(0, 3).toString()
  if (prefix !== 'v10' && prefix !== 'v11') return buf.toString('utf8')
  const key = pbkdf2Sync(password, 'saltysalt', 1, 16, 'sha1')
  const decipher = createDecipheriv('aes-128-cbc', key, Buffer.alloc(16, ' '))
  let out = Buffer.concat([decipher.update(buf.subarray(3)), decipher.final()])
  // Chrome 130+ prefixes a 32-byte SHA256 of the host key on some platforms.
  if (out.length > 32 && out.subarray(0, 32).some((b) => b < 9 || (b > 13 && b < 32) || b > 126)) {
    out = out.subarray(32)
  }
  return out.toString('utf8')
}

async function readChromeCookies(meta: WebProviderMeta, profile: string): Promise<string> {
  if (!meta.domain) return ''
  const home = process.env.HOME || ''
  const roots = [
    path.join(home, '.config', 'google-chrome'),
    path.join(home, '.config', 'chromium'),
    path.join(home, '.config', 'microsoft-edge'),
    path.join(home, '.config', 'BraveSoftware', 'Brave-Browser'),
  ]
  const profileDir = profile.trim() || 'Default'
  const candidates: string[] = []
  for (const root of roots) {
    candidates.push(path.join(root, profileDir, 'Cookies'))
    candidates.push(path.join(root, profileDir, 'Network', 'Cookies'))
  }
  const src = candidates.find((p) => existsSync(p))
  if (!src) return ''
  // Chrome keeps the live database locked; copy it (and its WAL) first.
  const tmp = path.join(DB_DIR, `.chrome-cookies-${process.pid}-${Date.now()}.db`)
  try {
    writeFileSync(tmp, readFileSync(src))
    if (existsSync(`${src}-wal`)) writeFileSync(`${tmp}-wal`, readFileSync(`${src}-wal`))
    if (existsSync(`${src}-shm`)) writeFileSync(`${tmp}-shm`, readFileSync(`${src}-shm`))
    const copy = new Database(tmp)
    const rows = copy
      .query('SELECT host_key, name, value, encrypted_value, expires_utc FROM cookies WHERE host_key LIKE ?')
      .all(`%${meta.domain}%`) as Array<{
      host_key: string
      name: string
      value: string
      encrypted_value: Uint8Array
      expires_utc: number
    }>
    copy.close()
    const password = chromeCookiePassword()
    const parts: string[] = []
    for (const row of rows) {
      if (meta.cookieNames.length > 0 && !meta.cookieNames.includes(row.name)) continue
      const expires = Number(row.expires_utc || 0)
      if (expires > 0 && expires / 1e6 - 11644473600 < Date.now() / 1000) continue
      let value = row.value
      if (!value) {
        try {
          value = decryptChromeCookie(row.encrypted_value, password)
        } catch {
          value = ''
        }
      }
      if (value) parts.push(`${row.name}=${value}`)
    }
    return parts.join('; ')
  } catch {
    return ''
  } finally {
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        if (existsSync(`${tmp}${suffix}`)) unlinkSync(`${tmp}${suffix}`)
      } catch {
        // ignore cleanup failures
      }
    }
  }
}

async function captureBrowserCookies(meta: WebProviderMeta, timeoutMs: number): Promise<string> {
  if (meta.loginUrl) {
    try {
      Bun.spawn(['xdg-open', meta.loginUrl], { stdout: 'ignore', stderr: 'ignore' })
    } catch {
      // No desktop opener; the user can open the URL manually.
    }
  }
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    await Bun.sleep(3000)
    const cookie = await readChromeCookies(meta, '')
    if (cookie) return cookie
  }
  return ''
}

const codexLoopback: {
  server: ReturnType<typeof Bun.serve> | null
  state: string
  status: 'pending' | 'done' | 'error'
  connectionId?: string
  error?: string
} = { server: null, state: '', status: 'pending' }

async function startCodexLoopback(opts: {
  state: string
  codeVerifier: string
  redirectUri: string
  name: string
}): Promise<{ success: boolean; serverSide?: boolean; port?: number; reason?: string }> {
  stopCodexLoopback()
  codexLoopback.state = opts.state
  codexLoopback.status = 'pending'
  codexLoopback.connectionId = undefined
  codexLoopback.error = undefined
  try {
    codexLoopback.server = Bun.serve({
      port: 1455,
      hostname: '127.0.0.1',
      async fetch(cbReq) {
        const cbUrl = new URL(cbReq.url)
        const code = cbUrl.searchParams.get('code') || ''
        const error = cbUrl.searchParams.get('error_description') || cbUrl.searchParams.get('error') || ''
        if (error) {
          codexLoopback.status = 'error'
          codexLoopback.error = error
        } else if (code) {
          try {
            const cfg = await loadOAuthConfig('codex')
            const tokenUrl = String(cfg.tokenUrl || 'https://auth.openai.com/oauth/token')
            const clientId = String(cfg.clientId || 'app_EMoamEEZ73f0CkXaXp7hrann')
            const form = new URLSearchParams({
              grant_type: 'authorization_code',
              code,
              redirect_uri: opts.redirectUri,
              client_id: clientId,
              code_verifier: opts.codeVerifier,
            })
            const res = await fetch(tokenUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
              body: form,
            })
            const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>
            const accessToken = String(payload.access_token || '')
            if (!res.ok || !accessToken) {
              codexLoopback.status = 'error'
              codexLoopback.error = String(payload.error_description || payload.error || 'Token exchange failed')
            } else {
              codexLoopback.connectionId = saveProviderConnection('codex', {
                name: opts.name,
                apiKey: accessToken,
                refreshToken: String(payload.refresh_token || ''),
                authType: 'oauth',
                providerSpecificData: { tokenType: 'Bearer' },
              })
              codexLoopback.status = 'done'
            }
          } catch (err) {
            codexLoopback.status = 'error'
            codexLoopback.error = err instanceof Error ? err.message : String(err)
          }
        }
        return new Response(
          '<html><body style="font-family:sans-serif;padding:2rem"><h2>Login complete</h2><p>You can close this window and return to the dashboard.</p></body></html>',
          { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
        )
      },
    })
    return { success: true, serverSide: true, port: 1455 }
  } catch {
    codexLoopback.server = null
    return { success: false, reason: 'port_busy' }
  }
}

function codexLoopbackStatus(state: string): { status: string; connectionId?: string; error?: string } {
  if (!codexLoopback.server || codexLoopback.state !== state) return { status: 'unknown' }
  return {
    status: codexLoopback.status,
    ...(codexLoopback.connectionId ? { connectionId: codexLoopback.connectionId } : {}),
    ...(codexLoopback.error ? { error: codexLoopback.error } : {}),
  }
}

function stopCodexLoopback(): void {
  try {
    codexLoopback.server?.stop(true)
  } catch {
    // already stopped
  }
  codexLoopback.server = null
}

/**
 * Forwards management/media endpoints (files, batches, voices, sound effects)
 * that have no model lane. The provider is taken from X-Provider(-Id) or the
 * query string, otherwise the first active connection is used.
 */
function recordUsageEvent(ctx: {
  userId?: unknown
  apiKeyId?: unknown
  provider: string
  model: string
  comboName?: string
  promptTokens?: number
  completionTokens?: number
  latencyMs: number
  status: number
}): void {
  const promptTokens = Math.max(0, Number(ctx.promptTokens || 0))
  const completionTokens = Math.max(0, Number(ctx.completionTokens || 0))
  const total = promptTokens + completionTokens
  const billable = ctx.status >= 200 && ctx.status < 400 ? total : 0
  const nowIso = new Date().toISOString()
  try {
    const costMicros = estimateCostMicros(getAllSettings(), ctx.provider || 'direct', ctx.model || 'media', promptTokens, completionTokens)
    db.prepare(
      'INSERT INTO usage_logs (id, userId, apiKeyId, provider, model, promptTokens, completionTokens, cachedTokens, savedTokens, costMicros, latencyMs, status, comboName, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?)',
    ).run(
      `ul_${Date.now()}_${randomBytes(4).toString('hex')}`,
      ctx.userId ? String(ctx.userId) : null,
      ctx.apiKeyId ? String(ctx.apiKeyId) : null,
      ctx.provider || 'direct',
      ctx.model || 'media',
      promptTokens,
      completionTokens,
      costMicros,
      ctx.latencyMs,
      ctx.status,
      String(ctx.comboName || '') || null,
      nowIso,
    )
  } catch {
    // Usage accounting is best effort and must never fail the request.
  }
}

/**
 * Normalizes the many voice-list shapes providers return (OpenAI, ElevenLabs,
 * Google, Azure-style and generic arrays) into one flat list.
 */
function normalizeVoiceEntries(
  payload: unknown,
): Array<{ id: string; name: string; language?: string }> {
  const out: Array<{ id: string; name: string; language?: string }> = []
  const seen = new Set<string>()
  const push = (id: unknown, name: unknown, language: unknown): void => {
    const voiceId = String(id ?? '').trim()
    if (!voiceId || seen.has(voiceId)) return
    seen.add(voiceId)
    const lang = String(language ?? '').trim()
    out.push({
      id: voiceId,
      name: String(name ?? voiceId).trim() || voiceId,
      ...(lang ? { language: lang } : {}),
    })
  }
  const readLanguage = (entry: Record<string, unknown>): unknown => {
    const labels = entry.labels && typeof entry.labels === 'object' ? (entry.labels as Record<string, unknown>) : {}
    const codes = Array.isArray(entry.languageCodes) ? entry.languageCodes : []
    return (
      entry.language ||
      entry.locale ||
      entry.languageCode ||
      entry.language_code ||
      codes[0] ||
      labels.language ||
      labels.locale ||
      ''
    )
  }
  const walk = (value: unknown, fromVoices = false): void => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item, fromVoices)
      return
    }
    if (!value || typeof value !== 'object') return
    const obj = value as Record<string, unknown>
    const explicitId = obj.voice_id ?? obj.voiceId ?? obj.id
    // Google-style voice entries only carry `name` (the full voice id) plus
    // language codes, so a name inside a `voices` array also counts as an id.
    const nameOnlyVoice = fromVoices && obj.name !== undefined
    if (explicitId !== undefined || nameOnlyVoice) {
      push(explicitId ?? obj.name, obj.name ?? obj.display_name, readLanguage(obj))
      return
    }
    for (const key of ['data', 'voices', 'items', 'results', 'models']) {
      if (obj[key] !== undefined) walk(obj[key], key === 'voices')
    }
    for (const nested of Object.values(obj)) {
      if (nested && typeof nested === 'object') walk(nested)
    }
  }
  walk(payload)
  return out
}

function voiceLanguageLabel(code: string): string {
  const lang = code.split(/[-_]/)[0]
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(lang) || lang
  } catch {
    return lang
  }
}

async function proxyUpstreamPassthrough(req: Request, subpath: string, method: string): Promise<Response> {
  const started = Date.now()
  const auth = req.headers.get('authorization') || ''
  const xProjKey = (req.headers.get('x-project-key') || '').trim()
  const rawKey = (auth.startsWith('Bearer ') ? auth.slice(7).trim() : auth.trim()) || xProjKey
  const isPanelRoute = new URL(req.url).pathname.startsWith('/panel/')
  const matchedProject =
    isPanelRoute && rawKey
      ? (db
          .query('SELECT id, name FROM projects WHERE "project-auth-key" = ? LIMIT 1')
          .get(rawKey) as { id: string; name: string } | null)
      : null
  const keyRow = !matchedProject && rawKey ? findApiKeyRow(rawKey) : null
  if (rawKey && !matchedProject && !keyRow) {
    return json({ error: { message: 'Invalid API key', type: 'authentication_error' } }, 401, {
      'X-Status': 'invalid_api_key',
    })
  }
  if (rawKey && keyRow && keyRow.isActive === 0) {
    return json({ error: { message: 'API key is disabled', type: 'authentication_error' } }, 401, {
      'X-Status': 'key_disabled',
      'X-Key-Id': String(keyRow.id || ''),
    })
  }
  // Passthrough media/file lanes spend real money too, so the key's cost
  // budget applies here as well as on the chat proxy.
  if (keyRow?.id) {
    const budget = apiKeyBudgetState(String(keyRow.id))
    if (budget?.exhausted) {
      return json(
        {
          error: {
            message: `API key cost budget exhausted (${formatUsdMicros(budget.spentMicros)}/${formatUsdMicros(budget.limitMicros)} USD)`,
            type: 'quota_exceeded',
          },
        },
        403,
        { 'X-Status': 'key_budget_exhausted', 'X-Key-Id': String(keyRow.id) },
      )
    }
  }
  const requireLogin = Boolean(getAllSettings().requireLogin)
  const isDebugRequest =
    req.headers.get('x-gateway-debug') === '1' && requestSession(req).valid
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
  const headerUserId = isDebugRequest ? String(req.headers.get('x-user-id') || '').trim() : ''
  const resolvedUserId = keyRow?.userId ? String(keyRow.userId) : headerUserId
  const userRow = resolvedUserId
    ? (db.query('SELECT * FROM users WHERE id = ?').get(resolvedUserId) as Record<string, unknown> | null)
    : null
  if (userRow?.isBanned) {
    return json({ error: { message: 'User account is banned', type: 'permission_error' } }, 403, {
      'X-Status': 'user_banned',
      'X-User-Id': String(userRow.id || ''),
    })
  }
  if (isExpiredTimestamp(keyRow?.expiresAt)) {
    return json({ error: { message: 'API key expired', type: 'authentication_error' } }, 401, {
      'X-Status': 'key_expired',
    })
  }
  const userPlanSetup = safeJsonParse<Record<string, unknown> | null>(userRow?.planSetup, null)
  if (isExpiredTimestamp(userPlanSetup?.expiresAt)) {
    return json({ error: { message: 'Plan expired', type: 'permission_error' } }, 403, {
      'X-Status': 'plan_expired',
    })
  }
  // Every passthrough lane (files, videos, voices, audio, batches) spends on
  // the same user/key budgets, so enforce them before forwarding anything.
  const budget = Number(userRow?.tokenBudget || 0)
  const used = Number(userRow?.tokensUsed || 0)
  if (budget > 0 && used >= budget) {
    return json({ error: { message: 'Token budget exhausted', type: 'quota_exceeded' } }, 403, {
      'X-Status': 'quota_exhausted',
    })
  }
  const quota = 0
  const keyUsed = 0
  if (quota > 0 && keyUsed >= quota) {
    return json({ error: { message: 'API key token quota exhausted', type: 'quota_exceeded' } }, 403, {
      'X-Status': 'key_quota_exhausted',
    })
  }

  const plansRows = db.query('SELECT * FROM plans').all() as Array<Record<string, unknown>>
  const plans =
    plansRows.length > 0
      ? plansRows.map((p) => ({
          ...p,
          assignedModels: safeJsonParse<unknown[]>(p.assignedModels, []),
          allowedModels: safeJsonParse<unknown>(p.allowedModels, p.allowedModels),
        }))
      : await ensureSeeded('plans')
  const planIdFromSetup = String(userPlanSetup?.planId || '').trim()
  const planNameFromSetup = String(userPlanSetup?.planName || '').trim()
  const matchedPlan =
    (planIdFromSetup
      ? plans.find((p) => String(p.id || '').toLowerCase() === planIdFromSetup.toLowerCase())
      : null) ||
    (keyRow?.planId ? plans.find((p) => String(p.id) === String(keyRow.planId)) : null) ||
    (planNameFromSetup
      ? plans.find((p) => String(p.name || '').toLowerCase() === planNameFromSetup.toLowerCase() || String(p.id || '').toLowerCase() === planNameFromSetup.toLowerCase())
      : null)
  const unresolvedPlan =
    !matchedPlan &&
    (Boolean(String(keyRow?.planId || '').trim()) ||
      (plans.length > 0 && Boolean(planNameFromSetup)))
  if (unresolvedPlan) {
    return json({ error: { message: 'The plan assigned to this API key no longer exists', type: 'permission_error' } }, 403, {
      'X-Status': 'plan_not_found',
    })
  }
  const rpmCandidates = [matchedPlan?.rpmLimit, userRow?.rpmLimit]
    .map((value) => Number(value || 0))
    .filter((value) => value > 0)
  const effectiveRpm = rpmCandidates.length > 0 ? Math.min(...rpmCandidates) : 0
  if (effectiveRpm > 0 && (keyRow || userRow)) {
    const bucketKey = `key-rpm:${String(keyRow?.id || userRow?.id || 'guest')}`
    if (!consumeRpmLimit(bucketKey, effectiveRpm)) {
      return json(
        {
          error: {
            message: `Rate limit exceeded (${effectiveRpm} RPM)`,
            type: 'rate_limit_error',
          },
        },
        429,
        { 'X-Status': 'rate_limited', 'X-Key-Id': String(keyRow?.id || 'manual') },
      )
    }
  }

  const url = new URL(req.url)
  const providerHint =
    req.headers.get('x-provider-id') ||
    req.headers.get('x-provider') ||
    url.searchParams.get('provider') ||
    ''
  const { providerId, node, conns } = await resolvePassthroughProvider(providerHint)
  const baseUrl = String(
    conns.find((c) => String(c.baseUrl || '').trim())?.baseUrl || node?.baseUrl || '',
  ).trim()
  if (!baseUrl) {
    return json(
      { error: { message: 'No upstream provider connection configured', type: 'upstream_not_configured' } },
      400,
      { 'X-Status': 'no_upstream_baseurl' },
    )
  }

  const contentType = (req.headers.get('content-type') || '').toLowerCase()
  const isMultipart = contentType.includes('multipart/form-data')
  let body: string | FormData | undefined
  if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
    if (isMultipart) {
      body = (await req.formData().catch(() => null)) ?? undefined
      if (!body) {
        return json(
          { error: { message: 'Invalid multipart/form-data body', type: 'invalid_request_error' } },
          400,
        )
      }
    } else {
      body = await req.text()
    }
  } else if (method === 'DELETE') {
    const text = await req.text().catch(() => '')
    if (text) body = text
  }

  let passthroughPayload: Record<string, unknown> | null = null
  if (typeof body === 'string' && body.trim()) {
    try {
      const parsed = JSON.parse(body) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        passthroughPayload = parsed as Record<string, unknown>
      }
    } catch {
      // Not JSON: still forward it, but model/guardrail checks use headers.
    }
  }
  const explicitModel = String(
    req.headers.get('x-model') || passthroughPayload?.model || '',
  ).trim()
  const providerKeys = new Set<string>(
    [providerId, node?.id, node?.prefix, node?.name, ...conns.map((c) => c.provider), ...conns.map((c) => c.name)]
      .map((value) => normalizeModelKey(value))
      .filter(Boolean),
  )
  const targetKeys = modelTargetKeys(
    providerKeys,
    [explicitModel, providerId ? `${providerId}/${explicitModel}` : ''],
  )
  const passthroughProjectId = String(
    matchedPlan?.websiteId || projectIdForUser(userRow),
  ).trim()
  const projectProvidersRaw = passthroughProjectId
    ? getAllSettings()[`projectProviders_${passthroughProjectId}`]
    : undefined
  if (providerId && Array.isArray(projectProvidersRaw) && projectProvidersRaw.length > 0) {
    const allowed = new Set(projectProvidersRaw.map((entry) => normalizeModelKey(entry)).filter(Boolean))
    if (!Array.from(providerKeys).some((key) => allowed.has(key))) {
      return json(
        { error: { message: `Provider "${providerId}" is not enabled for this project`, type: 'permission_error' } },
        403,
        { 'X-Status': 'provider_not_in_project', 'X-Project-Id': passthroughProjectId },
      )
    }
  }
  if (explicitModel) {
    const settings = getAllSettings()
    const disabledTarget = disabledModelFor(settings, providerKeys, targetKeys)
    if (disabledTarget) {
      return json(
        { error: { message: `Model "${explicitModel}" is disabled`, type: 'permission_error' } },
        403,
        { 'X-Status': 'model_disabled', 'X-Model': explicitModel, 'X-Provider': providerId || 'direct' },
      )
    }
    const unhealthyTarget = unhealthyModelFor(settings, providerKeys, targetKeys)
    if (unhealthyTarget) {
      return json(
        { error: { message: `Model "${explicitModel}" is currently unavailable`, type: 'permission_error' } },
        503,
        { 'X-Status': 'model_unhealthy', 'X-Model': explicitModel, 'X-Provider': providerId || 'direct' },
      )
    }
    if (matchedPlan) {
      const policy = planModelPolicy(matchedPlan)
      if (!policy.allowAll) {
        const fullTarget = providerId
          ? `${providerId}/${explicitModel}`.toLowerCase()
          : explicitModel.toLowerCase()
        const isAllowed =
          policy.allowed.size > 0 &&
          (Array.from(targetKeys).some((key) => policy.allowed.has(key)) ||
            policy.allowed.has(fullTarget))
        if (!isAllowed) {
          return json(
            {
              error: {
                message: `Model "${explicitModel}" is not allowed on plan "${matchedPlan.name}"`,
                type: 'permission_error',
              },
            },
            403,
            { 'X-Status': 'model_not_in_plan', 'X-Plan': String(matchedPlan.name || '') },
          )
        }
      }
    }
    const userAllowed = parseStringSet(userRow?.allowedModels)
    if (userAllowed.present && !userAllowed.allowAll) {
      const isAllowed =
        userAllowed.values.size > 0 &&
        Array.from(targetKeys).some((key) => userAllowed.values.has(key))
      if (!isAllowed) {
        return json(
          { error: { message: `Model "${explicitModel}" is not allowed for this user`, type: 'permission_error' } },
          403,
          { 'X-Status': 'model_not_in_user_allowlist', 'X-User-Id': String(userRow?.id || '') },
        )
      }
    }
    const keyAllowed = parseStringSet(keyRow?.allowedModels)
    if (keyAllowed.present && !keyAllowed.allowAll) {
      const isAllowed =
        keyAllowed.values.size > 0 &&
        Array.from(targetKeys).some((key) => keyAllowed.values.has(key))
      if (!isAllowed) {
        return json(
          { error: { message: `Model "${explicitModel}" is not allowed for this API key`, type: 'permission_error' } },
          403,
          { 'X-Status': 'key_model_not_allowed', 'X-Key-Id': String(keyRow?.id || '') },
        )
      }
    }
    // Passthrough lanes spend real tokens too, so the same project token pool
    // that guards /v1/chat/completions guards media/files/batches here.
    const poolScopeId = passthroughProjectId || String(userRow?.id || '')
    if (poolScopeId) {
      const poolLimits = await ensureSeeded('limits', '/api/limits', 'limits')
      const scopeLimits = poolLimits.filter(
        (limit) =>
          String(limit.userId || '').trim().toLowerCase() === poolScopeId.toLowerCase() &&
          limit.isActive !== false,
      )
      const matchedPoolLimit = scopeLimits.find((limit) => {
        const target = String(limit.targetId || '').trim().toLowerCase()
        if (!target) return false
        const provider = String(limit.providerId || '').trim().toLowerCase()
        return (
          targetKeys.has(target) ||
          target === explicitModel.toLowerCase() ||
          (provider !== '' && target === `${provider}/${explicitModel}`.toLowerCase())
        )
      })
      const exhaustion = matchedPoolLimit ? limitExhaustion(matchedPoolLimit) : null
      if (exhaustion) {
        return json(
          {
            error: {
              message: exhaustion.message,
              type: 'quota_exceeded',
              code: 'limit_pool_exhausted',
            },
          },
          exhaustion.status,
          {
            'X-Status': 'limit_pool_exhausted',
            'X-Limit-Id': String(matchedPoolLimit?.id || ''),
            'X-Key-Id': String(keyRow?.id || 'none'),
          },
        )
      }
    }
    const userModelLimits = parseUserModelLimits(userRow?.modelLimits)
    const userModelLimit = matchingUserModelLimit(userModelLimits, targetKeys)
    if (userModelLimit) {
      const uid = String(userRow?.id || '')
      if (uid && Number(userModelLimit.rpmLimit || 0) > 0) {
        if (
          !consumeRpmLimit(
            `user-model:${uid}:${normalizeModelKey(userModelLimit.targetId)}`,
            Number(userModelLimit.rpmLimit),
          )
        ) {
          return json(
            { error: { message: `Per-model RPM limit exceeded for "${explicitModel}"`, type: 'rate_limit_error' } },
            429,
            { 'X-Status': 'model_rate_limited', 'X-User-Id': uid },
          )
        }
      }
      const tokenLimit = Number(userModelLimit.tokenLimit || 0)
      if (uid && userModelLimit.limitMode === 'limited' && tokenLimit > 0) {
        const activatedAt = String(userPlanSetup?.activatedAt || '').trim()
        const since = activatedAt && Number.isFinite(Date.parse(activatedAt)) ? activatedAt : ''
        const usedRow = (
          since
            ? db
                .query(
                  'SELECT COALESCE(SUM(promptTokens + completionTokens), 0) AS used FROM usage_logs WHERE userId = ? AND createdAt >= ?',
                )
                .get(uid, since)
            : db
                .query('SELECT COALESCE(SUM(promptTokens + completionTokens), 0) AS used FROM usage_logs WHERE userId = ?')
                .get(uid)
        ) as { used?: number } | null
        if (Number(usedRow?.used || 0) >= tokenLimit) {
          return json(
            { error: { message: `Per-model token limit exhausted for "${explicitModel}"`, type: 'quota_exceeded' } },
            403,
            { 'X-Status': 'model_quota_exhausted', 'X-User-Id': uid },
          )
        }
      }
    }
  }
  if (passthroughPayload && !isMultipart) {
    const guardrailPolicies = await ensureSeeded('guardrail-policies')
    if (guardrailPolicies.length > 0) {
      const guardResult = applyGuardrailPolicies(passthroughPayload, guardrailPolicies, {
        projectId: passthroughProjectId,
        userId: String(userRow?.id || ''),
        apiKeyId: String(keyRow?.id || ''),
        providerKeys,
        modelKeys: targetKeys,
      })
      passthroughPayload = guardResult.payload
      body = JSON.stringify(guardResult.payload)
      if (guardResult.blocked) {
        return json(
          {
            error: {
              message: `Request blocked by guardrail "${guardResult.blocked.policy}": ${guardResult.blocked.reason}`,
              type: 'guardrail_blocked',
            },
          },
          403,
          {
            'X-Status': 'guardrail_blocked',
            'X-Guardrail': guardResult.blocked.policy,
            'X-Guardrail-Detector': guardResult.blocked.detector,
          },
        )
      }
    }
  }
  const concurrencyReleases: Array<() => void> = []
  const nodeLimits =
    node?.limits && typeof node.limits === 'object'
      ? (node.limits as Record<string, unknown>)
      : {}
  const queueTimeoutMs = Math.max(
    0,
    Number(nodeLimits.queueTimeoutMs || 0),
  )
  let upstreamProviderConcurrency = 0
  let effectiveQueueTimeoutMs = queueTimeoutMs
  try {
    const concRow = db.query("SELECT value FROM settings WHERE key = 'concurrencyConfig'").get() as { value?: string } | null
    if (concRow?.value) {
      const parsed = JSON.parse(concRow.value) as {
        enabled?: boolean
        providers?: Record<string, { limit?: number; queueTimeoutMs?: number }>
      }
      if (parsed?.enabled && parsed.providers && typeof parsed.providers === 'object') {
        const provKey = String(node?.provider || providerId || node?.id || '').trim()
        const entry = parsed.providers[provKey]
        if (entry) {
          upstreamProviderConcurrency = Math.max(0, Number(entry.limit || 0))
          if (entry.queueTimeoutMs !== undefined) {
            effectiveQueueTimeoutMs = Math.max(0, Number(entry.queueTimeoutMs || 0))
          }
        }
      }
    }
  } catch {
    upstreamProviderConcurrency = 0
  }
  if (upstreamProviderConcurrency > 0 && node) {
    const slot = await acquireConcurrencySlot(
      `upstream-provider-concurrency:${String(node.id || node.prefix || '')}`,
      upstreamProviderConcurrency,
      effectiveQueueTimeoutMs,
    )
    if (!slot) {
      concurrencyReleases.reverse().forEach((release) => release())
      return json(
        { error: { message: `Upstream provider concurrency limit exceeded (${upstreamProviderConcurrency})`, type: 'rate_limit_error' } },
        429,
        { 'X-Status': 'upstream_provider_concurrency_limited', 'X-Provider': providerId || 'direct' },
      )
    }
    concurrencyReleases.push(slot)
  }

  const forwardedQuery = new URLSearchParams(url.searchParams)
  forwardedQuery.delete('provider')
  const query = forwardedQuery.toString()
  const buildEndpoint = (candidate: Record<string, unknown> | null): string => {
    const candidateBase = String(candidate?.baseUrl || node?.baseUrl || baseUrl)
      .trim()
      .replace(/\/+$/, '')
    return `${candidateBase}${subpath}${query ? `?${query}` : ''}`
  }
  const headers: Record<string, string> = { Accept: req.headers.get('accept') || 'application/json' }
  // FormData must let fetch generate its own multipart boundary; reusing the
  // incoming Content-Type would send a boundary that no longer matches.
  if (body !== undefined && contentType && !isMultipart) headers['Content-Type'] = contentType
  const range = req.headers.get('range')
  if (range) headers.Range = range

  try {
    const activeId = beginActiveRequest({
      provider: providerId || 'direct',
      model: explicitModel || subpath.replace(/^\//, '') || 'media',
      account: String(conns[0]?.name || conns[0]?.id || node?.name || 'default'),
      requestedModel: explicitModel,
      comboName: '',
    })
    let upstreamRes: Response
    try {
      upstreamRes = await fetchUpstreamWithConnections(
        providerId,
        buildEndpoint,
        { method, body, signal: AbortSignal.timeout(120_000), headers },
        conns.length > 0 ? conns : [null],
        node,
        isMultipart,
      )
    } catch (err) {
      endActiveRequest(activeId)
      concurrencyReleases.reverse().forEach((release) => release())
      throw err
    }
    upstreamRes = finalizeResponseBody(upstreamRes, () => {
      endActiveRequest(activeId)
      concurrencyReleases.reverse().forEach((release) => release())
    })
    const latencyMs = Date.now() - started
    const providerName = providerId || 'direct'
    const modelName = req.headers.get('x-model') || subpath.replace(/^\//, '') || 'media'
    const promptBytes =
      typeof body === 'string'
        ? Buffer.byteLength(body)
        : body instanceof Uint8Array
          ? body.byteLength
          : 0
    const promptEstimate = promptBytes > 0 ? Math.max(1, Math.ceil(promptBytes / 4)) : 0
    const estimateTokens = (bytes: number) => (bytes > 0 ? Math.max(1, Math.ceil(bytes / 4)) : 0)
    const contentTypeLower = (upstreamRes.headers.get('content-type') || '').toLowerCase()
    let promptTokens = 0
    let completionTokens = 0
    let responseBody = upstreamRes.body
    if (contentTypeLower.includes('application/json')) {
      const payload = (await upstreamRes.clone().json().catch(() => null)) as Record<string, unknown> | null
      const usage = (payload?.usage || {}) as Record<string, unknown>
      promptTokens = Number(usage.prompt_tokens ?? usage.input_tokens ?? 0)
      completionTokens = Number(usage.completion_tokens ?? usage.output_tokens ?? 0)
      if (promptTokens + completionTokens === 0) {
        // Media/metadata JSON often has no usage object. Fall back to a byte
        // estimate so the key and user budgets still move.
        promptTokens = promptEstimate
        completionTokens = estimateTokens(Number(upstreamRes.headers.get('content-length') || 0))
      }
      recordUsageEvent({
        userId: userRow?.id,
        apiKeyId: keyRow?.id,
        provider: providerName,
        model: modelName,
        promptTokens,
        completionTokens,
        latencyMs,
        status: upstreamRes.status,
      })
    } else {
      const declaredBytes = Number(upstreamRes.headers.get('content-length') || 0)
      if (declaredBytes > 0 || method === 'HEAD' || !responseBody) {
        recordUsageEvent({
          userId: userRow?.id,
          apiKeyId: keyRow?.id,
          provider: providerName,
          model: modelName,
          promptTokens: promptEstimate,
          completionTokens: estimateTokens(declaredBytes),
          latencyMs,
          status: upstreamRes.status,
        })
      } else {
        // Binary and SSE passthrough have no usage object, so count the bytes
        // as they stream and record once the response is complete.
        let streamedBytes = 0
        const counter = new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            streamedBytes += chunk.byteLength
            controller.enqueue(chunk)
          },
          flush() {
            recordUsageEvent({
              userId: userRow?.id,
              apiKeyId: keyRow?.id,
              provider: providerName,
              model: modelName,
              promptTokens: promptEstimate,
              completionTokens: estimateTokens(streamedBytes),
              latencyMs: Date.now() - started,
              status: upstreamRes.status,
            })
          },
        })
        responseBody = responseBody.pipeThrough(counter)
      }
    }
    const outHeaders = new Headers(corsHeaders(corsOriginStore.getStore() ?? null))
    for (const name of [
      'content-type',
      'content-disposition',
      'content-length',
      'x-request-id',
      'openai-processing-ms',
      'retry-after',
    ]) {
      const value = upstreamRes.headers.get(name)
      if (value) outHeaders.set(name, value)
    }
    outHeaders.set('X-Upstream-Provider', providerId || 'direct')
    return new Response(method === 'HEAD' ? null : responseBody, {
      status: upstreamRes.status,
      statusText: upstreamRes.statusText,
      headers: outHeaders,
    })
  } catch (err) {
    recordUsageEvent({
      userId: userRow?.id,
      apiKeyId: keyRow?.id,
      provider: providerId || 'direct',
      model: req.headers.get('x-model') || subpath.replace(/^\//, '') || 'media',
      latencyMs: Date.now() - started,
      status: 502,
    })
    return json(
      {
        error: {
          message: err instanceof Error ? err.message : 'Upstream request failed',
          type: 'upstream_error',
        },
      },
      502,
      { 'X-Status': 'upstream_error' },
    )
  }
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
    comboName?: string
    grantUid: string
    grants: Array<Record<string, unknown>>
    latencyMs: number
    /** Rough prompt size so usage is not recorded as 0 when the provider
     * omits a usage event from its stream. */
    promptEstimate?: number
  },
): Promise<void> {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let promptTokens = 0
  let completionTokens = 0
  let completionChars = 0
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
            const reportedTotal = Number(usage.total_tokens ?? 0)
            if (!completionTokens && reportedTotal > promptTokens) {
              completionTokens = reportedTotal - promptTokens
            }
          } else if (obj.type === 'message_delta') {
            const u = obj.usage as Record<string, unknown> | undefined
            if (u) completionTokens = Number(u.output_tokens ?? completionTokens)
          }
          // Fallback text estimate for providers that never send usage.
          if (Array.isArray(obj.choices)) {
            for (const choice of obj.choices as Array<Record<string, unknown>>) {
              const delta = choice?.delta as Record<string, unknown> | undefined
              if (!delta) continue
              if (typeof delta.content === 'string') completionChars += delta.content.length
              if (typeof delta.reasoning === 'string') completionChars += delta.reasoning.length
              if (typeof delta.reasoning_content === 'string') completionChars += delta.reasoning_content.length
            }
          }
          if (obj.type === 'content_block_delta') {
            const delta = obj.delta as Record<string, unknown> | undefined
            if (delta && typeof delta.text === 'string') completionChars += delta.text.length
          }
          if (obj.type === 'response.output_text.delta' && typeof obj.delta === 'string') {
            completionChars += obj.delta.length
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

  if (!promptTokens && ctx.promptEstimate && ctx.promptEstimate > 0) {
    promptTokens = Math.ceil(ctx.promptEstimate)
  }
  if (!completionTokens && completionChars > 0) {
    completionTokens = Math.max(1, Math.ceil(completionChars / 4))
  }
  const total = promptTokens + completionTokens
  const nowIso = new Date().toISOString()
  try {
    const costMicros = estimateCostMicros(getAllSettings(), ctx.provider, ctx.model, promptTokens, completionTokens)
    db.prepare(
      'INSERT INTO usage_logs (id, userId, apiKeyId, provider, model, promptTokens, completionTokens, cachedTokens, savedTokens, costMicros, latencyMs, status, comboName, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?)',
    ).run(
      `ul_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      ctx.userId ? String(ctx.userId) : null,
      ctx.apiKeyId ? String(ctx.apiKeyId) : null,
      ctx.provider,
      ctx.model,
      promptTokens,
      completionTokens,
      costMicros,
      ctx.latencyMs,
      200,
      String(ctx.comboName || '') || null,
      nowIso,
    )
    consumeGrantTokens(ctx.grantUid, ctx.grants, total, nowIso)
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
  authSource?: {
    node: Record<string, unknown> | null
    conn: Record<string, unknown> | null
  },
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
  rawResponse?: unknown
}> {
  const cleanBase = baseUrl.replace(/\/+$/, '')
  const endpoint = cleanBase.endsWith('/models') ? cleanBase : `${cleanBase}/models`
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(customHeaders || {}),
    ...(authSource ? resolveUpstreamAuthHeaders(authSource.node, authSource.conn, apiKey) : {}),
  }
  const isKeyless = !apiKey
  if (!authSource && !isKeyless) {
    headers.Authorization = `Bearer ${apiKey}`
  }
  if (authSource) signAwsRequest(headers, 'GET', endpoint, undefined, authSource.node, authSource.conn)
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
      rawResponse: payload,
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

/**
 * Connection probe for the dashboard. Chat providers answer /models, but media
 * providers often do not expose it at all, so a failed /models probe falls back
 * to an authenticated request against the base URL: 401/403 still means the
 * credential is wrong, while 404/405/2xx only proves the host and auth layer
 * answered. That keeps image/video/audio providers from being reported broken.
 */
async function probeProviderConnection(
  baseUrl: string,
  apiKey: string,
  customHeaders?: Record<string, string>,
  providerId?: string,
  authSource?: {
    node: Record<string, unknown> | null
    conn: Record<string, unknown> | null
  },
): Promise<{ valid: boolean; latencyMs: number; statusCode: number; modelCount: number; response?: string; error?: string }> {
  const probe = await probeUpstreamModelsLive(baseUrl, apiKey, customHeaders, providerId, authSource)
  if (!probe.error) {
    return {
      valid: true,
      latencyMs: probe.latencyMs,
      statusCode: probe.statusCode,
      modelCount: probe.models.length,
      response: `HTTP ${probe.statusCode} · ${probe.models.length} model(s) available`,
    }
  }
  if (![400, 404, 405, 501].includes(probe.statusCode)) {
    return {
      valid: false,
      latencyMs: probe.latencyMs,
      statusCode: probe.statusCode,
      modelCount: 0,
      error: probe.error,
    }
  }
  const endpoint = baseUrl.replace(/\/+$/, '') || baseUrl
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(customHeaders || {}),
    ...(authSource ? resolveUpstreamAuthHeaders(authSource.node, authSource.conn, apiKey) : {}),
  }
  if (!authSource && apiKey) headers.Authorization = `Bearer ${apiKey}`
  if (authSource) signAwsRequest(headers, 'GET', endpoint, undefined, authSource.node, authSource.conn)
  const started = Date.now()
  try {
    const res = await fetchWithProviderProxy(
      providerId,
      endpoint,
      { method: 'GET', headers, signal: AbortSignal.timeout(10000) },
      !apiKey,
    )
    const latencyMs = Date.now() - started
    const valid = res.status !== 401 && res.status !== 403 && res.status < 500
    return {
      valid,
      latencyMs,
      statusCode: res.status,
      modelCount: 0,
      ...(valid ? { response: `HTTP ${res.status} · endpoint reachable` } : {}),
      ...(valid ? {} : { error: `HTTP ${res.status}` }),
    }
  } catch (err) {
    return {
      valid: false,
      latencyMs: Date.now() - started,
      statusCode: 0,
      modelCount: 0,
      error: err instanceof Error ? err.message : String(err),
    }
  }
}
