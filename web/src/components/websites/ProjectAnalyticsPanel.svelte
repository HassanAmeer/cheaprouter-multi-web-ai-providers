<script lang="ts">
  import {
    api,
    type APIKey,
    type Combo,
    type CurationModelItem,
    type ModelLimitPolicy,
    type Plan,
    type ResellerUser,
    type UserCustomProviderKey,
  } from '../../api/client'
  import { fmtTokens } from '../../lib/compactNumber'
  import { costIn } from '../../lib/currency.svelte'
  import Skeleton from '../../lib/ui/Skeleton.svelte'
  import {
    ArrowDownRight,
    ArrowUpRight,
    BarChart3,
    Cpu,
    KeyRound,
    Layers,
    RefreshCw,
    Server,
    Sparkles,
    TrendingUp,
    Users,
    Zap,
  } from 'lucide-svelte'
  import {
    computeProjectAnalytics,
    type ModelPriceHint,
    type SelectedProviderModelInput,
    type UsageStatsSummaryInput,
  } from './projectAnalytics'

  interface Props {
    project: ResellerUser
    selectedProviderIds: string[]
    selectedProviderModels?: SelectedProviderModelInput[]
    connectedProvidersCount: number
    curationModels: CurationModelItem[]
    users: ResellerUser[]
    projectLimits?: ModelLimitPolicy[]
    customProvidersAllowed?: boolean
    togglingCustomProviders?: boolean
    onToggleCustomProviders?: () => void
  }

  let {
    project,
    selectedProviderIds,
    selectedProviderModels = [],
    connectedProvidersCount,
    curationModels,
    users,
    projectLimits = [],
    customProvidersAllowed = true,
    togglingCustomProviders = false,
    onToggleCustomProviders,
  }: Props = $props()

  type AnalyticsPeriod = 'all' | '30d' | '7d' | 'today'

  let period = $state<AnalyticsPeriod>('all')
  let loading = $state(false)
  let refreshNonce = $state(0)
  let combos = $state<Combo[]>([])
  let projectPlans = $state<Plan[]>([])
  let usageStats = $state<UsageStatsSummaryInput | null>(null)
  let customProviderKeys = $state<UserCustomProviderKey[]>([])
  let apiKeys = $state<APIKey[]>([])
  let modelPriceHints = $state<ModelPriceHint[]>([])
  let liveCurationModels = $state<CurationModelItem[] | null>(null)
  let providerAliasMap = $state<Map<string, string>>(new Map())

  function parsePricePer1M(raw: unknown, perTokenHint = false): number {
    if (raw === undefined || raw === null || raw === '') return 0
    const n = Number(raw)
    if (!Number.isFinite(n) || n <= 0) return 0
    return perTokenHint && n < 0.01 ? n * 1_000_000 : n
  }

  $effect(() => {
    const projectId = project.id
    const activePeriod = period
    const selectedProvidersSnapshot = [...selectedProviderIds]
    void refreshNonce

    let cancelled = false
    loading = true

    Promise.all([
      api.getCombos(projectId).catch(() => []),
      api.getUsageStats(activePeriod, undefined, projectId).catch(() => null),
      api
        .getUserCustomProviders(projectId)
        .then((res) => (Array.isArray(res?.keys) ? res.keys : []))
        .catch(() => []),
      api
        .getApiKeys()
        .then((res) => (Array.isArray(res) ? res : []))
        .catch(() => []),
      api
        .getCustomModels()
        .then((res) => (Array.isArray(res?.models) ? res.models : []))
        .catch(() => []),
      api
        .getConnections()
        .then((res) => (Array.isArray(res) ? res : []))
        .catch(() => []),
      api
        .getModelCuration()
        .then((res) => (Array.isArray(res?.models) ? res.models : []))
        .catch(() => []),
      api
        .getProviderNodes()
        .then((res) => (Array.isArray(res) ? res : []))
        .catch(() => []),
      api
        .getPlans()
        .then((res) => (Array.isArray(res?.plans) ? res.plans : []))
        .catch(() => [] as Plan[]),
    ])
      .then(async ([combosRes, usageRes, customKeysRes, apiKeysRes, customModelsRes, connectionsRes, freshCurationRes, nodesRes, plansRes]) => {
        if (cancelled) return
        combos = Array.isArray(combosRes) ? combosRes : []
        projectPlans = (Array.isArray(plansRes) ? plansRes : []).filter(
          (p) => !p.websiteId || p.websiteId === projectId,
        )
        usageStats = usageRes
        customProviderKeys = customKeysRes
        apiKeys = apiKeysRes
        if (freshCurationRes.length > 0) {
          liveCurationModels = freshCurationRes
        }

        const aliasMap = new Map<string, string>()
        for (const n of nodesRes) {
          const canonical = (n.prefix || n.id || n.name || '').toLowerCase()
          if (!canonical) continue
          if (n.id) aliasMap.set(n.id.toLowerCase(), canonical)
          if (n.prefix) aliasMap.set(n.prefix.toLowerCase(), canonical)
          if (n.name) aliasMap.set(n.name.toLowerCase(), canonical)
        }
        providerAliasMap = aliasMap

        const hints: ModelPriceHint[] = []
        for (const cm of customModelsRes) {
          if (cm?.id) {
            const rawAlias = (cm.providerAlias || '').toLowerCase()
            const canonicalAlias = aliasMap.get(rawAlias) || rawAlias
            const ctxW = Number(cm.contextWindow || cm.maxInputTokens || 0) || 0
            hints.push({
              providerId: canonicalAlias,
              modelId: cm.id,
              name: cm.name || cm.id,
              inputPrice: Number(cm.inputPrice) || 0,
              outputPrice: Number(cm.outputPrice) || 0,
              contextWindow: ctxW,
            })
            if (rawAlias && rawAlias !== canonicalAlias) {
              hints.push({
                providerId: rawAlias,
                modelId: cm.id,
                name: cm.name || cm.id,
                inputPrice: Number(cm.inputPrice) || 0,
                outputPrice: Number(cm.outputPrice) || 0,
                contextWindow: ctxW,
              })
            }
          }
        }

        const selectedSet = new Set(
          selectedProvidersSnapshot.flatMap((p) => {
            const low = p.toLowerCase()
            const can = aliasMap.get(low)
            return can && can !== low ? [low, can] : [low]
          }),
        )
        const matchingConns = connectionsRes.filter(
          (c) =>
            c?.isActive &&
            c?.provider &&
            (selectedSet.has(c.provider.toLowerCase()) ||
              selectedSet.has(aliasMap.get(c.provider.toLowerCase()) || '')),
        )
        const matchingNodes = nodesRes.filter(
          (n) =>
            n?.baseUrl &&
            (selectedSet.has((n.id || '').toLowerCase()) ||
              selectedSet.has((n.prefix || '').toLowerCase()) ||
              selectedSet.has((n.name || '').toLowerCase())),
        )
        const [probeResults, nodeProbeResults] = await Promise.all([
          matchingConns.length > 0
            ? Promise.allSettled(
                matchingConns.map(async (conn) => ({
                  provider: conn.provider,
                  res: await api.getConnectionModels(conn.id),
                })),
              )
            : Promise.resolve([]),
          matchingNodes.length > 0
            ? Promise.allSettled(
                matchingNodes.map(async (n) => ({
                  provider: n.prefix || n.id || n.name,
                  res: await api.discoverProviderNodeModels({
                    baseUrl: n.baseUrl || '',
                    apiKey: n.apiKey || '',
                    providerId: n.id,
                    type: n.type,
                  }),
                })),
              )
            : Promise.resolve([]),
        ])
        if (cancelled) return
        for (const settled of probeResults) {
          if (settled.status !== 'fulfilled') continue
          const rawP = settled.value.provider || settled.value.res?.provider || ''
          const pName = aliasMap.get(rawP.toLowerCase()) || rawP
          for (const rawM of settled.value.res?.models || []) {
            if (!rawM || typeof rawM !== 'object') continue
            const m = rawM as Record<string, unknown>
            const mid = String(m.id || m.model || m.name || '').trim()
            if (!mid) continue
            const pricing = (m.pricing && typeof m.pricing === 'object' ? m.pricing : {}) as Record<string, unknown>
            const inP =
              Number(m.inputPrice || 0) ||
              parsePricePer1M(pricing.prompt, true) ||
              parsePricePer1M(pricing.promptTextTokens, true) ||
              parsePricePer1M(pricing.input_per_1m, false) ||
              parsePricePer1M(pricing.input, false)
            const outP =
              Number(m.outputPrice || 0) ||
              parsePricePer1M(pricing.completion, true) ||
              parsePricePer1M(pricing.completionTextTokens, true) ||
              parsePricePer1M(pricing.output_per_1m, false) ||
              parsePricePer1M(pricing.output, false)
            const ctxW =
              Number(
                m.contextWindow ||
                  m.context_window ||
                  m.context_length ||
                  m.max_input_tokens ||
                  m.input_token_limit ||
                  0,
              ) || 0
            if (inP > 0 || outP > 0 || ctxW > 0) {
              hints.push({
                providerId: pName,
                modelId: mid,
                name: typeof m.name === 'string' ? m.name : mid,
                inputPrice: inP,
                outputPrice: outP,
                contextWindow: ctxW,
              })
            }
          }
        }
        for (const settled of nodeProbeResults) {
          if (settled.status !== 'fulfilled') continue
          const pName = aliasMap.get(settled.value.provider.toLowerCase()) || settled.value.provider
          for (const d of settled.value.res?.modelDetails || []) {
            const inP = Number(d.inputPrice) || 0
            const outP = Number(d.outputPrice) || 0
            const ctxW = Number(d.contextWindow) || 0
            if (inP > 0 || outP > 0 || ctxW > 0) {
              hints.push({
                providerId: pName,
                modelId: d.id || '',
                name: d.id || '',
                inputPrice: inP,
                outputPrice: outP,
                contextWindow: ctxW,
              })
            }
          }
        }
        modelPriceHints = hints
      })
      .finally(() => {
        if (!cancelled) loading = false
      })

    return () => {
      cancelled = true
    }
  })

  const planUsageList = $derived.by(() => {
    const projectUserIds = new Set(users.map((u) => u.id))
    return projectPlans.map((plan) => {
      const pidLower = plan.id.toLowerCase()
      const pnameLower = plan.name.toLowerCase()
      const matchedUsers = users.filter((u) => {
        try {
          const p = u.planSetup ? ((typeof u.planSetup === 'string' ? JSON.parse(u.planSetup) : u.planSetup) as Record<string, unknown>) : null
          const pid = String(p?.planId || '').trim().toLowerCase()
          const pname = String(p?.planName || '').trim().toLowerCase()
          return pid === pidLower || pname === pnameLower
        } catch {
          return false
        }
      })
      const matchedUserIds = new Set(matchedUsers.map((u) => u.id))
      const matchedKeys = apiKeys.filter((k) => {
        if (k.planId && k.planId.toLowerCase() === pidLower) return true
        if (k.userId && matchedUserIds.has(k.userId) && (!k.userId || projectUserIds.has(k.userId))) return true
        return false
      })
      const keyTokens = matchedKeys.reduce((acc, k) => acc + (Number(k.usedTokens) || 0), 0)
      const userTokens = matchedUsers.reduce((acc, u) => {
        try {
          const p = u.planSetup ? ((typeof u.planSetup === 'string' ? JSON.parse(u.planSetup) : u.planSetup) as Record<string, unknown>) : null
          return acc + (Number(p?.tokensUsed) || 0)
        } catch {
          return acc
        }
      }, 0)
      const tokensUsed = Math.max(keyTokens, userTokens)
      const requestsCount = matchedKeys.reduce((acc, k) => acc + (Number(k.usedCount) || 0), 0)
      const activeKeysCount = matchedKeys.filter((k) => k.isActive !== 0).length
      const modelsCount = plan.assignedModels?.length || plan.allowedModels?.length || 0
      const rules = plan.assignedModels ?? []
      let limitedRuleTokens = 0
      let unlimitedModelsCount = 0
      for (const r of rules) {
        const lim = Number(r.tokenLimit || 0)
        if (lim > 0) {
          limitedRuleTokens += lim
        } else {
          unlimitedModelsCount += 1
        }
      }
      const perUserPlanLimit = limitedRuleTokens > 0 ? limitedRuleTokens : Number(plan.limitTokens || 0)
      const budgetTokens =
        (perUserPlanLimit > 0 ? perUserPlanLimit * Math.max(1, matchedUsers.length) : 0) ||
        matchedUsers.reduce((acc, u) => {
          try {
            const p = u.planSetup ? ((typeof u.planSetup === 'string' ? JSON.parse(u.planSetup) : u.planSetup) as Record<string, unknown>) : null
            return acc + (Number(p?.tokenBudget) || 0)
          } catch {
            return acc
          }
        }, 0)
      const usedPct = budgetTokens > 0 ? Math.min(100, Math.round((tokensUsed / budgetTokens) * 100)) : 0
      return {
        id: plan.id,
        name: plan.name,
        period: plan.period,
        priceLabel: plan.limitMicros > 0 ? `$${(plan.limitMicros / 1_000_000).toFixed(2)}` : 'Free',
        modelsCount,
        unlimitedModelsCount,
        usersCount: matchedUsers.length,
        keysCount: matchedKeys.length,
        activeKeysCount,
        tokensUsed,
        requestsCount,
        budgetTokens,
        usedPct,
      }
    })
  })

  const recordedComboIds = $derived.by(() => {
    if (typeof localStorage === 'undefined') return []
    try {
      const raw = localStorage.getItem(`cheaprouter_project_combos_${project.id}`)
      if (!raw) return []
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? (parsed as string[]) : []
    } catch {
      return []
    }
  })

  const effectiveCurationModels = $derived.by(() => {
    const base = liveCurationModels ?? curationModels
    if (providerAliasMap.size === 0) return base
    return base.map((m) => {
      const canonical = providerAliasMap.get((m.providerId || '').toLowerCase())
      return canonical && canonical !== (m.providerId || '').toLowerCase()
        ? { ...m, providerId: canonical }
        : m
    })
  })

  const summary = $derived(
    computeProjectAnalytics({
      project,
      selectedProviderIds,
      selectedProviderModels,
      modelPriceHints,
      recordedComboIds,
      connectedProvidersCount,
      combos,
      curationModels: effectiveCurationModels,
      usageStats,
      customProviderKeys,
      users,
      apiKeys,
      projectLimits,
    }),
  )

  const freePct = $derived(
    summary.pipeModelsTotal > 0
      ? Math.round((summary.freeModelsCount / summary.pipeModelsTotal) * 100)
      : 0,
  )

  function formatInputPrice(input: number): string {
    return `$${input.toFixed(input >= 1 ? 2 : 3)}`
  }
</script>

<div class="space-y-3 pt-1">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <div class="flex items-center gap-2">
      <BarChart3 class="w-4 h-4 text-purple-400" />
      <h3 class="text-xs font-semibold uppercase tracking-wider text-text-muted">
        Project Analytics
      </h3>
    </div>

    <div class="flex items-center gap-1.5">
      <button
        type="button"
        onclick={() => refreshNonce++}
        disabled={loading}
        aria-label="Refresh project analytics"
        title="Refresh analytics"
        class="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--proj-border,var(--app-border))] bg-[var(--proj-bg-inner,var(--app-surface-2))] text-text-muted hover:text-text-main transition-colors cursor-pointer disabled:opacity-50"
      >
        <RefreshCw class="w-3.5 h-3.5 {loading ? 'animate-spin' : ''}" />
      </button>
    </div>
  </div>

  {#if loading && !usageStats}
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3" role="status" aria-label="Loading project analytics">
      {#each Array(8) as _}
        <div class="rounded-xl border border-[var(--proj-border,var(--app-border))] bg-[var(--proj-bg-inner,var(--app-surface-2))] p-3.5 space-y-2">
          <Skeleton class="h-3 w-24" rounded="sm" />
          <Skeleton class="h-6 w-20" rounded="sm" />
          <Skeleton class="h-3 w-32" rounded="sm" />
        </div>
      {/each}
    </div>
  {:else}
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
      <!-- Free vs Paid Models -->
      <div class="rounded-xl border border-[var(--proj-border,var(--app-border))] bg-[var(--proj-bg-inner,var(--app-surface-2))] p-3.5 space-y-1.5">
        <div class="flex items-center justify-between text-[11px] font-medium text-text-muted">
          <span>Free vs Paid Models</span>
          <Sparkles class="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400" />
        </div>
        <div class="flex items-center gap-3">
          <span class="font-code text-sm font-bold text-emerald-600 dark:text-emerald-400">{summary.freeModelsCount} Free</span>
          <span class="text-text-subtle">/</span>
          <span class="font-code text-sm font-bold text-amber-600 dark:text-amber-300">{summary.paidModelsCount} Paid</span>
        </div>
        <div class="h-1.5 w-full overflow-hidden rounded-full bg-[var(--proj-bg-subtle,var(--app-surface-3))]">
          <div
            class="h-full bg-emerald-400 transition-all duration-300"
            style="width: {freePct}%"
          ></div>
        </div>
      </div>

      <!-- Max Min Price Model -->
      <div class="rounded-xl border border-[var(--proj-border,var(--app-border))] bg-[var(--proj-bg-inner,var(--app-surface-2))] p-3.5 space-y-2">
        <div class="flex items-center justify-between text-[11px] font-medium text-text-muted">
          <span>Max Min Price Model</span>
          <span class="text-[10px] text-text-subtle">per 1M</span>
        </div>
        <div class="grid grid-cols-[1fr_1px_1fr] gap-2.5 items-stretch">
          <div class="min-w-0 space-y-0.5">
            <div class="flex items-center gap-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
              <ArrowDownRight class="w-3 h-3 shrink-0" />
              <span class="truncate">Min Input</span>
            </div>
            {#if summary.lowestRateModel}
              <div class="font-code text-[11px] font-bold text-text-main truncate">
                {formatInputPrice(summary.lowestRateModel.inputPrice)}
              </div>
              <div class="text-[10px] text-text-subtle truncate" title={summary.lowestRateModel.name}>
                {summary.lowestRateModel.name}
              </div>
            {:else}
              <div class="text-[11px] text-text-subtle">No paid model</div>
            {/if}
          </div>

          <div class="bg-[var(--proj-border,var(--app-border))]"></div>

          <div class="min-w-0 space-y-0.5">
            <div class="flex items-center gap-1 text-[10px] font-medium text-rose-500 dark:text-rose-400">
              <ArrowUpRight class="w-3 h-3 shrink-0" />
              <span class="truncate">Max Input</span>
            </div>
            {#if summary.highestRateModel}
              <div class="font-code text-[11px] font-bold text-text-main truncate">
                {formatInputPrice(summary.highestRateModel.inputPrice)}
              </div>
              <div class="text-[10px] text-text-subtle truncate" title={summary.highestRateModel.name}>
                {summary.highestRateModel.name}
              </div>
            {:else}
              <div class="text-[11px] text-text-subtle">No paid model</div>
            {/if}
          </div>
        </div>
      </div>

      <!-- Max Context Model -->
      <div class="rounded-xl border border-[var(--proj-border,var(--app-border))] bg-[var(--proj-bg-inner,var(--app-surface-2))] p-3.5 space-y-2">
        <div class="flex items-center justify-between text-[11px] font-medium text-text-muted">
          <span>Context Window Model</span>
          <span class="text-[10px] text-text-subtle">Tokens</span>
        </div>
        <div class="grid grid-cols-[1fr_1px_1fr] gap-2.5 items-stretch">
          <div class="min-w-0 space-y-0.5">
            <div class="flex items-center gap-1 text-[10px] font-medium text-sky-500 dark:text-sky-400">
              <ArrowDownRight class="w-3 h-3 shrink-0" />
              <span class="truncate">Min Context</span>
            </div>
            {#if summary.minContextModel}
              <div class="font-code text-[11px] font-bold text-text-main truncate">
                {fmtTokens(summary.minContextModel.contextWindow)}
              </div>
              <div class="text-[10px] text-text-subtle truncate" title={summary.minContextModel.name}>
                {summary.minContextModel.name}
              </div>
            {:else}
              <div class="text-[11px] text-text-subtle">No context data</div>
            {/if}
          </div>

          <div class="bg-[var(--proj-border,var(--app-border))]"></div>

          <div class="min-w-0 space-y-0.5">
            <div class="flex items-center gap-1 text-[10px] font-medium text-purple-500 dark:text-purple-400">
              <ArrowUpRight class="w-3 h-3 shrink-0" />
              <span class="truncate">Max Context</span>
            </div>
            {#if summary.maxContextModel}
              <div class="font-code text-[11px] font-bold text-text-main truncate">
                {fmtTokens(summary.maxContextModel.contextWindow)}
              </div>
              <div class="text-[10px] text-text-subtle truncate" title={summary.maxContextModel.name}>
                {summary.maxContextModel.name}
              </div>
            {:else}
              <div class="text-[11px] text-text-subtle">No context data</div>
            {/if}
          </div>
        </div>
      </div>

      <!-- Custom Providers Attached -->
      <div class="rounded-xl border border-[var(--proj-border,var(--app-border))] bg-[var(--proj-bg-inner,var(--app-surface-2))] p-3.5 space-y-1.5">
        <div class="flex items-center justify-between gap-2 text-[11px] font-medium text-text-muted">
          <div class="flex items-center gap-1.5 min-w-0">
            <Server class="w-3.5 h-3.5 shrink-0 {customProvidersAllowed ? 'text-cyan-400' : 'text-zinc-500'}" />
            <span class="truncate">Users Custom Providers</span>
          </div>
          {#if onToggleCustomProviders}
            <button
              type="button"
              role="switch"
              aria-checked={customProvidersAllowed}
              disabled={togglingCustomProviders}
              onclick={onToggleCustomProviders}
              class="relative inline-flex h-4 w-7 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 disabled:opacity-50 {customProvidersAllowed ? 'bg-emerald-500' : 'bg-zinc-700'}"
              title={customProvidersAllowed ? 'Custom providers allowed for all users — click to disallow' : 'Custom providers disallowed for all users — click to allow'}
            >
              <span
                class="pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow transition duration-200 {customProvidersAllowed ? 'translate-x-3' : 'translate-x-0'}"
              ></span>
            </button>
          {:else}
            <Server class="w-3.5 h-3.5 text-cyan-400" />
          {/if}
        </div>
        <div class="flex items-baseline gap-2">
          <span class="font-code text-lg font-bold text-text-main">
            {summary.customProvidersTotal}
          </span>
          <span class="text-[11px] text-text-muted">attached</span>
        </div>
        <p class="text-[11px] text-text-subtle">
          <span class="text-emerald-400 font-medium">{summary.customProvidersEnabled} enabled</span>
          ·
          <span class="text-zinc-400 font-medium">{summary.customProvidersDisabled} disabled</span>
        </p>
      </div>

      <!-- Combos -->
      <div class="rounded-xl border border-[var(--proj-border,var(--app-border))] bg-[var(--proj-bg-inner,var(--app-surface-2))] p-3.5 space-y-1.5">
        <div class="flex items-center justify-between text-[11px] font-medium text-text-muted">
          <span>Combos</span>
          <Layers class="w-3.5 h-3.5 text-indigo-400" />
        </div>
        <div class="flex items-baseline gap-2">
          <span class="font-code text-lg font-bold text-text-main">{summary.combosTotal}</span>
          <span class="text-[11px] text-emerald-400 font-medium">{summary.combosActive} active</span>
        </div>
        <p class="text-[11px] text-text-subtle">
          {summary.combosTotal - summary.combosActive} inactive in this project
        </p>
      </div>

      <!-- Providers & Pipe Models -->
      <div class="rounded-xl border border-[var(--proj-border,var(--app-border))] bg-[var(--proj-bg-inner,var(--app-surface-2))] p-3.5 space-y-1.5">
        <div class="flex items-center justify-between text-[11px] font-medium text-text-muted">
          <span>Providers & Pipe Models</span>
          <Cpu class="w-3.5 h-3.5 text-sky-400" />
        </div>
        <div class="flex items-baseline gap-2">
          <span class="font-code text-lg font-bold text-text-main">{summary.selectedProvidersCount}</span>
          <span class="text-[11px] text-text-muted">providers</span>
          <span class="text-text-subtle">·</span>
          <span class="font-code text-lg font-bold text-text-main">{summary.pipeModelsTotal}</span>
          <span class="text-[11px] text-text-muted">models</span>
        </div>
        <p class="text-[11px] text-text-subtle">
          {summary.pipeModelsActive} active pipe models · {summary.connectedProvidersCount} connected
        </p>
      </div>
    </div>

    <div class="flex items-center justify-end">
      <div class="inline-flex rounded-lg border border-[var(--proj-border,var(--app-border))] bg-[var(--proj-bg-subtle,var(--app-surface-3))] p-0.5 text-[11px]">
        {#each [
          { value: 'all', label: 'All' },
          { value: '30d', label: '30d' },
          { value: '7d', label: '7d' },
          { value: 'today', label: 'Today' },
        ] as opt (opt.value)}
          <button
            type="button"
            onclick={() => (period = opt.value as AnalyticsPeriod)}
            class="rounded-md px-2 py-1 font-medium transition-colors cursor-pointer {period === opt.value
              ? 'bg-purple-600/20 text-purple-700 dark:text-purple-200'
              : 'text-text-muted hover:text-text-main'}"
          >
            {opt.label}
          </button>
        {/each}
      </div>
    </div>

    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
      <!-- 1. Tokens Spent -->
      <div class="rounded-xl border border-[var(--proj-border,var(--app-border))] bg-[var(--proj-bg-inner,var(--app-surface-2))] p-3.5 space-y-1.5">
        <div class="flex items-center justify-between text-[11px] font-medium text-text-muted">
          <span>Total Tokens Usage</span>
          <Zap class="w-3.5 h-3.5 text-amber-400" />
        </div>
        <div class="flex items-baseline justify-between gap-2">
          <span class="font-code text-lg font-bold text-text-main">
            {fmtTokens(summary.totalTokens)}
          </span>
          <span class="font-code text-xs font-semibold text-emerald-400">
            {costIn(summary.totalCost)}
          </span>
        </div>
        <p class="text-[11px] text-text-subtle truncate">
          {#if summary.promptTokens + summary.completionTokens > 0}
            In {fmtTokens(summary.promptTokens)} · Out {fmtTokens(summary.completionTokens)} · {summary.totalRequests.toLocaleString()} reqs ({summary.successRate.toFixed(1)}%)
          {:else if summary.totalTokens > 0}
            Recorded project usage · {summary.totalRequests.toLocaleString()} reqs
          {:else}
            In 0 · Out 0 · 0 reqs ({summary.successRate.toFixed(1)}%)
          {/if}
        </p>
      </div>

      <!-- 2. Top Model by Tokens -->
      <div class="rounded-xl border border-[var(--proj-border,var(--app-border))] bg-[var(--proj-bg-inner,var(--app-surface-2))] p-3.5 space-y-1.5">
        <div class="flex items-center justify-between text-[11px] font-medium text-text-muted">
          <span>Top Model Usage</span>
          <TrendingUp class="w-3.5 h-3.5 text-purple-400" />
        </div>
        {#if summary.topModelByTokens}
          <div class="font-code text-sm font-bold text-text-main truncate" title={summary.topModelByTokens.model}>
            {summary.topModelByTokens.model}
          </div>
          <p class="text-[11px] text-text-subtle truncate">
            {fmtTokens(summary.topModelByTokens.tokens)} tokens · {summary.topModelByTokens.requests.toLocaleString()} reqs · {costIn(summary.topModelByTokens.cost)}
          </p>
        {:else}
          <div class="text-sm font-semibold text-text-subtle">No usage yet</div>
          <p class="text-[11px] text-text-subtle">No model token traffic recorded</p>
        {/if}
      </div>

      <!-- 8. Users & Scoped API Keys -->
      <div class="rounded-xl border border-[var(--proj-border,var(--app-border))] bg-[var(--proj-bg-inner,var(--app-surface-2))] p-3.5 space-y-1.5">
        <div class="flex items-center justify-between text-[11px] font-medium text-text-muted">
          <span>Users & API Keys</span>
          <Users class="w-3.5 h-3.5 text-violet-400" />
        </div>
        <div class="flex items-baseline gap-2">
          <span class="font-code text-lg font-bold text-text-main">{summary.usersTotal}</span>
          <span class="text-[11px] text-text-muted">users</span>
          <span class="text-text-subtle">·</span>
          <span class="text-[11px] text-emerald-400 font-medium">{summary.usersActive} active</span>
          <span class="text-[11px] text-rose-400 font-medium">{summary.usersBanned} banned</span>
        </div>
        <p class="text-[11px] text-text-subtle flex items-center gap-1">
          <KeyRound class="w-3 h-3 text-text-subtle shrink-0" />
          <span>{summary.apiKeysTotal} keys ({summary.apiKeysActive} active · {summary.apiKeysDisabled} disabled)</span>
        </p>
      </div>
    </div>

    {#if summary.topModels.length > 0 || summary.topProviders.length > 0}
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <!-- Top Models Breakdown -->
        <div class="rounded-xl border border-[var(--proj-border,var(--app-border))] bg-[var(--proj-bg-inner,var(--app-surface-2))] p-3.5 space-y-2.5">
          <div class="flex items-center justify-between text-[11px] font-medium text-text-muted">
            <span>Top Models by Tokens</span>
            <span class="text-[10px] text-text-subtle">Tokens / Cost</span>
          </div>
          {#if summary.topModels.length === 0}
            <p class="text-[11px] text-text-subtle">No model usage recorded</p>
          {:else}
            {@const maxModelTok = summary.topModels[0]?.tokens || 1}
            <div class="space-y-2">
              {#each summary.topModels as item (item.model)}
                {@const pct = Math.max(4, Math.round((item.tokens / maxModelTok) * 100))}
                <div class="space-y-1">
                  <div class="flex items-center justify-between gap-2 text-[11px]">
                    <span class="font-code text-text-main truncate" title={item.model}>{item.model}</span>
                    <span class="font-code text-text-muted shrink-0">
                      {fmtTokens(item.tokens)} · {costIn(item.cost)}
                    </span>
                  </div>
                  <div class="h-1 w-full overflow-hidden rounded-full bg-[var(--proj-bg-subtle,var(--app-surface-3))]">
                    <div class="h-full bg-purple-400/80" style="width: {pct}%"></div>
                  </div>
                </div>
              {/each}
            </div>
          {/if}
        </div>

        <!-- Top Providers Breakdown -->
        <div class="rounded-xl border border-[var(--proj-border,var(--app-border))] bg-[var(--proj-bg-inner,var(--app-surface-2))] p-3.5 space-y-2.5">
          <div class="flex items-center justify-between text-[11px] font-medium text-text-muted">
            <span>Top Providers by Tokens</span>
            <span class="text-[10px] text-text-subtle">Tokens / Reqs</span>
          </div>
          {#if summary.topProviders.length === 0}
            <p class="text-[11px] text-text-subtle">No provider usage recorded</p>
          {:else}
            {@const maxProvTok = summary.topProviders[0]?.tokens || 1}
            <div class="space-y-2">
              {#each summary.topProviders as item (item.provider)}
                {@const pct = Math.max(4, Math.round((item.tokens / maxProvTok) * 100))}
                <div class="space-y-1">
                  <div class="flex items-center justify-between gap-2 text-[11px]">
                    <span class="font-medium text-text-main truncate">{item.provider}</span>
                    <span class="font-code text-text-muted shrink-0">
                      {fmtTokens(item.tokens)} · {item.requests.toLocaleString()} reqs
                    </span>
                  </div>
                  <div class="h-1 w-full overflow-hidden rounded-full bg-[var(--proj-bg-subtle,var(--app-surface-3))]">
                    <div class="h-full bg-sky-400/80" style="width: {pct}%"></div>
                  </div>
                </div>
              {/each}
            </div>
          {/if}
        </div>
      </div>
    {/if}

    <!-- Plan Usage Breakdown (below analytics cards, above Project Plans) -->
    <div class="rounded-xl border border-[var(--proj-border,var(--app-border))] bg-[var(--proj-bg-inner,var(--app-surface-2))] p-3.5 space-y-2.5">
      <div class="flex items-center justify-between text-[11px] font-medium text-text-muted">
        <div class="flex items-center gap-1.5">
          <Layers class="w-3.5 h-3.5 text-brand-400" />
          <span>Plan Usage ({planUsageList.length})</span>
        </div>
        <span class="text-[10px] text-text-subtle">Users · Keys · Tokens / Reqs</span>
      </div>
      {#if planUsageList.length === 0}
        <p class="text-[11px] text-text-subtle">No plans created yet for this project.</p>
      {:else}
        <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
          {#each planUsageList as pu (pu.id)}
            <div class="rounded-lg border border-[var(--proj-border,var(--app-border))] bg-black/20 p-2.5 space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-1.5 min-w-0">
                  <span class="text-xs font-semibold text-text-main truncate">{pu.name}</span>
                  <span class="rounded px-1.5 py-0.2 text-[9px] font-medium bg-surface-2 text-text-muted capitalize shrink-0">
                    {pu.period}
                  </span>
                </div>
                <span class="text-[11px] font-code font-semibold text-text-main shrink-0">{pu.priceLabel}</span>
              </div>
              <div class="flex flex-wrap items-center justify-between gap-2 text-[10px] text-text-muted font-code">
                <span>{pu.usersCount} users · {pu.activeKeysCount}/{pu.keysCount} keys · {pu.modelsCount} models</span>
                <span class="text-text-main font-semibold">
                  {fmtTokens(pu.tokensUsed)} / {pu.budgetTokens > 0 ? fmtTokens(pu.budgetTokens) : 'Unlimited'} · {pu.requestsCount.toLocaleString()} reqs
                </span>
              </div>
              {#if pu.budgetTokens > 0}
                <div class="h-1 w-full overflow-hidden rounded-full bg-[var(--proj-bg-subtle,var(--app-surface-3))]">
                  <div
                    class="h-full transition-all duration-300 {pu.usedPct >= 90 ? 'bg-rose-400' : pu.usedPct >= 70 ? 'bg-amber-400' : 'bg-brand-400'}"
                    style="width: {pu.usedPct}%"
                  ></div>
                </div>
              {/if}
            </div>
          {/each}
        </div>
      {/if}
    </div>

    <div class="-mx-8 h-[7px] bg-zinc-400/15"></div>
  {/if}
</div>
