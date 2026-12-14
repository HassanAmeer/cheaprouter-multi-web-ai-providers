<!--
  CustomSelect — themed, portalled dropdown replacement for native <select>.
  Matches the gateway's glassmorphic listbox aesthetic with viewport clamping,
  Escape/Tab/outside-click dismissal, and z-[110] so it works inside modals too.
-->
<script lang="ts">
  import { maxPanelWidth, placePanel, placementStyle } from './menuPosition'
  import { portal } from './portal'

  export interface SelectOption {
    value: string
    label: string
    hint?: string
  }

  interface Props {
    value: string
    options: SelectOption[]
    placeholder?: string
    ariaLabel?: string
    title?: string
    align?: 'left' | 'right'
    minWidth?: string
    triggerClass?: string
    onChange?: (value: string) => void
  }

  let {
    value,
    options,
    placeholder = 'Select…',
    ariaLabel = 'Select option',
    title,
    align = 'left',
    minWidth = '11rem',
    triggerClass = '',
    onChange = () => {},
  }: Props = $props()

  let open = $state(false)
  let trigger: HTMLButtonElement | null = $state(null)
  let panel: HTMLDivElement | null = $state(null)
  let panelStyle = $state('')

  const current = $derived(options.find((o) => o.value === value))

  function select(next: string) {
    if (next !== value) onChange(next)
    open = false
  }

  function panelMinWidth(): string {
    return `min(${minWidth}, ${maxPanelWidth()})`
  }

  function place(): void {
    if (!trigger || !panel) return
    panelStyle = placementStyle(
      placePanel({
        align,
        rect: trigger.getBoundingClientRect(),
        panelWidth: panel.offsetWidth,
      }),
    )
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      open = false
      trigger?.focus()
      return
    }
    if (event.key === 'Tab') open = false
  }

  $effect(() => {
    if (!open) return
    function handleDocClick(e: MouseEvent): void {
      const target = e.target as HTMLElement | null
      if (!trigger?.contains(target) && !panel?.contains(target)) open = false
    }
    function reposition(): void {
      place()
    }
    document.addEventListener('click', handleDocClick)
    document.addEventListener('keydown', onKeydown)
    window.addEventListener('resize', reposition)
    window.addEventListener('scroll', reposition, true)
    return () => {
      document.removeEventListener('click', handleDocClick)
      document.removeEventListener('keydown', onKeydown)
      window.removeEventListener('resize', reposition)
      window.removeEventListener('scroll', reposition, true)
    }
  })

  $effect(() => {
    if (open && panel) place()
  })
</script>

<div class="relative w-full">
  <button
    bind:this={trigger}
    type="button"
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-label={ariaLabel}
    {title}
    onclick={() => (open = !open)}
    onkeydown={onKeydown}
    class="flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50 {open
      ? 'border-brand-500/60 bg-surface-3 text-text-main'
      : 'border-border bg-surface-2 text-text-main hover:border-brand-500/40 hover:bg-surface-3/60'} {triggerClass}"
  >
    <span class="truncate {current ? 'text-text-main' : 'text-text-muted'}">
      {current?.label ?? placeholder}
    </span>
    <span
      class="material-symbols-outlined shrink-0 text-text-muted transition-transform duration-150 {open ? 'rotate-180' : ''}"
      style="font-size: 16px; line-height: 1;"
      aria-hidden="true"
    >expand_more</span>
  </button>

  {#if open}
    <div
      use:portal
      bind:this={panel}
      role="listbox"
      aria-label={ariaLabel}
      tabindex="-1"
      style="{panelStyle};max-width:{maxPanelWidth()};min-width:{panelMinWidth()}"
      onkeydown={onKeydown}
      class="fixed z-[110] w-max max-h-72 overflow-y-auto custom-scrollbar rounded-xl border border-border/80 bg-surface/95 backdrop-blur-xl p-1 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.65)]"
    >
      {#each options as opt (opt.value)}
        {@const active = value === opt.value}
        <button
          type="button"
          role="option"
          aria-selected={active}
          title={opt.hint}
          onclick={() => select(opt.value)}
          class="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50 {active
            ? 'bg-brand-500/15 text-brand-400 font-semibold'
            : 'text-text-main hover:bg-surface-2'}"
        >
          <span class="truncate">{opt.label}</span>
          {#if active}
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
