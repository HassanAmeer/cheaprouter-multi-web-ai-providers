<script lang="ts">
  import { onMount } from 'svelte'
  import { getWebsiteScope } from '../lib/websiteScope.svelte'
  import { api, type APIKey, type CurationModelItem, type Plan, type ResellerUser } from '../api/client'
  import { fmtTokens } from '../lib/compactNumber'

  type DebugPerspective = 'from_user' | 'bridge' | 'to_upstream'
  type ResponsePerspective = 'from_upstream' | 'bridge' | 'to_user'
  type UserViewTabId = 'request' | 'headers'
  type UpstreamViewTabId = 'provider' | 'headers' | 'payload'
  type ResponseViewTabId = 'full_response' | 'response_headers' | 'upstream_response' | 'upstream_headers'

  interface MessageDebugInfo {
    fromUser: {
      request: {
        timestamp: string
        method: string
        url: string
        path: string
        model: string
        payload: Record<string, unknown>
      }
      headers: Record<string, string>
    }
    toUpstream: {
      provider: {
        currentProvider: string | null
        modelId: string
        modelName: string
        upstreamModel: string | null
        upstreamUrl: string | null
        baseUrl?: string | null
        method?: string | null
        authMode?: string | null
        upstreamToken?: string | null
        connection?: { id?: unknown; name?: unknown } | null
        nodeId?: unknown
        timeoutMs?: number | null
        proxy?: Record<string, unknown> | null
        checks?: Record<string, unknown> | null
        status?: number | null
        latencyMs?: number | null
      }
      headers: Record<string, string> | null
      payload: Record<string, unknown> | null
    }
    responseHeaders: Record<string, string> | null
    fullResponse: unknown
    upstreamResponseHeaders?: Record<string, string> | null
    upstreamResponseMeta?: Record<string, unknown> | null
    actualResponse?: unknown
  }

  interface ChatMessage {
    role: 'user' | 'assistant'
    content: string
    pending?: boolean
    error?: boolean
    requestJson?: string
    responseJson?: string
    errorJson?: string
    debugInfo?: MessageDebugInfo
    latencyMs?: number
    model?: string
    status?: number
    inputTokens?: number
    outputTokens?: number
    cacheTokens?: number
    totalTokens?: number
  }

  interface ConnectionItem {
    provider?: string
    isActive?: boolean | number
    testStatus?: string | null
  }

  interface Props {
    connections?: ConnectionItem[]
  }

  let { connections = [] }: Props = $props()

  const storedKey = typeof localStorage !== 'undefined' ? (localStorage.getItem('cheaprouter_key') ?? '') : ''

  let apiKey = $state(storedKey)
  let showApiKey = $state(false)
  let lookingUpUserByKey = $state(false)
  let keyLookupTimer: ReturnType<typeof setTimeout> | null = null
  let model = $state('')
  let capability = $state<
    'text' | 'code' | 'vision' | 'image' | 'audio' | 'video' | 'tts' | 'stt' | 'reasoning' | 'search' | 'embedded' | 'jailbreak'
  >('text')
  let selectedCapabilities = $state<string[]>(['text'])
  let openMenu = $state<'user' | 'model' | null>(null)
  let rightTab = $state<'manage' | 'logs'>('manage')
  let mobileSheetOpen = $state(false)

  let allUsers = $state<ResellerUser[]>([])
  let allApiKeys = $state<APIKey[]>([])
  let allPlans = $state<Plan[]>([])
  let curationModels = $state<CurationModelItem[]>([])
  let loadingData = $state(false)

  let selectedUserId = $state('')
  let userSearch = $state('')
  let modelSearch = $state('')
  let selectedPlanId = $state('')

  const scope = getWebsiteScope()

  const CAPABILITIES = [
    { id: 'text', label: 'Text', icon: 'chat' },
    { id: 'code', label: 'Code', icon: 'code' },
    { id: 'vision', label: 'Vision', icon: 'visibility' },
    { id: 'image', label: 'Image', icon: 'image' },
    { id: 'audio', label: 'Audio', icon: 'graphic_eq' },
    { id: 'video', label: 'Video', icon: 'videocam' },
    { id: 'tts', label: 'TTS', icon: 'record_voice_over' },
    { id: 'stt', label: 'STT', icon: 'mic' },
    { id: 'reasoning', label: 'Reasoning', icon: 'psychology' },
    { id: 'search', label: 'Search', icon: 'travel_explore' },
    { id: 'embedded', label: 'Embedded', icon: 'data_array' },
    { id: 'jailbreak', label: 'Jailbreak', icon: 'lock_open' },
  ] as const

  function inferModelCapabilities(m: { id: string; name: string; rawCaps?: string[] }): string[] {
    if (Array.isArray(m.rawCaps) && m.rawCaps.length > 0) {
      return m.rawCaps
    }
    const hay = `${m.id} ${m.name}`.toLowerCase()
    const caps = new Set<string>(['text'])
    if (/(code|coder|codex|deepseek|sonnet|opus|grok|glm)/.test(hay)) caps.add('code')
    if (/(reason|think|o1|o3|r1|grok-4|deepseek-v4)/.test(hay)) caps.add('reasoning')
    if (/(vision|vl|4o|gemini|claude|grok-4)/.test(hay)) caps.add('vision')
    if (/(embed|embedding)/.test(hay)) caps.add('embedded')
    if (/(tts|speech|voice)/.test(hay)) caps.add('tts')
    if (/(stt|whisper|transcribe)/.test(hay)) caps.add('stt')
    if (/(image|dall|flux|midjourney|banana)/.test(hay)) caps.add('image')
    if (/(video|sora|veo|runway)/.test(hay)) caps.add('video')
    if (/(search|perplexity|sonar)/.test(hay)) caps.add('search')
    return Array.from(caps)
  }

  onMount(() => {
    void loadPlaygroundData()
  })

  async function loadPlaygroundData() {
    loadingData = true
    try {
      const [usersRes, keysRes, plansRes, curationRes] = await Promise.all([
        api.getResellerUsers().catch(() => ({ users: [] })),
        api.getApiKeys().catch(() => []),
        api.getPlans().catch(() => ({ plans: [] })),
        api.getModelCuration().catch(() => ({ models: [], providers: [] })),
      ])
      allUsers = (usersRes?.users ?? []).slice().sort((a, b) => {
        const ta = Date.parse(a.createdAt || a.updatedAt || '') || 0
        const tb = Date.parse(b.createdAt || b.updatedAt || '') || 0
        return tb - ta
      })
      allApiKeys = Array.isArray(keysRes) ? keysRes : []
      allPlans = plansRes?.plans ?? []
      curationModels = curationRes?.models ?? []

      if (apiKey.trim()) {
        const trimmed = apiKey.trim()
        const matchedKey = await api.lookupApiKey(trimmed).catch(() => null)
        let matchedUser =
          (matchedKey?.userId ? allUsers.find((u) => u.id === matchedKey.userId) : undefined) ||
          allUsers.find((u) => u.apiKey === trimmed)
        if (!matchedUser) {
          const freshUsersRes = await api.getResellerUsers().catch(() => null)
          if (freshUsersRes?.users) {
            allUsers = freshUsersRes.users.slice().sort((a, b) => {
              const ta = Date.parse(a.createdAt || a.updatedAt || '') || 0
              const tb = Date.parse(b.createdAt || b.updatedAt || '') || 0
              return tb - ta
            })
            matchedUser =
              (matchedKey?.userId ? allUsers.find((u) => u.id === matchedKey.userId) : undefined) ||
              allUsers.find((u) => u.apiKey === trimmed)
          }
        }
        if (matchedUser) {
          selectedUserId = matchedUser.id
          selectedPlanId = resolveUserPlanId(matchedUser)
        }
      }
      if (selectedUserId && !filteredNewestUsers.some((u) => u.id === selectedUserId)) {
        selectedUserId = ''
      }
      if (!model && visibleModelOptions.length > 0) {
        selectModelOption(visibleModelOptions[0])
      }
    } finally {
      loadingData = false
    }
  }

  let filteredNewestUsers = $derived.by(() => {
    // Exclude top-level project rows (e.g. usr-1 / usr-2 whose userEmail is a domain without '@')
    let list = allUsers.filter((u) => Boolean(u.userEmail && u.userEmail.includes('@')) || u.id.startsWith('usr_'))
    if (scope.selectedWebsiteId !== 'all') {
      const projSub = scope.activeWebsite?.projectApiLink || ''
      list = list.filter((u) => {
        const uWebsiteId = (u as unknown as { websiteId?: string | null }).websiteId
        return (
          u.projectApiLink === scope.selectedWebsiteId ||
          u.projectId === scope.selectedWebsiteId ||
          (projSub && u.projectApiLink === projSub) ||
          uWebsiteId === scope.selectedWebsiteId
        )
      })
    }
    const q = userSearch.trim().toLowerCase()
    if (q) {
      list = list.filter((u) => {
        const planName = String(parsePlanSetup(u.planSetup)?.planName || '')
        return [u.userName, u.id, u.userEmail, planName].some((v) => (v || '').toLowerCase().includes(q))
      })
    }
    return list.slice(0, 10)
  })

  let selectedUser = $derived(allUsers.find((u) => u.id === selectedUserId) || null)

  let scopedPlans = $derived.by(() =>
    allPlans.filter(
      (p) => scope.selectedWebsiteId === 'all' || !p.websiteId || p.websiteId === scope.selectedWebsiteId,
    ),
  )

  function parsePlanSetup(raw: unknown): Record<string, any> | null {
    if (!raw) return null
    if (typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, any>
    if (typeof raw === 'string') {
      try {
        const parsed = JSON.parse(raw)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, any>
      } catch {}
    }
    return null
  }

  let selectedUserPlanSetup = $derived(parsePlanSetup(selectedUser?.planSetup))

  let selectedPlan = $derived(allPlans.find((p) => p.id === selectedPlanId) || null)

  interface PlaygroundModelOption {
    id: string
    name: string
    alias: string
    providerId: string
    contextWindow: number
    rpmLimit?: number
    maxQueueReq?: number
    tokenLimit?: number
    usedTokens?: number
    remainingTokens?: number | null
    capabilities: string[]
  }

  let visibleModelOptions = $derived.by((): PlaygroundModelOption[] => {
    const byKey = new Map<string, CurationModelItem>()
    for (const cm of curationModels) {
      const full = `${cm.providerId}/${cm.originalModelId}`.toLowerCase()
      const pipeKey = `${cm.providerId}::${cm.originalModelId}`.toLowerCase()
      if (cm.id) byKey.set(String(cm.id).toLowerCase(), cm)
      byKey.set(pipeKey, cm)
      byKey.set(full, cm)
      byKey.set(cm.originalModelId.toLowerCase(), cm)
      if (cm.forShowModelId) byKey.set(cm.forShowModelId.toLowerCase(), cm)
      if (cm.forShowModelName) byKey.set(cm.forShowModelName.toLowerCase(), cm)
    }

    const toOption = (
      rawTarget: string,
      rule?: {
        modelName?: string
        rpmLimit?: number
        maxQueueReq?: number
        tokenLimit?: number
        usedTokens?: number
        remainingTokens?: number | null
      },
    ): PlaygroundModelOption => {
      const needle = rawTarget.trim().toLowerCase()
      const cm = byKey.get(needle) || byKey.get(needle.replace('/', '::')) || byKey.get(needle.replace('::', '/'))
      const id = cm ? ((cm.forShowModelName || '').trim() || cm.originalModelId) : (rule?.modelName || rawTarget)
      const name = cm
        ? (cm.forShowModelId || cm.forShowModelName || cm.originalModelName || cm.originalModelId)
        : rule?.modelName || (rawTarget.includes('/') ? rawTarget.slice(rawTarget.indexOf('/') + 1) : rawTarget)
      const contextWindow = cm ? Number(cm.forShowContextWindow || cm.originalContextWindow || 0) : 0
      const rawCaps = (cm as unknown as { capabilities?: string[] } | undefined)?.capabilities
      return {
        id,
        name,
        alias: cm?.forShowModelName || '',
        providerId: cm?.providerId || (rawTarget.includes('/') ? rawTarget.split('/')[0] : rawTarget.includes('::') ? rawTarget.split('::')[0] : ''),
        contextWindow,
        rpmLimit: rule?.rpmLimit,
        maxQueueReq: rule?.maxQueueReq,
        tokenLimit: rule?.tokenLimit,
        usedTokens: rule?.usedTokens,
        remainingTokens: rule?.remainingTokens,
        capabilities: inferModelCapabilities({ id, name, rawCaps }),
      }
    }

    // 1. Prefer purchased plan snapshot from `selectedUser.planSetup` when it matches the active plan
    const setupMatchesSelectedPlan =
      !selectedPlan ||
      !selectedUserPlanSetup?.planName ||
      String(selectedUserPlanSetup.planName).trim().toLowerCase() === selectedPlan.name.toLowerCase()
    const setupModels =
      setupMatchesSelectedPlan && Array.isArray(selectedUserPlanSetup?.assignedModels)
        ? selectedUserPlanSetup.assignedModels
        : []
    if (setupModels.length > 0) {
      const map = new Map<string, PlaygroundModelOption>()
      for (const r of setupModels) {
        const ref = String(r?.refidfrompipemodel || r?.selectedPipeModelId || r?.modelId || r?.model || r?.modelName || '').trim()
        if (!ref) continue
        const opt = toOption(ref, r)
        map.set(opt.id.toLowerCase(), opt)
      }
      if (map.size > 0) return Array.from(map.values())
    }

    // 2. Otherwise use the matched `plans` row
    if (selectedPlan) {
      const map = new Map<string, PlaygroundModelOption>()
      for (const r of selectedPlan.assignedModels ?? []) {
        const ref = String(r?.refidfrompipemodel || r?.selectedPipeModelId || r?.modelId || r?.model || r?.modelName || '').trim()
        if (!ref) continue
        const opt = toOption(ref, r)
        map.set(opt.id.toLowerCase(), opt)
      }
      for (const am of selectedPlan.allowedModels ?? []) {
        if (!am) continue
        const opt = toOption(am)
        if (!map.has(opt.id.toLowerCase())) {
          map.set(opt.id.toLowerCase(), opt)
        }
      }
      return Array.from(map.values())
    }

    // 3. Fallback to all active pipe models
    return curationModels
      .filter((m) => m.isActive !== false && m.isActive !== 0)
      .map((cm) => toOption(`${cm.providerId}::${cm.originalModelId}`))
  })

  let filteredModelOptions = $derived.by(() => {
    const q = modelSearch.trim().toLowerCase()
    if (!q) return visibleModelOptions
    return visibleModelOptions.filter((m) =>
      [m.name, m.id, m.alias, m.providerId].some((v) => (v || '').toLowerCase().includes(q)),
    )
  })

  let selectedModelMeta = $derived(
    visibleModelOptions.find((m) => m.id === model || m.alias === model) || null,
  )

  let modelSummaryLine = $derived.by(() => {
    if (!selectedModelMeta) return ''
    const parts = [
      selectedModelMeta.name,
      selectedModelMeta.id,
      selectedModelMeta.contextWindow > 0 ? `${fmtTokens(selectedModelMeta.contextWindow)} ctx` : 'N/A ctx',
      ...selectedModelMeta.capabilities.map(
        (c) => CAPABILITIES.find((x) => x.id === c)?.label || c,
      ),
    ]
    return parts.join(', ')
  })

  function resolveUserPlanId(u: ResellerUser): string {
    const setup = parsePlanSetup(u.planSetup)
    const setupId = String(setup?.planId || '').trim().toLowerCase()
    const setupName = String(setup?.planName || '').trim().toLowerCase()
    const findPlan = (c: string) =>
      scopedPlans.find((p) => p.id.toLowerCase() === c || p.name.toLowerCase() === c) ||
      allPlans.find((p) => p.id.toLowerCase() === c || p.name.toLowerCase() === c)
    const idMatch = setupId ? findPlan(setupId) : undefined
    const nameMatch = setupName ? findPlan(setupName) : undefined
    if (nameMatch && (!idMatch || idMatch.id !== nameMatch.id)) {
      return nameMatch.id
    }
    if (idMatch) return idMatch.id
    return setup?.planId ? String(setup.planId) : ''
  }

  async function selectUser(u: ResellerUser) {
    if (keyLookupTimer) {
      clearTimeout(keyLookupTimer)
      keyLookupTimer = null
    }
    lookingUpUserByKey = false
    selectedUserId = u.id
    openMenu = null
    let userKeys = allApiKeys.filter((k) => k.userId === u.id)
    if (userKeys.length === 0) {
      const freshKeys = await api.getApiKeys().catch(() => null)
      if (Array.isArray(freshKeys)) {
        allApiKeys = freshKeys
        userKeys = freshKeys.filter((k) => k.userId === u.id)
      }
    }
    const activeKey = userKeys.find((k) => k.isActive) || userKeys[0]
    const revealed = activeKey?.id ? await api.revealApiKey(activeKey.id).catch(() => null) : null
    apiKey = revealed?.key || u.apiKey || ''
    saveKey()
    selectedPlanId = resolveUserPlanId(u)
    if (visibleModelOptions.length > 0 && !visibleModelOptions.some((m) => m.id === model)) {
      selectModelOption(visibleModelOptions[0])
    }
  }

  function handleApiKeyInput() {
    saveKey()
    if (keyLookupTimer) {
      clearTimeout(keyLookupTimer)
      keyLookupTimer = null
    }
    const trimmed = apiKey.trim()
    if (!trimmed) {
      lookingUpUserByKey = false
      return
    }
    lookingUpUserByKey = true
    keyLookupTimer = setTimeout(async () => {
      try {
        const matchedKey = await api.lookupApiKey(trimmed).catch(() => null)
        let matchedUser =
          (matchedKey?.userId ? allUsers.find((u) => u.id === matchedKey.userId) : undefined) ||
          allUsers.find((u) => u.apiKey === trimmed)
        if (!matchedUser) {
          const freshUsersRes = await api.getResellerUsers().catch(() => null)
          if (freshUsersRes?.users) {
            allUsers = freshUsersRes.users.slice().sort((a, b) => {
              const ta = Date.parse(a.createdAt || a.updatedAt || '') || 0
              const tb = Date.parse(b.createdAt || b.updatedAt || '') || 0
              return tb - ta
            })
            matchedUser =
              (matchedKey?.userId ? allUsers.find((u) => u.id === matchedKey.userId) : undefined) ||
              allUsers.find((u) => u.apiKey === trimmed)
          }
        }
        if (matchedUser) {
          selectedUserId = matchedUser.id
          selectedPlanId = resolveUserPlanId(matchedUser)
          if (visibleModelOptions.length > 0 && !visibleModelOptions.some((m) => m.id === model)) {
            selectModelOption(visibleModelOptions[0])
          }
        }
      } finally {
        lookingUpUserByKey = false
        keyLookupTimer = null
      }
    }, 1000)
  }

  function selectModelOption(opt: PlaygroundModelOption) {
    model = opt.id
    selectedCapabilities = opt.capabilities
    if (opt.capabilities.length > 0) {
      capability = opt.capabilities[0] as typeof capability
    }
    modelSearch = ''
    openMenu = null
  }

  let input = $state('')
  let messages = $state<ChatMessage[]>([])
  let expandedDebugIndices = $state<Record<number, boolean>>({})
  let activeDebugViewByIndex = $state<Record<number, DebugPerspective>>({})
  let activeUserTabByIndex = $state<Record<number, UserViewTabId>>({})
  let activeUpstreamTabByIndex = $state<Record<number, UpstreamViewTabId>>({})
  let activeResponsePerspectiveByIndex = $state<Record<number, ResponsePerspective>>({})
  let activeResponseTabByIndex = $state<Record<number, ResponseViewTabId>>({})

  const USER_VIEW_TABS: Array<{ id: UserViewTabId; label: string }> = [
    { id: 'request', label: 'Request & Payload' },
    { id: 'headers', label: 'Headers' },
  ]

  const UPSTREAM_VIEW_TABS: Array<{ id: UpstreamViewTabId; label: string }> = [
    { id: 'provider', label: 'Provider' },
    { id: 'headers', label: 'Headers' },
    { id: 'payload', label: 'Payload' },
  ]

  const RESPONSE_DEBUG_TABS: Array<{ id: ResponseViewTabId; label: string }> = [
    { id: 'full_response', label: 'Full Response' },
    { id: 'response_headers', label: 'Response Headers' },
  ]

  const UPSTREAM_RESPONSE_TABS: Array<{ id: ResponseViewTabId; label: string }> = [
    { id: 'upstream_response', label: 'Actual Response' },
    { id: 'upstream_headers', label: 'Upstream Headers' },
  ]

  function parseJsonHeader<T>(raw?: string): T | null {
    if (!raw) return null
    try {
      const parsed = JSON.parse(raw)
      return parsed && typeof parsed === 'object' ? (parsed as T) : null
    } catch {
      return null
    }
  }

  function formatSentViewJson(
    info: MessageDebugInfo,
    view: DebugPerspective,
    userTab: UserViewTabId,
    upstreamTab: UpstreamViewTabId,
  ): string {
    if (view === 'from_user') {
      return userTab === 'request'
        ? JSON.stringify(info.fromUser.request, null, 2)
        : JSON.stringify(info.fromUser.headers, null, 2)
    }
    if (view === 'bridge') {
      const p = info.toUpstream.provider
      return JSON.stringify(
        {
          requestedModel: p.modelId,
          displayName: p.modelName,
          routedProvider: p.currentProvider,
          upstreamModel: p.upstreamModel,
          connection: p.connection ?? null,
          nodeId: p.nodeId ?? null,
          timeoutMs: p.timeoutMs ?? null,
          proxy: p.proxy ?? { enabled: false },
          checks: p.checks ?? null,
        },
        null,
        2,
      )
    }
    if (upstreamTab === 'provider') {
      const {
        modelId: _mId,
        modelName: _mName,
        connection: _conn,
        nodeId: _nId,
        timeoutMs: _tMs,
        proxy: _proxy,
        checks: _checks,
        ...upstreamOnly
      } = info.toUpstream.provider
      return JSON.stringify(upstreamOnly, null, 2)
    }
    if (upstreamTab === 'headers') {
      return info.toUpstream.headers
        ? JSON.stringify(info.toUpstream.headers, null, 2)
        : '"Waiting for router upstream headers..."'
    }
    return info.toUpstream.payload
      ? JSON.stringify(info.toUpstream.payload, null, 2)
      : '"Waiting for router upstream payload..."'
  }

  function formatBridgeResponseJson(info: MessageDebugInfo): string {
    const p = info.toUpstream.provider
    return JSON.stringify(
      {
        provider: p.currentProvider,
        upstreamModel: p.upstreamModel,
        publicModel: p.modelId,
        displayName: p.modelName,
        status: p.status ?? null,
        latencyMs: p.latencyMs ?? null,
        connection: p.connection ?? null,
        nodeId: p.nodeId ?? null,
        proxy: p.proxy ?? { enabled: false },
        checks: p.checks ?? null,
        debugHeaders: info.responseHeaders ?? null,
      },
      null,
      2,
    )
  }

  const INTERNAL_DEBUG_RESPONSE_HEADERS = new Set([
    'x-jailbreak',
    'x-jailbreak-preset',
    'x-project-id',
    'x-project-system-message',
    'x-key-id',
    'x-provider',
    'x-upstream-config',
    'x-plan-rpm-limit',
    'x-plan-queue-limit',
    'x-cache',
  ])

  function stripInternalDebugHeaders(headers: Record<string, string> | null | undefined): Record<string, string> | null {
    if (!headers) return null
    const clean: Record<string, string> = {}
    for (const [k, v] of Object.entries(headers)) {
      if (!INTERNAL_DEBUG_RESPONSE_HEADERS.has(k.toLowerCase())) clean[k] = v
    }
    return clean
  }

  function formatResponseViewJson(info: MessageDebugInfo, tab: ResponseViewTabId): string {
    if (tab === 'upstream_headers') {
      return info.upstreamResponseHeaders
        ? JSON.stringify(info.upstreamResponseHeaders, null, 2)
        : '"No upstream response headers captured."'
    }
    if (tab === 'upstream_response') {
      const hasMeta = info.upstreamResponseMeta && Object.keys(info.upstreamResponseMeta).length > 0
      if (hasMeta) {
        return JSON.stringify(
          {
            ...info.upstreamResponseMeta,
            headers: info.upstreamResponseHeaders ?? null,
            body: info.actualResponse ?? null,
          },
          null,
          2,
        )
      }
      return info.actualResponse !== null && info.actualResponse !== undefined
        ? typeof info.actualResponse === 'string'
          ? info.actualResponse
          : JSON.stringify(info.actualResponse, null, 2)
        : '"Waiting for upstream response..."'
    }
    if (tab === 'response_headers') {
      return info.responseHeaders
        ? JSON.stringify(stripInternalDebugHeaders(info.responseHeaders), null, 2)
        : '"Waiting for response headers..."'
    }
    if (info.fullResponse !== null && info.fullResponse !== undefined) {
      if (typeof info.fullResponse === 'string') return info.fullResponse
      const cloned = { ...(info.fullResponse as Record<string, unknown>) }
      if (cloned.headers && typeof cloned.headers === 'object' && !Array.isArray(cloned.headers)) {
        cloned.headers = stripInternalDebugHeaders(cloned.headers as Record<string, string>)
      }
      return JSON.stringify(cloned, null, 2)
    }
    return '"Waiting for response..."'
  }
  let sending = $state(false)
  let elapsedMs = $state(0)
  let lastLatencyMs = $state<number | null>(null)

  let sessionUsage = $derived.by(() => {
    let input = 0
    let output = 0
    let cache = 0
    let total = 0
    let responses = 0
    for (const m of messages) {
      if (m.role === 'assistant' && !m.pending && !m.error) {
        responses += 1
        input += m.inputTokens ?? 0
        output += m.outputTokens ?? 0
        cache += m.cacheTokens ?? 0
        total += m.totalTokens ?? ((m.inputTokens ?? 0) + (m.outputTokens ?? 0))
      }
    }
    return { input, output, cache, total, responses }
  })

  let inspectTab = $state<'headers' | 'response' | 'request'>('headers')
  let lastStatus = $state<number | null>(null)
  let lastRequestDump = $state<string>('')
  let lastResponseDump = $state<string>('')
  let lastHeadersList = $state<Array<{ name: string; value: string }>>([])

  const INTERNAL_UPSTREAM_HEADERS = new Set([
    'x-provider',
    'x-upstream-url',
    'x-upstream-model',
    'x-upstream-headers',
    'x-upstream-payload',
  ])

  const userApiHeadersList = $derived(
    lastHeadersList.filter((h) => !INTERNAL_UPSTREAM_HEADERS.has(h.name.toLowerCase())),
  )

  function formatUserApiLogEntry(m: ChatMessage): string {
    if (m.debugInfo) {
      if (m.role === 'user') {
        return JSON.stringify(
          {
            method: m.debugInfo.fromUser.request.method,
            url: '/v1/chat/completions',
            headers: m.debugInfo.fromUser.headers,
            body: m.debugInfo.fromUser.request.payload,
          },
          null,
          2,
        )
      }
      return typeof m.debugInfo.fullResponse === 'string'
        ? m.debugInfo.fullResponse
        : JSON.stringify(m.debugInfo.fullResponse, null, 2)
    }
    return m.requestJson || m.errorJson || m.responseJson || ''
  }

  const canSend = $derived(!!model && input.trim().length > 0 && !sending)

  function saveKey() {
    try {
      localStorage.setItem('cheaprouter_key', apiKey.trim())
    } catch {
      // storage unavailable
    }
  }

  async function send() {
    const text = input.trim()
    if (!canSend || !text) return
    saveKey()
    const key = apiKey.trim()
    const history = messages.filter((m) => !m.pending && !m.error).map((m) => ({ role: m.role, content: m.content }))
    messages = [...messages, { role: 'user', content: text }, { role: 'assistant', content: '', pending: true }]
    input = ''
    sending = true
    elapsedMs = 0
    const started = performance.now()
    const timer = setInterval(() => {
      elapsedMs = Math.round(performance.now() - started)
    }, 100)

    const reqHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
    }
    if (key) reqHeaders.Authorization = `Bearer ${key}`

    const reqBody = {
      model,
      messages: [...history, { role: 'user', content: text }],
    }
    const fullUrl =
      typeof window !== 'undefined' ? `${window.location.origin}/v1/chat/completions` : '/v1/chat/completions'
    const modelName = selectedModelMeta?.name || model
    const maskedHeaders = {
      ...reqHeaders,
      ...(key ? { Authorization: `Bearer ${key.slice(0, 8)}••••${key.slice(-4)}` } : {}),
    }
    const currentProvider =
      selectedModelMeta?.providerId || (model.includes('/') ? model.split('/')[0] : '') || 'direct'

    const fromUserRequest = {
      timestamp: new Date().toISOString(),
      method: 'POST',
      url: fullUrl,
      path: '/v1/chat/completions',
      model,
      payload: reqBody,
    }
    const initialDebugInfo: MessageDebugInfo = {
      fromUser: {
        request: fromUserRequest,
        headers: maskedHeaders,
      },
      toUpstream: {
        provider: {
          currentProvider,
          modelId: model,
          modelName,
          upstreamModel: null,
          upstreamUrl: null,
          status: null,
          latencyMs: null,
        },
        headers: null,
        payload: null,
      },
      responseHeaders: null,
      fullResponse: null,
    }
    const requestDumpObj = {
      ...fromUserRequest,
      headers: maskedHeaders,
    }
    const userRequestJson = JSON.stringify(requestDumpObj, null, 2)
    lastRequestDump = JSON.stringify(
      {
        method: 'POST',
        url: '/v1/chat/completions',
        headers: maskedHeaders,
        body: reqBody,
      },
      null,
      2,
    )
    const userMsgIdx = messages.length - 2
    messages = messages.map((m, idx) =>
      idx === userMsgIdx && m.role === 'user'
        ? { ...m, requestJson: userRequestJson, debugInfo: initialDebugInfo }
        : m,
    )

    let errorPayload: unknown = null
    let rawResponseText = ''
    let responseHeadersObj: Record<string, string> = {}
    let responseStatusText = ''
    try {
      const res = await fetch('/v1/chat/completions', {
        method: 'POST',
        headers: {
          ...reqHeaders,
          'X-Gateway-Debug': '1',
          ...(scope.selectedWebsiteId !== 'all' ? { 'X-Project-Id': scope.selectedWebsiteId } : {}),
          ...(selectedUser?.id ? { 'X-User-Id': selectedUser.id } : {}),
        },
        body: JSON.stringify(reqBody),
      })
      lastStatus = res.status
      responseStatusText = res.statusText
      const hdrs: Array<{ name: string; value: string }> = []
      res.headers.forEach((value, name) => {
        hdrs.push({ name, value })
      })
      lastHeadersList = hdrs.sort((a, b) => a.name.localeCompare(b.name))
      responseHeadersObj = Object.fromEntries(lastHeadersList.map((h) => [h.name, h.value]))

      rawResponseText = await res.text().catch(() => '')
      let body: Record<string, unknown> | null = null
      try {
        body = rawResponseText ? (JSON.parse(rawResponseText) as Record<string, unknown>) : null
      } catch {
        body = null
      }
      errorPayload = body
      lastResponseDump = body ? JSON.stringify(body, null, 2) : rawResponseText
      const totalMs = Math.round(performance.now() - started)
      lastLatencyMs = totalMs

      const errObj = body?.error as { message?: string } | undefined
      if (!res.ok) throw new Error(errObj?.message || `HTTP ${res.status}`)
      const choices = body?.choices as Array<{ message?: { content?: string }; finish_reason?: string }> | undefined
      const reply: string = choices?.[0]?.message?.content ?? '(empty response)'
      const u = (body?.usage || {}) as {
        prompt_tokens?: number
        completion_tokens?: number
        total_tokens?: number
        input_tokens?: number
        output_tokens?: number
        cached_tokens?: number
        cache_read_input_tokens?: number
        prompt_tokens_details?: { cached_tokens?: number }
      }
      const inTok = Number(u.prompt_tokens ?? u.input_tokens ?? 0)
      const outTok = Number(u.completion_tokens ?? u.output_tokens ?? 0)
      const cacheTok = Number(u.prompt_tokens_details?.cached_tokens ?? u.cached_tokens ?? u.cache_read_input_tokens ?? 0)
      const totTok = Number(u.total_tokens ?? (inTok + outTok))
      const publicResponseHeadersObj = Object.fromEntries(
        Object.entries(responseHeadersObj).filter(([k]) => {
          const low = k.toLowerCase()
          return !low.startsWith('x-upstream-') && low !== 'x-provider'
        }),
      )
      if (publicResponseHeadersObj['x-model']) {
        publicResponseHeadersObj['x-model'] = model
      }
      const resolvedProvider = responseHeadersObj['x-provider'] || currentProvider
      const resolvedUpstreamUrl = responseHeadersObj['x-upstream-url'] || null
      const resolvedUpstreamModel = responseHeadersObj['x-upstream-model'] || null
      const resolvedUpstreamHeaders = parseJsonHeader<Record<string, string>>(
        responseHeadersObj['x-upstream-headers'],
      )
      const resolvedUpstreamPayload = parseJsonHeader<Record<string, unknown>>(
        responseHeadersObj['x-upstream-payload'],
      )
      const resolvedUpstreamConfig = parseJsonHeader<Record<string, unknown>>(
        responseHeadersObj['x-upstream-config'],
      )
      const resolvedUpstreamRespHeaders = parseJsonHeader<Record<string, string>>(
        responseHeadersObj['x-upstream-response-headers'],
      )
      const resolvedUpstreamRespMeta = parseJsonHeader<Record<string, unknown>>(
        responseHeadersObj['x-upstream-response-meta'],
      )
      const fullResponsePayload = {
        status: res.status,
        statusText: res.statusText,
        headers: publicResponseHeadersObj,
        body: body ?? rawResponseText,
      }
      const completedDebugInfo: MessageDebugInfo = {
        fromUser: {
          request: fromUserRequest,
          headers: maskedHeaders,
        },
        toUpstream: {
          provider: {
            currentProvider: resolvedProvider,
            modelId: String(body?.model || model),
            modelName,
            upstreamModel: resolvedUpstreamModel,
            upstreamUrl: resolvedUpstreamUrl,
            ...(resolvedUpstreamConfig || {}),
            status: res.status,
            latencyMs: totalMs,
          },
          headers: resolvedUpstreamHeaders,
          payload: resolvedUpstreamPayload,
        },
        responseHeaders: publicResponseHeadersObj,
        fullResponse: fullResponsePayload,
        upstreamResponseHeaders: resolvedUpstreamRespHeaders,
        upstreamResponseMeta: resolvedUpstreamRespMeta,
        actualResponse: body ?? rawResponseText,
      }
      const resolvedResponseJson = JSON.stringify(
        {
          ...fullResponsePayload,
          headers: responseHeadersObj,
        },
        null,
        2,
      )
      messages = messages.map((m, idx) =>
        m.pending
          ? {
              role: 'assistant' as const,
              content: reply,
              responseJson: resolvedResponseJson,
              debugInfo: completedDebugInfo,
              latencyMs: totalMs,
              model: String(body?.model || model),
              status: res.status,
              inputTokens: inTok,
              outputTokens: outTok,
              cacheTokens: cacheTok,
              totalTokens: totTok,
            }
          : idx === userMsgIdx && m.role === 'user'
            ? { ...m, debugInfo: completedDebugInfo }
            : m,
      )
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      const totalMs = Math.round(performance.now() - started)
      lastLatencyMs = totalMs
      const publicResponseHeadersObj = Object.fromEntries(
        Object.entries(responseHeadersObj).filter(([k]) => {
          const low = k.toLowerCase()
          return !low.startsWith('x-upstream-') && low !== 'x-provider'
        }),
      )
      if (publicResponseHeadersObj['x-model']) {
        publicResponseHeadersObj['x-model'] = model
      }
      const resolvedProvider = responseHeadersObj['x-provider'] || currentProvider
      const resolvedUpstreamUrl = responseHeadersObj['x-upstream-url'] || null
      const resolvedUpstreamModel = responseHeadersObj['x-upstream-model'] || null
      const resolvedUpstreamHeaders = parseJsonHeader<Record<string, string>>(
        responseHeadersObj['x-upstream-headers'],
      )
      const resolvedUpstreamPayload = parseJsonHeader<Record<string, unknown>>(
        responseHeadersObj['x-upstream-payload'],
      )
      const resolvedUpstreamConfig = parseJsonHeader<Record<string, unknown>>(
        responseHeadersObj['x-upstream-config'],
      )
      const resolvedUpstreamRespHeaders = parseJsonHeader<Record<string, string>>(
        responseHeadersObj['x-upstream-response-headers'],
      )
      const resolvedUpstreamRespMeta = parseJsonHeader<Record<string, unknown>>(
        responseHeadersObj['x-upstream-response-meta'],
      )
      const errorResponsePayload = {
        status: lastStatus ?? null,
        statusText: responseStatusText || null,
        headers: publicResponseHeadersObj,
        body: errorPayload ?? (rawResponseText || {
          error: {
            name: err instanceof Error ? err.name : 'Error',
            message: msg,
          },
        }),
      }
      const failedDebugInfo: MessageDebugInfo = {
        fromUser: {
          request: fromUserRequest,
          headers: maskedHeaders,
        },
        toUpstream: {
          provider: {
            currentProvider: resolvedProvider,
            modelId: model,
            modelName,
            upstreamModel: resolvedUpstreamModel,
            upstreamUrl: resolvedUpstreamUrl,
            ...(resolvedUpstreamConfig || {}),
            status: lastStatus ?? null,
            latencyMs: totalMs,
          },
          headers: resolvedUpstreamHeaders,
          payload: resolvedUpstreamPayload,
        },
        responseHeaders: Object.keys(publicResponseHeadersObj).length > 0 ? publicResponseHeadersObj : null,
        fullResponse: errorResponsePayload,
        upstreamResponseHeaders: resolvedUpstreamRespHeaders,
        upstreamResponseMeta: resolvedUpstreamRespMeta,
        actualResponse: errorPayload ?? rawResponseText ?? msg,
      }
      const resolvedErrorJson = JSON.stringify(
        {
          ...errorResponsePayload,
          headers: responseHeadersObj,
        },
        null,
        2,
      )
      messages = messages.map((m, idx) =>
        m.pending
          ? {
              role: 'assistant' as const,
              content: `Error: ${msg}`,
              error: true,
              errorJson: resolvedErrorJson,
              debugInfo: failedDebugInfo,
              latencyMs: totalMs,
              model,
              status: lastStatus ?? undefined,
            }
          : idx === userMsgIdx && m.role === 'user'
            ? { ...m, debugInfo: failedDebugInfo }
            : m,
      )
    } finally {
      clearInterval(timer)
      sending = false
    }
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void send()
    }
  }

  function clearChat() {
    messages = []
    expandedDebugIndices = {}
    activeDebugViewByIndex = {}
    activeUserTabByIndex = {}
    activeUpstreamTabByIndex = {}
    activeResponseTabByIndex = {}
    lastLatencyMs = null
    lastStatus = null
    lastRequestDump = ''
    lastResponseDump = ''
    lastHeadersList = []
  }
</script>

<div class="flex h-[calc(100vh-7rem)] min-w-0 flex-col gap-2.5 overflow-hidden lg:flex-row">
  <!-- Transcript & Request/Response Inspector (Left) -->
  <div class="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
    <div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[10px] border border-border bg-surface">
      <div class="flex items-center justify-between gap-2 border-b border-border-subtle px-2.5 py-1.5 lg:hidden">
        <div class="min-w-0 truncate text-xs text-text-muted">
          <span class="font-semibold text-text-main">{selectedUser?.userName || 'No user'}</span>
          <span class="mx-1">·</span>
          <span class="font-code text-[11px]">{selectedModelMeta?.name || model || 'No model'}</span>
        </div>
        <button
          type="button"
          onclick={() => (mobileSheetOpen = true)}
          class="inline-flex shrink-0 items-center gap-1 rounded-[8px] border border-border bg-surface-2 px-2.5 py-1 text-[11px] font-semibold text-text-main hover:border-brand-500/50 cursor-pointer"
        >
          <span class="material-symbols-outlined text-[14px]">tune</span>
          <span>Manage / Logs</span>
        </button>
      </div>
      <div class="min-w-0 flex-1 space-y-2 overflow-y-auto overflow-x-hidden p-2.5 custom-scrollbar">
        {#if messages.length === 0}
          <div class="flex h-full flex-col items-center justify-center gap-2 text-center">
            <span class="material-symbols-outlined text-[36px] text-text-subtle">forum</span>
            <p class="text-sm text-text-subtle">
              Select a user or plan, pick a model, and test live requests with full header &amp; response inspection.
            </p>
          </div>
        {:else}
          {#each messages as message, i (i)}
            <div class="flex min-w-0 w-full flex-col {message.role === 'user' ? 'items-end' : 'items-start'}">
              <div
                class="max-w-[85%] min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] rounded-[14px] px-4 py-2 text-sm leading-relaxed {message.role === 'user'
                  ? 'bg-brand-500/15 text-text-main'
                  : message.error
                    ? 'border border-red-500/30 bg-red-500/10 text-red-300'
                    : 'bg-surface-2 text-text-main'}"
              >{#if message.pending}<span class="animate-pulse text-text-muted">Thinking… {(elapsedMs / 1000).toFixed(1)}s</span>{:else}{message.content}{/if}</div>
              {#if message.role === 'user' && message.requestJson}
                <div class="mt-1 flex items-center gap-2 px-1">
                  <button
                    type="button"
                    onclick={() => (expandedDebugIndices = { ...expandedDebugIndices, [i]: !expandedDebugIndices[i] })}
                    class="inline-flex items-center gap-1 rounded border border-border bg-surface-2 px-2 py-0.5 font-code text-[10px] font-medium text-text-muted hover:text-text-main transition-colors cursor-pointer"
                  >
                    <span class="material-symbols-outlined text-[12px]">
                      {expandedDebugIndices[i] ? 'expand_less' : 'data_object'}
                    </span>
                    <span>{expandedDebugIndices[i] ? 'Hide Request JSON' : 'View Request JSON'}</span>
                  </button>
                </div>
                {#if expandedDebugIndices[i]}
                  {#if message.debugInfo}
                    {@const activeView = activeDebugViewByIndex[i] ?? 'from_user'}
                    {@const activeUserTab = activeUserTabByIndex[i] ?? 'request'}
                    {@const activeUpstreamTab = activeUpstreamTabByIndex[i] ?? 'provider'}
                    <div class="mt-1.5 w-full max-w-[85%] min-w-0 overflow-hidden rounded-[10px] border border-border bg-surface-2">
                      <div class="flex items-center justify-between gap-2 border-b border-border-subtle bg-surface px-2.5 py-2">
                        <div class="flex w-full items-center text-[10px] font-code">
                          <button
                            type="button"
                            onclick={() => (activeDebugViewByIndex = { ...activeDebugViewByIndex, [i]: 'from_user' })}
                            class="shrink-0 rounded-md border px-2.5 py-1 font-semibold transition-colors cursor-pointer {activeView === 'from_user'
                              ? 'border-brand-500 bg-brand-600 text-white shadow-sm'
                              : 'border-border bg-surface-2 text-text-muted hover:text-text-main'}"
                          >
                            From User API
                          </button>
                          <div class="flex items-center" aria-hidden="true">
                            <span class="h-px w-2.5 bg-zinc-500/60"></span>
                            <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-zinc-500/60 text-zinc-400">
                              <svg class="h-2.5 w-2.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M3 8h10M9 4l4 4-4 4" />
                              </svg>
                            </span>
                            <span class="h-px w-2.5 bg-zinc-500/60"></span>
                          </div>
                          <button
                            type="button"
                            onclick={() => (activeDebugViewByIndex = { ...activeDebugViewByIndex, [i]: 'bridge' })}
                            class="shrink-0 rounded-md border px-2.5 py-1 font-semibold transition-colors cursor-pointer {activeView === 'bridge'
                              ? 'border-brand-500 bg-brand-600 text-white shadow-sm'
                              : 'border-border bg-surface-2 text-text-muted hover:text-text-main'}"
                          >
                            Bridge
                          </button>
                          <div class="flex items-center" aria-hidden="true">
                            <span class="h-px w-2.5 bg-zinc-500/60"></span>
                            <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-zinc-500/60 text-zinc-400">
                              <svg class="h-2.5 w-2.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M3 8h10M9 4l4 4-4 4" />
                              </svg>
                            </span>
                            <span class="h-px w-2.5 bg-zinc-500/60"></span>
                          </div>
                          <button
                            type="button"
                            onclick={() => (activeDebugViewByIndex = { ...activeDebugViewByIndex, [i]: 'to_upstream' })}
                            class="shrink-0 rounded-md border px-2.5 py-1 font-semibold transition-colors cursor-pointer {activeView === 'to_upstream'
                              ? 'border-brand-500 bg-brand-600 text-white shadow-sm'
                              : 'border-border bg-surface-2 text-text-muted hover:text-text-main'}"
                          >
                            To Upstream Router
                          </button>
                        </div>
                      </div>
                      {#if activeView !== 'bridge'}
                      <div class="flex flex-wrap items-center gap-1 border-b border-border-subtle bg-surface/60 px-2 py-1">
                        {#if activeView === 'from_user'}
                          {#each USER_VIEW_TABS as tab (tab.id)}
                            <button
                              type="button"
                              onclick={() => (activeUserTabByIndex = { ...activeUserTabByIndex, [i]: tab.id })}
                              class="rounded-md px-2 py-0.5 font-code text-[10px] font-semibold transition-colors cursor-pointer {activeUserTab === tab.id
                                ? 'bg-brand-500/20 text-brand-400 border border-brand-500/40'
                                : 'text-text-muted hover:bg-surface-2 hover:text-text-main'}"
                            >
                              {tab.label}
                            </button>
                          {/each}
                        {:else}
                          {#each UPSTREAM_VIEW_TABS as tab (tab.id)}
                            <button
                              type="button"
                              onclick={() => (activeUpstreamTabByIndex = { ...activeUpstreamTabByIndex, [i]: tab.id })}
                              class="rounded-md px-2 py-0.5 font-code text-[10px] font-semibold transition-colors cursor-pointer {activeUpstreamTab === tab.id
                                ? 'bg-brand-500/20 text-brand-400 border border-brand-500/40'
                                : 'text-text-muted hover:bg-surface-2 hover:text-text-main'}"
                            >
                              {tab.label}
                            </button>
                          {/each}
                        {/if}
                      </div>
                      {/if}
                      <pre class="max-h-72 min-w-0 max-w-full overflow-x-auto overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] p-3 font-code text-[11px] leading-relaxed text-text-main custom-scrollbar">{formatSentViewJson(message.debugInfo, activeView, activeUserTab, activeUpstreamTab)}</pre>
                    </div>
                  {:else}
                    <pre class="mt-1.5 max-h-72 max-w-[85%] min-w-0 overflow-x-auto overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded-[10px] border border-border bg-surface-2 p-3 font-code text-[11px] leading-relaxed text-text-main custom-scrollbar">{message.requestJson}</pre>
                  {/if}
                {/if}
              {/if}
              {#if message.role === 'assistant' && !message.pending && message.latencyMs !== undefined}
                <div class="mt-1 px-1 font-code text-[10px] text-text-subtle flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  {#if message.model}
                    <span class="text-text-muted">{message.model}</span>
                  {/if}
                  <span class={message.error ? 'text-red-400' : 'text-emerald-400'}>
                    {(message.latencyMs / 1000).toFixed(2)}s
                  </span>
                  {#if !message.error}
                    <span>in: {message.inputTokens ?? 0}</span>
                    <span>out: {message.outputTokens ?? 0}</span>
                    <span>cache: {message.cacheTokens ?? 0}</span>
                    <span class="text-text-muted">total: {message.totalTokens ?? 0}</span>
                  {/if}
                  {#if message.status}
                    <span>HTTP {message.status}</span>
                  {/if}
                  {#if message.error && message.errorJson}
                    <button
                      type="button"
                      onclick={() => (expandedDebugIndices = { ...expandedDebugIndices, [i]: !expandedDebugIndices[i] })}
                      class="inline-flex items-center gap-1 rounded border border-red-500/30 bg-red-500/10 px-1.5 py-0.5 text-[10px] font-medium text-red-300 hover:bg-red-500/20 transition-colors cursor-pointer"
                    >
                      <span class="material-symbols-outlined text-[12px]">
                        {expandedDebugIndices[i] ? 'expand_less' : 'data_object'}
                      </span>
                      <span>{expandedDebugIndices[i] ? 'Hide Error JSON' : 'View Error JSON'}</span>
                    </button>
                  {:else if !message.error && message.responseJson}
                    <button
                      type="button"
                      onclick={() => (expandedDebugIndices = { ...expandedDebugIndices, [i]: !expandedDebugIndices[i] })}
                      class="inline-flex items-center gap-1 rounded border border-border bg-surface-2 px-1.5 py-0.5 text-[10px] font-medium text-text-muted hover:text-text-main transition-colors cursor-pointer"
                    >
                      <span class="material-symbols-outlined text-[12px]">
                        {expandedDebugIndices[i] ? 'expand_less' : 'data_object'}
                      </span>
                      <span>{expandedDebugIndices[i] ? 'Hide Response JSON' : 'View Response JSON'}</span>
                    </button>
                  {/if}
                </div>
                {#if (message.error && message.errorJson || !message.error && message.responseJson) && expandedDebugIndices[i]}
                  {#if message.debugInfo}
                    {@const respPerspective = activeResponsePerspectiveByIndex[i] ?? 'from_upstream'}
                    {@const activeTab = activeResponseTabByIndex[i] ?? (respPerspective === 'from_upstream' ? 'upstream_response' : 'full_response')}
                    <div class="mt-1.5 w-full max-w-[85%] min-w-0 overflow-hidden rounded-[10px] border {message.error ? 'border-red-500/30' : 'border-border'} bg-surface-2">
                      <div class="flex items-center justify-between gap-2 border-b border-border-subtle bg-surface px-2.5 py-2">
                        <div class="flex w-full items-center text-[10px] font-code">
                          <button
                            type="button"
                            onclick={() => {
                              activeResponsePerspectiveByIndex = { ...activeResponsePerspectiveByIndex, [i]: 'from_upstream' }
                              activeResponseTabByIndex = { ...activeResponseTabByIndex, [i]: 'upstream_response' }
                            }}
                            class="shrink-0 rounded-md border px-2.5 py-1 font-semibold transition-colors cursor-pointer {respPerspective === 'from_upstream'
                              ? 'border-brand-500 bg-brand-600 text-white shadow-sm'
                              : 'border-border bg-surface-2 text-text-muted hover:text-text-main'}"
                          >
                            From Upstream
                          </button>
                          <div class="flex items-center" aria-hidden="true">
                            <span class="h-px w-2.5 bg-zinc-500/60"></span>
                            <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-zinc-500/60 text-zinc-400">
                              <svg class="h-2.5 w-2.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M3 8h10M9 4l4 4-4 4" />
                              </svg>
                            </span>
                            <span class="h-px w-2.5 bg-zinc-500/60"></span>
                          </div>
                          <button
                            type="button"
                            onclick={() => {
                              activeResponsePerspectiveByIndex = { ...activeResponsePerspectiveByIndex, [i]: 'bridge' }
                            }}
                            class="shrink-0 rounded-md border px-2.5 py-1 font-semibold transition-colors cursor-pointer {respPerspective === 'bridge'
                              ? 'border-brand-500 bg-brand-600 text-white shadow-sm'
                              : 'border-border bg-surface-2 text-text-muted hover:text-text-main'}"
                          >
                            Bridge
                          </button>
                          <div class="flex items-center" aria-hidden="true">
                            <span class="h-px w-2.5 bg-zinc-500/60"></span>
                            <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-zinc-500/60 text-zinc-400">
                              <svg class="h-2.5 w-2.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M3 8h10M9 4l4 4-4 4" />
                              </svg>
                            </span>
                            <span class="h-px w-2.5 bg-zinc-500/60"></span>
                          </div>
                          <button
                            type="button"
                            onclick={() => {
                              activeResponsePerspectiveByIndex = { ...activeResponsePerspectiveByIndex, [i]: 'to_user' }
                              activeResponseTabByIndex = { ...activeResponseTabByIndex, [i]: 'full_response' }
                            }}
                            class="shrink-0 rounded-md border px-2.5 py-1 font-semibold transition-colors cursor-pointer {respPerspective === 'to_user'
                              ? 'border-brand-500 bg-brand-600 text-white shadow-sm'
                              : 'border-border bg-surface-2 text-text-muted hover:text-text-main'}"
                          >
                            To User API
                          </button>
                        </div>
                      </div>
                      {#if respPerspective !== 'bridge'}
                      <div class="flex flex-wrap items-center gap-1 border-b border-border-subtle bg-surface/60 px-2 py-1">
                        {#each (respPerspective === 'from_upstream' ? UPSTREAM_RESPONSE_TABS : RESPONSE_DEBUG_TABS) as tab (tab.id)}
                          <button
                            type="button"
                            onclick={() => (activeResponseTabByIndex = { ...activeResponseTabByIndex, [i]: tab.id })}
                            class="rounded-md px-2 py-0.5 font-code text-[10px] font-semibold transition-colors cursor-pointer {activeTab === tab.id
                              ? 'bg-brand-500/20 text-brand-400 border border-brand-500/40'
                              : 'text-text-muted hover:bg-surface-2 hover:text-text-main'}"
                          >
                            {tab.label}
                          </button>
                        {/each}
                      </div>
                      {/if}
                      <pre class="max-h-72 min-w-0 max-w-full overflow-x-auto overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] p-3 font-code text-[11px] leading-relaxed {message.error && respPerspective !== 'bridge' && (activeTab === 'full_response' || activeTab === 'upstream_response') ? 'text-red-200' : 'text-text-main'} custom-scrollbar">{respPerspective === 'bridge' ? formatBridgeResponseJson(message.debugInfo) : formatResponseViewJson(message.debugInfo, activeTab)}</pre>
                    </div>
                  {:else if message.error && message.errorJson}
                    <pre class="mt-1.5 max-h-72 max-w-[85%] min-w-0 overflow-x-auto overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded-[10px] border border-red-500/30 bg-surface-2 p-3 font-code text-[11px] leading-relaxed text-red-200 custom-scrollbar">{message.errorJson}</pre>
                  {:else}
                    <pre class="mt-1.5 max-h-72 max-w-[85%] min-w-0 overflow-x-auto overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded-[10px] border border-border bg-surface-2 p-3 font-code text-[11px] leading-relaxed text-text-main custom-scrollbar">{message.responseJson}</pre>
                  {/if}
                {/if}
              {/if}
            </div>
          {/each}
        {/if}
      </div>
      <div class="border-t border-border-subtle p-2">
        <div class="flex items-end gap-1.5">
          <textarea
            bind:value={input}
            onkeydown={onKeydown}
            rows="2"
            placeholder="Type a prompt… (Enter to send, Shift+Enter for a new line)"
            class="max-h-48 min-h-[2.75rem] flex-1 resize-y rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-sm text-text-main placeholder:text-text-subtle focus:outline-none focus:ring-1 focus:ring-brand-500/20"
          ></textarea>
          <button
            type="button"
            onclick={() => void send()}
            disabled={!canSend}
            class="inline-flex h-11 items-center gap-1.5 rounded-[10px] bg-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-40 cursor-pointer"
          >
            {sending ? 'Sending…' : 'Send'}
            <span class="material-symbols-outlined text-[18px]">send</span>
          </button>
        </div>
      </div>
    </div>
  </div>

  <!-- Mobile backdrop for 90% sheet -->
  {#if mobileSheetOpen}
    <button
      type="button"
      aria-label="Close panel"
      onclick={() => (mobileSheetOpen = false)}
      class="fixed inset-0 z-40 bg-black/60 backdrop-blur-[1px] lg:hidden"
    ></button>
  {/if}

  <!-- Right Sidebar Controls & Logs (90% sheet on mobile, compact sidebar on desktop) -->
  <aside
    class="{mobileSheetOpen
      ? 'fixed inset-x-0 bottom-0 z-50 flex h-[90dvh] flex-col rounded-t-[16px] shadow-[var(--shadow-elev)]'
      : 'hidden'} w-full shrink-0 space-y-2.5 overflow-y-auto border border-border bg-surface p-2.5 custom-scrollbar lg:static lg:flex lg:h-auto lg:w-[547px] lg:flex-col lg:rounded-[10px]"
  >
    <div class="flex items-center justify-between gap-2 lg:hidden">
      <span class="text-[11px] font-semibold uppercase tracking-wide text-text-muted">Playground Panel</span>
      <button
        type="button"
        onclick={() => (mobileSheetOpen = false)}
        class="inline-flex items-center gap-1 rounded-[8px] border border-border bg-surface-2 px-2 py-1 text-[11px] font-semibold text-text-muted hover:text-text-main cursor-pointer"
      >
        <span class="material-symbols-outlined text-[14px]">close</span>
        <span>Close</span>
      </button>
    </div>
    <div class="grid grid-cols-2 rounded-[10px] border border-border bg-surface-2 p-0.5">
      <button
        type="button"
        onclick={() => (rightTab = 'manage')}
        class="w-full rounded-[8px] px-3 py-1.5 text-center text-xs font-semibold transition-colors cursor-pointer {rightTab === 'manage'
          ? 'bg-primary text-white shadow-sm'
          : 'text-text-muted hover:text-text-main'}"
      >
        Manage
      </button>
      <button
        type="button"
        onclick={() => (rightTab = 'logs')}
        class="w-full rounded-[8px] px-3 py-1.5 text-center text-xs font-semibold transition-colors cursor-pointer {rightTab === 'logs'
          ? 'bg-primary text-white shadow-sm'
          : 'text-text-muted hover:text-text-main'}"
      >
        Logs
      </button>
    </div>

    {#if rightTab === 'manage'}
    <!-- User Selector (Latest 10 + Search) -->
    <div class="relative space-y-1.5">
      <div class="flex items-center justify-between gap-2">
        <span class="block text-[10px] font-semibold uppercase tracking-wide text-text-subtle">
          User (Latest 10)
        </span>
        <button
          type="button"
          onclick={() => void loadPlaygroundData()}
          disabled={loadingData}
          class="text-[10px] font-semibold text-brand-400 hover:underline cursor-pointer disabled:opacity-50"
        >
          {loadingData ? 'Syncing…' : 'Refresh'}
        </button>
      </div>
      <button
        type="button"
        onclick={() => {
          const next = openMenu === 'user' ? null : 'user'
          openMenu = next
          if (next === 'user') {
            void Promise.all([
              api.getResellerUsers().catch(() => null),
              api.getApiKeys().catch(() => null),
            ]).then(([uRes, kRes]) => {
              if (uRes?.users) {
                allUsers = uRes.users.slice().sort((a, b) => {
                  const ta = Date.parse(a.createdAt || a.updatedAt || '') || 0
                  const tb = Date.parse(b.createdAt || b.updatedAt || '') || 0
                  return tb - ta
                })
              }
              if (Array.isArray(kRes)) allApiKeys = kRes
            })
          }
        }}
        class="flex w-full items-center justify-between gap-2 rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-left text-xs text-text-main transition-colors hover:border-brand-500/50 cursor-pointer"
      >
        <span class="truncate font-medium">
          {selectedUser ? `${selectedUser.userName || selectedUser.id} (${String(parsePlanSetup(selectedUser.planSetup)?.planName || 'Free')})` : 'Select user (auto-fills key)…'}
        </span>
        <span class="material-symbols-outlined text-[16px] text-text-muted transition-transform {openMenu === 'user' ? 'rotate-180' : ''}">expand_more</span>
      </button>
      {#if openMenu === 'user'}
        <div class="absolute z-30 mt-1 w-full rounded-[10px] border border-border bg-surface-2 p-1.5 shadow-[var(--shadow-elev)] space-y-1.5">
          <input
            type="text"
            bind:value={userSearch}
            placeholder="Search latest 10 users..."
            class="w-full rounded-[8px] border border-border bg-surface px-2.5 py-1.5 text-xs text-text-main placeholder:text-text-subtle outline-none"
          />
          <div class="max-h-52 overflow-y-auto space-y-0.5">
            {#if filteredNewestUsers.length === 0}
              <div class="px-2.5 py-2 text-[11px] text-text-subtle">No matching users found</div>
            {:else}
              {#each filteredNewestUsers as u (u.id)}
                <button
                  type="button"
                  onclick={() => selectUser(u)}
                  class="flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer {selectedUserId === u.id ? 'bg-brand-500/15 font-semibold text-brand-400' : 'text-text-main hover:bg-surface-3'}"
                >
                  <div class="min-w-0">
                    <div class="truncate">{u.userName || u.id}</div>
                    <div class="truncate text-[10px] text-text-subtle font-code">{u.id} · {String(parsePlanSetup(u.planSetup)?.planName || 'Free')}</div>
                  </div>
                  {#if selectedUserId === u.id}<span class="material-symbols-outlined text-[15px] shrink-0">check</span>{/if}
                </button>
              {/each}
            {/if}
          </div>
        </div>
      {/if}
    </div>

    <!-- Client API Key -->
    <label class="block space-y-1.5">
      <div class="flex items-center justify-between gap-2">
        <span class="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-text-subtle">
          <span>Client API key</span>
          {#if lookingUpUserByKey}
            <span class="inline-flex items-center gap-1 text-brand-400 normal-case font-normal">
              <span class="h-2.5 w-2.5 animate-spin rounded-full border border-brand-400 border-t-transparent"></span>
              <span>Finding user…</span>
            </span>
          {/if}
        </span>
        <button
          type="button"
          onclick={() => (showApiKey = !showApiKey)}
          class="text-[10px] font-semibold text-text-muted hover:text-text-main cursor-pointer"
        >
          {showApiKey ? 'Hide' : 'Show'}
        </button>
      </div>
      <div class="relative">
        <input
          type={showApiKey ? 'text' : 'password'}
          bind:value={apiKey}
          oninput={handleApiKeyInput}
          onchange={saveKey}
          placeholder="cr-... or paste any API key"
          autocomplete="off"
          class="w-full rounded-[10px] border border-border bg-surface-2 px-3 py-2 {lookingUpUserByKey ? 'pr-8' : ''} font-code text-xs text-text-main placeholder:text-text-subtle focus:outline-none focus:ring-1 focus:ring-brand-500/20"
        />
        {#if lookingUpUserByKey}
          <span
            aria-label="Searching user for API key"
            class="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 animate-spin rounded-full border-2 border-brand-400 border-t-transparent"
          ></span>
        {/if}
      </div>
    </label>

    <!-- User's Assigned Plan (Static text) -->
    <div class="flex items-center justify-between gap-2 px-0.5 text-xs">
      <span class="text-[10px] font-semibold uppercase tracking-wide text-text-subtle">Assigned Plan</span>
      <span class="font-semibold text-text-main">
        {selectedPlan?.name || String(parsePlanSetup(selectedUser?.planSetup)?.planName || '—')}
      </span>
    </div>

    <!-- AI Model Selector -->
    <div class="relative space-y-1.5">
      <div class="flex items-center justify-between gap-2">
        <span class="text-[10px] font-semibold uppercase tracking-wide text-text-subtle">
          AI Model ({visibleModelOptions.length})
        </span>
        <button
          type="button"
          onclick={() => void loadPlaygroundData()}
          disabled={loadingData}
          class="text-[10px] font-semibold text-brand-400 hover:underline cursor-pointer disabled:opacity-50"
        >
          {loadingData ? 'Reloading…' : 'Reload'}
        </button>
      </div>
      <button
        type="button"
        onclick={() => (openMenu = openMenu === 'model' ? null : 'model')}
        class="flex w-full items-center justify-between gap-2 rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-left text-xs text-text-main transition-colors hover:border-brand-500/50 cursor-pointer"
      >
        <span class="truncate font-medium">
          {selectedModelMeta ? `${selectedModelMeta.name} (${selectedModelMeta.id})` : (model || 'Select model…')}
        </span>
        <span class="material-symbols-outlined text-[16px] text-text-muted transition-transform {openMenu === 'model' ? 'rotate-180' : ''}">expand_more</span>
      </button>

      {#if modelSummaryLine}
        <p class="text-[11px] text-text-muted leading-snug break-words">
          {modelSummaryLine}
        </p>
      {/if}

      {#if openMenu === 'model'}
        <div class="absolute z-30 mt-1 w-full rounded-[10px] border border-border bg-surface-2 p-1.5 shadow-[var(--shadow-elev)] space-y-1.5">
          {#if visibleModelOptions.length === 0}
            <div class="space-y-1.5 p-1">
              <p class="text-[11px] text-text-subtle">No models found in this plan. Enter a model ID:</p>
              <input
                type="text"
                bind:value={model}
                placeholder="provider/model-id"
                class="w-full rounded-[8px] border border-border bg-surface px-2.5 py-1.5 font-code text-xs text-text-main placeholder:text-text-subtle outline-none"
              />
            </div>
          {:else}
            <input
              type="text"
              bind:value={modelSearch}
              placeholder="Search models..."
              class="w-full rounded-[8px] border border-border bg-surface px-2.5 py-1.5 text-xs text-text-main placeholder:text-text-subtle outline-none"
            />
            <div class="max-h-52 overflow-y-auto space-y-0.5">
              {#if filteredModelOptions.length === 0}
                <div class="px-2.5 py-2 text-[11px] text-text-subtle">No matching models found</div>
              {:else}
                {#each filteredModelOptions as m (m.id)}
                  <button
                    type="button"
                    onclick={() => selectModelOption(m)}
                    class="flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer {model === m.id ? 'bg-brand-500/15 font-semibold text-brand-400' : 'text-text-main hover:bg-surface-3'}"
                  >
                    <div class="min-w-0">
                      <div class="truncate font-medium">{m.name}</div>
                      <div class="truncate text-[10px] text-text-subtle font-code">
                        {m.id}{m.contextWindow > 0 ? ` · ${fmtTokens(m.contextWindow)}` : ''}
                      </div>
                    </div>
                    {#if model === m.id}<span class="material-symbols-outlined text-[15px] shrink-0">check</span>{/if}
                  </button>
                {/each}
              {/if}
            </div>
          {/if}
        </div>
      {/if}
    </div>

    <!-- Capabilities (auto-selected from chosen model) -->
    <div class="space-y-1">
      <span class="block text-[10px] font-semibold uppercase tracking-wide text-text-subtle">Capabilities</span>
      <div class="grid grid-cols-2 gap-1">
        {#each CAPABILITIES as cap (cap.id)}
          {@const active = selectedCapabilities.includes(cap.id)}
          <button
            type="button"
            onclick={() => {
              capability = cap.id
              selectedCapabilities = active
                ? selectedCapabilities.filter((c) => c !== cap.id)
                : [...selectedCapabilities, cap.id]
            }}
            class="flex items-center gap-1 rounded-full border px-2 py-1 text-left text-[11px] font-medium transition-colors cursor-pointer {active
              ? 'border-brand-500 bg-brand-500/15 text-brand-400'
              : 'border-border bg-surface-2 text-text-muted hover:border-border-subtle hover:text-text-main'}"
          >
            <span class="material-symbols-outlined text-[13px]">{cap.icon}</span>
            <span class="truncate">{cap.label}</span>
          </button>
        {/each}
      </div>
    </div>

    <!-- Session Usage Summary -->
    <div class="rounded-[10px] border border-border-subtle bg-surface-2/60 p-2 space-y-1.5">
      <div class="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-text-muted">
        <span>Usage Summary</span>
        {#if lastLatencyMs !== null}
          <span class="font-code text-emerald-400">{(lastLatencyMs / 1000).toFixed(2)}s</span>
        {/if}
      </div>
      <div class="grid grid-cols-2 gap-1 font-code text-[11px]">
        <div class="rounded-md border border-border-subtle bg-surface px-2 py-1">
          <div class="text-[9px] text-text-subtle uppercase">Input</div>
          <div class="font-semibold text-text-main">{sessionUsage.input.toLocaleString()}</div>
        </div>
        <div class="rounded-md border border-border-subtle bg-surface px-2 py-1">
          <div class="text-[9px] text-text-subtle uppercase">Output</div>
          <div class="font-semibold text-text-main">{sessionUsage.output.toLocaleString()}</div>
        </div>
        <div class="rounded-md border border-border-subtle bg-surface px-2 py-1">
          <div class="text-[9px] text-text-subtle uppercase">Cache</div>
          <div class="font-semibold text-emerald-400">{sessionUsage.cache.toLocaleString()}</div>
        </div>
        <div class="rounded-md border border-border-subtle bg-surface px-2 py-1">
          <div class="text-[9px] text-text-subtle uppercase">Total</div>
          <div class="font-semibold text-brand-400">{sessionUsage.total.toLocaleString()}</div>
        </div>
      </div>
      <div class="flex items-center justify-between border-t border-border-subtle pt-1.5 font-code text-[10px] text-text-muted">
        <span>Context Window</span>
        <span class="text-text-main">
          {selectedModelMeta && selectedModelMeta.contextWindow > 0 ? fmtTokens(selectedModelMeta.contextWindow) : 'N/A'}
        </span>
      </div>
    </div>

    {#if messages.length > 0 || lastRequestDump}
      <button type="button" onclick={clearChat} class="text-[11px] font-semibold text-text-muted underline underline-offset-2 hover:text-text-main cursor-pointer">
        Clear conversation
      </button>
    {/if}
    {:else}
      <div class="space-y-2">
        <div class="flex items-center gap-1.5 rounded-md border border-border-subtle bg-surface-2/40 px-2 py-1 text-[10px] text-text-subtle">
          <span class="material-symbols-outlined text-[13px] text-brand-400 shrink-0">info</span>
          <span>How users interact via API (logs here) — shows client request &amp; response without upstream internals.</span>
        </div>
        {#if lastRequestDump || lastResponseDump || userApiHeadersList.length > 0}
          <div class="space-y-1.5 rounded-[10px] border border-border-subtle bg-surface-2/60 p-2">
            <div class="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-text-muted">
              <span>Latest Exchange</span>
              <div class="flex items-center gap-1.5 font-code">
                {#if lastStatus !== null}
                  <span class="rounded px-1.5 py-0.5 font-semibold {lastStatus < 400 ? 'bg-emerald-500/15 text-emerald-400' : 'bg-red-500/15 text-red-400'}">HTTP {lastStatus}</span>
                {/if}
                {#if lastLatencyMs !== null}
                  <span class="text-text-main">{(lastLatencyMs / 1000).toFixed(2)}s ({lastLatencyMs} ms)</span>
                {/if}
              </div>
            </div>
            <div class="inline-flex w-full rounded-lg border border-border bg-surface p-0.5 text-[10px]">
              <button
                type="button"
                onclick={() => (inspectTab = 'headers')}
                class="flex-1 rounded-md px-2 py-1 font-semibold cursor-pointer {inspectTab === 'headers' ? 'bg-brand-600 text-white' : 'text-text-muted hover:text-text-main'}"
              >
                Response Headers ({userApiHeadersList.length})
              </button>
              <button
                type="button"
                onclick={() => (inspectTab = 'response')}
                class="flex-1 rounded-md px-2 py-1 font-semibold cursor-pointer {inspectTab === 'response' ? 'bg-brand-600 text-white' : 'text-text-muted hover:text-text-main'}"
              >
                Full Response
              </button>
              <button
                type="button"
                onclick={() => (inspectTab = 'request')}
                class="flex-1 rounded-md px-2 py-1 font-semibold cursor-pointer {inspectTab === 'request' ? 'bg-brand-600 text-white' : 'text-text-muted hover:text-text-main'}"
              >
                Full Request
              </button>
            </div>
            <div class="max-h-72 overflow-y-auto font-code text-[11px] leading-relaxed custom-scrollbar">
              {#if inspectTab === 'headers'}
                {#if userApiHeadersList.length === 0}
                  <p class="text-text-subtle">(no response headers)</p>
                {:else}
                  <div class="space-y-1">
                    {#each userApiHeadersList as h (h.name)}
                      <div class="flex items-start justify-between gap-2 border-b border-border-subtle/50 pb-1 last:border-0">
                        <span class="shrink-0 text-brand-400">{h.name}</span>
                        <span class="break-all text-right text-text-main">{h.value}</span>
                      </div>
                    {/each}
                  </div>
                {/if}
              {:else if inspectTab === 'response'}
                <pre class="whitespace-pre-wrap break-all text-text-main">{lastResponseDump || '(empty)'}</pre>
              {:else}
                <pre class="whitespace-pre-wrap break-all text-text-main">{lastRequestDump || '(empty)'}</pre>
              {/if}
            </div>
          </div>
        {:else}
          <div class="rounded-[10px] border border-dashed border-border p-6 text-center text-xs text-text-subtle">
            No logs yet. Send a message in the playground to inspect request, response, and header logs here.
          </div>
        {/if}

        {#if messages.some((m) => m.requestJson || m.responseJson || m.errorJson)}
          <div class="space-y-2">
            <span class="block text-[10px] font-semibold uppercase tracking-wide text-text-subtle">
              Conversation Logs
            </span>
            <div class="space-y-1.5">
              {#each messages as m, idx (idx)}
                {#if m.requestJson || m.responseJson || m.errorJson}
                  <div class="rounded-[10px] border border-border-subtle bg-surface-2/50 p-2.5 space-y-1.5">
                    <div class="flex items-center justify-between text-[10px] font-code">
                      <span class="font-semibold {m.role === 'user' ? 'text-brand-400' : m.error ? 'text-red-400' : 'text-emerald-400'}">
                        {m.role === 'user' ? 'REQUEST' : m.error ? 'ERROR' : 'RESPONSE'}
                      </span>
                      <span class="text-text-subtle">
                        {m.status ? `HTTP ${m.status}` : ''}{m.latencyMs !== undefined ? ` · ${(m.latencyMs / 1000).toFixed(2)}s` : ''}
                      </span>
                    </div>
                    <pre class="max-h-40 overflow-y-auto whitespace-pre-wrap break-words font-code text-[10px] leading-relaxed text-text-main custom-scrollbar">{formatUserApiLogEntry(m)}</pre>
                  </div>
                {/if}
              {/each}
            </div>
          </div>
        {/if}
      </div>
    {/if}
  </aside>
</div>
