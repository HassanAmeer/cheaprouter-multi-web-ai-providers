<script lang="ts">
  import {
    Wallet,
    Search,
    Plus,
    RotateCw,
    AlertCircle,
    Check,
    Coins,
    Trash2,
    X,
    Clock,
    ShieldAlert,
    TrendingUp,
    Zap,
    Save,
  } from 'lucide-svelte'
  import {
    api,
    type ModelLimitPolicy,
    type LimitsTargetOption,
  } from '../api/client'
  import Modal from '../lib/ui/Modal.svelte'
  import { getWebsiteScope } from '../lib/websiteScope.svelte'
  import { getModelsByProviderId } from '../lib/models'
  import { PROVIDER_CATALOG } from '../lib/providers'

  const scope = getWebsiteScope()
  let limits = $state<ModelLimitPolicy[]>([])
  let targets = $state<LimitsTargetOption[]>([])
  let loading = $state(true)
  let error = $state('')

  // Search (150ms debounced) & filters
  let searchInput = $state('')
  let searchQuery = $state('')
  let targetTypeFilter = $state<'all' | 'model' | 'combo'>('all')
  let statusFilter = $state<'all' | 'active' | 'paused' | 'exhausted'>('all')

  $effect(() => {
    const val = searchInput
    const timer = setTimeout(() => {
      searchQuery = val
      currentPage = 1
    }, 150)
    return () => clearTimeout(timer)
  })

  // Pagination
  let currentPage = $state(1)
  const pageSize = 50

  // Per-item inline edit state
  interface DraftPolicy {
    totalTokenPoolM: number
    rpmLimit: number
    tpmLimit: number
    resetWindow: 'lifetime' | 'monthly' | 'weekly' | 'daily'
    onExhaustion: 'error' | 'fallback'
    fallbackTarget: string
    customErrorMessage: string
  }

  let edits = $state<Record<string, DraftPolicy>>({})
  let savingId = $state<string | null>(null)
  let openCardDropdown = $state<string | null>(null) // `${id}:reset` | `${id}:exhaustion` | `${id}:menu`

  // Bottom-right toasts (2.5s auto-dismiss)
  let toasts = $state<Array<{ id: number; text: string; kind: 'ok' | 'err' }>>([])
  let toastSeq = 0
  function pushToast(text: string, kind: 'ok' | 'err' = 'ok') {
    const id = ++toastSeq
    toasts = [...toasts, { id, text, kind }]
    setTimeout(() => {
      toasts = toasts.filter((t) => t.id !== id)
    }, 2500)
  }

  // Filter dropdowns & Global On Exhaustion bar
  type ErrorStatusCode = '429' | '402' | '403' | '503'
  const ERROR_STATUS_DEFAULTS: Record<ErrorStatusCode, { label: string; message: string }> = {
    '429': {
      label: '429 Too Many Requests',
      message: '429 Too Many Requests: Model token pool exhausted. Please try again later or refill your quota.',
    },
    '402': {
      label: '402 Payment Required',
      message: '402 Payment Required: Insufficient token balance. Please refill your token pool to continue.',
    },
    '403': {
      label: '403 Forbidden',
      message: '403 Forbidden: Access denied. Token quota limit has been reached for this model.',
    },
    '503': {
      label: '503 Service Unavailable',
      message: '503 Service Unavailable: Model capacity temporarily exhausted. Please retry after quota reset.',
    },
  }

  let openFilterDropdown = $state<'category' | 'status' | 'exhaustion' | 'errorStatus' | null>(null)
  let categoryDropdownEl: HTMLDivElement | undefined = $state()
  let statusDropdownEl: HTMLDivElement | undefined = $state()
  let globalExhaustionDropdownEl: HTMLDivElement | undefined = $state()
  let globalErrorStatusDropdownEl: HTMLDivElement | undefined = $state()
  let globalOnExhaustion = $state<'error' | 'fallback'>('error')
  let globalErrorStatus = $state<ErrorStatusCode>('429')
  let globalCustomError = $state(ERROR_STATUS_DEFAULTS['429'].message)
  let globalFallbackTarget = $state('')
  let applyingGlobalExhaustion = $state(false)

  // Create Policy Modal (480px)
  let isModalOpen = $state(false)
  let modalTarget = $state('')
  let modalTokenPoolM = $state(10)
  let modalRPMLimit = $state(0)
  let modalTPMLimit = $state(0)
  let modalResetWindow = $state<'lifetime' | 'monthly' | 'weekly' | 'daily'>('lifetime')
  let modalOnExhaustion = $state<'error' | 'fallback'>('error')
  let modalFallbackTarget = $state('')
  let modalCustomError = $state('Model token pool exhausted.')
  let isSaving = $state(false)
  let openModalDropdown = $state<'target' | 'reset' | 'exhaustion' | null>(null)
  let activeTarget = $derived(targets.find((t) => `${t.type}::${t.id}` === modalTarget))
  let targetDropdownEl: HTMLDivElement | undefined = $state()
  let resetDropdownEl: HTMLDivElement | undefined = $state()
  let exhaustionDropdownEl: HTMLDivElement | undefined = $state()

  // Refill Modal (380px)
  let isRefillOpen = $state(false)
  let refillTargetLimit = $state<ModelLimitPolicy | null>(null)
  let refillAmountM = $state(10)
  let isRefilling = $state(false)

  const CATEGORY_LABELS: Record<'all' | 'model' | 'combo', string> = {
    all: 'All Targets',
    model: 'Models Only',
    combo: 'Combos Only',
  }

  const STATUS_LABELS: Record<'all' | 'active' | 'paused' | 'exhausted', string> = {
    all: 'All Status',
    active: 'Active & Healthy',
    paused: 'Paused',
    exhausted: 'Exhausted',
  }

  const RESET_LABELS: Record<'lifetime' | 'monthly' | 'weekly' | 'daily', string> = {
    lifetime: 'Lifetime',
    monthly: 'Monthly',
    weekly: 'Weekly',
    daily: 'Daily',
  }

  const EXHAUSTION_LABELS: Record<'error' | 'fallback', string> = {
    error: 'Return Error',
    fallback: 'Silent Fallback',
  }

  const MODAL_EXHAUSTION_LABELS: Record<'error' | 'fallback', string> = {
    error: 'Return Custom 429 Error Message',
    fallback: 'Silent Fallback to Another Model/Combo',
  }

  $effect(() => {
    if (!openModalDropdown && !openFilterDropdown && !openCardDropdown) return
    function handleOutside(e: MouseEvent) {
      const target = e.target as HTMLElement
      if (openFilterDropdown) {
        if (
          (openFilterDropdown === 'category' && categoryDropdownEl && !categoryDropdownEl.contains(target)) ||
          (openFilterDropdown === 'status' && statusDropdownEl && !statusDropdownEl.contains(target)) ||
          (openFilterDropdown === 'exhaustion' && globalExhaustionDropdownEl && !globalExhaustionDropdownEl.contains(target)) ||
          (openFilterDropdown === 'errorStatus' && globalErrorStatusDropdownEl && !globalErrorStatusDropdownEl.contains(target))
        ) {
          openFilterDropdown = null
        }
      }
      if (openModalDropdown) {
        if (
          (openModalDropdown === 'target' && targetDropdownEl && !targetDropdownEl.contains(target)) ||
          (openModalDropdown === 'reset' && resetDropdownEl && !resetDropdownEl.contains(target)) ||
          (openModalDropdown === 'exhaustion' && exhaustionDropdownEl && !exhaustionDropdownEl.contains(target))
        ) {
          openModalDropdown = null
        }
      }
      if (openCardDropdown && !target.closest('[data-card-dropdown]')) {
        openCardDropdown = null
      }
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        openModalDropdown = null
        openFilterDropdown = null
        openCardDropdown = null
      }
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleEsc)
    }
  })

  function handleGlobalKeydown(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      const dirty = paginatedLimits.find((l) => isDirty(l))
      if (dirty) {
        e.preventDefault()
        void saveSingleItem(dirty)
      }
    }
  }

  function formatTokens(n: number): string {
    if (!n || n <= 0) return '0M'
    const m = n / 1_000_000
    if (m >= 1000) {
      const b = n / 1_000_000_000
      return `${m.toLocaleString(undefined, { maximumFractionDigits: 1 })}M (${b.toFixed(2)}B)`
    }
    if (m >= 1) return `${m.toFixed(m % 1 === 0 ? 0 : 1)}M`
    if (n >= 1000) return `${(n / 1000).toFixed(1)}K`
    return `${n}`
  }

  function formatMillions(n: number): string {
    const m = (n || 0) / 1_000_000
    return `${m.toFixed(m % 1 === 0 ? 1 : 1)}M`
  }

  function formatResetDate(lim: ModelLimitPolicy): string {
    const raw = lim.updatedAt || lim.createdAt
    if (!raw) return 'Never'
    const d = new Date(raw)
    if (Number.isNaN(d.getTime())) return raw.slice(0, 10)
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
  }

  function syncEdits(items: ModelLimitPolicy[]) {
    for (const lim of items) {
      edits[lim.id] = {
        totalTokenPoolM: Number(((lim.totalTokenPool || 0) / 1_000_000).toFixed(2)),
        rpmLimit: lim.rpmLimit || 0,
        tpmLimit: lim.tpmLimit || 0,
        resetWindow: lim.resetWindow || 'lifetime',
        onExhaustion: lim.onExhaustion || 'error',
        fallbackTarget: lim.fallbackTarget || '',
        customErrorMessage: lim.customErrorMessage || 'Model token pool exhausted.',
      }
    }
  }

  function isDirty(lim: ModelLimitPolicy): boolean {
    const draft = edits[lim.id]
    if (!draft) return false
    const origPoolM = Number(((lim.totalTokenPool || 0) / 1_000_000).toFixed(2))
    return (
      Number(draft.totalTokenPoolM) !== origPoolM ||
      (Number(draft.rpmLimit) || 0) !== (lim.rpmLimit || 0) ||
      draft.resetWindow !== (lim.resetWindow || 'lifetime') ||
      draft.onExhaustion !== (lim.onExhaustion || 'error') ||
      (draft.fallbackTarget || '') !== (lim.fallbackTarget || '')
    )
  }

  let loadSeq = 0
  let selectedProvider = $state<string>('all')
  let providerTabs = $state<string[]>([])
  let providerLabels = $state<Record<string, string>>({})
  async function loadData() {
    const websiteId = scope.selectedWebsiteId
    const seq = ++loadSeq
    loading = true
    error = ''
    try {
      const [res, nodesRes, curationRes, combosRes] = await Promise.all([
        api.getLimits(websiteId),
        websiteId && websiteId !== 'all' ? api.getProviderNodes().catch(() => []) : Promise.resolve([]),
        api.getModelCuration().catch(() => ({ models: [], providers: [] })),
        api.getCombos(websiteId).catch(() => []),
      ])
      if (seq !== loadSeq) return
      const customNodes = (
        Array.isArray(nodesRes) ? nodesRes : (nodesRes as { nodes?: unknown[] })?.nodes || []
      ) as Array<{ id?: string; prefix?: string; name?: string; modelIds?: unknown[] }>

      const nodeToAlias = new Map<string, string>()
      if (websiteId && websiteId !== 'all') {
        for (const n of customNodes) {
          const nid = n.id?.toLowerCase()
          const target = (n.prefix || n.name || '').toLowerCase()
          if (nid && target) nodeToAlias.set(nid, target)
        }
      }

      let allowedProviders: Set<string> | null = null
      let allowedCombos: Set<string> | null = null
      let projectModelsMap: Map<string, Set<string>> | null = null

      if (websiteId && websiteId !== 'all' && typeof localStorage !== 'undefined') {
        try {
          const rawProv = localStorage.getItem(`cheaprouter_project_providers_${websiteId}`)
          if (rawProv !== null) {
            const provList: string[] = JSON.parse(rawProv)
            if (Array.isArray(provList)) {
              allowedProviders = new Set(provList.map((s) => String(s).toLowerCase()))
              for (const n of customNodes) {
                const nid = n.id?.toLowerCase()
                const nprefix = n.prefix?.toLowerCase()
                const nname = n.name?.toLowerCase()
                if (
                  (nid && allowedProviders.has(nid)) ||
                  (nprefix && allowedProviders.has(nprefix)) ||
                  (nname && allowedProviders.has(nname))
                ) {
                  if (nid) allowedProviders.add(nid)
                  if (nprefix) allowedProviders.add(nprefix)
                  if (nname) allowedProviders.add(nname)
                }
              }
            }
          }
        } catch {
          allowedProviders = null
        }
        try {
          const rawCombos = localStorage.getItem(`cheaprouter_project_combos_${websiteId}`)
          const comboList: string[] = rawCombos ? JSON.parse(rawCombos) : []
          if (Array.isArray(comboList) && comboList.length > 0) {
            allowedCombos = new Set(comboList.map((s) => String(s).toLowerCase()))
          }
        } catch {
          allowedCombos = null
        }
        try {
          const rawModels = localStorage.getItem(`cheaprouter_project_models_${websiteId}`)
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

      // Normalize providerId via nodeToAlias BEFORE building activePipeModelSet, scopedActivePipeModels, and existingLimitKeys
      const rawCurationList = Array.isArray(curationRes?.models) ? curationRes.models : []
      const curationList = rawCurationList.map((m) => {
        const rawP = (m.providerId || '').toLowerCase()
        const mapped = nodeToAlias.get(rawP)
        return mapped ? { ...m, providerId: mapped } : m
      })

      if (allowedProviders) {
        const presentProviders = new Set(
          curationList.map((m) => (m.providerId || '').toLowerCase()).filter(Boolean)
        )
        for (const p of allowedProviders) {
          const canonicalP = nodeToAlias.get(p) || p
          if (!presentProviders.has(canonicalP)) {
            presentProviders.add(canonicalP)
            const catModels = getModelsByProviderId(canonicalP) || getModelsByProviderId(p) || []
            for (const cm of catModels) {
              curationList.push({
                providerId: canonicalP,
                providerName: canonicalP,
                originalModelId: cm.id,
                displayName: cm.name || cm.id,
                customName: cm.name || cm.id,
                customAlias: '',
                contextWindow: 128000,
                inputPrice: 0,
                cachePrice: 0,
                outputPrice: 0,
                isActive: true,
                isFree: true,
              })
            }
            const matchedNode = customNodes.find(
              (n) =>
                n.id?.toLowerCase() === p ||
                (n.prefix && n.prefix.toLowerCase() === p) ||
                (n.name && n.name.toLowerCase() === p)
            )
            if (matchedNode && Array.isArray(matchedNode.modelIds)) {
              for (const mid of matchedNode.modelIds) {
                const mIdStr = typeof mid === 'string' ? mid.trim() : ''
                if (!mIdStr) continue
                curationList.push({
                  providerId: canonicalP,
                  providerName: matchedNode.name || canonicalP,
                  originalModelId: mIdStr,
                  displayName: mIdStr,
                  customName: mIdStr,
                  customAlias: '',
                  contextWindow: 128000,
                  inputPrice: 0,
                  cachePrice: 0,
                  outputPrice: 0,
                  isActive: true,
                  isFree: true,
                })
              }
            }
          }
        }
      }

      let nextLimits = (res.limits || []).map((l) => {
        const rawP = ((l as { providerId?: string }).providerId || l.targetId.split(/[/:]/)[0] || '').toLowerCase()
        const mapped = nodeToAlias.get(rawP)
        return mapped ? { ...l, providerId: mapped } : l
      })
      let nextTargets = res.targets || []

      // Pipe Models gate: only AI models whose switch is ON (isActive === true) pass through
      const hasCurationData = curationList.length > 0
      const activePipeModels = curationList.filter((m) => m.isActive)
      const activePipeModelSet = new Set<string>()
      for (const m of activePipeModels) {
        if (m.providerId && m.originalModelId) {
          activePipeModelSet.add(`${m.providerId}/${m.originalModelId}`.toLowerCase())
        }
        if (m.originalModelId) {
          activePipeModelSet.add(m.originalModelId.toLowerCase())
        }
        if (m.customAlias) {
          activePipeModelSet.add(m.customAlias.toLowerCase())
        }
      }

      if (hasCurationData) {
        nextTargets = nextTargets.filter(
          (t) => t.type !== 'model' || activePipeModelSet.has(t.id.toLowerCase())
        )
        nextLimits = nextLimits.filter((l) => {
          if (l.targetType !== 'model') return true
          const lid = l.targetId.toLowerCase()
          if (activePipeModelSet.has(lid)) return true
          const prov = ((l as { providerId?: string }).providerId || '').toLowerCase()
          const modelPart = lid.includes('/') ? lid.split('/').slice(1).join('/') : lid
          return Boolean(prov && activePipeModelSet.has(`${prov}/${modelPart}`))
        })
      }

      if (websiteId && websiteId !== 'all') {
        const isTargetAllowed = (tType: string, tId: string, provId?: string) => {
          const lowerId = (tId || '').toLowerCase()
          const lowerProv = (provId || '').toLowerCase()
          if (tType === 'provider') return !allowedProviders || allowedProviders.has(lowerId) || (lowerProv && allowedProviders.has(lowerProv))
          if (tType === 'model') {
            const prov = lowerProv || lowerId.split(/[/:]/)[0] || ''
            if (allowedProviders && !allowedProviders.has(prov)) return false
            const modelPart = lowerId.includes('/') ? lowerId.split('/').slice(1).join('/') : lowerId
            if (projectModelsMap) {
              const allowedModelSet = projectModelsMap.get(prov)
              if (allowedModelSet && !allowedModelSet.has(modelPart) && !allowedModelSet.has(lowerId)) {
                return false
              }
            }
            if (!scope.isModelAllowed(tId) && !scope.isModelAllowed(modelPart) && !(prov && scope.isModelAllowed(`${prov}/${modelPart}`))) {
              return false
            }
            return true
          }
          if (tType === 'combo') return !allowedCombos || allowedCombos.has(lowerId)
          return true
        }

        nextLimits = nextLimits.filter((l) => isTargetAllowed(l.targetType, l.targetId, (l as { providerId?: string }).providerId))
        nextTargets = nextTargets.filter((t) => isTargetAllowed(t.type, t.id))

        if (allowedProviders) {
          const existingIds = new Set(nextTargets.map((t) => `${t.type}:${t.id.toLowerCase()}`))
          for (const p of allowedProviders) {
            if (!existingIds.has(`provider:${p}`)) {
              nextTargets.push({ type: 'provider', id: p, label: p })
              existingIds.add(`provider:${p}`)
            }
          }
        }
      }

      // Strictly filter active Pipe Models & Combos by the project's selected providers, models, and website scope
      const scopedActivePipeModels = activePipeModels.filter((m) => {
        const prov = (m.providerId || '').toLowerCase()
        if (allowedProviders && (!prov || !allowedProviders.has(prov))) {
          return false
        }
        if (websiteId && websiteId !== 'all') {
          if (projectModelsMap) {
            const allowedModelSet = projectModelsMap.get(prov)
            if (allowedModelSet && !allowedModelSet.has(m.originalModelId.toLowerCase())) {
              return false
            }
          }
          if (
            !scope.isModelAllowed(`${m.providerId}/${m.originalModelId}`) &&
            !scope.isModelAllowed(m.originalModelId)
          ) {
            return false
          }
        }
        return true
      })
      const scopedCombos = allowedCombos
        ? (Array.isArray(combosRes) ? combosRes : []).filter((c) => {
            const cid = (c.name || c.id || '').toLowerCase()
            return cid && allowedCombos!.has(cid)
          })
        : Array.isArray(combosRes)
          ? combosRes
          : []

      // Synthesize rows for Combos + active Pipe Models so they appear directly in Limits Bank
      {
        const existingLimitKeys = new Set<string>()
        for (const l of nextLimits) {
          existingLimitKeys.add(`${l.targetType}:${l.targetId.toLowerCase()}`)
          if (l.targetType === 'model') {
            const prov = ((l as { providerId?: string }).providerId || '').toLowerCase()
            if (prov && !l.targetId.includes('/')) {
              existingLimitKeys.add(`model:${prov}/${l.targetId.toLowerCase()}`)
            }
          }
        }
        const nowIso = new Date().toISOString()
        for (const c of scopedCombos) {
          const cid = (c.name || c.id || '').trim()
          if (!cid) continue
          if (!existingLimitKeys.has(`combo:${cid.toLowerCase()}`)) {
            nextLimits.push({
              id: `combo-${cid}`,
              targetType: 'combo',
              targetId: cid,
              targetName: cid,
              providerId: 'combo',
              totalTokenPool: 0,
              consumedTokens: 0,
              rpmLimit: 0,
              tpmLimit: 0,
              resetWindow: 'monthly',
              onExhaustion: 'error',
              isActive: true,
              createdAt: nowIso,
              updatedAt: nowIso,
            } as ModelLimit)
            existingLimitKeys.add(`combo:${cid.toLowerCase()}`)
          }
        }
        for (const m of scopedActivePipeModels) {
          const fullId = `${m.providerId}/${m.originalModelId}`
          const alreadyExists =
            existingLimitKeys.has(`model:${fullId.toLowerCase()}`) ||
            existingLimitKeys.has(`model:${m.originalModelId.toLowerCase()}`) ||
            (m.customAlias ? existingLimitKeys.has(`model:${m.customAlias.toLowerCase()}`) : false)
          if (!alreadyExists) {
            nextLimits.push({
              id: `model-${fullId}`,
              targetType: 'model',
              targetId: fullId,
              targetName: m.displayName || m.originalModelId,
              providerId: m.providerId,
              totalTokenPool: 0,
              consumedTokens: 0,
              rpmLimit: 0,
              tpmLimit: 0,
              resetWindow: 'monthly',
              onExhaustion: 'error',
              isActive: true,
              createdAt: nowIso,
              updatedAt: nowIso,
            } as ModelLimit)
            existingLimitKeys.add(`model:${fullId.toLowerCase()}`)
            if (m.customAlias) {
              existingLimitKeys.add(`model:${m.customAlias.toLowerCase()}`)
            }
          }
        }
      }

      // Add Combos + Pipe Models (with switch ON) to available targets
      {
        const existingIds = new Set(nextTargets.map((t) => `${t.type}:${t.id.toLowerCase()}`))
        for (const c of scopedCombos) {
          const cid = (c.name || c.id || '').trim()
          if (cid && !existingIds.has(`combo:${cid.toLowerCase()}`)) {
            nextTargets.push({ type: 'combo', id: cid, label: cid })
            existingIds.add(`combo:${cid.toLowerCase()}`)
          }
        }
        for (const m of scopedActivePipeModels) {
          const fullId = `${m.providerId}/${m.originalModelId}`
          if (!existingIds.has(`model:${fullId.toLowerCase()}`)) {
            nextTargets.push({ type: 'model', id: fullId, label: m.displayName || fullId })
            existingIds.add(`model:${fullId.toLowerCase()}`)
          }
        }
      }

      nextLimits.sort(
        (a, b) =>
          ((a as { providerId?: string }).providerId || '').localeCompare(
            (b as { providerId?: string }).providerId || ''
          ) || (a.targetName || a.targetId).localeCompare(b.targetName || b.targetId)
      )
      limits = nextLimits
      targets = nextTargets
      const pSet = new Set<string>()
      if (websiteId && websiteId !== 'all' && typeof localStorage !== 'undefined') {
        try {
          const rawProv = localStorage.getItem(`cheaprouter_project_providers_${websiteId}`)
          const provList: string[] = rawProv ? JSON.parse(rawProv) : []
          if (Array.isArray(provList)) {
            for (const p of provList) {
              if (p) pSet.add(p.toLowerCase())
            }
          }
        } catch {
          // ignore
        }
      }
      for (const l of nextLimits) {
        const rawP = ((l as { providerId?: string }).providerId || l.targetId.split(/[/:]/)[0] || '').toLowerCase()
        const p = nodeToAlias.get(rawP) || rawP
        if (p) pSet.add(p)
      }
      const nextLabels: Record<string, string> = {}
      for (const c of PROVIDER_CATALOG) {
        if (c.id) nextLabels[c.id.toLowerCase()] = c.name
        if (c.alias) nextLabels[c.alias.toLowerCase()] = c.name
      }
      if (websiteId && websiteId !== 'all') {
        const customNodes = Array.isArray(nodesRes) ? nodesRes : (nodesRes as { nodes?: unknown[] })?.nodes || []
        for (const n of customNodes as Array<{ id?: string; prefix?: string; name?: string }>) {
          if (n.id && n.name) nextLabels[n.id.toLowerCase()] = n.name
          if (n.prefix && n.name) nextLabels[n.prefix.toLowerCase()] = n.name
        }
      }
      providerLabels = nextLabels
      providerTabs = Array.from(pSet)
      edits = {}
      syncEdits(limits)
      if (limits.length > 0) {
        const first = limits[0]
        globalOnExhaustion = first.onExhaustion || 'error'
        const savedMsg = first.customErrorMessage?.trim() || ''
        const matchedCode = (['429', '402', '403', '503'] as ErrorStatusCode[]).find((code) => savedMsg.startsWith(code))
        globalErrorStatus = matchedCode || '429'
        globalCustomError = savedMsg || ERROR_STATUS_DEFAULTS[globalErrorStatus].message
        globalFallbackTarget = first.fallbackTarget || ''
      }
    } catch (err) {
      if (seq !== loadSeq) return
      error = err instanceof Error ? err.message : 'Failed to load limit policies'
    } finally {
      if (seq === loadSeq) loading = false
    }
  }

  $effect(() => {
    void scope.selectedWebsiteId
    void loadData()
  })

  // Filtered limits
  let filteredLimits = $derived.by(() => {
    let list = limits
    if (selectedProvider !== 'all') {
      const sp = selectedProvider.toLowerCase()
      list = list.filter((l) => {
        const p = ((l as { providerName?: string; providerId?: string }).providerName || (l as { providerId?: string }).providerId || l.targetId.split(/[/:]/)[0] || '').toLowerCase()
        return p === sp
      })
    }
    if (targetTypeFilter !== 'all') {
      list = list.filter((l) => l.targetType === targetTypeFilter)
    }
    if (statusFilter === 'active') {
      list = list.filter((l) => l.isActive && (l.totalTokenPool === 0 || l.consumedTokens < l.totalTokenPool))
    } else if (statusFilter === 'paused') {
      list = list.filter((l) => !l.isActive)
    } else if (statusFilter === 'exhausted') {
      list = list.filter((l) => l.consumedTokens >= l.totalTokenPool && l.totalTokenPool > 0)
    }

    const q = searchQuery.trim().toLowerCase()
    if (q) {
      list = list.filter(
        (l) =>
          l.targetName.toLowerCase().includes(q) ||
          l.targetId.toLowerCase().includes(q) ||
          (l.providerId && l.providerId.toLowerCase().includes(q))
      )
    }
    return list
  })

  let totalPages = $derived(Math.max(1, Math.ceil(filteredLimits.length / pageSize)))
  let paginatedLimits = $derived.by(() => {
    const start = (currentPage - 1) * pageSize
    return filteredLimits.slice(start, start + pageSize)
  })

  function openCreateModal() {
    modalTarget = targets.length > 0 ? `${targets[0].type}::${targets[0].id}` : ''
    modalTokenPoolM = 10
    modalRPMLimit = 0
    modalTPMLimit = 0
    modalResetWindow = 'lifetime'
    modalOnExhaustion = 'error'
    modalFallbackTarget = ''
    modalCustomError = 'Model token pool exhausted.'
    openModalDropdown = null
    isModalOpen = true
  }

  async function handleSaveLimit() {
    if (!modalTarget) return
    isSaving = true
    try {
      const parts = modalTarget.split('::')
      const targetType = parts[0] as 'model' | 'combo'
      const targetId = parts[1]
      const chosen = targets.find((t) => t.type === targetType && t.id === targetId)

      await api.saveLimit({
        targetType,
        targetId,
        targetName: chosen ? chosen.name : targetId,
        providerId: chosen?.providerId || '',
        totalTokenPool: Math.floor(modalTokenPoolM * 1_000_000),
        rpmLimit: Number(modalRPMLimit) || 0,
        tpmLimit: Number(modalTPMLimit) || 0,
        resetWindow: modalResetWindow,
        onExhaustion: modalOnExhaustion,
        fallbackTarget: modalFallbackTarget,
        customErrorMessage: modalCustomError,
        isActive: true,
        ...(scope.selectedWebsiteId !== 'all' ? { userId: scope.selectedWebsiteId } : {}),
      })

      isModalOpen = false
      pushToast('Policy saved')
      await loadData()
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to save policy', 'err')
    } finally {
      isSaving = false
    }
  }

  async function saveSingleItem(lim: ModelLimitPolicy) {
    const draft = edits[lim.id]
    if (!draft) return
    savingId = lim.id
    try {
      const newPool = Math.floor(draft.totalTokenPoolM * 1_000_000)
      await api.saveLimit({
        id: lim.id.startsWith('pipe::') ? '' : lim.id,
        targetType: lim.targetType,
        targetId: lim.targetId,
        targetName: lim.targetName,
        providerId: lim.providerId,
        totalTokenPool: newPool,
        rpmLimit: Number(draft.rpmLimit) || 0,
        tpmLimit: Number(draft.tpmLimit) || 0,
        resetWindow: draft.resetWindow,
        onExhaustion: draft.onExhaustion,
        fallbackTarget: draft.fallbackTarget,
        customErrorMessage: draft.customErrorMessage,
        isActive: lim.isActive,
        ...(scope.selectedWebsiteId !== 'all' ? { userId: scope.selectedWebsiteId } : lim.userId ? { userId: lim.userId } : {}),
      })

      lim.totalTokenPool = newPool
      lim.rpmLimit = Number(draft.rpmLimit) || 0
      lim.tpmLimit = Number(draft.tpmLimit) || 0
      lim.resetWindow = draft.resetWindow
      lim.onExhaustion = draft.onExhaustion
      lim.fallbackTarget = draft.fallbackTarget
      lim.updatedAt = new Date().toISOString()

      pushToast(`Saved ${lim.targetId}`)
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Save failed', 'err')
    } finally {
      savingId = null
    }
  }

  async function applyGlobalExhaustion() {
    if (limits.length === 0) return
    if (globalOnExhaustion === 'fallback' && !globalFallbackTarget.trim()) {
      pushToast('Enter a Fallback Target model or combo ID', 'err')
      return
    }
    applyingGlobalExhaustion = true
    const customMsg = globalCustomError.trim() || ERROR_STATUS_DEFAULTS[globalErrorStatus].message
    const fallback = globalFallbackTarget.trim()
    try {
      await Promise.all(
        limits.map((lim) => {
          const draft = edits[lim.id]
          const totalPool = draft ? Math.floor(draft.totalTokenPoolM * 1_000_000) : lim.totalTokenPool || 0
          return api.saveLimit({
            id: lim.id.startsWith('pipe::') ? '' : lim.id,
            targetType: lim.targetType,
            targetId: lim.targetId,
            targetName: lim.targetName,
            providerId: lim.providerId,
            totalTokenPool: totalPool,
            rpmLimit: draft ? Number(draft.rpmLimit) || 0 : lim.rpmLimit || 0,
            tpmLimit: draft ? Number(draft.tpmLimit) || 0 : lim.tpmLimit || 0,
            resetWindow: draft ? draft.resetWindow : lim.resetWindow || 'lifetime',
            onExhaustion: globalOnExhaustion,
            fallbackTarget: fallback,
            customErrorMessage: customMsg,
            isActive: lim.isActive,
            ...(scope.selectedWebsiteId !== 'all' ? { userId: scope.selectedWebsiteId } : lim.userId ? { userId: lim.userId } : {}),
          })
        })
      )
      for (const lim of limits) {
        lim.onExhaustion = globalOnExhaustion
        lim.fallbackTarget = fallback
        lim.customErrorMessage = customMsg
        if (edits[lim.id]) {
          edits[lim.id].onExhaustion = globalOnExhaustion
          edits[lim.id].fallbackTarget = fallback
          edits[lim.id].customErrorMessage = customMsg
        }
      }
      pushToast(`Updated On Exhaustion for ${limits.length} models`)
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to update On Exhaustion', 'err')
    } finally {
      applyingGlobalExhaustion = false
    }
  }

  async function handleToggle(lim: ModelLimitPolicy) {
    const next = !lim.isActive
    lim.isActive = next
    try {
      if (lim.id.startsWith('pipe::')) {
        await api.saveLimit({
          targetType: lim.targetType,
          targetId: lim.targetId,
          targetName: lim.targetName,
          providerId: lim.providerId,
          totalTokenPool: lim.totalTokenPool || 0,
          rpmLimit: lim.rpmLimit || 0,
          tpmLimit: lim.tpmLimit || 0,
          resetWindow: lim.resetWindow || 'lifetime',
          onExhaustion: lim.onExhaustion || 'error',
          fallbackTarget: lim.fallbackTarget || '',
          customErrorMessage: lim.customErrorMessage || 'Model token pool exhausted.',
          isActive: next,
        })
      } else {
        await api.toggleLimit(lim.id, next)
      }
      pushToast(`${lim.targetId} ${next ? 'enabled' : 'paused'}`)
    } catch {
      lim.isActive = !next
      pushToast('Failed to toggle policy', 'err')
    }
  }

  async function handleEnableAll() {
    let count = 0
    for (const l of filteredLimits) {
      if (!l.isActive) {
        l.isActive = true
        count++
        if (!l.id.startsWith('pipe::')) {
          api.toggleLimit(l.id, true).catch(() => {})
        }
      }
    }
    pushToast(count > 0 ? `Enabled ${count} policies` : 'All visible policies already active')
  }

  async function handleDisableAll() {
    let count = 0
    for (const l of filteredLimits) {
      if (l.isActive) {
        l.isActive = false
        count++
        if (!l.id.startsWith('pipe::')) {
          api.toggleLimit(l.id, false).catch(() => {})
        }
      }
    }
    pushToast(count > 0 ? `Paused ${count} policies` : 'All visible policies already paused')
  }

  async function handleDelete(id: string) {
    openCardDropdown = null
    if (id.startsWith('pipe::')) {
      pushToast('Default Pipe Model row cannot be deleted; disable it in Pipe Models', 'err')
      return
    }
    if (!confirm('Are you sure you want to delete this limit policy?')) return
    try {
      await api.deleteLimit(id)
      limits = limits.filter((l) => l.id !== id)
      delete edits[id]
      pushToast('Policy deleted')
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Delete failed', 'err')
    }
  }

  function openRefill(lim: ModelLimitPolicy) {
    openCardDropdown = null
    refillTargetLimit = lim
    refillAmountM = 10
    isRefillOpen = true
  }

  async function submitRefill() {
    if (!refillTargetLimit) return
    isRefilling = true
    try {
      const addTokens = Math.floor(refillAmountM * 1_000_000)
      if (refillTargetLimit.id.startsWith('pipe::')) {
        await api.saveLimit({
          targetType: refillTargetLimit.targetType,
          targetId: refillTargetLimit.targetId,
          targetName: refillTargetLimit.targetName,
          providerId: refillTargetLimit.providerId,
          totalTokenPool: (refillTargetLimit.totalTokenPool || 0) + addTokens,
          rpmLimit: refillTargetLimit.rpmLimit || 0,
          tpmLimit: refillTargetLimit.tpmLimit || 0,
          resetWindow: refillTargetLimit.resetWindow || 'lifetime',
          onExhaustion: refillTargetLimit.onExhaustion || 'error',
          fallbackTarget: refillTargetLimit.fallbackTarget || '',
          customErrorMessage: refillTargetLimit.customErrorMessage || 'Model token pool exhausted.',
          isActive: refillTargetLimit.isActive,
        })
      } else {
        await api.refillLimit({
          id: refillTargetLimit.id,
          tokensToAdd: addTokens,
        })
      }
      refillTargetLimit.totalTokenPool += addTokens
      if (edits[refillTargetLimit.id]) {
        edits[refillTargetLimit.id].totalTokenPoolM = Number((refillTargetLimit.totalTokenPool / 1_000_000).toFixed(2))
      }
      isRefillOpen = false
      pushToast(`Refilled +${refillAmountM}M tokens`)
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Refill failed', 'err')
    } finally {
      isRefilling = false
    }
  }
</script>

<svelte:window onkeydown={handleGlobalKeydown} />

<div class="w-full space-y-4 tabular-nums">
  <!-- Global On Exhaustion Bar (applies to all models) -->
  <div class="flex flex-col md:flex-row items-stretch md:items-center gap-2.5 rounded-xl border border-zinc-800/80 bg-zinc-950/80 p-3">
    <div class="flex items-center gap-2 shrink-0 text-xs font-semibold text-zinc-200">
      <ShieldAlert class="w-4 h-4 text-red-400 shrink-0" />
      <span>On Exhaustion</span>
    </div>

    <div bind:this={globalExhaustionDropdownEl} class="relative shrink-0">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={openFilterDropdown === 'exhaustion'}
        onclick={() => (openFilterDropdown = openFilterDropdown === 'exhaustion' ? null : 'exhaustion')}
        class="h-9 w-full md:w-44 inline-flex items-center justify-between gap-2 rounded-lg border {openFilterDropdown === 'exhaustion' ? 'border-purple-500 bg-zinc-800/80' : 'border-zinc-800/80 bg-zinc-900/90 hover:bg-zinc-900'} px-3 text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
      >
        <span class="truncate">{EXHAUSTION_LABELS[globalOnExhaustion]}</span>
        <span
          class="material-symbols-outlined text-zinc-400 transition-transform duration-150 {openFilterDropdown === 'exhaustion' ? 'rotate-180' : ''}"
          style="font-size: 15px; line-height: 1;"
        >expand_more</span>
      </button>
      {#if openFilterDropdown === 'exhaustion'}
        <div
          role="listbox"
          class="absolute left-0 top-full z-[90] mt-1.5 min-w-[200px] rounded-xl border border-zinc-800/80 bg-zinc-950/95 backdrop-blur-xl p-1 shadow-2xl"
        >
          {#each Object.entries(EXHAUSTION_LABELS) as [val, label] (val)}
            {@const active = globalOnExhaustion === val}
            <button
              type="button"
              role="option"
              aria-selected={active}
              onclick={() => {
                globalOnExhaustion = val as 'error' | 'fallback'
                openFilterDropdown = null
              }}
              class="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer {active ? 'bg-purple-500/15 text-purple-300 font-semibold' : 'text-zinc-200 hover:bg-zinc-800'}"
            >
              <span>{label}</span>
              {#if active}
                <Check class="w-3.5 h-3.5 text-purple-400" />
              {/if}
            </button>
          {/each}
        </div>
      {/if}
    </div>

    {#if globalOnExhaustion === 'error'}
      <div bind:this={globalErrorStatusDropdownEl} class="relative shrink-0">
        <button
          type="button"
          aria-haspopup="listbox"
          aria-expanded={openFilterDropdown === 'errorStatus'}
          onclick={() => (openFilterDropdown = openFilterDropdown === 'errorStatus' ? null : 'errorStatus')}
          class="h-9 w-full md:w-52 inline-flex items-center justify-between gap-2 rounded-lg border {openFilterDropdown === 'errorStatus' ? 'border-purple-500 bg-zinc-800/80' : 'border-zinc-800/80 bg-zinc-900/90 hover:bg-zinc-900'} px-3 text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
        >
          <span class="truncate">{ERROR_STATUS_DEFAULTS[globalErrorStatus].label}</span>
          <span
            class="material-symbols-outlined text-zinc-400 transition-transform duration-150 {openFilterDropdown === 'errorStatus' ? 'rotate-180' : ''}"
            style="font-size: 15px; line-height: 1;"
          >expand_more</span>
        </button>
        {#if openFilterDropdown === 'errorStatus'}
          <div
            role="listbox"
            class="absolute left-0 top-full z-[90] mt-1.5 min-w-[230px] rounded-xl border border-zinc-800/80 bg-zinc-950/95 backdrop-blur-xl p-1 shadow-2xl"
          >
            {#each Object.entries(ERROR_STATUS_DEFAULTS) as [code, cfg] (code)}
              {@const active = globalErrorStatus === code}
              <button
                type="button"
                role="option"
                aria-selected={active}
                onclick={() => {
                  const nextCode = code as ErrorStatusCode
                  globalErrorStatus = nextCode
                  globalCustomError = ERROR_STATUS_DEFAULTS[nextCode].message
                  openFilterDropdown = null
                }}
                class="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer {active ? 'bg-purple-500/15 text-purple-300 font-semibold' : 'text-zinc-200 hover:bg-zinc-800'}"
              >
                <span>{cfg.label}</span>
                {#if active}
                  <Check class="w-3.5 h-3.5 text-purple-400" />
                {/if}
              </button>
            {/each}
          </div>
        {/if}
      </div>

      <input
        type="text"
        bind:value={globalCustomError}
        placeholder="Custom error / limit message..."
        class="h-9 flex-1 min-w-0 rounded-lg border border-zinc-800/80 bg-zinc-900/90 px-3 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-purple-500 transition-colors"
      />
    {:else}
      <input
        type="text"
        bind:value={globalFallbackTarget}
        placeholder="Silent fallback target (e.g. gpt-4o-mini or combo ID)"
        class="h-9 flex-1 min-w-0 rounded-lg border border-zinc-800/80 bg-zinc-900/90 px-3 text-xs font-mono text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-purple-500 transition-colors"
      />
    {/if}

    <button
      type="button"
      onclick={applyGlobalExhaustion}
      disabled={applyingGlobalExhaustion || limits.length === 0}
      class="h-9 px-3.5 rounded-lg text-xs font-semibold bg-purple-600 text-white hover:bg-purple-500 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0 inline-flex items-center justify-center gap-1.5"
    >
      <Save class="w-3.5 h-3.5" />
      <span>{applyingGlobalExhaustion ? 'Updating...' : 'Apply to All'}</span>
    </button>
  </div>

  <!-- Divider -->
  <div class="border-t border-zinc-800/80"></div>

  <!-- Top Header + Header Controls (without card) -->
  <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
    <div class="min-w-0">
      <h1 class="text-lg font-bold tracking-tight text-zinc-100">Limit Bank</h1>
      <p class="text-xs text-zinc-400">Manage token pools, RPM speed limits, reset schedules, and exhaustion fallbacks</p>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onclick={loadData}
        disabled={loading}
        class="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-medium border border-zinc-800/80 bg-zinc-900/90 text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
      >
        <RotateCw class="w-3.5 h-3.5 {loading ? 'animate-spin' : ''}" />
        <span>Refresh</span>
      </button>

      <!-- First / Prev / Next / Last Pagination -->
      <div class="inline-flex items-center gap-1 ml-0 sm:ml-1 pl-0 sm:pl-2 sm:border-l border-zinc-800/80 text-xs">
        <button
          type="button"
          disabled={currentPage <= 1}
          onclick={() => (currentPage = 1)}
          class="h-8 px-2 rounded-lg border border-zinc-800/80 bg-zinc-900/90 text-zinc-300 hover:bg-zinc-800 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          title="First page"
        >First</button>
        <button
          type="button"
          disabled={currentPage <= 1}
          onclick={() => (currentPage = Math.max(1, currentPage - 1))}
          class="h-8 px-2 rounded-lg border border-zinc-800/80 bg-zinc-900/90 text-zinc-300 hover:bg-zinc-800 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          title="Previous page"
        >Prev</button>
        <span class="h-8 px-2.5 inline-flex items-center rounded-lg border border-purple-500/40 bg-purple-500/10 text-purple-300 font-semibold">
          {currentPage}/{totalPages}
        </span>
        <button
          type="button"
          disabled={currentPage >= totalPages}
          onclick={() => (currentPage = Math.min(totalPages, currentPage + 1))}
          class="h-8 px-2 rounded-lg border border-zinc-800/80 bg-zinc-900/90 text-zinc-300 hover:bg-zinc-800 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          title="Next page"
        >Next</button>
        <button
          type="button"
          disabled={currentPage >= totalPages}
          onclick={() => (currentPage = totalPages)}
          class="h-8 px-2 rounded-lg border border-zinc-800/80 bg-zinc-900/90 text-zinc-300 hover:bg-zinc-800 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          title="Last page"
        >Last</button>
      </div>
    </div>
  </div>

  {#if providerTabs.length > 0}
    <div class="flex items-center gap-2 overflow-x-auto pb-1">
      <button
        type="button"
        onclick={() => { selectedProvider = 'all'; currentPage = 1 }}
        class="px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer {selectedProvider === 'all'
          ? 'bg-purple-600 text-white'
          : 'bg-zinc-900/90 text-zinc-400 border border-zinc-800/80 hover:text-zinc-200'}"
      >
        All Providers ({limits.length})
      </button>
      {#each providerTabs as prov}
        {@const count = limits.filter((l) => ((l as { providerName?: string; providerId?: string }).providerName || (l as { providerId?: string }).providerId || l.targetId.split(/[/:]/)[0] || '').toLowerCase() === prov.toLowerCase()).length}
        <button
          type="button"
          onclick={() => { selectedProvider = prov; currentPage = 1 }}
          class="px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer {selectedProvider === prov
            ? 'bg-purple-600 text-white'
            : 'bg-zinc-900/90 text-zinc-400 border border-zinc-800/80 hover:text-zinc-200'}"
        >
          {providerLabels[prov.toLowerCase()] || prov} ({count})
        </button>
      {/each}
    </div>
  {/if}

  <!-- Filter Panel -->
  <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 rounded-xl border border-zinc-800/80 bg-zinc-950/80 p-3">
    <div class="relative flex-1 min-w-0">
      <Search class="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -tranzinc-y-1/2 pointer-events-none" />
      <input
        type="text"
        bind:value={searchInput}
        placeholder="Search by target name, original model, or provider..."
        class="h-9 w-full pl-9 pr-8 rounded-lg border border-zinc-800/80 bg-zinc-900/90 text-zinc-100 placeholder-zinc-500 text-xs focus:outline-none focus:border-purple-500 transition-colors"
      />
      {#if searchInput}
        <button
          type="button"
          onclick={() => {
            searchInput = ''
            searchQuery = ''
          }}
          aria-label="Clear search"
          class="absolute right-2.5 top-1/2 -tranzinc-y-1/2 text-zinc-400 hover:text-zinc-200 cursor-pointer"
        >
          <X class="w-3.5 h-3.5" />
        </button>
      {/if}
    </div>

    <!-- Custom Target Category Dropdown -->
    <div bind:this={categoryDropdownEl} class="relative shrink-0">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={openFilterDropdown === 'category'}
        onclick={() => (openFilterDropdown = openFilterDropdown === 'category' ? null : 'category')}
        class="h-9 w-full sm:w-44 inline-flex items-center justify-between gap-2 rounded-lg border {openFilterDropdown === 'category' ? 'border-purple-500 bg-zinc-800/80' : 'border-zinc-800/80 bg-zinc-900/90 hover:bg-zinc-900'} px-3 text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
      >
        <span class="truncate">{CATEGORY_LABELS[targetTypeFilter]}</span>
        <span
          class="material-symbols-outlined text-zinc-400 transition-transform duration-150 {openFilterDropdown === 'category' ? 'rotate-180' : ''}"
          style="font-size: 15px; line-height: 1;"
        >expand_more</span>
      </button>
      {#if openFilterDropdown === 'category'}
        <div
          role="listbox"
          class="absolute right-0 top-full z-[90] mt-1.5 min-w-[180px] rounded-xl border border-zinc-800/80 bg-zinc-950/95 backdrop-blur-xl p-1 shadow-2xl"
        >
          {#each Object.entries(CATEGORY_LABELS) as [val, label] (val)}
            {@const active = targetTypeFilter === val}
            <button
              type="button"
              role="option"
              aria-selected={active}
              onclick={() => {
                targetTypeFilter = val as typeof targetTypeFilter
                currentPage = 1
                openFilterDropdown = null
              }}
              class="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer {active ? 'bg-purple-500/15 text-purple-300 font-semibold' : 'text-zinc-200 hover:bg-zinc-800'}"
            >
              <span>{label}</span>
              {#if active}
                <Check class="w-3.5 h-3.5 text-purple-400" />
              {/if}
            </button>
          {/each}
        </div>
      {/if}
    </div>
  </div>

  <!-- Skeleton Shimmer Loading -->
  {#if loading}
    <div class="grid gap-4" style="grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));">
      {#each [1, 2, 3] as idx (idx)}
        <div class="rounded-xl border border-zinc-800/80 bg-zinc-950/80 p-4 space-y-3 animate-pulse">
          <div class="flex items-center justify-between">
            <div class="h-4 w-40 rounded bg-zinc-800"></div>
            <div class="h-5 w-16 rounded-full bg-zinc-800"></div>
          </div>
          <div class="h-1.5 w-full rounded-full bg-zinc-800"></div>
          <div class="grid grid-cols-2 gap-3">
            <div class="h-14 rounded-lg bg-zinc-800/70"></div>
            <div class="h-14 rounded-lg bg-zinc-800/70"></div>
            <div class="h-14 rounded-lg bg-zinc-800/70"></div>
            <div class="h-14 rounded-lg bg-zinc-800/70"></div>
            <div class="h-14 rounded-lg bg-zinc-800/70"></div>
            <div class="h-14 rounded-lg bg-zinc-800/70"></div>
          </div>
          <div class="h-7 w-full rounded-lg bg-zinc-800/60"></div>
        </div>
      {/each}
    </div>
  {:else if error}
    <div class="p-4 rounded-xl bg-red-950/40 border border-red-900/60 text-red-300 text-xs flex items-center gap-3">
      <AlertCircle class="w-5 h-5 flex-shrink-0 text-red-400" />
      <div>{error}</div>
    </div>
  {:else if filteredLimits.length === 0}
    <div class="w-full rounded-xl border border-zinc-800/80 bg-zinc-950/80 p-12 text-center">
      <Wallet class="w-11 h-11 text-zinc-600 mx-auto mb-3 opacity-70" />
      <h3 class="text-sm font-semibold text-zinc-200">No Active Models or Policies</h3>
      <p class="text-xs text-zinc-400 mt-1">
        Enable models in Pipe Models to configure a quota.
      </p>
    </div>
  {:else}
    <!-- Responsive Policy Card Grid (minmax(340px, 1fr)) -->
    <div class="grid gap-3" style="grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));">
      {#each paginatedLimits as lim (lim.id)}
        {@const draft = edits[lim.id]}
        {@const percent = lim.totalTokenPool > 0 ? Math.min(100, Math.round((lim.consumedTokens / lim.totalTokenPool) * 100)) : 0}
        {@const isExhausted = lim.totalTokenPool > 0 && lim.consumedTokens >= lim.totalTokenPool}
        {@const barColor = isExhausted || percent >= 90 ? 'bg-red-500' : percent >= 75 ? 'bg-amber-500' : 'bg-emerald-500'}
        {@const dirty = isDirty(lim)}
        {@const disabled = !lim.isActive}

        <div
          class="flex flex-col rounded-xl border border-zinc-800/80 bg-zinc-950/80 p-3 shadow-sm transition-all {disabled ? 'opacity-[0.55]' : 'hover:border-zinc-600/80'}"
        >
          <!-- Card Header: Target Name + Delete Button -->
          <div class="flex items-start justify-between gap-2 pb-1.5">
            <div class="min-w-0 flex-1">
              <div class="truncate text-sm font-bold text-zinc-100" title={lim.targetName || lim.targetId}>
                {lim.targetName || lim.targetId}
              </div>
              <div class="text-[11px] font-mono text-zinc-400 truncate mt-0.5">{lim.targetId}</div>
            </div>

            <div class="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onclick={() => handleDelete(lim.id)}
                aria-label="Delete policy"
                title="Delete Policy"
                class="flex size-7 items-center justify-center rounded-lg border border-zinc-800/80 bg-zinc-900/90 text-zinc-400 hover:text-red-400 hover:border-red-500/40 hover:bg-red-950/30 transition-colors cursor-pointer"
              >
                <Trash2 class="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <!-- Health-Color Progress Strip -->
          <div class="mb-2">
            <div class="flex items-center justify-between text-[11px] mb-0.5">
              <span class="text-zinc-400">Quota usage</span>
              <span class="font-semibold {isExhausted || percent >= 90 ? 'text-red-400' : percent >= 75 ? 'text-amber-400' : 'text-emerald-400'}">
                {percent}%
              </span>
            </div>
            <div class="w-full h-1.5 rounded-full bg-zinc-900/90 border border-zinc-800/80 overflow-hidden">
              <div class="{barColor} h-full transition-all duration-300" style="width: {percent}%"></div>
            </div>
          </div>

          <!-- 2-Column Fields -->
          <div class="grid grid-cols-2 gap-1.5 text-[11px]">
            <!-- 1. Token Pool -->
            <div class="rounded-lg border border-zinc-800/80 bg-zinc-900/60 p-1.5 space-y-1">
              <div class="flex items-center gap-1 font-semibold text-zinc-300 text-[11px]">
                <Wallet class="w-3.5 h-3.5 text-purple-400 shrink-0" />
                <span>Token Pool (M)</span>
              </div>
              {#if draft}
                <input
                  type="number"
                  bind:value={draft.totalTokenPoolM}
                  min="0.1"
                  step="1"
                  {disabled}
                  class="w-full h-7 rounded border border-zinc-800/80 bg-zinc-950/80 px-2 text-[11px] font-mono text-zinc-100 focus:outline-none focus:border-purple-500 disabled:cursor-not-allowed"
                />
              {/if}
            </div>

            <!-- 2. Consumed -->
            <div class="rounded-lg border border-zinc-800/80 bg-zinc-900/60 p-1.5 space-y-1">
              <div class="flex items-center gap-1 font-semibold text-zinc-300 text-[11px]">
                <TrendingUp class="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>Consumed</span>
              </div>
              <div class="h-7 flex items-center justify-between px-2 rounded border border-zinc-800/60 bg-zinc-950/60 text-[11px] font-mono">
                <span class="font-semibold text-zinc-200">{formatTokens(lim.consumedTokens)}</span>
                <span class="font-bold {isExhausted || percent >= 90 ? 'text-red-400' : percent >= 75 ? 'text-amber-400' : 'text-emerald-400'}">
                  {percent}%
                </span>
              </div>
            </div>

            <!-- 3. Remaining -->
            <div class="rounded-lg border border-zinc-800/80 bg-zinc-900/60 p-1.5 space-y-1">
              <div class="flex items-center gap-1 font-semibold text-zinc-300 text-[11px]">
                <Coins class="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Remaining</span>
              </div>
              <div class="h-7 flex items-center justify-between gap-1 px-2 rounded border border-zinc-800/60 bg-zinc-950/60 text-[11px] font-mono">
                <span class="font-semibold text-emerald-400 truncate">
                  {lim.totalTokenPool > 0 ? formatTokens(Math.max(0, lim.totalTokenPool - lim.consumedTokens)) : 'Unlimited'}
                </span>
                {#if !lim.isActive}
                  <span class="px-1.5 py-0.5 rounded-full text-[10px] font-sans font-semibold bg-zinc-700/60 text-zinc-300">Paused</span>
                {:else if isExhausted}
                  <span class="px-1.5 py-0.5 rounded-full text-[10px] font-sans font-semibold bg-red-500/20 text-red-400">Exhausted</span>
                {:else if percent >= 75}
                  <span class="px-1.5 py-0.5 rounded-full text-[10px] font-sans font-semibold bg-amber-500/20 text-amber-300">Warning</span>
                {:else}
                  <span class="px-1.5 py-0.5 rounded-full text-[10px] font-sans font-semibold bg-emerald-500/20 text-emerald-300">Healthy</span>
                {/if}
              </div>
            </div>

            <!-- 4. RPM Limit -->
            <div class="rounded-lg border border-zinc-800/80 bg-zinc-900/60 p-1.5 space-y-1">
              <div class="flex items-center gap-1 font-semibold text-zinc-300 text-[11px]">
                <Zap class="w-3.5 h-3.5 text-purple-400 shrink-0" />
                <span>RPM Limit</span>
              </div>
              {#if draft}
                <input
                  type="number"
                  bind:value={draft.rpmLimit}
                  min="0"
                  placeholder="0 = Unlimited"
                  {disabled}
                  class="w-full h-7 rounded border border-zinc-800/80 bg-zinc-950/80 px-2 text-[11px] font-mono text-zinc-100 focus:outline-none focus:border-purple-500 disabled:cursor-not-allowed"
                />
              {/if}
            </div>

            <!-- 5. Reset Cycle -->
            <div class="col-span-2 rounded-lg border border-zinc-800/80 bg-zinc-900/60 p-1.5 space-y-1">
              <div class="flex items-center gap-1 font-semibold text-zinc-300 text-[11px]">
                <Clock class="w-3.5 h-3.5 text-blue-400 shrink-0" />
                <span>Reset Cycle</span>
              </div>
              <div data-card-dropdown class="relative">
                {#if draft}
                  <button
                    type="button"
                    {disabled}
                    onclick={() => (openCardDropdown = openCardDropdown === `${lim.id}:reset` ? null : `${lim.id}:reset`)}
                    class="w-full h-7 inline-flex items-center justify-between gap-1 rounded border border-zinc-800/80 bg-zinc-950/80 px-2 text-[11px] font-mono text-zinc-100 hover:border-purple-500/60 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <span class="truncate">{RESET_LABELS[draft.resetWindow]}</span>
                    <span class="material-symbols-outlined text-zinc-400" style="font-size: 14px; line-height: 1;">expand_more</span>
                  </button>
                  {#if openCardDropdown === `${lim.id}:reset`}
                    <div class="absolute left-0 right-0 top-full z-[90] mt-1 rounded-xl border border-zinc-800/80 bg-zinc-950/95 backdrop-blur-xl p-1 shadow-2xl">
                      {#each Object.entries(RESET_LABELS) as [val, label] (val)}
                        <button
                          type="button"
                          onclick={() => {
                            draft.resetWindow = val as DraftPolicy['resetWindow']
                            openCardDropdown = null
                          }}
                          class="flex w-full items-center justify-between rounded-lg px-2 py-1 text-left text-[11px] cursor-pointer {draft.resetWindow === val ? 'bg-purple-500/15 text-purple-300 font-semibold' : 'text-zinc-200 hover:bg-zinc-800'}"
                        >
                          <span>{label}</span>
                          {#if draft.resetWindow === val}
                            <Check class="w-3 h-3 text-purple-400" />
                          {/if}
                        </button>
                      {/each}
                    </div>
                  {/if}
                {/if}
              </div>
            </div>
          </div>

          <!-- Card Footer: Last reset + Save (when dirty) + Refill -->
          <div class="mt-2 pt-2 border-t border-zinc-800/80 flex items-center justify-between gap-2 text-[11px]">
            <span class="text-zinc-400 truncate">Last reset: <span class="text-zinc-300">{formatResetDate(lim)}</span></span>
            <div class="flex items-center gap-1.5 shrink-0">
              {#if dirty}
                <button
                  type="button"
                  onclick={() => saveSingleItem(lim)}
                  disabled={savingId === lim.id}
                  class="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-zinc-950 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Save class="w-3.5 h-3.5" />
                  <span>{savingId === lim.id ? 'Saving...' : 'Save'}</span>
                </button>
              {/if}
              <button
                type="button"
                onclick={() => openRefill(lim)}
                {disabled}
                class="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-xs font-medium border border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <Coins class="w-3.5 h-3.5" />
                <span>Refill</span>
              </button>
            </div>
          </div>
        </div>
      {/each}
    </div>

    <!-- Bottom Pagination -->
    <div class="flex flex-col sm:flex-row items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/80 px-4 py-2.5 text-xs">
      <span class="text-zinc-400">
        Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, filteredLimits.length)} of {filteredLimits.length}
      </span>
      <div class="inline-flex items-center gap-1">
        <button
          type="button"
          disabled={currentPage <= 1}
          onclick={() => (currentPage = 1)}
          class="h-8 px-2 rounded-lg border border-zinc-800/80 bg-zinc-900/90 text-zinc-300 hover:bg-zinc-800 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          title="First page"
        >First</button>
        <button
          type="button"
          disabled={currentPage <= 1}
          onclick={() => (currentPage = Math.max(1, currentPage - 1))}
          class="h-8 px-2 rounded-lg border border-zinc-800/80 bg-zinc-900/90 text-zinc-300 hover:bg-zinc-800 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          title="Previous page"
        >Prev</button>
        <span class="h-8 px-2.5 inline-flex items-center rounded-lg border border-purple-500/40 bg-purple-500/10 text-purple-300 font-semibold">
          {currentPage}/{totalPages}
        </span>
        <button
          type="button"
          disabled={currentPage >= totalPages}
          onclick={() => (currentPage = Math.min(totalPages, currentPage + 1))}
          class="h-8 px-2 rounded-lg border border-zinc-800/80 bg-zinc-900/90 text-zinc-300 hover:bg-zinc-800 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          title="Next page"
        >Next</button>
        <button
          type="button"
          disabled={currentPage >= totalPages}
          onclick={() => (currentPage = totalPages)}
          class="h-8 px-2 rounded-lg border border-zinc-800/80 bg-zinc-900/90 text-zinc-300 hover:bg-zinc-800 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          title="Last page"
        >Last</button>
      </div>
    </div>
  {/if}
</div>

<!-- Bottom-right Toasts (2.5s) -->
{#if toasts.length > 0}
  <div class="fixed bottom-4 right-4 z-[120] flex flex-col gap-2">
    {#each toasts as toast (toast.id)}
      <div
        class="flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium shadow-xl backdrop-blur-md {toast.kind === 'err'
          ? 'border-red-500/40 bg-red-950/90 text-red-200'
          : 'border-emerald-500/40 bg-zinc-950/95 text-emerald-300'}"
      >
        {#if toast.kind === 'err'}
          <AlertCircle class="w-3.5 h-3.5 text-red-400 shrink-0" />
        {:else}
          <Check class="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        {/if}
        <span>{toast.text}</span>
      </div>
    {/each}
  </div>
{/if}

<!-- New Policy Modal (480px) -->
<Modal isOpen={isModalOpen} onClose={() => (isModalOpen = false)} title="New Token Limit Policy" class="!w-[92vw] sm:!w-[480px] !max-w-none">
  <div class="space-y-4">
    <div bind:this={targetDropdownEl} class="relative">
      <span class="block text-xs font-semibold text-zinc-300 mb-1">Target Model or Combo</span>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={openModalDropdown === 'target'}
        onclick={() => (openModalDropdown = openModalDropdown === 'target' ? null : 'target')}
        class="w-full h-9 inline-flex items-center justify-between gap-2 rounded-lg border {openModalDropdown === 'target' ? 'border-purple-500 bg-zinc-800/80' : 'border-zinc-800/80 bg-zinc-900/90 hover:bg-zinc-900'} px-3 text-xs font-mono text-zinc-100 transition-all cursor-pointer"
      >
        <span class="truncate">
          {activeTarget ? `[${activeTarget.type.toUpperCase()}] ${activeTarget.name}` : 'Select target...'}
        </span>
        <span
          class="material-symbols-outlined text-zinc-400 transition-transform duration-150 shrink-0 {openModalDropdown === 'target' ? 'rotate-180' : ''}"
          style="font-size: 16px; line-height: 1;"
        >expand_more</span>
      </button>

      {#if openModalDropdown === 'target'}
        <div
          role="listbox"
          class="absolute left-0 right-0 top-full z-[90] mt-1.5 max-h-60 overflow-y-auto custom-scrollbar rounded-xl border border-zinc-800/80 bg-zinc-950/95 backdrop-blur-xl p-1 shadow-2xl"
        >
          {#each targets as t (`${t.type}::${t.id}`)}
            {@const val = `${t.type}::${t.id}`}
            {@const active = modalTarget === val}
            <button
              type="button"
              role="option"
              aria-selected={active}
              onclick={() => {
                modalTarget = val
                openModalDropdown = null
              }}
              class="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-mono transition-colors cursor-pointer {active ? 'bg-purple-500/15 text-purple-300 font-semibold' : 'text-zinc-200 hover:bg-zinc-800'}"
            >
              <span class="truncate">[{t.type.toUpperCase()}] {t.name}</span>
              {#if active}
                <Check class="w-3.5 h-3.5 text-purple-400 shrink-0" />
              {/if}
            </button>
          {/each}
        </div>
      {/if}
    </div>

    <div>
      <div class="flex items-center justify-between mb-1">
        <label class="block text-xs font-semibold text-zinc-300" for="new-policy-pool">Total Token Pool (Millions)</label>
        <span class="text-xs font-mono text-purple-400 font-bold">{(modalTokenPoolM * 1_000_000).toLocaleString()} tokens</span>
      </div>
      <input
        id="new-policy-pool"
        type="number"
        bind:value={modalTokenPoolM}
        min="0.1"
        step="1"
        class="w-full px-3 py-2 text-xs font-mono rounded-lg border border-zinc-800/80 bg-zinc-900/90 text-zinc-100 focus:outline-none focus:border-purple-500"
      />
      <div class="flex gap-1.5 mt-2 flex-wrap">
        {#each [5, 10, 25, 50, 100, 250, 500, 1000] as m (m)}
          <button
            type="button"
            onclick={() => (modalTokenPoolM = m)}
            class="px-2 py-0.5 text-xs font-mono rounded border border-zinc-800/80 bg-zinc-900/90 text-zinc-300 hover:border-purple-500 hover:text-white transition-colors cursor-pointer"
          >
            {m}M
          </button>
        {/each}
      </div>
    </div>

    <div class="grid grid-cols-2 gap-3">
      <div bind:this={resetDropdownEl} class="relative">
        <span class="block text-xs font-semibold text-zinc-300 mb-1">Reset Cycle</span>
        <button
          type="button"
          aria-haspopup="listbox"
          aria-expanded={openModalDropdown === 'reset'}
          onclick={() => (openModalDropdown = openModalDropdown === 'reset' ? null : 'reset')}
          class="w-full h-9 inline-flex items-center justify-between gap-2 rounded-lg border {openModalDropdown === 'reset' ? 'border-purple-500 bg-zinc-800/80' : 'border-zinc-800/80 bg-zinc-900/90 hover:bg-zinc-900'} px-3 text-xs font-mono text-zinc-100 transition-all cursor-pointer"
        >
          <span class="truncate">{RESET_LABELS[modalResetWindow]}</span>
          <span
            class="material-symbols-outlined text-zinc-400 transition-transform duration-150 shrink-0 {openModalDropdown === 'reset' ? 'rotate-180' : ''}"
            style="font-size: 16px; line-height: 1;"
          >expand_more</span>
        </button>

        {#if openModalDropdown === 'reset'}
          <div
            role="listbox"
            class="absolute left-0 right-0 top-full z-[90] mt-1.5 rounded-xl border border-zinc-800/80 bg-zinc-950/95 backdrop-blur-xl p-1 shadow-2xl"
          >
            {#each Object.entries(RESET_LABELS) as [val, label] (val)}
              {@const active = modalResetWindow === val}
              <button
                type="button"
                role="option"
                aria-selected={active}
                onclick={() => {
                  modalResetWindow = val as typeof modalResetWindow
                  openModalDropdown = null
                }}
                class="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-mono transition-colors cursor-pointer {active ? 'bg-purple-500/15 text-purple-300 font-semibold' : 'text-zinc-200 hover:bg-zinc-800'}"
              >
                <span class="truncate">{label}</span>
                {#if active}
                  <Check class="w-3.5 h-3.5 text-purple-400 shrink-0" />
                {/if}
              </button>
            {/each}
          </div>
        {/if}
      </div>

      <div>
        <label class="block text-xs font-semibold text-zinc-300 mb-1" for="new-policy-rpm">RPM Limit</label>
        <input
          id="new-policy-rpm"
          type="number"
          bind:value={modalRPMLimit}
          min="0"
          placeholder="0 = Unlimited"
          class="w-full h-9 px-3 text-xs font-mono rounded-lg border border-zinc-800/80 bg-zinc-900/90 text-zinc-100 focus:outline-none focus:border-purple-500"
        />
      </div>
    </div>

    <div bind:this={exhaustionDropdownEl} class="relative">
      <span class="block text-xs font-semibold text-zinc-300 mb-1">On Exhaustion Behavior</span>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={openModalDropdown === 'exhaustion'}
        onclick={() => (openModalDropdown = openModalDropdown === 'exhaustion' ? null : 'exhaustion')}
        class="w-full h-9 inline-flex items-center justify-between gap-2 rounded-lg border {openModalDropdown === 'exhaustion' ? 'border-purple-500 bg-zinc-800/80' : 'border-zinc-800/80 bg-zinc-900/90 hover:bg-zinc-900'} px-3 text-xs font-mono text-zinc-100 transition-all cursor-pointer"
      >
        <span class="truncate">{MODAL_EXHAUSTION_LABELS[modalOnExhaustion]}</span>
        <span
          class="material-symbols-outlined text-zinc-400 transition-transform duration-150 shrink-0 {openModalDropdown === 'exhaustion' ? 'rotate-180' : ''}"
          style="font-size: 16px; line-height: 1;"
        >expand_more</span>
      </button>

      {#if openModalDropdown === 'exhaustion'}
        <div
          role="listbox"
          class="absolute left-0 right-0 top-full z-[90] mt-1.5 rounded-xl border border-zinc-800/80 bg-zinc-950/95 backdrop-blur-xl p-1 shadow-2xl"
        >
          {#each Object.entries(MODAL_EXHAUSTION_LABELS) as [val, label] (val)}
            {@const active = modalOnExhaustion === val}
            <button
              type="button"
              role="option"
              aria-selected={active}
              onclick={() => {
                modalOnExhaustion = val as typeof modalOnExhaustion
                openModalDropdown = null
              }}
              class="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-mono transition-colors cursor-pointer {active ? 'bg-purple-500/15 text-purple-300 font-semibold' : 'text-zinc-200 hover:bg-zinc-800'}"
            >
              <span class="truncate">{label}</span>
              {#if active}
                <Check class="w-3.5 h-3.5 text-purple-400 shrink-0" />
              {/if}
            </button>
          {/each}
        </div>
      {/if}
    </div>

    {#if modalOnExhaustion === 'fallback'}
      <div>
        <label class="block text-xs font-semibold text-zinc-300 mb-1" for="new-policy-fallback">Fallback Target</label>
        <input
          id="new-policy-fallback"
          type="text"
          bind:value={modalFallbackTarget}
          placeholder="e.g. gpt-4o-mini or combo ID"
          class="w-full px-3 py-2 text-xs font-mono rounded-lg border border-zinc-800/80 bg-zinc-900/90 text-zinc-100 focus:outline-none focus:border-purple-500"
        />
      </div>
    {:else}
      <div>
        <label class="block text-xs font-semibold text-zinc-300 mb-1" for="new-policy-error">Custom 429 Error Message</label>
        <textarea
          id="new-policy-error"
          rows={2}
          bind:value={modalCustomError}
          placeholder="Model token pool exhausted."
          class="w-full px-3 py-2 text-xs font-mono rounded-lg border border-zinc-800/80 bg-zinc-900/90 text-zinc-100 focus:outline-none focus:border-purple-500"
        ></textarea>
      </div>
    {/if}

    <div class="flex justify-end gap-2 pt-3 border-t border-zinc-800/80">
      <button
        type="button"
        onclick={() => (isModalOpen = false)}
        class="px-3 py-1.5 rounded-lg text-xs border border-zinc-800/80 bg-zinc-900/90 text-zinc-300 hover:bg-zinc-800 cursor-pointer"
      >
        Cancel
      </button>
      <button
        type="button"
        onclick={handleSaveLimit}
        disabled={isSaving || !modalTarget}
        class="px-4 py-1.5 rounded-lg text-xs font-semibold bg-purple-600 text-white hover:bg-purple-500 transition-colors disabled:opacity-50 cursor-pointer"
      >
        {isSaving ? 'Saving...' : 'Save'}
      </button>
    </div>
  </div>
</Modal>

<!-- Refill Modal (380px) -->
<Modal isOpen={isRefillOpen} onClose={() => (isRefillOpen = false)} title="Refill Token Pool" class="!w-[92vw] sm:!w-[380px] !max-w-none">
  {#if refillTargetLimit}
    {@const currentBal = Math.max(0, (refillTargetLimit.totalTokenPool || 0) - (refillTargetLimit.consumedTokens || 0))}
    {@const nextBal = currentBal + Math.floor((Number(refillAmountM) || 0) * 1_000_000)}
    <div class="space-y-4 tabular-nums">
      <div class="text-xs text-zinc-300">
        Adding tokens to <strong class="text-purple-300">{refillTargetLimit.targetName || refillTargetLimit.targetId}</strong>
      </div>

      <div>
        <div class="flex items-center justify-between mb-1">
          <label class="block text-xs font-semibold text-zinc-300" for="refill-amount">Tokens to Add (Millions)</label>
          <span class="text-xs font-mono text-amber-400 font-bold">+{((Number(refillAmountM) || 0) * 1_000_000).toLocaleString()}</span>
        </div>
        <input
          id="refill-amount"
          type="number"
          bind:value={refillAmountM}
          min="1"
          class="w-full px-3 py-2 text-xs font-mono rounded-lg border border-zinc-800/80 bg-zinc-900/90 text-zinc-100 focus:outline-none focus:border-amber-500"
        />

        <div class="flex gap-1.5 mt-2 flex-wrap">
          {#each [5, 10, 25, 50, 100, 250, 500] as m (m)}
            <button
              type="button"
              onclick={() => (refillAmountM = m)}
              class="px-2 py-0.5 text-xs font-mono rounded border border-zinc-800/80 bg-zinc-900/90 text-zinc-300 hover:border-amber-500 hover:text-white transition-colors cursor-pointer"
            >
              +{m}M
            </button>
          {/each}
        </div>
      </div>

      <div class="rounded-lg border border-zinc-800/80 bg-zinc-900/90 px-3 py-2 text-xs font-mono text-zinc-300">
        New balance: <span class="text-zinc-400">{formatMillions(currentBal)}</span> &rarr; <span class="text-emerald-400 font-bold">{formatMillions(nextBal)}</span>
      </div>

      <div class="flex justify-end gap-2 pt-3 border-t border-zinc-800/80">
        <button
          type="button"
          onclick={() => (isRefillOpen = false)}
          class="px-3 py-1.5 rounded-lg text-xs border border-zinc-800/80 bg-zinc-900/90 text-zinc-300 hover:bg-zinc-800 cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="button"
          onclick={submitRefill}
          disabled={isRefilling}
          class="px-4 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 text-zinc-950 hover:bg-amber-400 transition-colors disabled:opacity-50 cursor-pointer"
        >
          {isRefilling ? 'Refilling...' : 'Confirm Refill'}
        </button>
      </div>
    </div>
  {/if}
</Modal>
