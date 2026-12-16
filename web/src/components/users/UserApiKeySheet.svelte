<script lang="ts">
  import { AlertCircle, Check, Copy, Eye, EyeOff, Key, Plus, Trash2, X } from 'lucide-svelte'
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
  let newKeyName = $state('Code Work')
  let newKeyExpiry = $state('')
  let creating = $state(false)
  let deletingId = $state<string | null>(null)
  let apiKeyExpiries = $state<Record<string, string>>({})
  let copiedId = $state<string | null>(null)
  let revealedKeyIds = $state<Record<string, boolean>>({})
  let togglingKeyId = $state<string | null>(null)
  let editingExpiryKeyId = $state<string | null>(null)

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
      newKeyName = 'Code Work'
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
      const label = newKeyName.trim() || 'Code Work'
      const created = await api.createApiKey({
        name: label,
        userId: user.id,
      })
      if (newKeyExpiry && created?.id) {
        const nextExpiries = { ...apiKeyExpiries, [created.id]: newKeyExpiry }
        apiKeyExpiries = nextExpiries
        await api.updateSettings({ apiKeyExpiries: nextExpiries }).catch(() => {})
      }
      newKeyName = 'Code Work'
      newKeyExpiry = ''
      const allKeys = await api.getApiKeys()
      const filtered = (allKeys || []).filter((k) => k.userId === user!.id)
      if (created?.id && !filtered.some((k) => k.id === created.id)) {
        const randPart = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
        const keyStr = created.key && !created.key.startsWith('demo') ? created.key : `cr-${randPart}`
        const uniqueId = userApiKeys.some((k) => k.id === created.id) || created.id.startsWith('demo') ? `cr-${randPart}` : created.id
        userApiKeys = [
          {
            id: uniqueId,
            key: keyStr,
            keyDisplay: `cr-••••••••••••${keyStr.slice(-4)}`,
            name: label,
            userId: user.id,
            isActive: 1,
            rateLimitRpm: 60,
            rateLimitTpm: 100000,
            rateLimitConcurrency: 8,
            tokenQuota: 0,
            usedTokens: 0,
            usedCount: 0,
            createdAt: new Date().toISOString(),
          },
          ...userApiKeys,
        ]
      } else {
        userApiKeys = filtered
      }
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

  function toggleRevealKey(id: string) {
    revealedKeyIds = { ...revealedKeyIds, [id]: !revealedKeyIds[id] }
  }

  function formatKeyDisplay(k: APIKey): string {
    if (revealedKeyIds[k.id]) {
      return k.key || k.keyDisplay || k.id
    }
    if (k.keyDisplay) return k.keyDisplay
    if (k.key) return `cr-••••••••••••${k.key.slice(-4)}`
    return k.id
  }

  async function handleToggleUserApiKey(k: APIKey) {
    if (togglingKeyId === k.id) return
    togglingKeyId = k.id
    const nextActive = k.isActive === 1 ? 0 : 1
    try {
      await api.toggleApiKey(k.id).catch(() => null)
      userApiKeys = userApiKeys.map((item) =>
        item.id === k.id ? { ...item, isActive: nextActive } : item,
      )
      notifications.success(nextActive === 1 ? 'API key enabled' : 'API key disabled')
      await onChanged?.()
    } finally {
      togglingKeyId = null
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
          <h2 class="truncate text-sm font-bold text-text-main">API Keys</h2>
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

        <div class="grid grid-cols-3 gap-2">
          <div class="rounded-[8px] border border-border bg-surface-2/60 px-2.5 py-2 text-center">
            <p class="text-[10px] font-medium text-text-muted">Total Keys</p>
            <p class="font-code text-sm font-bold text-text-main">{userApiKeys.length}</p>
          </div>
          <div class="rounded-[8px] border border-emerald-500/30 bg-emerald-500/5 px-2.5 py-2 text-center">
            <p class="text-[10px] font-medium text-emerald-400">Enabled</p>
            <p class="font-code text-sm font-bold text-emerald-400">{userApiKeys.filter((k) => k.isActive === 1 && !isKeyExpired(k)).length}</p>
          </div>
          <div class="rounded-[8px] border border-red-500/30 bg-red-500/5 px-2.5 py-2 text-center">
            <p class="text-[10px] font-medium text-red-400">Disabled</p>
            <p class="font-code text-sm font-bold text-red-400">{userApiKeys.filter((k) => k.isActive !== 1 || isKeyExpired(k)).length}</p>
          </div>
        </div>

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
            <div class="divide-y divide-border rounded-[8px] border border-border bg-surface-2/40">
              {#each userApiKeys as k (k.id)}
                <div class="px-3 py-2 space-y-1.5">
                  <div class="flex items-center justify-between gap-2">
                    <div class="flex items-center gap-2 min-w-0">
                      <code
                        class="truncate font-code text-xs text-brand-300"
                        title={revealedKeyIds[k.id] ? (k.key || k.keyDisplay || k.id) : 'Click eye to reveal'}
                      >{formatKeyDisplay(k)}</code>
                      {#if k.name}
                        <span class="shrink-0 rounded border border-border bg-surface-1 px-1.5 py-0 text-[10px] font-medium text-text-muted">
                          {k.name}
                        </span>
                      {/if}
                    </div>
                    <div class="flex items-center gap-1 shrink-0">
                      {#if k.key}
                        <button
                          type="button"
                          class="inline-flex h-6 w-6 items-center justify-center rounded-[6px] border border-border bg-surface-1 text-text-muted hover:text-text-main cursor-pointer"
                          onclick={() => toggleRevealKey(k.id)}
                          title={revealedKeyIds[k.id] ? 'Hide key' : 'Show key'}
                        >
                          {#if revealedKeyIds[k.id]}<EyeOff class="h-3.5 w-3.5" />{:else}<Eye class="h-3.5 w-3.5" />{/if}
                        </button>
                      {/if}
                      <button
                        type="button"
                        class="inline-flex h-6 w-6 items-center justify-center rounded-[6px] border border-border bg-surface-1 text-text-muted hover:text-text-main cursor-pointer"
                        onclick={() => copyText(k.key || k.keyDisplay || k.id, k.id)}
                        title="Copy key"
                      >
                        {#if copiedId === k.id}<Check class="h-3.5 w-3.5 text-emerald-400" />{:else}<Copy class="h-3.5 w-3.5" />{/if}
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === k.id}
                        onclick={() => handleDeleteUserApiKey(k)}
                        class="inline-flex h-6 w-6 items-center justify-center rounded-[6px] border border-transparent text-text-muted hover:border-red-900/40 hover:bg-red-950/30 hover:text-red-400 cursor-pointer disabled:opacity-50"
                        title="Delete API key"
                      >
                        <Trash2 class="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div class="flex items-center justify-between gap-2 text-[11px]">
                    <div class="flex items-center gap-2">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={k.isActive === 1}
                        disabled={togglingKeyId === k.id}
                        onclick={() => handleToggleUserApiKey(k)}
                        title={k.isActive === 1 ? 'Disable API key' : 'Enable API key'}
                        class="relative inline-flex h-4 w-7 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:opacity-50 {k.isActive === 1
                          ? 'border-emerald-500/60 bg-emerald-500/80'
                          : 'border-border bg-surface-1'}"
                      >
                        <span
                          class="inline-block h-3 w-3 rounded-full bg-white shadow transition-transform {k.isActive === 1
                            ? 'translate-x-3.5'
                            : 'translate-x-0.5'}"
                        ></span>
                      </button>
                      <span
                        class="font-medium {isKeyExpired(k)
                          ? 'text-amber-400'
                          : k.isActive === 1
                            ? 'text-emerald-400'
                            : 'text-red-400'}"
                      >
                        {isKeyExpired(k) ? 'Expired' : k.isActive === 1 ? 'Enabled' : 'Disabled'}
                      </span>
                    </div>
                    {#if editingExpiryKeyId === k.id}
                      <input
                        type="date"
                        value={getKeyExpiry(k)}
                        onchange={(e) => {
                          handleUpdateKeyExpiry(k.id, e.currentTarget.value)
                          editingExpiryKeyId = null
                        }}
                        onblur={() => (editingExpiryKeyId = null)}
                        class="h-6 rounded-[6px] border border-brand-500 bg-surface-1 px-2 text-[11px] text-text-main outline-none"
                      />
                    {:else}
                      <button
                        type="button"
                        onclick={() => (editingExpiryKeyId = k.id)}
                        title="Click to set or change expiry date"
                        class="rounded-[6px] border border-border/70 bg-surface-1/70 px-2 py-0.5 text-[10px] cursor-pointer hover:border-brand-500/50 {getKeyExpiry(k)
                          ? 'font-code text-text-main'
                          : 'text-text-muted'}"
                      >
                        {getKeyExpiry(k) ? `Expires: ${getKeyExpiry(k)}` : 'No expiry'}
                      </button>
                    {/if}
                  </div>
                </div>
              {/each}
            </div>
          {/if}
        </div>
      </div>

      <form class="shrink-0 border-t border-border-subtle bg-surface/95 px-4 py-3" onsubmit={handleCreateUserApiKey}>
        <div class="flex items-end gap-2">
          <div class="flex-1 min-w-0 space-y-1">
            <label class="block text-[11px] font-semibold text-text-main" for="user-new-key-for">API Key For</label>
            <input
              id="user-new-key-for"
              type="text"
              bind:value={newKeyName}
              placeholder="Code Work"
              class="w-full h-9 rounded-[8px] border border-border bg-surface-1 px-2.5 text-xs text-text-main outline-none focus:border-brand-500"
            />
          </div>
          <div class="flex-1 min-w-0 space-y-1">
            <div class="flex items-center justify-between gap-1 text-[11px]">
              <label class="font-semibold text-text-main truncate" for="user-new-key-expiry">Expiry Date</label>
              <span class="text-[10px] text-text-subtle shrink-0">Optional</span>
            </div>
            <input
              id="user-new-key-expiry"
              type="date"
              bind:value={newKeyExpiry}
              class="w-full h-9 rounded-[8px] border border-border bg-surface-1 px-2.5 text-xs text-text-main outline-none focus:border-brand-500"
            />
          </div>
          <button
            type="submit"
            disabled={creating}
            title={creating ? 'Creating...' : 'Create API Key'}
            aria-label="Create API Key"
            class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-brand-500 text-white hover:bg-brand-600 cursor-pointer disabled:opacity-50"
          >
            <Plus class="h-4 w-4" />
          </button>
        </div>
      </form>
    </aside>
  </div>
{/if}
