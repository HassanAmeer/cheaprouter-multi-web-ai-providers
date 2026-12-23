<script lang="ts">
  import { onMount } from 'svelte'
  import CustomSelect from '../lib/ui/CustomSelect.svelte'
  import { ArrowLeft, Save, RotateCw, AlertCircle, Check, Info, Infinity as InfinityIcon, ShieldAlert, Key, Server, Search, ChevronDown, ChevronRight } from 'lucide-svelte'
  import { api, type ResellerUser, type ModelLimitPolicy, type LimitsTargetOption, type CurationModelItem, type Combo, type UserModelLimit, type APIKey, type Plan, type UserCustomProviderKey } from '../api/client'
  import { notifications } from '../lib/notifications'
  import { getWebsiteScope } from '../lib/websiteScope.svelte'
  import { getModelsByProviderId } from '../lib/models'
  import UserApiKeySheet from './users/UserApiKeySheet.svelte'
  import UserCustomProviderSheet from './users/UserCustomProviderSheet.svelte'
  import Skeleton from '../lib/ui/Skeleton.svelte'

  interface Props {
    userId: string
    onBack: () => void
  }

  let { userId, onBack }: Props = $props()

  const scope = getWebsiteScope()

  interface BankModelOption {
    id: string
    targetType: 'model' | 'combo'
    targetId: string
    targetName: string
    providerId?: string
    customAlias?: string
    totalTokenPool?: number
  }

  let loading = $state(true)
  let refreshing = $state(false)
  let lastLoadedUserId = $state<string | null>(null)
  let lastLoadedWebsiteId = $state<string | undefined>(undefined)
  let saving = $state(false)
  let saved = $state(false)
  let error = $state<string | null>(null)
  let user = $state<ResellerUser | null>(null)
  let showKeySheet = $state(false)
  let showCustomProviderSheet = $state(false)
  let bankLimits = $state<BankModelOption[]>([])
  let availablePlans = $state<Plan[]>([])
  let selectedPlanId = $state('')
  let resettingLimit = $state(false)
  let userApiKeys = $state<APIKey[]>([])
  let userCustomProviders = $state<UserCustomProviderKey[]>([])
  let bankSearch = $state('')
  let showBankTooltip = $state(false)
  let profileExpanded = $state(false)

  // Editable form fields
  let formName = $state('')
  let formEmail = $state('')
  let formApiLink = $state('')
  let formPlanTier = $state('Free')
  let formPlanActivatedAt = $state('')
  let formPlanExpiresAt = $state('')
  let formRpmLimit = $state('60')
  let formIsBanned = $state(false)

  // Selected models from Limited Bank keyed by targetId
  let selectedModelMap = $state<Record<string, UserModelLimit>>({})

  function toDateInput(iso?: string): string {
    if (!iso) return ''
    return iso.slice(0, 10)
  }

  function formatNumber(n: number | undefined): string {
    return (n ?? 0).toLocaleString()
  }

  function formatTokensCompact(tokens: number): string {
    if (!tokens || tokens <= 0) return 'Unlimited'
    if (tokens >= 1_000_000_000) return `${(tokens / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B`
    if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
    if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1).replace(/\.0$/, '')}K`
    return String(tokens)
  }

  function parseUserPlanSetup(raw?: string | Record<string, unknown> | null): {
    planId?: string
    planName?: string
    planActivatedAt?: string
    planExpiresAt?: string
    tokenBudget: number
    tokensUsed: number
    rpmLimit: number
    allowedModels: string
    modelLimits: UserModelLimit[]
  } {
    if (!raw) {
      return { tokenBudget: 0, tokensUsed: 0, rpmLimit: 60, allowedModels: '', modelLimits: [] }
    }
    try {
      const p = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Record<string, unknown>
      return {
        planId: typeof p?.planId === 'string' ? p.planId : undefined,
        planName: typeof p?.planName === 'string' ? p.planName : undefined,
        planActivatedAt: typeof p?.planActivatedAt === 'string' ? p.planActivatedAt : undefined,
        planExpiresAt: typeof p?.planExpiresAt === 'string' ? p.planExpiresAt : undefined,
        tokenBudget: Number(p?.tokenBudget ?? 0) || 0,
        tokensUsed: Number(p?.tokensUsed ?? 0) || 0,
        rpmLimit: p?.rpmLimit !== undefined ? Number(p.rpmLimit) || 0 : 60,
        allowedModels: typeof p?.allowedModels === 'string' ? p.allowedModels : '',
        modelLimits: Array.isArray(p?.modelLimits) ? (p.modelLimits as UserModelLimit[]) : [],
      }
    } catch {
      return { tokenBudget: 0, tokensUsed: 0, rpmLimit: 60, allowedModels: '', modelLimits: [] }
    }
  }

  function hydrateFromUser(u: ResellerUser) {
    const setup = parseUserPlanSetup(u.planSetup)
    formName = u.userName || ''
    formEmail = u.userEmail || ''
    formApiLink = u.projectApiLink || ''
    formPlanTier = String(setup.planName || 'Free')
    formPlanActivatedAt = toDateInput(String(setup.planActivatedAt || u.createdAt || ''))
    formPlanExpiresAt = toDateInput(setup.planExpiresAt ? String(setup.planExpiresAt) : undefined)
    formRpmLimit = String(setup.rpmLimit ?? 60)
    formIsBanned = !!u.isBanned
    const planIdLower = String((setup as { planId?: string }).planId || '').trim().toLowerCase()
    const tierLower = String(setup.planName || '').trim().toLowerCase()
    const matchedPlan = availablePlans.find(
      (p) =>
        (planIdLower && p.id.toLowerCase() === planIdLower) ||
        (tierLower && (p.id.toLowerCase() === tierLower || p.name.toLowerCase() === tierLower)),
    )
    selectedPlanId = matchedPlan ? matchedPlan.id : (planIdLower ? String((setup as { planId?: string }).planId) : '')

    const hasModelLimits = Array.isArray(setup.modelLimits) && setup.modelLimits.length > 0
    const nextMap: Record<string, UserModelLimit> = {}
    if (hasModelLimits) {
      for (const ml of setup.modelLimits) {
        nextMap[ml.targetId] = {
          targetId: ml.targetId,
          targetName: ml.targetName || ml.targetId,
          providerId: ml.providerId,
          limitMode: ml.limitMode === 'limited' && ml.tokenLimit > 0 ? 'limited' : 'unlimited',
          tokenLimit: ml.limitMode === 'limited' ? ml.tokenLimit : 0,
          rpmLimit: ml.rpmLimit ?? 0,
        }
      }
    } else if (setup.allowedModels && setup.allowedModels.trim() && setup.allowedModels.trim() !== '*') {
      const ids = setup.allowedModels
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const perModel = setup.tokenBudget > 0 && ids.length > 0 ? Math.round(setup.tokenBudget / ids.length) : 0
      for (const id of ids) {
        nextMap[id] = {
          targetId: id,
          targetName: id,
          limitMode: perModel > 0 ? 'limited' : 'unlimited',
          tokenLimit: perModel,
        }
      }
    }
    selectedModelMap = nextMap
  }

  async function loadDetail(silent = false) {
    if (!silent) loading = true
    error = null
    try {
      const pid = scope.selectedWebsiteId
      const websiteId = pid && pid !== 'all' ? pid : undefined
      lastLoadedUserId = userId
      lastLoadedWebsiteId = pid
      const [usersRes, limitsRes, curationRes, combosRes, nodesRes, allKeysRes, customProvRes, plansRes] = await Promise.all([
        api.getResellerUsers(),
        api.getLimits(websiteId).catch(() => ({ limits: [] as ModelLimitPolicy[], targets: [] as LimitsTargetOption[] })),
        api.getModelCuration().catch(() => ({ models: [] as CurationModelItem[], providers: [] as string[] })),
        api.getCombos(websiteId).catch(() => [] as Combo[]),
        api.getProviderNodes().catch(() => ({ nodes: [] })),
        api.getApiKeys().catch(() => [] as APIKey[]),
        api.getUserCustomProviders(userId).catch(() => ({ keys: [] as UserCustomProviderKey[], count: 0 })),
        api.getPlans().catch(() => ({ plans: [] as Plan[] })),
      ])
      availablePlans = (plansRes?.plans || []).filter(
        (p) => !websiteId || !p.websiteId || p.websiteId === websiteId,
      )
      userApiKeys = (allKeysRes || []).filter((k) => k.userId === userId)
      userCustomProviders = customProvRes?.keys || []
      const found = (usersRes.users || []).find((u) => u.id === userId) || null
      if (!found) {
        user = null
        error = `User "${userId}" was not found.`
      } else {
        user = found
        hydrateFromUser(found)
      }

      // Mirror PipeModelsView: resolve project-scoped providers, selected AI models, Pipe Models, and Combos
      const customNodes = Array.isArray(nodesRes) ? nodesRes : nodesRes?.nodes || []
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
              allowedCombos = new Set(list.map((s) => String(s).toLowerCase()))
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

      const curationList = Array.isArray(curationRes?.models) ? curationRes.models : []
      const activePipeModels: CurationModelItem[] = curationList
        .filter((m) => {
          if (!m.isActive) return false
          const rawP = (m.providerId || '').toLowerCase()
          if (rawP === 'combo') {
            return !allowedCombos || allowedCombos.has((m.originalModelId || '').toLowerCase())
          }
          const canonicalP = nodeAliasMap.get(rawP) ?? rawP
          if (allowedProviders && !allowedProviders.has(canonicalP) && !allowedProviders.has(rawP)) {
            return false
          }
          if (projectModelsMap) {
            const allowedModelSet = projectModelsMap.get(canonicalP) ?? projectModelsMap.get(rawP)
            if (allowedModelSet && !allowedModelSet.has((m.originalModelId || '').toLowerCase())) {
              return false
            }
          }
          return true
        })
        .map((m) => {
          const mapped = nodeAliasMap.get((m.providerId || '').toLowerCase())
          return mapped ? { ...m, providerId: mapped } : m
        })

      if (allowedProviders) {
        const seenKeys = new Set(
          activePipeModels.map((m) => `${(m.providerId || '').toLowerCase()}::${(m.originalModelId || '').toLowerCase()}`)
        )
        const processedProviders = new Set<string>()
        for (const p of allowedProviders) {
          const canonicalP = nodeAliasMap.get(p) || p
          if (processedProviders.has(canonicalP)) continue
          processedProviders.add(canonicalP)
          const allowedModelSet = projectModelsMap?.get(canonicalP) ?? projectModelsMap?.get(p)
          const catModels = getModelsByProviderId(canonicalP) || getModelsByProviderId(p) || []
          for (const cm of catModels) {
            if (allowedModelSet && !allowedModelSet.has(cm.id.toLowerCase())) continue
            const k = `${canonicalP}::${cm.id.toLowerCase()}`
            if (seenKeys.has(k)) continue
            seenKeys.add(k)
            activePipeModels.push({
              providerId: canonicalP,
              providerName: canonicalP,
              originalModelId: cm.id,
              originalModelName: cm.name || cm.id,
              forShowModelId: cm.name || cm.id,
              forShowModelName: cm.id,
              isActive: true,
              isFree: true,
              originalContextWindow: 0,
              originalInputPrice: 0,
              originalCachePrice: 0,
              originalOutputPrice: 0,
            })
          }
          const matchedNode = customNodes.find(
            (n) =>
              n.id?.toLowerCase() === canonicalP ||
              n.prefix?.toLowerCase() === canonicalP ||
              n.name?.toLowerCase() === canonicalP ||
              n.id?.toLowerCase() === p ||
              n.prefix?.toLowerCase() === p ||
              n.name?.toLowerCase() === p
          )
          if (matchedNode && Array.isArray(matchedNode.modelIds)) {
            for (const mid of matchedNode.modelIds) {
              const mIdStr = typeof mid === 'string' ? mid.trim() : ''
              if (!mIdStr) continue
              if (allowedModelSet && !allowedModelSet.has(mIdStr.toLowerCase())) continue
              const k = `${canonicalP}::${mIdStr.toLowerCase()}`
              if (seenKeys.has(k)) continue
              seenKeys.add(k)
              activePipeModels.push({
                providerId: canonicalP,
                providerName: canonicalP,
                originalModelId: mIdStr,
                originalModelName: mIdStr,
                forShowModelId: mIdStr,
                forShowModelName: mIdStr,
                isActive: true,
                isFree: true,
                originalContextWindow: 0,
                originalInputPrice: 0,
                originalCachePrice: 0,
                originalOutputPrice: 0,
              })
            }
          }
        }
      }

      const hasCurationData = activePipeModels.length > 0
      const activePipeModelSet = new Set<string>()
      for (const m of activePipeModels) {
        if (m.providerId && m.originalModelId) {
          activePipeModelSet.add(`${m.providerId}/${m.originalModelId}`.toLowerCase())
        }
        if (m.originalModelId) {
          activePipeModelSet.add(m.originalModelId.toLowerCase())
        }
        if (m.forShowModelName) {
          activePipeModelSet.add(m.forShowModelName.toLowerCase())
        }
      }

      const merged = new Map<string, BankModelOption>()

      for (const l of limitsRes.limits || []) {
        if (hasCurationData && l.targetType === 'model' && !activePipeModelSet.has(l.targetId.toLowerCase())) {
          continue
        }
        if (allowedCombos && l.targetType === 'combo' && !allowedCombos.has(l.targetId.toLowerCase())) {
          continue
        }
        const key = l.targetId.toLowerCase()
        merged.set(key, {
          id: l.id || `limit-${l.targetId}`,
          targetType: l.targetType,
          targetId: l.targetId,
          targetName: l.targetName || l.targetId,
          providerId: l.providerId || (l.targetId.includes('/') ? l.targetId.split('/')[0] : undefined),
          totalTokenPool: l.totalTokenPool,
        })
      }

      for (const t of limitsRes.targets || []) {
        if (hasCurationData && t.type === 'model' && !activePipeModelSet.has(t.id.toLowerCase())) {
          continue
        }
        if (allowedCombos && t.type === 'combo' && !allowedCombos.has(t.id.toLowerCase())) {
          continue
        }
        const key = t.id.toLowerCase()
        if (!merged.has(key)) {
          merged.set(key, {
            id: `target-${t.type}-${t.id}`,
            targetType: t.type,
            targetId: t.id,
            targetName: t.name || t.id,
            providerId: t.providerId || (t.id.includes('/') ? t.id.split('/')[0] : undefined),
          })
        }
      }

      for (const m of activePipeModels) {
        if (m.providerId === 'combo') continue
        const fullId = m.providerId ? `${m.providerId}/${m.originalModelId}` : m.originalModelId
        const key = fullId.toLowerCase()
        const existing = merged.get(key)
        if (!existing) {
          merged.set(key, {
            id: `pipe-${fullId}`,
            targetType: 'model',
            targetId: (m.forShowModelName || '').trim() || fullId,
            targetName: (m.forShowModelId || '').trim() || m.originalModelName || m.originalModelId || fullId,
            providerId: m.providerId,
            customAlias: (m.forShowModelName || '').trim() || undefined,
          })
        } else if (m.forShowModelName && !existing.customAlias) {
          existing.customAlias = m.forShowModelName.trim()
        }
      }

      for (const c of combosRes || []) {
        const cid = (c.name || c.id || '').trim()
        if (!cid) continue
        if (allowedCombos && !allowedCombos.has(cid.toLowerCase()) && !allowedCombos.has((c.id || '').toLowerCase())) {
          continue
        }
        const key = cid.toLowerCase()
        if (!merged.has(key)) {
          merged.set(key, {
            id: `combo-${cid}`,
            targetType: 'combo',
            targetId: cid,
            targetName: cid,
            providerId: 'combo',
          })
        }
      }

      bankLimits = Array.from(merged.values())
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to load user details'
    } finally {
      loading = false
    }
  }

  async function handleRefresh() {
    if (loading || refreshing) return
    refreshing = true
    const startedAt = Date.now()
    try {
      await loadDetail(true)
      const elapsed = Date.now() - startedAt
      if (elapsed < 350) {
        await new Promise((r) => setTimeout(r, 350 - elapsed))
      }
      if (error) {
        notifications.error(error)
      } else {
        notifications.success('User details refreshed')
      }
    } finally {
      refreshing = false
    }
  }

  onMount(() => {
    loadDetail()
  })

  $effect(() => {
    const pid = scope.selectedWebsiteId
    if (lastLoadedUserId !== null && (userId !== lastLoadedUserId || pid !== lastLoadedWebsiteId)) {
      loadDetail()
    }
  })

  let purchasedPlanId = $derived.by(() => {
    const setup = user ? parseUserPlanSetup(user.planSetup) : null
    const tierLower = String(setup?.planName || '').trim().toLowerCase()
    if (!tierLower) return ''
    return (
      availablePlans.find(
        (p) => p.id.toLowerCase() === tierLower || p.name.toLowerCase() === tierLower,
      )?.id || ''
    )
  })

  let selectedPlan = $derived(availablePlans.find((p) => p.id === selectedPlanId) ?? null)

  function findBankOptionForModel(rawModel: string): BankModelOption | undefined {
    const needle = rawModel.trim().toLowerCase()
    if (!needle) return undefined
    return bankLimits.find(
      (b) =>
        b.targetId.toLowerCase() === needle ||
        (b.customAlias && b.customAlias.toLowerCase() === needle) ||
        b.targetName.toLowerCase() === needle ||
        (b.providerId && `${b.providerId}/${b.targetId}`.toLowerCase() === needle),
    )
  }

  let planScopedBankLimits = $derived.by(() => {
    if (!selectedPlan) return bankLimits
    const seen = new Set<string>()
    const items: BankModelOption[] = []
    for (const r of selectedPlan.assignedModels ?? []) {
      const ruleObj = r as Record<string, unknown>
      const refId = String(ruleObj.refidfrompipemodel || ruleObj.selectedPipeModelId || '').trim()
      const ruleModelId = String(ruleObj.modelId || r.model || '').trim()
      const ruleModelName = String(ruleObj.modelName || '').trim()
      const raw = ruleModelId || refId || ruleModelName
      if (!raw) continue
      const key = raw.toLowerCase()
      if (seen.has(key)) continue
      if (refId) seen.add(refId.toLowerCase())
      seen.add(key)
      const meta = findBankOptionForModel(ruleModelId || refId || raw)
      const displayId = ruleModelId || meta?.targetId || raw
      const displayName = ruleModelName || meta?.targetName || displayId
      items.push({
        id: `plan-${selectedPlan.id}-${refId || raw}`,
        targetType: meta?.targetType ?? 'model',
        targetId: displayId,
        targetName: displayName,
        providerId: meta?.providerId || (refId.includes('::') ? refId.split('::')[0] : raw.includes('/') ? raw.split('/')[0] : undefined),
        customAlias: meta?.customAlias,
        totalTokenPool: meta?.totalTokenPool,
      })
    }
    for (const am of selectedPlan.allowedModels ?? []) {
      const raw = (am || '').trim()
      if (!raw) continue
      const key = raw.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      const meta = findBankOptionForModel(raw)
      items.push({
        id: `plan-${selectedPlan.id}-${raw}`,
        targetType: meta?.targetType ?? 'model',
        targetId: raw,
        targetName: meta?.targetName || raw,
        providerId: meta?.providerId || (raw.includes('/') ? raw.split('/')[0] : undefined),
        customAlias: meta?.customAlias,
        totalTokenPool: meta?.totalTokenPool,
      })
    }
    return items
  })

  let filteredBankLimits = $derived.by(() => {
    const q = bankSearch.trim().toLowerCase()
    if (!q) return planScopedBankLimits
    return planScopedBankLimits.filter(
      (item) =>
        item.targetId.toLowerCase().includes(q) ||
        (item.targetName || '').toLowerCase().includes(q) ||
        (item.providerId || '').toLowerCase().includes(q),
    )
  })

  let limitedModelsCount = $derived(
    planScopedBankLimits.filter((p) => {
      const m = selectedModelMap[p.targetId]
      return m?.limitMode === 'limited' && m.tokenLimit > 0
    }).length,
  )

  let computedTokenBudget = $derived.by(() => {
    return planScopedBankLimits.reduce((sum, p) => {
      const m = selectedModelMap[p.targetId]
      if (m?.limitMode === 'limited' && m.tokenLimit > 0) {
        return sum + m.tokenLimit
      }
      return sum
    }, 0)
  })

  let effectivePlanMode = $derived<'unlimited' | 'limited'>(
    computedTokenBudget > 0 || limitedModelsCount > 0 ? 'limited' : 'unlimited',
  )

  function applyPlanPreset(planId: string) {
    selectedPlanId = planId
    const plan = availablePlans.find((p) => p.id === planId)
    if (!plan) return
    formPlanTier = plan.name
    const now = new Date()
    if (!formPlanActivatedAt) {
      formPlanActivatedAt = now.toISOString().slice(0, 10)
    }
    if (plan.period === 'daily') {
      formPlanExpiresAt = new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10)
    } else if (plan.period === 'weekly') {
      formPlanExpiresAt = new Date(now.getTime() + 7 * 86_400_000).toISOString().slice(0, 10)
    } else if (plan.period === 'monthly') {
      formPlanExpiresAt = new Date(now.getTime() + 30 * 86_400_000).toISOString().slice(0, 10)
    } else {
      formPlanExpiresAt = ''
    }
    const rules = plan.assignedModels ?? []
    const allowed = plan.allowedModels ?? []
    const nextMap: Record<string, UserModelLimit> = {}
    for (const r of rules) {
      const ruleObj = r as Record<string, unknown>
      const refId = String(ruleObj.refidfrompipemodel || ruleObj.selectedPipeModelId || '').trim()
      const ruleModelId = String(ruleObj.modelId || r.model || '').trim()
      const ruleModelName = String(ruleObj.modelName || '').trim()
      const raw = refId || ruleModelId || ruleModelName
      if (!raw) continue
      const match = findBankOptionForModel(ruleModelId || raw)
      const displayId = ruleModelId || match?.targetId || raw
      const displayName = ruleModelName || match?.targetName || displayId
      nextMap[raw] = {
        targetId: displayId,
        targetName: displayName,
        providerId: match?.providerId || (raw.includes('::') ? raw.split('::')[0] : raw.includes('/') ? raw.split('/')[0] : undefined),
        limitMode: r.tokenLimit && r.tokenLimit > 0 ? 'limited' : 'unlimited',
        tokenLimit: r.tokenLimit && r.tokenLimit > 0 ? r.tokenLimit : 0,
        rpmLimit: r.rpmLimit ?? 0,
      }
    }
    for (const am of allowed) {
      const raw = (am || '').trim()
      if (!raw || nextMap[raw]) continue
      const match = findBankOptionForModel(raw)
      nextMap[raw] = {
        targetId: raw,
        targetName: match?.targetName || raw,
        providerId: match?.providerId || (raw.includes('/') ? raw.split('/')[0] : undefined),
        limitMode: 'unlimited',
        tokenLimit: 0,
        rpmLimit: 0,
      }
    }
    selectedModelMap = nextMap
    void saveChanges()
  }

  async function resetUserLimits() {
    if (!user || resettingLimit) return
    const targetPlan =
      selectedPlan || availablePlans.find((p) => p.id === purchasedPlanId) || null
    const confirmMsg = targetPlan
      ? `Reset ${user.userName || user.userEmail || 'this user'}'s token usage to 0 and restore default limits for the "${targetPlan.name}" plan?`
      : `Reset ${user.userName || user.userEmail || 'this user'}'s token usage and limits?`
    if (typeof window !== 'undefined' && !window.confirm(confirmMsg)) {
      return
    }
    resettingLimit = true
    try {
      if (targetPlan) {
        applyPlanPreset(targetPlan.id)
        const now = new Date()
        const activatedIso = now.toISOString()
        const expiresIso =
          targetPlan.period === 'daily'
            ? new Date(now.getTime() + 86_400_000).toISOString()
            : targetPlan.period === 'weekly'
              ? new Date(now.getTime() + 7 * 86_400_000).toISOString()
              : targetPlan.period === 'monthly'
                ? new Date(now.getTime() + 30 * 86_400_000).toISOString()
                : undefined
        const resetModelLimits = Object.values(selectedModelMap)
        const resetBudget = resetModelLimits.reduce(
          (sum, m) => (m.limitMode === 'limited' && m.tokenLimit > 0 ? sum + m.tokenLimit : sum),
          0,
        )
        const resetMode: 'limited' | 'unlimited' = resetBudget > 0 ? 'limited' : 'unlimited'
        const resetAllowed =
          resetMode === 'unlimited' && resetModelLimits.length === 0
            ? '*'
            : resetModelLimits.map((m) => m.targetId).join(', ')
        await api.updateResellerUser({
          id: user.id,
          planMode: resetMode,
          planSetup: JSON.stringify({
            planId: targetPlan.id,
            planName: targetPlan.name,
            planActivatedAt: activatedIso,
            planExpiresAt: expiresIso,
            tokenBudget: resetBudget,
            tokensUsed: 0,
            rpmLimit: Math.max(0, Number(formRpmLimit) || 0),
            allowedModels: resetAllowed,
            modelLimits: resetModelLimits,
          }),
        })
        notifications.success(`Usage & limits reset to ${targetPlan.name} plan defaults`)
      } else {
        selectedModelMap = {}
        await api.updateResellerUser({
          id: user.id,
          planMode: 'unlimited',
          planSetup: JSON.stringify({
            tokenBudget: 0,
            tokensUsed: 0,
            rpmLimit: 0,
            allowedModels: '*',
            modelLimits: [],
          }),
        })
        notifications.success('User token usage & limits reset')
      }
      await loadDetail(true)
      await scope.loadWebsites()
    } catch (err) {
      notifications.error(err instanceof Error ? err.message : 'Failed to reset limits')
    } finally {
      resettingLimit = false
    }
  }

  function setModelPresetUnlimited(policy: BankModelOption) {
    const existingRpm = selectedModelMap[policy.targetId]?.rpmLimit ?? 0
    selectedModelMap = {
      ...selectedModelMap,
      [policy.targetId]: {
        targetId: policy.targetId,
        targetName: policy.targetName || policy.targetId,
        providerId: policy.providerId,
        limitMode: 'unlimited',
        tokenLimit: 0,
        rpmLimit: existingRpm,
      },
    }
  }

  function setModelPresetMillions(policy: BankModelOption, millions: number) {
    const cleanM = Math.max(0, Math.round(millions))
    const existingRpm = selectedModelMap[policy.targetId]?.rpmLimit ?? 0
    selectedModelMap = {
      ...selectedModelMap,
      [policy.targetId]: {
        targetId: policy.targetId,
        targetName: policy.targetName || policy.targetId,
        providerId: policy.providerId,
        limitMode: cleanM > 0 ? 'limited' : 'unlimited',
        tokenLimit: cleanM > 0 ? cleanM * 1_000_000 : 0,
        rpmLimit: existingRpm,
      },
    }
  }

  function setModelRpmLimit(policy: BankModelOption, rpm: number) {
    const cleanRpm = Math.max(0, Math.floor(rpm))
    const existing = selectedModelMap[policy.targetId]
    selectedModelMap = {
      ...selectedModelMap,
      [policy.targetId]: {
        targetId: policy.targetId,
        targetName: policy.targetName || policy.targetId,
        providerId: policy.providerId,
        limitMode: existing?.limitMode ?? 'unlimited',
        tokenLimit: existing?.tokenLimit ?? 0,
        rpmLimit: cleanRpm,
        maxQueueReq: (existing as any)?.maxQueueReq ?? 0,
      },
    }
  }

  function setModelMaxQueueReq(policy: BankModelOption, maxQueue: number) {
    const cleanQueue = Math.max(0, Math.floor(maxQueue))
    const existing = selectedModelMap[policy.targetId]
    selectedModelMap = {
      ...selectedModelMap,
      [policy.targetId]: {
        targetId: policy.targetId,
        targetName: policy.targetName || policy.targetId,
        providerId: policy.providerId,
        limitMode: existing?.limitMode ?? 'unlimited',
        tokenLimit: existing?.tokenLimit ?? 0,
        rpmLimit: existing?.rpmLimit ?? 0,
        maxQueueReq: cleanQueue,
      } as any,
    }
  }

  function getModelMillions(item?: UserModelLimit): number {
    if (!item || item.limitMode !== 'limited' || !item.tokenLimit) return 0
    return Math.round(item.tokenLimit / 1_000_000)
  }

  async function saveChanges() {
    if (!user) return
    saving = true
    error = null
    try {
      const modelLimits: UserModelLimit[] =
        effectivePlanMode === 'limited' || Object.keys(selectedModelMap).length > 0
          ? planScopedBankLimits.map((p) => {
              const existing = selectedModelMap[p.targetId]
              const rpm = existing?.rpmLimit ?? 0
              if (existing && existing.limitMode === 'limited' && existing.tokenLimit > 0) {
                return {
                  targetId: p.targetId,
                  targetName: p.targetName || p.targetId,
                  providerId: p.providerId,
                  limitMode: 'limited',
                  tokenLimit: existing.tokenLimit,
                  rpmLimit: rpm,
                }
              }
              return {
                targetId: p.targetId,
                targetName: p.targetName || p.targetId,
                providerId: p.providerId,
                limitMode: 'unlimited',
                tokenLimit: 0,
                rpmLimit: rpm,
              }
            })
          : []
      const allowedModels =
        effectivePlanMode === 'unlimited' && Object.keys(selectedModelMap).length === 0
          ? '*'
          : modelLimits.map((m) => m.targetId).join(', ')

      const payload: Partial<ResellerUser> = {
        id: user.id,
        userName: formName.trim(),
        userEmail: formEmail.trim(),
        projectApiLink: formApiLink.trim() || undefined,
        planMode: effectivePlanMode,
        planSetup: JSON.stringify({
          planId: selectedPlanId || undefined,
          planName: formPlanTier,
          planActivatedAt: formPlanActivatedAt
            ? new Date(`${formPlanActivatedAt}T00:00:00Z`).toISOString()
            : undefined,
          planExpiresAt: formPlanExpiresAt
            ? new Date(`${formPlanExpiresAt}T23:59:59Z`).toISOString()
            : undefined,
          tokenBudget: computedTokenBudget,
          tokensUsed: parseUserPlanSetup(user.planSetup).tokensUsed,
          rpmLimit: Math.max(0, Number(formRpmLimit) || 0),
          allowedModels,
          modelLimits,
          assignedModels: selectedPlan?.assignedModels ?? undefined,
        }),
        isBanned: formIsBanned,
      }

      await api.updateResellerUser(payload)
      saved = true
      setTimeout(() => (saved = false), 2000)
      notifications.success('User details & plan saved')
      await loadDetail(true)
      await scope.loadWebsites()
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('cheaprouter:refresh-api-keys'))
      }
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to save user changes'
      notifications.error(error)
    } finally {
      saving = false
    }
  }
</script>

<div class="space-y-6">
  <!-- Top Bar -->
  <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
    <div class="flex items-center gap-3">
      <button
        type="button"
        onclick={onBack}
        class="inline-flex items-center gap-1.5 rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-xs font-medium text-text-muted hover:text-text-main transition-colors cursor-pointer"
      >
        <ArrowLeft class="h-4 w-4" />
        <span>Back to Users</span>
      </button>
      {#if loading && (!user || user.id !== userId)}
        <div class="space-y-1.5">
          <div class="flex items-center gap-2.5">
            <Skeleton class="h-6 w-40" rounded="sm" />
            <Skeleton class="h-5 w-16" rounded="full" />
          </div>
          <Skeleton class="h-3.5 w-52" rounded="sm" />
        </div>
      {:else if user}
        <div>
          <div class="flex items-center gap-2.5">
            <h1 class="text-xl font-bold text-text-main">{user.userName || 'Unnamed User'}</h1>
            <span
              class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold {formIsBanned
                ? 'border-red-500/40 bg-red-500/10 text-red-400'
                : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'}"
            >
              <span class="h-1.5 w-1.5 rounded-full {formIsBanned ? 'bg-red-400' : 'bg-emerald-400'}"></span>
              {formIsBanned ? 'Disabled' : 'Active'}
            </span>
          </div>
          <p class="mt-0.5 font-code text-xs text-text-muted">
            {user.id} · {user.userEmail}
          </p>
        </div>
      {/if}
    </div>

    <div class="flex items-center gap-2">
      <button
        type="button"
        onclick={handleRefresh}
        disabled={loading || refreshing}
        class="inline-flex items-center gap-1.5 rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-xs font-medium text-text-muted hover:text-text-main transition-colors cursor-pointer disabled:opacity-50"
      >
        <RotateCw class="h-3.5 w-3.5 {loading || refreshing ? 'animate-spin' : ''}" />
        <span>Refresh</span>
      </button>
      {#if user}
        <button
          type="button"
          onclick={saveChanges}
          disabled={saving}
          class="inline-flex items-center gap-2 rounded-[10px] bg-brand-600 px-4 py-2 text-xs font-semibold text-white shadow-[0_4px_14px_-3px_rgba(168,85,247,0.55)] hover:bg-brand-500 transition-colors cursor-pointer disabled:opacity-50"
        >
          {#if saved}
            <Check class="h-4 w-4" />
            <span>Saved</span>
          {:else}
            <Save class="h-4 w-4" />
            <span>{saving ? 'Saving...' : 'Save Changes'}</span>
          {/if}
        </button>
      {/if}
    </div>
  </div>

  {#if error}
    <div class="flex items-center gap-2 rounded-[10px] border border-red-900/40 bg-red-950/30 px-4 py-3 text-xs text-red-400">
      <AlertCircle class="h-4 w-4 shrink-0" />
      <span>{error}</span>
    </div>
  {/if}

  {#if loading && (!user || user.id !== userId)}
    <div class="space-y-6" role="status" aria-label="Loading user details">
      <!-- Overview KPI Row Skeleton -->
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {#each Array(5) as _}
          <div class="rounded-[14px] border border-border-subtle bg-surface p-4 space-y-2.5">
            <Skeleton class="h-3 w-24" rounded="sm" />
            <Skeleton class="h-6 w-28" rounded="sm" />
            <Skeleton class="h-2.5 w-20" rounded="sm" />
          </div>
        {/each}
      </div>

      <!-- Account & Profile Details Skeleton -->
      <div class="rounded-[14px] border border-border-subtle bg-surface p-5">
        <div class="flex items-center justify-between gap-3">
          <div class="flex items-center gap-2.5">
            <Skeleton class="h-7 w-7" rounded="sm" />
            <div class="space-y-1.5">
              <Skeleton class="h-4 w-44" rounded="sm" />
              <Skeleton class="h-3 w-72 max-w-full" rounded="sm" />
            </div>
          </div>
          <Skeleton class="h-8 w-24" rounded="md" />
        </div>
      </div>

      <!-- API Keys Card Skeleton -->
      <div class="rounded-[14px] border border-border-subtle bg-surface p-5 space-y-4">
        <div class="flex items-start justify-between border-b border-border-subtle pb-3">
          <div class="flex items-start gap-2.5">
            <Skeleton class="h-8 w-8" rounded="sm" />
            <div class="space-y-1.5">
              <Skeleton class="h-4 w-24" rounded="sm" />
              <Skeleton class="h-3 w-64 max-w-full" rounded="sm" />
            </div>
          </div>
          <Skeleton class="h-5 w-8" rounded="full" />
        </div>
        <div class="space-y-2.5">
          {#each Array(2) as _}
            <div class="flex items-center justify-between gap-3 rounded-[10px] border border-border-subtle bg-surface-2/40 px-3.5 py-3">
              <div class="space-y-1.5">
                <Skeleton class="h-3.5 w-32" rounded="sm" />
                <Skeleton class="h-3 w-48" rounded="sm" />
              </div>
              <Skeleton class="h-5 w-9" rounded="full" />
            </div>
          {/each}
        </div>
      </div>

      <!-- Custom Providers Card Skeleton -->
      <div class="rounded-[14px] border border-border-subtle bg-surface p-5 space-y-4">
        <div class="flex items-start justify-between border-b border-border-subtle pb-3">
          <div class="flex items-start gap-2.5">
            <Skeleton class="h-8 w-8" rounded="sm" />
            <div class="space-y-1.5">
              <Skeleton class="h-4 w-32" rounded="sm" />
              <Skeleton class="h-3 w-72 max-w-full" rounded="sm" />
            </div>
          </div>
          <Skeleton class="h-5 w-8" rounded="full" />
        </div>
        <div class="flex items-center justify-between gap-3 rounded-[10px] border border-border-subtle bg-surface-2/40 px-3.5 py-3">
          <div class="space-y-1.5">
            <Skeleton class="h-3.5 w-36" rounded="sm" />
            <Skeleton class="h-3 w-44" rounded="sm" />
          </div>
          <Skeleton class="h-5 w-9" rounded="full" />
        </div>
      </div>
    </div>
  {:else if user}
    <!-- Overview KPI Row -->
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <div class="rounded-[12px] border border-border-subtle bg-surface p-4">
        <div class="text-[11px] font-medium uppercase tracking-wide text-text-muted">Plan Mode</div>
        <div class="mt-1.5 flex items-center gap-2">
          {#if effectivePlanMode === 'unlimited'}
            <InfinityIcon class="h-4 w-4 text-emerald-400" />
            <span class="text-base font-bold text-emerald-400">Unlimited</span>
          {:else}
            <ShieldAlert class="h-4 w-4 text-amber-400" />
            <span class="text-base font-bold text-amber-400">Limited</span>
          {/if}
          <span class="rounded-md bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-text-muted">
            {formPlanTier}
          </span>
        </div>
      </div>

      <div class="rounded-[12px] border border-border-subtle bg-surface p-4">
        <div class="flex items-center justify-between gap-2">
          <div class="text-[11px] font-medium uppercase tracking-wide text-text-muted">Tokens Used / Budget</div>
          <button
            type="button"
            onclick={resetUserLimits}
            disabled={resettingLimit}
            title="Reset user consumed tokens to 0"
            class="inline-flex items-center gap-1 rounded-md border border-border bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold text-text-muted hover:text-text-main hover:border-brand-500/40 cursor-pointer disabled:opacity-50"
          >
            <RotateCw class="h-2.5 w-2.5 {resettingLimit ? 'animate-spin' : ''}" />
            Reset
          </button>
        </div>
        <div class="mt-1.5 font-code text-base font-bold text-text-main">
          {formatNumber(parseUserPlanSetup(user.planSetup).tokensUsed)}
          <span class="text-xs font-normal text-text-muted">
            / {computedTokenBudget === 0 ? 'Unlimited' : formatTokensCompact(computedTokenBudget)}
          </span>
        </div>
      </div>

      <button
        type="button"
        onclick={() => (showKeySheet = true)}
        class="w-full text-left rounded-[12px] border border-border-subtle bg-surface p-4 hover:border-brand-500/40 hover:bg-surface-2/40 transition-colors cursor-pointer"
      >
        <div class="text-[11px] font-medium uppercase tracking-wide text-text-muted">API Keys</div>
        <div class="mt-1.5 flex items-center gap-2 text-xs">
          <Key class="h-4 w-4 text-brand-400" />
          <span class="font-code text-base font-bold text-emerald-400">
            {userApiKeys.length > 0 ? userApiKeys.filter((k) => k.isActive !== 0).length : (user.activeKeysCount ?? 0)}
          </span>
          <span class="text-text-subtle">/</span>
          <span class="font-code text-sm text-text-muted">
            {userApiKeys.length > 0 ? userApiKeys.filter((k) => k.isActive === 0).length : (user.inactiveKeysCount ?? 0)}
          </span>
        </div>
        <div class="mt-0.5 text-[10px] text-text-subtle">Platform-provided models</div>
      </button>

      <button
        type="button"
        onclick={() => (showCustomProviderSheet = true)}
        class="w-full text-left rounded-[12px] border border-border-subtle bg-surface p-4 hover:border-sky-500/40 hover:bg-surface-2/40 transition-colors cursor-pointer"
      >
        <div class="text-[11px] font-medium uppercase tracking-wide text-text-muted">Custom Providers</div>
        <div class="mt-1.5 flex items-center gap-2 text-xs">
          <Server class="h-4 w-4 text-sky-400" />
          <span class="font-code text-base font-bold text-text-main">
            {userCustomProviders.length > 0 ? userCustomProviders.length : (user.usersCustomProvider ?? 0)}
          </span>
        </div>
        <div class="mt-0.5 text-[10px] text-text-subtle">User base URL & external keys</div>
      </button>
    </div>

    <!-- Account & Profile Details (collapsed by default) -->
    <div class="rounded-[12px] border border-border-subtle bg-surface p-5">
      <div class="flex items-center justify-between gap-3 {profileExpanded ? 'border-b border-border-subtle pb-3' : ''}">
        <button
          type="button"
          onclick={() => (profileExpanded = !profileExpanded)}
          class="flex flex-1 items-center gap-2.5 text-left cursor-pointer group"
        >
          <span class="rounded-lg border border-border bg-surface-2 p-1.5 text-text-muted group-hover:text-text-main transition-colors">
            {#if profileExpanded}
              <ChevronDown class="h-4 w-4" />
            {:else}
              <ChevronRight class="h-4 w-4" />
            {/if}
          </span>
          <div>
            <h2 class="text-sm font-semibold text-text-main">Account & Profile Details</h2>
            <p class="text-xs text-text-muted">Edit user identity, subscription dates, rate limits, and account status.</p>
          </div>
        </button>
        <div class="inline-flex items-center gap-2.5 rounded-[10px] border border-border bg-surface-2 px-3 py-1.5 shrink-0">
          <span class="text-xs font-medium {!formIsBanned ? 'text-emerald-400' : 'text-text-muted'}">
            {!formIsBanned ? 'Active' : 'Disabled'}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={!formIsBanned}
            aria-label="Toggle user active status"
            onclick={() => (formIsBanned = !formIsBanned)}
            class="relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 {!formIsBanned
              ? 'bg-emerald-500'
              : 'bg-zinc-700'}"
            title={!formIsBanned ? 'User is Active — click to disable' : 'User is Disabled — click to activate'}
          >
            <span
              class="pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition duration-200 {!formIsBanned
                ? 'translate-x-4'
                : 'translate-x-0'}"
            ></span>
          </button>
        </div>
      </div>

      {#if profileExpanded}
      <div class="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label class="block space-y-1.5">
          <span class="text-xs font-medium text-text-muted">Name</span>
          <input
            type="text"
            bind:value={formName}
            placeholder="User display name"
            class="w-full rounded-[9px] border border-border bg-surface-2 px-3 py-2 text-xs text-text-main focus:border-brand-500/40 focus:outline-none"
          />
        </label>

        <label class="block space-y-1.5">
          <span class="text-xs font-medium text-text-muted">Email (Optional)</span>
          <input
            type="email"
            bind:value={formEmail}
            placeholder="user@example.com (optional)"
            class="w-full rounded-[9px] border border-border bg-surface-2 px-3 py-2 text-xs text-text-main focus:border-brand-500/40 focus:outline-none"
          />
        </label>

        <label class="block space-y-1.5 sm:col-span-2">
          <span class="text-xs font-medium text-text-muted">Project API Link</span>
          <input
            type="text"
            bind:value={formApiLink}
            placeholder="api.yourdomain.com/v1"
            class="w-full rounded-[9px] border border-border bg-surface-2 px-3 py-2 text-xs text-text-main focus:border-brand-500/40 focus:outline-none"
          />
          <span class="text-[10px] text-text-subtle">
            The public API link this user's requests are scoped to - not the project row id.
          </span>
        </label>
      </div>
      {/if}
    </div>

    <!-- Plan Mode & AI Model Limits -->
    <div class="rounded-[12px] border border-border-subtle bg-surface p-5 space-y-5">
      <div class="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle pb-3">
        <div>
          <h2 class="text-sm font-semibold text-text-main">Plan Access & AI Model Limits</h2>
          <p class="text-xs text-text-muted">
            Assign a saved Plan, edit plan dates, manage per-model token limits, or reset user limits.
          </p>
        </div>
        <button
          type="button"
          onclick={resetUserLimits}
          disabled={resettingLimit}
          class="inline-flex items-center gap-1.5 rounded-[9px] border border-border bg-surface-2 px-3 py-1.5 text-xs font-semibold text-text-main hover:border-brand-500/40 cursor-pointer disabled:opacity-50"
        >
          <RotateCw class="h-3.5 w-3.5 {resettingLimit ? 'animate-spin' : ''}" />
          {resettingLimit ? 'Resetting...' : 'Reset Limit & Usage'}
        </button>
      </div>

      <!-- Plan Selector & Plan Dates -->
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-3 rounded-[11px] border border-border bg-surface-2/40 p-3.5">
        <div class="space-y-1">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] font-medium text-text-muted">Assign Plan</span>
            {#if user && parseUserPlanSetup(user.planSetup).planName}
              <span class="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                Purchased: {String(parseUserPlanSetup(user.planSetup).planName)}
              </span>
            {/if}
          </div>
          <CustomSelect
            bind:value={selectedPlanId}
            onChange={(v) => applyPlanPreset(v)}
            ariaLabel="Assign Plan"
            options={
              availablePlans.length > 0
                ? availablePlans.map((p) => ({
                    value: p.id,
                    label:
                      p.id === purchasedPlanId
                        ? `${p.name} (${p.period}) ★ Purchased`
                        : `${p.name} (${p.period})`,
                  }))
                : [{ value: '', label: 'No plans created yet' }]
            }
          />
        </div>

        <div class="space-y-1">
          <label for="user-plan-activated-date" class="text-[11px] font-medium text-text-muted">Plan Start Date</label>
          <input
            id="user-plan-activated-date"
            type="date"
            bind:value={formPlanActivatedAt}
            class="w-full rounded-[8px] border border-border bg-surface px-2.5 py-1.5 text-xs font-mono text-text-main focus:border-brand-500/40 focus:outline-none"
          />
        </div>

        <div class="space-y-1">
          <label for="user-plan-expiry-date" class="text-[11px] font-medium text-text-muted">Plan Expiry Date</label>
          <input
            id="user-plan-expiry-date"
            type="date"
            bind:value={formPlanExpiresAt}
            class="w-full rounded-[8px] border border-border bg-surface px-2.5 py-1.5 text-xs font-mono text-text-main focus:border-brand-500/40 focus:outline-none"
          />
        </div>
      </div>

        <!-- Plan AI Models -->
        <div class="space-y-4 rounded-[11px] border border-border bg-surface-2/40 p-4">
          <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div class="flex items-center gap-2">
              <h3 class="text-xs font-semibold uppercase tracking-wide text-text-main">
                Plan AI Models
              </h3>

              <!-- Info Icon with Tooltip -->
              <div class="relative inline-flex items-center">
                <button
                  type="button"
                  aria-label="Plan models info"
                  title="AI models and limits loaded from the selected plan."
                  onmouseenter={() => (showBankTooltip = true)}
                  onmouseleave={() => (showBankTooltip = false)}
                  onfocus={() => (showBankTooltip = true)}
                  onblur={() => (showBankTooltip = false)}
                  onclick={() => (showBankTooltip = !showBankTooltip)}
                  class="inline-flex h-5 w-5 items-center justify-center rounded-full border border-border bg-surface text-text-muted hover:text-brand-400 hover:border-brand-500/50 transition-colors cursor-pointer"
                >
                  <Info class="h-3.5 w-3.5" />
                </button>
                {#if showBankTooltip}
                  <div
                    role="tooltip"
                    class="absolute left-0 top-7 z-30 w-72 rounded-[10px] border border-border bg-surface p-3 text-[11px] leading-relaxed text-text-main shadow-xl"
                  >
                    <p class="font-semibold text-brand-400">Plan Models</p>
                    <p class="mt-1 text-text-muted">
                      Only AI models configured inside the selected plan are shown here. Adjust Tokens (M) or RPM for this user anytime.
                    </p>
                  </div>
                {/if}
              </div>
            </div>

            <div class="flex items-center gap-2">
              <div class="relative">
                <Search class="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-subtle" />
                <input
                  type="text"
                  bind:value={bankSearch}
                  placeholder="Filter plan models..."
                  class="w-52 rounded-[8px] border border-border bg-surface pl-8 pr-3 py-1.5 text-xs text-text-main focus:border-brand-500/40 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {#if planScopedBankLimits.length === 0}
            <div class="rounded-[10px] border border-dashed border-border bg-surface p-6 text-center text-xs text-text-muted">
              No AI models are assigned to this plan.
            </div>
          {:else if filteredBankLimits.length === 0}
            <div class="rounded-[10px] border border-dashed border-border bg-surface p-6 text-center text-xs text-text-muted">
              No models match "{bankSearch}".
            </div>
          {:else}
            <div class="space-y-2.5">
              {#each filteredBankLimits as policy (policy.id)}
                {@const chosen = selectedModelMap[policy.targetId]}
                {@const isLimited = !!chosen && chosen.limitMode === 'limited' && chosen.tokenLimit > 0}
                {@const currentMillions = getModelMillions(chosen)}
                {@const currentRpm = chosen?.rpmLimit ?? 0}
                {@const currentMaxQueue = (chosen as any)?.maxQueueReq ?? 0}
                <div
                  class="rounded-[10px] border p-3.5 transition-colors {isLimited || currentRpm > 0
                    ? 'border-amber-500/50 bg-surface'
                    : 'border-border-subtle bg-surface/70 hover:border-border'}"
                >
                  <div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="text-xs font-semibold text-text-main">
                        {policy.targetName || policy.targetId}
                      </span>
                      <span class="rounded bg-surface-2 px-1.5 py-0.5 font-code text-[10px] text-text-muted">
                        {policy.targetId}
                      </span>
                      {#if policy.providerId}
                        <span class="rounded-full border border-border px-2 py-0.5 text-[10px] font-medium text-text-muted">
                          {policy.providerId}
                        </span>
                      {/if}
                      {#if policy.totalTokenPool && policy.totalTokenPool > 0}
                        <span class="text-[10px] text-text-subtle">
                          Pool: {formatTokensCompact(policy.totalTokenPool)}
                        </span>
                      {/if}
                    </div>

                    <div class="flex flex-wrap items-center gap-3">
                      <label class="flex items-center gap-1.5">
                        <span class="text-[10px] text-text-subtle">Tokens (M)</span>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={isLimited ? currentMillions : 0}
                          placeholder="0 = Unlimited"
                          oninput={(e) => {
                            const raw = (e.currentTarget as HTMLInputElement).value
                            if (raw === '' || Number(raw) <= 0) {
                              setModelPresetUnlimited(policy)
                            } else {
                              setModelPresetMillions(policy, Number(raw) || 0)
                            }
                          }}
                          class="w-24 rounded-[7px] border px-2 py-1 font-code text-[11px] text-text-main focus:border-brand-500/40 focus:outline-none {isLimited
                            ? 'border-amber-500/60 bg-surface-2'
                            : 'border-border bg-surface-2'}"
                        />
                      </label>

                      <label class="flex items-center gap-1.5">
                        <span class="text-[10px] text-text-subtle">RPM</span>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={currentRpm}
                          placeholder="0 = Unlimited"
                          oninput={(e) => {
                            const raw = (e.currentTarget as HTMLInputElement).value
                            setModelRpmLimit(policy, Number(raw) || 0)
                          }}
                          class="w-20 rounded-[7px] border px-2 py-1 font-code text-[11px] text-text-main focus:border-brand-500/40 focus:outline-none {currentRpm > 0
                            ? 'border-brand-500/60 bg-surface-2'
                            : 'border-border bg-surface-2'}"
                        />
                      </label>

                      <label class="flex items-center gap-1.5">
                        <span class="text-[10px] text-text-subtle">Max Queue</span>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={currentMaxQueue}
                          placeholder="0"
                          oninput={(e) => {
                            const raw = (e.currentTarget as HTMLInputElement).value
                            setModelMaxQueueReq(policy, Number(raw) || 0)
                          }}
                          class="w-20 rounded-[7px] border px-2 py-1 font-code text-[11px] text-text-main focus:border-brand-500/40 focus:outline-none {currentMaxQueue > 0
                            ? 'border-brand-500/60 bg-surface-2'
                            : 'border-border bg-surface-2'}"
                        />
                      </label>
                    </div>
                  </div>
                </div>
              {/each}
            </div>
          {/if}
        </div>
    </div>
  {/if}
</div>

<UserApiKeySheet
  {user}
  isOpen={showKeySheet}
  onClose={() => (showKeySheet = false)}
  onChanged={loadDetail}
/>

<UserCustomProviderSheet
  {user}
  isOpen={showCustomProviderSheet}
  onClose={() => (showCustomProviderSheet = false)}
  onChanged={loadDetail}
/>
