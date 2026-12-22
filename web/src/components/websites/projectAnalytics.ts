import type {
  APIKey,
  Combo,
  CurationModelItem,
  ModelLimitPolicy,
  ResellerUser,
  UserCustomProviderKey,
} from '../../api/client'
import { getModelsByProviderId } from '../../lib/models'

export interface ModelRateSummary {
  id: string
  name: string
  providerId: string
  inputPrice: number
  outputPrice: number
  combinedRate: number
}

export interface TopModelUsage {
  model: string
  tokens: number
  requests: number
  cost: number
}

export interface TopProviderUsage {
  provider: string
  tokens: number
  requests: number
  cost: number
  errors: number
}

export interface UsageStatsSummaryInput {
  totalRequests?: number
  totalPromptTokens?: number
  totalCompletionTokens?: number
  totalCachedTokens?: number
  totalCost?: number
  totalErrors?: number
  successRate?: number
  byProvider?: Record<
    string,
    {
      requests?: number
      promptTokens?: number
      completionTokens?: number
      cachedTokens?: number
      cost?: number
      errors?: number
    }
  >
  byModel?: Record<
    string,
    {
      requests?: number
      promptTokens?: number
      completionTokens?: number
      cost?: number
    }
  >
}

export interface SelectedProviderModelInput {
  providerId: string
  modelId: string
  name?: string
  contextWindow?: number
}

export interface ModelPriceHint {
  providerId: string
  modelId: string
  name?: string
  inputPrice?: number
  outputPrice?: number
  contextWindow?: number
}

export interface ModelContextSummary {
  id: string
  name: string
  providerId: string
  contextWindow: number
}

export interface ProjectAnalyticsSummary {
  combosTotal: number
  combosActive: number
  selectedProvidersCount: number
  connectedProvidersCount: number
  pipeModelsTotal: number
  pipeModelsActive: number
  freeModelsCount: number
  paidModelsCount: number
  lowestRateModel: ModelRateSummary | null
  highestRateModel: ModelRateSummary | null
  maxContextModel: ModelContextSummary | null
  minContextModel: ModelContextSummary | null
  totalTokens: number
  promptTokens: number
  completionTokens: number
  cachedTokens: number
  cacheHitPct: number
  totalRequests: number
  totalErrors: number
  totalCost: number
  successRate: number
  topModelByTokens: TopModelUsage | null
  topModels: TopModelUsage[]
  topProviders: TopProviderUsage[]
  customProvidersTotal: number
  customProvidersEnabled: number
  customProvidersDisabled: number
  usersTotal: number
  usersActive: number
  usersBanned: number
  apiKeysTotal: number
  apiKeysActive: number
  apiKeysDisabled: number
  planTier: string
  planMode: 'limited' | 'unlimited'
  rpmLimit: number
  tokenBudget: number
  budgetUsedTokens: number
  budgetUsedPct: number
  limitsTotal: number
  limitsActive: number
  limitsFallback: number
}

export function isModelAllowedForProject(
  modelId: string,
  allowedModels?: string,
): boolean {
  if (!allowedModels || allowedModels.trim() === '*' || allowedModels.trim() === '') {
    return true
  }
  const patterns = allowedModels
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean)
  if (patterns.length === 0) return true
  const m = modelId.toLowerCase()
  return patterns.some((p) => {
    if (p === '*' || p === m) return true
    if (p.endsWith('*')) return m.startsWith(p.slice(0, -1))
    return m.includes(p)
  })
}

function resolveCatalogContextWindow(providerId: string, modelId: string): number {
  const catModels = getModelsByProviderId(providerId) || []
  const mLow = modelId.toLowerCase()
  const stripped = mLow.includes('/') ? mLow.split('/').slice(1).join('/') : mLow
  const hit = catModels.find((cm) => {
    const cid = cm.id.toLowerCase()
    return cid === mLow || (stripped && cid === stripped)
  })
  if (!hit) return 0
  return Number(hit.contextLength || (hit as Record<string, unknown>).contextWindow || 0) || 0
}

function parseUserPlanSetup(raw?: string | Record<string, unknown> | null): {
  planId?: string
  planName?: string
  planActivatedAt?: string
  planExpiresAt?: string
  rpmLimit: number
  tokenBudget: number
  tokensUsed: number
  allowedModels: string
} {
  if (!raw) {
    return { rpmLimit: 0, tokenBudget: 0, tokensUsed: 0, allowedModels: '*' }
  }
  try {
    const parsed = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Record<string, unknown>
    return {
      planId: typeof parsed?.planId === 'string' ? parsed.planId : undefined,
      planName: typeof parsed?.planName === 'string' ? parsed.planName : undefined,
      planActivatedAt: typeof parsed?.planActivatedAt === 'string' ? parsed.planActivatedAt : undefined,
      planExpiresAt: typeof parsed?.planExpiresAt === 'string' ? parsed.planExpiresAt : undefined,
      rpmLimit: Number(parsed?.rpmLimit ?? 0) || 0,
      tokenBudget: Number(parsed?.tokenBudget ?? 0) || 0,
      tokensUsed: Number(parsed?.tokensUsed ?? 0) || 0,
      allowedModels: typeof parsed?.allowedModels === 'string' ? parsed.allowedModels : '*',
    }
  } catch {
    return { rpmLimit: 0, tokenBudget: 0, tokensUsed: 0, allowedModels: '*' }
  }
}

export function computeProjectAnalytics(params: {
  project: ResellerUser
  selectedProviderIds: string[]
  selectedProviderModels?: SelectedProviderModelInput[]
  modelPriceHints?: ModelPriceHint[]
  recordedComboIds?: string[]
  connectedProvidersCount: number
  combos: Combo[]
  curationModels: CurationModelItem[]
  usageStats: UsageStatsSummaryInput | null
  customProviderKeys: UserCustomProviderKey[]
  users: ResellerUser[]
  apiKeys: APIKey[]
  projectLimits?: ModelLimitPolicy[]
}): ProjectAnalyticsSummary {
  const {
    project,
    selectedProviderIds,
    selectedProviderModels,
    modelPriceHints = [],
    recordedComboIds,
    connectedProvidersCount,
    combos,
    curationModels,
    usageStats,
    customProviderKeys,
    users,
    apiKeys,
    projectLimits = [],
  } = params

  const recordedSet =
    recordedComboIds && recordedComboIds.length > 0
      ? new Set(recordedComboIds)
      : null
  const projectCombos = recordedSet
    ? combos.filter(
        (c) =>
          recordedSet.has(c.id) ||
          recordedSet.has(c.name) ||
          (c.userId || '') === project.id,
      )
    : combos.filter((c) => !c.userId || c.userId === project.id)
  const combosTotal = projectCombos.length
  const combosActive = projectCombos.filter(
    (c) => (c as { isActive?: boolean }).isActive !== false,
  ).length

  const selectedProviderSet = new Set(
    selectedProviderIds.map((p) => p.toLowerCase()),
  )

  const curationByKey = new Map<string, CurationModelItem>()
  for (const m of curationModels) {
    const pid = (m.providerId || '').toLowerCase()
    const mid = m.originalModelId.toLowerCase()
    curationByKey.set(`${pid}::${mid}`, m)
    const stripped = mid.includes('/') ? mid.split('/').slice(1).join('/') : mid
    if (stripped && stripped !== mid) {
      curationByKey.set(`${pid}::${stripped}`, m)
    }
    if (m.forShowModelName) {
      curationByKey.set(`${pid}::${m.forShowModelName.toLowerCase()}`, m)
    }
  }

  const priceHintByKey = new Map<
    string,
    { inputPrice: number; outputPrice: number; contextWindow: number; name?: string }
  >()
  for (const hint of modelPriceHints) {
    const pid = hint.providerId.toLowerCase()
    const mid = hint.modelId.toLowerCase()
    const keys = [`${pid}::${mid}`]
    if (mid.includes('/')) {
      keys.push(`${pid}::${mid.split('/').slice(1).join('/')}`)
    }
    const inP = Number(hint.inputPrice) || 0
    const outP = Number(hint.outputPrice) || 0
    const ctxW = Number(hint.contextWindow) || 0
    for (const key of keys) {
      const prev = priceHintByKey.get(key)
      priceHintByKey.set(key, {
        inputPrice: prev && prev.inputPrice > 0 ? prev.inputPrice : inP,
        outputPrice: prev && prev.outputPrice > 0 ? prev.outputPrice : outP,
        contextWindow: prev && prev.contextWindow > 0 ? prev.contextWindow : ctxW,
        name: prev?.name || hint.name,
      })
    }
  }

  const projectSetup = parseUserPlanSetup(project.planSetup)

  let scopedPipeModels: CurationModelItem[] = []
  if (selectedProviderSet.size > 0) {
    if (selectedProviderModels && selectedProviderModels.length > 0) {
      scopedPipeModels = selectedProviderModels
        .filter((sm) => selectedProviderSet.has(sm.providerId.toLowerCase()))
        .map((sm) => {
          const key = `${sm.providerId.toLowerCase()}::${sm.modelId.toLowerCase()}`
          const strippedMid = sm.modelId.toLowerCase().includes('/')
            ? sm.modelId.toLowerCase().split('/').slice(1).join('/')
            : sm.modelId.toLowerCase()
          const strippedKey = `${sm.providerId.toLowerCase()}::${strippedMid}`
          const hit = curationByKey.get(key) || curationByKey.get(strippedKey)
          const hint = priceHintByKey.get(key) || priceHintByKey.get(strippedKey)
          const rawIn =
            (Number(hit?.forShowInputPrice) || 0) ||
            (Number(hit?.originalInputPrice) || 0) ||
            (hint?.inputPrice || 0)
          const rawOut =
            (Number(hit?.forShowOutputPrice) || 0) ||
            (Number(hit?.originalOutputPrice) || 0) ||
            (hint?.outputPrice || 0)
          const rawCtx =
            (Number(hit?.forShowContextWindow) || 0) ||
            (Number(hit?.originalContextWindow) || 0) ||
            (hint?.contextWindow || 0) ||
            (Number(sm.contextWindow) || 0) ||
            resolveCatalogContextWindow(sm.providerId, sm.modelId)
          const isFree = rawIn === 0 && rawOut === 0
          if (hit) {
            return {
              ...hit,
              originalContextWindow: rawCtx,
              originalInputPrice: rawIn,
              originalOutputPrice: rawOut,
              isFree,
            }
          }
          return {
            providerId: sm.providerId,
            providerName: sm.providerId,
            originalModelId: sm.modelId,
            originalModelName: hint?.name || sm.name || sm.modelId,
            forShowModelId: hint?.name || sm.name || sm.modelId,
            forShowModelName: '',
            originalContextWindow: rawCtx,
            originalInputPrice: rawIn,
            originalOutputPrice: rawOut,
            isActive: true,
            isFree,
          }
        })
    } else {
      scopedPipeModels = curationModels
        .filter((m) => {
          if (!selectedProviderSet.has((m.providerId || '').toLowerCase())) {
            return false
          }
          const fullId = m.providerId
            ? `${m.providerId}/${m.originalModelId}`
            : m.originalModelId
          return (
            isModelAllowedForProject(m.originalModelId, projectSetup.allowedModels) ||
            isModelAllowedForProject(fullId, projectSetup.allowedModels)
          )
        })
        .map((m) => {
          const key = `${(m.providerId || '').toLowerCase()}::${m.originalModelId.toLowerCase()}`
          const hint = priceHintByKey.get(key)
          const rawCtx =
            (Number(m.forShowContextWindow) || 0) ||
            (Number(m.originalContextWindow) || 0) ||
            (hint?.contextWindow || 0) ||
            resolveCatalogContextWindow(m.providerId || '', m.originalModelId)
          return rawCtx !== (Number(m.originalContextWindow) || 0)
            ? { ...m, originalContextWindow: rawCtx }
            : m
        })
    }
  }

  const pipeModelsTotal = scopedPipeModels.length
  const pipeModelsActive = scopedPipeModels.filter((m) => m.isActive).length

  let freeModelsCount = 0
  let paidModelsCount = 0
  let lowestRateModel: ModelRateSummary | null = null
  let highestRateModel: ModelRateSummary | null = null
  let maxContextModel: ModelContextSummary | null = null
  let minContextModel: ModelContextSummary | null = null

  for (const m of scopedPipeModels) {
    const ctxWindow =
      Number(m.forShowContextWindow) ||
      Number(m.originalContextWindow) ||
      0
    if (ctxWindow > 0) {
      const ctxCandidate: ModelContextSummary = {
        id: m.originalModelId,
        name: m.forShowModelId || m.originalModelName || m.originalModelId,
        providerId: m.providerId,
        contextWindow: ctxWindow,
      }
      if (!maxContextModel || ctxCandidate.contextWindow > maxContextModel.contextWindow) {
        maxContextModel = ctxCandidate
      }
      if (!minContextModel || ctxCandidate.contextWindow < minContextModel.contextWindow) {
        minContextModel = ctxCandidate
      }
    }

    const inputPrice =
      (Number(m.forShowInputPrice) || 0) ||
      (Number(m.originalInputPrice) || 0)
    const outputPrice =
      (Number(m.forShowOutputPrice) || 0) ||
      (Number(m.originalOutputPrice) || 0)
    const isFree = inputPrice === 0 && outputPrice === 0

    if (isFree) {
      freeModelsCount++
      continue
    }

    paidModelsCount++
    const combinedRate = inputPrice + outputPrice
    const candidate: ModelRateSummary = {
      id: m.originalModelId,
      name: m.forShowModelId || m.originalModelName || m.originalModelId,
      providerId: m.providerId,
      inputPrice,
      outputPrice,
      combinedRate,
    }

    if (
      !lowestRateModel ||
      (candidate.inputPrice > 0 && lowestRateModel.inputPrice === 0) ||
      (candidate.inputPrice > 0 &&
        lowestRateModel.inputPrice > 0 &&
        candidate.inputPrice < lowestRateModel.inputPrice) ||
      (candidate.inputPrice === lowestRateModel.inputPrice &&
        candidate.combinedRate < lowestRateModel.combinedRate)
    ) {
      lowestRateModel = candidate
    }

    if (
      !highestRateModel ||
      candidate.inputPrice > highestRateModel.inputPrice ||
      (candidate.inputPrice === highestRateModel.inputPrice &&
        candidate.combinedRate > highestRateModel.combinedRate)
    ) {
      highestRateModel = candidate
    }
  }

  const promptTokens = Number(usageStats?.totalPromptTokens) || 0
  const completionTokens = Number(usageStats?.totalCompletionTokens) || 0
  const cachedTokens = Number(usageStats?.totalCachedTokens) || 0
  const cacheHitPct =
    promptTokens > 0 ? Math.round((cachedTokens / promptTokens) * 1000) / 10 : 0
  const totalTokens = promptTokens + completionTokens
  const totalRequests = Number(usageStats?.totalRequests) || 0
  const totalErrors = Number(usageStats?.totalErrors) || 0
  const totalCost = Number(usageStats?.totalCost) || 0
  const successRate =
    typeof usageStats?.successRate === 'number' ? usageStats.successRate : 100

  const topModels: TopModelUsage[] = []
  if (usageStats?.byModel && typeof usageStats.byModel === 'object') {
    for (const [model, data] of Object.entries(usageStats.byModel)) {
      const tokens =
        (Number(data?.promptTokens) || 0) + (Number(data?.completionTokens) || 0)
      if (tokens <= 0) continue
      topModels.push({
        model,
        tokens,
        requests: Number(data?.requests) || 0,
        cost: Number(data?.cost) || 0,
      })
    }
    topModels.sort((a, b) => b.tokens - a.tokens)
  }
  const topModelByTokens = topModels[0] ?? null

  const topProviders: TopProviderUsage[] = []
  if (usageStats?.byProvider && typeof usageStats.byProvider === 'object') {
    for (const [provider, data] of Object.entries(usageStats.byProvider)) {
      const tokens =
        (Number(data?.promptTokens) || 0) + (Number(data?.completionTokens) || 0)
      const requests = Number(data?.requests) || 0
      if (tokens <= 0 && requests <= 0) continue
      topProviders.push({
        provider,
        tokens,
        requests,
        cost: Number(data?.cost) || 0,
        errors: Number(data?.errors) || 0,
      })
    }
    topProviders.sort((a, b) => b.tokens - a.tokens || b.requests - a.requests)
  }

  const customProvidersTotal = customProviderKeys.length
  const customProvidersEnabled = customProviderKeys.filter(
    (k) => Number(k.isActive) !== 0,
  ).length
  const customProvidersDisabled = customProvidersTotal - customProvidersEnabled

  const usersTotal = users.length
  const usersBanned = users.filter((u) => Boolean(u.isBanned)).length
  const usersActive = usersTotal - usersBanned

  const projectKeys = apiKeys.filter((k) => k.userId === project.id)
  const apiKeysTotal = projectKeys.length
  const apiKeysActive = projectKeys.filter((k) => Number(k.isActive) !== 0).length
  const apiKeysDisabled = apiKeysTotal - apiKeysActive

  const planTier = (typeof project.planSetup === 'object' && project.planSetup ? (project.planSetup as Record<string, any>).planName : undefined) || 'free'
  const planMode = project.planMode === 'unlimited' ? 'unlimited' : 'limited'
  const rpmLimit = projectSetup.rpmLimit
  const tokenBudget = projectSetup.tokenBudget
  const budgetUsedTokens = Math.max(projectSetup.tokensUsed, totalTokens)
  const budgetUsedPct =
    planMode === 'unlimited' || tokenBudget <= 0
      ? 0
      : Math.min(100, Math.round((budgetUsedTokens / tokenBudget) * 1000) / 10)

  const limitsTotal = projectLimits.length
  const limitsActive = projectLimits.filter((l) => Boolean(l.isActive)).length
  const limitsFallback = projectLimits.filter(
    (l) => l.onExhaustion === 'fallback',
  ).length

  return {
    combosTotal,
    combosActive,
    selectedProvidersCount: selectedProviderIds.length,
    connectedProvidersCount,
    pipeModelsTotal,
    pipeModelsActive,
    freeModelsCount,
    paidModelsCount,
    lowestRateModel,
    highestRateModel,
    maxContextModel,
    minContextModel,
    totalTokens,
    promptTokens,
    completionTokens,
    cachedTokens,
    cacheHitPct,
    totalRequests,
    totalErrors,
    totalCost,
    successRate,
    topModelByTokens,
    topModels: topModels.slice(0, 4),
    topProviders: topProviders.slice(0, 4),
    customProvidersTotal,
    customProvidersEnabled,
    customProvidersDisabled,
    usersTotal,
    usersActive,
    usersBanned,
    apiKeysTotal,
    apiKeysActive,
    apiKeysDisabled,
    planTier,
    planMode,
    rpmLimit,
    tokenBudget,
    budgetUsedTokens,
    budgetUsedPct,
    limitsTotal,
    limitsActive,
    limitsFallback,
  }
}
