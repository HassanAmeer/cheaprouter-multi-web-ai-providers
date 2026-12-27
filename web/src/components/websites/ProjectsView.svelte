<script lang="ts">
  import { onMount } from 'svelte'
  import { getWebsiteScope } from '../../lib/websiteScope.svelte'
  import { api, type CurationModelItem, type ModelLimitPolicy, type ResellerUser } from '../../api/client'
  import AddWebsiteModal from './AddWebsiteModal.svelte'
  import ProjectAnalyticsPanel from './ProjectAnalyticsPanel.svelte'
  import ProjectPlansSection from './ProjectPlansSection.svelte'
  import { Globe, Plus, Trash2, Pencil, Check, X, ArrowRight, Loader2, ShieldAlert, Save, AlertCircle, ChevronLeft, ChevronRight } from 'lucide-svelte'
  import { getIconPath } from '../connections/types'
  import { PROVIDER_CATALOG, loadProviderCatalog } from '../../lib/providers'
  import { getModelsByProviderId } from '../../lib/models'
  import { notifications } from '../../lib/notifications'
  import { getDefaultTestButtonMessage } from '../../lib/testMessage'
  import type { ActiveTab } from '../../lib/router'
  import Skeleton from '../../lib/ui/Skeleton.svelte'

  interface ConnectionItem {
    provider?: string
    isActive?: boolean | number
  }

  interface Props {
    navigate?: (tab: ActiveTab) => void
    connections?: ConnectionItem[]
  }

  let { navigate, connections = [] }: Props = $props()

  const scope = getWebsiteScope()
  let projectsRowEl = $state<HTMLDivElement | null>(null)

  function scrollProjects(dir: 'left' | 'right') {
    projectsRowEl?.scrollBy({ left: dir === 'left' ? -424 : 424, behavior: 'smooth' })
  }
  let selectedProject = $derived(
    scope.selectedWebsiteId !== 'all'
      ? scope.websites.find((w) => w.id === scope.selectedWebsiteId) ?? null
      : null
  )

  let selectedProviderIdsForProject = $derived(
    selectedProject ? getSelectedProviders(selectedProject.id) : []
  )

  let selectedProviderModelsForProject = $derived(
    selectedProject
      ? selectedProviderIdsForProject.flatMap((pid) => {
          const providerModels = getProviderModels(pid)
          const metaById = new Map(providerModels.map((m) => [m.id, m]))
          return getSelectedModelsForProvider(selectedProject.id, pid).map((modelId) => {
            const meta = metaById.get(modelId)
            return {
              providerId: pid,
              modelId,
              name: meta?.name || modelId,
              contextWindow: meta?.contextWindow || 0,
            }
          })
        })
      : []
  )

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

  function getBrandedErrorMessage(code: ErrorStatusCode): string {
    const brand = (selectedProject?.projectName || selectedProject?.userName || '').trim() || 'CheapRouter'
    return ERROR_STATUS_DEFAULTS[code].message.replaceAll('CheapRouter', brand)
  }

  const EXHAUSTION_LABELS: Record<'error' | 'fallback', string> = {
    error: 'Return Error',
    fallback: 'Silent Fallback',
  }

  interface DraftLimitPolicy {
    id: string
    totalTokenPool: number
    rpmLimit: number
    resetWindow: 'lifetime' | 'monthly' | 'weekly' | 'daily'
    onExhaustion: 'error' | 'fallback'
    fallbackTarget: string
    customErrorMessage: string
    customErrorStatus?: string
    customErrorMessages?: Record<string, string>
  }

  let projectLimits = $state<ModelLimitPolicy[]>([])
  let limitDrafts = $state<Record<string, DraftLimitPolicy>>({})
  let openGlobalDropdown = $state<'exhaustion' | 'errorStatus' | null>(null)
  let globalExhaustionDropdownEl: HTMLDivElement | undefined = $state()
  let globalErrorStatusDropdownEl: HTMLDivElement | undefined = $state()
  let globalOnExhaustion = $state<'error' | 'fallback'>('error')
  let globalErrorStatus = $state<ErrorStatusCode>('429')
  let globalCustomError = $state('')
  let globalFallbackTarget = $state('')
  let applyingGlobalExhaustion = $state(false)
  let globalExhaustionStatus = $state<{ text: string; kind: 'ok' | 'err' } | null>(null)

  let customProvidersAllowed = $state(true)
  let togglingCustomProviders = $state(false)

  interface ProjectSystemMessageConfig {
    enabled: boolean
    message: string
  }
  let projectSystemMessages = $state<Record<string, ProjectSystemMessageConfig>>({})
  let savingSystemMessage = $state(false)
  let systemMessageStatus = $state<{ text: string; kind: 'ok' | 'err' } | null>(null)

  let projectExpiredMessages = $state<Record<string, string>>({})
  let savingExpiredMessage = $state(false)
  let expiredMessageStatus = $state<{ text: string; kind: 'ok' | 'err' } | null>(null)

  function getProjectExpiredMessage(projectId: string): string {
    if (projectId in projectExpiredMessages) return projectExpiredMessages[projectId]
    const proj = selectedProject?.id === projectId ? (selectedProject as unknown as Record<string, unknown>) : undefined
    return typeof proj?.planExpiredMsg === 'string' ? proj.planExpiredMsg : ''
  }

  async function saveProjectExpiredMessage(projectId: string) {
    savingExpiredMessage = true
    const message = getProjectExpiredMessage(projectId)
    try {
      await api.updateSettings({ [`projectPlanExpiredMessage_${projectId}`]: { message } })
      expiredMessageStatus = { text: 'Plan expired message saved', kind: 'ok' }
    } catch {
      expiredMessageStatus = { text: 'Failed to save plan expired message', kind: 'err' }
    } finally {
      savingExpiredMessage = false
      setTimeout(() => {
        expiredMessageStatus = null
      }, 3000)
    }
  }

  function showSystemMessageStatus(text: string, kind: 'ok' | 'err' = 'ok') {
    systemMessageStatus = { text, kind }
    setTimeout(() => {
      if (systemMessageStatus?.text === text) {
        systemMessageStatus = null
      }
    }, 3000)
  }

  function getProjectSystemMessage(projectId: string): ProjectSystemMessageConfig {
    if (projectSystemMessages[projectId]) return projectSystemMessages[projectId]
    if (typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(`cheaprouter_project_system_message_${projectId}`)
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<ProjectSystemMessageConfig>
          return {
            enabled: Boolean(parsed.enabled),
            message: typeof parsed.message === 'string' ? parsed.message : '',
          }
        }
      } catch {
        // ignore
      }
    }
    return { enabled: false, message: '' }
  }

  async function persistProjectSystemMessage(projectId: string, next: ProjectSystemMessageConfig) {
    projectSystemMessages = { ...projectSystemMessages, [projectId]: next }
    try {
      localStorage.setItem(`cheaprouter_project_system_message_${projectId}`, JSON.stringify(next))
    } catch {
      // ignore
    }
    savingSystemMessage = true
    try {
      await api.updateSettings({ [`projectSystemMessage_${projectId}`]: next })
      showSystemMessageStatus(
        next.enabled
          ? 'System message saved and active for API calls.'
          : 'System message disabled — will not be sent with API calls.',
      )
    } catch (err) {
      showSystemMessageStatus(err instanceof Error ? err.message : 'Failed to save system message', 'err')
    } finally {
      savingSystemMessage = false
    }
  }

  function updateProjectSystemMessageDraft(projectId: string, message: string) {
    const cur = getProjectSystemMessage(projectId)
    projectSystemMessages = {
      ...projectSystemMessages,
      [projectId]: { ...cur, message },
    }
  }

  function toggleProjectSystemMessage(projectId: string) {
    const cur = getProjectSystemMessage(projectId)
    void persistProjectSystemMessage(projectId, { ...cur, enabled: !cur.enabled })
  }

  function saveProjectSystemMessage(projectId: string) {
    const cur = getProjectSystemMessage(projectId)
    void persistProjectSystemMessage(projectId, { enabled: cur.enabled, message: cur.message.trim() })
  }

  function showGlobalStatus(text: string, kind: 'ok' | 'err' = 'ok') {
    globalExhaustionStatus = { text, kind }
    setTimeout(() => {
      if (globalExhaustionStatus?.text === text) {
        globalExhaustionStatus = null
      }
    }, 3000)
  }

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
    window.addEventListener('mousedown', handleOutside)
    window.addEventListener('keydown', handleEsc)
    return () => {
      window.removeEventListener('mousedown', handleOutside)
      window.removeEventListener('keydown', handleEsc)
    }
  })

  $effect(() => {
    const projectId = selectedProject?.id
    if (!projectId) {
      projectLimits = []
      return
    }
    let cancelled = false
    globalExhaustionStatus = null
    openGlobalDropdown = null
    api
      .getLimits(projectId)
      .then((res) => {
        if (cancelled) return
        const limitsList = Array.isArray(res?.limits) ? res.limits : []
        projectLimits = limitsList
        if (limitsList.length > 0) {
          const first = limitsList[0]
          globalOnExhaustion = first.onExhaustion || 'error'
          const savedCode = (first.customErrorStatus || '').trim() as ErrorStatusCode
          const savedMsg = first.customErrorMessage?.trim() || ''
          const matchedCode =
            savedCode && savedCode in ERROR_STATUS_DEFAULTS
              ? savedCode
              : (Object.keys(ERROR_STATUS_DEFAULTS) as ErrorStatusCode[]).find((code) => savedMsg.startsWith(code))
          globalErrorStatus = matchedCode || '429'
          globalCustomError = first.customErrorMessages?.[globalErrorStatus] ?? savedMsg
          globalFallbackTarget = first.fallbackTarget || ''
        } else {
          globalOnExhaustion = 'error'
          globalErrorStatus = '429'
          globalCustomError = ''
          globalFallbackTarget = ''
        }
      })
      .catch(() => {
        if (cancelled) return
        projectLimits = []
      })
    return () => {
      cancelled = true
    }
  })

  $effect(() => {
    const limitByKey = new Map<string, ModelLimitPolicy>()
    for (const lim of projectLimits) {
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
    for (const m of curationModels) {
      const k = `${m.providerId}::${m.originalModelId}`
      const matchedLim =
        m.providerId === 'combo'
          ? limitByKey.get(`combo::${m.originalModelId.toLowerCase()}`)
          : limitByKey.get(`model::${m.providerId.toLowerCase()}/${m.originalModelId.toLowerCase()}`) ||
            limitByKey.get(`model-raw::${m.originalModelId.toLowerCase()}`) ||
            (m.forShowModelName ? limitByKey.get(`model-raw::${m.forShowModelName.toLowerCase()}`) : undefined)
      nextLimitDrafts[k] = {
        id: matchedLim?.id || '',
        totalTokenPool: matchedLim?.totalTokenPool || 0,
        rpmLimit: matchedLim?.rpmLimit || 0,
        resetWindow: matchedLim?.resetWindow || 'lifetime',
        onExhaustion: matchedLim?.onExhaustion || 'error',
        fallbackTarget: matchedLim?.fallbackTarget || '',
        customErrorMessage: matchedLim?.customErrorMessage?.trim() || '',
        customErrorStatus: matchedLim?.customErrorStatus,
        customErrorMessages: matchedLim?.customErrorMessages,
      }
    }
    limitDrafts = nextLimitDrafts
  })

  async function applyGlobalExhaustion() {
    if (!selectedProject || curationModels.length === 0) return
    if (globalOnExhaustion === 'fallback' && !globalFallbackTarget.trim()) {
      showGlobalStatus('Enter a Fallback Target model or combo ID', 'err')
      return
    }
    applyingGlobalExhaustion = true
    const customMsg = globalCustomError.trim()
    const fallback = globalFallbackTarget.trim()
    try {
      const results = await Promise.all(
        curationModels.map((m) => {
          const key = `${m.providerId}::${m.originalModelId}`
          const draft = limitDrafts[key]
          const nextMap: Record<string, string> = { ...(draft?.customErrorMessages || {}) }
          if (customMsg) {
            nextMap[globalErrorStatus] = customMsg
          } else {
            delete nextMap[globalErrorStatus]
          }
          return api.saveLimit({
            ...(draft?.id && !draft.id.startsWith('pipe::') ? { id: draft.id } : {}),
            targetType: m.providerId === 'combo' ? 'combo' : 'model',
            targetId: m.providerId === 'combo' ? m.originalModelId : `${m.providerId}/${m.originalModelId}`,
            targetName: m.forShowModelId || m.originalModelName || m.originalModelId,
            providerId: m.providerId,
            totalTokenPool: Number(draft?.totalTokenPool) || 0,
            rpmLimit: Number(draft?.rpmLimit) || 0,
            resetWindow: draft?.resetWindow || 'lifetime',
            onExhaustion: globalOnExhaustion,
            fallbackTarget: fallback,
            customErrorMessage: customMsg,
            customErrorStatus: globalErrorStatus,
            customErrorMessages: nextMap,
            isActive: m.isActive,
            userId: selectedProject.id,
          })
        })
      )
      curationModels.forEach((m, idx) => {
        const key = `${m.providerId}::${m.originalModelId}`
        const draft = limitDrafts[key]
        if (draft) {
          draft.onExhaustion = globalOnExhaustion
          draft.fallbackTarget = fallback
          draft.customErrorMessage = customMsg
          draft.customErrorStatus = globalErrorStatus
          const nextMap: Record<string, string> = { ...(draft.customErrorMessages || {}) }
          if (customMsg) nextMap[globalErrorStatus] = customMsg
          else delete nextMap[globalErrorStatus]
          draft.customErrorMessages = nextMap
          if (results[idx]?.limit?.id) {
            draft.id = results[idx].limit.id
          }
        }
      })
      showGlobalStatus(`Updated On Exhaustion for ${curationModels.length} models`, 'ok')
    } catch (err) {
      showGlobalStatus(err instanceof Error ? err.message : 'Failed to update On Exhaustion', 'err')
    } finally {
      applyingGlobalExhaustion = false
    }
  }

  async function toggleGlobalCustomProviders() {
    if (togglingCustomProviders) return
    const prev = customProvidersAllowed
    const next = !prev
    customProvidersAllowed = next
    togglingCustomProviders = true
    try {
      await api.updateSettings({ customProvidersAllowed: next })
      notifications.success(next ? 'Custom providers allowed for users' : 'Custom providers disallowed for users')
    } catch (err) {
      customProvidersAllowed = prev
      notifications.error(err instanceof Error ? err.message : 'Failed to update custom provider setting')
    } finally {
      togglingCustomProviders = false
    }
  }
  let editingId = $state<string | null>(null)
  let editName = $state('')
  let isSaving = $state(false)
  let newTitle = $state('')
  let newLink = $state('')
  let isAdding = $state(false)
  let showInlineAdd = $state(false)
  let editingProject = $state<ResellerUser | null>(null)

  function parseWebsiteLink(raw: string): { host: string; origin: string } | null {
    let value = raw.trim()
    if (!value) return null
    if (!/^https?:\/\//i.test(value)) value = 'https://' + value
    try {
      const url = new URL(value)
      const host = url.hostname.replace(/^www\./, '')
      if (!host) return null
      return { host, origin: url.origin }
    } catch {
      return null
    }
  }

  async function handleInlineAdd() {
    const parsed = parseWebsiteLink(newLink)
    if (!parsed || isAdding) {
      if (!parsed) notifications.error('Enter a valid website link')
      return
    }
    isAdding = true
    const title = newTitle.trim() || parsed.host
    try {
      if (editingProject) {
        await api.updateResellerUser({
          ...editingProject,
          userName: title,
          projectName: title,
          userEmail: parsed.host,
          projectApiLink: `${parsed.origin.replace(/^https?:\/\//, '')}/v1`,
        })
        notifications.success(`Project "${title}" updated!`)
        await scope.loadWebsites()
      } else {
        const res = await api.createResellerUser({
          userName: title,
          projectName: title,
          userEmail: parsed.host,
          projectApiLink: `${parsed.origin.replace(/^https?:\/\//, '')}/v1`,
          planTier: 'pro',
          planSetup: JSON.stringify({
            allowedModels: '*',
            tokenBudget: 50_000_000,
            rpmLimit: 60,
          }),
          isBanned: false,
        })
        notifications.success(`Project "${title}" added!`)
        await scope.loadWebsites()
        if (res?.user?.id) scope.selectedWebsiteId = res.user.id
      }
      newTitle = ''
      newLink = ''
      editingProject = null
      showInlineAdd = false
    } catch (err) {
      notifications.error('Save failed: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      isAdding = false
    }
  }
  let projectProviders = $state<Record<string, string[]>>({})
  let projectModelsMap = $state<Record<string, Record<string, string[]>>>({})
  let managingProject = $state<ResellerUser | null>(null)
  let manageSheetTab = $state<'providers' | 'models'>('providers')
  let activeModelProviderId = $state<string | null>(null)
  let catalogProviders = $state<Array<{ id: string; name: string; category: string; ready?: boolean }>>([])
  let customNodes = $state<Array<{ id: string; prefix: string; name: string; modelIds?: string[] }>>([])
  let curationModels = $state<CurationModelItem[]>([])
  let fetchedConnections = $state<ConnectionItem[]>([])

  interface ModelTestResult {
    ok: boolean
    warning?: boolean
    latencyMs?: number
    response?: string
    error?: string
    testing?: boolean
  }

  function isAudioModelTarget(providerId: string, modelId: string): boolean {
    const p = String(providerId || '').toLowerCase()
    const m = String(modelId || '').toLowerCase()
    return (
      p === 'pokka' ||
      p === 'tinyasr' ||
      m.includes('spoken-tts') ||
      m.includes('tinyasr') ||
      m === 'tts-1' ||
      m.endsWith('/tts-1') ||
      /\b(tts|stt|whisper|transcribe)\b/.test(`${p} ${m}`)
    )
  }
  let modelTestResults = $state<Record<string, ModelTestResult>>({})
  let isTestingModels = $state(false)
  let copiedTestKey = $state<string | null>(null)

  async function copyTestOutput(e: MouseEvent, key: string, text: string) {
    e.stopPropagation()
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      copiedTestKey = key
      notifications.success('Copied to clipboard')
      setTimeout(() => {
        if (copiedTestKey === key) copiedTestKey = null
      }, 1500)
    } catch {
      notifications.error('Failed to copy')
    }
  }

  const effectiveConnections = $derived(connections.length > 0 ? connections : fetchedConnections)

  const connectedSet = $derived(
    new Set(
      effectiveConnections
        .filter((c) => c?.provider && c.isActive !== false && (c as { isActive?: unknown }).isActive !== 0)
        .map((c) => c.provider as string)
    )
  )

  const allProviders = $derived.by(() => {
    const items: Array<{ id: string; name: string; category: string }> = []
    const seen = new Set<string>()
    for (const n of customNodes) {
      const isConnected = connectedSet.has(n.id) || (n.prefix ? connectedSet.has(n.prefix) : false)
      const choiceId = n.prefix || n.id
      if (choiceId && isConnected && !seen.has(choiceId) && !seen.has(n.id)) {
        seen.add(choiceId)
        seen.add(n.id)
        items.push({ id: choiceId, name: n.name || choiceId, category: 'Custom Providers' })
      }
    }
    for (const p of catalogProviders) {
      if (p.id && (connectedSet.has(p.id) || p.ready) && !seen.has(p.id)) {
        seen.add(p.id)
        items.push(p)
      }
    }
    for (const pid of connectedSet) {
      if (!seen.has(pid)) {
        seen.add(pid)
        items.push({ id: pid, name: pid, category: 'Connected' })
      }
    }
    return items
  })

  const connectedProviders = $derived(allProviders.map((p) => p.id))

  const groupedProviders = $derived.by(() => {
    const groups: Record<string, Array<{ id: string; name: string }>> = {}
    for (const p of allProviders) {
      const cat = p.category || 'Other'
      if (!groups[cat]) groups[cat] = []
      groups[cat].push({ id: p.id, name: p.name })
    }
    return Object.entries(groups).sort(([a], [b]) => a.localeCompare(b))
  })

  function getSelectedProviders(projectId: string): string[] {
    if (projectProviders[projectId]) return projectProviders[projectId]
    if (typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(`cheaprouter_project_providers_${projectId}`)
        if (raw) {
          const parsed = JSON.parse(raw)
          if (Array.isArray(parsed)) return parsed
        }
      } catch {
        // ignore storage parse errors
      }
    }
    return []
  }

  function toggleProjectProvider(e: MouseEvent, projectId: string, providerId: string) {
    e.stopPropagation()
    const current = getSelectedProviders(projectId)
    const isSelected = current.includes(providerId)
    const next = isSelected
      ? current.filter((p) => p !== providerId)
      : [...current, providerId]
    projectProviders = { ...projectProviders, [projectId]: next }
    if (!isSelected) {
      activeModelProviderId = providerId
    } else if (activeModelProviderId === providerId) {
      activeModelProviderId = next.length > 0 ? next[0] : null
    }
    try {
      localStorage.setItem(`cheaprouter_project_providers_${projectId}`, JSON.stringify(next))
    } catch {
      // storage unavailable
    }
    void api.updateSettings({ [`projectProviders_${projectId}`]: next }).catch(() => null)
  }

  function getProviderModels(providerId: string): Array<{ id: string; name: string; contextWindow?: number }> {
    const pidLower = providerId.toLowerCase()
    const byId = new Map<string, { id: string; name: string; contextWindow?: number }>()

    const builtin = getModelsByProviderId(providerId)
    const builtinList = builtin.length > 0 || providerId === pidLower ? builtin : getModelsByProviderId(pidLower)
    for (const m of builtinList) {
      if (m?.id && !byId.has(m.id)) {
        byId.set(m.id, {
          id: m.id,
          name: m.name || m.id,
          contextWindow: Number(m.contextLength) || 0,
        })
      }
    }

    for (const n of customNodes) {
      if (n.id.toLowerCase() === pidLower || n.prefix.toLowerCase() === pidLower) {
        for (const mid of n.modelIds || []) {
          if (mid && !byId.has(mid)) {
            byId.set(mid, { id: mid, name: mid })
          }
        }
      }
    }

    for (const m of curationModels) {
      if (m.providerId?.toLowerCase() === pidLower && m.originalModelId) {
        const label = m.forShowModelId || m.originalModelName || m.originalModelId
        const prev = byId.get(m.originalModelId)
        byId.set(m.originalModelId, {
          id: m.originalModelId,
          name: label,
          contextWindow: Number(m.forShowContextWindow ?? m.originalContextWindow) || prev?.contextWindow || 0,
        })
      }
    }

    return Array.from(byId.values()).sort((a, b) => a.id.localeCompare(b.id))
  }

  function getProjectModelsMap(projectId: string): Record<string, string[]> {
    if (projectModelsMap[projectId]) return projectModelsMap[projectId]
    if (typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(`cheaprouter_project_models_${projectId}`)
        if (raw) {
          const parsed = JSON.parse(raw)
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed as Record<string, string[]>
          }
        }
      } catch {
        // ignore storage parse errors
      }
    }
    return {}
  }

  function getSelectedModelsForProvider(projectId: string, providerId: string): string[] {
    const map = getProjectModelsMap(projectId)
    const key = providerId.toLowerCase()
    if (Object.prototype.hasOwnProperty.call(map, key) && Array.isArray(map[key])) {
      return map[key]
    }
    return getProviderModels(providerId).map((m) => m.id)
  }

  function saveProjectModels(projectId: string, providerId: string, modelIds: string[]) {
    const currentMap = getProjectModelsMap(projectId)
    const nextMap = { ...currentMap, [providerId.toLowerCase()]: modelIds }
    projectModelsMap = { ...projectModelsMap, [projectId]: nextMap }
    try {
      localStorage.setItem(`cheaprouter_project_models_${projectId}`, JSON.stringify(nextMap))
    } catch {
      // storage unavailable
    }
    void api.updateSettings({ [`projectModels_${projectId}`]: nextMap }).catch(() => null)
  }

  function toggleProjectModel(projectId: string, providerId: string, modelId: string) {
    const current = getSelectedModelsForProvider(projectId, providerId)
    const next = current.includes(modelId)
      ? current.filter((id) => id !== modelId)
      : [...current, modelId]
    saveProjectModels(projectId, providerId, next)
  }

  function toggleSelectAllModels(projectId: string, providerId: string) {
    const allIds = getProviderModels(providerId).map((m) => m.id)
    const current = getSelectedModelsForProvider(projectId, providerId)
    const allSelected = allIds.length > 0 && allIds.every((id) => current.includes(id))
    saveProjectModels(projectId, providerId, allSelected ? [] : allIds)
  }

  async function testSelectedModels(projectId: string, providerId: string) {
    if (isTestingModels) return
    const selectedIds = getSelectedModelsForProvider(projectId, providerId)
    if (selectedIds.length === 0) return
    isTestingModels = true
    const pidLower = providerId.toLowerCase()
    const initial: Record<string, ModelTestResult> = { ...modelTestResults }
    for (const id of selectedIds) {
      initial[`${pidLower}/${id}`] = { ok: false, testing: true }
    }
    modelTestResults = initial

    try {
      const defaultTestMessage = getDefaultTestButtonMessage()
      const batchSize = 3
      for (let i = 0; i < selectedIds.length; i += batchSize) {
        if (!managingProject) break
        const batch = selectedIds.slice(i, i + batchSize)
        await Promise.all(
          batch.map(async (modelId) => {
            const key = `${pidLower}/${modelId}`
            if (isAudioModelTarget(providerId, modelId)) {
              const p = pidLower
              const loc =
                p === 'tinyasr' || /\b(stt|whisper|transcribe)\b/.test(`${p} ${modelId}`.toLowerCase())
                  ? 'Media Providers → Speech To Text'
                  : 'Media Providers → Text To Speech'
                  modelTestResults = {
                    ...modelTestResults,
                    [key]: {
                      ok: false,
                      warning: true,
                      response: `You can test this model in the original location where the provider is connected (${loc}) or in the Playground.`,
                      testing: false,
                    },
                  }
              return
            }
            const started = performance.now()
            try {
              const res = await api.testModel(`${providerId}/${modelId}`, undefined, defaultTestMessage)
              const latencyMs =
                typeof res?.latencyMs === 'number' ? res.latencyMs : Math.round(performance.now() - started)
              modelTestResults = {
                ...modelTestResults,
                [key]: {
                  ok: Boolean(res?.ok),
                  latencyMs,
                  response: res?.response || res?.raw || res?.note || undefined,
                  error: res?.error,
                  testing: false,
                },
              }
            } catch (err) {
              const latencyMs = Math.round(performance.now() - started)
              modelTestResults = {
                ...modelTestResults,
                [key]: {
                  ok: false,
                  latencyMs,
                  error: err instanceof Error ? err.message : String(err),
                  testing: false,
                },
              }
            }
          })
        )
      }
    } finally {
      isTestingModels = false
    }
  }

  onMount(() => {
    scope.loadWebsites()
    if (connections.length === 0) {
      api.getConnections().then((res) => {
        if (Array.isArray(res)) fetchedConnections = res
      }).catch(() => {})
    }
    api.getProviderNodes().then((nodes) => {
      if (Array.isArray(nodes)) {
        customNodes = nodes.map((n) => ({
          id: n.id,
          prefix: n.prefix || n.id,
          name: n.name || n.prefix || n.id,
          modelIds: Array.isArray(n.modelIds) ? n.modelIds : undefined,
        }))
      }
    }).catch(() => {})
    api.getModelCuration().then((res) => {
      if (Array.isArray(res?.models)) {
        curationModels = res.models
      }
    }).catch(() => ({ models: [], providers: [] }))
    api.getSettings().then((settings) => {
      const sObj = (settings as Record<string, unknown> | null) || {}
      const allowedSetting = sObj.customProvidersAllowed
      if (typeof allowedSetting === 'boolean') {
        customProvidersAllowed = allowedSetting
      }
      const nextProv: Record<string, string[]> = { ...projectProviders }
      const nextMod: Record<string, Record<string, string[]>> = { ...projectModelsMap }
      const nextSysMsg: Record<string, ProjectSystemMessageConfig> = { ...projectSystemMessages }
      let changedProv = false
      let changedMod = false
      let changedSysMsg = false
      for (const [k, v] of Object.entries(sObj)) {
        if (k.startsWith('projectProviders_') && Array.isArray(v)) {
          const pid = k.slice('projectProviders_'.length)
          nextProv[pid] = v.map((x) => String(x))
          changedProv = true
          try {
            localStorage.setItem(`cheaprouter_project_providers_${pid}`, JSON.stringify(nextProv[pid]))
          } catch {}
        } else if (k.startsWith('projectModels_') && v && typeof v === 'object' && !Array.isArray(v)) {
          const pid = k.slice('projectModels_'.length)
          nextMod[pid] = v as Record<string, string[]>
          changedMod = true
          try {
            localStorage.setItem(`cheaprouter_project_models_${pid}`, JSON.stringify(nextMod[pid]))
          } catch {}
        } else if (k.startsWith('projectSystemMessage_') && v && typeof v === 'object' && !Array.isArray(v)) {
          const pid = k.slice('projectSystemMessage_'.length)
          const rawCfg = v as Record<string, unknown>
          nextSysMsg[pid] = {
            enabled: Boolean(rawCfg.enabled),
            message: typeof rawCfg.message === 'string' ? rawCfg.message : '',
          }
          changedSysMsg = true
          try {
            localStorage.setItem(`cheaprouter_project_system_message_${pid}`, JSON.stringify(nextSysMsg[pid]))
          } catch {}
        }
      }
      if (changedProv) projectProviders = nextProv
      if (changedMod) projectModelsMap = nextMod
      if (changedSysMsg) projectSystemMessages = nextSysMsg
    }).catch(() => {})
    loadProviderCatalog().then(() => {
      catalogProviders = PROVIDER_CATALOG.map((p) => ({
        id: p.id,
        name: p.name || p.id,
        category: p.category || 'Built-in Providers',
        ready: Boolean(p.noAuth),
      }))
    }).catch(() => {})
  })

  function startEdit(e: MouseEvent, w: ResellerUser) {
    e.stopPropagation()
    editingProject = w
    newTitle = w.projectName || w.userName || ''
    newLink = w.projectApiLink || w.userEmail || ''
    showInlineAdd = true
  }

  function cancelEdit(e: MouseEvent) {
    e.stopPropagation()
    editingId = null
    editName = ''
  }

  async function saveEdit(e: MouseEvent, w: ResellerUser) {
    e.stopPropagation()
    const trimmed = editName.trim()
    if (!trimmed || isSaving) return
    isSaving = true
    try {
      await api.updateResellerUser({ ...w, userName: trimmed, projectName: trimmed })
      await scope.loadWebsites()
      editingId = null
    } catch (err) {
      console.error('Failed to rename project:', err)
    } finally {
      isSaving = false
    }
  }

  async function togglePause(e: MouseEvent, w: ResellerUser) {
    e.stopPropagation()
    try {
      await api.updateResellerUser({ ...w, isBanned: !w.isBanned })
      await scope.loadWebsites()
    } catch (err) {
      notifications.error('Update failed: ' + (err instanceof Error ? err.message : String(err)))
    }
  }

  async function handleDelete(e: MouseEvent, id: string) {
    e.stopPropagation()
    if (!confirm('Are you sure you want to delete this project?')) return
    try {
      await scope.removeWebsite(id)
    } catch (err) {
      console.error('Failed to delete project:', err)
    }
  }
</script>

<AddWebsiteModal
  isOpen={scope.isAddModalOpen}
  onClose={() => (scope.isAddModalOpen = false)}
  onSuccess={() => {
    scope.loadWebsites()
  }}
/>

<div class="space-y-6">
  <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
    <div>
      <h1 class="text-xl font-bold text-text-main flex items-center gap-2">
        <Globe class="w-5 h-5 text-primary" />
        <span>Projects</span>
      </h1>
      <p class="text-xs text-text-muted mt-1">
        Add, rename, or select a project to manage its endpoints, API keys, and analytics.
      </p>
    </div>
    <button
      type="button"
      onclick={() => (showInlineAdd = !showInlineAdd)}
      class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-primary text-white hover:bg-primary-hover transition-colors cursor-pointer shrink-0"
    >
      <Plus class="w-4 h-4" />
      <span>Add Project</span>
    </button>
  </div>

  {#if showInlineAdd}
    <div class="flex flex-wrap items-center gap-2.5 pb-4 border-b border-border-subtle">
      <input
        type="text"
        bind:value={newTitle}
        placeholder="Website Title"
        class="w-44 sm:w-56 rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs text-text-main placeholder:text-text-subtle focus:outline-none focus:ring-1 focus:ring-primary/20"
      />
      <input
        type="text"
        bind:value={newLink}
        onkeydown={(e) => e.key === 'Enter' && void handleInlineAdd()}
        placeholder="https://example.com"
        class="flex-1 min-w-[200px] rounded-lg border border-border bg-surface-2 px-3 py-2 font-code text-xs text-text-main placeholder:text-text-subtle focus:outline-none focus:ring-1 focus:ring-primary/20"
      />
      <button
        type="button"
        onclick={() => void handleInlineAdd()}
        disabled={isAdding || !newLink.trim()}
        class="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-primary text-white hover:bg-primary-hover transition-colors cursor-pointer disabled:opacity-50 shrink-0"
      >
        <Check class="w-3.5 h-3.5" />
        <span>{isAdding ? 'Adding…' : 'Save'}</span>
      </button>
      <button
        type="button"
        onclick={() => {
          showInlineAdd = false
          editingProject = null
          newTitle = ''
          newLink = ''
        }}
        class="px-3 py-2 rounded-lg text-xs font-medium text-text-muted hover:bg-surface-2 hover:text-text-main transition-colors cursor-pointer"
      >
        Cancel
      </button>
    </div>
  {/if}

  {#if scope.isLoading && scope.websites.length === 0}
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4" role="status" aria-label="Loading projects">
      {#each Array(3) as _}
        <div class="rounded-[14px] border border-border-subtle bg-surface p-4 flex flex-col justify-between gap-3">
          <div class="flex items-start justify-between gap-2">
            <div class="flex items-center gap-2.5 min-w-0 flex-1">
              <Skeleton class="size-9 shrink-0" rounded="sm" />
              <div class="min-w-0 flex-1 space-y-1.5">
                <div class="flex items-center gap-2">
                  <Skeleton class="h-4 w-28" rounded="sm" />
                  <Skeleton class="h-4 w-14" rounded="full" />
                </div>
                <Skeleton class="h-3 w-36" rounded="sm" />
              </div>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <Skeleton class="h-6 w-6" rounded="sm" />
              <Skeleton class="h-6 w-6" rounded="sm" />
            </div>
          </div>

          <div class="space-y-2 pt-2 border-t border-border-subtle/60">
            <div class="flex items-center justify-between">
              <Skeleton class="h-2.5 w-16" rounded="sm" />
              <Skeleton class="h-4 w-6" rounded="full" />
            </div>
            <div class="flex flex-wrap gap-1.5">
              <Skeleton class="h-5 w-16" rounded="full" />
              <Skeleton class="h-5 w-20" rounded="full" />
              <Skeleton class="h-5 w-14" rounded="full" />
            </div>
          </div>

          <div class="flex items-center justify-between pt-2 border-t border-border-subtle/60">
            <Skeleton class="h-3 w-20" rounded="sm" />
            <Skeleton class="h-6 w-16" rounded="sm" />
          </div>
        </div>
      {/each}
    </div>
  {:else if scope.websites.length === 0}
    <div class="rounded-2xl border border-dashed border-border bg-surface/50 p-10 text-center">
      <Globe class="w-8 h-8 text-text-subtle mx-auto mb-2" />
      <p class="text-sm font-medium text-text-main">No projects yet</p>
      <p class="text-xs text-text-muted mt-1 mb-4">Create your first project/website to get started.</p>
      <button
        type="button"
        onclick={() => (scope.isAddModalOpen = true)}
        class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-primary text-white hover:bg-primary-hover transition-colors cursor-pointer"
      >
        <Plus class="w-4 h-4" />
        <span>Add Project</span>
      </button>
    </div>
  {:else}
    <div class="space-y-0">
      <div class="flex items-center justify-end gap-1.5 mb-2">
        <button
          type="button"
          onclick={() => scrollProjects('left')}
          aria-label="Scroll projects left"
          title="Previous projects"
          class="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--proj-border)] bg-[var(--proj-bg)] text-text-muted hover:text-text-main cursor-pointer transition-colors"
        >
          <ChevronLeft class="w-4 h-4" />
        </button>
        <button
          type="button"
          onclick={() => scrollProjects('right')}
          aria-label="Scroll projects right"
          title="Next projects"
          class="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--proj-border)] bg-[var(--proj-bg)] text-text-muted hover:text-text-main cursor-pointer transition-colors"
        >
          <ChevronRight class="w-4 h-4" />
        </button>
      </div>
    <div
      bind:this={projectsRowEl}
      class="projects-row"
    >
      {#each scope.websites as w (w.id)}
        {@const isSelected = scope.selectedWebsiteId === w.id}
        <div
          data-project-id={w.id}
          class="project-card w-[360px] sm:w-[408px] shrink-0 px-3.5 py-2.5 flex flex-col justify-between gap-1.5 {isSelected
            ? 'beam project-card-selected'
            : 'project-card-unselected'} {w.isBanned ? 'paused' : ''}"
        >
          <button
            type="button"
            class="card-hit"
            aria-label={`Select project ${w.projectName || w.userName || w.userEmail || w.id}`}
            aria-pressed={isSelected}
            onclick={() => (scope.selectedWebsiteId = w.id)}
          ></button>
          <div class="flex items-start justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0 flex-1">
              <span
                class="size-8 rounded-lg flex items-center justify-center shrink-0 text-xs font-bold {w.isBanned
                  ? 'bg-red-500/15 text-red-400'
                  : 'bg-emerald-500/15 text-emerald-400'}"
              >
                {(w.projectName || w.userName || '').trim().charAt(0).toUpperCase() || '?'}
              </span>
              <div class="min-w-0 flex-1">
                {#if editingId === w.id}
                  <div class="flex items-center gap-1" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()} role="presentation">
                    <input
                      type="text"
                      bind:value={editName}
                      class="w-full px-2 py-1 text-xs rounded border border-primary bg-surface text-text-main focus:outline-none"
                    />
                    <button
                      type="button"
                      onclick={(e) => saveEdit(e, w)}
                      disabled={isSaving}
                      class="p-1 rounded text-emerald-400 hover:bg-emerald-500/15 cursor-pointer"
                      title="Save"
                    >
                      <Check class="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onclick={cancelEdit}
                      class="p-1 rounded text-text-muted hover:bg-surface-2 cursor-pointer"
                      title="Cancel"
                    >
                      <X class="w-3.5 h-3.5" />
                    </button>
                  </div>
                {:else}
                  <div class="flex items-center gap-2 relative z-[2]">
                    <p class="text-sm font-semibold text-text-main truncate">{w.projectName || w.userName || 'Unnamed Project'}</p>
                    <button
                      type="button"
                      onclick={(e) => void togglePause(e, w)}
                      title={w.isBanned ? 'Click to resume' : 'Click to pause'}
                      class="rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors cursor-pointer {w.isBanned
                        ? 'border-amber-500/25 bg-amber-500/10 text-amber-300/90 hover:bg-amber-500/20'
                        : 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300/90 hover:bg-emerald-500/20'}"
                    >
                      {w.isBanned ? 'Paused' : 'Active'}
                    </button>
                  </div>
                  <p class="text-[11px] text-text-muted truncate">{w.projectApiLink || (w.userEmail && !w.userEmail.includes('@') ? w.userEmail : '') || w.id}</p>
                {/if}
              </div>
            </div>

            {#if editingId !== w.id}
              <div class="flex items-center gap-0.5 shrink-0 relative z-[2]">
                <button
                  type="button"
                  onclick={(e) => startEdit(e, w)}
                  aria-label="Rename project"
                  title="Rename project"
                  class="inline-flex h-7 w-7 items-center justify-center rounded-md text-text-muted hover:text-text-main hover:bg-[var(--proj-bg-inner)] transition-colors cursor-pointer"
                >
                  <Pencil class="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onclick={(e) => handleDelete(e, w.id)}
                  aria-label="Delete project"
                  title="Delete project"
                  class="inline-flex h-7 w-7 items-center justify-center rounded-md text-text-muted hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                >
                  <Trash2 class="w-3.5 h-3.5" />
                </button>
              </div>
            {/if}
          </div>

          <!-- Connected Providers Multi-Chip Selector -->
          <div class="space-y-1 pt-1.5 border-t border-border-subtle/60">
            <div class="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-text-muted">
              <span>Providers</span>
              <span class="rounded-full border border-border bg-surface-3 px-2 py-0.5 font-code text-[10px] font-semibold text-text-main">
                {getSelectedProviders(w.id).length}
              </span>
            </div>
            {#if connectedProviders.length === 0}
              <p class="text-[11px] text-text-subtle">No connected providers</p>
            {:else}
              {@const selectedList = getSelectedProviders(w.id).filter((id) => connectedProviders.includes(id))}
              {#if selectedList.length === 0}
                <p class="text-[11px] text-text-subtle">No providers selected — click Providers</p>
              {:else}
                <div class="flex flex-wrap gap-1.5">
                  {#each selectedList.slice(0, 5) as pid (pid)}
                    <span
                      class="inline-flex items-center gap-1.5 rounded-full border border-brand-500/50 bg-brand-500/20 px-2.5 py-0.5 text-[11px] font-medium text-text-main"
                    >
                      <span class="relative flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm bg-surface-3 text-[8px] font-bold uppercase text-text-muted overflow-hidden">
                        <span>{pid.slice(0, 2)}</span>
                        <img
                          src={getIconPath(pid)}
                          alt=""
                          class="absolute inset-0 h-full w-full object-contain bg-surface-2"
                          onerror={(e) => ((e.currentTarget as HTMLImageElement).style.display = 'none')}
                        />
                      </span>
                      <span>{pid}</span>
                    </span>
                  {/each}
                  {#if selectedList.length > 5}
                    <span class="inline-flex items-center rounded-full border border-border bg-surface-2 px-2.5 py-0.5 text-[11px] font-medium text-text-muted">
                      +{selectedList.length - 5} more
                    </span>
                  {/if}
                </div>
              {/if}
            {/if}
          </div>

          <div class="flex items-center justify-between pt-1 border-t border-border-subtle/60 text-[11px]">
            <span class="text-text-muted">
              {isSelected ? 'Selected' : 'Click to open'}
            </span>
            <button
              type="button"
              onclick={(e) => {
                e.stopPropagation()
                scope.selectedWebsiteId = w.id
                navigate?.('keys')
              }}
              class="relative z-[2] inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium text-[#a855f7] hover:bg-[#a855f7]/10 transition-colors cursor-pointer"
            >
              <span>Open</span>
              <ArrowRight class="w-3 h-3" />
            </button>
          </div>

          {#if isSelected}
            {@const pipeBg = w.isBanned ? 'var(--proj-paused-bg)' : 'var(--proj-bg)'}
            {@const pipeStroke = w.isBanned ? 'var(--proj-paused-border)' : 'var(--proj-pipe-rail)'}
            <div class="pipe" aria-hidden="true">
              <div class="neck-fill" style="background: {pipeBg};"></div>
              <svg class="fillet fillet-tl" width="24" height="20" viewBox="0 -1.5 24 20">
                <path d="M0 -1.5 H24 V17.25 C24 7.31 13.26 -0.75 0 -0.75 Z" fill={pipeBg} />
              </svg>
              <svg class="fillet fillet-tr" width="24" height="20" viewBox="0 -1.5 24 20">
                <path d="M24 -1.5 H0 V17.25 C0 7.31 10.74 -0.75 24 -0.75 Z" fill={pipeBg} />
              </svg>
              <svg class="fillet fillet-bl" width="24" height="19.25" viewBox="0 0 24 19.25">
                <path d="M24 0 C24 9.94 13.26 18 0 18 L0 19.25 L24 19.25 Z" fill={pipeBg} />
              </svg>
              <svg class="fillet fillet-br" width="24" height="19.25" viewBox="0 0 24 19.25">
                <path d="M0 0 C0 9.94 10.74 18 24 18 L24 19.25 L0 19.25 Z" fill={pipeBg} />
              </svg>

              <!-- Continuous Left Pipe Border (top curve -> straight wall -> bottom curve) -->
              <svg class="pipe-rail pipe-rail-left" width="48" height="61.5" viewBox="0 -1.5 48 61.5">
                <defs>
                  <linearGradient id="pipeFlowLeft" gradientUnits="userSpaceOnUse" x1="0" y1="-60" x2="0" y2="0">
                    <stop offset="0%" stop-color="#3b2a66" />
                    <stop offset="35%" stop-color="#7c3aed" />
                    <stop offset="50%" stop-color="#e9d5ff" />
                    <stop offset="65%" stop-color="#a855f7" />
                    <stop offset="100%" stop-color="#3b2a66" />
                    <animate attributeName="y1" values="-60;60" dur="1.8s" repeatCount="indefinite" />
                    <animate attributeName="y2" values="0;120" dur="1.8s" repeatCount="indefinite" />
                  </linearGradient>
                </defs>
                <path
                  d="M12 -0.75 C25.26 -0.75 36 7.31 36 17.25 L36 40.75 C36 50.69 25.26 58.75 12 58.75"
                  fill="none"
                  stroke={pipeStroke}
                  stroke-width="1.5"
                  stroke-linecap="round"
                />
                {#if !w.isBanned}
                  <path
                    class="pipe-flow-stroke"
                    d="M12 -0.75 C25.26 -0.75 36 7.31 36 17.25 L36 40.75 C36 50.69 25.26 58.75 12 58.75"
                    fill="none"
                    stroke="url(#pipeFlowLeft)"
                    stroke-width="1.5"
                    stroke-linecap="round"
                  />
                {/if}
              </svg>

              <!-- Continuous Right Pipe Border (top curve -> straight wall -> bottom curve) -->
              <svg class="pipe-rail pipe-rail-right" width="48" height="61.5" viewBox="0 -1.5 48 61.5">
                <defs>
                  <linearGradient id="pipeFlowRight" gradientUnits="userSpaceOnUse" x1="0" y1="-60" x2="0" y2="0">
                    <stop offset="0%" stop-color="#3b2a66" />
                    <stop offset="35%" stop-color="#7c3aed" />
                    <stop offset="50%" stop-color="#e9d5ff" />
                    <stop offset="65%" stop-color="#a855f7" />
                    <stop offset="100%" stop-color="#3b2a66" />
                    <animate attributeName="y1" values="-60;60" dur="1.8s" repeatCount="indefinite" />
                    <animate attributeName="y2" values="0;120" dur="1.8s" repeatCount="indefinite" />
                  </linearGradient>
                </defs>
                <path
                  d="M36 -0.75 C22.74 -0.75 12 7.31 12 17.25 L12 40.75 C12 50.69 22.74 58.75 36 58.75"
                  fill="none"
                  stroke={pipeStroke}
                  stroke-width="1.5"
                  stroke-linecap="round"
                />
                {#if !w.isBanned}
                  <path
                    class="pipe-flow-stroke"
                    d="M36 -0.75 C22.74 -0.75 12 7.31 12 17.25 L12 40.75 C12 50.69 22.74 58.75 36 58.75"
                    fill="none"
                    stroke="url(#pipeFlowRight)"
                    stroke-width="1.5"
                    stroke-linecap="round"
                  />
                {/if}
              </svg>
            </div>
          {/if}
        </div>
      {/each}
    </div>

  {#if selectedProject}
    <div class="beam selected-panel {scope.websites[0]?.id === selectedProject.id ? 'first-selected' : ''} {selectedProject.isBanned ? 'paused' : ''} space-y-4">
      <div class="space-y-4">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="flex items-center gap-3 min-w-0">
          <span
            class="size-10 rounded-xl flex items-center justify-center shrink-0 text-sm font-bold {selectedProject.isBanned
              ? 'bg-red-500/15 text-red-400'
              : 'bg-emerald-500/15 text-emerald-400'}"
          >
            {(selectedProject.projectName || selectedProject.userName || '').trim().charAt(0).toUpperCase() || '?'}
          </span>
          <div class="min-w-0">
            <h2 class="text-base font-bold text-text-main truncate">
              {selectedProject.projectName || selectedProject.userName || 'Unnamed Project'}
            </h2>
            <p class="text-xs text-text-muted truncate mt-0.5">
              {selectedProject.projectApiLink || (selectedProject.userEmail && !selectedProject.userEmail.includes('@') ? selectedProject.userEmail : '') || selectedProject.id}
            </p>
          </div>
        </div>
        <div class="flex items-center gap-3 shrink-0">
          <div class="inline-flex items-center gap-2 rounded-lg border border-border-subtle bg-surface-2/60 px-2.5 py-1.5">
            <span class="text-xs font-medium {selectedProject.isBanned ? 'text-amber-300' : 'text-text-main'}">
              {selectedProject.isBanned ? 'Paused' : 'Active'}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={!selectedProject.isBanned}
              onclick={(e) => void togglePause(e, selectedProject)}
              title={selectedProject.isBanned ? 'Project is paused — click to resume' : 'Project is active — click to pause'}
              class="relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 {!selectedProject.isBanned ? 'bg-emerald-500' : 'bg-zinc-700'}"
            >
              <span
                class="pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition duration-200 {!selectedProject.isBanned ? 'translate-x-4' : 'translate-x-0'}"
              ></span>
            </button>
          </div>
          <button
            type="button"
            onclick={() => {
              managingProject = selectedProject
              manageSheetTab = 'providers'
              const sel = getSelectedProviders(selectedProject.id)
              activeModelProviderId = sel.length > 0 ? sel[0] : null
            }}
            class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-primary text-white hover:bg-primary-hover transition-colors cursor-pointer"
          >
            <span>Providers</span>
            <ArrowRight class="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <!-- On Exhaustion Section -->
      <div class="space-y-2.5">
        <div class="flex flex-col md:flex-row items-stretch md:items-center gap-2.5 rounded-xl border border-[var(--proj-border)] bg-[var(--proj-bg-inner)] p-3">
          <div class="flex items-center gap-2 shrink-0 text-xs font-semibold text-text-main">
            <ShieldAlert class="w-4 h-4 text-red-400 shrink-0" />
            <span>On Exhaustion</span>
          </div>

          <div bind:this={globalExhaustionDropdownEl} class="relative shrink-0">
            <button
              type="button"
              aria-haspopup="listbox"
              aria-expanded={openGlobalDropdown === 'exhaustion'}
              onclick={() => (openGlobalDropdown = openGlobalDropdown === 'exhaustion' ? null : 'exhaustion')}
              class="h-9 w-full md:w-44 inline-flex items-center justify-between gap-2 rounded-lg border {openGlobalDropdown === 'exhaustion' ? 'border-primary/60 bg-surface-2' : 'border-border bg-surface-1 hover:bg-surface-2/80'} px-3 text-xs font-medium text-text-main transition-colors cursor-pointer"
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
                class="absolute left-0 top-full z-[90] mt-1.5 min-w-[200px] rounded-xl border border-border bg-surface/95 backdrop-blur-xl p-1 shadow-2xl"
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
                    class="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer {active ? 'bg-purple-500/15 text-purple-600 dark:text-purple-300 font-semibold' : 'text-text-main hover:bg-surface-2'}"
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
                class="h-9 w-full md:w-52 inline-flex items-center justify-between gap-2 rounded-lg border {openGlobalDropdown === 'errorStatus' ? 'border-primary/60 bg-surface-2' : 'border-border bg-surface-1 hover:bg-surface-2/80'} px-3 text-xs font-medium text-text-main transition-colors cursor-pointer"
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
                  class="absolute left-0 top-full z-[90] mt-1.5 max-h-72 overflow-y-auto min-w-[230px] rounded-xl border border-border bg-surface/95 backdrop-blur-xl p-1 shadow-2xl"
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
                        const first = projectLimits[0]
                        const savedForCode = first?.customErrorMessages?.[nextCode]
                        if (savedForCode !== undefined) {
                          globalCustomError = savedForCode
                        } else if (first?.customErrorStatus === nextCode && first?.customErrorMessage) {
                          globalCustomError = first.customErrorMessage
                        } else {
                          globalCustomError = ''
                        }
                        openGlobalDropdown = null
                      }}
                      class="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer {active ? 'bg-purple-500/15 text-purple-600 dark:text-purple-300 font-semibold' : 'text-text-main hover:bg-surface-2'}"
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
              placeholder={getBrandedErrorMessage(globalErrorStatus)}
              class="h-9 flex-1 min-w-0 rounded-lg border border-border bg-surface-1 px-3 text-xs text-text-main placeholder:text-text-subtle focus:outline-none focus:ring-0 focus:border-zinc-400/30 transition-colors"
            />
          {:else}
            <input
              type="text"
              bind:value={globalFallbackTarget}
              placeholder="Silent fallback target (e.g. gpt-4o-mini or combo ID)"
              class="h-9 flex-1 min-w-0 rounded-lg border border-border bg-surface-1 px-3 text-xs font-mono text-text-main placeholder:text-text-subtle focus:outline-none focus:ring-0 focus:border-zinc-400/30 transition-colors"
            />
          {/if}

          <button
            type="button"
            onclick={applyGlobalExhaustion}
            disabled={applyingGlobalExhaustion || curationModels.length === 0}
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
      </div>

      <!-- Project Plan Expired Message -->
      {#if selectedProject}
      <div class="rounded-xl border border-border bg-surface-2/50 p-4 space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="text-xs font-semibold text-text-main uppercase tracking-wider">Plan Expired Message</span>
          </div>
          <button
            type="button"
            onclick={() => saveProjectExpiredMessage(selectedProject.id)}
            disabled={savingExpiredMessage}
            class="h-8 px-3 rounded-lg text-xs font-semibold bg-brand-500 text-white hover:bg-brand-600 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
          >
            <Save class="w-3.5 h-3.5" />
            <span>{savingExpiredMessage ? 'Saving...' : 'Save'}</span>
          </button>
        </div>
        <p class="text-[11px] text-text-subtle">
          Returned to API callers when this project&apos;s user plan has expired (leave empty for default message).
        </p>
        <textarea
          rows="2"
          value={getProjectExpiredMessage(selectedProject.id)}
          oninput={(e) => {
            projectExpiredMessages[selectedProject.id] = (e.currentTarget as HTMLTextAreaElement).value
          }}
          placeholder="Your plan has expired. You can purchase another plan or renew now to get 50% off."
          class="w-full rounded-lg border border-border bg-surface px-3 py-2 text-xs text-text-main placeholder:text-text-subtle/60 focus:outline-none focus:border-brand-500"
        ></textarea>
        {#if expiredMessageStatus}
          <div class="text-[11px] {expiredMessageStatus.kind === 'ok' ? 'text-emerald-400' : 'text-rose-400'}">
            {expiredMessageStatus.text}
          </div>
        {/if}
      </div>
      {/if}

      <!-- Project System Message -->
      {#if selectedProject}
      {@const sysMsgCfg = getProjectSystemMessage(selectedProject.id)}
      <div class="rounded-xl border border-border bg-surface-2/50 p-4 space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2.5">
            <button
              type="button"
              role="switch"
              aria-checked={sysMsgCfg.enabled}
              aria-label="Toggle Project System Message"
              title="Enable or disable sending this system message with API calls"
              disabled={savingSystemMessage}
              onclick={() => toggleProjectSystemMessage(selectedProject.id)}
              class="relative inline-flex h-4 w-7 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 disabled:opacity-50 {sysMsgCfg.enabled ? 'bg-emerald-500' : 'bg-zinc-700'}"
            >
              <span
                class="pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow transition duration-200 {sysMsgCfg.enabled ? 'translate-x-3' : 'translate-x-0'}"
              ></span>
            </button>
            <div class="flex items-center gap-2">
              <span class="text-xs font-semibold text-text-main uppercase tracking-wider">System Message</span>
              <span
                class="rounded-full px-2 py-0.5 text-[10px] font-semibold border {sysMsgCfg.enabled
                  ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                  : 'border-border bg-surface-2 text-text-subtle'}"
              >
                {sysMsgCfg.enabled ? 'ON' : 'OFF'}
              </span>
            </div>
          </div>

          <button
            type="button"
            onclick={() => saveProjectSystemMessage(selectedProject.id)}
            disabled={savingSystemMessage || !sysMsgCfg.enabled}
            class="h-8 px-3 rounded-lg text-xs font-semibold bg-brand-500 text-white hover:bg-brand-600 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
          >
            <Save class="w-3.5 h-3.5" />
            <span>{savingSystemMessage ? 'Saving...' : 'Save'}</span>
          </button>
        </div>

        <p class="text-[11px] text-text-subtle">
          When enabled, this system message is automatically attached to API calls targeting this project's selected providers and AI models. Turn it off to stop sending it.
        </p>

        <textarea
          value={sysMsgCfg.message}
          disabled={!sysMsgCfg.enabled}
          oninput={(e) => updateProjectSystemMessageDraft(selectedProject.id, (e.currentTarget as HTMLTextAreaElement).value)}
          rows={3}
          placeholder="Enter system message (e.g. You are a helpful assistant for this project...)"
          class="w-full rounded-lg border border-border bg-surface-1 px-3 py-2 text-xs text-text-main placeholder:text-text-subtle resize-y min-h-[76px] focus:outline-none focus:ring-0 focus:border-brand-500/40 disabled:opacity-45 disabled:cursor-not-allowed"
        ></textarea>

        {#if systemMessageStatus}
          <div
            class="rounded-lg border px-3 py-1.5 text-xs font-medium flex items-center gap-2 {systemMessageStatus.kind === 'err'
              ? 'border-red-500/40 bg-red-950/60 text-red-200'
              : 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'}"
          >
            {#if systemMessageStatus.kind === 'err'}
              <AlertCircle class="w-3.5 h-3.5 text-red-400 shrink-0" />
            {:else}
              <Check class="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            {/if}
            <span>{systemMessageStatus.text}</span>
          </div>
        {/if}
      </div>
      {/if}

      <!-- Project Analytics Summary -->
      <ProjectAnalyticsPanel
        project={selectedProject}
        selectedProviderIds={selectedProviderIdsForProject}
        selectedProviderModels={selectedProviderModelsForProject}
        connectedProvidersCount={connectedProviders.length}
        {curationModels}
        users={scope.websites}
        {projectLimits}
        {customProvidersAllowed}
        {togglingCustomProviders}
        onToggleCustomProviders={toggleGlobalCustomProviders}
      />

      <!-- Project Plans (Create, Edit, Per-Model Limits & External API) -->
      <ProjectPlansSection
        projectId={selectedProject.id}
        projectName={selectedProject.projectName || selectedProject.userName || selectedProject.id}
        availableModels={selectedProviderModelsForProject.map((m) => `${m.providerId}/${m.modelId}`)}
      />
      </div>
    </div>
  {/if}
    </div>
  {/if}
</div>

{#if managingProject}
  {@const proj = managingProject}
  {@const selected = getSelectedProviders(proj.id)}
  <div
    class="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-sm"
    onclick={(e) => {
      if (e.target === e.currentTarget) managingProject = null
    }}
    onkeydown={(e) => e.key === 'Escape' && (managingProject = null)}
    role="dialog"
    aria-modal="true"
    tabindex="-1"
  >
    <div class="relative z-10 flex h-full w-[90vw] sm:w-[40%] sm:min-w-[380px] flex-col border-l border-border-subtle bg-surface shadow-[-16px_0_48px_-12px_rgba(0,0,0,0.75)]">
      <div class="flex items-center justify-between gap-3 border-b border-border-subtle px-5 py-2.5">
        <div class="flex items-center gap-2.5 min-w-0">
          <h2 class="text-sm font-bold text-text-main truncate">Manage Providers — {proj.projectName || proj.userName || proj.id}</h2>
          <span class="shrink-0 rounded-full bg-surface-2 border border-border-subtle px-2 py-0.5 text-[11px] text-text-muted">
            Selected: <span class="font-code font-semibold text-text-main">{selected.length}</span>
          </span>
        </div>
        <button
          type="button"
          onclick={() => (managingProject = null)}
          class="rounded-lg p-1 text-text-muted hover:bg-surface-2 hover:text-text-main cursor-pointer"
          aria-label="Close"
        >
          <X class="w-4 h-4" />
        </button>
      </div>

      <div class="grid grid-cols-[1fr_1px_1fr] border-b border-border-subtle">
        <button
          type="button"
          onclick={() => (manageSheetTab = 'providers')}
          class="flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer {manageSheetTab === 'providers'
            ? 'border-b-brand-500 text-text-main'
            : 'border-b-transparent text-text-muted hover:text-text-main'}"
        >
          <span class="text-[10px] font-medium text-text-subtle">Step 1</span>
          <span>Providers</span>
          <span class="font-code text-[10px] text-text-muted">({selected.length})</span>
        </button>
        <div class="bg-border-subtle"></div>
        <button
          type="button"
          onclick={() => {
            manageSheetTab = 'models'
            if ((!activeModelProviderId || !selected.includes(activeModelProviderId)) && selected.length > 0) {
              activeModelProviderId = selected[0]
            }
          }}
          class="flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer {manageSheetTab === 'models'
            ? 'border-b-brand-500 text-text-main'
            : 'border-b-transparent text-text-muted hover:text-text-main'}"
        >
          <span class="text-[10px] font-medium text-text-subtle">Step 2</span>
          <span>AI Models</span>
        </button>
      </div>

      <div class="flex-1 overflow-y-auto p-5 space-y-5">
        {#if manageSheetTab === 'providers'}
          {#if connectedProviders.length === 0}
            <p class="rounded-xl border border-dashed border-border p-4 text-center text-xs text-text-subtle">
              No connected providers found.
            </p>
          {:else}
            {#each groupedProviders as [category, items] (category)}
              <div class="space-y-2">
                <div class="flex items-center justify-between">
                  <span class="text-[11px] font-semibold uppercase tracking-wide text-text-subtle">{category}</span>
                  <span class="font-code text-[10px] text-text-muted">
                    {items.filter((i) => selected.includes(i.id)).length}
                  </span>
                </div>
                <div class="flex flex-wrap gap-2">
                  {#each items as item (item.id)}
                    {@const active = selected.includes(item.id)}
                    <button
                      type="button"
                      onclick={(e) => toggleProjectProvider(e, proj.id, item.id)}
                      class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer {active
                        ? 'border-brand-500 bg-brand-500/15 text-brand-500'
                        : 'border-border bg-surface-2 text-text-muted hover:border-border-subtle hover:text-text-main'}"
                    >
                      <span class="relative flex h-4 w-4 shrink-0 items-center justify-center rounded-sm bg-surface-3 text-[9px] font-bold uppercase text-text-muted overflow-hidden">
                        <span>{item.name.slice(0, 2)}</span>
                        <img
                          src={getIconPath(item.id)}
                          alt=""
                          class="absolute inset-0 h-full w-full object-contain bg-surface-2"
                          onerror={(e) => ((e.currentTarget as HTMLImageElement).style.display = 'none')}
                        />
                      </span>
                      <span>{item.name}</span>
                      {#if active}
                        <Check class="w-3.5 h-3.5 shrink-0" />
                      {/if}
                    </button>
                  {/each}
                </div>
              </div>
            {/each}
          {/if}
        {:else}
          {#if selected.length === 0}
            <div class="rounded-xl border border-dashed border-border p-6 text-center space-y-2">
              <p class="text-xs text-text-subtle">Select at least one provider first to configure AI models.</p>
              <button
                type="button"
                onclick={() => (manageSheetTab = 'providers')}
                class="text-xs font-semibold text-primary hover:underline cursor-pointer"
              >
                Go to Providers
              </button>
            </div>
          {:else}
            {@const currentProviderId = (activeModelProviderId && selected.includes(activeModelProviderId)) ? activeModelProviderId : selected[0]}
            {@const providerModels = getProviderModels(currentProviderId)}
            {@const selectedModelIds = getSelectedModelsForProvider(proj.id, currentProviderId)}
            {@const allModelsSelected = providerModels.length > 0 && providerModels.every((m) => selectedModelIds.includes(m.id))}
            <div class="space-y-3">
              <div class="flex flex-wrap items-center gap-1.5">
                {#each selected as pid (pid)}
                  {@const pName = allProviders.find((p) => p.id === pid)?.name || pid}
                  {@const isActiveTab = pid === currentProviderId}
                  <button
                    type="button"
                    onclick={() => (activeModelProviderId = pid)}
                    class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer {isActiveTab
                      ? 'bg-brand-500/15 text-brand-500 border border-brand-500'
                      : 'bg-surface-2 text-text-muted hover:text-text-main border border-border'}"
                  >
                    <span>{pName}</span>
                  </button>
                {/each}
              </div>

              <div class="rounded-xl border border-border-subtle bg-surface-2/60 overflow-hidden">
                <div class="flex items-center justify-between gap-2 border-b border-border-subtle px-3 py-2">
                  <div class="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={providerModels.length === 0}
                      onclick={() => toggleSelectAllModels(proj.id, currentProviderId)}
                      class="text-xs font-medium text-primary hover:underline disabled:opacity-40 disabled:no-underline cursor-pointer"
                    >
                      {allModelsSelected ? 'Deselect All' : 'Select All'}
                    </button>
                    <span class="font-code text-[11px] text-text-muted">
                      ({selectedModelIds.length}/{providerModels.length})
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={isTestingModels || selectedModelIds.length === 0}
                    onclick={() => testSelectedModels(proj.id, currentProviderId)}
                    class="inline-flex items-center gap-1.5 rounded-md border border-border-subtle bg-surface-3 px-2.5 py-1 text-xs font-medium text-text-main hover:bg-surface-2 disabled:opacity-50 cursor-pointer transition-colors"
                  >
                    {#if isTestingModels}
                      <Loader2 class="w-3 h-3 animate-spin" />
                      <span>Testing...</span>
                    {:else}
                      <span>Test</span>
                    {/if}
                  </button>
                </div>

                {#if providerModels.length === 0}
                  <p class="px-3 py-6 text-center text-xs text-text-subtle">
                    No models found for this provider.
                  </p>
                {:else}
                  <div class="divide-y divide-border-subtle/50">
                    {#each providerModels as model (model.id)}
                      {@const isChecked = selectedModelIds.includes(model.id)}
                      {@const testKey = `${currentProviderId.toLowerCase()}/${model.id}`}
                      {@const testRes = modelTestResults[testKey]}
                      {@const outputText = testRes ? (testRes.warning ? testRes.response || '' : testRes.ok ? testRes.response || '' : testRes.error || 'Test failed') : ''}
                      <div class="px-3 py-2 hover:bg-surface-3/50 transition-colors">
                        <button
                          type="button"
                          onclick={() => toggleProjectModel(proj.id, currentProviderId, model.id)}
                          class="w-full flex items-center justify-between gap-2 text-left text-xs cursor-pointer"
                        >
                          <div class="flex items-center gap-2 min-w-0">
                            <span
                              class="flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors {isChecked
                                ? 'border-brand-500 bg-brand-500 text-white'
                                : 'border-border bg-surface text-transparent'}"
                            >
                              <Check class="w-3 h-3" />
                            </span>
                            <div class="min-w-0 truncate">
                              {#if model.name && model.name !== model.id}
                                <span class="font-medium text-text-main">{model.name}</span>
                                <span class="ml-1.5 font-code text-[11px] text-text-muted">{model.id}</span>
                              {:else}
                                <span class="font-code text-text-main">{model.id}</span>
                              {/if}
                            </div>
                          </div>

                          {#if testRes && !testRes.warning}
                            {#if testRes.testing}
                              <span class="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-code text-[10px] bg-surface-3 text-text-muted">
                                <Loader2 class="w-2.5 h-2.5 animate-spin" />
                                <span>...</span>
                              </span>
                            {:else if testRes.latencyMs != null}
                              <span
                                class="inline-flex shrink-0 items-center rounded px-1.5 py-0.5 font-code text-[10px] {testRes.ok
                                  ? 'bg-emerald-500/15 text-emerald-400'
                                  : 'bg-rose-500/15 text-rose-400'}"
                              >
                                {testRes.latencyMs}ms
                              </span>
                            {/if}
                          {/if}
                        </button>

                        {#if testRes && !testRes.testing && outputText}
                          <button
                            type="button"
                            onclick={(e) => copyTestOutput(e, testKey, outputText)}
                            title="Click to copy"
                            class="mt-1 ml-6 block max-w-[calc(100%-1.5rem)] text-left font-code text-[11px] leading-snug break-words rounded px-1.5 py-0.5 transition-colors cursor-pointer {testRes.warning
                              ? 'text-orange-500 dark:text-orange-400 hover:bg-orange-500/10'
                              : testRes.ok
                                ? 'text-emerald-400/90 hover:bg-emerald-500/10'
                                : 'text-rose-400/90 hover:bg-rose-500/10'}"
                          >
                            {outputText}
                            {#if copiedTestKey === testKey}
                              <span class="ml-1.5 text-[10px] font-sans font-semibold text-text-main">(Copied)</span>
                            {/if}
                          </button>
                        {/if}
                      </div>
                    {/each}
                  </div>
                {/if}
              </div>
            </div>
          {/if}
        {/if}
      </div>

      <div class="flex items-center justify-between border-t border-border-subtle px-5 py-3.5">
        <div class="flex items-center gap-2">
          <button
            type="button"
            onclick={() => {
              projectProviders = { ...projectProviders, [proj.id]: [...connectedProviders] }
              if (!activeModelProviderId || !connectedProviders.includes(activeModelProviderId)) {
                activeModelProviderId = connectedProviders.length > 0 ? connectedProviders[0] : null
              }
              try {
                localStorage.setItem(`cheaprouter_project_providers_${proj.id}`, JSON.stringify(connectedProviders))
              } catch {}
            }}
            class="text-xs font-medium text-primary hover:underline cursor-pointer"
          >
            Select all
          </button>
          <span class="text-text-subtle">·</span>
          <button
            type="button"
            onclick={() => {
              projectProviders = { ...projectProviders, [proj.id]: [] }
              activeModelProviderId = null
              try {
                localStorage.setItem(`cheaprouter_project_providers_${proj.id}`, JSON.stringify([]))
              } catch {}
            }}
            class="text-xs font-medium text-text-muted hover:text-text-main hover:underline cursor-pointer"
          >
            Clear
          </button>
        </div>
        <button
          type="button"
          onclick={() => (managingProject = null)}
          class="rounded-lg bg-primary px-4 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover cursor-pointer"
        >
          Done
        </button>
      </div>
    </div>
  </div>
{/if}

<style>
  @property --a {
    syntax: '<angle>';
    inherits: false;
    initial-value: 0deg;
  }

  @keyframes spin {
    to {
      --a: 360deg;
    }
  }

  @keyframes flow {
    from {
      background-position: 0 -24px;
    }
    to {
      background-position: 0 24px;
    }
  }

  :global(:root) {
    --proj-bg: #ffffff;
    --proj-bg-inner: #f5f0fa;
    --proj-bg-subtle: #ebdff5;
    --proj-border: #d8ccf0;
    --proj-border-hover: #b79fe3;
    --proj-paused-bg: #fffbeb;
    --proj-paused-border: rgba(217, 119, 6, 0.5);
    --proj-pipe-rail: #c4b5fd;
  }

  :global(.dark) {
    --proj-bg: #1b1531;
    --proj-bg-inner: #221a3d;
    --proj-bg-subtle: #161129;
    --proj-border: #33265a;
    --proj-border-hover: #4c3886;
    --proj-paused-bg: #231a2c;
    --proj-paused-border: rgba(245, 158, 11, 0.5);
    --proj-pipe-rail: #3b2a66;
  }

  .beam {
    border: 1.5px solid transparent;
    background:
      linear-gradient(var(--proj-bg), var(--proj-bg)) padding-box,
      conic-gradient(from var(--a), var(--proj-pipe-rail) 0%, var(--proj-pipe-rail) 50%, #7c3aed 72%, #c4b5fd 86%, #a855f7 92%, var(--proj-pipe-rail) 100%) border-box;
    animation: spin 4.5s linear infinite;
  }

  .beam.paused {
    border: 1.5px solid var(--proj-paused-border);
    background: var(--proj-paused-bg);
    animation: none;
  }

  .project-card-unselected.paused {
    border-color: var(--proj-paused-border);
    background: var(--proj-paused-bg);
  }

  .project-card-unselected.paused:hover {
    border-color: rgba(245, 158, 11, 0.75);
  }

  .projects-row {
    display: flex;
    gap: 16px;
    align-items: stretch;
    overflow-x: auto;
    overflow-y: hidden;
    padding: 12px 24px 62px;
    margin: 0 -24px -5px;
    position: relative;
    z-index: 2;
    scrollbar-width: none !important;
    -ms-overflow-style: none;
  }

  .projects-row::-webkit-scrollbar,
  :global(.projects-row)::-webkit-scrollbar {
    display: none !important;
    width: 0 !important;
    height: 0 !important;
    background: transparent !important;
  }

  .project-card {
    position: relative;
    transition: border-color 0.2s ease, background-color 0.2s ease;
  }

  .project-card-unselected {
    border: 1px solid var(--proj-border);
    background: var(--proj-bg);
    border-radius: 20px;
  }

  .project-card-unselected:hover {
    border-color: var(--proj-border-hover);
  }

  .project-card-selected {
    border-radius: 20px 20px 12px 12px;
  }

  .card-hit {
    position: absolute;
    inset: 0;
    z-index: 1;
    border-radius: inherit;
    background: transparent;
    cursor: pointer;
  }

  .pipe {
    position: absolute;
    left: -1.5px;
    right: -1.5px;
    top: calc(100% + 1.5px);
    height: 60px;
    z-index: 3;
    pointer-events: none;
  }

  .neck-fill {
    position: absolute;
    left: 36px;
    right: 36px;
    top: -2px;
    bottom: -3px;
    background: var(--proj-bg);
  }

  .pipe-rail {
    position: absolute;
    top: -1.5px;
    overflow: visible;
    pointer-events: none;
  }

  .pipe-rail-left {
    left: 0;
  }

  .pipe-rail-right {
    right: 0;
  }

  .fillet {
    position: absolute;
    overflow: visible;
  }

  .fillet-tl {
    left: 12px;
    top: -1.5px;
  }

  .fillet-tr {
    left: calc(100% - 36px);
    top: -1.5px;
  }

  .fillet-bl {
    left: 12px;
    top: 40.75px;
  }

  .fillet-br {
    left: calc(100% - 36px);
    top: 40.75px;
  }

  .selected-panel {
    position: relative;
    z-index: 1;
    border-radius: 20px;
    padding: 22px 32px 28px;
  }

  .selected-panel.first-selected {
    border-top-left-radius: 12px;
  }

  @media (prefers-reduced-motion: reduce) {
    .beam {
      animation: none;
    }
    .pipe-flow-stroke {
      display: none;
    }
  }
</style>
