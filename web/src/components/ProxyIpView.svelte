<script lang="ts">
  import { onMount } from 'svelte'
  import { api, type Connection, type ProxyPool } from '../api/client'
  import { Check, Copy, Download, Globe, Loader2, Plus, RefreshCw, Save, Search, Shield, Terminal, Trash2, Wifi } from 'lucide-svelte'

  interface Props {
    connections?: Connection[]
  }

  let { connections = [] }: Props = $props()

  type SubTab = 'proxy' | 'warp'

  let activeSubTab = $state<SubTab>('proxy')
  let loading = $state(true)
  let saving = $state(false)
  let statusMsg = $state<{ kind: 'ok' | 'err'; text: string } | null>(null)
  let providerSearch = $state('')

  let proxyPools = $state<ProxyPool[]>([])
  let proxyEnabled = $state(false)
  let proxyPoolId = $state('')
  let proxyUrl = $state('')
  let proxyList = $state<Array<{ url: string; label?: string; enabled: boolean }>>([])
  let newProxyInput = $state('')
  let rotationStrategy = $state<'round-robin' | 'random' | 'failover'>('round-robin')
  let proxyProviders = $state<string[]>([])
  let autoFallbackOnLimit = $state(true)
  let autoRotateKeylessOn429 = $state(true)
  let keylessRouteTarget = $state<'proxy' | 'warp' | 'both'>('both')

  let warpEnabled = $state(false)
  let warpMode = $state('proxy')
  let warpSocksUrl = $state('socks5://127.0.0.1:40000')
  let warpLicenseKey = $state('')
  let warpProviders = $state<string[]>([])

  let warpStatus = $state<{
    installed: boolean
    path: string | null
    version: string | null
    connected: boolean
    statusText: string
  } | null>(null)
  let checkingWarp = $state(false)
  let installingWarp = $state(false)
  let connectingWarp = $state(false)
  let warpInstallCmd = $state<string | null>(null)
  let warpFeedback = $state<{ kind: 'ok' | 'err' | 'info'; text: string } | null>(null)
  let copiedWarpCmd = $state(false)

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
      const keyless = c.authType === 'none' || !c.apiKey || String(c.apiKey).startsWith('sk-demo')
      const existing = map.get(id)
      if (!existing) {
        map.set(id, {
          id,
          name: c.name && id.startsWith('openai-compatible-chat-') ? c.name.replace(/\s+Primary$/i, '') : id,
          totalConnections: 1,
          activeConnections: c.isActive !== false ? 1 : 0,
          hasKeyless: keyless,
        })
      } else {
        existing.totalConnections += 1
        if (c.isActive !== false) existing.activeConnections += 1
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
    loading = true
    try {
      const [cfg, poolsRes, warpRes] = await Promise.all([
        api.getProxyIpConfig().catch(() => null),
        api.getProxyPools().catch(() => ({ proxyPools: [] })),
        api.getWarpCliStatus().catch(() => null),
      ])
      proxyPools = poolsRes?.proxyPools ?? []
      if (warpRes) warpStatus = warpRes
      if (cfg) {
        proxyEnabled = Boolean(cfg.proxyEnabled)
        proxyPoolId = cfg.proxyPoolId || ''
        proxyUrl = cfg.proxyUrl || ''
        proxyList = Array.isArray(cfg.proxyList) ? cfg.proxyList : []
        rotationStrategy = cfg.rotationStrategy || 'round-robin'
        proxyProviders = Array.isArray(cfg.proxyProviders) ? cfg.proxyProviders : []
        autoFallbackOnLimit = cfg.autoFallbackOnLimit !== false
        autoRotateKeylessOn429 = cfg.autoRotateKeylessOn429 !== false
        keylessRouteTarget = cfg.keylessRouteTarget || 'both'
        warpEnabled = Boolean(cfg.warpEnabled)
        warpMode = cfg.warpMode || 'proxy'
        warpSocksUrl = cfg.warpSocksUrl || 'socks5://127.0.0.1:40000'
        warpLicenseKey = cfg.warpLicenseKey || ''
        warpProviders = Array.isArray(cfg.warpProviders) ? cfg.warpProviders : []
      }
    } finally {
      loading = false
    }
  })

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
        proxyProviders,
        autoFallbackOnLimit,
        autoRotateKeylessOn429,
        keylessRouteTarget,
        warpEnabled,
        warpMode,
        warpSocksUrl: warpSocksUrl.trim(),
        warpLicenseKey: warpLicenseKey.trim(),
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
      warpStatus = await api.getWarpCliStatus()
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

  async function toggleWarpConnection() {
    if (!warpStatus?.installed) return
    connectingWarp = true
    statusMsg = null
    try {
      const res = warpStatus.connected ? await api.disconnectWarpCli() : await api.connectWarpCli()
      warpStatus = {
        installed: res.installed,
        path: res.path,
        version: res.version,
        connected: res.connected,
        statusText: res.statusText,
      }
      if (!res.ok && res.error) {
        statusMsg = { kind: 'err', text: res.error }
      }
    } catch (err) {
      statusMsg = { kind: 'err', text: err instanceof Error ? err.message : String(err) }
    } finally {
      connectingWarp = false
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
  </div>

  <!-- Tab Config Card -->
  {#if activeSubTab === 'proxy'}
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

      <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
        <label class="flex flex-col gap-1">
          <span class="text-xs font-medium text-text-muted">IP Rotation Strategy</span>
          <select
            bind:value={rotationStrategy}
            onchange={() => void saveConfig(false)}
            class="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-text-main"
          >
            <option value="round-robin">Round-Robin (Rotate every request)</option>
            <option value="random">Random IP per request</option>
            <option value="failover">Failover only on Limit / Ban</option>
          </select>
        </label>

        <label class="flex flex-col gap-1">
          <span class="text-xs font-medium text-text-muted">Proxy Pool (optional)</span>
          <select
            bind:value={proxyPoolId}
            class="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-text-main"
          >
            <option value="">Use Rotating Proxy List / URL</option>
            {#each proxyPools as pool (pool.id)}
              <option value={pool.id}>{pool.name} ({pool.proxyUrl})</option>
            {/each}
          </select>
        </label>

        <label class="flex flex-col gap-1">
          <span class="text-xs font-medium text-text-muted">Single Fallback Proxy URL (optional)</span>
          <input
            bind:value={proxyUrl}
            placeholder="http://user:pass@host:port or socks5://127.0.0.1:1080"
            class="rounded-lg border border-border bg-surface px-3 py-2 text-xs font-mono text-text-main"
          />
        </label>
      </div>

      <!-- Multi-Proxy IP Rotation List -->
      <div class="rounded-xl border border-border/80 bg-surface p-3.5 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <div>
            <div class="text-xs font-semibold text-text-main">
              Rotating Proxy IPs ({proxyList.filter((p) => p.enabled).length} active / {proxyList.length} total)
            </div>
            <div class="text-[11px] text-text-muted">
              Add one or more HTTP/HTTPS/SOCKS5 proxies (one per line) to rotate IPs for checked providers.
            </div>
          </div>
        </div>

        <div class="flex flex-col sm:flex-row gap-2">
          <textarea
            bind:value={newProxyInput}
            rows="2"
            placeholder="http://user:pass@ip1:port&#10;socks5://user:pass@ip2:port"
            class="flex-1 min-w-0 rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs font-mono text-text-main"
          ></textarea>
          <button
            type="button"
            onclick={addProxiesFromInput}
            class="inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand-600 hover:bg-brand-500 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer shrink-0 self-start sm:self-stretch"
          >
            <Plus class="w-3.5 h-3.5" />
            <span>Add Proxies</span>
          </button>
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

      <div class="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-surface px-3 py-2.5">
        <div>
          <div class="text-xs font-semibold text-text-main">Auto-Fallback on Limit / Ban (429 / 403)</div>
          <div class="text-[11px] text-text-muted">
            Automatically switch to the provider's configured Proxy / WARP IP when a rate limit or IP ban occurs.
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={autoFallbackOnLimit}
          aria-label="Toggle auto-fallback on limit or ban"
          onclick={() => {
            autoFallbackOnLimit = !autoFallbackOnLimit
            void saveConfig(false)
          }}
          class="relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 {autoFallbackOnLimit ? 'bg-emerald-500' : 'bg-zinc-700'}"
        >
          <span
            class="pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition duration-200 {autoFallbackOnLimit ? 'translate-x-4' : 'translate-x-0'}"
          ></span>
        </button>
      </div>

      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-border/70 bg-surface px-3 py-2.5">
        <div>
          <div class="text-xs font-semibold text-text-main">Auto-Rotate Keyless / Free Providers on 429</div>
          <div class="text-[11px] text-text-muted">
            For providers without an API key, automatically rotate IP on 429 using your chosen target below.
          </div>
        </div>
        <div class="flex items-center gap-2.5 shrink-0">
          <select
            bind:value={keylessRouteTarget}
            onchange={() => void saveConfig(false)}
            disabled={!autoRotateKeylessOn429}
            class="rounded-lg border border-border bg-surface-2 px-2.5 py-1.5 text-xs text-text-main disabled:opacity-50"
          >
            <option value="both">Proxy IP + Cloudflare WARP</option>
            <option value="proxy">Proxy IP Only</option>
            <option value="warp">Cloudflare WARP Only</option>
          </select>
          <button
            type="button"
            role="switch"
            aria-checked={autoRotateKeylessOn429}
            aria-label="Toggle auto-rotate keyless providers on 429"
            onclick={() => {
              autoRotateKeylessOn429 = !autoRotateKeylessOn429
              void saveConfig(false)
            }}
            class="relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 {autoRotateKeylessOn429 ? 'bg-emerald-500' : 'bg-zinc-700'}"
          >
            <span
              class="pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition duration-200 {autoRotateKeylessOn429 ? 'translate-x-4' : 'translate-x-0'}"
            ></span>
          </button>
        </div>
      </div>
    </div>
  {:else}
    <div class="rounded-2xl border border-border bg-surface-1 p-4 space-y-4">
      <div class="flex items-center justify-between gap-3">
        <div>
          <h2 class="text-sm font-semibold text-text-main">Cloudflare WARP Settings</h2>
          <p class="text-xs text-text-muted">
            Route checked providers through Cloudflare WARP local SOCKS5 proxy.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={warpEnabled}
          aria-label="Enable Cloudflare WARP"
          onclick={() => {
            warpEnabled = !warpEnabled
            void saveConfig(false)
          }}
          class="relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 {warpEnabled ? 'bg-emerald-500' : 'bg-zinc-700'}"
        >
          <span
            class="pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition duration-200 {warpEnabled ? 'translate-x-4' : 'translate-x-0'}"
          ></span>
        </button>
      </div>

      <!-- WARP CLI Install, Check & Path -->
      <div class="rounded-xl border border-border/80 bg-surface p-3.5 space-y-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="space-y-0.5">
            <div class="flex items-center gap-2">
              <Terminal class="w-3.5 h-3.5 text-brand-400" />
              <span class="text-xs font-semibold text-text-main">Cloudflare WARP CLI (`warp-cli`)</span>
              {#if warpStatus?.installed}
                <span class="rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                  {warpStatus.connected ? 'Connected' : 'Installed'}
                </span>
              {:else}
                <span class="rounded-full border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                  Not Installed
                </span>
              {/if}
            </div>
            <div class="text-[11px] font-mono text-text-muted">
              Path: <span class="text-text-main">{warpStatus?.path || 'Not found'}</span>
              {#if warpStatus?.version}
                · {warpStatus.version}
              {/if}
              {#if warpStatus?.statusText && warpStatus.installed}
                · {warpStatus.statusText}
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
            {:else}
              <button
                type="button"
                onclick={toggleWarpConnection}
                disabled={connectingWarp}
                class="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-50 {warpStatus.connected ? 'bg-amber-600 hover:bg-amber-500' : 'bg-emerald-600 hover:bg-emerald-500'}"
              >
                {#if connectingWarp}
                  <Loader2 class="w-3.5 h-3.5 animate-spin" />
                {/if}
                <span>{warpStatus.connected ? 'Disconnect WARP' : 'Connect WARP'}</span>
              </button>
            {/if}
          </div>
        </div>

        {#if warpFeedback}
          <div
            class="rounded-lg border px-2.5 py-1.5 text-[11px] font-medium {warpFeedback.kind === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : warpFeedback.kind === 'err'
                ? 'border-red-500/30 bg-red-500/10 text-red-300'
                : 'border-border bg-surface-2 text-text-muted'}"
          >
            {warpFeedback.text}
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

      <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
        <label class="flex flex-col gap-1">
          <span class="text-xs font-medium text-text-muted">WARP Mode</span>
          <select
            bind:value={warpMode}
            class="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-text-main"
          >
            <option value="proxy">SOCKS5 Proxy (warp-cli proxy)</option>
            <option value="warp">WARP Tunnel</option>
            <option value="warp+doh">WARP + DoH</option>
          </select>
        </label>

        <label class="flex flex-col gap-1">
          <span class="text-xs font-medium text-text-muted">WARP SOCKS5 Endpoint</span>
          <input
            bind:value={warpSocksUrl}
            placeholder="socks5://127.0.0.1:40000"
            class="rounded-lg border border-border bg-surface px-3 py-2 text-xs font-mono text-text-main"
          />
        </label>

        <label class="flex flex-col gap-1">
          <span class="text-xs font-medium text-text-muted">WARP+ License Key (optional)</span>
          <input
            bind:value={warpLicenseKey}
            placeholder="Optional WARP+ key"
            class="rounded-lg border border-border bg-surface px-3 py-2 text-xs font-mono text-text-main"
          />
        </label>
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
