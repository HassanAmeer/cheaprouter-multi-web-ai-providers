<script lang="ts">
  import { onMount } from 'svelte'
  import {
    apiFetch,
    fmtDate,
    fmtNumber,
    type ContactMessageItem,
    type UsageLogItem,
    type UserProfile,
  } from '../lib/api'
  import Logo from './Logo.svelte'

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
    total_chars_used: 0,
    estimated_mrr: 0,
  })
  let byPlan = $state<Array<{ plan_id: string; count: number }>>([])
  let providers = $state({ router_url: '', tts_api_configured: false, stt_api_configured: false })

  let users = $state<UserProfile[]>([])
  let userSearch = $state('')
  let logs = $state<UsageLogItem[]>([])
  let messages = $state<ContactMessageItem[]>([])

  const isLight = $derived(theme === 'light')
  const cardCls = $derived(
    isLight
      ? 'border-rose-200/80 bg-white/90 text-zinc-900'
      : 'border-white/10 bg-[#120408]/85 text-rose-50',
  )
  const sidebarCls = $derived(
    isLight
      ? 'border-rose-200 bg-rose-50/70 text-zinc-900'
      : 'border-white/10 bg-[#0d0205]/95 text-rose-50',
  )

  function showNotice(msg: string) {
    notice = msg
    error = ''
    setTimeout(() => { if (notice === msg) notice = '' }, 3000)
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

  onMount(loadAll)

  const NAV: Array<{ id: Tab; label: string; icon: string }> = [
    { id: 'overview', label: 'Overview', icon: 'M3 3v18h18M7 16v-5M12 16V8M17 16v-3' },
    { id: 'users', label: 'Manage Users', icon: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75' },
    { id: 'usage', label: 'Global Usage', icon: 'M12 8v4l3 3m6-3a9 9 0 1 1-18 0 9 9 0 0 1 18 0z' },
    { id: 'messages', label: 'Contact Messages', icon: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' },
    { id: 'providers', label: 'API & Providers', icon: 'M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5' },
  ]
</script>

<div class="min-h-screen flex flex-col lg:flex-row {isLight ? 'bg-[#fff7f8] text-zinc-900' : 'bg-[#090103] text-rose-50'}">
  <!-- Mobile Header -->
  <div class="flex items-center justify-between border-b px-4 py-3 lg:hidden {sidebarCls}">
    <div class="flex items-center gap-2 font-bold">
      <span class="h-2.5 w-2.5 rounded-full bg-amber-400"></span>
      <span>SpokenTTS Admin</span>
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
    class="w-full shrink-0 border-r p-5 flex-col justify-between lg:flex lg:w-64 lg:min-h-screen {sidebarCls} {mobileMenuOpen ? 'flex' : 'hidden'}"
  >
    <div>
      <button type="button" onclick={onBackHome} class="cursor-pointer text-left">
        <Logo size="md" subtitle="Admin Panel" {theme} />
      </button>

      <div class="mt-5 rounded-2xl border p-3.5 {cardCls}">
        <div class="text-xs font-bold truncate">{admin.name}</div>
        <div class="text-[11px] opacity-60 truncate">{admin.email}</div>
        <span class="mt-2 inline-block rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-300">Administrator</span>
      </div>

      <nav class="mt-5 flex flex-col gap-1">
        {#each NAV as item}
          <button
            type="button"
            onclick={() => { activeTab = item.id; mobileMenuOpen = false }}
            class="flex cursor-pointer items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all {activeTab === item.id
              ? 'bg-amber-500/20 text-amber-200 border border-amber-400/35'
              : 'border border-transparent opacity-75 hover:opacity-100 hover:bg-white/5'}"
          >
            <svg class="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <path d={item.icon}></path>
            </svg>
            <span>{item.label}</span>
            {#if item.id === 'messages' && stats.open_messages > 0}
              <span class="ml-auto rounded-full bg-rose-500 px-2 py-0.5 text-[10px] font-bold text-white">{stats.open_messages}</span>
            {/if}
          </button>
        {/each}
      </nav>
    </div>

    <div class="mt-6 flex flex-col gap-2 border-t pt-4 {isLight ? 'border-rose-200' : 'border-white/10'}">
      <button
        type="button"
        onclick={onBackHome}
        class="cursor-pointer rounded-xl border px-3.5 py-2 text-xs font-semibold {isLight ? 'border-zinc-200 hover:bg-zinc-100' : 'border-white/12 hover:bg-white/5'}"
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
  <main class="flex-1 p-5 sm:p-8 overflow-x-hidden">
    {#if notice}
      <div class="mb-5 rounded-2xl border border-emerald-400/40 bg-emerald-500/15 px-4 py-3 text-xs font-medium text-emerald-300">{notice}</div>
    {/if}
    {#if error}
      <div class="mb-5 rounded-2xl border border-red-400/40 bg-red-500/15 px-4 py-3 text-xs font-medium text-red-300">{error}</div>
    {/if}

    {#if activeTab === 'overview'}
      <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-2xl font-bold tracking-tight">Admin Overview</h1>
          <p class="text-sm opacity-65">Platform health, users, plans, and contact inquiries backed by SQLite.</p>
        </div>
        <button type="button" onclick={loadAll} class="cursor-pointer rounded-full border border-white/15 px-4 py-1.5 text-xs font-semibold hover:bg-white/10">
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div class="rounded-2xl border p-5 {cardCls}">
          <div class="text-xs opacity-60">Total Users</div>
          <div class="mt-2 text-2xl font-bold">{stats.total_users}</div>
          <div class="mt-1 text-[11px] opacity-60">{stats.active_users} active</div>
        </div>
        <div class="rounded-2xl border p-5 {cardCls}">
          <div class="text-xs opacity-60">Estimated MRR</div>
          <div class="mt-2 text-2xl font-bold text-emerald-300">${fmtNumber(stats.estimated_mrr)}</div>
          <div class="mt-1 text-[11px] opacity-60">From active subscriptions</div>
        </div>
        <div class="rounded-2xl border p-5 {cardCls}">
          <div class="text-xs opacity-60">Total Requests</div>
          <div class="mt-2 text-2xl font-bold">{fmtNumber(stats.total_requests)}</div>
          <div class="mt-1 text-[11px] opacity-60">{fmtNumber(stats.total_chars_used)} chars total</div>
        </div>
        <div class="rounded-2xl border p-5 {cardCls}">
          <div class="text-xs opacity-60">Open Contact Tickets</div>
          <div class="mt-2 text-2xl font-bold text-rose-400">{stats.open_messages}</div>
          <div class="mt-1 text-[11px] opacity-60">From right-side contact sheet</div>
        </div>
      </div>

      <div class="mt-6 rounded-2xl border p-5 {cardCls}">
        <h2 class="text-sm font-bold">Users by Plan</h2>
        <div class="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          {#each byPlan as row}
            <div class="rounded-xl border border-white/10 bg-black/25 p-4">
              <div class="text-xs uppercase font-mono opacity-65">{row.plan_id}</div>
              <div class="mt-1 text-2xl font-bold">{row.count}</div>
            </div>
          {/each}
        </div>
      </div>

    {:else if activeTab === 'users'}
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-2xl font-bold tracking-tight">Manage Users</h1>
          <p class="text-sm opacity-65">Update roles, plans, and active/suspended status in SQLite.</p>
        </div>
        <div class="flex gap-2">
          <input
            type="text"
            bind:value={userSearch}
            onkeydown={(e) => e.key === 'Enter' && searchUsers()}
            placeholder="Search name, email, plan…"
            class="rounded-full border px-4 py-1.5 text-xs outline-none focus:border-amber-400 {isLight ? 'border-zinc-200 bg-white' : 'border-white/15 bg-black/40'}"
          />
          <button type="button" onclick={searchUsers} class="cursor-pointer rounded-full bg-amber-500 px-4 py-1.5 text-xs font-bold text-black">Search</button>
        </div>
      </div>

      <div class="mt-5 overflow-x-auto rounded-2xl border {cardCls}">
        <table class="w-full text-left text-xs">
          <thead class="border-b opacity-65 {isLight ? 'border-rose-100' : 'border-white/10'}">
            <tr>
              <th class="px-4 py-3">User</th>
              <th class="px-4 py-3">Role</th>
              <th class="px-4 py-3">Plan</th>
              <th class="px-4 py-3">Usage</th>
              <th class="px-4 py-3">Status</th>
              <th class="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {#each users as u (u.id)}
              <tr class="border-b last:border-0 {isLight ? 'border-rose-100' : 'border-white/5'}">
                <td class="px-4 py-3">
                  <div class="font-bold">{u.name}</div>
                  <div class="opacity-60">{u.email}</div>
                </td>
                <td class="px-4 py-3">
                  <select
                    value={u.role}
                    onchange={(e) => updateUser(u.id, { role: (e.currentTarget as HTMLSelectElement).value })}
                    class="rounded-lg border px-2 py-1 text-xs {isLight ? 'border-zinc-200 bg-white' : 'border-white/15 bg-black/50'}"
                  >
                    <option value="user">user</option>
                    <option value="admin">admin</option>
                  </select>
                </td>
                <td class="px-4 py-3">
                  <select
                    value={u.plan_id}
                    onchange={(e) => updateUser(u.id, { plan_id: (e.currentTarget as HTMLSelectElement).value })}
                    class="rounded-lg border px-2 py-1 text-xs {isLight ? 'border-zinc-200 bg-white' : 'border-white/15 bg-black/50'}"
                  >
                    <option value="free">Free</option>
                    <option value="pro">Pro</option>
                    <option value="enterprise">Enterprise</option>
                  </select>
                </td>
                <td class="px-4 py-3 font-mono">{fmtNumber(u.chars_used)} / {fmtNumber(u.chars_limit)}</td>
                <td class="px-4 py-3">
                  <button
                    type="button"
                    onclick={() => updateUser(u.id, { status: u.status === 'active' ? 'suspended' : 'active' })}
                    class="cursor-pointer rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase {u.status === 'active'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-red-500/20 text-red-300'}"
                  >
                    {u.status}
                  </button>
                </td>
                <td class="px-4 py-3 text-right">
                  {#if u.id !== admin.id}
                    <button
                      type="button"
                      onclick={() => deleteUser(u)}
                      class="cursor-pointer rounded-lg border border-red-400/30 px-2.5 py-1 text-[11px] font-semibold text-red-300 hover:bg-red-500/20"
                    >
                      Delete
                    </button>
                  {:else}
                    <span class="opacity-45 text-[11px]">You</span>
                  {/if}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>

    {:else if activeTab === 'usage'}
      <h1 class="text-2xl font-bold tracking-tight">Global Usage Logs</h1>
      <p class="mt-1 text-sm opacity-65">All TTS, STT, Stream, and Clone requests across all users.</p>

      <div class="mt-5 overflow-x-auto rounded-2xl border {cardCls}">
        <table class="w-full text-left text-xs">
          <thead class="border-b opacity-65 {isLight ? 'border-rose-100' : 'border-white/10'}">
            <tr>
              <th class="px-4 py-3">User</th>
              <th class="px-4 py-3">Type</th>
              <th class="px-4 py-3">Model</th>
              <th class="px-4 py-3">Chars</th>
              <th class="px-4 py-3">Latency</th>
              <th class="px-4 py-3">Time</th>
            </tr>
          </thead>
          <tbody>
            {#each logs as l (l.id)}
              <tr class="border-b last:border-0 {isLight ? 'border-rose-100' : 'border-white/5'}">
                <td class="px-4 py-3">{l.user_email || l.user_id}</td>
                <td class="px-4 py-3"><span class="rounded-full bg-rose-500/20 px-2 py-0.5 font-mono text-[10px] uppercase text-rose-300">{l.kind}</span></td>
                <td class="px-4 py-3 font-mono">{l.model}</td>
                <td class="px-4 py-3 font-mono">{fmtNumber(l.chars_count)}</td>
                <td class="px-4 py-3 font-mono">{l.duration_ms} ms</td>
                <td class="px-4 py-3 opacity-70">{fmtDate(l.created_at)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>

    {:else if activeTab === 'messages'}
      <h1 class="text-2xl font-bold tracking-tight">Contact Messages</h1>
      <p class="mt-1 text-sm opacity-65">Messages submitted through the right-side Contact Sheet.</p>

      <div class="mt-5 flex flex-col gap-3">
        {#each messages as m (m.id)}
          <div class="rounded-2xl border p-5 {cardCls}">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div class="text-sm font-bold">{m.subject}</div>
                <div class="text-xs opacity-65">{m.name} · {m.email} · {fmtDate(m.created_at)}</div>
              </div>
              <button
                type="button"
                onclick={() => toggleMessageStatus(m)}
                class="cursor-pointer rounded-full px-3 py-1 text-[10px] font-bold uppercase {m.status === 'open'
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'bg-emerald-500/20 text-emerald-300'}"
              >
                {m.status === 'open' ? 'Mark Resolved' : 'Resolved ✓'}
              </button>
            </div>
            <p class="mt-3 text-sm opacity-85">{m.message}</p>
          </div>
        {:else}
          <div class="rounded-2xl border p-6 text-center text-sm opacity-60 {cardCls}">No contact messages yet.</div>
        {/each}
      </div>

    {:else if activeTab === 'providers'}
      <h1 class="text-2xl font-bold tracking-tight">API &amp; Providers</h1>
      <p class="mt-1 text-sm opacity-65">Connect your external TTS &amp; STT API keys here later via environment variables.</p>

      <div class="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
        <div class="rounded-2xl border p-5 {cardCls}">
          <div class="flex items-center justify-between">
            <h3 class="font-bold">TTS External API</h3>
            <span class="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase {providers.tts_api_configured ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'}">
              {providers.tts_api_configured ? 'Connected' : 'Pending API Key'}
            </span>
          </div>
          <p class="mt-2 text-xs opacity-70">Configure via <code class="font-mono text-rose-300">TTS_API_URL</code> and <code class="font-mono text-rose-300">ROUTER_API_KEY</code> when ready.</p>
        </div>

        <div class="rounded-2xl border p-5 {cardCls}">
          <div class="flex items-center justify-between">
            <h3 class="font-bold">STT External API</h3>
            <span class="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase {providers.stt_api_configured ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'}">
              {providers.stt_api_configured ? 'Connected' : 'Pending API Key'}
            </span>
          </div>
          <p class="mt-2 text-xs opacity-70">Configure via <code class="font-mono text-rose-300">STT_API_URL</code> once you provide your STT endpoint.</p>
        </div>
      </div>

      <div class="mt-4 rounded-2xl border p-5 {cardCls}">
        <div class="text-xs font-mono opacity-65">Active Router Proxy</div>
        <div class="mt-1 font-mono text-sm">{providers.router_url || 'http://localhost:20131'}</div>
      </div>
    {/if}
  </main>
</div>
