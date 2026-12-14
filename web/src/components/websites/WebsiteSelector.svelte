<script lang="ts">
  import { onMount } from 'svelte'
  import { getWebsiteScope } from '../../lib/websiteScope.svelte'
  import AddWebsiteModal from './AddWebsiteModal.svelte'
  import { Globe, Check, Plus, ChevronDown, Trash2 } from 'lucide-svelte'

  let { iconRail = false }: { iconRail?: boolean } = $props()

  const scope = getWebsiteScope()

  let isOpen = $state(false)
  let dropdownEl = $state<HTMLDivElement | null>(null)

  onMount(() => {
    scope.loadWebsites()
  })

  $effect(() => {
    if (!isOpen) return
    function handleClickOutside(e: MouseEvent) {
      if (dropdownEl && !dropdownEl.contains(e.target as Node)) {
        isOpen = false
      }
    }
    window.addEventListener('click', handleClickOutside)
    return () => window.removeEventListener('click', handleClickOutside)
  })

  function selectScope(id: string) {
    scope.selectedWebsiteId = id
    isOpen = false
  }

  async function handleRemoveWebsite(e: MouseEvent, id: string) {
    e.stopPropagation()
    try {
      await scope.removeWebsite(id)
    } catch (err) {
      console.error('Failed to remove website:', err)
    }
  }

  const currentLabel = $derived(scope.activeWebsite ? scope.activeWebsite.name : 'Projects')
</script>

<AddWebsiteModal
  isOpen={scope.isAddModalOpen}
  onClose={() => (scope.isAddModalOpen = false)}
  onSuccess={() => {
    isOpen = false
  }}
/>

{#if iconRail}
  <div class="relative flex justify-center py-1.5" bind:this={dropdownEl}>
    <button
      type="button"
      onclick={(e) => {
        e.stopPropagation()
        isOpen = !isOpen
      }}
      title={`Scope: ${currentLabel}`}
      class="relative size-9 rounded-lg flex items-center justify-center transition-all cursor-pointer {scope.activeWebsite
        ? 'border border-cyan-500/60 bg-cyan-950/60 text-cyan-300 shadow-sm shadow-cyan-500/20'
        : 'border border-purple-800/60 bg-purple-950/40 text-purple-300 hover:bg-purple-900/60 hover:text-white'}"
    >
      <Globe class="size-4.5" />
      {#if scope.activeWebsite}
        <span class="absolute top-1 right-1 size-2 rounded-full bg-cyan-400 animate-pulse"></span>
      {/if}
    </button>

    {#if isOpen}
      <div
        class="absolute left-11 top-0 z-50 w-60 rounded-xl border border-purple-800/60 bg-zinc-950 p-1.5 shadow-2xl"
      >
        <div class="flex items-center justify-between px-1 mb-1 font-mono">
          <span class="text-[10px] uppercase font-bold tracking-wider text-purple-300/80 flex items-center gap-1">
            <Globe class="w-3 h-3 text-purple-400" />
            <span>Projects</span>
          </span>
          <span class="text-[10px] text-zinc-500 font-mono">{scope.websites.length}</span>
        </div>
        <div class="max-h-60 overflow-y-auto custom-scrollbar space-y-0.5">
          {#each scope.websites as w (w.id)}
            {@const isSelected = scope.selectedWebsiteId === w.id}
            <button
              type="button"
              onclick={() => selectScope(w.id)}
              class="w-full flex items-center gap-2 px-2 py-1 rounded-lg text-left transition-all cursor-pointer {isSelected
                ? 'bg-cyan-950/70 text-cyan-200 border border-cyan-700/80'
                : 'text-zinc-300 hover:bg-zinc-900 hover:text-white'}"
            >
              <span class="size-5 rounded-md flex items-center justify-center shrink-0 text-[10px] font-bold {w.isBanned ? 'bg-red-950 text-red-300' : 'bg-emerald-950 text-emerald-300'}">
                {w.name.trim().charAt(0).toUpperCase() || '?'}
              </span>
              <span class="text-[11px] truncate flex-1">{w.name}</span>
              {#if isSelected}
                <Check class="w-3 h-3 text-cyan-400 shrink-0" />
              {/if}
              <span
                role="button"
                tabindex="0"
                title="Remove website"
                onclick={(e) => handleRemoveWebsite(e, w.id)}
                onkeydown={(e) => e.key === 'Enter' && handleRemoveWebsite(e as unknown as MouseEvent, w.id)}
                class="p-0.5 rounded text-zinc-500 hover:text-red-400 hover:bg-red-950/60 transition-colors shrink-0"
              >
                <Trash2 class="w-3 h-3" />
              </span>
            </button>
          {/each}
          {#if scope.websites.length === 0}
            <div class="px-2 py-1 text-center text-[10px] text-zinc-500">No websites yet</div>
          {/if}
        </div>
        <button
          type="button"
          onclick={(e) => {
            e.stopPropagation()
            scope.isAddModalOpen = true
          }}
          class="w-full mt-1 flex items-center justify-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border border-purple-700/80 bg-purple-900/50 text-purple-200 hover:bg-purple-800/70 hover:text-white transition-all cursor-pointer"
        >
          <Plus class="w-3 h-3" />
          <span>Add Website</span>
        </button>
      </div>
    {/if}
  </div>
{:else}
  <div class="relative" bind:this={dropdownEl}>
    <div class="relative px-1 py-0.5">
      <button
        type="button"
        onclick={(e) => {
          e.stopPropagation()
          isOpen = !isOpen
        }}
        class="w-full flex items-center justify-between gap-2 py-1 text-left cursor-pointer text-text-main hover:text-primary transition-colors"
      >
        <span class="text-xs font-semibold truncate">{currentLabel}</span>
        <ChevronDown class="w-3.5 h-3.5 text-text-muted shrink-0 transition-transform {isOpen ? 'rotate-180' : ''}" />
      </button>

      {#if isOpen}
        <div class="absolute left-0 right-0 top-full mt-1 z-50 rounded-xl border border-border bg-surface shadow-xl p-1.5 max-h-60 overflow-y-auto custom-scrollbar space-y-0.5">
          {#each scope.websites as w (w.id)}
            {@const isSelected = scope.selectedWebsiteId === w.id}
            <button
              type="button"
              onclick={() => selectScope(w.id)}
              class="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-left transition-colors cursor-pointer border-b border-border-subtle/40 last:border-b-0 {isSelected
                ? 'bg-primary/10 text-primary font-medium'
                : 'text-text-muted hover:bg-surface-2 hover:text-text-main'}"
            >
              <span class="text-xs truncate flex-1">{w.name || w.email || w.id}</span>
              {#if isSelected}
                <Check class="w-3.5 h-3.5 text-primary shrink-0" />
              {/if}
            </button>
          {/each}

          {#if scope.websites.length === 0}
            <div class="px-2 py-1 text-center text-[10px] text-zinc-500">
              No websites yet
            </div>
          {/if}
        </div>
      {/if}
    </div>
  </div>
{/if}
