<script lang="ts">
  import type { Snippet } from 'svelte'
  import { pushEscapeHandler } from './escapeStack'

  let {
    isOpen = false,
    onClose,
    title = '',
    icon = '',
    width = 'max-w-[560px]',
    children,
    footer
  }: {
    isOpen?: boolean
    onClose?: () => void
    title?: string
    icon?: string
    width?: string
    children?: Snippet
    footer?: Snippet
  } = $props()

  $effect(() => {
    if (!isOpen) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  })

  $effect(() => {
    if (!isOpen) return
    return pushEscapeHandler(() => onClose?.())
  })
</script>

{#if isOpen}
  <div class="fixed inset-0 z-50">
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="absolute inset-0 bg-black/50 backdrop-blur-[2px] fade-in"
      onclick={() => onClose?.()}
      onkeydown={(e) => e.key === 'Escape' && onClose?.()}
      role="presentation"
    ></div>

    <aside
      class="absolute right-0 top-0 flex h-full w-[90vw] sm:w-full flex-col border-l border-border-subtle bg-surface/85 backdrop-blur-xl shadow-[-16px_0_48px_-12px_rgba(0,0,0,0.75)] sheet-in {width}"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div class="flex items-center justify-between gap-3 border-b border-border-subtle px-6 py-4">
        <h2 class="flex items-center gap-2 text-lg font-semibold text-text-main">
          {#if icon}
            <span class="material-symbols-outlined text-[20px] text-brand-500">{icon}</span>
          {/if}
          {title}
        </h2>
        <button
          type="button"
          onclick={() => onClose?.()}
          aria-label="Close"
          class="rounded-[10px] p-1.5 text-text-muted transition-colors hover:bg-surface-2 hover:text-text-main"
        >
          <span class="material-symbols-outlined text-[20px]">close</span>
        </button>
      </div>

      <div class="custom-scrollbar flex-1 overflow-y-auto px-6 py-5">
        {@render children?.()}
      </div>

      {#if footer}
        <div class="flex items-center gap-3 border-t border-border-subtle px-6 py-4">
          {@render footer()}
        </div>
      {/if}
    </aside>
  </div>
{/if}

<style>
  .sheet-in {
    animation: sheet-in 180ms ease-out;
  }
  @keyframes sheet-in {
    from { transform: translateX(100%); }
    to { transform: translateX(0); }
  }
</style>
