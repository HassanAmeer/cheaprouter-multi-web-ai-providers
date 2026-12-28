<script lang="ts">
  import { onMount } from 'svelte'
  import {
    apiFetch,
    fmtDate,
    fmtNumber,
    uploadChatImage,
    type ContactMessageItem,
    type UsageLogItem,
    type UserProfile,
  } from '../../lib/api'
  import Logo from '../../components/Logo.svelte'
  import Toast from '../../components/Toast.svelte'

  let {
    admin,
    theme = 'dark',
    onLogout,
    onBackHome,
  }: {
    admin: UserProfile
    theme: 'dark' | 'light'
    onLogout: () => void
    onBackHome: () => void
  } = $props()

  type Tab = 'overview' | 'users' | 'usage' | 'messages' | 'providers'
  let activeTab = $state<Tab>('overview')
  let mobileMenuOpen = $state(false)

  let loading = $state(false)
  let notice = $state('')
  let error = $state('')

  let stats = $state({
    total_users: 0,
    active_users: 0,
    total_requests: 0,
    open_messages: 0,
    total_api_keys: 0,
    active_api_keys: 0,
    total_chars_used: 0,
    estimated_mrr: 0,
  })
  let byPlan = $state<Array<{ plan_id: string; count: number }>>([])
  let providers = $state({ router_url: '', tts_api_configured: false, stt_api_configured: false })

  let users = $state<UserProfile[]>([])
  let userSearch = $state('')
  let logs = $state<UsageLogItem[]>([])
  let messages = $state<ContactMessageItem[]>([])
  let replyTargetId = $state('')
  let replyText = $state('')
  let replyImageFile = $state<File | null>(null)
  let replyImagePreview = $state('')
  let sendingReply = $state(false)
  let lightboxUrl = $state('')

  const isLight = $derived(theme === 'light')
  const cardCls = $derived(
    isLight
      ? 'border-zinc-300/80 bg-gradient-to-br from-[#f8f8fa] via-[#efefef] to-[#e7e7ec] text-zinc-900 shadow-sm'
      : 'border-white/12 bg-gradient-to-br from-[#202024] via-[#111113] to-[#070708] text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.09)]',
  )
  const cardHoverCls = $derived(
    isLight ? 'hover:border-zinc-400' : 'hover:border-white/25',
  )
  const sidebarCls = $derived(
    isLight
      ? 'border-zinc-300/80 bg-gradient-to-b from-[#f7f7f9] via-[#efefef] to-[#e6e6eb] text-zinc-900'
      : 'border-white/10 bg-gradient-to-b from-[#1a1a1d] via-[#0f0f11] to-[#060607] text-zinc-100',
  )
  const iconTileCls = $derived(
    isLight
      ? 'border-zinc-300 bg-white text-zinc-800 shadow-sm'
      : 'border-white/15 bg-black/65 text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]',
  )
  const pillBtnCls = $derived(
    isLight
      ? 'border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-900 hover:text-white'
      : 'border-white/20 bg-white/[0.06] text-zinc-100 hover:bg-white hover:text-black',
  )
  const inputCls = $derived(
    isLight
      ? 'border-zinc-300 bg-white text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900'
      : 'border-white/15 bg-black/65 text-white placeholder:text-zinc-500 focus:border-white/40',
  )
  const sheenCls = $derived(
    isLight
      ? 'bg-[radial-gradient(ellipse_75%_80%_at_90%_10%,rgba(255,255,255,0.55),transparent_70%)]'
      : 'bg-[radial-gradient(ellipse_75%_80%_at_90%_10%,rgba(255,255,255,0.07),transparent_70%)]',
  )
  const strokePrimary = $derived(isLight ? '#18181b' : '#fafafa')
  const strokeMuted = $derived(isLight ? '#52525b' : '#d4d4d8')
  const strokeAccent = $derived(isLight ? '#71717a' : '#fda4af')

  const planTotalCount = $derived(
    Math.max(1, byPlan.reduce((sum, row) => sum + (row.count || 0), 0)),
  )

  function planSharePct(count: number): number {
    return Math.round(((count || 0) / planTotalCount) * 100)
  }

  function showNotice(msg: string) {
    notice = msg
    error = ''
  }

  async function loadAll() {
    loading = true
    error = ''
    try {
      const [ov, us, lg, ms] = await Promise.all([
        apiFetch('/api/admin/overview'),
        apiFetch<{ users: UserProfile[] }>(`/api/admin/users?q=${encodeURIComponent(userSearch)}`),
        apiFetch<{ logs: UsageLogItem[] }>('/api/admin/usage'),
        apiFetch<{ messages: ContactMessageItem[] }>('/api/admin/messages'),
      ])
      stats = ov.stats
      byPlan = ov.by_plan
      providers = ov.providers
      users = us.users
      logs = lg.logs
      messages = ms.messages
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to load admin data.'
    } finally {
      loading = false
    }
  }

  async function searchUsers() {
    try {
      const us = await apiFetch<{ users: UserProfile[] }>(`/api/admin/users?q=${encodeURIComponent(userSearch)}`)
      users = us.users
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to search users.'
    }
  }

  async function updateUser(id: string, patch: Partial<{ status: string; role: string; plan_id: string }>) {
    error = ''
    try {
      const res = await apiFetch<{ user: UserProfile }>(`/api/admin/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      })
      users = users.map((u) => (u.id === id ? res.user : u))
      showNotice(`Updated ${res.user.email}`)
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to update user.'
    }
  }

  async function deleteUser(u: UserProfile) {
    if (!confirm(`Delete user ${u.email}?`)) return
    error = ''
    try {
      await apiFetch(`/api/admin/users/${u.id}`, { method: 'DELETE' })
      users = users.filter((x) => x.id !== u.id)
      stats = { ...stats, total_users: Math.max(0, stats.total_users - 1) }
      showNotice(`Deleted ${u.email}`)
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to delete user.'
    }
  }

  async function toggleMessageStatus(m: ContactMessageItem) {
    const next = m.status === 'open' ? 'resolved' : 'open'
    try {
      await apiFetch(`/api/admin/messages/${m.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next }),
      })
      messages = messages.map((x) => (x.id === m.id ? { ...x, status: next } : x))
      showNotice(`Message marked ${next}.`)
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to update message.'
    }
  }

  function pickReplyImage(e: Event) {
    const input = e.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    if (!file || !file.type.startsWith('image/')) return
    if (replyImagePreview) {
      try { URL.revokeObjectURL(replyImagePreview) } catch {}
    }
    replyImageFile = file
    replyImagePreview = URL.createObjectURL(file)
    input.value = ''
  }

  function clearReplyDraft() {
    if (replyImagePreview) {
      try { URL.revokeObjectURL(replyImagePreview) } catch {}
    }
    replyImageFile = null
    replyImagePreview = ''
    replyText = ''
    replyTargetId = ''
  }

  async function sendAdminReply(parent: ContactMessageItem) {
    if (!replyText.trim() && !replyImageFile) return
    sendingReply = true
    error = ''
    try {
      let imageUrl: string | null = null
      if (replyImageFile) {
        imageUrl = await uploadChatImage(replyImageFile, 'admin')
      }
      const res = await apiFetch<{ message: ContactMessageItem }>(`/api/admin/messages/${parent.id}/reply`, {
        method: 'POST',
        body: JSON.stringify({ message: replyText.trim(), image_url: imageUrl }),
      })
      messages = [res.message, ...messages]
      clearReplyDraft()
      showNotice('Reply sent to user chat!')
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to send reply.'
    } finally {
      sendingReply = false
    }
  }

  onMount(loadAll)

  const NAV: Array<{ id: Tab; label: string; icon: string }> = [
    { id: 'overview', label: 'Overview', icon: 'M3 3v18h18M7 16v-5M12 16V8M17 16v-3' },
    { id: 'users', label: 'Manage Users', icon: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75' },
    { id: 'usage', label: 'Global Usage', icon: 'M12 8v4l3 3m6-3a9 9 0 1 1-18 0 9 9 0 0 1 18 0z' },
    { id: 'messages', label: 'Users Msgs', icon: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' },
    { id: 'providers', label: 'API & Providers', icon: 'M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5' },
  ]
</script>

<div class="min-h-screen flex flex-col lg:flex-row {isLight ? 'bg-[#f4f4f6] text-zinc-900' : 'bg-[#070708] text-zinc-100'}">
  <!-- Mobile Header -->
  <div class="relative flex items-center justify-between overflow-hidden border-b px-4 py-3 lg:hidden {sidebarCls}">
    <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-45" aria-hidden="true"></div>
    <div class="relative z-10 flex items-center gap-2.5 text-sm font-bold tracking-tight">
      <span class="h-2 w-2 rounded-full {isLight ? 'bg-zinc-900' : 'bg-zinc-100'}"></span>
      <span>SpokenTTS Admin</span>
    </div>
    <button
      type="button"
      onclick={() => (mobileMenuOpen = !mobileMenuOpen)}
      class="relative z-10 cursor-pointer rounded-full border px-3.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-all {pillBtnCls}"
    >
      {mobileMenuOpen ? 'Close' : 'Menu'}
    </button>
  </div>

  <!-- Sidebar -->
  <aside
    class="relative w-full shrink-0 overflow-hidden border-r p-5 flex-col justify-between lg:flex lg:w-64 lg:min-h-screen {sidebarCls} {mobileMenuOpen ? 'flex' : 'hidden'}"
  >
    <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-45" aria-hidden="true"></div>
    <div
      class="pointer-events-none absolute inset-0 {isLight
        ? 'bg-[radial-gradient(ellipse_80%_45%_at_50%_0%,rgba(255,255,255,0.6),transparent_70%)]'
        : 'bg-[radial-gradient(ellipse_80%_45%_at_50%_0%,rgba(255,255,255,0.06),transparent_70%)]'}"
      aria-hidden="true"
    ></div>

    <div class="relative z-10">
      <button type="button" onclick={onBackHome} class="cursor-pointer text-left">
        <Logo size="md" subtitle="Admin Panel" {theme} />
      </button>

      <!-- Admin Profile Card (Mascot-Dark Felt Style) -->
      <div class="relative mt-5 overflow-hidden rounded-2xl border p-3.5 {cardCls}">
        <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
        <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>
        <div class="relative z-10 flex items-center gap-3">
          <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border font-mono text-xs font-extrabold uppercase {iconTileCls}">
            {(admin.name || admin.email || 'A').slice(0, 1)}
          </span>
          <div class="min-w-0 flex-1">
            <div class="truncate text-xs font-bold tracking-tight">{admin.name}</div>
            <div class="truncate font-mono text-[10px] opacity-55">{admin.email}</div>
          </div>
        </div>
        <div class="relative z-10 mt-3 flex items-center justify-between border-t pt-2.5 {isLight ? 'border-zinc-300/70' : 'border-white/10'}">
          <span class="font-mono text-[9.5px] uppercase tracking-[0.14em] opacity-55">Access</span>
          <span
            class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-[0.14em] {isLight
              ? 'border-zinc-900 bg-zinc-950 text-white'
              : 'border-white/20 bg-black/75 text-zinc-100'}"
          >
            <span class="h-1.5 w-1.5 rounded-full {isLight ? 'bg-emerald-400' : 'bg-[#fda4af]'}"></span>
            Admin
          </span>
        </div>
      </div>

      <nav class="mt-5 flex flex-col gap-1">
        {#each NAV as item}
          <button
            type="button"
            onclick={() => { activeTab = item.id; mobileMenuOpen = false }}
            class="flex cursor-pointer items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm transition-all {activeTab === item.id
              ? isLight
                ? 'bg-zinc-900 text-white border border-zinc-900 font-bold shadow-sm'
                : 'bg-gradient-to-br from-[#fafafa] via-[#e4e4e7] to-[#b4b4bd] text-[#111113] border border-white/60 font-bold shadow-[0_6px_20px_rgba(255,255,255,0.12)]'
              : isLight
                ? 'border border-transparent font-medium text-zinc-700 hover:bg-white/70 hover:text-zinc-950'
                : 'border border-transparent font-medium text-zinc-300/80 hover:text-white hover:bg-white/[0.06]'}"
          >
            <svg class="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <path d={item.icon}></path>
            </svg>
            <span>{item.label}</span>
            {#if item.id === 'messages' && stats.open_messages > 0}
              <span
                class="ml-auto rounded-full px-2 py-0.5 font-mono text-[10px] font-bold {activeTab === item.id
                  ? isLight
                    ? 'bg-white text-zinc-900'
                    : 'bg-[#111113] text-white'
                  : 'bg-[#fda4af]/20 text-[#fda4af] border border-[#fda4af]/35'}"
              >
                {stats.open_messages}
              </span>
            {/if}
          </button>
        {/each}
      </nav>
    </div>

    <div class="relative z-10 mt-6 flex flex-col gap-2 border-t pt-4 {isLight ? 'border-zinc-300/80' : 'border-white/10'}">
      <button
        type="button"
        onclick={onBackHome}
        class="cursor-pointer rounded-xl border px-3.5 py-2 font-mono text-[11px] font-bold uppercase tracking-wider transition-all {pillBtnCls}"
      >
        ← Back to Studio
      </button>
      <button
        type="button"
        onclick={onLogout}
        class="cursor-pointer rounded-xl border border-red-400/30 bg-red-500/10 px-3.5 py-2 font-mono text-[11px] font-bold uppercase tracking-wider text-red-300 transition-colors hover:border-red-400/50 hover:bg-red-500/20"
      >
        Logout
      </button>
    </div>
  </aside>

  <!-- Main Content -->
  <main class="relative flex-1 p-5 sm:p-8 overflow-x-hidden">
    {#if notice}
      <Toast message={notice} kind="success" duration={3600} {theme} onClose={() => (notice = '')} />
    {:else if error}
      <Toast message={error} kind="error" duration={4500} {theme} onClose={() => (error = '')} />
    {/if}

    {#if activeTab === 'overview'}
      <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <span class="inline-block font-mono text-[10px] font-bold uppercase tracking-[0.18em] opacity-50">Control Center</span>
          <h1 class="mt-0.5 text-2xl font-bold tracking-tight">Admin Overview</h1>
          <p class="mt-0.5 text-sm opacity-60">Platform health, users, plans, and contact inquiries backed by SQLite.</p>
        </div>
        <button
          type="button"
          onclick={loadAll}
          class="inline-flex cursor-pointer items-center gap-2 rounded-full border px-4 py-1.5 font-mono text-[10.5px] font-bold uppercase tracking-wider transition-all {pillBtnCls}"
        >
          <svg class="h-3.5 w-3.5 {loading ? 'animate-spin' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M21 12a9 9 0 1 1-2.64-6.36" />
            <polyline points="21 3 21 9 15 9" />
          </svg>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      <!-- KPI Cards: Exact Mascot-Dark Felt-Textured Theme (matching screenshot) -->
      <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <!-- 1. Total Users -->
        <div class="group relative flex min-h-[144px] flex-col justify-between overflow-hidden rounded-2xl border p-5 transition-all duration-200 hover:-translate-y-0.5 {cardCls} {cardHoverCls}">
          <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-45" aria-hidden="true"></div>
          <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>
          <div class="relative z-10 flex items-start justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
              <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {iconTileCls}">
                <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke={strokePrimary} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M23 21v-2a4 4 0 0 0-3-3.87" stroke={strokeAccent} />
                </svg>
              </span>
              <div class="min-w-0">
                <div class="truncate text-sm font-bold tracking-tight leading-tight">Total Users</div>
                <span class="mt-0.5 inline-block font-mono text-[9.5px] font-bold uppercase tracking-[0.16em] opacity-55">Accounts</span>
              </div>
            </div>
            <button
              type="button"
              onclick={() => (activeTab = 'users')}
              class="shrink-0 cursor-pointer rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-all {pillBtnCls}"
            >
              View →
            </button>
          </div>
          <div class="relative z-10 mt-5 flex items-end justify-between gap-2">
            <div>
              <div class="font-mono text-2xl font-extrabold leading-none tracking-tight">{fmtNumber(stats.total_users)}</div>
              <div class="mt-1.5 text-[11px] font-medium opacity-55">{fmtNumber(stats.active_users)} active</div>
            </div>
            <svg class="h-12 w-28 shrink-0 opacity-85" viewBox="0 0 116 48" fill="none" aria-hidden="true">
              <path d="M2 28 C20 10, 38 42, 58 24 C78 6, 94 34, 114 20" stroke={strokePrimary} stroke-opacity="0.65" stroke-width="1.3" stroke-dasharray="4 4" class="ad-dash-flow" />
              <circle cx="72" cy="24" r="14" stroke={strokePrimary} stroke-opacity="0.55" stroke-width="1.2" stroke-dasharray="3 4" class="ad-vec-spin" />
              <circle cx="92" cy="24" r="14" stroke={strokeAccent} stroke-opacity="0.72" stroke-width="1.2" stroke-dasharray="4 3" class="ad-vec-spin-rev" />
              <circle cx="72" cy="24" r="2.6" fill={strokePrimary} class="ad-vec-pulse" />
              <circle cx="92" cy="24" r="2.6" fill={strokeAccent} class="ad-vec-pulse-delay" />
            </svg>
          </div>
        </div>

        <!-- 2. Estimated MRR -->
        <div class="group relative flex min-h-[144px] flex-col justify-between overflow-hidden rounded-2xl border p-5 transition-all duration-200 hover:-translate-y-0.5 {cardCls} {cardHoverCls}">
          <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-45" aria-hidden="true"></div>
          <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>
          <div class="relative z-10 flex items-start justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
              <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {iconTileCls}">
                <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke={strokePrimary} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <line x1="12" y1="2" x2="12" y2="22" stroke={strokeAccent} />
                  <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
                </svg>
              </span>
              <div class="min-w-0">
                <div class="truncate text-sm font-bold tracking-tight leading-tight">Estimated MRR</div>
                <span class="mt-0.5 inline-block font-mono text-[9.5px] font-bold uppercase tracking-[0.16em] opacity-55">Revenue</span>
              </div>
            </div>
            <span class="shrink-0 rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider {isLight ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-white/20 bg-white/[0.06] text-emerald-300'}">
              Live
            </span>
          </div>
          <div class="relative z-10 mt-5 flex items-end justify-between gap-2">
            <div>
              <div class="font-mono text-2xl font-extrabold leading-none tracking-tight">${fmtNumber(stats.estimated_mrr)}</div>
              <div class="mt-1.5 text-[11px] font-medium opacity-55">active plans</div>
            </div>
            <svg class="h-12 w-28 shrink-0 opacity-85" viewBox="0 0 116 48" fill="none" aria-hidden="true">
              <path d="M2 36 C18 28, 34 32, 50 20 C68 8, 86 24, 114 8" stroke={strokePrimary} stroke-opacity="0.72" stroke-width="1.4" stroke-dasharray="5 3" class="ad-dash-flow" />
              <path d="M2 40 C24 38, 44 22, 66 26 C86 30, 98 14, 114 16" stroke={strokeAccent} stroke-opacity="0.65" stroke-width="1.2" stroke-dasharray="3 4" class="ad-dash-flow-rev" />
              <rect x="68" y="24" width="3" height="14" rx="1.5" fill={strokeMuted} class="ad-eq ad-eq-1" />
              <rect x="76" y="16" width="3" height="22" rx="1.5" fill={strokePrimary} class="ad-eq ad-eq-2" />
              <rect x="84" y="20" width="3" height="18" rx="1.5" fill={strokeAccent} class="ad-eq ad-eq-3" />
              <rect x="92" y="10" width="3" height="28" rx="1.5" fill={strokePrimary} class="ad-eq ad-eq-4" />
              <rect x="100" y="18" width="3" height="20" rx="1.5" fill={strokeMuted} class="ad-eq ad-eq-2" />
            </svg>
          </div>
        </div>

        <!-- 3. Total Requests -->
        <div class="group relative flex min-h-[144px] flex-col justify-between overflow-hidden rounded-2xl border p-5 transition-all duration-200 hover:-translate-y-0.5 {cardCls} {cardHoverCls}">
          <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-45" aria-hidden="true"></div>
          <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>
          <div class="relative z-10 flex items-start justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
              <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {iconTileCls}">
                <svg class="h-5 w-5" viewBox="0 0 28 28" fill="none" aria-hidden="true">
                  <rect x="5" y="11" width="2.4" height="6" rx="1.2" fill={strokePrimary} class="ad-eq ad-eq-1" />
                  <rect x="9.6" y="6.5" width="2.4" height="15" rx="1.2" fill={strokeMuted} class="ad-eq ad-eq-2" />
                  <rect x="14.2" y="9" width="2.4" height="10" rx="1.2" fill={strokePrimary} class="ad-eq ad-eq-3" />
                  <rect x="18.8" y="11.5" width="2.4" height="5" rx="1.2" fill={strokeAccent} class="ad-eq ad-eq-4" />
                </svg>
              </span>
              <div class="min-w-0">
                <div class="truncate text-sm font-bold tracking-tight leading-tight">Total Requests</div>
                <span class="mt-0.5 inline-block font-mono text-[9.5px] font-bold uppercase tracking-[0.16em] opacity-55">API Calls</span>
              </div>
            </div>
            <button
              type="button"
              onclick={() => (activeTab = 'usage')}
              class="shrink-0 cursor-pointer rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-all {pillBtnCls}"
            >
              Logs →
            </button>
          </div>
          <div class="relative z-10 mt-5 flex items-end justify-between gap-2">
            <div>
              <div class="font-mono text-2xl font-extrabold leading-none tracking-tight">{fmtNumber(stats.total_requests)}</div>
              <div class="mt-1.5 text-[11px] font-medium opacity-55">{fmtNumber(stats.total_chars_used)} chars</div>
            </div>
            <svg class="h-12 w-28 shrink-0 opacity-85" viewBox="0 0 116 48" fill="none" aria-hidden="true">
              <path d="M2 24 C18 6, 36 42, 54 24 C72 6, 92 42, 114 24" stroke={strokePrimary} stroke-opacity="0.7" stroke-width="1.3" stroke-dasharray="5 4" class="ad-dash-flow" />
              <path d="M2 28 C22 42, 42 10, 62 26 C82 42, 98 10, 114 24" stroke={strokeAccent} stroke-opacity="0.65" stroke-width="1.2" stroke-dasharray="3 5" class="ad-dash-flow-rev" />
              <g transform="translate(68, 8)">
                <rect x="0" y="12" width="3" height="10" rx="1.5" fill={strokeMuted} class="ad-eq ad-eq-1" />
                <rect x="7" y="4" width="3" height="24" rx="1.5" fill={strokePrimary} class="ad-eq ad-eq-2" />
                <rect x="14" y="8" width="3" height="16" rx="1.5" fill={strokeAccent} class="ad-eq ad-eq-3" />
                <rect x="21" y="2" width="3" height="28" rx="1.5" fill={strokePrimary} class="ad-eq ad-eq-4" />
                <rect x="28" y="10" width="3" height="14" rx="1.5" fill={strokeMuted} class="ad-eq ad-eq-2" />
              </g>
            </svg>
          </div>
        </div>

        <!-- 4. Total API Keys -->
        <div class="group relative flex min-h-[144px] flex-col justify-between overflow-hidden rounded-2xl border p-5 transition-all duration-200 hover:-translate-y-0.5 {cardCls} {cardHoverCls}">
          <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-45" aria-hidden="true"></div>
          <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>
          <div class="relative z-10 flex items-start justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
              <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {iconTileCls}">
                <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke={strokePrimary} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4" />
                </svg>
              </span>
              <div class="min-w-0">
                <div class="truncate text-sm font-bold tracking-tight leading-tight">Total API Keys</div>
                <span class="mt-0.5 inline-block font-mono text-[9.5px] font-bold uppercase tracking-[0.16em] opacity-55">API Access</span>
              </div>
            </div>
            <button
              type="button"
              onclick={() => (activeTab = 'providers')}
              class="shrink-0 cursor-pointer rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-all {pillBtnCls}"
            >
              Keys →
            </button>
          </div>
          <div class="relative z-10 mt-5 flex items-end justify-between gap-2">
            <div>
              <div class="font-mono text-2xl font-extrabold leading-none tracking-tight">{fmtNumber(stats.total_api_keys ?? 0)}</div>
              <div class="mt-1.5 text-[11px] font-medium opacity-55">{fmtNumber(stats.active_api_keys ?? 0)} active</div>
            </div>
            <svg class="h-12 w-28 shrink-0 opacity-85" viewBox="0 0 116 48" fill="none" aria-hidden="true">
              <circle cx="34" cy="24" r="14" stroke={strokeAccent} stroke-opacity="0.45" stroke-width="1.1" stroke-dasharray="3 4" class="ad-vec-spin" />
              <circle cx="34" cy="24" r="8" stroke={strokePrimary} stroke-width="1.6" />
              <circle cx="34" cy="24" r="2.6" fill={strokeAccent} class="ad-vec-pulse" />
              <path d="M42 24 H104 V32 M88 24 V30 M76 24 V32" stroke={strokePrimary} stroke-opacity="0.78" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
              <circle cx="104" cy="24" r="2.2" fill={strokePrimary} class="ad-vec-pulse-delay" />
            </svg>
          </div>
        </div>
      </div>

      <!-- Users by Plan: Mascot-Dark Felt Grid matching screenshot 3-card row -->
      <div class="mt-6">
        <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-sm font-bold tracking-tight">Users by Plan</h2>
            <p class="text-[11px] opacity-55">Subscription tier distribution across registered accounts</p>
          </div>
          <span class="rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider opacity-75 {isLight ? 'border-zinc-300 bg-white text-zinc-700' : 'border-white/15 bg-black/60 text-zinc-200'}">
            {byPlan.length} Tiers
          </span>
        </div>

        <div class="grid grid-cols-1 gap-4 md:grid-cols-3">
          {#each byPlan as row, idx (row.plan_id)}
            <div class="group relative flex min-h-[132px] flex-col justify-between overflow-hidden rounded-2xl border p-5 transition-all duration-200 hover:-translate-y-0.5 {cardCls} {cardHoverCls}">
              <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-45" aria-hidden="true"></div>
              <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>

              <div class="relative z-10 flex items-start justify-between gap-3">
                <div class="flex items-center gap-3">
                  <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {iconTileCls}">
                    {#if idx % 3 === 0}
                      <svg class="h-5 w-5" viewBox="0 0 28 28" fill="none" aria-hidden="true">
                        <rect x="5" y="11" width="2.4" height="6" rx="1.2" fill={strokePrimary} class="ad-eq ad-eq-1" />
                        <rect x="9.6" y="6.5" width="2.4" height="15" rx="1.2" fill={strokeMuted} class="ad-eq ad-eq-2" />
                        <rect x="14.2" y="9" width="2.4" height="10" rx="1.2" fill={strokePrimary} class="ad-eq ad-eq-3" />
                        <rect x="18.8" y="11.5" width="2.4" height="5" rx="1.2" fill={strokeAccent} class="ad-eq ad-eq-4" />
                      </svg>
                    {:else if idx % 3 === 1}
                      <svg class="h-5 w-5" viewBox="0 0 28 28" fill="none" aria-hidden="true">
                        <path d="M5 14 C7.5 7, 10 21, 13 14 C16 7, 18.5 21, 23 14" stroke={strokePrimary} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
                        <circle cx="14" cy="14" r="2.2" fill={strokeAccent} class="ad-vec-pulse" />
                        <circle cx="14" cy="14" r="10.5" stroke={strokePrimary} stroke-opacity="0.22" stroke-width="1" stroke-dasharray="3 4" class="ad-vec-spin-rev" />
                      </svg>
                    {:else}
                      <svg class="h-5 w-5" viewBox="0 0 28 28" fill="none" aria-hidden="true">
                        <circle cx="10.2" cy="14" r="5" stroke={strokePrimary} stroke-width="1.4" />
                        <circle cx="17.8" cy="14" r="5" stroke={strokeAccent} stroke-width="1.4" stroke-dasharray="3 2.5" class="ad-vec-spin" />
                        <circle cx="10.2" cy="14" r="1.6" fill={strokePrimary} class="ad-vec-pulse" />
                        <circle cx="17.8" cy="14" r="1.6" fill={strokeAccent} class="ad-vec-pulse-delay" />
                      </svg>
                    {/if}
                  </span>
                  <div>
                    <div class="text-sm font-bold capitalize tracking-tight leading-tight">{row.plan_id} Plan</div>
                    <span class="mt-0.5 inline-block font-mono text-[9.5px] font-bold uppercase tracking-[0.16em] opacity-55">
                      {row.plan_id} Tier
                    </span>
                  </div>
                </div>
                <span class="shrink-0 rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider {isLight ? 'border-zinc-300 bg-white text-zinc-900' : 'border-white/20 bg-white/[0.06] text-zinc-100'}">
                  {planSharePct(row.count)}%
                </span>
              </div>

              <div class="relative z-10 mt-4 flex items-end justify-between gap-2">
                <div>
                  <div class="font-mono text-2xl font-extrabold leading-none tracking-tight">{fmtNumber(row.count)}</div>
                  <div class="mt-1 text-[11px] font-medium opacity-55">subscribers</div>
                </div>
                <svg class="h-12 w-32 shrink-0 opacity-85" viewBox="0 0 132 48" fill="none" aria-hidden="true">
                  {#if idx % 3 === 0}
                    <path d="M2 24 C22 6, 42 42, 62 24 C82 6, 102 42, 130 24" stroke={strokePrimary} stroke-opacity="0.7" stroke-width="1.4" stroke-dasharray="5 4" class="ad-dash-flow" />
                    <path d="M2 28 C26 42, 46 10, 68 26 C90 42, 110 10, 130 24" stroke={strokeAccent} stroke-opacity="0.65" stroke-width="1.2" stroke-dasharray="3 5" class="ad-dash-flow-rev" />
                    <g transform="translate(82, 8)">
                      <rect x="0" y="12" width="3" height="10" rx="1.5" fill={strokeMuted} class="ad-eq ad-eq-1" />
                      <rect x="7" y="4" width="3" height="24" rx="1.5" fill={strokePrimary} class="ad-eq ad-eq-2" />
                      <rect x="14" y="8" width="3" height="16" rx="1.5" fill={strokeAccent} class="ad-eq ad-eq-3" />
                      <rect x="21" y="2" width="3" height="28" rx="1.5" fill={strokePrimary} class="ad-eq ad-eq-4" />
                      <rect x="28" y="10" width="3" height="14" rx="1.5" fill={strokeMuted} class="ad-eq ad-eq-2" />
                    </g>
                  {:else if idx % 3 === 1}
                    <path d="M4 24 C14 8, 22 40, 32 24 C42 8, 50 40, 60 24" stroke={strokeAccent} stroke-width="1.6" stroke-dasharray="4 3" class="ad-dash-flow" />
                    <line x1="60" y1="24" x2="74" y2="24" stroke={strokePrimary} stroke-opacity="0.5" stroke-width="1.2" stroke-dasharray="2 3" />
                    <rect x="78" y="10" width="44" height="3.2" rx="1.6" fill={strokePrimary} opacity="0.85" class="ad-vec-pulse" />
                    <rect x="78" y="19" width="52" height="3.2" rx="1.6" fill={strokeMuted} opacity="0.78" class="ad-vec-pulse-delay" />
                    <rect x="78" y="28" width="36" height="3.2" rx="1.6" fill={strokeAccent} opacity="0.78" class="ad-vec-pulse" />
                    <rect x="78" y="37" width="46" height="2.8" rx="1.4" fill={strokeMuted} opacity="0.65" class="ad-vec-pulse-delay" />
                  {:else}
                    <path d="M4 24 C24 8, 42 40, 62 24" stroke={strokeAccent} stroke-opacity="0.72" stroke-width="1.4" stroke-dasharray="4 4" class="ad-dash-flow" />
                    <circle cx="80" cy="24" r="16" stroke={strokePrimary} stroke-opacity="0.7" stroke-width="1.4" stroke-dasharray="4 4" class="ad-vec-spin" />
                    <circle cx="102" cy="24" r="16" stroke={strokeAccent} stroke-opacity="0.78" stroke-width="1.4" stroke-dasharray="5 3" class="ad-vec-spin-rev" />
                    <circle cx="80" cy="24" r="3" fill={strokePrimary} class="ad-vec-pulse" />
                    <circle cx="102" cy="24" r="3" fill={strokeAccent} class="ad-vec-pulse-delay" />
                  {/if}
                </svg>
              </div>
            </div>
          {:else}
            <div class="md:col-span-3 relative overflow-hidden rounded-2xl border p-6 text-center text-xs opacity-60 {cardCls}">
              <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
              <span class="relative z-10">No plan data available yet.</span>
            </div>
          {/each}
        </div>
      </div>

    {:else if activeTab === 'users'}
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div>
          <span class="inline-block font-mono text-[10px] font-bold uppercase tracking-[0.18em] opacity-50">Directory</span>
          <h1 class="mt-0.5 text-2xl font-bold tracking-tight">Manage Users</h1>
          <p class="mt-0.5 text-sm opacity-60">Update roles, plans, and active/suspended status in SQLite.</p>
        </div>
        <button
          type="button"
          onclick={loadAll}
          class="inline-flex cursor-pointer items-center gap-2 rounded-full border px-4 py-1.5 font-mono text-[10.5px] font-bold uppercase tracking-wider transition-all {pillBtnCls}"
        >
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      <!-- Mascot-Dark Felt Table Container -->
      <div class="relative mt-5 overflow-hidden rounded-3xl border {cardCls}">
        <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>

        <!-- Toolbar -->
        <div class="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b px-6 py-4 {isLight ? 'border-zinc-300/80 bg-white/55' : 'border-white/10 bg-black/35'}">
          <div class="flex items-center gap-3">
            <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border {iconTileCls}">
              <svg class="h-4 w-4 opacity-85" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
              </svg>
            </span>
            <div>
              <div class="flex items-center gap-2">
                <h2 class="text-sm font-bold tracking-tight">Registered Accounts</h2>
                <span class="rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold {isLight ? 'border-zinc-300 bg-zinc-100 text-zinc-800' : 'border-white/20 bg-black/60 text-zinc-200'}">
                  {users.length}
                </span>
              </div>
              <p class="text-[11px] opacity-55">Search accounts or adjust roles, plans, and access inline.</p>
            </div>
          </div>

          <div class="flex w-full sm:w-auto items-center gap-2">
            <div class="relative flex-1 sm:w-64">
              <svg class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 opacity-50" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="11" cy="11" r="8" />
                <path d="M21 21l-4.35-4.35" />
              </svg>
              <input
                type="text"
                bind:value={userSearch}
                onkeydown={(e) => e.key === 'Enter' && searchUsers()}
                placeholder="Search name, email, plan…"
                class="w-full rounded-xl border py-2 pl-9 pr-3.5 text-xs outline-none transition-all {inputCls}"
              />
            </div>
            <button
              type="button"
              onclick={searchUsers}
              class="api-unlock-btn shrink-0 cursor-pointer rounded-full px-4 py-2 font-mono text-[10.5px] font-bold uppercase tracking-wider transition-all hover:-translate-y-0.5"
            >
              Search
            </button>
          </div>
        </div>

        <div class="relative z-10 overflow-x-auto">
          <table class="w-full text-left text-xs">
            <thead class="border-b font-mono text-[10px] uppercase tracking-[0.14em] opacity-60 {isLight ? 'border-zinc-300/70 bg-zinc-100/70' : 'border-white/10 bg-white/[0.03]'}">
              <tr>
                <th class="px-6 py-3.5">User</th>
                <th class="px-4 py-3.5">Role</th>
                <th class="px-4 py-3.5">Plan</th>
                <th class="px-4 py-3.5">Usage</th>
                <th class="px-4 py-3.5">Status</th>
                <th class="px-6 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody class="divide-y {isLight ? 'divide-zinc-200/80' : 'divide-white/[0.06]'}">
              {#each users as u (u.id)}
                <tr class="transition-colors {isLight ? 'hover:bg-white/75' : 'hover:bg-white/[0.045]'}">
                  <td class="px-6 py-4">
                    <div class="flex items-center gap-3">
                      <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border font-mono text-[11px] font-bold uppercase {iconTileCls}">
                        {(u.name || u.email || 'U').slice(0, 1)}
                      </span>
                      <div>
                        <div class="font-semibold tracking-tight">{u.name}</div>
                        <div class="font-mono text-[10.5px] opacity-55">{u.email}</div>
                      </div>
                    </div>
                  </td>
                  <td class="px-4 py-4">
                    <select
                      value={u.role}
                      onchange={(e) => updateUser(u.id, { role: (e.currentTarget as HTMLSelectElement).value })}
                      class="rounded-xl border px-2.5 py-1.5 font-mono text-[11px] outline-none transition-all {inputCls}"
                    >
                      <option value="user">user</option>
                      <option value="admin">admin</option>
                    </select>
                  </td>
                  <td class="px-4 py-4">
                    <select
                      value={u.plan_id}
                      onchange={(e) => updateUser(u.id, { plan_id: (e.currentTarget as HTMLSelectElement).value })}
                      class="rounded-xl border px-2.5 py-1.5 font-mono text-[11px] outline-none transition-all {inputCls}"
                    >
                      <option value="free">Free</option>
                      <option value="pro">Pro</option>
                      <option value="enterprise">Enterprise</option>
                    </select>
                  </td>
                  <td class="px-4 py-4 font-mono text-[11px] tabular-nums opacity-85">
                    {fmtNumber(u.chars_used)} <span class="opacity-45">/ {fmtNumber(u.chars_limit)}</span>
                  </td>
                  <td class="px-4 py-4">
                    <button
                      type="button"
                      onclick={() => updateUser(u.id, { status: u.status === 'active' ? 'suspended' : 'active' })}
                      class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-all {u.status === 'active'
                        ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/20'
                        : 'border-red-400/35 bg-red-500/12 text-red-300 hover:bg-red-500/20'}"
                    >
                      <span class="h-1.5 w-1.5 rounded-full {u.status === 'active' ? 'bg-emerald-400' : 'bg-red-400'}"></span>
                      {u.status}
                    </button>
                  </td>
                  <td class="px-6 py-4 text-right">
                    {#if u.id !== admin.id}
                      <button
                        type="button"
                        onclick={() => deleteUser(u)}
                        class="cursor-pointer rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-1.5 font-mono text-[10.5px] font-bold uppercase tracking-wider text-red-300 transition-colors hover:border-red-400/50 hover:bg-red-500/20"
                      >
                        Delete
                      </button>
                    {:else}
                      <span class="rounded-md border px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider opacity-55 {isLight ? 'border-zinc-300 bg-zinc-100' : 'border-white/12 bg-white/[0.04]'}">You</span>
                    {/if}
                  </td>
                </tr>
              {:else}
                <tr>
                  <td colspan="6" class="px-6 py-10 text-center text-xs opacity-55">No users matched your search.</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </div>

    {:else if activeTab === 'usage'}
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div>
          <span class="inline-block font-mono text-[10px] font-bold uppercase tracking-[0.18em] opacity-50">Telemetry</span>
          <h1 class="mt-0.5 text-2xl font-bold tracking-tight">Global Usage Logs</h1>
          <p class="mt-0.5 text-sm opacity-60">All TTS, STT, Stream, and Clone requests across all users.</p>
        </div>
        <button
          type="button"
          onclick={loadAll}
          class="inline-flex cursor-pointer items-center gap-2 rounded-full border px-4 py-1.5 font-mono text-[10.5px] font-bold uppercase tracking-wider transition-all {pillBtnCls}"
        >
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      <div class="relative mt-5 overflow-hidden rounded-3xl border {cardCls}">
        <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>

        <div class="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b px-6 py-4 {isLight ? 'border-zinc-300/80 bg-white/55' : 'border-white/10 bg-black/35'}">
          <div class="flex items-center gap-3">
            <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border {iconTileCls}">
              <svg class="h-4 w-4 opacity-85" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="9" />
                <polyline points="12 7 12 12 15 15" />
              </svg>
            </span>
            <div>
              <div class="flex items-center gap-2">
                <h2 class="text-sm font-bold tracking-tight">Request Stream</h2>
                <span class="rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold {isLight ? 'border-zinc-300 bg-zinc-100 text-zinc-800' : 'border-white/20 bg-black/60 text-zinc-200'}">
                  {logs.length}
                </span>
              </div>
              <p class="text-[11px] opacity-55">Real-time execution latency and character consumption per request.</p>
            </div>
          </div>
        </div>

        <div class="relative z-10 overflow-x-auto">
          <table class="w-full text-left text-xs">
            <thead class="border-b font-mono text-[10px] uppercase tracking-[0.14em] opacity-60 {isLight ? 'border-zinc-300/70 bg-zinc-100/70' : 'border-white/10 bg-white/[0.03]'}">
              <tr>
                <th class="px-6 py-3.5">User</th>
                <th class="px-4 py-3.5">Type</th>
                <th class="px-4 py-3.5">Model</th>
                <th class="px-4 py-3.5">Chars</th>
                <th class="px-4 py-3.5">Latency</th>
                <th class="px-6 py-3.5 text-right">Time</th>
              </tr>
            </thead>
            <tbody class="divide-y {isLight ? 'divide-zinc-200/80' : 'divide-white/[0.06]'}">
              {#each logs as l (l.id)}
                <tr class="transition-colors {isLight ? 'hover:bg-white/75' : 'hover:bg-white/[0.045]'}">
                  <td class="px-6 py-3.5 font-medium">{l.user_email || l.user_id}</td>
                  <td class="px-4 py-3.5">
                    <span class="inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider {isLight ? 'border-zinc-300 bg-zinc-100 text-zinc-800' : 'border-white/15 bg-black/70 text-[#fda4af]'}">
                      {l.kind}
                    </span>
                  </td>
                  <td class="px-4 py-3.5 font-mono text-[11px] opacity-85">{l.model}</td>
                  <td class="px-4 py-3.5 font-mono text-[11px] tabular-nums">{fmtNumber(l.chars_count)}</td>
                  <td class="px-4 py-3.5 font-mono text-[11px] tabular-nums opacity-85">{l.duration_ms} ms</td>
                  <td class="px-6 py-3.5 text-right font-mono text-[11px] opacity-55">{fmtDate(l.created_at)}</td>
                </tr>
              {:else}
                <tr>
                  <td colspan="6" class="px-6 py-10 text-center text-xs opacity-55">No usage logs recorded yet.</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </div>

    {:else if activeTab === 'messages'}
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div>
          <span class="inline-block font-mono text-[10px] font-bold uppercase tracking-[0.18em] opacity-50">Support Inbox</span>
          <h1 class="mt-0.5 text-2xl font-bold tracking-tight">Contact Messages</h1>
          <p class="mt-0.5 text-sm opacity-60">View user messages &amp; screenshots, and reply with text or images straight to their live chat.</p>
        </div>
        <span class="rounded-full border px-3.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider {isLight ? 'border-zinc-300 bg-white text-zinc-900' : 'border-white/20 bg-white/[0.06] text-zinc-200'}">
          {stats.open_messages} Open
        </span>
      </div>

      <div class="mt-5 flex flex-col gap-4">
        {#each messages as m (m.id)}
          <div
            class="relative overflow-hidden rounded-2xl border p-5 transition-all {cardCls} {m.sender_role === 'admin'
              ? isLight
                ? 'border-zinc-400'
                : 'border-[#fda4af]/35'
              : cardHoverCls}"
          >
            <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
            <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>

            <div class="relative z-10 flex flex-wrap items-start justify-between gap-3">
              <div class="flex items-start gap-3">
                <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {iconTileCls}">
                  <svg class="h-4.5 w-4.5" viewBox="0 0 24 24" fill="none" stroke={m.sender_role === 'admin' ? strokeAccent : strokePrimary} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                  </svg>
                </span>
                <div>
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="text-sm font-bold tracking-tight">{m.subject}</span>
                    {#if m.sender_role === 'admin'}
                      <span class="rounded-full border border-[#fda4af]/40 bg-[#fda4af]/15 px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#fda4af]">Admin Reply</span>
                    {:else}
                      <span class="rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider opacity-65 {isLight ? 'border-zinc-300 bg-white text-zinc-700' : 'border-white/15 bg-black/60 text-zinc-300'}">Ticket</span>
                    {/if}
                  </div>
                  <div class="mt-0.5 font-mono text-[11px] opacity-55">{m.name} · {m.email} · {fmtDate(m.created_at)}</div>
                </div>
              </div>

              <div class="flex items-center gap-2">
                {#if m.sender_role !== 'admin'}
                  <button
                    type="button"
                    onclick={() => {
                      if (replyTargetId === m.id) clearReplyDraft()
                      else { clearReplyDraft(); replyTargetId = m.id }
                    }}
                    class="cursor-pointer rounded-full border px-3.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-all {pillBtnCls}"
                  >
                    {replyTargetId === m.id ? 'Cancel' : 'Reply'}
                  </button>
                {/if}
                <button
                  type="button"
                  onclick={() => toggleMessageStatus(m)}
                  class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-all {m.status === 'open'
                    ? 'border-[#fda4af]/40 bg-[#fda4af]/15 text-[#fda4af] hover:bg-[#fda4af]/25'
                    : 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/20'}"
                >
                  <span class="h-1.5 w-1.5 rounded-full {m.status === 'open' ? 'bg-[#fda4af]' : 'bg-emerald-400'}"></span>
                  {m.status === 'open' ? 'Mark Resolved' : 'Resolved ✓'}
                </button>
              </div>
            </div>

            {#if m.message}
              <p class="relative z-10 mt-3.5 text-sm leading-relaxed opacity-85">{m.message}</p>
            {/if}

            {#if m.image_url}
              <button
                type="button"
                onclick={() => (lightboxUrl = m.image_url || '')}
                class="relative z-10 mt-3.5 block cursor-zoom-in overflow-hidden rounded-xl border transition-all {isLight ? 'border-zinc-300 hover:border-zinc-500' : 'border-white/15 hover:border-white/35'}"
              >
                <img src={m.image_url} alt="Support attachment" class="max-h-56 w-auto max-w-full rounded-xl object-cover" />
              </button>
            {/if}

            {#if replyTargetId === m.id}
              <form
                onsubmit={(e) => {
                  e.preventDefault()
                  void sendAdminReply(m)
                }}
                class="relative z-10 mt-4 flex flex-col gap-3 rounded-2xl border p-4 {isLight ? 'border-zinc-300 bg-white/80' : 'border-white/12 bg-black/55'}"
              >
                {#if replyImagePreview}
                  <div class="flex items-center gap-3">
                    <img src={replyImagePreview} alt="Reply preview" class="h-14 w-14 rounded-lg border border-white/20 object-cover" />
                    <div class="flex-1 truncate font-mono text-[11px] opacity-75">{replyImageFile?.name}</div>
                    <button
                      type="button"
                      onclick={() => {
                        if (replyImagePreview) { try { URL.revokeObjectURL(replyImagePreview) } catch {} }
                        replyImageFile = null
                        replyImagePreview = ''
                      }}
                      class="cursor-pointer rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase transition-colors {isLight ? 'border-zinc-300 text-zinc-700 hover:bg-red-50 hover:text-red-700' : 'border-white/20 text-zinc-200 hover:bg-red-500/20 hover:text-red-300'}"
                    >
                      Remove
                    </button>
                  </div>
                {/if}
                <textarea
                  rows="2"
                  bind:value={replyText}
                  placeholder="Write a reply to {m.name}..."
                  class="w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none transition-all {inputCls}"
                ></textarea>
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <label class="inline-flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider transition-all {pillBtnCls}">
                    <input type="file" accept="image/*" onchange={pickReplyImage} class="hidden" />
                    <span>+ Attach Image</span>
                  </label>
                  <button
                    type="submit"
                    disabled={sendingReply || (!replyText.trim() && !replyImageFile)}
                    class="api-unlock-btn cursor-pointer rounded-full px-5 py-1.5 font-mono text-[10.5px] font-bold uppercase tracking-wider disabled:opacity-50"
                  >
                    {sendingReply ? 'Sending…' : 'Send Reply'}
                  </button>
                </div>
              </form>
            {/if}
          </div>
        {:else}
          <div class="relative overflow-hidden rounded-2xl border p-8 text-center text-sm opacity-60 {cardCls}">
            <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
            <span class="relative z-10">No contact messages yet.</span>
          </div>
        {/each}
      </div>

    {:else if activeTab === 'providers'}
      <div class="mb-6">
        <span class="inline-block font-mono text-[10px] font-bold uppercase tracking-[0.18em] opacity-50">Integrations</span>
        <h1 class="mt-0.5 text-2xl font-bold tracking-tight">API &amp; Providers</h1>
        <p class="mt-0.5 text-sm opacity-60">Connect your external TTS &amp; STT API keys here later via environment variables.</p>
      </div>

      <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
        <!-- TTS Provider Card -->
        <div class="group relative flex min-h-[152px] flex-col justify-between overflow-hidden rounded-2xl border p-5 transition-all duration-200 hover:-translate-y-0.5 {cardCls} {cardHoverCls}">
          <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-45" aria-hidden="true"></div>
          <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>
          <div class="relative z-10 flex items-start justify-between gap-3">
            <div class="flex items-center gap-3">
              <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {iconTileCls}">
                <svg class="h-5 w-5" viewBox="0 0 28 28" fill="none" aria-hidden="true">
                  <rect x="5" y="11" width="2.4" height="6" rx="1.2" fill={strokePrimary} class="ad-eq ad-eq-1" />
                  <rect x="9.6" y="6.5" width="2.4" height="15" rx="1.2" fill={strokeMuted} class="ad-eq ad-eq-2" />
                  <rect x="14.2" y="9" width="2.4" height="10" rx="1.2" fill={strokePrimary} class="ad-eq ad-eq-3" />
                  <rect x="18.8" y="11.5" width="2.4" height="5" rx="1.2" fill={strokeAccent} class="ad-eq ad-eq-4" />
                </svg>
              </span>
              <div>
                <h3 class="text-sm font-bold tracking-tight leading-tight">TTS External API</h3>
                <span class="mt-0.5 inline-block font-mono text-[9.5px] font-bold uppercase tracking-[0.16em] opacity-55">TTS Engine</span>
              </div>
            </div>
            <span
              class="shrink-0 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider {providers.tts_api_configured
                ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300'
                : 'border-[#fda4af]/35 bg-[#fda4af]/12 text-[#fda4af]'}"
            >
              <span class="h-1.5 w-1.5 rounded-full {providers.tts_api_configured ? 'bg-emerald-400' : 'bg-[#fda4af]'}"></span>
              {providers.tts_api_configured ? 'Connected' : 'Pending Key'}
            </span>
          </div>
          <div class="relative z-10 mt-5 flex items-end justify-between gap-3">
            <p class="text-xs leading-relaxed opacity-70">
              Configure via <code class="rounded border px-1.5 py-0.5 font-mono text-[10.5px] {isLight ? 'border-zinc-300 bg-white text-zinc-900' : 'border-white/15 bg-black/70 text-[#fda4af]'}">TTS_API_URL</code> and <code class="rounded border px-1.5 py-0.5 font-mono text-[10.5px] {isLight ? 'border-zinc-300 bg-white text-zinc-900' : 'border-white/15 bg-black/70 text-[#fda4af]'}">ROUTER_API_KEY</code> when ready.
            </p>
            <svg class="hidden sm:block h-11 w-28 shrink-0 opacity-80" viewBox="0 0 116 48" fill="none" aria-hidden="true">
              <path d="M2 24 C20 6, 38 42, 56 24 C74 6, 94 42, 114 24" stroke={strokePrimary} stroke-opacity="0.7" stroke-width="1.3" stroke-dasharray="5 4" class="ad-dash-flow" />
              <path d="M2 28 C22 42, 42 10, 62 26 C82 42, 98 10, 114 24" stroke={strokeAccent} stroke-opacity="0.65" stroke-width="1.2" stroke-dasharray="3 5" class="ad-dash-flow-rev" />
            </svg>
          </div>
        </div>

        <!-- STT Provider Card -->
        <div class="group relative flex min-h-[152px] flex-col justify-between overflow-hidden rounded-2xl border p-5 transition-all duration-200 hover:-translate-y-0.5 {cardCls} {cardHoverCls}">
          <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-45" aria-hidden="true"></div>
          <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>
          <div class="relative z-10 flex items-start justify-between gap-3">
            <div class="flex items-center gap-3">
              <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {iconTileCls}">
                <svg class="h-5 w-5" viewBox="0 0 28 28" fill="none" aria-hidden="true">
                  <path d="M5 14 C7.5 7, 10 21, 13 14 C16 7, 18.5 21, 23 14" stroke={strokePrimary} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
                  <circle cx="14" cy="14" r="2.2" fill={strokeAccent} class="ad-vec-pulse" />
                  <circle cx="14" cy="14" r="10.5" stroke={strokePrimary} stroke-opacity="0.22" stroke-width="1" stroke-dasharray="3 4" class="ad-vec-spin-rev" />
                </svg>
              </span>
              <div>
                <h3 class="text-sm font-bold tracking-tight leading-tight">STT External API</h3>
                <span class="mt-0.5 inline-block font-mono text-[9.5px] font-bold uppercase tracking-[0.16em] opacity-55">STT Engine</span>
              </div>
            </div>
            <span
              class="shrink-0 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider {providers.stt_api_configured
                ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300'
                : 'border-[#fda4af]/35 bg-[#fda4af]/12 text-[#fda4af]'}"
            >
              <span class="h-1.5 w-1.5 rounded-full {providers.stt_api_configured ? 'bg-emerald-400' : 'bg-[#fda4af]'}"></span>
              {providers.stt_api_configured ? 'Connected' : 'Pending Key'}
            </span>
          </div>
          <div class="relative z-10 mt-5 flex items-end justify-between gap-3">
            <p class="text-xs leading-relaxed opacity-70">
              Configure via <code class="rounded border px-1.5 py-0.5 font-mono text-[10.5px] {isLight ? 'border-zinc-300 bg-white text-zinc-900' : 'border-white/15 bg-black/70 text-[#fda4af]'}">STT_API_URL</code> once you provide your STT endpoint.
            </p>
            <svg class="hidden sm:block h-11 w-28 shrink-0 opacity-80" viewBox="0 0 116 48" fill="none" aria-hidden="true">
              <circle cx="66" cy="24" r="14" stroke={strokePrimary} stroke-opacity="0.65" stroke-width="1.3" stroke-dasharray="4 4" class="ad-vec-spin" />
              <circle cx="88" cy="24" r="14" stroke={strokeAccent} stroke-opacity="0.72" stroke-width="1.3" stroke-dasharray="5 3" class="ad-vec-spin-rev" />
              <circle cx="66" cy="24" r="2.6" fill={strokePrimary} class="ad-vec-pulse" />
              <circle cx="88" cy="24" r="2.6" fill={strokeAccent} class="ad-vec-pulse-delay" />
            </svg>
          </div>
        </div>
      </div>

      <div class="relative mt-4 overflow-hidden rounded-2xl border p-5 {cardCls}">
        <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
        <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>
        <div class="relative z-10 flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-3">
            <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {iconTileCls}">
              <svg class="h-4.5 w-4.5" viewBox="0 0 24 24" fill="none" stroke={strokePrimary} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="2" y="3" width="20" height="7" rx="2" />
                <rect x="2" y="14" width="20" height="7" rx="2" stroke={strokeAccent} />
                <circle cx="6" cy="6.5" r="1" fill={strokePrimary} stroke="none" />
                <circle cx="6" cy="17.5" r="1" fill={strokeAccent} stroke="none" />
              </svg>
            </span>
            <div>
              <div class="font-mono text-[10px] font-bold uppercase tracking-[0.16em] opacity-55">Active Router Proxy</div>
              <div class="mt-0.5 font-mono text-sm font-bold">{providers.router_url || 'http://localhost:20131'}</div>
            </div>
          </div>
          <span class="rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider {isLight ? 'border-zinc-300 bg-white text-zinc-900' : 'border-white/20 bg-white/[0.06] text-zinc-200'}">
            Proxy Endpoint
          </span>
        </div>
      </div>
    {/if}
  </main>

  {#if lightboxUrl}
    <div class="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 p-6 backdrop-blur-md" role="dialog" aria-modal="true" aria-label="Image preview">
      <button
        type="button"
        onclick={() => (lightboxUrl = '')}
        aria-label="Close image preview"
        class="fixed top-5 right-5 flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-white/25 bg-black/70 text-lg text-white transition-colors hover:bg-white/20"
      >
        ✕
      </button>
      <img src={lightboxUrl} alt="Full attachment preview" class="max-h-[88vh] max-w-[92vw] rounded-2xl border border-white/20 object-contain shadow-2xl" />
    </div>
  {/if}
</div>

<style>
  .ad-eq {
    transform-box: fill-box;
    transform-origin: center;
    animation: ad-eq-bounce 1.25s ease-in-out infinite;
  }
  .ad-eq-1 { animation-delay: 0s; }
  .ad-eq-2 { animation-delay: 0.2s; }
  .ad-eq-3 { animation-delay: 0.4s; }
  .ad-eq-4 { animation-delay: 0.6s; }

  @keyframes ad-eq-bounce {
    0%, 100% { transform: scaleY(0.5); opacity: 0.65; }
    50% { transform: scaleY(1.15); opacity: 1; }
  }

  .ad-vec-spin {
    transform-box: fill-box;
    transform-origin: center;
    animation: ad-spin 14s linear infinite;
  }
  .ad-vec-spin-rev {
    transform-box: fill-box;
    transform-origin: center;
    animation: ad-spin 10s linear infinite reverse;
  }

  @keyframes ad-spin {
    to { transform: rotate(360deg); }
  }

  .ad-vec-pulse {
    transform-box: fill-box;
    transform-origin: center;
    animation: ad-pulse 2.2s ease-in-out infinite;
  }
  .ad-vec-pulse-delay {
    transform-box: fill-box;
    transform-origin: center;
    animation: ad-pulse 2.2s ease-in-out 1.1s infinite;
  }

  @keyframes ad-pulse {
    0%, 100% { transform: scale(0.88); opacity: 0.5; }
    50% { transform: scale(1.18); opacity: 1; }
  }

  .ad-dash-flow {
    animation: ad-dash 4s linear infinite;
  }
  .ad-dash-flow-rev {
    animation: ad-dash 4.5s linear infinite reverse;
  }

  @keyframes ad-dash {
    from { stroke-dashoffset: 0; }
    to { stroke-dashoffset: -36; }
  }
</style>
