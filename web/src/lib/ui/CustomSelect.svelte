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
    disabled?: boolean
    divider?: string
  }

  interface Props {
    value: string
    options: readonly SelectOption[]
    placeholder?: string
    ariaLabel?: string
    title?: string
    id?: string
    disabled?: boolean
    size?: 'sm' | 'md'
    align?: 'left' | 'right'
    minWidth?: string
    class?: string
    triggerClass?: string
    onChange?: (value: string) => void
  }

  let {
    value = $bindable(''),
    options,
    placeholder = 'Select…',
    ariaLabel = 'Select option',
    title,
    id,
    disabled = false,
    size = 'sm',
    align = 'left',
    minWidth = '11rem',
    class: wrapperClass = '',
    triggerClass = '',
    onChange = () => {},
  }: Props = $props()

  let open = $state(false)
  let trigger: HTMLButtonElement | null = $state(null)
  let panel: HTMLDivElement | null = $state(null)
  let panelStyle = $state('')

  const current = $derived(options.find((o) => o.value === value))

  function select(next: string) {
    if (next !== value) {
      value = next
      onChange(next)
    }
    open = false
  }

  function panelMinWidth(): string {
    if (minWidth === '100%' && trigger) {
      return `min(${Math.round(trigger.getBoundingClientRect().width)}px, ${maxPanelWidth()})`
    }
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

<div class="relative {wrapperClass || 'w-full'}">
  <button
    {id}
    bind:this={trigger}
    type="button"
    {disabled}
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-label={ariaLabel}
    {title}
    onclick={() => !disabled && (open = !open)}
    onkeydown={onKeydown}
    class="flex w-full items-center justify-between gap-2 rounded-[10px] border text-left text-xs transition-all focus:outline-none focus-visible:ring-1 focus-visible:ring-brand-500/25 {size === 'md' ? 'px-3 py-2' : 'px-2.5 py-1.5'} {disabled
      ? 'opacity-50 cursor-not-allowed border-border bg-surface-2 text-text-muted'
      : open
        ? 'cursor-pointer border-brand-500/35 bg-surface-3 text-text-main'
        : 'cursor-pointer border-border bg-surface-2 text-text-main hover:border-brand-500/30 hover:bg-surface-3/60'} {triggerClass}"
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
        {#if opt.divider}
          <div class="my-1.5 flex items-center gap-2 px-2 select-none" role="presentation">
            <span class="h-px flex-1 bg-border/80"></span>
            <span class="text-[9px] font-medium uppercase tracking-wider text-text-muted shrink-0">{opt.divider}</span>
            <span class="h-px flex-1 bg-border/80"></span>
          </div>
        {/if}
        {@const active = value === opt.value}
        <button
          type="button"
          role="option"
          disabled={opt.disabled}
          aria-selected={active}
          title={opt.hint}
          onclick={() => !opt.disabled && select(opt.value)}
          class="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50 {opt.disabled
            ? 'opacity-45 cursor-not-allowed text-text-muted'
            : active
              ? 'cursor-pointer bg-brand-500/15 text-brand-400 font-semibold'
              : 'cursor-pointer text-text-main hover:bg-surface-2'}"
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
