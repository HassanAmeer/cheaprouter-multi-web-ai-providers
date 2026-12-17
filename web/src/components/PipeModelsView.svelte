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
    ShieldAlert,
    Wallet,
    Zap,
    Clock,
    TrendingUp,
  } from 'lucide-svelte'
  import { api, type CurationModelItem, type ModelLimitPolicy } from '../api/client'
  import { getWebsiteScope } from '../lib/websiteScope.svelte'
  import { getDefaultTestButtonMessage } from '../lib/testMessage'
  import Skeleton from '../lib/ui/Skeleton.svelte'

  const scope = getWebsiteScope()

  let models = $state<CurationModelItem[]>([])
  let providers = $state<string[]>([])
  let providerLabels = $state<Record<string, string>>({})
  let loading = $state(true)
  let hasLoaded = $state(false)
  let lastWebsiteId: string | null | undefined = undefined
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
  let offerMessages = $state<Record<string, string>>({})

  // Limit Bank state merged into PipeModelsView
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

  interface DraftLimitPolicy {
    id: string
    totalTokenPoolM: number
    consumedTokens: number
    rpmLimit: number
    tpmLimit: number
    resetWindow: 'lifetime' | 'monthly' | 'weekly' | 'daily'
    onExhaustion: 'error' | 'fallback'
    fallbackTarget: string
    customErrorMessage: string
  }

  let limitDrafts = $state<Record<string, DraftLimitPolicy>>({})
  let openGlobalDropdown = $state<'exhaustion' | 'errorStatus' | null>(null)
  let globalExhaustionDropdownEl: HTMLDivElement | undefined = $state()
  let globalErrorStatusDropdownEl: HTMLDivElement | undefined = $state()
  let globalOnExhaustion = $state<'error' | 'fallback'>('error')
  let globalErrorStatus = $state<ErrorStatusCode>('429')
  let globalCustomError = $state(ERROR_STATUS_DEFAULTS['429'].message)
  let globalFallbackTarget = $state('')
  let applyingGlobalExhaustion = $state(false)
  let globalExhaustionStatus = $state<{ text: string; kind: 'ok' | 'err' } | null>(null)

  $effect(() => {
    if (!openGlobalDropdown) return
    function handleOutside(e: MouseEvent) {
      const target = e.target as HTMLElement
      if (
        (openGlobalDropdown === 'exhaustion' && globalExhaustionDropdownEl && !globalExhaustionDropdownEl.contains(target)) ||
        (openGlobalDropdown === 'errorStatus' && globalErrorStatusDropdownEl && !globalErrorStatusDropdownEl.contains(target))
      ) {
        openGlobalDropdown = null
      }
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        openGlobalDropdown = null
      }
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleEsc)
    }
  })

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

  function showGlobalStatus(text: string, kind: 'ok' | 'err' = 'ok') {
    globalExhaustionStatus = { text, kind }
    setTimeout(() => {
      if (globalExhaustionStatus?.text === text) {
        globalExhaustionStatus = null
      }
    }, 3000)
  }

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
      const [res, combosList, nodesRes, limitsRes, settingsRes, customModelsRes, modelMetaRes, connectionsList] = await Promise.all([
        api.getModelCuration(),
        api.getCombos(scope.selectedWebsiteId).catch(() => []),
        api.getProviderNodes().catch(() => ({ nodes: [] })),
        api.getLimits(scope.selectedWebsiteId).catch(() => ({ limits: [], targets: [] })),
        api.getSettings().catch(() => null),
        api.getCustomModels().catch(() => ({ models: [] })),
        api.getModelMeta().catch(() => ({ meta: {} })),
        api.getConnections().catch(() => []),
      ])
      type ResolvedMeta = {
        contextWindow: number
        maxInputTokens: number
        maxOutputTokens: number
        inputPrice: number
        cachePrice: number
        outputPrice: number
      }
      const parsePrice = (raw: unknown, perTokenHint = false): number => {
        const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number.parseFloat(raw.trim()) : 0
        if (!Number.isFinite(n) || n <= 0) return 0
        return perTokenHint || n < 0.005 ? n * 1_000_000 : n
      }
      const mergeMeta = (
        map: Map<string, ResolvedMeta>,
        providerAlias: string,
        modelId: string,
        incoming: Partial<ResolvedMeta>
      ) => {
        const mid = modelId.trim().toLowerCase()
        if (!mid) return
        const palias = providerAlias.trim().toLowerCase()
        const apply = (k: string) => {
          const prev = map.get(k) || {
            contextWindow: 0,
            maxInputTokens: 0,
            maxOutputTokens: 0,
            inputPrice: 0,
            cachePrice: 0,
            outputPrice: 0,
          }
          map.set(k, {
            contextWindow: prev.contextWindow > 0 ? prev.contextWindow : incoming.contextWindow || 0,
            maxInputTokens: prev.maxInputTokens > 0 ? prev.maxInputTokens : incoming.maxInputTokens || incoming.contextWindow || 0,
            maxOutputTokens: prev.maxOutputTokens > 0 ? prev.maxOutputTokens : incoming.maxOutputTokens || 0,
            inputPrice: prev.inputPrice > 0 ? prev.inputPrice : incoming.inputPrice || 0,
            cachePrice: prev.cachePrice > 0 ? prev.cachePrice : incoming.cachePrice || 0,
            outputPrice: prev.outputPrice > 0 ? prev.outputPrice : incoming.outputPrice || 0,
          })
        }
        if (palias) apply(`${palias}::${mid}`)
        apply(mid)
      }
      const customMetaByKey = new Map<string, ResolvedMeta>()
      for (const cm of customModelsRes?.models || []) {
        const ctx = Number(cm.contextWindow) || 0
        const maxIn = Number(cm.maxInputTokens) || ctx
        const maxOut = Number(cm.maxOutputTokens ?? cm.maxOutput) || 0
        const inP = Number(cm.inputPrice) || 0
        const cacheP = Number(cm.cachePrice) || 0
        const outP = Number(cm.outputPrice) || 0
        if (ctx <= 0 && maxIn <= 0 && maxOut <= 0 && inP <= 0 && cacheP <= 0 && outP <= 0) continue
        mergeMeta(customMetaByKey, cm.providerAlias || '', cm.id || '', {
          contextWindow: ctx,
          maxInputTokens: maxIn,
          maxOutputTokens: maxOut,
          inputPrice: inP,
          cachePrice: cacheP,
          outputPrice: outP,
        })
      }
      const customNodesList = Array.isArray(nodesRes) ? nodesRes : nodesRes?.nodes || []
      const activeConns = (Array.isArray(connectionsList) ? connectionsList : []).filter((c) => c?.isActive)
      const [connProbeResults, nodeProbeResults] = await Promise.all([
        Promise.allSettled(
          activeConns.map(async (conn) => ({
            provider: conn.provider,
            res: await api.getConnectionModels(conn.id),
          }))
        ),
        Promise.allSettled(
          customNodesList
            .filter((n) => n?.baseUrl)
            .map(async (n) => ({
              provider: n.prefix || n.id || n.name,
              res: await api.discoverProviderNodeModels({
                baseUrl: n.baseUrl,
                apiKey: '',
                type: n.type,
              }),
            }))
        ),
      ])
      for (const settled of connProbeResults) {
        if (settled.status !== 'fulfilled') continue
        const pName = settled.value.provider || settled.value.res?.provider || ''
        for (const rawM of settled.value.res?.models || []) {
          if (!rawM || typeof rawM !== 'object') continue
          const m = rawM as Record<string, unknown>
          const mid = String(m.id || m.model || m.name || '').trim()
          if (!mid) continue
          const ctx =
            Number(m.contextWindow || m.context_window || m.context_length || m.max_input_tokens || m.input_token_limit || 0) || 0
          const maxOut =
            Number(m.maxOutput || m.maxOutputTokens || m.max_output_tokens || m.max_completion_tokens || m.output_token_limit || 0) || 0
          const pricing = (m.pricing && typeof m.pricing === 'object' ? m.pricing : {}) as Record<string, unknown>
          const inP =
            Number(m.inputPrice || 0) ||
            parsePrice(pricing.prompt, true) ||
            parsePrice(pricing.input_per_1m, false) ||
            parsePrice(pricing.input, false)
          const cacheP =
            Number(m.cachePrice || 0) ||
            parsePrice(pricing.input_cache_read, true) ||
            parsePrice(pricing.cache_read, true) ||
            parsePrice(pricing.cache_per_1m, false) ||
            parsePrice(pricing.cache, false)
          const outP =
            Number(m.outputPrice || 0) ||
            parsePrice(pricing.completion, true) ||
            parsePrice(pricing.output_per_1m, false) ||
            parsePrice(pricing.output, false)
          mergeMeta(customMetaByKey, pName, mid, {
            contextWindow: ctx,
            maxInputTokens: ctx,
            maxOutputTokens: maxOut,
            inputPrice: inP,
            cachePrice: cacheP,
            outputPrice: outP,
          })
        }
      }
      for (const settled of nodeProbeResults) {
        if (settled.status !== 'fulfilled') continue
        const pName = settled.value.provider || ''
        for (const d of settled.value.res?.modelDetails || []) {
          mergeMeta(customMetaByKey, pName, d.id || '', {
            contextWindow: Number(d.contextWindow) || 0,
            maxInputTokens: Number(d.contextWindow) || 0,
            maxOutputTokens: Number(d.maxOutput) || 0,
            inputPrice: Number(d.inputPrice) || 0,
            cachePrice: Number(d.cachePrice) || 0,
            outputPrice: Number(d.outputPrice) || 0,
          })
        }
      }
      const serverMetaRaw = (modelMetaRes?.meta && typeof modelMetaRes.meta === 'object') ? modelMetaRes.meta : {}
      const serverMetaByKey = new Map<string, number>()
      for (const [k, v] of Object.entries(serverMetaRaw)) {
        const ctx = Number((v as { contextWindow?: number } | null)?.contextWindow) || 0
        if (ctx > 0) serverMetaByKey.set(k.toLowerCase(), ctx)
      }
      const resolveOriginalLimits = (
        providerId: string,
        modelId: string,
        existingCtx = 0,
        existingIn = 0,
        existingOut = 0,
        existingInP = 0,
        existingCacheP = 0,
        existingOutP = 0
      ) => {
        const pLow = providerId.toLowerCase()
        const mLow = modelId.toLowerCase()
        const customHit = customMetaByKey.get(`${pLow}::${mLow}`) || customMetaByKey.get(mLow)
        const catModels = getModelsByProviderId(providerId) || []
        const catHit = catModels.find((cm) => cm.id.toLowerCase() === mLow)
        const catCtx = catHit
          ? Number(catHit.contextLength || (catHit as Record<string, unknown>).contextWindow || 0)
          : 0
        const catOut = catHit
          ? Number((catHit as Record<string, unknown>).maxOutput || (catHit as Record<string, unknown>).maxOutputTokens || 0)
          : 0
        const serverCtx =
          serverMetaByKey.get(`${pLow}/${mLow}`) ||
          serverMetaByKey.get(`${pLow}::${mLow}`) ||
          serverMetaByKey.get(mLow) ||
          0
        const contextWindow =
          (existingCtx > 0 ? existingCtx : 0) ||
          (customHit?.contextWindow || 0) ||
          catCtx ||
          serverCtx ||
          0
        const maxInputTokens =
          (existingIn > 0 ? existingIn : 0) ||
          (customHit?.maxInputTokens || 0) ||
          contextWindow
        const maxOutputTokens =
          (existingOut > 0 ? existingOut : 0) ||
          (customHit?.maxOutputTokens || 0) ||
          catOut ||
          0
        const inputPrice = (existingInP > 0 ? existingInP : 0) || (customHit?.inputPrice || 0)
        const cachePrice = (existingCacheP > 0 ? existingCacheP : 0) || (customHit?.cachePrice || 0)
        const outputPrice = (existingOutP > 0 ? existingOutP : 0) || (customHit?.outputPrice || 0)
        return { contextWindow, maxInputTokens, maxOutputTokens, inputPrice, cachePrice, outputPrice }
      }
      const savedOffers = (settingsRes as Record<string, unknown> | null)?.modelOffers
      if (savedOffers && typeof savedOffers === 'object' && !Array.isArray(savedOffers)) {
        offerMessages = { ...(savedOffers as Record<string, string>) }
      }
      const customNodes = Array.isArray(nodesRes) ? nodesRes : nodesRes?.nodes || []
      const pid = scope.selectedWebsiteId
      let allowedCombos: Set<string> | null = null
      let allowedProviders: Set<string> | null = null
      let projectModelsMap: Map<string, Set<string>> | null = null
      const nodeAliasMap = new Map<string, string>()
      if (pid && pid !== 'all' && typeof localStorage !== 'undefined') {
        try {
          const raw = localStorage.getItem(`cheaprouter_project_combos_${pid}`)
          if (raw !== null) {
            const list: unknown = JSON.parse(raw)
            if (Array.isArray(list)) {
              allowedCombos = new Set(list.map((s) => String(s)))
            }
          }
        } catch {
          allowedCombos = null
        }
        try {
          const rawProv = localStorage.getItem(`cheaprouter_project_providers_${pid}`)
          if (rawProv !== null) {
            const provList: unknown = JSON.parse(rawProv)
            if (Array.isArray(provList)) {
              allowedProviders = new Set(provList.map((s) => String(s).toLowerCase()))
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
                  if (nprefix) {
                    allowedProviders.add(nprefix)
                    nodeAliasMap.set(nprefix, matched)
                  }
                  if (nname) {
                    allowedProviders.add(nname)
                    nodeAliasMap.set(nname, matched)
                  }
                }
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
        .filter((m) => {
          const rawProviderIdLower = m.providerId.toLowerCase()
          const canonicalP = nodeAliasMap.get(rawProviderIdLower) ?? rawProviderIdLower
          if (rawProviderIdLower === 'combo') {
            return !allowedCombos || allowedCombos.has(m.originalModelId)
          }
          if (
            allowedProviders &&
            !allowedProviders.has(canonicalP) &&
            !allowedProviders.has(rawProviderIdLower)
          ) {
            return false
          }
          if (projectModelsMap) {
            const allowedModelSet =
              projectModelsMap.get(canonicalP) ?? projectModelsMap.get(rawProviderIdLower)
            if (allowedModelSet && !allowedModelSet.has(m.originalModelId.toLowerCase())) {
              return false
            }
          }
          return true
        })
        .map((m) => {
          const mapped = nodeAliasMap.get(m.providerId.toLowerCase())
          const resolvedProvider = mapped || m.providerId
          const resolved = resolveOriginalLimits(
            resolvedProvider,
            m.originalModelId || '',
            Number(m.contextWindow) || 0,
            Number(m.maxInputTokens) || 0,
            Number(m.maxOutputTokens) || 0,
            Number(m.origInputPrice ?? m.inputPrice) || 0,
            Number(m.origCachePrice ?? m.cachePrice) || 0,
            Number(m.origOutputPrice ?? m.outputPrice) || 0
          )
          return {
            ...m,
            providerId: resolvedProvider,
            contextWindow: resolved.contextWindow,
            maxInputTokens: resolved.maxInputTokens,
            maxOutputTokens: resolved.maxOutputTokens,
            origInputPrice: resolved.inputPrice,
            origCachePrice: resolved.cachePrice,
            origOutputPrice: resolved.outputPrice,
          }
        })
      if (allowedProviders) {
        const seenModelKeys = new Set(
          rawModels.map((m) => `${m.providerId.toLowerCase()}::${m.originalModelId.toLowerCase()}`)
        )
        const processedCanonicalProviders = new Set<string>()
        for (const p of allowedProviders) {
          const canonicalP = nodeAliasMap.get(p) || p
          if (processedCanonicalProviders.has(canonicalP)) continue
          processedCanonicalProviders.add(canonicalP)
          const allowedModelSet = projectModelsMap?.get(canonicalP) ?? projectModelsMap?.get(p)
          const catModels = getModelsByProviderId(canonicalP) || getModelsByProviderId(p) || []
          for (const cm of catModels) {
            if (allowedModelSet && !allowedModelSet.has(cm.id.toLowerCase())) continue
            const key = `${canonicalP}::${cm.id.toLowerCase()}`
            if (seenModelKeys.has(key)) continue
            seenModelKeys.add(key)
            const resolved = resolveOriginalLimits(canonicalP, cm.id)
            rawModels.push({
              id: `${canonicalP}:${cm.id}`,
              providerId: canonicalP,
              originalModelId: cm.id,
              customName: cm.name || cm.id,
              isActive: true,
              isFree: true,
              contextWindow: resolved.contextWindow,
              maxInputTokens: resolved.maxInputTokens,
              maxOutputTokens: resolved.maxOutputTokens,
              origInputPrice: resolved.inputPrice,
              origCachePrice: resolved.cachePrice,
              origOutputPrice: resolved.outputPrice,
            } as CuratedModelItem)
          }
          const matchedNode = customNodes.find(
            (n) =>
              n.id.toLowerCase() === canonicalP ||
              (n.prefix && n.prefix.toLowerCase() === canonicalP) ||
              (n.name && n.name.toLowerCase() === canonicalP) ||
              n.id.toLowerCase() === p ||
              (n.prefix && n.prefix.toLowerCase() === p) ||
              (n.name && n.name.toLowerCase() === p)
          )
          if (matchedNode && Array.isArray(matchedNode.modelIds)) {
            for (const mid of matchedNode.modelIds) {
              const mIdStr = typeof mid === 'string' ? mid.trim() : ''
              if (!mIdStr) continue
              if (allowedModelSet && !allowedModelSet.has(mIdStr.toLowerCase())) continue
              const key = `${canonicalP}::${mIdStr.toLowerCase()}`
              if (seenModelKeys.has(key)) continue
              seenModelKeys.add(key)
              const resolved = resolveOriginalLimits(canonicalP, mIdStr)
              rawModels.push({
                id: `${canonicalP}:${mIdStr}`,
                providerId: canonicalP,
                originalModelId: mIdStr,
                customName: mIdStr,
                isActive: true,
                isFree: true,
                contextWindow: resolved.contextWindow,
                maxInputTokens: resolved.maxInputTokens,
                maxOutputTokens: resolved.maxOutputTokens,
                origInputPrice: resolved.inputPrice,
                origCachePrice: resolved.cachePrice,
                origOutputPrice: resolved.outputPrice,
              } as CuratedModelItem)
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
          contextWindow: 0,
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
      const limitsList = Array.isArray(limitsRes?.limits) ? limitsRes.limits : []
      const limitByKey = new Map<string, ModelLimitPolicy>()
      for (const lim of limitsList) {
        const tid = (lim.targetId || '').toLowerCase()
        const pid = (lim.providerId || '').toLowerCase()
        if (lim.targetType === 'combo') {
          limitByKey.set(`combo::${tid}`, lim)
        } else {
          if (tid.includes('/')) {
            limitByKey.set(`model::${tid}`, lim)
          } else if (pid) {
            limitByKey.set(`model::${pid}/${tid}`, lim)
          }
          limitByKey.set(`model-raw::${tid}`, lim)
        }
      }
      const nextLimitDrafts: Record<string, DraftLimitPolicy> = {}
      models = rawModels.map((m) => {
        const k = `${m.providerId}::${m.originalModelId}`
        nextOrigCtx[k] = Number(m.contextWindow) > 0 ? Number(m.contextWindow) : 0
        nextCustomCtx[k] = ''
        const matchedLim =
          m.providerId === 'combo'
            ? limitByKey.get(`combo::${m.originalModelId.toLowerCase()}`)
            : limitByKey.get(`model::${m.providerId.toLowerCase()}/${m.originalModelId.toLowerCase()}`) ||
              limitByKey.get(`model-raw::${m.originalModelId.toLowerCase()}`) ||
              (m.customAlias ? limitByKey.get(`model-raw::${m.customAlias.toLowerCase()}`) : undefined)
        nextLimitDrafts[k] = {
          id: matchedLim?.id || '',
          totalTokenPoolM: Number(((matchedLim?.totalTokenPool || 0) / 1_000_000).toFixed(2)),
          consumedTokens: matchedLim?.consumedTokens || 0,
          rpmLimit: matchedLim?.rpmLimit || 0,
          tpmLimit: matchedLim?.tpmLimit || 0,
          resetWindow: matchedLim?.resetWindow || 'lifetime',
          onExhaustion: matchedLim?.onExhaustion || 'error',
          fallbackTarget: matchedLim?.fallbackTarget || '',
          customErrorMessage: matchedLim?.customErrorMessage || ERROR_STATUS_DEFAULTS['429'].message,
        }
        return {
          ...m,
          origInputPrice: Number(m.origInputPrice ?? m.inputPrice ?? 0) || 0,
          origCachePrice: Number(m.origCachePrice ?? m.cachePrice ?? 0) || 0,
          origOutputPrice: Number(m.origOutputPrice ?? m.outputPrice ?? 0) || 0,
          inputPrice: m.inputPrice ?? 0,
          cachePrice: m.cachePrice ?? 0,
          outputPrice: m.outputPrice ?? 0,
        }
      })
      origContextWindows = nextOrigCtx
      customContextInputs = nextCustomCtx
      limitDrafts = nextLimitDrafts
      if (limitsList.length > 0) {
        const first = limitsList[0]
        globalOnExhaustion = first.onExhaustion || 'error'
        const savedMsg = first.customErrorMessage?.trim() || ''
        const matchedCode = (['429', '402', '403', '503'] as ErrorStatusCode[]).find((code) => savedMsg.startsWith(code))
        globalErrorStatus = matchedCode || '429'
        globalCustomError = savedMsg || ERROR_STATUS_DEFAULTS[globalErrorStatus].message
        globalFallbackTarget = first.fallbackTarget || ''
      }
      const rawProviders = allowedProviders
        ? (res.providers || [])
            .filter((p) => allowedProviders!.has(p.toLowerCase()))
            .map((p) => nodeAliasMap.get(p.toLowerCase()) || p)
        : res.providers || []
      const provSet = new Set(rawProviders)
      if (allowedProviders) {
        for (const p of allowedProviders) {
          provSet.add(nodeAliasMap.get(p) || p)
        }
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
      providers = Array.from(provSet).filter((p) => p.toLowerCase() !== 'combo')
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to load model curation'
    } finally {
      loading = false
      hasLoaded = true
    }
  }

  $effect(() => {
    const websiteId = scope.selectedWebsiteId
    if (websiteId !== lastWebsiteId) {
      lastWebsiteId = websiteId
      hasLoaded = false
    }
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
      const draft = limitDrafts[key]
      const limitPayload: Partial<ModelLimitPolicy> = {
        ...(draft?.id && !draft.id.startsWith('pipe::') ? { id: draft.id } : {}),
        targetType: item.providerId === 'combo' ? 'combo' : 'model',
        targetId: item.providerId === 'combo' ? item.originalModelId : `${item.providerId}/${item.originalModelId}`,
        targetName: item.customName || item.displayName || item.originalModelId,
        providerId: item.providerId,
        totalTokenPool: Math.floor((Number(draft?.totalTokenPoolM) || 0) * 1_000_000),
        rpmLimit: Number(draft?.rpmLimit) || 0,
        tpmLimit: Number(draft?.tpmLimit) || 0,
        resetWindow: draft?.resetWindow || 'lifetime',
        onExhaustion: draft?.onExhaustion || 'error',
        fallbackTarget: draft?.fallbackTarget || '',
        customErrorMessage: draft?.customErrorMessage || ERROR_STATUS_DEFAULTS['429'].message,
        isActive: item.isActive,
        ...(scope.selectedWebsiteId !== 'all' ? { userId: scope.selectedWebsiteId } : {}),
      }
      const nextOffers = { ...offerMessages }
      const trimmedOffer = (offerMessages[key] || '').trim()
      if (trimmedOffer) {
        nextOffers[key] = trimmedOffer
      } else {
        delete nextOffers[key]
      }
      offerMessages = nextOffers
      const [, savedLimitRes] = await Promise.all([
        api.postModelCuration({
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
        }),
        api.saveLimit(limitPayload),
        api.updateSettings({ modelOffers: nextOffers }).catch(() => null),
      ])
      if (savedLimitRes?.limit?.id && limitDrafts[key]) {
        limitDrafts[key].id = savedLimitRes.limit.id
      }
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

  async function applyGlobalExhaustion() {
    if (models.length === 0) return
    if (globalOnExhaustion === 'fallback' && !globalFallbackTarget.trim()) {
      showGlobalStatus('Enter a Fallback Target model or combo ID', 'err')
      return
    }
    applyingGlobalExhaustion = true
    const customMsg = globalCustomError.trim() || ERROR_STATUS_DEFAULTS[globalErrorStatus].message
    const fallback = globalFallbackTarget.trim()
    try {
      const results = await Promise.all(
        models.map((m) => {
          const key = `${m.providerId}::${m.originalModelId}`
          const draft = limitDrafts[key]
          return api.saveLimit({
            ...(draft?.id && !draft.id.startsWith('pipe::') ? { id: draft.id } : {}),
            targetType: m.providerId === 'combo' ? 'combo' : 'model',
            targetId: m.providerId === 'combo' ? m.originalModelId : `${m.providerId}/${m.originalModelId}`,
            targetName: m.customName || m.displayName || m.originalModelId,
            providerId: m.providerId,
            totalTokenPool: Math.floor((Number(draft?.totalTokenPoolM) || 0) * 1_000_000),
            rpmLimit: Number(draft?.rpmLimit) || 0,
            tpmLimit: Number(draft?.tpmLimit) || 0,
            resetWindow: draft?.resetWindow || 'lifetime',
            onExhaustion: globalOnExhaustion,
            fallbackTarget: fallback,
            customErrorMessage: customMsg,
            isActive: m.isActive,
            ...(scope.selectedWebsiteId !== 'all' ? { userId: scope.selectedWebsiteId } : {}),
          })
        })
      )
      models.forEach((m, idx) => {
        const key = `${m.providerId}::${m.originalModelId}`
        const draft = limitDrafts[key]
        if (draft) {
          draft.onExhaustion = globalOnExhaustion
          draft.fallbackTarget = fallback
          draft.customErrorMessage = customMsg
          if (results[idx]?.limit?.id) {
            draft.id = results[idx].limit.id
          }
        }
      })
      showGlobalStatus(`Updated On Exhaustion for ${models.length} models`, 'ok')
    } catch (err) {
      showGlobalStatus(err instanceof Error ? err.message : 'Failed to update On Exhaustion', 'err')
    } finally {
      applyingGlobalExhaustion = false
    }
  }

  async function runLiveTest(item: CurationModelItem) {
    const key = `${item.providerId}::${item.originalModelId}`
    testingKey = key
    const started = performance.now()
    try {
      const targetModel =
        item.providerId === 'combo' ? item.originalModelId : `${item.providerId}/${item.originalModelId}`
      const res = await api.testModel(targetModel, undefined, getDefaultTestButtonMessage())
      const latencyMs =
        typeof res?.latencyMs === 'number' ? res.latencyMs : Math.round(performance.now() - started)
      if (!res?.ok) {
        testResults[key] = {
          ok: false,
          latencyMs,
          error: res?.error || res?.note || 'Test failed',
        }
      } else {
        testResults[key] = {
          ok: true,
          response: res?.response || res?.note || '(empty response)',
          latencyMs,
        }
      }
    } catch (err) {
      testResults[key] = {
        ok: false,
        latencyMs: Math.round(performance.now() - started),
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
        aria-expanded={openGlobalDropdown === 'exhaustion'}
        onclick={() => (openGlobalDropdown = openGlobalDropdown === 'exhaustion' ? null : 'exhaustion')}
        class="h-9 w-full md:w-44 inline-flex items-center justify-between gap-2 rounded-lg border {openGlobalDropdown === 'exhaustion' ? 'border-purple-500 bg-zinc-800/80' : 'border-zinc-800/80 bg-zinc-900/90 hover:bg-zinc-900'} px-3 text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
      >
        <span class="truncate">{EXHAUSTION_LABELS[globalOnExhaustion]}</span>
        <span
          class="material-symbols-outlined text-zinc-400 transition-transform duration-150 {openGlobalDropdown === 'exhaustion' ? 'rotate-180' : ''}"
          style="font-size: 15px; line-height: 1;"
        >expand_more</span>
      </button>
      {#if openGlobalDropdown === 'exhaustion'}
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
                openGlobalDropdown = null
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
          aria-expanded={openGlobalDropdown === 'errorStatus'}
          onclick={() => (openGlobalDropdown = openGlobalDropdown === 'errorStatus' ? null : 'errorStatus')}
          class="h-9 w-full md:w-52 inline-flex items-center justify-between gap-2 rounded-lg border {openGlobalDropdown === 'errorStatus' ? 'border-purple-500 bg-zinc-800/80' : 'border-zinc-800/80 bg-zinc-900/90 hover:bg-zinc-900'} px-3 text-xs font-medium text-zinc-200 transition-colors cursor-pointer"
        >
          <span class="truncate">{ERROR_STATUS_DEFAULTS[globalErrorStatus].label}</span>
          <span
            class="material-symbols-outlined text-zinc-400 transition-transform duration-150 {openGlobalDropdown === 'errorStatus' ? 'rotate-180' : ''}"
            style="font-size: 15px; line-height: 1;"
          >expand_more</span>
        </button>
        {#if openGlobalDropdown === 'errorStatus'}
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
                  openGlobalDropdown = null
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
        class="h-9 flex-1 min-w-0 rounded-lg border border-zinc-800/80 bg-zinc-900/90 px-3 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:ring-0 focus:border-zinc-400/30 transition-colors"
      />
    {:else}
      <input
        type="text"
        bind:value={globalFallbackTarget}
        placeholder="Silent fallback target (e.g. gpt-4o-mini or combo ID)"
        class="h-9 flex-1 min-w-0 rounded-lg border border-zinc-800/80 bg-zinc-900/90 px-3 text-xs font-mono text-zinc-100 placeholder-zinc-500 focus:outline-none focus:ring-0 focus:border-zinc-400/30 transition-colors"
      />
    {/if}

    <button
      type="button"
      onclick={applyGlobalExhaustion}
      disabled={applyingGlobalExhaustion || models.length === 0}
      class="h-9 px-3.5 rounded-lg text-xs font-semibold bg-purple-600 text-white hover:bg-purple-500 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0 inline-flex items-center justify-center gap-1.5"
    >
      <Save class="w-3.5 h-3.5" />
      <span>{applyingGlobalExhaustion ? 'Updating...' : 'Apply to All'}</span>
    </button>
  </div>

  {#if globalExhaustionStatus}
    <div
      class="rounded-lg border px-3 py-2 text-xs font-medium flex items-center gap-2 {globalExhaustionStatus.kind === 'err'
        ? 'border-red-500/40 bg-red-950/60 text-red-200'
        : 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'}"
    >
      {#if globalExhaustionStatus.kind === 'err'}
        <AlertCircle class="w-3.5 h-3.5 text-red-400 shrink-0" />
      {:else}
        <Check class="w-3.5 h-3.5 text-emerald-400 shrink-0" />
      {/if}
      <span>{globalExhaustionStatus.text}</span>
    </div>
  {/if}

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

        <!-- Combos Tab -->
        <button
          type="button"
          onclick={() => {
            selectedProvider = 'combo'
            page = 1
          }}
          class="flex-shrink-0 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-mono font-medium transition-all cursor-pointer {selectedProvider === 'combo'
            ? 'bg-purple-600 text-white shadow-xs ring-1 ring-purple-500 font-bold'
            : 'border border-zinc-800 bg-zinc-900/80 text-zinc-300 hover:text-white hover:border-zinc-700 hover:bg-zinc-850'}"
          title="Filter by Combos"
        >
          <span class="w-2 h-2 rounded-full {models.some((m) => m.providerId === 'combo') ? 'bg-emerald-400' : 'bg-zinc-500'}"></span>
          <span class="font-semibold uppercase tracking-wide">Combos</span>
          <span class="px-1.5 py-0.2 rounded-full text-[10px] font-bold {selectedProvider === 'combo' ? 'bg-purple-700 text-white' : 'bg-zinc-800 text-zinc-400'}">
            {models.filter((m) => m.providerId === 'combo').length}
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
          class="w-full h-8.5 pl-9 pr-3 rounded-lg border border-zinc-800 bg-zinc-900/90 text-xs font-mono text-zinc-200 placeholder:text-zinc-600 focus:border-zinc-400/30 focus:outline-none focus:ring-0 transition-all"
        />
      </div>

      <div class="flex items-center gap-2 w-full sm:w-auto shrink-0">
        <!-- Provider filter -->
        <select
          bind:value={selectedProvider}
          class="h-8.5 px-3 rounded-lg border border-zinc-800 bg-zinc-900/90 text-xs font-mono text-zinc-300 focus:border-zinc-400/30 focus:outline-none cursor-pointer"
        >
          <option value="all">All Providers ({models.length})</option>
          {#each providers as p}
            <option value={p}>{p}</option>
          {/each}
        </select>

        <!-- Status filter -->
        <select
          bind:value={statusFilter}
          class="h-8.5 px-3 rounded-lg border border-zinc-800 bg-zinc-900/90 text-xs font-mono text-zinc-300 focus:border-zinc-400/30 focus:outline-none cursor-pointer"
        >
          <option value="all">All Status</option>
          <option value="active">Active ({activeCount})</option>
          <option value="inactive">Inactive ({models.length - activeCount})</option>
        </select>

        <!-- Free / Paid filter -->
        <select
          bind:value={pricingFilter}
          class="h-8.5 px-3 rounded-lg border border-zinc-800 bg-zinc-900/90 text-xs font-mono text-zinc-300 focus:border-zinc-400/30 focus:outline-none cursor-pointer"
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
  {#if loading && !hasLoaded}
    <div class="space-y-3" role="status" aria-label="Loading pipe models">
      {#each Array(4) as _, idx (idx)}
        <div class="bg-surface border border-border-subtle rounded-[14px] p-4 space-y-3">
          <div class="flex items-center justify-between gap-3">
            <div class="flex items-center gap-2.5">
              <Skeleton class="h-4 w-44" rounded="sm" />
              <Skeleton class="h-3.5 w-20" rounded="sm" />
              <Skeleton class="h-4 w-12" rounded="full" />
            </div>
            <div class="flex items-center gap-2">
              <Skeleton class="h-7 w-16" rounded="md" />
              <Skeleton class="h-7 w-16" rounded="md" />
            </div>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
            <Skeleton class="h-9 w-full" rounded="md" />
            <Skeleton class="h-9 w-full" rounded="md" />
            <Skeleton class="h-9 w-full" rounded="md" />
          </div>
        </div>
      {/each}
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
        {@const limitDraft = limitDrafts[key]}
        <div
          class="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-4 transition-all duration-150 hover:border-zinc-700/80 shadow-sm"
        >
          <!-- Top Row: Title, Provider, FREE badge, Save Button -->
          <div class="flex items-center justify-between gap-3">
            <div class="flex items-center gap-2.5 min-w-0 flex-wrap">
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

              {#if offerMessages[key]?.trim()}
                <span class="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                  {offerMessages[key]}
                </span>
              {/if}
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
                    class="w-full bg-zinc-900/90 border border-zinc-800 focus:outline-none focus:ring-0 focus:border-zinc-400/30 rounded px-2.5 py-1 text-xs font-mono text-zinc-200 placeholder:text-zinc-600"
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
                    class="w-full bg-zinc-900/90 border border-zinc-800 focus:outline-none focus:ring-0 focus:border-zinc-400/30 rounded px-2.5 py-1 text-xs font-mono text-zinc-200 placeholder:text-zinc-600"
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
                  {#if (origContextWindows[key] || item.contextWindow || 0) > 0}
                    <div
                      class="text-xs font-mono text-zinc-400 truncate py-1"
                      title={`Inherited / ${(origContextWindows[key] || item.contextWindow || 0).toLocaleString()}`}
                    >
                      Inherited / {(origContextWindows[key] || item.contextWindow || 0).toLocaleString()}
                    </div>
                  {:else}
                    <div class="text-xs font-mono text-zinc-500 italic truncate py-1" title="not found">
                      not found
                    </div>
                  {/if}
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
                    class="w-full bg-zinc-900/90 border border-zinc-800 focus:outline-none focus:ring-0 focus:border-zinc-400/30 rounded px-2.5 py-1 text-xs font-mono text-zinc-200 placeholder:text-zinc-600"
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
                    class="w-full bg-zinc-900/90 border border-zinc-800 focus:outline-none focus:ring-0 focus:border-zinc-400/30 rounded px-2.5 py-1 text-xs font-mono text-zinc-200 placeholder:text-zinc-600"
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
                    class="w-full bg-zinc-900/90 border border-zinc-800 focus:outline-none focus:ring-0 focus:border-zinc-400/30 rounded px-2.5 py-1 text-xs font-mono text-zinc-200 placeholder:text-zinc-600"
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
                    class="w-full bg-zinc-900/90 border border-zinc-800 focus:outline-none focus:ring-0 focus:border-zinc-400/30 rounded px-2.5 py-1 text-xs font-mono text-zinc-200 placeholder:text-zinc-600"
                  />
                </div>
              </div>
            </div>
          </div>

          <!-- Compact Limit Policy Section -->
          {#if limitDraft}
            {@const poolTokens = Math.floor((Number(limitDraft.totalTokenPoolM) || 0) * 1_000_000)}
            {@const usagePct = poolTokens > 0 ? Math.min(100, Math.round((limitDraft.consumedTokens / poolTokens) * 100)) : 0}
            <div class="mt-3 pt-3 border-t border-zinc-800/50 space-y-2">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="flex items-center gap-1.5 text-xs font-medium text-zinc-300">
                  <Wallet class="w-3.5 h-3.5 text-purple-400" />
                  <span>Limit Policy</span>
                </div>
                <div class="flex items-center gap-2 text-[11px] font-mono text-zinc-400">
                  <span class="inline-flex items-center gap-1">
                    <TrendingUp class="w-3 h-3 text-amber-400" />
                    Consumed: <strong class="text-zinc-200">{formatTokens(limitDraft.consumedTokens)}</strong>
                  </span>
                  {#if poolTokens > 0}
                    <span class="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[10px] font-semibold {usagePct >= 90 ? 'text-red-400' : usagePct >= 75 ? 'text-amber-400' : 'text-emerald-400'}">
                      {usagePct}%
                    </span>
                  {/if}
                </div>
              </div>

              <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                <div>
                  <div class="flex items-center gap-1 text-[9px] font-mono font-medium text-zinc-400 tracking-wider mb-1">
                    <Wallet class="w-3 h-3 text-purple-400" />
                    <span>TOKEN POOL (M)</span>
                  </div>
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    bind:value={limitDraft.totalTokenPoolM}
                    placeholder="0 = Unlimited"
                    class="w-full bg-zinc-900/90 border border-zinc-800 focus:outline-none focus:ring-0 focus:border-zinc-400/30 rounded px-2 py-1 text-xs font-mono text-zinc-200 placeholder:text-zinc-600"
                  />
                </div>

                <div>
                  <div class="flex items-center gap-1 text-[9px] font-mono font-medium text-zinc-400 tracking-wider mb-1">
                    <Zap class="w-3 h-3 text-purple-400" />
                    <span>RPM LIMIT</span>
                  </div>
                  <input
                    type="number"
                    min="0"
                    bind:value={limitDraft.rpmLimit}
                    placeholder="0 = Unlimited"
                    class="w-full bg-zinc-900/90 border border-zinc-800 focus:outline-none focus:ring-0 focus:border-zinc-400/30 rounded px-2 py-1 text-xs font-mono text-zinc-200 placeholder:text-zinc-600"
                  />
                </div>

                <div>
                  <div class="flex items-center gap-1 text-[9px] font-mono font-medium text-zinc-400 tracking-wider mb-1">
                    <Zap class="w-3 h-3 text-amber-400" />
                    <span>TPM LIMIT</span>
                  </div>
                  <input
                    type="number"
                    min="0"
                    bind:value={limitDraft.tpmLimit}
                    placeholder="0 = Unlimited"
                    class="w-full bg-zinc-900/90 border border-zinc-800 focus:outline-none focus:ring-0 focus:border-zinc-400/30 rounded px-2 py-1 text-xs font-mono text-zinc-200 placeholder:text-zinc-600"
                  />
                </div>

                <div>
                  <div class="flex items-center gap-1 text-[9px] font-mono font-medium text-zinc-400 tracking-wider mb-1">
                    <Clock class="w-3 h-3 text-blue-400" />
                    <span>RESET WINDOW</span>
                  </div>
                  <select
                    bind:value={limitDraft.resetWindow}
                    class="w-full bg-zinc-900/90 border border-zinc-800 focus:outline-none focus:ring-0 focus:border-zinc-400/30 rounded px-2 py-1 text-xs font-mono text-zinc-200 cursor-pointer"
                  >
                    {#each Object.entries(RESET_LABELS) as [val, label] (val)}
                      <option value={val}>{label}</option>
                    {/each}
                  </select>
                </div>

                <div>
                  <div class="flex items-center gap-1 text-[9px] font-mono font-medium text-zinc-400 tracking-wider mb-1">
                    <ShieldAlert class="w-3 h-3 text-red-400" />
                    <span>ON EXHAUSTION</span>
                  </div>
                  <select
                    bind:value={limitDraft.onExhaustion}
                    class="w-full bg-zinc-900/90 border border-zinc-800 focus:outline-none focus:ring-0 focus:border-zinc-400/30 rounded px-2 py-1 text-xs font-mono text-zinc-200 cursor-pointer"
                  >
                    {#each Object.entries(EXHAUSTION_LABELS) as [val, label] (val)}
                      <option value={val}>{label}</option>
                    {/each}
                  </select>
                </div>

                <div>
                  {#if limitDraft.onExhaustion === 'fallback'}
                    <div class="flex items-center gap-1 text-[9px] font-mono font-medium text-purple-400 tracking-wider mb-1">
                      <span>FALLBACK TARGET</span>
                    </div>
                    <input
                      type="text"
                      bind:value={limitDraft.fallbackTarget}
                      placeholder="e.g. gpt-4o-mini or combo"
                      class="w-full bg-zinc-900/90 border border-zinc-800 focus:outline-none focus:ring-0 focus:border-zinc-400/30 rounded px-2 py-1 text-xs font-mono text-zinc-200 placeholder:text-zinc-600"
                    />
                  {:else}
                    <div class="flex items-center gap-1 text-[9px] font-mono font-medium text-zinc-400 tracking-wider mb-1">
                      <span>ERROR MESSAGE</span>
                    </div>
                    <input
                      type="text"
                      bind:value={limitDraft.customErrorMessage}
                      placeholder="Custom error message..."
                      class="w-full bg-zinc-900/90 border border-zinc-800 focus:outline-none focus:ring-0 focus:border-zinc-400/30 rounded px-2 py-1 text-xs font-mono text-zinc-200 placeholder:text-zinc-600"
                    />
                  {/if}
                </div>
              </div>
            </div>
          {/if}

          <!-- Offer / Promotional Message -->
          <div class="mt-3 pt-3 border-t border-zinc-800/50 flex flex-col sm:flex-row sm:items-center gap-2">
            <label
              for={`offer-${key}`}
              class="shrink-0 text-[10px] font-mono font-semibold uppercase tracking-wider text-amber-400/90"
            >
              Offer Message
            </label>
            <input
              id={`offer-${key}`}
              type="text"
              bind:value={offerMessages[key]}
              placeholder="Promotional or offer message (e.g. 50% OFF, Free this week...)"
              class="flex-1 bg-zinc-900/90 border border-zinc-800 focus:outline-none focus:ring-0 focus:border-zinc-400/30 rounded px-2.5 py-1 text-xs font-mono text-zinc-200 placeholder:text-zinc-600"
            />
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
