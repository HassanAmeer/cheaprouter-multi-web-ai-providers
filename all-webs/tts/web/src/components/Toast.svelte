<script lang="ts">
  import { onDestroy, onMount } from 'svelte'

  let {
    message,
    kind = 'success',
    duration = 3600,
    theme = 'dark',
    onClose,
  }: {
    message: string
    kind?: 'success' | 'error' | 'info'
    duration?: number
    theme?: 'dark' | 'light'
    onClose: () => void
  } = $props()

  const isLight = $derived(theme === 'light')
  let timer: ReturnType<typeof setTimeout> | null = null

  function startTimer() {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      onClose()
    }, duration)
  }

  onMount(() => {
    startTimer()
  })

  $effect(() => {
    // Restart auto-dismiss countdown whenever message changes
    if (message) startTimer()
  })

  onDestroy(() => {
    if (timer) clearTimeout(timer)
  })
</script>

{#if message}
  <div
    class="fixed right-5 top-5 z-[9999] w-[calc(100vw-2.5rem)] max-w-sm toast-enter"
    role="status"
    aria-live="polite"
  >
    <div
      class="relative overflow-hidden rounded-2xl border shadow-[0_22px_60px_rgba(0,0,0,0.65)] backdrop-blur-2xl {isLight
        ? 'border-zinc-300 bg-white/95 text-zinc-900'
        : 'border-white/15 bg-gradient-to-br from-[#232327]/95 via-[#121214]/95 to-[#060607]/95 text-zinc-100'}"
    >
      <!-- Subtle felt texture matching mascot table theme -->
      <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-35" aria-hidden="true"></div>
      <div
        class="pointer-events-none absolute inset-0 {isLight
          ? 'bg-[radial-gradient(ellipse_75%_80%_at_15%_0%,rgba(0,0,0,0.03),transparent_70%)]'
          : 'bg-[radial-gradient(ellipse_75%_80%_at_15%_0%,rgba(255,255,255,0.08),transparent_70%)]'}"
        aria-hidden="true"
      ></div>

      <div class="relative z-10 flex items-start gap-3 px-4 py-3.5">
        <!-- Status Icon Tile -->
        {#if kind === 'error'}
          <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-rose-400/35 bg-rose-500/15 text-rose-300">
            <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
          </span>
        {:else if kind === 'info'}
          <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/10 text-zinc-100">
            <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="16" x2="12" y2="12" />
              <line x1="12" y1="8" x2="12.01" y2="8" />
            </svg>
          </span>
        {:else}
          <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border {isLight ? 'border-zinc-900 bg-zinc-950 text-white' : 'border-white/25 bg-black/75 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]'}">
            <svg class="h-4 w-4 text-emerald-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </span>
        {/if}

        <!-- Message Content -->
        <div class="min-w-0 flex-1 pt-0.5">
          <div class="font-mono text-[9.5px] font-bold uppercase tracking-[0.18em] {kind === 'error' ? 'text-rose-300' : isLight ? 'text-zinc-500' : 'text-zinc-400'}">
            {kind === 'error' ? 'Alert' : kind === 'info' ? 'Notice' : 'Success'}
          </div>
          <p class="mt-0.5 text-xs font-semibold leading-snug break-words">{message}</p>
        </div>

        <!-- Dismiss Button -->
        <button
          type="button"
          onclick={onClose}
          aria-label="Close notification"
          class="cursor-pointer rounded-lg border px-1.5 py-0.5 text-[11px] opacity-55 transition-all hover:opacity-100 {isLight ? 'border-zinc-300 hover:bg-zinc-100' : 'border-white/15 hover:bg-white/10'}"
        >
          ✕
        </button>
      </div>

      <!-- Countdown Progress Bar (restarts cleanly via keyed block) -->
      {#key message}
        <div class="relative h-[3px] w-full {isLight ? 'bg-zinc-200' : 'bg-white/10'}">
          <div
            class="toast-progress h-full {kind === 'error'
              ? 'bg-gradient-to-r from-rose-500 via-rose-400 to-rose-300'
              : 'bg-gradient-to-r from-zinc-500 via-zinc-200 to-white'}"
            style="animation-duration: {duration}ms"
          ></div>
        </div>
      {/key}
    </div>
  </div>
{/if}

<style>
  @keyframes toast-enter {
    from {
      opacity: 0;
      transform: translateX(22px) translateY(-6px) scale(0.97);
    }
    to {
      opacity: 1;
      transform: translateX(0) translateY(0) scale(1);
    }
  }
  @keyframes toast-progress {
    from {
      width: 100%;
    }
    to {
      width: 0%;
    }
  }
  .toast-enter {
    animation: toast-enter 0.24s cubic-bezier(0.22, 1, 0.36, 1) forwards;
  }
  .toast-progress {
    animation-name: toast-progress;
    animation-timing-function: linear;
    animation-fill-mode: forwards;
  }
</style>
