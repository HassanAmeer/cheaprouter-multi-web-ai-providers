import type { Combo, ProviderConnection, ProviderNode } from '../../api/client'
import { getModelCaps, getModelKind, getModelsByProviderId, PROVIDER_ID_TO_ALIAS } from '../../lib/models'
import { PROVIDER_CATALOG, isChatProvider } from '../../lib/providers'
import { parseSearchQuery, matchesSearch } from '../../lib/modelSearchFilter'
import { getWebsiteScope } from '../../lib/websiteScope.svelte'

const MEDIA_KINDS: Record<string, true> = {
  image: true,
  tts: true,
  stt: true,
  embedding: true,
  video: true,
}

function isChatModel(m: unknown): boolean {
  const kind = getModelKind(m)
  if (!kind || kind === 'llm' || kind === 'chat') {
    const obj = typeof m === 'object' && m !== null ? (m as { kind?: string; type?: string }) : null
    return !(obj?.kind && MEDIA_KINDS[obj.kind]) && !(obj?.type && MEDIA_KINDS[obj.type])
  }
  return false
}

export interface PickerModel {
  id: string
  name: string
  value: string
  caps: { vision: boolean; audioInput: boolean; reasoning: boolean }
  /** True when the gateway confirmed this model is gone upstream. */
  deprecated?: boolean
}

export interface PickerGroup {
  id: string
  name: string
  color?: string
  providerId?: string
  providerLabel?: string
  models: PickerModel[]
}

export interface PickerExtras {
  modelAliases?: Record<string, string>
  customModels?: Array<{ providerAlias?: string; id: string; name?: string; type?: string }>
  disabledModels?: Record<string, string[]>
  /** Deprecations keyed "<provider>/<model>", from /api/models/deprecations. */
  deprecations?: Record<string, unknown>
}
export function resolveModelPickerGroups(
  connections: ProviderConnection[] = [],
  providerNodes: ProviderNode[] = [],
  extras: PickerExtras = {}
): PickerGroup[] {
  // Upstream parity (page.js fetchData + ModelSelectModal.js groupedModels):
  // `activeProviders` holds ALL connections (no isActive filter) — every
  // connected provider shows, plus no-auth providers. Inactive connections
  // are still selectable upstream, so the picker mirrors that.
  const connectedProviderIds = new Set<string>()
  for (const c of connections) {
    if (c.provider) {
      connectedProviderIds.add(c.provider)
    }
  }

  let projectAllowedProviders: Set<string> | null = null
  const pid = getWebsiteScope().selectedWebsiteId
  if (pid && pid !== 'all' && typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(`cheaprouter_project_providers_${pid}`)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed)) {
          projectAllowedProviders = new Set(parsed.map((s) => String(s).toLowerCase()))
        }
      }
    } catch {
      // ignore invalid JSON
    }
  }

  const groups: PickerGroup[] = []
  const seenGroupIds = new Set<string>()

  // 1. Catalog providers (active connections or noAuth)
  for (const catItem of PROVIDER_CATALOG) {
    if (!isChatProvider(catItem)) {
      continue
    }
    if (projectAllowedProviders !== null) {
      const catAllowed =
        projectAllowedProviders.has(catItem.id.toLowerCase()) ||
        (Boolean(catItem.alias) && projectAllowedProviders.has(catItem.alias!.toLowerCase()))
      if (!catAllowed) continue
    }
    const isConnected =
      connectedProviderIds.has(catItem.id) || (catItem.alias && connectedProviderIds.has(catItem.alias))
    // Only the explicit noAuth flag (upstream registry semantics): category
    // "free" providers like kiro/gemini-cli still require a connection.
    const isNoAuth = catItem.noAuth === true
    if (projectAllowedProviders === null && !isConnected && !isNoAuth) {
      continue
    }
    const alias = catItem.alias || PROVIDER_ID_TO_ALIAS[catItem.id] || catItem.id
    const rawModels = getModelsByProviderId(catItem.id)
    const hardcodedIds = new Set((rawModels || []).map((m) => m.id))
    const hasHardcoded = (rawModels || []).length > 0

    // Upstream parity (ModelSelectModal.js): custom models registered via
    // /api/models/custom for this provider (only aliasName === modelId shown
    // when hardcoded models exist — the "Add Model" button pattern).
    const customs = (extras.customModels || []).filter(
      (m) => m.providerAlias === alias && m.id && !hardcodedIds.has(m.id)
    )
    const validCustoms = customs.filter((m) => {
      if (!m.type || m.type === 'llm') return true
      return !MEDIA_KINDS[m.type]
    })
    const visibleCustoms = hasHardcoded
      ? validCustoms.filter((m) => (m.name || m.id) === m.id)
      : validCustoms

    // Upstream parity: aliases stored as {aliasName: "alias/modelId"}.
    const aliasEntries = Object.entries(extras.modelAliases || {}).filter(
      ([aliasName, fullModel]) =>
        typeof fullModel === 'string' &&
        fullModel.startsWith(`${alias}/`) &&
        (hasHardcoded ? aliasName === fullModel.replace(`${alias}/`, '') : true) &&
        !hardcodedIds.has(fullModel.replace(`${alias}/`, ''))
    )

    if ((!rawModels || rawModels.length === 0) && customs.length === 0 && aliasEntries.length === 0) {
      continue
    }

    const seenModelIds = new Set<string>()
    const models: PickerModel[] = []
    // A model the gateway saw refused with a 410 is marked, not hidden: the
    // operator may still want it in a combo while they replace it, and a
    // picker that silently dropped it would leave them editing JSON to find
    // out why it disappeared.
    const isDeprecated = (modelId: string) =>
      Boolean(extras.deprecations?.[`${catItem.id.toLowerCase()}/${modelId.toLowerCase()}`])


    for (const m of rawModels || []) {
      if (!m.id || seenModelIds.has(m.id) || !isChatModel(m)) continue
      seenModelIds.add(m.id)
      models.push({
        id: m.id,
        name: m.name || m.id,
        value: `${alias}/${m.id}`,
        caps: getModelCaps(m.id, m),
        deprecated: isDeprecated(m.id),
      })
    }

    for (const m of visibleCustoms) {
      if (seenModelIds.has(m.id)) continue
      seenModelIds.add(m.id)
      models.push({
        id: m.id,
        name: m.name || m.id,
        value: `${alias}/${m.id}`,
        caps: getModelCaps(m.id),
        deprecated: isDeprecated(m.id),
      })
    }

    for (const [aliasName, fullModel] of aliasEntries) {
      const modelId = (fullModel as string).replace(`${alias}/`, '')
      if (!modelId || seenModelIds.has(modelId)) continue
      seenModelIds.add(modelId)
      models.push({
        id: modelId,
        name: aliasName,
        value: fullModel as string,
        caps: getModelCaps(modelId),
        deprecated: isDeprecated(modelId),
      })
    }

    // Upstream parity: filter out disabled models per provider
    // (disabled keyed by storage alias OR providerId).
    const disabled = new Set([
      ...((extras.disabledModels || {})[alias] || []),
      ...((extras.disabledModels || {})[catItem.id] || []),
    ])
    const visible = disabled.size > 0 ? models.filter((m) => !disabled.has(m.id)) : models

    if (visible.length > 0) {
      seenGroupIds.add(catItem.id)
      groups.push({
        id: catItem.id,
        name: catItem.name || catItem.id,
        color: catItem.color,
        models: visible,
      })
    }
  }

  // 2. Custom (openai/anthropic-compatible) nodes — LLM-only. Upstream parity
  // (ModelSelectModal.js isCustomProvider): aliases filtered by raw providerId,
  // values use the display prefix, plus custom models registered for the node id;
  // placeholder when connected but empty.
  for (const node of providerNodes) {
    if (!node.id || seenGroupIds.has(node.id)) continue
    const conn = connections.find((c) => c.provider === node.id)
    const psd = (conn?.providerSpecificData || {}) as Record<string, unknown>
    const nodePrefix = (psd.prefix as string) || node.prefix || node.id
    const displayName = node.name || conn?.name || node.id
    const isCompatibleNode =
      node.type === 'openai-compatible' ||
      node.type === 'anthropic-compatible' ||
      node.type === 'google-gemini'

    const registeredCustom = (extras.customModels || [])
      .filter((m) => m.providerAlias === node.id && m.id)
      .map((m) => ({
        id: m.id,
        name: m.name || m.id,
        value: `${nodePrefix}/${m.id}`,
        caps: getModelCaps(m.id),
        deprecated: Boolean(
          extras.deprecations?.[`${node.id.toLowerCase()}/${m.id.toLowerCase()}`]
        ),
      }))

    const nodeModelIds = (node.modelIds || [])
      .map((id) => (typeof id === 'string' ? id.trim() : ''))
      .filter(Boolean)
      .map((id) => ({
        id,
        name: id,
        value: `${nodePrefix}/${id}`,
        caps: getModelCaps(id),
        deprecated: Boolean(
          extras.deprecations?.[`${node.id.toLowerCase()}/${id.toLowerCase()}`]
        ),
      }))

    const isProjectEnabled =
      projectAllowedProviders !== null &&
      (projectAllowedProviders.has(node.id.toLowerCase()) ||
        (Boolean(node.prefix) && projectAllowedProviders.has(node.prefix!.toLowerCase())))

    if (projectAllowedProviders !== null && !isProjectEnabled) {
      continue
    }

    if (!conn && !isProjectEnabled && (!isCompatibleNode || (registeredCustom.length === 0 && nodeModelIds.length === 0))) {
      continue
    }

    const nodeModels = Object.entries(extras.modelAliases || {})
      .filter(([, fullModel]) => typeof fullModel === 'string' && fullModel.startsWith(`${node.id}/`))
      .map(([aliasName, fullModel]) => {
        const modelId = (fullModel as string).replace(`${node.id}/`, '')
        return {
          id: modelId,
          name: aliasName,
          value: `${nodePrefix}/${modelId}`,
          caps: getModelCaps(modelId),
          deprecated: Boolean(
            extras.deprecations?.[`${node.id.toLowerCase()}/${modelId.toLowerCase()}`]
          ),
        }
      })
    const seen = new Set(nodeModels.map((m) => m.value))
    const mergedModels = [...nodeModels]
    for (const m of [...registeredCustom, ...nodeModelIds]) {
      if (seen.has(m.value)) continue
      seen.add(m.value)
      mergedModels.push(m)
    }

    const disabledNode = new Set([
      ...((extras.disabledModels || {})[node.id] || []),
      ...((extras.disabledModels || {})[nodePrefix] || []),
    ])
    const enabledModels =
      disabledNode.size > 0 ? mergedModels.filter((m) => !disabledNode.has(m.id)) : mergedModels

    const modelsToShow =
      enabledModels.length > 0
        ? enabledModels
        : [
            {
              id: `__placeholder__${node.id}`,
              name: `${nodePrefix}/model-id`,
              value: `${nodePrefix}/model-id`,
              caps: { vision: false, audioInput: false, reasoning: false },
            },
          ]

    seenGroupIds.add(node.id)
    groups.push({
      id: node.id,
      name: displayName,
      models: modelsToShow,
    })
  }

  // 3. Built-in TTS (Pokka local engine) — always available without an API key connection
  if (
    !seenGroupIds.has('pokka') &&
    (projectAllowedProviders === null || projectAllowedProviders.has('pokka'))
  ) {
    const disabledPokka = new Set((extras.disabledModels || {}).pokka || [])
    const pokkaModels: PickerModel[] = [
      { id: 'spoken-tts-25', name: 'spoken-tts-25', value: 'spoken-tts-25' },
    ]
      .filter((m) => !disabledPokka.has(m.id))
      .map((m) => ({
        ...m,
        caps: { vision: false, audioInput: false, reasoning: false },
      }))

    if (pokkaModels.length > 0) {
      seenGroupIds.add('pokka')
      groups.push({
        id: 'pokka',
        name: 'Built-in TTS',
        color: '#8b5cf6',
        providerId: 'pokka',
        providerLabel: '',
        models: pokkaModels,
      })
    }
  }

  // 4. Built-in STT (TinyASR local engine) — always available without an API key connection
  if (
    !seenGroupIds.has('tinyasr') &&
    (projectAllowedProviders === null || projectAllowedProviders.has('tinyasr'))
  ) {
    const disabledTinyasr = new Set((extras.disabledModels || {}).tinyasr || [])
    const tinyasrModels: PickerModel[] = [
      { id: 'tinyasr-local', name: 'tinyasr-local', value: 'tinyasr-local' },
    ]
      .filter((m) => !disabledTinyasr.has(m.id))
      .map((m) => ({
        ...m,
        caps: { vision: false, audioInput: true, reasoning: false },
      }))

    if (tinyasrModels.length > 0) {
      seenGroupIds.add('tinyasr')
      groups.push({
        id: 'tinyasr',
        name: 'Built-in STT',
        color: '#0ea5e9',
        providerId: 'tinyasr',
        providerLabel: '',
        models: tinyasrModels,
      })
    }
  }

  return groups
}

export function resolveFilteredCombos(
  combos: Combo[] = [],
  currentComboName: string | undefined,
  searchQuery: string,
  target: string
): Combo[] {
  if (target === 'vision' || target === 'audio') {
    return []
  }

  const parsed = parseSearchQuery(searchQuery)
  if (parsed.isEmpty) {
    return combos.filter((c) => {
      // Upstream parity (page.js fetchData): webSearch/webFetch combos live
      // under media-providers/web. search-combo is excluded even when its kind
      // field is missing (older rows predate the kind column).
      if (c.kind && c.kind !== 'llm') return false
      if (c.name === 'search-combo' || c.name.startsWith('search-combo-')) return false
      if (currentComboName && c.name === currentComboName) return false
      return true
    })
  }
  return combos.filter((c) => {
    // Upstream parity (page.js fetchData): webSearch/webFetch combos live
    // under media-providers/web. search-combo is excluded even when its kind
    // field is missing (older rows predate the kind column).
    if (c.kind && c.kind !== 'llm') return false
    if (c.name === 'search-combo' || c.name.startsWith('search-combo-')) return false
    if (currentComboName && c.name === currentComboName) return false
    return matchesSearch(c.name, parsed)
  })
}

// resolveFilteredGroups applies the search text and the modality target. The
// already-added models are deliberately not an input: nothing here reads them, but
// passing them from the caller made the signature part of the reactive graph, so
// clicking one pill re-filtered and re-sorted every group and reconciled the
// whole pill list again (#61).
export function resolveFilteredGroups(
  groups: PickerGroup[] = [],
  searchQuery: string,
  target: string
): PickerGroup[] {
  const parsed = parseSearchQuery(searchQuery)

  return groups
    .map((group) => {
      let models = group.models

      // Filter by input-modality capability (vision / audio) matching upstream ModelSelectModal capFilter
      if (target === 'vision') {
        models = models.filter((m) => m.caps.vision)
      } else if (target === 'audio') {
        models = models.filter((m) => m.caps.audioInput)
      }

      if (models.length === 0) return null

      if (!parsed.isEmpty) {
        const groupMatches = matchesSearch(group.name, parsed)
        models = models.filter((m) => {
          if (matchesSearch(m, parsed)) return true
          if (groupMatches) {
            if (parsed.negativeTerms.length > 0) {
              return matchesSearch(m, { ...parsed, positiveTerms: [] })
            }
            return true
          }
          return false
        })
      }

      if (models.length === 0) return null

      // Sort models alphabetically; stable display avoids sudden layout shift and freezing on click
      const sorted = [...models].sort((a, b) => a.name.localeCompare(b.name))

      return {
        ...group,
        models: sorted,
      }
    })
    .filter((g): g is PickerGroup => g !== null)
}
