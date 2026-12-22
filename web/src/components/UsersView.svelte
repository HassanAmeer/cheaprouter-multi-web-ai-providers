<script lang="ts">
  import { onMount } from 'svelte'
  import CustomSelect from '../lib/ui/CustomSelect.svelte'
  import { Search, Plus, RotateCw, AlertCircle, Check, ChevronDown, UserCheck, UserX, Key, Trash2, Eye, EyeOff, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Zap, Copy, Users, Server, Play, Pause, X } from 'lucide-svelte'
  import { api, type APIKey, type Plan, type ResellerUser, type UsersSummaryStats, type UserCustomProviderKey, type ProviderNode } from '../api/client'
  import { notifications } from '../lib/notifications'
  import { getWebsiteScope } from '../lib/websiteScope.svelte'
  import Modal from '../lib/ui/Modal.svelte'
  import Skeleton from '../lib/ui/Skeleton.svelte'

  interface Props {
    onSelectUser?: (user: ResellerUser) => void
  }

  let { onSelectUser }: Props = $props()

  const scope = getWebsiteScope()

  let users = $state<ResellerUser[]>([])
  let stats = $state<UsersSummaryStats>({
    totalUsers: 0,
    activeUsers: 0,
    bannedUsers: 0,
    totalBudget: 0,
    totalTokensUsed: 0,
  })
  let loading = $state(true)
  let refreshing = $state(false)
  let error = $state<string | null>(null)

  let searchQuery = $state('')
  type UserStatusFilter =
    | 'all'
    | 'active'
    | 'banned'
    | 'active_cp'
    | 'inactive_cp'
    | 'no_api_key'
    | 'only_api_key'
    | 'max_token_usage'
    | '7d'
    | '15d'
    | '30d'
  let statusFilter = $state<UserStatusFilter>('all')
  let planFilter = $state('all')
  let realPlans = $state<Plan[]>([])
  let currentPage = $state(1)
  const pageSize = 8

  let showEditModal = $state(false)
  let editingUser = $state<ResellerUser | null>(null)
  let saving = $state(false)

  let formDraftId = $state('')
  let formName = $state('')
  let formEmail = $state('')
  let formPlanId = $state('')
  let formPlanTier = $state('Free')
  let formPlanActivatedAt = $state('')
  let formPlanExpiresAt = $state('')
  let formTokenBudget = $state('10')
  let formRpmLimit = $state('60')
  let formIsBanned = $state(false)
  let formAllowedModels = $state('')
  let formError = $state<string | null>(null)

  let showKeyModal = $state(false)
  let keyModalUser = $state<ResellerUser | null>(null)
  let userApiKeys = $state<APIKey[]>([])
  let userApiKeysLoading = $state(false)
  let userApiKeysError = $state<string | null>(null)
  let newKeyName = $state('Code Work')
  let newKeyExpiry = $state('')
  let creatingUserKey = $state(false)
  let deletingUserKeyId = $state<string | null>(null)
  let apiKeyExpiries = $state<Record<string, string>>({})
  let copiedId = $state<string | null>(null)
  let revealedKeyIds = $state<Record<string, boolean>>({})
  let togglingKeyId = $state<string | null>(null)
  let editingExpiryKeyId = $state<string | null>(null)

  let showCustomProviderSheet = $state(false)
  let sheetUser = $state<ResellerUser | null>(null)
  let sheetKeys = $state<UserCustomProviderKey[]>([])
  let sheetLoading = $state(false)
  let sheetError = $state<string | null>(null)
  let providerNodes = $state<ProviderNode[]>([])
  let attachProviderId = $state('')
  let attachKeyName = $state('')
  let attachApiKey = $state('')
  let attaching = $state(false)
  let deletingConnId = $state<string | null>(null)
  let customProvidersAllowed = $state(true)

  async function openCustomProviderSheet(u: ResellerUser) {
    sheetUser = u
    showCustomProviderSheet = true
    sheetLoading = true
    sheetError = null
    attachKeyName = ''
    attachApiKey = ''
    try {
      const [keysRes, nodesRes] = await Promise.all([
        api.getUserCustomProviders(u.id),
        api.getProviderNodes().catch(() => [] as ProviderNode[]),
      ])
      sheetKeys = keysRes.keys || []
      providerNodes = nodesRes
      if (!attachProviderId && providerNodes.length > 0) {
        attachProviderId = providerNodes[0].id
      }
    } catch (err) {
      sheetError = err instanceof Error ? err.message : 'Failed to load custom provider keys'
      sheetKeys = []
    } finally {
      sheetLoading = false
    }
  }

  let attachProviderType = $state<'openai' | 'anthropic' | 'gemini'>('openai')
  let customProviderTypeMenuOpen = $state(false)
  let attachBaseUrl = $state('')
  let attachEndpointUrl = $state('/chat/completions')
  let attachCustomHeaders = $state('')
  let customProviderFormExpanded = $state(true)
  let showCustomProviderApiKey = $state(false)
  let togglingConnId = $state<string | null>(null)

  const CUSTOM_PROVIDER_TYPES: Array<{ value: 'openai' | 'anthropic' | 'gemini'; label: string; placeholder: string }> = [
    { value: 'openai', label: 'OpenAI Compatible', placeholder: '/chat/completions' },
    { value: 'anthropic', label: 'Anthropic', placeholder: '/messages' },
    { value: 'gemini', label: 'Gemini', placeholder: '/models/{model}:generateContent' },
  ]

  function formatCustomProviderUpdatedAt(iso?: string): string {
    if (!iso) return 'Just now'
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return iso
    return d.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  }

  async function handleToggleCustomProviderPause(item: { id: string; isActive?: number }) {
    togglingConnId = item.id
    try {
      const nextActive = item.isActive === 0 ? 1 : 0
      await api.updateConnection(item.id, { isActive: nextActive })
      sheetKeys = sheetKeys.map((k) => (k.id === item.id ? { ...k, isActive: nextActive } : k))
    } catch (e) {
      sheetError = e instanceof Error ? e.message : 'Failed to update status'
    } finally {
      togglingConnId = null
    }
  }

  function closeCustomProviderSheet() {
    showCustomProviderSheet = false
    sheetUser = null
    sheetKeys = []
    sheetError = null
  }

  function handleAddCustomHeaderPreset() {
    let current: Record<string, string> = {}
    if (attachCustomHeaders.trim()) {
      try {
        const parsed = JSON.parse(attachCustomHeaders)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          current = { ...(parsed as Record<string, string>) }
        }
      } catch {
        // reset to empty object if malformed
      }
    }
    const idx = Object.keys(current).length + 1
    current[idx === 1 ? 'X-Api-Key' : `X-Custom-Header-${idx}`] = idx === 1 ? 'your-api-key' : 'value'
    attachCustomHeaders = JSON.stringify(current, null, 2)
  }

  async function handleAttachCustomProvider(event: SubmitEvent) {
    event.preventDefault()
    if (!sheetUser || !attachBaseUrl.trim() || attaching) return
    const providerId = attachProviderId.trim() || attachBaseUrl.trim()
    if (!providerId) return
    let parsedHeaders: Record<string, string> | undefined
    if (attachCustomHeaders.trim()) {
      try {
        const obj = JSON.parse(attachCustomHeaders.trim())
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
          sheetError = 'Custom HTTP Headers must be a valid JSON object'
          return
        }
        parsedHeaders = obj as Record<string, string>
      } catch {
        sheetError = 'Custom HTTP Headers must be valid JSON'
        return
      }
    }
    attaching = true
    sheetError = null
    try {
      await api.attachUserCustomProvider(sheetUser.id, {
        providerId,
        name: attachKeyName.trim() || attachBaseUrl.trim(),
        apiKey: attachApiKey.trim(),
        providerType: attachProviderType,
        baseUrl: attachBaseUrl.trim(),
        endpointUrl: attachEndpointUrl.trim(),
        ...(parsedHeaders ? { customHeaders: parsedHeaders } : {}),
      })
      attachKeyName = ''
      attachApiKey = ''
      attachBaseUrl = ''
      attachCustomHeaders = ''
      attachEndpointUrl = CUSTOM_PROVIDER_TYPES.find((o) => o.value === attachProviderType)?.placeholder || '/chat/completions'
      const res = await api.getUserCustomProviders(sheetUser.id)
      sheetKeys = res.keys || []
      notifications.success('Custom provider key attached')
      await loadUsers()
      await scope.loadWebsites()
    } catch (err) {
      sheetError = err instanceof Error ? err.message : 'Failed to attach custom provider key'
    } finally {
      attaching = false
    }
  }

  async function handleDeleteCustomProvider(connId: string) {
    if (!sheetUser || deletingConnId) return
    deletingConnId = connId
    sheetError = null
    try {
      await api.deleteUserCustomProvider(sheetUser.id, connId)
      const res = await api.getUserCustomProviders(sheetUser.id)
      sheetKeys = res.keys || []
      notifications.success('Custom provider key removed')
      await loadUsers()
      await scope.loadWebsites()
    } catch (err) {
      sheetError = err instanceof Error ? err.message : 'Failed to remove custom provider key'
    } finally {
      deletingConnId = null
    }
  }

  const planPresets = ['Free', 'Pro', 'VIP', 'Enterprise']

  function formatNumber(value: number): string {
    return new Intl.NumberFormat('en-US').format(value || 0)
  }

  function formatTokens(value: number): string {
    if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`
    if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`
    return String(value || 0)
  }

  function planTextClass(plan: string): string {
    const p = (plan || '').toLowerCase()
    if (p.includes('enterprise')) return 'text-purple-400'
    if (p.includes('vip')) return 'text-pink-400'
    if (p.includes('pro')) return 'text-amber-400'
    return 'text-emerald-400'
  }

  async function loadUsers() {
    loading = true
    error = null
    try {
      const [res, settings, plansRes] = await Promise.all([
        api.getResellerUsers(),
        api.getSettings().catch(() => null),
        api.getPlans().catch(() => ({ plans: [] })),
      ])
      users = res.users || []
      stats = res.stats || stats
      realPlans = plansRes?.plans ?? []
      const allowedSetting = (settings as Record<string, unknown> | null)?.customProvidersAllowed
      if (typeof allowedSetting === 'boolean') {
        customProvidersAllowed = allowedSetting
      }
      const expiriesSetting = (settings as Record<string, unknown> | null)?.apiKeyExpiries
      if (expiriesSetting && typeof expiriesSetting === 'object' && !Array.isArray(expiriesSetting)) {
        apiKeyExpiries = { ...(expiriesSetting as Record<string, string>) }
      }
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to load users'
    } finally {
      loading = false
    }
  }

  async function handleRefresh() {
    if (loading || refreshing) return
    refreshing = true
    const startedAt = Date.now()
    try {
      await loadUsers()
      const elapsed = Date.now() - startedAt
      if (elapsed < 350) {
        await new Promise((r) => setTimeout(r, 350 - elapsed))
      }
      if (error) {
        notifications.error(error)
      } else {
        notifications.success('Users refreshed')
      }
    } finally {
      refreshing = false
    }
  }

  onMount(loadUsers)

  function parseUserPlanSetup(raw?: string | Record<string, unknown> | null): {
    planId?: string
    planName?: string
    planActivatedAt?: string
    planExpiresAt?: string
    tokenBudget: number
    tokensUsed: number
    rpmLimit: number
    allowedModels: string
    modelLimits: unknown[]
  } {
    if (!raw) {
      return { tokenBudget: 0, tokensUsed: 0, rpmLimit: 0, allowedModels: '', modelLimits: [] }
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
        rpmLimit: Number(p?.rpmLimit ?? 0) || 0,
        allowedModels: typeof p?.allowedModels === 'string' ? p.allowedModels : '',
        modelLimits: Array.isArray(p?.modelLimits) ? p.modelLimits : [],
      }
    } catch {
      return { tokenBudget: 0, tokensUsed: 0, rpmLimit: 0, allowedModels: '', modelLimits: [] }
    }
  }

  let scopedUsers = $derived.by(() => {
    // Only count end-users (with '@' userEmail), excluding top-level project/website rows
    let list = users.filter((u) => Boolean(u.userEmail && u.userEmail.includes('@')))
    if (scope.selectedWebsiteId !== 'all') {
      const projSub = scope.activeWebsite?.projectApiLink || ''
      list = list.filter(
        (u) =>
          u.projectApiLink === scope.selectedWebsiteId ||
          u.projectId === scope.selectedWebsiteId ||
          (projSub && u.projectApiLink === projSub),
      )
    }
    return list
  })

  let displayStats = $derived({
    totalUsers: scopedUsers.length,
    activeUsers: scopedUsers.filter((u) => !u.isBanned).length,
    bannedUsers: scopedUsers.filter((u) => u.isBanned).length,
    totalTokensUsed: scopedUsers.reduce((sum, u) => sum + parseUserPlanSetup(u.planSetup).tokensUsed, 0),
  })

  let filteredUsers = $derived.by(() => {
    let list = scopedUsers
    const q = searchQuery.trim().toLowerCase()
    if (q) {
      list = list.filter((u) => {
        const planName = String(parseUserPlanSetup(u.planSetup).planName || '')
        return [u.id, u.userName, u.userEmail, u.projectApiLink, u.projectName, u.projectId, planName].some((v) => (v || '').toLowerCase().includes(q))
      })
    }
    if (statusFilter === 'active') list = list.filter((u) => !u.isBanned)
    else if (statusFilter === 'banned') list = list.filter((u) => u.isBanned)
    else if (statusFilter === 'active_cp') list = list.filter((u) => (u.activeCustomProvidersCount ?? 0) > 0)
    else if (statusFilter === 'inactive_cp') list = list.filter((u) => (u.inactiveCustomProvidersCount ?? 0) > 0)
    else if (statusFilter === 'no_api_key') list = list.filter((u) => (u.keysCount ?? 0) === 0)
    else if (statusFilter === 'only_api_key') list = list.filter((u) => (u.keysCount ?? 0) > 0)
    else if (statusFilter === '7d' || statusFilter === '15d' || statusFilter === '30d') {
      const days = statusFilter === '7d' ? 7 : statusFilter === '15d' ? 15 : 30
      const cutoff = Date.now() - days * 86_400_000
      list = list.filter((u) => {
        const setup = parseUserPlanSetup(u.planSetup)
        const ts = Date.parse(String(setup.planActivatedAt || u.createdAt || ''))
        return Number.isFinite(ts) && ts >= cutoff
      })
    }
    if (planFilter !== 'all') {
      const target = planFilter.toLowerCase()
      list = list.filter((u) => String(parseUserPlanSetup(u.planSetup).planName || '').toLowerCase() === target)
    }
    if (statusFilter === 'max_token_usage') {
      list = [...list].sort((a, b) => parseUserPlanSetup(b.planSetup).tokensUsed - parseUserPlanSetup(a.planSetup).tokensUsed)
    }
    return list
  })

  let totalPages = $derived(Math.max(1, Math.ceil(filteredUsers.length / pageSize)))
  let paginatedUsers = $derived.by(() => {
    const page = Math.min(currentPage, totalPages)
    const start = (page - 1) * pageSize
    return filteredUsers.slice(start, start + pageSize)
  })

  let uniquePlans = $derived.by(() => {
    const seen = new Map<string, string>()
    for (const p of realPlans) {
      if (scope.selectedWebsiteId !== 'all' && p.websiteId && p.websiteId !== scope.selectedWebsiteId) continue
      const name = (p.name || '').trim()
      if (name && !seen.has(name.toLowerCase())) {
        seen.set(name.toLowerCase(), name)
      }
    }
    for (const u of users) {
      const tier = String(parseUserPlanSetup(u.planSetup).planName || '').trim()
      if (tier && !seen.has(tier.toLowerCase())) {
        seen.set(tier.toLowerCase(), tier)
      }
    }
    return Array.from(seen.values())
  })

  function getUserPlanUsageSummary(u: ResellerUser): {
    totalTokens: number
    unlimitedModelsCount: number
  } {
    const setup = parseUserPlanSetup(u.planSetup)
    const tier = String(setup.planName || '').trim().toLowerCase()
    const matched =
      realPlans.find((p) => (p.name || '').trim().toLowerCase() === tier && p.websiteId === u.id) ||
      realPlans.find((p) => (p.name || '').trim().toLowerCase() === tier && !p.websiteId) ||
      realPlans.find((p) => (p.name || '').trim().toLowerCase() === tier)

    if (!matched) {
      return {
        totalTokens: setup.tokenBudget,
        unlimitedModelsCount: 0,
      }
    }

    const rules = matched.assignedModels ?? []
    if (rules.length > 0) {
      let limitedTokens = 0
      let unlimitedModelsCount = 0
      for (const r of rules) {
        const lim = Number(r.tokenLimit || 0)
        if (lim > 0) {
          limitedTokens += lim
        } else {
          unlimitedModelsCount += 1
        }
      }
      const totalTokens = limitedTokens > 0 ? limitedTokens : Number(matched.limitTokens || setup.tokenBudget || 0)
      return { totalTokens, unlimitedModelsCount }
    }

    const totalTokens = Number(matched.limitTokens || 0) > 0 ? Number(matched.limitTokens) : setup.tokenBudget
    const unlimitedModelsCount = totalTokens === 0 ? (matched.allowedModels?.length ?? 0) : 0
    return { totalTokens, unlimitedModelsCount }
  }

  $effect(() => {
    void searchQuery
    void statusFilter
    void planFilter
    currentPage = 1
  })

  function formatShortDate(iso?: string): string {
    if (!iso) return '—'
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return '—'
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  }

  function isExpiredDate(iso?: string): boolean {
    if (!iso) return false
    const d = new Date(iso)
    return !Number.isNaN(d.getTime()) && d.getTime() < Date.now()
  }

  let availablePlansForModal = $derived.by(() =>
    realPlans.filter(
      (p) => scope.selectedWebsiteId === 'all' || !p.websiteId || p.websiteId === scope.selectedWebsiteId,
    ),
  )

  function openAddModal() {
    editingUser = null
    formDraftId = `usr_${Date.now().toString(36)}`
    formName = ''
    formEmail = ''
    const firstPlan = availablePlansForModal[0]
    formPlanId = firstPlan?.id ?? ''
    formPlanTier = firstPlan?.name ?? 'Free'
    formPlanActivatedAt = new Date().toISOString().slice(0, 10)
    formPlanExpiresAt = ''
    formTokenBudget = '0'
    formRpmLimit = '0'
    formIsBanned = false
    formAllowedModels = ''
    formError = null
    showEditModal = true
  }

  function closeEditModal() {
    showEditModal = false
    editingUser = null
  }

  async function saveUser() {
    if (editingUser && !formEmail.trim()) {
      formError = 'Email / phone is required'
      return
    }
    if (!editingUser && !formName.trim()) {
      formError = 'User name is required'
      return
    }
    saving = true
    formError = null
    try {
      if (editingUser) {
        const prevSetup = parseUserPlanSetup(editingUser.planSetup)
        const chosenPlan =
          availablePlansForModal.find((p) => p.id === formPlanId) ||
          availablePlansForModal.find((p) => p.name.toLowerCase() === formPlanTier.toLowerCase()) ||
          realPlans.find((p) => p.id === formPlanId || p.name.toLowerCase() === formPlanTier.toLowerCase())
        const nextPlanId = chosenPlan?.id || prevSetup.planId || ''
        const nextPlanName = chosenPlan?.name || formPlanTier
        const planChanged =
          (prevSetup.planId && nextPlanId && prevSetup.planId !== nextPlanId) ||
          (prevSetup.planName && prevSetup.planName.toLowerCase() !== nextPlanName.toLowerCase())
        const nextAllowedModels = planChanged && chosenPlan
          ? (chosenPlan.allowedModels ?? []).join(',') ||
            (chosenPlan.assignedModels ?? [])
              .map((r) => String((r as Record<string, unknown>).refidfrompipemodel || (r as Record<string, unknown>).selectedPipeModelId || (r as Record<string, unknown>).modelId || r.model || r.modelName || '').trim())
              .filter(Boolean)
              .join(',')
          : formAllowedModels.trim()
        const nextSetup: Record<string, unknown> = {
          ...prevSetup,
          planId: nextPlanId,
          planName: nextPlanName,
          planActivatedAt: formPlanActivatedAt ? new Date(`${formPlanActivatedAt}T00:00:00Z`).toISOString() : undefined,
          planExpiresAt: formPlanExpiresAt ? new Date(`${formPlanExpiresAt}T23:59:59Z`).toISOString() : undefined,
          tokenBudget: Math.max(0, Number(formTokenBudget) || 0) * 1_000_000,
          rpmLimit: Math.max(0, Number(formRpmLimit) || 0),
          allowedModels: nextAllowedModels,
        }
        if (planChanged) {
          if (chosenPlan?.assignedModels) {
            nextSetup.assignedModels = chosenPlan.assignedModels
          } else {
            delete nextSetup.assignedModels
          }
        }
        const payload: Partial<ResellerUser> = {
          id: editingUser.id,
          userEmail: formEmail.trim(),
          userName: formName.trim(),
          planSetup: JSON.stringify(nextSetup),
          isBanned: formIsBanned,
        }
        await api.updateResellerUser(payload)
        notifications.success('User updated')
      } else {
        const chosenPlan =
          availablePlansForModal.find((p) => p.id === formPlanId) ||
          availablePlansForModal.find((p) => p.name.toLowerCase() === formPlanTier.toLowerCase()) ||
          realPlans[0]
        const now = new Date()
        const nowIso = now.toISOString()
        const expiresAt =
          chosenPlan?.period === 'daily'
            ? new Date(now.getTime() + 86_400_000).toISOString()
            : chosenPlan?.period === 'weekly'
              ? new Date(now.getTime() + 7 * 86_400_000).toISOString()
              : chosenPlan?.period === 'monthly'
                ? new Date(now.getTime() + 30 * 86_400_000).toISOString()
                : undefined
        const ruleTokens = (chosenPlan?.assignedModels ?? []).reduce((sum, r) => sum + (Number(r.tokenLimit) || 0), 0)
        const tokenBudget = ruleTokens > 0 ? ruleTokens : Number(chosenPlan?.limitTokens || 0)
        const newId = formDraftId || `usr_${Date.now().toString(36)}`
        const slug = formName
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '.')
          .replace(/^\.+|\.+$/g, '')
        const projectLink = scope.activeWebsite?.projectApiLink || scope.activeWebsite?.userEmail || ''
        const payload: Partial<ResellerUser> = {
          id: newId,
          userName: formName.trim(),
          userEmail: `${slug || newId}@user.local`,
          projectApiLink: projectLink,
          projectName: scope.activeWebsite?.projectName || scope.activeWebsite?.userName || '',
          planSetup: JSON.stringify({
            planId: chosenPlan?.id || '',
            planName: chosenPlan?.name || formPlanTier || 'Free',
            planActivatedAt: nowIso,
            planExpiresAt: expiresAt,
            tokenBudget,
            tokensUsed: 0,
            rpmLimit: Number(chosenPlan?.rpmLimit || 0),
            allowedModels: (chosenPlan?.allowedModels ?? []).join(','),
          }),
          isBanned: false,
        }
        await api.createResellerUser(payload)
        notifications.success('User created')
      }
      closeEditModal()
      await loadUsers()
      await scope.loadWebsites()
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('cheaprouter:refresh-api-keys'))
      }
    } catch (err) {
      formError = err instanceof Error ? err.message : 'Failed to save user'
    } finally {
      saving = false
    }
  }

  async function toggleBan(u: ResellerUser) {
    try {
      await api.updateResellerUser({ id: u.id, isBanned: !u.isBanned })
      notifications.success(u.isBanned ? 'User unbanned' : 'User banned')
      await loadUsers()
      await scope.loadWebsites()
    } catch (err) {
      notifications.error(err instanceof Error ? err.message : 'Failed to update user')
    }
  }

  async function confirmDelete(u: ResellerUser) {
    const label = u.userName || u.userEmail || u.id
    if (
      typeof window !== 'undefined' &&
      !window.confirm(`Delete "${label}"? All linked API keys and model access rules will be revoked. This cannot be undone.`)
    ) {
      return
    }
    saving = true
    try {
      await api.deleteResellerUser(u.id)
      notifications.success('User deleted and keys revoked')
      await loadUsers()
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('cheaprouter:refresh-api-keys'))
      }
    } catch (err) {
      notifications.error(err instanceof Error ? err.message : 'Failed to delete user')
    } finally {
      saving = false
    }
  }

  async function openKeyModal(u: ResellerUser) {
    keyModalUser = u
    showKeyModal = true
    userApiKeysLoading = true
    userApiKeysError = null
    newKeyName = 'Code Work'
    try {
      const allKeys = await api.getApiKeys()
      userApiKeys = (allKeys || []).filter((k) => k.userId === u.id)
    } catch (err) {
      userApiKeysError = err instanceof Error ? err.message : 'Failed to load API keys'
      userApiKeys = []
    } finally {
      userApiKeysLoading = false
    }
  }

  function closeKeySheet() {
    showKeyModal = false
    keyModalUser = null
    userApiKeys = []
    userApiKeysError = null
  }

  function getKeyExpiry(k: APIKey): string {
    return apiKeyExpiries[k.id] || (k.expiresAt ? k.expiresAt.slice(0, 10) : '')
  }

  function isKeyExpired(k: APIKey): boolean {
    const exp = getKeyExpiry(k)
    if (!exp) return false
    const today = new Date().toISOString().slice(0, 10)
    return exp < today
  }

  async function handleUpdateKeyExpiry(apiKeyId: string, expiry: string) {
    const prev = apiKeyExpiries
    const next = { ...apiKeyExpiries }
    if (expiry) {
      next[apiKeyId] = expiry
    } else {
      delete next[apiKeyId]
    }
    apiKeyExpiries = next
    try {
      await api.updateSettings({ apiKeyExpiries: next })
      notifications.success(expiry ? `Expiry set to ${expiry}` : 'Expiry cleared')
    } catch (err) {
      apiKeyExpiries = prev
      userApiKeysError = err instanceof Error ? err.message : 'Failed to update expiry date'
    }
  }

  async function handleCreateUserApiKey(event: SubmitEvent) {
    event.preventDefault()
    if (!keyModalUser || creatingUserKey) return
    creatingUserKey = true
    userApiKeysError = null
    try {
      const label = newKeyName.trim() || 'Code Work'
      const created = await api.createApiKey({
        keyName: label,
        userId: keyModalUser.id,
      })
      if (newKeyExpiry && created?.id) {
        const nextExpiries = { ...apiKeyExpiries, [created.id]: newKeyExpiry }
        apiKeyExpiries = nextExpiries
        await api.updateSettings({ apiKeyExpiries: nextExpiries }).catch(() => {})
      }
      newKeyName = 'Code Work'
      newKeyExpiry = ''
      const allKeys = await api.getApiKeys()
      userApiKeys = (allKeys || []).filter((k) => k.userId === keyModalUser!.id)
      notifications.success('API key created')
      window.dispatchEvent(new CustomEvent('cheaprouter:refresh-api-keys'))
      await loadUsers()
    } catch (err) {
      userApiKeysError = err instanceof Error ? err.message : 'Failed to create API key'
    } finally {
      creatingUserKey = false
    }
  }

  async function handleDeleteUserApiKey(k: APIKey) {
    if (!keyModalUser || deletingUserKeyId) return
    const label = k.keyDisplay || k.key || k.keyName || k.name || k.id
    if (!confirm(`Delete API key "${label}"? This cannot be undone.`)) return
    const apiKeyId = k.id
    deletingUserKeyId = apiKeyId
    userApiKeysError = null
    try {
      await api.deleteApiKey(apiKeyId)
      userApiKeys = userApiKeys.filter((item) => item.id !== apiKeyId)
      if (apiKeyExpiries[apiKeyId]) {
        const next = { ...apiKeyExpiries }
        delete next[apiKeyId]
        apiKeyExpiries = next
        await api.updateSettings({ apiKeyExpiries: next }).catch(() => {})
      }
      notifications.success('API key deleted')
      window.dispatchEvent(new CustomEvent('cheaprouter:refresh-api-keys'))
      await loadUsers()
    } catch (err) {
      userApiKeysError = err instanceof Error ? err.message : 'Failed to delete API key'
    } finally {
      deletingUserKeyId = null
    }
  }

  function toggleRevealKey(id: string) {
    revealedKeyIds = { ...revealedKeyIds, [id]: !revealedKeyIds[id] }
  }

  function formatKeyDisplay(k: APIKey): string {
    if (revealedKeyIds[k.id]) {
      return k.key || k.keyDisplay || k.id
    }
    if (k.keyDisplay) return k.keyDisplay
    if (k.key) return `cr-••••••••••••${k.key.slice(-4)}`
    return k.id
  }

  async function handleToggleUserApiKey(k: APIKey) {
    if (togglingKeyId === k.id) return
    togglingKeyId = k.id
    const nextActive = k.isActive === 1 ? 0 : 1
    try {
      await api.toggleApiKey(k.id).catch(() => null)
      userApiKeys = userApiKeys.map((item) =>
        item.id === k.id ? { ...item, isActive: nextActive } : item,
      )
      notifications.success(nextActive === 1 ? 'API key enabled' : 'API key disabled')
    } finally {
      togglingKeyId = null
    }
  }

  async function copyText(_text: string, id: string) {
    try {
      const res = await api.revealApiKey(id).catch(() => null)
      const secret = res?.key || ''
      if (!secret) {
        notifications.error('Could not copy API key')
        return
      }
      await navigator.clipboard.writeText(secret)
      copiedId = id
      setTimeout(() => (copiedId = null), 1500)
    } catch {
      notifications.error('Could not copy to clipboard')
    }
  }

</script>

<div class="space-y-6">
  <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
    <div>
      <div class="flex items-center gap-3">
        <span class="material-symbols-outlined text-[28px] text-brand-500">group</span>
        <h1 class="text-2xl font-bold text-text-main">Users & Keys</h1>
      </div>
      <p class="mt-1 max-w-2xl text-sm text-text-muted">
        Manage users, their plans, RPM limits and scoped API keys.
      </p>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <button
        type="button"
        class="inline-flex items-center gap-2 rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-xs font-medium text-text-muted hover:text-text-main transition-colors cursor-pointer disabled:opacity-50"
        onclick={handleRefresh}
        disabled={loading || refreshing}
        title="Refresh users"
      >
        <RotateCw class="h-4 w-4 {loading || refreshing ? 'animate-spin' : ''}" />
        <span>Refresh</span>
      </button>
      <button
        type="button"
        class="inline-flex items-center gap-2 rounded-[10px] bg-brand-600 px-4 py-2 text-xs font-semibold text-white shadow-[0_4px_14px_-3px_rgba(168,85,247,0.55)] hover:bg-brand-500 transition-colors cursor-pointer"
        onclick={openAddModal}
      >
        <Plus class="h-4 w-4" />
        <span>Add User</span>
      </button>
    </div>
  </div>

  {#if loading && users.length === 0}
    <div class="grid grid-cols-2 gap-3 md:grid-cols-2 xl:grid-cols-4" role="status" aria-label="Loading users">
      {#each Array(4) as _}
        <div class="rounded-[14px] border border-border-subtle bg-surface p-4 space-y-2.5">
          <Skeleton class="h-3 w-24" rounded="sm" />
          <div class="flex items-center gap-2">
            <Skeleton class="h-5 w-5" rounded="sm" />
            <Skeleton class="h-7 w-16" rounded="sm" />
          </div>
        </div>
      {/each}
    </div>
  {:else}
    <div class="grid grid-cols-2 gap-3 md:grid-cols-2 xl:grid-cols-4">
      <div class="rounded-[12px] border border-border-subtle bg-surface p-4">
        <p class="text-[11px] font-medium uppercase tracking-wide text-text-muted">Total Users</p>
        <p class="mt-1.5 flex items-center gap-2 text-2xl font-bold text-text-main">
          <Users class="h-5 w-5 text-brand-400" />{displayStats.totalUsers}
        </p>
      </div>
      <div class="rounded-[12px] border border-border-subtle bg-surface p-4">
        <p class="text-[11px] font-medium uppercase tracking-wide text-text-muted">Active Users</p>
        <p class="mt-1.5 flex items-center gap-2 text-2xl font-bold text-emerald-400">
          <UserCheck class="h-5 w-5" />{displayStats.activeUsers}
        </p>
      </div>
      <div class="rounded-[12px] border border-border-subtle bg-surface p-4">
        <p class="text-[11px] font-medium uppercase tracking-wide text-text-muted">Banned Users</p>
        <p class="mt-1.5 flex items-center gap-2 text-2xl font-bold text-red-400">
          <UserX class="h-5 w-5" />{displayStats.bannedUsers}
        </p>
      </div>
      <div class="rounded-[12px] border border-border-subtle bg-surface p-4">
        <p class="text-[11px] font-medium uppercase tracking-wide text-text-muted">Tokens Used</p>
        <p class="mt-1.5 flex items-center gap-2 text-2xl font-bold text-cyan-400">
          <Zap class="h-5 w-5" />{formatTokens(displayStats.totalTokensUsed)}
        </p>
      </div>
    </div>
  {/if}

  <div class="flex flex-wrap items-center gap-3 rounded-[12px] border border-border-subtle bg-surface p-3">
    <div class="relative min-w-[220px] flex-1">
      <Search class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-subtle" />
      <input
        type="text"
        bind:value={searchQuery}
        placeholder="Search by UID, name, email or plan..."
        class="w-full rounded-[10px] border border-border bg-surface-2 py-2 pl-9 pr-3 text-xs text-text-main outline-none placeholder:text-text-subtle focus:border-brand-500/40"
      />
    </div>
    <CustomSelect
      bind:value={statusFilter}
      ariaLabel="Filter by status"
      class="w-48"
      size="md"
      options={[
        { value: 'all', label: 'All Status' },
        { value: 'active', label: 'Active' },
        { value: 'banned', label: 'Banned' },
        { value: 'active_cp', label: 'Active Custom Provider' },
        { value: 'inactive_cp', label: 'Inactive Custom Provider' },
        { value: 'no_api_key', label: 'No API Key Users' },
        { value: 'only_api_key', label: 'Only API Key Users' },
        { value: 'max_token_usage', label: 'By Max Token Usage' },
        { value: '7d', label: 'Last 7 Days' },
        { value: '15d', label: 'Last 15 Days' },
        { value: '30d', label: 'Last 30 Days' },
      ]}
    />
    <CustomSelect
      bind:value={planFilter}
      ariaLabel="Filter by plan"
      class="w-36"
      size="md"
      options={[
        { value: 'all', label: 'All Plans' },
        ...uniquePlans.map((plan) => ({ value: plan, label: plan })),
      ]}
    />
    <span class="text-xs text-text-muted">{filteredUsers.length} user{filteredUsers.length === 1 ? '' : 's'}</span>
  </div>

  {#if error}
    <div class="flex items-center gap-3 rounded-[10px] border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-300">
      <AlertCircle class="h-5 w-5 shrink-0" />
      <span>{error}</span>
      <button type="button" class="ml-auto underline cursor-pointer" onclick={loadUsers}>Retry</button>
    </div>
  {/if}

  {#if loading && users.length === 0}
    <div class="overflow-x-auto no-scrollbar rounded-[14px] border border-border-subtle bg-surface">
      <table class="w-full min-w-[900px] border-collapse text-left text-xs">
        <thead>
          <tr class="border-b border-border-subtle text-[11px] uppercase tracking-wide text-text-muted">
            <th class="px-4 py-3 font-semibold">User</th>
            <th class="px-4 py-3 font-semibold">Project Link / ID</th>
            <th class="px-4 py-3 font-semibold">Current Plan</th>
            <th class="px-4 py-3 font-semibold">Used</th>
            <th class="px-4 py-3 font-semibold">API Keys</th>
            <th class="px-4 py-3 font-semibold">Custom Provider</th>
            <th class="px-4 py-3 font-semibold">Status</th>
            <th class="px-4 py-3 text-right font-semibold">Actions</th>
          </tr>
        </thead>
        <tbody>
          {#each Array(6) as _}
            <tr class="border-b border-border-subtle/60 last:border-0">
              <td class="px-4 py-3 space-y-1.5">
                <Skeleton class="h-3.5 w-28" rounded="sm" />
                <Skeleton class="h-3 w-20" rounded="sm" />
              </td>
              <td class="px-4 py-3 space-y-1.5">
                <Skeleton class="h-3.5 w-24" rounded="sm" />
                <Skeleton class="h-3 w-32" rounded="sm" />
              </td>
              <td class="px-4 py-3 space-y-1.5">
                <Skeleton class="h-3.5 w-16" rounded="sm" />
                <Skeleton class="h-2.5 w-24" rounded="sm" />
              </td>
              <td class="px-4 py-3 space-y-1.5">
                <Skeleton class="h-3.5 w-24" rounded="sm" />
                <Skeleton class="h-1.5 w-24" rounded="full" />
              </td>
              <td class="px-4 py-3">
                <Skeleton class="h-4 w-12" rounded="sm" />
              </td>
              <td class="px-4 py-3">
                <Skeleton class="h-5 w-20" rounded="full" />
              </td>
              <td class="px-4 py-3">
                <Skeleton class="h-5 w-16" rounded="full" />
              </td>
              <td class="px-4 py-3">
                <div class="flex justify-end gap-1.5">
                  <Skeleton class="h-7 w-7" rounded="sm" />
                  <Skeleton class="h-7 w-7" rounded="sm" />
                </div>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {:else if paginatedUsers.length === 0}
    <div class="flex flex-col items-center justify-center rounded-[12px] border border-dashed border-border py-16">
      <Users class="mb-3 h-10 w-10 text-text-subtle" />
      <p class="text-sm font-medium text-text-main">No users found</p>
      <p class="mt-1 text-xs text-text-muted">Try a different search or add a new user.</p>
      <button
        type="button"
        class="mt-4 rounded-[10px] bg-brand-600 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
        onclick={openAddModal}
      >Add User</button>
    </div>
  {:else}
    <div class="overflow-x-auto no-scrollbar rounded-[12px] border border-border-subtle bg-surface">
      <table class="w-full min-w-[900px] border-collapse text-left text-xs">
        <thead>
          <tr class="border-b border-border-subtle text-[11px] uppercase tracking-wide text-text-muted">
            <th class="px-4 py-3 font-semibold">User</th>
            <th class="px-4 py-3 font-semibold">Web ID</th>
            <th class="px-4 py-3 font-semibold">Current Plan</th>
            <th class="px-4 py-3 font-semibold">Used</th>
            <th class="px-4 py-3 font-semibold">API Keys</th>
            <th class="px-4 py-3 font-semibold">Custom Provider</th>
            <th class="px-4 py-3 font-semibold">Status</th>
            <th class="px-4 py-3 text-right font-semibold">Actions</th>
          </tr>
        </thead>
        <tbody>
          {#each paginatedUsers as u (u.id)}
            {@const webLink = u.projectApiLink || (u.userEmail && !u.userEmail.includes('@') ? u.userEmail : '')}
            {@const userSetup = parseUserPlanSetup(u.planSetup)}
            {@const planUsage = getUserPlanUsageSummary(u)}
            <tr
              class="border-b border-border-subtle/60 last:border-0 hover:bg-surface-2/40 cursor-pointer"
              onclick={() => onSelectUser?.(u)}
            >
              <td class="px-4 py-3">
                <p class="font-semibold text-text-main">{u.userName || 'Unnamed User'}</p>
                <p class="mt-0.5 font-code text-[11px] text-text-muted">{u.id}</p>
                {#if u.userEmail && u.userEmail.includes('@')}
                  <p class="mt-0.5 text-[11px] text-text-subtle">{u.userEmail}</p>
                {/if}
              </td>
              <td class="px-4 py-3">
                <p class="font-medium text-text-main truncate max-w-[180px]">{u.projectName || u.userName || u.id}</p>
                {#if webLink}
                  <a
                    href={webLink.startsWith('http://') || webLink.startsWith('https://') ? webLink : `https://${webLink}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onclick={(e) => e.stopPropagation()}
                    class="mt-0.5 block max-w-[200px] truncate font-code text-[11px] text-brand-400 hover:underline"
                    title={webLink}
                  >{webLink}</a>
                {:else}
                  <p class="mt-0.5 text-[11px] text-text-subtle">—</p>
                {/if}
                {#if u.projectId}
                  <p class="mt-0.5 text-[10px] text-text-subtle">
                    ID: <span class="font-code text-text-muted">{u.projectId}</span>
                  </p>
                {/if}
              </td>
              <td class="px-4 py-3">
                {#if true}
                {@const uSetup = parseUserPlanSetup(u.planSetup)}
                {@const uPlanName = String(uSetup.planName || 'Free')}
                {@const uActivatedAt = String(uSetup.planActivatedAt || u.createdAt || '')}
                {@const uExpiresAt = uSetup.planExpiresAt ? String(uSetup.planExpiresAt) : ''}
                <div>
                  <p class="text-xs font-semibold {planTextClass(uPlanName)}">
                    {uPlanName}
                  </p>
                  <div class="text-[10px] leading-tight text-text-muted">
                    <div>Active: <span class="font-code text-text-main">{formatShortDate(uActivatedAt)}</span></div>
                    <div>
                      Expires:
                      {#if uExpiresAt}
                        <span class="font-code {isExpiredDate(uExpiresAt) ? 'text-red-400 font-semibold' : 'text-text-main'}">
                          {formatShortDate(uExpiresAt)}{isExpiredDate(uExpiresAt) ? ' (Expired)' : ''}
                        </span>
                      {:else}
                        <span class="text-text-subtle">No expiry</span>
                      {/if}
                    </div>
                  </div>
                </div>
                {/if}
              </td>
              <td class="px-4 py-3 font-code">
                <div class="space-y-1 min-w-[130px]">
                  <div class="text-[11px] flex flex-wrap items-center gap-1">
                    <span class="font-semibold text-emerald-400">used {formatNumber(userSetup.tokensUsed)}</span>
                    <span class="text-text-subtle">/</span>
                    <span class="text-zinc-300">limit {planUsage.totalTokens > 0 ? formatNumber(planUsage.totalTokens) : 'Unlimited'}</span>
                    {#if planUsage.unlimitedModelsCount > 0}
                      <span class="text-text-subtle">/</span>
                      <span class="text-zinc-500">unlim {planUsage.unlimitedModelsCount}</span>
                    {/if}
                  </div>
                  {#if planUsage.totalTokens > 0}
                    {@const pct = Math.min(100, Math.round((userSetup.tokensUsed / planUsage.totalTokens) * 100))}
                    <div class="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
                      <div
                        class="h-full rounded-full {pct >= 90 ? 'bg-red-500' : pct >= 70 ? 'bg-amber-500' : 'bg-brand-500'}"
                        style="width: {pct}%"
                      ></div>
                    </div>
                  {/if}
                </div>
              </td>
              <td class="px-4 py-3">
                <button
                  type="button"
                  class="inline-flex items-center gap-1 font-code text-xs hover:opacity-80 cursor-pointer"
                  onclick={(e) => {
                    e.stopPropagation()
                    openKeyModal(u)
                  }}
                  title="Active / Inactive API keys"
                >
                  <Key class="h-3.5 w-3.5 text-brand-400" />
                  <span class="font-semibold text-emerald-400">{u.activeKeysCount ?? 0}</span>
                  <span class="text-text-subtle">/</span>
                  <span class="text-zinc-400">{u.inactiveKeysCount ?? 0}</span>
                </button>
              </td>
              <td class="px-4 py-3">
                <button
                  type="button"
                  class="inline-flex items-center gap-1.5 text-xs font-code cursor-pointer transition-colors {!customProvidersAllowed
                    ? 'text-zinc-500 opacity-60'
                    : 'text-text-main hover:text-brand-300'}"
                  onclick={(e) => {
                    e.stopPropagation()
                    openCustomProviderSheet(u)
                  }}
                  title={!customProvidersAllowed
                    ? 'Custom providers disallowed for users'
                    : `${u.activeCustomProvidersCount ?? u.usersCustomProvider ?? 0} active / ${u.inactiveCustomProvidersCount ?? 0} disabled custom provider(s)`}
                >
                  <Server class="h-3.5 w-3.5 {!customProvidersAllowed ? 'text-zinc-500' : 'text-brand-400'}" />
                  {#if !customProvidersAllowed}
                    <span>Off</span>
                  {:else}
                    <span class="h-1.5 w-1.5 rounded-full bg-emerald-400 shrink-0"></span>
                    <span class="font-semibold text-emerald-400">{u.activeCustomProvidersCount ?? u.usersCustomProvider ?? 0}</span>
                    <span class="text-text-subtle">/</span>
                    <span class="h-1.5 w-1.5 rounded-full bg-zinc-400 shrink-0"></span>
                    <span class="text-zinc-400">{u.inactiveCustomProvidersCount ?? 0}</span>
                  {/if}
                </button>
              </td>
              <td class="px-4 py-3">
                <button
                  type="button"
                  onclick={(e) => {
                    e.stopPropagation()
                    toggleBan(u)
                  }}
                  class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold cursor-pointer {u.isBanned
                    ? 'border-red-500/40 bg-red-500/10 text-red-400'
                    : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'}"
                  title={u.isBanned ? 'Click to activate' : 'Click to ban'}
                >
                  <span class="h-1.5 w-1.5 rounded-full {u.isBanned ? 'bg-red-400' : 'bg-emerald-400'}"></span>
                  {u.isBanned ? 'Banned' : 'Active'}
                </button>
              </td>
              <td class="px-4 py-3">
                <div class="flex items-center justify-end gap-1">
                  <button
                    type="button"
                    onclick={(e) => {
                      e.stopPropagation()
                      onSelectUser?.(u)
                    }}
                    class="rounded-[8px] border border-brand-500/40 bg-brand-500/10 p-1.5 text-brand-400 hover:bg-brand-500/20 cursor-pointer"
                    title="View user details"
                  >
                    <Eye class="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onclick={(e) => {
                      e.stopPropagation()
                      confirmDelete(u)
                    }}
                    class="rounded-[8px] border border-transparent p-1.5 text-text-muted hover:border-red-900/40 hover:bg-red-950/30 hover:text-red-400 cursor-pointer"
                    title="Delete user"
                  >
                    <Trash2 class="h-3.5 w-3.5" />
                  </button>
                </div>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>

    <div class="flex items-center justify-between text-xs text-text-muted">
      <span>
        Page {Math.min(currentPage, totalPages)} of {totalPages}
      </span>
      <div class="flex items-center gap-1">
        <button type="button" class="rounded-[8px] border border-border p-1.5 cursor-pointer hover:text-text-main disabled:opacity-40" onclick={() => (currentPage = 1)} disabled={currentPage === 1}><ChevronsLeft class="h-4 w-4" /></button>
        <button type="button" class="rounded-[8px] border border-border p-1.5 cursor-pointer hover:text-text-main disabled:opacity-40" onclick={() => (currentPage -= 1)} disabled={currentPage === 1}><ChevronLeft class="h-4 w-4" /></button>
        <button type="button" class="rounded-[8px] border border-border p-1.5 cursor-pointer hover:text-text-main disabled:opacity-40" onclick={() => (currentPage += 1)} disabled={currentPage >= totalPages}><ChevronRight class="h-4 w-4" /></button>
        <button type="button" class="rounded-[8px] border border-border p-1.5 cursor-pointer hover:text-text-main disabled:opacity-40" onclick={() => (currentPage = totalPages)} disabled={currentPage >= totalPages}><ChevronsRight class="h-4 w-4" /></button>
      </div>
    </div>
  {/if}
</div>

<Modal
  isOpen={showEditModal}
  onClose={closeEditModal}
  title={editingUser ? 'Edit User' : 'Add User'}
  icon="person"
  size={editingUser ? 'lg' : 'md'}
>
  <div class="space-y-4">
    {#if formError}
      <div class="flex items-center gap-2 rounded-[10px] border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
        <AlertCircle class="h-4 w-4" />{formError}
      </div>
    {/if}
    {#if !editingUser}
      <div class="space-y-4">
        <div>
          <div class="mb-1.5 flex items-center justify-between gap-2">
            <label class="text-xs font-semibold text-text-main" for="user-name">User Name <span class="text-brand-400">*</span></label>
            <span class="font-code text-[10px] text-text-subtle">ID: {formDraftId}</span>
          </div>
          <input
            id="user-name"
            bind:value={formName}
            placeholder="e.g. Hasan Ali"
            onkeydown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void saveUser()
              }
            }}
            class="w-full rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-xs text-text-main outline-none focus:border-brand-500/40"
          />
        </div>

        <div>
          <span class="mb-1.5 block text-xs font-semibold text-text-main">Selected Project</span>
          <div class="rounded-[10px] border border-border bg-surface-2/70 px-3 py-2.5 space-y-0.5">
            <div class="text-xs font-semibold text-text-main">
              {scope.activeWebsite?.name || 'All Projects (Global)'}
            </div>
            <div class="font-code text-[11px] text-brand-400 truncate">
              {scope.activeWebsite?.apiLink || scope.activeWebsite?.email || 'No project link selected'}
            </div>
            {#if scope.activeWebsite?.id}
              <div class="font-code text-[10px] text-text-subtle truncate">
                ID: {scope.activeWebsite.id}
              </div>
            {/if}
          </div>
        </div>

        <div>
          <label class="mb-1.5 block text-xs font-semibold text-text-main" for="user-plan-add">Choose Plan</label>
          <CustomSelect
            id="user-plan-add"
            bind:value={formPlanId}
            ariaLabel="Choose Plan"
            size="md"
            options={availablePlansForModal.length > 0
              ? availablePlansForModal.map((p) => ({
                  value: p.id,
                  label: `${p.name}${p.limitMicros > 0 ? ` ($${(p.limitMicros / 1_000_000).toFixed(2)})` : ' (Free)'}`,
                }))
              : [{ value: '', label: 'Free' }]}
            onChange={(val) => {
              const p = availablePlansForModal.find((item) => item.id === val)
              if (p) formPlanTier = p.name
            }}
          />
        </div>
      </div>
    {:else}
      <div class="grid gap-4 sm:grid-cols-2">
        <div>
          <label class="mb-1.5 block text-xs font-semibold text-text-main" for="user-name">Name</label>
          <input id="user-name" bind:value={formName} placeholder="e.g. Hasan Ali" class="w-full rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-xs text-text-main outline-none focus:border-brand-500/40" />
        </div>
        <div>
          <label class="mb-1.5 block text-xs font-semibold text-text-main" for="user-email">Email / Phone <span class="text-brand-400">*</span></label>
          <input id="user-email" bind:value={formEmail} placeholder="hasan@example.com" class="w-full rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-xs text-text-main outline-none focus:border-brand-500/40" />
        </div>
        <div>
          <label class="mb-1.5 block text-xs font-semibold text-text-main" for="user-plan">Plan Tier</label>
          <CustomSelect
            id="user-plan"
            bind:value={formPlanTier}
            ariaLabel="Plan Tier"
            size="md"
            options={[
              ...planPresets.map((preset) => ({ value: preset, label: preset })),
              ...(editingUser && !planPresets.includes(formPlanTier)
                ? [{ value: formPlanTier, label: formPlanTier }]
                : []),
            ]}
          />
        </div>
        <div>
          <label class="mb-1.5 block text-xs font-semibold text-text-main" for="user-budget">Token Budget (M) <span class="font-normal text-text-muted">(0 = Unlimited)</span></label>
          <input id="user-budget" type="number" min="0" bind:value={formTokenBudget} class="w-full rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-xs text-text-main outline-none focus:border-brand-500/40" />
        </div>
        <div>
          <label class="mb-1.5 block text-xs font-semibold text-text-main" for="user-plan-active">Active Plan Date</label>
          <input id="user-plan-active" type="date" bind:value={formPlanActivatedAt} class="w-full rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-xs text-text-main outline-none focus:border-brand-500/40" />
        </div>
        <div>
          <label class="mb-1.5 block text-xs font-semibold text-text-main" for="user-plan-expiry">Plan Expiry Date <span class="font-normal text-text-muted">(Optional)</span></label>
          <input id="user-plan-expiry" type="date" bind:value={formPlanExpiresAt} class="w-full rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-xs text-text-main outline-none focus:border-brand-500/40" />
        </div>
        <div>
          <label class="mb-1.5 block text-xs font-semibold text-text-main" for="user-rpm">RPM Limit</label>
          <input id="user-rpm" type="number" bind:value={formRpmLimit} class="w-full rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-xs text-text-main outline-none focus:border-brand-500/40" />
        </div>
        <div>
          <label class="mb-1.5 block text-xs font-semibold text-text-main" for="user-models">Allowed Models</label>
          <input id="user-models" bind:value={formAllowedModels} placeholder="Comma-separated IDs or * for all" class="w-full rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-xs text-text-main outline-none focus:border-brand-500/40" />
        </div>
      </div>
      <div>
        <span class="mb-1.5 block text-xs font-semibold text-text-main">Status</span>
        <div class="flex gap-2">
          <button type="button" onclick={() => (formIsBanned = false)} class="rounded-[10px] border px-3 py-1.5 text-xs font-medium cursor-pointer {!formIsBanned ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300' : 'border-border text-text-muted'}">Active</button>
          <button type="button" onclick={() => (formIsBanned = true)} class="rounded-[10px] border px-3 py-1.5 text-xs font-medium cursor-pointer {formIsBanned ? 'border-red-500/50 bg-red-500/15 text-red-300' : 'border-border text-text-muted'}">Banned</button>
        </div>
      </div>
    {/if}
  </div>
  {#snippet footer()}
    <button type="button" onclick={closeEditModal} class="rounded-[10px] border border-border px-4 py-2 text-xs font-medium text-text-muted hover:text-text-main cursor-pointer">Cancel</button>
    <button type="button" onclick={saveUser} disabled={saving} class="rounded-[10px] bg-brand-600 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-500 cursor-pointer disabled:opacity-50">
      {saving ? 'Saving...' : editingUser ? 'Save Changes' : 'Save'}
    </button>
  {/snippet}
</Modal>

{#if showKeyModal && keyModalUser}
  <div class="fixed inset-0 z-50 flex justify-end">
    <button
      type="button"
      class="fixed inset-0 bg-black/55 backdrop-blur-sm"
      aria-label="Close API keys sheet"
      onclick={closeKeySheet}
    ></button>
    <div
      class="relative z-10 flex h-full w-[90vw] sm:w-full max-w-md flex-col border-l border-border-subtle bg-surface/85 backdrop-blur-xl shadow-[-16px_0_48px_-12px_rgba(0,0,0,0.75)]"
      role="dialog"
      aria-modal="true"
      aria-label="User API Keys"
    >
      <div class="flex items-center justify-between gap-2 border-b border-border-subtle px-4 py-3">
        <div class="flex items-center gap-2 min-w-0 flex-wrap">
          <Key class="h-4 w-4 shrink-0 text-brand-500" />
          <h2 class="truncate text-sm font-bold text-text-main">API Keys</h2>
          <span
            class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold {userApiKeys.length > 0
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
              : 'border-border bg-surface-2 text-text-muted'}"
          >
            {userApiKeys.length}
          </span>
          <span class="rounded-full border border-brand-500/30 bg-brand-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-brand-300">
            {String(parseUserPlanSetup(keyModalUser.planSetup).planName || 'free')}
          </span>
        </div>
        <button
          type="button"
          class="rounded-[8px] border border-border bg-surface-2 p-1.5 text-text-muted hover:text-text-main cursor-pointer shrink-0"
          onclick={closeKeySheet}
          aria-label="Close"
        >
          <X class="h-4 w-4" />
        </button>
      </div>

      <div class="flex-1 space-y-2.5 overflow-y-auto no-scrollbar px-4 py-3">
        {#if userApiKeysError}
          <div class="flex items-center gap-2 rounded-[10px] border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-400">
            <AlertCircle class="h-4 w-4 shrink-0" />
            <span>{userApiKeysError}</span>
          </div>
        {/if}

        <div class="grid grid-cols-3 gap-2">
          <div class="rounded-[8px] border border-border bg-surface-2/60 px-2.5 py-1 text-center">
            <p class="text-[10px] font-medium text-text-muted">Total Keys</p>
            <p class="font-code text-lg font-bold leading-tight text-text-main">{userApiKeys.length}</p>
          </div>
          <div class="rounded-[8px] border border-emerald-500/30 bg-emerald-500/5 px-2.5 py-1 text-center">
            <p class="text-[10px] font-medium text-emerald-400">Enabled</p>
            <p class="font-code text-lg font-bold leading-tight text-emerald-400">{userApiKeys.filter((k) => k.isActive === 1 && !isKeyExpired(k)).length}</p>
          </div>
          <div class="rounded-[8px] border border-orange-500/30 bg-orange-500/5 px-2.5 py-1 text-center">
            <p class="text-[10px] font-medium text-orange-400">Disabled</p>
            <p class="font-code text-lg font-bold leading-tight text-orange-400">{userApiKeys.filter((k) => k.isActive !== 1 || isKeyExpired(k)).length}</p>
          </div>
        </div>

        <div class="space-y-1.5">

          {#if userApiKeysLoading}
            <div class="rounded-[8px] border border-border bg-surface-2/60 p-3 text-center text-xs text-text-muted">
              Loading API keys...
            </div>
          {:else if userApiKeys.length === 0}
            <div class="rounded-[8px] border border-dashed border-border bg-surface-2/40 p-4 text-center">
              <p class="font-code text-base font-bold text-text-main">0</p>
              <p class="mt-0.5 text-xs text-text-muted">No API keys created for this user yet.</p>
            </div>
          {:else}
            <div class="divide-y divide-border rounded-[8px] border border-border bg-surface-2/40">
              {#each userApiKeys as k (k.id)}
                <div class="px-3 py-2 space-y-1.5">
                  <div class="flex items-center justify-between gap-2">
                    <code
                      class="truncate font-code text-xs text-brand-300"
                      title={revealedKeyIds[k.id] ? (k.key || k.keyDisplay || k.id) : 'Click eye to reveal'}
                    >{formatKeyDisplay(k)}</code>
                    <div class="flex items-center gap-1 shrink-0">
                      {#if k.key}
                        <button
                          type="button"
                          class="inline-flex h-6 w-6 items-center justify-center rounded-[6px] border border-border bg-surface-1 text-text-muted hover:text-text-main cursor-pointer"
                          onclick={() => toggleRevealKey(k.id)}
                          title={revealedKeyIds[k.id] ? 'Hide key' : 'Show key'}
                        >
                          {#if revealedKeyIds[k.id]}<EyeOff class="h-3.5 w-3.5" />{:else}<Eye class="h-3.5 w-3.5" />{/if}
                        </button>
                      {/if}
                      <button
                        type="button"
                        class="inline-flex h-6 w-6 items-center justify-center rounded-[6px] border border-border bg-surface-1 text-text-muted hover:text-text-main cursor-pointer"
                        onclick={() => copyText(k.key || k.keyDisplay || k.id, k.id)}
                        title="Copy key"
                      >
                        {#if copiedId === k.id}<Check class="h-3.5 w-3.5 text-emerald-400" />{:else}<Copy class="h-3.5 w-3.5" />{/if}
                      </button>
                      <button
                        type="button"
                        disabled={deletingUserKeyId === k.id}
                        onclick={() => handleDeleteUserApiKey(k)}
                        class="inline-flex h-6 w-6 items-center justify-center rounded-[6px] border border-transparent text-text-muted hover:border-red-900/40 hover:bg-red-950/30 hover:text-red-400 cursor-pointer disabled:opacity-50"
                        title="Delete API key"
                      >
                        <Trash2 class="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div class="flex items-center justify-between gap-2 text-[11px]">
                    <div class="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={k.isActive === 1}
                        disabled={togglingKeyId === k.id}
                        onclick={() => handleToggleUserApiKey(k)}
                        title={k.isActive === 1 ? 'Disable API key' : 'Enable API key'}
                        class="relative inline-flex h-4 w-7 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:opacity-50 {k.isActive === 1
                          ? 'border-emerald-500/60 bg-emerald-500/80'
                          : 'border-border bg-surface-1'}"
                      >
                        <span
                          class="inline-block h-3 w-3 rounded-full bg-white shadow transition-transform {k.isActive === 1
                            ? 'translate-x-3.5'
                            : 'translate-x-0.5'}"
                        ></span>
                      </button>
                      <span
                        class="font-medium shrink-0 {isKeyExpired(k)
                          ? 'text-amber-400'
                          : k.isActive === 1
                            ? 'text-emerald-400'
                            : 'text-red-400'}"
                      >
                        {isKeyExpired(k) ? 'Expired' : k.isActive === 1 ? 'Enabled' : 'Disabled'}
                      </span>
                      {#if k.keyName || k.name}
                        <span class="truncate rounded border border-border bg-surface-1 px-1.5 py-0 text-[10px] font-medium text-text-muted">
                          {k.keyName || k.name}
                        </span>
                      {/if}
                    </div>
                    {#if editingExpiryKeyId === k.id}
                      <input
                        type="date"
                        value={getKeyExpiry(k)}
                        onchange={(e) => {
                          handleUpdateKeyExpiry(k.id, e.currentTarget.value)
                          editingExpiryKeyId = null
                        }}
                        onblur={() => (editingExpiryKeyId = null)}
                        class="h-6 rounded-[6px] border border-brand-500 bg-surface-1 px-2 text-[11px] text-text-main outline-none"
                      />
                    {:else}
                      <button
                        type="button"
                        onclick={() => (editingExpiryKeyId = k.id)}
                        title="Click to set or change expiry date"
                        class="rounded-[6px] border border-border/70 bg-surface-1/70 px-2 py-0.5 text-[10px] cursor-pointer hover:border-brand-500/50 {getKeyExpiry(k)
                          ? 'font-code text-text-main'
                          : 'text-text-muted'}"
                      >
                        {getKeyExpiry(k) ? `Expires: ${getKeyExpiry(k)}` : 'No expiry'}
                      </button>
                    {/if}
                  </div>
                </div>
              {/each}
            </div>
          {/if}
        </div>
      </div>

      <form class="shrink-0 border-t border-border-subtle bg-surface/95 px-4 py-3" onsubmit={handleCreateUserApiKey}>
        <div class="flex items-end gap-2">
          <div class="flex-1 min-w-0 space-y-1">
            <label class="block text-[11px] font-semibold text-text-main" for="user-new-key-for">API Key For</label>
            <input
              id="user-new-key-for"
              type="text"
              bind:value={newKeyName}
              placeholder="Code Work"
              class="w-full h-9 rounded-[8px] border border-border bg-surface-1 px-2.5 text-xs text-text-main outline-none focus:border-brand-500/40"
            />
          </div>
          <div class="flex-1 min-w-0 space-y-1">
            <div class="flex items-center justify-between gap-1 text-[11px]">
              <label class="font-semibold text-text-main truncate" for="user-new-key-expiry">Expiry Date</label>
              <span class="text-[10px] text-text-subtle shrink-0">Optional</span>
            </div>
            <input
              id="user-new-key-expiry"
              type="date"
              bind:value={newKeyExpiry}
              class="w-full h-9 rounded-[8px] border border-border bg-surface-1 px-2.5 text-xs text-text-main outline-none focus:border-brand-500/40"
            />
          </div>
          <button
            type="submit"
            disabled={creatingUserKey}
            title={creatingUserKey ? 'Creating...' : 'Create API Key'}
            aria-label="Create API Key"
            class="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-brand-500 text-white hover:bg-brand-600 cursor-pointer disabled:opacity-50"
          >
            <Plus class="h-4 w-4" />
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}

{#if showCustomProviderSheet && sheetUser}
  <div class="fixed inset-0 z-50 flex justify-end">
    <button
      type="button"
      class="fixed inset-0 bg-black/55 backdrop-blur-sm"
      aria-label="Close custom provider sheet"
      onclick={closeCustomProviderSheet}
    ></button>
    <div
      class="relative z-10 flex h-full w-[90vw] sm:w-full max-w-md flex-col border-l border-border-subtle bg-surface/85 backdrop-blur-xl shadow-[-16px_0_48px_-12px_rgba(0,0,0,0.75)]"
      role="dialog"
      aria-modal="true"
      aria-label="Custom Provider Keys"
    >
      <div class="flex items-center justify-between gap-3 border-b border-border-subtle px-5 py-3">
        <div class="flex items-center gap-2 min-w-0">
          <Server class="h-4 w-4 shrink-0 text-brand-500" />
          <h2 class="truncate text-sm font-bold text-text-main">Custom Provider Keys</h2>
          <span
            title="Active / Total custom providers"
            class="shrink-0 font-code text-xs font-semibold {sheetKeys.filter((k) => k.isActive !== 0).length > 0 ? 'text-emerald-400' : 'text-text-muted'}"
          >
            {sheetKeys.filter((k) => k.isActive !== 0).length}/{sheetKeys.length}
          </span>
        </div>
        <button
          type="button"
          class="rounded-[8px] border border-border bg-surface-2 p-1 text-text-muted hover:text-text-main cursor-pointer shrink-0"
          onclick={closeCustomProviderSheet}
          aria-label="Close"
        >
          <X class="h-4 w-4" />
        </button>
      </div>

      <div class="flex-1 space-y-2.5 overflow-y-auto no-scrollbar px-4 py-3">
        {#if sheetError}
          <div class="flex items-center gap-2 rounded-[10px] border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-400">
            <AlertCircle class="h-4 w-4 shrink-0" />
            <span>{sheetError}</span>
          </div>
        {/if}

        {#if customProvidersAllowed}
          <form class="rounded-[12px] border border-border bg-surface-2/40 p-4" onsubmit={handleAttachCustomProvider}>
            <button
              type="button"
              onclick={() => (customProviderFormExpanded = !customProviderFormExpanded)}
              aria-expanded={customProviderFormExpanded}
              class="flex w-full items-center justify-between gap-2 text-left cursor-pointer"
            >
              <h3 class="text-xs font-semibold uppercase tracking-wide text-text-muted">Attach Custom Provider Key</h3>
              <ChevronDown class="h-3.5 w-3.5 text-text-muted transition-transform duration-150 {customProviderFormExpanded ? 'rotate-180' : ''}" />
            </button>
            {#if customProviderFormExpanded}
              <div class="mt-3 space-y-3">
          <div>
            <label class="mb-1 block text-[11px] font-medium text-text-muted" for="uv-cp-provider-type">Provider Format Type *</label>
            <div class="relative">
              <button
                id="uv-cp-provider-type"
                type="button"
                onclick={() => (customProviderTypeMenuOpen = !customProviderTypeMenuOpen)}
                aria-expanded={customProviderTypeMenuOpen}
                class="flex w-full items-center justify-between gap-2 rounded-[8px] border border-border bg-surface-1 px-3 py-2 text-xs text-text-main hover:border-border-subtle focus:border-brand-500/40 outline-none cursor-pointer transition-colors"
              >
                <span>{CUSTOM_PROVIDER_TYPES.find((o) => o.value === attachProviderType)?.label || 'OpenAI Compatible'}</span>
                <ChevronDown class="h-3.5 w-3.5 text-text-muted transition-transform duration-150 {customProviderTypeMenuOpen ? 'rotate-180' : ''}" />
              </button>
              {#if customProviderTypeMenuOpen}
                <div class="absolute left-0 right-0 top-full z-30 mt-1 rounded-[10px] border border-border bg-surface p-1 shadow-xl">
                  {#each CUSTOM_PROVIDER_TYPES as opt (opt.value)}
                    <button
                      type="button"
                      onclick={() => {
                        attachProviderType = opt.value
                        attachEndpointUrl = opt.placeholder
                        customProviderTypeMenuOpen = false
                      }}
                      class="flex w-full items-center justify-between rounded-[7px] px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer {attachProviderType === opt.value
                        ? 'bg-brand-500/15 text-brand-500 font-medium'
                        : 'text-text-main hover:bg-surface-2'}"
                    >
                      <span>{opt.label}</span>
                      {#if attachProviderType === opt.value}
                        <Check class="h-3.5 w-3.5 shrink-0" />
                      {/if}
                    </button>
                  {/each}
                </div>
              {/if}
            </div>
          </div>
          <div>
            <label class="mb-1 block text-[11px] font-medium text-text-muted" for="cp-base-url">Base URL</label>
            <input
              id="cp-base-url"
              type="url"
              bind:value={attachBaseUrl}
              placeholder="https://generativelanguage.googleapis.com/v1beta"
              required
              class="w-full rounded-[8px] border border-border bg-surface-1 px-3 py-2 font-code text-xs text-text-main outline-none focus:border-brand-500/40"
            />
          </div>
          <div>
            <label class="mb-1 block text-[11px] font-medium text-text-muted" for="uv-cp-endpoint-url">Endpoint URL / Path</label>
            <input
              id="uv-cp-endpoint-url"
              type="text"
              bind:value={attachEndpointUrl}
              placeholder={CUSTOM_PROVIDER_TYPES.find((o) => o.value === attachProviderType)?.placeholder || '/chat/completions'}
              class="w-full rounded-[8px] border border-border bg-surface-1 px-3 py-2 font-code text-xs text-text-main outline-none focus:border-brand-500/40"
            />
          </div>
          <div>
            <label class="mb-1 block text-[11px] font-medium text-text-muted" for="cp-api-key">API Key (Optional)</label>
            <div class="relative">
              <input
                id="cp-api-key"
                type={showCustomProviderApiKey ? 'text' : 'password'}
                bind:value={attachApiKey}
                placeholder="sk-..."
                class="w-full rounded-[8px] border border-border bg-surface-1 pl-3 pr-9 py-2 font-code text-xs text-text-main outline-none focus:border-brand-500/40"
              />
              <button
                type="button"
                onclick={() => (showCustomProviderApiKey = !showCustomProviderApiKey)}
                aria-label={showCustomProviderApiKey ? 'Hide API key' : 'Show API key'}
                class="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-text-muted hover:text-text-main cursor-pointer"
              >
                {#if showCustomProviderApiKey}
                  <EyeOff class="h-3.5 w-3.5" />
                {:else}
                  <Eye class="h-3.5 w-3.5" />
                {/if}
              </button>
            </div>
          </div>
          <div>
            <label class="mb-0.5 block text-[11px] font-semibold text-text-main" for="uv-cp-custom-headers">Custom HTTP Headers (Optional)</label>
            <p class="mb-1.5 text-[11px] text-text-muted">
              Enter headers as a JSON object (e.g. &#123;"X-Api-Key": "your-api-key"&#125;)
            </p>
            <textarea
              id="uv-cp-custom-headers"
              rows={4}
              bind:value={attachCustomHeaders}
              placeholder={'{\n  "X-Api-Key": "your-api-key",\n  "X-Custom-Header": "value"\n}'}
              class="w-full rounded-[8px] border border-border bg-surface-1 px-3 py-2 font-code text-xs text-text-main placeholder:text-text-subtle/70 outline-none focus:border-brand-500/40"
            ></textarea>
            <button
              type="button"
              onclick={handleAddCustomHeaderPreset}
              class="mt-1.5 text-xs font-semibold text-text-muted hover:text-text-main cursor-pointer"
            >
              Add Header
            </button>
          </div>
          <button
            type="submit"
            disabled={attaching || !attachBaseUrl.trim()}
            class="inline-flex w-full items-center justify-center gap-1.5 rounded-[8px] bg-brand-500 px-3 py-2 text-xs font-semibold text-white hover:bg-brand-600 cursor-pointer disabled:opacity-50"
          >
            <Plus class="h-3.5 w-3.5" />
            {attaching ? 'Attaching...' : 'Attach Key'}
          </button>
              </div>
            {/if}
          </form>
        {:else}
          <div class="rounded-[12px] border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-300 flex items-center justify-between gap-3">
            <span>Custom providers are disallowed for users.</span>
          </div>
        {/if}

        <div class="space-y-2.5">
          <div class="flex items-center justify-between">
            <h3 class="text-xs font-semibold uppercase tracking-wide text-text-muted">Attached Keys</h3>
            <span class="font-code text-xs font-semibold text-text-main">{sheetKeys.length}</span>
          </div>

          {#if sheetLoading}
            <div class="rounded-[10px] border border-border bg-surface-2/60 p-4 text-center text-xs text-text-muted">
              Loading custom provider keys...
            </div>
          {:else if sheetKeys.length === 0}
            <div class="rounded-[10px] border border-dashed border-border bg-surface-2/40 p-5 text-center">
              <p class="font-code text-lg font-bold text-text-main">0</p>
              <p class="mt-1 text-xs text-text-muted">No custom provider connected for this user yet.</p>
            </div>
          {:else}
            <div class="space-y-2">
              {#each sheetKeys as item (item.id)}
                <div class="flex items-start justify-between gap-3 rounded-[10px] border border-border bg-surface-2/60 p-3">
                  <div class="min-w-0 space-y-1">
                    <div class="flex items-center gap-2">
                      <span class="truncate text-xs font-semibold text-text-main">{item.name || item.provider}</span>
                      <span class="rounded border border-border bg-surface-1 px-1.5 py-0.5 font-code text-[10px] text-text-muted">
                        {item.providerName || item.provider}
                      </span>
                      {#if item.isActive === 0}
                        <span class="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                          Paused
                        </span>
                      {/if}
                    </div>
                    <p class="font-code text-[11px] text-brand-300">{item.keyDisplay || '••••'}</p>
                    {#if item.endpointUrl}
                      <p class="font-code text-[10px] text-text-muted truncate">{item.endpointUrl}</p>
                    {/if}
                    <p class="text-[10px] text-text-subtle">
                      Updated: {formatCustomProviderUpdatedAt(item.updatedAt || item.createdAt)}
                    </p>
                  </div>
                  <div class="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      class="rounded-[8px] border border-transparent p-1.5 text-text-muted hover:border-amber-500/40 hover:bg-amber-500/10 hover:text-amber-300 cursor-pointer disabled:opacity-50"
                      disabled={togglingConnId === item.id}
                      onclick={() => handleToggleCustomProviderPause(item)}
                      title={item.isActive === 0 ? 'Resume custom provider key' : 'Pause custom provider key'}
                    >
                      {#if item.isActive === 0}
                        <Play class="h-3.5 w-3.5" />
                      {:else}
                        <Pause class="h-3.5 w-3.5" />
                      {/if}
                    </button>
                    <button
                      type="button"
                      class="rounded-[8px] border border-transparent p-1.5 text-text-muted hover:border-red-900/40 hover:bg-red-950/30 hover:text-red-400 cursor-pointer disabled:opacity-50"
                      disabled={deletingConnId === item.id}
                      onclick={() => handleDeleteCustomProvider(item.id)}
                      title="Remove custom provider key"
                    >
                      <Trash2 class="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              {/each}
            </div>
          {/if}
        </div>
      </div>
    </div>
  </div>
{/if}
