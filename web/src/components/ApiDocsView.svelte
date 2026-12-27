<script lang="ts">
  // Interactive developer documentation for the gateway — the cheaprouter
  // "API Reference" page. Every path below is a real route registered by
  // internal/handlers/router.go, grouped by what a client uses it for so a
  // website integrating with the gateway can see the whole a-to-z surface.
  import { onMount } from 'svelte'
  import { Check, ChevronRight, Copy, Eye, EyeOff, KeyRound, Maximize2, Minimize2, RefreshCw } from 'lucide-svelte'
  import { api, getAuthHeaders, type APIKey, type ResellerUser } from '../api/client'
  import { getWebsiteScope } from '../lib/websiteScope.svelte'
  import CustomSelect from '../lib/ui/CustomSelect.svelte'

  const scope = getWebsiteScope()

  onMount(() => {
    if (scope.websites.length === 0) {
      void scope.loadWebsites()
    }
    void api
      .getApiKeys()
      .then((keys) => (projectKeys = keys))
      .catch(() => {
        // Key list is optional for the docs; the card shows a fallback.
      })
    void api
      .getResellerUsers()
      .then((res) => {
        docsUsers = [...(res.users || [])]
          .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
          .slice(0, 10)
      })
      .catch(() => {
        // Fall back to the static example when live users are unavailable.
      })
  })

  function resolveProjectBase(site: typeof scope.activeWebsite): string | null {
    if (!site) return null
    const candidates = [
      site.projectApiLink?.trim(),
      site.userEmail && !site.userEmail.includes('@') ? site.userEmail.trim() : '',
      site.projectName?.trim() || site.userName?.trim(),
    ]
    for (const raw of candidates) {
      if (!raw || (!raw.includes('.') && !raw.startsWith('http://') && !raw.startsWith('https://'))) {
        continue
      }
      const withScheme = raw.startsWith('http://') || raw.startsWith('https://') ? raw : `https://${raw}`
      return withScheme.replace(/\/v1\/?$/i, '').replace(/\/+$/, '')
    }
    return null
  }

  const base = $derived.by(() => {
    const activeBase = resolveProjectBase(scope.activeWebsite)
    if (activeBase) return activeBase
    const firstProjectBase = scope.websites.map((w) => resolveProjectBase(w)).find(Boolean)
    if (firstProjectBase) return firstProjectBase
    return 'https://api.example.com'
  })

  interface Endpoint {
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
    path: string
    label: string
    description: string
    sample: string
  }

  interface Group {
    title: string
    icon: string
    intro: string
    endpoints: Endpoint[]
  }

  const key = 'sk-...'

  // Complete response examples for GET/DELETE endpoints. POST/PUT payloads are
  // extracted from the curl sample instead, so they can never drift.
  function lookupResponseExample(method: string, path: string): string {
    const direct = RESPONSE_EXAMPLES[`${method} ${path}`]
    if (direct) return direct
    if (path === '/panel/project-detail') {
      return RESPONSE_EXAMPLES[`${method} /api/projects/{project_id}/details`] || ''
    }
    if (path === '/panel/models') {
      return RESPONSE_EXAMPLES[`${method} /v1/models`] || ''
    }
    if (path.startsWith('/panel/planusage')) {
      return RESPONSE_EXAMPLES['GET /panel/planusage'] || RESPONSE_EXAMPLES[`${method} /api/usage/stats`] || ''
    }
    if (path.startsWith('/panel/user-detail')) {
      return RESPONSE_EXAMPLES['GET /api/users?id={user_id}'] || ''
    }
    if (path.startsWith('/panel/delete-user')) {
      return RESPONSE_EXAMPLES['DELETE /api/users?id={user_id}'] || ''
    }
    if (path.startsWith('/panel/api-key-list')) {
      return RESPONSE_EXAMPLES['GET /panel/api-key-list'] || RESPONSE_EXAMPLES['GET /api/keys'] || ''
    }
    if (path.startsWith('/panel/plans')) {
      return RESPONSE_EXAMPLES['GET /api/plans'] || ''
    }
    if (path.startsWith('/panel/')) {
      const basePath = path.slice(7).split('?')[0]
      return RESPONSE_EXAMPLES[`${method} /api/${basePath}`] || ''
    }
    return ''
  }
  const RESPONSE_EXAMPLES: Record<string, string> = {
    'GET /panel/api-key-list': `[
  {
    "id": "ak_1471a506-60a2-4f64-aa3c-4a49d58eeca3",
    "keyName": "Code Work",
    "userId": "usr_mxypiwdt",
    "isActive": 1,
    "expiresAt": null,
    "createdAt": "2026-12-22T12:56:01.624Z",
    "key": "cr-••••••••••••••••••••••••••••••••",
    "keyDisplay": "cr-••••••••••••4qN7",
    "projectId": null,
    "hasKey": true
  }
]`,
    'GET /panel/planusage': `{
  "ok": true,
  "userId": "usr_mxypiwdt",
  "planId": "plans-1797608347729",
  "planName": "Starter",
  "planActivatedAt": "2026-12-22T00:00:00.000Z",
  "planExpiresAt": "2027-01-21T23:59:59.000Z",
  "mode": "unlimited",
  "tokenBudget": 0,
  "tokensUsed": 0,
  "tokensRemaining": null,
  "rpmLimit": 60,
  "models": [
    {
      "refidfrompipemodel": "subq::subq-savant-1.4",
      "modelId": "subQ-01.4",
      "modelName": "subq01.4",
      "limitMode": "unlimited",
      "tokenLimit": 0,
      "tokensUsed": 0,
      "tokensRemaining": null,
      "requestsCount": 0,
      "rpmLimit": 0,
      "maxQueueReq": 0,
      "period": "monthly"
    },
    {
      "refidfrompipemodel": "subq::subq-savant-latest",
      "modelId": "subq-savant-latest",
      "modelName": "subq-savant-latest",
      "limitMode": "unlimited",
      "tokenLimit": 0,
      "tokensUsed": 0,
      "tokensRemaining": null,
      "requestsCount": 0,
      "rpmLimit": 0,
      "maxQueueReq": 0,
      "period": "monthly"
    },
    {
      "refidfrompipemodel": "100m::jev-1.13-free",
      "modelId": "jev-1.13-free",
      "modelName": "jev-1.13-free",
      "limitMode": "unlimited",
      "tokenLimit": 0,
      "tokensUsed": 0,
      "tokensRemaining": null,
      "requestsCount": 0,
      "rpmLimit": 0,
      "maxQueueReq": 0,
      "period": "monthly"
    },
    {
      "refidfrompipemodel": "groq::qwen/qwen3-32b",
      "modelId": "qwen/qwen3-32b",
      "modelName": "qwen/qwen3-32b",
      "limitMode": "unlimited",
      "tokenLimit": 0,
      "tokensUsed": 0,
      "tokensRemaining": null,
      "requestsCount": 0,
      "rpmLimit": 0,
      "maxQueueReq": 0,
      "period": "monthly"
    }
  ]
}`,
    'GET /v1/models': `{
  "object": "list",
  "data": [
    {
      "id": "glm-flash",
      "object": "model",
      "owned_by": "howtofix",
      "providerId": "howtofix",
      "forShowModelId": "glm flash",
      "forShowModelName": "glm-flash",
      "contextWindow": 1000000,
      "maxInputTokens": 1000000,
      "maxOutputTokens": 1000000,
      "inputPrice": 2,
      "cachePrice": 1,
      "outputPrice": 2,
      "isFree": false
    }
  ]
}`,
    'GET /v1/models/{model_id}': `{
  "id": "glm-flash",
  "object": "model",
  "owned_by": "howtofix",
  "providerId": "howtofix",
  "forShowModelId": "glm flash",
  "forShowModelName": "glm-flash",
  "contextWindow": 1000000,
  "maxInputTokens": 1000000,
  "maxOutputTokens": 1000000,
  "inputPrice": 2,
  "cachePrice": 1,
  "outputPrice": 2,
  "isFree": false
}`,
    'GET /v1beta/models': `{
  "models": [
    {
      "name": "models/glm-flash",
      "displayName": "glm-flash",
      "description": "",
      "supportedGenerationMethods": ["generateContent", "streamGenerateContent", "countTokens"]
    }
  ]
}`,
    'GET /api/tags': `{
  "models": [
    {
      "name": "glm-flash",
      "model": "glm-flash",
      "modified_at": "1970-01-01T00:00:00.000Z",
      "size": 0,
      "digest": "",
      "details": {
        "format": "gateway",
        "family": "gateway",
        "parameter_size": "",
        "quantization_level": ""
      }
    }
  ],
  "tags": []
}`,
    'GET /v1/audio/voices': `{
  "object": "list",
  "data": [
    {
      "id": "alloy",
      "object": "voice",
      "name": "Alloy"
    }
  ]
}`,
    'POST /v1/audio/transcriptions': `{
  "text": "Assalamu alaikum, yeh TinyASR built-in STT ka live test hai.",
  "language": "ur",
  "detected_language": "ur",
  "duration": 3.42,
  "gen_s": 0.48,
  "rt": 0.14,
  "costMicros": 3420,
  "words": [
    { "text": "Assalamu", "start": 0.12, "end": 0.65, "join": false },
    { "text": "alaikum,", "start": 0.66, "end": 1.18, "join": false }
  ],
  "model": "tinyasr-local",
  "packId": "hi-mr-ur"
}`,
    'GET /v1/videos/{id}': `{
  "id": "video_abc123",
  "object": "video",
  "model": "sora-2",
  "status": "completed",
  "created_at": 1735689600,
  "completed_at": 1735693200,
  "url": "https://cdn.example.com/video.mp4",
  "error": null
}`,
    'GET /v1/files': `{
  "object": "list",
  "data": [
    {
      "id": "file_abc123",
      "object": "file",
      "bytes": 120000,
      "created_at": 1735689600,
      "filename": "batch-input.jsonl",
      "purpose": "batch"
    }
  ]
}`,
    'GET /v1/files/{file_id}/content': `{
  "status": 200,
  "contentType": "application/octet-stream",
  "bytes": 120000,
  "note": "Binary file content - the body is the raw file, not JSON"
}`,
    'GET /v1/batches/{batch_id}': `{
  "id": "batch_abc123",
  "object": "batch",
  "endpoint": "/v1/chat/completions",
  "input_file_id": "file_abc123",
  "completion_window": "24h",
  "status": "completed",
  "output_file_id": "file_out123",
  "error_file_id": null,
  "created_at": 1735689600,
  "completed_at": 1735693200,
  "failed_at": null,
  "expired_at": null,
  "request_counts": {
    "total": 100,
    "completed": 98,
    "failed": 2
  }
}`,
    'GET /api/external/plans': `{
  "ok": true,
  "projectId": "project-1797596634902",
  "plans": [
    {
      "id": "plan-starter",
      "projectId": "project-1797596634902",
      "name": "Starter",
      "description": "For small apps",
      "period": "monthly",
      "currentPrice": 9000000,
      "oldPrice": 15000000,
      "isLimitExceeded": 1,
      "isRecommended": 1,
      "assignedModels": [
        {
          "refidfrompipemodel": "100m::deepseek-v4.1-flash-free",
          "modelId": "100m::deepseek-v4.1-flash-free",
          "modelName": "deepseek-free1",
          "rpmLimit": 60,
          "maxQueueReq": 5,
          "tokenLimit": 5000000,
          "period": "monthly"
        }
      ],
      "coupons": [
        {
          "code": "LAUNCH20",
          "discountPercent": 20,
          "maxUses": 100,
          "usedCount": 0,
          "active": true,
          "expiresAt": "2027-01-31T23:59:59Z"
        }
      ],
      "discountBadge": { "isOn": true, "msg": "Launch offer" },
      "announcementMsg": { "isOn": true, "msg": "First month discounted" }
    }
  ]
}`,
    'GET /api/projects/{project_id}/details': `{
  "ok": true,
  "period": "30d",
  "project": {
    "id": "project-1797596634902",
    "name": "Token Deal",
    "apiLink": "https://api.tokendeal.cloud/v1"
  },
  "plans": {
    "total": 2,
    "items": [
      {
        "id": "plans-1797608347726",
        "websiteId": "project-1797596634902",
        "name": "Free",
        "period": "monthly",
        "rpmLimit": 2,
        "limitTokens": 100000
      },
      {
        "id": "plans-1797608347729",
        "websiteId": "project-1797596634902",
        "name": "Starter",
        "period": "monthly",
        "rpmLimit": 5,
        "limitTokens": 500000
      }
    ]
  },
  "analytics": {
    "combosTotal": 3,
    "combosActive": 2,
    "selectedProvidersCount": 3,
    "connectedProvidersCount": 3,
    "pipeModelsTotal": 6,
    "pipeModelsActive": 6,
    "freeModelsCount": 3,
    "paidModelsCount": 3,
    "lowestRateModel": {
      "id": "glm-5.3-flash",
      "name": "glm flash",
      "providerId": "howtofix",
      "inputPrice": 2,
      "outputPrice": 2,
      "combinedRate": 4
    },
    "highestRateModel": {
      "id": "grok-4.7",
      "name": "grok-4.7",
      "providerId": "howtofix",
      "inputPrice": 10,
      "outputPrice": 20,
      "combinedRate": 30
    },
    "maxContextModel": {
      "id": "deepseek-v4.1-flash-free",
      "name": "deepseek-flash-free1",
      "providerId": "100m",
      "contextWindow": 10000000
    },
    "minContextModel": {
      "id": "glm-5.3-flash",
      "name": "glm flash",
      "providerId": "howtofix",
      "contextWindow": 1000000
    },
    "totalTokens": 1045,
    "promptTokens": 464,
    "completionTokens": 581,
    "cachedTokens": 0,
    "cacheHitPct": 0,
    "totalRequests": 7,
    "totalErrors": 2,
    "totalCost": 0,
    "successRate": 71.4,
    "topModelByTokens": {
      "model": "subq/subq-savant-1.4",
      "tokens": 1045,
      "requests": 5,
      "cost": 0
    },
    "topModels": [],
    "topProviders": [
      {
        "provider": "subq",
        "tokens": 1045,
        "requests": 5,
        "cost": 0,
        "errors": 0
      }
    ],
    "customProvidersTotal": 0,
    "customProvidersEnabled": 0,
    "customProvidersDisabled": 0,
    "usersTotal": 2,
    "usersActive": 1,
    "usersBanned": 1,
    "apiKeysTotal": 1,
    "apiKeysActive": 1,
    "apiKeysDisabled": 0,
    "planTier": "pro",
    "planMode": "limited",
    "rpmLimit": 60,
    "tokenBudget": 50000000,
    "budgetUsedTokens": 1045,
    "budgetUsedPct": 0,
    "limitsTotal": 6,
    "limitsActive": 6,
    "limitsFallback": 0
  }
}`,
    'GET /api/users': `{
  "users": [
    {
      "id": "usr-1797580134095",
      "email": "ayesha@example.com",
      "name": "Ayesha Khan",
      "tokenBudget": 5000000,
      "tokensUsed": 120000,
      "rpmLimit": 60,
      "isBanned": false,
      "apiLink": "https://api.example.com/v1",
      "keysCount": 2,
      "activeKeysCount": 2,
      "inactiveKeysCount": 0
    }
  ],
  "stats": {
    "totalUsers": 1,
    "activeUsers": 1,
    "bannedUsers": 0,
    "totalBudget": 5000000,
    "totalTokensUsed": 120000
  }
}`,
    'GET /api/users?id={user_id}': `{
  "ok": true,
  "user": {
    "id": "project-1",
    "email": "api.freemodel.com",
    "name": "justfree",
    "tokenBudget": 8000000,
    "tokensUsed": 3120000,
    "rpmLimit": 120,
    "isBanned": false,
    "apiLink": "api.freemodel.com/v1",
    "keysCount": 1,
    "activeKeysCount": 1,
    "inactiveKeysCount": 0
  }
}`,
    'GET /api/usage/stats': `{
  "ok": true,
  "totalRequests": 120,
  "totalPromptTokens": 84000,
  "totalCompletionTokens": 21000,
  "totalCachedTokens": 12000,
  "totalSavedTokens": 3000,
  "totalCost": 0.42,
  "totalErrors": 3,
  "successRate": 97.5,
  "byProvider": {
    "openai": {
      "requests": 100,
      "errors": 2,
      "promptTokens": 70000,
      "completionTokens": 18000,
      "cachedTokens": 10000,
      "cost": 0.35
    }
  },
  "byModel": {
    "openai/gpt-4o-mini": {
      "requests": 100,
      "errors": 2,
      "promptTokens": 70000,
      "completionTokens": 18000,
      "cachedTokens": 10000,
      "cost": 0.35,
      "provider": "openai"
    }
  },
  "byApiKey": {
    "ak_123": {
      "requests": 100,
      "errors": 2,
      "promptTokens": 70000,
      "completionTokens": 18000,
      "cachedTokens": 10000,
      "cost": 0.35
    }
  },
  "recentRequests": [
    {
      "id": "req_1",
      "timestamp": "2026-12-20T10:00:00.000Z",
      "provider": "openai",
      "model": "gpt-4o-mini",
      "status": 200,
      "latencyMs": 640,
      "promptTokens": 120,
      "completionTokens": 40
    }
  ],
  "activeRequests": [],
  "errorProvider": "openai"
}`,
    'GET /api/usage/request-details': `{
  "ok": true,
  "details": [
    {
      "id": "req_1",
      "timestamp": "2026-12-20T10:00:00.000Z",
      "provider": "openai",
      "model": "gpt-4o-mini",
      "status": "ok",
      "statusCode": 200,
      "latency": { "total": 640, "ttft": null },
      "latencyMs": 640,
      "tokens": {
        "prompt_tokens": 120,
        "completion_tokens": 40,
        "cached_tokens": 0,
        "saved_tokens": 0
      },
      "promptTokens": 120,
      "completionTokens": 40,
      "cachedTokens": 0,
      "savedTokens": 0,
      "cost": 0.0002,
      "apiKey": "ak_123",
      "apiKeyId": "ak_123",
      "userId": "project-1"
    }
  ],
  "total": 1,
  "limit": 50,
  "offset": 0
}`,
    'GET /api/users/{user_id}/grants': `{
  "grants": [
    {
      "id": "grant-1735689600-ab12",
      "userId": "project-1",
      "model": "*",
      "rpmLimit": 30,
      "bonusTokens": 1000000,
      "usedTokens": 0,
      "duration": "30d",
      "expiresAt": "2027-01-19T00:00:00.000Z",
      "note": "",
      "createdAt": "2026-12-20T10:00:00.000Z",
      "updatedAt": "2026-12-20T10:00:00.000Z"
    }
  ]
}`,
    'GET /api/plans': `{
  "plans": [
    {
      "id": "plan-starter",
      "projectId": "project-1797596634902",
      "name": "Starter",
      "description": "For small apps",
      "period": "monthly",
      "currentPrice": 9000000,
      "oldPrice": 15000000,
      "isLimitExceeded": true,
      "isRecommended": true,
      "assignedModels": [
        {
          "refidfrompipemodel": "100m::deepseek-v4.1-flash-free",
          "modelId": "100m::deepseek-v4.1-flash-free",
          "modelName": "deepseek-free1",
          "rpmLimit": 60,
          "maxQueueReq": 5,
          "tokenLimit": 5000000,
          "period": "monthly"
        }
      ],
      "coupons": [],
      "discountBadge": { "isOn": false, "msg": "" },
      "announcementMsg": { "isOn": false, "msg": "" }
    }
  ]
}`,
    'GET /api/plans/{plan_id}/keys': `{
  "keys": [
    {
      "id": "ak_123",
      "name": "prod-key",
      "keyDisplay": "cr-••••••••••••ae11",
      "userId": "project-1",
      "planId": "plan-starter",
      "isActive": 1,
      "rateLimitRpm": 60,
      "tokenQuota": 5000000,
      "usedTokens": 120000,
      "usedCount": 40
    }
  ]
}`,
    'DELETE /api/users?id={user_id}': `{
  "success": true
}`,
    'DELETE /api/plans/{plan_id}': `{
  "success": true
}`,
    'DELETE /v1/files/{file_id}': `{
  "id": "file_abc123",
  "object": "file",
  "deleted": true
}`,
  }

  const groups: Group[] = $derived([
    {
      title: 'Models Catalog',
      icon: 'inventory_2',
      intro: 'Discover what the gateway exposes before a call. No API key is needed to list models.',
      endpoints: [
        {
          method: 'GET',
          path: '/v1/models',
          label: 'List models',
          description:
            'Use this to populate a model picker. Returns active Pipe Models with their `id` (`forShowModelName`), `forShowModelId`, `originalModelId`, `originalModelName`, `forShowContextWindow`, `originalContextWindow`, and `offerMsg`. Public: no key required. If you do send a key, the list is scoped to that key\'s assigned plan.',
          sample: `curl ${base}/v1/models`,
        },
        {
          method: 'GET',
          path: '/v1/models/{model_id}',
          label: 'Model details',
          description: 'Use this to fetch one model\'s metadata (context, pricing, lanes). Public, like the list.',
          sample: `curl ${base}/v1/models/gpt-4o`,
        },
      ],
    },
    {
      title: 'Chat & Text',
      icon: 'chat',
      intro:
        'Everything a website needs to talk to an LLM. All lanes share the same model resolver, provider fallback, combo strategies, guardrails and usage accounting.',
      endpoints: [
        {
          method: 'POST',
          path: '/v1/chat/completions',
          label: 'Chat Completions (OpenAI)',
          description:
            'Use this to send a conversation and get an assistant reply. Send only `Authorization: Bearer <key>`, `model`, and `messages`—project, plan, allowed models, RPM, and token limits are resolved automatically from the API key (no `project`/`plan` maps or `X-Plan-Id` header needed). `model` accepts a Pipe Model custom ID/alias, `provider/model`, or combo name.',
          sample: `curl ${base}/v1/chat/completions \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"deepseek-free","messages":[{"role":"user","content":"Hello"}]}'`,
        },
        {
          method: 'POST',
          path: '/v1/messages',
          label: 'Messages (Anthropic)',
          description:
            'Use this for Claude-native clients and tool-use flows. Same routing and fallback as Chat Completions but speaks the Anthropic Messages wire format (`system`, `content` blocks, tool_use).',
          sample: `curl ${base}/v1/messages \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"claude-3-5-sonnet","max_tokens":256,"messages":[{"role":"user","content":"Hi"}]}'`,
        },
        {
          method: 'POST',
          path: '/v1/messages/count_tokens',
          label: 'Count Tokens (Anthropic)',
          description:
            'Use this to estimate input tokens before a paid call — websites use it for quota previews and to stay under context limits without spending a completion.',
          sample: `curl ${base}/v1/messages/count_tokens \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"claude-3-5-sonnet","messages":[{"role":"user","content":"Hi"}]}'`,
        },
        {
          method: 'POST',
          path: '/v1/responses',
          label: 'Responses (OpenAI new API)',
          description:
            'Use this for the newer OpenAI Responses protocol (built-in tools, reasoning items). Resolves models, combos and account fallback exactly like Chat Completions.',
          sample: `curl ${base}/v1/responses \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"gpt-4o","input":"Hello"}'`,
        },
        {
          method: 'POST',
          path: '/v1/responses/compact',
          label: 'Compact Responses',
          description:
            'Use this to compact a long Responses conversation into a shorter context, for long-running chat websites that must keep history small.',
          sample: `curl ${base}/v1/responses/compact \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"gpt-4o","input":"..."}'`,
        },
        {
          method: 'GET',
          path: '/v1beta/models',
          label: 'Gemini — list models',
          description:
            'Use this before a Gemini SDK call: a Gemini client lists models, then posts contents[]. Without these Gemini-surface routes a Google SDK cannot use the gateway.',
          sample: `curl ${base}/v1beta/models \\
  -H "Authorization: Bearer ${key}"`,
        },
        {
          method: 'POST',
          path: '/v1beta/models/*',
          label: 'Gemini — generate content',
          description:
            'Use this for Gemini `generateContent` / `streamGenerateContent`. The action suffix stays on the path; the gateway maps it onto the resolved provider lane.',
          sample: `curl ${base}/v1beta/models/gemini-2.5-pro:generateContent \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -d '{"contents":[{"parts":[{"text":"Hi"}]}]}'`,
        },
        {
          method: 'POST',
          path: '/api/chat',
          label: 'Ollama chat',
          description:
            'Use this for Ollama-native clients. Pairs with /api/tags so an Ollama app sees installed models before it chats.',
          sample: `curl ${base}/api/chat \\
  -H "Authorization: Bearer ${key}" \\
  -d '{"model":"llama3","messages":[{"role":"user","content":"Hi"}],"stream":false}'`,
        },
        {
          method: 'GET',
          path: '/api/tags',
          label: 'Ollama — list models',
          description:
            'Use this so an Ollama client can discover what the gateway exposes, mirroring `/api/tags` on a real Ollama server.',
          sample: `curl ${base}/api/tags -H "Authorization: Bearer ${key}"`,
        },
      ],
    },
    {
      title: 'Embeddings & Rerank',
      icon: 'functions',
      intro: 'Vector search and relevance ranking for RAG / search websites.',
      endpoints: [
        {
          method: 'POST',
          path: '/v1/embeddings',
          label: 'Embeddings',
          description:
            'Use this to turn text into vectors for a vector DB. Accepts OpenAI-compatible `input` (string or array); provider chosen by the `model` lane.',
          sample: `curl ${base}/v1/embeddings \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"text-embedding-3-small","input":"hello world"}'`,
        },
        {
          method: 'POST',
          path: '/v1/rerank',
          label: 'Rerank',
          description:
            'Use this to re-score search candidates against a query — the second stage of RAG. Forwards to any connected reranker provider.',
          sample: `curl ${base}/v1/rerank \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"rerank-v3","query":"hello","documents":["a","b"]}'`,
        },
      ],
    },
    {
      title: 'Images',
      icon: 'image',
      intro: 'Text-to-image and image editing for design / media websites.',
      endpoints: [
        {
          method: 'POST',
          path: '/v1/images/generations',
          label: 'Image generation',
          description:
            'Use this to generate an image from a prompt. `model` selects the image lane (e.g. antigravity/gemini-3.1-flash-image); the response is OpenAI-image-compatible.',
          sample: `curl ${base}/v1/images/generations \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"antigravity/gemini-3.1-flash-image","prompt":"a red panda astronaut"}'`,
        },
        {
          method: 'POST',
          path: '/v1/images/edits',
          label: 'Image edits',
          description:
            'Use this to edit or inpaint an existing image (mask + prompt). Same provider routing as generation.',
          sample: `curl ${base}/v1/images/edits \\
  -H "Authorization: Bearer ${key}" \\
  -F "model=gpt-image-1" -F "prompt=make it blue" -F "image=@in.png"`,
        },
      ],
    },
    {
      title: 'Audio',
      icon: 'graphic_eq',
      intro: 'Speech, transcription, music and sound effects for voice / media websites.',
      endpoints: [
        {
          method: 'POST',
          path: '/v1/audio/speech',
          label: 'Text to speech',
          description:
            'Use this to speak text. OpenAI-compatible TTS; works with Edge, Google, ElevenLabs, Kokoro, Inworld, MiniMax, Deepgram and more. Returns audio bytes.',
          sample: `curl ${base}/v1/audio/speech \\
  -H "Authorization: Bearer ${key}" \\
  -d '{"model":"edge-tts/tts-1","input":"hello","voice":"en-US-GuyNeural"}' --output hello.mp3`,
        },
        {
          method: 'POST',
          path: '/v1/audio/transcriptions',
          label: 'Speech to text',
          description:
            'Use this to transcribe an uploaded audio file (Whisper-compatible, plus Scribe STT). Multipart upload; returns text and optional timestamps.',
          sample: `curl ${base}/v1/audio/transcriptions \\
  -H "Authorization: Bearer ${key}" \\
  -F "model=whisper-1" -F "file=@audio.mp3"`,
        },
        {
          method: 'POST',
          path: '/v1/audio/music',
          label: 'Music generation',
          description:
            'Use this to generate a short music clip from a prompt. Routed to a connected music lane.',
          sample: `curl ${base}/v1/audio/music \\
  -H "Authorization: Bearer ${key}" \\
  -d '{"model":"music-1","prompt":"calm piano"}' --output track.mp3`,
        },
        {
          method: 'POST',
          path: '/v1/audio/sound-generation',
          label: 'Sound effects',
          description:
            'Use this to synthesize a sound effect (whoosh, footsteps) from a prompt.',
          sample: `curl ${base}/v1/audio/sound-generation \\
  -H "Authorization: Bearer ${key}" \\
  -d '{"prompt":"door creak"}' --output sfx.mp3`,
        },
        {
          method: 'GET',
          path: '/v1/audio/voices',
          label: 'List voices',
          description:
            'Use this to populate a voice picker before calling speech. Returns the voices available across the connected TTS providers.',
          sample: `curl ${base}/v1/audio/voices -H "Authorization: Bearer ${key}"`,
        },
      ],
    },
    {
      title: 'Built-in TTS',
      icon: 'record_voice_over',
      intro:
        'Local neural TTS & zero-shot voice cloning using model spoken-tts-25. Managed via Pipe Models (Input $/1M tokens, Output $/sec audio) and Combos.',
      endpoints: [
        {
          method: 'POST',
          path: '/v1/audio/speech',
          label: 'Generate WAV audio',
          description:
            'Returns raw audio/wav bytes. Supports voice (built-in or clone:NAME), language, variety, temp, seed, pause_seconds, and paragraph_pause_seconds.',
          sample: `curl -X POST ${base}/v1/audio/speech \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "spoken-tts-25",
    "input": "Assalamu alaikum! Ye spoken-tts-25 built-in TTS model hai.",
    "voice": "ur",
    "temp": 0.25,
    "pause_seconds": 0.22,
    "paragraph_pause_seconds": 0.45
  }' --output speech.wav`,
        },
        {
          method: 'POST',
          path: '/v1/audio/speech?response_format=json',
          label: 'Base64 WAV + billing metrics',
          description:
            'Returns JSON with audio (base64 WAV), sample_rate, duration_s, gen_s, rt, ttfa_ms, and exact costMicros calculated from Pipe Models.',
          sample: `curl -X POST "${base}/v1/audio/speech?response_format=json" \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"spoken-tts-25","input":"Hello from Built-in TTS!","voice":"en"}'`,
        },
        {
          method: 'POST',
          path: '/v1/audio/speech',
          label: 'Live chunked streaming (stream: true)',
          description:
            'Returns application/x-ndjson PCM audio chunks as soon as each segment is generated. Requires Live streaming enabled in Step 1.',
          sample: `curl -N -X POST ${base}/v1/audio/speech \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"spoken-tts-25","input":"Assalamu alaikum! Streaming test.","voice":"ur","stream":true}'`,
        },
        {
          method: 'GET',
          path: '/v1/audio/voices?model=spoken-tts-25',
          label: 'List built-in voices & API clones',
          description:
            'Lists built-in voices + project clones with Show in API list enabled (respects X-Project-Id, allowedLanguages, and allowedVoices).',
          sample: `curl "${base}/v1/audio/voices?model=spoken-tts-25" \\
  -H "Authorization: Bearer ${key}" \\
  -H "X-Project-Id: YOUR_PROJECT_ID"`,
        },
        {
          method: 'GET',
          path: '/api/media-providers/builtin/spoken-tts-25/clone/audio',
          label: 'Preview saved clone WAV',
          description:
            'Serves saved clone WAV directly from disk (works even when the worker is unloaded).',
          sample: `curl "${base}/api/media-providers/builtin/spoken-tts-25/clone/audio?name=myvoice&scope=global" \\
  --output preview.wav`,
        },
      ],
    },
    {
      title: 'Built-in STT',
      icon: 'mic',
      intro:
        'Local quantized INT4 speech-to-text using model tinyasr-local (38 packs, 75 languages, ~41–48 MB RAM/pack). Managed via Pipe Models (Input $/sec audio, Output $/1M tokens) and tested live in Playground.',
      endpoints: [
        {
          method: 'POST',
          path: '/v1/audio/transcriptions',
          label: 'Transcribe audio (JSON)',
          description:
            'OpenAI-compatible multipart transcription. Supports model=tinyasr-local, optional language (omit for TinyLID auto-detect), modelId pack override, and exact costMicros billing.',
          sample: `curl -X POST "${base}/v1/audio/transcriptions" \\
  -H "Authorization: Bearer ${key}" \\
  -F "model=tinyasr-local" \\
  -F "language=ur" \\
  -F "response_format=json" \\
  -F "file=@sample-16k.wav"`,
        },
        {
          method: 'POST',
          path: '/v1/audio/transcriptions',
          label: 'Specific language pack override (modelId)',
          description:
            'Pin a specific downloaded pack via modelId (e.g. hi-mr-ur, en-ru-uk, ar) or model=tinyasr/<pack-id>. Omit language to auto-detect with TinyLID.',
          sample: `curl -X POST "${base}/v1/audio/transcriptions" \\
  -H "Authorization: Bearer ${key}" \\
  -F "model=tinyasr-local" \\
  -F "modelId=hi-mr-ur" \\
  -F "file=@sample-16k.wav"`,
        },
        {
          method: 'POST',
          path: '/v1/audio/transcriptions',
          label: 'Subtitles & output formats (SRT / VTT / text / verbose_json)',
          description:
            'Pass response_format=srt, vtt, text, verbose_json, or json. Subtitle formats return timestamped captions generated from word timings.',
          sample: `curl -X POST "${base}/v1/audio/transcriptions" \\
  -H "Authorization: Bearer ${key}" \\
  -F "model=tinyasr-local" \\
  -F "response_format=srt" \\
  -F "file=@sample-16k.wav"`,
        },
        {
          method: 'POST',
          path: '/v1/audio/transcriptions',
          label: 'Live streaming chunk dictation',
          description:
            'Send ~2.5s 16 kHz mono WAV chunks with session_id (metrics buffer in memory — zero DB write per chunk!). Pass finalize=1 on the last chunk to flush 1 single usage_logs row.',
          sample: `curl -X POST "${base}/v1/audio/transcriptions" \\
  -H "Authorization: Bearer ${key}" \\
  -H "X-Project-Id: YOUR_PROJECT_ID" \\
  -F "model=tinyasr-local" \\
  -F "session_id=stt_session_01" \\
  -F "finalize=0" \\
  -F "response_format=json" \\
  -F "file=@stream-chunk.wav"`,
        },
        {
          method: 'GET',
          path: '/api/media-providers/builtin/tinyasr/status',
          label: 'Status, 38 language packs & RAM/ROM budget',
          description:
            'Admin session endpoint returning engine build status, installed/loaded packs, active queue, and RAM/disk metrics.',
          sample: `curl "${base}/api/media-providers/builtin/tinyasr/status"`,
        },
      ],
    },
    {
      title: 'Video',
      icon: 'movie',
      intro: 'Video generation / editing for media websites. Long jobs return a job id you poll.',
      endpoints: [
        {
          method: 'POST',
          path: '/v1/videos/generations',
          label: 'Video generation',
          description:
            'Use this to start a text-to-video job. Returns a job id; poll GET /v1/videos/{id} for status and the result URL.',
          sample: `curl ${base}/v1/videos/generations \\
  -H "Authorization: Bearer ${key}" \\
  -d '{"model":"veo-3","prompt":"a sunrise over the ocean"}'`,
        },
        {
          method: 'POST',
          path: '/v1/videos/edits',
          label: 'Video edits',
          description: 'Use this to edit an existing video from a prompt.',
          sample: `curl ${base}/v1/videos/edits \\
  -H "Authorization: Bearer ${key}" \\
  -d '{"model":"veo-3","prompt":"add rain","video":"..."}'`,
        },
        {
          method: 'POST',
          path: '/v1/videos/extensions',
          label: 'Video extensions',
          description: 'Use this to extend a generated video by a few seconds.',
          sample: `curl ${base}/v1/videos/extensions \\
  -H "Authorization: Bearer ${key}" \\
  -d '{"model":"veo-3","video":"...","seconds":4}'`,
        },
        {
          method: 'GET',
          path: '/v1/videos/{id}',
          label: 'Video job status',
          description:
            'Use this to poll a video job started by generations/edits/extensions. Returns progress and the final asset when ready.',
          sample: `curl ${base}/v1/videos/VJOB_ID -H "Authorization: Bearer ${key}"`,
        },
      ],
    },
    {
      title: 'Files & Batches',
      icon: 'folder',
      intro: 'OpenAI-compatible file storage and batch jobs for bulk workloads.',
      endpoints: [
        {
          method: 'POST',
          path: '/v1/files',
          label: 'Upload file',
          description:
            'Use this to upload JSONL (or other) files a batch job will read. Returns a file id.',
          sample: `curl ${base}/v1/files \\
  -H "Authorization: Bearer ${key}" \\
  -F "purpose=batch" -F "file=@requests.jsonl"`,
        },
        {
          method: 'GET',
          path: '/v1/files',
          label: 'List files',
          description: 'Use this to page through uploaded files for the current key.',
          sample: `curl ${base}/v1/files -H "Authorization: Bearer ${key}"`,
        },
        {
          method: 'GET',
          path: '/v1/files/{file_id}/content',
          label: 'Download file content',
          description: 'Use this to fetch the raw bytes of an uploaded or batch-output file.',
          sample: `curl ${base}/v1/files/FILE_ID/content -H "Authorization: Bearer ${key}"`,
        },
        {
          method: 'DELETE',
          path: '/v1/files/{file_id}',
          label: 'Delete file',
          description: 'Use this to remove an uploaded file and its stored bytes.',
          sample: `curl -X DELETE ${base}/v1/files/FILE_ID -H "Authorization: Bearer ${key}"`,
        },
        {
          method: 'POST',
          path: '/v1/batches',
          label: 'Create batch',
          description:
            'Use this to submit a batch job over an uploaded JSONL file. Returns a batch id you poll.',
          sample: `curl ${base}/v1/batches \\
  -H "Authorization: Bearer ${key}" \\
  -d '{"input_file_id":"FILE_ID","endpoint":"/v1/chat/completions","completion_window":"24h"}'`,
        },
        {
          method: 'GET',
          path: '/v1/batches/{batch_id}',
          label: 'Batch status',
          description: 'Use this to poll a batch job (validating → in_progress → completed).',
          sample: `curl ${base}/v1/batches/BATCH_ID -H "Authorization: Bearer ${key}"`,
        },
        {
          method: 'POST',
          path: '/v1/batches/{batch_id}/cancel',
          label: 'Cancel batch',
          description: 'Use this to cancel a queued or running batch.',
          sample: `curl -X POST ${base}/v1/batches/BATCH_ID/cancel -H "Authorization: Bearer ${key}"`,
        },
      ],
    },
    {
      title: 'Web Tools',
      icon: 'travel_explore',
      intro: 'Search, scrape and fetch for agent websites that need live web data.',
      endpoints: [
        {
          method: 'POST',
          path: '/v1/search',
          label: 'Web search',
          description:
            'Use this to run a web search and get ranked results an agent can cite. Routed to a connected search provider.',
          sample: `curl ${base}/v1/search \\
  -H "Authorization: Bearer ${key}" \\
  -d '{"query":"latest AI news","numResults":5}'`,
        },
        {
          method: 'POST',
          path: '/v1/scrape',
          label: 'Scrape page',
          description: 'Use this to extract clean text/markdown from a URL.',
          sample: `curl ${base}/v1/scrape \\
  -H "Authorization: Bearer ${key}" \\
  -d '{"url":"https://example.com"}'`,
        },
        {
          method: 'POST',
          path: '/v1/web/fetch',
          label: 'Fetch URL',
          description: 'Use this to fetch a URL through the provider egress (proxies, headers).',
          sample: `curl ${base}/v1/web/fetch \\
  -H "Authorization: Bearer ${key}" \\
  -d '{"url":"https://example.com"}'`,
        },
      ],
    },
  ])

  let activeTopTab = $state<'endpoints' | 'web' | 'test'>('web')
  let selectedCategory = $state<string>('')

  const webApiGroups: Group[] = $derived([
    {
      title: 'Project Connecting',
      icon: 'link',
      intro: '',
      endpoints: [],
    },
    {
      title: 'Project Details',
      icon: 'domain',
      intro:
        'One JSON API for one project: project details (id, name, apiLink), the plans attached to it and the analytics summary (users, keys, models, combos, providers, tokens, top models/providers). Filter dates with `period` (today, 7d, 30d, 90d, all). No charts.',
      endpoints: [
        {
          method: 'GET',
          path: '/panel/project-detail',
          label: 'Project details + plans + analytics',
          description:
            'Pass your project auth key in `Authorization: Bearer <PROJECT_AUTH_KEY>`. Returns `project` (id, name, apiLink), `plans` (`total` plus `items`) and `analytics` as JSON.',
          sample: `curl "${base}/panel/project-detail?period=30d" \\
  -H "Authorization: Bearer ${key}"`,
        },
      ],
    },
    {
      title: 'Users',
      icon: 'group',
      intro:
        'List of users for a project. One JSON API: GET users with plan, quota, usage counters and key counts.',
      endpoints: [
        {
          method: 'GET',
          path: '/panel/users',
          label: 'List users',
          description: '',
          sample: `curl ${base}/panel/users`,
        },
      ],
    },
    {
      title: 'Single User',
      icon: 'person',
      intro:
        'Everything for one user, addressed by `USER_ID`: fetch details, create, update, ban/unban, delete and JSON usage. API keys are managed by the platform admin only, so they are intentionally not listed here.',
      endpoints: [
        {
          method: 'GET',
          path: '/panel/user-detail?uid={user_id}',
          label: 'User details by id',
          description:
            'Returns one user as JSON with plan, expiry, quota, usage counters and key counts.',
          sample: `curl "${base}/panel/user-detail?uid=USER_ID"`,
        },
        {
          method: 'POST',
          path: '/panel/create-user',
          label: 'Create user',
          description:
            'Creates a user with only `name` and `email`. Automatically detects the project from `Authorization: Bearer <PROJECT_AUTH_KEY>` and returns the user along with `project` (`id`, `name`, `apiLink`).',
          sample: `curl -X POST ${base}/panel/create-user \\\n  -H "Authorization: Bearer ${key}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"name":"Ali","email":"ali@example.com"}'`,
        },
        {
          method: 'POST',
          path: '/panel/update-user',
          label: 'Update user',
          description:
            'Updates any user field (name, email, ban status, plan, dates, token budget, RPM, allowed models, model limits, assigned models) using `Authorization: Bearer <PROJECT_AUTH_KEY>`.',
          sample: `curl -X POST ${base}/panel/update-user \\\n  -H "Authorization: Bearer ${key}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"id":"USER_ID","name":"Ali","email":"ali@example.com","isBanned":false,"planId":"PLAN_ID","planName":"Starter","planActivatedAt":"2026-12-22T00:00:00.000Z","planExpiresAt":"2027-01-21T23:59:59.000Z","tokenBudget":0,"tokensUsed":0,"rpmLimit":60,"allowedModels":"subQ-01.4","modelLimits":[{"targetId":"subQ-01.4","targetName":"subq01.4","providerId":"subq","limitMode":"unlimited","tokenLimit":0,"rpmLimit":0,"maxQueueReq":0}],"assignedModels":[{"refidfrompipemodel":"subq::subq-savant-1.4","modelId":"subQ-01.4","modelName":"subq01.4","rpmLimit":0,"maxQueueReq":0,"tokenLimit":0,"period":"monthly"}]}'`,
        },
        {
          method: 'POST',
          path: '/panel/ban-user',
          label: 'Ban / unban user',
          description:
            'Send `isBanned`: `true` to ban the user (all their requests are rejected) or `false` to unban.',
          sample: `curl -X POST ${base}/panel/ban-user \\\n  -H "Authorization: Bearer ${key}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"id":"USER_ID","isBanned":true}'`,
        },
        {
          method: 'DELETE',
          path: '/panel/delete-user?uid={user_id}',
          label: 'Delete user',
          description: 'Deletes the user and every API key that belongs to them.',
          sample: `curl -X DELETE "${base}/panel/delete-user?uid=USER_ID"`,
        },
        {
          method: 'GET',
          path: '/panel/planusage?uid={user_id}',
          label: 'Plan usage by model',
          description:
            'Returns the user\'s assigned plan usage: overall mode (`limited`/`unlimited`), total budget/used/remaining, and per-model breakdown (`modelId`, `modelName`, `limitMode`, `tokenLimit`, `tokensUsed`, `tokensRemaining`, `rpmLimit`, `maxQueueReq`, `period`).',
          sample: `curl "${base}/panel/planusage?uid=USER_ID" \\\n  -H "Authorization: Bearer ${key}"`,
        },
        {
          method: 'GET',
          path: '/panel/usage/request-details',
          label: 'User request log',
          description:
            'Paginated JSON request log for one user. Filter dates with `window`, then page with `limit` and `offset`.',
          sample: `curl "${base}/panel/usage/request-details?uid=USER_ID&window=30d&limit=50&offset=0"`,
        },
        {
          method: 'PATCH',
          path: '/panel/assign-plan',
          label: 'Assign plan to user',
          description:
            'Assign or update a user\'s plan (`planId` / `planName` / `planSetup`). The backend syncs `assignedModels`, `modelId`, and `modelName` from the plan and `pipe_models`.',
          sample: `curl -X PATCH ${base}/panel/assign-plan \\\n  -H "Authorization: Bearer ${key}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"id":"USER_ID","planSetup":{"planId":"PLAN_ID"}}'`,
        },
        {
          method: 'GET',
          path: '/panel/api-key-list?uid={user_id}',
          label: 'List user API keys',
          description: 'Returns the full list of API keys created for the specified user.',
          sample: `curl "${base}/panel/api-key-list?uid=USER_ID" \\\n  -H "Authorization: Bearer ${key}"`,
        },
        {
          method: 'POST',
          path: '/panel/create-api-key',
          label: 'Create API key',
          description:
            'Creates a new API key for the specified user. `isActive` defaults to `true`, and `expiresAt` (or `expiryDate`) is optional.',
          sample: `curl -X POST ${base}/panel/create-api-key \\\n  -H "Authorization: Bearer ${key}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"userId":"USER_ID","name":"Default Key","expiresAt":"2027-01-21T23:59:59.000Z","isActive":true}'`,
        },
        {
          method: 'GET',
          path: '/panel/get-custom-providers?uid={user_id}',
          label: 'List custom provider keys',
          description:
            'Lists all custom provider connections stored in `only_users_custom_providers` for the specified user.',
          sample: `curl "${base}/panel/get-custom-providers?uid=USER_ID" \\\n  -H "Authorization: Bearer ${key}"`,
        },
        {
          method: 'POST',
          path: '/panel/add-custom-providers?uid={user_id}',
          label: 'Create custom provider key',
          description:
            'Adds a custom provider connection to `only_users_custom_providers` for the user with full UI configuration (`providerId`, `providerType`, `name`, `baseUrl`, `endpointUrl`, `apiKey`, `customHeaders`, `modelNames`, `isActive`).',
          sample: `curl -X POST "${base}/panel/add-custom-providers?uid=USER_ID" \\\n  -H "Authorization: Bearer ${key}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"providerId":"","providerType":"openai","name":"My Provider","baseUrl":"https://api.example.com/v1","endpointUrl":"/chat/completions","apiKey":"sk-...","customHeaders":{},"modelNames":"gpt-4o, gpt-4o-mini","isActive":true}'`,
        },
        {
          method: 'PUT',
          path: '/panel/update-custom-provider?uid={user_id}&connId={provider_conn_id}',
          label: 'Update custom provider key',
          description:
            'Updates an existing custom provider connection in `only_users_custom_providers` (`providerType`, `name`, `baseUrl`, `endpointUrl`, `apiKey`, `customHeaders`, `modelNames`, `isActive`). Pass `connId` in the query string or `id` in the JSON body.',
          sample: `curl -X PUT "${base}/panel/update-custom-provider?uid=USER_ID&connId=PROVIDER_CONN_ID" \\\n  -H "Authorization: Bearer ${key}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"id":"PROVIDER_CONN_ID","providerType":"openai","name":"Updated Provider","baseUrl":"https://api.example.com/v1","endpointUrl":"/chat/completions","apiKey":"sk-...","customHeaders":{},"modelNames":"gpt-4o, gpt-4o-mini","isActive":true}'`,
        },
        {
          method: 'DELETE',
          path: '/panel/delete-custom-provider?uid={user_id}&connId={provider_conn_id}',
          label: 'Delete custom provider key',
          description:
            'Deletes a custom provider connection from `only_users_custom_providers` for the specified user.',
          sample: `curl -X DELETE "${base}/panel/delete-custom-provider?uid=USER_ID&connId=PROVIDER_CONN_ID" \\\n  -H "Authorization: Bearer ${key}"`,
        },
      ],
    },
    {
      title: 'Models Listing',
      icon: 'inventory_2',
      intro:
        'One JSON API for models: the listing with prices and details (context, input/output limits, input/cache/output price per 1M tokens). No charts.',
      endpoints: [
        {
          method: 'GET',
          path: '/panel/models',
          label: 'List models',
          description:
            'Returns active models with `id` (`forShowModelName`), `forShowModelId`, `originalModelId`, `originalModelName`, provider, `forShowContextWindow`, `originalContextWindow`, `forShowInputContext`, `forShowCacheContext`, `forShowOutputContext`, `originalInputContext`, `originalCacheContext`, `originalOutputContext`, `forShowInputPrice`, `forShowCachePrice`, `forShowOutputPrice`, `originalInputPrice`, `originalCachePrice`, `originalOutputPrice` (USD per 1M tokens), `offerMsg`, and `isFree`. Public: no key needed. With a key, the list is scoped to that key\'s plan.',
          sample: `curl ${base}/panel/models`,
        },
      ],
    },
    {
      title: 'Plans',
      icon: 'card_membership',
      intro:
        'Everything a website needs to sell a plan: the plan list and details (price, period, token/RPM limits, allowed models, announcement) plus coupon codes and website-scoped redemption.',
      endpoints: [
        {
          method: 'GET',
          path: '/panel/plans',
          label: 'List plans',
          description:
            'Returns every plan with its full details: websiteId, name, description, period, price (limitMicros), old price, token/RPM/concurrency limits, alert %, hard cutoff, allowedModels, assignedModels, offer label, recommended flag, announcement and coupons.',
          sample: `curl ${base}/panel/plans`,
        },
        {
          method: 'POST',
          path: '/panel/create-plan',
          label: 'Create plan',
          description:
            'Creates a plan for a project/website, including pricing, limits, allowed models and coupon codes.',
          sample: `curl -X POST ${base}/panel/plans \\\n  -H "Content-Type: application/json" \\\n  -d '{
    "projectId": "PROJECT_ID",
    "name": "Starter",
    "description": "For small apps",
    "period": "monthly",
    "currentPrice": 9000000,
    "oldPrice": 15000000,
    "isLimitExceeded": true,
    "isRecommended": true,
    "assignedModels": [
      {
        "refidfrompipemodel": "100m::deepseek-v4.1-flash-free",
        "modelId": "100m::deepseek-v4.1-flash-free",
        "modelName": "deepseek-free1",
        "rpmLimit": 30,
        "maxQueueReq": 5,
        "tokenLimit": 2000000,
        "period": "monthly"
      }
    ],
    "discountBadge": { "isOn": true, "msg": "Launch offer" },
    "announcementMsg": { "isOn": true, "msg": "First month discounted" },
    "coupons": [
      {
        "code": "LAUNCH20",
        "discountPercent": 20,
        "maxUses": 100,
        "usedCount": 0,
        "active": true,
        "expiresAt": "2027-01-31T23:59:59Z"
      }
    ]
  }'`,
        },
        {
          method: 'PUT',
          path: '/panel/edit-plan?planId={plan_id}',
          label: 'Edit plan',
          description:
            'Updates any plan field, including enabling/disabling coupons or changing a coupon code, max uses or active state.',
          sample: `curl -X PUT "${base}/panel/edit-plan?planId=PLAN_ID" \\\n  -H "Content-Type: application/json" \\\n  -d '{"currentPrice":10000000,"coupons":[{"code":"LAUNCH20","discountPercent":20,"maxUses":200,"usedCount":3,"active":true,"expiresAt":"2027-01-31T23:59:59Z"}]}'`,
        },
        {
          method: 'DELETE',
          path: '/panel/delete-plan?planId={plan_id}',
          label: 'Delete plan',
          description:
            'Deletes a plan by its planId from the plans table. Returns 400 if planId is missing or a placeholder.',
          sample: `curl -X DELETE "${base}/panel/delete-plan?planId=PLAN_ID" \\\n  -H "Authorization: Bearer ${key}"`,
        },
        {
          method: 'POST',
          path: '/panel/plans/redeem-coupon?uid={user_id}',
          label: 'Redeem coupon',
          description:
            'Validates a coupon code for the authenticated website, increments its used count and assigns the matching plan to the user. Returns the plan, user, remaining uses and the user\'s API keys.',
          sample: `curl -X POST "${base}/panel/plans/redeem-coupon?uid=USER_ID" \\\n  -H "Authorization: Bearer ${key}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"couponCode":"LAUNCH20"}'`,
        },
      ],
    },
    {
      title: 'Built-in TTS',
      icon: 'record_voice_over',
      intro:
        'Manage and test the built-in spoken-tts-25 neural TTS engine across Admin Dashboard, User Dashboard, and Landing Side.',
      endpoints: [
        {
          method: 'POST',
          path: '/v1/audio/speech',
          label: 'Generate WAV audio (TTS)',
          description:
            'Admin & User. Synthesizes raw audio/wav bytes using spoken-tts-25. Respects allowed languages, voices, clones, and Pipe Models billing.',
          sample: `curl -X POST "${base}/v1/audio/speech" \\\n  -H "Authorization: Bearer ${key}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"model":"spoken-tts-25","input":"Assalamu alaikum! Ye spoken-tts-25 TTS test hai.","voice":"ur","temp":0.25,"pause_seconds":0.22,"paragraph_pause_seconds":0.45}'`,
        },
        {
          method: 'POST',
          path: '/v1/audio/speech?response_format=json',
          label: 'Base64 WAV + billing metrics (TTS)',
          description:
            'Admin & User. Returns JSON with base64 audio, duration_s, gen_s, rt, ttfa_ms, and exact costMicros.',
          sample: `curl -X POST "${base}/v1/audio/speech?response_format=json" \\\n  -H "Authorization: Bearer ${key}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"model":"spoken-tts-25","input":"Hello from spoken-tts-25!","voice":"en","temp":0.25}'`,
        },
        {
          method: 'POST',
          path: '/v1/audio/speech',
          label: 'Live streaming audio (stream: true)',
          description:
            'Admin & User. Streams NDJSON PCM audio chunks in real time and automatically logs exact duration & cost when completed.',
          sample: `curl -N -X POST "${base}/v1/audio/speech" \\\n  -H "Authorization: Bearer ${key}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"model":"spoken-tts-25","input":"Assalamu alaikum! Streaming TTS test.","voice":"ur","stream":true}'`,
        },
        {
          method: 'GET',
          path: '/v1/audio/voices?model=spoken-tts-25',
          label: 'List voices & API clones',
          description:
            'Admin, User & Landing. Returns allowed built-in voices plus project clones marked Show in API list.',
          sample: `curl "${base}/v1/audio/voices?model=spoken-tts-25" \\\n  -H "Authorization: Bearer ${key}"`,
        },
        {
          method: 'GET',
          path: '/api/media-providers/builtin/spoken-tts-25/clone/audio',
          label: 'Preview saved clone WAV',
          description:
            'Admin, User & Landing. Serves a saved clone WAV file directly from disk.',
          sample: `curl "${base}/api/media-providers/builtin/spoken-tts-25/clone/audio?name=myvoice&scope=global" --output preview.wav`,
        },
        {
          method: 'GET',
          path: '/api/media-providers/builtin/spoken-tts-25/clones?projectId={project_id}',
          label: 'List project voice clones (Admin)',
          description:
            'Admin only. Lists all saved global and project-scoped voice clones.',
          sample: `curl "${base}/api/media-providers/builtin/spoken-tts-25/clones?projectId=PROJECT_ID"`,
        },
        {
          method: 'POST',
          path: '/api/media-providers/builtin/spoken-tts-25/clone/update',
          label: 'Update clone visibility / lang (Admin)',
          description:
            'Admin only. Toggle whether a saved voice clone appears in the public API list (showInDropdown) or update its language.',
          sample: `curl -X POST "${base}/api/media-providers/builtin/spoken-tts-25/clone/update" \\\n  -H "Content-Type: application/json" \\\n  -d '{"name":"myvoice","scope":"global","lang":"ur","showInDropdown":true}'`,
        },
        {
          method: 'GET',
          path: '/api/media-providers/builtin/spoken-tts-25/status',
          label: 'TTS worker status & RAM (Admin)',
          description:
            'Admin only. Returns live worker health, loaded state, parallel workers, and exact RAM consumption.',
          sample: `curl "${base}/api/media-providers/builtin/spoken-tts-25/status"`,
        },
        {
          method: 'GET',
          path: '/api/media-providers/builtin/spoken-tts-25/config',
          label: 'TTS API config & allowed rules (Admin)',
          description:
            'Admin only. Returns allowed languages, allowed voices, override toggles, and default generation parameters.',
          sample: `curl "${base}/api/media-providers/builtin/spoken-tts-25/config"`,
        },
      ],
    },
    {
      title: 'Built-in STT',
      icon: 'mic',
      intro:
        'Manage and test the built-in TinyASR quantized INT4 STT engine across Admin Dashboard, User Dashboard, and Landing Side.',
      endpoints: [
        {
          method: 'POST',
          path: '/v1/audio/transcriptions',
          label: 'Transcribe audio (STT)',
          description:
            'Admin, User & Landing. OpenAI-compatible multipart transcription using TinyASR. Respects Pipe Models enabled status, billing ($/sec audio), and auto language detection (TinyLID).',
          sample: `curl -X POST "${base}/v1/audio/transcriptions" \\\n  -H "Authorization: Bearer ${key}" \\\n  -F "model=tinyasr-local" \\\n  -F "language=ur" \\\n  -F "file=@sample-16k.wav"`,
        },
        {
          method: 'POST',
          path: '/v1/audio/transcriptions',
          label: 'Transcribe with specific language pack (STT)',
          description:
            'Admin & User. Pass modelId=<pack-id> or model=tinyasr/<pack-id> (e.g., hi-mr-ur or en-ru-uk), or omit language for TinyLID auto-detection. Supports response_format=json|verbose_json|text|srt|vtt.',
          sample: `curl -X POST "${base}/v1/audio/transcriptions" \\\n  -H "Authorization: Bearer ${key}" \\\n  -F "model=tinyasr-local" \\\n  -F "modelId=en-ru-uk" \\\n  -F "response_format=json" \\\n  -F "file=@sample-16k.wav"`,
        },
        {
          method: 'POST',
          path: '/v1/audio/transcriptions',
          label: 'Subtitles & plain text (SRT / VTT / text)',
          description:
            'Admin, User & Landing. Returns SubRip captions (srt), WebVTT (vtt), raw transcript (text), or verbose_json with word timings.',
          sample: `curl -X POST "${base}/v1/audio/transcriptions" \\\n  -H "Authorization: Bearer ${key}" \\\n  -F "model=tinyasr-local" \\\n  -F "response_format=srt" \\\n  -F "file=@sample-16k.wav"`,
        },
        {
          method: 'GET',
          path: '/api/media-providers/builtin/tinyasr/status',
          label: 'STT status, models & RAM budget (Admin)',
          description:
            'Admin only. Returns native engine build status, 38 language packs, download progress, active queue, and RAM/disk metrics.',
          sample: `curl "${base}/api/media-providers/builtin/tinyasr/status"`,
        },
        {
          method: 'GET',
          path: '/api/media-providers/builtin/tinyasr/config',
          label: 'STT API config & resource limits (Admin)',
          description:
            'Admin only. Returns modelAlias, defaultLang, autoDetectLang, useParagraphs, threads, maxRamMB, maxLoadedModels, maxQueueSize, and pricing.',
          sample: `curl "${base}/api/media-providers/builtin/tinyasr/config"`,
        },
        {
          method: 'POST',
          path: '/api/media-providers/builtin/tinyasr/config',
          label: 'Update STT config & alias (Admin)',
          description:
            'Admin only. Edit modelAlias, displayName, RAM budget, LRU max models, queue size, threads, or pricing.',
          sample: `curl -X POST "${base}/api/media-providers/builtin/tinyasr/config" \\\n  -H "Content-Type: application/json" \\\n  -d '{"modelAlias":"tinyasr-local","maxRamMB":512,"maxLoadedModels":4,"maxQueueSize":16,"threads":2}'`,
        },
        {
          method: 'POST',
          path: '/api/media-providers/builtin/tinyasr/models/download',
          label: 'Download language pack (Admin)',
          description:
            'Admin only. Downloads and extracts a TinyASR pack from HuggingFace (e.g. hi-mr-ur, en-ru-uk, ar, silero_vad, tinylid, tinypar).',
          sample: `curl -X POST "${base}/api/media-providers/builtin/tinyasr/models/download" \\\n  -H "Content-Type: application/json" \\\n  -d '{"id":"hi-mr-ur"}'`,
        },
        {
          method: 'POST',
          path: '/api/media-providers/builtin/tinyasr/test',
          label: 'Test STT transcription (Admin)',
          description:
            'Admin only. Sends multipart audio to TinyASR directly for testing inside the dashboard.',
          sample: `curl -X POST "${base}/api/media-providers/builtin/tinyasr/test" \\\n  -F "language=ur" \\\n  -F "file=@sample-16k.wav"`,
        },
      ],
    },
  ])

  const activeGroups = $derived(activeTopTab === 'endpoints' ? groups : webApiGroups)
  const currentGroup = $derived(
    activeGroups.find((g) => g.title === selectedCategory) ?? activeGroups[0]
  )
  const endpointsCount = $derived(groups.reduce((n, g) => n + g.endpoints.length, 0))
  const projectApiCount = $derived(webApiGroups.reduce((n, g) => n + g.endpoints.length, 0))

  const visibleEndpoints = $derived(
    activeTopTab === 'web'
      ? (currentGroup?.endpoints ?? []).filter((ep) => panelEndpointMatchesType(ep, panelType))
      : (currentGroup?.endpoints ?? []),
  )

  let docsUsers = $state<ResellerUser[]>([])
  let projectDetailsExample = $state('')
  let singleUserDetailExample = $state('')
  let singleUserStatsExample = $state('')
  let singleUserRequestsExample = $state('')
  let singleUserGrantsExample = $state('')

  const latestUser = $derived.by(() => {
    const filtered =
      scope.selectedWebsiteId === 'all'
        ? docsUsers
        : docsUsers.filter((u) => u.projectId === scope.selectedWebsiteId)
    return filtered[0] ?? docsUsers[0] ?? null
  })

  $effect(() => {
    const userId = latestUser?.id
    if (!userId) {
      singleUserDetailExample = ''
      singleUserStatsExample = ''
      singleUserRequestsExample = ''
      singleUserGrantsExample = ''
      return
    }
    const controller = new AbortController()
    const opts = { signal: controller.signal }
    const q = encodeURIComponent(userId)

    fetch(`/api/users?id=${q}`, opts)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d && !controller.signal.aborted) singleUserDetailExample = JSON.stringify(d, null, 2) })
      .catch(() => {})

    fetch(`/api/usage/stats?userId=${q}&period=30d`, opts)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d && !controller.signal.aborted) singleUserStatsExample = JSON.stringify(d, null, 2) })
      .catch(() => {})

    fetch(`/api/usage/request-details?userId=${q}&window=30d&limit=50&offset=0`, opts)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d && !controller.signal.aborted) singleUserRequestsExample = JSON.stringify(d, null, 2) })
      .catch(() => {})

    fetch(`/api/users/${q}/grants`, opts)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d && !controller.signal.aborted) singleUserGrantsExample = JSON.stringify(d, null, 2) })
      .catch(() => {})

    return () => controller.abort()
  })

  $effect(() => {
    const projectId = exampleProject?.id
    if (!projectId) {
      projectDetailsExample = ''
      return
    }
    const controller = new AbortController()
    fetch(`/api/projects/${encodeURIComponent(projectId)}/details?period=30d`, {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && !controller.signal.aborted) {
          projectDetailsExample = JSON.stringify(data, null, 2)
        }
      })
      .catch(() => {
        // Fall back to the static example when live project details are unavailable.
      })
    return () => controller.abort()
  })

  const latestUsersExample = $derived.by(() => {
    const filtered =
      scope.selectedWebsiteId === 'all'
        ? docsUsers
        : docsUsers.filter((u) => u.projectId === scope.selectedWebsiteId)
    const list = filtered.length > 0 ? filtered : docsUsers
    if (list.length === 0) return ''
    return JSON.stringify(
      {
        users: list.map((u) => {
          let setup: Record<string, unknown> = {}
          try {
            if (u.planSetup) setup = (typeof u.planSetup === 'string' ? JSON.parse(u.planSetup) : u.planSetup) as Record<string, unknown>
          } catch {
            setup = {}
          }
          return {
            id: u.id,
            projectId: u.projectId || null,
            userEmail: u.userEmail,
            userName: u.userName,
            projectName: u.projectName || '',
            projectApiLink: u.projectApiLink || '',
            plan: (u as Record<string, unknown>).plan || null,
            planSetup: u.planSetup || null,
            tokenBudget: Number(setup.tokenBudget || 0),
            tokensUsed: Number(setup.tokensUsed || 0),
            tokensRemaining: (u as Record<string, unknown>).tokensRemaining ?? null,
            rpmLimit: Number(setup.rpmLimit || 0),
            isBanned: Boolean(u.isBanned),
            allowedModels: (setup.allowedModels as string) || null,
            totalAllowedModels: Number((u as Record<string, unknown>).totalAllowedModels || 0),
            modelLimits: (setup.modelLimits as unknown[]) || null,
            usersCustomProvider: u.usersCustomProvider ?? 0,
            apiKeys: (u as Record<string, unknown>).apiKeys || {
              total: Number(u.keysCount || 0),
              active: Number(u.activeKeysCount || 0),
              inactive: Number(u.inactiveKeysCount || 0),
            },
            customProviders: (u as Record<string, unknown>).customProviders || {
              total: 0,
              active: 0,
              inactive: 0,
              items: [],
            },
            createdAt: u.createdAt,
            updatedAt: (u as Record<string, unknown>).updatedAt || null,
          }
        }),
      },
      null,
      2,
    )
  })

  // Prefer the project the user is actually looking at so examples show real
  // ids and API links instead of placeholder domains.
  const exampleProject = $derived(scope.activeWebsite || scope.websites[0] || null)

  function realExample(text: string): string {
    const site = exampleProject
    if (!site || !text) return text
    const link = String(site.projectApiLink || '').trim().replace(/\/+$/, '')
    if (!link) return text
    return text
      .replaceAll('https://api.example.com/v1', link)
      .replaceAll('api.freemodel.com/v1', link.replace(/^https?:\/\//, ''))
      .replaceAll('https://api.tokendeal.cloud/v1', link)
      .replaceAll('"project-1"', JSON.stringify(site.id))
      .replaceAll('"api.freemodel.com"', JSON.stringify(site.userEmail || site.projectName || site.userName || ''))
      .replaceAll('"justfree"', JSON.stringify(site.projectName || site.userName || 'Project'))
  }

  function switchTopTab(tab: 'endpoints' | 'web' | 'test') {
    activeTopTab = tab
    if (tab === 'endpoints' || tab === 'web') {
      selectedCategory = (tab === 'endpoints' ? groups : webApiGroups)[0]?.title ?? ''
    } else if (tab === 'test' && !testEndpointKey && testEndpointList.length > 0) {
      selectTestEndpoint(testEndpointList[0])
    }
  }

  // Live API Tester state (3rd tab)
  const TEST_API_KEY_STORAGE = 'finalrouter_docs_test_api_key'
  const TEST_SOURCE_STORAGE = 'finalrouter_docs_test_source'
  const TEST_ENDPOINT_STORAGE = 'finalrouter_docs_test_endpoint_key'
  const TEST_PANEL_TYPE_STORAGE = 'finalrouter_docs_test_panel_type'
  type PanelAudience = 'admin' | 'user' | 'landing'
  let testApiKey = $state<string>(
    typeof localStorage !== 'undefined' ? localStorage.getItem(TEST_API_KEY_STORAGE) || '' : '',
  )
  let showTestApiKey = $state(false)
  let testBaseUrl = $state<string>(
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:20131',
  )
  let testSource = $state<'endpoints' | 'web'>(
    typeof localStorage !== 'undefined' && localStorage.getItem(TEST_SOURCE_STORAGE) === 'web'
      ? 'web'
      : 'endpoints',
  )
  let panelType = $state<PanelAudience>(
    (() => {
      if (typeof localStorage === 'undefined') return 'admin'
      const saved = localStorage.getItem(TEST_PANEL_TYPE_STORAGE)
      return saved === 'user' || saved === 'landing' ? saved : 'admin'
    })(),
  )
  let testEndpointKey = $state<string>(
    typeof localStorage !== 'undefined' ? localStorage.getItem(TEST_ENDPOINT_STORAGE) || '' : '',
  )
  $effect(() => {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(TEST_SOURCE_STORAGE, testSource)
    }
  })
  $effect(() => {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(TEST_PANEL_TYPE_STORAGE, panelType)
    }
  })
  const panelTypeOptions = [
    { value: 'admin', label: 'Admin Dashboard', hint: 'Full user, plan & key management' },
    { value: 'user', label: 'User Dashboard', hint: 'Profile, usage, keys & providers' },
    { value: 'landing', label: 'Landing Side', hint: 'Public plans, models, signup & coupon' },
  ]
  function panelEndpointMatchesType(ep: Endpoint, type: PanelAudience): boolean {
    if (type === 'admin') return true
    const p = ep.path
    if (type === 'landing') {
      return (
        p.startsWith('/panel/project-detail') ||
        p.startsWith('/panel/models') ||
        (ep.method === 'GET' && p === '/panel/plans') ||
        p.startsWith('/panel/create-user') ||
        p.startsWith('/panel/plans/redeem-coupon') ||
        p.startsWith('/v1/audio/voices') ||
        p.startsWith('/v1/audio/transcriptions') ||
        p.startsWith('/api/media-providers/builtin/spoken-tts-25/clone/audio')
      )
    }
    return (
      p.startsWith('/panel/user-detail') ||
      p.startsWith('/panel/planusage') ||
      p.startsWith('/panel/usage/request-details') ||
      p.startsWith('/panel/api-key-list') ||
      p.startsWith('/panel/create-api-key') ||
      p.startsWith('/panel/add-custom-providers') ||
      p.startsWith('/panel/plans/redeem-coupon') ||
      p.startsWith('/panel/models') ||
      (ep.method === 'GET' && p === '/panel/plans') ||
      p.startsWith('/v1/audio/speech') ||
      p.startsWith('/v1/audio/voices') ||
      p.startsWith('/v1/audio/transcriptions') ||
      p.startsWith('/api/media-providers/builtin/spoken-tts-25/clone/audio')
    )
  }
  $effect(() => {
    if (typeof localStorage !== 'undefined') {
      if (testEndpointKey) localStorage.setItem(TEST_ENDPOINT_STORAGE, testEndpointKey)
      else localStorage.removeItem(TEST_ENDPOINT_STORAGE)
    }
  })
  let testHeadersText = $state<string>('{}')
  let testPayloadText = $state<string>('')
  let testPath = $state<string>('')
  let testAudioFile = $state<File | null>(null)
  let testLoading = $state(false)
  let testBodyExpanded = $state(false)
  let testError = $state<string>('')
  let testResult = $state<{
    status: number
    statusText: string
    latencyMs: number
    headers: Record<string, string>
    body: string
  } | null>(null)

  const testEndpointList = $derived.by(() => {
    const src = testSource === 'endpoints' ? groups : webApiGroups
    const out: { key: string; group: string; ep: Endpoint }[] = []
    let idx = 0
    for (const g of src) {
      for (const ep of g.endpoints) {
        if (testSource === 'web' && !panelEndpointMatchesType(ep, panelType)) continue
        out.push({ key: `${idx}::${ep.method} ${ep.path}`, group: g.title, ep })
        idx += 1
      }
    }
    return out
  })

  const testSourceOptions = [
    { value: 'endpoints', label: 'API Endpoints', hint: 'AI models, audio, vision, embeddings' },
    { value: 'web', label: 'Dashboard Panel API', hint: 'Users, plans, keys, coupons' },
  ]

  const testEndpointOptions = $derived(
    testEndpointList.map((item) => ({
      value: item.key,
      label: `${item.ep.method} ${item.ep.path}`,
      hint: item.ep.label,
    })),
  )

  const currentTestItem = $derived(
    testEndpointList.find((item) => item.key === testEndpointKey) ?? testEndpointList[0] ?? null,
  )

  const isMultipartTestEndpoint = $derived(
    Boolean(
      currentTestItem &&
        (currentTestItem.ep.path.startsWith('/v1/audio/transcriptions') ||
          currentTestItem.ep.path.startsWith('/api/media-providers/builtin/tinyasr/test') ||
          currentTestItem.ep.sample.includes('-F "file=@')),
    ),
  )

  function saveTestApiKey(val: string) {
    testApiKey = val
    if (typeof localStorage !== 'undefined') {
      if (val.trim()) localStorage.setItem(TEST_API_KEY_STORAGE, val.trim())
      else localStorage.removeItem(TEST_API_KEY_STORAGE)
    }
    syncTestHeaders()
  }

  function syncTestHeaders() {
    const h: Record<string, string> = {}
    if (testApiKey.trim()) h['Authorization'] = `Bearer ${testApiKey.trim()}`
    if (currentTestItem && currentTestItem.ep.method !== 'GET' && currentTestItem.ep.method !== 'DELETE') {
      h['Content-Type'] = 'application/json'
    }
    testHeadersText = JSON.stringify(h, null, 2)
  }

  function extractPayload(sample: string): string {
    if (!sample) return ''
    const singleMatch = sample.match(/(?:-d|--data|--data-raw)\s+'([\s\S]*?)'(?:\s|$|\\)/)
    if (singleMatch?.[1]) return singleMatch[1].trim()
    const doubleMatch = sample.match(/(?:-d|--data|--data-raw)\s+"((?:\\.|[^"\\])*)"/)
    if (doubleMatch?.[1]) return doubleMatch[1].replace(/\\"/g, '"').trim()
    const formMatches = [...sample.matchAll(/-F\s+"([^=]+)=([^"]*)"/g)]
    if (formMatches.length > 0) {
      const obj: Record<string, string> = {}
      for (const m of formMatches) {
        obj[m[1].trim()] = m[2].trim()
      }
      return JSON.stringify(obj)
    }
    return ''
  }

  function extractHeaders(sample: string): Record<string, string> {
    const headers: Record<string, string> = {}
    if (!sample) return headers
    const matches = [...sample.matchAll(/-H\s+"([^:]+):\s*([^"]*)"/g)]
    for (const m of matches) {
      const k = m[1].trim()
      const v = m[2].trim()
      if (k) headers[k] = v
    }
    return headers
  }

  function selectTestEndpoint(item: { key: string; group: string; ep: Endpoint }) {
    testEndpointKey = item.key
    let nextPath = item.ep.path
    if (nextPath.includes('{project_id}') && scope.activeWebsite?.id) {
      nextPath = nextPath.replaceAll('{project_id}', scope.activeWebsite.id)
    }
    if (nextPath.includes('{model_id}') && firstModelId) {
      nextPath = nextPath.replaceAll('{model_id}', firstModelId)
    }
    testPath = nextPath
    testAudioFile = null
    testResult = null
    testError = ''
    const isMultipart =
      item.ep.path.startsWith('/v1/audio/transcriptions') ||
      item.ep.path.startsWith('/api/media-providers/builtin/tinyasr/test') ||
      item.ep.sample.includes('-F "file=@')
    const extracted = extractPayload(item.ep.sample)
    testPayloadText = extracted
      ? prettyJson(extracted)
      : item.ep.method !== 'GET' && item.ep.method !== 'DELETE'
        ? '{}'
        : ''
    const h: Record<string, string> = extractHeaders(item.ep.sample)
    if (testApiKey.trim()) h['Authorization'] = `Bearer ${testApiKey.trim()}`
    if (isMultipart) {
      delete h['Content-Type']
      delete h['content-type']
    } else if (item.ep.method !== 'GET' && item.ep.method !== 'DELETE' && !h['Content-Type']) {
      h['Content-Type'] = 'application/json'
    }
    testHeadersText = JSON.stringify(h, null, 2)
  }

  let regeneratingProjectKey = $state(false)
  let projectAuthKey = $state('')
  let showProjectAuthKey = $state(false)
  let copiedProjectAuthKey = $state(false)

  $effect(() => {
    const pid = scope.activeWebsite?.id
    if (!pid) {
      projectAuthKey = ''
      return
    }
    let cancelled = false
    fetch('/api/projects', { headers: getAuthHeaders(), credentials: 'include' })
      .then(async (res) => {
        if (!res.ok) return []
        const data = await res.json()
        return Array.isArray(data) ? data : Array.isArray(data?.projects) ? data.projects : []
      })
      .then((list: Array<Record<string, unknown>>) => {
        if (cancelled) return
        const match = list.find((p) => String(p.id || '') === String(pid))
        projectAuthKey = String(match?.projectAuthKey || match?.['project-auth-key'] || '')
      })
      .catch(() => {
        if (!cancelled) projectAuthKey = ''
      })
    return () => {
      cancelled = true
    }
  })

  const projectAuthKeyText = $derived(
    !scope.activeWebsite?.id
      ? 'Select a project to see its auth key'
      : projectAuthKey
      ? showProjectAuthKey
        ? projectAuthKey
        : `${projectAuthKey.slice(0, 10)}••••••••••••${projectAuthKey.slice(-4)}`
      : 'No project auth key found',
  )

  async function copyProjectAuthKey() {
    if (!projectAuthKey) return
    await navigator.clipboard.writeText(projectAuthKey).catch(() => {})
    copiedProjectAuthKey = true
    setTimeout(() => (copiedProjectAuthKey = false), 1500)
  }

  async function regenerateProjectKeyForTest() {
    if (!scope.activeWebsite?.id || regeneratingProjectKey) return
    regeneratingProjectKey = true
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(scope.activeWebsite.id)}/regenerate-auth-key`, {
        method: 'POST',
        headers: getAuthHeaders(),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        testError = err?.error || 'Failed to regenerate project auth key.'
        return
      }
      const data = (await res.json()) as { projectAuthKey?: string }
      if (data.projectAuthKey) {
        projectAuthKey = data.projectAuthKey
        saveTestApiKey(data.projectAuthKey)
        testHeadersText = JSON.stringify(
          {
            Authorization: `Bearer ${data.projectAuthKey}`,
            ...(currentTestItem?.ep.method !== 'GET' ? { 'Content-Type': 'application/json' } : {}),
          },
          null,
          2,
        )
      }
    } catch {
      testError = 'Failed to regenerate project auth key.'
    } finally {
      regeneratingProjectKey = false
    }
  }

  async function useProjectKeyForTest() {
    if (scope.activeWebsite?.id) {
      try {
        const res = await fetch('/api/projects', { headers: getAuthHeaders() })
        if (res.ok) {
          const list = (await res.json()) as Array<{ id?: string; projectAuthKey?: string }>
          const match = list.find((p) => p.id === scope.activeWebsite.id)
          if (match?.projectAuthKey) {
            saveTestApiKey(match.projectAuthKey)
            testHeadersText = JSON.stringify(
              {
                Authorization: `Bearer ${match.projectAuthKey}`,
                ...(currentTestItem?.ep.method !== 'GET' ? { 'Content-Type': 'application/json' } : {}),
              },
              null,
              2,
            )
            return
          }
        }
      } catch {
        // fallback below
      }
    }
    if (!primaryKey) return
    try {
      const k = await revealProjectKey(primaryKey.id)
      saveTestApiKey(k)
    } catch {
      // ignore if key cannot be revealed
    }
  }

  async function runLiveApiTest() {
    if (!currentTestItem) return
    testLoading = true
    testError = ''
    testResult = null
    const started = performance.now()
    try {
      const resolvedPath = (testPath.trim() || currentTestItem.ep.path).replace(/^\/+/, '/')
      const url = `${testBaseUrl.replace(/\/+$/, '')}${resolvedPath.startsWith('/') ? resolvedPath : `/${resolvedPath}`}`
      let parsedHeaders: Record<string, string> = {}
      try {
        parsedHeaders = testHeadersText.trim() ? JSON.parse(testHeadersText) : {}
      } catch {
        throw new Error('Headers must be valid JSON.')
      }
      const hasAuth = Object.keys(parsedHeaders).some((k) => k.toLowerCase() === 'authorization')
      const hasXProj = Object.keys(parsedHeaders).some((k) => k.toLowerCase() === 'x-project-key')
      if (!hasAuth && !hasXProj && testApiKey.trim()) {
        parsedHeaders.Authorization = `Bearer ${testApiKey.trim()}`
      }
      const init: RequestInit = {
        method: currentTestItem.ep.method,
        headers: parsedHeaders,
        credentials: 'include',
      }
      if (isMultipartTestEndpoint && currentTestItem.ep.method !== 'GET' && currentTestItem.ep.method !== 'DELETE') {
        const fd = new FormData()
        if (testPayloadText.trim()) {
          try {
            const fields = JSON.parse(testPayloadText) as Record<string, unknown>
            for (const [k, v] of Object.entries(fields)) {
              if (k === 'file') continue
              if (v !== undefined && v !== null && String(v).trim() !== '') {
                fd.append(k, String(v))
              }
            }
          } catch {
            throw new Error('Form fields payload must be valid JSON.')
          }
        }
        if (testAudioFile) {
          fd.append('file', testAudioFile)
        }
        delete parsedHeaders['Content-Type']
        delete parsedHeaders['content-type']
        init.body = fd
      } else if (currentTestItem.ep.method !== 'GET' && currentTestItem.ep.method !== 'DELETE' && testPayloadText.trim()) {
        init.body = testPayloadText
      }
      const res = await fetch(url, init)
      const latencyMs = Math.round(performance.now() - started)
      const hdrs: Record<string, string> = {}
      res.headers.forEach((v, k) => {
        hdrs[k] = v
      })
      const rawText = await res.text()
      let body = rawText
      try {
        body = JSON.stringify(JSON.parse(rawText), null, 2)
      } catch {
        // leave non-JSON text as-is
      }
      testResult = {
        status: res.status,
        statusText: res.statusText,
        latencyMs,
        headers: hdrs,
        body,
      }
    } catch (err) {
      const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err)
      testError = `${msg} — Could not reach ${currentTestItem?.ep.method || 'GET'} ${testBaseUrl}${testPath}. Check that the backend server is running, CORS allows this origin, and the URL is valid.`
    } finally {
      testLoading = false
    }
  }

  let projectKeys = $state<APIKey[]>([])
  let revealedKeyIds = $state<Record<string, string>>({})
  let visibleKeyIds = $state<Record<string, boolean>>({})
  let copiedKeyId = $state<string | null>(null)

  const scopedProjectKeys = $derived(
    scope.selectedWebsiteId === 'all'
      ? []
      : projectKeys.filter((k) => !k.userId || k.userId === scope.selectedWebsiteId),
  )
  const primaryKey = $derived(
    scopedProjectKeys.find((k) => k.isActive === 1) ?? scopedProjectKeys[0] ?? null,
  )
  const primaryKeyText = $derived(
    scope.selectedWebsiteId === 'all'
      ? 'Select a project to see its API key'
      : primaryKey
      ? visibleKeyIds[primaryKey.id]
        ? revealedKeyIds[primaryKey.id] || primaryKey.keyDisplay || primaryKey.key || ''
        : primaryKey.keyDisplay || '••••••••'
      : 'No API key found for this project',
  )

  async function revealProjectKey(id: string): Promise<string> {
    if (revealedKeyIds[id]) return revealedKeyIds[id]
    const res = await api.revealApiKey(id)
    revealedKeyIds = { ...revealedKeyIds, [id]: res.key }
    return res.key
  }

  async function toggleProjectKey(id: string) {
    if (visibleKeyIds[id]) {
      visibleKeyIds = { ...visibleKeyIds, [id]: false }
      return
    }
    try {
      await revealProjectKey(id)
      visibleKeyIds = { ...visibleKeyIds, [id]: true }
    } catch {
      // The key may be unrecoverable; keep it masked.
    }
  }

  async function copyProjectKey(id: string) {
    try {
      const text = await revealProjectKey(id)
      await navigator.clipboard.writeText(text)
      copiedKeyId = id
      setTimeout(() => (copiedKeyId = null), 1500)
    } catch {
      // Clipboard or reveal unavailable.
    }
  }

  let copied = $state<string | null>(null)
  async function copy(text: string, id: string) {
    try {
      await navigator.clipboard.writeText(text)
      copied = id
      setTimeout(() => (copied = null), 1500)
    } catch {
      // clipboard unavailable — leave the snippet selectable
    }
  }

  let examplesOpen = $state<Record<string, boolean>>({})

  function prettyJson(text: string): string {
    try {
      return JSON.stringify(JSON.parse(text), null, 2)
    } catch {
      return text
    }
  }

  function sampleBody(sample: string): string {
    const idx = sample.indexOf("-d '")
    if (idx === -1) return ''
    const start = idx + 4
    const end = sample.lastIndexOf("'")
    if (end <= start) return ''
    return sample
      .slice(start, end)
      .replace(/\\\n/g, '\n')
      .replace(/\\n/g, '\n')
      .replace(/\\'/g, "'")
  }

  // Docs show the request as JSON instead of curl: method, full URL, headers
  // and (when the endpoint has one) the parsed JSON body.
  function requestJson(ep: Endpoint): string {
    const body = sampleBody(ep.sample)
    const projectId = exampleProject?.id || '<PROJECT_ID>'
    const headers: Record<string, string> = ep.path.startsWith('/api/external/')
      ? { 'X-Website-Id': projectId, 'X-Api-Secret': '<PROJECT_SECRET>' }
      : { Authorization: 'Bearer <API_KEY>' }
    const request: Record<string, unknown> = {
      method: ep.method,
      url: `${base}${ep.path}`,
      headers,
    }
    if (body.trim()) {
      headers['Content-Type'] = 'application/json'
      try {
        request.body = JSON.parse(body)
      } catch {
        request.body = body
      }
    }
    return JSON.stringify(request, null, 2)
  }

</script>

<div class="space-y-5">
  <!-- Top 2 Tabs: project: resell to website | API Endpoints (right) -->
  <div class="flex items-center gap-2 border-b border-border-subtle pb-3">
    <button
      type="button"
      onclick={() => switchTopTab('web')}
      class="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer {activeTopTab === 'web'
        ? 'bg-primary text-white'
        : 'text-text-muted hover:text-text-main hover:bg-surface-2'}"
    >
      <span
        class="inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold {activeTopTab ===
        'web'
          ? 'bg-white/20 text-white'
          : 'bg-surface-2 text-text-muted'}"
      >
        {projectApiCount}
      </span>
      project: dashboard panel
    </button>
    <button
      type="button"
      onclick={() => switchTopTab('endpoints')}
      class="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer {activeTopTab === 'endpoints'
        ? 'bg-primary text-white'
        : 'text-text-muted hover:text-text-main hover:bg-surface-2'}"
    >
      <span
        class="inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold {activeTopTab ===
        'endpoints'
          ? 'bg-white/20 text-white'
          : 'bg-surface-2 text-text-muted'}"
      >
        {endpointsCount}
      </span>
      API Endpoints
    </button>
    <button
      type="button"
      onclick={() => switchTopTab('test')}
      class="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer {activeTopTab === 'test'
        ? 'bg-primary text-white'
        : 'text-text-muted hover:text-text-main hover:bg-surface-2'}"
    >
      <KeyRound class="w-3.5 h-3.5" />
      Test APIs
    </button>
  </div>

  {#if activeTopTab === 'test'}
    <div class="space-y-3">
      <!-- Unified Request Controls Card -->
      <div class="rounded-xl border border-border-subtle bg-surface-1/90 p-3.5 space-y-3">
        <!-- Row 1: Saved API Key + Base URL -->
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <div class="space-y-1">
            <div class="flex items-center justify-between gap-2">
              <label for="docs-test-api-key" class="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                Saved Test API Key
              </label>
              {#if scope.activeWebsite?.id || primaryKey}
                <div class="flex items-center gap-2">
                  <button
                    type="button"
                    onclick={useProjectKeyForTest}
                    class="text-[10px] font-semibold text-primary hover:underline cursor-pointer"
                  >
                    Use Project Key
                  </button>
                  {#if scope.activeWebsite?.id}
                    <button
                      type="button"
                      onclick={regenerateProjectKeyForTest}
                      disabled={regeneratingProjectKey}
                      class="text-[10px] font-semibold text-amber-400 hover:underline cursor-pointer disabled:opacity-50"
                    >
                      {regeneratingProjectKey ? 'Regenerating...' : 'Regenerate'}
                    </button>
                  {/if}
                </div>
              {/if}
            </div>
            <div class="flex items-center gap-1.5">
              <input
                id="docs-test-api-key"
                type={showTestApiKey ? 'text' : 'password'}
                value={testApiKey}
                oninput={(e) => saveTestApiKey((e.currentTarget as HTMLInputElement).value)}
                placeholder="sk-..."
                class="h-9 w-full rounded-lg border border-border-subtle bg-black/30 px-3 font-code text-xs text-text-main placeholder:text-text-muted/50 focus:outline-none focus:border-primary"
              />
              <button
                type="button"
                onclick={() => (showTestApiKey = !showTestApiKey)}
                class="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-lg border border-border-subtle bg-surface-2 text-text-muted hover:text-text-main cursor-pointer"
                title={showTestApiKey ? 'Hide key' : 'Show key'}
              >
                {#if showTestApiKey}<EyeOff class="w-3.5 h-3.5" />{:else}<Eye class="w-3.5 h-3.5" />{/if}
              </button>
            </div>
          </div>
          <div class="space-y-1">
            <label for="docs-test-base-url" class="block text-[10px] font-semibold uppercase tracking-wider text-text-muted">
              Base URL
            </label>
            <input
              id="docs-test-base-url"
              type="text"
              bind:value={testBaseUrl}
              placeholder="http://localhost:20131"
              class="h-9 w-full rounded-lg border border-border-subtle bg-black/30 px-3 font-code text-xs text-text-main placeholder:text-text-muted/50 focus:outline-none focus:border-primary"
            />
          </div>
        </div>

        <!-- Row 2: API Group + [Type] + Endpoint + Send -->
        <div class="grid grid-cols-1 {testSource === 'web' ? 'md:grid-cols-[200px_190px_1fr_auto]' : 'md:grid-cols-[200px_1fr_auto]'} gap-3 items-end">
          <div class="space-y-1">
            <label for="docs-test-source" class="block text-[10px] font-semibold uppercase tracking-wider text-text-muted">
              API Group
            </label>
            <CustomSelect
              id="docs-test-source"
              size="md"
              class="w-full"
              triggerClass="w-full h-9"
              ariaLabel="API Group"
              value={testSource}
              options={testSourceOptions}
              onChange={(val) => {
                testSource = val as 'endpoints' | 'web'
                const first = testEndpointList[0]
                if (first) {
                  selectTestEndpoint(first)
                }
              }}
            />
          </div>
          {#if testSource === 'web'}
            <div class="space-y-1">
              <label for="docs-test-panel-type" class="block text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                Type
              </label>
              <CustomSelect
                id="docs-test-panel-type"
                size="md"
                class="w-full"
                triggerClass="w-full h-9"
                ariaLabel="Type"
                value={panelType}
                options={panelTypeOptions}
                onChange={(val) => {
                  panelType = val as PanelAudience
                  const first = testEndpointList[0]
                  if (first) {
                    selectTestEndpoint(first)
                  }
                }}
              />
            </div>
          {/if}
          <div class="space-y-1">
            <label for="docs-test-endpoint" class="block text-[10px] font-semibold uppercase tracking-wider text-text-muted">
              Endpoint {#if currentTestItem?.ep.label}<span class="font-normal normal-case tracking-normal text-text-subtle">({currentTestItem.ep.label})</span>{/if}
            </label>
            <CustomSelect
              id="docs-test-endpoint"
              size="md"
              class="w-full"
              triggerClass="w-full h-9 font-code"
              ariaLabel="Endpoint"
              minWidth="18rem"
              value={currentTestItem?.key || ''}
              options={testEndpointOptions}
              onChange={(keyVal) => {
                const found = testEndpointList.find((i) => i.key === keyVal)
                if (found) selectTestEndpoint(found)
              }}
            />
          </div>
          <button
            type="button"
            disabled={testLoading || !currentTestItem}
            onclick={runLiveApiTest}
            class="h-9 rounded-lg bg-primary px-5 text-xs font-semibold text-white hover:bg-primary/90 disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            {testLoading ? 'Sending...' : 'Send Request'}
          </button>
        </div>
        <div class="space-y-1">
          <label for="docs-test-path" class="block text-[10px] font-semibold uppercase tracking-wider text-text-muted">
            Request Path (Editable — e.g. replace {'{model_id}'} or {'{project_id}'})
          </label>
          <input
            id="docs-test-path"
            type="text"
            bind:value={testPath}
            placeholder={currentTestItem?.ep.path || '/v1/chat/completions'}
            spellcheck="false"
            class="w-full h-9 rounded-lg border border-border-subtle bg-black/40 px-3 font-code text-xs text-text-main focus:outline-none focus:border-primary"
          />
        </div>
      </div>

      <!-- Request Headers & Payload -->
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div class="rounded-xl border border-border-subtle bg-surface-1/90 p-3 space-y-1.5">
          <p class="text-[10px] font-semibold uppercase tracking-wider text-text-muted">Request Headers (JSON)</p>
          <textarea
            bind:value={testHeadersText}
            rows={5}
            spellcheck="false"
            class="w-full rounded-lg border border-border-subtle bg-black/40 p-2.5 font-code text-[11px] leading-relaxed text-text-main focus:outline-none focus:border-primary"
          ></textarea>
        </div>
        <div class="rounded-xl border border-border-subtle bg-surface-1/90 p-3 space-y-1.5">
          <p class="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
            {isMultipartTestEndpoint ? 'Multipart Form Fields (JSON) + Audio File' : 'Request Payload (JSON)'}
          </p>
          {#if isMultipartTestEndpoint}
            <div class="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-brand-500/40 bg-brand-500/5 px-2.5 py-2 text-[11px]">
              <label class="inline-flex items-center gap-1 rounded-md bg-primary/15 px-2.5 py-1 font-semibold text-primary hover:bg-primary/25 cursor-pointer">
                <span>{testAudioFile ? 'Change Audio File' : 'Upload Audio File'}</span>
                <input
                  type="file"
                  accept="audio/*,.wav,.mp3,.m4a,.ogg,.webm,.flac"
                  class="hidden"
                  onchange={(e) => {
                    const files = (e.currentTarget as HTMLInputElement).files
                    testAudioFile = files && files[0] ? files[0] : null
                  }}
                />
              </label>
              {#if testAudioFile}
                <span class="font-mono text-text-main truncate max-w-[200px]" title={testAudioFile.name}>{testAudioFile.name}</span>
                <span class="text-text-muted">({(testAudioFile.size / 1024).toFixed(1)} KB)</span>
                <button
                  type="button"
                  onclick={() => (testAudioFile = null)}
                  class="ml-auto text-rose-400 hover:underline cursor-pointer"
                >Remove</button>
              {:else}
                <span class="text-text-muted italic">Select a WAV/audio file for field "file"</span>
              {/if}
            </div>
          {/if}
          <textarea
            bind:value={testPayloadText}
            rows={isMultipartTestEndpoint ? 3 : 5}
            spellcheck="false"
            placeholder={currentTestItem?.ep.method === 'GET' ? 'No body for GET request' : '{}'}
            class="w-full rounded-lg border border-border-subtle bg-black/40 p-2.5 font-code text-[11px] leading-relaxed text-text-main focus:outline-none focus:border-primary"
          ></textarea>
        </div>
      </div>

      <!-- Live Response -->
      {#if testError}
        <div class="rounded-xl border border-red-500/40 bg-red-500/10 p-3 font-code text-xs text-red-300">
          Error: {testError}
        </div>
      {/if}
      {#if testResult}
        <div class="rounded-xl border border-border-subtle bg-surface-1/90 p-3.5 space-y-3">
          <div class="flex items-center justify-between gap-3">
            <div class="flex items-center gap-2.5">
              <span
                class="rounded-md px-2 py-0.5 font-code text-[11px] font-bold {testResult.status >= 200 && testResult.status < 300
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-red-500/20 text-red-300'}"
              >
                {testResult.status} {testResult.statusText}
              </span>
              <span class="font-code text-[11px] text-text-muted">{testResult.latencyMs} ms</span>
            </div>
            <div class="flex items-center gap-2">
              <button
                type="button"
                onclick={() => navigator.clipboard.writeText(JSON.stringify(testResult!.headers, null, 2))}
                class="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface-2 px-2 py-1 text-[10px] font-semibold text-text-muted hover:text-text-main cursor-pointer"
              >
                <Copy class="w-3 h-3" /> Copy Headers
              </button>
              <button
                type="button"
                onclick={() => navigator.clipboard.writeText(testResult!.body || '')}
                class="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface-2 px-2 py-1 text-[10px] font-semibold text-text-muted hover:text-text-main cursor-pointer"
              >
                <Copy class="w-3 h-3" /> Copy Body
              </button>
            </div>
          </div>
          <div class="grid grid-cols-1 {testBodyExpanded ? '' : 'lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]'} gap-3">
            {#if !testBodyExpanded}
              <div class="space-y-1.5 min-w-0">
                <p class="text-[10px] font-semibold uppercase tracking-wider text-text-muted">Response Headers</p>
                <pre class="max-h-[420px] overflow-auto rounded-lg border border-border-subtle bg-black/40 p-2.5 font-code text-[11px] leading-relaxed text-text-muted">{JSON.stringify(testResult.headers, null, 2)}</pre>
              </div>
            {/if}
            <div class="space-y-1.5 min-w-0">
              <div class="flex items-center justify-between gap-2">
                <p class="text-[10px] font-semibold uppercase tracking-wider text-text-muted">Response Body</p>
                <button
                  type="button"
                  onclick={() => (testBodyExpanded = !testBodyExpanded)}
                  class="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface-2 px-2 py-0.5 text-[10px] font-semibold text-text-muted hover:text-text-main cursor-pointer"
                  title={testBodyExpanded ? 'Collapse Response Body' : 'Expand Response Body'}
                >
                  {#if testBodyExpanded}
                    <Minimize2 class="w-3 h-3" /> Collapse
                  {:else}
                    <Maximize2 class="w-3 h-3" /> Expand
                  {/if}
                </button>
              </div>
              <pre class="{testBodyExpanded ? 'max-h-[75vh]' : 'max-h-[420px]'} overflow-auto rounded-lg border border-border-subtle bg-black/40 p-2.5 font-code text-[11px] leading-relaxed text-text-main">{testResult.body || '(empty response)'}</pre>
            </div>
          </div>
        </div>
      {/if}
    </div>
  {:else}
  <!-- 2-column layout: Left category sidebar + Right endpoints -->
  <div class="flex flex-col md:flex-row gap-5">
    <aside class="w-full md:w-56 shrink-0 space-y-1">
      {#each activeGroups as group (group.title)}
        {@const isActive = currentGroup?.title === group.title}
        <button
          type="button"
          onclick={() => (selectedCategory = group.title)}
          class="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left text-xs font-medium transition-colors cursor-pointer {isActive
            ? 'bg-primary/10 text-primary'
            : 'text-text-muted hover:bg-surface-2 hover:text-text-main'}"
        >
          <span class="material-symbols-outlined text-[16px] shrink-0">{group.icon}</span>
          <span class="truncate">{group.title}</span>
        </button>
      {/each}
    </aside>

    <div class="flex-1 min-w-0 space-y-4">
      {#if currentGroup}
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 class="text-base font-bold text-text-main flex items-center gap-2">
              <span class="material-symbols-outlined text-[20px] text-primary">{currentGroup.icon}</span>
              <span>{currentGroup.title}</span>
            </h2>
            {#if currentGroup.intro}
              <p class="text-xs text-text-muted mt-0.5">{currentGroup.intro}</p>
            {/if}
          </div>
          {#if activeTopTab === 'web'}
            <div class="flex items-center gap-1 rounded-lg border border-border-subtle bg-surface-2 p-1">
              {#each panelTypeOptions as opt (opt.value)}
                <button
                  type="button"
                  onclick={() => (panelType = opt.value as PanelAudience)}
                  class="px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer {panelType === opt.value
                    ? 'bg-primary text-white'
                    : 'text-text-muted hover:text-text-main hover:bg-surface-3'}"
                >
                  {opt.label}
                </button>
              {/each}
            </div>
          {/if}
        </div>

        {#if activeTopTab === 'endpoints' && currentGroup.title === 'Built-in TTS'}
          <div class="rounded-xl border border-border-subtle bg-surface-1/90 p-4 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2 text-[11px] font-mono">
                <span class="px-2 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/25">Input: $/1M tokens</span>
                <span class="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">Output: $/sec audio</span>
              </div>
              <code class="font-mono text-text-main text-[11px]">spoken-tts-25</code>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[11px]">
              <div class="rounded-lg border border-border-subtle bg-surface-2/40 p-2"><code class="font-mono text-emerald-400 font-bold">200</code> — Audio generated &amp; logged.</div>
              <div class="rounded-lg border border-border-subtle bg-surface-2/40 p-2"><code class="font-mono text-amber-400 font-bold">400</code> — Missing <code class="font-mono">input</code> text.</div>
              <div class="rounded-lg border border-border-subtle bg-surface-2/40 p-2"><code class="font-mono text-rose-400 font-bold">403</code> — Disabled / disallowed language or voice.</div>
              <div class="rounded-lg border border-border-subtle bg-surface-2/40 p-2"><code class="font-mono text-purple-400 font-bold">503</code> — Worker not loaded (toggle ON in Setup).</div>
            </div>
          </div>
        {:else if currentGroup.title === 'Built-in STT'}
          <div class="rounded-xl border border-border-subtle bg-surface-1/90 p-4 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2 text-[11px] font-mono">
                <span class="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">Input: $/sec audio</span>
                <span class="px-2 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/25">Output: $/1M tokens</span>
                <span class="px-2 py-0.5 rounded-full bg-surface-2 text-text-muted border border-border-subtle">Formats: json · verbose_json · text · srt · vtt</span>
              </div>
              <code class="font-mono text-text-main text-[11px]">tinyasr-local</code>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[11px]">
              <div class="rounded-lg border border-border-subtle bg-surface-2/40 p-2"><code class="font-mono text-emerald-400 font-bold">200</code> — Transcript returned with <code class="font-mono">costMicros</code>.</div>
              <div class="rounded-lg border border-border-subtle bg-surface-2/40 p-2"><code class="font-mono text-amber-400 font-bold">400</code> — Missing multipart <code class="font-mono">file</code> field.</div>
              <div class="rounded-lg border border-border-subtle bg-surface-2/40 p-2"><code class="font-mono text-rose-400 font-bold">401/403</code> — Invalid API key or model disabled.</div>
              <div class="rounded-lg border border-border-subtle bg-surface-2/40 p-2"><code class="font-mono text-purple-400 font-bold">503</code> — Engine / <code class="font-mono">silero_vad</code> / pack missing.</div>
            </div>
          </div>
        {/if}

        {#if activeTopTab === 'web' && currentGroup.title === 'Project Connecting'}
          <div class="rounded-xl border border-border-subtle bg-surface p-4 space-y-2.5">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <div class="flex items-center gap-2">
                <KeyRound class="h-4 w-4 text-primary" />
                <span class="text-xs font-semibold text-text-main">Project API key</span>
              </div>
              <span class="text-[10px] font-medium text-text-muted">
                {scope.activeWebsite
                  ? `${scope.activeWebsite.name || scope.activeWebsite.id}`
                  : 'No project selected'}
              </span>
            </div>
            <div class="flex items-center gap-2">
              <code
                class="min-w-0 flex-1 truncate rounded-lg border border-border-subtle bg-black/30 px-3 py-2 font-code text-xs text-brand-300"
              >{projectAuthKeyText}</code>
              <button
                type="button"
                disabled={!projectAuthKey}
                onclick={() => (showProjectAuthKey = !showProjectAuthKey)}
                title={showProjectAuthKey ? 'Hide key' : 'Show key'}
                class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-surface-2 text-text-muted hover:text-text-main disabled:opacity-40 cursor-pointer"
              >
                {#if showProjectAuthKey}
                  <EyeOff class="h-4 w-4" />
                {:else}
                  <Eye class="h-4 w-4" />
                {/if}
              </button>
              <button
                type="button"
                disabled={!projectAuthKey}
                onclick={copyProjectAuthKey}
                title="Copy key"
                class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-surface-2 text-text-muted hover:text-text-main disabled:opacity-40 cursor-pointer"
              >
                {#if copiedProjectAuthKey}
                  <Check class="h-4 w-4 text-emerald-400" />
                {:else}
                  <Copy class="h-4 w-4" />
                {/if}
              </button>
              <button
                type="button"
                disabled={!scope.activeWebsite?.id || regeneratingProjectKey}
                onclick={regenerateProjectKeyForTest}
                title="Regenerate project auth key"
                class="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-2 px-2.5 text-xs font-medium text-amber-400 hover:text-amber-300 disabled:opacity-40 cursor-pointer"
              >
                <RefreshCw class="h-3.5 w-3.5 {regeneratingProjectKey ? 'animate-spin' : ''}" />
                <span>{regeneratingProjectKey ? 'Regenerating...' : 'Regenerate'}</span>
              </button>
            </div>
            <p class="text-[11px] text-text-muted">
              For every request, the API key is required as authentication:
              <code class="font-code text-brand-300">Authorization: Bearer &lt;key&gt;</code>
            </p>
          </div>
        {/if}

        <div class="space-y-3">
          {#each visibleEndpoints as ep (ep.method + ep.path + ep.label)}
            {@const endpointId = ep.method + ep.path + ep.label}
            {@const exampleId = endpointId}
            {@const payloadExample = !['GET', 'DELETE'].includes(ep.method) ? realExample(sampleBody(ep.sample)) : ''}
            {@const responseExample =
              ep.method === 'GET' && ep.path === '/api/users' && latestUsersExample
                ? latestUsersExample
                : ep.method === 'GET' && ep.path === '/api/projects/{project_id}/details' && projectDetailsExample
                ? projectDetailsExample
                : ep.method === 'GET' && ep.path === '/api/users?id={user_id}' && singleUserDetailExample
                ? singleUserDetailExample
                : ep.method === 'GET' && ep.path === '/api/usage/stats' && singleUserStatsExample
                ? singleUserStatsExample
                : ep.method === 'GET' && ep.path === '/api/usage/request-details' && singleUserRequestsExample
                ? singleUserRequestsExample
                : ep.method === 'GET' && ep.path === '/api/users/{user_id}/grants' && singleUserGrantsExample
                ? singleUserGrantsExample
                : realExample(lookupResponseExample(ep.method, ep.path))}
            <div class="rounded-xl border border-border-subtle bg-surface p-4 space-y-2.5">
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <div class="flex items-center gap-2 min-w-0">
                  <span
                    class="px-2 py-0.5 rounded text-[10px] font-bold uppercase {ep.method === 'GET'
                      ? 'bg-emerald-500/15 text-emerald-400'
                      : ep.method === 'DELETE'
                        ? 'bg-red-500/15 text-red-400'
                        : 'bg-blue-500/15 text-blue-400'}"
                  >
                    {ep.method}
                  </span>
                  <code class="text-xs font-code text-text-main truncate">{ep.path}</code>
                </div>
                <span class="text-[11px] font-medium text-text-muted">{ep.label}</span>
              </div>
              {#if ep.description}
                <p class="text-xs text-text-muted">{ep.description}</p>
              {/if}
              <div class="relative">
                <pre class="overflow-x-auto rounded-lg border border-border-subtle bg-black/30 p-3 font-code text-[11px] leading-relaxed text-text-muted">{requestJson(
                  ep,
                )}</pre>
                <div class="absolute top-2 right-2 flex items-center gap-1">
                  <button
                    type="button"
                    onclick={() => copy(requestJson(ep), endpointId)}
                    class="px-2 py-1 rounded text-[10px] font-medium bg-surface-2 text-text-muted hover:text-text-main cursor-pointer"
                  >
                    {copied === endpointId ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
              {#if payloadExample || responseExample}
                <div class="rounded-lg border border-border-subtle overflow-hidden">
                  <button
                    type="button"
                    onclick={() => (examplesOpen[exampleId] = !examplesOpen[exampleId])}
                    class="w-full flex items-center justify-between gap-2 px-3 py-2 bg-surface-2/50 hover:bg-surface-2 text-left cursor-pointer"
                  >
                    <span class="flex items-center gap-1.5 text-[11px] font-semibold text-text-main">
                      <ChevronRight
                        class="h-3.5 w-3.5 transition-transform {examplesOpen[exampleId] ? 'rotate-90' : ''}"
                      />
                      Example
                    </span>
                    <span class="text-[10px] font-medium text-text-muted">
                      {[payloadExample ? 'Payload' : '', responseExample ? 'Response' : '']
                        .filter(Boolean)
                        .join(' + ')}
                    </span>
                  </button>
                  {#if examplesOpen[exampleId]}
                    <div class="divide-y divide-border-subtle border-t border-border-subtle">
                      {#if payloadExample}
                        <div class="p-3 space-y-1.5">
                          <p class="text-[10px] uppercase tracking-wide font-semibold text-text-muted">
                            Request payload
                          </p>
                          <pre
                            class="overflow-x-auto rounded-md bg-black/30 p-2 font-code text-[11px] leading-relaxed text-text-muted">{prettyJson(
                              payloadExample,
                            )}</pre>
                        </div>
                      {/if}
                      {#if responseExample}
                        <div class="p-3 space-y-1.5">
                          <p class="text-[10px] uppercase tracking-wide font-semibold text-text-muted">
                            Response
                          </p>
                          {#if ep.method === 'GET' && ep.path === '/api/users'}
                            <p class="text-[11px] leading-relaxed text-text-muted">
                              Returns users with plan, quota, usage counters and key counts. End users are rows whose email contains @; project rows have no @. The example below shows only the latest 10 users from real syncing data, newest first.
                            </p>
                          {/if}
                          <pre
                            class="overflow-x-auto rounded-md bg-black/30 p-2 font-code text-[11px] leading-relaxed text-text-muted">{prettyJson(
                              responseExample,
                            )}</pre>
                        </div>
                      {/if}
                    </div>
                  {/if}
                </div>
              {/if}
            </div>
          {/each}
        </div>
      {/if}
    </div>
  </div>
  {/if}
</div>
