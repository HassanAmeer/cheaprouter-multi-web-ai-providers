<script lang="ts">
  import { onMount } from 'svelte'
  import CustomSelect from '../lib/ui/CustomSelect.svelte'
  import {
    ArrowLeft,
    Save,
    RotateCw,
    AlertCircle,
    Check,
    Info,
    Infinity as InfinityIcon,
    ShieldAlert,
    Key,
    Server,
    Search,
    Cpu,
    ExternalLink,
    ChevronDown,
    ChevronRight,
  } from 'lucide-svelte'
  import {
    api,
    type ResellerUser,
    type ModelLimitPolicy,
    type LimitsTargetOption,
    type CurationModelItem,
    type Combo,
    type UserModelLimit,
    type APIKey,
    type UserCustomProviderKey,
  } from '../api/client'
  import { notifications } from '../lib/notifications'
  import { getWebsiteScope } from '../lib/websiteScope.svelte'
  import { getModelsByProviderId } from '../lib/models'
  import type { ActiveTab } from '../lib/router'
  import UserApiKeySheet from './users/UserApiKeySheet.svelte'
  import UserCustomProviderSheet from './users/UserCustomProviderSheet.svelte'
  import Skeleton from '../lib/ui/Skeleton.svelte'

  interface Props {
    userId: string
    onBack: () => void
    onNavigate?: (tab: ActiveTab) => void
  }

  let { userId, onBack, onNavigate }: Props = $props()

  const scope = getWebsiteScope()

  interface BankModelOption {
    id: string
    targetType: 'model' | 'combo'
    targetId: string
    targetName: string
    providerId?: string
    totalTokenPool?: number
  }

  let loading = $state(true)
  let lastLoadedUserId = $state<string | null>(null)
  let lastLoadedWebsiteId = $state<string | undefined>(undefined)
  let saving = $state(false)
  let saved = $state(false)
  let error = $state<string | null>(null)
  let user = $state<ResellerUser | null>(null)
  let showKeySheet = $state(false)
  let showCustomProviderSheet = $state(false)
  let bankLimits = $state<BankModelOption[]>([])
  let userApiKeys = $state<APIKey[]>([])
  let userCustomProviders = $state<UserCustomProviderKey[]>([])
  let togglingKeyId = $state<string | null>(null)
  let togglingCustomProviderId = $state<string | null>(null)
  let bankSearch = $state('')
  let showBankTooltip = $state(false)
  let profileExpanded = $state(false)

  // Editable form fields
  let formName = $state('')
  let formEmail = $state('')
  let formSubdomain = $state('')
  let formPlanTier = $state('Free')
  let formPlanActivatedAt = $state('')
  let formPlanExpiresAt = $state('')
  let formRpmLimit = $state('60')
  let formIsBanned = $state(false)

  // Plan mode: 'unlimited' (default) vs 'limited'
  let formPlanMode = $state<'unlimited' | 'limited'>('unlimited')

  // Selected models from Limited Bank keyed by targetId
  let selectedModelMap = $state<Record<string, UserModelLimit>>({})

  const PRESET_MILLIONS = [50, 100, 200] as const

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

  function hydrateFromUser(u: ResellerUser) {
    formName = u.name || ''
    formEmail = u.email || ''
    formSubdomain = u.subdomain || ''
    formPlanTier = u.planTier || 'Free'
    formPlanActivatedAt = toDateInput(u.planActivatedAt || u.createdAt)
    formPlanExpiresAt = toDateInput(u.planExpiresAt)
    formRpmLimit = String(u.rpmLimit ?? 60)
    formIsBanned = !!u.isBanned

    const hasModelLimits = Array.isArray(u.modelLimits) && u.modelLimits.length > 0
    const inferredMode: 'unlimited' | 'limited' =
      u.planMode === 'limited' || u.planMode === 'unlimited'
        ? u.planMode
        : (u.tokenBudget > 0 || hasModelLimits)
          ? 'limited'
          : 'unlimited'
    formPlanMode = inferredMode

    const nextMap: Record<string, UserModelLimit> = {}
    if (hasModelLimits) {
      for (const ml of u.modelLimits!) {
        nextMap[ml.targetId] = {
          targetId: ml.targetId,
          targetName: ml.targetName || ml.targetId,
          providerId: ml.providerId,
          limitMode: ml.limitMode === 'limited' && ml.tokenLimit > 0 ? 'limited' : 'unlimited',
          tokenLimit: ml.limitMode === 'limited' ? ml.tokenLimit : 0,
        }
      }
    } else if (u.allowedModels && u.allowedModels.trim() && u.allowedModels.trim() !== '*') {
      const ids = u.allowedModels
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const perModel = u.tokenBudget > 0 && ids.length > 0 ? Math.round(u.tokenBudget / ids.length) : 0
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

  async function loadDetail() {
    loading = true
    error = null
    try {
      const pid = scope.selectedWebsiteId
      const websiteId = pid && pid !== 'all' ? pid : undefined
      lastLoadedUserId = userId
      lastLoadedWebsiteId = pid
      const [usersRes, limitsRes, curationRes, combosRes, nodesRes, allKeysRes, customProvRes] = await Promise.all([
        api.getResellerUsers(),
        api.getLimits(websiteId).catch(() => ({ limits: [] as ModelLimitPolicy[], targets: [] as LimitsTargetOption[] })),
        api.getModelCuration().catch(() => ({ models: [] as CurationModelItem[], providers: [] as string[] })),
        api.getCombos(websiteId).catch(() => [] as Combo[]),
        api.getProviderNodes().catch(() => ({ nodes: [] })),
        api.getApiKeys().catch(() => [] as APIKey[]),
        api.getUserCustomProviders(userId).catch(() => ({ keys: [] as UserCustomProviderKey[], count: 0 })),
      ])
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
              id: `${canonicalP}:${cm.id}`,
              providerId: canonicalP,
              originalModelId: cm.id,
              customName: cm.name || cm.id,
              isActive: true,
              isFree: true,
              contextWindow: 0,
              inputPrice: 0,
              cachePrice: 0,
              outputPrice: 0,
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
                id: `${canonicalP}:${mIdStr}`,
                providerId: canonicalP,
                originalModelId: mIdStr,
                customName: mIdStr,
                isActive: true,
                isFree: true,
                contextWindow: 0,
                inputPrice: 0,
                cachePrice: 0,
                outputPrice: 0,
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
        if (m.customAlias) {
          activePipeModelSet.add(m.customAlias.toLowerCase())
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
            targetName: t.label || t.name || t.id,
            providerId: t.providerId || (t.id.includes('/') ? t.id.split('/')[0] : undefined),
          })
        }
      }

      for (const m of activePipeModels) {
        if (m.providerId === 'combo') continue
        const fullId = m.providerId ? `${m.providerId}/${m.originalModelId}` : m.originalModelId
        const key = fullId.toLowerCase()
        if (!merged.has(key)) {
          merged.set(key, {
            id: `pipe-${fullId}`,
            targetType: 'model',
            targetId: fullId,
            targetName: m.customName || m.displayName || m.originalModelId || fullId,
            providerId: m.providerId,
          })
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

  onMount(() => {
    loadDetail()
  })

  $effect(() => {
    const pid = scope.selectedWebsiteId
    if (lastLoadedUserId !== null && (userId !== lastLoadedUserId || pid !== lastLoadedWebsiteId)) {
      loadDetail()
    }
  })

  let filteredBankLimits = $derived.by(() => {
    const q = bankSearch.trim().toLowerCase()
    if (!q) return bankLimits
    return bankLimits.filter(
      (item) =>
        item.targetId.toLowerCase().includes(q) ||
        (item.targetName || '').toLowerCase().includes(q) ||
        (item.providerId || '').toLowerCase().includes(q),
    )
  })

  let selectedModelsList = $derived(Object.values(selectedModelMap))

  let limitedModelsCount = $derived(
    bankLimits.filter((p) => {
      const m = selectedModelMap[p.targetId]
      return m?.limitMode === 'limited' && m.tokenLimit > 0
    }).length,
  )

  let computedTokenBudget = $derived.by(() => {
    if (formPlanMode === 'unlimited') return 0
    return selectedModelsList.reduce((sum, m) => {
      if (m.limitMode === 'limited' && m.tokenLimit > 0) {
        return sum + m.tokenLimit
      }
      return sum
    }, 0)
  })

  function setModelPresetUnlimited(policy: BankModelOption) {
    selectedModelMap = {
      ...selectedModelMap,
      [policy.targetId]: {
        targetId: policy.targetId,
        targetName: policy.targetName || policy.targetId,
        providerId: policy.providerId,
        limitMode: 'unlimited',
        tokenLimit: 0,
      },
    }
  }

  function setModelPresetMillions(policy: BankModelOption, millions: number) {
    const cleanM = Math.max(0, Math.round(millions))
    selectedModelMap = {
      ...selectedModelMap,
      [policy.targetId]: {
        targetId: policy.targetId,
        targetName: policy.targetName || policy.targetId,
        providerId: policy.providerId,
        limitMode: cleanM > 0 ? 'limited' : 'unlimited',
        tokenLimit: cleanM > 0 ? cleanM * 1_000_000 : 0,
      },
    }
  }

  function getModelMillions(item?: UserModelLimit): number {
    if (!item || item.limitMode !== 'limited' || !item.tokenLimit) return 0
    return Math.round(item.tokenLimit / 1_000_000)
  }

  async function toggleUserApiKey(k: APIKey) {
    if (togglingKeyId) return
    const prevActive = k.isActive
    const nextActive = prevActive ? 0 : 1
    togglingKeyId = k.id
    userApiKeys = userApiKeys.map((item) => (item.id === k.id ? { ...item, isActive: nextActive } : item))
    try {
      await api.setApiKeyActive(k.id, nextActive === 1)
      notifications.success(nextActive === 1 ? 'API key enabled' : 'API key disabled')
    } catch (err) {
      userApiKeys = userApiKeys.map((item) => (item.id === k.id ? { ...item, isActive: prevActive } : item))
      notifications.error(err instanceof Error ? err.message : 'Failed to update API key')
    } finally {
      togglingKeyId = null
    }
  }

  async function toggleCustomProvider(cp: UserCustomProviderKey) {
    if (togglingCustomProviderId) return
    const prevActive = cp.isActive
    const nextActive = prevActive === 0 ? 1 : 0
    togglingCustomProviderId = cp.id
    userCustomProviders = userCustomProviders.map((item) =>
      item.id === cp.id ? { ...item, isActive: nextActive } : item,
    )
    try {
      await api.updateConnection(cp.id, { isActive: nextActive })
      notifications.success(nextActive === 1 ? 'Custom provider enabled' : 'Custom provider disabled')
    } catch (err) {
      userCustomProviders = userCustomProviders.map((item) =>
        item.id === cp.id ? { ...item, isActive: prevActive } : item,
      )
      notifications.error(err instanceof Error ? err.message : 'Failed to update custom provider')
    } finally {
      togglingCustomProviderId = null
    }
  }

  async function saveChanges() {
    if (!user) return
    if (!formEmail.trim()) {
      error = 'Email / Web ID is required'
      return
    }
    saving = true
    error = null
    try {
      const modelLimits: UserModelLimit[] =
        formPlanMode === 'limited'
          ? bankLimits.map((p) => {
              const existing = selectedModelMap[p.targetId]
              if (existing && existing.limitMode === 'limited' && existing.tokenLimit > 0) {
                return existing
              }
              return {
                targetId: p.targetId,
                targetName: p.targetName || p.targetId,
                providerId: p.providerId,
                limitMode: 'unlimited',
                tokenLimit: 0,
              }
            })
          : []
      const allowedModels =
        formPlanMode === 'unlimited'
          ? '*'
          : modelLimits.map((m) => m.targetId).join(', ')

      const payload: Partial<ResellerUser> = {
        id: user.id,
        name: formName.trim(),
        email: formEmail.trim(),
        subdomain: formSubdomain.trim() || undefined,
        planTier: formPlanTier,
        planMode: formPlanMode,
        planActivatedAt: formPlanActivatedAt
          ? new Date(`${formPlanActivatedAt}T00:00:00Z`).toISOString()
          : undefined,
        planExpiresAt: formPlanExpiresAt
          ? new Date(`${formPlanExpiresAt}T23:59:59Z`).toISOString()
          : undefined,
        tokenBudget: computedTokenBudget,
        rpmLimit: Math.max(0, Number(formRpmLimit) || 0),
        isBanned: formIsBanned,
        allowedModels,
        modelLimits,
      }

      await api.updateResellerUser(payload)
      saved = true
      setTimeout(() => (saved = false), 2000)
      notifications.success('User details & plan saved')
      await loadDetail()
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
            <h1 class="text-xl font-bold text-text-main">{user.name || 'Unnamed User'}</h1>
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
            {user.id} · {user.email}
          </p>
        </div>
      {/if}
    </div>

    <div class="flex items-center gap-2">
      <button
        type="button"
        onclick={loadDetail}
        disabled={loading}
        class="inline-flex items-center gap-1.5 rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-xs font-medium text-text-muted hover:text-text-main transition-colors cursor-pointer disabled:opacity-50"
      >
        <RotateCw class="h-3.5 w-3.5 {loading ? 'animate-spin' : ''}" />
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
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <div class="rounded-[12px] border border-border-subtle bg-surface p-4">
        <div class="text-[11px] font-medium uppercase tracking-wide text-text-muted">Plan Mode</div>
        <div class="mt-1.5 flex items-center gap-2">
          {#if formPlanMode === 'unlimited'}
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
        <div class="text-[11px] font-medium uppercase tracking-wide text-text-muted">Tokens Used / Budget</div>
        <div class="mt-1.5 font-code text-base font-bold text-text-main">
          {formatNumber(user.tokensUsed)}
          <span class="text-xs font-normal text-text-muted">
            / {formPlanMode === 'unlimited' || computedTokenBudget === 0 ? 'Unlimited' : formatTokensCompact(computedTokenBudget)}
          </span>
        </div>
      </div>

      <div class="rounded-[12px] border border-border-subtle bg-surface p-4">
        <div class="text-[11px] font-medium uppercase tracking-wide text-text-muted">Limited Bank Models</div>
        <div class="mt-1.5 flex items-center gap-2">
          <Cpu class="h-4 w-4 text-brand-400" />
          <span class="text-base font-bold text-text-main">
            {formPlanMode === 'unlimited'
              ? 'All Models (*)'
              : limitedModelsCount > 0
                ? `${limitedModelsCount} Limited · ${Math.max(0, bankLimits.length - limitedModelsCount)} Unlimited`
                : `${bankLimits.length} Unlimited`}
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
            {userCustomProviders.length > 0 ? userCustomProviders.length : (user.customProviderKeysCount ?? 0)}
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
      <div class="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
          <span class="text-xs font-medium text-text-muted">Email / Web ID</span>
          <input
            type="text"
            bind:value={formEmail}
            placeholder="user@example.com or domain"
            class="w-full rounded-[9px] border border-border bg-surface-2 px-3 py-2 text-xs text-text-main focus:border-brand-500/40 focus:outline-none"
          />
        </label>

        <label class="block space-y-1.5">
          <span class="text-xs font-medium text-text-muted">Subdomain / Endpoint</span>
          <input
            type="text"
            bind:value={formSubdomain}
            placeholder="https://api.example.com/v1"
            class="w-full rounded-[9px] border border-border bg-surface-2 px-3 py-2 font-code text-xs text-text-main focus:border-brand-500/40 focus:outline-none"
          />
        </label>

        <div class="block space-y-1.5">
          <span class="text-xs font-medium text-text-muted">Plan Tier</span>
          <CustomSelect
            bind:value={formPlanTier}
            ariaLabel="Plan Tier"
            size="md"
            options={[
              { value: 'Free', label: 'Free' },
              { value: 'starter', label: 'Starter' },
              { value: 'pro', label: 'Pro' },
              { value: 'enterprise', label: 'Enterprise' },
            ]}
          />
        </div>

        <label class="block space-y-1.5">
          <span class="text-xs font-medium text-text-muted">RPM Limit (requests/min)</span>
          <input
            type="number"
            min="0"
            bind:value={formRpmLimit}
            class="w-full rounded-[9px] border border-border bg-surface-2 px-3 py-2 font-code text-xs text-text-main focus:border-brand-500/40 focus:outline-none"
          />
        </label>

        <div class="grid grid-cols-2 gap-2">
          <label class="block space-y-1.5">
            <span class="text-xs font-medium text-text-muted">Activated</span>
            <input
              type="date"
              bind:value={formPlanActivatedAt}
              class="w-full rounded-[9px] border border-border bg-surface-2 px-2.5 py-2 font-code text-xs text-text-main focus:border-brand-500/40 focus:outline-none"
            />
          </label>
          <label class="block space-y-1.5">
            <span class="text-xs font-medium text-text-muted">Expires</span>
            <input
              type="date"
              bind:value={formPlanExpiresAt}
              class="w-full rounded-[9px] border border-border bg-surface-2 px-2.5 py-2 font-code text-xs text-text-main focus:border-brand-500/40 focus:outline-none"
            />
          </label>
        </div>
      </div>
      {/if}
    </div>

    <!-- Quick Sheet Triggers: API Keys & Custom Providers -->
    <div class="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onclick={() => (showKeySheet = true)}
        class="inline-flex items-center gap-2.5 rounded-[11px] border border-border-subtle bg-surface px-4 py-2.5 text-left hover:border-brand-500/40 hover:bg-surface-2/60 transition-colors cursor-pointer"
        title="Open API Keys sheet"
      >
        <span class="rounded-lg bg-brand-500/15 p-1.5 text-brand-400">
          <Key class="h-4 w-4" />
        </span>
        <span class="text-xs font-semibold text-text-main">API Keys</span>
        <span class="inline-flex items-center gap-1 rounded-full border border-border bg-surface-2 px-2 py-0.5 font-code text-[11px]">
          <span class="font-semibold text-emerald-400">{userApiKeys.filter((k) => k.isActive !== 0).length}</span>
          <span class="text-text-subtle">/</span>
          <span class="text-zinc-400">{userApiKeys.filter((k) => k.isActive === 0).length}</span>
        </span>
      </button>

      <button
        type="button"
        onclick={() => (showCustomProviderSheet = true)}
        class="inline-flex items-center gap-2.5 rounded-[11px] border border-border-subtle bg-surface px-4 py-2.5 text-left hover:border-sky-500/40 hover:bg-surface-2/60 transition-colors cursor-pointer"
        title="Open Custom Providers sheet"
      >
        <span class="rounded-lg bg-sky-500/15 p-1.5 text-sky-400">
          <Server class="h-4 w-4" />
        </span>
        <span class="text-xs font-semibold text-text-main">Custom Providers</span>
        <span
          class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-code text-[11px] font-semibold {userCustomProviders.length > 0
            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
            : 'border-border bg-surface-2 text-text-muted'}"
        >
          {userCustomProviders.length > 0 ? `Connected · ${userCustomProviders.length}` : '0'}
        </span>
      </button>
    </div>

    <!-- Plan Mode & AI Model Limits -->
    <div class="rounded-[12px] border border-border-subtle bg-surface p-5 space-y-5">
      <div class="border-b border-border-subtle pb-3">
        <h2 class="text-sm font-semibold text-text-main">Plan Access & AI Model Limits</h2>
        <p class="text-xs text-text-muted">
          Choose whether this user has Unlimited access by default or a Limited plan scoped to specific Limited Bank models.
        </p>
      </div>

      <!-- Limited vs Unlimited Toggle Cards -->
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          type="button"
          onclick={() => (formPlanMode = 'unlimited')}
          class="flex items-start gap-3 rounded-[11px] border p-4 text-left transition-all cursor-pointer {formPlanMode === 'unlimited'
            ? 'border-emerald-500/60 bg-emerald-500/10 ring-1 ring-emerald-500/30'
            : 'border-border bg-surface-2/60 hover:border-border-subtle'}"
        >
          <div class="mt-0.5 rounded-lg bg-emerald-500/15 p-2 text-emerald-400">
            <InfinityIcon class="h-4 w-4" />
          </div>
          <div class="flex-1">
            <div class="flex items-center justify-between">
              <span class="text-xs font-semibold text-text-main">Unlimited (Default)</span>
              {#if formPlanMode === 'unlimited'}
                <span class="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">Active</span>
              {/if}
            </div>
            <p class="mt-1 text-[11px] text-text-muted">
              No token cap. User can access all available AI models without per-model limits.
            </p>
          </div>
        </button>

        <button
          type="button"
          onclick={() => (formPlanMode = 'limited')}
          class="flex items-start gap-3 rounded-[11px] border p-4 text-left transition-all cursor-pointer {formPlanMode === 'limited'
            ? 'border-amber-500/60 bg-amber-500/10 ring-1 ring-amber-500/30'
            : 'border-border bg-surface-2/60 hover:border-border-subtle'}"
        >
          <div class="mt-0.5 rounded-lg bg-amber-500/15 p-2 text-amber-400">
            <ShieldAlert class="h-4 w-4" />
          </div>
          <div class="flex-1">
            <div class="flex items-center justify-between">
              <span class="text-xs font-semibold text-text-main">Limited</span>
              {#if formPlanMode === 'limited'}
                <span class="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-400">Active</span>
              {/if}
            </div>
            <p class="mt-1 text-[11px] text-text-muted">
              Restrict user to chosen AI models from the Limited Bank and assign token limits (e.g. 50M, 100M, 200M, or Unlimited).
            </p>
          </div>
        </button>
      </div>

      {#if formPlanMode === 'limited'}
        <!-- Choose from Limited Bank -->
        <div class="space-y-4 rounded-[11px] border border-border bg-surface-2/40 p-4">
          <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div class="flex items-center gap-2">
              <h3 class="text-xs font-semibold uppercase tracking-wide text-text-main">
                Choose from Limited Bank
              </h3>
              <span class="rounded-full border border-brand-500/30 bg-brand-500/10 px-2 py-0.5 text-[10px] font-semibold text-brand-400">
                AI Models for Limited
              </span>

              <!-- Info Icon with Tooltip -->
              <div class="relative inline-flex items-center">
                <button
                  type="button"
                  aria-label="Limited Bank info"
                  title="Only AI models configured and passed through the Limited Bank can be chosen here."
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
                    <p class="font-semibold text-brand-400">Limited Bank Models Only</p>
                    <p class="mt-1 text-text-muted">
                      Only AI models that are configured and passed through the <span class="text-text-main font-medium">Limited Bank</span> are available to choose from for Limited plans.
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
                  placeholder="Filter Limited Bank models..."
                  class="w-52 rounded-[8px] border border-border bg-surface pl-8 pr-3 py-1.5 text-xs text-text-main focus:border-brand-500/40 focus:outline-none"
                />
              </div>
              {#if onNavigate}
                <button
                  type="button"
                  onclick={() => onNavigate?.('pipe-models')}
                  class="inline-flex items-center gap-1 rounded-[8px] border border-border bg-surface px-2.5 py-1.5 text-[11px] font-medium text-text-muted hover:text-text-main cursor-pointer"
                  title="Manage models in Pipe Models"
                >
                  <span>Pipe Models</span>
                  <ExternalLink class="h-3 w-3" />
                </button>
              {/if}
            </div>
          </div>

          {#if bankLimits.length === 0}
            <div class="rounded-[10px] border border-dashed border-border bg-surface p-6 text-center text-xs text-text-muted">
              No AI models are currently configured in the Limited Bank. Add models in Limits Bank first to assign them here.
            </div>
          {:else if filteredBankLimits.length === 0}
            <div class="rounded-[10px] border border-dashed border-border bg-surface p-6 text-center text-xs text-text-muted">
              No Limited Bank models match "{bankSearch}".
            </div>
          {:else}
            <div class="space-y-2.5">
              {#each filteredBankLimits as policy (policy.id)}
                {@const chosen = selectedModelMap[policy.targetId]}
                {@const isLimited = !!chosen && chosen.limitMode === 'limited' && chosen.tokenLimit > 0}
                {@const currentMillions = getModelMillions(chosen)}
                <div
                  class="rounded-[10px] border p-3.5 transition-colors {isLimited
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
                          Bank Pool: {formatTokensCompact(policy.totalTokenPool)}
                        </span>
                      {/if}
                    </div>

                    <div class="flex flex-wrap items-center gap-1.5">
                      {#each PRESET_MILLIONS as preset}
                        <button
                          type="button"
                          onclick={() => setModelPresetMillions(policy, preset)}
                          class="rounded-[7px] border px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer {isLimited && currentMillions === preset
                            ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                            : 'border-border bg-surface-2 text-text-muted hover:text-text-main'}"
                        >
                          {preset}M
                        </button>
                      {/each}

                      <button
                        type="button"
                        onclick={() => setModelPresetUnlimited(policy)}
                        class="rounded-[7px] border px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer {!isLimited
                          ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                          : 'border-border bg-surface-2 text-text-muted hover:text-text-main'}"
                      >
                        Unlimited
                      </button>

                      <div class="flex items-center gap-1 ml-1">
                        <input
                          type="number"
                          min="0"
                          step="10"
                          value={isLimited ? currentMillions : ''}
                          placeholder="Unlimited"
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
                        <span class="text-[11px] text-text-subtle">M</span>
                      </div>
                    </div>
                  </div>
                </div>
              {/each}
            </div>
          {/if}
        </div>
      {/if}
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
