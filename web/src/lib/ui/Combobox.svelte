<!--
  Combobox — a themed replacement for `<input list="…">` + `<datalist>`.

  A datalist is the browser's own suggestion popup: it ignores the app's
  colours, radius and font, and on several platforms it renders as a plain
  white list. This keeps the free-text input (callers type arbitrary model
  ids) but draws the suggestions with the same portalled, glassmorphic panel
  as CustomSelect, so every dropdown in the dashboard shares one look.
-->
<script lang="ts">
  import { maxPanelWidth, placePanel, placementStyle } from './menuPosition'
  import { portal } from './portal'

  export interface ComboOption {
    value: string
    label?: string
    hint?: string
  }

  type OptionInput = string | ComboOption

  interface Props {
    value?: string
    options: readonly OptionInput[]
    placeholder?: string
    ariaLabel?: string
    title?: string
    id?: string
    disabled?: boolean
    /** Wrapper sizing, e.g. `w-44`. Defaults to full width. */
    class?: string
    /** Classes for the text input itself. */
    inputClass?: string
    /** Called when a suggestion is picked (not on every keystroke). */
    onSelect?: (value: string) => void
  }

  let {
    value = $bindable(''),
    options,
    placeholder = '',
    ariaLabel = 'Search options',
    title,
    id,
    disabled = false,
    class: wrapperClass = '',
    inputClass = '',
    onSelect = () => {},
  }: Props = $props()

  let open = $state(false)
  let input: HTMLInputElement | null = $state(null)
  let panel: HTMLDivElement | null = $state(null)
  let panelStyle = $state('')
  let highlighted = $state(-1)

  const listId = `combobox-${Math.random().toString(36).slice(2, 9)}`

  const normalized = $derived<ComboOption[]>(
    options.map((opt) => (typeof opt === 'string' ? { value: opt } : opt))
  )

  function labelOf(opt: ComboOption): string {
    return opt.label ?? opt.value
  }

  const filtered = $derived.by(() => {
    const query = value.trim().toLowerCase()
    // An untouched field (or one already holding an exact option) should show
    // the whole list, not collapse to the single matching entry.
    if (!query || normalized.some((o) => o.value.toLowerCase() === query)) {
      return normalized
    }
    return normalized.filter(
      (o) =>
        labelOf(o).toLowerCase().includes(query) ||
        o.value.toLowerCase().includes(query)
    )
  })

  function place(): void {
    if (!input || !panel) return
    panelStyle = placementStyle(
      placePanel({
        align: 'left',
        rect: input.getBoundingClientRect(),
        panelWidth: panel.offsetWidth,
      })
    )
  }

  function panelMinWidth(): string {
    if (!input) return `min(12rem, ${maxPanelWidth()})`
    return `min(${Math.round(input.getBoundingClientRect().width)}px, ${maxPanelWidth()})`
  }

  function pick(opt: ComboOption): void {
    value = opt.value
    onSelect(opt.value)
    open = false
    highlighted = -1
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      open = false
      highlighted = -1
      return
    }
    if (event.key === 'Tab') {
      open = false
      return
    }
    if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      open = true
      return
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      highlighted = Math.min(highlighted + 1, filtered.length - 1)
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      highlighted = Math.max(highlighted - 1, 0)
      return
    }
    if (event.key === 'Enter' && open) {
      const opt = filtered[highlighted] ?? filtered[0]
      if (opt) {
        event.preventDefault()
        pick(opt)
      }
    }
  }

  $effect(() => {
    if (open && filtered.length > 0 && highlighted >= filtered.length) {
      highlighted = filtered.length - 1
    }
  })

  $effect(() => {
    if (!open) return
    function handleDocClick(e: MouseEvent): void {
      const target = e.target as HTMLElement | null
      if (!input?.contains(target) && !panel?.contains(target)) open = false
    }
    function reposition(): void {
      place()
    }
    document.addEventListener('click', handleDocClick)
    window.addEventListener('resize', reposition)
    window.addEventListener('scroll', reposition, true)
    return () => {
      document.removeEventListener('click', handleDocClick)
      window.removeEventListener('resize', reposition)
      window.removeEventListener('scroll', reposition, true)
    }
  })

  $effect(() => {
    if (open && panel) place()
  })
</script>

<div class="relative {wrapperClass || 'w-full'}">
  <input
    {id}
    bind:this={input}
    bind:value
    type="text"
    {placeholder}
    {disabled}
    {title}
    role="combobox"
    aria-label={ariaLabel}
    aria-autocomplete="list"
    aria-expanded={open}
    aria-controls={open ? listId : undefined}
    autocomplete="off"
    onfocus={() => (open = true)}
    onclick={() => (open = true)}
    oninput={() => {
      open = true
      highlighted = -1
    }}
    onkeydown={onKeydown}
    class={inputClass}
  />

  {#if open && filtered.length > 0}
    <div
      use:portal
      bind:this={panel}
      id={listId}
      role="listbox"
      aria-label={ariaLabel}
      tabindex="-1"
      style="{panelStyle};max-width:{maxPanelWidth()};min-width:{panelMinWidth()}"
      class="fixed z-[110] w-max max-h-72 overflow-y-auto custom-scrollbar rounded-xl border border-border/80 bg-surface/95 backdrop-blur-xl p-1 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.65)]"
    >
      {#each filtered as opt, index (opt.value)}
        <button
          type="button"
          role="option"
          aria-selected={value === opt.value}
          data-active={highlighted === index}
          title={opt.hint}
          onmousedown={(e) => e.preventDefault()}
          onclick={() => pick(opt)}
          onmouseenter={() => (highlighted = index)}
          class="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-xs transition-colors focus:outline-none {highlighted === index
            ? 'bg-brand-500/15 text-brand-400 font-semibold'
            : value === opt.value
              ? 'bg-surface-2 text-text-main'
              : 'text-text-main hover:bg-surface-2'}"
        >
          <span class="truncate">{labelOf(opt)}</span>
          {#if value === opt.value}
            <span
              class="material-symbols-outlined shrink-0 text-brand-400"
              style="font-size: 15px; line-height: 1;"
              aria-hidden="true"
            >check</span>
          {/if}
        </button>
      {/each}
    </div>
  {/if}
</div>
