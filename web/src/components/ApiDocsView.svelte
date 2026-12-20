<script lang="ts">
  // Interactive developer documentation for the gateway — the cheaprouter
  // "API Reference" page. Every path below is a real route registered by
  // internal/handlers/router.go, grouped by what a client uses it for so a
  // website integrating with the gateway can see the whole a-to-z surface.
  import { onMount } from 'svelte'
  import { Check, Copy, Eye, EyeOff, KeyRound } from 'lucide-svelte'
  import { api, type APIKey } from '../api/client'
  import { getWebsiteScope } from '../lib/websiteScope.svelte'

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
  })

  function resolveProjectBase(site: typeof scope.activeWebsite): string | null {
    if (!site) return null
    const candidates = [
      site.subdomain?.trim(),
      site.email && !site.email.includes('@') ? site.email.trim() : '',
      site.name?.trim(),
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
    /** Optional second-level tab inside a group (Users → Details, Usage, …). */
    category?: string
  }

  interface Group {
    title: string
    icon: string
    intro: string
    endpoints: Endpoint[]
  }

  const key = 'sk-...'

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
            'Use this to populate a model picker. Returns active Pipe Models with their custom `id` (customAlias), `customName`, and `contextWindow`. Public: no key required. If you do send a key, the list is scoped to that key\'s assigned plan.',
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

  let activeTopTab = $state<'endpoints' | 'web'>('endpoints')
  let selectedCategory = $state<string>('')

  const webApiGroups: Group[] = $derived([
    {
      title: 'Project Connecting',
      icon: 'link',
      intro:
        'To call these APIs you must send your API key. Use `Authorization: Bearer <key>` for gateway routes, and the project secret as `X-Api-Secret` with `X-Website-Id` for the website external API. Keep the key on your server and never expose it in client-side code.',
      endpoints: [
        {
          method: 'GET',
          path: '/api/external/plans',
          label: 'Verify project connection',
          description:
            'Call this with your project id and project secret to confirm the website is connected before using the rest of the API.',
          sample: `curl ${base}/api/external/plans \\\n  -H "X-Website-Id: PROJECT_ID" \\\n  -H "X-Api-Secret: PROJECT_SECRET"`,
        },
      ],
    },
    {
      title: 'Project Details',
      icon: 'domain',
      intro:
        'Inspect one project: its profile, API keys, plans, limits and usage. Project rows are the users whose email has no @ (website/domain rows).',
      endpoints: [
        {
          method: 'GET',
          path: '/api/users',
          label: 'List projects',
          description: 'Returns every project/website with its plan, limits and usage counters.',
          sample: `curl ${base}/api/users`,
        },
        {
          method: 'POST',
          path: '/api/users',
          label: 'Create project',
          description: 'Creates a project/website tenant and its initial limits.',
          sample: `curl -X POST ${base}/api/users \\\n  -H "Content-Type: application/json" \\\n  -d '{"name":"my-site.com","email":"admin@my-site.com","subdomain":"api.my-site.com","planTier":"free","rpmLimit":60}'`,
        },
        {
          method: 'PUT',
          path: '/api/users',
          label: 'Edit project',
          description:
            'Updates a project by id: name, email, subdomain, plan, expiry, token budget, RPM, allowed models and model limits.',
          sample: `curl -X PUT ${base}/api/users \\\n  -H "Content-Type: application/json" \\\n  -d '{"id":"PROJECT_ID","name":"my-site.com","planTier":"starter","rpmLimit":120}'`,
        },
        {
          method: 'DELETE',
          path: '/api/users?id={project_id}',
          label: 'Delete project',
          description: 'Deletes the project and all of its API keys.',
          sample: `curl -X DELETE "${base}/api/users?id=PROJECT_ID"`,
        },
        {
          method: 'GET',
          path: '/api/keys',
          label: 'Project API keys',
          description:
            'Returns API key rows with masked secrets. Each row carries userId, so filter by the project id to see that project\'s keys.',
          sample: `curl ${base}/api/keys`,
        },
        {
          method: 'GET',
          path: '/api/plans',
          label: 'Project plans',
          description: 'Returns the plans available to projects, with their token, RPM and model rules.',
          sample: `curl ${base}/api/plans`,
        },
        {
          method: 'GET',
          path: '/api/external/plans',
          label: 'Website-scoped plans',
          description:
            'Returns only the plans for the project behind X-Website-Id. Another website\'s plans are never returned.',
          sample: `curl ${base}/api/external/plans \\\n  -H "X-Website-Id: PROJECT_ID" \\\n  -H "X-Api-Secret: PROJECT_SECRET"`,
        },
        {
          method: 'GET',
          path: '/api/usage/dashboard',
          label: 'Project usage',
          description: 'Returns the usage dashboard: requests, tokens, cost and top models.',
          sample: `curl ${base}/api/usage/dashboard`,
        },
      ],
    },
    {
      title: 'Users',
      icon: 'group',
      intro:
        'Everything about the people who use a project: details, edits, usage, API keys, plans and limits. Use the category tabs to jump between them.',
      endpoints: [
        {
          method: 'GET',
          path: '/api/users',
          label: 'List users',
          description:
            'Returns users with plan, quota and usage. End users are rows whose email contains @; project rows have no @.',
          sample: `curl ${base}/api/users`,
          category: 'Details',
        },
        {
          method: 'POST',
          path: '/api/users',
          label: 'Create user',
          description: 'Creates a user with a plan, expiry, token budget, RPM and optional model allow-list.',
          sample: `curl -X POST ${base}/api/users \\\n  -H "Content-Type: application/json" \\\n  -d '{"name":"Ali","email":"ali@example.com","planTier":"free","tokenBudget":1000000,"rpmLimit":30}'`,
          category: 'Details',
        },
        {
          method: 'PUT',
          path: '/api/users',
          label: 'Edit user',
          description:
            'Updates a user by id: email, name, plan, expiry, quota, RPM, ban state, allowed models and model limits.',
          sample: `curl -X PUT ${base}/api/users \\\n  -H "Content-Type: application/json" \\\n  -d '{"id":"USER_ID","planTier":"starter","tokenBudget":5000000,"rpmLimit":60}'`,
          category: 'Details',
        },
        {
          method: 'DELETE',
          path: '/api/users?id={user_id}',
          label: 'Delete user',
          description: 'Deletes the user and every API key that belongs to them.',
          sample: `curl -X DELETE "${base}/api/users?id=USER_ID"`,
          category: 'Details',
        },
        {
          method: 'GET',
          path: '/api/usage/stats',
          label: 'Usage stats',
          description: 'Aggregated requests, tokens and cost for the usage page.',
          sample: `curl ${base}/api/usage/stats`,
          category: 'Usage',
        },
        {
          method: 'GET',
          path: '/api/usage/dashboard',
          label: 'Usage dashboard',
          description: 'Dashboard cards: totals, top models, providers and recent activity.',
          sample: `curl ${base}/api/usage/dashboard`,
          category: 'Usage',
        },
        {
          method: 'GET',
          path: '/api/usage/chart',
          label: 'Usage chart',
          description: 'Time-series data for the usage chart.',
          sample: `curl "${base}/api/usage/chart?range=30d"`,
          category: 'Usage',
        },
        {
          method: 'GET',
          path: '/api/usage/api-keys',
          label: 'Usage by API key',
          description: 'Requests, tokens and cost grouped by API key.',
          sample: `curl ${base}/api/usage/api-keys`,
          category: 'Usage',
        },
        {
          method: 'GET',
          path: '/api/usage/stream',
          label: 'Live usage (SSE)',
          description: 'Server-sent events with live request and token updates.',
          sample: `curl -N ${base}/api/usage/stream`,
          category: 'Usage',
        },
        {
          method: 'GET',
          path: '/api/keys',
          label: 'List API keys',
          description: 'Returns every key with masked secrets, owner, plan and limits.',
          sample: `curl ${base}/api/keys`,
          category: 'API Keys',
        },
        {
          method: 'POST',
          path: '/api/keys',
          label: 'Generate API key',
          description: 'Creates a key for a user. Returns the new secret once, so copy it immediately.',
          sample: `curl -X POST ${base}/api/keys \\\n  -H "Content-Type: application/json" \\\n  -d '{"name":"prod-key","userId":"USER_ID","tokenQuota":5000000}'`,
          category: 'API Keys',
        },
        {
          method: 'GET',
          path: '/api/keys/{key_id}/reveal',
          label: 'Reveal key',
          description: 'Returns the stored secret for the eye/copy action.',
          sample: `curl ${base}/api/keys/KEY_ID/reveal`,
          category: 'API Keys',
        },
        {
          method: 'PUT',
          path: '/api/keys/{key_id}/toggle',
          label: 'Enable / disable key',
          description: 'Flips the active state of a key.',
          sample: `curl -X PUT ${base}/api/keys/KEY_ID/toggle`,
          category: 'API Keys',
        },
        {
          method: 'POST',
          path: '/api/keys/{key_id}/rotate',
          label: 'Rotate key',
          description: 'Generates a new secret for the same key row and returns it once.',
          sample: `curl -X POST ${base}/api/keys/KEY_ID/rotate`,
          category: 'API Keys',
        },
        {
          method: 'GET',
          path: '/api/keys/{key_id}/models',
          label: 'Key model allow-list',
          description: 'Reads the models this key may use. PUT the same path with {"models":[...]} to change it.',
          sample: `curl ${base}/api/keys/KEY_ID/models`,
          category: 'API Keys',
        },
        {
          method: 'PUT',
          path: '/api/keys/{key_id}/policy',
          label: 'Key limits',
          description: 'Updates RPM, concurrency, token quota, context limit, expiry, plan and allowed models.',
          sample: `curl -X PUT ${base}/api/keys/KEY_ID/policy \\\n  -H "Content-Type: application/json" \\\n  -d '{"rateLimitRpm":60,"tokenQuota":5000000,"planId":"PLAN_ID"}'`,
          category: 'API Keys',
        },
        {
          method: 'GET',
          path: '/api/plans',
          label: 'List plans',
          description: 'Returns every plan with its token, RPM and model rules.',
          sample: `curl ${base}/api/plans`,
          category: 'Plans & Limits',
        },
        {
          method: 'POST',
          path: '/api/plans',
          label: 'Create plan',
          description: 'Creates a plan for a project/website.',
          sample: `curl -X POST ${base}/api/plans \\\n  -H "Content-Type: application/json" \\\n  -d '{"name":"Starter","websiteId":"PROJECT_ID","limitTokens":5000000,"rpmLimit":5}'`,
          category: 'Plans & Limits',
        },
        {
          method: 'GET',
          path: '/api/limits',
          label: 'List limits',
          description: 'Returns custom limits and their targets.',
          sample: `curl ${base}/api/limits`,
          category: 'Plans & Limits',
        },
        {
          method: 'POST',
          path: '/api/limits',
          label: 'Create limit',
          description: 'Creates a custom limit with its own error message and targets.',
          sample: `curl -X POST ${base}/api/limits \\\n  -H "Content-Type: application/json" \\\n  -d '{"name":"burst","rpm":120,"message":"Too many requests"}'`,
          category: 'Plans & Limits',
        },
        {
          method: 'GET',
          path: '/api/users/{user_id}/grants',
          label: 'List grants',
          description: 'Temporary model access, bonus tokens and RPM grants for a user.',
          sample: `curl ${base}/api/users/USER_ID/grants`,
          category: 'Plans & Limits',
        },
        {
          method: 'POST',
          path: '/api/users/{user_id}/grants',
          label: 'Create grant',
          description: 'Grants a user extra model access, bonus tokens or RPM for a period.',
          sample: `curl -X POST ${base}/api/users/USER_ID/grants \\\n  -H "Content-Type: application/json" \\\n  -d '{"model":"*","bonusTokens":1000000,"rpmLimit":30,"duration":"30d"}'`,
          category: 'Plans & Limits',
        },
      ],
    },
    {
      title: 'Providers',
      icon: 'dns',
      intro: 'Inspect and manage upstream provider connections.',
      endpoints: [
        {
          method: 'GET',
          path: '/api/providers',
          label: 'List providers',
          description: 'Returns configured provider connections.',
          sample: `curl ${base}/api/providers`,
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
          path: '/api/plans',
          label: 'List plans',
          description:
            'Returns every plan with its full details: websiteId, name, description, period, price (limitMicros), old price, token/RPM/concurrency limits, alert %, hard cutoff, allowedModels, modelRules, offer label, recommended flag, announcement and coupons.',
          sample: `curl ${base}/api/plans`,
        },
        {
          method: 'POST',
          path: '/api/plans',
          label: 'Create plan',
          description:
            'Creates a plan for a project/website, including pricing, limits, allowed models and coupon codes.',
          sample: `curl -X POST ${base}/api/plans \\\n  -H "Content-Type: application/json" \\\n  -d '{
    "websiteId": "PROJECT_ID",
    "name": "Starter",
    "description": "For small apps",
    "period": "monthly",
    "limitMicros": 9000000,
    "oldLimitMicros": 15000000,
    "limitTokens": 5000000,
    "rpmLimit": 60,
    "concurrencyLimit": 5,
    "alertPct": 80,
    "hardCutoff": true,
    "allowedModels": ["gpt-4o-mini", "claude-sonnet-4"],
    "modelRules": [{ "model": "gpt-4o-mini", "rpmLimit": 30, "tokenLimit": 2000000, "period": "monthly" }],
    "offerLabel": "Launch offer",
    "isRecommended": true,
    "couponEnabled": true,
    "coupons": [{ "code": "LAUNCH20", "maxUses": 100, "usedCount": 0, "enabled": true }],
    "announcement": "First month discounted",
    "showAnnouncement": true
  }'`,
        },
        {
          method: 'PUT',
          path: '/api/plans/{plan_id}',
          label: 'Edit plan',
          description:
            'Updates any plan field, including enabling/disabling coupons or changing a coupon code, max uses or active state.',
          sample: `curl -X PUT ${base}/api/plans/PLAN_ID \\\n  -H "Content-Type: application/json" \\\n  -d '{"limitTokens":10000000,"couponEnabled":true,"coupons":[{"code":"LAUNCH20","maxUses":200,"usedCount":3,"enabled":true}]}'`,
        },
        {
          method: 'DELETE',
          path: '/api/plans/{plan_id}',
          label: 'Delete plan',
          description: 'Deletes a plan. Keys that referenced it must be reassigned.',
          sample: `curl -X DELETE ${base}/api/plans/PLAN_ID`,
        },
        {
          method: 'GET',
          path: '/api/plans/{plan_id}/keys',
          label: 'Keys on this plan',
          description: 'Returns the API keys currently assigned to the plan, with masked secrets.',
          sample: `curl ${base}/api/plans/PLAN_ID/keys`,
        },
        {
          method: 'GET',
          path: '/api/external/plans',
          label: 'Website plan list',
          description:
            'The website-facing plan list. Returns only the plans for the project behind X-Website-Id, including prices, limits, models, announcements and coupon metadata. Another website\'s plans are never returned.',
          sample: `curl ${base}/api/external/plans \\\n  -H "X-Website-Id: PROJECT_ID" \\\n  -H "X-Api-Secret: PROJECT_SECRET"`,
        },
        {
          method: 'POST',
          path: '/api/external/plans/redeem-coupon',
          label: 'Redeem coupon',
          description:
            'Validates a coupon code for the authenticated website, increments its used count and assigns the matching plan to the user. Returns the plan, user, remaining uses and the user\'s API keys. Alias: POST /api/external/coupons/redeem.',
          sample: `curl -X POST ${base}/api/external/plans/redeem-coupon \\\n  -H "X-Website-Id: PROJECT_ID" \\\n  -H "X-Api-Secret: PROJECT_SECRET" \\\n  -H "Content-Type: application/json" \\\n  -d '{"couponCode":"LAUNCH20","email":"ali@example.com","websiteId":"PROJECT_ID"}'`,
        },
      ],
    },
  ])

  const activeGroups = $derived(activeTopTab === 'endpoints' ? groups : webApiGroups)
  const currentGroup = $derived(
    activeGroups.find((g) => g.title === selectedCategory) ?? activeGroups[0]
  )

  const USER_API_CATEGORIES = ['Details', 'Usage', 'API Keys', 'Plans & Limits'] as const
  let userApiCategory = $state<string>('Details')
  const visibleEndpoints = $derived(
    currentGroup?.title === 'Users'
      ? currentGroup.endpoints.filter((ep) => !ep.category || ep.category === userApiCategory)
      : currentGroup?.endpoints ?? [],
  )

  function switchTopTab(tab: 'endpoints' | 'web') {
    activeTopTab = tab
    selectedCategory = (tab === 'endpoints' ? groups : webApiGroups)[0]?.title ?? ''
    if (tab === 'web') userApiCategory = 'Details'
  }

  let projectKeys = $state<APIKey[]>([])
  let revealedKeyIds = $state<Record<string, string>>({})
  let visibleKeyIds = $state<Record<string, boolean>>({})
  let copiedKeyId = $state<string | null>(null)

  const scopedProjectKeys = $derived(
    scope.selectedWebsiteId === 'all'
      ? projectKeys
      : projectKeys.filter((k) => !k.userId || k.userId === scope.selectedWebsiteId),
  )
  const primaryKey = $derived(
    scopedProjectKeys.find((k) => k.isActive === 1) ?? scopedProjectKeys[0] ?? null,
  )
  const primaryKeyText = $derived(
    primaryKey
      ? visibleKeyIds[primaryKey.id]
        ? revealedKeyIds[primaryKey.id] || primaryKey.keyDisplay || primaryKey.key || ''
        : primaryKey.keyDisplay || '••••••••'
      : 'No API key found',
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
</script>

<div class="space-y-5">
  <!-- Top 2 Tabs: API Endpoints | project: resell to website -->
  <div class="flex items-center gap-2 border-b border-border-subtle pb-3">
    <button
      type="button"
      onclick={() => switchTopTab('endpoints')}
      class="px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer {activeTopTab === 'endpoints'
        ? 'bg-primary text-white'
        : 'text-text-muted hover:text-text-main hover:bg-surface-2'}"
    >
      API Endpoints
    </button>
    <button
      type="button"
      onclick={() => switchTopTab('web')}
      class="px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer {activeTopTab === 'web'
        ? 'bg-primary text-white'
        : 'text-text-muted hover:text-text-main hover:bg-surface-2'}"
    >
      project: resell to website
    </button>
  </div>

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
        <div>
          <h2 class="text-base font-bold text-text-main flex items-center gap-2">
            <span class="material-symbols-outlined text-[20px] text-primary">{currentGroup.icon}</span>
            <span>{currentGroup.title}</span>
          </h2>
          <p class="text-xs text-text-muted mt-0.5">{currentGroup.intro}</p>
        </div>

        {#if activeTopTab === 'web' && currentGroup.title === 'Project Connecting'}
          <div class="rounded-xl border border-border-subtle bg-surface p-4 space-y-2.5">
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <div class="flex items-center gap-2">
                <KeyRound class="h-4 w-4 text-primary" />
                <span class="text-xs font-semibold text-text-main">API key</span>
              </div>
              <span class="text-[10px] font-medium text-text-muted">
                {scope.selectedWebsiteId === 'all' ? 'All projects' : 'Selected project'}
              </span>
            </div>
            <div class="flex items-center gap-2">
              <code
                class="min-w-0 flex-1 truncate rounded-lg border border-border-subtle bg-black/30 px-3 py-2 font-code text-xs text-brand-300"
              >{primaryKeyText}</code>
              <button
                type="button"
                disabled={!primaryKey}
                onclick={() => primaryKey && toggleProjectKey(primaryKey.id)}
                title={primaryKey && visibleKeyIds[primaryKey.id] ? 'Hide key' : 'Show key'}
                class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-surface-2 text-text-muted hover:text-text-main disabled:opacity-40 cursor-pointer"
              >
                {#if primaryKey && visibleKeyIds[primaryKey.id]}
                  <EyeOff class="h-4 w-4" />
                {:else}
                  <Eye class="h-4 w-4" />
                {/if}
              </button>
              <button
                type="button"
                disabled={!primaryKey}
                onclick={() => primaryKey && copyProjectKey(primaryKey.id)}
                title="Copy key"
                class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-surface-2 text-text-muted hover:text-text-main disabled:opacity-40 cursor-pointer"
              >
                {#if primaryKey && copiedKeyId === primaryKey.id}
                  <Check class="h-4 w-4 text-emerald-400" />
                {:else}
                  <Copy class="h-4 w-4" />
                {/if}
              </button>
            </div>
            <p class="text-[11px] text-text-muted">
              Click the eye to reveal the key, or copy it directly.
            </p>
          </div>
        {/if}

        {#if currentGroup.title === 'Users'}
          <div class="flex flex-wrap items-center gap-1.5">
            {#each USER_API_CATEGORIES as category (category)}
              <button
                type="button"
                onclick={() => (userApiCategory = category)}
                class="px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer {userApiCategory === category
                  ? 'bg-primary/10 text-primary'
                  : 'text-text-muted hover:bg-surface-2 hover:text-text-main'}"
              >
                {category}
              </button>
            {/each}
          </div>
        {/if}

        <div class="space-y-3">
          {#each visibleEndpoints as ep (ep.path + ep.method)}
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
              <p class="text-xs text-text-muted">{ep.description}</p>
              <div class="relative">
                <pre class="overflow-x-auto rounded-lg border border-border-subtle bg-black/30 p-3 font-code text-[11px] leading-relaxed text-text-muted">{ep.sample}</pre>
                <button
                  type="button"
                  onclick={() => copy(ep.sample, ep.path + ep.method)}
                  class="absolute top-2 right-2 px-2 py-1 rounded text-[10px] font-medium bg-surface-2 text-text-muted hover:text-text-main cursor-pointer"
                >
                  {copied === ep.path + ep.method ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          {/each}
        </div>
      {/if}
    </div>
  </div>
</div>
