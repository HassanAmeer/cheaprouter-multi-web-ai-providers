<script lang="ts">
  import { AlertCircle, Check, Copy, Key, Plus, Trash2, X } from 'lucide-svelte'
  import { api, type APIKey, type ResellerUser } from '../../api/client'
  import { notifications } from '../../lib/notifications'

  interface Props {
    user: ResellerUser | null
    isOpen: boolean
    onClose: () => void
    onChanged?: () => void | Promise<void>
  }

  let { user, isOpen, onClose, onChanged }: Props = $props()

  let userApiKeys = $state<APIKey[]>([])
  let loading = $state(false)
  let errorMsg = $state<string | null>(null)
  let newKeyExpiry = $state('')
  let creating = $state(false)
  let deletingId = $state<string | null>(null)
  let apiKeyExpiries = $state<Record<string, string>>({})
  let copiedId = $state<string | null>(null)

  const useCaseApis = [
    { icon: 'chat', use: 'Chat / text generation', method: 'POST', path: '/v1/chat/completions', body: '{"model":"anthropic/claude-opus-4","messages":[{"role":"user","content":"hi"}]}' },
    { icon: 'psychology', use: 'Reasoning (Anthropic)', method: 'POST', path: '/v1/messages', body: '{"model":"anthropic/claude-opus-4","max_tokens":1024,"messages":[{"role":"user","content":"hi"}]}' },
    { icon: 'image', use: 'Image generation', method: 'POST', path: '/v1/images/generations', body: '{"model":"antigravity/gemini-3.1-flash-image","prompt":"a red panda astronaut"}' },
    { icon: 'mic', use: 'Speech to text', method: 'POST', path: '/v1/audio/transcriptions', body: '{"model":"whisper-1","file":"@audio.mp3"}' },
    { icon: 'graphic_eq', use: 'Text to speech', method: 'POST', path: '/v1/audio/speech', body: '{"model":"edge-tts/tts-1","input":"hello","voice":"en-US-GuyNeural"}' },
    { icon: 'data_object', use: 'Embeddings / vector search', method: 'POST', path: '/v1/embeddings', body: '{"model":"google/text-embedding-004","input":"hello world"}' },
    { icon: 'list', use: 'List available models', method: 'GET', path: '/v1/models', body: '' },
  ]

  function useCaseCurl(keyVal: string, item: (typeof useCaseApis)[number]): string {
    const base = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:20130'
    const parts = [`curl ${base}${item.path}`, `  -H "Authorization: Bearer ${keyVal}"`]
    if (item.body) {
      parts.push(`  -H "Content-Type: application/json"`, `  -d '${item.body}'`)
    }
    return parts.join(' \\\n')
  }

  async function loadKeys(userId: string) {
    loading = true
    errorMsg = null
    try {
      const [allKeys, settings] = await Promise.all([
        api.getApiKeys(),
        api.getSettings().catch(() => null),
      ])
      userApiKeys = (allKeys || []).filter((k) => k.userId === userId)
      const expiriesSetting = (settings as Record<string, unknown> | null)?.apiKeyExpiries
      if (expiriesSetting && typeof expiriesSetting === 'object') {
        apiKeyExpiries = { ...(expiriesSetting as Record<string, string>) }
      }
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : 'Failed to load API keys'
      userApiKeys = []
    } finally {
      loading = false
    }
  }

  $effect(() => {
    if (isOpen && user) {
      newKeyExpiry = ''
      loadKeys(user.id)
    } else if (!isOpen) {
      userApiKeys = []
      errorMsg = null
    }
  })

  function getKeyExpiry(k: APIKey): string {
    return apiKeyExpiries[k.id] || (k.expiresAt ? k.expiresAt.slice(0, 10) : '')
  }

  function isKeyExpired(k: APIKey): boolean {
    const exp = getKeyExpiry(k)
    if (!exp) return false
    const today = new Date().toISOString().slice(0, 10)
    return exp < today
  }

  async function handleUpdateKeyExpiry(keyId: string, expiry: string) {
    const prev = apiKeyExpiries
    const next = { ...apiKeyExpiries }
    if (expiry) {
      next[keyId] = expiry
    } else {
      delete next[keyId]
    }
    apiKeyExpiries = next
    try {
      await api.updateSettings({ apiKeyExpiries: next })
      notifications.success(expiry ? `Expiry set to ${expiry}` : 'Expiry cleared')
    } catch (err) {
      apiKeyExpiries = prev
      errorMsg = err instanceof Error ? err.message : 'Failed to update expiry date'
    }
  }

  async function handleCreateUserApiKey(event: SubmitEvent) {
    event.preventDefault()
    if (!user || creating) return
    creating = true
    errorMsg = null
    try {
      const label = `${user.name || user.email} API Key`
      const created = await api.createApiKey({
        name: label,
        userId: user.id,
      })
      if (newKeyExpiry && created?.id) {
        const nextExpiries = { ...apiKeyExpiries, [created.id]: newKeyExpiry }
        apiKeyExpiries = nextExpiries
        await api.updateSettings({ apiKeyExpiries: nextExpiries }).catch(() => {})
      }
      newKeyExpiry = ''
      const allKeys = await api.getApiKeys()
      userApiKeys = (allKeys || []).filter((k) => k.userId === user!.id)
      notifications.success('API key created')
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('cheaprouter:refresh-api-keys'))
      }
      await onChanged?.()
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : 'Failed to create API key'
    } finally {
      creating = false
    }
  }

  async function handleDeleteUserApiKey(k: APIKey) {
    if (!user || deletingId) return
    const label = k.keyDisplay || k.key || k.name || k.id
    if (!confirm(`Delete API key "${label}"? This cannot be undone.`)) return
    const keyId = k.id
    deletingId = keyId
    errorMsg = null
    try {
      await api.deleteApiKey(keyId)
      userApiKeys = userApiKeys.filter((item) => item.id !== keyId)
      if (apiKeyExpiries[keyId]) {
        const next = { ...apiKeyExpiries }
        delete next[keyId]
        apiKeyExpiries = next
        await api.updateSettings({ apiKeyExpiries: next }).catch(() => {})
      }
      notifications.success('API key deleted')
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('cheaprouter:refresh-api-keys'))
      }
      await onChanged?.()
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : 'Failed to delete API key'
    } finally {
      deletingId = null
    }
  }

  async function copyText(text: string, id: string) {
    try {
      await navigator.clipboard.writeText(text)
      copiedId = id
      setTimeout(() => (copiedId = null), 1500)
    } catch {
      notifications.error('Could not copy to clipboard')
    }
  }
</script>

{#if isOpen && user}
  <div class="fixed inset-0 z-50 flex justify-end">
    <button
      type="button"
      class="fixed inset-0 bg-black/55 backdrop-blur-sm"
      aria-label="Close API keys sheet"
      onclick={onClose}
    ></button>
    <aside
      class="relative z-10 flex h-full w-[90vw] sm:w-full max-w-md flex-col border-l border-border-subtle bg-surface/85 backdrop-blur-xl shadow-[-16px_0_48px_-12px_rgba(0,0,0,0.75)]"
      role="dialog"
      aria-modal="true"
      aria-label="User API Keys"
    >
      <div class="flex items-center justify-between gap-2 border-b border-border-subtle px-4 py-3">
        <div class="flex items-center gap-2 min-w-0 flex-wrap">
          <Key class="h-4 w-4 shrink-0 text-brand-500" />
          <h2 class="truncate text-sm font-bold text-text-main">API Keys & Endpoint</h2>
          <span
            class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold {userApiKeys.length > 0
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
              : 'border-border bg-surface-2 text-text-muted'}"
          >
            {userApiKeys.length}
          </span>
          <span class="rounded-full border border-brand-500/30 bg-brand-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-brand-300">
            {user.planTier || 'free'}
          </span>
        </div>
        <button
          type="button"
          class="rounded-[8px] border border-border bg-surface-2 p-1.5 text-text-muted hover:text-text-main cursor-pointer shrink-0"
          onclick={onClose}
          aria-label="Close"
        >
          <X class="h-4 w-4" />
        </button>
      </div>

      <div class="flex-1 space-y-2.5 overflow-y-auto px-4 py-3">
        {#if errorMsg}
          <div class="flex items-center gap-2 rounded-[10px] border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-400">
            <AlertCircle class="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        {/if}

        <div class="space-y-1.5">
          {#if loading}
            <div class="rounded-[8px] border border-border bg-surface-2/60 p-3 text-center text-xs text-text-muted">
              Loading API keys...
            </div>
          {:else if userApiKeys.length === 0}
            <div class="rounded-[8px] border border-dashed border-border bg-surface-2/40 p-4 text-center">
              <p class="font-code text-base font-bold text-text-main">0</p>
              <p class="mt-0.5 text-xs text-text-muted">No API keys created for this user yet.</p>
            </div>
          {:else}
            <div class="space-y-1.5">
              {#each userApiKeys as k (k.id)}
                <div class="rounded-[8px] border border-border bg-surface-2/60 p-2 space-y-1">
                  <div class="flex items-center justify-between gap-1.5 rounded-[6px] border border-border bg-surface-1 px-2 py-1">
                    <code class="truncate font-code text-[11px] text-brand-300" title={k.key || k.keyDisplay || k.id}>{k.key || k.keyDisplay || k.id}</code>
                    <div class="flex items-center gap-0.5 shrink-0">
                      {#if k.key}
                        <button
                          type="button"
                          class="rounded border border-border p-0.5 text-text-muted hover:text-text-main cursor-pointer"
                          onclick={() => copyText(k.key, k.id)}
                          title="Copy key"
                        >
                          {#if copiedId === k.id}<Check class="h-3 w-3 text-emerald-400" />{:else}<Copy class="h-3 w-3" />{/if}
                        </button>
                      {/if}
                      <button
                        type="button"
                        disabled={deletingId === k.id}
                        onclick={() => handleDeleteUserApiKey(k)}
                        class="rounded border border-transparent p-0.5 text-text-muted hover:border-red-900/40 hover:bg-red-950/30 hover:text-red-400 cursor-pointer disabled:opacity-50"
                        title="Delete API key"
                      >
                        <Trash2 class="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <div class="flex items-center justify-between gap-2 text-[10px]">
                    <span
                      class="rounded-full border px-1.5 py-0 font-semibold leading-4 {isKeyExpired(k)
                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-400'
                        : k.isActive === 1
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                          : 'border-red-500/40 bg-red-500/10 text-red-400'}"
                    >
                      {isKeyExpired(k) ? 'Expired' : k.isActive === 1 ? 'Active' : 'Disabled'}
                    </span>
                    <div class="flex items-center gap-1">
                      <span class="text-text-muted">{getKeyExpiry(k) ? 'Expires:' : 'No expiry'}</span>
                      <input
                        type="date"
                        value={getKeyExpiry(k)}
                        onchange={(e) => handleUpdateKeyExpiry(k.id, e.currentTarget.value)}
                        class="rounded border border-border bg-surface-1 px-1.5 py-0 text-[10px] text-text-main outline-none focus:border-brand-500"
                      />
                    </div>
                  </div>
                </div>
              {/each}
            </div>
          {/if}

          <div class="mt-5 space-y-2">
            <div class="flex items-center gap-2">
              <span class="material-symbols-outlined text-base text-brand-500">api</span>
              <h3 class="text-xs font-bold text-text-main">API Endpoints by Use Case</h3>
            </div>
            <p class="text-[11px] leading-relaxed text-text-muted">
              Apni project key ke saath har kaam ke liye sahi API integrate karein. Neeche har endpoint ke saath
              aapki key ka ready curl command hai — copy karein aur chalayein.
            </p>
            {#each useCaseApis as item}
              <div class="rounded-[10px] border border-border bg-surface-1/60 p-2.5 space-y-1.5">
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2 min-w-0">
                    <span class="material-symbols-outlined text-sm text-brand-400 shrink-0">{item.icon}</span>
                    <span class="truncate text-[11px] font-semibold text-text-main">{item.use}</span>
                  </div>
                  <span class="shrink-0 rounded border border-brand-500/40 bg-brand-500/10 px-1.5 py-0 text-[9px] font-bold text-brand-400">
                    {item.method}
                  </span>
                </div>
                <div class="flex items-center justify-between gap-2">
                  <code class="min-w-0 truncate text-[10px] text-text-muted">{item.path}</code>
                  <button
                    type="button"
                    onclick={() => copyText(useCaseCurl(userApiKeys[0]?.key || user?.apiKey || '<your-project-key>', item), `usecase-${item.path}`)}
                    class="inline-flex shrink-0 items-center gap-1 rounded border border-border px-1.5 py-0.5 text-[10px] text-text-muted hover:border-brand-500/50 hover:text-brand-400 cursor-pointer"
                    title="Copy curl with your project key"
                  >
                    {#if copiedId === `usecase-${item.path}`}<Check class="h-3 w-3 text-emerald-400" />{:else}<Copy class="h-3 w-3" />{/if}
                    <span>Copy curl</span>
                  </button>
                </div>
              </div>
            {/each}
          </div>
        </div>
      </div>

      <form class="shrink-0 border-t border-border-subtle bg-surface/95 px-5 py-3.5 space-y-2" onsubmit={handleCreateUserApiKey}>
        <div class="flex items-center justify-between text-xs">
          <label class="font-semibold text-text-main" for="user-new-key-expiry">Expiry Date</label>
          <span class="text-[11px] text-text-subtle">Optional</span>
        </div>
        <div class="flex items-center gap-2">
          <input
            id="user-new-key-expiry"
            type="date"
            bind:value={newKeyExpiry}
            class="flex-1 min-w-0 h-9 rounded-[8px] border border-border bg-surface-1 px-3 text-xs text-text-main outline-none focus:border-brand-500"
          />
          <button
            type="submit"
            disabled={creating}
            class="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[8px] bg-brand-500 px-3.5 text-xs font-semibold text-white hover:bg-brand-600 cursor-pointer disabled:opacity-50"
          >
            <Plus class="h-3.5 w-3.5" />
            <span>{creating ? 'Creating...' : 'Create API Key'}</span>
          </button>
        </div>
      </form>
    </aside>
  </div>
{/if}
