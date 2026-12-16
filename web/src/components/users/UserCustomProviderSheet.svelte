<script lang="ts">
  import { AlertCircle, Pause, Play, Plus, Server, Trash2, X } from 'lucide-svelte'
  import { api, type ProviderNode, type ResellerUser, type UserCustomProviderKey } from '../../api/client'
  import { notifications } from '../../lib/notifications'
  import { getWebsiteScope } from '../../lib/websiteScope.svelte'

  interface Props {
    user: ResellerUser | null
    isOpen: boolean
    onClose: () => void
    onChanged?: () => void | Promise<void>
  }

  let { user, isOpen, onClose, onChanged }: Props = $props()

  const scope = getWebsiteScope()

  let sheetKeys = $state<UserCustomProviderKey[]>([])
  let sheetLoading = $state(false)
  let sheetError = $state<string | null>(null)
  let providerNodes = $state<ProviderNode[]>([])
  let attachProviderId = $state('')
  let attachBaseUrl = $state('')
  let attachKeyName = $state('')
  let attachApiKey = $state('')
  let attaching = $state(false)
  let deletingConnId = $state<string | null>(null)
  let togglingConnId = $state<string | null>(null)
  let customProvidersAllowed = $state(true)
  let togglingCustomProviders = $state(false)

  async function loadSheet(userId: string) {
    sheetLoading = true
    sheetError = null
    attachKeyName = ''
    attachApiKey = ''
    attachBaseUrl = ''
    try {
      const [keysRes, nodesRes, settings] = await Promise.all([
        api.getUserCustomProviders(userId),
        api.getProviderNodes().catch(() => ({ nodes: [] as ProviderNode[] })),
        api.getSettings().catch(() => null),
      ])
      sheetKeys = keysRes.keys || []
      providerNodes = nodesRes.nodes || []
      if (!attachProviderId && providerNodes.length > 0) {
        attachProviderId = providerNodes[0].id
      }
      if (settings && typeof (settings as Record<string, unknown>).customProvidersAllowed === 'boolean') {
        customProvidersAllowed = (settings as Record<string, unknown>).customProvidersAllowed as boolean
      }
    } catch (err) {
      sheetError = err instanceof Error ? err.message : 'Failed to load custom provider keys'
      sheetKeys = []
    } finally {
      sheetLoading = false
    }
  }

  $effect(() => {
    if (isOpen && user) {
      loadSheet(user.id)
    } else if (!isOpen) {
      sheetKeys = []
      sheetError = null
    }
  })

  async function toggleGlobalCustomProviders() {
    if (togglingCustomProviders) return
    const prev = customProvidersAllowed
    const next = !prev
    customProvidersAllowed = next
    togglingCustomProviders = true
    try {
      await api.updateSettings({ customProvidersAllowed: next })
      notifications.success(next ? 'Custom providers allowed for users' : 'Custom providers disallowed for users')
    } catch (err) {
      customProvidersAllowed = prev
      sheetError = err instanceof Error ? err.message : 'Failed to update custom provider setting'
    } finally {
      togglingCustomProviders = false
    }
  }

  async function handleToggleCustomProviderPause(item: { id: string; isActive?: number }) {
    togglingConnId = item.id
    try {
      const nextActive = item.isActive === 0 ? 1 : 0
      await api.updateConnection(item.id, { isActive: nextActive })
      sheetKeys = sheetKeys.map((k) => (k.id === item.id ? { ...k, isActive: nextActive } : k))
      await onChanged?.()
    } catch (e) {
      sheetError = e instanceof Error ? e.message : 'Failed to update status'
    } finally {
      togglingConnId = null
    }
  }

  async function handleAttachCustomProvider(event: SubmitEvent) {
    event.preventDefault()
    if (!user || !attachApiKey.trim() || attaching) return
    const providerId = attachProviderId.trim() || attachBaseUrl.trim()
    if (!providerId) return
    attaching = true
    sheetError = null
    try {
      await api.attachUserCustomProvider(user.id, {
        providerId,
        name: attachKeyName.trim() || attachBaseUrl.trim(),
        apiKey: attachApiKey.trim(),
      })
      attachKeyName = ''
      attachApiKey = ''
      attachBaseUrl = ''
      const res = await api.getUserCustomProviders(user.id)
      sheetKeys = res.keys || []
      notifications.success('Custom provider key attached')
      await onChanged?.()
      await scope.loadWebsites()
    } catch (err) {
      sheetError = err instanceof Error ? err.message : 'Failed to attach custom provider key'
    } finally {
      attaching = false
    }
  }

  async function handleDeleteCustomProvider(connId: string) {
    if (!user || deletingConnId) return
    deletingConnId = connId
    sheetError = null
    try {
      await api.deleteUserCustomProvider(user.id, connId)
      const res = await api.getUserCustomProviders(user.id)
      sheetKeys = res.keys || []
      notifications.success('Custom provider key removed')
      await onChanged?.()
      await scope.loadWebsites()
    } catch (err) {
      sheetError = err instanceof Error ? err.message : 'Failed to remove custom provider key'
    } finally {
      deletingConnId = null
    }
  }
</script>

{#if isOpen && user}
  <div class="fixed inset-0 z-50 flex justify-end">
    <button
      type="button"
      class="fixed inset-0 bg-black/55 backdrop-blur-sm"
      aria-label="Close custom provider sheet"
      onclick={onClose}
    ></button>
    <aside
      class="relative z-10 flex h-full w-[90vw] sm:w-full max-w-md flex-col border-l border-border-subtle bg-surface/85 backdrop-blur-xl shadow-[-16px_0_48px_-12px_rgba(0,0,0,0.75)]"
      role="dialog"
      aria-modal="true"
      aria-label="Custom Provider Keys"
    >
      <div class="flex items-start justify-between gap-3 border-b border-border-subtle px-5 py-4">
        <div class="min-w-0">
          <div class="flex items-center gap-2">
            <Server class="h-4 w-4 shrink-0 text-brand-500" />
            <h2 class="truncate text-base font-bold text-text-main">Custom Provider Keys</h2>
          </div>
          <p class="mt-0.5 truncate text-xs text-text-muted">
            {user.name || user.email}
            <span class="font-code text-[11px] text-text-subtle">({user.id})</span>
          </p>
          <div class="mt-2">
            <span
              class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold {sheetKeys.length > 0
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                : 'border-border bg-surface-2 text-text-muted'}"
            >
              <span class="h-1.5 w-1.5 rounded-full {sheetKeys.length > 0 ? 'bg-emerald-400' : 'bg-zinc-500'}"></span>
              {sheetKeys.length > 0 ? `Connected · ${sheetKeys.length} ${sheetKeys.length === 1 ? 'key' : 'keys'}` : 'Not connected · 0'}
            </span>
          </div>
        </div>
        <button
          type="button"
          class="rounded-[8px] border border-border bg-surface-2 p-1.5 text-text-muted hover:text-text-main cursor-pointer"
          onclick={onClose}
          aria-label="Close"
        >
          <X class="h-4 w-4" />
        </button>
      </div>

      <div class="flex-1 space-y-2.5 overflow-y-auto px-4 py-3">
        {#if sheetError}
          <div class="flex items-center gap-2 rounded-[10px] border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-400">
            <AlertCircle class="h-4 w-4 shrink-0" />
            <span>{sheetError}</span>
          </div>
        {/if}

        <div class="space-y-2.5">
          <div class="flex items-center justify-between">
            <h3 class="text-xs font-semibold uppercase tracking-wide text-text-muted">Attached Keys</h3>
            <span class="font-code text-xs font-semibold text-text-main">{sheetKeys.length}</span>
          </div>

          {#if sheetLoading}
            <div class="rounded-[10px] border border-border bg-surface-2/60 p-4 text-center text-xs text-text-muted">
              Loading custom provider keys...
            </div>
          {:else if sheetKeys.length === 0}
            <div class="rounded-[10px] border border-dashed border-border bg-surface-2/40 p-5 text-center">
              <p class="font-code text-lg font-bold text-text-main">0</p>
              <p class="mt-1 text-xs text-text-muted">No custom provider connected for this user yet.</p>
            </div>
          {:else}
            <div class="space-y-2">
              {#each sheetKeys as item (item.id)}
                <div class="flex items-start justify-between gap-3 rounded-[10px] border border-border bg-surface-2/60 p-3">
                  <div class="min-w-0 space-y-1">
                    <div class="flex items-center gap-2">
                      <span class="truncate text-xs font-semibold text-text-main">{item.name || item.provider}</span>
                      <span class="rounded border border-border bg-surface-1 px-1.5 py-0.5 font-code text-[10px] text-text-muted">
                        {item.providerName || item.provider}
                      </span>
                      {#if item.isActive === 0}
                        <span class="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                          Paused
                        </span>
                      {/if}
                    </div>
                    <p class="font-code text-[11px] text-brand-300">{item.keyDisplay || '••••'}</p>
                  </div>
                  <div class="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      class="rounded-[8px] border border-transparent p-1.5 text-text-muted hover:border-amber-500/40 hover:bg-amber-500/10 hover:text-amber-300 cursor-pointer disabled:opacity-50"
                      disabled={togglingConnId === item.id}
                      onclick={() => handleToggleCustomProviderPause(item)}
                      title={item.isActive === 0 ? 'Resume custom provider key' : 'Pause custom provider key'}
                    >
                      {#if item.isActive === 0}
                        <Play class="h-3.5 w-3.5" />
                      {:else}
                        <Pause class="h-3.5 w-3.5" />
                      {/if}
                    </button>
                    <button
                      type="button"
                      class="rounded-[8px] border border-transparent p-1.5 text-text-muted hover:border-red-900/40 hover:bg-red-950/30 hover:text-red-400 cursor-pointer disabled:opacity-50"
                      disabled={deletingConnId === item.id}
                      onclick={() => handleDeleteCustomProvider(item.id)}
                      title="Remove custom provider key"
                    >
                      <Trash2 class="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              {/each}
            </div>
          {/if}
        </div>

        {#if customProvidersAllowed}
          <form class="space-y-3 rounded-[12px] border border-border bg-surface-2/40 p-4" onsubmit={handleAttachCustomProvider}>
            <h3 class="text-xs font-semibold uppercase tracking-wide text-text-muted">Attach Custom Provider Key</h3>
            <div>
              <label class="mb-1 block text-[11px] font-medium text-text-muted" for="cp-base-url">Base URL</label>
              <input
                id="cp-base-url"
                type="url"
                bind:value={attachBaseUrl}
                placeholder="https://api.example.com/v1"
                required
                class="w-full rounded-[8px] border border-border bg-surface-1 px-3 py-2 font-code text-xs text-text-main outline-none focus:border-brand-500"
              />
            </div>
            <div>
              <label class="mb-1 block text-[11px] font-medium text-text-muted" for="cp-api-key">API Key</label>
              <input
                id="cp-api-key"
                type="password"
                bind:value={attachApiKey}
                placeholder="sk-..."
                required
                class="w-full rounded-[8px] border border-border bg-surface-1 px-3 py-2 font-code text-xs text-text-main outline-none focus:border-brand-500"
              />
            </div>
            <button
              type="submit"
              disabled={attaching || !attachBaseUrl.trim() || !attachApiKey.trim()}
              class="inline-flex w-full items-center justify-center gap-1.5 rounded-[8px] bg-brand-500 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-600 cursor-pointer disabled:opacity-50"
            >
              <Plus class="h-3.5 w-3.5" />
              {attaching ? 'Attaching...' : 'Attach Key'}
            </button>
          </form>
        {:else}
          <div class="rounded-[12px] border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-300 flex items-center justify-between gap-3">
            <span>Custom providers are disallowed for users.</span>
            <button
              type="button"
              onclick={toggleGlobalCustomProviders}
              class="rounded-[8px] bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer shrink-0"
            >
              Allow Now
            </button>
          </div>
        {/if}
      </div>
    </aside>
  </div>
{/if}
