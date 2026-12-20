# Reseller Web 2

Standalone AI reseller website with its own SQLite database, admin panel, user
dashboard, documentation and red/black landing pages. The main router is
optional: this site runs fully on its own, and can additionally sync users,
plans and API keys to a project on the main gateway.

## Stack

- **Runtime:** Bun + TypeScript (backend), vanilla ES-module SPA (frontend, no build step)
- **Database:** SQLite only (`bun:sqlite`)
- **Default port:** `20132`

## Run

```bash
cd reseller-web2
bun install
bun run start     # production
bun run dev       # watch mode
bun run check     # compile check
```

Open <http://localhost:20132>.

Default admin (change it after first login):

- Email: `admin@reseller.local`
- Password: `1234`

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `RESELLER_PORT` / `PORT` | `20132` | HTTP port |
| `RESELLER_HOST` | `0.0.0.0` | Bind address |
| `RESELLER_DATA_DIR` | `reseller-web2/data` | Directory for the database + vault secret |
| `RESELLER_DB_PATH` | `<data dir>/reseller-web2.db` | Explicit SQLite file path |
| `RESELLER_ADMIN_EMAIL` | `admin@reseller.local` | Seeded admin email (first run only) |
| `RESELLER_ADMIN_PASSWORD` | `1234` | Seeded admin password (first run only) |

## Architecture

```
reseller-web2/
  server/
    db.ts       SQLite schema, seeds (plans, models, admin, settings)
    auth.ts     passwords, sessions, API keys, AES-256-GCM provider-key encryption
    gateway.ts  optional client for the main router /api/external/* + /v1/models
    index.ts    HTTP routes, proxy checks, static serving, CSP/CORS
  web/
    index.html
    css/app.css
    js/api.js
    js/ui.js
    js/app.js            history router + shells
    js/views/public.js   landing, pricing, models, docs, contact
    js/views/auth.js     login, register
    js/views/dashboard.js
    js/views/admin.js
```

## Data model

- `users` — reseller customers; plan, quota, role and status
- `api_keys` — `rw2_` keys, per-key RPM and usage
- `providers` / `provider_models` — user's custom AI providers (private by default)
- `requests` / `usage_daily` — request log and rolled-up analytics
- `plans` / `models` / `plan_deal_requests` / `settings` / `sessions`

Each reseller website keeps its own database and its own user/API-key namespace.
Provider credentials are encrypted at rest with a local vault secret.

## Gateway integration (optional)

Set these in the admin panel under **Settings**:

- `gatewayBaseUrl` — main router URL, e.g. `https://api.tokendeal.cloud`
- `gatewayWebsiteId` — website/project id on the main router
- `gatewaySecret` — external API secret of that project
- `gatewayProjectKey` — project API key, used to list models from `/v1/models`

When configured, registrations sync users to the main project, and API keys can
be created/assigned there. When not configured, everything still works locally
and the dashboard says the gateway is not configured.

Keep the plan names (Free / Starter / Pro / …) and their limits aligned on both
sides: when a reseller plan is approved, the router assigns its own plan with
the same name. If the router project has no matching plan, the local plan still
changes and the API returns a `gatewayWarning`.

## Usage webhook

Push usage from an external system:

```bash
curl -X POST http://localhost:20132/api/webhooks/usage \
  -H 'Content-Type: application/json' \
  -H 'X-Webhook-Secret: <webhookSecret from settings>' \
  -d '{"apiKey":"rw2_...","model":"gpt-4o-mini","promptTokens":120,"completionTokens":80}'
```

`userId` bhi accept hota he; `apiKey` bhejne se key-level usage bhi update hoti he.

## Payments

Payments are by **contact deal** only. Plan upgrades create a deal request that
an admin can review and approve from the admin panel.
