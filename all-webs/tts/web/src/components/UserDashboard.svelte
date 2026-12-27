<script lang="ts">
  import { onDestroy, onMount } from 'svelte'
  import {
    apiFetch,
    fmtDate,
    fmtNumber,
    type ApiKeyItem,
    type PlanItem,
    type UsageLogItem,
    type UserProfile,
  } from '../lib/api'
  import Logo from './Logo.svelte'

  let {
    user,
    theme = 'dark',
    onUserUpdate,
    onLogout,
    onBackHome,
    onOpenContact,
  }: {
    user: UserProfile
    theme: 'dark' | 'light'
    onUserUpdate: (u: UserProfile) => void
    onLogout: () => void
    onBackHome: () => void
    onOpenContact: () => void
  } = $props()

  type Tab = 'analytics' | 'profile' | 'keys' | 'plans' | 'usage' | 'docs'
  let activeTab = $state<Tab>('analytics')
  let mobileMenuOpen = $state(false)

  // Analytics state
  let loading = $state(false)
  let notice = $state('')
  let error = $state('')
  let summary = $state({
    chars_used: user.chars_used,
    chars_limit: user.chars_limit,
    clones_used: user.clones_used,
    clones_limit: user.clones_limit,
    total_requests: 0,
    active_keys: 0,
    avg_latency_ms: 0,
  })
  let breakdown = $state<Record<string, number>>({ tts: 0, stt: 0, stream: 0, clone: 0 })
  let daily = $state<Array<{ date: string; chars: number }>>([])

  // Profile state
  let profileName = $state(user.name)
  let newPassword = $state('')

  // Keys state
  let keys = $state<ApiKeyItem[]>([])
  let keyName = $state('')
  let keyScope = $state<'all' | 'tts' | 'stt'>('tts')
  let newlyCreatedKey = $state('')

  // Plans state
  let plans = $state<PlanItem[]>([])

  // Usage state
  let usageLogs = $state<UsageLogItem[]>([])
  let usageFilter = $state('all')

  // Docs state
  let docTab = $state<'tts' | 'stt' | 'stream' | 'clone'>('tts')
  let copiedDoc = $state(false)

  // Promo Offer Countdown Banner
  const OFFER_DURATION_MS = 14 * 3600 * 1000 + 37 * 60 * 1000 + 42 * 1000
  let showOfferBanner = $state(true)
  let offerSec = $state(Math.floor(OFFER_DURATION_MS / 1000))
  let offerTimer: ReturnType<typeof setInterval> | null = null
  const offerHH = $derived(String(Math.floor(offerSec / 3600)).padStart(2, '0'))
  const offerMM = $derived(String(Math.floor((offerSec % 3600) / 60)).padStart(2, '0'))
  const offerSS = $derived(String(offerSec % 60).padStart(2, '0'))

  onMount(() => {
    try {
      const savedEnd = Number(localStorage.getItem('spoken_tts_offer_end') || '0')
      const end = savedEnd > Date.now() ? savedEnd : Date.now() + OFFER_DURATION_MS
      localStorage.setItem('spoken_tts_offer_end', String(end))
      const tick = () => {
        offerSec = Math.max(0, Math.floor((end - Date.now()) / 1000))
      }
      tick()
      offerTimer = setInterval(tick, 1000)
    } catch {
      offerTimer = setInterval(() => {
        if (offerSec > 0) offerSec -= 1
      }, 1000)
    }
  })

  onDestroy(() => {
    if (offerTimer) clearInterval(offerTimer)
  })

  const DOC_SNIPPETS: Record<'tts' | 'stt' | 'stream' | 'clone', { title: string; method: string; path: string; desc: string; code: string }> = {
    tts: {
      title: 'Text-to-Speech (TTS)',
      method: 'POST',
      path: '/v1/audio/speech',
      desc: 'Generate studio-quality WAV speech from text using built-in or cloned voices.',
      code: `curl -X POST https://api.spokentts.com/v1/audio/speech \\
  -H "Authorization: Bearer YOUR_TTS_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"spoken-tts-25","voice":"en-us-f","input":"Hello from SpokenTTS!"}' \\
  --output output.wav`,
    },
    stt: {
      title: 'Speech-to-Text (STT)',
      method: 'POST',
      path: '/v1/audio/transcriptions',
      desc: 'Transcribe audio files (MP3, WAV, M4A, WebM) into accurate text with timestamps.',
      code: `curl -X POST https://api.spokentts.com/v1/audio/transcriptions \\
  -H "Authorization: Bearer YOUR_STT_API_KEY" \\
  -F "model=whisper-api-v1" \\
  -F "file=@recording.wav" \\
  -F "language=en"`,
    },
    stream: {
      title: 'Live Audio Streaming',
      method: 'POST',
      path: '/v1/audio/stream',
      desc: 'Stream low-latency audio chunks in real time using NDJSON.',
      code: `curl -N -X POST https://api.spokentts.com/v1/audio/stream \\
  -H "Authorization: Bearer YOUR_TTS_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"spoken-tts-25","voice":"ur-pk-m","input":"Live stream test."}'`,
    },
    clone: {
      title: 'Voice Cloning',
      method: 'POST',
      path: '/v1/voices/clone',
      desc: 'Create a reusable voice profile from a clean 5-10 second audio sample.',
      code: `curl -X POST https://api.spokentts.com/v1/voices/clone \\
  -H "Authorization: Bearer YOUR_TTS_API_KEY" \\
  -F "name=My Studio Voice" \\
  -F "language=en" \\
  -F "sample=@reference.wav"`,
    },
  }

  const maxDaily = $derived(Math.max(100, ...daily.map((d) => d.chars)))
  const quotaPct = $derived(Math.min(100, Math.round((summary.chars_used / Math.max(1, summary.chars_limit)) * 100)))

  const isLight = $derived(theme === 'light')
  const cardCls = $derived(
    isLight
      ? 'border-rose-200/80 bg-white/90 text-zinc-900'
      : 'border-white/10 bg-[#120408]/85 text-rose-50',
  )
  const sidebarCls = $derived(
    isLight
      ? 'border-rose-300/60 bg-gradient-to-br from-[#fcf4f7] via-[#f5e9ee] to-[#efe1e7] text-zinc-900'
      : 'border-rose-400/20 bg-gradient-to-br from-[#1d090f] via-[#0d0508] to-[#070305] text-rose-50',
  )

  function showNotice(msg: string) {
    notice = msg
    error = ''
    setTimeout(() => { if (notice === msg) notice = '' }, 3200)
  }

  async function loadAll() {
    loading = true
    error = ''
    try {
      const [an, ks, pl, us] = await Promise.all([
        apiFetch('/api/user/analytics'),
        apiFetch<{ keys: ApiKeyItem[] }>('/api/user/keys'),
        apiFetch<{ plans: PlanItem[] }>('/api/plans'),
        apiFetch<{ logs: UsageLogItem[] }>(`/api/user/usage?kind=${usageFilter}`),
      ])
      summary = an.summary
      breakdown = an.breakdown
      daily = an.daily
      keys = ks.keys
      plans = pl.plans
      usageLogs = us.logs
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to load dashboard data.'
    } finally {
      loading = false
    }
  }

  async function loadUsage() {
    try {
      const us = await apiFetch<{ logs: UsageLogItem[] }>(`/api/user/usage?kind=${usageFilter}`)
      usageLogs = us.logs
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to load usage logs.'
    }
  }

  async function saveProfile(e: Event) {
    e.preventDefault()
    error = ''
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/user/profile', {
        method: 'PUT',
        body: JSON.stringify({ name: profileName, new_password: newPassword || undefined }),
      })
      onUserUpdate(res.user)
      newPassword = ''
      showNotice('Profile updated successfully.')
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to update profile.'
    }
  }

  async function createKey(e: Event) {
    e.preventDefault()
    if (!keyName.trim()) return
    error = ''
    try {
      const res = await apiFetch<{ key: ApiKeyItem }>('/api/user/keys', {
        method: 'POST',
        body: JSON.stringify({ name: keyName.trim(), scope: keyScope }),
      })
      newlyCreatedKey = res.key.raw_key || ''
      keys = [res.key, ...keys]
      keyName = ''
      summary = { ...summary, active_keys: summary.active_keys + 1 }
      showNotice('API key generated. Copy it now before leaving this tab.')
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to create API key.'
    }
  }

  async function deleteKey(id: string) {
    error = ''
    try {
      await apiFetch(`/api/user/keys/${id}`, { method: 'DELETE' })
      keys = keys.filter((k) => k.id !== id)
      summary = { ...summary, active_keys: Math.max(0, summary.active_keys - 1) }
      showNotice('API key revoked.')
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to revoke key.'
    }
  }

  async function subscribePlan(planId: string) {
    error = ''
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/user/plan/subscribe', {
        method: 'POST',
        body: JSON.stringify({ plan_id: planId }),
      })
      onUserUpdate(res.user)
      summary = {
        ...summary,
        chars_limit: res.user.chars_limit,
        clones_limit: res.user.clones_limit,
      }
      showNotice(`Plan updated to ${res.user.plan_name}!`)
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to switch plan.'
    }
  }

  function copyText(text: string, isDoc = false) {
    try {
      navigator.clipboard?.writeText(text)
      if (isDoc) {
        copiedDoc = true
        setTimeout(() => (copiedDoc = false), 1800)
      } else {
        showNotice('Copied to clipboard!')
      }
    } catch {}
  }

  onMount(loadAll)

  const NAV: Array<{ id: Tab; label: string; icon: string }> = [
    { id: 'analytics', label: 'Analytics', icon: 'M3 3v18h18M7 16v-5M12 16V8M17 16v-3' },
    { id: 'profile', label: 'Profile & Status', icon: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z' },
    { id: 'keys', label: 'API Keys', icon: 'M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4' },
    { id: 'plans', label: 'Plans & Billing', icon: 'M2 7h20v12H2zM2 11h20M6 15h4' },
    { id: 'usage', label: 'Usage', icon: 'M12 8v4l3 3m6-3a9 9 0 1 1-18 0 9 9 0 0 1 18 0z' },
    { id: 'docs', label: 'API Docs (TTS/STT)', icon: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 4.5A2.5 2.5 0 0 1 6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15z' },
  ]
</script>

<div class="min-h-screen flex flex-col lg:flex-row {isLight ? 'bg-[#fff7f8] text-zinc-900' : 'bg-[#090103] text-rose-50'}">
  <!-- Mobile Top Header -->
  <div class="flex items-center justify-between border-b px-4 py-3 lg:hidden {sidebarCls}">
    <div class="flex items-center gap-2 font-bold">
      <span class="h-2.5 w-2.5 rounded-full bg-rose-400"></span>
      <span>SpokenTTS Dashboard</span>
    </div>
    <button
      type="button"
      onclick={() => (mobileMenuOpen = !mobileMenuOpen)}
      class="cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold {isLight ? 'border-rose-200' : 'border-white/15'}"
    >
      {mobileMenuOpen ? 'Close' : 'Menu'}
    </button>
  </div>

  <!-- Sidebar -->
  <aside
    class="relative w-full shrink-0 overflow-hidden border-r p-5 flex-col justify-between lg:flex lg:w-64 lg:min-h-screen {sidebarCls} {mobileMenuOpen ? 'flex' : 'hidden'}"
  >
    <div class="gv-card-felt pointer-events-none absolute inset-0" aria-hidden="true"></div>
    <div class="gv-card-glow pointer-events-none absolute inset-0" aria-hidden="true"></div>
    <div class="relative z-10">
      <!-- Brand -->
      <button type="button" onclick={onBackHome} class="cursor-pointer text-left">
        <Logo size="md" subtitle="User Dashboard" {theme} />
      </button>

      <!-- User Status Card -->
      <div class="mt-5 rounded-2xl border p-3.5 {cardCls}">
        <div class="flex items-center justify-between gap-2">
          <span class="truncate text-xs font-bold">{user.name}</span>
          <span class="rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase {user.status === 'active'
            ? 'bg-emerald-500/20 text-emerald-300'
            : 'bg-red-500/20 text-red-300'}">
            {user.status}
          </span>
        </div>
        <div class="mt-0.5 truncate text-[11px] opacity-60">{user.email}</div>
        <div class="mt-2.5 flex items-center justify-between text-[11px]">
          <span class="opacity-65">Active Plan</span>
          <span class="font-mono font-bold text-rose-400 uppercase">{user.plan_name}</span>
        </div>
      </div>

      <!-- Nav Items -->
      <nav class="mt-5 flex flex-col gap-1">
        {#each NAV as item}
          <button
            type="button"
            onclick={() => { activeTab = item.id; mobileMenuOpen = false }}
            class="flex cursor-pointer items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm transition-all {activeTab === item.id
              ? 'bg-gradient-to-br from-[#fafafa] via-[#e4e4e7] to-[#b4b4bd] text-[#19070c] border border-white/60 font-bold shadow-[0_6px_20px_rgba(255,255,255,0.14)]'
              : 'border border-transparent font-medium opacity-75 hover:opacity-100 hover:bg-white/5'}"
          >
            <svg class="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <path d={item.icon}></path>
            </svg>
            <span>{item.label}</span>
          </button>
        {/each}
      </nav>
    </div>

    <!-- Bottom Actions -->
    <div class="relative z-10 mt-6 flex flex-col gap-2 border-t pt-4 {isLight ? 'border-rose-200' : 'border-white/10'}">
      <button
        type="button"
        onclick={onOpenContact}
        class="cursor-pointer rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors {isLight
          ? 'border-rose-200 hover:bg-rose-100'
          : 'border-white/12 hover:bg-white/5'}"
      >
        Contact Support
      </button>
      <button
        type="button"
        onclick={onBackHome}
        class="cursor-pointer rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors {isLight
          ? 'border-zinc-200 hover:bg-zinc-100'
          : 'border-white/12 hover:bg-white/5'}"
      >
        ← Back to Studio
      </button>
      <button
        type="button"
        onclick={onLogout}
        class="cursor-pointer rounded-xl border border-red-400/30 bg-red-500/10 px-3.5 py-2 text-xs font-bold text-red-300 hover:bg-red-500/20"
      >
        Logout
      </button>
    </div>
  </aside>

  <!-- Main Content -->
  <main class="flex-1 flex flex-col overflow-x-hidden">
    <!-- Top Live Offer Countdown Banner (flush to top, left & right with table felt theme) -->
    {#if showOfferBanner && offerSec > 0}
      <div
        class="relative w-full overflow-hidden border-b px-4 py-3 sm:px-6 {isLight
          ? 'border-rose-300/60 bg-gradient-to-br from-[#fcf4f7] via-[#f5e9ee] to-[#efe1e7] text-zinc-900'
          : 'border-rose-400/20 bg-gradient-to-br from-[#1d090f] via-[#0d0508] to-[#070305] text-rose-50 shadow-[inset_0_1px_0_rgba(255,228,230,0.08)]'}"
      >
        <div class="gv-card-felt pointer-events-none absolute inset-0" aria-hidden="true"></div>
        <div class="gv-card-glow pointer-events-none absolute inset-0" aria-hidden="true"></div>
        <div class="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div class="flex flex-wrap items-center gap-3">
            <span
              class="inline-flex items-center gap-2 rounded-lg border px-4 py-1.5 text-xs font-mono font-bold uppercase tracking-[0.16em] {isLight
                ? 'border-zinc-900 bg-zinc-950 text-white shadow-sm'
                : 'border-white/20 bg-black text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_4px_14px_rgba(0,0,0,0.55)]'}"
            >
              <span class="h-2 w-2 rounded-full bg-rose-400 animate-pulse"></span>
              50% Off Deal
            </span>
            <span class="text-xs font-semibold sm:text-sm">
              Upgrade to <span class="text-rose-300">Pro Plan</span> and get 50% off before the timer ends!
            </span>
          </div>

          <div class="flex flex-wrap items-center gap-3">
            <div class="flex items-center gap-1.5 font-mono text-sm sm:text-base font-extrabold tracking-tight">
              <span class="min-w-[54px] rounded-lg border px-2.5 py-1 text-center {isLight ? 'bg-white/90 text-rose-700 border-rose-200 shadow-sm' : 'bg-black/55 text-white border-rose-400/30 shadow-[inset_0_1px_0_rgba(255,228,230,0.1)]'}">{offerHH}<span class="ml-0.5 text-[11px] font-semibold opacity-65">h</span></span>
              <span class="text-rose-400/70">:</span>
              <span class="min-w-[54px] rounded-lg border px-2.5 py-1 text-center {isLight ? 'bg-white/90 text-rose-700 border-rose-200 shadow-sm' : 'bg-black/55 text-white border-rose-400/30 shadow-[inset_0_1px_0_rgba(255,228,230,0.1)]'}">{offerMM}<span class="ml-0.5 text-[11px] font-semibold opacity-65">m</span></span>
              <span class="text-rose-400/70">:</span>
              <span class="min-w-[54px] rounded-lg border px-2.5 py-1 text-center {isLight ? 'bg-white/90 text-rose-700 border-rose-200 shadow-sm' : 'bg-black/55 text-rose-300 border-rose-400/30 shadow-[inset_0_1px_0_rgba(255,228,230,0.1)]'}">{offerSS}<span class="ml-0.5 text-[11px] font-semibold opacity-65">s</span></span>
            </div>
            <button
              type="button"
              onclick={() => (activeTab = 'plans')}
              class="api-unlock-btn cursor-pointer rounded-full px-4 py-1.5 text-xs font-bold transition-all hover:-translate-y-0.5 active:scale-[0.98]"
            >
              Claim Offer
            </button>
            <button
              type="button"
              aria-label="Dismiss offer banner"
              onclick={() => (showOfferBanner = false)}
              class="cursor-pointer rounded-full p-1 opacity-60 hover:opacity-100"
            >
              ✕
            </button>
          </div>
        </div>
      </div>
    {/if}

    <div class="flex-1 p-5 sm:p-8">

    {#if notice}
      <div class="mb-5 rounded-2xl border border-emerald-400/40 bg-emerald-500/15 px-4 py-3 text-xs font-medium text-emerald-300">
        {notice}
      </div>
    {/if}
    {#if error}
      <div class="mb-5 rounded-2xl border border-red-400/40 bg-red-500/15 px-4 py-3 text-xs font-medium text-red-300">
        {error}
      </div>
    {/if}

    {#if activeTab === 'analytics'}
      <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-2xl font-bold tracking-tight">Analytics Overview</h1>
          <p class="text-sm opacity-65">Your TTS, STT, streaming, and voice cloning metrics.</p>
        </div>
        <button
          type="button"
          onclick={loadAll}
          class="cursor-pointer rounded-full border px-4 py-1.5 text-xs font-semibold {isLight ? 'border-rose-200 hover:bg-rose-50' : 'border-white/15 hover:bg-white/10'}"
        >
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      <!-- KPI Grid -->
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div class="rounded-2xl border p-5 {cardCls}">
          <div class="text-xs opacity-60">Characters Used</div>
          <div class="mt-2 text-2xl font-bold">{fmtNumber(summary.chars_used)}</div>
          <div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div class="h-full rounded-full bg-rose-400" style="width: {quotaPct}%"></div>
          </div>
          <div class="mt-1.5 text-[11px] opacity-60">{quotaPct}% of {fmtNumber(summary.chars_limit)}</div>
        </div>
        <div class="rounded-2xl border p-5 {cardCls}">
          <div class="text-xs opacity-60">Total Requests</div>
          <div class="mt-2 text-2xl font-bold">{fmtNumber(summary.total_requests)}</div>
          <div class="mt-1.5 text-[11px] opacity-60">Avg latency: {summary.avg_latency_ms} ms</div>
        </div>
        <div class="rounded-2xl border p-5 {cardCls}">
          <div class="text-xs opacity-60">Active API Keys</div>
          <div class="mt-2 text-2xl font-bold">{summary.active_keys}</div>
          <div class="mt-1.5 text-[11px] opacity-60">TTS &amp; STT endpoints ready</div>
        </div>
        <div class="rounded-2xl border p-5 {cardCls}">
          <div class="text-xs opacity-60">Active Plan</div>
          <div class="mt-2 text-2xl font-bold uppercase text-rose-400">{user.plan_name}</div>
          <div class="mt-1.5 text-[11px] opacity-60">Clones: {summary.clones_used} / {summary.clones_limit}</div>
        </div>
      </div>

      <!-- Charts Row -->
      <div class="mt-6 grid grid-cols-1 gap-5 xl:grid-cols-3">
        <div class="xl:col-span-2 rounded-2xl border p-5 {cardCls}">
          <h2 class="text-sm font-bold">Last 7 Days Character Usage</h2>
          <div class="mt-5 flex h-44 items-end gap-3">
            {#each daily as d}
              <div class="flex flex-1 flex-col items-center gap-2">
                <div class="text-[10px] font-mono opacity-60">{d.chars > 0 ? d.chars : ''}</div>
                <div class="w-full rounded-t-xl bg-white/5 flex items-end h-32">
                  <div
                    class="w-full rounded-t-xl bg-gradient-to-t from-rose-600 to-rose-300 transition-all"
                    style="height: {Math.max(4, Math.round((d.chars / maxDaily) * 100))}%"
                  ></div>
                </div>
                <div class="text-[10px] font-mono opacity-60">{d.date.slice(5)}</div>
              </div>
            {/each}
          </div>
        </div>

        <div class="rounded-2xl border p-5 {cardCls}">
          <h2 class="text-sm font-bold">Usage Breakdown</h2>
          <div class="mt-4 flex flex-col gap-3.5">
            {#each ['tts', 'stt', 'stream', 'clone'] as kind}
              {@const count = breakdown[kind] || 0}
              {@const pct = summary.total_requests ? Math.round((count / summary.total_requests) * 100) : 0}
              <div>
                <div class="flex justify-between text-xs font-medium">
                  <span class="uppercase">{kind}</span>
                  <span class="font-mono opacity-70">{count} ({pct}%)</span>
                </div>
                <div class="mt-1.5 h-2 rounded-full bg-white/10 overflow-hidden">
                  <div class="h-full rounded-full bg-rose-400" style="width: {pct}%"></div>
                </div>
              </div>
            {/each}
          </div>
        </div>
      </div>

    {:else if activeTab === 'profile'}
      <h1 class="text-2xl font-bold tracking-tight">Profile &amp; Account Status</h1>
      <p class="mt-1 text-sm opacity-65">Manage your personal details, password, and account status.</p>

      <div class="mt-6 grid grid-cols-1 gap-5 max-w-2xl">
        <div class="rounded-2xl border p-5 flex items-center justify-between {cardCls}">
          <div>
            <div class="text-xs opacity-60">Account Status</div>
            <div class="mt-1 text-lg font-bold capitalize">{user.status}</div>
            <div class="text-xs opacity-60">Role: {user.role.toUpperCase()} · Member since {fmtDate(user.created_at)}</div>
          </div>
          <span class="rounded-full border px-4 py-1.5 text-xs font-bold uppercase {user.status === 'active'
            ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
            : 'border-red-400/40 bg-red-500/15 text-red-300'}">
            {user.status}
          </span>
        </div>

        <form onsubmit={saveProfile} class="rounded-2xl border p-6 flex flex-col gap-4 {cardCls}">
          <label class="flex flex-col gap-1.5 text-xs font-medium">
            <span class="opacity-75">Full Name</span>
            <input
              type="text"
              required
              bind:value={profileName}
              class="rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-rose-400 {isLight
                ? 'border-zinc-200 bg-zinc-50'
                : 'border-white/12 bg-black/40'}"
            />
          </label>
          <label class="flex flex-col gap-1.5 text-xs font-medium">
            <span class="opacity-75">Email (read-only)</span>
            <input
              type="email"
              value={user.email}
              disabled
              class="rounded-xl border px-3.5 py-2.5 text-sm opacity-60 {isLight
                ? 'border-zinc-200 bg-zinc-100'
                : 'border-white/10 bg-black/25'}"
            />
          </label>
          <label class="flex flex-col gap-1.5 text-xs font-medium">
            <span class="opacity-75">New Password (optional, 6+ chars)</span>
            <input
              type="password"
              bind:value={newPassword}
              placeholder="Leave blank to keep current password"
              class="rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-rose-400 {isLight
                ? 'border-zinc-200 bg-zinc-50'
                : 'border-white/12 bg-black/40'}"
            />
          </label>
          <button type="submit" class="w-fit cursor-pointer rounded-full bg-rose-500 px-6 py-2.5 text-sm font-bold text-white hover:bg-rose-400">
            Save Changes
          </button>
        </form>
      </div>

    {:else if activeTab === 'keys'}
      <h1 class="text-2xl font-bold tracking-tight">API Keys</h1>
      <p class="mt-1 text-sm opacity-65">Generate scoped API keys for TTS, STT, or full access.</p>

      <form onsubmit={createKey} class="mt-6 flex flex-wrap items-end gap-3 rounded-2xl border p-5 {cardCls}">
        <label class="flex flex-1 min-w-[200px] flex-col gap-1.5 text-xs font-medium">
          <span class="opacity-75">Key Name</span>
          <input
            type="text"
            required
            bind:value={keyName}
            placeholder="e.g. Mobile App TTS Key"
            class="rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-rose-400 {isLight
              ? 'border-zinc-200 bg-zinc-50'
              : 'border-white/12 bg-black/40'}"
          />
        </label>
        <label class="flex flex-col gap-1.5 text-xs font-medium">
          <span class="opacity-75">Scope</span>
          <select
            bind:value={keyScope}
            class="rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-rose-400 {isLight
              ? 'border-zinc-200 bg-zinc-50'
              : 'border-white/12 bg-black/40'}"
          >
            <option value="tts">TTS Only</option>
            <option value="stt">STT Only</option>
            <option value="all">All (TTS + STT)</option>
          </select>
        </label>
        <button type="submit" class="cursor-pointer rounded-full bg-rose-500 px-6 py-2.5 text-sm font-bold text-white hover:bg-rose-400">
          + Generate Key
        </button>
      </form>

      {#if newlyCreatedKey}
        <div class="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/40 bg-amber-500/15 p-4 text-xs">
          <div>
            <div class="font-bold text-amber-300">Copy your new API key (shown once):</div>
            <code class="mt-1 block font-mono text-sm break-all">{newlyCreatedKey}</code>
          </div>
          <button
            type="button"
            onclick={() => copyText(newlyCreatedKey)}
            class="cursor-pointer rounded-full bg-amber-400 px-4 py-1.5 text-xs font-bold text-black hover:bg-amber-300"
          >
            Copy Key
          </button>
        </div>
      {/if}

      <div class="mt-5 overflow-x-auto rounded-2xl border {cardCls}">
        <table class="w-full text-left text-xs">
          <thead class="border-b opacity-65 {isLight ? 'border-rose-100' : 'border-white/10'}">
            <tr>
              <th class="px-4 py-3">Name</th>
              <th class="px-4 py-3">Key Prefix</th>
              <th class="px-4 py-3">Scope</th>
              <th class="px-4 py-3">Created</th>
              <th class="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {#each keys as k (k.id)}
              <tr class="border-b last:border-0 {isLight ? 'border-rose-100' : 'border-white/5'}">
                <td class="px-4 py-3 font-semibold">{k.name}</td>
                <td class="px-4 py-3 font-mono">{k.key_prefix}</td>
                <td class="px-4 py-3"><span class="rounded-full bg-rose-500/20 px-2.5 py-0.5 font-mono text-[10px] uppercase text-rose-300">{k.scope}</span></td>
                <td class="px-4 py-3 opacity-70">{fmtDate(k.created_at)}</td>
                <td class="px-4 py-3 text-right">
                  <button
                    type="button"
                    onclick={() => deleteKey(k.id)}
                    class="cursor-pointer rounded-lg border border-red-400/30 px-2.5 py-1 text-[11px] font-semibold text-red-300 hover:bg-red-500/20"
                  >
                    Revoke
                  </button>
                </td>
              </tr>
            {:else}
              <tr><td colspan="5" class="px-4 py-6 text-center opacity-60">No API keys yet. Generate your first key above.</td></tr>
            {/each}
          </tbody>
        </table>
      </div>

    {:else if activeTab === 'plans'}
      <h1 class="text-2xl font-bold tracking-tight">Plans &amp; Billing</h1>
      <p class="mt-1 text-sm opacity-65">View your active plan and upgrade or switch instantly.</p>

      <div class="mt-6 rounded-2xl border p-5 flex flex-wrap items-center justify-between gap-4 {cardCls}">
        <div>
          <div class="text-xs font-mono uppercase opacity-60">Your Active Plan</div>
          <div class="mt-1 text-2xl font-bold text-rose-400">{user.plan_name} <span class="text-sm font-normal opacity-70">${user.plan_price}/mo</span></div>
          <div class="mt-1 text-xs opacity-70">{fmtNumber(user.chars_used)} / {fmtNumber(user.chars_limit)} characters used</div>
        </div>
        <span class="rounded-full bg-emerald-500/20 px-4 py-1.5 text-xs font-bold text-emerald-300">Active</span>
      </div>

      <div class="mt-6 grid grid-cols-1 gap-5 md:grid-cols-3">
        {#each plans as p (p.id)}
          {@const isCurrent = p.id === user.plan_id}
          <div class="flex flex-col rounded-3xl border p-6 {cardCls} {p.is_featured ? 'ring-2 ring-rose-400/60' : ''}">
            <div class="flex items-center justify-between">
              <h3 class="text-lg font-bold">{p.name}</h3>
              {#if isCurrent}
                <span class="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300 uppercase">Current</span>
              {/if}
            </div>
            <p class="mt-1 text-xs opacity-65">{p.tagline}</p>
            <div class="mt-4 text-3xl font-extrabold">${p.price_monthly}<span class="text-sm font-normal opacity-60">/mo</span></div>
            <ul class="mt-4 flex-1 space-y-2 text-xs opacity-80">
              {#each p.features as f}
                <li class="flex items-center gap-2"><span class="text-rose-400">✓</span> {f}</li>
              {/each}
            </ul>
            <button
              type="button"
              disabled={isCurrent}
              onclick={() => subscribePlan(p.id)}
              class="mt-6 cursor-pointer rounded-full py-2.5 text-xs font-bold transition-all {isCurrent
                ? 'border border-white/15 opacity-50 cursor-default'
                : 'bg-rose-500 text-white hover:bg-rose-400'}"
            >
              {isCurrent ? 'Active Plan' : `Buy ${p.name}`}
            </button>
          </div>
        {/each}
      </div>

    {:else if activeTab === 'usage'}
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-2xl font-bold tracking-tight">Usage Logs</h1>
          <p class="text-sm opacity-65">Detailed TTS, STT, Stream, and Voice Clone request history.</p>
        </div>
        <div class="flex gap-1.5">
          {#each ['all', 'tts', 'stt', 'stream', 'clone'] as f}
            <button
              type="button"
              onclick={() => { usageFilter = f; loadUsage() }}
              class="cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold uppercase {usageFilter === f
                ? 'border-rose-400 bg-rose-500/20 text-rose-300'
                : 'border-white/12 opacity-70 hover:opacity-100'}"
            >
              {f}
            </button>
          {/each}
        </div>
      </div>

      <div class="mt-5 overflow-x-auto rounded-2xl border {cardCls}">
        <table class="w-full text-left text-xs">
          <thead class="border-b opacity-65 {isLight ? 'border-rose-100' : 'border-white/10'}">
            <tr>
              <th class="px-4 py-3">Type</th>
              <th class="px-4 py-3">Model</th>
              <th class="px-4 py-3">Voice</th>
              <th class="px-4 py-3">Characters</th>
              <th class="px-4 py-3">Latency</th>
              <th class="px-4 py-3">Status</th>
              <th class="px-4 py-3">Time</th>
            </tr>
          </thead>
          <tbody>
            {#each usageLogs as l (l.id)}
              <tr class="border-b last:border-0 {isLight ? 'border-rose-100' : 'border-white/5'}">
                <td class="px-4 py-3"><span class="rounded-full bg-rose-500/20 px-2.5 py-0.5 font-mono text-[10px] uppercase text-rose-300">{l.kind}</span></td>
                <td class="px-4 py-3 font-mono">{l.model}</td>
                <td class="px-4 py-3 opacity-75">{l.voice || '—'}</td>
                <td class="px-4 py-3 font-mono">{fmtNumber(l.chars_count)}</td>
                <td class="px-4 py-3 font-mono">{l.duration_ms} ms</td>
                <td class="px-4 py-3 text-emerald-300 capitalize">{l.status}</td>
                <td class="px-4 py-3 opacity-70">{fmtDate(l.created_at)}</td>
              </tr>
            {:else}
              <tr><td colspan="7" class="px-4 py-6 text-center opacity-60">No usage logs found.</td></tr>
            {/each}
          </tbody>
        </table>
      </div>

    {:else if activeTab === 'docs'}
      {@const doc = DOC_SNIPPETS[docTab]}
      <h1 class="text-2xl font-bold tracking-tight">API Docs (TTS &amp; STT)</h1>
      <p class="mt-1 text-sm opacity-65">Use your generated API keys with these endpoints. External TTS/STT model APIs can be connected anytime.</p>

      <div class="mt-5 flex flex-wrap gap-2">
        {#each (['tts', 'stt', 'stream', 'clone'] as const) as dt}
          <button
            type="button"
            onclick={() => (docTab = dt)}
            class="cursor-pointer rounded-full border px-4 py-1.5 text-xs font-semibold uppercase {docTab === dt
              ? 'border-rose-400 bg-rose-500/20 text-rose-300'
              : 'border-white/12 opacity-75 hover:opacity-100'}"
          >
            {dt}
          </button>
        {/each}
      </div>

      <div class="mt-5 rounded-2xl border p-6 {cardCls}">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-2.5">
            <span class="rounded-lg bg-emerald-500/20 px-2.5 py-1 font-mono text-xs font-bold text-emerald-300">{doc.method}</span>
            <code class="font-mono text-sm font-bold">{doc.path}</code>
          </div>
          <button
            type="button"
            onclick={() => copyText(doc.code, true)}
            class="cursor-pointer rounded-full border border-rose-400/35 bg-rose-500/15 px-4 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/25"
          >
            {copiedDoc ? 'Copied!' : 'Copy cURL'}
          </button>
        </div>
        <h3 class="mt-4 text-base font-bold">{doc.title}</h3>
        <p class="mt-1 text-xs opacity-70">{doc.desc}</p>
        <pre class="mt-4 overflow-x-auto rounded-xl border border-white/10 bg-black/70 p-4 font-mono text-xs text-rose-100">{doc.code}</pre>
      </div>
    {/if}
    </div>
  </main>
</div>
