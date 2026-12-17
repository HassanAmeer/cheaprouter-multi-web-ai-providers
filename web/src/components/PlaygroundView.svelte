<script lang="ts">
  import { getWebsiteScope } from '../lib/websiteScope.svelte'
  import { api } from '../api/client'

  // Playground — a live testbench against the gateway's own /v1 lane.
  // Auth: a client API key (the same keys the API Keys page mints). The key is
  // persisted in this browser's localStorage only; it never leaves the machine.
  interface ChatMessage {
    role: 'user' | 'assistant'
    content: string
    pending?: boolean
    error?: boolean
  }

  interface ProviderOption {
    id: string
    name: string
  }

  interface ConnectionItem {
    provider?: string
    isActive?: boolean
    testStatus?: string
  }

  interface Props {
    connections?: ConnectionItem[]
  }

  let { connections = [] }: Props = $props()

  const storedKey = typeof localStorage !== 'undefined' ? (localStorage.getItem('cheaprouter_key') ?? '') : ''
  const storedProvider = typeof localStorage !== 'undefined' ? (localStorage.getItem('cheaprouter_playground_provider') ?? '') : ''

  let catalogProviders = $state<ProviderOption[]>([])
  let provider = $state(storedProvider)
  let apiKey = $state(storedKey)
  let models = $state<string[]>([])
  let model = $state('')
  let capability = $state<
    'text' | 'code' | 'vision' | 'image' | 'audio' | 'video' | 'tts' | 'stt' | 'reasoning' | 'search' | 'embedded' | 'jailbreak'
  >('text')
  let modelsLoading = $state(false)
  let modelsError = $state<string | null>(null)
  let openMenu = $state<'provider' | 'model' | null>(null)

  const CAPABILITIES = [
    { id: 'text', label: 'Text', icon: 'chat' },
    { id: 'code', label: 'Code', icon: 'code' },
    { id: 'vision', label: 'Vision', icon: 'visibility' },
    { id: 'image', label: 'Image', icon: 'image' },
    { id: 'audio', label: 'Audio', icon: 'graphic_eq' },
    { id: 'video', label: 'Video', icon: 'videocam' },
    { id: 'tts', label: 'TTS', icon: 'record_voice_over' },
    { id: 'stt', label: 'STT', icon: 'mic' },
    { id: 'reasoning', label: 'Reasoning', icon: 'psychology' },
    { id: 'search', label: 'Search', icon: 'travel_explore' },
    { id: 'embedded', label: 'Embedded', icon: 'data_array' },
    { id: 'jailbreak', label: 'Jailbreak', icon: 'lock_open' },
  ] as const

  const selectedProviderLabel = $derived(
    providers.length === 0
      ? 'No connected providers'
      : (providers.find((p) => p.id === provider)?.name ?? 'Select provider…')
  )

  $effect(() => {
    if (providers.length > 0 && !providers.some((p) => p.id === provider)) {
      provider = providers[0].id
      saveProvider()
    }
  })

  const scope = getWebsiteScope()
  let fetchedConnections = $state<ConnectionItem[]>([])
  const effectiveConnections = $derived(connections.length > 0 ? connections : fetchedConnections)

  $effect(() => {
    if (connections.length === 0) {
      api.getConnections()
        .then((res) => {
          if (Array.isArray(res)) fetchedConnections = res
        })
        .catch(() => {})
    }
  })

  const providers = $derived.by(() => {
    const connectedIds = new Set(
      effectiveConnections
        .filter((c) => c?.provider && c.isActive !== false && (c as { isActive?: unknown }).isActive !== 0)
        .map((c) => c.provider as string)
    )
    const projectId = scope.selectedWebsiteId
    let allowedSet: Set<string> | null = null
    if (projectId && typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(`cheaprouter_project_providers_${projectId}`)
        if (raw) {
          const parsed = JSON.parse(raw)
          if (Array.isArray(parsed) && parsed.length > 0) {
            allowedSet = new Set(parsed)
          }
        }
      } catch {
        // ignore
      }
    }
    const nameById = new Map(catalogProviders.map((p) => [p.id, p.name]))
    return Array.from(connectedIds)
      .filter((id) => !allowedSet || allowedSet.has(id))
      .map((id) => ({ id, name: nameById.get(id) ?? id }))
      .sort((a, b) => a.name.localeCompare(b.name))
  })

  const filteredModels = $derived(
    provider === 'all' ? models : models.filter((id) => id.startsWith(`${provider}/`))
  )

  $effect(() => {
    fetch('/api/providers/catalog')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const list = Array.isArray(data) ? data : (data?.providers ?? [])
        catalogProviders = list
          .filter((p: { id?: string; name?: string }) => p?.id)
          .map((p: { id: string; name?: string }) => ({ id: p.id, name: p.name || p.id }))
      })
      .catch(() => {
        catalogProviders = []
      })
  })

  function saveProvider() {
    try {
      localStorage.setItem('cheaprouter_playground_provider', provider)
    } catch {
      // storage unavailable
    }
    if (filteredModels.length > 0 && !filteredModels.includes(model)) {
      model = filteredModels[0]
    }
  }

  let input = $state('')
  let messages = $state<ChatMessage[]>([])
  let sending = $state(false)
  let lastLatencyMs = $state<number | null>(null)
  let lastUsage = $state<{ prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } | null>(null)

  const canSend = $derived(!!model && input.trim().length > 0 && !sending)

  async function fetchModels() {
    const key = apiKey.trim()
    if (!key) {
      modelsError = 'Enter a client API key first'
      return
    }
    modelsLoading = true
    modelsError = null
    try {
      const res = await fetch('/v1/models', { headers: { Authorization: `Bearer ${key}` } })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error?.message || `HTTP ${res.status}`)
      const ids: string[] = (body?.data ?? []).map((m: { id: string }) => m.id).filter(Boolean)
      models = ids
      if (ids.length > 0 && !ids.includes(model)) {
        model = ids.includes('anthropic/claude-opus-4') ? 'anthropic/claude-opus-4' : ids[0]
      }
    } catch (err) {
      modelsError = err instanceof Error ? err.message : String(err)
      models = []
    } finally {
      modelsLoading = false
    }
  }

  function saveKey() {
    try {
      localStorage.setItem('cheaprouter_key', apiKey.trim())
    } catch {
      // storage unavailable — the key still works for this session
    }
  }

  async function send() {
    const text = input.trim()
    if (!canSend || !text) return
    saveKey()
    const key = apiKey.trim()
    const history = messages.filter((m) => !m.pending && !m.error).map((m) => ({ role: m.role, content: m.content }))
    messages = [...messages, { role: 'user', content: text }, { role: 'assistant', content: '', pending: true }]
    input = ''
    sending = true
    const started = performance.now()
    try {
      const res = await fetch('/v1/chat/completions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages: [...history, { role: 'user', content: text }] }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error?.message || `HTTP ${res.status}`)
      const reply: string = body?.choices?.[0]?.message?.content ?? '(empty response)'
      lastUsage = body?.usage ?? null
      lastLatencyMs = Math.round(performance.now() - started)
      messages = messages.map((m) => (m.pending ? { role: 'assistant' as const, content: reply } : m))
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      messages = messages.map((m) => (m.pending ? { role: 'assistant' as const, content: `Error: ${msg}`, error: true } : m))
    } finally {
      sending = false
    }
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void send()
    }
  }

  function clearChat() {
    messages = []
    lastUsage = null
    lastLatencyMs = null
  }
</script>

<div class="flex h-[calc(100vh-7rem)] flex-col-reverse gap-4 lg:flex-row">
  <!-- Transcript (Left) -->
  <div class="flex min-h-0 flex-1 flex-col rounded-[10px] border border-border bg-surface">
    <div class="flex-1 space-y-3 overflow-y-auto p-4">
      {#if messages.length === 0}
        <div class="flex h-full flex-col items-center justify-center gap-2 text-center">
          <span class="material-symbols-outlined text-[36px] text-text-subtle">forum</span>
          <p class="text-sm text-text-subtle">Ask the gateway anything. Responses come from whatever lane you pick.</p>
        </div>
      {:else}
        {#each messages as message, i (i)}
          <div class="flex {message.role === 'user' ? 'justify-end' : 'justify-start'}">
            <div
              class="max-w-[85%] whitespace-pre-wrap rounded-[14px] px-4 py-2 text-sm leading-relaxed {message.role === 'user'
                ? 'bg-brand-500/15 text-text-main'
                : message.error
                  ? 'border border-red-500/30 bg-red-500/10 text-red-300'
                  : 'bg-surface-2 text-text-main'}"
            >{#if message.pending}<span class="animate-pulse text-text-muted">Thinking…</span>{:else}{message.content}{/if}</div>
          </div>
        {/each}
      {/if}
    </div>
    <div class="border-t border-border-subtle p-3">
      <div class="flex items-end gap-2">
        <textarea
          bind:value={input}
          onkeydown={onKeydown}
          rows="2"
          placeholder="Type a prompt… (Enter to send, Shift+Enter for a new line)"
          class="max-h-48 min-h-[2.75rem] flex-1 resize-y rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-sm text-text-main placeholder:text-text-subtle focus:outline-none focus:ring-1 focus:ring-brand-500/20"
        ></textarea>
        <button
          type="button"
          onclick={() => void send()}
          disabled={!canSend}
          class="inline-flex h-11 items-center gap-1.5 rounded-[10px] bg-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-40"
        >
          {sending ? 'Sending…' : 'Send'}
          <span class="material-symbols-outlined text-[18px]">send</span>
        </button>
      </div>
    </div>
  </div>

  <!-- Right Sidebar Controls -->
  <aside class="w-full shrink-0 space-y-4 rounded-[10px] border border-border bg-surface p-4 lg:w-80 lg:overflow-y-auto">
    <div class="relative space-y-1.5">
      <span class="block text-[10px] font-semibold uppercase tracking-wide text-text-subtle">Provider</span>
      <button
        type="button"
        onclick={() => (openMenu = openMenu === 'provider' ? null : 'provider')}
        class="flex w-full items-center justify-between gap-2 rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-left text-xs text-text-main transition-colors hover:border-brand-500/50 focus:outline-none focus:ring-1 focus:ring-brand-500/20"
      >
        <span class="truncate font-medium">{selectedProviderLabel}</span>
        <span class="material-symbols-outlined text-[16px] text-text-muted transition-transform {openMenu === 'provider' ? 'rotate-180' : ''}">expand_more</span>
      </button>
      {#if openMenu === 'provider'}
        <div class="absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-[10px] border border-border bg-surface-2 p-1 shadow-[var(--shadow-elev)]">
          {#if providers.length === 0}
            <div class="px-2.5 py-2 text-[11px] text-text-subtle">No connected providers found</div>
          {:else}
            {#each providers as p (p.id)}
              <button
                type="button"
                onclick={() => {
                  provider = p.id
                  saveProvider()
                  openMenu = null
                }}
                class="flex w-full items-center justify-between rounded-[8px] px-2.5 py-1.5 text-left text-xs transition-colors {provider === p.id ? 'bg-brand-500/15 font-semibold text-brand-500' : 'text-text-main hover:bg-surface-3'}"
              >
                <span class="truncate">{p.name} <span class="text-text-subtle">({p.id})</span></span>
                {#if provider === p.id}<span class="material-symbols-outlined text-[15px]">check</span>{/if}
              </button>
            {/each}
          {/if}
        </div>
      {/if}
    </div>

    <label class="block space-y-1.5">
      <span class="text-[10px] font-semibold uppercase tracking-wide text-text-subtle">Client API key</span>
      <input
        type="password"
        bind:value={apiKey}
        onchange={saveKey}
        placeholder="sk-..."
        autocomplete="off"
        class="w-full rounded-[10px] border border-border bg-surface-2 px-3 py-2 font-code text-sm text-text-main placeholder:text-text-subtle focus:outline-none focus:ring-1 focus:ring-brand-500/20"
      />
    </label>

    <div class="relative space-y-1.5">
      <div class="flex items-center justify-between gap-2">
        <span class="text-[10px] font-semibold uppercase tracking-wide text-text-subtle">Model</span>
        <button
          type="button"
          onclick={fetchModels}
          disabled={modelsLoading}
          class="inline-flex items-center gap-1 rounded-[8px] border border-border bg-surface-2 px-2 py-1 text-[11px] font-semibold text-text-muted transition-colors hover:text-text-main disabled:opacity-50"
        >
          <span class="material-symbols-outlined text-[14px] {modelsLoading ? 'animate-spin' : ''}">{modelsLoading ? 'progress_activity' : 'sync'}</span>
          {modelsLoading ? 'Loading…' : filteredModels.length > 0 ? `${filteredModels.length} models` : 'Fetch models'}
        </button>
      </div>
      {#if modelsError}
        <p class="text-[11px] text-red-400">{modelsError}</p>
      {/if}
      <button
        type="button"
        onclick={() => (openMenu = openMenu === 'model' ? null : 'model')}
        class="flex w-full items-center justify-between gap-2 rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-left font-code text-xs text-text-main transition-colors hover:border-brand-500/50 focus:outline-none focus:ring-1 focus:ring-brand-500/20"
      >
        <span class="truncate">{model || 'Select model…'}</span>
        <span class="material-symbols-outlined text-[16px] text-text-muted transition-transform {openMenu === 'model' ? 'rotate-180' : ''}">expand_more</span>
      </button>
      {#if openMenu === 'model'}
        <div class="absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-[10px] border border-border bg-surface-2 p-1 shadow-[var(--shadow-elev)]">
          {#if filteredModels.length === 0}
            <div class="space-y-1.5 p-2">
              <p class="text-[11px] text-text-subtle">Enter API key and click <strong>Fetch models</strong>, or type a model ID:</p>
              <input
                type="text"
                bind:value={model}
                placeholder={provider ? `${provider}/model-id` : 'provider/model'}
                class="w-full rounded-[8px] border border-border bg-surface px-2.5 py-1.5 font-code text-xs text-text-main placeholder:text-text-subtle focus:outline-none focus:ring-1 focus:ring-brand-500/20"
              />
            </div>
          {:else}
            {#each filteredModels as id (id)}
              <button
                type="button"
                onclick={() => {
                  model = id
                  openMenu = null
                }}
                class="flex w-full items-center justify-between rounded-[8px] px-2.5 py-1.5 text-left font-code text-xs transition-colors {model === id ? 'bg-brand-500/15 font-semibold text-brand-500' : 'text-text-main hover:bg-surface-3'}"
              >
                <span class="truncate">{id}</span>
                {#if model === id}<span class="material-symbols-outlined text-[15px]">check</span>{/if}
              </button>
            {/each}
          {/if}
        </div>
      {/if}
    </div>

    <div class="space-y-1.5">
      <span class="block text-[10px] font-semibold uppercase tracking-wide text-text-subtle">Capabilities</span>
      <div class="grid grid-cols-2 gap-1.5">
        {#each CAPABILITIES as cap (cap.id)}
          <button
            type="button"
            onclick={() => (capability = cap.id)}
            class="flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-left text-[11px] font-medium transition-colors {capability === cap.id
              ? 'border-brand-500 bg-brand-500/15 text-brand-500'
              : 'border-border bg-surface-2 text-text-muted hover:border-border-subtle hover:text-text-main'}"
          >
            <span class="material-symbols-outlined text-[14px]">{cap.icon}</span>
            <span class="truncate">{cap.label}</span>
          </button>
        {/each}
      </div>
    </div>

    <div class="rounded-[10px] border border-border-subtle bg-surface-2/50 p-3 text-[11px] text-text-subtle">
      <div class="flex items-center gap-1.5 font-semibold uppercase tracking-wide text-text-muted">
        <span class="material-symbols-outlined text-[14px] text-brand-500">bolt</span>
        Notes
      </div>
      <ul class="mt-1.5 list-disc space-y-1 pl-4">
        <li>Combo names route through the combo strategy (fallback / round-robin / fusion).</li>
        <li>Non-streaming — the full response is shown at once.</li>
      </ul>
      {#if lastLatencyMs !== null}
        <div class="mt-2 border-t border-border-subtle pt-2 font-code text-[11px] text-text-muted">
          {lastLatencyMs} ms{lastUsage?.total_tokens ? ` · ${lastUsage.total_tokens} tokens` : ''}
        </div>
      {/if}
    </div>

    {#if messages.length > 0}
      <button type="button" onclick={clearChat} class="text-[11px] font-semibold text-text-muted underline underline-offset-2 hover:text-text-main">
        Clear conversation
      </button>
    {/if}
  </aside>
</div>
