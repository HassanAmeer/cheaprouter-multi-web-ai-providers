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

  CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ads (
    id TEXT PRIMARY KEY,
    placement TEXT NOT NULL,
    title TEXT NOT NULL,
    subtitle TEXT NOT NULL DEFAULT '',
    badge TEXT NOT NULL DEFAULT '',
    icon_key TEXT NOT NULL DEFAULT 'sparkles',
    image_url TEXT,
    cta_text TEXT NOT NULL DEFAULT '',
    cta_url TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS referral_settings (
    key TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 1,
    commission_percent REAL NOT NULL DEFAULT 20,
    min_withdraw REAL NOT NULL DEFAULT 10,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS withdraw_methods (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    icon_key TEXT NOT NULL DEFAULT 'dollar',
    subtitle TEXT NOT NULL DEFAULT '',
    field_label TEXT NOT NULL DEFAULT 'Wallet / Account / Link',
    field_placeholder TEXT NOT NULL DEFAULT '',
    min_amount REAL NOT NULL DEFAULT 10,
    enabled INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS referral_commissions (
    id TEXT PRIMARY KEY,
    referrer_id TEXT NOT NULL,
    referred_user_id TEXT NOT NULL,
    subscription_id TEXT,
    plan_id TEXT NOT NULL,
    plan_amount REAL NOT NULL,
    commission_percent REAL NOT NULL,
    commission_amount REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'credited',
    created_at TEXT NOT NULL,
    FOREIGN KEY (referrer_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (referred_user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS withdraw_requests (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    method_id TEXT NOT NULL,
    method_name TEXT NOT NULL,
    method_icon TEXT NOT NULL DEFAULT 'dollar',
    amount REAL NOT NULL,
    payout_destination TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    admin_note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

// Safe migrations for existing SQLite databases
try { db.exec('ALTER TABLE contact_messages ADD COLUMN image_url TEXT') } catch {}
try { db.exec("ALTER TABLE contact_messages ADD COLUMN sender_role TEXT NOT NULL DEFAULT 'user'") } catch {}
try { db.exec('ALTER TABLE subscriptions ADD COLUMN original_amount REAL') } catch {}
try { db.exec('ALTER TABLE sessions ADD COLUMN last_seen_at TEXT') } catch {}
try { db.exec('ALTER TABLE subscriptions ADD COLUMN discount_amount REAL DEFAULT 0') } catch {}
try { db.exec('ALTER TABLE subscriptions ADD COLUMN coupon_code TEXT') } catch {}
try { db.exec('ALTER TABLE api_keys ADD COLUMN expires_at TEXT') } catch {}
try { db.exec("ALTER TABLE sessions ADD COLUMN scope TEXT NOT NULL DEFAULT 'user'") } catch {}
try { db.exec('ALTER TABLE users ADD COLUMN referral_code TEXT') } catch {}
try { db.exec('ALTER TABLE users ADD COLUMN referred_by TEXT') } catch {}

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
    { code: 'CHEAP50', discount_percent: 50, description: 'Limited-time 50% off any paid plan', max_uses: 500 },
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
        'Access to Cheap Voices models',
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

  const existingAdmin = db.prepare('SELECT id FROM users WHERE email = ?').get('admin@cheapvoices.com') as { id: string } | null
  if (!existingAdmin) {
    const id = 'usr_admin_01'
    const hash = await Bun.password.hash('admin123')
    const ts = daysAgoIso(30)
    db.prepare(`
      INSERT INTO users (id, email, name, password_hash, role, status, plan_id, chars_used, chars_limit, clones_used, clones_limit, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'admin', 'active', 'enterprise', 142800, 5000000, 8, 999, ?, ?)
    `).run(id, 'admin@cheapvoices.com', 'System Admin', hash, ts, nowIso())
  }

  const existingUser = db.prepare('SELECT id FROM users WHERE email = ?').get('user@cheapvoices.com') as { id: string } | null
  if (!existingUser) {
    const id = 'usr_demo_01'
    const hash = await Bun.password.hash('user123')
    const ts = daysAgoIso(14)
    db.prepare(`
      INSERT INTO users (id, email, name, password_hash, role, status, plan_id, chars_used, chars_limit, clones_used, clones_limit, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'user', 'active', 'pro', 48250, 500000, 3, 25, ?, ?)
    `).run(id, 'user@cheapvoices.com', 'Hasan Demo', hash, ts, nowIso())

    const demoRawKey = 'sk-cv-demo-9f2a4c8e1b7d3a50'
    db.prepare(`
      INSERT INTO api_keys (id, user_id, name, key_prefix, key_hash, scope, status, last_used_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
    `).run('key_demo_01', id, 'Key 1 — For Laptop', 'sk-cv-demo...3a50', hashKey(demoRawKey), 'all', daysAgoIso(0, 2), daysAgoIso(10))

    const demoAiKey = 'sk-cv-demo-4b8e2d1c9a6f7e20'
    db.prepare(`
      INSERT INTO api_keys (id, user_id, name, key_prefix, key_hash, scope, status, last_used_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
    `).run('key_demo_02', id, 'Key 2 — For AI', 'sk-cv-demo...7e20', hashKey(demoAiKey), 'all', daysAgoIso(1, 5), daysAgoIso(7))

    const logKinds: Array<{ kind: string; model: string; voice: string; chars: number; dur: number; day: number }> = [
      { kind: 'tts', model: 'cheap-voices-v1', voice: 'en-us-f', chars: 420, dur: 1180, day: 0 },
      { kind: 'stream', model: 'cheap-voices-v1', voice: 'ur-pk-m', chars: 310, dur: 490, day: 0 },
      { kind: 'stt', model: 'whisper-api-v1', voice: 'auto', chars: 640, dur: 920, day: 1 },
      { kind: 'tts', model: 'cheap-voices-v1', voice: 'en-gb-m', chars: 890, dur: 2150, day: 1 },
      { kind: 'clone', model: 'cheap-voices-v1', voice: 'clone:studio-1', chars: 180, dur: 3400, day: 2 },
      { kind: 'tts', model: 'cheap-voices-v1', voice: 'hi-in-f', chars: 560, dur: 1410, day: 2 },
      { kind: 'stream', model: 'cheap-voices-v1', voice: 'ar-sa-m', chars: 410, dur: 530, day: 3 },
      { kind: 'stt', model: 'whisper-api-v1', voice: 'en-us', chars: 980, dur: 1240, day: 4 },
      { kind: 'tts', model: 'cheap-voices-v1', voice: 'en-us-m', chars: 730, dur: 1890, day: 5 },
      { kind: 'stream', model: 'cheap-voices-v1', voice: 'en-us-f', chars: 510, dur: 620, day: 6 },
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
      'user@cheapvoices.com',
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

  // Seed default Site Settings (social links, contact buttons, navigation links)
  const existingSettings = db.prepare('SELECT key FROM site_settings WHERE key = ?').get('default')
  if (!existingSettings) {
    const defaultSettings = {
      social_links: [
        { id: 'soc_yt', platform: 'youtube', label: 'YouTube', url: 'https://youtube.com', enabled: true, show_footer: true },
        { id: 'soc_x', platform: 'twitter', label: 'X / Twitter', url: 'https://x.com', enabled: true, show_footer: true },
        { id: 'soc_ig', platform: 'instagram', label: 'Instagram', url: 'https://instagram.com', enabled: true, show_footer: true },
        { id: 'soc_dc', platform: 'discord', label: 'Discord', url: 'https://discord.com', enabled: true, show_footer: true },
      ],
      contact_buttons: [
        {
          id: 'cnt_wa',
          type: 'whatsapp',
          label: 'WhatsApp',
          url: 'https://wa.me/923000000000',
          enabled: true,
          show_header: false,
          show_footer: true,
          show_chat: true,
        },
        {
          id: 'cnt_mail',
          type: 'email',
          label: 'support@cheapvoices.com',
          url: 'mailto:support@cheapvoices.com',
          enabled: true,
          show_header: false,
          show_footer: true,
          show_chat: true,
        },
        {
          id: 'cnt_grp',
          type: 'group',
          label: 'Join Community',
          url: 'https://t.me/cheapvoices',
          enabled: true,
          show_header: true,
          show_footer: true,
          show_chat: true,
        },
      ],
      nav_links: [
        { id: 'nav_stt', label: 'STT', url: '/stt', enabled: true, show_header: true, show_footer: false },
        { id: 'nav_tts', label: 'TTS', url: '#step-generate', enabled: true, show_header: true, show_footer: true },
        { id: 'nav_clone', label: 'Clone', url: '#cloning', enabled: true, show_header: true, show_footer: true },
        { id: 'nav_voices', label: 'Voices', url: '#voices', enabled: true, show_header: false, show_footer: true },
      ],
    }
    db.prepare('INSERT INTO site_settings (key, value_json, updated_at) VALUES (?, ?, ?)').run(
      'default',
      JSON.stringify(defaultSettings),
      nowIso(),
    )
  }

  // Seed default Ad slots (Header, Banner, Bottom) — editable/toggleable in Admin Dashboard -> Ads
  const adCountRow = db.prepare('SELECT COUNT(*) as c FROM ads').get() as { c: number } | null
  if ((adCountRow?.c || 0) === 0) {
    const insAd = db.prepare(`
      INSERT INTO ads (id, placement, title, subtitle, badge, icon_key, image_url, cta_text, cta_url, active, sort_order, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const ts = nowIso()
    insAd.run(
      'ad_header_01',
      'header',
      'Launch Offer: 50% off Pro Voice Studio',
      'Use code CHEAP50 at checkout for priority streaming & cloning.',
      'NEW',
      'sparkles',
      null,
      'Apply Now',
      '/signup',
      0,
      1,
      ts,
      ts,
    )
    insAd.run(
      'ad_banner_01',
      'banner',
      'Build Real-Time Voice Apps with Cheap Voices API',
      'Drop-in REST & NDJSON streaming for TTS and STT across 25+ languages.',
      'SPONSORED',
      'bolt',
      null,
      'Explore Docs',
      '/docs',
      0,
      1,
      ts,
      ts,
    )
    insAd.run(
      'ad_bottom_01',
      'bottom',
      'Join our Creator Community for Free Voice Presets',
      'Get weekly updates, API tips, and early access to new multilingual models.',
      'COMMUNITY',
      'megaphone',
      null,
      'Join Group',
      'https://t.me/cheapvoices',
      0,
      1,
      ts,
      ts,
    )
  }

  // Seed Referral Settings (default 20% commission, $10 minimum withdraw)
  const existingRefSettings = db.prepare('SELECT key FROM referral_settings WHERE key = ?').get('default')
  if (!existingRefSettings) {
    db.prepare(`
      INSERT INTO referral_settings (key, enabled, commission_percent, min_withdraw, updated_at)
      VALUES ('default', 1, 20, 10, ?)
    `).run(nowIso())
  }

  // Backfill unique referral_code for all existing users
  const usersWithoutCode = db.prepare("SELECT id FROM users WHERE referral_code IS NULL OR TRIM(referral_code) = ''").all() as Array<{ id: string }>
  const updCode = db.prepare('UPDATE users SET referral_code = ? WHERE id = ?')
  for (const u of usersWithoutCode) {
    let code = `CV${crypto.randomBytes(3).toString('hex').toUpperCase()}`
    while (db.prepare('SELECT id FROM users WHERE referral_code = ?').get(code)) {
      code = `CV${crypto.randomBytes(3).toString('hex').toUpperCase()}`
    }
    updCode.run(code, u.id)
  }

  // Seed default Withdrawal Methods (editable from Admin Dashboard -> Referrals)
  const wmCountRow = db.prepare('SELECT COUNT(*) as c FROM withdraw_methods').get() as { c: number } | null
  if ((wmCountRow?.c || 0) === 0) {
    const insWm = db.prepare(`
      INSERT INTO withdraw_methods (id, name, icon_key, subtitle, field_label, field_placeholder, min_amount, enabled, sort_order, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const ts = nowIso()
    const defaultMethods = [
      { id: 'wm_btc', name: 'Bitcoin (BTC)', icon_key: 'bitcoin', subtitle: 'BTC Mainnet · Fast crypto payout', field_label: 'BTC Wallet Address', field_placeholder: 'bc1q...', min_amount: 10, sort_order: 1 },
      { id: 'wm_binance', name: 'Binance (USDT / Pay)', icon_key: 'binance', subtitle: 'Binance Pay ID or USDT TRC20', field_label: 'Binance ID / USDT Address', field_placeholder: 'Binance Pay ID or T...', min_amount: 10, sort_order: 2 },
      { id: 'wm_dollar', name: 'USD / Bank Transfer', icon_key: 'dollar', subtitle: 'Direct dollar wire or Wise', field_label: 'Account / IBAN / Wise Email', field_placeholder: 'PK... / IBAN / Wise email', min_amount: 20, sort_order: 3 },
      { id: 'wm_paypal', name: 'PayPal', icon_key: 'paypal', subtitle: 'Instant USD transfer to PayPal', field_label: 'PayPal Email', field_placeholder: 'you@paypal.com', min_amount: 10, sort_order: 4 },
      { id: 'wm_stripe', name: 'Stripe', icon_key: 'stripe', subtitle: 'Stripe Express / Connect payout', field_label: 'Stripe Account Email / ID', field_placeholder: 'acct_... or email', min_amount: 15, sort_order: 5 },
      { id: 'wm_link', name: 'Payment Link', icon_key: 'link', subtitle: 'Any custom invoice or payout link', field_label: 'Payment Link URL', field_placeholder: 'https://...', min_amount: 10, sort_order: 6 },
    ]
    for (const m of defaultMethods) {
      insWm.run(m.id, m.name, m.icon_key, m.subtitle, m.field_label, m.field_placeholder, m.min_amount, 1, m.sort_order, ts, ts)
    }
  }

  // Seed realistic demo referral records for usr_demo_01 so Earn Money tab is populated immediately
  const refCommCount = db.prepare('SELECT COUNT(*) as c FROM referral_commissions').get() as { c: number } | null
  if ((refCommCount?.c || 0) === 0) {
    const demoUser = db.prepare('SELECT id FROM users WHERE id = ?').get('usr_demo_01') as { id: string } | null
    const aliUser = db.prepare('SELECT id FROM users WHERE id = ?').get('usr_demo_03') as { id: string } | null
    const saraUser = db.prepare('SELECT id FROM users WHERE id = ?').get('usr_demo_02') as { id: string } | null
    if (demoUser && saraUser) {
      db.prepare('UPDATE users SET referred_by = ? WHERE id = ? AND referred_by IS NULL').run(demoUser.id, saraUser.id)
    }
    if (demoUser && aliUser) {
      db.prepare('UPDATE users SET referred_by = ? WHERE id = ? AND referred_by IS NULL').run(demoUser.id, aliUser.id)
      db.prepare(`
        INSERT INTO referral_commissions (id, referrer_id, referred_user_id, subscription_id, plan_id, plan_amount, commission_percent, commission_amount, status, created_at)
        VALUES (?, ?, ?, NULL, 'pro', 19, 20, 3.8, 'credited', ?)
      `).run('refc_seed_01', demoUser.id, aliUser.id, daysAgoIso(3, 2))
      db.prepare(`
        INSERT INTO referral_commissions (id, referrer_id, referred_user_id, subscription_id, plan_id, plan_amount, commission_percent, commission_amount, status, created_at)
        VALUES (?, ?, ?, NULL, 'enterprise', 99, 20, 19.8, 'credited', ?)
      `).run('refc_seed_02', demoUser.id, aliUser.id, daysAgoIso(1, 4))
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
    referral_code: row.referral_code || '',
    referred_by: row.referred_by || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

function generateUniqueReferralCode(): string {
  let code = `CV${crypto.randomBytes(3).toString('hex').toUpperCase()}`
  while (db.prepare('SELECT id FROM users WHERE referral_code = ?').get(code)) {
    code = `CV${crypto.randomBytes(3).toString('hex').toUpperCase()}`
  }
  return code
}

function roundMoney(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100
}

function getReferralSettings() {
  const row = db.prepare('SELECT enabled, commission_percent, min_withdraw, updated_at FROM referral_settings WHERE key = ?').get('default') as any
  return {
    enabled: row ? Boolean(row.enabled) : true,
    commission_percent: row ? Number(row.commission_percent) : 20,
    min_withdraw: row ? Number(row.min_withdraw) : 10,
    updated_at: row?.updated_at || nowIso(),
  }
}

function mapWithdrawMethod(row: any) {
  return {
    id: String(row.id),
    name: String(row.name),
    icon_key: String(row.icon_key || 'dollar'),
    subtitle: String(row.subtitle || ''),
    field_label: String(row.field_label || 'Wallet / Account / Link'),
    field_placeholder: String(row.field_placeholder || ''),
    min_amount: Number(row.min_amount ?? 10),
    enabled: Boolean(row.enabled),
    sort_order: Number(row.sort_order ?? 0),
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

function getUserReferralBalance(userId: string) {
  const earnedRow = db.prepare('SELECT COALESCE(SUM(commission_amount), 0) as total FROM referral_commissions WHERE referrer_id = ?').get(userId) as { total: number } | null
  const paidRow = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM withdraw_requests WHERE user_id = ? AND status = 'paid'").get(userId) as { total: number } | null
  const pendingRow = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM withdraw_requests WHERE user_id = ? AND status IN ('pending', 'approved')").get(userId) as { total: number } | null
  const totalEarned = roundMoney(earnedRow?.total || 0)
  const totalPaid = roundMoney(paidRow?.total || 0)
  const pendingWithdraw = roundMoney(pendingRow?.total || 0)
  const availableBalance = Math.max(0, roundMoney(totalEarned - totalPaid - pendingWithdraw))
  return { total_earned: totalEarned, total_paid: totalPaid, pending_withdraw: pendingWithdraw, available_balance: availableBalance }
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
  if (user && sessionScope === 'admin') {
    try { db.prepare('UPDATE sessions SET last_seen_at = ? WHERE token = ?').run(nowIso(), token) } catch {}
  }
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

const ALLOWED_IMAGE_MIME_TO_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
}
const MAX_CHAT_IMAGE_BYTES = 5 * 1024 * 1024

function detectImageExt(buf: Buffer): string | null {
  if (buf.length < 12) return null
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) return '.png'
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return '.jpg'
  // GIF: GIF87a or GIF89a
  const gifSig = buf.subarray(0, 6).toString('ascii')
  if (gifSig === 'GIF87a' || gifSig === 'GIF89a') return '.gif'
  // WebP: RIFF....WEBP
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return '.webp'
  }
  return null
}

function sanitizeChatImageUrl(raw: unknown): { ok: true; url: string | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return { ok: true, url: null }
  }
  const val = String(raw).trim()
  if (!/^\/api\/uploads\/[a-zA-Z0-9._-]+\.(png|jpe?g|webp|gif)$/i.test(val)) {
    return { ok: false, error: 'Only uploaded image attachments (PNG, JPG, WebP, GIF) are allowed.' }
  }
  return { ok: true, url: val }
}

function fetchAdminConversations() {
  const rows = db.prepare(`
    SELECT
      m.id,
      m.user_id,
      m.name as msg_name,
      m.email as msg_email,
      m.subject,
      m.message,
      m.image_url,
      m.sender_role,
      m.status,
      m.created_at,
      u.id as u_id,
      u.name as u_name,
      u.email as u_email,
      u.plan_id as u_plan_id,
      u.status as u_status
    FROM contact_messages m
    LEFT JOIN users u ON u.id = m.user_id
    ORDER BY m.created_at ASC, m.rowid ASC
  `).all() as Array<any>

  const map = new Map<string, {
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
  }>()

  for (const r of rows) {
    const key = r.user_id || r.msg_email
    if (!key) continue
    const existing = map.get(key)
    const senderRole: 'user' | 'admin' = r.sender_role === 'admin' ? 'admin' : 'user'
    const isOpenUser = r.status === 'open' && senderRole === 'user'
    const userName = r.u_name || (senderRole === 'user' ? r.msg_name : existing?.user_name) || 'User'
    const userEmail = r.u_email || (senderRole === 'user' ? r.msg_email : existing?.user_email) || ''

    if (!existing) {
      map.set(key, {
        thread_id: key,
        user_id: r.u_id || r.user_id || null,
        user_name: userName,
        user_email: userEmail,
        plan_id: r.u_plan_id || null,
        user_status: r.u_status || null,
        last_message: r.message || '',
        last_image_url: r.image_url || null,
        last_sender_role: senderRole,
        last_message_at: r.created_at,
        last_message_id: r.id,
        subject: r.subject || 'Live Support Chat',
        message_count: 1,
        open_count: isOpenUser ? 1 : 0,
        status: isOpenUser ? 'open' : 'resolved',
      })
    } else {
      existing.user_name = r.u_name || (senderRole === 'user' ? r.msg_name : existing.user_name)
      existing.user_email = r.u_email || (senderRole === 'user' ? r.msg_email : existing.user_email)
      existing.plan_id = r.u_plan_id || existing.plan_id
      existing.user_status = r.u_status || existing.user_status
      existing.last_message = r.message || ''
      existing.last_image_url = r.image_url || null
      existing.last_sender_role = senderRole
      existing.last_message_at = r.created_at
      existing.last_message_id = r.id
      existing.message_count += 1
      if (isOpenUser) existing.open_count += 1
      existing.status = existing.open_count > 0 ? 'open' : 'resolved'
    }
  }

  return Array.from(map.values()).sort((a, b) => (a.last_message_at < b.last_message_at ? 1 : -1))
}

function deleteUnusedUploadFile(imageUrl: string | null | undefined) {
  if (!imageUrl) return
  const match = String(imageUrl).match(/^\/api\/uploads\/([a-zA-Z0-9._-]+\.(png|jpe?g|webp|gif))$/i)
  if (!match) return
  const stillUsedChat = db.prepare('SELECT COUNT(*) as c FROM contact_messages WHERE image_url = ?').get(imageUrl) as { c: number } | null
  const stillUsedAds = db.prepare('SELECT COUNT(*) as c FROM ads WHERE image_url = ?').get(imageUrl) as { c: number } | null
  if ((stillUsedChat?.c || 0) > 0 || (stillUsedAds?.c || 0) > 0) return
  try {
    const filePath = path.join(UPLOADS_DIR, path.basename(match[1]))
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath)
  } catch {}
}

function sanitizeSafeUrl(raw: unknown): string {
  const val = String(raw ?? '').trim()
  if (!val) return ''
  if (/^(https?:\/\/|mailto:|tel:|\/|#)/i.test(val)) return val.slice(0, 500)
  return ''
}

function sanitizeAdImageUrl(raw: unknown): string | null {
  const val = String(raw ?? '').trim()
  if (!val) return null
  if (/^\/api\/uploads\/[a-zA-Z0-9._-]+\.(png|jpe?g|webp|gif)$/i.test(val)) return val
  if (/^https?:\/\/\S+$/i.test(val)) return val.slice(0, 600)
  return null
}

const VALID_SOCIAL_PLATFORMS = new Set([
  'youtube', 'facebook', 'twitter', 'instagram', 'tiktok', 'discord', 'telegram', 'github', 'linkedin', 'whatsapp', 'globe',
])
const VALID_CONTACT_TYPES = new Set(['whatsapp', 'email', 'group', 'join', 'phone', 'link'])
const VALID_AD_PLACEMENTS = new Set(['header', 'banner', 'bottom'])
const VALID_AD_ICONS = new Set(['sparkles', 'megaphone', 'bolt', 'gift', 'flame', 'star', 'radio', 'tag', 'shield', 'globe', 'none'])

function getSiteSettings() {
  const row = db.prepare('SELECT value_json, updated_at FROM site_settings WHERE key = ?').get('default') as { value_json: string; updated_at: string } | null
  const fallback = { social_links: [], contact_buttons: [], nav_links: [] }
  if (!row) return { ...fallback, updated_at: nowIso() }
  try {
    const parsed = JSON.parse(row.value_json || '{}')
    return {
      social_links: Array.isArray(parsed.social_links) ? parsed.social_links : [],
      contact_buttons: Array.isArray(parsed.contact_buttons) ? parsed.contact_buttons : [],
      nav_links: Array.isArray(parsed.nav_links) ? parsed.nav_links : [],
      updated_at: row.updated_at,
    }
  } catch {
    return { ...fallback, updated_at: row.updated_at }
  }
}

function sanitizeSiteSettings(input: any) {
  const rawSocial = Array.isArray(input?.social_links) ? input.social_links : []
  const rawContact = Array.isArray(input?.contact_buttons) ? input.contact_buttons : []
  const rawNav = Array.isArray(input?.nav_links) ? input.nav_links : []

  const social_links = rawSocial.slice(0, 30).map((it: any, idx: number) => {
    const platform = VALID_SOCIAL_PLATFORMS.has(String(it?.platform || '').toLowerCase())
      ? String(it.platform).toLowerCase()
      : 'globe'
    return {
      id: String(it?.id || `soc_${idx}_${crypto.randomBytes(3).toString('hex')}`).slice(0, 64),
      platform,
      label: String(it?.label || platform).trim().slice(0, 60),
      url: sanitizeSafeUrl(it?.url),
      enabled: Boolean(it?.enabled ?? true),
      show_footer: Boolean(it?.show_footer ?? true),
    }
  }).filter((it: any) => it.label && it.url)

  const contact_buttons = rawContact.slice(0, 30).map((it: any, idx: number) => {
    const type = VALID_CONTACT_TYPES.has(String(it?.type || '').toLowerCase())
      ? String(it.type).toLowerCase()
      : 'link'
    let url = sanitizeSafeUrl(it?.url)
    const rawVal = String(it?.url || '').trim()
    if (!url && rawVal) {
      if (type === 'email' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawVal)) {
        url = `mailto:${rawVal}`
      } else if (type === 'whatsapp' && /^\+?\d[\d\s-]{6,}$/.test(rawVal)) {
        url = `https://wa.me/${rawVal.replace(/[^\d]/g, '')}`
      } else if (type === 'phone' && /^\+?\d[\d\s-]{6,}$/.test(rawVal)) {
        url = `tel:${rawVal.replace(/[^\d+]/g, '')}`
      }
    }
    return {
      id: String(it?.id || `cnt_${idx}_${crypto.randomBytes(3).toString('hex')}`).slice(0, 64),
      type,
      label: String(it?.label || type).trim().slice(0, 60),
      url,
      enabled: Boolean(it?.enabled ?? true),
      show_header: Boolean(it?.show_header ?? false),
      show_footer: Boolean(it?.show_footer ?? true),
      show_chat: Boolean(it?.show_chat ?? true),
    }
  }).filter((it: any) => it.label && it.url)

  const nav_links = rawNav.slice(0, 30).map((it: any, idx: number) => ({
    id: String(it?.id || `nav_${idx}_${crypto.randomBytes(3).toString('hex')}`).slice(0, 64),
    label: String(it?.label || '').trim().slice(0, 40),
    url: sanitizeSafeUrl(it?.url),
    enabled: Boolean(it?.enabled ?? true),
    show_header: Boolean(it?.show_header ?? true),
    show_footer: Boolean(it?.show_footer ?? true),
  })).filter((it: any) => it.label && it.url)

  return { social_links, contact_buttons, nav_links }
}

function mapAdRow(row: any) {
  return {
    id: row.id,
    placement: row.placement,
    title: row.title,
    subtitle: row.subtitle || '',
    badge: row.badge || '',
    icon_key: row.icon_key || 'sparkles',
    image_url: row.image_url || null,
    cta_text: row.cta_text || '',
    cta_url: row.cta_url || '',
    active: Boolean(row.active),
    sort_order: Number(row.sort_order || 0),
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

function getConversationRows(threadId: string) {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(threadId) as any
  const messages = user
    ? db.prepare('SELECT * FROM contact_messages WHERE user_id = ? ORDER BY created_at ASC, rowid ASC').all(threadId)
    : db.prepare('SELECT * FROM contact_messages WHERE user_id = ? OR (user_id IS NULL AND email = ?) ORDER BY created_at ASC, rowid ASC').all(threadId, threadId)
  return { user, messages: messages as any[] }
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
        model: 'cheap-voices-v1',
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

    // Upload a chat image ONLY (User or Admin, authenticated; strict MIME + magic bytes check)
    if (pathname === '/api/uploads/chat-image' && method === 'POST') {
      const auth = getAuthUser(req)
      if (!auth) {
        return json(req, { error: 'Please sign in to upload an image.' }, 401)
      }
      const contentType = req.headers.get('content-type') || ''
      let buf: Buffer | null = null

      if (contentType.includes('multipart/form-data')) {
        const fd = await req.formData()
        const file = fd.get('file')
        if (!(file instanceof File)) {
          return json(req, { error: 'No image file provided.' }, 400)
        }
        const mime = (file.type || '').toLowerCase()
        if (!ALLOWED_IMAGE_MIME_TO_EXT[mime]) {
          return json(req, { error: 'Only image files (PNG, JPG, WebP, GIF) are allowed.' }, 400)
        }
        if (file.size > MAX_CHAT_IMAGE_BYTES) {
          return json(req, { error: 'Image must be 5 MB or smaller.' }, 400)
        }
        buf = Buffer.from(await file.arrayBuffer())
      } else {
        const body = await req.json().catch(() => ({}))
        const dataUrl = String(body.data_url || '')
        const m = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i)
        if (!m) {
          return json(req, { error: 'Only image files (PNG, JPG, WebP, GIF) are allowed.' }, 400)
        }
        buf = Buffer.from(m[2], 'base64')
        if (buf.length > MAX_CHAT_IMAGE_BYTES) {
          return json(req, { error: 'Image must be 5 MB or smaller.' }, 400)
        }
      }

      const detectedExt = detectImageExt(buf)
      if (!detectedExt) {
        return json(req, { error: 'Invalid file content. Only real images (PNG, JPG, WebP, GIF) are allowed.' }, 400)
      }

      const filename = `chat_${crypto.randomBytes(8).toString('hex')}${detectedExt}`
      fs.writeFileSync(path.join(UPLOADS_DIR, filename), buf)
      return json(req, { ok: true, url: `/api/uploads/${filename}` }, 201)
    }

    // Public Site Config (settings + active ads for Header, Banner, Bottom, Footer, Chat)
    if (pathname === '/api/site-config' && method === 'GET') {
      const settings = getSiteSettings()
      const adRows = db.prepare('SELECT * FROM ads WHERE active = 1 ORDER BY placement ASC, sort_order ASC, created_at DESC').all() as any[]
      return json(req, {
        settings: {
          social_links: settings.social_links.filter((s: any) => s.enabled !== false),
          contact_buttons: settings.contact_buttons.filter((c: any) => c.enabled !== false),
          nav_links: settings.nav_links.filter((n: any) => n.enabled !== false),
          updated_at: settings.updated_at,
        },
        ads: adRows.map(mapAdRow),
      })
    }

    // Public live support presence status (real active admin session heartbeat within 3 mins)
    if (pathname === '/api/support/status' && method === 'GET') {
      const now = nowIso()
      const cutoff = new Date(Date.now() - 3 * 60 * 1000).toISOString()
      const row = db.prepare(`
        SELECT COUNT(DISTINCT user_id) as c
        FROM sessions
        WHERE scope = 'admin'
          AND expires_at > ?
          AND last_seen_at IS NOT NULL
          AND last_seen_at >= ?
      `).get(now, cutoff) as { c: number } | null
      const activeAdmins = Number(row?.c || 0)
      const online = activeAdmins > 0
      return json(req, {
        online,
        active_admins: activeAdmins,
        reply_eta: online
          ? 'Typically replies in a few minutes'
          : 'We will contact you within 2 hours',
      })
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
      const imgCheck = sanitizeChatImageUrl(body.image_url)
      if (!imgCheck.ok) {
        return json(req, { error: imgCheck.error }, 400)
      }
      const imageUrl = imgCheck.url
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
      const incomingRefCode = String(body.referral_code || '').trim().toUpperCase()
      if (!name || !email || password.length < 6) {
        return json(req, { error: 'Name, valid email, and password (6+ chars) are required.' }, 400)
      }
      const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email)
      if (exists) return json(req, { error: 'An account with this email already exists.' }, 409)

      let referredBy: string | null = null
      if (incomingRefCode) {
        const referrer = db.prepare('SELECT id, status FROM users WHERE UPPER(referral_code) = ?').get(incomingRefCode) as { id: string; status: string } | null
        if (referrer && referrer.status === 'active') {
          referredBy = referrer.id
        }
      }

      const id = `usr_${crypto.randomBytes(6).toString('hex')}`
      const referralCode = generateUniqueReferralCode()
      const hash = await Bun.password.hash(password)
      const ts = nowIso()
      db.prepare(`
        INSERT INTO users (id, email, name, password_hash, role, status, plan_id, chars_used, chars_limit, clones_used, clones_limit, referral_code, referred_by, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'user', 'active', 'free', 0, 10000, 0, 2, ?, ?, ?, ?)
      `).run(id, email, name, hash, referralCode, referredBy, ts, ts)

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
        const rawKey = `sk-cv-${secret}`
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

        const subId = `sub_${crypto.randomBytes(6).toString('hex')}`
        const subTs = nowIso()
        db.prepare(`
          INSERT INTO subscriptions (id, user_id, plan_id, amount, original_amount, discount_amount, coupon_code, status, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)
        `).run(subId, uid, plan.id, finalAmount, originalAmount, discountAmount, appliedCode, subTs)

        // Automatically credit referral commission if user was invited & paid for a plan
        let referralCredited: { referrer_id: string; commission_percent: number; commission_amount: number } | null = null
        if (finalAmount > 0 && auth.user.referred_by && auth.user.referred_by !== uid) {
          const refSettings = getReferralSettings()
          if (refSettings.enabled && refSettings.commission_percent > 0) {
            const commissionAmount = roundMoney((finalAmount * refSettings.commission_percent) / 100)
            if (commissionAmount > 0) {
              db.prepare(`
                INSERT INTO referral_commissions (id, referrer_id, referred_user_id, subscription_id, plan_id, plan_amount, commission_percent, commission_amount, status, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'credited', ?)
              `).run(`refc_${crypto.randomBytes(6).toString('hex')}`, auth.user.referred_by, uid, subId, plan.id, finalAmount, refSettings.commission_percent, commissionAmount, subTs)
              referralCredited = {
                referrer_id: auth.user.referred_by,
                commission_percent: refSettings.commission_percent,
                commission_amount: commissionAmount,
              }
            }
          }
        }

        const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(uid)
        return json(req, {
          ok: true,
          user: sanitizeUser(updated),
          coupon_code: appliedCode,
          discount_percent: discountPercent,
          original_amount: originalAmount,
          discount_amount: discountAmount,
          final_amount: finalAmount,
          referral_credited: referralCredited,
        })
      }

      if (pathname === '/api/user/referrals' && method === 'GET') {
        let referralCode = String(auth.user.referral_code || '').trim()
        if (!referralCode) {
          referralCode = generateUniqueReferralCode()
          db.prepare('UPDATE users SET referral_code = ? WHERE id = ?').run(referralCode, uid)
        }
        const settings = getReferralSettings()
        const balance = getUserReferralBalance(uid)
        const friends = db.prepare(`
          SELECT u.id, u.name, u.email, u.plan_id, p.name as plan_name, p.price_monthly as plan_price, u.created_at,
                 COALESCE((SELECT SUM(rc.commission_amount) FROM referral_commissions rc WHERE rc.referrer_id = ? AND rc.referred_user_id = u.id), 0) as earned_total
          FROM users u
          LEFT JOIN plans p ON p.id = u.plan_id
          WHERE u.referred_by = ?
          ORDER BY u.created_at DESC
        `).all(uid, uid) as any[]
        const commissions = db.prepare(`
          SELECT rc.*, u.name as referred_user_name, u.email as referred_user_email, p.name as plan_name
          FROM referral_commissions rc
          LEFT JOIN users u ON u.id = rc.referred_user_id
          LEFT JOIN plans p ON p.id = rc.plan_id
          WHERE rc.referrer_id = ?
          ORDER BY rc.created_at DESC
          LIMIT 100
        `).all(uid) as any[]
        const withdrawMethods = (db.prepare('SELECT * FROM withdraw_methods WHERE enabled = 1 ORDER BY sort_order ASC, created_at ASC').all() as any[]).map(mapWithdrawMethod)
        const withdrawals = db.prepare('SELECT * FROM withdraw_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 100').all(uid) as any[]
        const paidConversions = friends.filter((f) => Number(f.earned_total || 0) > 0 || Number(f.plan_price || 0) > 0).length

        return json(req, {
          settings,
          referral_code: referralCode,
          stats: {
            invited_count: friends.length,
            paid_conversions: paidConversions,
            ...balance,
          },
          invited_friends: friends.map((f) => ({
            id: f.id,
            name: f.name,
            email: f.email,
            plan_id: f.plan_id,
            plan_name: f.plan_name || f.plan_id,
            plan_price: Number(f.plan_price || 0),
            earned_total: roundMoney(f.earned_total || 0),
            created_at: f.created_at,
          })),
          commissions: commissions.map((c) => ({
            id: c.id,
            referred_user_id: c.referred_user_id,
            referred_user_name: c.referred_user_name || 'Friend',
            referred_user_email: c.referred_user_email || '',
            plan_id: c.plan_id,
            plan_name: c.plan_name || c.plan_id,
            plan_amount: roundMoney(c.plan_amount),
            commission_percent: Number(c.commission_percent),
            commission_amount: roundMoney(c.commission_amount),
            status: c.status,
            created_at: c.created_at,
          })),
          withdraw_methods: withdrawMethods,
          withdrawals: withdrawals.map((w) => ({
            id: w.id,
            method_id: w.method_id,
            method_name: w.method_name,
            method_icon: w.method_icon,
            amount: roundMoney(w.amount),
            payout_destination: w.payout_destination,
            note: w.note || '',
            status: w.status,
            admin_note: w.admin_note || '',
            created_at: w.created_at,
            updated_at: w.updated_at,
          })),
        })
      }

      if (pathname === '/api/user/withdrawals' && method === 'POST') {
        const body = await req.json().catch(() => ({}))
        const methodId = String(body.method_id || '').trim()
        const amount = roundMoney(Number(body.amount || 0))
        const destination = String(body.payout_destination || '').trim()
        const note = String(body.note || '').trim().slice(0, 400)

        const wm = db.prepare('SELECT * FROM withdraw_methods WHERE id = ? AND enabled = 1').get(methodId) as any
        if (!wm) return json(req, { error: 'Please select an active withdrawal method.' }, 400)
        if (!destination) return json(req, { error: `Please enter your ${wm.field_label || 'payout destination'}.` }, 400)
        if (!Number.isFinite(amount) || amount <= 0) return json(req, { error: 'Enter a valid withdrawal amount.' }, 400)

        const settings = getReferralSettings()
        const minReq = Math.max(Number(settings.min_withdraw || 0), Number(wm.min_amount || 0))
        if (amount < minReq) {
          return json(req, { error: `Minimum withdrawal for ${wm.name} is $${minReq.toFixed(2)}.` }, 400)
        }

        const balance = getUserReferralBalance(uid)
        if (amount > balance.available_balance) {
          return json(req, { error: `Insufficient available balance ($${balance.available_balance.toFixed(2)}).` }, 400)
        }

        const id = `wdr_${crypto.randomBytes(6).toString('hex')}`
        const ts = nowIso()
        db.prepare(`
          INSERT INTO withdraw_requests (id, user_id, method_id, method_name, method_icon, amount, payout_destination, note, status, admin_note, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', '', ?, ?)
        `).run(id, uid, wm.id, wm.name, wm.icon_key, amount, destination, note, ts, ts)

        return json(req, {
          ok: true,
          withdrawal: {
            id,
            method_id: wm.id,
            method_name: wm.name,
            method_icon: wm.icon_key,
            amount,
            payout_destination: destination,
            note,
            status: 'pending',
            admin_note: '',
            created_at: ts,
            updated_at: ts,
          },
          balance: getUserReferralBalance(uid),
        }, 201)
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
        const openMessages = (db.prepare("SELECT COUNT(*) as c FROM contact_messages WHERE status = 'open' AND sender_role = 'user'").get() as any).c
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

        // Build last 7 days timeline (UTC YYYY-MM-DD) for rich admin analytics charts
        const last7Days: string[] = []
        for (let i = 6; i >= 0; i--) {
          const d = new Date()
          d.setUTCDate(d.getUTCDate() - i)
          last7Days.push(d.toISOString().slice(0, 10))
        }
        const startDate = last7Days[0]

        const dailyUsageRows = db.prepare(`
          SELECT substr(created_at, 1, 10) as date,
                 COUNT(*) as requests,
                 COALESCE(SUM(chars_count), 0) as chars
          FROM usage_logs
          WHERE substr(created_at, 1, 10) >= ?
          GROUP BY substr(created_at, 1, 10)
        `).all(startDate) as Array<{ date: string; requests: number; chars: number }>
        const dailyUsageMap = new Map(dailyUsageRows.map((r) => [r.date, r]))
        const dailyUsage = last7Days.map((date) => ({
          date,
          requests: Number(dailyUsageMap.get(date)?.requests || 0),
          chars: Number(dailyUsageMap.get(date)?.chars || 0),
        }))

        const dailySignupRows = db.prepare(`
          SELECT substr(created_at, 1, 10) as date,
                 COUNT(*) as count
          FROM users
          WHERE substr(created_at, 1, 10) >= ?
          GROUP BY substr(created_at, 1, 10)
        `).all(startDate) as Array<{ date: string; count: number }>
        const dailySignupMap = new Map(dailySignupRows.map((r) => [r.date, Number(r.count || 0)]))
        const dailySignups = last7Days.map((date) => ({
          date,
          count: dailySignupMap.get(date) || 0,
        }))

        const usageByKindRows = db.prepare(`
          SELECT LOWER(kind) as kind,
                 COUNT(*) as requests,
                 COALESCE(SUM(chars_count), 0) as chars
          FROM usage_logs
          GROUP BY LOWER(kind)
        `).all() as Array<{ kind: string; requests: number; chars: number }>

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
          daily_usage: dailyUsage,
          daily_signups: dailySignups,
          usage_by_kind: usageByKindRows,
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
          UPDATE users SET status = ?, plan_id = ?, chars_limit = ?, clones_limit = ?, updated_at = ? WHERE id = ?
        `).run(status, planId, charsLimit, clonesLimit, nowIso(), targetId)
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
        const rows = db.prepare('SELECT * FROM contact_messages ORDER BY created_at DESC LIMIT 300').all()
        return json(req, { messages: rows })
      }

      if (pathname === '/api/admin/conversations' && method === 'GET') {
        const conversations = fetchAdminConversations()
        return json(req, { conversations })
      }

      const convStatusMatch = pathname.match(/^\/api\/admin\/conversations\/([^/]+)\/status$/)
      if (convStatusMatch && method === 'PATCH') {
        const threadId = decodeURIComponent(convStatusMatch[1])
        const body = await req.json().catch(() => ({}))
        const status = body.status === 'open' ? 'open' : 'resolved'
        db.prepare(`
          UPDATE contact_messages
          SET status = ?
          WHERE user_id = ? OR (user_id IS NULL AND email = ?)
        `).run(status, threadId, threadId)
        const openMessages = (db.prepare("SELECT COUNT(*) as c FROM contact_messages WHERE status = 'open' AND sender_role = 'user'").get() as any).c
        return json(req, { ok: true, status, open_messages: openMessages })
      }

      const convReplyMatch = pathname.match(/^\/api\/admin\/conversations\/([^/]+)\/reply$/)
      if (convReplyMatch && method === 'POST') {
        const threadId = decodeURIComponent(convReplyMatch[1])
        const { user, messages: threadMsgs } = getConversationRows(threadId)
        if (!user && threadMsgs.length === 0) {
          return json(req, { error: 'User conversation not found.' }, 404)
        }
        const body = await req.json().catch(() => ({}))
        const replyText = String(body.message || '').trim()
        const imgCheck = sanitizeChatImageUrl(body.image_url)
        if (!imgCheck.ok) {
          return json(req, { error: imgCheck.error }, 400)
        }
        const imageUrl = imgCheck.url
        if (!replyText && !imageUrl) {
          return json(req, { error: 'Reply text or an image is required.' }, 400)
        }
        const id = `msg_${crypto.randomBytes(6).toString('hex')}`
        const createdAt = nowIso()
        const targetUserId = user?.id ?? threadMsgs[0]?.user_id ?? null
        const subject = threadMsgs[0]?.subject || 'Live Support Chat'
        db.prepare(`
          INSERT INTO contact_messages (id, user_id, name, email, subject, message, image_url, sender_role, status, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'admin', 'resolved', ?)
        `).run(id, targetUserId, auth.user.name || 'Support Admin', auth.user.email, subject, replyText, imageUrl, createdAt)
        const created = db.prepare('SELECT * FROM contact_messages WHERE id = ?').get(id)
        return json(req, { ok: true, message: created }, 201)
      }

      const convMatch = pathname.match(/^\/api\/admin\/conversations\/([^/]+)$/)
      if (convMatch && method === 'GET') {
        const threadId = decodeURIComponent(convMatch[1])
        const { user, messages: threadMsgs } = getConversationRows(threadId)
        if (!user && threadMsgs.length === 0) {
          return json(req, { error: 'Conversation not found.' }, 404)
        }
        return json(req, {
          user: user ? sanitizeUser(user) : null,
          messages: threadMsgs,
        })
      }

      if (convMatch && method === 'DELETE') {
        const threadId = decodeURIComponent(convMatch[1])
        const rows = db.prepare(`
          SELECT id, image_url FROM contact_messages
          WHERE user_id = ? OR (user_id IS NULL AND email = ?)
        `).all(threadId, threadId) as Array<{ id: string; image_url: string | null }>
        if (rows.length === 0) {
          return json(req, { error: 'Conversation not found.' }, 404)
        }
        db.prepare(`
          DELETE FROM contact_messages
          WHERE user_id = ? OR (user_id IS NULL AND email = ?)
        `).run(threadId, threadId)
        for (const r of rows) {
          deleteUnusedUploadFile(r.image_url)
        }
        const openMessages = (db.prepare("SELECT COUNT(*) as c FROM contact_messages WHERE status = 'open' AND sender_role = 'user'").get() as any).c
        return json(req, { ok: true, deleted_count: rows.length, open_messages: openMessages })
      }

      const msgMatch = pathname.match(/^\/api\/admin\/messages\/([^/]+)$/)
      if (msgMatch && method === 'PATCH') {
        const body = await req.json().catch(() => ({}))
        const status = ['open', 'resolved'].includes(body.status) ? body.status : 'resolved'
        db.prepare('UPDATE contact_messages SET status = ? WHERE id = ?').run(status, msgMatch[1])
        return json(req, { ok: true })
      }

      if (msgMatch && method === 'DELETE') {
        const existing = db.prepare('SELECT id, image_url FROM contact_messages WHERE id = ?').get(msgMatch[1]) as { id: string; image_url: string | null } | null
        if (!existing) {
          return json(req, { error: 'Message not found.' }, 404)
        }
        db.prepare('DELETE FROM contact_messages WHERE id = ?').run(existing.id)
        deleteUnusedUploadFile(existing.image_url)
        const openMessages = (db.prepare("SELECT COUNT(*) as c FROM contact_messages WHERE status = 'open' AND sender_role = 'user'").get() as any).c
        return json(req, { ok: true, open_messages: openMessages })
      }

      const replyMatch = pathname.match(/^\/api\/admin\/messages\/([^/]+)\/reply$/)
      if (replyMatch && method === 'POST') {
        const parent = db.prepare('SELECT * FROM contact_messages WHERE id = ?').get(replyMatch[1]) as any
        if (!parent) {
          return json(req, { error: 'Original message not found.' }, 404)
        }
        const body = await req.json().catch(() => ({}))
        const replyText = String(body.message || '').trim()
        const imgCheck = sanitizeChatImageUrl(body.image_url)
        if (!imgCheck.ok) {
          return json(req, { error: imgCheck.error }, 400)
        }
        const imageUrl = imgCheck.url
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

      // ── Admin Site Settings Routes ─────────────────────────────────
      if (pathname === '/api/admin/settings' && method === 'GET') {
        return json(req, { settings: getSiteSettings() })
      }

      if (pathname === '/api/admin/settings' && method === 'PUT') {
        const body = await req.json().catch(() => ({}))
        const sanitized = sanitizeSiteSettings(body)
        const ts = nowIso()
        db.prepare(`
          INSERT INTO site_settings (key, value_json, updated_at)
          VALUES ('default', ?, ?)
          ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
        `).run(JSON.stringify(sanitized), ts)
        return json(req, { ok: true, settings: { ...sanitized, updated_at: ts } })
      }

      // ── Admin Ads Manager Routes (Header / Banner / Bottom) ────────
      if (pathname === '/api/admin/ads/upload-image' && method === 'POST') {
        const contentType = req.headers.get('content-type') || ''
        let buf: Buffer | null = null
        if (contentType.includes('multipart/form-data')) {
          const fd = await req.formData()
          const file = fd.get('file')
          if (!(file instanceof File)) {
            return json(req, { error: 'No image file provided.' }, 400)
          }
          const mime = (file.type || '').toLowerCase()
          if (!ALLOWED_IMAGE_MIME_TO_EXT[mime]) {
            return json(req, { error: 'Only image files (PNG, JPG, WebP, GIF) are allowed.' }, 400)
          }
          if (file.size > MAX_CHAT_IMAGE_BYTES) {
            return json(req, { error: 'Image must be 5 MB or smaller.' }, 400)
          }
          buf = Buffer.from(await file.arrayBuffer())
        } else {
          return json(req, { error: 'Expected multipart/form-data image upload.' }, 400)
        }
        const detectedExt = detectImageExt(buf)
        if (!detectedExt) {
          return json(req, { error: 'Invalid file content. Only real images (PNG, JPG, WebP, GIF) are allowed.' }, 400)
        }
        const filename = `ad_${crypto.randomBytes(8).toString('hex')}${detectedExt}`
        fs.writeFileSync(path.join(UPLOADS_DIR, filename), buf)
        return json(req, { ok: true, url: `/api/uploads/${filename}` }, 201)
      }

      if (pathname === '/api/admin/ads' && method === 'GET') {
        const rows = db.prepare('SELECT * FROM ads ORDER BY placement ASC, sort_order ASC, created_at DESC').all() as any[]
        return json(req, { ads: rows.map(mapAdRow) })
      }

      if (pathname === '/api/admin/ads' && method === 'POST') {
        const body = await req.json().catch(() => ({}))
        const placement = VALID_AD_PLACEMENTS.has(String(body.placement || '').toLowerCase())
          ? String(body.placement).toLowerCase()
          : 'banner'
        const title = String(body.title || '').trim().slice(0, 120)
        if (!title) return json(req, { error: 'Ad title is required.' }, 400)
        const subtitle = String(body.subtitle || '').trim().slice(0, 260)
        const badge = String(body.badge || '').trim().slice(0, 32)
        const iconKey = VALID_AD_ICONS.has(String(body.icon_key || '').toLowerCase())
          ? String(body.icon_key).toLowerCase()
          : 'sparkles'
        const imageUrl = sanitizeAdImageUrl(body.image_url)
        const ctaText = String(body.cta_text || '').trim().slice(0, 48)
        const ctaUrl = sanitizeSafeUrl(body.cta_url)
        const active = body.active === false ? 0 : 1
        const sortOrder = Number.isFinite(Number(body.sort_order)) ? Math.round(Number(body.sort_order)) : 0
        const id = `ad_${crypto.randomBytes(6).toString('hex')}`
        const ts = nowIso()

        db.prepare(`
          INSERT INTO ads (id, placement, title, subtitle, badge, icon_key, image_url, cta_text, cta_url, active, sort_order, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(id, placement, title, subtitle, badge, iconKey, imageUrl, ctaText, ctaUrl, active, sortOrder, ts, ts)
        const created = db.prepare('SELECT * FROM ads WHERE id = ?').get(id)
        return json(req, { ok: true, ad: mapAdRow(created) }, 201)
      }

      const adMatch = pathname.match(/^\/api\/admin\/ads\/([^/]+)$/)
      if (adMatch && (method === 'PUT' || method === 'PATCH')) {
        const adId = decodeURIComponent(adMatch[1])
        const existing = db.prepare('SELECT * FROM ads WHERE id = ?').get(adId) as any
        if (!existing) return json(req, { error: 'Ad not found.' }, 404)
        const body = await req.json().catch(() => ({}))

        const placement = body.placement !== undefined && VALID_AD_PLACEMENTS.has(String(body.placement).toLowerCase())
          ? String(body.placement).toLowerCase()
          : existing.placement
        const title = body.title !== undefined ? String(body.title).trim().slice(0, 120) : existing.title
        if (!title) return json(req, { error: 'Ad title is required.' }, 400)
        const subtitle = body.subtitle !== undefined ? String(body.subtitle).trim().slice(0, 260) : existing.subtitle
        const badge = body.badge !== undefined ? String(body.badge).trim().slice(0, 32) : existing.badge
        const iconKey = body.icon_key !== undefined && VALID_AD_ICONS.has(String(body.icon_key).toLowerCase())
          ? String(body.icon_key).toLowerCase()
          : existing.icon_key
        const imageUrl = body.image_url !== undefined ? sanitizeAdImageUrl(body.image_url) : existing.image_url
        const ctaText = body.cta_text !== undefined ? String(body.cta_text).trim().slice(0, 48) : existing.cta_text
        const ctaUrl = body.cta_url !== undefined ? sanitizeSafeUrl(body.cta_url) : existing.cta_url
        const active = body.active !== undefined ? (body.active ? 1 : 0) : existing.active
        const sortOrder = body.sort_order !== undefined && Number.isFinite(Number(body.sort_order))
          ? Math.round(Number(body.sort_order))
          : existing.sort_order
        const ts = nowIso()

        const oldImageUrl = existing.image_url
        db.prepare(`
          UPDATE ads
          SET placement = ?, title = ?, subtitle = ?, badge = ?, icon_key = ?, image_url = ?, cta_text = ?, cta_url = ?, active = ?, sort_order = ?, updated_at = ?
          WHERE id = ?
        `).run(placement, title, subtitle, badge, iconKey, imageUrl, ctaText, ctaUrl, active, sortOrder, ts, adId)
        if (oldImageUrl && oldImageUrl !== imageUrl) {
          deleteUnusedUploadFile(oldImageUrl)
        }
        const updated = db.prepare('SELECT * FROM ads WHERE id = ?').get(adId)
        return json(req, { ok: true, ad: mapAdRow(updated) })
      }

      if (adMatch && method === 'DELETE') {
        const adId = decodeURIComponent(adMatch[1])
        const existing = db.prepare('SELECT id, image_url FROM ads WHERE id = ?').get(adId) as { id: string; image_url: string | null } | null
        if (!existing) return json(req, { error: 'Ad not found.' }, 404)
        db.prepare('DELETE FROM ads WHERE id = ?').run(adId)
        deleteUnusedUploadFile(existing.image_url)
        return json(req, { ok: true })
      }

      // ── Admin Referrals, Payment Methods & Withdrawals ──────────
      if (pathname === '/api/admin/referrals' && method === 'GET') {
        const settings = getReferralSettings()
        const withdrawMethods = (db.prepare('SELECT * FROM withdraw_methods ORDER BY sort_order ASC, created_at ASC').all() as any[]).map(mapWithdrawMethod)
        const withdrawals = db.prepare(`
          SELECT w.*, u.name as user_name, u.email as user_email
          FROM withdraw_requests w
          LEFT JOIN users u ON u.id = w.user_id
          ORDER BY CASE w.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, w.created_at DESC
          LIMIT 200
        `).all() as any[]
        const referrals = db.prepare(`
          SELECT u.id, u.name, u.email, u.plan_id, p.name as plan_name, p.price_monthly as plan_price, u.created_at,
                 r.id as referrer_id, r.name as referrer_name, r.email as referrer_email, r.referral_code as referrer_code,
                 COALESCE((SELECT SUM(rc.commission_amount) FROM referral_commissions rc WHERE rc.referred_user_id = u.id AND rc.referrer_id = u.referred_by), 0) as earned_total
          FROM users u
          LEFT JOIN users r ON r.id = u.referred_by
          LEFT JOIN plans p ON p.id = u.plan_id
          WHERE u.referred_by IS NOT NULL
          ORDER BY u.created_at DESC
          LIMIT 200
        `).all() as any[]
        const commissions = db.prepare(`
          SELECT rc.*, r.name as referrer_name, r.email as referrer_email, u.name as referred_user_name, u.email as referred_user_email, p.name as plan_name
          FROM referral_commissions rc
          LEFT JOIN users r ON r.id = rc.referrer_id
          LEFT JOIN users u ON u.id = rc.referred_user_id
          LEFT JOIN plans p ON p.id = rc.plan_id
          ORDER BY rc.created_at DESC
          LIMIT 200
        `).all() as any[]

        const totalCommRow = db.prepare('SELECT COALESCE(SUM(commission_amount), 0) as total FROM referral_commissions').get() as { total: number } | null
        const pendingWdrRow = db.prepare("SELECT COUNT(*) as cnt, COALESCE(SUM(amount), 0) as total FROM withdraw_requests WHERE status IN ('pending','approved')").get() as { cnt: number; total: number } | null
        const paidWdrRow = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM withdraw_requests WHERE status = 'paid'").get() as { total: number } | null

        return json(req, {
          settings,
          stats: {
            total_referrals: referrals.length,
            total_commissions: roundMoney(totalCommRow?.total || 0),
            pending_withdraw_count: Number(pendingWdrRow?.cnt || 0),
            pending_withdraw_amount: roundMoney(pendingWdrRow?.total || 0),
            total_paid_out: roundMoney(paidWdrRow?.total || 0),
          },
          withdraw_methods: withdrawMethods,
          withdrawals: withdrawals.map((w) => ({
            id: w.id,
            user_id: w.user_id,
            user_name: w.user_name || 'User',
            user_email: w.user_email || '',
            method_id: w.method_id,
            method_name: w.method_name,
            method_icon: w.method_icon,
            amount: roundMoney(w.amount),
            payout_destination: w.payout_destination,
            note: w.note || '',
            status: w.status,
            admin_note: w.admin_note || '',
            created_at: w.created_at,
            updated_at: w.updated_at,
          })),
          referrals: referrals.map((r) => ({
            id: r.id,
            name: r.name,
            email: r.email,
            plan_id: r.plan_id,
            plan_name: r.plan_name || r.plan_id,
            plan_price: Number(r.plan_price || 0),
            referrer_id: r.referrer_id,
            referrer_name: r.referrer_name || 'Unknown',
            referrer_email: r.referrer_email || '',
            referrer_code: r.referrer_code || '',
            earned_total: roundMoney(r.earned_total || 0),
            created_at: r.created_at,
          })),
          commissions: commissions.map((c) => ({
            id: c.id,
            referrer_id: c.referrer_id,
            referrer_name: c.referrer_name || 'Unknown',
            referrer_email: c.referrer_email || '',
            referred_user_id: c.referred_user_id,
            referred_user_name: c.referred_user_name || 'Friend',
            referred_user_email: c.referred_user_email || '',
            plan_id: c.plan_id,
            plan_name: c.plan_name || c.plan_id,
            plan_amount: roundMoney(c.plan_amount),
            commission_percent: Number(c.commission_percent),
            commission_amount: roundMoney(c.commission_amount),
            status: c.status,
            created_at: c.created_at,
          })),
        })
      }

      if (pathname === '/api/admin/referrals/settings' && method === 'PUT') {
        const body = await req.json().catch(() => ({}))
        const enabled = body.enabled === false ? 0 : 1
        const commissionPercent = Math.max(0, Math.min(90, roundMoney(Number(body.commission_percent ?? 20))))
        const minWithdraw = Math.max(1, roundMoney(Number(body.min_withdraw ?? 10)))
        const ts = nowIso()
        db.prepare(`
          INSERT INTO referral_settings (key, enabled, commission_percent, min_withdraw, updated_at)
          VALUES ('default', ?, ?, ?, ?)
          ON CONFLICT(key) DO UPDATE SET
            enabled = excluded.enabled,
            commission_percent = excluded.commission_percent,
            min_withdraw = excluded.min_withdraw,
            updated_at = excluded.updated_at
        `).run(enabled, commissionPercent, minWithdraw, ts)
        return json(req, { ok: true, settings: getReferralSettings() })
      }

      if (pathname === '/api/admin/withdraw-methods' && method === 'POST') {
        const body = await req.json().catch(() => ({}))
        const name = String(body.name || '').trim()
        if (!name) return json(req, { error: 'Payment method name is required.' }, 400)
        const iconKey = String(body.icon_key || 'dollar').trim().toLowerCase()
        const subtitle = String(body.subtitle || '').trim()
        const fieldLabel = String(body.field_label || 'Wallet / Account / Link').trim()
        const fieldPlaceholder = String(body.field_placeholder || '').trim()
        const minAmount = Math.max(1, roundMoney(Number(body.min_amount ?? 10)))
        const enabled = body.enabled === false ? 0 : 1
        const sortOrder = Number.isFinite(Number(body.sort_order)) ? Math.round(Number(body.sort_order)) : 10
        const id = `wm_${crypto.randomBytes(5).toString('hex')}`
        const ts = nowIso()
        db.prepare(`
          INSERT INTO withdraw_methods (id, name, icon_key, subtitle, field_label, field_placeholder, min_amount, enabled, sort_order, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(id, name, iconKey, subtitle, fieldLabel, fieldPlaceholder, minAmount, enabled, sortOrder, ts, ts)
        const created = db.prepare('SELECT * FROM withdraw_methods WHERE id = ?').get(id)
        return json(req, { ok: true, method: mapWithdrawMethod(created) }, 201)
      }

      const wmMatch = pathname.match(/^\/api\/admin\/withdraw-methods\/([^/]+)$/)
      if (wmMatch && method === 'PUT') {
        const wmId = decodeURIComponent(wmMatch[1])
        const existing = db.prepare('SELECT * FROM withdraw_methods WHERE id = ?').get(wmId) as any
        if (!existing) return json(req, { error: 'Withdrawal method not found.' }, 404)
        const body = await req.json().catch(() => ({}))
        const name = String(body.name ?? existing.name).trim()
        if (!name) return json(req, { error: 'Payment method name is required.' }, 400)
        const iconKey = String(body.icon_key ?? existing.icon_key).trim().toLowerCase()
        const subtitle = String(body.subtitle ?? existing.subtitle).trim()
        const fieldLabel = String(body.field_label ?? existing.field_label).trim()
        const fieldPlaceholder = String(body.field_placeholder ?? existing.field_placeholder).trim()
        const minAmount = Math.max(1, roundMoney(Number(body.min_amount ?? existing.min_amount)))
        const enabled = body.enabled === undefined ? existing.enabled : body.enabled ? 1 : 0
        const sortOrder = body.sort_order === undefined ? existing.sort_order : Math.round(Number(body.sort_order) || 0)
        const ts = nowIso()
        db.prepare(`
          UPDATE withdraw_methods
          SET name = ?, icon_key = ?, subtitle = ?, field_label = ?, field_placeholder = ?, min_amount = ?, enabled = ?, sort_order = ?, updated_at = ?
          WHERE id = ?
        `).run(name, iconKey, subtitle, fieldLabel, fieldPlaceholder, minAmount, enabled, sortOrder, ts, wmId)
        const updated = db.prepare('SELECT * FROM withdraw_methods WHERE id = ?').get(wmId)
        return json(req, { ok: true, method: mapWithdrawMethod(updated) })
      }

      if (wmMatch && method === 'DELETE') {
        const wmId = decodeURIComponent(wmMatch[1])
        const existing = db.prepare('SELECT id FROM withdraw_methods WHERE id = ?').get(wmId)
        if (!existing) return json(req, { error: 'Withdrawal method not found.' }, 404)
        db.prepare('DELETE FROM withdraw_methods WHERE id = ?').run(wmId)
        return json(req, { ok: true })
      }

      const wdrMatch = pathname.match(/^\/api\/admin\/withdrawals\/([^/]+)$/)
      if (wdrMatch && method === 'PUT') {
        const wdrId = decodeURIComponent(wdrMatch[1])
        const existing = db.prepare('SELECT * FROM withdraw_requests WHERE id = ?').get(wdrId) as any
        if (!existing) return json(req, { error: 'Withdrawal request not found.' }, 404)
        const body = await req.json().catch(() => ({}))
        const nextStatus = String(body.status || '').trim().toLowerCase()
        if (!['pending', 'approved', 'paid', 'rejected'].includes(nextStatus)) {
          return json(req, { error: 'Invalid status.' }, 400)
        }
        if ((existing.status === 'rejected' || existing.status === 'paid') && nextStatus !== existing.status) {
          return json(req, { error: `Cannot change status of a ${existing.status} withdrawal request.` }, 400)
        }
        const adminNote = String(body.admin_note ?? existing.admin_note ?? '').trim().slice(0, 400)
        const ts = nowIso()
        db.prepare('UPDATE withdraw_requests SET status = ?, admin_note = ?, updated_at = ? WHERE id = ?').run(nextStatus, adminNote, ts, wdrId)
        const updated = db.prepare('SELECT * FROM withdraw_requests WHERE id = ?').get(wdrId) as any
        return json(req, {
          ok: true,
          withdrawal: {
            id: updated.id,
            user_id: updated.user_id,
            method_id: updated.method_id,
            method_name: updated.method_name,
            method_icon: updated.method_icon,
            amount: roundMoney(updated.amount),
            payout_destination: updated.payout_destination,
            note: updated.note || '',
            status: updated.status,
            admin_note: updated.admin_note || '',
            created_at: updated.created_at,
            updated_at: updated.updated_at,
          },
        })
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

console.log(`Cheap Voices SQLite backend listening on http://localhost:${PORT} (db: ${dbPath})`)
