<script lang="ts">
  import { api } from '../api/client'
  import ProviderIcon from './connections/ProviderIcon.svelte'
  import ChangelogModal from './ChangelogModal.svelte'
  import CommandPalette from './CommandPalette.svelte'
  import Menu from '../lib/ui/Menu.svelte'
  import MenuItem from '../lib/ui/MenuItem.svelte'
  import { type ActiveTab } from '../lib/router'

  let {
    activeTab = 'endpoint',
    pageTitle,
    pageDescription,
    selectedProvider = null,
    onBackToProviders,
    onMenuClick,
    onLogout,
    isSearchOpen = $bindable(false),
    onNavigate,
    requireLogin = false,
  }: {
    activeTab?: ActiveTab
    pageTitle?: string
    pageDescription?: string
    selectedProvider?: { id: string; name: string; icon: string } | null
    onBackToProviders?: () => void
    onMenuClick?: () => void
    onLogout?: () => void
    isSearchOpen?: boolean
    onNavigate?: (route: string) => void
    requireLogin?: boolean
  } = $props()

  // Theme state
  let isDark = $state(true)
  let isChangelogOpen = $state(false)
  let isLogoutNoticeOpen = $state(false)
  let logoutNoticeButton: HTMLButtonElement | undefined = $state()
  // Move focus into the dialog so keyboard and screen-reader users land on the
  // explanation rather than the menu trigger that opened it.
  $effect(() => {
    if (isLogoutNoticeOpen) logoutNoticeButton?.focus()
  })

  $effect(() => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem('cheaprouter-theme') || localStorage.getItem('theme')
      if (stored === 'light') {
        isDark = false
      } else if (stored === 'dark') {
        isDark = true
      } else {
        isDark = document.documentElement.classList.contains('dark')
      }
      applyTheme(isDark)
    }
  })

  function applyTheme(dark: boolean) {
    document.documentElement.classList.toggle('dark', dark)
    document.documentElement.classList.toggle('light', !dark)
    localStorage.setItem('cheaprouter-theme', dark ? 'dark' : 'light')
    localStorage.setItem('theme', dark ? 'dark' : 'light')
  }

  function toggleTheme() {
    isDark = !isDark
    applyTheme(isDark)
  }

  async function handleLogout() {
    // With Require login off there is no server session to end: the login view
    // would see requireLogin=false and bounce straight back here. Say so where
    // the click happened instead of looking like a failed logout (issue #1218).
    if (!requireLogin) {
      isLogoutNoticeOpen = true
      return
    }
    try {
      await api.logout()
    } catch {}
    if (onLogout) {
      onLogout()
    } else {
      window.location.assign('/login')
    }
  }

  // Dynamic route meta matching upstream layout
  interface RouteMeta {
    title: string
    description: string
    icon: string
  }

  const routeMetaMap: Record<string, RouteMeta> = {
    home: {
      title: 'Analytics',
      description: 'Gateway overview — providers, combos, keys and traffic',
      icon: 'home',
    },
    endpoint: {
      title: 'API Endpoints',
      description: 'API endpoint configuration',
      icon: 'api',
    },
    'manage-models': {
      title: 'Pipe Models',
      description: 'Activate, alias and test models across providers',
      icon: 'tune',
    },
    'api-keys': {
      title: 'API Keys',
      description: 'Manage API keys and access',
      icon: 'vpn_key',
    },
    'api-docs': {
      title: 'API Docs',
      description: 'Interactive developer documentation',
      icon: 'menu_book',
    },
    logs: {
      title: 'Logs',
      description: 'Request and response logs',
      icon: 'description',
    },
    playground: {
      title: 'Playground',
      description: 'Live multimodal testbench',
      icon: 'science',
    },
    keys: {
      title: 'CLI Tools',
      description: 'Configure CLI tools',
      icon: 'terminal',
    },
    connections: {
      title: 'Providers',
      description: 'Manage your AI provider connections',
      icon: 'dns',
    },
    combos: {
      title: 'Combos',
      description: 'Model combos with fallback',
      icon: 'layers',
    },
    analytics: {
      title: 'Usage & Analytics',
      description: 'Monitor your API usage, token consumption, and request logs',
      icon: 'bar_chart',
    },
    'token-saver': {
      title: 'Token Saver',
      description: 'Compress prompts and outputs to save tokens',
      icon: 'savings',
    },
    'cli-tools': {
      title: 'CLI Tools',
      description: 'Configure CLI tools',
      icon: 'terminal',
    },
    'media-embedding': {
      title: 'Embedding',
      description: 'Manage your Embedding providers',
      icon: 'data_array',
    },
    'media-image': {
      title: 'Text to Image',
      description: 'Manage your Text to Image providers',
      icon: 'brush',
    },
    'media-tts': {
      title: 'Text To Speech',
      description: 'Manage your Text To Speech providers',
      icon: 'record_voice_over',
    },
    'media-stt': {
      title: 'Speech To Text',
      description: 'Manage your Speech To Text providers',
      icon: 'mic',
    },
    'media-video': {
      title: 'Video',
      description: 'Manage your Video providers',
      icon: 'movie',
    },
    'media-web': {
      title: 'Web Fetch & Search',
      description: 'Configure web search and scrape tools',
      icon: 'travel_explore',
    },
    'proxy-pools': {
      title: 'Proxy Pools',
      description: 'Manage your proxy pool configurations',
      icon: 'lan',
    },
    'proxy-ip': {
      title: 'Proxy IP',
      description: 'Route providers through Proxy or Cloudflare WARP',
      icon: 'vpn_lock',
    },
    skills: {
      title: 'Agent Skills',
      description: 'Copy a link and paste to your AI to use cheaprouter-go — no install needed',
      icon: 'extension',
    },
    'console-log': {
      title: 'Console Log',
      description: 'Live server console output',
      icon: 'terminal',
    },
    terminal: {
      title: 'Console Log',
      description: 'Live server console output',
      icon: 'terminal',
    },
    jailbreak: {
      title: 'Persona',
      description: 'Per-model system-prompt injection and Gemini safety bypass',
      icon: 'masks',
    },
    settings: {
      title: 'Settings',
      description: 'Manage your preferences',
      icon: 'settings',
    },
    'global-settings': {
      title: 'Settings',
      description: 'Configure global defaults and test message',
      icon: 'tune',
    },
    plans: {
      title: 'Plans',
      description: 'Reusable per-key quota and model limit plans',
      icon: 'speed',
    },
    login: {
      title: 'Login',
      description: 'Authentication',
      icon: 'lock',
    },
  }

  let currentMeta = $derived(
    routeMetaMap[activeTab] || {
      title: pageTitle || 'Dashboard',
      description: pageDescription || '',
      icon: 'hub',
    }
  )

  let displayTitle = $derived(pageTitle || currentMeta.title)
  let displayDescription = $derived(
    pageDescription !== undefined ? pageDescription : currentMeta.description
  )
</script>

<header
  class="relative z-50 h-16 bg-vibrancy backdrop-blur-xl border-b border-border-subtle px-4 lg:px-8 flex items-center justify-between gap-4 flex-shrink-0 transition-colors"
>
  <!-- Left: Mobile menu toggle + Dynamic Title & Description -->
  <div class="flex items-center gap-3 min-w-0 flex-1">
    {#if onMenuClick}
      <button
        type="button"
        onclick={onMenuClick}
        class="lg:hidden p-1.5 rounded-lg text-text-muted hover:text-text-main hover:bg-surface-2 transition-colors cursor-pointer"
        aria-label="Toggle menu"
      >
        <span class="material-symbols-outlined text-[22px]">menu</span>
      </button>
    {/if}

    {#if activeTab === 'connections' && selectedProvider}
      <div class="flex items-center gap-2 min-w-0">
        <div class="flex items-center gap-2">
          <button
            type="button"
            onclick={onBackToProviders}
            class="hidden sm:block text-text-muted hover:text-primary transition-colors cursor-pointer text-sm font-normal"
          >
            Providers
          </button>
        </div>
        <div class="flex items-center gap-2 min-w-0">
          <span class="hidden sm:inline material-symbols-outlined text-text-muted text-base">chevron_right</span>
          <div class="flex items-center gap-2 min-w-0">
            <ProviderIcon id={selectedProvider.id} name={selectedProvider.name} size="sm" />
            <h1 class="text-base lg:text-2xl font-semibold text-text-main tracking-tight truncate">
              {selectedProvider.name}
            </h1>
          </div>
        </div>
      </div>
    {:else}
      <div class="flex items-center gap-2.5 min-w-0">
        <span class="hidden sm:block material-symbols-outlined text-primary text-xl lg:text-2xl flex-shrink-0">
          {currentMeta.icon}
        </span>
        <div class="min-w-0">
          <h1 class="text-base lg:text-lg font-semibold text-text-main truncate leading-tight tracking-tight">
            {displayTitle}
          </h1>
          {#if displayDescription}
            <p class="hidden sm:block text-xs text-text-muted truncate leading-tight mt-0.5">
              {displayDescription}
            </p>
          {/if}
        </div>
      </div>
    {/if}
  </div>

  <!-- Right: one account menu holding theme, changelog and logout, behind a
       single trigger (issue #224). The Language item is gone too: the dashboard
       ships English only, and the item's handler was an empty function, so
       clicking it did nothing (issue #240). -->
  <div class="flex items-center gap-1.5 sm:gap-2 shrink-0">
    <CommandPalette bind:isOpen={isSearchOpen} {onNavigate} />
    <Menu label="Account and display options" triggerIcon="account_circle" minWidth="15rem">
      <MenuItem
        label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
        icon={isDark ? 'light_mode' : 'dark_mode'}
        onSelect={toggleTheme}
      />
      <MenuItem label="Change Log" icon="history" onSelect={() => (isChangelogOpen = true)} />

      <div class="my-1 border-t border-border-subtle" role="separator"></div>

      <MenuItem label="Logout" icon="logout" danger onSelect={handleLogout} />
    </Menu>
  </div>
</header>

<!-- Escape closes the modal from anywhere on the page. The handler used to sit
     on the backdrop, which never receives focus, so it never fired; a
     <svelte:window> binding is the only place it actually runs. -->
<svelte:window
  onkeydown={(e) => {
    if (e.key !== 'Escape') return
    isLogoutNoticeOpen = false
  }}
/>

<!-- Logout with login disabled: there is no session to end. -->
{#if isLogoutNoticeOpen}
  <div class="fixed inset-0 z-50 flex justify-end">
    <div
      class="absolute inset-0 bg-black/55 backdrop-blur-sm"
      onclick={() => (isLogoutNoticeOpen = false)}
      role="button"
      tabindex="-1"
      aria-label="Close background"
    ></div>

    <div
      class="relative h-full w-[90vw] sm:w-full max-w-md bg-surface/85 backdrop-blur-xl border-l border-border-subtle shadow-[-16px_0_48px_-12px_rgba(0,0,0,0.75)] p-6 flex flex-col gap-4 z-10 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="logout-notice-title"
      aria-describedby="logout-notice-body"
    >
      <div class="flex items-center justify-between">
        <h2 id="logout-notice-title" class="text-base font-semibold text-text-main flex items-center gap-2">
          <span class="material-symbols-outlined text-amber-500">lock_open</span>
          Login is not required
        </h2>
        <button
          type="button"
          onclick={() => (isLogoutNoticeOpen = false)}
          class="p-1 rounded-lg text-text-muted hover:text-text-main hover:bg-surface-2 transition-colors cursor-pointer"
          aria-label="Close"
        >
          <span class="material-symbols-outlined text-[20px]">close</span>
        </button>
      </div>

      <p id="logout-notice-body" class="text-sm text-text-muted leading-relaxed">
        This dashboard is accessible without an account or session. Logout is unavailable while
        <span class="font-semibold text-text-main">Require login</span> is turned off. You can enable
        password protection in <span class="font-semibold text-text-main">Profile → Security &amp; Password</span>.
      </p>

      <div class="flex justify-end pt-1">
        <button
          bind:this={logoutNoticeButton}
          type="button"
          onclick={() => (isLogoutNoticeOpen = false)}
          class="px-4 py-2 text-sm rounded-lg bg-brand-500 hover:bg-brand-600 text-white font-medium transition-colors cursor-pointer"
        >
          Got it
        </button>
      </div>
    </div>
  </div>
{/if}

<!-- Change Log Modal -->
<ChangelogModal isOpen={isChangelogOpen} onClose={() => (isChangelogOpen = false)} />
