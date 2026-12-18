<script lang="ts">
  import { onMount } from 'svelte'
  import CustomSelect from '../lib/ui/CustomSelect.svelte'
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
    ChevronsUpDown,
    ChevronsDownUp,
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
  let hasProjectScope = $state(false)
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
  let customMaxInputInputs = $state<Record<string, string>>({})
  let customCacheContextInputs = $state<Record<string, string>>({})
  let customMaxOutputInputs = $state<Record<string, string>>({})
  let expandedKeys = $state<Record<string, boolean>>({})

  function toggleExpanded(key: string) {
    expandedKeys = { ...expandedKeys, [key]: !expandedKeys[key] }
  }

  function handleTileHeaderClick(e: MouseEvent, key: string) {
    const target = e.target as HTMLElement | null
    if (target?.closest('button, a, input, select, textarea, [role="button"]')) {
      return
    }
    toggleExpanded(key)
  }
  let offerMessages = $state<Record<string, string>>({})

  // Limit Bank state merged into PipeModelsView
  type ErrorStatusCode =
    | '400'
    | '401'
    | '402'
    | '403'
    | '404'
    | '408'
    | '422'
    | '429'
    | '500'
    | '502'
    | '503'
    | '504'
  const ERROR_STATUS_DEFAULTS: Record<ErrorStatusCode, { label: string; message: string }> = {
    '400': {
      label: '400 Bad Request',
      message: '400 Bad Request (CheapRouter): Invalid request payload or unsupported parameters. Please check your request format.',
    },
    '401': {
      label: '401 Unauthorized',
      message: '401 Unauthorized (CheapRouter): Missing or invalid CheapRouter API key. Please verify your credentials.',
    },
    '402': {
      label: '402 Payment Required',
      message: '402 Payment Required (CheapRouter): Insufficient CheapRouter token balance. Please refill your quota to continue.',
    },
    '403': {
      label: '403 Forbidden',
      message: '403 Forbidden (CheapRouter): Access denied by CheapRouter policy. This model or quota is restricted for your plan.',
    },
    '404': {
      label: '404 Not Found',
      message: '404 Not Found (CheapRouter): Requested model or endpoint was not found on CheapRouter.',
    },
    '408': {
      label: '408 Request Timeout',
      message: '408 Request Timeout (CheapRouter): Request timed out while waiting for CheapRouter upstream processing.',
    },
    '422': {
      label: '422 Unprocessable Entity',
      message: '422 Unprocessable Entity (CheapRouter): Request parameters could not be processed by the selected model.',
    },
    '429': {
      label: '429 Too Many Requests',
      message: '429 Too Many Requests (CheapRouter): Rate limit or token pool exhausted on CheapRouter. Please retry shortly or upgrade your plan.',
    },
    '500': {
      label: '500 Internal Server Error',
      message: '500 Internal Server Error (CheapRouter): An unexpected error occurred inside CheapRouter. Please try again.',
    },
    '502': {
      label: '502 Bad Gateway',
      message: '502 Bad Gateway (CheapRouter): CheapRouter received an invalid response from the upstream provider.',
    },
    '503': {
      label: '503 Service Unavailable',
      message: '503 Service Unavailable (CheapRouter): Upstream model capacity is temporarily unavailable on CheapRouter. Please retry soon.',
    },
    '504': {
      label: '504 Gateway Timeout',
      message: '504 Gateway Timeout (CheapRouter): Upstream provider did not respond in time via CheapRouter.',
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
    totalTokenPoolM: number | ''
    consumedTokens: number
    rpmLimit: number | ''
    tpmLimit: number
    resetWindow: 'lifetime' | 'monthly' | 'weekly' | 'daily'
    onExhaustion: 'error' | 'fallback'
    fallbackTarget: string
    customErrorMessage: string
  }

  let limitDrafts = $state<Record<string, DraftLimitPolicy>>({})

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
        priceLabel?: string
        quotaMultiplier?: number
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
            priceLabel: prev.priceLabel || incoming.priceLabel,
            quotaMultiplier: prev.quotaMultiplier || incoming.quotaMultiplier,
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
      const pid = scope.selectedWebsiteId
      let allowedCombos: Set<string> | null = null
      let allowedProviders: Set<string> | null = null
      let projectModelsMap: Map<string, Set<string>> | null = null
      const nodeAliasMap = new Map<string, string>()
      const settingsObj = (settingsRes && typeof settingsRes === 'object' ? settingsRes : {}) as Record<string, unknown>
      if (pid && pid !== 'all') {
        try {
          const fromSettings = settingsObj[`projectCombos_${pid}`]
          const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(`cheaprouter_project_combos_${pid}`) : null
          const list: unknown = Array.isArray(fromSettings) ? fromSettings : raw !== null ? JSON.parse(raw) : null
          if (Array.isArray(list)) {
            allowedCombos = new Set(list.map((s) => String(s)))
            if (typeof localStorage !== 'undefined' && Array.isArray(fromSettings)) {
              try {
                localStorage.setItem(`cheaprouter_project_combos_${pid}`, JSON.stringify(list))
              } catch {}
            }
          }
        } catch {
          allowedCombos = null
        }
        try {
          const fromSettingsProv = settingsObj[`projectProviders_${pid}`]
          const rawProv = typeof localStorage !== 'undefined' ? localStorage.getItem(`cheaprouter_project_providers_${pid}`) : null
          const provList: unknown = Array.isArray(fromSettingsProv) ? fromSettingsProv : rawProv !== null ? JSON.parse(rawProv) : null
          if (Array.isArray(provList)) {
            if (typeof localStorage !== 'undefined' && Array.isArray(fromSettingsProv)) {
              try {
                localStorage.setItem(`cheaprouter_project_providers_${pid}`, JSON.stringify(provList))
              } catch {}
            }
            allowedProviders = new Set(provList.map((s) => String(s).toLowerCase()))
            for (const n of customNodesList) {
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
        } catch {
          allowedProviders = null
        }
        try {
          const fromSettingsModels = settingsObj[`projectModels_${pid}`]
          const rawModels = typeof localStorage !== 'undefined' ? localStorage.getItem(`cheaprouter_project_models_${pid}`) : null
          const parsed =
            fromSettingsModels && typeof fromSettingsModels === 'object' && !Array.isArray(fromSettingsModels)
              ? fromSettingsModels
              : rawModels
                ? JSON.parse(rawModels)
                : null
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            if (
              typeof localStorage !== 'undefined' &&
              fromSettingsModels &&
              typeof fromSettingsModels === 'object' &&
              !Array.isArray(fromSettingsModels)
            ) {
              try {
                localStorage.setItem(`cheaprouter_project_models_${pid}`, JSON.stringify(parsed))
              } catch {}
            }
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
        } catch {
          projectModelsMap = null
        }
      }
      const activeConns = (Array.isArray(connectionsList) ? connectionsList : []).filter((c) => {
        if (!c?.isActive) return false
        if (!allowedProviders) return true
        const cp = String(c.provider || '').toLowerCase()
        return allowedProviders.has(cp) || allowedProviders.has(nodeAliasMap.get(cp) || '')
      })
      const nodesToProbe = customNodesList.filter((n) => {
        if (!n?.baseUrl) return false
        if (!allowedProviders) return true
        const nid = String(n.id || '').toLowerCase()
        const nprefix = String(n.prefix || '').toLowerCase()
        const nname = String(n.name || '').toLowerCase()
        return allowedProviders.has(nid) || allowedProviders.has(nprefix) || allowedProviders.has(nname)
      })
      const [connProbeResults, nodeProbeResults] = await Promise.all([
        Promise.allSettled(
          activeConns.map(async (conn) => ({
            provider: conn.provider,
            res: await api.getConnectionModels(conn.id),
          }))
        ),
        Promise.allSettled(
          nodesToProbe.map(async (n) => ({
              provider: n.prefix || n.id || n.name,
              res: await api.discoverProviderNodeModels({
                baseUrl: n.baseUrl,
                apiKey: n.apiKey || '',
                providerId: n.id,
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
            parsePrice(pricing.promptTextTokens, true) ||
            parsePrice(pricing.input_per_1m, false) ||
            parsePrice(pricing.input, false)
          const cacheP =
            Number(m.cachePrice || 0) ||
            parsePrice(pricing.input_cache_read, true) ||
            parsePrice(pricing.cache_read, true) ||
            parsePrice(pricing.promptCachedTokens, true) ||
            parsePrice(pricing.cache_per_1m, false) ||
            parsePrice(pricing.cache, false)
          const outP =
            Number(m.outputPrice || 0) ||
            parsePrice(pricing.completion, true) ||
            parsePrice(pricing.completionTextTokens, true) ||
            parsePrice(pricing.output_per_1m, false) ||
            parsePrice(pricing.output, false)
          const priceLabel =
            typeof m.priceLabel === 'string' && m.priceLabel.trim()
              ? m.priceLabel.trim()
              : typeof m.price_label === 'string' && m.price_label.trim()
                ? m.price_label.trim()
                : undefined
          const quotaMultiplier = Number(m.quotaMultiplier || m.quota_multiplier || 0) || 0
          mergeMeta(customMetaByKey, pName, mid, {
            contextWindow: ctx,
            maxInputTokens: ctx,
            maxOutputTokens: maxOut,
            inputPrice: inP,
            cachePrice: cacheP,
            outputPrice: outP,
            priceLabel,
            quotaMultiplier,
          })
          if (Array.isArray(m.aliases)) {
            for (const alias of m.aliases) {
              if (typeof alias === 'string' && alias.trim()) {
                mergeMeta(customMetaByKey, pName, alias.trim(), {
                  contextWindow: ctx,
                  maxInputTokens: ctx,
                  maxOutputTokens: maxOut,
                  inputPrice: inP,
                  cachePrice: cacheP,
                  outputPrice: outP,
                  priceLabel,
                  quotaMultiplier,
                })
              }
            }
          }
        }
      }
      for (const settled of nodeProbeResults) {
        if (settled.status !== 'fulfilled') continue
        const pName = settled.value.provider || ''
        for (const d of settled.value.res?.modelDetails || []) {
          const info = {
            contextWindow: Number(d.contextWindow) || 0,
            maxInputTokens: Number(d.contextWindow) || 0,
            maxOutputTokens: Number(d.maxOutput) || 0,
            inputPrice: Number(d.inputPrice) || 0,
            cachePrice: Number(d.cachePrice) || 0,
            outputPrice: Number(d.outputPrice) || 0,
            priceLabel: d.priceLabel,
            quotaMultiplier: d.quotaMultiplier,
          }
          mergeMeta(customMetaByKey, pName, d.id || '', info)
          if (Array.isArray(d.aliases)) {
            for (const alias of d.aliases) {
              if (typeof alias === 'string' && alias.trim()) {
                mergeMeta(customMetaByKey, pName, alias.trim(), info)
              }
            }
          }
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
        const priceLabel = customHit?.priceLabel
        const quotaMultiplier = customHit?.quotaMultiplier
        return { contextWindow, maxInputTokens, maxOutputTokens, inputPrice, cachePrice, outputPrice, priceLabel, quotaMultiplier }
      }
      const savedOffers = (settingsRes as Record<string, unknown> | null)?.modelOffers
      if (savedOffers && typeof savedOffers === 'object' && !Array.isArray(savedOffers)) {
        offerMessages = { ...(savedOffers as Record<string, string>) }
      }
      const customNodes = customNodesList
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
            priceLabel: m.priceLabel || resolved.priceLabel,
            quotaMultiplier: m.quotaMultiplier || resolved.quotaMultiplier,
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
          const byCanonical = getModelsByProviderId(canonicalP)
          const catModels = byCanonical.length > 0 ? byCanonical : getModelsByProviderId(p)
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
              customAlias: `${canonicalP}/${cm.id}`,
              isActive: true,
              isFree: true,
              contextWindow: resolved.contextWindow,
              maxInputTokens: resolved.maxInputTokens,
              maxOutputTokens: resolved.maxOutputTokens,
              customContextWindow: resolved.contextWindow,
              customMaxInputTokens: resolved.maxInputTokens,
              customCacheContext: resolved.contextWindow,
              customMaxOutputTokens: resolved.maxOutputTokens,
              origInputPrice: resolved.inputPrice,
              origCachePrice: resolved.cachePrice,
              origOutputPrice: resolved.outputPrice,
              priceLabel: resolved.priceLabel,
              quotaMultiplier: resolved.quotaMultiplier,
            } as CurationModelItem)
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
                customAlias: `${canonicalP}/${mIdStr}`,
                isActive: true,
                isFree: true,
                contextWindow: resolved.contextWindow,
                maxInputTokens: resolved.maxInputTokens,
                maxOutputTokens: resolved.maxOutputTokens,
                customContextWindow: resolved.contextWindow,
                customMaxInputTokens: resolved.maxInputTokens,
                customCacheContext: resolved.contextWindow,
                customMaxOutputTokens: resolved.maxOutputTokens,
                origInputPrice: resolved.inputPrice,
                origCachePrice: resolved.cachePrice,
                origOutputPrice: resolved.outputPrice,
                priceLabel: resolved.priceLabel,
                quotaMultiplier: resolved.quotaMultiplier,
              } as CurationModelItem)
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
          customName: c.name,
          customAlias: c.name,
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
      const dedupedMap = new Map<string, CurationModelItem>()
      for (const m of rawModels) {
        const dk = `${(m.providerId || '').toLowerCase()}::${(m.originalModelId || '').toLowerCase()}`
        const existing = dedupedMap.get(dk)
        if (!existing) {
          dedupedMap.set(dk, m)
        } else {
          const existingScore =
            (Number(existing.inputPrice) > 0 ? 1 : 0) +
            (Number(existing.outputPrice) > 0 ? 1 : 0) +
            (Number(existing.customContextWindow) > 0 ? 1 : 0) +
            (existing.customAlias ? 1 : 0)
          const nextScore =
            (Number(m.inputPrice) > 0 ? 1 : 0) +
            (Number(m.outputPrice) > 0 ? 1 : 0) +
            (Number(m.customContextWindow) > 0 ? 1 : 0) +
            (m.customAlias ? 1 : 0)
          if (nextScore >= existingScore) {
            dedupedMap.set(dk, m)
          }
        }
      }
      const dedupedModels = Array.from(dedupedMap.values())
      const nextOrigCtx: Record<string, number> = {}
      const nextCustomCtx: Record<string, string> = {}
      const nextCustomMaxIn: Record<string, string> = {}
      const nextCustomCacheCtx: Record<string, string> = {}
      const nextCustomMaxOut: Record<string, string> = {}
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
      models = dedupedModels.map((m) => {
        const k = `${m.providerId}::${m.originalModelId}`
        const origCtx =
          Number(m.origContextWindow ?? m.contextWindow) > 0
            ? Number(m.origContextWindow ?? m.contextWindow)
            : 0
        nextOrigCtx[k] = origCtx
        const resolvedCustomName = (m.customName || '').trim() || (m.displayName || '').trim() || m.originalModelId
        const defaultAlias = m.providerId === 'combo' ? m.originalModelId : `${m.providerId}/${m.originalModelId}`
        const resolvedCustomAlias = (m.customAlias || '').trim() || defaultAlias
        const resolvedCustomCtx = Number(m.customContextWindow) > 0 ? Number(m.customContextWindow) : origCtx
        const resolvedCustomMaxIn = Number(m.customMaxInputTokens) > 0 ? Number(m.customMaxInputTokens) : (Number(m.maxInputTokens) || 0)
        const origCache = Number(m.maxCacheTokens) > 0 ? Number(m.maxCacheTokens) : origCtx
        const resolvedCustomCacheCtx = Number(m.customCacheContext) > 0 ? Number(m.customCacheContext) : origCache
        const resolvedCustomMaxOut = Number(m.customMaxOutputTokens) > 0 ? Number(m.customMaxOutputTokens) : (Number(m.maxOutputTokens) || 0)

        nextCustomCtx[k] = resolvedCustomCtx > 0 ? String(resolvedCustomCtx) : ''
        nextCustomMaxIn[k] = resolvedCustomMaxIn > 0 ? String(resolvedCustomMaxIn) : ''
        nextCustomCacheCtx[k] = resolvedCustomCacheCtx > 0 ? String(resolvedCustomCacheCtx) : ''
        nextCustomMaxOut[k] = resolvedCustomMaxOut > 0 ? String(resolvedCustomMaxOut) : ''
        const matchedLim =
          m.providerId === 'combo'
            ? limitByKey.get(`combo::${m.originalModelId.toLowerCase()}`)
            : limitByKey.get(`model::${m.providerId.toLowerCase()}/${m.originalModelId.toLowerCase()}`) ||
              limitByKey.get(`model-raw::${m.originalModelId.toLowerCase()}`) ||
              (m.customAlias ? limitByKey.get(`model-raw::${m.customAlias.toLowerCase()}`) : undefined)
        nextLimitDrafts[k] = {
          id: matchedLim?.id || '',
          totalTokenPoolM:
            matchedLim?.totalTokenPool && matchedLim.totalTokenPool > 0
              ? Number((matchedLim.totalTokenPool / 1_000_000).toFixed(2))
              : '',
          consumedTokens: matchedLim?.consumedTokens || 0,
          rpmLimit: matchedLim?.rpmLimit && matchedLim.rpmLimit > 0 ? matchedLim.rpmLimit : '',
          tpmLimit: matchedLim?.tpmLimit || 0,
          resetWindow: matchedLim?.resetWindow || 'lifetime',
          onExhaustion: matchedLim?.onExhaustion || 'error',
          fallbackTarget: matchedLim?.fallbackTarget || '',
          customErrorMessage: matchedLim?.customErrorMessage?.trim() || '',
        }
        return {
          ...m,
          customName: resolvedCustomName,
          customAlias: resolvedCustomAlias,
          customContextWindow: resolvedCustomCtx,
          customMaxInputTokens: resolvedCustomMaxIn,
          customCacheContext: resolvedCustomCacheCtx,
          customMaxOutputTokens: resolvedCustomMaxOut,
          origInputPrice: Number(m.origInputPrice ?? m.inputPrice ?? 0) || 0,
          origCachePrice: Number(m.origCachePrice ?? m.cachePrice ?? 0) || 0,
          origOutputPrice: Number(m.origOutputPrice ?? m.outputPrice ?? 0) || 0,
          inputPrice: (Number(m.inputPrice) || 0) > 0 ? Number(m.inputPrice) : ('' as unknown as number),
          cachePrice: (Number(m.cachePrice) || 0) > 0 ? Number(m.cachePrice) : ('' as unknown as number),
          outputPrice: (Number(m.outputPrice) || 0) > 0 ? Number(m.outputPrice) : ('' as unknown as number),
        }
      })
      origContextWindows = nextOrigCtx
      customContextInputs = nextCustomCtx
      customMaxInputInputs = nextCustomMaxIn
      customCacheContextInputs = nextCustomCacheCtx
      customMaxOutputInputs = nextCustomMaxOut
      limitDrafts = nextLimitDrafts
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
      hasProjectScope = Boolean(allowedProviders || projectModelsMap || allowedCombos)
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
    if (scope.selectedWebsiteId !== 'all' && !hasProjectScope) {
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
  let allExpanded = $derived(
    paginatedModels.length > 0 &&
      paginatedModels.every((item) => !!expandedKeys[item.providerId + '::' + item.originalModelId])
  )

  function toggleAllExpanded() {
    if (paginatedModels.length === 0) return
    const next = { ...expandedKeys }
    const expand = !allExpanded
    for (const item of paginatedModels) {
      const key = item.providerId + '::' + item.originalModelId
      if (expand) {
        next[key] = true
      } else {
        delete next[key]
      }
    }
    expandedKeys = next
  }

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
      item.inputPrice = '' as unknown as number
      item.cachePrice = '' as unknown as number
      item.outputPrice = '' as unknown as number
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
        targetName: (item.customName || '').trim() || item.displayName || item.originalModelId,
        providerId: item.providerId,
        totalTokenPool: Math.floor((Number(draft?.totalTokenPoolM) || 0) * 1_000_000),
        rpmLimit: Number(draft?.rpmLimit) || 0,
        tpmLimit: Number(draft?.tpmLimit) || 0,
        resetWindow: draft?.resetWindow || 'lifetime',
        onExhaustion: draft?.onExhaustion || 'error',
        fallbackTarget: draft?.fallbackTarget || '',
        customErrorMessage: (draft?.customErrorMessage || '').trim(),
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
      const rawCustomCtx = String(customContextInputs[key] ?? '').trim()
      const rawCustomMaxIn = String(customMaxInputInputs[key] ?? '').trim()
      const rawCustomCacheCtx = String(customCacheContextInputs[key] ?? '').trim()
      const rawCustomMaxOut = String(customMaxOutputInputs[key] ?? '').trim()
      const customCtxVal = rawCustomCtx !== '' ? Number(rawCustomCtx) || 0 : 0
      const customMaxInVal = rawCustomMaxIn !== '' ? Number(rawCustomMaxIn) || 0 : 0
      const customCacheCtxVal = rawCustomCacheCtx !== '' ? Number(rawCustomCacheCtx) || 0 : 0
      const customMaxOutVal = rawCustomMaxOut !== '' ? Number(rawCustomMaxOut) || 0 : 0
      const effectiveCtx = customCtxVal > 0 ? customCtxVal : Number(item.contextWindow) || 0
      const effectiveMaxIn = customMaxInVal > 0 ? customMaxInVal : Number(item.maxInputTokens) || 0
      const effectiveCacheCtx = customCacheCtxVal > 0 ? customCacheCtxVal : Number(item.maxCacheTokens) || 0
      const effectiveMaxOut = customMaxOutVal > 0 ? customMaxOutVal : Number(item.maxOutputTokens) || 0

      const savedCustomName = (item.customName || '').trim() || item.displayName || item.originalModelId
      const savedCustomAlias =
        (item.customAlias || '').trim() ||
        (item.providerId === 'combo' ? item.originalModelId : `${item.providerId}/${item.originalModelId}`)

      const [, savedLimitRes] = await Promise.all([
        api.postModelCuration({
          action: 'save',
          providerId: item.providerId,
          originalModelId: item.originalModelId,
          customName: savedCustomName,
          customAlias: savedCustomAlias,
          contextWindow: effectiveCtx,
          maxInputTokens: effectiveMaxIn,
          maxCacheTokens: effectiveCacheCtx,
          maxOutputTokens: effectiveMaxOut,
          customContextWindow: customCtxVal,
          customMaxInputTokens: customMaxInVal,
          customCacheContext: customCacheCtxVal,
          customMaxOutputTokens: customMaxOutVal,
          inputPrice: Number(item.inputPrice) || 0,
          cachePrice: Number(item.cachePrice) || 0,
          outputPrice: Number(item.outputPrice) || 0,
          isActive: item.isActive,
        }),
        api.saveLimit(limitPayload),
        api.updateSettings({ modelOffers: nextOffers }).catch(() => null),
      ])
      item.customName = savedCustomName
      item.customAlias = savedCustomAlias
      item.contextWindow = effectiveCtx
      item.maxInputTokens = effectiveMaxIn
      item.maxCacheTokens = effectiveCacheCtx
      item.maxOutputTokens = effectiveMaxOut
      item.customContextWindow = customCtxVal
      item.customMaxInputTokens = customMaxInVal
      item.customCacheContext = customCacheCtxVal
      item.customMaxOutputTokens = customMaxOutVal
      item.isFree = isItemFree(item)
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
          class="w-full h-8.5 pl-9 pr-3 rounded-lg border border-zinc-800 bg-zinc-900/90 text-xs font-mono text-zinc-200 placeholder:text-zinc-600 focus:border-zinc-400/25 focus:outline-none focus:ring-0 transition-all"
        />
      </div>

      <div class="flex items-center gap-2 w-full sm:w-auto shrink-0 flex-wrap">
        <!-- Provider filter -->
        <CustomSelect
          bind:value={selectedProvider}
          ariaLabel="Filter by provider"
          class="w-44"
          options={[
            { value: 'all', label: `All Providers (${models.length})` },
            ...providers.map((p) => ({ value: p, label: p })),
          ]}
        />

        <!-- Status filter -->
        <CustomSelect
          bind:value={statusFilter}
          ariaLabel="Filter by status"
          class="w-36"
          options={[
            { value: 'all', label: 'All Status' },
            { value: 'active', label: `Active (${activeCount})` },
            { value: 'inactive', label: `Inactive (${models.length - activeCount})` },
          ]}
        />

        <!-- Free / Paid filter -->
        <CustomSelect
          bind:value={pricingFilter}
          ariaLabel="Filter by pricing"
          class="w-36"
          options={[
            { value: 'all', label: 'All Pricing' },
            { value: 'free', label: `Free (${models.filter((m) => isItemFree(m)).length})` },
            { value: 'paid', label: `Paid (${models.filter((m) => !isItemFree(m)).length})` },
          ]}
        />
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

      <!-- Pagination Buttons + Expand/Collapse All -->
      <div class="flex items-center gap-2">
        <button
          type="button"
          onclick={toggleAllExpanded}
          disabled={paginatedModels.length === 0}
          class="p-1.5 rounded border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
          title={allExpanded ? 'Collapse all models' : 'Expand all models'}
          aria-label={allExpanded ? 'Collapse all models' : 'Expand all models'}
          aria-pressed={allExpanded}
        >
          {#if allExpanded}
            <ChevronsDownUp class="w-3.5 h-3.5" />
          {:else}
            <ChevronsUpDown class="w-3.5 h-3.5" />
          {/if}
        </button>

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
        {@const isExpanded = !!expandedKeys[key]}
        {@const origCtxVal = origContextWindows[key] || item.contextWindow || 0}
        <div class="rounded-[14px] border border-[#2e2445] bg-[#171124] transition-all duration-150 hover:border-[#3d305c] shadow-sm">
          <!-- Top Card Header -->
          <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
          <div
            onclick={(e) => handleTileHeaderClick(e, key)}
            class="px-5 py-4 flex items-center justify-between gap-3 flex-wrap cursor-pointer"
          >
            <div class="flex items-center gap-3 min-w-0 flex-wrap">
              <button
                type="button"
                onclick={() => toggleExpanded(key)}
                class="inline-flex items-center gap-2.5 min-w-0 text-left cursor-pointer group"
                title={isExpanded ? 'Collapse details' : 'Expand details'}
              >
                <span class="flex items-center justify-center w-6 h-6 text-[#9b6bff] shrink-0">
                  <Cpu class="w-5 h-5" />
                </span>
                <span class="font-semibold text-[16px] text-white font-mono truncate group-hover:text-purple-200 transition-colors" title={item.customName || item.originalModelId}>
                  {item.customName || item.originalModelId}
                </span>
              </button>

              <!-- Provider Pill -->
              <span class="rounded-full border border-[#32274c] bg-[#241b38] px-2.5 py-0.5 text-[11px] font-medium text-[#a397bf]">
                {item.providerName || item.providerId}
              </span>

              <!-- Compact Context Window Pill -->
              <span class="rounded-full border border-[#32274c] bg-[#241b38] px-2.5 py-0.5 text-[11px] font-mono text-[#a397bf]" title="Original Context Window">
                {origCtxVal > 0 ? origCtxVal.toLocaleString() : 'not found'}
              </span>

              {#if item.priceLabel}
                <span class="rounded-full border border-[#5b3b96] bg-[#281b42] px-2.5 py-0.5 text-[11px] font-mono text-[#b794f6]" title="Upstream Price Label">
                  {item.priceLabel}
                </span>
              {/if}

              {#if offerMessages[key]?.trim()}
                <div
                  class="flex items-center gap-1.5 text-[11px] text-zinc-400"
                  title={`offer msg: ${offerMessages[key]}`}
                >
                  <span class="shrink-0">offer msg:</span>
                  <div class="offer-marquee max-w-[14rem] overflow-hidden whitespace-nowrap">
                    <span class="offer-marquee-track inline-block">
                      {offerMessages[key].trim().split(/\s+/).slice(0, 15).join(' ')}
                    </span>
                  </div>
                </div>
              {/if}
            </div>

            <!-- Right: Active/FREE Toggle, Test, Save, Chevron -->
            <div class="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onclick={() => toggleFreePaid(item)}
                disabled={savingKey === key}
                title={isItemFree(item) ? 'Free — click to switch to Paid' : 'Paid — click to switch to Free'}
                class="inline-flex items-center gap-2 text-[13px] font-medium cursor-pointer transition-colors disabled:opacity-50"
              >
                <span class="relative inline-flex h-5 w-[38px] items-center rounded-full transition-colors {isItemFree(item) ? 'bg-[#10b981]' : 'bg-zinc-700'}">
                  <span class="inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform {isItemFree(item) ? 'translate-x-[21px]' : 'translate-x-[3px]'}"></span>
                </span>
                <span class="{isItemFree(item) ? 'text-[#c8c1d8]' : 'text-amber-300'} text-xs">
                  {isItemFree(item) ? 'FREE' : 'PAID'}
                </span>
              </button>

              <!-- Live Test Button -->
              <button
                type="button"
                onclick={() => runLiveTest(item)}
                disabled={testingKey === key}
                class="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[13px] font-medium rounded-lg border border-[#32274c] bg-[#1f1730] hover:bg-[#281e3d] text-[#d6d0e3] transition-colors cursor-pointer disabled:opacity-50"
                title="Send a 1-token live ping test"
              >
                <Play class="w-3 h-3 {testingKey === key ? 'animate-pulse text-amber-400' : 'text-[#d6d0e3]'}" />
                <span>{testingKey === key ? 'Testing...' : 'Test'}</span>
              </button>

              <!-- Save Button (Solid Purple) -->
              <button
                type="button"
                onclick={() => saveModel(item)}
                disabled={savingKey === key}
                class="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[13px] font-medium rounded-lg border border-[#8b5cf6] bg-[#8b5cf6] hover:bg-[#7c3aed] text-white transition-all cursor-pointer disabled:opacity-50"
              >
                {#if saveSuccessKey === key}
                  <Check class="w-3.5 h-3.5 text-emerald-200" />
                  <span>Saved</span>
                {:else}
                  <Save class="w-3.5 h-3.5 {savingKey === key ? 'animate-spin' : ''}" />
                  <span>{savingKey === key ? 'Saving...' : 'Save'}</span>
                {/if}
              </button>

              <button
                type="button"
                onclick={() => toggleExpanded(key)}
                aria-label={isExpanded ? 'Collapse section' : 'Expand section'}
                class="inline-flex items-center justify-center w-7 h-7 rounded-lg text-[#a397bf] hover:text-white hover:bg-[#241b38] transition-colors cursor-pointer"
              >
                <ChevronDown class="w-4 h-4 transition-transform duration-150 {isExpanded ? 'rotate-180 text-[#b794f6]' : ''}" />
              </button>
            </div>
          </div>

          {#if !isExpanded && testRes}
            <div
              class="mx-5 mb-3 pt-2 border-t border-[#271f3b] flex items-center justify-between text-xs font-mono {testRes.ok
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

          {#if isExpanded}
            <div class="border-t border-[#271f3b] px-5 py-5">
              <!-- Middle Curved Split Box -->
              <div class="flex flex-col lg:flex-row items-stretch relative">
                <!-- Left Panel: Model Identity & Context Windows -->
                <div class="flex-1 min-w-0 p-5 sm:p-6 bg-black/40 border border-[#2b2240] rounded-[12px] lg:rounded-r-none lg:border-r-0">
                  <div class="flex items-center gap-2 text-[15px] font-semibold text-white mb-4">
                    <span>Model Identity &amp; Context Windows</span>
                    <span class="text-[11px] text-[#7d7296] border border-[#32274c] rounded-full w-4 h-4 inline-flex items-center justify-center" title="Original values come from upstream /models; enter Custom values to override.">i</span>
                  </div>

                  <div class="grid grid-cols-[1.1fr_1.1fr_1.3fr] gap-3 items-center mb-3.5 text-[11px] uppercase tracking-[0.6px] text-[#7d7296]">
                    <div></div>
                    <div>Original</div>
                    <div>Custom</div>
                  </div>

                  <div class="space-y-3">
                    <!-- Model Name -->
                    <div class="grid grid-cols-[1.1fr_1.1fr_1.3fr] gap-3 items-center">
                      <div class="text-[12.5px] text-[#9e94b5]">Model Name</div>
                      <div class="text-[12px] text-[#887da1] font-mono truncate" title={item.originalModelId}>{item.originalModelId}</div>
                      <input
                        type="text"
                        bind:value={item.customName}
                        placeholder={item.originalModelId}
                        class="w-full rounded-[6px] border border-[#2c2242] bg-[#100b1a] px-2.5 py-[7px] text-[12.5px] font-mono text-[#ece9f2] placeholder:text-[#554b6e] focus:border-[#8b5cf6]/35 focus:ring-0 focus:outline-none transition-colors"
                      />
                    </div>

                    <!-- Model ID -->
                    <div class="grid grid-cols-[1.1fr_1.1fr_1.3fr] gap-3 items-center">
                      <div class="text-[12.5px] text-[#9e94b5]">Model ID</div>
                      <div class="text-[12px] text-[#887da1] font-mono truncate" title={item.providerId + '/' + item.originalModelId}>{item.providerId}/{item.originalModelId}</div>
                      <input
                        type="text"
                        bind:value={item.customAlias}
                        placeholder={item.originalModelId}
                        class="w-full rounded-[6px] border border-[#2c2242] bg-[#100b1a] px-2.5 py-[7px] text-[12.5px] font-mono text-[#ece9f2] placeholder:text-[#554b6e] focus:border-[#8b5cf6]/35 focus:ring-0 focus:outline-none transition-colors"
                      />
                    </div>

                    <!-- Context Window -->
                    <div class="grid grid-cols-[1.1fr_1.1fr_1.3fr] gap-3 items-center">
                      <div class="text-[12.5px] text-[#9e94b5]">Context Window</div>
                      <div class="text-[12px] font-mono truncate {origCtxVal > 0 ? 'text-[#887da1]' : 'text-[#6a5f82] italic'}">
                        {origCtxVal > 0 ? origCtxVal.toLocaleString() : 'not found'}
                      </div>
                      <input
                        type="number"
                        min="0"
                        bind:value={customContextInputs[key]}
                        placeholder={origCtxVal > 0 ? origCtxVal.toLocaleString() : 'Inherit (empty)'}
                        class="w-full rounded-[6px] border border-[#2c2242] bg-[#100b1a] px-2.5 py-[7px] text-[12.5px] font-mono text-[#ece9f2] placeholder:text-[#554b6e] focus:border-[#8b5cf6]/35 focus:ring-0 focus:outline-none transition-colors"
                      />
                    </div>

                    <!-- Input Context -->
                    <div class="grid grid-cols-[1.1fr_1.1fr_1.3fr] gap-3 items-center">
                      <div class="text-[12.5px] text-[#9e94b5]">Input Context</div>
                      <div class="text-[12px] font-mono truncate {(item.maxInputTokens || 0) > 0 ? 'text-[#887da1]' : 'text-[#6a5f82] italic'}">
                        {(item.maxInputTokens || 0) > 0 ? Number(item.maxInputTokens).toLocaleString() : 'not found'}
                      </div>
                      <input
                        type="number"
                        min="0"
                        bind:value={customMaxInputInputs[key]}
                        placeholder={(item.maxInputTokens || 0) > 0 ? Number(item.maxInputTokens).toLocaleString() : 'Inherit (empty)'}
                        class="w-full rounded-[6px] border border-[#2c2242] bg-[#100b1a] px-2.5 py-[7px] text-[12.5px] font-mono text-[#ece9f2] placeholder:text-[#554b6e] focus:border-[#8b5cf6]/35 focus:ring-0 focus:outline-none transition-colors"
                      />
                    </div>

                    <!-- Cache Context -->
                    <div class="grid grid-cols-[1.1fr_1.1fr_1.3fr] gap-3 items-center">
                      <div class="text-[12.5px] text-[#9e94b5]">Cache Context</div>
                      <div class="text-[12px] font-mono truncate {origCtxVal > 0 ? 'text-[#887da1]' : 'text-[#6a5f82] italic'}">
                        {origCtxVal > 0 ? origCtxVal.toLocaleString() : 'not found'}
                      </div>
                      <input
                        type="number"
                        min="0"
                        bind:value={customCacheContextInputs[key]}
                        placeholder={origCtxVal > 0 ? origCtxVal.toLocaleString() : 'Inherit (empty)'}
                        class="w-full rounded-[6px] border border-[#2c2242] bg-[#100b1a] px-2.5 py-[7px] text-[12.5px] font-mono text-[#ece9f2] placeholder:text-[#554b6e] focus:border-[#8b5cf6]/35 focus:ring-0 focus:outline-none transition-colors"
                      />
                    </div>

                    <!-- Output Context -->
                    <div class="grid grid-cols-[1.1fr_1.1fr_1.3fr] gap-3 items-center">
                      <div class="text-[12.5px] text-[#9e94b5]">Output Context</div>
                      <div class="text-[12px] font-mono truncate {(item.maxOutputTokens || 0) > 0 ? 'text-[#887da1]' : 'text-[#6a5f82] italic'}">
                        {(item.maxOutputTokens || 0) > 0 ? Number(item.maxOutputTokens).toLocaleString() : 'not found'}
                      </div>
                      <input
                        type="number"
                        min="0"
                        bind:value={customMaxOutputInputs[key]}
                        placeholder={(item.maxOutputTokens || 0) > 0 ? Number(item.maxOutputTokens).toLocaleString() : 'Inherit (empty)'}
                        class="w-full rounded-[6px] border border-[#2c2242] bg-[#100b1a] px-2.5 py-[7px] text-[12.5px] font-mono text-[#ece9f2] placeholder:text-[#554b6e] focus:border-[#8b5cf6]/35 focus:ring-0 focus:outline-none transition-colors"
                      />
                    </div>
                  </div>
                </div>

                <!-- Center S-Curve Divider (SVG) -->
                <div class="hidden lg:block w-[54px] shrink-0 relative" aria-hidden="true">
                  <svg viewBox="0 0 60 320" preserveAspectRatio="none" class="w-full h-full block">
                    <!-- Left panel extension up to left S-curve -->
                    <path
                      d="M 0 0 L 4 0 Q 26 2, 26 28 L 26 118 Q 26 142, 12 158 Q 0 172, 0 198 L 0 292 Q 0 318, 22 320 L 0 320 Z"
                      fill="rgba(0, 0, 0, 0.4)"
                    />
                    <line x1="0" y1="0.5" x2="4" y2="0.5" stroke="#2b2240" stroke-width="1" vector-effect="non-scaling-stroke" />
                    <line x1="0" y1="319.5" x2="22" y2="319.5" stroke="#2b2240" stroke-width="1" vector-effect="non-scaling-stroke" />
                    <path
                      d="M 4 0 Q 26 2, 26 28 L 26 118 Q 26 142, 12 158 Q 0 172, 0 198 L 0 292 Q 0 318, 22 320"
                      fill="none"
                      stroke="#2b2240"
                      stroke-width="1.25"
                      vector-effect="non-scaling-stroke"
                    />
                    <!-- Right panel extension from right S-curve -->
                    <path
                      d="M 60 0 L 56 0 Q 34 2, 34 28 L 34 118 Q 34 142, 20 158 Q 8 172, 8 198 L 8 292 Q 8 318, 30 320 L 60 320 Z"
                      fill="rgba(0, 0, 0, 0.4)"
                    />
                    <line x1="56" y1="0.5" x2="60" y2="0.5" stroke="#2b2240" stroke-width="1" vector-effect="non-scaling-stroke" />
                    <line x1="30" y1="319.5" x2="60" y2="319.5" stroke="#2b2240" stroke-width="1" vector-effect="non-scaling-stroke" />
                    <path
                      d="M 56 0 Q 34 2, 34 28 L 34 118 Q 34 142, 20 158 Q 8 172, 8 198 L 8 292 Q 8 318, 30 320"
                      fill="none"
                      stroke="#2b2240"
                      stroke-width="1.25"
                      vector-effect="non-scaling-stroke"
                    />
                  </svg>
                </div>

                <!-- Right Panel: Pricing ($/1M) & Limit Policy -->
                <div class="flex-1 min-w-0 p-5 sm:p-6 mt-3 lg:mt-0 bg-black/40 border border-[#2b2240] rounded-[12px] lg:rounded-l-none lg:border-l-0 flex flex-col justify-between gap-5">
                  <div>
                    <div class="flex items-center justify-between text-[15px] font-semibold text-white mb-4">
                      <span>Pricing ($/1M)</span>
                      {#if isItemFree(item)}
                        <span class="text-[10px] font-mono text-[#10b981]">$0 = FREE</span>
                      {:else}
                        <span class="text-[10px] font-mono text-amber-300">PAID</span>
                      {/if}
                    </div>

                    <div class="grid grid-cols-[1.1fr_1.1fr_1.3fr] gap-3 items-center mb-3.5 text-[11px] uppercase tracking-[0.6px] text-[#7d7296]">
                      <div></div>
                      <div>Original</div>
                      <div>Custom</div>
                    </div>

                    <div class="space-y-3">
                      <!-- Input $/1M -->
                      <div class="grid grid-cols-[1.1fr_1.1fr_1.3fr] gap-3 items-center">
                        <div class="text-[12.5px] text-[#9e94b5]">Input $/1M</div>
                        <div class="text-[12px] text-[#887da1] font-mono">${(Number(item.origInputPrice) || 0).toFixed(2)}</div>
                        <input
                          type="number"
                          step="0.01"
                          bind:value={item.inputPrice}
                          placeholder="0.00"
                          class="w-full rounded-[6px] border border-[#2c2242] bg-[#100b1a] px-2.5 py-[7px] text-[12.5px] font-mono text-[#ece9f2] placeholder:text-[#554b6e] focus:border-[#8b5cf6]/35 focus:ring-0 focus:outline-none transition-colors"
                        />
                      </div>

                      <!-- Cache $/1M -->
                      <div class="grid grid-cols-[1.1fr_1.1fr_1.3fr] gap-3 items-center">
                        <div class="text-[12.5px] text-[#9e94b5]">Cache $/1M</div>
                        <div class="text-[12px] text-[#887da1] font-mono">${(Number(item.origCachePrice) || 0).toFixed(2)}</div>
                        <input
                          type="number"
                          step="0.01"
                          bind:value={item.cachePrice}
                          placeholder="0.00"
                          class="w-full rounded-[6px] border border-[#2c2242] bg-[#100b1a] px-2.5 py-[7px] text-[12.5px] font-mono text-[#ece9f2] placeholder:text-[#554b6e] focus:border-[#8b5cf6]/35 focus:ring-0 focus:outline-none transition-colors"
                        />
                      </div>

                      <!-- Output $/1M -->
                      <div class="grid grid-cols-[1.1fr_1.1fr_1.3fr] gap-3 items-center">
                        <div class="text-[12.5px] text-[#9e94b5]">Output $/1M</div>
                        <div class="text-[12px] text-[#887da1] font-mono">${(Number(item.origOutputPrice) || 0).toFixed(2)}</div>
                        <input
                          type="number"
                          step="0.01"
                          bind:value={item.outputPrice}
                          placeholder="0.00"
                          class="w-full rounded-[6px] border border-[#2c2242] bg-[#100b1a] px-2.5 py-[7px] text-[12.5px] font-mono text-[#ece9f2] placeholder:text-[#554b6e] focus:border-[#8b5cf6]/35 focus:ring-0 focus:outline-none transition-colors"
                        />
                      </div>
                    </div>
                  </div>

                  <!-- Consumed Tokens inside Right Panel -->
                  {#if limitDraft}
                    <div class="pt-3 border-t border-[#2b2240]">
                      <div class="flex items-center justify-between gap-3">
                        <div class="text-[9px] font-mono text-[#7d7296] tracking-wider">CONSUMED</div>
                        <div class="text-xs font-mono text-[#ece9f2]">
                          {formatTokens(limitDraft.consumedTokens)}
                        </div>
                      </div>
                    </div>
                  {/if}
                </div>
              </div>

              <!-- Reset, On Exhaustion, Error Msg & Offer (Bottom outside split-container) -->
              {#if limitDraft}
                <div class="mt-4 pt-3.5 border-t border-[#271f3b] grid grid-cols-1 sm:grid-cols-[auto_auto_minmax(0,1fr)] gap-2.5">
                  <div>
                    <div class="text-[9px] font-mono text-[#7d7296] tracking-wider mb-1">RESET</div>
                    <CustomSelect
                      bind:value={limitDraft.resetWindow}
                      ariaLabel="Reset window"
                      class="w-full sm:w-auto"
                      options={Object.entries(RESET_LABELS).map(([val, label]) => ({ value: val, label }))}
                    />
                  </div>
                  <div>
                    <div class="text-[9px] font-mono text-[#7d7296] tracking-wider mb-1">ON EXHAUSTION</div>
                    <CustomSelect
                      bind:value={limitDraft.onExhaustion}
                      ariaLabel="On exhaustion"
                      class="w-full sm:w-auto"
                      options={Object.entries(EXHAUSTION_LABELS).map(([val, label]) => ({ value: val, label }))}
                    />
                  </div>
                  <div class="min-w-0">
                    {#if limitDraft.onExhaustion === 'fallback'}
                      <div class="text-[9px] font-mono text-[#b794f6] tracking-wider mb-1">FALLBACK</div>
                      <input
                        type="text"
                        bind:value={limitDraft.fallbackTarget}
                        placeholder="model or combo"
                        class="w-full rounded-[6px] border border-[#2c2242] bg-[#100b1a] px-2.5 py-1.5 text-xs font-mono text-[#ece9f2] focus:border-[#8b5cf6]/35 focus:ring-0 focus:outline-none"
                      />
                    {:else}
                      <div class="text-[9px] font-mono text-[#7d7296] tracking-wider mb-1">ERROR MSG</div>
                      <input
                        type="text"
                        bind:value={limitDraft.customErrorMessage}
                        placeholder="Original (leave empty) or custom error..."
                        class="w-full rounded-[6px] border border-[#2c2242] bg-[#100b1a] px-2.5 py-1.5 text-xs font-mono text-[#ece9f2] focus:border-[#8b5cf6]/35 focus:ring-0 focus:outline-none"
                      />
                    {/if}
                  </div>
                </div>
              {/if}

              <!-- Offer Message (Bottom outside split-container) -->
              <div class="mt-3 pt-3 border-t border-[#271f3b] flex items-center gap-2.5">
                <label for={`offer-${key}`} class="shrink-0 text-[10px] font-mono font-semibold uppercase tracking-wider text-amber-400/90">
                  Offer Message
                </label>
                <input
                  id={`offer-${key}`}
                  type="text"
                  bind:value={offerMessages[key]}
                  placeholder="e.g. 50% OFF, Free this week..."
                  class="flex-1 rounded-[6px] border border-[#2c2242] bg-[#100b1a] px-2.5 py-1.5 text-xs font-mono text-[#ece9f2] placeholder:text-[#554b6e] focus:border-[#8b5cf6]/35 focus:ring-0 focus:outline-none transition-colors"
                />
              </div>

              {#if testRes}
                <div
                  class="mt-3 pt-2.5 border-t border-[#271f3b] flex items-center justify-between text-xs font-mono {testRes.ok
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
          {/if}
        </div>
      {/each}
    </div>
    {@render paginationBar()}
  {/if}
</div>

<style>
  .offer-marquee-track {
    padding-left: 100%;
    animation: offer-marquee-scroll 10s linear infinite;
  }
  .offer-marquee:hover .offer-marquee-track {
    animation-play-state: paused;
  }
  @keyframes offer-marquee-scroll {
    0% {
      transform: translateX(0%);
    }
    100% {
      transform: translateX(-100%);
    }
  }
</style>
