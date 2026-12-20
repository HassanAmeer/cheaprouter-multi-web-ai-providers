<script lang="ts">
  import { onMount } from 'svelte'
  import { api, type JailbreakMarkableModel } from '../api/client'
  import Button from '../lib/ui/Button.svelte'
  import Card from '../lib/ui/Card.svelte'
  import CustomSelect from '../lib/ui/CustomSelect.svelte'
  import Skeleton from '../lib/ui/Skeleton.svelte'
  import Toggle from '../lib/ui/Toggle.svelte'

  // The marking page gates jailbreak prompting: a model is only eligible once
  // it is marked here. The allowlist lives in settings (jailbreakAllowedModels)
  // and the proxy checks it before injecting any persona.
  let models = $state<JailbreakMarkableModel[]>([])
  let allowed = $state<Set<string>>(new Set())
  let saved = $state<Set<string>>(new Set())
  let loading = $state(true)
  let saving = $state(false)
  let error = $state('')
  let status = $state('')
  let search = $state('')
  let providerFilter = $state('all')

  const dirty = $derived(
    allowed.size !== saved.size || [...allowed].some((id) => !saved.has(id))
  )

  const providers = $derived(
    [...new Set(models.map((m) => m.provider).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b)
    )
  )

  const filtered = $derived.by(() => {
    const query = search.trim().toLowerCase()
    return models.filter((model) => {
      if (providerFilter !== 'all' && model.provider !== providerFilter) return false
      if (!query) return true
      return (
        model.id.toLowerCase().includes(query) ||
        model.provider.toLowerCase().includes(query)
      )
    })
  })

  const markedCount = $derived(filtered.filter((m) => allowed.has(m.id)).length)
  const allFilteredMarked = $derived(
    filtered.length > 0 && markedCount === filtered.length
  )

  async function load(): Promise<void> {
    loading = true
    error = ''
    try {
      const [catalog, current] = await Promise.all([
        api.getJailbreakMarkableModels(),
        api.getJailbreakAllowedModels(),
      ])
      models = catalog.models
      allowed = new Set(current.models)
      saved = new Set(current.models)
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to load models'
    } finally {
      loading = false
    }
  }

  function setMarked(id: string, marked: boolean): void {
    const next = new Set(allowed)
    if (marked) next.add(id)
    else next.delete(id)
    allowed = next
    status = ''
  }

  function toggleFiltered(): void {
    const next = new Set(allowed)
    if (allFilteredMarked) {
      for (const model of filtered) next.delete(model.id)
    } else {
      for (const model of filtered) next.add(model.id)
    }
    allowed = next
    status = ''
  }

  function clearAll(): void {
    allowed = new Set()
    status = ''
  }

  async function save(): Promise<void> {
    saving = true
    error = ''
    status = ''
    try {
      const result = await api.saveJailbreakAllowedModels([...allowed].sort())
      allowed = new Set(result.models)
      saved = new Set(result.models)
      status = `Saved ${result.models.length} marked model${result.models.length === 1 ? '' : 's'}`
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to save'
    } finally {
      saving = false
    }
  }

  onMount(load)
</script>

<div class="space-y-6">
  <Card
    title="Jailbreak Models"
    subtitle="Only marked models can receive jailbreak personas"
  >
    <div class="flex flex-wrap items-center gap-3">
      <input
        class="h-9 flex-1 min-w-[200px] rounded-[10px] border border-border-subtle bg-bg px-3 text-sm text-text-main placeholder:text-text-muted focus:outline-none focus:border-brand-500/60"
        placeholder="Search models or providers..."
        bind:value={search}
      />
      <CustomSelect
        bind:value={providerFilter}
        ariaLabel="Filter by provider"
        size="md"
        minWidth="10rem"
        class="w-44"
        triggerClass="h-9 text-sm"
        options={[
          { value: 'all', label: 'All providers' },
          ...providers.map((provider) => ({ value: provider, label: provider })),
        ]}
      />
      <Button variant="secondary" size="sm" disabled={filtered.length === 0} onclick={toggleFiltered}>
        {allFilteredMarked ? 'Unmark filtered' : 'Mark filtered'}
      </Button>
      <Button variant="ghost" size="sm" disabled={allowed.size === 0} onclick={clearAll}>
        Clear all
      </Button>
      <Button size="sm" disabled={!dirty || saving} loading={saving} onclick={save}>
        Save
      </Button>
    </div>
    <p class="mt-3 text-xs text-text-muted">
      {allowed.size} marked · {filtered.length} shown · {models.length} total
    </p>
    {#if status}
      <p class="mt-2 text-xs text-success">{status}</p>
    {/if}
    {#if error}
      <p class="mt-2 text-xs text-danger">{error}</p>
    {/if}
  </Card>

  <Card padding="none">
    {#if loading}
      <div class="space-y-3 p-6" role="status" aria-label="Loading models">
        {#each Array(8) as _, index (index)}
          <Skeleton class="h-10 w-full" />
        {/each}
      </div>
    {:else if filtered.length === 0}
      <div class="p-10 text-center text-sm text-text-muted">
        No models match this filter.
      </div>
    {:else}
      <ul class="divide-y divide-border-subtle">
        {#each filtered as model (model.id)}
          <li class="flex items-center gap-4 px-5 py-3">
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-medium text-text-main">{model.id}</p>
              <p class="text-xs text-text-muted">
                {model.provider} · {model.source}
              </p>
            </div>
            <Toggle
              checked={allowed.has(model.id)}
              label={`Jailbreak ${model.id}`}
              onChange={(value) => setMarked(model.id, value)}
            />
          </li>
        {/each}
      </ul>
    {/if}
  </Card>
</div>
