<script lang="ts">
  import { onMount } from 'svelte'
  import { getWebsiteScope } from '../../lib/websiteScope.svelte'
  import { api, type CurationModelItem, type ResellerUser } from '../../api/client'
  import AddWebsiteModal from './AddWebsiteModal.svelte'
  import { Globe, Plus, Trash2, Pencil, Check, X, ArrowRight, Loader2 } from 'lucide-svelte'
  import { getIconPath } from '../connections/types'
  import { PROVIDER_CATALOG, loadProviderCatalog } from '../../lib/providers'
  import { getModelsByProviderId } from '../../lib/models'
  import { notifications } from '../../lib/notifications'
  import { getDefaultTestButtonMessage } from '../../lib/testMessage'
  import type { ActiveTab } from '../../lib/router'
  import Skeleton from '../../lib/ui/Skeleton.svelte'

  interface ConnectionItem {
    provider?: string
    isActive?: boolean
  }

  interface Props {
    navigate?: (tab: ActiveTab) => void
    connections?: ConnectionItem[]
  }

  let { navigate, connections = [] }: Props = $props()

  const scope = getWebsiteScope()
  let editingId = $state<string | null>(null)
  let editName = $state('')
  let isSaving = $state(false)
  let newTitle = $state('')
  let newLink = $state('')
  let isAdding = $state(false)
  let showInlineAdd = $state(false)
  let editingProject = $state<ResellerUser | null>(null)

  function parseWebsiteLink(raw: string): { host: string; origin: string } | null {
    let value = raw.trim()
    if (!value) return null
    if (!/^https?:\/\//i.test(value)) value = 'https://' + value
    try {
      const url = new URL(value)
      const host = url.hostname.replace(/^www\./, '')
      if (!host) return null
      return { host, origin: url.origin }
    } catch {
      return null
    }
  }

  async function handleInlineAdd() {
    const parsed = parseWebsiteLink(newLink)
    if (!parsed || isAdding) {
      if (!parsed) notifications.error('Enter a valid website link')
      return
    }
    isAdding = true
    const title = newTitle.trim() || parsed.host
    try {
      if (editingProject) {
        await api.updateResellerUser({
          ...editingProject,
          name: title,
          email: parsed.host,
          subdomain: `${parsed.origin.replace(/^https?:\/\//, '')}/v1`,
        })
        notifications.success(`Project "${title}" updated!`)
        await scope.loadWebsites()
      } else {
        const res = await api.createResellerUser({
          name: title,
          email: parsed.host,
          subdomain: `${parsed.origin.replace(/^https?:\/\//, '')}/v1`,
          allowedModels: '*',
          planTier: 'pro',
          tokenBudget: 50_000_000,
          rpmLimit: 60,
          isBanned: false,
        })
        notifications.success(`Project "${title}" added!`)
        await scope.loadWebsites()
        if (res?.user?.id) scope.selectedWebsiteId = res.user.id
      }
      newTitle = ''
      newLink = ''
      editingProject = null
      showInlineAdd = false
    } catch (err) {
      notifications.error('Save failed: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      isAdding = false
    }
  }
  let projectProviders = $state<Record<string, string[]>>({})
  let projectModelsMap = $state<Record<string, Record<string, string[]>>>({})
  let managingProject = $state<ResellerUser | null>(null)
  let manageSheetTab = $state<'providers' | 'models'>('providers')
  let activeModelProviderId = $state<string | null>(null)
  let catalogProviders = $state<Array<{ id: string; name: string; category: string; ready?: boolean }>>([])
  let customNodes = $state<Array<{ id: string; prefix: string; name: string; modelIds?: string[] }>>([])
  let curationModels = $state<CurationModelItem[]>([])
  let fetchedConnections = $state<ConnectionItem[]>([])

  interface ModelTestResult {
    ok: boolean
    latencyMs?: number
    response?: string
    error?: string
    testing?: boolean
  }
  let modelTestResults = $state<Record<string, ModelTestResult>>({})
  let isTestingModels = $state(false)
  let copiedTestKey = $state<string | null>(null)

  async function copyTestOutput(e: MouseEvent, key: string, text: string) {
    e.stopPropagation()
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      copiedTestKey = key
      notifications.success('Copied to clipboard')
      setTimeout(() => {
        if (copiedTestKey === key) copiedTestKey = null
      }, 1500)
    } catch {
      notifications.error('Failed to copy')
    }
  }

  const effectiveConnections = $derived(connections.length > 0 ? connections : fetchedConnections)

  const connectedSet = $derived(
    new Set(
      effectiveConnections
        .filter((c) => c?.provider && c.isActive !== false && (c as { isActive?: unknown }).isActive !== 0)
        .map((c) => c.provider as string)
    )
  )

  const allProviders = $derived.by(() => {
    const items: Array<{ id: string; name: string; category: string }> = []
    const seen = new Set<string>()
    for (const n of customNodes) {
      const isConnected = connectedSet.has(n.id) || (n.prefix ? connectedSet.has(n.prefix) : false)
      const choiceId = n.prefix || n.id
      if (choiceId && isConnected && !seen.has(choiceId) && !seen.has(n.id)) {
        seen.add(choiceId)
        seen.add(n.id)
        items.push({ id: choiceId, name: n.name || choiceId, category: 'Custom Providers' })
      }
    }
    for (const p of catalogProviders) {
      if (p.id && (connectedSet.has(p.id) || p.ready) && !seen.has(p.id)) {
        seen.add(p.id)
        items.push(p)
      }
    }
    for (const pid of connectedSet) {
      if (!seen.has(pid)) {
        seen.add(pid)
        items.push({ id: pid, name: pid, category: 'Connected' })
      }
    }
    return items
  })

  const connectedProviders = $derived(allProviders.map((p) => p.id))

  const groupedProviders = $derived.by(() => {
    const groups: Record<string, Array<{ id: string; name: string }>> = {}
    for (const p of allProviders) {
      const cat = p.category || 'Other'
      if (!groups[cat]) groups[cat] = []
      groups[cat].push({ id: p.id, name: p.name })
    }
    return Object.entries(groups).sort(([a], [b]) => a.localeCompare(b))
  })

  function getSelectedProviders(projectId: string): string[] {
    if (projectProviders[projectId]) return projectProviders[projectId]
    if (typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(`cheaprouter_project_providers_${projectId}`)
        if (raw) {
          const parsed = JSON.parse(raw)
          if (Array.isArray(parsed)) return parsed
        }
      } catch {
        // ignore storage parse errors
      }
    }
    return []
  }

  function toggleProjectProvider(e: MouseEvent, projectId: string, providerId: string) {
    e.stopPropagation()
    const current = getSelectedProviders(projectId)
    const isSelected = current.includes(providerId)
    const next = isSelected
      ? current.filter((p) => p !== providerId)
      : [...current, providerId]
    projectProviders = { ...projectProviders, [projectId]: next }
    if (!isSelected) {
      activeModelProviderId = providerId
    } else if (activeModelProviderId === providerId) {
      activeModelProviderId = next.length > 0 ? next[0] : null
    }
    try {
      localStorage.setItem(`cheaprouter_project_providers_${projectId}`, JSON.stringify(next))
    } catch {
      // storage unavailable
    }
  }

  function getProviderModels(providerId: string): Array<{ id: string; name: string }> {
    const pidLower = providerId.toLowerCase()
    const byId = new Map<string, { id: string; name: string }>()

    const builtin = getModelsByProviderId(providerId)
    const builtinList = builtin.length > 0 || providerId === pidLower ? builtin : getModelsByProviderId(pidLower)
    for (const m of builtinList) {
      if (m?.id && !byId.has(m.id)) {
        byId.set(m.id, { id: m.id, name: m.name || m.id })
      }
    }

    for (const n of customNodes) {
      if (n.id.toLowerCase() === pidLower || n.prefix.toLowerCase() === pidLower) {
        for (const mid of n.modelIds || []) {
          if (mid && !byId.has(mid)) {
            byId.set(mid, { id: mid, name: mid })
          }
        }
      }
    }

    for (const m of curationModels) {
      if (m.providerId?.toLowerCase() === pidLower && m.originalModelId) {
        const label = m.customName || m.displayName || m.originalModelId
        byId.set(m.originalModelId, { id: m.originalModelId, name: label })
      }
    }

    return Array.from(byId.values()).sort((a, b) => a.id.localeCompare(b.id))
  }

  function getProjectModelsMap(projectId: string): Record<string, string[]> {
    if (projectModelsMap[projectId]) return projectModelsMap[projectId]
    if (typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(`cheaprouter_project_models_${projectId}`)
        if (raw) {
          const parsed = JSON.parse(raw)
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed as Record<string, string[]>
          }
        }
      } catch {
        // ignore storage parse errors
      }
    }
    return {}
  }

  function getSelectedModelsForProvider(projectId: string, providerId: string): string[] {
    const map = getProjectModelsMap(projectId)
    const key = providerId.toLowerCase()
    if (Object.prototype.hasOwnProperty.call(map, key) && Array.isArray(map[key])) {
      return map[key]
    }
    return getProviderModels(providerId).map((m) => m.id)
  }

  function saveProjectModels(projectId: string, providerId: string, modelIds: string[]) {
    const currentMap = getProjectModelsMap(projectId)
    const nextMap = { ...currentMap, [providerId.toLowerCase()]: modelIds }
    projectModelsMap = { ...projectModelsMap, [projectId]: nextMap }
    try {
      localStorage.setItem(`cheaprouter_project_models_${projectId}`, JSON.stringify(nextMap))
    } catch {
      // storage unavailable
    }
  }

  function toggleProjectModel(projectId: string, providerId: string, modelId: string) {
    const current = getSelectedModelsForProvider(projectId, providerId)
    const next = current.includes(modelId)
      ? current.filter((id) => id !== modelId)
      : [...current, modelId]
    saveProjectModels(projectId, providerId, next)
  }

  function toggleSelectAllModels(projectId: string, providerId: string) {
    const allIds = getProviderModels(providerId).map((m) => m.id)
    const current = getSelectedModelsForProvider(projectId, providerId)
    const allSelected = allIds.length > 0 && allIds.every((id) => current.includes(id))
    saveProjectModels(projectId, providerId, allSelected ? [] : allIds)
  }

  async function testSelectedModels(projectId: string, providerId: string) {
    if (isTestingModels) return
    const selectedIds = getSelectedModelsForProvider(projectId, providerId)
    if (selectedIds.length === 0) return
    isTestingModels = true
    const pidLower = providerId.toLowerCase()
    const initial: Record<string, ModelTestResult> = { ...modelTestResults }
    for (const id of selectedIds) {
      initial[`${pidLower}/${id}`] = { ok: false, testing: true }
    }
    modelTestResults = initial

    try {
      const defaultTestMessage = getDefaultTestButtonMessage()
      const batchSize = 3
      for (let i = 0; i < selectedIds.length; i += batchSize) {
        if (!managingProject) break
        const batch = selectedIds.slice(i, i + batchSize)
        await Promise.all(
          batch.map(async (modelId) => {
            const key = `${pidLower}/${modelId}`
            const started = performance.now()
            try {
              const res = await api.testModel(`${providerId}/${modelId}`, undefined, defaultTestMessage)
              const latencyMs =
                typeof res?.latencyMs === 'number' ? res.latencyMs : Math.round(performance.now() - started)
              modelTestResults = {
                ...modelTestResults,
                [key]: {
                  ok: Boolean(res?.ok),
                  latencyMs,
                  response: res?.response || res?.note || undefined,
                  error: res?.error,
                  testing: false,
                },
              }
            } catch (err) {
              const latencyMs = Math.round(performance.now() - started)
              modelTestResults = {
                ...modelTestResults,
                [key]: {
                  ok: false,
                  latencyMs,
                  error: err instanceof Error ? err.message : String(err),
                  testing: false,
                },
              }
            }
          })
        )
      }
    } finally {
      isTestingModels = false
    }
  }

  onMount(() => {
    scope.loadWebsites()
    if (connections.length === 0) {
      api.getConnections().then((res) => {
        if (Array.isArray(res)) fetchedConnections = res
      }).catch(() => {})
    }
    api.getProviderNodes().then((nodes) => {
      if (Array.isArray(nodes)) {
        customNodes = nodes.map((n) => ({
          id: n.id,
          prefix: n.prefix || n.id,
          name: n.name || n.prefix || n.id,
          modelIds: Array.isArray(n.modelIds) ? n.modelIds : undefined,
        }))
      }
    }).catch(() => {})
    api.getModelCuration().then((res) => {
      if (Array.isArray(res?.models)) {
        curationModels = res.models
      }
    }).catch(() => ({ models: [], providers: [] }))
    loadProviderCatalog().then(() => {
      catalogProviders = PROVIDER_CATALOG.map((p) => ({
        id: p.id,
        name: p.name || p.id,
        category: p.category || p.kind || 'Built-in Providers',
        ready: Boolean(p.noAuth),
      }))
    }).catch(() => {})
  })

  function selectProject(w: ResellerUser, e?: MouseEvent) {
    const target = e?.target as HTMLElement | null
    if (target?.closest('button, input, [data-no-card-click]')) return
    scope.selectedWebsiteId = w.id
    navigate?.('keys')
  }

  function startEdit(e: MouseEvent, w: ResellerUser) {
    e.stopPropagation()
    editingProject = w
    newTitle = w.name || ''
    newLink = w.email || ''
    showInlineAdd = true
  }

  function cancelEdit(e: MouseEvent) {
    e.stopPropagation()
    editingId = null
    editName = ''
  }

  async function saveEdit(e: MouseEvent, w: ResellerUser) {
    e.stopPropagation()
    const trimmed = editName.trim()
    if (!trimmed || isSaving) return
    isSaving = true
    try {
      await api.updateResellerUser({ ...w, name: trimmed })
      await scope.loadWebsites()
      editingId = null
    } catch (err) {
      console.error('Failed to rename project:', err)
    } finally {
      isSaving = false
    }
  }

  async function togglePause(e: MouseEvent, w: ResellerUser) {
    e.stopPropagation()
    try {
      await api.updateResellerUser({ ...w, isBanned: !w.isBanned })
      await scope.loadWebsites()
    } catch (err) {
      notifications.error('Update failed: ' + (err instanceof Error ? err.message : String(err)))
    }
  }

  async function handleDelete(e: MouseEvent, id: string) {
    e.stopPropagation()
    if (!confirm('Are you sure you want to delete this project?')) return
    try {
      await scope.removeWebsite(id)
    } catch (err) {
      console.error('Failed to delete project:', err)
    }
  }
</script>

<AddWebsiteModal
  isOpen={scope.isAddModalOpen}
  onClose={() => (scope.isAddModalOpen = false)}
  onSuccess={() => {
    scope.loadWebsites()
  }}
/>

<div class="space-y-6">
  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div>
      <h1 class="text-xl font-bold text-text-main flex items-center gap-2">
        <Globe class="w-5 h-5 text-primary" />
        <span>Projects</span>
      </h1>
      <p class="text-xs text-text-muted mt-1">
        Add, rename, or select a project to manage its endpoints, API keys, and analytics.
      </p>
    </div>
    <button
      type="button"
      onclick={() => (showInlineAdd = !showInlineAdd)}
      class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-primary text-white hover:bg-primary-hover transition-colors cursor-pointer shrink-0"
    >
      <Plus class="w-4 h-4" />
      <span>Add Project</span>
    </button>
  </div>

  {#if showInlineAdd}
    <div class="flex flex-wrap items-center gap-2.5 pb-4 border-b border-border-subtle">
      <input
        type="text"
        bind:value={newTitle}
        placeholder="Website Title"
        class="w-44 sm:w-56 rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs text-text-main placeholder:text-text-subtle focus:outline-none focus:ring-1 focus:ring-primary"
      />
      <input
        type="text"
        bind:value={newLink}
        onkeydown={(e) => e.key === 'Enter' && void handleInlineAdd()}
        placeholder="https://example.com"
        class="flex-1 min-w-[200px] rounded-lg border border-border bg-surface-2 px-3 py-2 font-code text-xs text-text-main placeholder:text-text-subtle focus:outline-none focus:ring-1 focus:ring-primary"
      />
      <button
        type="button"
        onclick={() => void handleInlineAdd()}
        disabled={isAdding || !newLink.trim()}
        class="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-primary text-white hover:bg-primary-hover transition-colors cursor-pointer disabled:opacity-50 shrink-0"
      >
        <Check class="w-3.5 h-3.5" />
        <span>{isAdding ? 'Adding…' : 'Save'}</span>
      </button>
      <button
        type="button"
        onclick={() => {
          showInlineAdd = false
          editingProject = null
          newTitle = ''
          newLink = ''
        }}
        class="px-3 py-2 rounded-lg text-xs font-medium text-text-muted hover:bg-surface-2 hover:text-text-main transition-colors cursor-pointer"
      >
        Cancel
      </button>
    </div>
  {/if}

  {#if scope.isLoading && scope.websites.length === 0}
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4" role="status" aria-label="Loading projects">
      {#each Array(3) as _}
        <div class="rounded-[14px] border border-border-subtle bg-surface p-4 flex flex-col justify-between gap-3">
          <div class="flex items-start justify-between gap-2">
            <div class="flex items-center gap-2.5 min-w-0 flex-1">
              <Skeleton class="size-9 shrink-0" rounded="sm" />
              <div class="min-w-0 flex-1 space-y-1.5">
                <div class="flex items-center gap-2">
                  <Skeleton class="h-4 w-28" rounded="sm" />
                  <Skeleton class="h-4 w-14" rounded="full" />
                </div>
                <Skeleton class="h-3 w-36" rounded="sm" />
              </div>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <Skeleton class="h-6 w-6" rounded="sm" />
              <Skeleton class="h-6 w-6" rounded="sm" />
            </div>
          </div>

          <div class="space-y-2 pt-2 border-t border-border-subtle/60">
            <div class="flex items-center justify-between">
              <Skeleton class="h-2.5 w-16" rounded="sm" />
              <Skeleton class="h-4 w-6" rounded="full" />
            </div>
            <div class="flex flex-wrap gap-1.5">
              <Skeleton class="h-5 w-16" rounded="full" />
              <Skeleton class="h-5 w-20" rounded="full" />
              <Skeleton class="h-5 w-14" rounded="full" />
            </div>
          </div>

          <div class="flex items-center justify-between pt-2 border-t border-border-subtle/60">
            <Skeleton class="h-3 w-20" rounded="sm" />
            <Skeleton class="h-6 w-16" rounded="sm" />
          </div>
        </div>
      {/each}
    </div>
  {:else if scope.websites.length === 0}
    <div class="rounded-2xl border border-dashed border-border bg-surface/50 p-10 text-center">
      <Globe class="w-8 h-8 text-text-subtle mx-auto mb-2" />
      <p class="text-sm font-medium text-text-main">No projects yet</p>
      <p class="text-xs text-text-muted mt-1 mb-4">Create your first project/website to get started.</p>
      <button
        type="button"
        onclick={() => (scope.isAddModalOpen = true)}
        class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-primary text-white hover:bg-primary-hover transition-colors cursor-pointer"
      >
        <Plus class="w-4 h-4" />
        <span>Add Project</span>
      </button>
    </div>
  {:else}
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {#each scope.websites as w (w.id)}
        {@const isSelected = scope.selectedWebsiteId === w.id}
        <div
          role="button"
          tabindex="0"
          onclick={(e) => selectProject(w, e)}
          onkeydown={(e) => e.key === 'Enter' && selectProject(w)}
          class="group rounded-xl border p-4 transition-all cursor-pointer flex flex-col justify-between gap-3 {isSelected
            ? 'border-primary/40 bg-surface-2/40'
            : 'border-border-subtle bg-surface hover:border-border hover:bg-surface-2/30'} {w.isBanned ? 'opacity-75' : ''}"
        >
          <div class="flex items-start justify-between gap-2">
            <div class="flex items-center gap-2.5 min-w-0 flex-1">
              <span
                class="size-9 rounded-lg flex items-center justify-center shrink-0 text-sm font-bold {w.isBanned
                  ? 'bg-red-500/15 text-red-400'
                  : 'bg-emerald-500/15 text-emerald-400'}"
              >
                {w.name.trim().charAt(0).toUpperCase() || '?'}
              </span>
              <div class="min-w-0 flex-1">
                {#if editingId === w.id}
                  <div class="flex items-center gap-1" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()} role="presentation">
                    <input
                      type="text"
                      bind:value={editName}
                      class="w-full px-2 py-1 text-xs rounded border border-primary bg-surface text-text-main focus:outline-none"
                    />
                    <button
                      type="button"
                      onclick={(e) => saveEdit(e, w)}
                      disabled={isSaving}
                      class="p-1 rounded text-emerald-400 hover:bg-emerald-500/15 cursor-pointer"
                      title="Save"
                    >
                      <Check class="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onclick={cancelEdit}
                      class="p-1 rounded text-text-muted hover:bg-surface-2 cursor-pointer"
                      title="Cancel"
                    >
                      <X class="w-3.5 h-3.5" />
                    </button>
                  </div>
                {:else}
                  <div class="flex items-center gap-2">
                    <p class="text-sm font-semibold text-text-main truncate">{w.name || 'Unnamed Project'}</p>
                    <button
                      type="button"
                      onclick={(e) => void togglePause(e, w)}
                      title={w.isBanned ? 'Click to resume' : 'Click to pause'}
                      class="rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors cursor-pointer {w.isBanned
                        ? 'border-amber-500/25 bg-amber-500/10 text-amber-300/90 hover:bg-amber-500/20'
                        : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300/90 hover:bg-emerald-500/20'}"
                    >
                      {w.isBanned ? 'Paused' : 'Active'}
                    </button>
                  </div>
                  <p class="text-[11px] text-text-muted truncate">{w.subdomain || (w.email && !w.email.includes('@') ? w.email : '') || w.id}</p>
                {/if}
              </div>
            </div>

            {#if editingId !== w.id}
              <div class="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onclick={(e) => startEdit(e, w)}
                  title="Rename project"
                  class="p-1.5 rounded-lg text-text-muted hover:text-text-main hover:bg-surface-2 transition-colors cursor-pointer"
                >
                  <Pencil class="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onclick={(e) => handleDelete(e, w.id)}
                  title="Delete project"
                  class="p-1.5 rounded-lg text-text-muted hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                >
                  <Trash2 class="w-3.5 h-3.5" />
                </button>
              </div>
            {/if}
          </div>

          <!-- Connected Providers Multi-Chip Selector -->
          <div
            data-no-card-click
            class="space-y-1.5 pt-2 border-t border-border-subtle/60"
            onclick={(e) => e.stopPropagation()}
            onkeydown={(e) => e.stopPropagation()}
            role="presentation"
          >
            <div class="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-text-muted">
              <span>Providers</span>
              <span class="rounded-full border border-border bg-surface-3 px-2 py-0.5 font-code text-[10px] font-semibold text-text-main">
                {getSelectedProviders(w.id).length}
              </span>
            </div>
            {#if connectedProviders.length === 0}
              <p class="text-[11px] text-text-subtle">No connected providers</p>
            {:else}
              {@const selectedList = getSelectedProviders(w.id).filter((id) => connectedProviders.includes(id))}
              {#if selectedList.length === 0}
                <p class="text-[11px] text-text-subtle">No providers selected — click Manage</p>
              {:else}
                <div class="flex flex-wrap gap-1.5">
                  {#each selectedList.slice(0, 5) as pid (pid)}
                    <span
                      class="inline-flex items-center gap-1.5 rounded-full border border-brand-500/50 bg-brand-500/20 px-2.5 py-0.5 text-[11px] font-medium text-text-main"
                    >
                      <span class="relative flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm bg-surface-3 text-[8px] font-bold uppercase text-text-muted overflow-hidden">
                        <span>{pid.slice(0, 2)}</span>
                        <img
                          src={getIconPath(pid)}
                          alt=""
                          class="absolute inset-0 h-full w-full object-contain bg-surface-2"
                          onerror={(e) => ((e.currentTarget as HTMLImageElement).style.display = 'none')}
                        />
                      </span>
                      <span>{pid}</span>
                    </span>
                  {/each}
                  {#if selectedList.length > 5}
                    <span class="inline-flex items-center rounded-full border border-border bg-surface-2 px-2.5 py-0.5 text-[11px] font-medium text-text-muted">
                      +{selectedList.length - 5} more
                    </span>
                  {/if}
                </div>
              {/if}
            {/if}
          </div>

          <div class="flex items-center justify-between pt-2 border-t border-border-subtle/60 text-[11px]">
            <span class="text-text-muted">
              {isSelected ? 'Selected' : 'Click to open'}
            </span>
            <button
              type="button"
              onclick={(e) => {
                e.stopPropagation()
                managingProject = w
                manageSheetTab = 'providers'
                const sel = getSelectedProviders(w.id)
                activeModelProviderId = sel.length > 0 ? sel[0] : null
              }}
              class="inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium text-primary hover:bg-primary/10 transition-colors cursor-pointer"
            >
              <span>Manage</span>
              <ArrowRight class="w-3 h-3" />
            </button>
          </div>
        </div>
      {/each}
    </div>
  {/if}
</div>

{#if managingProject}
  {@const proj = managingProject}
  {@const selected = getSelectedProviders(proj.id)}
  <div
    class="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-sm"
    onclick={(e) => {
      if (e.target === e.currentTarget) managingProject = null
    }}
    onkeydown={(e) => e.key === 'Escape' && (managingProject = null)}
    role="dialog"
    aria-modal="true"
    tabindex="-1"
  >
    <div class="relative z-10 flex h-full w-[90vw] sm:w-[40%] sm:min-w-[380px] flex-col border-l border-border-subtle bg-surface shadow-[-16px_0_48px_-12px_rgba(0,0,0,0.75)]">
      <div class="flex items-center justify-between gap-3 border-b border-border-subtle px-5 py-2.5">
        <div class="flex items-center gap-2.5 min-w-0">
          <h2 class="text-sm font-bold text-text-main truncate">Manage Providers — {proj.name}</h2>
          <span class="shrink-0 rounded-full bg-surface-2 border border-border-subtle px-2 py-0.5 text-[11px] text-text-muted">
            Selected: <span class="font-code font-semibold text-text-main">{selected.length}</span>
          </span>
        </div>
        <button
          type="button"
          onclick={() => (managingProject = null)}
          class="rounded-lg p-1 text-text-muted hover:bg-surface-2 hover:text-text-main cursor-pointer"
          aria-label="Close"
        >
          <X class="w-4 h-4" />
        </button>
      </div>

      <div class="grid grid-cols-[1fr_1px_1fr] border-b border-border-subtle">
        <button
          type="button"
          onclick={() => (manageSheetTab = 'providers')}
          class="flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer {manageSheetTab === 'providers'
            ? 'border-b-brand-500 text-text-main'
            : 'border-b-transparent text-text-muted hover:text-text-main'}"
        >
          <span class="text-[10px] font-medium text-text-subtle">Step 1</span>
          <span>Providers</span>
          <span class="font-code text-[10px] text-text-muted">({selected.length})</span>
        </button>
        <div class="bg-border-subtle"></div>
        <button
          type="button"
          onclick={() => {
            manageSheetTab = 'models'
            if ((!activeModelProviderId || !selected.includes(activeModelProviderId)) && selected.length > 0) {
              activeModelProviderId = selected[0]
            }
          }}
          class="flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer {manageSheetTab === 'models'
            ? 'border-b-brand-500 text-text-main'
            : 'border-b-transparent text-text-muted hover:text-text-main'}"
        >
          <span class="text-[10px] font-medium text-text-subtle">Step 2</span>
          <span>AI Models</span>
        </button>
      </div>

      <div class="flex-1 overflow-y-auto p-5 space-y-5">
        {#if manageSheetTab === 'providers'}
          {#if connectedProviders.length === 0}
            <p class="rounded-xl border border-dashed border-border p-4 text-center text-xs text-text-subtle">
              No connected providers found.
            </p>
          {:else}
            {#each groupedProviders as [category, items] (category)}
              <div class="space-y-2">
                <div class="flex items-center justify-between">
                  <span class="text-[11px] font-semibold uppercase tracking-wide text-text-subtle">{category}</span>
                  <span class="font-code text-[10px] text-text-muted">
                    {items.filter((i) => selected.includes(i.id)).length}
                  </span>
                </div>
                <div class="flex flex-wrap gap-2">
                  {#each items as item (item.id)}
                    {@const active = selected.includes(item.id)}
                    <button
                      type="button"
                      onclick={(e) => toggleProjectProvider(e, proj.id, item.id)}
                      class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer {active
                        ? 'border-brand-500 bg-brand-500/15 text-brand-500'
                        : 'border-border bg-surface-2 text-text-muted hover:border-border-subtle hover:text-text-main'}"
                    >
                      <span class="relative flex h-4 w-4 shrink-0 items-center justify-center rounded-sm bg-surface-3 text-[9px] font-bold uppercase text-text-muted overflow-hidden">
                        <span>{item.name.slice(0, 2)}</span>
                        <img
                          src={getIconPath(item.id)}
                          alt=""
                          class="absolute inset-0 h-full w-full object-contain bg-surface-2"
                          onerror={(e) => ((e.currentTarget as HTMLImageElement).style.display = 'none')}
                        />
                      </span>
                      <span>{item.name}</span>
                      {#if active}
                        <Check class="w-3.5 h-3.5 shrink-0" />
                      {/if}
                    </button>
                  {/each}
                </div>
              </div>
            {/each}
          {/if}
        {:else}
          {#if selected.length === 0}
            <div class="rounded-xl border border-dashed border-border p-6 text-center space-y-2">
              <p class="text-xs text-text-subtle">Select at least one provider first to configure AI models.</p>
              <button
                type="button"
                onclick={() => (manageSheetTab = 'providers')}
                class="text-xs font-semibold text-primary hover:underline cursor-pointer"
              >
                Go to Providers
              </button>
            </div>
          {:else}
            {@const currentProviderId = (activeModelProviderId && selected.includes(activeModelProviderId)) ? activeModelProviderId : selected[0]}
            {@const providerModels = getProviderModels(currentProviderId)}
            {@const selectedModelIds = getSelectedModelsForProvider(proj.id, currentProviderId)}
            {@const allModelsSelected = providerModels.length > 0 && providerModels.every((m) => selectedModelIds.includes(m.id))}
            <div class="space-y-3">
              <div class="flex flex-wrap items-center gap-1.5">
                {#each selected as pid (pid)}
                  {@const pName = allProviders.find((p) => p.id === pid)?.name || pid}
                  {@const isActiveTab = pid === currentProviderId}
                  <button
                    type="button"
                    onclick={() => (activeModelProviderId = pid)}
                    class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer {isActiveTab
                      ? 'bg-brand-500/15 text-brand-500 border border-brand-500'
                      : 'bg-surface-2 text-text-muted hover:text-text-main border border-border'}"
                  >
                    <span>{pName}</span>
                  </button>
                {/each}
              </div>

              <div class="rounded-xl border border-border-subtle bg-surface-2/60 overflow-hidden">
                <div class="flex items-center justify-between gap-2 border-b border-border-subtle px-3 py-2">
                  <div class="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={providerModels.length === 0}
                      onclick={() => toggleSelectAllModels(proj.id, currentProviderId)}
                      class="text-xs font-medium text-primary hover:underline disabled:opacity-40 disabled:no-underline cursor-pointer"
                    >
                      {allModelsSelected ? 'Deselect All' : 'Select All'}
                    </button>
                    <span class="font-code text-[11px] text-text-muted">
                      ({selectedModelIds.length}/{providerModels.length})
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={isTestingModels || selectedModelIds.length === 0}
                    onclick={() => testSelectedModels(proj.id, currentProviderId)}
                    class="inline-flex items-center gap-1.5 rounded-md border border-border-subtle bg-surface-3 px-2.5 py-1 text-xs font-medium text-text-main hover:bg-surface-2 disabled:opacity-50 cursor-pointer transition-colors"
                  >
                    {#if isTestingModels}
                      <Loader2 class="w-3 h-3 animate-spin" />
                      <span>Testing...</span>
                    {:else}
                      <span>Test</span>
                    {/if}
                  </button>
                </div>

                {#if providerModels.length === 0}
                  <p class="px-3 py-6 text-center text-xs text-text-subtle">
                    No models found for this provider.
                  </p>
                {:else}
                  <div class="divide-y divide-border-subtle/50">
                    {#each providerModels as model (model.id)}
                      {@const isChecked = selectedModelIds.includes(model.id)}
                      {@const testKey = `${currentProviderId.toLowerCase()}/${model.id}`}
                      {@const testRes = modelTestResults[testKey]}
                      {@const outputText = testRes ? (testRes.ok ? testRes.response || '' : testRes.error || 'Test failed') : ''}
                      <div class="px-3 py-2 hover:bg-surface-3/50 transition-colors">
                        <button
                          type="button"
                          onclick={() => toggleProjectModel(proj.id, currentProviderId, model.id)}
                          class="w-full flex items-center justify-between gap-2 text-left text-xs cursor-pointer"
                        >
                          <div class="flex items-center gap-2 min-w-0">
                            <span
                              class="flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors {isChecked
                                ? 'border-brand-500 bg-brand-500 text-white'
                                : 'border-border bg-surface text-transparent'}"
                            >
                              <Check class="w-3 h-3" />
                            </span>
                            <div class="min-w-0 truncate">
                              {#if model.name && model.name !== model.id}
                                <span class="font-medium text-text-main">{model.name}</span>
                                <span class="ml-1.5 font-code text-[11px] text-text-muted">{model.id}</span>
                              {:else}
                                <span class="font-code text-text-main">{model.id}</span>
                              {/if}
                            </div>
                          </div>

                          {#if testRes}
                            {#if testRes.testing}
                              <span class="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-code text-[10px] bg-surface-3 text-text-muted">
                                <Loader2 class="w-2.5 h-2.5 animate-spin" />
                                <span>...</span>
                              </span>
                            {:else if testRes.latencyMs != null}
                              <span
                                class="inline-flex shrink-0 items-center rounded px-1.5 py-0.5 font-code text-[10px] {testRes.ok
                                  ? 'bg-emerald-500/15 text-emerald-400'
                                  : 'bg-rose-500/15 text-rose-400'}"
                              >
                                {testRes.latencyMs}ms
                              </span>
                            {/if}
                          {/if}
                        </button>

                        {#if testRes && !testRes.testing && outputText}
                          <button
                            type="button"
                            onclick={(e) => copyTestOutput(e, testKey, outputText)}
                            title="Click to copy"
                            class="mt-1 ml-6 block max-w-[calc(100%-1.5rem)] text-left font-code text-[11px] leading-snug break-words rounded px-1.5 py-0.5 transition-colors cursor-pointer {testRes.ok
                              ? 'text-emerald-400/90 hover:bg-emerald-500/10'
                              : 'text-rose-400/90 hover:bg-rose-500/10'}"
                          >
                            {outputText}
                            {#if copiedTestKey === testKey}
                              <span class="ml-1.5 text-[10px] font-sans font-semibold text-text-main">(Copied)</span>
                            {/if}
                          </button>
                        {/if}
                      </div>
                    {/each}
                  </div>
                {/if}
              </div>
            </div>
          {/if}
        {/if}
      </div>

      <div class="flex items-center justify-between border-t border-border-subtle px-5 py-3.5">
        <div class="flex items-center gap-2">
          <button
            type="button"
            onclick={() => {
              projectProviders = { ...projectProviders, [proj.id]: [...connectedProviders] }
              if (!activeModelProviderId || !connectedProviders.includes(activeModelProviderId)) {
                activeModelProviderId = connectedProviders.length > 0 ? connectedProviders[0] : null
              }
              try {
                localStorage.setItem(`cheaprouter_project_providers_${proj.id}`, JSON.stringify(connectedProviders))
              } catch {}
            }}
            class="text-xs font-medium text-primary hover:underline cursor-pointer"
          >
            Select all
          </button>
          <span class="text-text-subtle">·</span>
          <button
            type="button"
            onclick={() => {
              projectProviders = { ...projectProviders, [proj.id]: [] }
              activeModelProviderId = null
              try {
                localStorage.setItem(`cheaprouter_project_providers_${proj.id}`, JSON.stringify([]))
              } catch {}
            }}
            class="text-xs font-medium text-text-muted hover:text-text-main hover:underline cursor-pointer"
          >
            Clear
          </button>
        </div>
        <button
          type="button"
          onclick={() => (managingProject = null)}
          class="rounded-lg bg-primary px-4 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover cursor-pointer"
        >
          Done
        </button>
      </div>
    </div>
  </div>
{/if}
