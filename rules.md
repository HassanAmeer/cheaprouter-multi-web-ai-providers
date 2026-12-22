# rules.md

Read this file before touching the project. It is the short, non-negotiable
contract for anyone (human or AI) working on this codebase. `flow.md` explains
the full product flow; this file explains the rules that keep that flow intact.

---

## 1. What this product is

`finalrouter` (sidebar brand: `cheaprouter-go`) is an **AI model reselling
platform**. One installation can serve **multiple websites / projects**, and
each project can have **hundreds of users** (100–400 per project is normal).

- An operator connects upstream AI providers once.
- The operator creates a project per website.
- Each project gets its own models, combos, plans, users and API keys.
- End users call a single OpenAI/Anthropic/Gemini-compatible gateway.
- The website backend talks to `/api/external/*` to manage its own users,
  plans and keys inside its project.
- The platform resells text, code, embedding, vision, image, video, audio,
  TTS, STT, web search and web fetch capability.

If a change makes cross-project data leak, breaks a project's isolation, or
silently stops enforcing a limit, it is wrong even if the UI looks nicer.

---

## 2. Stack and hard facts (do not invent alternatives)

| Item | Reality |
| --- | --- |
| Backend | **Bun + TypeScript**, entry `server/index.ts` |
| Frontend | **Svelte 5**, `web/src`, built to `web/dist` |
| Database | **SQLite only** (`data/finalrouter.db`, WAL mode) |
| Default port | **20131** |
| Port override | **`SQLITE_PORT`** environment variable |
| Version | **1.0** (`VERSION` file, `const VERSION`) |
| Package manager | **Bun** (`bun install`, `bun run …`, `web/bun.lock`) |

Rules:

- ❌ Never claim the server is written in Go. The repo name and UI text may say
  "go", but the running server is Bun/TypeScript.
- ❌ Never add Postgres, MySQL, Mongo, Redis or a second database. **One SQLite
  database** is a product decision, not an implementation detail.
- ❌ Never change the default port `20131`.
- ❌ Never bump the version past `1.0` unless the operator explicitly asks.
- ✅ Use the existing helpers and patterns in `server/index.ts`,
  `server/security.ts`, `server/translate.ts`, `server/tokensaver.ts` and
  `server/providerBaseUrls.ts` instead of creating parallel systems.

---

## 3. Backend file map

| File | Responsibility |
| --- | --- |
| `server/index.ts` | HTTP server, routing, SQLite schema, proxy, providers, plans, users, external API, dashboard API |
| `server/security.ts` | Secret encryption (`enc:v1:`), hashing, masking, API-key helpers |
| `server/translate.ts` | Protocol translation between OpenAI / Anthropic / Responses shapes |
| `server/tokensaver.ts` | Token-saving / compression helpers |
| `server/providerBaseUrls.ts` | Default upstream base URLs per provider |

Routing is a **path-check chain** inside `server/index.ts`
(`if (pathname === '/api/keys') { … }`), not an Express/Fastify router. When
adding a route:

1. Put it next to related routes, not at the bottom.
2. Handle the exact path and the `/prefix/` sub-paths explicitly.
3. Return real JSON with correct status codes.
4. Never let an `/api/*` or `/v1/*` request fall through to the SPA HTML.

---

## 4. Data model rules

Core tables:

- `users`
- `api_keys`
- `settings`
- `resources`
- `usage_logs`
- `cache_entries`
- `trace_logs`
- `rate_limit_events`

Generic collections are stored in `resources` (collection + id + JSON data):

`connections`, `provider-nodes`, `combos`, `plans`, `proxy-pools`,
`custom-models`, `limits`, `websites`, `curation-models`,
`guardrail-policies`, `jailbreak-*`, `user-grants:<id>`,
`user-custom-providers:<id>`.

### Project ↔ user rules

- **Projects/websites are rows in `users`.**
- Heuristic used by the code: a row whose email has **no `@`** is a
  project/website; a row whose email **has `@`** is an end user.
- End users belong to a project through their **`apiLink`** field.
- Website scope resolves a project by **id or apiLink** and then gathers the
  related user ids.
- Any query that serves project-scoped data **must** filter by that scope.
  Never return another project's users, keys, plans, grants or usage.

Rules:

- ✅ Assume 100+ users per project when designing queries and pagination.
- ✅ Add indexes for new hot lookups.
- ✅ Keep soft-delete/disabled semantics consistent with existing rows.
- ❌ Never put provider credentials or API keys in plaintext in new columns.
- ❌ Never drop or rewrite a table without a migration path for existing data.

---

## 5. Authentication and tenancy rules

### Dashboard

- Session cookie: **`fr_session`**.
- Session lifetime: **30 minutes**, sliding renewal.
- Max concurrent sessions: **20** (older ones are evicted).
- Default password: **`1234`** when nothing is stored.
- `requireLogin` defaults to **`true`**.
- Login throttling: **10 failures per 15 minutes** per source.
- SSO: **OIDC is implemented**; **SAML is not supported** in this build.

### Gateway API

- Clients send `Authorization: Bearer <api_key>`.
- API keys are hashed for lookup; the database stores the secret encrypted
  (`enc:v1:`), never plaintext.
- Invalid, expired, disabled or wrong-project keys must be rejected.
- A key's plan, allowed models and limits are enforced before the upstream
  call.

### External website API (`/api/external/*`)

- Requires a **`websiteId`** (`X-Website-Id`, query, or body).
- Requires the **per-website secret** (`X-Api-Secret`,
  `X-External-Secret`, or Bearer secret).
- **Fails closed**: if no secret is configured for the website, every call is
  rejected.
- The global `EXTERNAL_API_SECRET` is only a fallback, never a way to reach
  every website at once.
- Responses must be scoped to the resolved website. Never look up a user by
  email globally and return another project's keys.

### Debug headers

- `X-Gateway-Debug` and `X-User-Id` must **never** bypass authentication or let
  a caller impersonate a user/plan.
- No header alone may grant access. Access always comes from a verified
  session or key.

### CORS

- Auth and dashboard responses must not be wide-open.
- Production CORS should be restricted to the operator's own websites.
- Never reflect arbitrary origins with credentials.

---

## 6. Secrets rules

- All secrets at rest go through `server/security.ts`
  (AES-256-GCM, `enc:v1:` prefix).
- Covered: gateway API keys, provider credentials, settings secrets.
- Never log a raw secret. Mask `Authorization`, `x-api-key`, cookies,
  `x-external-secret` and similar headers.
- Never return a secret from a list endpoint unless the UI genuinely needs it,
  and never to an unauthenticated caller.
- Vault rotation must be atomic: if any key cannot be decrypted, **abort**
  and keep the old vault. Never write a new secret over unrecoverable data.
- Exports/imports of the database are admin-only; they contain credentials and
  live sessions.

---

## 7. Providers, models and proxy rules

### Providers

- The catalog has **476 providers**:
  - `apikey` 394
  - OAuth 16
  - cookie 38
  - none 28
- **81 providers still carry "executor not ported"** notices. Do not pretend
  they work. Generic API-key providers work when `baseUrl` + key are supplied.
- Only ~128 providers have a resolvable default `baseUrl`; the rest need manual
  configuration.
- Auth modes: API key, OAuth, cookie/web, and no-auth. Custom headers are
  supported per provider node.
- A provider can have **multiple connections/accounts**.

### Model kinds

`llm`, `embedding`, `image`, `imageToText`, `tts`, `stt`, `webSearch`,
`webFetch`, `video`, `music`.

### Proxy / IP

- Provider-specific proxy routing is supported.
- Proxy pools support HTTP, HTTPS and SOCKS5.
- Cloudflare WARP modes, rotation and fallback conditions are supported.
- When an upstream returns an error or rate limit, the operator can pin a
  provider to a proxy or WARP connection.

Rules:

- ✅ Always apply the same guardrails/allow-lists on passthrough lanes
  (`files`, `videos`, `voices`, `sound-generation`, …) as on chat.
- ✅ Rotation must rotate **baseUrl and key together**; never send one
  account's key to another account's server.
- ✅ Provider test endpoints must use the provider's real protocol (chat,
  image, audio, …), not always `chat/completions`.
- ❌ Never treat a provider as healthy because a config row exists.

---

## 8. Limits, quota and concurrency rules

- **RPM** is enforced with a SQLite sliding window (`rate_limit_events`).
  TPM is **not** a feature; do not add it.
- `tokenBudget`, `tokenQuota`, plan expiry and grants are tracked. Where
  enforcement exists, it must run before the upstream call; where it does not,
  do not claim it does.
- Concurrency limiting is **in-memory**: correct for one instance, not shared
  across instances.
- A missing, deleted or unknown plan must **not** silently allow every model.
- An invalid `planExpiresAt` must not skip expiry; treat it as invalid and
  reject or normalize deliberately.
- `users.allowedModels`, `modelLimits`, `disabledModels` and provider
  assignment must be enforced by the proxy, not only stored by the UI.

---

## 9. API surface rules

Compatible lanes:

- `/v1/*` (OpenAI-style: chat, responses, embeddings, images, audio, files,
  batches, models, …)
- Gemini native: `/v1beta/models`, `/v1beta/models/*`
- Ollama: `/api/chat`, `/api/tags`

Rules:

- Every documented endpoint must return real JSON, never the SPA HTML.
- `GET /v1/models` (and its `/api/v1/models` alias) is public: no key or
  session. A supplied key still narrows the catalog by plan/user/key.
- **Public API Privacy / No Internal Field Leaks (STRICT):**
  - Public `/v1/*` endpoints (`GET /v1/models`, `GET /v1/models/:id`, chat,
    completions, media, etc.) must **NEVER** expose internal upstream or DB
    fields: `originalModelId`, `originalModelName`, `originalContextWindow`,
    `originalInputContext`, `originalOutputContext`, `originalInputPrice`,
    `originalCachePrice`, `originalOutputPrice`, `forShow*`, `providerId`,
    `customName`, or `customAlias`.
  - Always return only the sanitized public model fields (e.g., `id`, `object`,
    `owned_by`, `name`, `context_window`, `max_input_tokens`,
    `max_output_tokens`, `input_price`, `cache_price`, `output_price`,
    `is_free`) via `toPublicModelObject()`.
  - Never expose internal debug headers (`X-Jailbreak`, `X-Jailbreak-Preset`,
    `X-Project-Id`, `X-Project-System-Message`, `X-Key-Id`, `X-Provider`) on
    public API responses; restrict them to internal/Bridge debug mode only.
- Streaming and binary responses must still be counted for usage/quota.
- Protocol translation must be explicit and tested: OpenAI ↔ Anthropic,
  Responses ↔ Chat. One direction only is a bug.
- Search/scrape/fetch lanes must accept the documented body without requiring
  a dummy `model` field.
- Error bodies must use the provider/protocol's error shape and a truthful
  status code.

---

## 10. Frontend rules

- The existing UI/design flow is **canonical**. Do not redesign, reorder or
  restyle pages unless asked.
- Keep Svelte 5 idioms (`$state`, `$derived`, `$effect`, `$props`).
- Project mode vs global mode is decided by `isGlobalTab(activeTab)`.
- Every button that looks real must either work or be visibly disabled with an
  honest reason. No fake `ok:true` responses.
- Keep the sidebar branding fallback (`cheaprouter-go`, `/favicon.svg`).
- Preserve the white-label settings, display preferences and nav ordering.

---

## 11. Honesty rules (most important for AI)

When reporting status, use exactly three buckets:

1. **Implemented** — code path exists and was verified.
2. **Partial** — some of it works; say which part.
3. **Unsupported / not ported** — say so plainly.

Never:

- claim a feature because the UI has a button,
- claim a provider works because it is in the catalog,
- claim a test passed without running it,
- replace a missing endpoint with a generic empty `200`,
- describe Go as the runtime,
- describe TPM as a feature.

---

## 12. Safe working practices

- Read `flow.md` and the relevant source before editing.
- Make focused changes; preserve unrelated user changes.
- Do not kill a running `bun --watch server/index.ts` process.
- Do not commit or push unless the operator asks.
- Run the appropriate checks after changes:
  - `bun test` (includes `server/security.test.ts`, `server/translate.test.ts`)
  - `cd web && bun run build` for frontend changes
- Re-read generated docs for consistency after editing.

---

## 13. Known limitations that must not be faked

- 81 catalog providers are "executor not ported" (OAuth, cookie/web, some
  API-key and none-auth).
- SAML SSO is unsupported.
- Token-per-minute is not implemented.
- Concurrency limits are single-instance only.
- Advanced combo strategy modes may be stored by the UI but not fully honored
  by the server.
- Some settings are stored but not applied by the proxy.
- Headroom process control and tunnel/Vault routes are limited.
- `activeRequests` in `/api/usage/stream` may be empty even under load.

If you fix one of these, update this list and `flow.md` in the same change.
