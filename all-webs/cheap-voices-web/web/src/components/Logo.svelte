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
  const textSize = $derived(size === 'lg' ? 'text-xl' : size === 'sm' ? 'text-sm' : 'text-base')
</script>

<span class="inline-flex items-center gap-2.5 select-none">
  <span class="relative flex {iconSize} shrink-0 items-center justify-center">
    <img
      src="/logo-icon.svg"
      alt=""
      aria-hidden="true"
      class="h-full w-full object-contain drop-shadow-[0_6px_16px_rgba(225,29,72,0.42)]"
    />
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
