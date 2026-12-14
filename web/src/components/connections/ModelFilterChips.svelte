<script lang="ts">
  import type { ModelListFilter, SortMode } from './modelListFilter'

  interface Props {
    filter: ModelListFilter
    onChange: (next: ModelListFilter) => void
    /** Compatible nodes have no disabled-models concept; hide those chips. */
    showStatus?: boolean
    /**
     * Capabilities at least one visible row actually has. A chip whose
     * capability no row carries is hidden: on a compatible node whose
     * imported models declare no flags, "Vision" would filter everything
     * out and read as a bug rather than as "none of these have it".
     */
    availableCaps?: { thinking: boolean; vision: boolean; search: boolean; free: boolean; jailbreak: boolean }
  }

  let { filter, onChange, showStatus = true, availableCaps }: Props = $props()

  interface Chip {
    key: string
    label: string
    on: boolean
    title: string
    toggle: () => void
  }

  // Chips are derived, not stored: the filter object is the single source
  // of truth, so a "reset" that clears the object clears the chips too.
  // A capability no visible row carries is not offered: the chip would
  // empty the list and read as a bug. `availableCaps` undefined means
  // "not computed yet" — show everything until the caller knows.
  let capChips = $derived<Chip[]>([
    {
      key: 'thinking',
      label: 'Thinking',
      on: filter.caps.thinking,
      title: 'Models that accept a reasoning level',
      toggle: () => onChange({ ...filter, caps: { ...filter.caps, thinking: !filter.caps.thinking } }),
    },
    {
      key: 'vision',
      label: 'Vision',
      on: filter.caps.vision,
      title: 'Models that accept image input',
      toggle: () => onChange({ ...filter, caps: { ...filter.caps, vision: !filter.caps.vision } }),
    },
    {
      key: 'search',
      label: 'Web search',
      on: filter.caps.search,
      title: 'Models with live web search',
      toggle: () => onChange({ ...filter, caps: { ...filter.caps, search: !filter.caps.search } }),
    },
    {
      key: 'free',
      label: 'Free tier',
      on: filter.caps.free,
      title: 'Models on the provider free tier',
      toggle: () => onChange({ ...filter, caps: { ...filter.caps, free: !filter.caps.free } }),
    },
    {
      key: 'jailbreak',
      label: 'Jailbreak',
      on: filter.caps.jailbreak,
      title: 'Uncensored / unrestricted models — accept prompts a filtered model refuses',
      toggle: () => onChange({ ...filter, caps: { ...filter.caps, jailbreak: !filter.caps.jailbreak } }),
    },
  ].filter((chip) => !availableCaps || availableCaps[chip.key as keyof typeof availableCaps]))

  let statusChips = $derived<Chip[]>([
    {
      key: 'available',
      label: 'Available',
      on: filter.status.available,
      title: 'Enabled and usable — not disabled, not failed, not deprecated',
      toggle: () => onChange({ ...filter, status: { ...filter.status, available: !filter.status.available } }),
    },
    {
      key: 'unavailable',
      label: 'Unavailable',
      on: filter.status.unavailable,
      title: 'Listed but not usable: disabled, failed its last probe, or deprecated',
      toggle: () => onChange({ ...filter, status: { ...filter.status, unavailable: !filter.status.unavailable } }),
    },
    {
      key: 'disabled',
      label: 'Disabled',
      on: filter.status.disabled,
      title: 'Switched off by you',
      toggle: () => onChange({ ...filter, status: { ...filter.status, disabled: !filter.status.disabled } }),
    },
    {
      key: 'error',
      label: 'Error',
      on: filter.status.error,
      title: 'Last probe failed, or the account is in cooldown',
      toggle: () => onChange({ ...filter, status: { ...filter.status, error: !filter.status.error } }),
    },
    {
      key: 'untested',
      label: 'Untested',
      on: filter.status.untested,
      title: 'Never probed',
      toggle: () => onChange({ ...filter, status: { ...filter.status, untested: !filter.status.untested } }),
    },
    {
      key: 'deprecated',
      label: 'Deprecated',
      on: filter.status.deprecated,
      title: 'Retired upstream',
      toggle: () => onChange({ ...filter, status: { ...filter.status, deprecated: !filter.status.deprecated } }),
    },
  ])

  // Every order is offered. The earlier build hid the latency orders until
  // something had been probed, which meant the control changed shape between
  // visits — an operator who had not tested yet could not discover the option
  // existed. The register-date orders are always meaningful on a compatible
  // node (every row there was added by someone) and harmless elsewhere.
  const SORT_LABELS: Record<SortMode, string> = {
    registry: 'Registry order',
    'added-desc': 'Register date — newest',
    'added-asc': 'Register date — oldest',
    az: 'A–Z',
    za: 'Z–A',
    'latency-asc': 'Latency — fastest',
    'latency-desc': 'Latency — slowest',
  }

  let sortOpen = $state(false)
  let sortContainer: HTMLDivElement | undefined = $state()

  function setSort(sort: SortMode) {
    onChange({ ...filter, sort })
    sortOpen = false
  }

  $effect(() => {
    if (!sortOpen) return
    function handleOutside(e: MouseEvent) {
      if (sortContainer && !sortContainer.contains(e.target as Node)) {
        sortOpen = false
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') sortOpen = false
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleKey)
    }
  })

  function chipClass(on: boolean): string {
    // Off chips stay legible against the card surface; on chips take the
    // brand tint so the active set reads at a glance.
    return on
      ? 'inline-flex items-center gap-1 rounded-full border border-brand-500/40 bg-brand-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-brand-500 cursor-pointer transition-all shadow-xs'
      : 'inline-flex items-center gap-1 rounded-full border border-border/70 bg-surface-2/60 px-2.5 py-0.5 text-[11px] font-medium text-text-muted cursor-pointer transition-all hover:text-text-main hover:border-border hover:bg-surface-3'
  }
</script>

<div class="flex flex-col gap-2">
  <!-- Caps row with Sort Dropdown neatly pinned to the right -->
  <div class="flex flex-wrap items-center justify-between gap-2">
    <div class="flex flex-wrap items-center gap-1.5">
      <span class="w-12 shrink-0 text-[10px] font-semibold uppercase tracking-wider text-text-muted/70">Caps</span>
      {#each capChips as chip (chip.key)}
        <button type="button" class={chipClass(chip.on)} onclick={chip.toggle} title={chip.title}>
          {#if chip.on}<span class="material-symbols-outlined text-[12px] leading-none">check</span>{/if}
          {chip.label}
        </button>
      {/each}
      {#if capChips.length === 0}
        <span class="text-[11px] italic text-text-muted/60">No capabilities on this list</span>
      {/if}
    </div>

    <!-- Custom Sort Dropdown on the same level -->
    <div bind:this={sortContainer} class="relative flex items-center gap-1.5 ml-auto shrink-0">
      <button
        type="button"
        aria-label="Sort models"
        aria-haspopup="listbox"
        aria-expanded={sortOpen}
        onclick={() => (sortOpen = !sortOpen)}
        class="h-7.5 inline-flex items-center gap-1.5 rounded-lg border {sortOpen ? 'border-brand-500/60 bg-surface-3' : 'border-border/80 bg-surface-2 hover:bg-surface-3 hover:border-border'} px-2.5 text-xs font-medium text-text-main transition-all cursor-pointer"
      >
        <span class="material-symbols-outlined text-text-muted" style="font-size: 15px; line-height: 1;">sort</span>
        <span>{SORT_LABELS[filter.sort]}</span>
        <span
          class="material-symbols-outlined text-text-muted transition-transform duration-150 {sortOpen ? 'rotate-180' : ''}"
          style="font-size: 15px; line-height: 1;"
        >expand_more</span>
      </button>

      {#if sortOpen}
        <div
          role="listbox"
          aria-label="Sort models"
          class="absolute right-0 top-full z-[90] mt-1.5 min-w-[200px] rounded-xl border border-border/80 bg-surface/95 backdrop-blur-xl p-1 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.65)]"
        >
          {#each Object.entries(SORT_LABELS) as [mode, label] (mode)}
            {@const active = filter.sort === mode}
            <button
              type="button"
              role="option"
              aria-selected={active}
              onclick={() => setSort(mode as SortMode)}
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

  <!-- Status row -->
  {#if showStatus}
    <div class="flex flex-wrap items-center gap-1.5">
      <span class="w-12 shrink-0 text-[10px] font-semibold uppercase tracking-wider text-text-muted/70">Status</span>
      {#each statusChips as chip (chip.key)}
        <button type="button" class={chipClass(chip.on)} onclick={chip.toggle} title={chip.title}>
          {#if chip.on}<span class="material-symbols-outlined text-[12px] leading-none">check</span>{/if}
          {chip.label}
        </button>
      {/each}
    </div>
  {/if}
</div>
