import { Database } from 'bun:sqlite'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const PORT = Number(process.env.PORT || 8090)
const ROUTER_URL = (process.env.ROUTER_URL || 'http://localhost:20131').replace(/\/+$/, '')
const ROUTER_API_KEY = (process.env.ROUTER_API_KEY || '').trim()
const TTS_API_URL = (process.env.TTS_API_URL || '').trim()
const STT_API_URL = (process.env.STT_API_URL || '').trim()

const dataDir = path.resolve(import.meta.dir, '../data')
fs.mkdirSync(dataDir, { recursive: true })
const dbPath = path.join(dataDir, 'tts.db')

const db = new Database(dbPath, { create: true })
db.exec('PRAGMA journal_mode = WAL;')
db.exec('PRAGMA foreign_keys = ON;')

// ── Schema ──────────────────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS plans (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    price_monthly INTEGER NOT NULL,
    chars_limit INTEGER NOT NULL,
    clones_limit INTEGER NOT NULL,
    tagline TEXT NOT NULL,
    features_json TEXT NOT NULL,
    is_featured INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    status TEXT NOT NULL DEFAULT 'active',
    plan_id TEXT NOT NULL DEFAULT 'free',
    chars_used INTEGER NOT NULL DEFAULT 0,
    chars_limit INTEGER NOT NULL DEFAULT 10000,
    clones_used INTEGER NOT NULL DEFAULT 0,
    clones_limit INTEGER NOT NULL DEFAULT 2,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS api_keys (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    key_prefix TEXT NOT NULL,
    key_hash TEXT NOT NULL,
    scope TEXT NOT NULL DEFAULT 'all',
    status TEXT NOT NULL DEFAULT 'active',
    last_used_at TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS usage_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    model TEXT NOT NULL,
    voice TEXT,
    chars_count INTEGER NOT NULL DEFAULT 0,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'success',
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS contact_messages (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    image_url TEXT,
    sender_role TEXT NOT NULL DEFAULT 'user',
    status TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS subscriptions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    plan_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS coupons (
    code TEXT PRIMARY KEY,
    discount_percent INTEGER NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    max_uses INTEGER NOT NULL DEFAULT 0,
    uses_count INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT,
    created_at TEXT NOT NULL
  );
`)

// Safe migrations for existing SQLite databases
try { db.exec('ALTER TABLE contact_messages ADD COLUMN image_url TEXT') } catch {}
try { db.exec("ALTER TABLE contact_messages ADD COLUMN sender_role TEXT NOT NULL DEFAULT 'user'") } catch {}
try { db.exec('ALTER TABLE subscriptions ADD COLUMN original_amount REAL') } catch {}
try { db.exec('ALTER TABLE subscriptions ADD COLUMN discount_amount REAL DEFAULT 0') } catch {}
try { db.exec('ALTER TABLE subscriptions ADD COLUMN coupon_code TEXT') } catch {}
try { db.exec('ALTER TABLE api_keys ADD COLUMN expires_at TEXT') } catch {}
try { db.exec("ALTER TABLE sessions ADD COLUMN scope TEXT NOT NULL DEFAULT 'user'") } catch {}

const UPLOADS_DIR = path.join(dataDir, 'uploads')
fs.mkdirSync(UPLOADS_DIR, { recursive: true })

// ── Seed Plans & Demo Users ─────────────────────────────────────────
function nowIso() {
  return new Date().toISOString()
}

function daysAgoIso(days: number, hoursOffset = 0) {
  const d = new Date(Date.now() - days * 86400000 - hoursOffset * 3600000)
  return d.toISOString()
}

function hashKey(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex')
}

async function seed() {
  const demoCoupons = [
    { code: 'SPOKEN50', discount_percent: 50, description: 'Limited-time 50% off any paid plan', max_uses: 500 },
    { code: 'WELCOME20', discount_percent: 20, description: '20% welcome discount for new users', max_uses: 1000 },
    { code: 'PRO30', discount_percent: 30, description: '30% off creator & studio upgrades', max_uses: 250 },
  ]
  const upsertCoupon = db.prepare(`
    INSERT OR IGNORE INTO coupons (code, discount_percent, description, active, max_uses, uses_count, expires_at, created_at)
    VALUES (?, ?, ?, 1, ?, 0, NULL, ?)
  `)
  for (const c of demoCoupons) {
    upsertCoupon.run(c.code, c.discount_percent, c.description, c.max_uses, nowIso())
  }

  const planRows = [
    {
      id: 'free',
      name: 'Free',
      price_monthly: 0,
      chars_limit: 10000,
      clones_limit: 2,
      tagline: 'For trying voices & personal projects',
      features: [
        '10,000 characters / month',
        'Access to spoken-tts-25 voices',
        'Standard WAV downloads',
        '2 saved voice clones',
        'Community support',
      ],
      is_featured: 0,
    },
    {
      id: 'pro',
      name: 'Pro',
      price_monthly: 19,
      chars_limit: 500000,
      clones_limit: 25,
      tagline: 'For creators, podcasts & live apps',
      features: [
        '500,000 characters / month',
        'Priority NDJSON live streaming',
        '25 saved voice clones',
        'Full TTS & STT REST API keys',
        'Commercial usage license',
      ],
      is_featured: 1,
    },
    {
      id: 'enterprise',
      name: 'Enterprise',
      price_monthly: 99,
      chars_limit: 5000000,
      clones_limit: 999,
      tagline: 'For teams scaling production audio',
      features: [
        '5,000,000 characters / month',
        'Dedicated low-latency cluster',
        'Unlimited voice clones',
        'Team seats & usage analytics',
        '99.9% uptime SLA & priority support',
      ],
      is_featured: 0,
    },
  ]

  const upsertPlan = db.prepare(`
    INSERT INTO plans (id, name, price_monthly, chars_limit, clones_limit, tagline, features_json, is_featured)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      price_monthly = excluded.price_monthly,
      chars_limit = excluded.chars_limit,
      clones_limit = excluded.clones_limit,
      tagline = excluded.tagline,
      features_json = excluded.features_json,
      is_featured = excluded.is_featured
  `)
  for (const p of planRows) {
    upsertPlan.run(p.id, p.name, p.price_monthly, p.chars_limit, p.clones_limit, p.tagline, JSON.stringify(p.features), p.is_featured)
  }

  const existingAdmin = db.prepare('SELECT id FROM users WHERE email = ?').get('admin@spokentts.com') as { id: string } | null
  if (!existingAdmin) {
    const id = 'usr_admin_01'
    const hash = await Bun.password.hash('admin123')
    const ts = daysAgoIso(30)
    db.prepare(`
      INSERT INTO users (id, email, name, password_hash, role, status, plan_id, chars_used, chars_limit, clones_used, clones_limit, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'admin', 'active', 'enterprise', 142800, 5000000, 8, 999, ?, ?)
    `).run(id, 'admin@spokentts.com', 'System Admin', hash, ts, nowIso())
  }

  const existingUser = db.prepare('SELECT id FROM users WHERE email = ?').get('user@spokentts.com') as { id: string } | null
  if (!existingUser) {
    const id = 'usr_demo_01'
    const hash = await Bun.password.hash('user123')
    const ts = daysAgoIso(14)
    db.prepare(`
      INSERT INTO users (id, email, name, password_hash, role, status, plan_id, chars_used, chars_limit, clones_used, clones_limit, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'user', 'active', 'pro', 48250, 500000, 3, 25, ?, ?)
    `).run(id, 'user@spokentts.com', 'Hasan Demo', hash, ts, nowIso())

    const demoRawKey = 'sk-spk-demo-9f2a4c8e1b7d3a50'
    db.prepare(`
      INSERT INTO api_keys (id, user_id, name, key_prefix, key_hash, scope, status, last_used_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
    `).run('key_demo_01', id, 'Key 1 — For Laptop', 'sk-spk-demo...3a50', hashKey(demoRawKey), 'all', daysAgoIso(0, 2), daysAgoIso(10))

    const demoAiKey = 'sk-spk-demo-4b8e2d1c9a6f7e20'
    db.prepare(`
      INSERT INTO api_keys (id, user_id, name, key_prefix, key_hash, scope, status, last_used_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
    `).run('key_demo_02', id, 'Key 2 — For AI', 'sk-spk-demo...7e20', hashKey(demoAiKey), 'all', daysAgoIso(1, 5), daysAgoIso(7))

    const logKinds: Array<{ kind: string; model: string; voice: string; chars: number; dur: number; day: number }> = [
      { kind: 'tts', model: 'spoken-tts-25', voice: 'en-us-f', chars: 420, dur: 1180, day: 0 },
      { kind: 'stream', model: 'spoken-tts-25', voice: 'ur-pk-m', chars: 310, dur: 490, day: 0 },
      { kind: 'stt', model: 'whisper-api-v1', voice: 'auto', chars: 640, dur: 920, day: 1 },
      { kind: 'tts', model: 'spoken-tts-25', voice: 'en-gb-m', chars: 890, dur: 2150, day: 1 },
      { kind: 'clone', model: 'spoken-tts-25', voice: 'clone:studio-1', chars: 180, dur: 3400, day: 2 },
      { kind: 'tts', model: 'spoken-tts-25', voice: 'hi-in-f', chars: 560, dur: 1410, day: 2 },
      { kind: 'stream', model: 'spoken-tts-25', voice: 'ar-sa-m', chars: 410, dur: 530, day: 3 },
      { kind: 'stt', model: 'whisper-api-v1', voice: 'en-us', chars: 980, dur: 1240, day: 4 },
      { kind: 'tts', model: 'spoken-tts-25', voice: 'en-us-m', chars: 730, dur: 1890, day: 5 },
      { kind: 'stream', model: 'spoken-tts-25', voice: 'en-us-f', chars: 510, dur: 620, day: 6 },
    ]
    const insLog = db.prepare(`
      INSERT INTO usage_logs (id, user_id, kind, model, voice, chars_count, duration_ms, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'success', ?)
    `)
    logKinds.forEach((l, i) => {
      insLog.run(`log_seed_${i}`, id, l.kind, l.model, l.voice, l.chars, l.dur, daysAgoIso(l.day, i))
    })

    db.prepare(`
      INSERT INTO contact_messages (id, user_id, name, email, subject, message, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'open', ?)
    `).run(
      'msg_seed_01',
      id,
      'Hasan Demo',
      'user@spokentts.com',
      'External STT API integration',
      'Hi team, I would like to connect my custom STT and TTS API keys once ready.',
      daysAgoIso(1, 3),
    )
  }

  // Ensure a couple extra users exist for rich admin management table
  const extras = [
    { id: 'usr_demo_02', email: 'sara@example.com', name: 'Sara Khan', plan: 'free', used: 4200, limit: 10000, status: 'active' },
    { id: 'usr_demo_03', email: 'ali@example.com', name: 'Ali Raza', plan: 'pro', used: 189000, limit: 500000, status: 'active' },
    { id: 'usr_demo_04', email: 'omar@example.com', name: 'Omar Tariq', plan: 'free', used: 9850, limit: 10000, status: 'suspended' },
  ]
  for (const ex of extras) {
    const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(ex.email)
    if (!exists) {
      const hash = await Bun.password.hash('demo1234')
      db.prepare(`
        INSERT INTO users (id, email, name, password_hash, role, status, plan_id, chars_used, chars_limit, clones_used, clones_limit, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'user', ?, ?, ?, ?, 1, 2, ?, ?)
      `).run(ex.id, ex.email, ex.name, hash, ex.status, ex.plan, ex.used, ex.limit, daysAgoIso(6), nowIso())
    }
  }
}

await seed()

// ── Helpers ─────────────────────────────────────────────────────────
function sanitizeUser(row: any) {
  if (!row) return null
  const plan = db.prepare('SELECT id, name, price_monthly, chars_limit, clones_limit FROM plans WHERE id = ?').get(row.plan_id) as any
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    status: row.status,
    plan_id: row.plan_id,
    plan_name: plan?.name || row.plan_id,
    plan_price: plan?.price_monthly ?? 0,
    chars_used: row.chars_used,
    chars_limit: row.chars_limit,
    clones_used: row.clones_used,
    clones_limit: row.clones_limit,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

function getAuthUser(req: Request, requiredScope?: 'user' | 'admin') {
  const auth = req.headers.get('authorization') || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
  if (!token) return null
  const session = db.prepare('SELECT user_id, scope, expires_at FROM sessions WHERE token = ?').get(token) as { user_id: string; scope?: string; expires_at: string } | null
  if (!session) return null
  if (new Date(session.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token)
    return null
  }
  const sessionScope = (session.scope === 'admin' ? 'admin' : 'user') as 'user' | 'admin'
  if (requiredScope && sessionScope !== requiredScope) return null
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(session.user_id) as any
  return user ? { user, token, scope: sessionScope } : null
}

function createSession(userId: string, scope: 'user' | 'admin' = 'user'): string {
  const token = `sess_${scope}_${crypto.randomBytes(24).toString('hex')}`
  const expiresAt = new Date(Date.now() + 7 * 86400000).toISOString()
  db.prepare('INSERT INTO sessions (token, user_id, scope, expires_at, created_at) VALUES (?, ?, ?, ?, ?)').run(token, userId, scope, expiresAt, nowIso())
  return token
}

function corsHeaders(req: Request) {
  const origin = req.headers.get('origin') || '*'
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Project-Id',
    'Access-Control-Allow-Credentials': 'true',
  }
}

function json(req: Request, data: any, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(req),
    },
  })
}

async function proxyRequest(req: Request, targetURL: string, streaming = false): Promise<Response> {
  const headers = new Headers()
  const ct = req.headers.get('content-type')
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
  const body = hasBody ? await req.arrayBuffer() : undefined

  if (ct) headers.set('content-type', ct)
  else if (body && body.byteLength > 0) headers.set('content-type', 'application/json')

  const auth = req.headers.get('authorization')
  if (auth) headers.set('authorization', auth)
  else if (ROUTER_API_KEY) headers.set('authorization', `Bearer ${ROUTER_API_KEY}`)

  const pid = req.headers.get('x-project-id')
  if (pid) headers.set('x-project-id', pid)

  try {
    const resp = await fetch(targetURL, { method: req.method, headers, body })
    const outHeaders = new Headers(corsHeaders(req))
    for (const h of ['content-type', 'content-length', 'cache-control']) {
      const v = resp.headers.get(h)
      if (v) outHeaders.set(h, v)
    }
    return new Response(streaming ? resp.body : await resp.arrayBuffer(), { status: resp.status, headers: outHeaders })
  } catch (err) {
    return json(req, { error: { message: `Router unreachable: ${err instanceof Error ? err.message : String(err)}` } }, 502)
  }
}

// ── HTTP Server ─────────────────────────────────────────────────────
Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url)
    const pathname = url.pathname
    const qs = url.search
    const method = req.method

    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(req) })
    }

    // Health
    if (pathname === '/api/health') {
      return json(req, {
        ok: true,
        db: 'sqlite-wal',
        db_path: dbPath,
        model: 'spoken-tts-25',
        router: ROUTER_URL,
        tts_api_configured: Boolean(TTS_API_URL),
        stt_api_configured: Boolean(STT_API_URL),
      })
    }

    // Public Plans
    if (pathname === '/api/plans' && method === 'GET') {
      const rows = db.prepare('SELECT * FROM plans ORDER BY price_monthly ASC').all() as any[]
      return json(req, {
        plans: rows.map((p) => ({
          id: p.id,
          name: p.name,
          price_monthly: p.price_monthly,
          chars_limit: p.chars_limit,
          clones_limit: p.clones_limit,
          tagline: p.tagline,
          features: JSON.parse(p.features_json || '[]'),
          is_featured: Boolean(p.is_featured),
        })),
      })
    }

    // Serve uploaded chat images safely
    const uploadMatch = pathname.match(/^\/api\/uploads\/([a-zA-Z0-9._-]+)$/)
    if (uploadMatch && method === 'GET') {
      const safeName = path.basename(uploadMatch[1])
      const filePath = path.join(UPLOADS_DIR, safeName)
      if (!fs.existsSync(filePath)) {
        return json(req, { error: 'Image not found' }, 404)
      }
      const ext = path.extname(safeName).toLowerCase()
      const mime =
        ext === '.png' ? 'image/png'
          : ext === '.webp' ? 'image/webp'
            : ext === '.gif' ? 'image/gif'
              : 'image/jpeg'
      return new Response(Bun.file(filePath), {
        headers: {
          ...corsHeaders(req),
          'Content-Type': mime,
          'Cache-Control': 'public, max-age=86400',
        },
      })
    }

    // Upload a chat image (User or Admin, authenticated)
    if (pathname === '/api/uploads/chat-image' && method === 'POST') {
      const auth = getAuthUser(req)
      if (!auth) {
        return json(req, { error: 'Please sign in to upload an image.' }, 401)
      }
      const contentType = req.headers.get('content-type') || ''
      let buf: Buffer | null = null
      let ext = '.png'

      if (contentType.includes('multipart/form-data')) {
        const fd = await req.formData()
        const file = fd.get('file')
        if (!(file instanceof File)) {
          return json(req, { error: 'No image file provided.' }, 400)
        }
        if (!file.type.startsWith('image/')) {
          return json(req, { error: 'Only image files are allowed.' }, 400)
        }
        if (file.size > 5 * 1024 * 1024) {
          return json(req, { error: 'Image must be 5 MB or smaller.' }, 400)
        }
        buf = Buffer.from(await file.arrayBuffer())
        ext = file.type === 'image/png' ? '.png' : file.type === 'image/webp' ? '.webp' : file.type === 'image/gif' ? '.gif' : '.jpg'
      } else {
        const body = await req.json().catch(() => ({}))
        const dataUrl = String(body.data_url || '')
        const m = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i)
        if (!m) {
          return json(req, { error: 'Invalid image payload.' }, 400)
        }
        const kind = m[1].toLowerCase()
        ext = kind === 'jpeg' || kind === 'jpg' ? '.jpg' : `.${kind}`
        buf = Buffer.from(m[2], 'base64')
        if (buf.length > 5 * 1024 * 1024) {
          return json(req, { error: 'Image must be 5 MB or smaller.' }, 400)
        }
      }

      const filename = `chat_${crypto.randomBytes(8).toString('hex')}${ext}`
      fs.writeFileSync(path.join(UPLOADS_DIR, filename), buf)
      return json(req, { ok: true, url: `/api/uploads/${filename}` }, 201)
    }

    // Logged-in user's own support chat thread (includes admin replies & images)
    if (pathname === '/api/contact/my' && method === 'GET') {
      const auth = getAuthUser(req)
      if (!auth) {
        return json(req, { error: 'Unauthorized' }, 401)
      }
      const rows = db.prepare(`
        SELECT * FROM contact_messages
        WHERE user_id = ?
        ORDER BY created_at ASC
        LIMIT 100
      `).all(auth.user.id)
      return json(req, { messages: rows })
    }

    // Contact Form / Live Chat Submission (authenticated; supports text and/or image)
    if (pathname === '/api/contact' && method === 'POST') {
      const auth = getAuthUser(req)
      if (!auth) {
        return json(req, { error: 'Please sign in to send a support message.' }, 401)
      }
      const body = await req.json().catch(() => ({}))
      const name = String(body.name || auth.user.name || '').trim()
      const email = String(body.email || auth.user.email || '').trim()
      const subject = String(body.subject || 'Live Support Chat').trim()
      const message = String(body.message || '').trim()
      const imageUrl = body.image_url ? String(body.image_url).trim() : null
      if (!name || !email || (!message && !imageUrl)) {
        return json(req, { error: 'Message text or an image is required.' }, 400)
      }
      const id = `msg_${crypto.randomBytes(6).toString('hex')}`
      const createdAt = nowIso()
      db.prepare(`
        INSERT INTO contact_messages (id, user_id, name, email, subject, message, image_url, sender_role, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'user', 'open', ?)
      `).run(id, auth.user.id, name, email, subject, message, imageUrl, createdAt)
      return json(req, {
        ok: true,
        id,
        user_id: auth.user.id,
        image_url: imageUrl,
        sender_role: 'user',
        created_at: createdAt,
        message: 'Message received! Our team will respond shortly.',
      }, 201)
    }

    // ── Auth Routes ─────────────────────────────────────────────────
    if (pathname === '/api/auth/register' && method === 'POST') {
      const body = await req.json().catch(() => ({}))
      const name = String(body.name || '').trim()
      const email = String(body.email || '').trim().toLowerCase()
      const password = String(body.password || '')
      if (!name || !email || password.length < 6) {
        return json(req, { error: 'Name, valid email, and password (6+ chars) are required.' }, 400)
      }
      const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email)
      if (exists) return json(req, { error: 'An account with this email already exists.' }, 409)

      const id = `usr_${crypto.randomBytes(6).toString('hex')}`
      const hash = await Bun.password.hash(password)
      const ts = nowIso()
      db.prepare(`
        INSERT INTO users (id, email, name, password_hash, role, status, plan_id, chars_used, chars_limit, clones_used, clones_limit, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'user', 'active', 'free', 0, 10000, 0, 2, ?, ?)
      `).run(id, email, name, hash, ts, ts)

      const token = createSession(id)
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id)
      return json(req, { token, user: sanitizeUser(user) }, 201)
    }

    if (pathname === '/api/auth/login' && method === 'POST') {
      const body = await req.json().catch(() => ({}))
      const email = String(body.email || '').trim().toLowerCase()
      const password = String(body.password || '')
      const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as any
      if (!user) return json(req, { error: 'Invalid email or password.' }, 401)
      const ok = await Bun.password.verify(password, user.password_hash)
      if (!ok) return json(req, { error: 'Invalid email or password.' }, 401)
      if (user.role === 'admin') {
        return json(req, { error: 'Admin accounts cannot sign in here. Please use the Admin Portal (/admin/login).' }, 403)
      }
      if (user.status === 'suspended') return json(req, { error: 'Account is suspended. Contact support.' }, 403)
      const token = createSession(user.id, 'user')
      return json(req, { token, user: sanitizeUser(user) })
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      const auth = getAuthUser(req, 'user')
      if (auth) db.prepare('DELETE FROM sessions WHERE token = ?').run(auth.token)
      return json(req, { ok: true })
    }

    if (pathname === '/api/auth/me' && method === 'GET') {
      const auth = getAuthUser(req, 'user')
      if (!auth) return json(req, { error: 'Unauthorized' }, 401)
      return json(req, { user: sanitizeUser(auth.user) })
    }

    // ── Dedicated Admin Auth Routes (isolated session scope) ─────────
    if (pathname === '/api/admin/auth/login' && method === 'POST') {
      const body = await req.json().catch(() => ({}))
      const email = String(body.email || '').trim().toLowerCase()
      const password = String(body.password || '')
      const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as any
      if (!user) return json(req, { error: 'Invalid admin credentials.' }, 401)
      const ok = await Bun.password.verify(password, user.password_hash)
      if (!ok) return json(req, { error: 'Invalid admin credentials.' }, 401)
      if (user.role !== 'admin') {
        return json(req, { error: 'Access denied. Admin privileges are required.' }, 403)
      }
      if (user.status === 'suspended') return json(req, { error: 'Admin account is suspended.' }, 403)
      const token = createSession(user.id, 'admin')
      return json(req, { token, user: sanitizeUser(user) })
    }

    if (pathname === '/api/admin/auth/logout' && method === 'POST') {
      const auth = getAuthUser(req, 'admin')
      if (auth) db.prepare('DELETE FROM sessions WHERE token = ?').run(auth.token)
      return json(req, { ok: true })
    }

    if (pathname === '/api/admin/auth/me' && method === 'GET') {
      const auth = getAuthUser(req, 'admin')
      if (!auth || auth.user.role !== 'admin') return json(req, { error: 'Unauthorized' }, 401)
      return json(req, { user: sanitizeUser(auth.user) })
    }

    // ── Coupon Validation Route (authenticated) ──────────────────────
    if (pathname === '/api/coupons/validate' && method === 'POST') {
      const auth = getAuthUser(req)
      if (!auth) return json(req, { error: 'Unauthorized' }, 401)
      const body = await req.json().catch(() => ({}))
      const rawCode = String(body.code || '').trim().toUpperCase()
      if (!rawCode) return json(req, { error: 'Please enter a coupon code.' }, 400)

      const coupon = db.prepare('SELECT * FROM coupons WHERE UPPER(code) = ?').get(rawCode) as any
      if (!coupon || !coupon.active) {
        return json(req, { error: 'Invalid or inactive coupon code.' }, 404)
      }
      if (coupon.expires_at && new Date(coupon.expires_at).getTime() < Date.now()) {
        return json(req, { error: 'This coupon code has expired.' }, 400)
      }
      if (coupon.max_uses > 0 && coupon.uses_count >= coupon.max_uses) {
        return json(req, { error: 'This coupon code has reached its usage limit.' }, 400)
      }
      return json(req, {
        ok: true,
        coupon: {
          code: coupon.code,
          discount_percent: coupon.discount_percent,
          description: coupon.description,
        },
      })
    }

    // ── User Dashboard Routes (strictly user-scoped session) ────────
    if (pathname.startsWith('/api/user/')) {
      const auth = getAuthUser(req, 'user')
      if (!auth) return json(req, { error: 'Unauthorized' }, 401)
      const uid = auth.user.id

      if (pathname === '/api/user/profile' && method === 'PUT') {
        const body = await req.json().catch(() => ({}))
        const name = String(body.name || auth.user.name).trim()
        const newPassword = String(body.new_password || '')
        if (!name) return json(req, { error: 'Name cannot be empty.' }, 400)
        if (newPassword) {
          if (newPassword.length < 6) return json(req, { error: 'Password must be at least 6 characters.' }, 400)
          const hash = await Bun.password.hash(newPassword)
          db.prepare('UPDATE users SET name = ?, password_hash = ?, updated_at = ? WHERE id = ?').run(name, hash, nowIso(), uid)
        } else {
          db.prepare('UPDATE users SET name = ?, updated_at = ? WHERE id = ?').run(name, nowIso(), uid)
        }
        const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(uid)
        return json(req, { user: sanitizeUser(updated) })
      }

      if (pathname === '/api/user/analytics' && method === 'GET') {
        const user = db.prepare('SELECT * FROM users WHERE id = ?').get(uid) as any
        const logs = db.prepare('SELECT kind, chars_count, duration_ms, created_at FROM usage_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 200').all(uid) as any[]
        const keysCount = (db.prepare("SELECT COUNT(*) as c FROM api_keys WHERE user_id = ? AND status = 'active'").get(uid) as any).c

        const breakdown: Record<string, number> = { tts: 0, stt: 0, stream: 0, clone: 0 }
        const dailyMap: Record<string, number> = {}
        for (let i = 6; i >= 0; i--) {
          const day = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10)
          dailyMap[day] = 0
        }

        let totalDur = 0
        for (const l of logs) {
          breakdown[l.kind] = (breakdown[l.kind] || 0) + 1
          totalDur += Number(l.duration_ms || 0)
          const d = String(l.created_at).slice(0, 10)
          if (d in dailyMap) dailyMap[d] += Number(l.chars_count || 0)
        }

        return json(req, {
          summary: {
            chars_used: user.chars_used,
            chars_limit: user.chars_limit,
            clones_used: user.clones_used,
            clones_limit: user.clones_limit,
            total_requests: logs.length,
            active_keys: keysCount,
            avg_latency_ms: logs.length ? Math.round(totalDur / logs.length) : 0,
          },
          breakdown,
          daily: Object.entries(dailyMap).map(([date, chars]) => ({ date, chars })),
        })
      }

      if (pathname === '/api/user/usage' && method === 'GET') {
        const kind = url.searchParams.get('kind') || ''
        const rows = kind && kind !== 'all'
          ? db.prepare('SELECT * FROM usage_logs WHERE user_id = ? AND kind = ? ORDER BY created_at DESC LIMIT 100').all(uid, kind)
          : db.prepare('SELECT * FROM usage_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 100').all(uid)
        return json(req, { logs: rows })
      }

      if (pathname === '/api/user/keys' && method === 'GET') {
        const rows = db.prepare('SELECT id, name, key_prefix, scope, status, last_used_at, expires_at, created_at FROM api_keys WHERE user_id = ? ORDER BY created_at DESC').all(uid)
        return json(req, { keys: rows })
      }

      if (pathname === '/api/user/keys' && method === 'POST') {
        const body = await req.json().catch(() => ({}))
        const name = String(body.name || 'API Key').trim()
        const expiresAtRaw = String(body.expires_at || '').trim()
        const expiresAt = expiresAtRaw ? new Date(`${expiresAtRaw}T23:59:59Z`).toISOString() : null
        const secret = crypto.randomBytes(12).toString('hex')
        const rawKey = `sk-spk-${secret}`
        const keyPrefix = `${rawKey.slice(0, 12)}...${rawKey.slice(-4)}`
        const id = `key_${crypto.randomBytes(6).toString('hex')}`
        const ts = nowIso()

        db.prepare(`
          INSERT INTO api_keys (id, user_id, name, key_prefix, key_hash, scope, status, expires_at, created_at)
          VALUES (?, ?, ?, ?, ?, 'all', 'active', ?, ?)
        `).run(id, uid, name, keyPrefix, hashKey(rawKey), expiresAt, ts)

        return json(req, {
          key: { id, name, key_prefix: keyPrefix, scope: 'all', status: 'active', expires_at: expiresAt, created_at: ts, raw_key: rawKey },
        }, 201)
      }

      const keyMatch = pathname.match(/^\/api\/user\/keys\/([^/]+)$/)
      if (keyMatch && method === 'PATCH') {
        const body = await req.json().catch(() => ({}))
        const nextStatus = body.status === 'inactive' ? 'inactive' : 'active'
        const existing = db.prepare('SELECT id FROM api_keys WHERE id = ? AND user_id = ?').get(keyMatch[1], uid)
        if (!existing) return json(req, { error: 'API key not found.' }, 404)
        db.prepare('UPDATE api_keys SET status = ? WHERE id = ? AND user_id = ?').run(nextStatus, keyMatch[1], uid)
        const updated = db.prepare('SELECT id, name, key_prefix, scope, status, last_used_at, expires_at, created_at FROM api_keys WHERE id = ?').get(keyMatch[1])
        return json(req, { ok: true, key: updated })
      }
      if (keyMatch && method === 'DELETE') {
        db.prepare('DELETE FROM api_keys WHERE id = ? AND user_id = ?').run(keyMatch[1], uid)
        return json(req, { ok: true })
      }

      if (pathname === '/api/user/plan/subscribe' && method === 'POST') {
        const body = await req.json().catch(() => ({}))
        const planId = String(body.plan_id || '').trim()
        const couponCode = String(body.coupon_code || '').trim().toUpperCase()
        const plan = db.prepare('SELECT * FROM plans WHERE id = ?').get(planId) as any
        if (!plan) return json(req, { error: 'Plan not found.' }, 404)

        const originalAmount = Number(plan.price_monthly || 0)
        let discountAmount = 0
        let appliedCode: string | null = null
        let discountPercent = 0

        if (couponCode && originalAmount > 0) {
          const coupon = db.prepare('SELECT * FROM coupons WHERE UPPER(code) = ?').get(couponCode) as any
          if (!coupon || !coupon.active) {
            return json(req, { error: 'Invalid or inactive coupon code.' }, 400)
          }
          if (coupon.expires_at && new Date(coupon.expires_at).getTime() < Date.now()) {
            return json(req, { error: 'This coupon code has expired.' }, 400)
          }
          if (coupon.max_uses > 0 && coupon.uses_count >= coupon.max_uses) {
            return json(req, { error: 'This coupon code has reached its usage limit.' }, 400)
          }
          discountPercent = Number(coupon.discount_percent || 0)
          discountAmount = Number(((originalAmount * discountPercent) / 100).toFixed(2))
          appliedCode = coupon.code
          db.prepare('UPDATE coupons SET uses_count = uses_count + 1 WHERE code = ?').run(coupon.code)
        }

        const finalAmount = Math.max(0, Number((originalAmount - discountAmount).toFixed(2)))

        db.prepare(`
          UPDATE users SET plan_id = ?, chars_limit = ?, clones_limit = ?, updated_at = ? WHERE id = ?
        `).run(plan.id, plan.chars_limit, plan.clones_limit, nowIso(), uid)

        db.prepare(`
          INSERT INTO subscriptions (id, user_id, plan_id, amount, original_amount, discount_amount, coupon_code, status, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)
        `).run(`sub_${crypto.randomBytes(6).toString('hex')}`, uid, plan.id, finalAmount, originalAmount, discountAmount, appliedCode, nowIso())

        const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(uid)
        return json(req, {
          ok: true,
          user: sanitizeUser(updated),
          coupon_code: appliedCode,
          discount_percent: discountPercent,
          original_amount: originalAmount,
          discount_amount: discountAmount,
          final_amount: finalAmount,
        })
      }

      return json(req, { error: 'Not found' }, 404)
    }

    // ── Admin Dashboard Routes (strictly admin-scoped session) ──────
    if (pathname.startsWith('/api/admin/')) {
      const auth = getAuthUser(req, 'admin')
      if (!auth) return json(req, { error: 'Unauthorized' }, 401)
      if (auth.user.role !== 'admin') return json(req, { error: 'Forbidden: Admin access required' }, 403)

      if (pathname === '/api/admin/overview' && method === 'GET') {
        const totalUsers = (db.prepare('SELECT COUNT(*) as c FROM users').get() as any).c
        const activeUsers = (db.prepare("SELECT COUNT(*) as c FROM users WHERE status = 'active'").get() as any).c
        const totalRequests = (db.prepare('SELECT COUNT(*) as c FROM usage_logs').get() as any).c
        const openMessages = (db.prepare("SELECT COUNT(*) as c FROM contact_messages WHERE status = 'open'").get() as any).c
        const totalApiKeys = (db.prepare('SELECT COUNT(*) as c FROM api_keys').get() as any).c
        const activeApiKeys = (db.prepare("SELECT COUNT(*) as c FROM api_keys WHERE status = 'active'").get() as any).c
        const totalChars = (db.prepare('SELECT COALESCE(SUM(chars_used), 0) as s FROM users').get() as any).s
        const mrrRows = db.prepare(`
          SELECT COALESCE(SUM(p.price_monthly), 0) as mrr
          FROM users u JOIN plans p ON u.plan_id = p.id
          WHERE u.status = 'active'
        `).get() as any
        const byPlan = db.prepare(`
          SELECT plan_id, COUNT(*) as count FROM users GROUP BY plan_id
        `).all()

        return json(req, {
          stats: {
            total_users: totalUsers,
            active_users: activeUsers,
            total_requests: totalRequests,
            open_messages: openMessages,
            total_api_keys: totalApiKeys,
            active_api_keys: activeApiKeys,
            total_chars_used: totalChars,
            estimated_mrr: mrrRows?.mrr ?? 0,
          },
          by_plan: byPlan,
          providers: {
            router_url: ROUTER_URL,
            tts_api_configured: Boolean(TTS_API_URL),
            stt_api_configured: Boolean(STT_API_URL),
          },
        })
      }

      if (pathname === '/api/admin/users' && method === 'GET') {
        const q = (url.searchParams.get('q') || '').trim().toLowerCase()
        const rows = db.prepare('SELECT * FROM users ORDER BY created_at DESC').all() as any[]
        const filtered = q
          ? rows.filter((u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q) || u.plan_id.toLowerCase().includes(q))
          : rows
        return json(req, { users: filtered.map(sanitizeUser) })
      }

      const usrMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)$/)
      if (usrMatch && method === 'PATCH') {
        const targetId = usrMatch[1]
        const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId) as any
        if (!existing) return json(req, { error: 'User not found' }, 404)
        const body = await req.json().catch(() => ({}))
        const role = ['user', 'admin'].includes(body.role) ? body.role : existing.role
        const status = ['active', 'suspended'].includes(body.status) ? body.status : existing.status
        let planId = existing.plan_id
        let charsLimit = existing.chars_limit
        let clonesLimit = existing.clones_limit
        if (body.plan_id && body.plan_id !== existing.plan_id) {
          const plan = db.prepare('SELECT * FROM plans WHERE id = ?').get(body.plan_id) as any
          if (plan) {
            planId = plan.id
            charsLimit = plan.chars_limit
            clonesLimit = plan.clones_limit
          }
        }
        if (typeof body.chars_limit === 'number' && body.chars_limit >= 0) {
          charsLimit = Math.round(body.chars_limit)
        }
        db.prepare(`
          UPDATE users SET role = ?, status = ?, plan_id = ?, chars_limit = ?, clones_limit = ?, updated_at = ? WHERE id = ?
        `).run(role, status, planId, charsLimit, clonesLimit, nowIso(), targetId)
        const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId)
        return json(req, { user: sanitizeUser(updated) })
      }

      if (usrMatch && method === 'DELETE') {
        const targetId = usrMatch[1]
        if (targetId === auth.user.id) return json(req, { error: 'Cannot delete your own admin account.' }, 400)
        db.prepare('DELETE FROM users WHERE id = ?').run(targetId)
        return json(req, { ok: true })
      }

      if (pathname === '/api/admin/usage' && method === 'GET') {
        const rows = db.prepare(`
          SELECT l.*, u.email as user_email, u.name as user_name
          FROM usage_logs l
          LEFT JOIN users u ON u.id = l.user_id
          ORDER BY l.created_at DESC
          LIMIT 150
        `).all()
        return json(req, { logs: rows })
      }

      if (pathname === '/api/admin/messages' && method === 'GET') {
        const rows = db.prepare('SELECT * FROM contact_messages ORDER BY created_at DESC LIMIT 150').all()
        return json(req, { messages: rows })
      }

      const msgMatch = pathname.match(/^\/api\/admin\/messages\/([^/]+)$/)
      if (msgMatch && method === 'PATCH') {
        const body = await req.json().catch(() => ({}))
        const status = ['open', 'resolved'].includes(body.status) ? body.status : 'resolved'
        db.prepare('UPDATE contact_messages SET status = ? WHERE id = ?').run(status, msgMatch[1])
        return json(req, { ok: true })
      }

      const replyMatch = pathname.match(/^\/api\/admin\/messages\/([^/]+)\/reply$/)
      if (replyMatch && method === 'POST') {
        const parent = db.prepare('SELECT * FROM contact_messages WHERE id = ?').get(replyMatch[1]) as any
        if (!parent) {
          return json(req, { error: 'Original message not found.' }, 404)
        }
        const body = await req.json().catch(() => ({}))
        const replyText = String(body.message || '').trim()
        const imageUrl = body.image_url ? String(body.image_url).trim() : null
        if (!replyText && !imageUrl) {
          return json(req, { error: 'Reply text or an image is required.' }, 400)
        }
        const id = `msg_${crypto.randomBytes(6).toString('hex')}`
        const createdAt = nowIso()
        db.prepare(`
          INSERT INTO contact_messages (id, user_id, name, email, subject, message, image_url, sender_role, status, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'admin', 'resolved', ?)
        `).run(id, parent.user_id, auth.user.name || 'Support Admin', auth.user.email, parent.subject || 'Support Reply', replyText, imageUrl, createdAt)
        const created = db.prepare('SELECT * FROM contact_messages WHERE id = ?').get(id)
        return json(req, { ok: true, message: created }, 201)
      }

      return json(req, { error: 'Not found' }, 404)
    }

    // ── Existing TTS Proxy Routes (router placeholder until user plugs API keys) ─
    if (pathname === '/api/tts/voices') {
      return proxyRequest(req, `${ROUTER_URL}/v1/audio/voices?model=spoken-tts-25`)
    }
    if (pathname === '/api/tts/speech') {
      return proxyRequest(req, `${ROUTER_URL}/v1/audio/speech${qs}`)
    }
    if (pathname === '/api/tts/stream') {
      return proxyRequest(req, `${ROUTER_URL}/v1/audio/speech`, true)
    }
    if (pathname === '/api/tts/clones') {
      return proxyRequest(req, `${ROUTER_URL}/api/media-providers/builtin/spoken-tts-25/clones${qs}`)
    }
    if (pathname === '/api/tts/clone/save') {
      return proxyRequest(req, `${ROUTER_URL}/api/media-providers/builtin/spoken-tts-25/clone/save`)
    }
    if (pathname === '/api/tts/clone/audio') {
      return proxyRequest(req, `${ROUTER_URL}/api/media-providers/builtin/spoken-tts-25/clone/audio${qs}`)
    }

    return json(req, { error: 'Not found' }, 404)
  },
})

console.log(`SpokenTTS SQLite backend listening on http://localhost:${PORT} (db: ${dbPath})`)
