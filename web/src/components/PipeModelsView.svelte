<script lang="ts">
  import { onMount } from 'svelte'
  import { getModelsByProviderId } from '../lib/models'
  import { PROVIDER_CATALOG } from '../lib/providers'
  import {
    Search,
    Check,
    Copy,
    Play,
    Save,
    RotateCw,
    Sliders,
    Layers,
    GitFork,
    Cpu,
    ArrowDown,
    ArrowUp,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    ChevronsLeft,
    ChevronsRight,
    X,
    AlertCircle,
  } from 'lucide-svelte'
  import { api, getAuthHeaders, type CurationModelItem } from '../api/client'
  import { getWebsiteScope } from '../lib/websiteScope.svelte'

  const scope = getWebsiteScope()

  let models = $state<CurationModelItem[]>([])
  let providers = $state<string[]>([])
  let providerLabels = $state<Record<string, string>>({})
  let loading = $state(true)
  let error = $state('')
  let searchQuery = $state('')
  let selectedProvider = $state<string>('all')
  let statusFilter = $state<'all' | 'active' | 'inactive'>('all')
  let pricingFilter = $state<'all' | 'free' | 'paid'>('all')

  // Pagination matching CheapRouter
  let page = $state(1)
  const pageSize = 50

  // Live test state per model key (`${providerId}::${originalModelId}`)
  let testingKey = $state<string | null>(null)
  let testResults = $state<Record<string, { ok: boolean; response?: string; latencyMs?: number; error?: string }>>({})
  let copiedId = $state<string | null>(null)
  let savingKey = $state<string | null>(null)
  let saveSuccessKey = $state<string | null>(null)
  let origContextWindows = $state<Record<string, number>>({})
  let customContextInputs = $state<Record<string, string>>({})

  // Horizontal scrollable tabs container
  let tabsContainer = $state<HTMLElement | null>(null)

  function scrollTabs(direction: 'left' | 'right') {
    if (!tabsContainer) return
    const offset = direction === 'left' ? -250 : 250
    tabsContainer.scrollBy({ left: offset, behavior: 'smooth' })
  }

  async function loadData() {
    loading = true
    error = ''
    try {
      const [res, combosList, nodesRes] = await Promise.all([
        api.getModelCuration(),
        api.getCombos().catch(() => []),
        api.getProviderNodes().catch(() => ({ nodes: [] })),
      ])
      const customNodes = Array.isArray(nodesRes) ? nodesRes : nodesRes?.nodes || []
      const pid = scope.selectedWebsiteId
      let allowedCombos: Set<string> | null = null
      let allowedProviders: Set<string> | null = null
      let projectModelsMap: Map<string, Set<string>> | null = null
      const nodeAliasMap = new Map<string, string>()
      if (pid && pid !== 'all' && typeof localStorage !== 'undefined') {
        try {
          const raw = localStorage.getItem(`cheaprouter_project_combos_${pid}`)
          const list: string[] = raw ? JSON.parse(raw) : []
          allowedCombos = new Set(list)
        } catch {
          allowedCombos = new Set()
        }
        try {
          const rawProv = localStorage.getItem(`cheaprouter_project_providers_${pid}`)
          const provList: string[] = rawProv ? JSON.parse(rawProv) : []
          if (Array.isArray(provList) && provList.length > 0) {
            allowedProviders = new Set(provList.map((s) => s.toLowerCase()))
            for (const n of customNodes) {
              const nid = n.id?.toLowerCase()
              const nprefix = n.prefix?.toLowerCase()
              const nname = n.name?.toLowerCase()
              const matched =
                (nid && allowedProviders.has(nid) && nid) ||
                (nprefix && allowedProviders.has(nprefix) && nprefix) ||
                (nname && allowedProviders.has(nname) && nname)
              if (matched) {
                if (nid) {
                  allowedProviders.add(nid)
                  nodeAliasMap.set(nid, matched)
                }
                if (nprefix) allowedProviders.add(nprefix)
                if (nname) allowedProviders.add(nname)
              }
            }
          }
        } catch {
          allowedProviders = null
        }
        try {
          const rawModels = localStorage.getItem(`cheaprouter_project_models_${pid}`)
          if (rawModels) {
            const parsed = JSON.parse(rawModels)
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              projectModelsMap = new Map()
              for (const [k, v] of Object.entries(parsed)) {
                if (Array.isArray(v)) {
                  projectModelsMap.set(
                    k.toLowerCase(),
                    new Set(v.map((s) => String(s).toLowerCase()))
                  )
                }
              }
            }
          }
        } catch {
          projectModelsMap = null
        }
      }
      const rawModels = (res.models || [])
        .map((m) => {
          const mapped = nodeAliasMap.get(m.providerId.toLowerCase())
          return mapped ? { ...m, providerId: mapped } : m
        })
        .filter((m) => {
          if (m.providerId === 'combo') {
            return !allowedCombos || allowedCombos.has(m.originalModelId)
          }
          if (allowedProviders && !allowedProviders.has(m.providerId.toLowerCase())) {
            return false
          }
          if (projectModelsMap) {
            const allowedModelSet = projectModelsMap.get(m.providerId.toLowerCase())
            if (allowedModelSet && !allowedModelSet.has(m.originalModelId.toLowerCase())) {
              return false
            }
          }
          return true
        })
      if (allowedProviders) {
        const presentProviders = new Set(rawModels.map((m) => m.providerId.toLowerCase()))
        for (const p of allowedProviders) {
          const canonicalP = nodeAliasMap.get(p) || p
          if (!presentProviders.has(canonicalP)) {
            presentProviders.add(canonicalP)
            const allowedModelSet = projectModelsMap?.get(canonicalP) ?? projectModelsMap?.get(p)
            const catModels = getModelsByProviderId(canonicalP) || getModelsByProviderId(p) || []
            for (const cm of catModels) {
              if (allowedModelSet && !allowedModelSet.has(cm.id.toLowerCase())) continue
              rawModels.push({
                id: `${canonicalP}:${cm.id}`,
                providerId: canonicalP,
                originalModelId: cm.id,
                customName: cm.name || cm.id,
                isActive: true,
                isFree: true,
                contextWindow: 128000,
                maxInputTokens: 128000,
                maxOutputTokens: 16384,
              } as CuratedModelItem)
            }
            const matchedNode = customNodes.find(
              (n) =>
                n.id.toLowerCase() === p ||
                (n.prefix && n.prefix.toLowerCase() === p) ||
                (n.name && n.name.toLowerCase() === p)
            )
            if (matchedNode && Array.isArray(matchedNode.modelIds)) {
              for (const mid of matchedNode.modelIds) {
                const mIdStr = typeof mid === 'string' ? mid.trim() : ''
                if (!mIdStr) continue
                if (allowedModelSet && !allowedModelSet.has(mIdStr.toLowerCase())) continue
                rawModels.push({
                  id: `${canonicalP}:${mIdStr}`,
                  providerId: canonicalP,
                  originalModelId: mIdStr,
                  customName: mIdStr,
                  isActive: true,
                  isFree: true,
                  contextWindow: 128000,
                  maxInputTokens: 128000,
                  maxOutputTokens: 16384,
                } as CuratedModelItem)
              }
            }
          }
        }
      }
      const existingComboIds = new Set(
        rawModels.filter((m) => m.providerId === 'combo').map((m) => m.originalModelId)
      )
      for (const c of combosList || []) {
        if (!c?.name || existingComboIds.has(c.name)) continue
        if (allowedCombos && !allowedCombos.has(c.id) && !allowedCombos.has(c.name)) continue
        rawModels.push({
          providerId: 'combo',
          providerName: 'Combo',
          originalModelId: c.name,
          displayName: c.name,
          customName: '',
          customAlias: '',
          contextWindow: 128000,
          inputPrice: 0,
          cachePrice: 0,
          outputPrice: 0,
          isActive: true,
          isFree: true,
        })
      }
      rawModels.sort(
        (a, b) =>
          (a.providerId || '').localeCompare(b.providerId || '') ||
          (a.originalModelId || '').localeCompare(b.originalModelId || '')
      )
      const nextOrigCtx: Record<string, number> = {}
      const nextCustomCtx: Record<string, string> = {}
      models = rawModels.map((m) => {
        const k = `${m.providerId}::${m.originalModelId}`
        nextOrigCtx[k] = Number(m.contextWindow) || 128000
        nextCustomCtx[k] = ''
        return {
          ...m,
          origInputPrice: m.origInputPrice ?? (m.isFree ? 0 : 1.6),
          origCachePrice: m.origCachePrice ?? (m.isFree ? 0 : 0.25),
          origOutputPrice: m.origOutputPrice ?? (m.isFree ? 0 : 3.0),
          inputPrice: m.inputPrice ?? (m.isFree ? 0 : 0),
          cachePrice: m.cachePrice ?? (m.isFree ? 0 : 0),
          outputPrice: m.outputPrice ?? (m.isFree ? 0 : 0),
        }
      })
      origContextWindows = nextOrigCtx
      customContextInputs = nextCustomCtx
      const rawProviders = allowedProviders
        ? (res.providers || [])
            .filter((p) => allowedProviders!.has(p.toLowerCase()))
            .map((p) => nodeAliasMap.get(p.toLowerCase()) || p)
        : res.providers || []
      const provSet = new Set(rawProviders)
      if (allowedProviders) {
        for (const p of allowedProviders) {
          if (!nodeAliasMap.has(p)) {
            provSet.add(p)
          }
        }
      }
      if (rawModels.some((m) => m.providerId === 'combo')) {
        provSet.add('combo')
      }
      const nextLabels: Record<string, string> = {}
      for (const c of PROVIDER_CATALOG) {
        if (c.id) nextLabels[c.id.toLowerCase()] = c.name
        if (c.alias) nextLabels[c.alias.toLowerCase()] = c.name
      }
      for (const n of customNodes) {
        if (n.id && n.name) nextLabels[n.id.toLowerCase()] = n.name
        if (n.prefix && n.name) nextLabels[n.prefix.toLowerCase()] = n.name
      }
      providerLabels = nextLabels
      providers = Array.from(provSet)
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to load model curation'
    } finally {
      loading = false
    }
  }

  $effect(() => {
    void scope.selectedWebsiteId
    void loadData()
  })

  let filteredModels = $derived.by(() => {
    let list = models
    if (scope.selectedWebsiteId !== 'all') {
      list = list.filter(
        (m) =>
          scope.isModelAllowed(`${m.providerId}/${m.originalModelId}`) ||
          scope.isModelAllowed(m.originalModelId)
      )
    }
    if (selectedProvider !== 'all') {
      list = list.filter((m) => m.providerId === selectedProvider)
    }
    if (statusFilter === 'active') {
      list = list.filter((m) => m.isActive)
    } else if (statusFilter === 'inactive') {
      list = list.filter((m) => !m.isActive)
    }
    if (pricingFilter === 'free') {
      list = list.filter((m) => isItemFree(m))
    } else if (pricingFilter === 'paid') {
      list = list.filter((m) => !isItemFree(m))
    }
    const q = searchQuery.trim().toLowerCase()
    if (q) {
      list = list.filter(
        (m) =>
          m.originalModelId.toLowerCase().includes(q) ||
          (m.customName && m.customName.toLowerCase().includes(q)) ||
          (m.customAlias && m.customAlias.toLowerCase().includes(q)) ||
          m.providerName.toLowerCase().includes(q)
      )
    }
    return list
  })

  let totalPages = $derived(Math.max(1, Math.ceil(filteredModels.length / pageSize)))
  let paginatedModels = $derived.by(() => {
    const start = (page - 1) * pageSize
    return filteredModels.slice(start, start + pageSize)
  })

  $effect(() => {
    // Reset to page 1 whenever filters change
    selectedProvider
    statusFilter
    pricingFilter
    searchQuery
    page = 1
  })

  function isItemFree(item: CurationModelItem): boolean {
    return (Number(item.inputPrice) || 0) === 0 && (Number(item.outputPrice) || 0) === 0
  }

  async function toggleFreePaid(item: CurationModelItem) {
    const currentlyFree = isItemFree(item)
    if (currentlyFree) {
      item.isFree = false
      item.inputPrice = (item.origInputPrice ?? 0) > 0 ? item.origInputPrice : 1.6
      item.cachePrice = (item.origCachePrice ?? 0) > 0 ? item.origCachePrice : 0.25
      item.outputPrice = (item.origOutputPrice ?? 0) > 0 ? item.origOutputPrice : 3.0
    } else {
      item.isFree = true
      item.inputPrice = 0
      item.cachePrice = 0
      item.outputPrice = 0
    }
    await saveModel(item)
  }

  let activeCount = $derived(models.filter((m) => m.isActive).length)

  async function toggleActive(item: CurationModelItem) {
    const nextState = !item.isActive
    item.isActive = nextState
    try {
      await api.postModelCuration({
        action: 'setActive',
        providerId: item.providerId,
        originalModelId: item.originalModelId,
        isActive: nextState,
      })
    } catch (e) {
      item.isActive = !nextState
    }
  }

  async function setAll(active: boolean) {
    try {
      await api.postModelCuration({
        action: 'setAllActive',
        isActive: active,
      })
      for (const m of models) {
        m.isActive = active
      }
    } catch (e) {
      // rollback
    }
  }

  async function saveModel(item: CurationModelItem) {
    const key = `${item.providerId}::${item.originalModelId}`
    savingKey = key
    saveSuccessKey = null
    try {
      await api.postModelCuration({
        action: 'save',
        providerId: item.providerId,
        originalModelId: item.originalModelId,
        customName: item.customName || '',
        customAlias: item.customAlias || '',
        contextWindow: Number(customContextInputs[key]) || 0,
        inputPrice: Number(item.inputPrice) || 0,
        cachePrice: Number(item.cachePrice) || 0,
        outputPrice: Number(item.outputPrice) || 0,
        isActive: item.isActive,
      })
      saveSuccessKey = key
      setTimeout(() => {
        if (saveSuccessKey === key) saveSuccessKey = null
      }, 2500)
    } catch (err) {
      alert('Save failed: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      savingKey = null
    }
  }

  async function runLiveTest(item: CurationModelItem) {
    const key = `${item.providerId}::${item.originalModelId}`
    testingKey = key
    const started = performance.now()
    try {
      const targetModel =
        item.providerId === 'combo' ? item.originalModelId : `${item.providerId}/${item.originalModelId}`
      const keys = await api.getApiKeys().catch(() => [])
      const activeKey = (keys || []).find((k) => k.isActive === 1 && k.key)?.key || ''
      const headers: Record<string, string> = {
        ...getAuthHeaders(),
        'Content-Type': 'application/json',
      }
      if (activeKey) {
        headers.Authorization = `Bearer ${activeKey}`
      }
      const res = await fetch('/v1/chat/completions', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: targetModel,
          messages: [{ role: 'user', content: 'Hi, respond in 1 short sentence confirming you are working.' }],
          max_tokens: 64,
        }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) {
        throw new Error(body?.error?.message || `HTTP ${res.status}`)
      }
      const reply = body?.choices?.[0]?.message?.content?.trim() || '(empty response)'
      testResults[key] = {
        ok: true,
        response: reply,
        latencyMs: Math.round(performance.now() - started),
      }
    } catch (err) {
      testResults[key] = {
        ok: false,
        error: err instanceof Error ? err.message : 'Test failed',
      }
    } finally {
      testingKey = null
    }
  }

  function copyText(text: string, id: string) {
    navigator.clipboard.writeText(text)
    copiedId = id
    setTimeout(() => {
      if (copiedId === id) copiedId = null
    }, 2000)
  }
</script>

<div class="w-full space-y-4">
  <!-- CheapRouter Style Top Header -->
  <div class="w-full rounded-xl border border-zinc-800/80 bg-zinc-950/80 p-4 shadow-sm">
    <div class="flex flex-col md:flex-row md:items-center justify-between gap-3">
      <!-- Title + Active Badge -->
      <div class="flex items-center gap-2.5">
        <ChevronDown class="w-4 h-4 text-zinc-400" />
        <div class="p-1 rounded-lg bg-purple-500/10 text-purple-400 border border-purple-500/20">
          <Layers class="w-5 h-5" />
        </div>
        <h1 class="text-base font-bold text-zinc-100 tracking-tight">Routing Combos & Pipe Models</h1>
        <span class="px-2.5 py-0.5 rounded-full text-xs font-mono font-medium bg-purple-950/60 text-purple-400 border border-purple-800/50">
          {activeCount}/{models.length} active
        </span>
      </div>

      <!-- Quick Actions -->
      <div class="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onclick={loadData}
          disabled={loading}
          class="h-8 inline-flex items-center gap-1.5 px-3 text-xs font-medium rounded-lg border border-zinc-800 bg-zinc-900/90 hover:bg-zinc-800 text-zinc-300 transition-colors cursor-pointer disabled:opacity-50"
        >
          <RotateCw class="w-3.5 h-3.5 {loading ? 'animate-spin' : ''}" />
          <span>Refresh</span>
        </button>
        <button
          type="button"
          onclick={() => setAll(true)}
          class="h-8 inline-flex items-center gap-1.5 px-3 text-xs font-medium rounded-lg border border-zinc-800 bg-zinc-900/90 hover:bg-zinc-800 text-emerald-400 transition-colors cursor-pointer"
        >
          <Check class="w-3.5 h-3.5 text-emerald-400" />
          <span>Enable All</span>
        </button>
        <button
          type="button"
          onclick={() => setAll(false)}
          class="h-8 inline-flex items-center gap-1.5 px-3 text-xs font-medium rounded-lg border border-zinc-800 bg-zinc-900/90 hover:bg-zinc-800 text-zinc-400 transition-colors cursor-pointer"
        >
          <X class="w-3.5 h-3.5 text-zinc-400" />
          <span>Disable All</span>
        </button>
      </div>
    </div>

    <!-- Connected Providers Horizontal Scrollable Tabs Bar -->
    <div class="mt-3 pt-3 border-t border-zinc-800/60">
      <div class="flex items-center justify-between mb-2">
        <div class="flex items-center gap-1.5">
          <span class="w-2 h-2 rounded-full bg-purple-500 animate-pulse"></span>
          <span class="text-[11px] font-bold text-zinc-300 font-mono uppercase tracking-wider">
            Connected Providers ({providers.length})
          </span>
          <span class="text-[10px] text-zinc-500 font-mono hidden sm:inline">
            — click a tab to view specific AI models
          </span>
        </div>

        <!-- Left / Right Scroll Buttons -->
        <div class="flex items-center gap-1">
          <button
            type="button"
            onclick={() => scrollTabs('left')}
            class="p-1 rounded-md border border-zinc-800 bg-zinc-900/90 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
            title="Scroll tabs left"
          >
            <ChevronLeft class="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onclick={() => scrollTabs('right')}
            class="p-1 rounded-md border border-zinc-800 bg-zinc-900/90 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
            title="Scroll tabs right"
          >
            <ChevronRight class="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <!-- Horizontal Scrollable Container -->
      <div
        bind:this={tabsContainer}
        class="flex items-center gap-2 overflow-x-auto pb-1.5 scrollbar-thin scrollbar-thumb-zinc-800 scrollbar-track-transparent select-none"
        style="scroll-behavior: smooth;"
      >
        <!-- All Providers Tab -->
        <button
          type="button"
          onclick={() => {
            selectedProvider = 'all'
            page = 1
          }}
          class="flex-shrink-0 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-mono font-medium transition-all cursor-pointer {selectedProvider === 'all'
            ? 'bg-purple-600 text-white shadow-xs ring-1 ring-purple-500 font-bold'
            : 'border border-zinc-800 bg-zinc-900/80 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700 hover:bg-zinc-850'}"
        >
          <span>All Providers</span>
          <span class="px-1.5 py-0.2 rounded-full text-[10px] font-bold {selectedProvider === 'all' ? 'bg-purple-700 text-white' : 'bg-zinc-800 text-zinc-400'}">
            {models.length}
          </span>
        </button>

        <!-- Connected Provider Tabs -->
        {#each providers as p}
          {@const provModels = models.filter((m) => m.providerId === p)}
          {@const provCount = provModels.length}
          {@const provActive = provModels.filter((m) => m.isActive).length}
          {@const provName = providerLabels[p.toLowerCase()] || provModels[0]?.providerName || p}
          <button
            type="button"
            onclick={() => {
              selectedProvider = p
              page = 1
            }}
            class="flex-shrink-0 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-mono font-medium transition-all cursor-pointer {selectedProvider === p
              ? 'bg-purple-600 text-white shadow-xs ring-1 ring-purple-500 font-bold'
              : 'border border-zinc-800 bg-zinc-900/80 text-zinc-300 hover:text-white hover:border-zinc-700 hover:bg-zinc-850'}"
            title="Filter by {provName} ({p})"
          >
            <span class="w-2 h-2 rounded-full {provActive > 0 ? 'bg-emerald-400' : 'bg-zinc-500'}"></span>
            <span class="font-semibold uppercase tracking-wide">{provName}</span>
            <span class="px-1.5 py-0.2 rounded-full text-[10px] font-bold {selectedProvider === p ? 'bg-purple-700 text-white' : 'bg-zinc-800 text-zinc-400'}">
              {provCount}
            </span>
          </button>
        {/each}
      </div>
    </div>
  </div>

  <!-- Search & Provider Filter Bar -->
  <div class="rounded-xl border border-zinc-800/80 bg-zinc-950/80 p-3">
    <div class="flex flex-col sm:flex-row items-center gap-3">
      <div class="relative flex-1 w-full">
        <Search class="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500 pointer-events-none" />
        <input
          type="text"
          bind:value={searchQuery}
          placeholder="Search by combo name, original model, or wire alias..."
          class="w-full h-8.5 pl-9 pr-3 rounded-lg border border-zinc-800 bg-zinc-900/90 text-xs font-mono text-zinc-200 placeholder:text-zinc-600 focus:border-purple-500/80 focus:outline-none focus:ring-1 focus:ring-purple-500/40 transition-all"
        />
      </div>

      <div class="flex items-center gap-2 w-full sm:w-auto shrink-0">
        <!-- Provider filter -->
        <select
          bind:value={selectedProvider}
          class="h-8.5 px-3 rounded-lg border border-zinc-800 bg-zinc-900/90 text-xs font-mono text-zinc-300 focus:border-purple-500/80 focus:outline-none cursor-pointer"
        >
          <option value="all">All Providers ({models.length})</option>
          {#each providers as p}
            <option value={p}>{p}</option>
          {/each}
        </select>

        <!-- Status filter -->
        <select
          bind:value={statusFilter}
          class="h-8.5 px-3 rounded-lg border border-zinc-800 bg-zinc-900/90 text-xs font-mono text-zinc-300 focus:border-purple-500/80 focus:outline-none cursor-pointer"
        >
          <option value="all">All Status</option>
          <option value="active">Active ({activeCount})</option>
          <option value="inactive">Inactive ({models.length - activeCount})</option>
        </select>

        <!-- Free / Paid filter -->
        <select
          bind:value={pricingFilter}
          class="h-8.5 px-3 rounded-lg border border-zinc-800 bg-zinc-900/90 text-xs font-mono text-zinc-300 focus:border-purple-500/80 focus:outline-none cursor-pointer"
        >
          <option value="all">All Pricing</option>
          <option value="free">Free ({models.filter((m) => isItemFree(m)).length})</option>
          <option value="paid">Paid ({models.filter((m) => !isItemFree(m)).length})</option>
        </select>
      </div>
    </div>
  </div>

  {#snippet paginationBar()}
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-1 py-1 text-xs text-zinc-400 font-mono">
      <div class="flex items-center gap-2 flex-wrap">
        <span class="w-1.5 h-1.5 rounded-full bg-purple-500 animate-pulse"></span>
        <span>
          Showing <strong class="text-zinc-200 font-semibold">{filteredModels.length === 0 ? 0 : (page - 1) * pageSize + 1}–{Math.min(page * pageSize, filteredModels.length)}</strong> of <strong class="text-zinc-200 font-semibold">{filteredModels.length}</strong> combos ({pageSize} / page)
        </span>
        {#if selectedProvider !== 'all'}
          <span class="px-2 py-0.5 rounded text-[10px] font-bold bg-purple-950/80 border border-purple-800/60 text-purple-300 uppercase">
            {selectedProvider}
          </span>
        {/if}
      </div>

      <!-- Pagination Buttons -->
      <div class="flex items-center gap-1">
        <button
          type="button"
          onclick={() => (page = 1)}
          disabled={page <= 1}
          class="p-1.5 rounded border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
          title="First page"
        >
          <ChevronsLeft class="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onclick={() => (page = Math.max(1, page - 1))}
          disabled={page <= 1}
          class="px-2 py-1 rounded border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 text-xs flex items-center gap-1 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
        >
          <ChevronLeft class="w-3.5 h-3.5" />
          <span>Prev</span>
        </button>
        <span class="px-2.5 py-1 rounded border border-purple-500/40 bg-purple-950/40 text-purple-400 font-bold text-xs">
          {page}
        </span>
        <button
          type="button"
          onclick={() => (page = Math.min(totalPages, page + 1))}
          disabled={page >= totalPages}
          class="px-2 py-1 rounded border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 text-xs flex items-center gap-1 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
        >
          <span>Next</span>
          <ChevronRight class="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onclick={() => (page = totalPages)}
          disabled={page >= totalPages}
          class="p-1.5 rounded border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
          title="Last page"
        >
          <ChevronsRight class="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  {/snippet}

  <!-- Subtitle Line: Showing X-Y of Total + CheapRouter Pagination (Directly below search, right above models list) -->
  {@render paginationBar()}

  <!-- Models List in CheapRouter Card Format -->
  {#if loading}
    <div class="p-12 text-center text-zinc-500 font-mono text-xs">
      <RotateCw class="w-6 h-6 animate-spin mx-auto mb-2 text-purple-400" />
      Loading CheapRouter Pipe Models...
    </div>
  {:else if error}
    <div class="p-4 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-xs flex items-center gap-3">
      <AlertCircle class="w-5 h-5 shrink-0" />
      <div>{error}</div>
    </div>
  {:else if filteredModels.length === 0}
    <div class="p-12 text-center rounded-xl border border-zinc-800 bg-zinc-950/60">
      <Layers class="w-10 h-10 text-zinc-600 mx-auto mb-2 opacity-50" />
      <h3 class="text-sm font-semibold text-zinc-200">No Combos or Models Found</h3>
      <p class="text-xs text-zinc-500 mt-1">Connect providers or clear search filters to view models.</p>
    </div>
  {:else}
    <div class="space-y-3">
      {#each paginatedModels as item (item.providerId + '::' + item.originalModelId)}
        {@const key = item.providerId + '::' + item.originalModelId}
        {@const testRes = testResults[key]}
        <div
          class="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-4 transition-all duration-150 hover:border-zinc-700/80 shadow-sm {item.isActive ? '' : 'opacity-70 bg-zinc-950/40'}"
        >
          <!-- Top Row: Purple Toggle, Title, Strategy Pill, FREE badge, Save Button -->
          <div class="flex items-center justify-between gap-3">
            <div class="flex items-center gap-2.5 min-w-0 flex-wrap">
              <!-- Purple Toggle Switch -->
              <button
                type="button"
                role="switch"
                aria-checked={item.isActive}
                onclick={() => toggleActive(item)}
                class="relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none {item.isActive ? 'bg-purple-600' : 'bg-zinc-700'}"
                title={item.isActive ? 'Active — click to disable' : 'Disabled — click to enable'}
              >
                <span
                  class="pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out {item.isActive ? 'translate-x-4' : 'translate-x-0'}"
                />
              </button>

              <!-- Bold Title -->
              <span class="font-bold text-sm text-zinc-100 font-mono truncate" title={item.customName || item.originalModelId}>
                {item.customName || item.originalModelId}
              </span>

              <span class="h-3.5 w-px bg-zinc-700/80 shrink-0"></span>

              <!-- Provider Name (plain text) -->
              <span class="text-xs font-medium text-zinc-400">
                {item.providerName || item.providerId}
              </span>

              <span class="h-3.5 w-px bg-zinc-700/80 shrink-0"></span>

              <!-- Clickable FREE / PAID Toggle (plain text, no badge) -->
              <button
                type="button"
                onclick={() => toggleFreePaid(item)}
                disabled={savingKey === key}
                title={isItemFree(item) ? 'Free — click to switch to Paid' : 'Paid — click to switch to Free'}
                class="inline-flex items-center gap-1 text-[11px] font-semibold font-mono cursor-pointer transition-colors disabled:opacity-50 {isItemFree(item)
                  ? 'text-emerald-400 hover:text-emerald-300'
                  : 'text-amber-400 hover:text-amber-300'}"
              >
                {#if isItemFree(item)}
                  <Check class="w-3 h-3 text-emerald-400" />
                  <span>FREE</span>
                {:else}
                  <span>PAID</span>
                {/if}
              </button>
            </div>

            <!-- Right: Actions (Test, Save) -->
            <div class="flex items-center gap-2 shrink-0">
              <!-- Live Test Button -->
              <button
                type="button"
                onclick={() => runLiveTest(item)}
                disabled={testingKey === key}
                class="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border border-zinc-700/70 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 transition-colors cursor-pointer disabled:opacity-50"
                title="Send a 1-token live ping test"
              >
                <Play class="w-3 h-3 {testingKey === key ? 'animate-pulse text-amber-400' : 'text-emerald-400'}" />
                <span>{testingKey === key ? 'Testing...' : 'Test'}</span>
              </button>

              <!-- Save Button (Theme Purple) -->
              <button
                type="button"
                onclick={() => saveModel(item)}
                disabled={savingKey === key}
                class="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-lg border border-purple-500/40 bg-purple-600/20 hover:bg-purple-600/35 text-purple-200 transition-all cursor-pointer disabled:opacity-50"
              >
                {#if saveSuccessKey === key}
                  <Check class="w-3.5 h-3.5 text-emerald-400" />
                  <span class="text-emerald-300">Saved</span>
                {:else}
                  <Save class="w-3.5 h-3.5 text-purple-300 {savingKey === key ? 'animate-spin' : ''}" />
                  <span>{savingKey === key ? 'Saving...' : 'Save'}</span>
                {/if}
              </button>
            </div>
          </div>

          <!-- 6-Column Grid Layout (Exact CheapRouter Architecture) -->
          <div class="w-full grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 mt-3 pt-3 border-t border-zinc-800/50">
            <!-- Column 1: Model Name -->
            <div>
              <div class="flex items-center gap-1.5 text-xs font-medium text-zinc-300 mb-1.5">
                <GitFork class="w-3.5 h-3.5 text-zinc-400" />
                <span>Model Name</span>
              </div>
              <div class="space-y-1.5">
                <div>
                  <div class="flex items-center gap-1 text-[9px] font-mono font-medium text-zinc-500 tracking-wider mb-0.5">
                    <span>•</span><span>ORIGINAL</span>
                  </div>
                  <div class="text-xs font-mono text-zinc-400 truncate py-1" title={item.originalModelId}>
                    {item.originalModelId}
                  </div>
                </div>
                <div>
                  <div class="flex items-center gap-1 text-[9px] font-mono font-medium text-purple-400/80 tracking-wider mb-0.5">
                    <span>•</span><span>CUSTOM</span>
                  </div>
                  <input
                    type="text"
                    bind:value={item.customName}
                    placeholder={item.originalModelId}
                    class="w-full bg-zinc-900/90 border border-zinc-800 focus:outline-none focus:ring-0 focus:border-zinc-500 rounded px-2.5 py-1 text-xs font-mono text-zinc-200 placeholder:text-zinc-600"
                  />
                </div>
              </div>
            </div>

            <!-- Column 2: Model ID -->
            <div>
              <div class="flex items-center gap-1.5 text-xs font-medium text-zinc-300 mb-1.5">
                <Layers class="w-3.5 h-3.5 text-zinc-400" />
                <span>Model ID</span>
              </div>
              <div class="space-y-1.5">
                <div>
                  <div class="flex items-center gap-1 text-[9px] font-mono font-medium text-zinc-500 tracking-wider mb-0.5">
                    <span>•</span><span>ORIGINAL</span>
                  </div>
                  <div class="text-xs font-mono text-zinc-400 truncate py-1" title={item.providerId + '/' + item.originalModelId}>
                    {item.providerId}/{item.originalModelId}
                  </div>
                </div>
                <div>
                  <div class="flex items-center gap-1 text-[9px] font-mono font-medium text-purple-400/80 tracking-wider mb-0.5">
                    <span>•</span><span>CUSTOM</span>
                  </div>
                  <input
                    type="text"
                    bind:value={item.customAlias}
                    placeholder={item.originalModelId}
                    class="w-full bg-zinc-900/90 border border-zinc-800 focus:outline-none focus:ring-0 focus:border-zinc-500 rounded px-2.5 py-1 text-xs font-mono text-zinc-200 placeholder:text-zinc-600"
                  />
                </div>
              </div>
            </div>

            <!-- Column 3: Context Window -->
            <div>
              <div class="flex items-center gap-1.5 text-xs font-medium text-zinc-300 mb-1.5">
                <Cpu class="w-3.5 h-3.5 text-zinc-400" />
                <span>Context Window</span>
              </div>
              <div class="space-y-1.5">
                <div>
                  <div class="flex items-center gap-1 text-[9px] font-mono font-medium text-zinc-500 tracking-wider mb-0.5">
                    <span>•</span><span>ORIGINAL</span>
                  </div>
                  <div class="text-xs font-mono text-zinc-400 truncate py-1" title={`Inherited / ${(origContextWindows[key] || item.contextWindow || 128000).toLocaleString()}`}>
                    Inherited / {(origContextWindows[key] || item.contextWindow || 128000).toLocaleString()}
                  </div>
                </div>
                <div>
                  <div class="flex items-center gap-1 text-[9px] font-mono font-medium text-purple-400/80 tracking-wider mb-0.5">
                    <span>•</span><span>CUSTOM</span>
                  </div>
                  <input
                    type="number"
                    min="0"
                    bind:value={customContextInputs[key]}
                    placeholder="Inherit (empty)"
                    class="w-full bg-zinc-900/90 border border-zinc-800 focus:outline-none focus:ring-0 focus:border-zinc-500 rounded px-2.5 py-1 text-xs font-mono text-zinc-200 placeholder:text-zinc-600"
                  />
                </div>
              </div>
            </div>

            <!-- Column 4: Input ($/1M) -->
            <div>
              <div class="flex items-center gap-1.5 text-xs font-medium text-zinc-300 mb-1.5">
                <ArrowDown class="w-3.5 h-3.5 text-zinc-400" />
                <span>Input ($/1M)</span>
              </div>
              <div class="space-y-1.5">
                <div>
                  <div class="flex items-center gap-1 text-[9px] font-mono font-medium text-zinc-500 tracking-wider mb-0.5">
                    <span>•</span><span>ORIGINAL</span>
                  </div>
                  <div class="text-xs font-mono text-zinc-400 truncate py-1">
                    ${(Number(item.origInputPrice) || 0).toFixed(2)}
                  </div>
                </div>
                <div>
                  <div class="flex items-center justify-between text-[9px] font-mono font-medium mb-0.5">
                    <div class="flex items-center gap-1 text-purple-400/80 tracking-wider">
                      <span>•</span><span>CUSTOM</span>
                    </div>
                    <span class="text-emerald-400/80 font-semibold">$0 FREE</span>
                  </div>
                  <input
                    type="number"
                    step="0.01"
                    bind:value={item.inputPrice}
                    placeholder="0"
                    class="w-full bg-zinc-900/90 border border-zinc-800 focus:outline-none focus:ring-0 focus:border-zinc-500 rounded px-2.5 py-1 text-xs font-mono text-zinc-200 placeholder:text-zinc-600"
                  />
                </div>
              </div>
            </div>

            <!-- Column 5: Cache ($/1M) -->
            <div>
              <div class="flex items-center gap-1.5 text-xs font-medium text-zinc-300 mb-1.5">
                <RotateCw class="w-3.5 h-3.5 text-zinc-400" />
                <span>Cache ($/1M)</span>
              </div>
              <div class="space-y-1.5">
                <div>
                  <div class="flex items-center gap-1 text-[9px] font-mono font-medium text-zinc-500 tracking-wider mb-0.5">
                    <span>•</span><span>ORIGINAL</span>
                  </div>
                  <div class="text-xs font-mono text-zinc-400 truncate py-1">
                    ${(Number(item.origCachePrice) || 0).toFixed(2)}
                  </div>
                </div>
                <div>
                  <div class="flex items-center justify-between text-[9px] font-mono font-medium mb-0.5">
                    <div class="flex items-center gap-1 text-purple-400/80 tracking-wider">
                      <span>•</span><span>CUSTOM</span>
                    </div>
                    <span class="text-emerald-400/80 font-semibold">$0 FREE</span>
                  </div>
                  <input
                    type="number"
                    step="0.01"
                    bind:value={item.cachePrice}
                    placeholder="0"
                    class="w-full bg-zinc-900/90 border border-zinc-800 focus:outline-none focus:ring-0 focus:border-zinc-500 rounded px-2.5 py-1 text-xs font-mono text-zinc-200 placeholder:text-zinc-600"
                  />
                </div>
              </div>
            </div>

            <!-- Column 6: Output ($/1M) -->
            <div>
              <div class="flex items-center gap-1.5 text-xs font-medium text-zinc-300 mb-1.5">
                <ArrowUp class="w-3.5 h-3.5 text-zinc-400" />
                <span>Output ($/1M)</span>
              </div>
              <div class="space-y-1.5">
                <div>
                  <div class="flex items-center gap-1 text-[9px] font-mono font-medium text-zinc-500 tracking-wider mb-0.5">
                    <span>•</span><span>ORIGINAL</span>
                  </div>
                  <div class="text-xs font-mono text-zinc-400 truncate py-1">
                    ${(Number(item.origOutputPrice) || 0).toFixed(2)}
                  </div>
                </div>
                <div>
                  <div class="flex items-center justify-between text-[9px] font-mono font-medium mb-0.5">
                    <div class="flex items-center gap-1 text-purple-400/80 tracking-wider">
                      <span>•</span><span>CUSTOM</span>
                    </div>
                    <span class="text-emerald-400/80 font-semibold">$0 FREE</span>
                  </div>
                  <input
                    type="number"
                    step="0.01"
                    bind:value={item.outputPrice}
                    placeholder="0"
                    class="w-full bg-zinc-900/90 border border-zinc-800 focus:outline-none focus:ring-0 focus:border-zinc-500 rounded px-2.5 py-1 text-xs font-mono text-zinc-200 placeholder:text-zinc-600"
                  />
                </div>
              </div>
            </div>
          </div>

          <!-- Live Test Result Banner -->
          {#if testRes}
            <div
              class="mt-3 pt-2.5 border-t border-zinc-800/50 flex items-center justify-between text-xs font-mono {testRes.ok
                ? 'text-emerald-400'
                : 'text-red-400'}"
            >
              <div class="flex items-center gap-2 truncate">
                <span class="material-symbols-outlined text-sm">{testRes.ok ? 'check_circle' : 'error'}</span>
                <span class="truncate">{testRes.ok ? testRes.response : testRes.error}</span>
              </div>
              {#if testRes.latencyMs}
                <span class="text-zinc-500 shrink-0 ml-2">{testRes.latencyMs}ms</span>
              {/if}
            </div>
          {/if}
        </div>
      {/each}
    </div>
    {@render paginationBar()}
  {/if}
</div>
