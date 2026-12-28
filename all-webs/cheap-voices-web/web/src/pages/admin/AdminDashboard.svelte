<script lang="ts">
  import { onMount } from 'svelte'
  import {
    apiFetch,
    CHAT_IMAGE_ACCEPT,
    fmtDate,
    fmtNumber,
    uploadChatImage,
    validateChatImageFile,
    type AdminReferralsResponse,
    type ChatConversationItem,
    type ContactMessageItem,
    type UsageLogItem,
    type UserProfile,
  } from '../../lib/api'
  import Logo from '../../components/Logo.svelte'
  import Toast from '../../components/Toast.svelte'
  import SettingsPanel from '../../components/admin/SettingsPanel.svelte'
  import AdsPanel from '../../components/admin/AdsPanel.svelte'
  import ReferralsPanel from '../../components/admin/ReferralsPanel.svelte'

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

  type Tab = 'overview' | 'users' | 'usage' | 'messages' | 'referrals' | 'providers' | 'ads' | 'settings'
  let activeTab = $state<Tab>('overview')
  let mobileMenuOpen = $state(false)
  let activeAdsCount = $state(0)
  let pendingWithdrawCount = $state(0)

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
  let dailyUsageRaw = $state<Array<{ date: string; requests: number; chars: number }>>([])
  let dailySignupsRaw = $state<Array<{ date: string; count: number }>>([])
  let usageByKindRaw = $state<Array<{ kind: string; requests: number; chars: number }>>([])
  let chartMetric = $state<'requests' | 'chars' | 'signups'>('requests')
  let hoveredChartIdx = $state<number | null>(null)
  let providers = $state({ router_url: '', tts_api_configured: false, stt_api_configured: false })

  let users = $state<UserProfile[]>([])
  let userSearch = $state('')
  let logs = $state<UsageLogItem[]>([])
  let conversations = $state<ChatConversationItem[]>([])
  let convSearch = $state('')
  let selectedConv = $state<ChatConversationItem | null>(null)
  let drawerMessages = $state<ContactMessageItem[]>([])
  let drawerLoading = $state(false)
  let drawerScrollEl = $state<HTMLDivElement | null>(null)
  let drawerFileInputEl = $state<HTMLInputElement | null>(null)
  let copiedUserId = $state(false)
  let replyText = $state('')
  let replyImageFile = $state<File | null>(null)
  let replyImagePreview = $state('')
  let replyImageError = $state('')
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

  function last7DateKeys(): string[] {
    const out: string[] = []
    for (let i = 6; i >= 0; i--) {
      const d = new Date()
      d.setUTCDate(d.getUTCDate() - i)
      out.push(d.toISOString().slice(0, 10))
    }
    return out
  }

  function shortDayLabel(iso: string): string {
    try {
      const d = new Date(`${iso}T00:00:00Z`)
      return d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })
    } catch {
      return iso.slice(5)
    }
  }

  const dailyUsage = $derived.by(() => {
    if (dailyUsageRaw.length > 0) return dailyUsageRaw
    const days = last7DateKeys()
    const map = new Map<string, { requests: number; chars: number }>()
    for (const l of logs) {
      const key = String(l.created_at || '').slice(0, 10)
      if (!key) continue
      const cur = map.get(key) || { requests: 0, chars: 0 }
      cur.requests += 1
      cur.chars += Number(l.chars_count || 0)
      map.set(key, cur)
    }
    return days.map((date) => ({
      date,
      requests: map.get(date)?.requests || 0,
      chars: map.get(date)?.chars || 0,
    }))
  })

  const dailySignups = $derived.by(() => {
    if (dailySignupsRaw.length > 0) return dailySignupsRaw
    const days = last7DateKeys()
    const map = new Map<string, number>()
    for (const u of users) {
      const key = String(u.created_at || '').slice(0, 10)
      if (!key) continue
      map.set(key, (map.get(key) || 0) + 1)
    }
    return days.map((date) => ({ date, count: map.get(date) || 0 }))
  })

  const activeSeries = $derived.by(() => {
    if (chartMetric === 'signups') {
      return dailySignups.map((d) => ({ date: d.date, label: shortDayLabel(d.date), value: d.count }))
    }
    if (chartMetric === 'chars') {
      return dailyUsage.map((d) => ({ date: d.date, label: shortDayLabel(d.date), value: d.chars }))
    }
    return dailyUsage.map((d) => ({ date: d.date, label: shortDayLabel(d.date), value: d.requests }))
  })

  const chartMaxVal = $derived(Math.max(1, ...activeSeries.map((p) => p.value)))
  const chartTotalVal = $derived(activeSeries.reduce((sum, p) => sum + p.value, 0))
  const chartPeakVal = $derived(Math.max(0, ...activeSeries.map((p) => p.value)))
  const chartAvgVal = $derived(Math.round(chartTotalVal / Math.max(1, activeSeries.length)))

  const chartGeometry = $derived.by(() => {
    const w = 640
    const h = 210
    const padL = 44
    const padR = 18
    const padT = 18
    const padB = 34
    const plotW = w - padL - padR
    const plotH = h - padT - padB
    const n = Math.max(1, activeSeries.length)
    const step = n > 1 ? plotW / (n - 1) : 0
    const barW = Math.min(28, plotW / (n * 1.9))

    const pts = activeSeries.map((d, i) => {
      const x = padL + (n > 1 ? i * step : plotW / 2)
      const ratio = chartPeakVal > 0 ? d.value / chartMaxVal : 0
      const y = padT + plotH - ratio * plotH
      const barH = Math.max(d.value > 0 ? 4 : 0, ratio * plotH)
      return { ...d, x, y, barH, barX: x - barW / 2, barW }
    })

    // Smooth cubic bezier line path
    let linePath = ''
    if (pts.length > 0) {
      linePath = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`
      for (let i = 1; i < pts.length; i++) {
        const p0 = pts[i - 1]
        const p1 = pts[i]
        const cx = ((p0.x + p1.x) / 2).toFixed(1)
        linePath += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`
      }
    }

    const baseY = padT + plotH
    const areaPath =
      pts.length > 0
        ? `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${baseY.toFixed(1)} L ${pts[0].x.toFixed(1)} ${baseY.toFixed(1)} Z`
        : ''

    const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
      y: padT + plotH - t * plotH,
      label: chartPeakVal > 0 ? fmtNumber(Math.round(chartMaxVal * t)) : t === 0 ? '0' : '',
    }))

    return { w, h, padL, padR, padT, padB, baseY, pts, linePath, areaPath, ticks }
  })

  const hoveredTip = $derived.by(() => {
    if (hoveredChartIdx === null) return null
    const tip = chartGeometry.pts[hoveredChartIdx]
    if (!tip) return null
    const tx = Math.min(chartGeometry.w - 118, Math.max(chartGeometry.padL, tip.x - 54))
    const ty = Math.max(4, tip.y - 48)
    return { ...tip, tx, ty }
  })

  const engineBreakdown = $derived.by(() => {
    const counts: Record<string, { requests: number; chars: number }> = {
      tts: { requests: 0, chars: 0 },
      stt: { requests: 0, chars: 0 },
      stream: { requests: 0, chars: 0 },
      clone: { requests: 0, chars: 0 },
    }
    if (usageByKindRaw.length > 0) {
      for (const row of usageByKindRaw) {
        const k = String(row.kind || '').toLowerCase()
        if (counts[k]) {
          counts[k].requests += Number(row.requests || 0)
          counts[k].chars += Number(row.chars || 0)
        }
      }
    } else {
      for (const l of logs) {
        const k = String(l.kind || '').toLowerCase()
        if (counts[k]) {
          counts[k].requests += 1
          counts[k].chars += Number(l.chars_count || 0)
        }
      }
    }

    const items = [
      { key: 'tts', label: 'Text-to-Speech', short: 'TTS', color: isLight ? '#18181b' : '#fafafa', trackCls: isLight ? 'bg-zinc-900' : 'bg-[#fafafa]' },
      { key: 'stt', label: 'Speech-to-Text', short: 'STT', color: isLight ? '#be123c' : '#fda4af', trackCls: isLight ? 'bg-rose-700' : 'bg-[#fda4af]' },
      { key: 'stream', label: 'Live Stream', short: 'STR', color: isLight ? '#71717a' : '#a1a1aa', trackCls: isLight ? 'bg-zinc-500' : 'bg-zinc-400' },
      { key: 'clone', label: 'Voice Clone', short: 'CLN', color: isLight ? '#e11d48' : '#e11d48', trackCls: 'bg-rose-600' },
    ]
    const total = items.reduce((s, it) => s + (counts[it.key]?.requests || 0), 0)
    const r = 52
    const circ = 2 * Math.PI * r
    let offset = 0
    const segments = items.map((it) => {
      const req = counts[it.key]?.requests || 0
      const chars = counts[it.key]?.chars || 0
      const pct = total > 0 ? Math.round((req / total) * 100) : 0
      const dash = total > 0 ? (req / total) * circ : 0
      const seg = { ...it, requests: req, chars, pct, dash, dashOffset: -offset }
      offset += dash
      return seg
    })
    return { total, circ, r, segments }
  })

  function showNotice(msg: string) {
    notice = msg
    error = ''
  }

  async function loadAll() {
    loading = true
    error = ''
    try {
      const [ov, us, lg, cv, ref] = await Promise.all([
        apiFetch('/api/admin/overview'),
        apiFetch<{ users: UserProfile[] }>(`/api/admin/users?q=${encodeURIComponent(userSearch)}`),
        apiFetch<{ logs: UsageLogItem[] }>('/api/admin/usage'),
        apiFetch<{ conversations: ChatConversationItem[] }>('/api/admin/conversations'),
        apiFetch<AdminReferralsResponse>('/api/admin/referrals').catch(() => null),
      ])
      stats = ov.stats
      byPlan = ov.by_plan
      dailyUsageRaw = Array.isArray(ov.daily_usage) ? ov.daily_usage : []
      dailySignupsRaw = Array.isArray(ov.daily_signups) ? ov.daily_signups : []
      usageByKindRaw = Array.isArray(ov.usage_by_kind) ? ov.usage_by_kind : []
      providers = ov.providers
      users = us.users
      logs = lg.logs
      conversations = Array.isArray(cv.conversations) ? cv.conversations : []
      if (ref?.stats) {
        pendingWithdrawCount = Number(ref.stats.pending_withdraw_count || 0)
      }
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to load admin data.'
    } finally {
      loading = false
    }
  }

  async function refreshConversations() {
    try {
      const cv = await apiFetch<{ conversations: ChatConversationItem[] }>('/api/admin/conversations')
      conversations = Array.isArray(cv.conversations) ? cv.conversations : []
      const openTotal = conversations.reduce((sum, c) => sum + (c.open_count || 0), 0)
      stats = { ...stats, open_messages: openTotal }
      if (selectedConv) {
        const updated = conversations.find((c) => c.thread_id === selectedConv?.thread_id)
        if (updated) selectedConv = updated
      }
    } catch {}
  }

  const filteredConversations = $derived.by(() => {
    const q = convSearch.trim().toLowerCase()
    if (!q) return conversations
    return conversations.filter(
      (c) =>
        (c.user_id || '').toLowerCase().includes(q) ||
        (c.user_name || '').toLowerCase().includes(q) ||
        (c.user_email || '').toLowerCase().includes(q) ||
        (c.last_message || '').toLowerCase().includes(q),
    )
  })

  function initialsOf(name: string): string {
    const parts = String(name || 'U').trim().split(/\s+/).filter(Boolean)
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
    return (parts[0] || 'U').slice(0, 2).toUpperCase()
  }

  function formatFileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
  }

  function scrollDrawerToBottom() {
    queueMicrotask(() => {
      if (drawerScrollEl) drawerScrollEl.scrollTop = drawerScrollEl.scrollHeight
    })
  }

  async function fetchConversationThread(threadId: string, silent = false) {
    if (!silent) drawerLoading = true
    try {
      const res = await apiFetch<{ user: UserProfile | null; messages: ContactMessageItem[] }>(
        `/api/admin/conversations/${encodeURIComponent(threadId)}`,
      )
      const prevLen = drawerMessages.length
      if (selectedConv?.thread_id === threadId) {
        drawerMessages = Array.isArray(res.messages) ? res.messages : []
        if (!silent || drawerMessages.length > prevLen) {
          scrollDrawerToBottom()
        }
      }
    } catch (err) {
      if (!silent) {
        error = err instanceof Error ? err.message : 'Failed to load chat history.'
      }
    } finally {
      if (!silent) drawerLoading = false
    }
  }

  function openConversation(conv: ChatConversationItem) {
    clearReplyDraft()
    selectedConv = conv
    drawerMessages = []
    copiedUserId = false
    void fetchConversationThread(conv.thread_id, false)
  }

  function closeConversation() {
    clearReplyDraft()
    selectedConv = null
    drawerMessages = []
    copiedUserId = false
  }

  async function copyUserId(id: string) {
    try {
      await navigator.clipboard.writeText(id)
      copiedUserId = true
      setTimeout(() => (copiedUserId = false), 1500)
    } catch {}
  }

  $effect(() => {
    const activeConv = selectedConv
    if (!activeConv) return
    const timer = setInterval(() => {
      void fetchConversationThread(activeConv.thread_id, true)
      void refreshConversations()
    }, 8000)
    return () => clearInterval(timer)
  })

  $effect(() => {
    if (activeTab !== 'messages') return
    const timer = setInterval(() => {
      void refreshConversations()
    }, 15000)
    return () => clearInterval(timer)
  })

  function handleWindowKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      if (lightboxUrl) {
        lightboxUrl = ''
      } else if (selectedConv) {
        closeConversation()
      } else if (mobileMenuOpen) {
        mobileMenuOpen = false
      }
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

  async function updateUser(id: string, patch: Partial<{ status: string; plan_id: string }>) {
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

  async function toggleConversationStatus(conv: ChatConversationItem) {
    const next: 'open' | 'resolved' = conv.status === 'open' ? 'resolved' : 'open'
    try {
      const res = await apiFetch<{ ok: boolean; status: 'open' | 'resolved'; open_messages: number }>(
        `/api/admin/conversations/${encodeURIComponent(conv.thread_id)}/status`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status: next }),
        },
      )
      conversations = conversations.map((c) =>
        c.thread_id === conv.thread_id
          ? {
              ...c,
              status: res.status,
              open_count: res.status === 'open' ? Math.max(1, c.open_count) : 0,
            }
          : c,
      )
      if (selectedConv?.thread_id === conv.thread_id) {
        selectedConv = {
          ...selectedConv,
          status: res.status,
          open_count: res.status === 'open' ? Math.max(1, selectedConv.open_count) : 0,
        }
      }
      drawerMessages = drawerMessages.map((m) => ({ ...m, status: res.status }))
      stats = { ...stats, open_messages: Number(res.open_messages ?? stats.open_messages) }
      showNotice(`Conversation marked ${res.status}.`)
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to update conversation status.'
    }
  }

  function pickReplyImage(e: Event) {
    const input = e.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    const validationErr = validateChatImageFile(file)
    if (validationErr) {
      replyImageError = validationErr
      return
    }
    replyImageError = ''
    if (replyImagePreview) {
      try { URL.revokeObjectURL(replyImagePreview) } catch {}
    }
    replyImageFile = file
    replyImagePreview = URL.createObjectURL(file)
  }

  function clearReplyImageOnly() {
    if (replyImagePreview) {
      try { URL.revokeObjectURL(replyImagePreview) } catch {}
    }
    replyImageFile = null
    replyImagePreview = ''
    replyImageError = ''
  }

  function clearReplyDraft() {
    clearReplyImageOnly()
    replyText = ''
  }

  async function sendAdminReply() {
    const target = selectedConv
    if (!target) return
    const trimmed = replyText.trim()
    if (!trimmed && !replyImageFile) return
    sendingReply = true
    error = ''
    replyImageError = ''
    try {
      let imageUrl: string | null = null
      if (replyImageFile) {
        imageUrl = await uploadChatImage(replyImageFile, 'admin')
      }
      const res = await apiFetch<{ message: ContactMessageItem }>(
        `/api/admin/conversations/${encodeURIComponent(target.thread_id)}/reply`,
        {
          method: 'POST',
          body: JSON.stringify({ message: trimmed, image_url: imageUrl }),
        },
      )
      drawerMessages = [...drawerMessages, res.message]
      clearReplyDraft()
      scrollDrawerToBottom()
      await refreshConversations()
    } catch (err) {
      replyImageError = err instanceof Error ? err.message : 'Failed to send reply.'
    } finally {
      sendingReply = false
    }
  }

  async function deleteConversation(conv: ChatConversationItem, e?: Event) {
    e?.stopPropagation()
    if (!confirm(`Delete entire chat history with ${conv.user_name}?`)) return
    error = ''
    try {
      const res = await apiFetch<{ ok: boolean; open_messages?: number }>(
        `/api/admin/conversations/${encodeURIComponent(conv.thread_id)}`,
        { method: 'DELETE' },
      )
      conversations = conversations.filter((c) => c.thread_id !== conv.thread_id)
      if (selectedConv?.thread_id === conv.thread_id) {
        closeConversation()
      }
      if (typeof res.open_messages === 'number') {
        stats = { ...stats, open_messages: res.open_messages }
      }
      showNotice(`Deleted chat with ${conv.user_name}.`)
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to delete conversation.'
    }
  }

  async function deleteSingleMessage(m: ContactMessageItem) {
    if (!confirm('Delete this message?')) return
    error = ''
    try {
      const res = await apiFetch<{ ok: boolean; open_messages?: number }>(
        `/api/admin/messages/${encodeURIComponent(m.id)}`,
        { method: 'DELETE' },
      )
      drawerMessages = drawerMessages.filter((x) => x.id !== m.id)
      if (typeof res.open_messages === 'number') {
        stats = { ...stats, open_messages: res.open_messages }
      }
      await refreshConversations()
      if (selectedConv && drawerMessages.length === 0) {
        closeConversation()
      }
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to delete message.'
    }
  }

  onMount(loadAll)

  const NAV: Array<{ id: Tab; label: string; icon: string }> = [
    { id: 'overview', label: 'Overview', icon: 'M3 3v18h18M7 16v-5M12 16V8M17 16v-3' },
    { id: 'users', label: 'Manage Users', icon: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75' },
    { id: 'usage', label: 'Global Usage', icon: 'M12 8v4l3 3m6-3a9 9 0 1 1-18 0 9 9 0 0 1 18 0z' },
    { id: 'messages', label: 'Users Msgs', icon: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' },
    { id: 'referrals', label: 'Referrals & Payouts', icon: 'M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6' },
    { id: 'ads', label: 'Ads', icon: 'M3 11l18-5v12L3 14v-3zM11.6 16.8a3 3 0 1 1-5.8-1.6' },
    { id: 'settings', label: 'Settings', icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z' },
    { id: 'providers', label: 'API & Providers', icon: 'M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5' },
  ]
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<div class="min-h-screen flex flex-col lg:flex-row {isLight ? 'bg-[#f4f4f6] text-zinc-900' : 'bg-[#070708] text-zinc-100'}">
  <!-- Mobile & Tablet Sticky Header -->
  <header class="sticky top-0 z-30 flex items-center justify-between gap-3 overflow-hidden border-b px-4 py-3 backdrop-blur-md lg:hidden {sidebarCls}">
    <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-45" aria-hidden="true"></div>
    <div class="relative z-10 flex min-w-0 items-center gap-2.5 text-sm font-bold tracking-tight">
      <button
        type="button"
        onclick={() => (mobileMenuOpen = !mobileMenuOpen)}
        aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
        aria-expanded={mobileMenuOpen}
        aria-controls="admin-dashboard-sidebar"
        class="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border transition-all {pillBtnCls}"
      >
        <svg class="h-4.5 w-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          {#if mobileMenuOpen}
            <path d="M18 6 6 18M6 6l12 12" />
          {:else}
            <line x1="3" y1="6" x2="21" y2="6" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
          {/if}
        </svg>
      </button>
      <span class="truncate">Cheap Voices Admin</span>
    </div>
    {#if stats.open_messages > 0}
      <button
        type="button"
        onclick={() => { activeTab = 'messages'; mobileMenuOpen = false }}
        class="relative z-10 shrink-0 cursor-pointer rounded-full border border-[#fda4af]/40 bg-[#fda4af]/15 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#fda4af]"
      >
        {stats.open_messages} Open
      </button>
    {/if}
  </header>

  <!-- Mobile & Tablet Slide-Over Backdrop -->
  {#if mobileMenuOpen}
    <button
      type="button"
      aria-label="Close navigation drawer"
      onclick={() => (mobileMenuOpen = false)}
      class="fixed inset-0 z-40 cursor-pointer bg-black/65 backdrop-blur-[2px] transition-opacity lg:hidden"
    ></button>
  {/if}

  <!-- Sidebar (Slide-over drawer below lg, pinned fixed on lg+) -->
  <aside
    id="admin-dashboard-sidebar"
    aria-label="Admin dashboard navigation"
    class="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] shrink-0 flex-col justify-between overflow-y-auto overflow-x-hidden border-r p-5 transition-transform duration-300 ease-out {mobileMenuOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full pointer-events-none'} lg:z-30 lg:w-64 lg:translate-x-0 lg:pointer-events-auto lg:shadow-none {sidebarCls}"
  >
    <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-45" aria-hidden="true"></div>
    <div
      class="pointer-events-none absolute inset-0 {isLight
        ? 'bg-[radial-gradient(ellipse_80%_45%_at_50%_0%,rgba(255,255,255,0.6),transparent_70%)]'
        : 'bg-[radial-gradient(ellipse_80%_45%_at_50%_0%,rgba(255,255,255,0.06),transparent_70%)]'}"
      aria-hidden="true"
    ></div>

    <div class="relative z-10">
      <div class="flex items-start justify-between gap-2">
        <button type="button" onclick={() => { mobileMenuOpen = false; onBackHome() }} class="cursor-pointer text-left">
          <Logo size="md" subtitle="Admin Panel" {theme} />
        </button>
        <button
          type="button"
          onclick={() => (mobileMenuOpen = false)}
          aria-label="Close navigation drawer"
          class="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors lg:hidden {pillBtnCls}"
        >
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>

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
            {:else if item.id === 'referrals' && pendingWithdrawCount > 0}
              <span
                class="ml-auto rounded-full px-2 py-0.5 font-mono text-[10px] font-bold {activeTab === item.id
                  ? isLight
                    ? 'bg-white text-zinc-900'
                    : 'bg-[#111113] text-white'
                  : isLight
                    ? 'bg-amber-100 text-amber-800 border border-amber-300'
                    : 'bg-amber-500/20 text-amber-300 border border-amber-400/35'}"
              >
                {pendingWithdrawCount}
              </span>
            {:else if item.id === 'ads' && activeAdsCount > 0}
              <span
                class="ml-auto rounded-full px-2 py-0.5 font-mono text-[10px] font-bold {activeTab === item.id
                  ? isLight
                    ? 'bg-white text-zinc-900'
                    : 'bg-[#111113] text-white'
                  : 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/35'}"
              >
                {activeAdsCount}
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
  <main class="relative min-w-0 flex-1 p-4 sm:p-6 lg:p-8 overflow-x-clip lg:ml-64">
    {#if notice}
      <Toast message={notice} kind="success" duration={3600} {theme} onClose={() => (notice = '')} />
    {:else if error}
      <Toast message={error} kind="error" duration={4500} {theme} onClose={() => (error = '')} />
    {/if}

    {#if activeTab === 'overview'}
      <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <span class="inline-block font-mono text-[10px] font-bold uppercase tracking-[0.18em] opacity-50">Control Center</span>
          <h1 class="mt-0.5 text-xl font-bold tracking-tight sm:text-2xl">Admin Overview</h1>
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
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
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

      <!-- Analytics Charts Row: Mascot-Dark Area/Bar Hybrid + Engine Donut -->
      <div class="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <!-- Left (2 cols): Interactive 7-Day Platform Activity Chart -->
        <div class="relative xl:col-span-2 overflow-hidden rounded-3xl border p-5 sm:p-6 {cardCls}">
          <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
          <div
            class="pointer-events-none absolute inset-x-10 top-0 h-px {isLight
              ? 'bg-gradient-to-r from-transparent via-white to-transparent'
              : 'bg-gradient-to-r from-transparent via-white/35 to-transparent'}"
            aria-hidden="true"
          ></div>
          <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>

          <div class="relative z-10 flex flex-wrap items-start justify-between gap-3">
            <div class="flex items-center gap-3">
              <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {iconTileCls}">
                <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke={strokePrimary} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
                </svg>
              </span>
              <div>
                <h2 class="text-sm font-bold tracking-tight leading-tight">7-Day Platform Activity</h2>
                <p class="mt-0.5 font-mono text-[10px] uppercase tracking-[0.14em] opacity-55">
                  {chartMetric === 'requests'
                    ? 'Total API Requests Trend'
                    : chartMetric === 'chars'
                      ? 'Characters Synthesized Trend'
                      : 'New User Registrations'}
                </p>
              </div>
            </div>

            <!-- Interactive Metric Switcher Pill -->
            <div class="inline-flex max-w-full flex-wrap items-center gap-1 rounded-full border p-1 {isLight ? 'border-zinc-300 bg-white/80' : 'border-white/12 bg-black/65'}">
              {#each [
                { id: 'requests', label: 'Requests' },
                { id: 'chars', label: 'Chars' },
                { id: 'signups', label: 'Signups' },
              ] as tab (tab.id)}
                <button
                  type="button"
                  onclick={() => { chartMetric = tab.id as 'requests' | 'chars' | 'signups'; hoveredChartIdx = null }}
                  class="cursor-pointer rounded-full px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-all sm:px-3 {chartMetric === tab.id
                    ? isLight
                      ? 'bg-zinc-900 text-white shadow-sm'
                      : 'bg-gradient-to-br from-[#fafafa] to-[#c4c4cc] text-[#09090b] shadow-[0_2px_10px_rgba(255,255,255,0.16)]'
                    : 'opacity-60 hover:opacity-100'}"
                >
                  {tab.label}
                </button>
              {/each}
            </div>
          </div>

          <!-- Responsive Hybrid SVG Area + Bar Chart -->
          <div class="relative z-10 mt-5">
            <svg
              class="w-full h-auto overflow-hidden"
              viewBox="0 0 {chartGeometry.w} {chartGeometry.h}"
              role="img"
              aria-label="7-Day Platform Activity Chart"
              onmouseleave={() => (hoveredChartIdx = null)}
            >
              <defs>
                <linearGradient id="adAreaFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color={chartMetric === 'chars' ? '#fda4af' : '#fafafa'} stop-opacity={isLight ? '0.26' : '0.3'} />
                  <stop offset="65%" stop-color={chartMetric === 'chars' ? '#e11d48' : '#fda4af'} stop-opacity={isLight ? '0.06' : '0.08'} />
                  <stop offset="100%" stop-color="#000000" stop-opacity="0" />
                </linearGradient>
                <linearGradient id="adBarFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color={isLight ? '#18181b' : '#ffffff'} stop-opacity={isLight ? '0.18' : '0.16'} />
                  <stop offset="100%" stop-color={isLight ? '#18181b' : '#ffffff'} stop-opacity="0.02" />
                </linearGradient>
              </defs>

              <!-- Horizontal dashed gridlines & Y-axis labels -->
              {#each chartGeometry.ticks as tick}
                <line
                  x1={chartGeometry.padL}
                  y1={tick.y}
                  x2={chartGeometry.w - chartGeometry.padR}
                  y2={tick.y}
                  stroke={isLight ? '#18181b' : '#ffffff'}
                  stroke-opacity={isLight ? '0.09' : '0.08'}
                  stroke-dasharray={tick.y === chartGeometry.baseY ? undefined : '3 5'}
                  stroke-width="1"
                />
                {#if tick.label}
                  <text
                    x={chartGeometry.padL - 8}
                    y={tick.y + 3.5}
                    text-anchor="end"
                    font-family="ui-monospace, monospace"
                    font-size="9.5"
                    fill={isLight ? '#52525b' : '#a1a1aa'}
                  >
                    {tick.label}
                  </text>
                {/if}
              {/each}

              <!-- Subtle histogram bars -->
              {#each chartGeometry.pts as pt, i (pt.date)}
                {#if pt.barH > 0}
                  <rect
                    x={pt.barX}
                    y={chartGeometry.baseY - pt.barH}
                    width={pt.barW}
                    height={pt.barH}
                    rx="5"
                    fill={hoveredChartIdx === i ? (isLight ? 'rgba(190,18,60,0.28)' : 'rgba(253,164,175,0.28)') : 'url(#adBarFill)'}
                    class="transition-all duration-200"
                  />
                {/if}
              {/each}

              <!-- Area gradient under curve -->
              {#if chartGeometry.areaPath}
                <path d={chartGeometry.areaPath} fill="url(#adAreaFill)" />
              {/if}

              <!-- Luminous main curve -->
              {#if chartGeometry.linePath}
                <path
                  d={chartGeometry.linePath}
                  fill="none"
                  stroke={chartMetric === 'chars' ? (isLight ? '#be123c' : '#fda4af') : strokePrimary}
                  stroke-width="2.2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  class="ad-line-glow"
                />
              {/if}

              <!-- Vertical hover crosshair -->
              {#if hoveredChartIdx !== null && chartGeometry.pts[hoveredChartIdx]}
                <line
                  x1={chartGeometry.pts[hoveredChartIdx].x}
                  y1={chartGeometry.padT}
                  x2={chartGeometry.pts[hoveredChartIdx].x}
                  y2={chartGeometry.baseY}
                  stroke={strokeAccent}
                  stroke-opacity="0.45"
                  stroke-dasharray="3 3"
                  stroke-width="1"
                />
              {/if}

              <!-- Data nodes + invisible hitzones + X labels -->
              {#each chartGeometry.pts as pt, i (pt.date)}
                <g
                  role="presentation"
                  class="cursor-pointer"
                  onmouseenter={() => (hoveredChartIdx = i)}
                >
                  <rect
                    x={pt.x - 36}
                    y={chartGeometry.padT}
                    width="72"
                    height={chartGeometry.baseY - chartGeometry.padT + 26}
                    fill="transparent"
                  />
                  {#if hoveredChartIdx === i}
                    <circle cx={pt.x} cy={pt.y} r="9" fill={strokeAccent} fill-opacity="0.22" />
                  {/if}
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={hoveredChartIdx === i ? 5 : 3.5}
                    fill={hoveredChartIdx === i ? strokeAccent : strokePrimary}
                    stroke={isLight ? '#ffffff' : '#0b0b0e'}
                    stroke-width="2"
                  />
                  <text
                    x={pt.x}
                    y={chartGeometry.baseY + 18}
                    text-anchor="middle"
                    font-family="ui-monospace, monospace"
                    font-size="10"
                    font-weight={hoveredChartIdx === i ? '700' : '500'}
                    fill={hoveredChartIdx === i ? strokePrimary : isLight ? '#52525b' : '#a1a1aa'}
                  >
                    {pt.label}
                  </text>
                </g>
              {/each}

              <!-- Floating Tooltip inside SVG -->
              {#if hoveredTip}
                <g transform="translate({hoveredTip.tx}, {hoveredTip.ty})" class="pointer-events-none">
                  <rect
                    width="108"
                    height="38"
                    rx="10"
                    fill={isLight ? '#18181b' : '#09090b'}
                    stroke="rgba(255,255,255,0.22)"
                    stroke-width="1"
                  />
                  <text x="54" y="15" text-anchor="middle" font-family="ui-monospace, monospace" font-size="9" fill="#a1a1aa">
                    {hoveredTip.date.slice(5)} · {hoveredTip.label}
                  </text>
                  <text x="54" y="29" text-anchor="middle" font-family="ui-monospace, monospace" font-size="11.5" font-weight="700" fill="#fafafa">
                    {fmtNumber(hoveredTip.value)} {chartMetric === 'chars' ? 'ch' : chartMetric === 'signups' ? 'usr' : 'req'}
                  </text>
                </g>
              {/if}
            </svg>
          </div>

          <!-- Summary Stats Strip -->
          <div class="relative z-10 mt-4 grid grid-cols-3 gap-2 border-t pt-4 sm:gap-3 {isLight ? 'border-zinc-300/70' : 'border-white/[0.08]'}">
            <div class="min-w-0">
              <div class="font-mono text-[9px] font-bold uppercase tracking-[0.12em] opacity-50 sm:text-[9.5px] sm:tracking-[0.15em]">7-Day Total</div>
              <div class="mt-0.5 truncate font-mono text-sm font-extrabold tabular-nums sm:text-base">{fmtNumber(chartTotalVal)}</div>
            </div>
            <div class="min-w-0">
              <div class="font-mono text-[9px] font-bold uppercase tracking-[0.12em] opacity-50 sm:text-[9.5px] sm:tracking-[0.15em]">Daily Peak</div>
              <div class="mt-0.5 truncate font-mono text-sm font-extrabold tabular-nums sm:text-base {isLight ? 'text-rose-700' : 'text-[#fda4af]'}">{fmtNumber(chartPeakVal)}</div>
            </div>
            <div class="min-w-0">
              <div class="font-mono text-[9px] font-bold uppercase tracking-[0.12em] opacity-50 sm:text-[9.5px] sm:tracking-[0.15em]">Daily Avg</div>
              <div class="mt-0.5 truncate font-mono text-sm font-extrabold tabular-nums sm:text-base">{fmtNumber(chartAvgVal)}</div>
            </div>
          </div>
        </div>

        <!-- Right (1 col): Engine Split Animated Donut Chart -->
        <div class="relative flex flex-col justify-between overflow-hidden rounded-3xl border p-5 sm:p-6 {cardCls}">
          <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
          <div
            class="pointer-events-none absolute inset-x-8 top-0 h-px {isLight
              ? 'bg-gradient-to-r from-transparent via-white to-transparent'
              : 'bg-gradient-to-r from-transparent via-white/35 to-transparent'}"
            aria-hidden="true"
          ></div>
          <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>

          <div class="relative z-10">
            <div class="flex items-start justify-between gap-2">
              <div>
                <h2 class="text-sm font-bold tracking-tight leading-tight">Engine Distribution</h2>
                <p class="mt-0.5 font-mono text-[10px] uppercase tracking-[0.14em] opacity-55">Calls by API Kind</p>
              </div>
              <span class="rounded-full border px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider {isLight ? 'border-zinc-300 bg-white text-zinc-700' : 'border-white/15 bg-black/65 text-zinc-200'}">
                4 Engines
              </span>
            </div>

            <!-- Centered Ring Donut -->
            <div class="relative mx-auto mt-5 flex h-40 w-40 items-center justify-center">
              <svg class="h-40 w-40 -rotate-90" viewBox="0 0 140 140" aria-hidden="true">
                <circle
                  cx="70"
                  cy="70"
                  r={engineBreakdown.r}
                  fill="none"
                  stroke={isLight ? 'rgba(24,24,27,0.1)' : 'rgba(255,255,255,0.08)'}
                  stroke-width="14"
                />
                {#each engineBreakdown.segments as seg (seg.key)}
                  {#if seg.requests > 0}
                    <circle
                      cx="70"
                      cy="70"
                      r={engineBreakdown.r}
                      fill="none"
                      stroke={seg.color}
                      stroke-width="14"
                      stroke-linecap="round"
                      stroke-dasharray="{seg.dash.toFixed(1)} {engineBreakdown.circ.toFixed(1)}"
                      stroke-dashoffset={seg.dashOffset.toFixed(1)}
                      class="transition-all duration-500"
                    />
                  {/if}
                {/each}
              </svg>
              <div class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span class="font-mono text-2xl font-extrabold leading-none tracking-tight tabular-nums">{fmtNumber(engineBreakdown.total)}</span>
                <span class="mt-1 font-mono text-[9.5px] font-bold uppercase tracking-[0.18em] opacity-50">Total Calls</span>
              </div>
            </div>
          </div>

          <!-- Legend Bars -->
          <div class="relative z-10 mt-5 flex flex-col gap-3">
            {#each engineBreakdown.segments as seg (seg.key)}
              <div>
                <div class="flex items-center justify-between gap-2 text-xs">
                  <div class="flex items-center gap-2 min-w-0">
                    <span class="h-2.5 w-2.5 shrink-0 rounded-full {seg.trackCls}"></span>
                    <span class="truncate font-medium">{seg.label}</span>
                  </div>
                  <span class="shrink-0 font-mono text-[11px] tabular-nums opacity-80">
                    {fmtNumber(seg.requests)} <span class="opacity-50">({seg.pct}%)</span>
                  </span>
                </div>
                <div class="mt-1.5 h-1.5 w-full overflow-hidden rounded-full {isLight ? 'bg-zinc-200' : 'bg-white/[0.07]'}">
                  <div
                    class="h-full rounded-full transition-all duration-500 {seg.trackCls}"
                    style="width: {seg.pct > 0 ? Math.max(4, seg.pct) : 0}%"
                  ></div>
                </div>
              </div>
            {/each}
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

        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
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
            <div class="col-span-full relative overflow-hidden rounded-2xl border p-6 text-center text-xs opacity-60 {cardCls}">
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
        <div class="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3.5 sm:px-6 sm:py-4 {isLight ? 'border-zinc-300/80 bg-white/55' : 'border-white/10 bg-black/35'}">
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
          <table class="w-full min-w-[680px] text-left text-xs">
            <thead class="border-b font-mono text-[10px] uppercase tracking-[0.14em] opacity-60 {isLight ? 'border-zinc-300/70 bg-zinc-100/70' : 'border-white/10 bg-white/[0.03]'}">
              <tr>
                <th class="px-4 py-3 sm:px-6 sm:py-3.5">User</th>
                <th class="px-4 py-3 sm:py-3.5">Plan</th>
                <th class="px-4 py-3 sm:py-3.5">Usage</th>
                <th class="px-4 py-3 sm:py-3.5">Status</th>
                <th class="px-4 py-3 text-right sm:px-6 sm:py-3.5">Actions</th>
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
                  <td colspan="5" class="px-6 py-10 text-center text-xs opacity-55">No users matched your search.</td>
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

        <div class="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3.5 sm:px-6 sm:py-4 {isLight ? 'border-zinc-300/80 bg-white/55' : 'border-white/10 bg-black/35'}">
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
          <table class="w-full min-w-[680px] text-left text-xs">
            <thead class="border-b font-mono text-[10px] uppercase tracking-[0.14em] opacity-60 {isLight ? 'border-zinc-300/70 bg-zinc-100/70' : 'border-white/10 bg-white/[0.03]'}">
              <tr>
                <th class="px-4 py-3 sm:px-6 sm:py-3.5">User</th>
                <th class="px-4 py-3 sm:py-3.5">Type</th>
                <th class="px-4 py-3 sm:py-3.5">Model</th>
                <th class="px-4 py-3 sm:py-3.5">Chars</th>
                <th class="px-4 py-3 sm:py-3.5">Latency</th>
                <th class="px-4 py-3 text-right sm:px-6 sm:py-3.5">Time</th>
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
          <h1 class="mt-0.5 text-2xl font-bold tracking-tight">Users Msgs</h1>
          <p class="mt-0.5 text-sm opacity-60">Click any user to open their full chat history and reply with text or images only.</p>
        </div>
        <div class="flex items-center gap-2">
          <button
            type="button"
            onclick={() => refreshConversations()}
            class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-all {pillBtnCls}"
          >
            <svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <polyline points="21 3 21 9 15 9" />
            </svg>
            Refresh
          </button>
          <span class="rounded-full border px-3.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider {stats.open_messages > 0
            ? 'border-[#fda4af]/40 bg-[#fda4af]/15 text-[#fda4af]'
            : isLight
              ? 'border-zinc-300 bg-white text-zinc-700'
              : 'border-white/20 bg-white/[0.06] text-zinc-200'}">
            {stats.open_messages} Open
          </span>
        </div>
      </div>

      <!-- Search Bar -->
      <div class="relative mt-5">
        <svg class="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 opacity-45" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.3-4.3" />
        </svg>
        <input
          type="text"
          bind:value={convSearch}
          placeholder="Search by user ID, name, email, or last message..."
          class="w-full rounded-2xl border py-2.5 pr-4 pl-11 text-sm outline-none transition-all {inputCls}"
        />
      </div>

      <!-- User Conversations List -->
      <div class="mt-4 flex flex-col gap-3">
        {#each filteredConversations as conv (conv.thread_id)}
          <div
            role="button"
            tabindex="0"
            onclick={() => openConversation(conv)}
            onkeydown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                openConversation(conv)
              }
            }}
            class="group relative flex w-full cursor-pointer flex-col gap-3 overflow-hidden rounded-2xl border p-3.5 text-left transition-all duration-200 hover:-translate-y-0.5 sm:flex-row sm:items-center sm:gap-4 sm:p-4 {cardCls} {selectedConv?.thread_id === conv.thread_id
              ? isLight
                ? 'border-zinc-900 ring-1 ring-zinc-900/20'
                : 'border-[#fda4af]/55 ring-1 ring-[#fda4af]/25'
              : conv.open_count > 0
                ? isLight
                  ? 'border-zinc-400 hover:border-zinc-600'
                  : 'border-[#fda4af]/30 hover:border-[#fda4af]/55'
                : cardHoverCls}"
          >
            <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
            <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>

            <div class="relative z-10 flex w-full min-w-0 flex-1 items-start gap-3 sm:items-center sm:gap-4">
            <!-- Avatar Monogram -->
            <div class="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border font-mono text-xs font-bold tracking-wider {iconTileCls}">
              {initialsOf(conv.user_name)}
              {#if conv.open_count > 0}
                <span class="absolute -top-1 -right-1 flex h-3 w-3">
                  <span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#fda4af] opacity-75"></span>
                  <span class="relative inline-flex h-3 w-3 rounded-full bg-[#fda4af] ring-2 {isLight ? 'ring-white' : 'ring-[#111113]'}"></span>
                </span>
              {/if}
            </div>

            <!-- User Identity & Last Message Snippet -->
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="truncate text-sm font-bold tracking-tight">{conv.user_name}</span>
                <span class="max-w-full truncate rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wide {isLight ? 'border-zinc-300 bg-white/90 text-zinc-700' : 'border-white/15 bg-black/60 text-zinc-300'}">
                  ID: {conv.user_id || conv.thread_id}
                </span>
                {#if conv.plan_id}
                  <span class="rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider opacity-70 {isLight ? 'border-zinc-300 bg-zinc-100 text-zinc-700' : 'border-white/12 bg-white/[0.05] text-zinc-300'}">
                    {conv.plan_id}
                  </span>
                {/if}
              </div>

              {#if conv.user_email}
                <div class="mt-0.5 truncate font-mono text-[11px] opacity-50">{conv.user_email}</div>
              {/if}

              <!-- Last Message Preview -->
              <div class="mt-2 flex items-center gap-1.5 text-xs {conv.open_count > 0 ? 'font-medium opacity-95' : 'opacity-70'}">
                {#if conv.last_sender_role === 'admin'}
                  <span class="shrink-0 font-mono text-[10px] font-bold uppercase tracking-wider text-[#fda4af]">You:</span>
                {/if}
                {#if conv.last_image_url}
                  <span class="inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider {isLight ? 'border-zinc-300 bg-white text-zinc-700' : 'border-white/15 bg-white/[0.07] text-zinc-200'}">
                    <svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <rect x="3" y="3" width="18" height="18" rx="2" />
                      <circle cx="8.5" cy="8.5" r="1.5" />
                      <path d="m21 15-5-5L5 21" />
                    </svg>
                    Image
                  </span>
                {/if}
                <span class="truncate">
                  {conv.last_message || (conv.last_image_url ? 'Sent an image' : 'No message text')}
                </span>
              </div>
            </div>
            </div>

            <!-- Right Meta Column -->
            <div class="relative z-10 flex w-full shrink-0 flex-wrap items-center justify-between gap-2 border-t pt-2.5 sm:w-auto sm:flex-col sm:items-end sm:justify-start sm:gap-1.5 sm:border-t-0 sm:pt-0 {isLight ? 'border-zinc-200/80' : 'border-white/[0.06]'}">
              <span class="font-mono text-[10px] opacity-55">{fmtDate(conv.last_message_at)}</span>
              <div class="flex items-center gap-1.5">
                <span class="rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-bold {isLight ? 'border-zinc-300 bg-white text-zinc-700' : 'border-white/15 bg-black/50 text-zinc-300'}">
                  {conv.message_count} {conv.message_count === 1 ? 'msg' : 'msgs'}
                </span>
                {#if conv.open_count > 0}
                  <span class="rounded-full border border-[#fda4af]/40 bg-[#fda4af]/15 px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#fda4af]">
                    {conv.open_count} Open
                  </span>
                {:else}
                  <span class="rounded-full border border-emerald-400/35 bg-emerald-500/12 px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider {isLight ? 'text-emerald-700' : 'text-emerald-300'}">
                    Resolved
                  </span>
                {/if}
              </div>
              <div class="mt-0.5 flex items-center gap-2">
                <span class="inline-flex items-center gap-1 font-mono text-[10px] font-semibold uppercase tracking-wider opacity-45 transition-opacity group-hover:opacity-100">
                  Open Chat →
                </span>
                <button
                  type="button"
                  onclick={(e) => deleteConversation(conv, e)}
                  aria-label="Delete chat with {conv.user_name}"
                  title="Delete chat"
                  class="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border transition-colors {isLight
                    ? 'border-zinc-300 bg-white text-zinc-500 hover:border-red-300 hover:bg-red-50 hover:text-red-600'
                    : 'border-white/15 bg-black/50 text-zinc-400 hover:border-rose-400/45 hover:bg-rose-500/15 hover:text-rose-300'}"
                >
                  <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M3 6h18" />
                    <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                    <path d="M10 11v6M14 11v6" />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        {:else}
          <div class="relative overflow-hidden rounded-2xl border p-10 text-center text-sm opacity-60 {cardCls}">
            <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
            <span class="relative z-10">
              {convSearch.trim() ? 'No users match your search.' : 'No user conversations yet.'}
            </span>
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
          <div class="flex min-w-0 items-center gap-3">
            <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {iconTileCls}">
              <svg class="h-4.5 w-4.5" viewBox="0 0 24 24" fill="none" stroke={strokePrimary} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="2" y="3" width="20" height="7" rx="2" />
                <rect x="2" y="14" width="20" height="7" rx="2" stroke={strokeAccent} />
                <circle cx="6" cy="6.5" r="1" fill={strokePrimary} stroke="none" />
                <circle cx="6" cy="17.5" r="1" fill={strokeAccent} stroke="none" />
              </svg>
            </span>
            <div class="min-w-0">
              <div class="font-mono text-[10px] font-bold uppercase tracking-[0.16em] opacity-55">Active Router Proxy</div>
              <div class="mt-0.5 break-all font-mono text-sm font-bold">{providers.router_url || 'http://localhost:20131'}</div>
            </div>
          </div>
          <span class="rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider {isLight ? 'border-zinc-300 bg-white text-zinc-900' : 'border-white/20 bg-white/[0.06] text-zinc-200'}">
            Proxy Endpoint
          </span>
        </div>
      </div>
    {:else if activeTab === 'referrals'}
      <ReferralsPanel
        {theme}
        onNotify={(msg) => showNotice(msg)}
        onError={(msg) => { error = msg }}
        onPendingChange={(c) => { pendingWithdrawCount = c }}
      />
    {:else if activeTab === 'ads'}
      <AdsPanel
        {theme}
        onNotify={(msg) => showNotice(msg)}
        onError={(msg) => { error = msg }}
        onCountChange={(count) => { activeAdsCount = count }}
      />
    {:else if activeTab === 'settings'}
      <SettingsPanel
        {theme}
        onNotify={(msg) => showNotice(msg)}
        onError={(msg) => { error = msg }}
      />
    {/if}
  </main>

  <!-- Right-Side User Chat History Sheet / Drawer -->
  {#if selectedConv}
    <div class="fixed inset-0 z-[90] flex justify-end" role="dialog" aria-modal="true" aria-label="Chat history with {selectedConv.user_name}">
      <!-- Backdrop -->
      <button
        type="button"
        onclick={closeConversation}
        aria-label="Close chat sheet"
        class="absolute inset-0 cursor-pointer bg-black/65 backdrop-blur-[2px] transition-opacity"
      ></button>

      <!-- Drawer Panel -->
      <aside
        class="ad-drawer-in relative z-10 flex h-full w-full max-w-[500px] flex-col overflow-hidden border-l shadow-2xl {isLight
          ? 'border-zinc-300 bg-gradient-to-b from-[#fafafa] via-[#f2f2f4] to-[#e9e9ee] text-zinc-900'
          : 'border-white/15 bg-gradient-to-b from-[#1a1a1d] via-[#101012] to-[#070708] text-zinc-100'}"
      >
        <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
        <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>

        <!-- Drawer Header -->
        <header class="relative z-10 flex items-start justify-between gap-2.5 border-b px-4 py-3 sm:gap-3 sm:px-5 sm:py-4 {isLight ? 'border-zinc-300/80 bg-white/75' : 'border-white/10 bg-black/40'}">
          <div class="flex min-w-0 items-start gap-3">
            <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border font-mono text-xs font-bold {iconTileCls}">
              {initialsOf(selectedConv.user_name)}
            </div>
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <h2 class="truncate text-sm font-bold tracking-tight">{selectedConv.user_name}</h2>
                <button
                  type="button"
                  onclick={() => selectedConv && copyUserId(selectedConv.user_id || selectedConv.thread_id)}
                  class="inline-flex max-w-full cursor-pointer items-center gap-1 truncate rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors {isLight
                    ? 'border-zinc-300 bg-white text-zinc-700 hover:border-zinc-500'
                    : 'border-white/15 bg-black/60 text-zinc-300 hover:border-white/35'}"
                  title="Copy user ID"
                >
                  {copiedUserId ? 'Copied ✓' : `ID: ${selectedConv.user_id || selectedConv.thread_id}`}
                </button>
              </div>
              {#if selectedConv.user_email}
                <div class="mt-0.5 truncate font-mono text-[11px] opacity-55">{selectedConv.user_email}</div>
              {/if}
              <div class="mt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onclick={() => selectedConv && toggleConversationStatus(selectedConv)}
                  class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider transition-all {selectedConv.status === 'open'
                    ? 'border-[#fda4af]/40 bg-[#fda4af]/15 text-[#fda4af] hover:bg-[#fda4af]/25'
                    : 'border-emerald-400/35 bg-emerald-500/12 hover:bg-emerald-500/20 ' + (isLight ? 'text-emerald-700' : 'text-emerald-300')}"
                >
                  <span class="h-1.5 w-1.5 rounded-full {selectedConv.status === 'open' ? 'bg-[#fda4af]' : 'bg-emerald-400'}"></span>
                  {selectedConv.status === 'open' ? 'Mark Resolved' : 'Resolved ✓'}
                </button>
                <span class="font-mono text-[10px] opacity-45">{drawerMessages.length} {drawerMessages.length === 1 ? 'message' : 'messages'}</span>
              </div>
            </div>
          </div>

          <div class="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onclick={() => selectedConv && deleteConversation(selectedConv)}
              aria-label="Delete entire chat"
              title="Delete entire chat"
              class="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors {isLight
                ? 'border-zinc-300 bg-white text-zinc-600 hover:border-red-300 hover:bg-red-50 hover:text-red-600'
                : 'border-white/15 bg-white/[0.06] text-zinc-300 hover:border-rose-400/45 hover:bg-rose-500/20 hover:text-rose-200'}"
            >
              <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M3 6h18" />
                <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
              </svg>
            </button>
            <button
              type="button"
              onclick={closeConversation}
              aria-label="Close chat sheet"
              class="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors {isLight
                ? 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-900 hover:text-white'
                : 'border-white/15 bg-white/[0.06] text-zinc-200 hover:bg-white/20'}"
            >
              <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        </header>

        <!-- Drawer Chat History Thread -->
        <div
          bind:this={drawerScrollEl}
          class="docs-scroll relative z-10 flex flex-1 flex-col gap-3 overflow-y-auto px-3.5 py-3 sm:px-5 sm:py-4"
        >
          {#if drawerLoading}
            <div class="flex flex-1 items-center justify-center py-12 font-mono text-xs opacity-60">
              Loading chat history…
            </div>
          {:else}
            {#each drawerMessages as m (m.id)}
              <div class="group/msg flex flex-col {m.sender_role === 'admin' ? 'items-end' : 'items-start'}">
                <div class="mb-1 flex items-center gap-1.5 px-1 font-mono text-[10px] opacity-55">
                  <span class="font-bold uppercase tracking-wider {m.sender_role === 'admin' ? 'text-[#fda4af]' : ''}">
                    {m.sender_role === 'admin' ? 'Admin' : selectedConv.user_name}
                  </span>
                  <span>·</span>
                  <span>{fmtDate(m.created_at)}</span>
                  <button
                    type="button"
                    onclick={() => deleteSingleMessage(m)}
                    aria-label="Delete message"
                    title="Delete message"
                    class="ml-1 inline-flex h-4 w-4 cursor-pointer items-center justify-center rounded opacity-70 transition-opacity sm:opacity-0 sm:group-hover/msg:opacity-80 hover:!opacity-100 {isLight ? 'hover:text-red-600' : 'hover:text-rose-300'}"
                  >
                    <svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M3 6h18" />
                      <path d="M8 6V4h8v2" />
                      <path d="M19 6l-1 14H6L5 6" />
                    </svg>
                  </button>
                </div>
                <div
                  class="max-w-[90%] rounded-2xl border px-3.5 py-2.5 text-sm leading-relaxed sm:max-w-[84%] {m.sender_role === 'admin'
                    ? isLight
                      ? 'rounded-tr-sm border-zinc-900 bg-zinc-900 text-white'
                      : 'rounded-tr-sm border-[#fda4af]/35 bg-gradient-to-br from-[#2a121a] via-[#1c0c12] to-[#12080c] text-zinc-100'
                    : isLight
                      ? 'rounded-tl-sm border-zinc-300 bg-white text-zinc-900'
                      : 'rounded-tl-sm border-white/15 bg-white/[0.06] text-zinc-100'}"
                >
                  {#if m.image_url}
                    <button
                      type="button"
                      onclick={() => (lightboxUrl = m.image_url || '')}
                      class="block cursor-zoom-in overflow-hidden rounded-xl border border-white/15 transition-opacity hover:opacity-90 {m.message ? 'mb-2' : ''}"
                    >
                      <img src={m.image_url} alt="Chat attachment" class="max-h-60 w-auto max-w-full rounded-xl object-cover" />
                    </button>
                  {/if}
                  {#if m.message}
                    <p class="whitespace-pre-wrap break-words">{m.message}</p>
                  {/if}
                </div>
              </div>
            {:else}
              <div class="flex flex-1 items-center justify-center py-12 text-center text-sm opacity-55">
                No messages in this conversation yet.
              </div>
            {/each}
          {/if}
        </div>

        <!-- Drawer Footer Composer (Text + Images ONLY) -->
        <footer class="relative z-10 border-t px-3 py-3 sm:px-4 sm:py-3.5 {isLight ? 'border-zinc-300/80 bg-white/85' : 'border-white/10 bg-black/55'}">
          {#if replyImageError}
            <div class="mb-2.5 flex items-center justify-between gap-2 rounded-xl border border-rose-500/40 bg-rose-500/12 px-3 py-2 text-xs text-rose-300">
              <span>{replyImageError}</span>
              <button
                type="button"
                onclick={() => (replyImageError = '')}
                class="cursor-pointer font-mono text-[10px] font-bold uppercase opacity-75 hover:opacity-100"
              >
                ✕
              </button>
            </div>
          {/if}

          {#if replyImagePreview}
            <div class="mb-2.5 flex items-center gap-3 rounded-xl border p-2 {isLight ? 'border-zinc-300 bg-zinc-50' : 'border-white/12 bg-white/[0.04]'}">
              <img src={replyImagePreview} alt="Reply preview" class="h-12 w-12 shrink-0 rounded-lg border border-white/15 object-cover" />
              <div class="min-w-0 flex-1">
                <div class="truncate text-xs font-medium">{replyImageFile?.name || 'Image selected'}</div>
                <div class="font-mono text-[10px] opacity-55">{replyImageFile ? formatFileSize(replyImageFile.size) : ''} · Ready to send</div>
              </div>
              <button
                type="button"
                onclick={clearReplyImageOnly}
                aria-label="Remove image"
                class="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border text-xs transition-colors {isLight ? 'border-zinc-300 text-zinc-700 hover:bg-red-50 hover:text-red-700' : 'border-white/15 text-zinc-300 hover:bg-rose-500/20 hover:text-rose-200'}"
              >
                ✕
              </button>
            </div>
          {/if}

          <form
            onsubmit={(e) => {
              e.preventDefault()
              void sendAdminReply()
            }}
          >
            <input
              bind:this={drawerFileInputEl}
              type="file"
              accept={CHAT_IMAGE_ACCEPT}
              onchange={pickReplyImage}
              class="hidden"
            />
            <div class="flex items-end gap-1.5 rounded-2xl border px-2 py-1.5 transition-all {isLight
              ? 'border-zinc-300 bg-white focus-within:border-zinc-900'
              : 'border-white/15 bg-black/70 focus-within:border-white/35'}">
              <button
                type="button"
                onclick={() => drawerFileInputEl?.click()}
                disabled={sendingReply}
                aria-label="Attach image only"
                title="Attach image only (PNG, JPG, WebP, GIF)"
                class="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl transition-colors disabled:opacity-45 {isLight
                  ? 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
                  : 'text-zinc-300 hover:bg-white/10 hover:text-white'}"
              >
                <svg class="h-4.5 w-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <rect x="3" y="3" width="18" height="18" rx="3" />
                  <circle cx="8.5" cy="8.5" r="1.5" />
                  <path d="m21 15-5-5L5 21" />
                </svg>
              </button>

              <textarea
                rows="1"
                bind:value={replyText}
                onkeydown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    void sendAdminReply()
                  }
                }}
                placeholder="Write a reply to {selectedConv.user_name}..."
                class="min-h-[38px] max-h-[120px] min-w-0 flex-1 resize-none bg-transparent px-1.5 py-2 text-sm leading-snug outline-none {isLight ? 'text-zinc-900 placeholder:text-zinc-400' : 'text-white placeholder:text-zinc-500'}"
              ></textarea>

              <button
                type="submit"
                disabled={sendingReply || (!replyText.trim() && !replyImageFile)}
                aria-label="Send reply"
                class="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl transition-transform active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 {isLight
                  ? 'bg-zinc-900 text-white hover:bg-black'
                  : 'bg-white text-black hover:bg-zinc-200'}"
              >
                <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="m22 2-7 20-4-9-9-4 20-7z" />
                </svg>
              </button>
            </div>
            <div class="mt-1.5 px-1 font-mono text-[10px] opacity-45">
              Images only (PNG, JPG, WebP, GIF · max 5 MB) · Enter to send
            </div>
          </form>
        </footer>
      </aside>
    </div>
  {/if}

  {#if lightboxUrl}
    <div class="fixed inset-0 z-[120] flex items-center justify-center bg-black/85 p-4 backdrop-blur-md sm:p-6" role="dialog" aria-modal="true" aria-label="Image preview">
      <button
        type="button"
        onclick={() => (lightboxUrl = '')}
        aria-label="Close image preview"
        class="fixed top-3 right-3 flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-white/25 bg-black/70 text-lg text-white transition-colors hover:bg-white/20 sm:top-5 sm:right-5"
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

  .ad-line-glow {
    filter: drop-shadow(0 0 6px rgba(250, 250, 250, 0.28));
  }

  .ad-drawer-in {
    animation: ad-drawer-slide 0.22s cubic-bezier(0.22, 1, 0.36, 1);
  }

  @keyframes ad-drawer-slide {
    from {
      transform: translateX(36px);
      opacity: 0;
    }
    to {
      transform: translateX(0);
      opacity: 1;
    }
  }
</style>
