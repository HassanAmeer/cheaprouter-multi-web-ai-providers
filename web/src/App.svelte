<script lang="ts">
  import { onMount } from 'svelte'
  import {
    api,
    getStoredAPIKey,
    onUnauthorized,
    type APIKey,
    type Combo,
    type ProviderConnection,
    type ProviderNode,
    type Settings
  } from './api/client'
  import AnalyticsView from './components/analytics/AnalyticsView.svelte'
  import CliToolsView from './components/CliToolsView.svelte'
  import ManageModelsView from './components/ManageModelsView.svelte'
  import UsersView from './components/UsersView.svelte'
  import UserDetailView from './components/UserDetailView.svelte'
  import ProjectsView from './components/websites/ProjectsView.svelte'
  import ApiDocsView from './components/ApiDocsView.svelte'
  import PlaygroundView from './components/PlaygroundView.svelte'
  import CombosView from './components/combos/CombosView.svelte'
  import ConnectionsView from './components/connections/ConnectionsView.svelte'
  import AddProviderFromLinkModal from './components/connections/AddProviderFromLinkModal.svelte'
  import ImportProviderModal from './components/connections/ImportProviderModal.svelte'
  import { parseProviderShareHash, type ProviderShareLink } from './lib/providerShare'
  import OAuthCallbackView from './components/connections/OAuthCallbackView.svelte'
  import FlowView from './components/FlowView.svelte'
  import LoginView from './components/LoginView.svelte'
  import MediaKindView from './components/media/MediaKindView.svelte'
  import MediaProviderDetail from './components/media/MediaProviderDetail.svelte'
  import ProxyIpView from './components/ProxyIpView.svelte'
  import DatabaseView from './components/DatabaseView.svelte'
  import ProfileSettingsView from './components/ProfileSettingsView.svelte'
  import GlobalSettingsView from './components/GlobalSettingsView.svelte'
  import MediaWebView from './components/media/MediaWebView.svelte'
  import SettingsView from './components/SettingsView.svelte'
  import PlansView from './components/plans/PlansView.svelte'
  import Sidebar from './components/Sidebar.svelte'
  import Toasts from './lib/ui/Toasts.svelte'
  import { notifications } from './lib/notifications'
  import { getWebsiteScope } from './lib/websiteScope.svelte'
  import TerminalView from './components/TerminalView.svelte'
  import TokenSaverView from './components/TokenSaverView.svelte'
  import JailbreakView from './components/JailbreakView.svelte'
  import PipeModelsView from './components/PipeModelsView.svelte'
  import TopBar from './components/TopBar.svelte'
  import { DEFAULT_TAB, parseMediaProvider, parseProviderId, parseUserId, pathToTab, providerPath, userPath, mediaProviderPath, TAB_ROUTES, type ActiveTab, type MediaProviderRoute } from './lib/router'
  import { PROVIDER_CATALOG, loadProviderCatalog } from './lib/providers'
  import { getIconPath } from './components/connections/types'
  import { isNavHidden, NAV_ORDER, normalizeHiddenNav, normalizeNavOrder } from './lib/nav'
  import { setHiddenNavEntries } from './lib/navVisibility.svelte'
  import { loadPinnedNavEntries } from './lib/navFavorites.svelte'
  import { setDisplayCurrency } from './lib/currency.svelte'
  import { applyAnimationLevel } from './lib/displayPrefs'

  let activeTab = $state<ActiveTab>(
    typeof window !== 'undefined' ? pathToTab(window.location.pathname) : DEFAULT_TAB
  )
  let connections = $state<ProviderConnection[]>([])
  let providerNodes = $state<ProviderNode[]>([])
  let combos = $state<Combo[]>([])
  let apiKeys = $state<APIKey[]>([])
  let settings = $state<Settings>({})
  // True once the boot fetch has resolved, so the visibility guard can tell
  // "this deployment stores no hide list" from "the list has not arrived yet".
  let settingsLoaded = $state(false)

  // Feature Visibility: the entries the operator hid, and the arrangement they
  // moved them into. The sidebar and this guard read the same settings
  // (web/src/lib/nav.ts).
  let hiddenNav = $derived(normalizeHiddenNav(settings.navVisibility))
  let navOrder = $derived(normalizeNavOrder(settings.navVisibility))

  // Mirror the list for the components that read it outside the settings flow
  // (the API-key editor drops its Plan field with the entry).
  $effect(() => setHiddenNavEntries(hiddenNav))
  // The pinned entries are a per-operator localStorage preference, read once
  // against this build's ids so an entry removed from nav.ts leaves no pin
  // that renders nothing.
  $effect(() => loadPinnedNavEntries(NAV_ORDER))

  // A hidden tab must not stay reachable by its own URL: the panel promises the
  // entry is gone, and a bookmark or a back navigation would otherwise reopen
  // it. Settings is never hideable, so the redirect always terminates.
  //
  // The guard waits for the boot fetch: until it resolves `settings` is empty,
  // so the fallback list would bounce a deep link to an entry the operator has
  // since made visible.
  $effect(() => {
    if (!settingsLoaded) return
    if (isNavHidden(activeTab, hiddenNav)) {
      navigate('settings', true)
    }
  })

  let isLoading = $state(true)
  let isAuthChecking = $state(true)
  let isAuthenticatedState = $state(false)
  // A share link waiting to be reviewed, and the import surface that fills it.
  // The receiver modal is the only place a link is confirmed and written.
  let pendingAddLinks = $state<ProviderShareLink[]>([])
  let isImportOpen = $state(false)
  let requireLogin = $state(false)
  let isCreateComboOpen = $state(false)
  let isMobileMenuOpen = $state(false)
  // The global search palette. Ctrl+K / Cmd+K anywhere in the dashboard opens
  // it, which is why the listener lives here rather than in a component that
  // would have to be mounted first.
  let isPaletteOpen = $state(false)
  let selectedProviderId = $state<string | null>(
    typeof window !== 'undefined' ? parseProviderId(window.location.pathname) : null
  )
  let selectedUserId = $state<string | null>(
    typeof window !== 'undefined' ? parseUserId(window.location.pathname) : null
  )
  let selectedMedia = $state<MediaProviderRoute | null>(
    typeof window !== 'undefined' ? parseMediaProvider(window.location.pathname) : null
  )
  // OAuth callback tab (provider redirect target): standalone page, no login
  // gate — it only hands the code over to the dashboard tab via storage.
  let isOAuthCallback = $state(
    typeof window !== 'undefined' && window.location.pathname.replace(/\/+$/, '') === '/callback'
  )

  function navigate(tab: ActiveTab, replace = false, entityId?: string | null) {
    activeTab = tab
    selectedMedia = null
    if (tab === 'connections') {
      selectedUserId = null
      selectedProviderId = entityId || null
      const path = entityId ? providerPath(entityId) : TAB_ROUTES.connections
      if (typeof window !== 'undefined' && window.location.pathname !== path) {
        const snapshot = { tab, providerId: entityId ?? null }
        if (replace) {
          window.history.replaceState(snapshot, '', path)
        } else {
          window.history.pushState(snapshot, '', path)
        }
      }
      return
    }
    if (tab === 'users') {
      selectedProviderId = null
      selectedUserId = entityId || null
      const path = entityId ? userPath(entityId) : TAB_ROUTES.users
      if (typeof window !== 'undefined' && window.location.pathname !== path) {
        const snapshot = { tab, userId: entityId ?? null }
        if (replace) {
          window.history.replaceState(snapshot, '', path)
        } else {
          window.history.pushState(snapshot, '', path)
        }
      }
      return
    }
    selectedProviderId = null
    selectedUserId = null
    const path = TAB_ROUTES[tab]
    if (typeof window !== 'undefined' && window.location.pathname !== path) {
      const snapshot = { tab }
      if (replace) {
        window.history.replaceState(snapshot, '', path)
      } else {
        window.history.pushState(snapshot, '', path)
      }
    }
  }

  function navigateMediaProvider(kind: string, providerId: string, replace = false) {
    const path = mediaProviderPath(kind, providerId)
    activeTab = pathToTab(path)
    selectedMedia = { kind, providerId }
    selectedProviderId = null
    if (typeof window !== 'undefined' && window.location.pathname !== path) {
      const snapshot = { tab: activeTab, mediaKind: kind, mediaProviderId: providerId }
      if (replace) {
        window.history.replaceState(snapshot, '', path)
      } else {
        window.history.pushState(snapshot, '', path)
      }
    }
  }

  async function loadData() {
    // The provider catalog is the one input no provider view can render without:
    // every card reads its icon, colour and category from it. It is fetched
    // here, inside the authenticated branch, rather than at module scope,
    // because an unauthenticated fetch answers 401 and leaves the catalog empty
    // for the whole session — the login page does not need it, and a fresh
    // install would render an error where the login form belongs.
    try {
      await loadProviderCatalog()
    } catch (err) {
      console.error('provider catalog failed to load', err)
    }
    try {
      const [connsRes, nodesRes, combosRes, keysRes, settingsRes] = await Promise.all([
        api.getConnections().catch(() => []),
        api.getProviderNodes().catch(() => []),
        api.getCombos().catch(() => []),
        api.getApiKeys().catch(() => []),
        api.getSettings().catch(() => ({})),
      ])
      connections = connsRes
      providerNodes = nodesRes
      combos = combosRes
      apiKeys = keysRes
      settings = settingsRes
      // Every cost surface reads the display currency from the store, so it is
      // pushed in wherever the settings land.
      setDisplayCurrency(settingsRes.displayCurrency)
    } finally {
      settingsLoaded = true
      isLoading = false
    }
  }

  let sessionExpiryTimer: ReturnType<typeof setTimeout> | null = null

  function scheduleSessionExpiryRedirect(expiresAt: number | null) {
    if (sessionExpiryTimer) {
      clearTimeout(sessionExpiryTimer)
      sessionExpiryTimer = null
    }
    if (!expiresAt) return
    const delay = expiresAt - Date.now()
    if (delay <= 0) {
      isAuthenticatedState = false
      navigate('login', true)
      return
    }
    sessionExpiryTimer = setTimeout(() => {
      isAuthenticatedState = false
      navigate('login', true)
    }, delay)
  }

  async function checkAuth() {
    try {
      const res = await fetch('/api/auth/status')
      if (res.ok) {
        const data = await res.json()
        requireLogin = Boolean(data.requireLogin)
        const authed = Boolean(data.authenticated) || !requireLogin
        isAuthenticatedState = authed
        if (requireLogin && !authed) {
          navigate('login', true)
        } else if (requireLogin && typeof data.sessionExpiresAt === 'number') {
          scheduleSessionExpiryRedirect(data.sessionExpiresAt)
        }
      } else {
        requireLogin = true
        isAuthenticatedState = false
        navigate('login', true)
      }
    } catch {
      requireLogin = true
      isAuthenticatedState = false
      navigate('login', true)
    } finally {
      isAuthChecking = false
    }
  }

  onMount(() => {
    applyAnimationLevel()
    // A share link is read from the fragment on mount, and from the login stash
    // when the redirect to /login lost it. sessionStorage, not localStorage: a
    // pending link must not outlive the tab it was opened in.
    const stashed = sessionStorage.getItem('cheaprouter_pending_add')
    if (stashed) sessionStorage.removeItem('cheaprouter_pending_add')
    const parsed = parseProviderShareHash(stashed || window.location.hash)
    if (Array.isArray(parsed)) pendingAddLinks = parsed
    else if (parsed) pendingAddLinks = [parsed]
    // ?import=1 opens the paste surface directly. It is stashed for the same
    // reason the fragment is: navigate('login', true) drops the query string, so
    // an operator who arrives unauthenticated would otherwise land on the
    // dashboard instead of the paste surface.
    if (new URLSearchParams(window.location.search).get('import') === '1') {
      sessionStorage.setItem('cheaprouter_pending_import', '1')
    }
    if (sessionStorage.getItem('cheaprouter_pending_import') === '1') {
      sessionStorage.removeItem('cheaprouter_pending_import')
      isImportOpen = true
    }
    // Ctrl+K / Cmd+K opens the search palette from anywhere in the dashboard.
    // The guard on the modifier is what keeps a bare "k" from opening it while
    // the operator types in a field.
    function handlePaletteShortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        isPaletteOpen = !isPaletteOpen
      }
    }
    window.addEventListener('keydown', handlePaletteShortcut)
    const unsubscribeUnauthorized = onUnauthorized(() => {
      isAuthenticatedState = false
      requireLogin = true
      if (activeTab !== 'login') {
        navigate('login', true)
      }
    })

    checkAuth().then(() => {
      if (requireLogin && !isAuthenticatedState) {
        if (activeTab !== 'login') {
          navigate('login', true)
        }
      } else {
        if (activeTab === 'login') {
          navigate(DEFAULT_TAB, true)
        }
        loadData()
      }
    })

    const rawPath = window.location.pathname.replace(/\/+$/, '') || '/'
    if (isAuthenticatedState && (rawPath === '/' || rawPath === '/dashboard')) {
      window.history.replaceState({ tab: activeTab }, '', TAB_ROUTES[activeTab])
    }

    function handlePopState() {
      activeTab = pathToTab(window.location.pathname)
      selectedProviderId = parseProviderId(window.location.pathname)
      selectedUserId = parseUserId(window.location.pathname)
      selectedMedia = parseMediaProvider(window.location.pathname)
    }
    window.addEventListener('popstate', handlePopState)

    function handleRefreshApiKeys() {
      api.getApiKeys().then((keysRes) => {
        apiKeys = keysRes
      }).catch(() => {})
    }
    window.addEventListener('cheaprouter:refresh-api-keys', handleRefreshApiKeys)

    // Tabs whose own content is drawn from `connections` / `providerNodes`.
    // Every other tab (Usage, Quota, Token Saver, Settings, …) renders
    // nothing from these lists, so the poll below would be re-fetching 28 KB
    // every ten seconds for a page that cannot change.
    const READS_CONNECTIONS: ActiveTab[] = [
      'connections',
      'combos',
      'proxy-ip',
    'database',
      'media-embedding',
      'media-image',
      'media-tts',
      'media-stt',
      'media-video',
      'media-systemone',
      'media-web',
    ]
    const interval = setInterval(async () => {
      if (typeof document !== 'undefined' && document.hidden) return
      if (requireLogin && !isAuthenticatedState) return
      // A tab that does not draw these lists gets them from the navigation
      // that leaves it: `loadData()` runs on the way in, so the poll only has
      // to keep an already-visible list fresh.
      if (!READS_CONNECTIONS.includes(activeTab)) return
      try {
        const [connsRes, nodesRes] = await Promise.all([
          api.getConnections().catch(() => null),
          api.getProviderNodes().catch(() => null)
        ])
        if (connsRes) connections = connsRes
        if (nodesRes) providerNodes = nodesRes
      } catch {
        // silent refresh error
      }
    }, 10000)

    return () => {
      clearInterval(interval)
      window.removeEventListener('popstate', handlePopState)
      window.removeEventListener('cheaprouter:refresh-api-keys', handleRefreshApiKeys)
      window.removeEventListener('keydown', handlePaletteShortcut)
      unsubscribeUnauthorized()
    }
  })

  const websiteScope = getWebsiteScope()

  const GLOBAL_TABS = new Set<ActiveTab>([
    'flow',
    'connections',
    'proxy-ip',
    'database',
    'media-embedding',
    'media-image',
    'media-tts',
    'media-stt',
    'media-video',
    'media-systemone',
    'media-web',
    'projects',
    'settings',
    'global-settings',
    'console-log',
  ])

  $effect(() => {
    if (activeTab === 'login') return
    if (!websiteScope.isLoading && websiteScope.activeWebsite === null && !GLOBAL_TABS.has(activeTab)) {
      navigate('projects', true)
    }
  })
  let scopedApiKeys = $derived(
    websiteScope.selectedWebsiteId === 'all'
      ? apiKeys
      : apiKeys.filter(
          (k) => (k as APIKey & { userId?: string }).userId === websiteScope.selectedWebsiteId
        )
  )

  let activeConnectionsCount = $derived(connections.filter((c) => c.isActive === 1).length)

  const scopedAllowedProviders = $derived.by(() => {
    const pid = websiteScope.selectedWebsiteId
    if (!pid || pid === 'all' || typeof localStorage === 'undefined') return null
    try {
      const raw = localStorage.getItem(`cheaprouter_project_providers_${pid}`)
      if (!raw) return null
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? new Set<string>(parsed.map((s) => String(s).toLowerCase())) : null
    } catch {
      return null
    }
  })

  const scopedConnections = $derived(
    scopedAllowedProviders
      ? connections.filter((c) => scopedAllowedProviders.has(c.provider.toLowerCase()))
      : connections
  )

  const scopedProviderNodes = $derived(
    scopedAllowedProviders
      ? providerNodes.filter(
          (n) =>
            scopedAllowedProviders.has(n.id.toLowerCase()) ||
            (n.prefix && scopedAllowedProviders.has(n.prefix.toLowerCase()))
        )
      : providerNodes
  )

  const scopedCombos = $derived.by(() => {
    const pid = websiteScope.selectedWebsiteId
    if (!pid || pid === 'all' || typeof localStorage === 'undefined') return combos
    try {
      const raw = localStorage.getItem(`cheaprouter_project_combos_${pid}`)
      if (!raw) return combos
      const allowed: string[] = JSON.parse(raw)
      if (!Array.isArray(allowed) || allowed.length === 0) return combos
      const set = new Set(allowed)
      return combos.filter(
        (c) => set.has(c.id) || set.has(c.name) || (c as Combo & { userId?: string }).userId === pid
      )
    } catch {
      return combos
    }
  })
  // Connections whose last probe or request failed. `lastError` is what the
  // detail page reads, so the badge counts the same thing the operator would
  // see there rather than a second opinion about health.
  let failingConnections = $derived(
    connections.filter((c) => c.isActive === 1 && !!c.lastError).length
  )
  let selectedMediaCatalogItem = $derived.by(() => {
    if (!selectedMedia) return null
    return PROVIDER_CATALOG.find((p) => p.id === selectedMedia!.providerId) || null
  })
  let selectedProviderMeta = $derived.by(() => {
    if (selectedMedia && selectedMediaCatalogItem) {
      return {
        id: selectedMedia.providerId,
        name: selectedMediaCatalogItem.name || selectedMedia.providerId,
        icon: getIconPath(selectedMedia.providerId)
      }
    }
    if (activeTab !== 'connections' || !selectedProviderId) return null
    const node = providerNodes.find((n) => n.id === selectedProviderId)
    const cat = PROVIDER_CATALOG.find((p) => p.id === selectedProviderId)
    return {
      id: selectedProviderId,
      name: node?.name || cat?.name || selectedProviderId,
      icon: getIconPath(selectedProviderId, node?.apiType)
    }
  })
  const pageMeta: Record<ActiveTab, { title: string; description: string }> = {
    login: { title: 'Login', description: 'Authenticate to access cheaprouter-go' },
    home: { title: 'Analytics', description: 'Gateway overview — providers, combos, keys and traffic' },
    flow: { title: 'Flow', description: 'Step-by-step setup and request routing flow' },
    'manage-models': { title: 'Pipe Models', description: 'Activate, alias and test models across providers' },
    'api-keys': { title: 'API Keys', description: 'Manage API keys and access' },
    'api-docs': { title: 'API Docs', description: 'Interactive developer documentation' },
    logs: { title: 'Logs', description: 'Request and response logs' },
    playground: { title: 'Playground', description: 'Live multimodal testbench' },
    connections: { title: 'Providers & Endpoints', description: 'Manage your AI provider connections' },
    combos: { title: 'Combo & Routing', description: 'Model combos and failover strategies' },
    // The two moved tabs are sections of the Usage page, so the TopBar keeps
    // the Usage title and the section's own header below it names the section.
    'usage-cache': { title: 'Usage & Analytics', description: 'Monitor your API usage, token consumption, and request logs' },
    'usage-compression': { title: 'Usage & Analytics', description: 'Monitor your API usage, token consumption, and request logs' },
    analytics: { title: 'Usage & Analytics', description: 'Monitor your API usage, token consumption, and request logs' },
    'token-saver': { title: 'Token Saver', description: 'Compress prompts and outputs to save tokens' },
    'cli-tools': { title: 'CLI Tools', description: 'Configure CLI tools and API keys' },
    'media-embedding': { title: 'Embedding Models', description: 'Vector embeddings and semantic retrieval' },
    'media-image': { title: 'Text to Image', description: 'Image generation and transformation models' },
    'media-tts': { title: 'Text to Speech', description: 'Voice synthesis and audio generation models' },
    'media-stt': { title: 'Speech to Text', description: 'Audio transcription and speech recognition models' },
    'media-systemone': { title: 'System One', description: 'Structured state evaluation models' },
    'media-web': { title: 'Web Fetch & Search', description: 'Configure web search and scrape tools' },
    'proxy-ip': { title: 'Proxy IP', description: 'Route providers through Proxy or Cloudflare WARP' },
    'pipe-models': { title: 'Pipe Models', description: 'Reseller and models studio' },
    'media-video': { title: 'Text to Video', description: 'Video generation models' },
    users: { title: 'Users', description: 'Manage users, plans and access' },
    projects: { title: 'Projects', description: 'Projects, scopes and websites' },
    keys: { title: 'API Keys', description: 'Manage API keys and access' },
    database: { title: 'Database', description: 'SQLite + WAL backup, import, seed, and format' },
    'console-log': { title: 'Console Log', description: 'Live server console output' },
    terminal: { title: 'Console Log', description: 'Live server console output' },
    settings: { title: 'Settings', description: 'Manage your preferences and configuration' },
    'global-settings': { title: 'Settings', description: 'Configure global defaults and test message' },
    plans: { title: 'Plans', description: 'Reusable per-key quota and model limit plans' },
    jailbreak: { title: 'Persona', description: 'Per-model system-prompt injection and Gemini safety bypass' },
  }

  function handleOpenNewCombo() {
    navigate('combos')
    isCreateComboOpen = true
  }
</script>

{#if isOAuthCallback}
  <OAuthCallbackView />
{:else if isAuthChecking}
  <div class="min-h-screen flex items-center justify-center bg-bg p-4">
    <div class="text-center">
      <div class="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      <p class="text-text-muted mt-4">Loading...</p>
    </div>
  </div>
{:else if (requireLogin && !isAuthenticatedState) || activeTab === 'login'}
  <LoginView
    onSuccess={() => {
      isAuthenticatedState = true
      loadData()
      if (activeTab === 'login') {
        navigate(DEFAULT_TAB)
      }
    }}
  />
{:else}
  <div class="flex h-screen w-full overflow-hidden bg-bg text-text-main font-body transition-colors duration-300">
    <Toasts />
    {#if isImportOpen}
      <ImportProviderModal
        isOpen
        onClose={() => {
          isImportOpen = false
          // Drop ?import=1 so a reload does not reopen the modal.
          if (typeof window !== 'undefined' && window.location.search.includes('import=1')) {
            const url = new URL(window.location.href)
            url.searchParams.delete('import')
            window.history.replaceState({ tab: activeTab }, '', url.pathname + url.hash)
          }
        }}
        onImport={(links) => {
          isImportOpen = false
          pendingAddLinks = links
        }}
      />
    {/if}
    {#if pendingAddLinks.length}
      <AddProviderFromLinkModal
        isOpen
        links={pendingAddLinks}
        onClose={() => (pendingAddLinks = [])}
        onDone={(prov, added, skipped) => {
          pendingAddLinks = []
          loadData()
          navigate('connections', false, prov)
          if (added > 0 || skipped > 0) {
            notifications.success(`${added} model(s) added to ${prov}${skipped ? `, ${skipped} skipped` : ''}`)
          } else {
            notifications.success(`Provider ${prov} added`)
          }
        }}
      />
    {/if}
    <!-- Mobile sidebar drawer backdrop -->
    {#if isMobileMenuOpen}
      <div
        class="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm lg:hidden"
        onclick={() => (isMobileMenuOpen = false)}
        onkeydown={(e) => e.key === 'Escape' && (isMobileMenuOpen = false)}
        role="button"
        tabindex="-1"
        aria-label="Close menu backdrop"
      ></div>
    {/if}

    <!-- Left Sidebar -->
    <!-- z-50 is the mobile drawer's layer, above its backdrop at z-40. On
         desktop the wrapper returns to normal flow (lg:static), and an index
         there made it a sibling stacking context above the content column:
         every dialog opened inside <main> painted underneath the sidebar and
         lost its left edge (issue #729). lg:z-auto drops the index exactly
         where the drawer becomes the static column. -->
    <div
      class="fixed inset-y-0 left-0 z-50 lg:static lg:z-auto transition-transform duration-300 transform lg:transform-none {isMobileMenuOpen
        ? 'translate-x-0'
        : '-translate-x-full lg:translate-x-0 pointer-events-none lg:pointer-events-auto'}"
    >
      <Sidebar
        bind:activeTab
        navigate={(tab, replace) => {
          navigate(tab, replace, null)
        }}
        activeConnections={activeConnectionsCount}
        totalConnections={connections.length}
        comboCount={scopedCombos.length}
        apiKeyCount={scopedApiKeys.length}
        failingConnections={failingConnections}
        onClose={() => (isMobileMenuOpen = false)}
        hiddenNav={hiddenNav}
        navOrder={navOrder}
        brandName={settings.appName || ''}
        brandLogo={settings.appLogoUrl || ''}
      />
    </div>

    <!-- Main Viewport (TopBar + Scrollable Canvas) -->
    <div class="flex-1 flex flex-col min-w-0 h-full relative isolate">
      <!-- Faint grid background (upstream landing-grid) -->
      <div class="landing-grid absolute inset-0 pointer-events-none -z-10" aria-hidden="true"></div>

      <TopBar
        {activeTab}
        pageTitle={pageMeta[activeTab]?.title}
        pageDescription={pageMeta[activeTab]?.description}
        selectedProvider={selectedProviderMeta}
        onBackToProviders={() => navigate('connections', false, null)}
        onMenuClick={() => (isMobileMenuOpen = !isMobileMenuOpen)}
        onLogout={() => {
          isAuthenticatedState = false
          navigate('login')
        }}
        bind:isSearchOpen={isPaletteOpen}
        onNavigate={(route) => {
          window.history.pushState({}, '', route)
          activeTab = pathToTab(route)
          selectedProviderId = parseProviderId(route)
          selectedUserId = parseUserId(route)
          selectedMedia = parseMediaProvider(route)
        }}
      />

      <!-- Canvas padding steps down on a phone: p-6/p-10 is a desktop
           register, a 390px viewport gets half of it, and the bottom inset
           keeps the iOS home indicator off the last control. -->
      <main
        class="flex-1 overflow-y-auto {activeTab === 'users' ? 'no-scrollbar' : 'custom-scrollbar'} pb-safe {activeTab === 'connections' && selectedProviderId ? 'px-6 py-6 sm:px-10 sm:py-8' : activeTab === 'combos' ? 'px-3 py-4 sm:px-5 sm:py-6 lg:px-6' : activeTab === 'users' || activeTab === 'api-keys' || activeTab === 'keys' ? 'px-4 py-4 sm:px-6 sm:py-6 lg:py-8' : 'px-4 py-4 sm:p-6 lg:p-8'}"
      >
        <div class={activeTab === 'combos' || activeTab === 'manage-models' || activeTab === 'pipe-models' || activeTab === 'users' || activeTab === 'api-keys' || activeTab === 'keys' || activeTab === 'api-docs' || activeTab === 'analytics' || activeTab === 'playground' || (activeTab === 'connections' && selectedProviderId) ? 'w-full' : activeTab === 'projects' ? 'max-w-[92rem] mx-auto' : 'max-w-7xl mx-auto'}>
          {#if isLoading}
            <div class="space-y-6 py-2" role="status" aria-label="Loading dashboard">
              <div class="flex flex-wrap items-center justify-between gap-4">
                <div class="space-y-2">
                  <div class="shimmer h-7 w-48 rounded-[10px]"></div>
                  <div class="shimmer h-4 w-72 rounded-md"></div>
                </div>
                <div class="flex items-center gap-2">
                  <div class="shimmer h-9 w-28 rounded-[10px]"></div>
                  <div class="shimmer h-9 w-28 rounded-[10px]"></div>
                </div>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {#each [0, 1, 2, 3] as i (i)}
                  <div class="bg-surface border border-border-subtle rounded-[14px] p-5 space-y-3">
                    <div class="shimmer h-3.5 w-24 rounded-md"></div>
                    <div class="shimmer h-7 w-28 rounded-[10px]"></div>
                    <div class="shimmer h-3 w-32 rounded-md"></div>
                  </div>
                {/each}
              </div>
              <div class="bg-surface border border-border-subtle rounded-[14px] p-6 space-y-4">
                <div class="shimmer h-5 w-40 rounded-md"></div>
                <div class="shimmer h-52 w-full rounded-[12px]"></div>
              </div>
            </div>
          {:else}
            {#if activeTab === 'flow'}
              <FlowView {navigate} />
            {:else if activeTab === 'connections'}
              <ConnectionsView
                connections={scopedConnections}
                providerNodes={scopedProviderNodes}
                onRefresh={loadData}
                bind:selectedProviderId
                onSelectProvider={(id) => navigate('connections', false, id)}
                onBackToOverview={() => navigate('connections', false, null)}
                onImport={() => (isImportOpen = true)}
              />
            {:else if activeTab === 'combos'}
              <CombosView combos={scopedCombos} connections={scopedConnections} providerNodes={scopedProviderNodes} onRefresh={loadData} bind:isCreatingOpen={isCreateComboOpen} />
            {:else if activeTab === 'logs'}
              <AnalyticsView connections={scopedConnections} providerNodes={scopedProviderNodes} combos={scopedCombos} apiKeys={scopedApiKeys} tab={'analytics'} initialSection={'details'} onNavigate={(next) => navigate(next)} />
            {:else if activeTab === 'home' || activeTab === 'analytics' || activeTab === 'usage-cache' || activeTab === 'usage-compression'}
              <!-- Cache and Compression Analytics are Usage sections (#200);
                   AnalyticsView renders all four sections under one header. -->
              <AnalyticsView connections={scopedConnections} providerNodes={scopedProviderNodes} combos={scopedCombos} apiKeys={scopedApiKeys} tab={activeTab === 'home' ? 'analytics' : activeTab} onNavigate={(next) => navigate(next)} />
            {:else if activeTab === 'manage-models' || activeTab === 'pipe-models'}
              <PipeModelsView />
            {:else if activeTab === 'projects'}
              <ProjectsView {navigate} {connections} />
            {:else if activeTab === 'users' || activeTab === 'api-keys' || activeTab === 'keys'}
              {#if selectedUserId}
                <UserDetailView
                  userId={selectedUserId}
                  onBack={() => navigate('users')}
                  onNavigate={(next) => navigate(next)}
                />
              {:else}
                <UsersView onSelectUser={(u) => navigate('users', false, u.id)} />
              {/if}
            {:else if activeTab === 'api-docs'}
              <ApiDocsView />
            {:else if activeTab === 'playground'}
              <PlaygroundView connections={scopedConnections} />
            {:else if activeTab === 'token-saver'}
              <TokenSaverView {settings} onRefresh={loadData} />
            {:else if activeTab === 'cli-tools'}
              <CliToolsView apiKeys={scopedApiKeys} onRefresh={loadData} />
            {:else if activeTab === 'media-embedding'}
              {#if selectedMedia && selectedMediaCatalogItem}
                <MediaProviderDetail
                  provider={selectedMediaCatalogItem}
                  kind="embedding"
                  connections={scopedConnections}
                  apiKeys={scopedApiKeys}
                  {settings}
                  onBack={() => {
                    selectedMedia = null
                    navigate('media-embedding')
                  }}
                  onRefresh={loadData}
                />
              {:else}
                <MediaKindView
                  kind="embedding"
                  connections={scopedConnections}
                  apiKeys={scopedApiKeys}
                  {settings}
                  combos={scopedCombos}
                  onRefresh={loadData}
                  onSelectProvider={(k, id) => navigateMediaProvider(k, id)}
                />
              {/if}
            {:else if activeTab === 'media-image'}
              {#if selectedMedia && selectedMediaCatalogItem}
                <MediaProviderDetail
                  provider={selectedMediaCatalogItem}
                  kind="image"
                  connections={scopedConnections}
                  apiKeys={scopedApiKeys}
                  {settings}
                  onBack={() => {
                    selectedMedia = null
                    navigate('media-image')
                  }}
                  onRefresh={loadData}
                />
              {:else}
                <MediaKindView
                  kind="image"
                  connections={scopedConnections}
                  apiKeys={scopedApiKeys}
                  {settings}
                  combos={scopedCombos}
                  onRefresh={loadData}
                  onSelectProvider={(k, id) => navigateMediaProvider(k, id)}
                />
              {/if}
            {:else if activeTab === 'media-tts'}
              {#if selectedMedia && selectedMediaCatalogItem}
                <MediaProviderDetail
                  provider={selectedMediaCatalogItem}
                  kind="tts"
                  connections={scopedConnections}
                  apiKeys={scopedApiKeys}
                  {settings}
                  onBack={() => {
                    selectedMedia = null
                    navigate('media-tts')
                  }}
                  onRefresh={loadData}
                />
              {:else}
                <MediaKindView
                  kind="tts"
                  connections={scopedConnections}
                  apiKeys={scopedApiKeys}
                  {settings}
                  combos={scopedCombos}
                  onRefresh={loadData}
                  onSelectProvider={(k, id) => navigateMediaProvider(k, id)}
                />
              {/if}
            {:else if activeTab === 'media-stt'}
              {#if selectedMedia && selectedMediaCatalogItem}
                <MediaProviderDetail
                  provider={selectedMediaCatalogItem}
                  kind="stt"
                  connections={scopedConnections}
                  apiKeys={scopedApiKeys}
                  {settings}
                  onBack={() => {
                    selectedMedia = null
                    navigate('media-stt')
                  }}
                  onRefresh={loadData}
                />
              {:else}
                <MediaKindView
                  kind="stt"
                  connections={scopedConnections}
                  apiKeys={scopedApiKeys}
                  {settings}
                  combos={scopedCombos}
                  onRefresh={loadData}
                  onSelectProvider={(k, id) => navigateMediaProvider(k, id)}
                />
              {/if}
            {:else if activeTab === 'media-video'}
              {#if selectedMedia && selectedMediaCatalogItem}
                <MediaProviderDetail
                  provider={selectedMediaCatalogItem}
                  kind="video"
                  connections={scopedConnections}
                  apiKeys={scopedApiKeys}
                  {settings}
                  onBack={() => {
                    selectedMedia = null
                    navigate('media-video')
                  }}
                  onRefresh={loadData}
                />
              {:else}
                <MediaKindView
                  kind="video"
                  connections={scopedConnections}
                  apiKeys={scopedApiKeys}
                  {settings}
                  combos={scopedCombos}
                  onRefresh={loadData}
                  onSelectProvider={(k, id) => navigateMediaProvider(k, id)}
                />
              {/if}
            {:else if activeTab === 'media-systemone'}
              {#if selectedMedia && selectedMediaCatalogItem}
                <MediaProviderDetail
                  provider={selectedMediaCatalogItem}
                  kind={selectedMedia.kind as any}
                  connections={scopedConnections}
                  apiKeys={scopedApiKeys}
                  {settings}
                  onBack={() => {
                    selectedMedia = null
                    navigate('media-systemone')
                  }}
                  onRefresh={loadData}
                />
              {:else}
                <MediaKindView
                  kind="systemone"
                  connections={scopedConnections}
                  apiKeys={scopedApiKeys}
                  {settings}
                  combos={scopedCombos}
                  onRefresh={loadData}
                  onSelectProvider={(k, id) => navigateMediaProvider(k, id)}
                />
              {/if}
            {:else if activeTab === 'media-web'}
              {#if selectedMedia && selectedMediaCatalogItem}
                <MediaProviderDetail
                  provider={selectedMediaCatalogItem}
                  kind={selectedMedia.kind as any}
                  connections={scopedConnections}
                  apiKeys={scopedApiKeys}
                  {settings}
                  onBack={() => {
                    selectedMedia = null
                    navigate('media-web')
                  }}
                  onRefresh={loadData}
                />
              {:else}
                <MediaWebView
                  {connections}
                  combos={scopedCombos}
                  onRefresh={loadData}
                  onSelectProvider={(kind, id) => navigateMediaProvider(kind, id)}
                />
              {/if}
            {:else if activeTab === 'proxy-ip'}
              <ProxyIpView {connections} />
            {:else if activeTab === 'database'}
              <DatabaseView />
            {:else if activeTab === 'console-log' || activeTab === 'terminal'}
              <TerminalView />
            {:else if activeTab === 'settings'}
              <ProfileSettingsView {settings} onRefresh={loadData} />
            {:else if activeTab === 'global-settings'}
              <GlobalSettingsView />
            {:else if activeTab === 'plans'}
              <PlansView />
            {:else if activeTab === 'jailbreak'}
              <JailbreakView />
            {/if}
          {/if}
        </div>
      </main>
    </div>
  </div>
{/if}
