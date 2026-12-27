<script lang="ts">
  import { api, type Combo, type CurationModelItem, type ModelLimitPolicy, type Plan, type PlanCoupon, type PlanInput, type PlanModelRule, type PlanPeriod } from '../../api/client'
  import { Bold, Check, Copy, Cpu, Eye, Italic, Layers, List, ListOrdered, Loader2, Pencil, Plus, RotateCw, Search, Ticket, Trash2, Underline, X } from 'lucide-svelte'
  import CustomSelect from '../../lib/ui/CustomSelect.svelte'
  import { portal } from '../../lib/ui/portal'

  interface Props {
    projectId: string
    projectName: string
    availableModels?: string[]
  }

  let { projectId, projectName, availableModels = [] }: Props = $props()

  const PERIODS: { id: PlanPeriod; label: string }[] = [
    { id: 'daily', label: 'Daily' },
    { id: 'weekly', label: 'Weekly' },
    { id: 'monthly', label: 'Monthly' },
    { id: 'total', label: 'Total (Lifetime)' },
  ]

  let allPlans = $state<Plan[]>([])
  let loading = $state(false)
  let error = $state<string | null>(null)
  let copiedApi = $state(false)

  let editorOpen = $state(false)
  let editingId = $state<string | null>(null)
  let saving = $state(false)
  let formName = $state('')
  let formDescription = $state('')
  let formPeriod = $state<PlanPeriod>('monthly')
  let formOldPriceUsd = $state('')
  let formShowOldPrice = $state(false)
  let formBudgetUsd = $state('0')
  let formShowCurrentPrice = $state(true)
  let formHardCutoff = $state(true)
  let formOfferLabel = $state('')
  let formShowOfferBadge = $state(false)
  let formIsRecommended = $state(false)
  let formCouponEnabled = $state(false)
  let formCoupons = $state<PlanCoupon[]>([])
  let newCouponCode = $state('')
  let newCouponDiscount = $state('')
  let newCouponMaxUses = $state('')
  let newCouponExpiresAt = $state('')
  interface PipeModelOption {
    key: string
    modelTarget: string
    isCombo: boolean
    providerId: string
    providerLabel: string
    displayName: string
    originalModelId: string
    customAlias: string
    contextWindow: number
    maxInputTokens: number
    maxCacheTokens: number
    maxOutputTokens: number
    isActive: boolean
    isFree: boolean
    priceLabel?: string
    inputPrice?: number
    cachePrice?: number
    outputPrice?: number
    quotaMultiplier?: number
    offerMessage?: string
    comboStrategy?: string
    comboModelsCount?: number
    pipeRpmLimit?: number
    pipeTokenPool?: number
    pipeConsumedTokens?: number
    pipeResetWindow?: string
    pipeOnExhaustion?: string
    pipeFallbackTarget?: string
  }

  interface SelectedModelLimit {
    selected: boolean
    rpmLimit: string
    maxQueueReq: string
    maxOutputSec: string
    tokensM: string
    period: PlanPeriod
  }

  function isTtsPlanModel(targetOrId: string, label?: string): boolean {
    const s = `${targetOrId || ''} ${label || ''}`.toLowerCase()
    return (
      s.includes('spoken-tts-25') ||
      s.includes('spoken-tts') ||
      s.includes('pokka') ||
      s.includes('tinyasr') ||
      s.includes('tts-1') ||
      /\btts\b/.test(s) ||
      /\bstt\b/.test(s)
    )
  }

  let formAnnouncement = $state('')
  let formShowAnnouncement = $state(false)
  let descriptionTextarea = $state<HTMLTextAreaElement | null>(null)
  let showDescPreview = $state(false)
  let pipeModels = $state<PipeModelOption[]>([])
  let loadingPipeModels = $state(false)
  let modelSearch = $state('')
  let selectedModelsMap = $state<Record<string, SelectedModelLimit>>({})

  let projectPlans = $derived(
    allPlans.filter((p) => !p.websiteId || p.websiteId === projectId),
  )

  let filteredPipeModels = $derived.by(() => {
    const q = modelSearch.trim().toLowerCase()
    if (!q) return pipeModels
    return pipeModels.filter(
      (m) =>
        m.displayName.toLowerCase().includes(q) ||
        m.modelTarget.toLowerCase().includes(q) ||
        m.originalModelId.toLowerCase().includes(q) ||
        m.providerLabel.toLowerCase().includes(q) ||
        m.customAlias.toLowerCase().includes(q),
    )
  })

  let selectedCount = $derived(
    Object.values(selectedModelsMap).filter((v) => v.selected).length,
  )

  let apiUrl = $derived(`/api/external/plans?websiteId=${encodeURIComponent(projectId)}`)

  async function loadPlans() {
    loading = true
    error = null
    try {
      const res = await api.getPlans()
      allPlans = res.plans ?? []
    } catch (err) {
      error = err instanceof Error ? err.message : String(err)
    } finally {
      loading = false
    }
  }

  function readProjectStringList(storageKey: string): Set<string> | null {
    if (typeof localStorage === 'undefined') return null
    try {
      const raw = localStorage.getItem(storageKey)
      if (raw === null) return null
      const parsed: unknown = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        return new Set(parsed.map((s) => String(s)))
      }
    } catch {
      return null
    }
    return null
  }

  function readProjectModelsMap(storageKey: string): Map<string, Set<string>> | null {
    if (typeof localStorage === 'undefined') return null
    try {
      const raw = localStorage.getItem(storageKey)
      if (!raw) return null
      const parsed: unknown = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const map = new Map<string, Set<string>>()
        for (const [k, v] of Object.entries(parsed)) {
          if (Array.isArray(v)) {
            map.set(k.toLowerCase(), new Set(v.map((s) => String(s).toLowerCase())))
          }
        }
        return map
      }
    } catch {
      return null
    }
    return null
  }

  function parseComboModelsCount(c: Combo): number {
    try {
      const parsed: unknown = JSON.parse(c.models || '[]')
      if (Array.isArray(parsed)) return parsed.length
    } catch {
      // ignore
    }
    return c.autoMembers?.length ?? 0
  }

  async function loadPipeModels(manual = false) {
    loadingPipeModels = true
    const startedAt = Date.now()
    try {
      const [curationRes, combosList, limitsRes, nodesRes, settingsRes, customModelsRes, modelMetaRes] = await Promise.all([
        api.getModelCuration().catch(() => ({ models: [] as CurationModelItem[], providers: [] })),
        api.getCombos(projectId).catch(() => [] as Combo[]),
        api.getLimits(projectId).catch(() => ({ limits: [] as ModelLimitPolicy[] })),
        api.getProviderNodes().catch(() => []),
        api.getSettings().catch(() => null),
        api.getCustomModels().catch(() => ({ models: [] })),
        api.getModelMeta().catch(() => ({ meta: {} })),
      ])

      const sObj = (settingsRes as Record<string, unknown> | null) || {}
      const rawOffers = sObj.modelOffers
      const offerMap: Record<string, string> =
        rawOffers && typeof rawOffers === 'object' && !Array.isArray(rawOffers)
          ? Object.fromEntries(
              Object.entries(rawOffers as Record<string, unknown>).map(([k, v]) => [k.toLowerCase(), String(v ?? '')]),
            )
          : {}

      const customModelMetaByKey = new Map<string, { contextWindow?: number; maxInputTokens?: number; maxOutputTokens?: number; inputPrice?: number; cachePrice?: number; outputPrice?: number; priceLabel?: string; quotaMultiplier?: number }>()
      for (const cm of (customModelsRes as { models?: Array<Record<string, unknown>> })?.models ?? []) {
        const pid = String(cm.providerId || '').toLowerCase()
        const mid = String(cm.modelId || cm.id || '').toLowerCase()
        if (!mid) continue
        const meta = {
          contextWindow: Number(cm.contextWindow) || 0,
          maxInputTokens: Number(cm.maxInputTokens) || 0,
          maxOutputTokens: Number(cm.maxOutputTokens) || 0,
          inputPrice: Number(cm.inputPrice) || 0,
          cachePrice: Number(cm.cachePrice) || 0,
          outputPrice: Number(cm.outputPrice) || 0,
          priceLabel: typeof cm.priceLabel === 'string' ? cm.priceLabel : undefined,
          quotaMultiplier: Number(cm.quotaMultiplier) || 0,
        }
        if (pid) customModelMetaByKey.set(`${pid}::${mid}`, meta)
        customModelMetaByKey.set(mid, meta)
      }
      const rawMetaMap = ((modelMetaRes as { meta?: Record<string, Record<string, unknown>> })?.meta) || {}
      for (const [k, v] of Object.entries(rawMetaMap)) {
        const kl = k.toLowerCase()
        if (!customModelMetaByKey.has(kl) && v && typeof v === 'object') {
          customModelMetaByKey.set(kl, {
            contextWindow: Number(v.contextWindow) || 0,
            maxInputTokens: Number(v.maxInputTokens) || 0,
            maxOutputTokens: Number(v.maxOutputTokens) || 0,
            inputPrice: Number(v.inputPrice) || 0,
            cachePrice: Number(v.cachePrice) || 0,
            outputPrice: Number(v.outputPrice) || 0,
          })
        }
      }

      const allowedCombos = readProjectStringList(`cheaprouter_project_combos_${projectId}`)
      let rawAllowedProviders = readProjectStringList(`cheaprouter_project_providers_${projectId}`)
      if (!rawAllowedProviders && Array.isArray(sObj[`projectProviders_${projectId}`])) {
        rawAllowedProviders = new Set((sObj[`projectProviders_${projectId}`] as unknown[]).map((s) => String(s)))
      }
      const allowedProviders = rawAllowedProviders
        ? new Set(Array.from(rawAllowedProviders).map((s) => s.toLowerCase()))
        : null
      const customNodes = Array.isArray(nodesRes)
        ? nodesRes
        : ((nodesRes as unknown as { nodes?: Array<{ id?: string; prefix?: string; name?: string }> })?.nodes ?? [])
      const nodeAliasMap = new Map<string, string>()
      if (allowedProviders && Array.isArray(customNodes)) {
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
      let projectModelsMap = readProjectModelsMap(`cheaprouter_project_models_${projectId}`)
      if (!projectModelsMap && sObj[`projectModels_${projectId}`] && typeof sObj[`projectModels_${projectId}`] === 'object') {
        const rawMap = sObj[`projectModels_${projectId}`] as Record<string, unknown>
        projectModelsMap = new Map()
        for (const [k, v] of Object.entries(rawMap)) {
          if (Array.isArray(v)) {
            projectModelsMap.set(k.toLowerCase(), new Set(v.map((s) => String(s).toLowerCase())))
          }
        }
      }

      const limitByKey = new Map<string, ModelLimitPolicy>()
      for (const lim of limitsRes?.limits ?? []) {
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

      const comboByName = new Map<string, Combo>()
      for (const c of combosList ?? []) {
        if (c?.name) comboByName.set(c.name.toLowerCase(), c)
      }

      const dedupedCuration = new Map<string, CurationModelItem>()
      for (const m of curationRes?.models ?? []) {
        const rawPidLower = (m.providerId || '').toLowerCase()
        const isCombo = rawPidLower === 'combo'
        const canonicalP = nodeAliasMap.get(rawPidLower) ?? rawPidLower

        if (isCombo) {
          const comboMeta = comboByName.get((m.originalModelId || '').toLowerCase())
          if (
            allowedCombos &&
            !allowedCombos.has(m.originalModelId) &&
            !(comboMeta && allowedCombos.has(comboMeta.id))
          ) {
            continue
          }
        } else {
          if (
            allowedProviders &&
            !allowedProviders.has(canonicalP) &&
            !allowedProviders.has(rawPidLower)
          ) {
            continue
          }
          if (projectModelsMap) {
            const allowedSet =
              projectModelsMap.get(canonicalP) ?? projectModelsMap.get(rawPidLower)
            if (allowedSet && allowedSet.size > 0 && !allowedSet.has((m.originalModelId || '').toLowerCase())) {
              continue
            }
          }
        }

        const key = `${rawPidLower}::${(m.originalModelId || '').toLowerCase()}`
        const existing = dedupedCuration.get(key)
        if (!existing) {
          dedupedCuration.set(key, m)
        } else {
          const existingScore =
            (Number(existing.forShowInputPrice ?? existing.originalInputPrice) > 0 ? 1 : 0) +
            (Number(existing.forShowOutputPrice ?? existing.originalOutputPrice) > 0 ? 1 : 0) +
            (Number(existing.forShowContextWindow) > 0 ? 1 : 0) +
            (existing.forShowModelId ? 1 : 0) +
            (existing.forShowModelName ? 1 : 0)
          const nextScore =
            (Number(m.forShowInputPrice ?? m.originalInputPrice) > 0 ? 1 : 0) +
            (Number(m.forShowOutputPrice ?? m.originalOutputPrice) > 0 ? 1 : 0) +
            (Number(m.forShowContextWindow) > 0 ? 1 : 0) +
            (m.forShowModelId ? 1 : 0) +
            (m.forShowModelName ? 1 : 0)
          if (nextScore >= existingScore) {
            dedupedCuration.set(key, m)
          }
        }
      }

      const deduped = new Map<string, PipeModelOption>()
      for (const [key, m] of dedupedCuration.entries()) {
        const rawPidLower = (m.providerId || '').toLowerCase()
        const isCombo = rawPidLower === 'combo'
        const originalTarget = isCombo ? m.originalModelId : `${m.providerId}/${m.originalModelId}`
        const customAlias = (m.forShowModelName || '').trim()
        const customName = (m.forShowModelId || '').trim()
        const modelTarget = !isCombo && customAlias ? customAlias : originalTarget
        const comboMeta = isCombo ? comboByName.get((m.originalModelId || '').toLowerCase()) : undefined
        const lim = isCombo
          ? limitByKey.get(`combo::${m.originalModelId.toLowerCase()}`)
          : limitByKey.get(`model::${rawPidLower}/${m.originalModelId.toLowerCase()}`) ||
            limitByKey.get(`model-raw::${m.originalModelId.toLowerCase()}`)

        const fallbackMeta =
          customModelMetaByKey.get(key) ||
          customModelMetaByKey.get((m.originalModelId || '').toLowerCase())

        const ctx =
          Number(m.forShowContextWindow) > 0
            ? Number(m.forShowContextWindow)
            : Number(m.originalContextWindow || fallbackMeta?.contextWindow || 0)
        const maxIn =
          Number(m.forShowInputContext) > 0
            ? Number(m.forShowInputContext)
            : Number(m.originalInputContext || m.maxInputTokens || fallbackMeta?.maxInputTokens || 0)
        const maxCache =
          Number(m.forShowCacheContext) > 0
            ? Number(m.forShowCacheContext)
            : Number(m.originalCacheContext || m.maxCacheTokens || 0)
        const maxOut =
          Number(m.forShowOutputContext) > 0
            ? Number(m.forShowOutputContext)
            : Number(m.originalOutputContext || m.maxOutputTokens || fallbackMeta?.maxOutputTokens || 0)
        const inPrice = Number(m.forShowInputPrice ?? m.originalInputPrice ?? fallbackMeta?.inputPrice ?? 0) || 0
        const cPrice = Number(m.forShowCachePrice ?? m.originalCachePrice ?? fallbackMeta?.cachePrice ?? 0) || 0
        const outPrice = Number(m.forShowOutputPrice ?? m.originalOutputPrice ?? fallbackMeta?.outputPrice ?? 0) || 0
        const isFree = (Number(inPrice) || 0) === 0 && (Number(outPrice) || 0) === 0
        const offerMsg = (m.offerMsg || offerMap[key] || '').trim()

        deduped.set(key, {
          key,
          modelTarget,
          isCombo,
          providerId: m.providerId,
          providerLabel: isCombo ? 'Combo' : m.providerName || m.providerId,
          displayName: customName || m.originalModelName?.trim() || m.originalModelId,
          originalModelId: m.originalModelId,
          customAlias,
          contextWindow: ctx,
          maxInputTokens: maxIn,
          maxCacheTokens: maxCache,
          maxOutputTokens: maxOut,
          isActive: m.isActive !== false,
          isFree,
          priceLabel: m.priceLabel,
          inputPrice: inPrice,
          cachePrice: cPrice,
          outputPrice: outPrice,
          quotaMultiplier: m.quotaMultiplier,
          offerMessage: offerMsg || undefined,
          comboStrategy: comboMeta?.strategy,
          comboModelsCount: comboMeta ? parseComboModelsCount(comboMeta) : undefined,
          pipeRpmLimit: lim?.rpmLimit,
          pipeTokenPool: lim?.totalTokenPool,
          pipeConsumedTokens: lim?.consumedTokens,
          pipeResetWindow: lim?.resetWindow,
          pipeOnExhaustion: lim?.onExhaustion,
          pipeFallbackTarget: lim?.fallbackTarget,
        })
      }

      for (const c of combosList ?? []) {
        if (!c?.name) continue
        const key = `combo::${c.name.toLowerCase()}`
        if (deduped.has(key)) continue
        if (allowedCombos && !allowedCombos.has(c.id) && !allowedCombos.has(c.name)) continue
        const lim = limitByKey.get(`combo::${c.name.toLowerCase()}`)
        deduped.set(key, {
          key,
          modelTarget: c.name,
          isCombo: true,
          providerId: 'combo',
          providerLabel: 'Combo',
          displayName: c.name,
          originalModelId: c.name,
          customAlias: '',
          contextWindow: 0,
          maxInputTokens: 0,
          maxCacheTokens: 0,
          maxOutputTokens: 0,
          isActive: c.isActive !== false,
          isFree: true,
          offerMessage: offerMap[key]?.trim() || undefined,
          comboStrategy: c.strategy,
          comboModelsCount: parseComboModelsCount(c),
          pipeRpmLimit: lim?.rpmLimit,
          pipeTokenPool: lim?.totalTokenPool,
          pipeConsumedTokens: lim?.consumedTokens,
          pipeResetWindow: lim?.resetWindow,
          pipeOnExhaustion: lim?.onExhaustion,
          pipeFallbackTarget: lim?.fallbackTarget,
        })
      }

      for (const fallback of availableModels) {
        const trimmed = fallback.trim()
        if (!trimmed) continue
        const slashIdx = trimmed.indexOf('/')
        const pid = slashIdx > 0 ? trimmed.slice(0, slashIdx) : 'custom'
        const mid = slashIdx > 0 ? trimmed.slice(slashIdx + 1) : trimmed
        const key = `${pid.toLowerCase()}::${mid.toLowerCase()}`
        if (!deduped.has(key)) {
          const lim =
            limitByKey.get(`model::${trimmed.toLowerCase()}`) ||
            limitByKey.get(`model-raw::${mid.toLowerCase()}`)
          const fallbackMeta =
            customModelMetaByKey.get(key) ||
            customModelMetaByKey.get(mid.toLowerCase()) ||
            customModelMetaByKey.get(trimmed.toLowerCase())
          const inP = fallbackMeta?.inputPrice ?? 0
          const cP = fallbackMeta?.cachePrice ?? 0
          const outP = fallbackMeta?.outputPrice ?? 0
          deduped.set(key, {
            key,
            modelTarget: trimmed,
            isCombo: false,
            providerId: pid,
            providerLabel: pid,
            displayName: mid,
            originalModelId: mid,
            customAlias: '',
            contextWindow: fallbackMeta?.contextWindow ?? 0,
            maxInputTokens: fallbackMeta?.maxInputTokens ?? 0,
            maxCacheTokens: 0,
            maxOutputTokens: fallbackMeta?.maxOutputTokens ?? 0,
            isActive: true,
            isFree: (Number(inP) || 0) === 0 && (Number(outP) || 0) === 0,
            priceLabel: fallbackMeta?.priceLabel,
            inputPrice: inP,
            cachePrice: cP,
            outputPrice: outP,
            quotaMultiplier: fallbackMeta?.quotaMultiplier,
            offerMessage: offerMap[key]?.trim() || undefined,
            pipeRpmLimit: lim?.rpmLimit,
            pipeTokenPool: lim?.totalTokenPool,
            pipeConsumedTokens: lim?.consumedTokens,
            pipeResetWindow: lim?.resetWindow,
            pipeOnExhaustion: lim?.onExhaustion,
            pipeFallbackTarget: lim?.fallbackTarget,
          })
        }
      }

      pipeModels = Array.from(deduped.values()).sort((a, b) => {
        if (a.isCombo !== b.isCombo) return a.isCombo ? -1 : 1
        return a.displayName.localeCompare(b.displayName)
      })
    } finally {
      if (manual) {
        const elapsed = Date.now() - startedAt
        if (elapsed < 400) {
          await new Promise((r) => setTimeout(r, 400 - elapsed))
        }
      }
      loadingPipeModels = false
    }
  }

  $effect(() => {
    void projectId
    void loadPlans()
    void loadPipeModels()
  })

  function toggleModelSelection(modelTarget: string) {
    const existing = selectedModelsMap[modelTarget]
    if (existing?.selected) {
      selectedModelsMap = {
        ...selectedModelsMap,
        [modelTarget]: { ...existing, selected: false },
      }
    } else {
      selectedModelsMap = {
        ...selectedModelsMap,
        [modelTarget]: {
          selected: true,
          rpmLimit: existing?.rpmLimit ?? '',
          maxQueueReq: existing?.maxQueueReq ?? '',
          maxOutputSec: existing?.maxOutputSec ?? '',
          tokensM: existing?.tokensM ?? '',
          period: existing?.period ?? formPeriod,
        },
      }
    }
  }

  function updateModelLimit(modelTarget: string, patch: Partial<SelectedModelLimit>) {
    const existing = selectedModelsMap[modelTarget] ?? {
      selected: true,
      rpmLimit: '',
      maxQueueReq: '',
      maxOutputSec: '',
      tokensM: '',
      period: formPeriod,
    }
    selectedModelsMap = {
      ...selectedModelsMap,
      [modelTarget]: { ...existing, ...patch },
    }
  }

  function selectAllFilteredModels() {
    const next = { ...selectedModelsMap }
    for (const m of filteredPipeModels) {
      const existing = next[m.modelTarget]
      next[m.modelTarget] = {
        selected: true,
        rpmLimit: existing?.rpmLimit ?? '',
        maxQueueReq: existing?.maxQueueReq ?? '',
        maxOutputSec: existing?.maxOutputSec ?? '',
        tokensM: existing?.tokensM ?? '',
        period: existing?.period ?? formPeriod,
      }
    }
    selectedModelsMap = next
  }

  function clearSelectedModels() {
    selectedModelsMap = {}
  }

  function findPipeModel(rawModel: string): PipeModelOption | undefined {
    const needle = rawModel.trim().toLowerCase()
    if (!needle) return undefined
    const needleColon = needle.replace('/', '::')
    return pipeModels.find(
      (m) =>
        m.key.toLowerCase() === needle ||
        m.key.toLowerCase() === needleColon ||
        m.modelTarget.toLowerCase() === needle ||
        m.originalModelId.toLowerCase() === needle ||
        `${m.providerId}/${m.originalModelId}`.toLowerCase() === needle ||
        (m.customAlias && m.customAlias.toLowerCase() === needle) ||
        (m.displayName && m.displayName.toLowerCase() === needle),
    )
  }

  function resolvePlanModelTarget(rawModel: string): string {
    const match = findPipeModel(rawModel)
    return match ? match.modelTarget : rawModel.trim()
  }

  function formatPlanRuleModel(rawModel: string, fallbackName = ''): string {
    const match = findPipeModel(rawModel)
    if (!match) return fallbackName || rawModel
    if (match.customAlias) return match.customAlias
    if (match.displayName && match.displayName !== match.originalModelId) return match.displayName
    return fallbackName || match.modelTarget
  }

  function openCreate() {
    editingId = null
    formName = ''
    formDescription = ''
    formPeriod = 'monthly'
    formOldPriceUsd = ''
    formShowOldPrice = false
    formBudgetUsd = '0'
    formShowCurrentPrice = true
    formHardCutoff = true
    formOfferLabel = ''
    formShowOfferBadge = false
    formIsRecommended = false
    formCouponEnabled = false
    formCoupons = []
    newCouponCode = ''
    newCouponDiscount = ''
    newCouponMaxUses = ''
    newCouponExpiresAt = ''
    formAnnouncement = ''
    formShowAnnouncement = false
    showDescPreview = false
    modelSearch = ''
    selectedModelsMap = {}
    error = null
    editorOpen = true
    void loadPipeModels()
  }

  function readToggleMsg(val: unknown): { isOn: boolean; msg: string } {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      const obj = val as Record<string, unknown>
      const msg = String(obj.msg ?? obj.text ?? obj.message ?? '').trim()
      return { isOn: Boolean(obj.isOn ?? obj.enabled ?? msg.length > 0), msg }
    }
    const msg = typeof val === 'string' ? val.trim() : ''
    return { isOn: msg.length > 0, msg }
  }

  function openEdit(plan: Plan) {
    editingId = plan.id
    formName = plan.name
    formDescription = plan.description ?? ''
    formPeriod = plan.period ?? 'monthly'
    const oldP = plan.oldPrice ?? plan.oldLimitMicros ?? 0
    const curP = plan.currentPrice ?? plan.limitMicros ?? 0
    formOldPriceUsd = oldP > 0 ? String(oldP / 1_000_000) : ''
    formShowOldPrice = Boolean(oldP > 0)
    formBudgetUsd = String(curP / 1_000_000)
    formShowCurrentPrice = Boolean(curP > 0)
    formHardCutoff = plan.isLimitExceeded ?? true
    const badge = readToggleMsg(plan.discountBadge ?? plan.offerLabel)
    formOfferLabel = badge.msg
    formShowOfferBadge = badge.isOn
    formIsRecommended = Boolean(plan.isRecommended)
    formCouponEnabled = Boolean(plan.couponEnabled)
    formCoupons = (plan.coupons ?? []).map((c) => {
      const active = c.active !== undefined ? Boolean(c.active) : c.enabled !== false
      return {
        code: String(c.code || '').trim().toUpperCase(),
        discountPercent: Math.max(0, Math.min(100, Number(c.discountPercent ?? 0) || 0)),
        maxUses: Math.max(0, Math.floor(Number(c.maxUses) || 0)),
        usedCount: Math.max(0, Math.floor(Number(c.usedCount) || 0)),
        active,
        enabled: active,
        expiresAt: c.expiresAt ?? null,
      }
    })
    newCouponCode = ''
    newCouponMaxUses = ''
    const ann = readToggleMsg(plan.announcementMsg)
    formAnnouncement = ann.msg
    formShowAnnouncement = Boolean(plan.showAnnouncement ?? ann.isOn)
    showDescPreview = false
    modelSearch = ''
    const nextMap: Record<string, SelectedModelLimit> = {}
    for (const r of plan.assignedModels ?? []) {
      const rawModel = r.model || r.modelId || r.refidfrompipemodel || r.selectedPipeModelId
      if (!rawModel) continue
      const target = resolvePlanModelTarget(rawModel)
      nextMap[target] = {
        selected: true,
        rpmLimit: r.rpmLimit && r.rpmLimit > 0 ? String(r.rpmLimit) : '',
        maxQueueReq: r.maxQueueReq && r.maxQueueReq > 0 ? String(r.maxQueueReq) : '',
        maxOutputSec: r.maxOutputSec && r.maxOutputSec > 0 ? String(r.maxOutputSec) : '',
        tokensM: r.tokenLimit && r.tokenLimit > 0 ? String(Number((r.tokenLimit / 1_000_000).toFixed(2))) : '',
        period: r.period ?? plan.period ?? 'monthly',
      }
    }
    for (const am of plan.allowedModels ?? []) {
      if (!am) continue
      const target = resolvePlanModelTarget(am)
      if (!nextMap[target]) {
        nextMap[target] = {
          selected: true,
          rpmLimit: '',
          maxQueueReq: '',
      maxOutputSec: '',
          tokensM: '',
          period: plan.period ?? 'monthly',
        }
      }
    }
    selectedModelsMap = nextMap
    error = null
    editorOpen = true
    void loadPipeModels()
  }

  async function savePlan(e: SubmitEvent) {
    e.preventDefault()
    const name = formName.trim()
    if (!name) {
      error = 'Plan name is required'
      return
    }
    const oldUsdVal = Number(formOldPriceUsd) || 0
    const usdVal = Number(formBudgetUsd) || 0
    const selectedEntries = Object.entries(selectedModelsMap).filter(([, v]) => v.selected)
    const rules: PlanModelRule[] = selectedEntries
      .map(([modelTarget, v]): PlanModelRule | null => {
        const model = modelTarget.trim()
        if (!model) return null
        const matched = findPipeModel(model)
        const mTokens = Number(v.tokensM) || 0
        const ruleMaxQueueReq = v.maxQueueReq !== '' ? Math.max(0, Math.floor(Number(v.maxQueueReq) || 0)) : 0
        const ruleMaxOutputSec = v.maxOutputSec !== '' ? Math.max(0, Number(v.maxOutputSec) || 0) : 0
        const isTts = isTtsPlanModel(matched?.key || model, matched?.label || model)
        return {
          refidfrompipemodel: matched?.key || model,
          modelId: matched?.modelId || model,
          modelName: matched?.label || model,
          rpmLimit: Math.max(0, Math.floor(Number(v.rpmLimit) || 0)),
          maxQueueReq: isTts ? 0 : ruleMaxQueueReq,
          ...(isTts ? { maxOutputSec: ruleMaxOutputSec } : {}),
          tokenLimit: mTokens > 0 ? Math.floor(mTokens * 1_000_000) : 0,
          period: formPeriod,
        }
      })
      .filter((r): r is PlanModelRule => r !== null)

    const payload: PlanInput = {
      projectId,
      websiteId: projectId,
      name,
      description: formDescription.trim(),
      period: formPeriod,
      oldPrice: formShowOldPrice && oldUsdVal > 0 ? Math.round(oldUsdVal * 1_000_000) : 0,
      currentPrice: formShowCurrentPrice && usdVal > 0 ? Math.round(usdVal * 1_000_000) : 0,
      oldLimitMicros: formShowOldPrice && oldUsdVal > 0 ? Math.round(oldUsdVal * 1_000_000) : 0,
      limitMicros: formShowCurrentPrice && usdVal > 0 ? Math.round(usdVal * 1_000_000) : 0,
      rpmLimit: 0,
      limitTokens: 0,
      alertPercentage: 80,
      isLimitExceeded: formHardCutoff,
      allowedModels: rules.map((r) => r.refidfrompipemodel || r.modelId || r.model || '').filter(Boolean),
      assignedModels: rules,
      offerLabel: formShowOfferBadge ? formOfferLabel.trim() : '',
      discountBadge: { isOn: formShowOfferBadge, msg: formOfferLabel.trim() },
      isRecommended: formIsRecommended,
      couponEnabled: formCouponEnabled,
      coupons: formCoupons.map((c) => {
        const active = c.active !== undefined ? Boolean(c.active) : c.enabled !== false
        return {
          code: c.code.trim().toUpperCase(),
          discountPercent: Math.max(0, Math.min(100, Number(c.discountPercent ?? 0) || 0)),
          maxUses: Math.max(0, Math.floor(Number(c.maxUses) || 0)),
          usedCount: Math.max(0, Math.floor(Number(c.usedCount) || 0)),
          active,
          expiresAt: c.expiresAt ?? null,
        }
      }),
      announcementMsg: { isOn: formShowAnnouncement, msg: formAnnouncement.trim() },
      showAnnouncement: formShowAnnouncement,
    }
    saving = true
    error = null
    try {
      if (editingId) {
        await api.updatePlan(editingId, payload)
      } else {
        await api.createPlan(payload)
      }
      editorOpen = false
      await loadPlans()
    } catch (err) {
      error = err instanceof Error ? err.message : String(err)
    } finally {
      saving = false
    }
  }

  async function togglePlanHidden(plan: Plan) {
    const nextHidden = !Boolean(plan.isHidden)
    try {
      await api.updatePlan(plan.id, { isHidden: nextHidden })
      plan.isHidden = nextHidden
      projectPlans = projectPlans.map((p) => (p.id === plan.id ? { ...p, isHidden: nextHidden } : p))
    } catch (err) {
      error = err instanceof Error ? err.message : String(err)
    }
  }

  async function removePlan(plan: Plan) {
    try {
      await api.deletePlan(plan.id)
      await loadPlans()
    } catch (err) {
      error = err instanceof Error ? err.message : String(err)
    }
  }

  async function togglePlanCoupons(plan: Plan) {
    try {
      await api.updatePlan(plan.id, { couponEnabled: !plan.couponEnabled })
      await loadPlans()
    } catch (err) {
      error = err instanceof Error ? err.message : String(err)
    }
  }

  function addCoupon() {
    const code = newCouponCode.trim().toUpperCase()
    if (!code) return
    if (formCoupons.some((c) => c.code.toUpperCase() === code)) {
      newCouponCode = ''
      return
    }
    const discountPercent = Math.max(0, Math.min(100, Number(newCouponDiscount) || 0))
    const maxUses = Math.max(0, Math.floor(Number(newCouponMaxUses) || 0))
    const expiresAt = newCouponExpiresAt.trim() || null
    formCoupons = [
      ...formCoupons,
      { code, discountPercent, maxUses, usedCount: 0, active: true, enabled: true, expiresAt },
    ]
    if (!formCouponEnabled) formCouponEnabled = true
    newCouponCode = ''
    newCouponDiscount = ''
    newCouponMaxUses = ''
    newCouponExpiresAt = ''
  }

  function removeCoupon(code: string) {
    formCoupons = formCoupons.filter((c) => c.code !== code)
  }

  function copyApiUrl() {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(apiUrl)
      copiedApi = true
      setTimeout(() => (copiedApi = false), 2000)
    }
  }

  function formatTokens(t?: number): string {
    if (!t || t <= 0) return 'Unlimited'
    if (t >= 1_000_000) return `${Number((t / 1_000_000).toFixed(1))}M`
    if (t >= 1_000) return `${Math.round(t / 1_000)}K`
    return String(t)
  }

  function applyDescriptionFormat(kind: 'bold' | 'italic' | 'underline' | 'ul' | 'ol') {
    const el = descriptionTextarea
    const val = formDescription
    const start = el ? el.selectionStart : val.length
    const end = el ? el.selectionEnd : val.length
    const selected = val.slice(start, end)

    let inserted = ''
    if (kind === 'bold') {
      inserted = `<strong>${selected || 'Bold text'}</strong>`
    } else if (kind === 'italic') {
      inserted = `<em>${selected || 'Italic text'}</em>`
    } else if (kind === 'underline') {
      inserted = `<u>${selected || 'Underlined text'}</u>`
    } else {
      const tag = kind === 'ul' ? 'ul' : 'ol'
      const lines = (selected || 'List item')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
      const items = (lines.length > 0 ? lines : ['List item']).map((l) => `  <li>${l}</li>`).join('\n')
      inserted = `<${tag}>\n${items}\n</${tag}>`
    }

    formDescription = val.slice(0, start) + inserted + val.slice(end)
    showDescPreview = false
    if (el) {
      requestAnimationFrame(() => {
        el.focus()
        const cursor = start + inserted.length
        el.setSelectionRange(cursor, cursor)
      })
    }
  }

  function sanitizePlanHtml(raw: string): string {
    return raw
      .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
      .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, '')
      .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/javascript:/gi, '')
  }

  function formatContext(ctx?: number): string {
    if (!ctx || ctx <= 0) return 'N/A'
    if (ctx >= 1_000_000) return `${Number((ctx / 1_000_000).toFixed(1))}M`
    if (ctx >= 1_000) return `${Math.round(ctx / 1_000)}K`
    return String(ctx)
  }
</script>

<div class="rounded-2xl border border-[var(--proj-border)] bg-[var(--proj-bg-inner)] p-4 space-y-3">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <div class="flex items-center gap-2">
      <Layers class="w-4 h-4 text-brand-400" />
      <h4 class="text-xs font-semibold text-text-main uppercase tracking-wider">
        Project Plans ({projectPlans.length})
      </h4>
      <span class="text-[11px] text-text-subtle">· {projectName}</span>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onclick={copyApiUrl}
        class="inline-flex items-center gap-1.5 rounded-lg border border-[var(--proj-border)] bg-black/20 px-2.5 py-1 text-[11px] font-mono text-text-muted hover:text-text-main cursor-pointer"
        title="Copy External Website Plans API endpoint"
      >
        {#if copiedApi}
          <Check class="w-3 h-3 text-emerald-400" />
          <span class="text-emerald-400">Copied API</span>
        {:else}
          <Copy class="w-3 h-3" />
          <span>{apiUrl}</span>
        {/if}
      </button>

      <button
        type="button"
        onclick={openCreate}
        class="inline-flex items-center gap-1.5 rounded-lg bg-brand-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-600 cursor-pointer"
      >
        <Plus class="w-3.5 h-3.5" />
        New Plan
      </button>
    </div>
  </div>

  {#if error}
    <div class="rounded-lg border border-red-500/40 bg-red-950/30 px-3 py-2 text-xs text-red-300">
      {error}
    </div>
  {/if}

  {#if loading}
    <div class="flex items-center gap-2 text-xs text-text-subtle py-2">
      <Loader2 class="w-3.5 h-3.5 animate-spin" />
      Loading plans...
    </div>
  {:else if projectPlans.length === 0}
    <p class="text-xs text-text-subtle py-2">
      No plans created yet for this project. Click <strong>New Plan</strong> to create Starter, Pro, or custom plans.
    </p>
  {:else}
    <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
      {#each projectPlans as plan (plan.id)}
        {@const badgeInfo = readToggleMsg(plan.discountBadge ?? plan.offerLabel)}
        {@const annInfo = readToggleMsg(plan.announcementMsg)}
        <div class="rounded-xl border border-[var(--proj-border)] bg-black/25 p-3.5 space-y-2.5 flex flex-col justify-between">
          <div class="space-y-1.5">
            <div class="flex items-start justify-between gap-2">
              <div>
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="text-sm font-semibold text-text-main">{plan.name}</span>
                  <span class="rounded px-1.5 py-0.5 text-[10px] font-medium bg-surface-2 text-text-muted capitalize">
                    {plan.period}
                  </span>
                  {#if plan.isRecommended}
                    <span class="rounded-full border border-brand-500/40 bg-brand-500/15 px-2 py-0.5 text-[10px] font-semibold text-brand-300">
                      Recommended
                    </span>
                  {/if}
                  {#if badgeInfo.isOn && badgeInfo.msg}
                    <span class="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                      {badgeInfo.msg}
                    </span>
                  {/if}
                </div>
                {#if plan.description}
                  <div class="text-[11px] text-text-subtle mt-0.5 space-y-0.5 [&_ul]:list-disc [&_ul]:pl-4 [&_ol]:list-decimal [&_ol]:pl-4 [&_strong]:text-text-main [&_b]:text-text-main">
                    {@html sanitizePlanHtml(plan.description)}
                  </div>
                {/if}
                {#if (plan.showAnnouncement ?? annInfo.isOn) && annInfo.msg}
                  <p class="text-[11px] text-emerald-300/90 mt-1 rounded bg-emerald-500/10 border border-emerald-500/20 px-2 py-1">
                    {annInfo.msg}
                  </p>
                {/if}
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(plan.isHidden)}
                  onclick={() => togglePlanHidden(plan)}
                  title={plan.isHidden ? 'Hidden on dashboard panel (click to show)' : 'Visible on dashboard panel (click to hide)'}
                  class="flex items-center gap-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-medium border transition-colors cursor-pointer {plan.isHidden ? 'border-amber-500/40 bg-amber-500/15 text-amber-300' : 'border-border-subtle bg-surface-2/60 text-text-muted'}"
                >
                  <span>{plan.isHidden ? 'Hidden' : 'Hide'}</span>
                  <span class="relative inline-flex h-3.5 w-6 items-center rounded-full transition-colors {plan.isHidden ? 'bg-amber-500' : 'bg-white/20'}">
                    <span class="inline-block h-2.5 w-2.5 transform rounded-full bg-white transition-transform {plan.isHidden ? 'translate-x-3' : 'translate-x-0.5'}"></span>
                  </span>
                </button>
                <button
                  type="button"
                  onclick={() => openEdit(plan)}
                  class="rounded-md p-1 text-text-muted hover:text-text-main hover:bg-surface-2 cursor-pointer"
                  title="Edit plan"
                >
                  <Pencil class="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onclick={() => removePlan(plan)}
                  class="rounded-md p-1 text-text-muted hover:text-red-400 hover:bg-red-950/30 cursor-pointer"
                  title="Delete plan"
                >
                  <Trash2 class="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2 text-[11px] font-mono text-text-muted pt-1">
              {#if (plan.oldPrice ?? plan.oldLimitMicros ?? 0) > 0}
                <span class="rounded bg-surface-2/60 px-2 py-0.5 line-through text-text-subtle">
                  ${((plan.oldPrice ?? plan.oldLimitMicros ?? 0) / 1_000_000).toFixed(2)}
                </span>
              {/if}
              <span class="rounded bg-surface-2 px-2 py-0.5 font-semibold text-text-main">
                {(plan.currentPrice ?? plan.limitMicros ?? 0) > 0
                  ? `$${((plan.currentPrice ?? plan.limitMicros ?? 0) / 1_000_000).toFixed(2)}`
                  : 'Free / $0'}
              </span>
            </div>

            {#if plan.assignedModels && plan.assignedModels.length > 0}
              <div class="pt-1.5 border-t border-[var(--proj-border)] space-y-1">
                <div class="text-[10px] uppercase tracking-wider text-text-subtle">Per-Model Limits</div>
                {#each plan.assignedModels as r}
                  {@const ruleRef = r.refidfrompipemodel || r.selectedPipeModelId || r.modelId || r.model || r.modelName || ''}
                  {@const displayModel = formatPlanRuleModel(ruleRef, r.modelName || '')}
                  <div class="flex items-center justify-between gap-2 text-[11px] font-mono">
                    <span class="text-text-main truncate" title={ruleRef}>{displayModel}</span>
                    <span class="text-text-muted shrink-0">
                      {#if isTtsPlanModel(ruleRef, r.modelName || '')}
                        {r.rpmLimit && r.rpmLimit > 0 ? `${r.rpmLimit} RPM` : 'Unlim RPM'} · {r.maxOutputSec && r.maxOutputSec > 0 ? `${r.maxOutputSec}s out` : 'Unlim out'}
                      {:else}
                        {r.rpmLimit && r.rpmLimit > 0 ? `${r.rpmLimit} RPM` : 'Unlim RPM'} · {r.maxQueueReq && r.maxQueueReq > 0 ? `Q:${r.maxQueueReq}` : 'Unlim Q'} · {formatTokens(r.tokenLimit)}
                      {/if}
                    </span>
                  </div>
                {/each}
              </div>
            {/if}

            {#if plan.coupons && plan.coupons.length > 0}
              <div class="pt-1.5 border-t border-[var(--proj-border)] space-y-1.5">
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-1 text-[10px] uppercase tracking-wider text-text-subtle">
                    <Ticket class="w-3 h-3 text-brand-400" />
                    <span>Coupons ({plan.coupons.length})</span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(plan.couponEnabled)}
                    aria-label="Toggle coupon redemption for {plan.name}"
                    title={plan.couponEnabled ? 'Coupons enabled — click to disable' : 'Coupons disabled — click to enable'}
                    onclick={() => togglePlanCoupons(plan)}
                    class="relative inline-flex h-4 w-7 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 {plan.couponEnabled ? 'bg-emerald-500' : 'bg-zinc-700'}"
                  >
                    <span
                      class="pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow transition duration-200 {plan.couponEnabled ? 'translate-x-3' : 'translate-x-0'}"
                    ></span>
                  </button>
                </div>
                <div class="flex flex-wrap gap-1.5">
                  {#each plan.coupons as c (c.code)}
                    <span
                      class="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-mono {plan.couponEnabled && c.enabled !== false
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                        : 'border-border bg-surface-2/60 text-text-subtle line-through'}"
                    >
                      <span>{c.code}</span>
                      <span class="text-[9px] opacity-80">
                        ({c.usedCount ?? 0}/{c.maxUses > 0 ? c.maxUses : '∞'})
                      </span>
                      {#if c.expiresAt}
                        <span class="text-[9px] opacity-75">· Exp {String(c.expiresAt).slice(0, 10)}</span>
                      {/if}
                    </span>
                  {/each}
                </div>
              </div>
            {/if}
          </div>
        </div>
      {/each}
    </div>
  {/if}
</div>

{#if editorOpen}
  <div use:portal class="fixed inset-0 z-[100] flex justify-end">
    <button
      type="button"
      class="absolute inset-0 bg-black/55 backdrop-blur-sm"
      aria-label="Close plan sheet"
      onclick={() => (editorOpen = false)}
    ></button>
    <div
      class="relative z-10 flex h-full w-[90vw] md:w-[40vw] flex-col border-l border-border-subtle bg-surface/95 backdrop-blur-xl shadow-[-16px_0_48px_-12px_rgba(0,0,0,0.75)]"
      role="dialog"
      aria-label={editingId ? 'Edit Project Plan' : 'New Project Plan'}
    >
      <div class="flex items-center justify-between border-b border-border px-4 py-2 shrink-0">
        <div class="leading-tight">
          <h3 class="text-sm font-semibold text-text-main">
            {editingId ? 'Edit Project Plan' : 'New Project Plan'}
          </h3>
          <p class="text-[11px] text-text-muted">{projectName}</p>
        </div>
        <button
          type="button"
          onclick={() => (editorOpen = false)}
          class="rounded-lg p-1 text-text-muted hover:text-text-main hover:bg-surface-2 cursor-pointer"
        >
          <X class="w-4 h-4" />
        </button>
      </div>

      <form onsubmit={savePlan} class="flex flex-1 flex-col overflow-hidden">
        <div class="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          {#if error}
            <div class="rounded-lg border border-red-500/40 bg-red-950/30 px-3 py-2 text-xs text-red-300" role="alert">
              {error}
            </div>
          {/if}

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label class="flex flex-col gap-1">
          <span class="text-xs text-text-muted">Plan Name (e.g. Starter, Pro)</span>
          <input
            bind:value={formName}
            required
            placeholder="Starter / Pro"
            class="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-text-main"
          />
        </label>
        <label class="flex flex-col gap-1">
          <span class="text-xs text-text-muted">Billing / Reset Period</span>
          <CustomSelect
            bind:value={formPeriod}
            options={PERIODS.map((p) => ({ value: p.id, label: p.label }))}
            ariaLabel="Billing / Reset Period"
            size="md"
            class="w-full"
          />
        </label>
      </div>

      <div class="flex flex-col gap-1">
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs text-text-muted">Description</span>
          <div class="flex items-center gap-1 rounded-md border border-border bg-surface-2/80 px-1 py-0.5">
            <button
              type="button"
              onclick={() => applyDescriptionFormat('bold')}
              title="Bold (<strong>)"
              class="rounded p-1 text-text-muted hover:text-text-main hover:bg-surface cursor-pointer"
            >
              <Bold class="w-3 h-3" />
            </button>
            <button
              type="button"
              onclick={() => applyDescriptionFormat('italic')}
              title="Italic (<em>)"
              class="rounded p-1 text-text-muted hover:text-text-main hover:bg-surface cursor-pointer"
            >
              <Italic class="w-3 h-3" />
            </button>
            <button
              type="button"
              onclick={() => applyDescriptionFormat('underline')}
              title="Underline (<u>)"
              class="rounded p-1 text-text-muted hover:text-text-main hover:bg-surface cursor-pointer"
            >
              <Underline class="w-3 h-3" />
            </button>
            <span class="h-3 w-px bg-border mx-0.5"></span>
            <button
              type="button"
              onclick={() => applyDescriptionFormat('ul')}
              title="Bullet List (<ul><li>)"
              class="rounded p-1 text-text-muted hover:text-text-main hover:bg-surface cursor-pointer"
            >
              <List class="w-3 h-3" />
            </button>
            <button
              type="button"
              onclick={() => applyDescriptionFormat('ol')}
              title="Numbered List (<ol><li>)"
              class="rounded p-1 text-text-muted hover:text-text-main hover:bg-surface cursor-pointer"
            >
              <ListOrdered class="w-3 h-3" />
            </button>
            <span class="h-3 w-px bg-border mx-0.5"></span>
            <button
              type="button"
              onclick={() => (showDescPreview = !showDescPreview)}
              title={showDescPreview ? 'Edit HTML' : 'Preview HTML'}
              class="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium cursor-pointer {showDescPreview ? 'bg-brand-500/20 text-brand-300' : 'text-text-muted hover:text-text-main hover:bg-surface'}"
            >
              <Eye class="w-3 h-3" />
              {showDescPreview ? 'Edit' : 'Preview'}
            </button>
          </div>
        </div>
        {#if showDescPreview}
          <div class="min-h-[84px] rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs text-text-main space-y-1 [&_ul]:list-disc [&_ul]:pl-4 [&_ol]:list-decimal [&_ol]:pl-4">
            {#if formDescription.trim()}
              {@html sanitizePlanHtml(formDescription)}
            {:else}
              <span class="text-text-subtle">Nothing to preview yet.</span>
            {/if}
          </div>
        {:else}
          <textarea
            bind:this={descriptionTextarea}
            bind:value={formDescription}
            rows={3}
            placeholder="Shown on your external website pricing card (supports HTML like <ul><li>...</li></ul>, <strong>...</strong>)"
            class="w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs text-text-main resize-y min-h-[84px]"
          ></textarea>
        {/if}
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div class="flex flex-col gap-1">
          <div class="flex items-center gap-2">
            <button
              type="button"
              role="switch"
              aria-checked={formShowOldPrice}
              aria-label="Toggle Old Price visibility"
              title="Toggle Old Price visibility"
              onclick={() => (formShowOldPrice = !formShowOldPrice)}
              class="relative inline-flex h-4 w-7 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 {formShowOldPrice ? 'bg-emerald-500' : 'bg-zinc-700'}"
            >
              <span
                class="pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow transition duration-200 {formShowOldPrice ? 'translate-x-3' : 'translate-x-0'}"
              ></span>
            </button>
            <span class="text-xs text-text-muted">Old Price ($ USD, optional)</span>
          </div>
          <input
            bind:value={formOldPriceUsd}
            disabled={!formShowOldPrice}
            inputmode="decimal"
            placeholder="e.g. 20.00"
            class="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm font-mono text-text-main disabled:opacity-45 disabled:cursor-not-allowed"
          />
        </div>
        <div class="flex flex-col gap-1">
          <div class="flex items-center gap-2">
            <button
              type="button"
              role="switch"
              aria-checked={formShowCurrentPrice}
              aria-label="Toggle Current Price visibility"
              title="Toggle Current Price visibility"
              onclick={() => (formShowCurrentPrice = !formShowCurrentPrice)}
              class="relative inline-flex h-4 w-7 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 {formShowCurrentPrice ? 'bg-emerald-500' : 'bg-zinc-700'}"
            >
              <span
                class="pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow transition duration-200 {formShowCurrentPrice ? 'translate-x-3' : 'translate-x-0'}"
              ></span>
            </button>
            <span class="text-xs text-text-muted">Current Price ($ USD, 0=Free)</span>
          </div>
          <input
            bind:value={formBudgetUsd}
            disabled={!formShowCurrentPrice}
            inputmode="decimal"
            placeholder="e.g. 10.00"
            class="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm font-mono text-text-main disabled:opacity-45 disabled:cursor-not-allowed"
          />
        </div>
      </div>

      <div class="space-y-3 rounded-xl border border-border bg-surface-2/50 p-3.5">
        <div class="text-xs font-semibold text-text-main">Promotion &amp; Badges (for External Website)</div>
        <div class="space-y-1.5">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <button
                type="button"
                role="switch"
                aria-checked={formShowOfferBadge}
                aria-label="Toggle Discount / Offer Badge"
                title="Toggle Discount / Offer Badge"
                onclick={() => (formShowOfferBadge = !formShowOfferBadge)}
                class="relative inline-flex h-4 w-7 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 {formShowOfferBadge ? 'bg-emerald-500' : 'bg-zinc-700'}"
              >
                <span
                  class="pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow transition duration-200 {formShowOfferBadge ? 'translate-x-3' : 'translate-x-0'}"
                ></span>
              </button>
              <span class="text-[11px] text-text-muted">Offer Badge (e.g. 50% OFF)</span>
            </div>
            <div class="flex items-center gap-2">
              <button
                type="button"
                role="switch"
                aria-checked={formIsRecommended}
                aria-label="Toggle Recommended badge"
                title="Toggle Recommended badge"
                onclick={() => (formIsRecommended = !formIsRecommended)}
                class="relative inline-flex h-4 w-7 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 {formIsRecommended ? 'bg-emerald-500' : 'bg-zinc-700'}"
              >
                <span
                  class="pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow transition duration-200 {formIsRecommended ? 'translate-x-3' : 'translate-x-0'}"
                ></span>
              </button>
              <span class="text-[11px] text-text-muted">Recommended</span>
            </div>
          </div>
          <input
            bind:value={formOfferLabel}
            disabled={!formShowOfferBadge}
            placeholder="e.g. 50% OFF"
            class="w-full rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-text-main disabled:opacity-45 disabled:cursor-not-allowed"
          />
        </div>
        <div class="space-y-1.5">
          <div class="flex items-center gap-2">
            <button
              type="button"
              role="switch"
              aria-checked={formShowAnnouncement}
              aria-label="Toggle announcement visibility"
              onclick={() => (formShowAnnouncement = !formShowAnnouncement)}
              class="relative inline-flex h-4 w-7 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 {formShowAnnouncement ? 'bg-emerald-500' : 'bg-zinc-700'}"
            >
              <span
                class="pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow transition duration-200 {formShowAnnouncement ? 'translate-x-3' : 'translate-x-0'}"
              ></span>
            </button>
            <span class="text-[11px] text-text-muted">Announcement Message</span>
          </div>
          <input
            bind:value={formAnnouncement}
            placeholder="e.g. Launch special: 50% off for first 3 months!"
            class="w-full rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-text-main"
          />
        </div>
      </div>

      <div class="space-y-3 rounded-xl border border-border bg-surface-2/50 p-3.5">
        <div class="flex items-center justify-between gap-2">
          <div>
            <div class="flex items-center gap-1.5">
              <Ticket class="w-3.5 h-3.5 text-brand-400" />
              <span class="text-xs font-semibold text-text-main">Coupon Codes</span>
            </div>
            <p class="text-[11px] text-text-subtle">
              Only a matching active coupon purchases this plan via API. Set Max Uses to 0 for unlimited.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={formCouponEnabled}
            aria-label="Toggle coupon codes for this plan"
            title={formCouponEnabled ? 'Coupons enabled' : 'Coupons disabled'}
            onclick={() => (formCouponEnabled = !formCouponEnabled)}
            class="relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 {formCouponEnabled ? 'bg-emerald-500' : 'bg-zinc-700'}"
          >
            <span
              class="pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition duration-200 {formCouponEnabled ? 'translate-x-4' : 'translate-x-0'}"
            ></span>
          </button>
        </div>

        <div class="flex flex-col sm:flex-row gap-2">
          <input
            bind:value={newCouponCode}
            placeholder="Coupon code (e.g. FREE100)"
            onkeydown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                addCoupon()
              }
            }}
            class="flex-1 min-w-0 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-mono uppercase text-text-main"
          />
          <div class="flex items-center gap-1.5">
            <input
              type="number"
              min="0"
              max="100"
              step="1"
              bind:value={newCouponDiscount}
              placeholder="% off"
              title="Discount percentage (0–100%)"
              class="w-20 rounded-lg border border-border bg-surface px-2 py-1.5 text-xs font-mono text-text-main"
            />
            <input
              type="number"
              min="0"
              step="1"
              bind:value={newCouponMaxUses}
              placeholder="Max uses (0=∞)"
              title="Max redemptions (0 = Unlimited)"
              class="w-28 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-mono text-text-main"
            />
            <input
              type="date"
              bind:value={newCouponExpiresAt}
              title="Expiry date (optional)"
              aria-label="Coupon expiry date"
              class="w-34 rounded-lg border border-border bg-surface px-2 py-1.5 text-xs font-mono text-text-main"
            />
            <button
              type="button"
              onclick={addCoupon}
              class="inline-flex items-center gap-1 rounded-lg bg-brand-600 hover:bg-brand-500 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer shrink-0"
            >
              <Plus class="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </div>
        </div>

        {#if formCoupons.length > 0}
          <div class="space-y-1.5">
            {#each formCoupons as coupon, idx (coupon.code)}
              <div class="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-2.5 py-1.5">
                <div class="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={coupon.enabled !== false}
                    aria-label="Toggle coupon {coupon.code}"
                    onclick={() => {
                      const nextActive = !(coupon.active !== undefined ? coupon.active : coupon.enabled !== false)
                      formCoupons = formCoupons.map((c, i) =>
                        i === idx ? { ...c, active: nextActive, enabled: nextActive } : c,
                      )
                    }}
                    class="relative inline-flex h-4 w-7 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 {coupon.enabled !== false ? 'bg-emerald-500' : 'bg-zinc-700'}"
                  >
                    <span
                      class="pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow transition duration-200 {coupon.enabled !== false ? 'translate-x-3' : 'translate-x-0'}"
                    ></span>
                  </button>
                  <span class="font-mono text-xs font-semibold text-text-main truncate">{coupon.code}</span>
                  <span class="text-[10px] font-mono text-text-subtle shrink-0">
                    Used: {coupon.usedCount ?? 0}/{coupon.maxUses > 0 ? coupon.maxUses : '∞'}
                  </span>
                </div>
                <div class="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                  <label class="flex items-center gap-1 text-[10px] text-text-muted">
                    <span>Off %:</span>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="1"
                      value={coupon.discountPercent ?? 0}
                      oninput={(e) => {
                        const val = Math.max(0, Math.min(100, Number((e.currentTarget as HTMLInputElement).value) || 0))
                        formCoupons = formCoupons.map((c, i) => (i === idx ? { ...c, discountPercent: val } : c))
                      }}
                      class="w-14 rounded border border-border bg-surface-2 px-1.5 py-0.5 text-[11px] font-mono text-text-main"
                    />
                  </label>
                  <label class="flex items-center gap-1 text-[10px] text-text-muted">
                    <span>Expiry:</span>
                    <input
                      type="date"
                      value={coupon.expiresAt ? String(coupon.expiresAt).slice(0, 10) : ''}
                      oninput={(e) => {
                        const val = (e.currentTarget as HTMLInputElement).value
                        formCoupons = formCoupons.map((c, i) => (i === idx ? { ...c, expiresAt: val || null } : c))
                      }}
                      class="rounded border border-border bg-surface-2 px-1.5 py-0.5 text-[11px] font-mono text-text-main"
                    />
                  </label>
                  <label class="flex items-center gap-1 text-[10px] text-text-muted">
                    <span>Limit:</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={coupon.maxUses}
                      oninput={(e) => {
                        const val = Math.max(0, Math.floor(Number((e.currentTarget as HTMLInputElement).value) || 0))
                        formCoupons = formCoupons.map((c, i) => (i === idx ? { ...c, maxUses: val } : c))
                      }}
                      class="w-16 rounded border border-border bg-surface-2 px-1.5 py-0.5 text-[11px] font-mono text-text-main"
                    />
                  </label>
                  <button
                    type="button"
                    onclick={() => removeCoupon(coupon.code)}
                    class="rounded p-1 text-text-muted hover:text-red-400 cursor-pointer"
                    title="Remove coupon"
                  >
                    <Trash2 class="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            {/each}
          </div>
        {/if}
      </div>

      <div class="space-y-3 rounded-xl border border-border bg-surface-2/50 p-3.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div class="flex items-center gap-2">
              <span class="text-xs font-semibold text-text-main">Select Model</span>
              {#if selectedCount > 0}
                <span class="rounded-full bg-brand-500/20 border border-brand-500/35 px-2 py-0.5 text-[10px] font-semibold text-brand-300">
                  {selectedCount} selected
                </span>
              {/if}
            </div>
            <div class="text-[11px] text-text-subtle">
              Loads AI models and combos with their saved Pipe Models settings (context windows, pricing, aliases, offers, and limits). Adjust per-model limits for this plan (0 = Unlimited).
            </div>
          </div>

          <div class="flex items-center gap-1.5">
            <button
              type="button"
              onclick={() => void loadPipeModels(true)}
              disabled={loadingPipeModels}
              title="Load models with Pipe Models settings"
              aria-label="Load models with Pipe Models settings"
              class="inline-flex items-center justify-center rounded-md border border-border p-1 text-text-muted hover:text-text-main hover:bg-surface disabled:opacity-50 cursor-pointer"
            >
              <span class="inline-flex {loadingPipeModels ? 'animate-spin' : ''}">
                <RotateCw class="w-3.5 h-3.5" />
              </span>
            </button>

            {#if pipeModels.length > 0}
              <button
                type="button"
                onclick={selectAllFilteredModels}
                class="rounded-md border border-border px-2 py-1 text-[11px] text-text-muted hover:text-text-main hover:bg-surface cursor-pointer"
              >
                Select All
              </button>
              {#if selectedCount > 0}
                <button
                  type="button"
                  onclick={clearSelectedModels}
                  class="rounded-md border border-border px-2 py-1 text-[11px] text-text-muted hover:text-red-300 hover:bg-surface cursor-pointer"
                >
                  Clear
                </button>
              {/if}
            {/if}
          </div>
        </div>

        {#if pipeModels.length > 4}
          <div class="relative">
            <Search class="w-3.5 h-3.5 text-text-subtle absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              bind:value={modelSearch}
              placeholder="Filter pipe models or combos..."
              class="w-full rounded-lg border border-border bg-surface pl-8 pr-3 py-1.5 text-xs text-text-main placeholder:text-text-subtle"
            />
          </div>
        {/if}

        {#if loadingPipeModels && pipeModels.length === 0}
          <div class="flex items-center gap-2 py-3 text-xs text-text-subtle">
            <Loader2 class="w-3.5 h-3.5 animate-spin" />
            Loading Pipe Models...
          </div>
        {:else if pipeModels.length === 0}
          <div class="rounded-lg border border-border/70 bg-surface/60 px-3 py-3 text-xs text-text-subtle">
            No combos or AI models configured in Pipe Models for this project yet.
          </div>
        {:else if filteredPipeModels.length === 0}
          <div class="rounded-lg border border-border/70 bg-surface/60 px-3 py-3 text-xs text-text-subtle">
            No models match "{modelSearch}".
          </div>
        {:else}
          <div class="max-h-[520px] overflow-y-auto space-y-2 pr-0.5">
            {#each filteredPipeModels as m (m.key)}
              {@const sel = selectedModelsMap[m.modelTarget]}
              {@const isSelected = Boolean(sel?.selected)}
              <div
                class="rounded-lg border transition-colors p-2.5 space-y-2 {isSelected
                  ? 'border-brand-500/50 bg-brand-500/10'
                  : 'border-border/80 bg-surface/70 hover:border-border'}"
              >
                <label class="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onchange={() => toggleModelSelection(m.modelTarget)}
                    class="mt-0.5 rounded border-border accent-brand-500 cursor-pointer"
                  />
                  <div class="min-w-0 flex-1 space-y-1">
                    <div class="flex flex-wrap items-center gap-1.5">
                      {#if m.isCombo}
                        <Layers class="w-3.5 h-3.5 text-purple-400 shrink-0" />
                      {:else}
                        <Cpu class="w-3.5 h-3.5 text-brand-400 shrink-0" />
                      {/if}
                      <span class="text-xs font-semibold font-mono text-text-main truncate" title={m.displayName}>
                        {m.displayName}
                      </span>

                      <span
                        class="rounded-full border px-1.5 py-0.2 text-[10px] font-medium {m.isCombo
                          ? 'border-purple-500/40 bg-purple-500/15 text-purple-300'
                          : 'border-border bg-surface-2 text-text-muted'}"
                      >
                        {m.providerLabel}
                      </span>

                      <span
                        class="rounded-full px-1.5 py-0.2 text-[10px] font-semibold {m.isFree
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                          : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'}"
                      >
                        {m.isFree ? 'FREE' : 'PAID'}
                      </span>

                      {#if !m.isActive}
                        <span class="rounded-full border border-red-500/30 bg-red-500/10 px-1.5 py-0.2 text-[10px] text-red-300">
                          Inactive
                        </span>
                      {/if}
                    </div>

                    <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px] font-mono text-text-subtle">
                      <span class="truncate" title={m.modelTarget}>
                        {m.customAlias ? `Alias: ${m.customAlias}` : m.modelTarget}
                      </span>

                      {#if m.contextWindow > 0}
                        <span class="text-text-muted" title={`Context Window: ${m.contextWindow.toLocaleString()}`}>
                          Ctx: {formatContext(m.contextWindow)}
                        </span>
                      {/if}
                      {#if m.maxInputTokens > 0}
                        <span title={`Max Input: ${m.maxInputTokens.toLocaleString()}`}>
                          In: {formatContext(m.maxInputTokens)}
                        </span>
                      {/if}
                      {#if m.maxCacheTokens > 0}
                        <span title={`Cache Context: ${m.maxCacheTokens.toLocaleString()}`}>
                          Cache: {formatContext(m.maxCacheTokens)}
                        </span>
                      {/if}
                      {#if m.maxOutputTokens > 0}
                        <span title={`Max Output: ${m.maxOutputTokens.toLocaleString()}`}>
                          Out: {formatContext(m.maxOutputTokens)}
                        </span>
                      {/if}

                      {#if m.priceLabel}
                        <span class="text-purple-300">{m.priceLabel}</span>
                      {:else if !m.isFree && ((m.inputPrice ?? 0) > 0 || (m.cachePrice ?? 0) > 0 || (m.outputPrice ?? 0) > 0)}
                        <span>
                          ${m.inputPrice ?? 0}/{(m.cachePrice ?? 0) > 0 ? `$${m.cachePrice}/` : ''}${m.outputPrice ?? 0}
                        </span>
                      {/if}

                      {#if m.quotaMultiplier && m.quotaMultiplier > 0 && m.quotaMultiplier !== 1}
                        <span>{m.quotaMultiplier}x quota</span>
                      {/if}

                      {#if m.isCombo && (m.comboStrategy || m.comboModelsCount !== undefined)}
                        <span>
                          {m.comboStrategy || 'combo'}{m.comboModelsCount !== undefined ? ` · ${m.comboModelsCount} models` : ''}
                        </span>
                      {/if}

                      {#if m.offerMessage}
                        <span class="text-amber-300/90 truncate max-w-[14rem]" title={`Offer: ${m.offerMessage}`}>
                          Offer: {m.offerMessage}
                        </span>
                      {/if}

                      {#if (m.pipeConsumedTokens ?? 0) > 0 || m.pipeResetWindow || m.pipeOnExhaustion}
                        <span class="text-brand-300/90">
                          {m.pipeResetWindow ? `${m.pipeResetWindow}` : ''}{m.pipeOnExhaustion ? ` · ${m.pipeOnExhaustion}${m.pipeOnExhaustion === 'fallback' && m.pipeFallbackTarget ? `→${m.pipeFallbackTarget}` : ''}` : ''}{(m.pipeConsumedTokens ?? 0) > 0 ? ` · Used: ${formatTokens(m.pipeConsumedTokens)}` : ''}
                        </span>
                      {/if}
                    </div>
                  </div>
                </label>

                {#if isSelected}
                  {@const isTtsModel = isTtsPlanModel(m.modelTarget, m.label)}
                  <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1.5 border-t border-border/60 pl-6">
                    <label class="flex flex-col gap-0.5">
                      <span class="text-[10px] text-text-subtle">{isTtsModel ? 'Input Tokens M (0 = Unlim)' : 'Tokens M (0 = Unlim)'}</span>
                      <input
                        value={sel?.tokensM ?? ''}
                        oninput={(e) =>
                          updateModelLimit(m.modelTarget, { tokensM: (e.currentTarget as HTMLInputElement).value })}
                        inputmode="decimal"
                        placeholder="0 (Unlim)"
                        class="rounded-md border border-border bg-surface px-2 py-1 text-xs font-mono text-text-main"
                      />
                    </label>
                    <label class="flex flex-col gap-0.5">
                      <span class="text-[10px] text-text-subtle">RPM Limit (0 = Unlim)</span>
                      <input
                        value={sel?.rpmLimit ?? ''}
                        oninput={(e) =>
                          updateModelLimit(m.modelTarget, { rpmLimit: (e.currentTarget as HTMLInputElement).value })}
                        inputmode="numeric"
                        placeholder="0 (Unlim)"
                        class="rounded-md border border-border bg-surface px-2 py-1 text-xs font-mono text-text-main"
                      />
                    </label>
                    {#if isTtsModel}
                      <label class="flex flex-col gap-0.5">
                        <span class="text-[10px] text-text-subtle">Max Output Sec (0 = Unlim)</span>
                        <input
                          value={sel?.maxOutputSec ?? ''}
                          oninput={(e) =>
                            updateModelLimit(m.modelTarget, { maxOutputSec: (e.currentTarget as HTMLInputElement).value })}
                          inputmode="decimal"
                          placeholder="0 (Unlim)"
                          class="rounded-md border border-border bg-surface px-2 py-1 text-xs font-mono text-text-main"
                        />
                      </label>
                    {:else}
                      <label class="flex flex-col gap-0.5">
                        <span class="text-[10px] text-text-subtle">Max Queue Req (0 = Unlim)</span>
                        <input
                          value={sel?.maxQueueReq ?? ''}
                          oninput={(e) =>
                            updateModelLimit(m.modelTarget, { maxQueueReq: (e.currentTarget as HTMLInputElement).value })}
                          inputmode="numeric"
                          placeholder="0 (Unlim)"
                          class="rounded-md border border-border bg-surface px-2 py-1 text-xs font-mono text-text-main"
                        />
                      </label>
                    {/if}
                  </div>
                {/if}
              </div>
            {/each}
          </div>
        {/if}
      </div>

        </div>

        <div class="flex items-center justify-end gap-2 border-t border-border px-4 py-2 shrink-0">
          <button
            type="button"
            onclick={() => (editorOpen = false)}
            class="rounded-lg border border-border px-3 py-1.5 text-xs text-text-muted hover:text-text-main cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            class="inline-flex items-center gap-1.5 rounded-lg bg-brand-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-50 cursor-pointer"
          >
            {#if saving}
              <Loader2 class="w-3.5 h-3.5 animate-spin" />
            {/if}
            Save Plan
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}
