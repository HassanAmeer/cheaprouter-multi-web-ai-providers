<script lang="ts">
  // Inline topbar search bar + floating results dropdown.
  //
  // The query is staged in the input and only run when the operator asks for
  // it — Enter or the Search icon button — so typing never triggers the pass
  // over the index.
  import { searchPalette, type PaletteGroup, type PaletteRow } from '../lib/commandPalette'
  import { NAV_ORDER } from '../lib/nav'
  import { isNavEntryPinned, togglePinnedNavEntry } from '../lib/navFavorites.svelte'

  let {
    isOpen = $bindable(false),
    onClose,
    onNavigate,
  }: {
    isOpen?: boolean
    onClose?: () => void
    onNavigate?: (route: string) => void
  } = $props()

  let draft = $state('')
  let applied = $state('')
  let rows = $state<PaletteRow[]>([])
  let total = $state(0)
  let activeIndex = $state(0)
  let resultsOpen = $state(false)
  let inputEl = $state<HTMLInputElement | null>(null)
  let containerEl = $state<HTMLDivElement | null>(null)

  $effect(() => {
    if (draft !== applied) {
      rows = []
      total = 0
      activeIndex = 0
      resultsOpen = false
    }
  })

  const GROUP_LABELS: Record<PaletteGroup, string> = {
    nav: 'Pages',
    settings: 'Settings',
    provider: 'Providers',
    model: 'Models',
  }

  // Ctrl+K / Cmd+K sets isOpen = true to focus the inline search bar.
  $effect(() => {
    if (!isOpen) return
    requestAnimationFrame(() => {
      inputEl?.focus()
      inputEl?.select()
    })
    isOpen = false
  })

  $effect(() => {
    if (!resultsOpen) return
    function handleOutside(e: MouseEvent) {
      if (containerEl && !containerEl.contains(e.target as Node)) {
        resultsOpen = false
      }
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        resultsOpen = false
        inputEl?.blur()
      }
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleEsc)
    }
  })

  function runSearch() {
    const text = draft.trim()
    if (!text) return
    const result = searchPalette({ text })
    applied = text
    rows = result.rows
    total = result.total
    activeIndex = 0
    resultsOpen = true
  }

  function clearSearch() {
    draft = ''
    applied = ''
    rows = []
    total = 0
    activeIndex = 0
    resultsOpen = false
    inputEl?.focus()
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter') {
      event.preventDefault()
      runSearch()
      return
    }
    if (rows.length === 0) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      activeIndex = (activeIndex + 1) % rows.length
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      activeIndex = (activeIndex - 1 + rows.length) % rows.length
    } else if (event.key === 'Tab') {
      // Tab walks the results rather than leaving the dialog, so the operator
      // can reach a row without taking a hand off the keyboard.
      event.preventDefault()
      activeIndex = (activeIndex + (event.shiftKey ? -1 : 1) + rows.length) % rows.length
    }
  }

  function openRow(row: PaletteRow) {
    resultsOpen = false
    onNavigate?.(row.route)
    onClose?.()
  }

  function pinRow(row: PaletteRow) {
    if (row.group !== 'nav') return
    togglePinnedNavEntry(row.id.slice('nav:'.length), NAV_ORDER)
  }
</script>

<div bind:this={containerEl} class="relative">
  <div class="relative flex items-center">
    <input
      bind:this={inputEl}
      bind:value={draft}
      onkeydown={handleKeydown}
      onfocus={() => {
        if (applied && draft.trim() === applied) resultsOpen = true
      }}
      type="text"
      placeholder="Search models, providers… (Ctrl K)"
      aria-label="Search models, providers, pages and settings"
      class="h-8 w-44 sm:w-64 lg:w-72 rounded-lg border border-border bg-surface-2 pl-3 pr-14 text-xs text-text-main placeholder:text-text-subtle focus:border-brand-500/35 focus:ring-1 focus:ring-brand-500/15 focus:bg-bg focus:outline-none transition-colors"
    />
    <div class="absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
      {#if draft}
        <button
          type="button"
          onclick={clearSearch}
          title="Clear search"
          aria-label="Clear search"
          class="flex size-6 items-center justify-center rounded text-text-subtle hover:text-text-main cursor-pointer"
        >
          <span class="material-symbols-outlined" style="font-size: 14px; line-height: 1;">close</span>
        </button>
      {/if}
      <button
        type="button"
        onclick={runSearch}
        disabled={!draft.trim()}
        title="Search (Enter)"
        aria-label="Run search"
        class="flex size-6 items-center justify-center rounded-md bg-brand-500/15 text-brand-400 hover:bg-brand-500 hover:text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
      >
        <span class="material-symbols-outlined" style="font-size: 15px; line-height: 1;">search</span>
      </button>
    </div>
  </div>

  {#if resultsOpen && applied}
    <div
      class="absolute right-0 top-full z-[90] mt-2 w-[min(92vw,440px)] rounded-xl border border-border/80 bg-surface/95 backdrop-blur-xl p-3 shadow-[0_16px_40px_-10px_rgba(0,0,0,0.7)] space-y-2.5"
    >
      <div class="flex items-center justify-between text-[11px] text-text-muted">
        <span>
          {total} result{#if total === 1}{:else}s{/if} for “{applied}”
        </span>
        {#if total > rows.length}
          <span>showing first {rows.length}</span>
        {/if}
      </div>

      {#if rows.length > 0}
        <ul class="max-h-80 space-y-0.5 overflow-y-auto custom-scrollbar" role="listbox">
          {#each rows as row, index (row.id)}
            <li>
              <div
                class="flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors {index ===
                activeIndex
                  ? 'bg-primary/10 text-primary'
                  : 'text-text-main hover:bg-surface-2'}"
              >
                <button
                  type="button"
                  onclick={() => openRow(row)}
                  class="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                >
                  <span class="material-symbols-outlined shrink-0 text-[16px] text-text-muted"
                    >{row.icon}</span
                  >
                  <span class="min-w-0 flex-1">
                    <span class="block truncate text-xs font-medium">{row.label}</span>
                    <span class="block truncate text-[11px] text-text-subtle">{row.hint}</span>
                  </span>
                  <span
                    class="shrink-0 rounded bg-surface-2 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-text-subtle"
                    >{GROUP_LABELS[row.group]}</span
                  >
                </button>
                {#if row.group === 'nav'}
                  <button
                    type="button"
                    onclick={() => pinRow(row)}
                    title={isNavEntryPinned(row.id.slice('nav:'.length))
                      ? 'Unpin from the sidebar'
                      : 'Pin to the sidebar'}
                    class="shrink-0 rounded p-1 text-text-subtle transition-colors hover:text-brand-500 cursor-pointer"
                  >
                    <span class="material-symbols-outlined text-[16px]"
                      >{isNavEntryPinned(row.id.slice('nav:'.length)) ? 'star' : 'star_outline'}</span
                    >
                  </button>
                {/if}
              </div>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="py-4 text-center text-xs text-text-muted">
          Nothing matches “{applied}”. Try a model id, a provider name, or a page.
        </p>
      {/if}
    </div>
  {/if}
</div>
