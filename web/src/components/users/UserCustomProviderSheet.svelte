<script lang="ts">
  import { AlertCircle, Check, ChevronDown, Copy, Eye, EyeOff, Pause, Play, Plus, Server, Trash2, X } from 'lucide-svelte'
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
  let activeCustomCount = $derived(sheetKeys.filter((k) => k.isActive !== 0).length)
  let sheetLoading = $state(false)
  let sheetError = $state<string | null>(null)
  let providerNodes = $state<ProviderNode[]>([])
  let attachProviderId = $state('')
  let attachProviderType = $state<'openai' | 'anthropic' | 'gemini'>('openai')
  let providerTypeMenuOpen = $state(false)
  let attachBaseUrl = $state('')
  let attachEndpointUrl = $state('/chat/completions')
  let attachKeyName = $state('')
  let attachApiKey = $state('')
  let showAttachApiKey = $state(false)
  let attachModelNames = $state('')
  let attachCustomHeaders = $state('')
  let attachFormExpanded = $state(true)

  const PROVIDER_TYPE_OPTIONS: Array<{ value: 'openai' | 'anthropic' | 'gemini'; label: string; placeholder: string }> = [
    { value: 'openai', label: 'OpenAI Compatible', placeholder: '/chat/completions' },
    { value: 'anthropic', label: 'Anthropic', placeholder: '/messages' },
    { value: 'gemini', label: 'Gemini', placeholder: '/models/{model}:generateContent' },
  ]

  function formatUpdatedAt(iso?: string): string {
    if (!iso) return 'Just now'
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return iso
    return d.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  }
  let attaching = $state(false)
  let deletingConnId = $state<string | null>(null)
  let togglingConnId = $state<string | null>(null)
  let revealedIds = $state<Record<string, boolean>>({})
  let copiedId = $state<string | null>(null)
  let customProvidersAllowed = $state(true)
  let togglingCustomProviders = $state(false)

  function toggleReveal(id: string) {
    revealedIds = { ...revealedIds, [id]: !revealedIds[id] }
  }

  async function copyProviderInfo(item: UserCustomProviderKey) {
    const lines = [
      `Name: ${item.name || item.provider}`,
      `Provider: ${item.providerName || item.provider}`,
      ...(item.providerType ? [`Type: ${item.providerType}`] : []),
      ...(item.baseUrl ? [`Base URL: ${item.baseUrl}`] : []),
      ...(item.endpointUrl ? [`Endpoint: ${item.endpointUrl}`] : []),
      ...(item.keyDisplay ? [`Key: ${item.keyDisplay}`] : []),
      ...(item.customHeaders && Object.keys(item.customHeaders).length > 0
        ? [`Headers: ${JSON.stringify(item.customHeaders)}`]
        : []),
    ]
    try {
      await navigator.clipboard.writeText(lines.join('\n'))
      copiedId = item.id
      notifications.success('Custom provider details copied')
      setTimeout(() => {
        if (copiedId === item.id) copiedId = null
      }, 2000)
    } catch {
      notifications.error('Failed to copy to clipboard')
    }
  }

  async function loadSheet(userId: string) {
    sheetLoading = true
    sheetError = null
    attachKeyName = ''
    attachApiKey = ''
    attachBaseUrl = ''
    attachModelNames = ''
    attachCustomHeaders = ''
    attachProviderType = 'openai'
    attachEndpointUrl = '/chat/completions'
    providerTypeMenuOpen = false
    try {
      const [keysRes, nodesRes, settings] = await Promise.all([
        api.getUserCustomProviders(userId),
        api.getProviderNodes().catch(() => [] as ProviderNode[]),
        api.getSettings().catch(() => null),
      ])
      sheetKeys = keysRes.keys || []
      providerNodes = nodesRes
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

  function handleAddHeaderPreset() {
    let current: Record<string, string> = {}
    if (attachCustomHeaders.trim()) {
      try {
        const parsed = JSON.parse(attachCustomHeaders)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          current = { ...(parsed as Record<string, string>) }
        }
      } catch {
        // reset to empty object if malformed
      }
    }
    const idx = Object.keys(current).length + 1
    current[idx === 1 ? 'X-Api-Key' : `X-Custom-Header-${idx}`] = idx === 1 ? 'your-api-key' : 'value'
    attachCustomHeaders = JSON.stringify(current, null, 2)
  }

  async function handleAttachCustomProvider(event: SubmitEvent) {
    event.preventDefault()
    if (!user || !attachBaseUrl.trim() || attaching) return
    const providerId = attachProviderId.trim() || attachBaseUrl.trim()
    if (!providerId) return
    let parsedHeaders: Record<string, string> | undefined
    if (attachCustomHeaders.trim()) {
      try {
        const obj = JSON.parse(attachCustomHeaders.trim())
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
          sheetError = 'Custom HTTP Headers must be a valid JSON object'
          return
        }
        parsedHeaders = obj as Record<string, string>
      } catch {
        sheetError = 'Custom HTTP Headers must be valid JSON'
        return
      }
    }
    attaching = true
    sheetError = null
    try {
      await api.attachUserCustomProvider(user.id, {
        providerId,
        name: attachKeyName.trim() || attachBaseUrl.trim(),
        apiKey: attachApiKey.trim(),
        providerType: attachProviderType,
        baseUrl: attachBaseUrl.trim(),
        endpointUrl: attachEndpointUrl.trim(),
        ...(attachModelNames.trim() ? { modelNames: attachModelNames.trim() } : {}),
        ...(parsedHeaders ? { customHeaders: parsedHeaders } : {}),
      })
      attachKeyName = ''
      attachApiKey = ''
      attachBaseUrl = ''
      attachModelNames = ''
      attachCustomHeaders = ''
      attachEndpointUrl = PROVIDER_TYPE_OPTIONS.find((o) => o.value === attachProviderType)?.placeholder || '/chat/completions'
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
    <div
      class="relative z-10 flex h-full w-[90vw] sm:w-full max-w-md flex-col border-l border-border-subtle bg-surface/85 backdrop-blur-xl shadow-[-16px_0_48px_-12px_rgba(0,0,0,0.75)]"
      role="dialog"
      aria-modal="true"
      aria-label="Custom Provider Keys"
    >
      <div class="flex items-center justify-between gap-3 border-b border-border-subtle px-5 py-3">
        <div class="flex items-center gap-2 min-w-0">
          <Server class="h-4 w-4 shrink-0 text-brand-500" />
          <h2 class="truncate text-sm font-bold text-text-main">Custom Provider Keys</h2>
          <span
            title="Active / Total custom providers"
            class="shrink-0 font-code text-xs font-semibold {activeCustomCount > 0 ? 'text-emerald-400' : 'text-text-muted'}"
          >
            {activeCustomCount}/{sheetKeys.length}
          </span>
        </div>
        <button
          type="button"
          class="rounded-[8px] border border-border bg-surface-2 p-1 text-text-muted hover:text-text-main cursor-pointer shrink-0"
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

        {#if customProvidersAllowed}
          <form class="rounded-[12px] border border-border bg-surface-2/40 p-4" onsubmit={handleAttachCustomProvider}>
            <button
              type="button"
              onclick={() => (attachFormExpanded = !attachFormExpanded)}
              aria-expanded={attachFormExpanded}
              class="flex w-full items-center justify-between gap-2 text-left cursor-pointer"
            >
              <h3 class="text-xs font-semibold uppercase tracking-wide text-text-muted">Attach Custom Provider Key</h3>
              <ChevronDown class="h-3.5 w-3.5 text-text-muted transition-transform duration-150 {attachFormExpanded ? 'rotate-180' : ''}" />
            </button>
            {#if attachFormExpanded}
              <div class="mt-3 space-y-3">
            <div>
              <label class="mb-1 block text-[11px] font-medium text-text-muted" for="cp-provider-type">Provider Format Type *</label>
              <div class="relative">
                <button
                  id="cp-provider-type"
                  type="button"
                  onclick={() => (providerTypeMenuOpen = !providerTypeMenuOpen)}
                  aria-expanded={providerTypeMenuOpen}
                  class="flex w-full items-center justify-between gap-2 rounded-[8px] border border-border bg-surface-1 px-3 py-2 text-xs text-text-main hover:border-border-subtle focus:border-brand-500/40 outline-none cursor-pointer transition-colors"
                >
                  <span>{PROVIDER_TYPE_OPTIONS.find((o) => o.value === attachProviderType)?.label || 'OpenAI Compatible'}</span>
                  <ChevronDown class="h-3.5 w-3.5 text-text-muted transition-transform duration-150 {providerTypeMenuOpen ? 'rotate-180' : ''}" />
                </button>
                {#if providerTypeMenuOpen}
                  <div class="absolute left-0 right-0 top-full z-30 mt-1 rounded-[10px] border border-border bg-surface p-1 shadow-xl">
                    {#each PROVIDER_TYPE_OPTIONS as opt (opt.value)}
                      <button
                        type="button"
                        onclick={() => {
                          attachProviderType = opt.value
                          attachEndpointUrl = opt.placeholder
                          providerTypeMenuOpen = false
                        }}
                        class="flex w-full items-center justify-between rounded-[7px] px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer {attachProviderType === opt.value
                          ? 'bg-brand-500/15 text-brand-500 font-medium'
                          : 'text-text-main hover:bg-surface-2'}"
                      >
                        <span>{opt.label}</span>
                        {#if attachProviderType === opt.value}
                          <Check class="h-3.5 w-3.5 shrink-0" />
                        {/if}
                      </button>
                    {/each}
                  </div>
                {/if}
              </div>
            </div>
            <div>
              <label class="mb-1 block text-[11px] font-medium text-text-muted" for="cp-base-url">Base URL</label>
              <input
                id="cp-base-url"
                type="url"
                bind:value={attachBaseUrl}
                placeholder="https://generativelanguage.googleapis.com/v1beta"
                required
                class="w-full rounded-[8px] border border-border bg-surface-1 px-3 py-2 font-code text-xs text-text-main outline-none focus:border-brand-500/40"
              />
            </div>
            <div>
              <label class="mb-1 block text-[11px] font-medium text-text-muted" for="cp-endpoint-url">Endpoint URL / Path</label>
              <input
                id="cp-endpoint-url"
                type="text"
                bind:value={attachEndpointUrl}
                placeholder={PROVIDER_TYPE_OPTIONS.find((o) => o.value === attachProviderType)?.placeholder || '/chat/completions'}
                class="w-full rounded-[8px] border border-border bg-surface-1 px-3 py-2 font-code text-xs text-text-main outline-none focus:border-brand-500/40"
              />
            </div>
            <div>
              <label class="mb-1 block text-[11px] font-medium text-text-muted" for="cp-api-key">API Key (Optional)</label>
              <div class="relative">
                <input
                  id="cp-api-key"
                  type={showAttachApiKey ? 'text' : 'password'}
                  bind:value={attachApiKey}
                  placeholder="sk-..."
                  class="w-full rounded-[8px] border border-border bg-surface-1 pl-3 pr-9 py-2 font-code text-xs text-text-main outline-none focus:border-brand-500/40"
                />
                <button
                  type="button"
                  onclick={() => (showAttachApiKey = !showAttachApiKey)}
                  aria-label={showAttachApiKey ? 'Hide API key' : 'Show API key'}
                  class="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-text-muted hover:text-text-main cursor-pointer"
                >
                  {#if showAttachApiKey}
                    <EyeOff class="h-3.5 w-3.5" />
                  {:else}
                    <Eye class="h-3.5 w-3.5" />
                  {/if}
                </button>
              </div>
            </div>
            <div>
              <label class="mb-0.5 block text-[11px] font-semibold text-text-main" for="cp-custom-headers">Custom HTTP Headers (Optional)</label>
              <p class="mb-1.5 text-[11px] text-text-muted">
                Enter headers as a JSON object (e.g. &#123;"X-Api-Key": "your-api-key"&#125;)
              </p>
              <textarea
                id="cp-custom-headers"
                rows={4}
                bind:value={attachCustomHeaders}
                placeholder={'{\n  "X-Api-Key": "your-api-key",\n  "X-Custom-Header": "value"\n}'}
                class="w-full rounded-[8px] border border-border bg-surface-1 px-3 py-2 font-code text-xs text-text-main placeholder:text-text-subtle/70 outline-none focus:border-brand-500/40"
              ></textarea>
              <button
                type="button"
                onclick={handleAddHeaderPreset}
                class="mt-1.5 text-xs font-semibold text-text-muted hover:text-text-main cursor-pointer"
              >
                Add Header
              </button>
            </div>
            <div>
              <label class="mb-1 block text-[11px] font-medium text-text-muted" for="cp-model-names">Add Model Names (comma-separated)</label>
              <input
                id="cp-model-names"
                type="text"
                bind:value={attachModelNames}
                placeholder="gpt-4o, gpt-4o-mini, claude-3-5-sonnet"
                class="w-full rounded-[8px] border border-border bg-surface-1 px-3 py-2 font-code text-xs text-text-main placeholder:text-text-subtle/70 outline-none focus:border-brand-500/40"
              />
              <p class="mt-1 text-[10px] text-text-muted">
                Comma-separated model IDs shown in <code class="font-code">/v1/models</code> when this provider is enabled with an API key.
              </p>
            </div>
            <button
              type="submit"
              disabled={attaching || !attachBaseUrl.trim()}
              class="inline-flex w-full items-center justify-center gap-1.5 rounded-[8px] bg-brand-500 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-600 cursor-pointer disabled:opacity-50"
            >
              <Plus class="h-3.5 w-3.5" />
              {attaching ? 'Attaching...' : 'Attach Key'}
            </button>
              </div>
            {/if}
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
                {@const isRevealed = Boolean(revealedIds[item.id])}
                <div class="rounded-[10px] border border-border bg-surface-2/60 p-3 space-y-2">
                  <div class="flex items-start justify-between gap-3">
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
                      {#if item.endpointUrl}
                        <p class="font-code text-[10px] text-text-muted truncate">{item.endpointUrl}</p>
                      {/if}
                      <p class="text-[10px] text-text-subtle">
                        Updated: {formatUpdatedAt(item.updatedAt || item.createdAt)}
                      </p>
                    </div>
                    <div class="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        class="rounded-[8px] border border-transparent p-1.5 text-text-muted hover:border-brand-500/40 hover:bg-brand-500/10 hover:text-brand-300 cursor-pointer"
                        onclick={() => toggleReveal(item.id)}
                        aria-label={isRevealed ? 'Hide custom provider details' : 'View custom provider details'}
                        title={isRevealed ? 'Hide details' : 'View details'}
                      >
                        {#if isRevealed}
                          <EyeOff class="h-3.5 w-3.5" />
                        {:else}
                          <Eye class="h-3.5 w-3.5" />
                        {/if}
                      </button>
                      <button
                        type="button"
                        class="rounded-[8px] border border-transparent p-1.5 text-text-muted hover:border-sky-500/40 hover:bg-sky-500/10 hover:text-sky-300 cursor-pointer"
                        onclick={() => void copyProviderInfo(item)}
                        aria-label="Copy custom provider details"
                        title="Copy provider details"
                      >
                        {#if copiedId === item.id}
                          <Check class="h-3.5 w-3.5 text-emerald-400" />
                        {:else}
                          <Copy class="h-3.5 w-3.5" />
                        {/if}
                      </button>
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

                  {#if isRevealed}
                    <div class="rounded-[8px] border border-border bg-surface-1/80 p-2.5 space-y-1 text-[11px] font-code">
                      {#if item.providerType}
                        <div class="flex items-center justify-between gap-2">
                          <span class="text-text-subtle">Format:</span>
                          <span class="text-text-main">{item.providerType}</span>
                        </div>
                      {/if}
                      {#if item.baseUrl}
                        <div class="flex items-start justify-between gap-2">
                          <span class="text-text-subtle shrink-0">Base URL:</span>
                          <span class="text-text-main break-all text-right">{item.baseUrl}</span>
                        </div>
                      {/if}
                      {#if item.endpointUrl}
                        <div class="flex items-start justify-between gap-2">
                          <span class="text-text-subtle shrink-0">Endpoint:</span>
                          <span class="text-text-main break-all text-right">{item.endpointUrl}</span>
                        </div>
                      {/if}
                      <div class="flex items-start justify-between gap-2">
                        <span class="text-text-subtle shrink-0">Key:</span>
                        <span class="text-brand-300 break-all text-right">{item.keyDisplay || '—'}</span>
                      </div>
                      {#if item.customHeaders && Object.keys(item.customHeaders).length > 0}
                        <div class="pt-1 border-t border-border/60">
                          <span class="text-text-subtle block mb-0.5">Headers:</span>
                          <pre class="text-[10px] text-text-main whitespace-pre-wrap break-all">{JSON.stringify(item.customHeaders, null, 2)}</pre>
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
    </div>
  </div>
{/if}
