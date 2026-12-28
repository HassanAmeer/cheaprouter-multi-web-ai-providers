<script lang="ts">
  let {
    size = 'md',
    subtitle = '',
    theme = 'dark',
  }: {
    size?: 'sm' | 'md' | 'lg'
    subtitle?: string
    theme?: 'dark' | 'light'
  } = $props()

  const iconSize = $derived(size === 'lg' ? 'h-11 w-11' : size === 'sm' ? 'h-8 w-8' : 'h-9 w-9')
  const svgSize = $derived(size === 'lg' ? 'h-6 w-6' : size === 'sm' ? 'h-4 w-4' : 'h-5 w-5')
  const textSize = $derived(size === 'lg' ? 'text-xl' : size === 'sm' ? 'text-sm' : 'text-base')
</script>

<span class="inline-flex items-center gap-2.5 select-none">
  <span
    class="relative flex {iconSize} shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-rose-400 via-rose-500 to-red-700 shadow-[0_6px_20px_rgba(225,29,72,0.42)] ring-1 ring-white/25"
  >
    <svg class={svgSize} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <!-- Stylized speech-bubble + sound wave mark -->
      <path
        d="M14 4C8.477 4 4 7.91 4 12.73c0 2.02.79 3.88 2.11 5.36L5 23.2l5.2-1.82c1.19.38 2.47.58 3.8.58 5.523 0 10-3.91 10-8.73S19.523 4 14 4Z"
        stroke="white"
        stroke-width="1.9"
        stroke-linejoin="round"
        opacity="0.92"
      />
      <line x1="9.5" y1="11.5" x2="9.5" y2="14.5" stroke="white" stroke-width="2" stroke-linecap="round" />
      <line x1="12.5" y1="9" x2="12.5" y2="17" stroke="white" stroke-width="2" stroke-linecap="round" />
      <line x1="15.5" y1="10.2" x2="15.5" y2="15.8" stroke="white" stroke-width="2" stroke-linecap="round" />
      <line x1="18.5" y1="11.8" x2="18.5" y2="14.2" stroke="white" stroke-width="2" stroke-linecap="round" />
    </svg>
  </span>

  <span class="flex flex-col leading-tight">
    <span class="{textSize} font-extrabold tracking-tight {theme === 'light' ? 'text-zinc-900' : 'text-white'}">
      Cheap <span class="bg-gradient-to-r from-rose-400 to-red-400 bg-clip-text text-transparent">Voices</span>
    </span>
    {#if subtitle}
      <span class="text-[10px] font-mono uppercase tracking-[0.16em] {theme === 'light' ? 'text-zinc-500' : 'text-rose-200/60'}">
        {subtitle}
      </span>
    {/if}
  </span>
</span>
