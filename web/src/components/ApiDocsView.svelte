<script lang="ts">
  // Interactive developer documentation for the gateway — the cheaprouter
  // "API Reference" page. Every path below is a real route registered by
  // internal/handlers/router.go, grouped by what a client uses it for so a
  // website integrating with the gateway can see the whole a-to-z surface.
  import { onMount } from 'svelte'
  import { getWebsiteScope } from '../lib/websiteScope.svelte'

  const scope = getWebsiteScope()

  onMount(() => {
    if (scope.websites.length === 0) {
      void scope.loadWebsites()
    }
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
    method: 'GET' | 'POST' | 'DELETE'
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

  const groups: Group[] = $derived([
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
    {
      title: 'Models Catalog',
      icon: 'inventory_2',
      intro: 'Discover what the gateway exposes before a call.',
      endpoints: [
        {
          method: 'GET',
          path: '/v1/models',
          label: 'List models',
          description:
            'Use this to populate a model picker. Returns active Pipe Models with their custom `id` (customAlias), `customName`, and `contextWindow`, automatically scoped to the API key\'s assigned plan.',
          sample: `curl ${base}/v1/models -H "Authorization: Bearer ${key}"`,
        },
        {
          method: 'GET',
          path: '/v1/models/{model_id}',
          label: 'Model details',
          description: 'Use this to fetch one model\'s metadata (context, pricing, lanes).',
          sample: `curl ${base}/v1/models/gpt-4o -H "Authorization: Bearer ${key}"`,
        },
      ],
    },
  ])

  // The reseller flow: an operator creates a "website" tenant on the Users
  // page, gets a scoped sk-site key, and that website calls /v1/* with it.
  // The gateway enforces allowed models, RPM and token budget per tenant.
  const onboarding = [
    {
      step: '1',
      title: 'Create the website (admin)',
      text: 'In the dashboard open Users and add a website: email, name, plan, `allowedModels` (comma-separated), `rpmLimit` and `tokenBudget`. The gateway mints an `sk-site-...` key for it.',
    },
    {
      step: '2',
      title: 'Hand the key to the website',
      text: 'Give the site its `sk-site-...` key. That site sends it as `Authorization: Bearer sk-site-...` on every `/v1/*` call — never the dashboard cookie.',
    },
    {
      step: '3',
      title: 'Call any /v1 endpoint',
      text: 'The website uses the exact same endpoints documented above (chat, embeddings, images, audio, video…). Routing, provider fallback and combos are transparent.',
    },
    {
      step: '4',
      title: 'Scoping is enforced',
      text: 'Requests for a model outside `allowedModels` are rejected with `permission_error`; RPM and token budget are enforced per site and usage is recorded against it.',
    },
  ]

  const notes = [
    {
      icon: 'key',
      title: 'Auth & API-Key Resolution',
      text: 'Send `Authorization: Bearer <key>`. Project, plan, allowed models, RPM limits (`429 rate_limit_error`), and token budgets are resolved automatically from the API key—never pass `project` or `plan` maps in the payload.',
    },
    {
      icon: 'route',
      title: 'Pipe Models & Routing',
      text: '`model` accepts any Pipe Model custom ID/alias (e.g. `deepseek-free`, `glm-flash`), `provider/model`, or a combo name (e.g. `smart-coding-combo`). Updates in Pipe Models sync automatically across Plans and Playground.',
    },
    {
      icon: 'bolt',
      title: 'Upstream Debug Headers',
      text: 'Gateway responses include `X-Provider`, `X-Plan`, `X-Upstream-Url`, `X-Upstream-Model`, `X-Upstream-Headers`, `X-Upstream-Payload`, and `X-Upstream-Config`.',
    },
    {
      icon: 'shield',
      title: 'Status Codes & Branded Errors',
      text: 'Plans & limits support custom error messages for `400`, `401`, `402`, `403`, `404`, `408`, `422`, `429`, `500`, `502`, `503`, and `504` using your project title as the brand. Leave a status message empty to pass through the original error.',
    },
  ]

  let activeTopTab = $state<'endpoints' | 'web'>('endpoints')
  let selectedCategory = $state<string>('')

  const webApiGroups: Group[] = $derived([
    {
      title: 'Projects & Users',
      icon: 'domain',
      intro: 'Manage project/website tenants and their limits.',
      endpoints: [
        {
          method: 'GET',
          path: '/api/users',
          label: 'List projects',
          description: 'Returns all configured projects/websites.',
          sample: `curl ${base}/api/users`,
        },
        {
          method: 'POST',
          path: '/api/users',
          label: 'Create project',
          description: 'Creates a new project/website tenant.',
          sample: `curl -X POST ${base}/api/users \\\n  -H "Content-Type: application/json" \\\n  -d '{"name":"my-site.com","email":"admin@my-site.com"}'`,
        },
      ],
    },
    {
      title: 'API Keys',
      icon: 'key',
      intro: 'Create and manage API keys for projects.',
      endpoints: [
        {
          method: 'GET',
          path: '/api/keys',
          label: 'List API keys',
          description: 'Returns all gateway API keys.',
          sample: `curl ${base}/api/keys`,
        },
        {
          method: 'POST',
          path: '/api/keys',
          label: 'Create API key',
          description: 'Generates a new API key.',
          sample: `curl -X POST ${base}/api/keys \\\n  -H "Content-Type: application/json" \\\n  -d '{"name":"prod-key"}'`,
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
  ])

  const activeGroups = $derived(activeTopTab === 'endpoints' ? groups : webApiGroups)
  const currentGroup = $derived(
    activeGroups.find((g) => g.title === selectedCategory) ?? activeGroups[0]
  )

  function switchTopTab(tab: 'endpoints' | 'web') {
    activeTopTab = tab
    selectedCategory = (tab === 'endpoints' ? groups : webApiGroups)[0]?.title ?? ''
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
  <!-- Top 2 Tabs: API Endpoints | Web API -->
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
      Web API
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

        <div class="space-y-3">
          {#each currentGroup.endpoints as ep (ep.path + ep.method)}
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
