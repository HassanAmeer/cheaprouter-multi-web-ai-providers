<script lang="ts">
  import { TAB_ROUTES, type ActiveTab } from '../lib/router'
  import { isNavLinkActive, NAV_GROUPS, orderedNavGroups } from '../lib/nav'
  import { navBadgeFor } from '../lib/navBadges'
  import {
    isFavoritesEnabled,
    isIconRailEnabled,
    loadSidebarPrefs,
  } from '../lib/sidebarPrefs.svelte'
  import { pinnedNavEntries } from '../lib/navFavorites.svelte'
  import WebsiteSelector from './websites/WebsiteSelector.svelte'
  import { getWebsiteScope } from '../lib/websiteScope.svelte'
  import { api } from '../api/client'

  const scope = getWebsiteScope()

  async function handleLogout() {
    try {
      await api.logout()
    } finally {
      window.location.reload()
    }
  }

  export type { ActiveTab }
  let {
    activeTab = $bindable('endpoint'),
    navigate = (tab: ActiveTab) => {
      activeTab = tab
    },
    activeConnections = 0,
    totalConnections = 0,
    comboCount = 0,
    apiKeyCount = 0,
    failingConnections = 0,
    onClose,
    hiddenNav,
    navOrder,
    brandName = '',
    brandLogo = '',
  }: {
    activeTab: ActiveTab
    navigate?: (tab: ActiveTab, replace?: boolean) => void
    activeConnections?: number
    totalConnections?: number
    comboCount?: number
    apiKeyCount?: number
    failingConnections?: number
    onClose?: () => void
    hiddenNav?: string[]
    navOrder?: string[]
    brandName?: string
    brandLogo?: string
  } = $props()
  const version = __APP_VERSION__ || ''
  // The white-label branding card in Settings writes these two; an empty value
  // falls back to the project's own name and favicon, so an operator who never
  // opens that card sees exactly what the sidebar showed before.
  const displayBrandName = $derived(brandName || 'cheaprouter-go')
  const displayBrandLogo = $derived(brandLogo || '/favicon.svg')

  // Which accordions are open, by id, and which labelled groups are collapsed.
  // Two sets rather than one, because the two answer opposite questions: an
  // accordion starts folded and the set says what was opened, while a group
  // starts open and its set says what was collapsed. One set holding both would
  // need a naming convention to tell them apart, and the day someone adds a
  // third kind it breaks.
  //
  // Both are persisted because an operator who folds Media Providers once means
  // it — the sidebar is the surface they arrange, not a dialog they dismiss.
  const ACCORDION_STATE_KEY = 'cheaprouter-nav-accordions'
  const GROUP_STATE_KEY = 'cheaprouter-nav-groups'
  let openAccordions = $state<Set<string>>(new Set())
  let collapsedGroups = $state<Set<string>>(new Set())
  $effect(() => {
    try {
      const raw = localStorage.getItem(ACCORDION_STATE_KEY)
      if (raw) {
        const ids: unknown = JSON.parse(raw)
        if (Array.isArray(ids)) {
          openAccordions = new Set(ids.filter((id): id is string => typeof id === 'string'))
        }
      }
    } catch {
      // An unreadable value is the same as none: every accordion starts folded.
    }
    try {
      const raw = localStorage.getItem(GROUP_STATE_KEY)
      if (raw) {
        const ids: unknown = JSON.parse(raw)
        if (Array.isArray(ids)) {
          collapsedGroups = new Set(ids.filter((id): id is string => typeof id === 'string'))
        }
      }
    } catch {
      // An unreadable value is the same as none: every group starts open.
    }
  })
  let settingsGroupOpen = $state(false)

  function toggleAccordion(id: string) {
    const next = new Set(openAccordions)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    openAccordions = next
    try {
      localStorage.setItem(ACCORDION_STATE_KEY, JSON.stringify([...next]))
    } catch {
      // A private-mode browser that refuses the write still gets the toggle.
    }
  }
  /** Folds or unfolds a labelled group. Groups start open, so this inverts. */
  function toggleGroup(id: string) {
    const next = new Set(collapsedGroups)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    collapsedGroups = next
    try {
      localStorage.setItem(GROUP_STATE_KEY, JSON.stringify([...next]))
    } catch {
      // A private-mode browser that refuses the write still gets the toggle.
    }
  }

  function handleNav(tab: ActiveTab, e?: MouseEvent) {
    if (e) {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || (e.button !== undefined && e.button !== 0)) return
      e.preventDefault()
    }
    navigate(tab)
    onClose?.()
  }

  // The sidebar and the Settings > Sidebar switch read the same entry list
  // (web/src/lib/nav.ts), so a hidden entry is hidden in both.
  const navGroups = $derived(orderedNavGroups(hiddenNav, navOrder))
  // Favorites: the pinned rows, drawn above the groups. The section is off
  // when the operator turns it off in Settings, and empty until they pin
  // something, so an untouched install shows no change.
  // Read once at boot, then re-render on the same tick the Settings switch
  // writes: the store is shared, so no event or poll has to carry the change
  // between two siblings in the same tab.
  $effect(() => {
    loadSidebarPrefs()
  })
  // Derived rather than copied: a local $state would need a second effect to
  // stay in step, and the store is already reactive.
  const favoritesEnabled = $derived(isFavoritesEnabled())
  const iconRail = $derived(isIconRailEnabled())
  // Every entry this build draws, so a pin naming a removed id is dropped
  // rather than rendered as a dead row.
  const allEntries = $derived(
    NAV_GROUPS.flatMap((group) =>
      group.entries.flatMap((entry) => (entry.kind === 'accordion' ? entry.children : [entry]))
    )
  )
  // The counts beside an entry. Built once per change rather than per row, and
  // null for most entries: a badge is a fact the operator would otherwise open
  // a page to learn, so a number that only restates the label is decoration.
  const badgeInput = $derived({
    totalConnections,
    activeConnections,
    comboCount,
    apiKeyCount,
    failingConnections,
  })
  function badgeFor(id: string) {
    return navBadgeFor(id, badgeInput)
  }
  const pinnedRows = $derived(
    pinnedNavEntries()
      .map((id) => allEntries.find((entry) => entry.id === id))
      .filter((entry): entry is NonNullable<typeof entry> => entry !== undefined)
  )
  // A pinned row the operator later hid is not drawn: the hide list is the
  // stronger statement, and the pin survives for when the entry comes back.
  const visiblePins = $derived(
    pinnedRows.filter((entry) => !(hiddenNav ?? []).includes(entry.id))
  )
</script>

<aside
  class="flex h-full max-h-screen {iconRail
    ? 'w-[56px]'
    : 'w-72'} flex-col overflow-hidden border-r border-border-subtle bg-sidebar backdrop-blur-xl transition-all duration-300 flex-shrink-0 select-none z-30"
>
  {#if scope.activeWebsite === null}
  <!-- Brand header: cheaprouter-go with official favicon.svg logo -->
  <div class="p-2 flex flex-col shrink-0">
    <a
      href={TAB_ROUTES.endpoint}
      onclick={(e) => handleNav('endpoint', e)}
      class="flex items-center {iconRail ? 'justify-center' : 'gap-2'} cursor-pointer group"
      title={iconRail ? displayBrandName : undefined}
    >
      <div
        class="flex items-center justify-center {iconRail ? 'w-full h-14' : 'size-16'} flex-shrink-0 bg-transparent p-0 m-0 group-hover:scale-105 transition-transform overflow-hidden"
      >
        <img
          src={displayBrandLogo}
          alt={displayBrandName}
          class="w-full h-full object-contain bg-transparent block"
        />
      </div>
      {#if !iconRail}
        <div class="flex flex-col min-w-0">
          <h1 class="text-xl font-semibold tracking-tight text-text-main truncate leading-snug">
            {displayBrandName}
          </h1>
          <span class="text-xs text-text-muted leading-tight">
            {version ? `v${version}` : ''}
          </span>
        </div>
      {/if}
    </a>
  </div>
  {/if}

  <!-- Navigation -->
  <nav
    class="flex-1 min-h-0 flex flex-col {iconRail ? 'px-2' : 'px-4'} py-2 space-y-0.5 overflow-y-auto custom-scrollbar"
  >
    {#if favoritesEnabled && visiblePins.length > 0}
      <div class="{iconRail ? '' : 'pt-1'} space-y-0.5">
        {#if !iconRail}
          <p class="px-3 text-xs font-semibold text-text-muted/60 uppercase tracking-wider mb-2">
            Pinned
          </p>
        {/if}
        {#each visiblePins as entry (entry.id)}
          {@const pinActive = isNavLinkActive(entry.id, activeTab)}
          {@const pinBadge = badgeFor(entry.id)}
          <a
            href={TAB_ROUTES[entry.id]}
            onclick={(e) => handleNav(entry.id, e)}
            title={iconRail ? entry.label : undefined}
            class="flex items-center {iconRail
              ? 'justify-center'
              : 'gap-3'} px-3 py-1.5 rounded-lg transition-all group cursor-pointer {pinActive
              ? 'bg-primary/10 text-primary font-medium'
              : 'text-text-muted hover:bg-surface-2 hover:text-text-main'}"
          >
            <span
              class="material-symbols-outlined text-[18px] {pinActive
                ? 'fill-1'
                : 'group-hover:text-primary transition-colors'}">{entry.icon}</span
            >
            {#if !iconRail}
              <span class="text-[13px] flex-1">{entry.label}</span>
            {/if}
            {#if pinBadge && !iconRail}
              <span
                title={pinBadge.title}
                class="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums {pinBadge.tone ===
                'warn'
                  ? 'bg-warning/15 text-warning'
                  : 'bg-surface-2 text-text-subtle'}">{pinBadge.text}</span
              >
            {/if}
          </a>
        {/each}
        {#if !iconRail}
          <div class="my-2 border-t border-border-subtle"></div>
        {/if}
      </div>
    {/if}
    {#if scope.activeWebsite !== null}
      <!-- Selected project top bar: Back button + Project Dropdown -->
      <div class="flex items-center gap-1.5">
        <button
          type="button"
          onclick={() => (scope.selectedWebsiteId = 'all')}
          title="Back to Providers & Projects"
          class="p-1 text-text-muted hover:text-text-main transition-colors cursor-pointer shrink-0"
        >
          <span class="material-symbols-outlined text-[20px] block">chevron_left</span>
        </button>
        <div class="flex-1 min-w-0">
          <WebsiteSelector {iconRail} />
        </div>
      </div>
    {/if}
    {#each navGroups.filter((g) => (scope.activeWebsite === null ? g.id === 'top' || g.id === 'system' : g.id !== 'top' && g.id !== 'system' && g.id !== 'bottom')) as group (group.id)}
      <!-- A labelled group folds like an accordion does, so an operator on a
           short screen can press the sections they are not using. Open is the
           default: the set holds the *collapsed* ids, so a build that never
           wrote one draws every group the way it always did. The group holding
           the active entry stays open whatever was stored, because folding it
           would hide the page the operator is looking at. -->
      {@const holdsActiveTab = group.entries.some((entry) =>
        entry.kind === 'accordion'
          ? entry.children.some((child) => isNavLinkActive(child.id, activeTab))
          : isNavLinkActive(entry.id, activeTab)
      )}
      {@const groupOpen =
        !group.label ||
        iconRail ||
        holdsActiveTab ||
        !collapsedGroups.has(`group:${group.id}`)}
      <div class="{group.label && group.id !== 'system' ? 'pt-3 mt-2' : ''} space-y-0.5">
        {#if group.label && group.id !== 'system' && group.label.toLowerCase() !== 'cheapproxy' && !iconRail}
          <!-- A labelled group folds like an accordion does, so an operator on
               a short screen can press the sections they are not using. The
               group holding the active entry stays open whatever was stored:
               folding it would hide the page the operator is looking at. -->
          <button
            type="button"
            onclick={() => toggleGroup(`group:${group.id}`)}
            aria-expanded={groupOpen}
            class="w-full flex items-center gap-1.5 py-2.5 sm:py-0 px-3 mb-2 text-text-muted/60 uppercase tracking-wider cursor-pointer"
          >
            <span class="text-xs font-semibold">{group.label}</span>
            <span
              class="material-symbols-outlined text-[14px] transition-transform duration-200 {groupOpen
                ? ''
                : '-rotate-90'}"
              >expand_more</span
            >
          </button>
        {/if}

        {#if groupOpen || group.label?.toLowerCase() === 'cheapproxy'}
          {#each group.entries.filter((e) => scope.activeWebsite === null || (e.id !== 'settings' && e.id !== 'proxy-pools' && e.id !== 'console-log' && e.id !== 'logs' && e.id !== 'endpoint')) as entry (entry.id)}
            {#if entry.id === 'cli-tools' && !iconRail}
              <div class="px-3 pt-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-text-muted/60">
                Outgoing Data
              </div>
            {/if}
            {#if entry.kind === 'accordion'}
            {@const isOpen = openAccordions.has(entry.id)}
            {@const accordionActive = entry.children.some((child) =>
              isNavLinkActive(child.id, activeTab)
            )}
            <button
              type="button"
              onclick={() => toggleAccordion(entry.id)}
              aria-expanded={isOpen}
              title={iconRail ? entry.label : undefined}
              class="w-full flex items-center {iconRail
                ? 'justify-center'
                : 'gap-3'} px-3 py-2.5 sm:py-1.5 rounded-lg transition-all group cursor-pointer {accordionActive
                ? 'bg-primary/10 text-primary font-medium'
                : 'text-text-muted hover:bg-surface-2 hover:text-text-main'}"
            >
              <span class="material-symbols-outlined text-[18px]">{entry.icon}</span>
              {#if !iconRail}
                <span class="text-[13px] flex-1 text-left">{entry.label}</span>
                <span
                  class="material-symbols-outlined text-[14px] transition-transform duration-200"
                  style:transform={isOpen ? 'rotate(180deg)' : 'rotate(0deg)'}
                >
                  expand_more
                </span>
              {/if}
            </button>
            {#if isOpen && !iconRail}
              <div class="pl-4 space-y-0.5">
                {#each entry.children as child (child.id)}
                  {@const childActive = isNavLinkActive(child.id, activeTab)}
                  <a
                    href={TAB_ROUTES[child.id]}
                    onclick={(e) => handleNav(child.id, e)}
                    class="flex items-center gap-3 px-3 py-2.5 sm:py-1.5 rounded-lg transition-all group cursor-pointer {childActive
                      ? 'bg-primary/10 text-primary font-medium'
                      : 'text-text-muted hover:bg-surface-2 hover:text-text-main'}"
                  >
                    <span
                      class="material-symbols-outlined text-[16px] {childActive
                        ? 'fill-1'
                        : 'group-hover:text-primary transition-colors'}"
                    >
                      {child.icon}
                    </span>
                    <span class="text-[13px]">{child.label}</span>
                  </a>
                {/each}
              </div>
            {/if}
          {:else}
            {@const active = isNavLinkActive(entry.id, activeTab)}
            {@const badge = badgeFor(entry.id)}
            <a
              href={TAB_ROUTES[entry.id]}
              onclick={(e) => handleNav(entry.id, e)}
              title={iconRail ? entry.label : undefined}
              class="flex items-center {iconRail
                ? 'justify-center'
                : 'gap-3'} px-3 py-2.5 sm:py-1.5 rounded-lg transition-all group cursor-pointer {active
                ? 'bg-primary/10 text-primary font-medium'
                : 'text-text-muted hover:bg-surface-2 hover:text-text-main'}"
            >
              <span
                class="material-symbols-outlined text-[18px] {active
                  ? 'fill-1'
                  : 'group-hover:text-primary transition-colors'}"
              >
                {entry.icon}
              </span>
              {#if !iconRail}
                <span class="text-[13px] flex-1">{entry.label}</span>
              {/if}
              {#if badge && !iconRail}
                <span
                  title={badge.title}
                  class="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums {badge.tone ===
                  'warn'
                    ? 'bg-warning/15 text-warning'
                    : 'bg-surface-2 text-text-subtle'}">{badge.text}</span
                >
              {/if}
            </a>
          {/if}
          {/each}

          {#if group.id === 'top'}
            <div class="my-1.5 border-t border-border-subtle"></div>
          {/if}
          {#if group.id === 'system'}
            <div class="my-1.5 border-t border-border-subtle"></div>
            <!-- Projects tab (opens project management view) -->
            <a
              href={TAB_ROUTES.projects}
              onclick={(e) => handleNav('projects', e)}
              title={iconRail ? 'Projects' : undefined}
              class="w-full flex items-center {iconRail
                ? 'justify-center'
                : 'gap-3'} px-3 py-2.5 sm:py-1.5 rounded-lg transition-all group cursor-pointer {activeTab === 'projects'
                ? 'bg-primary/10 text-primary font-medium'
                : 'text-text-muted hover:bg-surface-2 hover:text-text-main'}"
            >
              <span
                class="material-symbols-outlined text-[18px] {activeTab === 'users'
                  ? 'fill-1'
                  : 'group-hover:text-primary transition-colors'}"
              >
                language
              </span>
              {#if !iconRail}
                <span class="text-[13px] flex-1">Projects</span>
              {/if}
            </a>
          {/if}
        {/if}
      </div>
    {/each}

    {#if scope.activeWebsite === null}
      <div class="mt-auto pt-2 space-y-0.5">
        <div class="my-1.5 border-t border-border-subtle"></div>
        {#if !iconRail}
          <button
            type="button"
            onclick={() => (settingsGroupOpen = !settingsGroupOpen)}
            aria-expanded={settingsGroupOpen}
            class="w-full flex items-center justify-between px-3 pt-1.5 pb-1 text-text-muted/60 hover:text-text-main transition-colors cursor-pointer"
          >
            <span class="text-[11px] font-semibold uppercase tracking-wider">Settings</span>
            <span
              class="material-symbols-outlined text-[14px] transition-transform duration-200 {settingsGroupOpen
                ? ''
                : '-rotate-90'}"
            >expand_more</span>
          </button>
        {/if}

        {#if settingsGroupOpen || iconRail}

        <!-- Proxy Pools tab -->
        <a
          href={TAB_ROUTES['proxy-pools']}
          onclick={(e) => handleNav('proxy-pools', e)}
          title={iconRail ? 'Proxy Pools' : undefined}
          class="w-full flex items-center {iconRail
            ? 'justify-center'
            : 'gap-3'} px-3 py-2.5 sm:py-1.5 rounded-lg transition-all group cursor-pointer {activeTab === 'proxy-pools'
            ? 'bg-primary/10 text-primary font-medium'
            : 'text-text-muted hover:bg-surface-2 hover:text-text-main'}"
        >
          <span
            class="material-symbols-outlined text-[18px] {activeTab === 'proxy-pools'
              ? 'fill-1'
              : 'group-hover:text-primary transition-colors'}"
          >
            lan
          </span>
          {#if !iconRail}
            <span class="text-[13px] flex-1">Proxy Pools</span>
          {/if}
        </a>

        <!-- Proxy IP tab -->
        <a
          href={TAB_ROUTES['proxy-ip']}
          onclick={(e) => handleNav('proxy-ip', e)}
          title={iconRail ? 'Proxy IP' : undefined}
          class="w-full flex items-center {iconRail
            ? 'justify-center'
            : 'gap-3'} px-3 py-2.5 sm:py-1.5 rounded-lg transition-all group cursor-pointer {activeTab === 'proxy-ip'
            ? 'bg-primary/10 text-primary font-medium'
            : 'text-text-muted hover:bg-surface-2 hover:text-text-main'}"
        >
          <span
            class="material-symbols-outlined text-[18px] {activeTab === 'proxy-ip'
              ? 'fill-1'
              : 'group-hover:text-primary transition-colors'}"
          >
            vpn_lock
          </span>
          {#if !iconRail}
            <span class="text-[13px] flex-1">Proxy IP</span>
          {/if}
        </a>

        <!-- Database tab -->
        <a
          href={TAB_ROUTES.database}
          onclick={(e) => handleNav('database', e)}
          title={iconRail ? 'Database' : undefined}
          class="w-full flex items-center {iconRail
            ? 'justify-center'
            : 'gap-3'} px-3 py-2.5 sm:py-1.5 rounded-lg transition-all group cursor-pointer {activeTab === 'database'
            ? 'bg-primary/10 text-primary font-medium'
            : 'text-text-muted hover:bg-surface-2 hover:text-text-main'}"
        >
          <span
            class="material-symbols-outlined text-[18px] {activeTab === 'database'
              ? 'fill-1'
              : 'group-hover:text-primary transition-colors'}"
          >
            database
          </span>
          {#if !iconRail}
            <span class="text-[13px] flex-1">Database</span>
          {/if}
        </a>

        <!-- Logs tab -->
        <a
          href={TAB_ROUTES['console-log']}
          onclick={(e) => handleNav('console-log', e)}
          title={iconRail ? 'Logs' : undefined}
          class="w-full flex items-center {iconRail
            ? 'justify-center'
            : 'gap-3'} px-3 py-2.5 sm:py-1.5 rounded-lg transition-all group cursor-pointer {activeTab === 'console-log'
            ? 'bg-primary/10 text-primary font-medium'
            : 'text-text-muted hover:bg-surface-2 hover:text-text-main'}"
        >
          <span
            class="material-symbols-outlined text-[18px] {activeTab === 'console-log'
              ? 'fill-1'
              : 'group-hover:text-primary transition-colors'}"
          >
            terminal
          </span>
          {#if !iconRail}
            <span class="text-[13px] flex-1">Logs</span>
          {/if}
        </a>

        <!-- Global Settings tab -->
        <a
          href={TAB_ROUTES['global-settings']}
          onclick={(e) => handleNav('global-settings', e)}
          title={iconRail ? 'Settings' : undefined}
          class="w-full flex items-center {iconRail
            ? 'justify-center'
            : 'gap-3'} px-3 py-2.5 sm:py-1.5 rounded-lg transition-all group cursor-pointer {activeTab === 'global-settings'
            ? 'bg-primary/10 text-primary font-medium'
            : 'text-text-muted hover:bg-surface-2 hover:text-text-main'}"
        >
          <span
            class="material-symbols-outlined text-[18px] {activeTab === 'global-settings'
              ? 'fill-1'
              : 'group-hover:text-primary transition-colors'}"
          >
            settings
          </span>
          {#if !iconRail}
            <span class="text-[13px] flex-1">Settings</span>
          {/if}
        </a>

        <!-- Appearance tab -->
        <a
          href={TAB_ROUTES.settings}
          onclick={(e) => handleNav('settings', e)}
          title={iconRail ? 'Appearance' : undefined}
          class="w-full flex items-center {iconRail
            ? 'justify-center'
            : 'gap-3'} px-3 py-2.5 sm:py-1.5 rounded-lg transition-all group cursor-pointer {activeTab === 'settings'
            ? 'bg-primary/10 text-primary font-medium'
            : 'text-text-muted hover:bg-surface-2 hover:text-text-main'}"
        >
          <span
            class="material-symbols-outlined text-[18px] {activeTab === 'settings'
              ? 'fill-1'
              : 'group-hover:text-primary transition-colors'}"
          >
            palette
          </span>
          {#if !iconRail}
            <span class="text-[13px] flex-1">Appearance</span>
          {/if}
        </a>
        {/if}
      </div>
    {/if}
  </nav>

  <!-- Bottom Logout button -->
  <div class="p-3 border-t border-border-subtle shrink-0">
    <button
      type="button"
      onclick={handleLogout}
      title={iconRail ? 'Logout' : undefined}
      class="w-full flex items-center {iconRail
        ? 'justify-center'
        : 'gap-3'} px-3 py-2 rounded-lg text-text-muted hover:bg-red-500/10 hover:text-red-400 transition-colors cursor-pointer"
    >
      <span class="material-symbols-outlined text-[18px]">logout</span>
      {#if !iconRail}
        <span class="text-[13px] font-medium">Logout</span>
      {/if}
    </button>
  </div>
</aside>

