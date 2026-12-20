<script lang="ts">
  import { Download, Play, Plus, Search, Server, Upload } from 'lucide-svelte'
  import { api, type ProviderConnection, type ProviderNode } from '../../api/client'
  import Button from '../../lib/ui/Button.svelte'
  import { PROVIDER_CATALOG, isChatProvider } from '../../lib/providers'
  import { encodeShareFile, type ProviderShareLink } from '../../lib/providerShare'
  import { getWebsiteScope } from '../../lib/websiteScope.svelte'
  import ProviderCard from './ProviderCard.svelte'
  import { getProviderStats, matchesFilter, matchesSearch, providerAuthTypes } from './types'

  interface Props {
    connections: ProviderConnection[]
    providerNodes: ProviderNode[]
    onSelectProvider: (id: string) => void
    /** Opens the unified add-custom-provider dialog; the modal owns the type. */
    onAddCustom: () => void
    /** Opens the import surface. Optional so existing callers keep working. */
    onImport?: () => void
  }

  let {
    connections = [],
    providerNodes = [],
    onSelectProvider,
    onAddCustom,
    onImport,
  }: Props = $props()

  let searchQuery = $state('')
  let statusFilter = $state<'all' | 'connected' | 'error' | 'disabled' | 'not_connected'>('all')
  let showAllApikey = $state(false)
  let statusDropdownOpen = $state(false)
  let statusDropdownEl: HTMLDivElement | undefined = $state()
  let bulkTesting = $state<string | null>(null)
  let bulkGroupLabel = $state('')
  let bulkResultsOpen = $state(true)
  let bulkResults = $state<
    Array<{
      key: string
      providerName: string
      connectionName: string
      ok: boolean
      message: string
    }>
  >([])

  const STATUS_LABELS: Record<'all' | 'connected' | 'error' | 'disabled' | 'not_connected', string> = {
    all: 'All',
    connected: 'Connected',
    error: 'Error',
    disabled: 'Disabled',
    not_connected: 'Not Connected',
  }

  $effect(() => {
    if (!statusDropdownOpen) return
    function handleOutside(e: MouseEvent) {
      if (statusDropdownEl && !statusDropdownEl.contains(e.target as Node)) {
        statusDropdownOpen = false
      }
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') statusDropdownOpen = false
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleEsc)
    }
  })

  const APIKEY_INITIAL_VISIBLE = 20

  // 1. Custom Providers
  let customNodes = $derived(
    providerNodes
      .filter((n) => matchesSearch(n.name, searchQuery, n.id) && matchesFilter(getProviderStats(connections, n.id), statusFilter))
      .map((n) => ({ ...n, stats: getProviderStats(connections, n.id) }))
  )

  const scope = getWebsiteScope()
  const scopedCatalog = $derived.by(() => {
    const pid = scope.selectedWebsiteId
    if (!pid || pid === 'all' || typeof localStorage === 'undefined') return PROVIDER_CATALOG
    try {
      const raw = localStorage.getItem(`cheaprouter_project_providers_${pid}`)
      if (!raw) return []
      const parsed: string[] = JSON.parse(raw)
      if (!Array.isArray(parsed) || parsed.length === 0) return []
      const allowed = new Set(parsed.map((s) => String(s).toLowerCase()))
      return PROVIDER_CATALOG.filter(
        (p) =>
          allowed.has(p.id.toLowerCase()) ||
          (p.alias && allowed.has(p.alias.toLowerCase()))
      )
    } catch {
      return []
    }
  })

  // 2. OAuth Providers
  let oauthProviders = $derived(
    scopedCatalog
      .filter((p) => isChatProvider(p) && !p.hidden && p.category === 'oauth' && matchesSearch(p.name, searchQuery, p.id, p.alias) && matchesFilter(getProviderStats(connections, p.id, providerAuthTypes(p, ['oauth'])), statusFilter))
      .map((p) => ({ ...p, stats: getProviderStats(connections, p.id, providerAuthTypes(p, ['oauth'])) }))
      .sort((a, b) => (b.stats.connected > 0 ? 1 : 0) - (a.stats.connected > 0 ? 1 : 0) || a.name.localeCompare(b.name))
  )

  // 3. Free Tier Providers
  let freeTierProviders = $derived(
    scopedCatalog
      .filter((p) => isChatProvider(p) && !p.hidden && (p.category === 'free' || p.category === 'freeTier') && matchesSearch(p.name, searchQuery, p.id, p.alias) && matchesFilter(getProviderStats(connections, p.id), statusFilter, p.noAuth))
      .map((p) => ({ ...p, stats: getProviderStats(connections, p.id) }))
      .sort((a, b) => (b.stats.connected > 0 || b.noAuth ? 1 : 0) - (a.stats.connected > 0 || a.noAuth ? 1 : 0) || a.name.localeCompare(b.name))
  )

  // 4. Web Cookie Providers — browser-session logins, rendered as their own
  // section (cheaprouter "Web Cookie Providers" parity). All of them are shown:
  // unlike the API-key flood, browser-login pools are small and the badge says
  // what they are.
  let webCookieProviders = $derived(
    scopedCatalog
      .filter((p) => isChatProvider(p) && !p.hidden && p.category === 'webCookie' && matchesSearch(p.name, searchQuery, p.id, p.alias) && matchesFilter(getProviderStats(connections, p.id, providerAuthTypes(p, ['apikey', 'api_key', 'cookie'])), statusFilter))
      .map((p) => ({ ...p, stats: getProviderStats(connections, p.id, providerAuthTypes(p, ['apikey', 'api_key', 'cookie'])) }))
      .sort((a, b) => (b.stats.connected > 0 ? 1 : 0) - (a.stats.connected > 0 ? 1 : 0) || a.name.localeCompare(b.name))
  )

  // 5. API Key Providers
  let apikeyProviders = $derived(
    scopedCatalog
      .filter((p) => isChatProvider(p) && !p.hidden && p.category === 'apikey' && matchesSearch(p.name, searchQuery, p.id, p.alias) && matchesFilter(getProviderStats(connections, p.id, providerAuthTypes(p, ['apikey', 'api_key'])), statusFilter))
      .map((p) => ({ ...p, stats: getProviderStats(connections, p.id, providerAuthTypes(p, ['apikey', 'api_key'])) }))
      .sort((a, b) => (b.stats.connected > 0 ? 1 : 0) - (a.stats.connected > 0 ? 1 : 0) || a.name.localeCompare(b.name))
  )

  function exportCustomProviders() {
    if (customNodes.length === 0) return
    const links: ProviderShareLink[] = customNodes.map((node) => ({
      prov: node.id,
      url: node.baseUrl || '',
      api: node.apiKey ? [node.apiKey] : [],
      keys: [],
      models: Array.isArray(node.modelIds) && node.modelIds.length > 0 ? node.modelIds : 'auto',
      prefix: node.prefix || '',
      name: node.name || node.id,
      note: '',
      type: node.type || 'openai-compatible',
      apiType: node.apiType || (node.opencode ? 'responses' : 'chat'),
    }))
    const content = encodeShareFile(links)
    const blob = new Blob([content], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'custom-providers.cheaprouter.json'
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  /**
   * Run the same live probe the single-row Test button uses, for every
   * connection in one catalog group, and keep each real upstream answer.
   * The old handler only popped an alert, so these buttons never tested
   * anything.
   */
  async function testAllConnections(
    group: string,
    label: string,
    providers: Array<{ id: string; name: string }>,
  ) {
    if (bulkTesting) return
    bulkTesting = group
    bulkGroupLabel = label
    bulkResults = []
    bulkResultsOpen = true
    try {
      for (const provider of providers) {
        const providerConns = connections.filter(
          (c) => String(c.provider || '').toLowerCase() === provider.id.toLowerCase(),
        )
        for (const conn of providerConns) {
          const key = `${provider.id}:${conn.id}`
          bulkResults = [
            ...bulkResults,
            {
              key,
              providerName: provider.name,
              connectionName: conn.name || conn.email || conn.id,
              ok: false,
              message: 'testing…',
            },
          ]
          try {
            const res = await api.testConnection(conn.id)
            bulkResults = bulkResults.map((r) =>
              r.key === key
                ? {
                    ...r,
                    ok: Boolean(res.valid),
                    message: res.valid
                      ? res.response || 'Connection valid'
                      : res.error || 'Test failed',
                  }
                : r,
            )
          } catch (err) {
            bulkResults = bulkResults.map((r) =>
              r.key === key
                ? { ...r, ok: false, message: err instanceof Error ? err.message : 'Test failed' }
                : r,
            )
          }
        }
      }
      if (bulkResults.length === 0) {
        bulkResults = [
          {
            key: 'none',
            providerName: label,
            connectionName: '—',
            ok: false,
            message: 'No connections configured in this group',
          },
        ]
      }
    } finally {
      bulkTesting = null
    }
  }

  let visibleApikeyProviders = $derived(
    showAllApikey || searchQuery.trim() !== '' || statusFilter !== 'all'
      ? apikeyProviders
      : apikeyProviders.slice(0, APIKEY_INITIAL_VISIBLE)
  )
</script>

<div class="flex flex-col gap-8 animate-fade-in">
  <!-- Search / Filter Bar -->
  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
    <div class="relative flex-1 max-w-md">
      <Search class="w-3.5 h-3.5 text-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
      <input
        type="text"
        bind:value={searchQuery}
        placeholder="Search providers..."
        class="h-8 w-full pl-8.5 pr-8 text-xs rounded-lg bg-surface border border-border text-text-main placeholder:text-text-muted hover:border-brand-500/40 focus:outline-none focus:border-brand-500/40 transition-colors"
      />
      {#if searchQuery}
        <button
          type="button"
          onclick={() => (searchQuery = '')}
          aria-label="Clear search"
          class="absolute right-2 top-1/2 -translate-y-1/2 flex size-5 items-center justify-center rounded text-text-muted hover:text-text-main cursor-pointer"
        >
          <span class="material-symbols-outlined" style="font-size: 14px; line-height: 1;">close</span>
        </button>
      {/if}
    </div>

    <div bind:this={statusDropdownEl} class="relative shrink-0">
      <button
        type="button"
        aria-label="Filter providers by status"
        aria-haspopup="listbox"
        aria-expanded={statusDropdownOpen}
        onclick={() => (statusDropdownOpen = !statusDropdownOpen)}
        class="h-8 inline-flex items-center gap-1.5 rounded-lg border {statusDropdownOpen ? 'border-brand-500/60 bg-surface-3' : 'border-border bg-surface hover:bg-surface-2 hover:border-brand-500/40'} px-2.5 text-xs font-medium text-text-main transition-all cursor-pointer"
      >
        <span class="material-symbols-outlined text-text-muted" style="font-size: 15px; line-height: 1;">filter_list</span>
        <span>{STATUS_LABELS[statusFilter]}</span>
        <span
          class="material-symbols-outlined text-text-muted transition-transform duration-150 {statusDropdownOpen ? 'rotate-180' : ''}"
          style="font-size: 15px; line-height: 1;"
        >expand_more</span>
      </button>

      {#if statusDropdownOpen}
        <div
          role="listbox"
          aria-label="Filter providers by status"
          class="absolute right-0 top-full z-[90] mt-1.5 min-w-[160px] rounded-xl border border-border/80 bg-surface/95 backdrop-blur-xl p-1 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.65)]"
        >
          {#each Object.entries(STATUS_LABELS) as [mode, label] (mode)}
            {@const active = statusFilter === mode}
            <button
              type="button"
              role="option"
              aria-selected={active}
              onclick={() => {
                statusFilter = mode as typeof statusFilter
                statusDropdownOpen = false
              }}
              class="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer {active ? 'bg-brand-500/15 text-brand-400 font-semibold' : 'text-text-main hover:bg-surface-2'}"
            >
              <span>{label}</span>
              {#if active}
                <span class="material-symbols-outlined text-brand-400" style="font-size: 14px; line-height: 1;">check</span>
              {/if}
            </button>
          {/each}
        </div>
      {/if}
    </div>
  </div>

  <!-- Real results for the Test All sweep. Every row is the upstream answer
       (or the upstream error), never a generic "ok". -->
  {#if bulkResults.length > 0 || bulkTesting}
    <div class="rounded-xl border border-border bg-surface/60 p-3">
      <div class="flex items-center justify-between gap-2">
        <p class="text-xs font-semibold text-text-main">
          {bulkGroupLabel} test {bulkTesting ? 'running…' : 'results'}
          <span class="font-normal text-text-muted">
            ({bulkResults.filter((r) => r.ok).length} passed ·
            {bulkResults.filter((r) => !r.ok && r.message !== 'testing…').length} failed)
          </span>
        </p>
        <div class="flex items-center gap-1">
          <button
            type="button"
            onclick={() => (bulkResultsOpen = !bulkResultsOpen)}
            class="flex size-6 items-center justify-center rounded text-text-muted hover:bg-surface-2 hover:text-text-main cursor-pointer"
            title={bulkResultsOpen ? 'Collapse results' : 'Expand results'}
          >
            <span class="material-symbols-outlined" style="font-size: 16px; line-height: 1;">
              {bulkResultsOpen ? 'expand_less' : 'expand_more'}
            </span>
          </button>
          <button
            type="button"
            onclick={() => (bulkResults = [])}
            class="flex size-6 items-center justify-center rounded text-text-muted hover:bg-surface-2 hover:text-text-main cursor-pointer"
            title="Dismiss results"
          >
            <span class="material-symbols-outlined" style="font-size: 16px; line-height: 1;">close</span>
          </button>
        </div>
      </div>
      {#if bulkResultsOpen}
        <div class="mt-2 max-h-56 divide-y divide-border/50 overflow-y-auto">
          {#each bulkResults as r (r.key)}
            <div class="flex items-start gap-2 py-1.5 text-[11px] font-mono">
              <span
                class="material-symbols-outlined shrink-0 {r.ok ? 'text-green-500' : r.message === 'testing…' ? 'animate-spin text-primary' : 'text-red-500'}"
                style="font-size: 14px; line-height: 1.4;"
              >
                {r.ok ? 'check_circle' : r.message === 'testing…' ? 'progress_activity' : 'error'}
              </span>
              <div class="min-w-0 flex-1">
                <span class="text-text-main">{r.providerName}</span>
                <span class="text-text-muted"> · {r.connectionName}</span>
                <p class="break-words {r.ok ? 'text-green-600 dark:text-green-400' : r.message === 'testing…' ? 'text-text-muted' : 'text-red-500'}">
                  {r.message}
                </p>
              </div>
            </div>
          {/each}
        </div>
      {/if}
    </div>
  {/if}

  <!-- 1. Custom Providers -->
  <div class="flex flex-col gap-4">
    <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <h2 class="text-lg sm:text-xl font-semibold leading-tight text-text-main">
        Custom Providers (OpenAI, Anthropic, Embedding)
      </h2>
      <div class="flex flex-col gap-2 sm:flex-row sm:w-auto">
        <Button size="sm" onclick={onAddCustom} class="w-full sm:w-auto">
          <Plus class="w-4 h-4 mr-1" /> Add Custom Provider
        </Button>
        {#if onImport}
          <Button size="sm" variant="secondary" onclick={onImport} class="w-full sm:w-auto">
            <Download class="w-4 h-4 mr-1" /> Import
          </Button>
        {/if}
        <Button
          size="sm"
          variant="secondary"
          onclick={exportCustomProviders}
          disabled={customNodes.length === 0}
          class="w-full sm:w-auto"
        >
          <Upload class="w-4 h-4 mr-1" /> Export
        </Button>
      </div>
    </div>

    {#if customNodes.length === 0}
      <div class="flex items-center justify-center gap-2 py-4 border border-dashed border-border rounded-xl text-text-muted text-xs">
        <Server class="w-4 h-4" />
        <span>No custom providers — use “Add Custom Provider” to register an OpenAI, Anthropic, or embedding endpoint</span>
      </div>
    {:else}
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
        {#each customNodes as node (node.id)}
          <ProviderCard
            id={node.id}
            name={node.name}
            apiType={node.apiType}
            isCustom={true}
            stats={node.stats}
            onClick={() => onSelectProvider(node.id)}
          />
        {/each}
      </div>
    {/if}
  </div>

  <!-- 2. OAuth Providers -->
  {#if oauthProviders.length > 0}
    <div class="flex flex-col gap-4">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 class="text-lg sm:text-xl font-semibold leading-tight text-text-main">OAuth Providers</h2>
        <Button size="sm" variant="outline" class="text-xs w-full sm:w-auto text-text-muted hover:text-text-main" disabled={!!bulkTesting} onclick={() => testAllConnections('oauth', 'OAuth', oauthProviders)}>
          <Play class="w-3.5 h-3.5 mr-1 text-text-muted" /> {bulkTesting === 'oauth' ? 'Testing…' : 'Test All'}
        </Button>
      </div>
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
        {#each oauthProviders as p (p.id)}
          <ProviderCard
            id={p.id}
            name={p.name}
            stats={p.stats}
            onClick={() => onSelectProvider(p.id)}
          />
        {/each}
      </div>
    </div>
  {/if}

  <!-- 3. Free Tier Providers -->
  {#if freeTierProviders.length > 0}
    <div class="flex flex-col gap-4">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 class="text-lg sm:text-xl font-semibold leading-tight text-text-main">Free Tier Providers</h2>
        <Button size="sm" variant="outline" class="text-xs w-full sm:w-auto text-text-muted hover:text-text-main" disabled={!!bulkTesting} onclick={() => testAllConnections('free', 'Free Tier', freeTierProviders)}>
          <Play class="w-3.5 h-3.5 mr-1 text-text-muted" /> {bulkTesting === 'free' ? 'Testing…' : 'Test All'}
        </Button>
      </div>
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
        {#each freeTierProviders as p (p.id)}
          <ProviderCard
            id={p.id}
            name={p.name}
            stats={p.stats}
            noAuth={p.noAuth}
            onClick={() => onSelectProvider(p.id)}
          />
        {/each}
      </div>
    </div>
  {/if}

  <!-- 4. Web Cookie Providers -->
  {#if webCookieProviders.length > 0}
    <div class="flex flex-col gap-4">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 class="text-lg sm:text-xl font-semibold leading-tight text-text-main">Web Cookie Providers <span class="text-xs font-normal text-text-muted align-middle">({webCookieProviders.length} — browser-session logins, paste your cookie to connect)</span></h2>
        <Button size="sm" variant="outline" class="text-xs w-full sm:w-auto text-text-muted hover:text-text-main" disabled={!!bulkTesting} onclick={() => testAllConnections('cookie', 'Web Cookie', webCookieProviders)}>
          <Play class="w-3.5 h-3.5 mr-1 text-text-muted" /> {bulkTesting === 'cookie' ? 'Testing…' : 'Test All'}
        </Button>
      </div>
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
        {#each webCookieProviders as p (p.id)}
          <ProviderCard
            id={p.id}
            name={p.name}
            stats={p.stats}
            noAuth={p.noAuth}
            onClick={() => onSelectProvider(p.id)}
          />
        {/each}
      </div>
    </div>
  {/if}

  <!-- 5. API Key Providers -->
  {#if apikeyProviders.length > 0}
    <div class="flex flex-col gap-4">
      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 class="text-lg sm:text-xl font-semibold leading-tight text-text-main">API Key Providers</h2>
        <Button size="sm" variant="outline" class="text-xs w-full sm:w-auto text-text-muted hover:text-text-main" disabled={!!bulkTesting} onclick={() => testAllConnections('apikey', 'API Key', apikeyProviders)}>
          <Play class="w-3.5 h-3.5 mr-1 text-text-muted" /> {bulkTesting === 'apikey' ? 'Testing…' : 'Test All'}
        </Button>
      </div>
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
        {#each visibleApikeyProviders as p (p.id)}
          <ProviderCard
            id={p.id}
            name={p.name}
            stats={p.stats}
            onClick={() => onSelectProvider(p.id)}
          />
        {/each}
      </div>
      {#if !showAllApikey && !searchQuery.trim() && statusFilter === 'all' && apikeyProviders.length > visibleApikeyProviders.length}
        <button
          type="button"
          onclick={() => (showAllApikey = true)}
          class="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-border py-2.5 text-xs font-medium text-text-muted hover:text-brand-500 hover:border-brand-500/40 transition-colors cursor-pointer"
        >
          Show all {apikeyProviders.length} providers
        </button>
      {/if}
    </div>
  {/if}
</div>
