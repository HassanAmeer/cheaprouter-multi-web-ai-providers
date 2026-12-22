<script lang="ts">
  import { onMount } from 'svelte'
  import { api, type ProviderConnection } from '../api/client'
  import CustomSelect from '../lib/ui/CustomSelect.svelte'
  import ProviderIcon from './connections/ProviderIcon.svelte'
  import { Check, Copy, Download, Globe, Loader2, Plus, RefreshCw, Save, Search, Shield, Terminal, Trash2, Wifi } from 'lucide-svelte'

  interface Props {
    connections?: ProviderConnection[]
  }

  let { connections = [] }: Props = $props()

  type SubTab = 'proxy' | 'warp' | 'concurrency'

  let activeSubTab = $state<SubTab>('proxy')
  let loading = $state(true)
  let saving = $state(false)
  let statusMsg = $state<{ kind: 'ok' | 'err'; text: string } | null>(null)
  let providerSearch = $state('')

  // Concurrency Limits tab state (persisted in settings.concurrencyConfig)
  let concurrencyEnabled = $state(false)
  let concurrencyProviders = $state<Record<string, { limit: number; queueTimeoutMs: number }>>({})
  let savingConcurrency = $state(false)
  let concurrencySelectedCount = $derived(Object.keys(concurrencyProviders).length)

  let proxyEnabled = $state(false)
  let proxyPoolId = $state('')
  let proxyUrl = $state('')
  let proxyList = $state<Array<{ url: string; label?: string; enabled: boolean }>>([])
  let newProxyInput = $state('')
  let rotationStrategy = $state<'round-robin' | 'random' | 'failover'>('failover')
  let rotationTrigger = $state<'on_limit' | 'every_request'>('on_limit')
  let rotationOrder = $state<'loop' | 'sequential' | 'random'>('loop')
  let fallbackConditions = $state<string[]>(['429', '403', '401', '5xx', 'network'])

  const ROTATION_CONDITIONS = [
    { id: '429', label: '429 Rate Limit' },
    { id: '403', label: '403 IP Ban / CF Block' },
    { id: '401', label: '401 Unauthorized' },
    { id: '5xx', label: '5xx Server Error (500-504)' },
    { id: 'network', label: 'Timeout / Network Error' },
  ]
  let proxyProviders = $state<string[]>([])
  let autoFallbackOnLimit = $state(true)
  let autoRotateKeylessOn429 = $state(true)
  let keylessRouteTarget = $state<'proxy' | 'warp' | 'both'>('proxy')

  let warpEnabled = $state(false)
  let warpMode = $state('proxy')
  let warpSocksUrl = $state('socks5://127.0.0.1:40000')
  let warpLicenseKey = $state('')
  let warpAcceptTos = $state(false)
  let warpProviders = $state<string[]>([])

  let warpStatus = $state<{
    installed: boolean
    path: string | null
    version: string | null
    connected: boolean
    connecting?: boolean
    statusText: string
    exitIp?: string | null
  } | null>(null)
  let checkingWarp = $state(false)
  let installingWarp = $state(false)
  let connectingWarp = $state(false)
  let rotatingWarp = $state(false)
  let warpExitIp = $state<string | null>(null)
  let warpIpHistory = $state<{ oldIp: string | null; newIp: string | null } | null>(null)
  let warpIpLogs = $state<string[]>([])
  let warpInstallCmd = $state<string | null>(null)
  let warpFeedback = $state<{ kind: 'ok' | 'err' | 'info'; text: string } | null>(null)
  let copiedWarpCmd = $state(false)

  const WARP_LOG_STORAGE_KEY = 'cheaprouter_warp_ip_logs'

  function appendWarpIpLog(message: string) {
    const time = new Date().toLocaleTimeString([], { hour12: false })
    const next = [`[${time}] ${message}`, ...warpIpLogs].slice(0, 10)
    warpIpLogs = next
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(WARP_LOG_STORAGE_KEY, JSON.stringify(next))
      }
    } catch {}
  }

  function clearWarpIpLogs() {
    warpIpLogs = []
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(WARP_LOG_STORAGE_KEY)
      }
    } catch {}
  }

  interface ProviderEntry {
    id: string
    name: string
    totalConnections: number
    activeConnections: number
    hasKeyless: boolean
  }

  let providerList = $derived.by((): ProviderEntry[] => {
    const map = new Map<string, ProviderEntry>()
    for (const c of connections) {
      const id = String(c.provider || '').trim()
      if (!id) continue
      const keyless = c.authType === 'none' || !c.apiKeyMasked
      const existing = map.get(id)
      if (!existing) {
        map.set(id, {
          id,
          name: c.name && id.startsWith('openai-compatible-chat-') ? c.name.replace(/\s+Primary$/i, '') : id,
          totalConnections: 1,
          activeConnections: c.isActive !== 0 ? 1 : 0,
          hasKeyless: keyless,
        })
      } else {
        existing.totalConnections += 1
        if (c.isActive !== 0) existing.activeConnections += 1
        if (keyless) existing.hasKeyless = true
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name))
  })

  let filteredProviders = $derived.by(() => {
    const q = providerSearch.trim().toLowerCase()
    if (!q) return providerList
    return providerList.filter(
      (p) => p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q),
    )
  })

  let activeSelectedIds = $derived(activeSubTab === 'proxy' ? proxyProviders : warpProviders)

  onMount(async () => {
    try {
      if (typeof localStorage !== 'undefined') {
        const rawLogs = localStorage.getItem(WARP_LOG_STORAGE_KEY)
        if (rawLogs) {
          const parsed = JSON.parse(rawLogs)
          if (Array.isArray(parsed)) warpIpLogs = parsed.map(String).slice(0, 10)
        }
      }
    } catch {}
    loading = true
    try {
      const [cfg, warpRes, settingsRes] = await Promise.all([
        api.getProxyIpConfig().catch(() => null),
        api.getWarpCliStatus(true).catch(() => null),
        api.getSettings().catch(() => null),
      ])
      if (settingsRes && (settingsRes as Record<string, unknown>).concurrencyConfig) {
        try {
          const raw = (settingsRes as Record<string, unknown>).concurrencyConfig
          const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
          if (parsed && typeof parsed === 'object') {
            const obj = parsed as {
              enabled?: boolean
              providers?: Record<string, { limit?: number; queueTimeoutMs?: number }>
            }
            concurrencyEnabled = Boolean(obj.enabled)
            if (obj.providers && typeof obj.providers === 'object') {
              const next: Record<string, { limit: number; queueTimeoutMs: number }> = {}
              for (const [k, v] of Object.entries(obj.providers)) {
                next[k] = {
                  limit: Math.max(1, Number(v?.limit || 5)),
                  queueTimeoutMs: Math.max(0, Number(v?.queueTimeoutMs || 0)),
                }
              }
              concurrencyProviders = next
            }
          }
        } catch {}
      }
      if (warpRes) {
        warpStatus = warpRes
        warpExitIp = warpRes.exitIp ?? null
      }
      if (cfg) {
        proxyEnabled = Boolean(cfg.proxyEnabled)
        proxyPoolId = cfg.proxyPoolId || ''
        proxyUrl = cfg.proxyUrl || ''
        proxyList = Array.isArray(cfg.proxyList) ? cfg.proxyList : []
        rotationStrategy = cfg.rotationStrategy || 'failover'
        rotationTrigger = cfg.rotationTrigger || 'on_limit'
        rotationOrder = cfg.rotationOrder || 'loop'
        fallbackConditions = Array.isArray(cfg.fallbackConditions)
          ? cfg.fallbackConditions
          : ['429', '403', '401', '5xx', 'network']
        proxyProviders = Array.isArray(cfg.proxyProviders) ? cfg.proxyProviders : []
        autoFallbackOnLimit = cfg.autoFallbackOnLimit !== false
        autoRotateKeylessOn429 = cfg.autoRotateKeylessOn429 !== false
        keylessRouteTarget = cfg.keylessRouteTarget || 'proxy'
        warpEnabled = Boolean(cfg.warpEnabled)
        warpMode = cfg.warpMode || 'proxy'
        warpSocksUrl = cfg.warpSocksUrl || 'socks5://127.0.0.1:40000'
        warpLicenseKey = cfg.warpLicenseKey || ''
        warpAcceptTos = Boolean(cfg.warpAcceptTos)
        warpProviders = Array.isArray(cfg.warpProviders) ? cfg.warpProviders : []
      }
    } finally {
      loading = false
    }
  })

  async function saveConcurrencyConfig(showToast = true) {
    savingConcurrency = true
    statusMsg = null
    try {
      await api.updateSettings({
        concurrencyConfig: JSON.stringify({
          enabled: concurrencyEnabled,
          providers: concurrencyProviders,
        }),
      })
      if (showToast) {
        statusMsg = { kind: 'ok', text: 'Concurrency limits saved.' }
      }
    } catch (err) {
      statusMsg = { kind: 'err', text: err instanceof Error ? err.message : String(err) }
    } finally {
      savingConcurrency = false
    }
  }

  function toggleConcurrencyProvider(providerId: string) {
    const next = { ...concurrencyProviders }
    if (next[providerId]) {
      delete next[providerId]
    } else {
      next[providerId] = { limit: 5, queueTimeoutMs: 15000 }
    }
    concurrencyProviders = next
  }

  function updateConcurrencyEntry(providerId: string, field: 'limit' | 'queueTimeoutMs', value: number) {
    const current = concurrencyProviders[providerId]
    if (!current) return
    const nextVal = field === 'limit' ? Math.max(1, Math.floor(value || 1)) : Math.max(0, Math.floor(value || 0))
    concurrencyProviders = {
      ...concurrencyProviders,
      [providerId]: {
        ...current,
        [field]: nextVal,
      },
    }
  }

  async function saveConfig(showToast = true) {
    saving = true
    statusMsg = null
    try {
      await api.updateProxyIpConfig({
        proxyEnabled,
        proxyPoolId,
        proxyUrl: proxyUrl.trim(),
        proxyList,
        rotationStrategy,
        rotationTrigger,
        rotationOrder,
        fallbackConditions,
        proxyProviders,
        autoFallbackOnLimit,
        autoRotateKeylessOn429,
        keylessRouteTarget,
        warpEnabled,
        warpMode,
        warpSocksUrl: warpSocksUrl.trim(),
        warpLicenseKey: warpLicenseKey.trim(),
        warpAcceptTos,
        warpProviders,
      })
      if (showToast) {
        statusMsg = { kind: 'ok', text: 'Proxy IP configuration saved' }
        setTimeout(() => {
          if (statusMsg?.kind === 'ok') statusMsg = null
        }, 2500)
      }
    } catch (err) {
      statusMsg = { kind: 'err', text: err instanceof Error ? err.message : String(err) }
    } finally {
      saving = false
    }
  }

  function isChecked(providerId: string): boolean {
    return activeSelectedIds.includes(providerId)
  }

  function toggleProvider(providerId: string) {
    if (activeSubTab === 'proxy') {
      proxyProviders = proxyProviders.includes(providerId)
        ? proxyProviders.filter((id) => id !== providerId)
        : [...proxyProviders, providerId]
    } else {
      warpProviders = warpProviders.includes(providerId)
        ? warpProviders.filter((id) => id !== providerId)
        : [...warpProviders, providerId]
    }
    void saveConfig(false)
  }

  function selectAllProviders() {
    const allIds = filteredProviders.map((p) => p.id)
    if (activeSubTab === 'proxy') {
      proxyProviders = Array.from(new Set([...proxyProviders, ...allIds]))
    } else {
      warpProviders = Array.from(new Set([...warpProviders, ...allIds]))
    }
    void saveConfig(false)
  }

  function clearProviders() {
    if (activeSubTab === 'proxy') {
      proxyProviders = []
    } else {
      warpProviders = []
    }
    void saveConfig(false)
  }

  function addProxiesFromInput() {
    const lines = newProxyInput
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
    if (lines.length === 0) return
    const next = [...proxyList]
    for (const url of lines) {
      if (!next.some((p) => p.url === url)) {
        next.push({ url, enabled: true })
      }
    }
    proxyList = next
    if (!proxyEnabled) proxyEnabled = true
    newProxyInput = ''
    void saveConfig(false)
  }

  function removeProxyItem(url: string) {
    proxyList = proxyList.filter((p) => p.url !== url)
    void saveConfig(false)
  }

  async function refreshWarpStatus() {
    checkingWarp = true
    warpFeedback = { kind: 'info', text: 'Checking warp-cli status...' }
    try {
      warpStatus = await api.getWarpCliStatus(true)
      warpExitIp = warpStatus.exitIp ?? null
      warpFeedback = warpStatus.installed
        ? { kind: 'ok', text: `Found at ${warpStatus.path}` }
        : { kind: 'info', text: 'warp-cli is not installed yet.' }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      warpFeedback = { kind: 'err', text: msg }
      statusMsg = { kind: 'err', text: msg }
    } finally {
      checkingWarp = false
    }
  }

  async function installWarp() {
    installingWarp = true
    statusMsg = null
    warpInstallCmd = null
    warpFeedback = { kind: 'info', text: 'Checking permissions and installing cloudflare-warp...' }
    try {
      const res = await api.installWarpCli()
      if (res.command && !res.installed) {
        warpInstallCmd = res.command
      }
      if (res.installed || res.alreadyInstalled) {
        warpStatus = {
          installed: true,
          path: res.path ?? '/usr/bin/warp-cli',
          version: res.version ?? null,
          connected: Boolean(res.connected),
          statusText: res.statusText ?? 'Installed',
        }
        warpFeedback = { kind: 'ok', text: `WARP CLI installed at ${warpStatus.path}` }
        statusMsg = { kind: 'ok', text: `WARP CLI installed at ${warpStatus.path}` }
      } else {
        const msg = res.error || 'WARP CLI installation requires sudo'
        warpFeedback = { kind: 'err', text: msg }
        statusMsg = { kind: 'err', text: msg }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      warpFeedback = { kind: 'err', text: msg }
      statusMsg = { kind: 'err', text: msg }
    } finally {
      installingWarp = false
    }
  }

  let warpPollTimer: ReturnType<typeof setTimeout> | null = null

  function scheduleWarpPoll(attemptsLeft = 10) {
    if (warpPollTimer) clearTimeout(warpPollTimer)
    if (attemptsLeft <= 0) return
    warpPollTimer = setTimeout(async () => {
      try {
        const next = await api.getWarpCliStatus(true)
        warpStatus = next
        warpExitIp = next.exitIp ?? null
        if (next.connected) {
          warpFeedback = { kind: 'ok', text: 'Cloudflare WARP connected.' }
          appendWarpIpLog(`Connected -> Current IP: ${next.exitIp || 'Unknown'}`)
          return
        }
        if (next.connecting) {
          warpFeedback = { kind: 'info', text: next.statusText || 'Connecting to Cloudflare WARP...' }
          scheduleWarpPoll(attemptsLeft - 1)
        }
      } catch {}
    }, 2000)
  }

  async function toggleWarpConnection() {
    if (!warpStatus?.installed) return
    const wasActive = warpStatus.connected || Boolean(warpStatus.connecting)
    connectingWarp = true
    statusMsg = null
    try {
      const res = wasActive ? await api.disconnectWarpCli() : await api.connectWarpCli()
      warpStatus = {
        installed: res.installed,
        path: res.path,
        version: res.version,
        connected: res.connected,
        connecting: Boolean(res.connecting),
        statusText: res.statusText,
        exitIp: res.connected ? (res as { exitIp?: string | null }).exitIp ?? null : null,
      }
      if (!wasActive) {
        warpExitIp = (res as { exitIp?: string | null }).exitIp ?? null
        warpIpHistory = null
        if (res.connected) {
          warpFeedback = { kind: 'ok', text: 'Cloudflare WARP connected.' }
          appendWarpIpLog(`Connected -> Current IP: ${warpExitIp || 'Unknown'}`)
        } else if (res.connecting) {
          warpFeedback = { kind: 'info', text: res.statusText || 'Connecting to Cloudflare WARP...' }
          scheduleWarpPoll(10)
        } else if (res.statusText) {
          warpFeedback = { kind: 'err', text: res.statusText }
        }
      } else {
        if (warpPollTimer) clearTimeout(warpPollTimer)
        const prevIp = warpExitIp
        warpExitIp = null
        warpIpHistory = null
        if (!res.connected && !res.connecting) {
          warpFeedback = { kind: 'info', text: 'Cloudflare WARP disconnected.' }
          appendWarpIpLog(`Disconnected${prevIp ? ` (Old IP: ${prevIp})` : ''}`)
        }
      }
      if (!res.ok && res.error) {
        warpFeedback = { kind: 'err', text: res.error }
        statusMsg = { kind: 'err', text: res.error }
      }
    } catch (err) {
      statusMsg = { kind: 'err', text: err instanceof Error ? err.message : String(err) }
    } finally {
      connectingWarp = false
    }
  }

  async function rotateWarpIp() {
    if (!warpStatus?.installed || !warpStatus.connected) return
    rotatingWarp = true
    statusMsg = null
    warpFeedback = null
    try {
      const res = await api.rotateWarpCli()
      warpStatus = {
        installed: res.installed,
        path: res.path,
        version: res.version,
        connected: res.connected,
        statusText: res.statusText,
        exitIp: res.newIp ?? res.exitIp ?? null,
      }
      warpExitIp = res.newIp ?? res.exitIp ?? null
      warpIpHistory = {
        oldIp: res.oldIp ?? null,
        newIp: res.newIp ?? null,
      }
      if (res.ok) {
        appendWarpIpLog(`Rotated -> Old IP: ${res.oldIp || 'Unknown'} | New IP: ${res.newIp || 'Unknown'}`)
      } else {
        const msg = res.error || 'Failed to rotate WARP IP'
        warpFeedback = { kind: 'err', text: msg }
        statusMsg = { kind: 'err', text: msg }
        appendWarpIpLog(`Rotate failed -> ${msg}`)
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      warpFeedback = { kind: 'err', text: msg }
      statusMsg = { kind: 'err', text: msg }
    } finally {
      rotatingWarp = false
    }
  }

  function copyWarpCommand() {
    if (!warpInstallCmd || typeof navigator === 'undefined' || !navigator.clipboard) return
    void navigator.clipboard.writeText(warpInstallCmd)
    copiedWarpCmd = true
    setTimeout(() => (copiedWarpCmd = false), 2000)
  }
</script>

<div class="space-y-5">
  <div class="flex flex-wrap items-center justify-between gap-3">
    <div>
      <h1 class="text-xl font-semibold text-text-main flex items-center gap-2">
        <Globe class="w-5 h-5 text-brand-400" />
        <span>Proxy IP</span>
      </h1>
      <p class="text-xs text-text-muted mt-0.5">
        Configure Proxy or Cloudflare WARP and select which providers route through each IP.
      </p>
    </div>

    <button
      type="button"
      onclick={() => saveConfig(true)}
      disabled={saving || loading}
      class="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 hover:bg-brand-500 px-3.5 py-2 text-xs font-semibold text-white transition-colors cursor-pointer disabled:opacity-50"
    >
      {#if saving}
        <Loader2 class="w-3.5 h-3.5 animate-spin" />
      {:else}
        <Save class="w-3.5 h-3.5" />
      {/if}
      <span>{saving ? 'Saving...' : 'Save Settings'}</span>
    </button>
  </div>

  {#if statusMsg}
    <div
      class="rounded-xl border px-3.5 py-2.5 text-xs font-medium flex items-center gap-2 {statusMsg.kind === 'ok'
        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
        : 'border-red-500/30 bg-red-500/10 text-red-300'}"
    >
      <span>{statusMsg.text}</span>
    </div>
  {/if}

  <!-- Tab Bar -->
  <div class="inline-flex rounded-xl border border-border bg-surface-2 p-1 gap-1">
    <button
      type="button"
      onclick={() => (activeSubTab = 'proxy')}
      class="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-all cursor-pointer {activeSubTab === 'proxy'
        ? 'bg-surface text-brand-400 shadow-sm border border-border-subtle'
        : 'text-text-muted hover:text-text-main'}"
    >
      <Wifi class="w-3.5 h-3.5" />
      <span>Proxy</span>
      <span class="rounded-full bg-surface-3 px-1.5 py-0.5 text-[10px] font-mono text-text-muted">
        {proxyProviders.length}
      </span>
    </button>

    <button
      type="button"
      onclick={() => (activeSubTab = 'warp')}
      class="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-all cursor-pointer {activeSubTab === 'warp'
        ? 'bg-surface text-brand-400 shadow-sm border border-border-subtle'
        : 'text-text-muted hover:text-text-main'}"
    >
      <Shield class="w-3.5 h-3.5" />
      <span>Cloudflare WARP</span>
      <span class="rounded-full bg-surface-3 px-1.5 py-0.5 text-[10px] font-mono text-text-muted">
        {warpProviders.length}
      </span>
    </button>

    <button
      type="button"
      onclick={() => (activeSubTab = 'concurrency')}
      class="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-all cursor-pointer {activeSubTab === 'concurrency'
        ? 'bg-surface text-brand-400 shadow-sm border border-border-subtle'
        : 'text-text-muted hover:text-text-main'}"
    >
      <RefreshCw class="w-3.5 h-3.5" />
      <span>Concurrency Limits</span>
      <span class="rounded-full bg-surface-3 px-1.5 py-0.5 text-[10px] font-mono text-text-muted">
        {concurrencySelectedCount}
      </span>
    </button>
  </div>

  <!-- Tab Config Card -->
  {#if activeSubTab === 'concurrency'}
    <div class="rounded-2xl border border-border bg-surface-1 p-4 space-y-4">
      <div class="flex items-center justify-between gap-3">
        <div>
          <h2 class="text-sm font-semibold text-text-main">Upstream Provider Concurrency Limits</h2>
          <p class="text-xs text-text-muted">
            Sirf selected providers par concurrency limit lagegi. Unselected providers par koi limit nahi. Agar switch OFF ho to kisi par bhi limit nahi lagegi.
          </p>
        </div>
        <div class="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onclick={() => saveConcurrencyConfig(true)}
            disabled={savingConcurrency}
            class="inline-flex items-center gap-1.5 rounded-lg bg-brand-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-50 cursor-pointer"
          >
            {#if savingConcurrency}
              <Loader2 class="w-3.5 h-3.5 animate-spin" />
            {:else}
              <Save class="w-3.5 h-3.5" />
            {/if}
            <span>Save</span>
          </button>
          <button
            type="button"
            role="switch"
            aria-checked={concurrencyEnabled}
            aria-label="Enable Concurrency Limits"
            onclick={() => {
              concurrencyEnabled = !concurrencyEnabled
              void saveConcurrencyConfig(false)
            }}
            class="relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 {concurrencyEnabled ? 'bg-emerald-500' : 'bg-zinc-700'}"
          >
            <span
              class="pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition duration-200 {concurrencyEnabled ? 'translate-x-4' : 'translate-x-0'}"
            ></span>
          </button>
        </div>
      </div>

      <div class="flex items-center justify-between gap-2">
        <div class="relative flex-1 max-w-sm">
          <Search class="w-3.5 h-3.5 text-text-subtle absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            bind:value={providerSearch}
            placeholder="Search providers..."
            class="w-full rounded-lg border border-border bg-surface pl-8 pr-3 py-1.5 text-xs text-text-main placeholder:text-text-subtle focus:outline-none focus:border-brand-500"
          />
        </div>
        {#if concurrencySelectedCount > 0}
          <button
            type="button"
            onclick={() => {
              concurrencyProviders = {}
            }}
            class="rounded-lg border border-border px-2.5 py-1.5 text-xs text-text-muted hover:text-red-400 hover:bg-surface-2 cursor-pointer"
          >
            Clear Selected ({concurrencySelectedCount})
          </button>
        {/if}
      </div>

      {#if loading}
        <div class="py-8 text-center text-xs text-text-muted">Loading providers...</div>
      {:else if filteredProviders.length === 0}
        <div class="py-8 text-center text-xs text-text-muted">No providers found.</div>
      {:else}
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {#each filteredProviders as prov (prov.id)}
            {@const entry = concurrencyProviders[prov.id]}
            {@const checked = Boolean(entry)}
            <div
              class="rounded-xl border p-3 transition-all {checked
                ? 'border-emerald-500/45 bg-emerald-500/10'
                : 'border-border bg-surface'}"
            >
              <button
                type="button"
                onclick={() => toggleConcurrencyProvider(prov.id)}
                class="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
              >
                <div class="flex items-center gap-2.5 min-w-0">
                  <ProviderIcon id={prov.id} name={prov.name} size="md" class="shrink-0" />
                  <div class="min-w-0">
                    <div class="text-xs font-semibold text-text-main truncate">{prov.name}</div>
                    <div class="text-[11px] text-text-subtle truncate font-mono">
                      {checked ? `Limit: ${entry.limit} · Queue: ${Number((entry.queueTimeoutMs / 1000).toFixed(2))}s` : 'No limit'}
                    </div>
                  </div>
                </div>
                <span
                  class="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors {checked
                    ? 'border-emerald-500 bg-emerald-500 text-white'
                    : 'border-border bg-surface-2 text-transparent'}"
                >
                  <Check class="w-3.5 h-3.5" />
                </span>
              </button>

              {#if checked && entry}
                <div class="mt-3 pt-2.5 border-t border-border/60 grid grid-cols-2 gap-2">
                  <label class="space-y-1">
                    <span class="block text-[10px] font-medium text-text-muted">Max Concurrent</span>
                    <input
                      type="number"
                      min="1"
                      value={entry.limit}
                      oninput={(e) => updateConcurrencyEntry(prov.id, 'limit', Number((e.currentTarget as HTMLInputElement).value))}
                      class="w-full rounded-md border border-border bg-surface px-2 py-1 text-xs font-mono text-text-main focus:outline-none focus:border-brand-500"
                    />
                  </label>
                  <label class="space-y-1">
                    <span class="block text-[10px] font-medium text-text-muted">Queue Timeout (ms)</span>
                    <input
                      type="number"
                      min="0"
                      step="1000"
                      value={entry.queueTimeoutMs}
                      oninput={(e) => updateConcurrencyEntry(prov.id, 'queueTimeoutMs', Number((e.currentTarget as HTMLInputElement).value))}
                      class="w-full rounded-md border border-border bg-surface px-2 py-1 text-xs font-mono text-text-main focus:outline-none focus:border-brand-500"
                    />
                  </label>
                </div>
              {/if}
            </div>
          {/each}
        </div>
      {/if}
    </div>
  {:else if activeSubTab === 'proxy'}
    <div class="rounded-2xl border border-border bg-surface-1 p-4 space-y-4">
      <div class="flex items-center justify-between gap-3">
        <div>
          <h2 class="text-sm font-semibold text-text-main">Proxy Settings</h2>
          <p class="text-xs text-text-muted">
            Route checked providers through a Proxy Pool or custom HTTP/SOCKS5 proxy URL.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={proxyEnabled}
          aria-label="Enable Proxy"
          onclick={() => {
            proxyEnabled = !proxyEnabled
            void saveConfig(false)
          }}
          class="relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 {proxyEnabled ? 'bg-emerald-500' : 'bg-zinc-700'}"
        >
          <span
            class="pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition duration-200 {proxyEnabled ? 'translate-x-4' : 'translate-x-0'}"
          ></span>
        </button>
      </div>

      <div class="space-y-2">
        <div class="text-xs font-medium text-text-muted">IP Rotation Condition</div>
        <div class="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onclick={() => {
              rotationTrigger = rotationTrigger === 'every_request' ? 'on_limit' : 'every_request'
              void saveConfig(false)
            }}
            class="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer {rotationTrigger === 'every_request'
              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
              : 'border-border bg-surface text-text-muted hover:text-text-main'}"
          >
            <Check class="w-3 h-3 {rotationTrigger === 'every_request' ? 'opacity-100' : 'opacity-25'}" />
            <span>Every Request</span>
          </button>

          {#each ROTATION_CONDITIONS as cond (cond.id)}
            {@const active = fallbackConditions.includes(cond.id)}
            <button
              type="button"
              onclick={() => {
                fallbackConditions = active
                  ? fallbackConditions.filter((c) => c !== cond.id)
                  : [...fallbackConditions, cond.id]
                void saveConfig(false)
              }}
              class="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer {active
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-border bg-surface text-text-muted hover:text-text-main'}"
            >
              <Check class="w-3 h-3 {active ? 'opacity-100' : 'opacity-25'}" />
              <span>{cond.label}</span>
            </button>
          {/each}
        </div>
      </div>

      <!-- List of Proxies -->
      <div class="rounded-xl border border-border/80 bg-surface p-3.5 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <div>
            <div class="text-xs font-semibold text-text-main">
              List of Proxies ({proxyList.filter((p) => p.enabled).length} active / {proxyList.length} total)
            </div>
            <div class="text-[11px] text-text-muted">
              Add one or more HTTP/HTTPS/SOCKS5 proxies (one per line) to rotate IPs for checked providers.
            </div>
          </div>
          <button
            type="button"
            onclick={addProxiesFromInput}
            class="inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand-600 hover:bg-brand-500 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer shrink-0"
          >
            <Plus class="w-3.5 h-3.5" />
            <span>Add Proxies</span>
          </button>
        </div>

        <div>
          <textarea
            bind:value={newProxyInput}
            rows="2"
            placeholder="http://user:pass@ip1:port&#10;socks5://user:pass@ip2:port"
            class="w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs font-mono text-text-main"
          ></textarea>
        </div>

        {#if proxyList.length > 0}
          <div class="space-y-1.5 max-h-48 overflow-y-auto custom-scrollbar">
            {#each proxyList as item, idx (item.url)}
              <div class="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface-2 px-2.5 py-1.5">
                <div class="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={item.enabled}
                    aria-label="Toggle proxy {item.url}"
                    onclick={() => {
                      proxyList = proxyList.map((p, i) => (i === idx ? { ...p, enabled: !p.enabled } : p))
                      void saveConfig(false)
                    }}
                    class="relative inline-flex h-4 w-7 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 {item.enabled ? 'bg-emerald-500' : 'bg-zinc-700'}"
                  >
                    <span
                      class="pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow transition duration-200 {item.enabled ? 'translate-x-3' : 'translate-x-0'}"
                    ></span>
                  </button>
                  <span class="font-mono text-xs text-text-main truncate">{item.url}</span>
                </div>
                <button
                  type="button"
                  onclick={() => removeProxyItem(item.url)}
                  class="rounded p-1 text-text-muted hover:text-red-400 cursor-pointer shrink-0"
                  title="Remove proxy"
                >
                  <Trash2 class="w-3.5 h-3.5" />
                </button>
              </div>
            {/each}
          </div>
        {/if}
      </div>

      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-border/70 bg-surface px-3 py-2.5">
        <div>
          <div class="text-xs font-semibold text-text-main">Proxy Selection By</div>
          <div class="text-[11px] text-text-muted">
            Automatically switch to the provider's configured Proxy / WARP IP when a rate limit or IP ban occurs.
          </div>
        </div>
        <div class="inline-flex rounded-lg border border-border bg-surface-2 p-0.5 gap-0.5 shrink-0">
          {#each [
            { value: 'loop', label: 'Loop' },
            { value: 'sequential', label: 'Sequential' },
            { value: 'random', label: 'Random' },
          ] as btn (btn.value)}
            <button
              type="button"
              onclick={() => {
                rotationOrder = btn.value as 'loop' | 'sequential' | 'random'
                void saveConfig(false)
              }}
              class="rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer {rotationOrder === btn.value
                ? 'bg-brand-600 text-white'
                : 'text-text-muted hover:text-text-main'}"
            >
              {btn.label}
            </button>
          {/each}
        </div>
      </div>
    </div>
  {:else}
    <div class="rounded-2xl border border-border bg-surface-1 p-4 space-y-4">
      <!-- Top Header: Title + Status Badge + Connect/Disconnect Switch -->
      <div class="flex items-center justify-between gap-3">
        <div class="space-y-0.5">
          <div class="flex items-center gap-2">
            <h2 class="text-sm font-semibold text-text-main">Cloudflare WARP Settings</h2>
            {#if connectingWarp}
              <span class="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                <Loader2 class="w-2.5 h-2.5 animate-spin" />
                <span>{warpStatus?.connected ? 'Disconnecting...' : 'Connecting...'}</span>
              </span>
            {:else if !warpStatus?.installed}
              <span class="rounded-full border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                Not Installed
              </span>
            {:else if warpStatus.connected}
              <span class="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                Connected
              </span>
            {:else if warpStatus.connecting}
              <span class="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                <Loader2 class="w-2.5 h-2.5 animate-spin" />
                <span>Connecting...</span>
              </span>
            {:else}
              <span class="rounded-full border border-border bg-surface-2 px-2 py-0.5 text-[10px] font-semibold text-text-muted">
                Disconnected
              </span>
            {/if}
          </div>
          <p class="text-xs text-text-muted">
            Toggle to connect or disconnect Cloudflare WARP and route checked providers.
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={warpStatus?.installed ? (warpStatus.connected || Boolean(warpStatus.connecting)) : warpEnabled}
          aria-label="Connect or Disconnect Cloudflare WARP"
          disabled={connectingWarp || rotatingWarp}
          onclick={async () => {
            if (warpStatus?.installed) {
              const targetOn = !(warpStatus.connected || Boolean(warpStatus.connecting))
              warpEnabled = targetOn
              await saveConfig(false)
              await toggleWarpConnection()
            } else {
              warpEnabled = !warpEnabled
              await saveConfig(false)
            }
          }}
          class="relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 disabled:opacity-50 {(warpStatus?.installed ? (warpStatus.connected || Boolean(warpStatus.connecting)) : warpEnabled) ? 'bg-emerald-500' : 'bg-zinc-700'}"
        >
          <span
            class="pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition duration-200 {(warpStatus?.installed ? (warpStatus.connected || Boolean(warpStatus.connecting)) : warpEnabled) ? 'translate-x-4' : 'translate-x-0'}"
          ></span>
        </button>
      </div>

      <!-- Block 1: CLI Status & Install Instructions -->
      <div class="rounded-xl border border-border/80 bg-surface p-3.5 space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="space-y-0.5">
            <div class="flex items-center gap-2">
              <Terminal class="w-3.5 h-3.5 text-brand-400" />
              <span class="text-xs font-semibold text-text-main">Cloudflare WARP CLI (`warp-cli`)</span>
              {#if warpStatus?.installed}
                <span class="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                  Installed
                </span>
              {:else}
                <span class="rounded-full border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                  Not Installed
                </span>
              {/if}
            </div>
            <div class="text-[11px] font-mono text-text-muted flex flex-wrap items-center gap-x-1.5 gap-y-1">
              <span>Path: <span class="text-text-main">{warpStatus?.path || 'Not found'}</span></span>
              {#if warpStatus?.version}
                <span>· {warpStatus.version}</span>
              {/if}
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onclick={refreshWarpStatus}
              disabled={checkingWarp}
              class="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs text-text-muted hover:text-text-main hover:bg-surface-2 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw class="w-3.5 h-3.5 {checkingWarp ? 'animate-spin' : ''}" />
              <span>Check</span>
            </button>

            {#if !warpStatus?.installed}
              <button
                type="button"
                onclick={installWarp}
                disabled={installingWarp}
                class="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 hover:bg-brand-500 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
              >
                {#if installingWarp}
                  <Loader2 class="w-3.5 h-3.5 animate-spin" />
                {:else}
                  <Download class="w-3.5 h-3.5" />
                {/if}
                <span>{installingWarp ? 'Installing...' : 'Install WARP CLI'}</span>
              </button>
            {/if}
          </div>
        </div>

        {#if warpFeedback}
          <div
            class="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium {warpFeedback.kind === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : warpFeedback.kind === 'err'
                ? 'border-red-500/30 bg-red-500/10 text-red-300'
                : 'border-border bg-surface-2 text-text-muted'}"
          >
            <span>{warpFeedback.text}</span>
            {#if warpFeedback.kind === 'err' && !warpAcceptTos}
              <button
                type="button"
                disabled={connectingWarp || saving}
                onclick={async () => {
                  warpAcceptTos = true
                  warpEnabled = true
                  await saveConfig(false)
                  await toggleWarpConnection()
                }}
                class="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer disabled:opacity-50 shrink-0"
              >
                <Check class="w-3 h-3" />
                <span>Accept & Connect WARP</span>
              </button>
            {/if}
          </div>
        {/if}

        {#if warpInstallCmd}
          <div class="rounded-lg border border-amber-500/30 bg-amber-950/20 p-2.5 space-y-1.5">
            <div class="flex items-center justify-between gap-2 text-[11px] text-amber-200">
              <span>Run this command with sudo to install `cloudflare-warp`:</span>
              <button
                type="button"
                onclick={copyWarpCommand}
                class="inline-flex items-center gap-1 rounded border border-amber-500/40 px-2 py-0.5 text-[10px] font-mono hover:bg-amber-500/15 cursor-pointer"
              >
                {#if copiedWarpCmd}
                  <Check class="w-3 h-3 text-emerald-400" />
                  <span>Copied</span>
                {:else}
                  <Copy class="w-3 h-3" />
                  <span>Copy</span>
                {/if}
              </button>
            </div>
            <pre class="overflow-x-auto text-[10px] font-mono text-text-main whitespace-pre-wrap break-all">{warpInstallCmd}</pre>
          </div>
        {/if}
      </div>

      <!-- Block 2: Separate WARP IP & Rotation Section -->
      <div class="rounded-xl border border-border/80 bg-surface p-3.5 space-y-3">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="space-y-1.5 min-w-0">
            <div class="text-xs font-semibold text-text-main">WARP IP Address</div>
            <div class="flex flex-wrap items-center gap-3 text-xs font-mono">
              {#if warpIpHistory}
                <span class="text-text-muted">
                  Old IP: <span class="text-text-main">{warpIpHistory.oldIp || 'Unknown'}</span>
                </span>
                <span class="text-text-muted">→</span>
                <span class="text-text-muted">
                  New IP: <span class="text-emerald-300 font-semibold">{warpIpHistory.newIp || 'Unknown'}</span>
                </span>
              {:else if warpStatus?.connected}
                <span class="text-text-muted">
                  Current IP: <span class="text-emerald-300 font-semibold">{warpExitIp || 'Checking...'}</span>
                </span>
              {:else}
                <span class="text-text-muted">
                  Current IP: <span class="text-text-subtle">Disconnected (turn on switch above to connect)</span>
                </span>
              {/if}
            </div>
          </div>

          <button
            type="button"
            onclick={rotateWarpIp}
            disabled={!warpStatus?.installed || !warpStatus?.connected || rotatingWarp || connectingWarp}
            class="inline-flex items-center justify-center gap-1.5 rounded-lg border border-brand-500/40 bg-brand-600/20 hover:bg-brand-600/30 px-3.5 py-2 text-xs font-semibold text-brand-300 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
          >
            <RefreshCw class="w-3.5 h-3.5 {rotatingWarp ? 'animate-spin' : ''}" />
            <span>{rotatingWarp ? 'Rotating...' : 'Rotate IP'}</span>
          </button>
        </div>

        <div class="space-y-1.5">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] font-medium text-text-muted">IP Rotation Log (Last 10)</span>
            {#if warpIpLogs.length > 0}
              <button
                type="button"
                onclick={clearWarpIpLogs}
                class="text-[11px] text-text-subtle hover:text-text-main cursor-pointer"
              >
                Clear
              </button>
            {/if}
          </div>
          <textarea
            readonly
            rows="4"
            value={warpIpLogs.length > 0 ? warpIpLogs.join('\n') : 'No IP rotation logs yet. Connect or rotate WARP IP to record history.'}
            class="w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-[11px] font-mono text-text-muted resize-y"
          ></textarea>
        </div>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div class="flex flex-col gap-1">
          <span class="text-xs font-medium text-text-muted">WARP Mode</span>
          <CustomSelect
            bind:value={warpMode}
            ariaLabel="WARP Mode"
            size="md"
            options={[
              { value: 'proxy', label: 'SOCKS5 Proxy (warp-cli proxy)' },
              { value: 'warp', label: 'WARP Tunnel' },
              { value: 'warp+doh', label: 'WARP + DoH' },
            ]}
            onChange={() => void saveConfig(false)}
          />
          <p class="text-[11px] text-text-muted leading-snug">
            {#if warpMode === 'proxy'}
              Recommended for per-provider routing: creates a local SOCKS5 proxy so only checked providers use WARP IP.
            {:else if warpMode === 'warp'}
              Routes all system traffic through Cloudflare's encrypted WARP tunnel (device-wide).
            {:else}
              Routes all system traffic through the WARP tunnel with encrypted DNS-over-HTTPS (DoH) for DNS privacy.
            {/if}
          </p>
        </div>

        <label class="flex flex-col gap-1">
          <span class="text-xs font-medium text-text-muted">WARP SOCKS5 Endpoint</span>
          <input
            bind:value={warpSocksUrl}
            onchange={() => void saveConfig(false)}
            placeholder="socks5://127.0.0.1:40000"
            class="rounded-lg border border-border bg-surface px-3 py-2 text-xs font-mono text-text-main"
          />
        </label>

        <label class="flex flex-col gap-1">
          <span class="text-xs font-medium text-text-muted">WARP+ License Key (optional)</span>
          <input
            bind:value={warpLicenseKey}
            onchange={() => void saveConfig(false)}
            placeholder="Optional WARP+ key"
            class="rounded-lg border border-border bg-surface px-3 py-2 text-xs font-mono text-text-main"
          />
        </label>
      </div>

      <div class="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-2/60 px-3 py-2.5">
        <div>
          <div class="text-xs font-medium text-text-main">Accept Cloudflare WARP Terms of Service & Policy</div>
          <p class="text-[11px] text-text-muted">
            Required for first-time warp-cli registration (--accept-tos) from the UI without terminal prompts.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={warpAcceptTos}
          aria-label="Accept Cloudflare WARP Terms of Service & Policy"
          onclick={() => {
            warpAcceptTos = !warpAcceptTos
            void saveConfig(false)
          }}
          class="relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 {warpAcceptTos ? 'bg-emerald-500' : 'bg-zinc-700'}"
        >
          <span
            class="pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition duration-200 {warpAcceptTos ? 'translate-x-4' : 'translate-x-0'}"
          ></span>
        </button>
      </div>
    </div>
  {/if}

  <!-- Providers List with Checkmarks -->
  <div class="rounded-2xl border border-border bg-surface-1 p-4 space-y-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h3 class="text-sm font-semibold text-text-main">
          {activeSubTab === 'proxy' ? 'Proxy Providers' : 'Cloudflare WARP Providers'}
        </h3>
        <p class="text-xs text-text-muted">
          Check the providers you want to route through {activeSubTab === 'proxy' ? 'Proxy' : 'Cloudflare WARP'}.
        </p>
      </div>

      <div class="flex items-center gap-2">
        <div class="relative">
          <Search class="w-3.5 h-3.5 text-text-subtle absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            bind:value={providerSearch}
            placeholder="Search providers..."
            class="rounded-lg border border-border bg-surface pl-8 pr-3 py-1.5 text-xs text-text-main w-44 sm:w-56"
          />
        </div>
        <button
          type="button"
          onclick={selectAllProviders}
          class="rounded-lg border border-border px-2.5 py-1.5 text-xs text-text-muted hover:text-text-main hover:bg-surface-2 cursor-pointer"
        >
          Select All
        </button>
        {#if activeSelectedIds.length > 0}
          <button
            type="button"
            onclick={clearProviders}
            class="rounded-lg border border-border px-2.5 py-1.5 text-xs text-text-muted hover:text-red-400 hover:bg-surface-2 cursor-pointer"
          >
            Clear
          </button>
        {/if}
      </div>
    </div>

    {#if loading}
      <div class="py-8 text-center text-xs text-text-muted">Loading providers...</div>
    {:else if filteredProviders.length === 0}
      <div class="py-8 text-center text-xs text-text-muted">No providers found.</div>
    {:else}
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {#each filteredProviders as prov (prov.id)}
          {@const checked = isChecked(prov.id)}
          <button
            type="button"
            onclick={() => toggleProvider(prov.id)}
            class="flex items-center justify-between gap-3 rounded-xl border p-3 text-left transition-all cursor-pointer {checked
              ? 'border-emerald-500/45 bg-emerald-500/10'
              : 'border-border bg-surface hover:bg-surface-2'}"
          >
            <div class="flex items-center gap-2.5 min-w-0">
              <ProviderIcon id={prov.id} name={prov.name} size="md" class="shrink-0" />
              <div class="min-w-0">
                <div class="flex items-center gap-1.5 min-w-0">
                  <span class="text-xs font-semibold text-text-main truncate">{prov.name}</span>
                  {#if prov.hasKeyless}
                    <span class="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.2 text-[9px] font-semibold text-amber-300 shrink-0">
                      No API Key
                    </span>
                  {/if}
                </div>
                <div class="text-[11px] text-text-subtle truncate font-mono">
                  {prov.activeConnections}/{prov.totalConnections} active connections
                </div>
              </div>
            </div>
            <span
              class="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors {checked
                ? 'border-emerald-500 bg-emerald-500 text-white'
                : 'border-border bg-surface-2 text-transparent'}"
            >
              <Check class="w-3.5 h-3.5" />
            </span>
          </button>
        {/each}
      </div>
    {/if}
  </div>
</div>
