# flow.md

How `finalrouter` works end to end, from connecting a provider to a user
consuming a model through an API key. Read `rules.md` first for the
non-negotiable constraints.

---

## 0. Big picture

```
 Upstream AI providers
 (OpenAI, Anthropic, Gemini, Bedrock, media, …)
            │
            ▼
 ┌──────────────────────────────┐
 │  Provider connections        │  keys / OAuth / cookie / no-auth
 │  proxies, WARP, pools        │  rotation + fallback
 └──────────────┬───────────────┘
                ▼
 ┌──────────────────────────────┐
 │  Project (website)           │  stored as a users row
 │  models, combos, limits      │
 │  guardrails, plans, coupons  │
 └───────┬──────────────┬───────┘
         │              │
         ▼              ▼
   End users        API keys
   (100+ per        (per user /
    project)         per plan)
         │              │
         ▼              ▼
 ┌──────────────────────────────┐
 │  Gateway  /v1/* /v1beta/*    │
 │  /api/chat /api/tags         │
 └──────────────┬───────────────┘
                ▼
        Usage logs, analytics,
        quotas, RPM, traces
```

Two API surfaces:

1. **Gateway API** (`/v1/*`, `/v1beta/*`, `/api/chat`, `/api/tags`) — what an
   end user's key calls to use AI models.
2. **External website API** (`/api/external/*`) — what the operator's website
   backend calls to manage its own users, plans and keys.

---

## 1. Start the platform

- Runtime: Bun. Entry: `server/index.ts`.
- Default URL: `http://localhost:20131`.
- Override port: `SQLITE_PORT=… bun run server/index.ts`.
- Database: `data/finalrouter.db` (SQLite, WAL).
- Version: `1.0`.

On first run the dashboard opens with `requireLogin=true` and the default
password `1234` if nothing is stored. Change it from Settings.

---

## 2. Connect providers

Providers page → pick a provider → open its detail page.

Supported connection types:

- **API key** — paste `baseUrl` (or use the default) + key.
- **OAuth** — authorize/exchange/import flows where implemented.
- **Cookie / web** — browser login or cookie import where implemented.
- **No auth** — local runtimes such as Ollama-style servers.

Per provider you can:

- add **multiple accounts/connections**,
- set **custom headers**,
- assign a **proxy or WARP** connection,
- **test** a model with the provider's real protocol,
- **edit**, pause or delete the connection.

Catalog reality: 476 providers; 81 still "executor not ported"; ~128 have a
default base URL. A provider without an executor or `baseUrl` must be
configured manually and may not work.

---

## 3. Media providers

Model kinds: `llm`, `embedding`, `image`, `imageToText`, `tts`, `stt`,
`webSearch`, `webFetch`, `video`, `music`.

- Media providers are configured like text providers.
- Auth is normally Bearer; providers that need `x-api-key` or other schemes
  use per-node `customHeaders`.
- Media requests still consume quota and must appear in usage logs.
- Passthrough lanes (`files`, `videos`, `voices`, `sound-generation`) must
  follow the same guardrails and allow-lists as chat.

---

## 4. Proxy / IP handling

When an upstream IP is blocked or rate-limited:

1. Create a proxy pool entry (HTTP / HTTPS / SOCKS5) or use Cloudflare WARP.
2. Assign it to the provider node, or pin a specific provider.
3. Configure rotation/fallback conditions (on 429, on error, etc.).
4. Test the provider again.

Rules: rotate the **whole account** (base URL + key), not just the key. Keep
per-provider proxies isolated so one project's traffic does not leak the
operator's IP.

---

## 5. Create a project (website)

Projects page → new project.

- A project is a row in `users` with an email **without `@`**.
- Its end users live in the same table with emails **containing `@`** and a
  matching `subdomain`.
- The sidebar's website selector scopes every project page.

Inside a project you configure:

- providers and AI models assigned to it,
- **combos** and **pipe models** (aliases, custom price per million tokens),
- **limits** and error-handling messages,
- **plans**, coupons and grants,
- **users**, API keys, usage and settings.

Everything project-scoped must be filtered by that project. Assume 100+
users per project.

---

## 6. Models, combos and pipe models

- **Model assignment** decides which provider/model a project may serve.
- **Aliases** let a friendly model name map to a real upstream model.
- **Combos** contain an ordered member list with fallback or round-robin.
  Smart rules and budgets exist in the UI; not every advanced strategy is
  fully implemented server-side.
- **Pipe models** expose one public name over a pipeline of models.
- **Pricing** can be set per million tokens and per model.
- **Disabled models / health / metadata** are stored; the proxy must honor
  them where implemented.
- **Error exhaustion messages** can be customized per model/project.

If a model is unknown, disabled, unhealthy, or outside the plan/user allow-list,
the request must be rejected with a clear error.

---

## 7. Plans, coupons and grants

- Plans define allowed models, limits and pricing.
- Coupons can be redeemed by a website user through the external API.
- Grants give a user extra quota/models temporarily.
- Plan expiry (`planExpiresAt`) must be enforced; an invalid date is not
  "never expires".
- Unknown or deleted plans must not default to "allow all models".

---

## 8. Users and API keys

Users come from two places:

1. The operator creates them in the dashboard.
2. The website backend syncs them through `/api/external/users/sync`.

Each user can have:

- a plan, quota, grants,
- API keys (created by the website or the dashboard),
- custom provider keys (if the project enables custom providers),
- usage history.

API keys:

- generated securely (not `Math.random()`),
- hashed for lookup, encrypted at rest,
- shown masked in lists,
- bound to a user and project,
- checked for disabled/expired state on every request.

---

## 9. External website API (`/api/external/*`)

Your website backend calls this API to manage its own users.

Headers:

```
X-Website-Id: <project id or subdomain>
X-Api-Secret: <per-website secret>
Content-Type: application/json
```

(`X-External-Secret` and Bearer secret are accepted aliases.)

Behavior:

- If no secret is configured for that website → **reject** (fail closed).
- Every lookup is scoped to that website; a user from another project is
  invisible.
- Verified capabilities: plans list, coupon redeem, users sync, assign plan,
  grant, quota, create API key.

Example: sync a user

```bash
curl -X POST http://localhost:20131/api/external/users/sync \
  -H 'X-Website-Id: my-site' \
  -H 'X-Api-Secret: <secret>' \
  -H 'Content-Type: application/json' \
  -d '{"email":"user@example.com","name":"User"}'
```

Never return plaintext API keys for a user from another website. Never accept
an arbitrary user id without checking it belongs to the resolved website.

---

## 10. Gateway request lifecycle

An end user calls, for example:

```bash
curl http://localhost:20131/v1/chat/completions \
  -H 'Authorization: Bearer fr_…' \
  -H 'Content-Type: application/json' \
  -d '{"model":"my-alias","messages":[{"role":"user","content":"hi"}]}'
```

Server path:

1. **Parse** path + JSON body.
2. **Authenticate** the API key (hash lookup, decrypt secret, check disabled).
3. **Resolve scope** → user → project.
4. **Check plan**: exists, not expired, model allowed.
5. **Check user/project policy**: `allowedModels`, `modelLimits`,
   `disabledModels`, provider assignment, guardrails.
6. **Check quota/budget/grants** where enforced.
7. **Check RPM** (SQLite sliding window) and concurrency.
8. **Semantic cache** lookup if enabled.
9. **Choose provider/model**: direct, combo fallback, round-robin, or pipe.
10. **Rotate connection** (base URL + key + proxy) on failure/429.
11. **Translate protocol** if the upstream speaks a different shape
    (OpenAI ↔ Anthropic, Responses ↔ Chat).
12. **Call upstream** with the correct headers and proxy/WARP.
13. **Stream or buffer** the response, counting tokens for usage.
14. **Log usage** (project, provider, model, key, tokens, status, latency).
15. **Return** the response or a truthful protocol-shaped error.

Compatible lanes:

- `/v1/*` (chat, responses, embeddings, images, audio, files, batches,
  models, …)
- `/v1beta/models`, `/v1beta/models/*` (Gemini native JSON)
- `/api/chat`, `/api/tags` (Ollama)

---

## 11. Playground

Playground tests the platform the way a user would see it:

1. Select a **user**.
2. Select a **key/plan**.
3. Pick an allowed **model**.
4. Send a prompt and inspect the raw response/error.

This verifies that plan limits, model allow-lists and provider routing work
before a real customer hits them.

---

## 12. Usage and analytics

Usage pages show, per selected project:

- requests and tokens,
- providers and models used,
- per API key usage,
- recent request details and payloads (with secrets masked),
- cache analytics,
- node health.

Rules:

- Counts must be real, not hardcoded empty arrays.
- Streaming and binary responses must be counted.
- `activeRequests` must reflect reality when implemented.
- Analytics must respect the project scope.

---

## 13. Scaling notes (100+ users per project)

- SQLite WAL handles many readers; keep writes short.
- Index scoped lookups (`userId`, `subdomain`, `createdAt`, key hash).
- Paginate user, key and usage lists.
- Do not load an entire project's usage into memory per request.
- Concurrency limits are in-memory; for multiple instances, use one instance
  or move the counter into SQLite deliberately.

---

## 14. Common failure modes

| Symptom | Likely cause |
| --- | --- |
| 401 on chat | invalid/expired/disabled key, or wrong project |
| 403 on model | plan/user allow-list or guardrail |
| 429 | RPM or provider rate limit; check rotation |
| 404 JSON expected, HTML returned | route missing, fell through to SPA |
| Provider test fails | wrong protocol probe, missing baseUrl/key, proxy issue |
| OAuth provider never connects | executor not ported |
| Media request not counted | passthrough usage not logged |
| Another project's data visible | missing scope filter (critical bug) |

---

## 15. Current gaps (verified, do not fake)

- 81 catalog providers "executor not ported".
- Some OAuth flows return 501 (freebuff, free-pi, kiro social).
- SAML SSO unsupported; OIDC works.
- TPM not implemented.
- Concurrency limit is single-instance.
- Some combo strategies are stored but not fully enforced.
- Some settings are stored but not applied by the proxy.
- Headroom process control and tunnel/Vault routes are limited.
- `activeRequests` in the usage stream may be empty.

When one of these is fixed, update both this file and `rules.md`.
