<script lang="ts">
  import { onDestroy, onMount } from 'svelte'
  import {
    apiFetch,
    fmtDate,
    fmtNumber,
    type ApiKeyItem,
    type PlanItem,
    type UserProfile,
  } from '../../lib/api'
  import Logo from '../../components/Logo.svelte'
  import Toast from '../../components/Toast.svelte'
  import EarnPanel from '../../components/user/EarnPanel.svelte'

  let {
    user,
    theme = 'dark',
    initialTab = 'analytics',
    onUserUpdate,
    onLogout,
    onBackHome,
    onOpenContact,
    onOpenDocs,
  }: {
    user: UserProfile
    theme: 'dark' | 'light'
    initialTab?: 'analytics' | 'profile' | 'keys' | 'plans' | 'earn' | 'docs'
    onUserUpdate: (u: UserProfile) => void
    onLogout: () => void
    onBackHome: () => void
    onOpenContact: () => void
    onOpenDocs?: (engine?: 'tts' | 'stt') => void
  } = $props()

  type Tab = 'analytics' | 'profile' | 'keys' | 'plans' | 'earn' | 'docs'
  let activeTab = $state<Tab>('analytics')
  $effect(() => {
    if (initialTab) activeTab = initialTab
  })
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
  let confirmPassword = $state('')
  let showPassword = $state(false)
  let savingProfile = $state(false)

  // Keys state (Unified single key for TTS + STT + Clone + Stream)
  let keys = $state<ApiKeyItem[]>([])
  let keyName = $state('')
  let keyExpiry = $state('')
  let keySearch = $state('')
  let secretSheetOpen = $state(false)
  let secretSheetKey = $state<ApiKeyItem | null>(null)
  let newlyCreatedKey = $state('')
  let copiedSecret = $state(false)
  let copiedPrefixId = $state('')

  function splitKeyPrefix(prefix: string): { head: string; tail: string } {
    if (prefix.includes('...')) {
      const [head, tail] = prefix.split('...')
      return { head: head || prefix, tail: tail || '' }
    }
    if (prefix.length > 12) {
      return { head: prefix.slice(0, 10), tail: prefix.slice(-4) }
    }
    return { head: prefix, tail: '' }
  }

  function copyKeyPrefix(k: ApiKeyItem) {
    copyText(k.key_prefix)
    copiedPrefixId = k.id
    setTimeout(() => {
      if (copiedPrefixId === k.id) copiedPrefixId = ''
    }, 1500)
  }

  let togglingKeyId = $state('')

  // Custom Expiry Date Picker state
  let datePickerOpen = $state(false)
  const _now = new Date()
  let calYear = $state(_now.getFullYear())
  let calMonth = $state(_now.getMonth())
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
  const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']

  function toYmd(y: number, m: number, d: number): string {
    return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  }

  const todayYmd = $derived(toYmd(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()))

  const calDays = $derived.by(() => {
    const firstDay = new Date(calYear, calMonth, 1).getDay()
    const totalDays = new Date(calYear, calMonth + 1, 0).getDate()
    const cells: Array<{ day: number | null; ymd: string; isPast: boolean }> = []
    for (let i = 0; i < firstDay; i++) cells.push({ day: null, ymd: '', isPast: false })
    for (let d = 1; d <= totalDays; d++) {
      const ymd = toYmd(calYear, calMonth, d)
      cells.push({ day: d, ymd, isPast: ymd < todayYmd })
    }
    return cells
  })

  function shiftMonth(delta: number) {
    let m = calMonth + delta
    let y = calYear
    if (m < 0) { m = 11; y -= 1 }
    if (m > 11) { m = 0; y += 1 }
    calMonth = m
    calYear = y
  }

  function pickPresetDays(days: number | null) {
    if (days === null) {
      keyExpiry = ''
      datePickerOpen = false
      return
    }
    const d = new Date()
    d.setDate(d.getDate() + days)
    calYear = d.getFullYear()
    calMonth = d.getMonth()
    keyExpiry = toYmd(d.getFullYear(), d.getMonth(), d.getDate())
    datePickerOpen = false
  }

  function formatExpiryDisplay(ymd: string): string {
    if (!ymd) return 'Never expires'
    const [y, m, d] = ymd.split('-').map(Number)
    if (!y || !m || !d) return ymd
    return `${MONTHS[m - 1].slice(0, 3)} ${d}, ${y}`
  }

  async function toggleKeyStatus(k: ApiKeyItem) {
    if (isKeyExpired(k) || togglingKeyId === k.id) return
    const nextStatus = k.status === 'inactive' ? 'active' : 'inactive'
    togglingKeyId = k.id
    error = ''
    try {
      const res = await apiFetch<{ ok: boolean; key: ApiKeyItem }>(`/api/user/keys/${k.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      })
      keys = keys.map((item) => (item.id === k.id ? res.key : item))
      summary = {
        ...summary,
        active_keys: keys.filter((item) => item.status === 'active' && !isKeyExpired(item)).length,
      }
      showNotice(`API key "${k.name}" is now ${nextStatus === 'active' ? 'Active' : 'Inactive'}.`)
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to update API key status.'
    } finally {
      togglingKeyId = ''
    }
  }

  const filteredKeys = $derived.by(() => {
    const q = keySearch.trim().toLowerCase()
    if (!q) return keys
    return keys.filter(
      (k) => k.name.toLowerCase().includes(q) || k.key_prefix.toLowerCase().includes(q)
    )
  })

  function isKeyExpired(k: ApiKeyItem): boolean {
    if (!k.expires_at) return false
    return new Date(k.expires_at).getTime() < Date.now()
  }

  // Plans state
  let plans = $state<PlanItem[]>([])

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
      const savedEnd = Number(localStorage.getItem('cheap_voices_offer_end') || '0')
      const end = savedEnd > Date.now() ? savedEnd : Date.now() + OFFER_DURATION_MS
      localStorage.setItem('cheap_voices_offer_end', String(end))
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
      code: `curl -X POST https://api.cheapvoices.com/v1/audio/speech \\
  -H "Authorization: Bearer YOUR_TTS_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"cheap-voices-v1","voice":"en-us-f","input":"Hello from Cheap Voices!"}' \\
  --output output.wav`,
    },
    stt: {
      title: 'Speech-to-Text (STT)',
      method: 'POST',
      path: '/v1/audio/transcriptions',
      desc: 'Transcribe audio files (MP3, WAV, M4A, WebM) into accurate text with timestamps.',
      code: `curl -X POST https://api.cheapvoices.com/v1/audio/transcriptions \\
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
      code: `curl -N -X POST https://api.cheapvoices.com/v1/audio/stream \\
  -H "Authorization: Bearer YOUR_TTS_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"cheap-voices-v1","voice":"ur-pk-m","input":"Live stream test."}'`,
    },
    clone: {
      title: 'Voice Cloning',
      method: 'POST',
      path: '/v1/voices/clone',
      desc: 'Create a reusable voice profile from a clean 5-10 second audio sample.',
      code: `curl -X POST https://api.cheapvoices.com/v1/voices/clone \\
  -H "Authorization: Bearer YOUR_TTS_API_KEY" \\
  -F "name=My Studio Voice" \\
  -F "language=en" \\
  -F "sample=@reference.wav"`,
    },
  }

  const maxDaily = $derived(Math.max(100, ...daily.map((d) => d.chars)))
  const quotaPct = $derived(Math.min(100, Math.round((summary.chars_used / Math.max(1, summary.chars_limit)) * 100)))

  // ── Flagship Mascot-Dark Chart State & Derived Geometry ──────────
  let hoveredChartIdx = $state<number | null>(null)

  function shortDayLabel(iso: string): string {
    try {
      const d = new Date(`${iso}T00:00:00Z`)
      return d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })
    } catch {
      return iso.slice(5)
    }
  }

  const dailySeries = $derived(
    daily.map((d) => ({ date: d.date, label: shortDayLabel(d.date), value: Number(d.chars || 0) })),
  )
  const chartTotalVal = $derived(dailySeries.reduce((sum, p) => sum + p.value, 0))
  const chartPeakVal = $derived(Math.max(0, ...dailySeries.map((p) => p.value)))
  const chartAvgVal = $derived(Math.round(chartTotalVal / Math.max(1, dailySeries.length)))
  const chartScaleMax = $derived(Math.max(1, chartPeakVal))

  const chartGeometry = $derived.by(() => {
    const w = 640
    const h = 210
    const padL = 48
    const padR = 18
    const padT = 18
    const padB = 34
    const plotW = w - padL - padR
    const plotH = h - padT - padB
    const n = Math.max(1, dailySeries.length)
    const step = n > 1 ? plotW / (n - 1) : 0
    const barW = Math.min(28, plotW / (n * 1.9))

    const pts = dailySeries.map((d, i) => {
      const x = padL + (n > 1 ? i * step : plotW / 2)
      const ratio = chartPeakVal > 0 ? d.value / chartScaleMax : 0
      const y = padT + plotH - ratio * plotH
      const barH = Math.max(d.value > 0 ? 4 : 0, ratio * plotH)
      return { ...d, x, y, barH, barX: x - barW / 2, barW }
    })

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
      label: chartPeakVal > 0 ? fmtNumber(Math.round(chartScaleMax * t)) : t === 0 ? '0' : '',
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

  const userEngineBreakdown = $derived.by(() => {
    const items = [
      { key: 'tts', label: 'Text-to-Speech', color: isLight ? '#18181b' : '#fafafa', trackCls: isLight ? 'bg-zinc-900' : 'bg-[#fafafa]' },
      { key: 'stt', label: 'Speech-to-Text', color: isLight ? '#be123c' : '#fda4af', trackCls: isLight ? 'bg-rose-700' : 'bg-[#fda4af]' },
      { key: 'stream', label: 'Live Stream', color: isLight ? '#71717a' : '#a1a1aa', trackCls: isLight ? 'bg-zinc-500' : 'bg-zinc-400' },
      { key: 'clone', label: 'Voice Clone', color: '#e11d48', trackCls: 'bg-rose-600' },
    ]
    const total = items.reduce((s, it) => s + Number(breakdown[it.key] || 0), 0)
    const r = 52
    const circ = 2 * Math.PI * r
    let offset = 0
    const segments = items.map((it) => {
      const requests = Number(breakdown[it.key] || 0)
      const pct = total > 0 ? Math.round((requests / total) * 100) : 0
      const dash = total > 0 ? (requests / total) * circ : 0
      const seg = { ...it, requests, pct, dash, dashOffset: -offset }
      offset += dash
      return seg
    })
    return { total, circ, r, segments }
  })

  const isLight = $derived(theme === 'light')
  const cardCls = $derived(
    isLight
      ? 'border-zinc-300/80 bg-gradient-to-br from-[#f8f8fa] via-[#efefef] to-[#e7e7ec] text-zinc-900 shadow-sm'
      : 'border-white/12 bg-gradient-to-br from-[#202024] via-[#111113] to-[#070708] text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.09)]',
  )
  const sidebarCls = $derived(
    isLight
      ? 'border-rose-300/60 bg-gradient-to-br from-[#fcf4f7] via-[#f5e9ee] to-[#efe1e7] text-zinc-900'
      : 'border-rose-400/20 bg-gradient-to-br from-[#1d090f] via-[#0d0508] to-[#070305] text-rose-50',
  )

  function showNotice(msg: string) {
    notice = msg
    error = ''
  }

  async function loadAll() {
    loading = true
    error = ''
    try {
      const [an, ks, pl] = await Promise.all([
        apiFetch('/api/user/analytics'),
        apiFetch<{ keys: ApiKeyItem[] }>('/api/user/keys'),
        apiFetch<{ plans: PlanItem[] }>('/api/plans'),
      ])
      summary = an.summary
      breakdown = an.breakdown
      daily = an.daily
      keys = ks.keys
      plans = pl.plans
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to load dashboard data.'
    } finally {
      loading = false
    }
  }

  async function saveProfile(e: Event) {
    e.preventDefault()
    error = ''
    if (newPassword) {
      if (newPassword.length < 6) {
        error = 'Password must be at least 6 characters.'
        return
      }
      if (newPassword !== confirmPassword) {
        error = 'Passwords do not match.'
        return
      }
    }
    savingProfile = true
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/user/profile', {
        method: 'PUT',
        body: JSON.stringify({ name: profileName, new_password: newPassword || undefined }),
      })
      onUserUpdate(res.user)
      newPassword = ''
      confirmPassword = ''
      showNotice('Profile updated successfully.')
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to update profile.'
    } finally {
      savingProfile = false
    }
  }

  async function createKey(e: Event) {
    e.preventDefault()
    if (!keyName.trim()) return
    error = ''
    try {
      const res = await apiFetch<{ key: ApiKeyItem }>('/api/user/keys', {
        method: 'POST',
        body: JSON.stringify({
          name: keyName.trim(),
          scope: 'all',
          expires_at: keyExpiry || '',
        }),
      })
      newlyCreatedKey = res.key.raw_key || ''
      secretSheetKey = res.key
      copiedSecret = false
      secretSheetOpen = true
      keys = [res.key, ...keys]
      keyName = ''
      keyExpiry = ''
      summary = { ...summary, active_keys: summary.active_keys + 1 }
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

  // Promo Coupon State
  interface AppliedCoupon {
    code: string
    discount_percent: number
    description: string
  }
  let couponInput = $state('')
  let appliedCoupon = $state<AppliedCoupon | null>(null)
  let couponBusy = $state(false)
  let couponErr = $state('')
  let couponMsg = $state('')

  async function applyCoupon(preset?: string) {
    const code = (preset ?? couponInput).trim().toUpperCase()
    if (!code) {
      couponErr = 'Please enter a coupon code.'
      couponMsg = ''
      return
    }
    couponInput = code
    couponBusy = true
    couponErr = ''
    couponMsg = ''
    try {
      const res = await apiFetch<{ ok: boolean; coupon: AppliedCoupon }>('/api/coupons/validate', {
        method: 'POST',
        body: JSON.stringify({ code }),
      })
      appliedCoupon = res.coupon
      couponMsg = `${res.coupon.code} applied — ${res.coupon.discount_percent}% off!`
      showNotice(`Coupon ${res.coupon.code} applied (${res.coupon.discount_percent}% off)!`)
    } catch (err) {
      appliedCoupon = null
      const msg = err instanceof Error ? err.message : 'Invalid coupon code.'
      couponErr = msg
      error = msg
    } finally {
      couponBusy = false
    }
  }

  function removeCoupon() {
    appliedCoupon = null
    couponInput = ''
    couponErr = ''
    couponMsg = ''
  }

  function discountedPrice(price: number): string {
    if (!appliedCoupon || price <= 0) return String(price)
    const val = Math.max(0, price - (price * appliedCoupon.discount_percent) / 100)
    return Number.isInteger(val) ? String(val) : val.toFixed(2)
  }

  async function subscribePlan(planId: string) {
    error = ''
    try {
      const res = await apiFetch<{
        user: UserProfile
        coupon_code?: string | null
        discount_percent?: number
        final_amount?: number
      }>('/api/user/plan/subscribe', {
        method: 'POST',
        body: JSON.stringify({
          plan_id: planId,
          coupon_code: appliedCoupon?.code || '',
        }),
      })
      onUserUpdate(res.user)
      summary = {
        ...summary,
        chars_limit: res.user.chars_limit,
        clones_limit: res.user.clones_limit,
      }
      if (res.coupon_code && res.discount_percent) {
        showNotice(`Plan updated to ${res.user.plan_name} with ${res.coupon_code} (${res.discount_percent}% off — $${res.final_amount}/mo)!`)
        removeCoupon()
      } else {
        showNotice(`Plan updated to ${res.user.plan_name}!`)
      }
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

  function handleWindowKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      if (secretSheetOpen) {
        secretSheetOpen = false
      } else if (datePickerOpen) {
        datePickerOpen = false
      } else if (mobileMenuOpen) {
        mobileMenuOpen = false
      }
    }
  }

  onMount(loadAll)

  const NAV: Array<{ id: Tab; label: string; icon: string }> = [
    { id: 'analytics', label: 'Analytics', icon: 'M3 3v18h18M7 16v-5M12 16V8M17 16v-3' },
    { id: 'keys', label: 'API Keys', icon: 'M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4' },
    { id: 'plans', label: 'Plans & Billing', icon: 'M2 7h20v12H2zM2 11h20M6 15h4' },
    { id: 'earn', label: 'Invite & Earn', icon: 'M20 12v10H4V12M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z' },
    { id: 'docs', label: 'API Docs (TTS/STT)', icon: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 4.5A2.5 2.5 0 0 1 6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15z' },
    { id: 'profile', label: 'Profile & Status', icon: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z' },
  ]
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<div class="min-h-screen flex flex-col lg:flex-row {isLight ? 'bg-[#f4f4f6] text-zinc-900' : 'bg-[#070708] text-zinc-100'}">
  <!-- Mobile & Tablet Sticky Top Header -->
  <header class="sticky top-0 z-30 flex items-center justify-between gap-3 overflow-hidden border-b px-4 py-3 backdrop-blur-md lg:hidden {sidebarCls}">
    <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-45" aria-hidden="true"></div>
    <div class="relative z-10 flex min-w-0 items-center gap-2.5 text-sm font-bold tracking-tight">
      <button
        type="button"
        onclick={() => (mobileMenuOpen = !mobileMenuOpen)}
        aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
        aria-expanded={mobileMenuOpen}
        aria-controls="user-dashboard-sidebar"
        class="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border transition-all {isLight
          ? 'border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-900 hover:text-white'
          : 'border-white/20 bg-white/[0.06] text-zinc-100 hover:bg-white hover:text-black'}"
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
      <span class="truncate">Cheap Voices Dashboard</span>
    </div>
    <span
      class="relative z-10 shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-[0.12em] {isLight
        ? 'border-rose-300 bg-white/80 text-rose-700'
        : 'border-rose-400/30 bg-black/50 text-rose-200'}"
    >
      {user.plan_name}
    </span>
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
    id="user-dashboard-sidebar"
    aria-label="User dashboard navigation"
    class="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] shrink-0 flex-col justify-between overflow-y-auto overflow-x-hidden border-r p-5 transition-transform duration-300 ease-out {mobileMenuOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full pointer-events-none'} lg:z-30 lg:w-64 lg:translate-x-0 lg:pointer-events-auto lg:shadow-none {sidebarCls}"
  >
    <div class="gv-card-felt pointer-events-none absolute inset-0" aria-hidden="true"></div>
    <div class="gv-card-glow pointer-events-none absolute inset-0" aria-hidden="true"></div>
    <div class="relative z-10">
      <!-- Brand + Mobile Close -->
      <div class="flex items-start justify-between gap-2">
        <button type="button" onclick={() => { mobileMenuOpen = false; onBackHome() }} class="cursor-pointer text-left">
          <Logo size="md" subtitle="User Dashboard" {theme} />
        </button>
        <button
          type="button"
          onclick={() => (mobileMenuOpen = false)}
          aria-label="Close navigation drawer"
          class="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors lg:hidden {isLight
            ? 'border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-900 hover:text-white'
            : 'border-white/20 bg-white/[0.06] text-zinc-100 hover:bg-white hover:text-black'}"
        >
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>

      <!-- User Status Card (Burgundy-Rose Felt Theme matching Sidebar) -->
      <div
        class="relative mt-5 overflow-hidden rounded-2xl border p-3.5 {isLight
          ? 'border-rose-300/70 bg-gradient-to-br from-[#fff5f7] via-[#fbeaf0] to-[#f4dde5] text-zinc-900 shadow-sm'
          : 'border-rose-400/25 bg-gradient-to-br from-[#2a0c16] via-[#15060b] to-[#0b0306] text-rose-50 shadow-[inset_0_1px_0_rgba(255,228,230,0.12),0_10px_28px_rgba(0,0,0,0.45)]'}"
      >
        <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-45" aria-hidden="true"></div>
        <div
          class="pointer-events-none absolute inset-0 {isLight
            ? 'bg-[radial-gradient(ellipse_75%_80%_at_90%_10%,rgba(255,255,255,0.6),transparent_70%)]'
            : 'bg-[radial-gradient(ellipse_80%_80%_at_85%_10%,rgba(244,63,94,0.16),transparent_70%)]'}"
          aria-hidden="true"
        ></div>
        <div class="relative z-10 flex items-center gap-3">
          <span
            class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border font-mono text-xs font-extrabold uppercase {isLight
              ? 'border-rose-300 bg-white text-rose-700 shadow-sm'
              : 'border-rose-400/30 bg-[#1a070d]/85 text-rose-100 shadow-[inset_0_1px_0_rgba(255,228,230,0.16)]'}"
          >
            {(user.name || user.email || 'U').slice(0, 1)}
          </span>
          <div class="min-w-0 flex-1">
            <div class="truncate text-xs font-bold tracking-tight">{user.name}</div>
            <div class="truncate font-mono text-[10px] {isLight ? 'text-zinc-500' : 'text-rose-200/60'}">{user.email}</div>
          </div>
        </div>
        <div class="relative z-10 mt-3 flex items-center justify-between border-t pt-2.5 {isLight ? 'border-rose-200/80' : 'border-rose-400/15'}">
          <span class="font-mono text-[9.5px] font-bold uppercase tracking-[0.14em] {isLight ? 'text-rose-700' : 'text-rose-300'}">{user.plan_name}</span>
          <span
            class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-[0.14em] {user.status === 'active'
              ? isLight
                ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                : 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300'
              : isLight
                ? 'border-red-300 bg-red-50 text-red-700'
                : 'border-red-400/35 bg-red-500/12 text-red-300'}"
          >
            <span class="h-1.5 w-1.5 rounded-full {user.status === 'active' ? 'bg-emerald-400' : 'bg-red-400'}"></span>
            {user.status}
          </span>
        </div>
      </div>

      <!-- Nav Items -->
      <nav class="mt-5 flex flex-col gap-1">
        {#each NAV as item}
          <button
            type="button"
            onclick={() => {
              mobileMenuOpen = false
              if (item.id === 'docs' && onOpenDocs) {
                onOpenDocs('tts')
                return
              }
              activeTab = item.id
            }}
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
          </button>
        {/each}
      </nav>
    </div>

    <!-- Bottom Actions -->
    <div class="relative z-10 mt-6 flex flex-col gap-2 border-t pt-4 {isLight ? 'border-zinc-300/80' : 'border-white/10'}">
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
  <main class="min-w-0 flex-1 flex flex-col overflow-x-clip lg:ml-64">
    <!-- Top Live Offer Countdown Banner (flush to top, left & right with dark grey/black mascot hair theme, no red shade) -->
    {#if showOfferBanner && offerSec > 0}
      <div
        class="relative w-full shrink-0 overflow-hidden border-b px-4 py-3 sm:px-6 {isLight
          ? 'border-zinc-300/80 bg-gradient-to-br from-[#f4f4f5] via-[#e4e4e7] to-[#d4d4d8] text-zinc-900'
          : 'border-white/12 bg-gradient-to-br from-[#232327] via-[#121214] to-[#060607] text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.09)]'}"
      >
        <div class="gv-card-felt pointer-events-none absolute inset-0" aria-hidden="true"></div>
        <div
          class="pointer-events-none absolute inset-0 {isLight
            ? 'bg-[radial-gradient(ellipse_74%_90%_at_50%_0%,rgba(255,255,255,0.45),transparent_72%)]'
            : 'bg-[radial-gradient(ellipse_74%_90%_at_50%_0%,rgba(255,255,255,0.08),transparent_72%)]'}"
          aria-hidden="true"
        ></div>
        <div class="relative z-10 flex flex-wrap items-center justify-between gap-2.5 sm:gap-4">
          <div class="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3">
            <span
              class="inline-flex shrink-0 items-center gap-2 rounded-lg border px-3 py-1 text-[10.5px] font-mono font-bold uppercase tracking-[0.14em] sm:px-4 sm:py-1.5 sm:text-xs sm:tracking-[0.16em] {isLight
                ? 'border-zinc-900 bg-zinc-950 text-white shadow-sm'
                : 'border-white/20 bg-black text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_4px_14px_rgba(0,0,0,0.55)]'}"
            >
              <span class="h-2 w-2 rounded-full bg-zinc-200 animate-pulse"></span>
              50% Off Deal
            </span>
            <span class="text-xs font-semibold sm:text-sm">
              Upgrade to <span class={isLight ? 'text-black font-bold' : 'text-white font-bold'}>Pro Plan</span> and get 50% off before the timer ends!
            </span>
          </div>

          <div class="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-start sm:gap-3">
            <div class="flex items-center gap-1 font-mono text-xs font-extrabold tracking-tight sm:gap-1.5 sm:text-base">
              <span class="min-w-[44px] rounded-lg border px-2 py-1 text-center sm:min-w-[54px] sm:px-2.5 {isLight ? 'bg-white/90 text-zinc-900 border-zinc-300 shadow-sm' : 'bg-black/60 text-white border-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'}">{offerHH}<span class="ml-0.5 text-[10px] font-semibold opacity-65 sm:text-[11px]">h</span></span>
              <span class={isLight ? 'text-zinc-500' : 'text-zinc-400'}>:</span>
              <span class="min-w-[44px] rounded-lg border px-2 py-1 text-center sm:min-w-[54px] sm:px-2.5 {isLight ? 'bg-white/90 text-zinc-900 border-zinc-300 shadow-sm' : 'bg-black/60 text-white border-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'}">{offerMM}<span class="ml-0.5 text-[10px] font-semibold opacity-65 sm:text-[11px]">m</span></span>
              <span class={isLight ? 'text-zinc-500' : 'text-zinc-400'}>:</span>
              <span class="min-w-[44px] rounded-lg border px-2 py-1 text-center sm:min-w-[54px] sm:px-2.5 {isLight ? 'bg-white/90 text-zinc-900 border-zinc-300 shadow-sm' : 'bg-black/60 text-zinc-200 border-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'}">{offerSS}<span class="ml-0.5 text-[10px] font-semibold opacity-65 sm:text-[11px]">s</span></span>
            </div>
            <div class="flex items-center gap-2">
              <button
                type="button"
                onclick={() => (activeTab = 'plans')}
                class="api-unlock-btn cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-bold transition-all hover:-translate-y-0.5 active:scale-[0.98] sm:px-4"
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
      </div>
    {/if}

    <div class="flex-1 p-4 sm:p-6 lg:p-8">

    {#if notice}
      <Toast message={notice} kind="success" duration={3600} {theme} onClose={() => (notice = '')} />
    {:else if error}
      <Toast message={error} kind="error" duration={4500} {theme} onClose={() => (error = '')} />
    {/if}

    {#if activeTab === 'analytics'}
      <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-xl font-bold tracking-tight sm:text-2xl">Analytics Overview</h1>
          <p class="mt-0.5 text-sm opacity-65">Real-time TTS, STT, streaming &amp; voice cloning metrics.</p>
        </div>
        <button
          type="button"
          onclick={loadAll}
          class="inline-flex cursor-pointer items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold backdrop-blur-md transition-colors {isLight
            ? 'border-rose-200 bg-white/80 hover:bg-white'
            : 'border-white/15 bg-white/[0.06] hover:bg-white/[0.12]'}"
        >
          <svg class="h-3.5 w-3.5 {loading ? 'animate-spin' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M21 12a9 9 0 1 1-2.64-6.36" />
            <polyline points="21 3 21 9 15 9" />
          </svg>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      <!-- KPI Grid (Felt-texture themed cards with subtle animated background SVGs) -->
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <!-- 1. Characters Used -->
        <div
          class="relative overflow-hidden rounded-3xl border p-5 {isLight
            ? 'border-rose-300/60 bg-gradient-to-br from-[#fcf4f7] via-[#f5e9ee] to-[#efe1e7]'
            : 'border-rose-400/20 bg-gradient-to-br from-[#1d090f] via-[#0d0508] to-[#070305] shadow-[inset_0_1px_0_rgba(255,228,230,0.08)]'}"
        >
          <div class="gv-card-felt pointer-events-none absolute inset-0" aria-hidden="true"></div>
          <div class="gv-card-glow pointer-events-none absolute inset-0" aria-hidden="true"></div>
          <!-- BG Animated SVG: Typography & live character synthesis waves -->
          <svg class="ud-bg-svg pointer-events-none absolute -right-1 bottom-0 h-28 w-40 opacity-60" viewBox="0 0 144 112" fill="none" aria-hidden="true">
            <text x="14" y="80" font-family="ui-monospace, monospace" font-size="64" font-weight="800" stroke="#fda4af" stroke-opacity="0.78" stroke-width="1.3" fill="rgba(251,113,133,0.06)">Aa</text>
            <line x1="14" y1="90" x2="132" y2="90" stroke="#fafafa" stroke-opacity="0.55" stroke-width="1.2" stroke-dasharray="4 4" class="ud-dash-flow" />
            <rect x="96" y="20" width="3.5" height="24" rx="1.7" fill="#fb7185" class="ud-eq ud-eq-1" />
            <rect x="104" y="12" width="3.5" height="34" rx="1.7" fill="#fafafa" class="ud-eq ud-eq-2" />
            <rect x="112" y="18" width="3.5" height="26" rx="1.7" fill="#fda4af" class="ud-eq ud-eq-3" />
            <rect x="120" y="24" width="3.5" height="18" rx="1.7" fill="#fb7185" class="ud-eq ud-eq-4" />
          </svg>
          <div class="relative z-10">
            <div class="flex items-center justify-between">
              <span class="text-[11px] font-mono uppercase tracking-wider opacity-65">Characters Used</span>
              <span class="rounded-lg border px-2 py-0.5 font-mono text-[10px] font-bold {isLight ? 'border-rose-200 bg-white/80 text-rose-700' : 'border-white/15 bg-black/50 text-zinc-200'}">{quotaPct}%</span>
            </div>
            <div class="mt-3 font-mono text-2xl font-extrabold tracking-tight">{fmtNumber(summary.chars_used)}</div>
            <div class="mt-2.5 h-1.5 w-full overflow-hidden rounded-full {isLight ? 'bg-rose-200/60' : 'bg-white/10'}">
              <div class="h-full rounded-full bg-gradient-to-r from-rose-500 to-pink-300" style="width: {quotaPct}%"></div>
            </div>
            <div class="mt-2 text-[11px] opacity-60">of {fmtNumber(summary.chars_limit)} monthly quota</div>
          </div>
        </div>

        <!-- 2. Total Requests -->
        <div
          class="relative overflow-hidden rounded-3xl border p-5 {isLight
            ? 'border-rose-300/60 bg-gradient-to-br from-[#fcf4f7] via-[#f5e9ee] to-[#efe1e7]'
            : 'border-rose-400/20 bg-gradient-to-br from-[#1d090f] via-[#0d0508] to-[#070305] shadow-[inset_0_1px_0_rgba(255,228,230,0.08)]'}"
        >
          <div class="gv-card-felt pointer-events-none absolute inset-0" aria-hidden="true"></div>
          <div class="gv-card-glow pointer-events-none absolute inset-0" aria-hidden="true"></div>
          <!-- BG Animated SVG: Pulsing API traffic radar & signal arcs -->
          <svg class="ud-bg-svg pointer-events-none absolute -right-3 -bottom-3 h-32 w-32 opacity-65" viewBox="0 0 128 128" fill="none" aria-hidden="true">
            <circle cx="76" cy="76" r="44" stroke="#fda4af" stroke-opacity="0.55" stroke-width="1.3" stroke-dasharray="4 5" class="ud-vec-spin" />
            <circle cx="76" cy="76" r="29" stroke="#fafafa" stroke-opacity="0.62" stroke-width="1.3" stroke-dasharray="3 4" class="ud-vec-spin-rev" />
            <circle cx="76" cy="76" r="14" stroke="#fb7185" stroke-opacity="0.85" stroke-width="1.5" class="ud-vec-pulse" />
            <circle cx="76" cy="76" r="4.5" fill="#fafafa" class="ud-vec-pulse-delay" />
            <path d="M18 92 L48 76 L76 76 L112 42" stroke="#fda4af" stroke-opacity="0.82" stroke-width="1.5" stroke-dasharray="4 5" class="ud-dash-flow" />
            <circle cx="48" cy="76" r="3" fill="#fb7185" class="ud-vec-pulse" />
            <circle cx="112" cy="42" r="3" fill="#fafafa" class="ud-vec-pulse-delay" />
          </svg>
          <div class="relative z-10">
            <div class="flex items-center justify-between">
              <span class="text-[11px] font-mono uppercase tracking-wider opacity-65">Total Requests</span>
              <span class="rounded-lg border px-2 py-0.5 font-mono text-[10px] font-bold {isLight ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300'}">{summary.avg_latency_ms}ms</span>
            </div>
            <div class="mt-3 font-mono text-2xl font-extrabold tracking-tight">{fmtNumber(summary.total_requests)}</div>
            <div class="mt-2.5 text-[11px] opacity-65">Combined TTS, STT, Stream &amp; Clone calls</div>
          </div>
        </div>

        <!-- 3. Active API Keys -->
        <div
          class="relative overflow-hidden rounded-3xl border p-5 {isLight
            ? 'border-rose-300/60 bg-gradient-to-br from-[#fcf4f7] via-[#f5e9ee] to-[#efe1e7]'
            : 'border-rose-400/20 bg-gradient-to-br from-[#1d090f] via-[#0d0508] to-[#070305] shadow-[inset_0_1px_0_rgba(255,228,230,0.08)]'}"
        >
          <div class="gv-card-felt pointer-events-none absolute inset-0" aria-hidden="true"></div>
          <div class="gv-card-glow pointer-events-none absolute inset-0" aria-hidden="true"></div>
          <!-- BG Animated SVG: Wireframe API key & security orbit ring -->
          <svg class="ud-bg-svg pointer-events-none absolute -right-1 -bottom-1 h-32 w-36 opacity-65" viewBox="0 0 144 128" fill="none" aria-hidden="true">
            <circle cx="88" cy="70" r="38" stroke="#fda4af" stroke-opacity="0.5" stroke-width="1.3" stroke-dasharray="4 5" class="ud-vec-spin" />
            <g class="ud-bg-float" transform="rotate(-32 82 70)">
              <circle cx="58" cy="70" r="18" stroke="#fafafa" stroke-opacity="0.9" stroke-width="2.3" fill="rgba(255,255,255,0.04)" />
              <circle cx="58" cy="70" r="7" stroke="#fb7185" stroke-opacity="1" stroke-width="1.8" class="ud-vec-pulse" />
              <line x1="76" y1="70" x2="128" y2="70" stroke="#fafafa" stroke-opacity="0.9" stroke-width="2.3" stroke-linecap="round" />
              <line x1="108" y1="70" x2="108" y2="85" stroke="#fda4af" stroke-opacity="0.92" stroke-width="2.3" stroke-linecap="round" />
              <line x1="120" y1="70" x2="120" y2="81" stroke="#fda4af" stroke-opacity="0.92" stroke-width="2.3" stroke-linecap="round" />
            </g>
          </svg>
          <div class="relative z-10">
            <div class="flex items-center justify-between">
              <span class="text-[11px] font-mono uppercase tracking-wider opacity-65">Active API Keys</span>
              <button type="button" onclick={() => (activeTab = 'keys')} class="cursor-pointer font-mono text-[10px] font-bold text-rose-400 hover:underline">Manage →</button>
            </div>
            <div class="mt-3 font-mono text-2xl font-extrabold tracking-tight">{summary.active_keys}</div>
            <div class="mt-2.5 text-[11px] opacity-65">Ready for TTS &amp; STT endpoints</div>
          </div>
        </div>

        <!-- 4. Active Plan -->
        <div
          class="relative overflow-hidden rounded-3xl border p-5 {isLight
            ? 'border-rose-300/60 bg-gradient-to-br from-[#fcf4f7] via-[#f5e9ee] to-[#efe1e7]'
            : 'border-rose-400/20 bg-gradient-to-br from-[#1d090f] via-[#0d0508] to-[#070305] shadow-[inset_0_1px_0_rgba(255,228,230,0.08)]'}"
        >
          <div class="gv-card-felt pointer-events-none absolute inset-0" aria-hidden="true"></div>
          <div class="gv-card-glow pointer-events-none absolute inset-0" aria-hidden="true"></div>
          <!-- BG Animated SVG: Pro prism crown & shimmering halo -->
          <svg class="ud-bg-svg pointer-events-none absolute -right-1 -bottom-1 h-32 w-36 opacity-65" viewBox="0 0 144 128" fill="none" aria-hidden="true">
            <circle cx="88" cy="70" r="38" stroke="#fda4af" stroke-opacity="0.52" stroke-width="1.3" stroke-dasharray="3 5" class="ud-vec-spin-rev" />
            <g class="ud-bg-float">
              <polygon points="54,92 46,54 70,70 88,38 106,70 130,54 122,92" stroke="#fafafa" stroke-opacity="0.92" stroke-width="2" stroke-linejoin="round" fill="rgba(251,113,133,0.08)" />
              <line x1="54" y1="99" x2="122" y2="99" stroke="#fb7185" stroke-opacity="0.9" stroke-width="2" stroke-linecap="round" />
              <circle cx="88" cy="34" r="3.5" fill="#fafafa" class="ud-vec-pulse" />
              <circle cx="46" cy="49" r="2.8" fill="#fda4af" class="ud-vec-pulse-delay" />
              <circle cx="130" cy="49" r="2.8" fill="#fda4af" class="ud-vec-pulse-delay" />
            </g>
          </svg>
          <div class="relative z-10">
            <div class="flex items-center justify-between">
              <span class="text-[11px] font-mono uppercase tracking-wider opacity-65">Active Plan</span>
              <button type="button" onclick={() => (activeTab = 'plans')} class="cursor-pointer font-mono text-[10px] font-bold text-rose-400 hover:underline">Upgrade →</button>
            </div>
            <div class="mt-3 font-mono text-2xl font-extrabold uppercase tracking-tight text-rose-400">{user.plan_name}</div>
            <div class="mt-2.5 text-[11px] opacity-65">Voice clones: {summary.clones_used} / {summary.clones_limit}</div>
          </div>
        </div>
      </div>

      <!-- Dual Engine Highlight Strip: TTS + STT + Stream & Clone (Polished Mascot-Dark Cards, Zero Overlap) -->
      <div class="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <!-- 5. Text-to-Speech (TTS) -->
        <div
          class="group relative flex min-h-[132px] flex-col justify-between overflow-hidden rounded-2xl border p-5 transition-all duration-200 hover:-translate-y-0.5 {isLight
            ? 'border-zinc-300/80 bg-gradient-to-br from-[#f8f8fa] via-[#efefef] to-[#e7e7ec] text-zinc-900 hover:border-zinc-400'
            : 'border-white/12 bg-gradient-to-br from-[#202024] via-[#111113] to-[#070708] text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.09)] hover:border-white/25'}"
        >
          <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-45" aria-hidden="true"></div>
          <div
            class="pointer-events-none absolute inset-0 {isLight
              ? 'bg-[radial-gradient(ellipse_75%_80%_at_90%_10%,rgba(255,255,255,0.55),transparent_70%)]'
              : 'bg-[radial-gradient(ellipse_75%_80%_at_90%_10%,rgba(255,255,255,0.07),transparent_70%)]'}"
            aria-hidden="true"
          ></div>

          <!-- Top Row: Icon + Title + Docs Button (never collides with SVG) -->
          <div class="relative z-10 flex items-start justify-between gap-3">
            <div class="flex items-center gap-3">
              <span
                class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {isLight
                  ? 'border-zinc-300 bg-white shadow-sm'
                  : 'border-white/15 bg-black/65 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'}"
              >
                <svg class="h-5 w-5" viewBox="0 0 28 28" fill="none" aria-hidden="true">
                  <rect x="5" y="11" width="2.4" height="6" rx="1.2" fill={isLight ? '#18181b' : '#fafafa'} class="ud-eq ud-eq-1" />
                  <rect x="9.6" y="6.5" width="2.4" height="15" rx="1.2" fill={isLight ? '#52525b' : '#d4d4d8'} class="ud-eq ud-eq-2" />
                  <rect x="14.2" y="9" width="2.4" height="10" rx="1.2" fill={isLight ? '#18181b' : '#fafafa'} class="ud-eq ud-eq-3" />
                  <rect x="18.8" y="11.5" width="2.4" height="5" rx="1.2" fill={isLight ? '#52525b' : '#fda4af'} class="ud-eq ud-eq-4" />
                </svg>
              </span>
              <div>
                <div class="text-sm font-bold tracking-tight leading-tight">Text-to-Speech</div>
                <span class="mt-0.5 inline-block font-mono text-[9.5px] font-bold uppercase tracking-[0.16em] opacity-55">TTS Engine</span>
              </div>
            </div>
            <button
              type="button"
              onclick={() => {
                if (onOpenDocs) {
                  onOpenDocs('tts')
                  return
                }
                docTab = 'tts'; activeTab = 'docs'
              }}
              class="shrink-0 cursor-pointer rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-all {isLight
                ? 'border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-900 hover:text-white'
                : 'border-white/20 bg-white/[0.06] text-zinc-100 hover:bg-white hover:text-black'}"
            >
              Docs →
            </button>
          </div>

          <!-- Bottom Row: Metric + Dedicated Right Animated Vector Zone -->
          <div class="relative z-10 mt-4 flex items-end justify-between gap-2">
            <div>
              <div class="font-mono text-2xl font-extrabold leading-none tracking-tight">{breakdown.tts || 0}</div>
              <div class="mt-1 text-[11px] font-medium opacity-60">requests</div>
            </div>
            <svg class="h-12 w-32 shrink-0 opacity-85" viewBox="0 0 132 48" fill="none" aria-hidden="true">
              <path d="M2 24 C22 6, 42 42, 62 24 C82 6, 102 42, 130 24" stroke={isLight ? '#3f3f46' : '#fafafa'} stroke-opacity="0.7" stroke-width="1.4" stroke-dasharray="5 4" class="ud-dash-flow" />
              <path d="M2 28 C26 42, 46 10, 68 26 C90 42, 110 10, 130 24" stroke={isLight ? '#71717a' : '#fda4af'} stroke-opacity="0.65" stroke-width="1.2" stroke-dasharray="3 5" class="ud-dash-flow-rev" />
              <g transform="translate(82, 8)">
                <rect x="0" y="12" width="3" height="10" rx="1.5" fill={isLight ? '#27272a' : '#d4d4d8'} class="ud-eq ud-eq-1" />
                <rect x="7" y="4" width="3" height="24" rx="1.5" fill={isLight ? '#18181b' : '#fafafa'} class="ud-eq ud-eq-2" />
                <rect x="14" y="8" width="3" height="16" rx="1.5" fill={isLight ? '#52525b' : '#fda4af'} class="ud-eq ud-eq-3" />
                <rect x="21" y="2" width="3" height="28" rx="1.5" fill={isLight ? '#18181b' : '#fafafa'} class="ud-eq ud-eq-4" />
                <rect x="28" y="10" width="3" height="14" rx="1.5" fill={isLight ? '#52525b' : '#a1a1aa'} class="ud-eq ud-eq-2" />
              </g>
            </svg>
          </div>
        </div>

        <!-- 6. Speech-to-Text (STT) -->
        <div
          class="group relative flex min-h-[132px] flex-col justify-between overflow-hidden rounded-2xl border p-5 transition-all duration-200 hover:-translate-y-0.5 {isLight
            ? 'border-zinc-300/80 bg-gradient-to-br from-[#f8f8fa] via-[#efefef] to-[#e7e7ec] text-zinc-900 hover:border-zinc-400'
            : 'border-white/12 bg-gradient-to-br from-[#202024] via-[#111113] to-[#070708] text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.09)] hover:border-white/25'}"
        >
          <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-45" aria-hidden="true"></div>
          <div
            class="pointer-events-none absolute inset-0 {isLight
              ? 'bg-[radial-gradient(ellipse_75%_80%_at_90%_10%,rgba(255,255,255,0.55),transparent_70%)]'
              : 'bg-[radial-gradient(ellipse_75%_80%_at_90%_10%,rgba(255,255,255,0.07),transparent_70%)]'}"
            aria-hidden="true"
          ></div>

          <!-- Top Row: Icon + Title + Docs Button -->
          <div class="relative z-10 flex items-start justify-between gap-3">
            <div class="flex items-center gap-3">
              <span
                class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {isLight
                  ? 'border-zinc-300 bg-white shadow-sm'
                  : 'border-white/15 bg-black/65 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'}"
              >
                <svg class="h-5 w-5" viewBox="0 0 28 28" fill="none" aria-hidden="true">
                  <path d="M5 14 C7.5 7, 10 21, 13 14 C16 7, 18.5 21, 23 14" stroke={isLight ? '#18181b' : '#fafafa'} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
                  <circle cx="14" cy="14" r="2.2" fill={isLight ? '#52525b' : '#fda4af'} class="ud-vec-pulse" />
                  <circle cx="14" cy="14" r="10.5" stroke={isLight ? '#71717a' : '#ffffff'} stroke-opacity="0.22" stroke-width="1" stroke-dasharray="3 4" class="ud-vec-spin-rev" />
                </svg>
              </span>
              <div>
                <div class="text-sm font-bold tracking-tight leading-tight">Speech-to-Text</div>
                <span class="mt-0.5 inline-block font-mono text-[9.5px] font-bold uppercase tracking-[0.16em] opacity-55">STT Engine</span>
              </div>
            </div>
            <button
              type="button"
              onclick={() => {
                if (onOpenDocs) {
                  onOpenDocs('stt')
                  return
                }
                docTab = 'stt'; activeTab = 'docs'
              }}
              class="shrink-0 cursor-pointer rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-all {isLight
                ? 'border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-900 hover:text-white'
                : 'border-white/20 bg-white/[0.06] text-zinc-100 hover:bg-white hover:text-black'}"
            >
              Docs →
            </button>
          </div>

          <!-- Bottom Row: Metric + Wave-to-Transcript Vector -->
          <div class="relative z-10 mt-4 flex items-end justify-between gap-2">
            <div>
              <div class="font-mono text-2xl font-extrabold leading-none tracking-tight">{breakdown.stt || 0}</div>
              <div class="mt-1 text-[11px] font-medium opacity-60">transcriptions</div>
            </div>
            <svg class="h-12 w-32 shrink-0 opacity-85" viewBox="0 0 132 48" fill="none" aria-hidden="true">
              <path d="M4 24 C14 8, 22 40, 32 24 C42 8, 50 40, 60 24" stroke={isLight ? '#3f3f46' : '#fda4af'} stroke-width="1.6" stroke-dasharray="4 3" class="ud-dash-flow" />
              <line x1="60" y1="24" x2="74" y2="24" stroke={isLight ? '#71717a' : '#fafafa'} stroke-opacity="0.5" stroke-width="1.2" stroke-dasharray="2 3" />
              <rect x="78" y="10" width="44" height="3.2" rx="1.6" fill={isLight ? '#18181b' : '#fafafa'} opacity="0.85" class="ud-vec-pulse" />
              <rect x="78" y="19" width="52" height="3.2" rx="1.6" fill={isLight ? '#52525b' : '#d4d4d8'} opacity="0.78" class="ud-vec-pulse-delay" />
              <rect x="78" y="28" width="36" height="3.2" rx="1.6" fill={isLight ? '#3f3f46' : '#fda4af'} opacity="0.78" class="ud-vec-pulse" />
              <rect x="78" y="37" width="46" height="2.8" rx="1.4" fill={isLight ? '#71717a' : '#a1a1aa'} opacity="0.65" class="ud-vec-pulse-delay" />
            </svg>
          </div>
        </div>

        <!-- 7. Stream & Voice Clone -->
        <div
          class="group relative flex min-h-[132px] flex-col justify-between overflow-hidden rounded-2xl border p-5 transition-all duration-200 hover:-translate-y-0.5 {isLight
            ? 'border-zinc-300/80 bg-gradient-to-br from-[#f8f8fa] via-[#efefef] to-[#e7e7ec] text-zinc-900 hover:border-zinc-400'
            : 'border-white/12 bg-gradient-to-br from-[#202024] via-[#111113] to-[#070708] text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.09)] hover:border-white/25'}"
        >
          <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-45" aria-hidden="true"></div>
          <div
            class="pointer-events-none absolute inset-0 {isLight
              ? 'bg-[radial-gradient(ellipse_75%_80%_at_90%_10%,rgba(255,255,255,0.55),transparent_70%)]'
              : 'bg-[radial-gradient(ellipse_75%_80%_at_90%_10%,rgba(255,255,255,0.07),transparent_70%)]'}"
            aria-hidden="true"
          ></div>

          <!-- Top Row: Icon + Title + Docs Button -->
          <div class="relative z-10 flex items-start justify-between gap-3">
            <div class="flex items-center gap-3">
              <span
                class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {isLight
                  ? 'border-zinc-300 bg-white shadow-sm'
                  : 'border-white/15 bg-black/65 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'}"
              >
                <svg class="h-5 w-5" viewBox="0 0 28 28" fill="none" aria-hidden="true">
                  <circle cx="10.2" cy="14" r="5" stroke={isLight ? '#18181b' : '#fafafa'} stroke-width="1.4" />
                  <circle cx="17.8" cy="14" r="5" stroke={isLight ? '#52525b' : '#fda4af'} stroke-width="1.4" stroke-dasharray="3 2.5" class="ud-vec-spin" />
                  <circle cx="10.2" cy="14" r="1.6" fill={isLight ? '#18181b' : '#fafafa'} class="ud-vec-pulse" />
                  <circle cx="17.8" cy="14" r="1.6" fill={isLight ? '#52525b' : '#fda4af'} class="ud-vec-pulse-delay" />
                </svg>
              </span>
              <div>
                <div class="text-sm font-bold tracking-tight leading-tight">Stream &amp; Clone</div>
                <span class="mt-0.5 inline-block font-mono text-[9.5px] font-bold uppercase tracking-[0.16em] opacity-55">Live &amp; Voices</span>
              </div>
            </div>
            <button
              type="button"
              onclick={() => {
                if (onOpenDocs) {
                  onOpenDocs('tts')
                  return
                }
                docTab = 'clone'; activeTab = 'docs'
              }}
              class="shrink-0 cursor-pointer rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-all {isLight
                ? 'border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-900 hover:text-white'
                : 'border-white/20 bg-white/[0.06] text-zinc-100 hover:bg-white hover:text-black'}"
            >
              Docs →
            </button>
          </div>

          <!-- Bottom Row: Metric + Interlocking Rings Vector -->
          <div class="relative z-10 mt-4 flex items-end justify-between gap-2">
            <div>
              <div class="font-mono text-2xl font-extrabold leading-none tracking-tight">{(breakdown.stream || 0) + (breakdown.clone || 0)}</div>
              <div class="mt-1 text-[11px] font-medium opacity-60">combined calls</div>
            </div>
            <svg class="h-12 w-32 shrink-0 opacity-85" viewBox="0 0 132 48" fill="none" aria-hidden="true">
              <path d="M4 24 C24 8, 42 40, 62 24" stroke={isLight ? '#52525b' : '#fda4af'} stroke-opacity="0.72" stroke-width="1.4" stroke-dasharray="4 4" class="ud-dash-flow" />
              <circle cx="80" cy="24" r="16" stroke={isLight ? '#18181b' : '#fafafa'} stroke-opacity="0.7" stroke-width="1.4" stroke-dasharray="4 4" class="ud-vec-spin" />
              <circle cx="102" cy="24" r="16" stroke={isLight ? '#52525b' : '#fda4af'} stroke-opacity="0.78" stroke-width="1.4" stroke-dasharray="5 3" class="ud-vec-spin-rev" />
              <circle cx="80" cy="24" r="3" fill={isLight ? '#18181b' : '#fafafa'} class="ud-vec-pulse" />
              <circle cx="102" cy="24" r="3" fill={isLight ? '#52525b' : '#fda4af'} class="ud-vec-pulse-delay" />
            </svg>
          </div>
        </div>
      </div>

      <!-- Charts Row (Mascot-Dark Area/Bar Hybrid + Engine Donut) -->
      <div class="mt-5 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <!-- Left (2 cols): 7-Day Character Usage Hybrid Area + Bar Chart -->
        <div
          class="relative xl:col-span-2 overflow-hidden rounded-3xl border p-5 sm:p-6 {isLight
            ? 'border-zinc-300/80 bg-gradient-to-br from-[#f8f8fa] via-[#efefef] to-[#e7e7ec] text-zinc-900 shadow-sm'
            : 'border-white/12 bg-gradient-to-br from-[#202024] via-[#111113] to-[#070708] text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.09)]'}"
        >
          <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
          <div
            class="pointer-events-none absolute inset-x-10 top-0 h-px {isLight
              ? 'bg-gradient-to-r from-transparent via-white to-transparent'
              : 'bg-gradient-to-r from-transparent via-white/35 to-transparent'}"
            aria-hidden="true"
          ></div>
          <div
            class="pointer-events-none absolute inset-0 {isLight
              ? 'bg-[radial-gradient(ellipse_75%_80%_at_90%_10%,rgba(255,255,255,0.55),transparent_70%)]'
              : 'bg-[radial-gradient(ellipse_75%_80%_at_90%_10%,rgba(255,255,255,0.07),transparent_70%)]'}"
            aria-hidden="true"
          ></div>

          <div class="relative z-10 flex flex-wrap items-start justify-between gap-3">
            <div class="flex items-center gap-3">
              <span
                class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {isLight
                  ? 'border-zinc-300 bg-white text-zinc-800 shadow-sm'
                  : 'border-white/15 bg-black/65 text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'}"
              >
                <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
                </svg>
              </span>
              <div>
                <h2 class="text-sm font-bold tracking-tight leading-tight">Last 7 Days Character Usage</h2>
                <p class="mt-0.5 font-mono text-[10px] uppercase tracking-[0.14em] opacity-55">Daily TTS &amp; Stream Synthesis Volume</p>
              </div>
            </div>
            <span
              class="rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider {isLight
                ? 'border-zinc-300 bg-white text-zinc-800'
                : 'border-white/15 bg-black/65 text-[#fda4af]'}"
            >
              Peak: {fmtNumber(chartPeakVal)} chars
            </span>
          </div>

          <div class="relative z-10 mt-5">
            <svg
              class="w-full h-auto overflow-hidden"
              viewBox="0 0 {chartGeometry.w} {chartGeometry.h}"
              role="img"
              aria-label="Last 7 Days Character Usage Chart"
              onmouseleave={() => (hoveredChartIdx = null)}
            >
              <defs>
                <linearGradient id="udAreaFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="#fda4af" stop-opacity={isLight ? '0.26' : '0.32'} />
                  <stop offset="65%" stop-color="#e11d48" stop-opacity={isLight ? '0.06' : '0.08'} />
                  <stop offset="100%" stop-color="#000000" stop-opacity="0" />
                </linearGradient>
                <linearGradient id="udBarFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color={isLight ? '#18181b' : '#ffffff'} stop-opacity={isLight ? '0.18' : '0.16'} />
                  <stop offset="100%" stop-color={isLight ? '#18181b' : '#ffffff'} stop-opacity="0.02" />
                </linearGradient>
              </defs>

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

              {#each chartGeometry.pts as pt, i (pt.date)}
                {#if pt.barH > 0}
                  <rect
                    x={pt.barX}
                    y={chartGeometry.baseY - pt.barH}
                    width={pt.barW}
                    height={pt.barH}
                    rx="5"
                    fill={hoveredChartIdx === i ? (isLight ? 'rgba(190,18,60,0.28)' : 'rgba(253,164,175,0.28)') : 'url(#udBarFill)'}
                    class="transition-all duration-200"
                  />
                {/if}
              {/each}

              {#if chartGeometry.areaPath}
                <path d={chartGeometry.areaPath} fill="url(#udAreaFill)" />
              {/if}

              {#if chartGeometry.linePath}
                <path
                  d={chartGeometry.linePath}
                  fill="none"
                  stroke={isLight ? '#be123c' : '#fda4af'}
                  stroke-width="2.2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  class="ud-line-glow"
                />
              {/if}

              {#if hoveredTip}
                <line
                  x1={hoveredTip.x}
                  y1={chartGeometry.padT}
                  x2={hoveredTip.x}
                  y2={chartGeometry.baseY}
                  stroke={isLight ? '#be123c' : '#fafafa'}
                  stroke-opacity="0.45"
                  stroke-dasharray="3 3"
                  stroke-width="1"
                />
              {/if}

              {#each chartGeometry.pts as pt, i (pt.date)}
                <g role="presentation" class="cursor-pointer" onmouseenter={() => (hoveredChartIdx = i)}>
                  <rect
                    x={pt.x - 36}
                    y={chartGeometry.padT}
                    width="72"
                    height={chartGeometry.baseY - chartGeometry.padT + 26}
                    fill="transparent"
                  />
                  {#if hoveredChartIdx === i}
                    <circle cx={pt.x} cy={pt.y} r="9" fill="#fda4af" fill-opacity="0.22" />
                  {/if}
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={hoveredChartIdx === i ? 5 : 3.5}
                    fill={hoveredChartIdx === i ? (isLight ? '#be123c' : '#fafafa') : isLight ? '#18181b' : '#fda4af'}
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
                    fill={hoveredChartIdx === i ? (isLight ? '#18181b' : '#fafafa') : isLight ? '#52525b' : '#a1a1aa'}
                  >
                    {pt.label}
                  </text>
                </g>
              {/each}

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
                    {fmtNumber(hoveredTip.value)} ch
                  </text>
                </g>
              {/if}
            </svg>
          </div>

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

        <!-- Right (1 col): Usage Breakdown Donut Chart -->
        <div
          class="relative flex flex-col justify-between overflow-hidden rounded-3xl border p-5 sm:p-6 {isLight
            ? 'border-zinc-300/80 bg-gradient-to-br from-[#f8f8fa] via-[#efefef] to-[#e7e7ec] text-zinc-900 shadow-sm'
            : 'border-white/12 bg-gradient-to-br from-[#202024] via-[#111113] to-[#070708] text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.09)]'}"
        >
          <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
          <div
            class="pointer-events-none absolute inset-x-8 top-0 h-px {isLight
              ? 'bg-gradient-to-r from-transparent via-white to-transparent'
              : 'bg-gradient-to-r from-transparent via-white/35 to-transparent'}"
            aria-hidden="true"
          ></div>
          <div
            class="pointer-events-none absolute inset-0 {isLight
              ? 'bg-[radial-gradient(ellipse_75%_80%_at_90%_10%,rgba(255,255,255,0.55),transparent_70%)]'
              : 'bg-[radial-gradient(ellipse_75%_80%_at_90%_10%,rgba(255,255,255,0.07),transparent_70%)]'}"
            aria-hidden="true"
          ></div>

          <div class="relative z-10">
            <div class="flex items-start justify-between gap-2">
              <div>
                <h2 class="text-sm font-bold tracking-tight leading-tight">Usage Breakdown</h2>
                <p class="mt-0.5 font-mono text-[10px] uppercase tracking-[0.14em] opacity-55">Split Across 4 Engines</p>
              </div>
              <span class="rounded-full border px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider {isLight ? 'border-zinc-300 bg-white text-zinc-700' : 'border-white/15 bg-black/65 text-zinc-200'}">
                4 Engines
              </span>
            </div>

            <div class="relative mx-auto mt-5 flex h-40 w-40 items-center justify-center">
              <svg class="h-40 w-40 -rotate-90" viewBox="0 0 140 140" aria-hidden="true">
                <circle
                  cx="70"
                  cy="70"
                  r={userEngineBreakdown.r}
                  fill="none"
                  stroke={isLight ? 'rgba(24,24,27,0.1)' : 'rgba(255,255,255,0.08)'}
                  stroke-width="14"
                />
                {#each userEngineBreakdown.segments as seg (seg.key)}
                  {#if seg.requests > 0}
                    <circle
                      cx="70"
                      cy="70"
                      r={userEngineBreakdown.r}
                      fill="none"
                      stroke={seg.color}
                      stroke-width="14"
                      stroke-linecap="round"
                      stroke-dasharray="{seg.dash.toFixed(1)} {userEngineBreakdown.circ.toFixed(1)}"
                      stroke-dashoffset={seg.dashOffset.toFixed(1)}
                      class="transition-all duration-500"
                    />
                  {/if}
                {/each}
              </svg>
              <div class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span class="font-mono text-2xl font-extrabold leading-none tracking-tight tabular-nums">{fmtNumber(userEngineBreakdown.total)}</span>
                <span class="mt-1 font-mono text-[9.5px] font-bold uppercase tracking-[0.18em] opacity-50">Total Calls</span>
              </div>
            </div>
          </div>

          <div class="relative z-10 mt-5 flex flex-col gap-3">
            {#each userEngineBreakdown.segments as seg (seg.key)}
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

    {:else if activeTab === 'profile'}
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div>
          <span class="inline-block font-mono text-[10px] font-bold uppercase tracking-[0.18em] opacity-50">Account Center</span>
          <h1 class="mt-0.5 text-2xl font-bold tracking-tight">Profile &amp; Account</h1>
          <p class="mt-0.5 text-sm opacity-60">Manage your name, password, account ID, and active plan summary.</p>
        </div>
        <span
          class="inline-flex items-center gap-2 rounded-full border px-3.5 py-1 text-[10.5px] font-mono font-bold uppercase tracking-wider {user.status === 'active'
            ? 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300'
            : 'border-red-400/35 bg-red-500/12 text-red-300'}"
        >
          <span class="relative flex h-1.5 w-1.5">
            {#if user.status === 'active'}
              <span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"></span>
            {/if}
            <span class="relative inline-flex h-1.5 w-1.5 rounded-full {user.status === 'active' ? 'bg-emerald-400' : 'bg-red-400'}"></span>
          </span>
          {user.status}
        </span>
      </div>

      <!-- Profile Hero Banner (Machined Mascot-Dark Felt Card, Balanced Layout) -->
      <div
        class="relative mt-6 overflow-hidden rounded-3xl border p-4 sm:p-6 lg:p-7 {isLight
          ? 'border-zinc-300/80 bg-gradient-to-br from-[#fafafc] via-[#f0f0f3] to-[#e6e6eb] text-zinc-900 shadow-sm'
          : 'border-white/14 bg-gradient-to-br from-[#232327] via-[#121215] to-[#060607] text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_24px_56px_rgba(0,0,0,0.55)]'}"
      >
        <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-45" aria-hidden="true"></div>
        <div
          class="pointer-events-none absolute inset-x-10 top-0 h-px {isLight
            ? 'bg-gradient-to-r from-transparent via-white to-transparent'
            : 'bg-gradient-to-r from-transparent via-white/40 to-transparent'}"
          aria-hidden="true"
        ></div>
        <div
          class="pointer-events-none absolute inset-0 {isLight
            ? 'bg-[radial-gradient(ellipse_55%_85%_at_10%_0%,rgba(255,255,255,0.8),transparent_65%)]'
            : 'bg-[radial-gradient(ellipse_50%_90%_at_10%_0%,rgba(255,255,255,0.08),transparent_62%),radial-gradient(ellipse_45%_80%_at_92%_100%,rgba(253,164,175,0.08),transparent_65%)]'}"
          aria-hidden="true"
        ></div>

        <!-- Subtle non-overlapping dotted waveform accent -->
        <svg class="pointer-events-none absolute right-0 top-0 h-full w-64 opacity-[0.16] hidden md:block" viewBox="0 0 260 130" fill="none" aria-hidden="true">
          <path d="M10 92 C60 28, 120 118, 175 62 C210 26, 236 52, 260 34" stroke={isLight ? '#18181b' : '#fafafa'} stroke-width="1.2" stroke-dasharray="4 5" class="ud-dash-flow" />
          <path d="M35 110 C90 55, 145 122, 200 76 C226 56, 244 70, 260 58" stroke={isLight ? '#be123c' : '#fda4af'} stroke-width="1.1" stroke-dasharray="3 6" class="ud-dash-flow-rev" />
          <circle cx="210" cy="40" r="28" stroke={isLight ? '#18181b' : '#fafafa'} stroke-opacity="0.4" stroke-width="1" stroke-dasharray="3 5" class="ud-vec-spin" />
        </svg>

        <div class="relative z-10 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <!-- Identity -->
          <div class="flex items-center gap-4 min-w-0">
            <div
              class="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border text-xl font-extrabold uppercase tracking-tight {isLight
                ? 'border-zinc-900 bg-zinc-900 text-white shadow-sm'
                : 'border-white/50 bg-gradient-to-br from-[#fafafa] via-[#e4e4e7] to-[#b4b4bd] text-[#111113] shadow-[0_10px_28px_rgba(255,255,255,0.14)]'}"
            >
              {user.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2) || 'U'}
            </div>
            <div class="min-w-0">
              <h2 class="truncate text-xl font-extrabold tracking-tight {isLight ? 'text-zinc-950' : 'bg-gradient-to-b from-white to-zinc-300 bg-clip-text text-transparent'}">{user.name}</h2>
              <p class="mt-0.5 truncate font-mono text-xs opacity-65">{user.email}</p>
              <div class="mt-2 flex flex-wrap items-center gap-2 text-[11px] opacity-65">
                <span class="font-mono">Since {fmtDate(user.created_at)}</span>
                <span class="opacity-40">·</span>
                <button
                  type="button"
                  onclick={() => copyText(user.id)}
                  class="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-0.5 font-mono text-[10.5px] transition-colors {isLight
                    ? 'border-zinc-300 bg-white hover:border-zinc-500'
                    : 'border-white/15 bg-black/65 hover:border-white/35'}"
                  title="Copy Account ID"
                >
                  <span class="truncate">ID: {user.id}</span>
                  <svg class="h-3 w-3 shrink-0 opacity-70" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <rect x="9" y="9" width="13" height="13" rx="2"></rect>
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                  </svg>
                </button>
              </div>
            </div>
          </div>

          <!-- Balanced Right Stats & Quick Actions -->
          <div class="flex flex-wrap items-center gap-3">
            <div
              class="rounded-2xl border px-4 py-2.5 {isLight
                ? 'border-zinc-300 bg-white/85 shadow-sm'
                : 'border-white/14 bg-black/65 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'}"
            >
              <div class="font-mono text-[9px] font-bold uppercase tracking-[0.18em] opacity-55">Active Plan</div>
              <div class="mt-0.5 font-mono text-sm font-extrabold uppercase {isLight ? 'text-zinc-950' : 'text-[#fda4af]'}">{user.plan_name}</div>
            </div>
            <div
              class="rounded-2xl border px-4 py-2.5 {isLight
                ? 'border-zinc-300 bg-white/85 shadow-sm'
                : 'border-white/14 bg-black/65 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'}"
            >
              <div class="font-mono text-[9px] font-bold uppercase tracking-[0.18em] opacity-55">Quota Used</div>
              <div class="mt-0.5 font-mono text-sm font-extrabold tabular-nums">{quotaPct}%</div>
            </div>
            <button
              type="button"
              onclick={() => (activeTab = 'plans')}
              class="cursor-pointer rounded-full border px-4 py-2 font-mono text-[10.5px] font-bold uppercase tracking-wider transition-all {isLight
                ? 'border-zinc-900 bg-zinc-900 text-white hover:bg-zinc-800'
                : 'border-white/20 bg-white/[0.06] text-zinc-100 hover:bg-white hover:text-black'}"
            >
              Billing →
            </button>
          </div>
        </div>
      </div>

      <!-- 2-Column Balanced Profile Content -->
      <div class="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
        <!-- Left: Edit Details & Security -->
        <form onsubmit={saveProfile} class="relative lg:col-span-7 flex flex-col gap-5 overflow-hidden rounded-3xl border p-4 sm:p-6 {cardCls}">
          <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
          <div
            class="pointer-events-none absolute inset-x-10 top-0 h-px {isLight
              ? 'bg-gradient-to-r from-transparent via-white to-transparent'
              : 'bg-gradient-to-r from-transparent via-white/30 to-transparent'}"
            aria-hidden="true"
          ></div>

          <div class="relative z-10 flex items-center gap-3">
            <span
              class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {isLight
                ? 'border-zinc-300 bg-white text-zinc-800 shadow-sm'
                : 'border-white/15 bg-black/65 text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'}"
            >
              <svg class="h-4.5 w-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
            </span>
            <div>
              <h3 class="text-sm font-bold tracking-tight">Personal Information</h3>
              <p class="text-[11px] opacity-55">Update your display name shown across the studio and support chat.</p>
            </div>
          </div>

          <div class="relative z-10 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label class="flex flex-col gap-1.5 text-xs font-medium sm:col-span-2">
              <span class="font-mono text-[10px] font-bold uppercase tracking-[0.14em] opacity-60">Full Name</span>
              <div class="relative">
                <svg class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 opacity-45" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
                <input
                  type="text"
                  required
                  bind:value={profileName}
                  placeholder="Your full name"
                  class="w-full rounded-xl border py-2.5 pl-10 pr-4 text-sm outline-none transition-all {isLight
                    ? 'border-zinc-300 bg-white text-zinc-900 focus:border-zinc-900'
                    : 'border-white/12 bg-black/65 text-white placeholder:text-zinc-500 focus:border-white/40'}"
                />
              </div>
            </label>

            <label class="flex flex-col gap-1.5 text-xs font-medium">
              <span class="flex items-center justify-between gap-2">
                <span class="font-mono text-[10px] font-bold uppercase tracking-[0.14em] opacity-60">Email Address</span>
                <span class="rounded border px-1.5 py-0.5 font-mono text-[8.5px] font-bold uppercase tracking-wider opacity-60 {isLight ? 'border-zinc-300 bg-zinc-100' : 'border-white/12 bg-white/[0.04]'}">Read-only</span>
              </span>
              <div class="relative">
                <svg class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 opacity-40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="2" y="4" width="20" height="16" rx="2" />
                  <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                </svg>
                <input
                  type="email"
                  value={user.email}
                  disabled
                  class="w-full rounded-xl border py-2.5 pl-10 pr-4 text-sm opacity-60 {isLight
                    ? 'border-zinc-300 bg-zinc-100 text-zinc-700'
                    : 'border-white/10 bg-black/40 text-zinc-300'}"
                />
              </div>
            </label>

            <div class="flex flex-col gap-1.5 text-xs font-medium">
              <span class="font-mono text-[10px] font-bold uppercase tracking-[0.14em] opacity-60">Account ID</span>
              <div class="flex items-center gap-2">
                <div class="relative min-w-0 flex-1">
                  <svg class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 opacity-40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <line x1="4" y1="9" x2="20" y2="9" />
                    <line x1="4" y1="15" x2="20" y2="15" />
                    <line x1="10" y1="3" x2="8" y2="21" />
                    <line x1="16" y1="3" x2="14" y2="21" />
                  </svg>
                  <input
                    type="text"
                    value={user.id}
                    readonly
                    class="w-full min-w-0 rounded-xl border py-2.5 pl-9 pr-3 font-mono text-xs opacity-85 {isLight
                      ? 'border-zinc-300 bg-zinc-100 text-zinc-800'
                      : 'border-white/10 bg-black/40 text-zinc-200'}"
                  />
                </div>
                <button
                  type="button"
                  onclick={() => copyText(user.id)}
                  class="shrink-0 cursor-pointer rounded-xl border px-3.5 py-2.5 font-mono text-[10.5px] font-bold uppercase tracking-wider transition-all {isLight
                    ? 'border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-900 hover:text-white'
                    : 'border-white/15 bg-white/[0.06] text-zinc-200 hover:bg-white hover:text-black'}"
                >
                  Copy
                </button>
              </div>
            </div>
          </div>

          <!-- Security / Password Section -->
          <div class="relative z-10 border-t pt-5 {isLight ? 'border-zinc-300/75' : 'border-white/10'}">
            <div class="flex items-center justify-between gap-3">
              <div class="flex items-center gap-3">
                <span
                  class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {isLight
                    ? 'border-zinc-300 bg-white text-zinc-800 shadow-sm'
                    : 'border-white/15 bg-black/65 text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'}"
                >
                  <svg class="h-4.5 w-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                </span>
                <div>
                  <h3 class="text-sm font-bold tracking-tight">Security &amp; Password</h3>
                  <p class="text-[11px] opacity-55">Leave blank if you want to keep your current password.</p>
                </div>
              </div>
              <button
                type="button"
                onclick={() => (showPassword = !showPassword)}
                class="shrink-0 cursor-pointer rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-all {isLight
                  ? 'border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-900 hover:text-white'
                  : 'border-white/18 bg-white/[0.05] text-zinc-200 hover:bg-white hover:text-black'}"
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>

            <div class="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label class="flex flex-col gap-1.5 text-xs font-medium">
                <span class="font-mono text-[10px] font-bold uppercase tracking-[0.14em] opacity-60">New Password</span>
                <div class="relative">
                  <svg class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 opacity-45" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    bind:value={newPassword}
                    placeholder="Min. 6 characters"
                    class="w-full rounded-xl border py-2.5 pl-10 pr-4 text-sm outline-none transition-all {isLight
                      ? 'border-zinc-300 bg-white text-zinc-900 focus:border-zinc-900'
                      : 'border-white/12 bg-black/65 text-white placeholder:text-zinc-500 focus:border-white/40'}"
                  />
                </div>
              </label>

              <label class="flex flex-col gap-1.5 text-xs font-medium">
                <span class="font-mono text-[10px] font-bold uppercase tracking-[0.14em] opacity-60">Confirm New Password</span>
                <div class="relative">
                  <svg class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 opacity-45" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  </svg>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    bind:value={confirmPassword}
                    placeholder="Re-enter password"
                    class="w-full rounded-xl border py-2.5 pl-10 pr-4 text-sm outline-none transition-all {isLight
                      ? 'border-zinc-300 bg-white text-zinc-900 focus:border-zinc-900'
                      : 'border-white/12 bg-black/65 text-white placeholder:text-zinc-500 focus:border-white/40'}"
                  />
                </div>
              </label>
            </div>
          </div>

          <div class="relative z-10 flex flex-wrap items-center justify-between gap-3 border-t pt-4 {isLight ? 'border-zinc-300/75' : 'border-white/10'}">
            <span class="flex items-center gap-2 text-[11px] opacity-55">
              <span class="h-1.5 w-1.5 rounded-full bg-emerald-400"></span>
              <span>Changes are saved immediately to your account.</span>
            </span>
            <button
              type="submit"
              disabled={savingProfile}
              class="api-unlock-btn cursor-pointer rounded-full px-6 py-2 text-xs font-bold uppercase tracking-wider transition-all hover:-translate-y-0.5 active:scale-[0.98] disabled:opacity-50"
            >
              {savingProfile ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </form>

        <!-- Right: Quota, Plan & Session Overview -->
        <div class="lg:col-span-5 flex flex-col gap-5">
          <div class="relative overflow-hidden rounded-3xl border p-4 sm:p-6 {cardCls}">
            <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
            <div
              class="pointer-events-none absolute inset-x-8 top-0 h-px {isLight
                ? 'bg-gradient-to-r from-transparent via-white to-transparent'
                : 'bg-gradient-to-r from-transparent via-white/30 to-transparent'}"
              aria-hidden="true"
            ></div>

            <div class="relative z-10 flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-3">
                <span
                  class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {isLight
                    ? 'border-zinc-300 bg-white text-zinc-800 shadow-sm'
                    : 'border-white/15 bg-black/65 text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'}"
                >
                  <svg class="h-4.5 w-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
                  </svg>
                </span>
                <div>
                  <h3 class="text-sm font-bold tracking-tight">Plan &amp; Quota</h3>
                  <p class="text-[11px] opacity-55">Monthly usage &amp; limits</p>
                </div>
              </div>
              <button
                type="button"
                onclick={() => (activeTab = 'plans')}
                class="shrink-0 cursor-pointer rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-all {isLight
                  ? 'border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-900 hover:text-white'
                  : 'border-white/20 bg-white/[0.06] text-zinc-100 hover:bg-white hover:text-black'}"
              >
                Manage →
              </button>
            </div>

            <div class="relative z-10 mt-5 flex flex-col gap-4">
              <!-- Characters Used Notched Meter -->
              <div>
                <div class="flex flex-wrap items-center justify-between gap-1.5 text-xs sm:gap-2">
                  <span class="font-mono text-[10px] font-bold uppercase tracking-[0.14em] opacity-60">Characters Used</span>
                  <div class="flex items-center gap-2">
                    <span class="font-mono text-[11px] font-bold tabular-nums">{fmtNumber(summary.chars_used)} <span class="font-medium opacity-45">/ {fmtNumber(summary.chars_limit)}</span></span>
                    <span class="rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-bold tabular-nums {isLight ? 'border-zinc-300 bg-white text-zinc-800' : 'border-white/15 bg-black/65 text-zinc-200'}">{quotaPct}%</span>
                  </div>
                </div>
                <div class="relative mt-2 h-2.5 w-full overflow-hidden rounded-full border {isLight ? 'border-zinc-300 bg-white/80' : 'border-white/10 bg-black/70'}">
                  <span class="pointer-events-none absolute inset-y-0 left-1/4 w-px {isLight ? 'bg-zinc-300/70' : 'bg-white/[0.08]'}" aria-hidden="true"></span>
                  <span class="pointer-events-none absolute inset-y-0 left-1/2 w-px {isLight ? 'bg-zinc-300/70' : 'bg-white/[0.08]'}" aria-hidden="true"></span>
                  <span class="pointer-events-none absolute inset-y-0 left-3/4 w-px {isLight ? 'bg-zinc-300/70' : 'bg-white/[0.08]'}" aria-hidden="true"></span>
                  <div
                    class="h-full rounded-full transition-all duration-500 {isLight
                      ? 'bg-gradient-to-r from-zinc-900 to-rose-500'
                      : 'bg-gradient-to-r from-[#be123c] via-[#fb7185] to-[#fafafa]'}"
                    style="width: {Math.max(summary.chars_used > 0 ? 3 : 0, quotaPct)}%"
                  ></div>
                </div>
              </div>

              <!-- Voice Clones Notched Meter -->
              <div>
                <div class="flex flex-wrap items-center justify-between gap-1.5 text-xs sm:gap-2">
                  <span class="font-mono text-[10px] font-bold uppercase tracking-[0.14em] opacity-60">Voice Clones</span>
                  <div class="flex items-center gap-2">
                    <span class="font-mono text-[11px] font-bold tabular-nums">{summary.clones_used} <span class="font-medium opacity-45">/ {summary.clones_limit}</span></span>
                    <span class="rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-bold tabular-nums {isLight ? 'border-zinc-300 bg-white text-zinc-800' : 'border-white/15 bg-black/65 text-zinc-200'}">{Math.min(100, Math.round((summary.clones_used / Math.max(1, summary.clones_limit)) * 100))}%</span>
                  </div>
                </div>
                <div class="relative mt-2 h-2.5 w-full overflow-hidden rounded-full border {isLight ? 'border-zinc-300 bg-white/80' : 'border-white/10 bg-black/70'}">
                  <div
                    class="h-full rounded-full transition-all duration-500 {isLight
                      ? 'bg-zinc-900'
                      : 'bg-gradient-to-r from-[#fda4af] to-[#fafafa]'}"
                    style="width: {Math.max(summary.clones_used > 0 ? 3 : 0, Math.min(100, Math.round((summary.clones_used / Math.max(1, summary.clones_limit)) * 100)))}%"
                  ></div>
                </div>
              </div>

              <div class="grid grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  onclick={() => (activeTab = 'keys')}
                  class="group cursor-pointer rounded-2xl border p-4 text-left transition-all hover:-translate-y-0.5 {isLight
                    ? 'border-zinc-300 bg-white/85 hover:border-zinc-400 shadow-sm'
                    : 'border-white/12 bg-black/55 hover:border-white/25'}"
                >
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-mono text-[9.5px] font-bold uppercase tracking-[0.14em] opacity-55">Active API Keys</span>
                    <span class="font-mono text-[10px] opacity-40 transition-transform group-hover:translate-x-0.5 group-hover:opacity-100">→</span>
                  </div>
                  <div class="mt-2 font-mono text-2xl font-extrabold leading-none tabular-nums">{summary.active_keys}</div>
                </button>

                <div
                  class="rounded-2xl border p-4 {isLight
                    ? 'border-zinc-300 bg-white/85 shadow-sm'
                    : 'border-white/12 bg-black/55'}"
                >
                  <div class="font-mono text-[9.5px] font-bold uppercase tracking-[0.14em] opacity-55">Total Requests</div>
                  <div class="mt-2 font-mono text-2xl font-extrabold leading-none tabular-nums">{fmtNumber(summary.total_requests)}</div>
                </div>
              </div>
            </div>
          </div>

          <div class="relative overflow-hidden rounded-3xl border p-4 sm:p-6 {cardCls}">
            <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
            <div
              class="pointer-events-none absolute inset-x-8 top-0 h-px {isLight
                ? 'bg-gradient-to-r from-transparent via-white to-transparent'
                : 'bg-gradient-to-r from-transparent via-white/30 to-transparent'}"
              aria-hidden="true"
            ></div>

            <div class="relative z-10 flex flex-wrap items-start justify-between gap-3">
              <div class="flex items-center gap-3">
                <span
                  class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {isLight
                    ? 'border-zinc-300 bg-white text-zinc-800 shadow-sm'
                    : 'border-white/15 bg-black/65 text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'}"
                >
                  <svg class="h-4.5 w-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  </svg>
                </span>
                <div>
                  <h3 class="text-sm font-bold tracking-tight">Session &amp; Access</h3>
                  <p class="text-[11px] opacity-55">Current authenticated browser session</p>
                </div>
              </div>
              <span class="shrink-0 inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/12 px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-emerald-300">
                <span class="h-1.5 w-1.5 rounded-full bg-emerald-400"></span>
                Active
              </span>
            </div>

            <div class="relative z-10 mt-4 break-all rounded-xl border px-3.5 py-2.5 font-mono text-[11px] {isLight ? 'border-zinc-300 bg-white/80 text-zinc-700' : 'border-white/10 bg-black/55 text-zinc-300'}">
              Signed in as <span class="font-bold {isLight ? 'text-zinc-950' : 'text-white'}">{user.email}</span>
            </div>

            <div class="relative z-10 mt-4 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onclick={() => (activeTab = 'keys')}
                class="cursor-pointer rounded-xl border px-4 py-2.5 font-mono text-[10.5px] font-bold uppercase tracking-wider transition-all {isLight
                  ? 'border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-900 hover:text-white'
                  : 'border-white/18 bg-white/[0.06] text-zinc-100 hover:bg-white hover:text-black'}"
              >
                API Keys →
              </button>
              <button
                type="button"
                onclick={onLogout}
                class="cursor-pointer rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-2.5 font-mono text-[10.5px] font-bold uppercase tracking-wider text-red-300 transition-colors hover:border-red-400/50 hover:bg-red-500/20"
              >
                Sign Out
              </button>
            </div>
          </div>
        </div>
      </div>

    {:else if activeTab === 'keys'}
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 class="text-2xl font-bold tracking-tight">API Keys</h1>
          <p class="mt-1 text-sm opacity-65">One unified secret key gives access to TTS, STT, cloning &amp; streaming endpoints.</p>
        </div>
        <button
          type="button"
          onclick={() => (onOpenDocs ? onOpenDocs('tts') : (activeTab = 'docs'))}
          class="cursor-pointer rounded-full border px-4 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider transition-all {isLight
            ? 'border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-900 hover:text-white'
            : 'border-white/20 bg-white/[0.05] text-zinc-100 hover:bg-white hover:text-black'}"
        >
          API Docs →
        </button>
      </div>

      <!-- Stylish Unified Key Creation Card (Mascot Dark Felt + Animated Key Blueprint SVG + Field Icons) -->
      <form
        onsubmit={createKey}
        class="relative mt-5 rounded-3xl border p-4 sm:p-6 {datePickerOpen ? 'z-40' : 'z-10'} {isLight
          ? 'border-zinc-300/80 bg-gradient-to-br from-[#f8f8fa] via-[#ededf1] to-[#e4e4e9] text-zinc-900 shadow-sm'
          : 'border-white/15 bg-gradient-to-br from-[#232327] via-[#121214] to-[#060607] text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_20px_50px_rgba(0,0,0,0.45)]'}"
      >
        <div class="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl" aria-hidden="true">
          <div class="gv-card-felt absolute inset-0 opacity-45"></div>
          <div
            class="absolute inset-0 {isLight
              ? 'bg-[radial-gradient(ellipse_65%_90%_at_90%_20%,rgba(255,255,255,0.55),transparent_70%)]'
              : 'bg-[radial-gradient(ellipse_65%_90%_at_90%_20%,rgba(255,255,255,0.08),transparent_70%)]'}"
          ></div>

          <!-- Animated Key Blueprint SVG (Dedicated right zone on wide screens, zero overlap) -->
          <svg class="absolute right-7 top-1/2 -translate-y-1/2 hidden xl:block h-28 w-44 opacity-70" viewBox="0 0 180 112" fill="none">
            <circle cx="52" cy="56" r="38" stroke={isLight ? '#3f3f46' : '#ffffff'} stroke-opacity="0.18" stroke-dasharray="4 6" class="ud-vec-spin" />
            <circle cx="52" cy="56" r="27" stroke={isLight ? '#52525b' : '#d4d4d8'} stroke-opacity="0.32" stroke-dasharray="6 4" class="ud-vec-spin-rev" />
            <circle cx="52" cy="56" r="18" stroke={isLight ? '#18181b' : '#fafafa'} stroke-opacity="0.85" stroke-width="2" fill={isLight ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.45)'} />
            <circle cx="52" cy="56" r="5.5" stroke={isLight ? '#52525b' : '#d4d4d8'} stroke-width="1.8" class="ud-vec-pulse" />
            <path d="M70 56 H156 V69 M138 56 V65 M120 56 V68" stroke={isLight ? '#18181b' : '#fafafa'} stroke-opacity="0.82" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
            <circle cx="156" cy="56" r="3" fill={isLight ? '#18181b' : '#fafafa'} class="ud-vec-pulse-delay" />
            <path d="M88 38 L94 32 M98 38 L104 32" stroke={isLight ? '#52525b' : '#a1a1aa'} stroke-opacity="0.45" stroke-width="1.3" stroke-linecap="round" />
          </svg>
        </div>

        <div class="relative z-10 max-w-3xl">
          <!-- Card Header with Icon Tile -->
          <div class="flex items-start gap-3.5">
            <span
              class="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border {isLight
                ? 'border-zinc-300 bg-white shadow-sm'
                : 'border-white/20 bg-black/70 shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]'}"
            >
              <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4" />
              </svg>
            </span>
            <div>
              <div class="flex flex-wrap items-center gap-2">
                <h2 class="text-base font-bold tracking-tight">Create Unified API Key</h2>
                <span class="rounded-md border px-2 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-[0.14em] {isLight ? 'border-zinc-900 bg-zinc-950 text-white' : 'border-white/20 bg-black text-zinc-200'}">
                  All Engines
                </span>
              </div>
              <p class="mt-0.5 text-xs opacity-65">Automatically generates a secure secret key valid for TTS, STT, voice cloning &amp; streaming.</p>
            </div>
          </div>

          <!-- Form Inputs Row with Leading Icons -->
          <div class="mt-5 flex flex-col gap-3.5 md:flex-row md:items-end">
            <label class="flex min-w-0 flex-1 flex-col gap-1.5 text-xs font-medium sm:min-w-[200px]">
              <span class="font-mono text-[10px] uppercase tracking-wider opacity-65">Key Name</span>
              <div class="relative">
                <svg class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 opacity-50" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                  <line x1="7" y1="7" x2="7.01" y2="7" />
                </svg>
                <input
                  type="text"
                  required
                  bind:value={keyName}
                  placeholder="e.g. Key 1 — For Laptop or AI"
                  class="w-full rounded-xl border py-2.5 pl-10 pr-3.5 text-sm outline-none transition-all {isLight
                    ? 'border-zinc-300 bg-white text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900'
                    : 'border-white/15 bg-black/60 text-white placeholder:text-zinc-500 focus:border-white/40'}"
                />
              </div>
            </label>

            <div class="relative flex flex-col gap-1.5 text-xs font-medium sm:min-w-[200px]">
              <span class="font-mono text-[10px] uppercase tracking-wider opacity-65">Expiry Date <span class="opacity-50">(Optional)</span></span>
              <button
                type="button"
                onclick={() => (datePickerOpen = !datePickerOpen)}
                class="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border py-2.5 pl-3.5 pr-3 text-sm outline-none transition-all {isLight
                  ? 'border-zinc-300 bg-white text-zinc-900 hover:border-zinc-500'
                  : 'border-white/15 bg-black/60 text-white hover:border-white/35'}"
              >
                <span class="flex items-center gap-2.5 truncate">
                  <svg class="h-4 w-4 shrink-0 opacity-55" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                    <line x1="16" y1="2" x2="16" y2="6" />
                    <line x1="8" y1="2" x2="8" y2="6" />
                    <line x1="3" y1="10" x2="21" y2="10" />
                  </svg>
                  <span class="font-mono text-xs {keyExpiry ? 'font-bold' : 'opacity-65'}">{formatExpiryDisplay(keyExpiry)}</span>
                </span>
                <svg class="h-3.5 w-3.5 shrink-0 opacity-55 transition-transform {datePickerOpen ? 'rotate-180' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>

              {#if datePickerOpen}
                <!-- Click-outside backdrop -->
                <button
                  type="button"
                  aria-label="Close calendar"
                  onclick={() => (datePickerOpen = false)}
                  class="fixed inset-0 z-40 cursor-default bg-transparent"
                ></button>

                <!-- Custom Frosted Mascot-Dark Calendar Popover -->
                <div
                  class="absolute left-0 top-full z-50 mt-2 w-[min(18rem,calc(100vw-3rem))] max-w-full rounded-2xl border p-3.5 shadow-[0_24px_70px_rgba(0,0,0,0.72)] backdrop-blur-2xl sm:w-72 sm:p-4 {isLight
                    ? 'border-zinc-300 bg-white/95 text-zinc-900'
                    : 'border-white/15 bg-[#121215]/95 text-zinc-100'}"
                >
                  <!-- Quick Presets -->
                  <div class="flex flex-wrap items-center gap-1.5 pb-3 border-b {isLight ? 'border-zinc-200' : 'border-white/10'}">
                    {#each [
                      { label: 'Never', days: null },
                      { label: '+7d', days: 7 },
                      { label: '+30d', days: 30 },
                      { label: '+90d', days: 90 },
                      { label: '+1y', days: 365 },
                    ] as pr}
                      <button
                        type="button"
                        onclick={() => pickPresetDays(pr.days)}
                        class="cursor-pointer rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold transition-all {pr.days === null && !keyExpiry
                          ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                          : isLight
                            ? 'border-zinc-300 bg-zinc-100 hover:bg-zinc-900 hover:text-white'
                            : 'border-white/15 bg-black/50 text-zinc-300 hover:border-white/35 hover:bg-white/10 hover:text-white'}"
                      >
                        {pr.label}
                      </button>
                    {/each}
                  </div>

                  <!-- Month Navigation -->
                  <div class="mt-3 flex items-center justify-between">
                    <button
                      type="button"
                      aria-label="Previous month"
                      onclick={() => shiftMonth(-1)}
                      class="cursor-pointer rounded-lg border px-2 py-1 text-xs font-bold transition-colors {isLight ? 'border-zinc-300 hover:bg-zinc-100' : 'border-white/12 hover:bg-white/10'}"
                    >‹</button>
                    <span class="text-xs font-bold tracking-tight">{MONTHS[calMonth]} {calYear}</span>
                    <button
                      type="button"
                      aria-label="Next month"
                      onclick={() => shiftMonth(1)}
                      class="cursor-pointer rounded-lg border px-2 py-1 text-xs font-bold transition-colors {isLight ? 'border-zinc-300 hover:bg-zinc-100' : 'border-white/12 hover:bg-white/10'}"
                    >›</button>
                  </div>

                  <!-- Weekday Headers -->
                  <div class="mt-3 grid grid-cols-7 gap-1 text-center font-mono text-[9.5px] font-bold uppercase opacity-45">
                    {#each WEEKDAYS as wd}
                      <span>{wd}</span>
                    {/each}
                  </div>

                  <!-- Days Grid -->
                  <div class="mt-1.5 grid grid-cols-7 gap-1 text-center">
                    {#each calDays as cell}
                      {#if cell.day === null}
                        <span></span>
                      {:else}
                        <button
                          type="button"
                          disabled={cell.isPast}
                          onclick={() => {
                            keyExpiry = cell.ymd
                            datePickerOpen = false
                          }}
                          class="h-8 w-8 mx-auto rounded-lg font-mono text-[11px] font-semibold transition-all disabled:opacity-25 disabled:cursor-not-allowed {keyExpiry === cell.ymd
                            ? 'bg-gradient-to-br from-[#fafafa] via-[#e4e4e7] to-[#b4b4bd] text-[#111] font-extrabold shadow-sm cursor-pointer'
                            : cell.ymd === todayYmd
                              ? isLight
                                ? 'border border-zinc-900 text-zinc-900 cursor-pointer hover:bg-zinc-100'
                                : 'border border-white/40 text-white cursor-pointer hover:bg-white/15'
                              : isLight
                                ? 'cursor-pointer hover:bg-zinc-100 text-zinc-800'
                                : 'cursor-pointer hover:bg-white/12 text-zinc-200'}"
                        >
                          {cell.day}
                        </button>
                      {/if}
                    {/each}
                  </div>

                  <!-- Footer -->
                  <div class="mt-3 flex items-center justify-between border-t pt-2.5 {isLight ? 'border-zinc-200' : 'border-white/10'}">
                    <button
                      type="button"
                      onclick={() => { keyExpiry = ''; datePickerOpen = false }}
                      class="cursor-pointer text-[11px] font-semibold opacity-65 hover:opacity-100"
                    >
                      Clear (Never)
                    </button>
                    <button
                      type="button"
                      onclick={() => (datePickerOpen = false)}
                      class="cursor-pointer rounded-lg border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider {isLight ? 'border-zinc-300 hover:bg-zinc-100' : 'border-white/15 bg-white/[0.06] hover:bg-white/[0.12]'}"
                    >
                      Done
                    </button>
                  </div>
                </div>
              {/if}
            </div>

            <button
              type="submit"
              class="api-unlock-btn inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full px-6 py-2.5 text-sm font-bold transition-all hover:-translate-y-0.5 active:scale-[0.98]"
            >
              <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              <span>Generate Key</span>
            </button>
          </div>
        </div>
      </form>

      <!-- Search Bar + Stylish Mascot-Felt Active Keys Table -->
      <div
        class="relative mt-5 overflow-hidden rounded-3xl border {isLight
          ? 'border-zinc-300/80 bg-gradient-to-br from-[#f8f8fa] via-[#efefef] to-[#e7e7ec] text-zinc-900 shadow-sm'
          : 'border-white/15 bg-gradient-to-br from-[#212125] via-[#111113] to-[#060607] text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.1),0_20px_50px_rgba(0,0,0,0.45)]'}"
      >
        <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>

        <!-- Table Top Toolbar -->
        <div class="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3.5 sm:px-6 sm:py-4 {isLight ? 'border-zinc-300/80 bg-white/55' : 'border-white/10 bg-black/30'}">
          <div class="flex items-center gap-3">
            <span
              class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border {isLight
                ? 'border-zinc-300 bg-white shadow-sm'
                : 'border-white/15 bg-black/65 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'}"
            >
              <svg class="h-4 w-4 opacity-85" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <line x1="3" y1="10" x2="21" y2="10" />
                <line x1="9" y1="14" x2="15" y2="14" />
              </svg>
            </span>
            <div>
              <div class="flex items-center gap-2">
                <h2 class="text-sm font-bold tracking-tight">Your API Keys</h2>
                <span class="rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold {isLight ? 'border-zinc-300 bg-zinc-100 text-zinc-800' : 'border-white/20 bg-black/60 text-zinc-200'}">
                  {filteredKeys.length}
                </span>
              </div>
              <p class="text-[11px] opacity-55">Manage, search, or revoke your active secret keys.</p>
            </div>
          </div>

          <div class="relative w-full sm:w-72">
            <svg class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 opacity-55" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="11" cy="11" r="8" />
              <path d="M21 21l-4.35-4.35" />
            </svg>
            <input
              type="search"
              bind:value={keySearch}
              placeholder="Search by key name or prefix..."
              class="w-full rounded-xl border py-2 pl-9 pr-3.5 text-xs outline-none transition-all {isLight
                ? 'border-zinc-300 bg-white text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900'
                : 'border-white/15 bg-black/65 text-white placeholder:text-zinc-500 focus:border-white/40'}"
            />
          </div>
        </div>

        <div class="relative z-10 overflow-x-auto">
          <table class="w-full min-w-[680px] text-left text-xs">
            <thead class="border-b font-mono text-[10px] uppercase tracking-[0.14em] opacity-60 {isLight ? 'border-zinc-300/70 bg-zinc-100/70' : 'border-white/10 bg-white/[0.03]'}">
              <tr>
                <th class="px-4 py-3 sm:px-6 sm:py-3.5">Key Name</th>
                <th class="px-4 py-3 sm:px-6 sm:py-3.5">API Key</th>
                <th class="px-4 py-3 sm:px-6 sm:py-3.5">Status</th>
                <th class="px-4 py-3 sm:px-6 sm:py-3.5">Expiry</th>
                <th class="px-4 py-3 sm:px-6 sm:py-3.5">Created</th>
                <th class="px-4 py-3 text-right sm:px-6 sm:py-3.5">Action</th>
              </tr>
            </thead>
            <tbody class="divide-y {isLight ? 'divide-zinc-200/80' : 'divide-white/[0.06]'}">
              {#each filteredKeys as k (k.id)}
                <tr class="group transition-colors {isLight ? 'hover:bg-white/75' : 'hover:bg-white/[0.045]'}">
                  <td class="px-6 py-4">
                    <div class="flex items-center gap-3">
                      <span
                        class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border {isLight
                          ? 'border-zinc-300 bg-white text-zinc-700'
                          : 'border-white/12 bg-black/60 text-zinc-300'}"
                      >
                        <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4" />
                        </svg>
                      </span>
                      <div>
                        <div class="font-semibold tracking-tight">{k.name}</div>
                        <div class="font-mono text-[9.5px] uppercase tracking-wider opacity-45">Unified Key</div>
                      </div>
                    </div>
                  </td>
                  <td class="px-6 py-4 whitespace-nowrap">
                    <button
                      type="button"
                      onclick={() => copyKeyPrefix(k)}
                      title="Copy key identifier"
                      class="inline-flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-1.5 font-mono text-[11px] tabular-nums transition-all {copiedPrefixId === k.id
                        ? 'border-emerald-400/50 bg-emerald-500/12 text-emerald-300'
                        : isLight
                          ? 'border-zinc-300 bg-white text-zinc-900 hover:border-zinc-500 shadow-sm'
                          : 'border-white/15 bg-black/70 text-zinc-100 hover:border-white/35 hover:bg-black shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'}"
                    >
                      <span class="flex items-center gap-1 tracking-tight">
                        <span class="font-bold">{splitKeyPrefix(k.key_prefix).head}</span>
                        <span class="tracking-[0.2em] opacity-40">••••</span>
                        {#if splitKeyPrefix(k.key_prefix).tail}
                          <span class="font-bold opacity-90">{splitKeyPrefix(k.key_prefix).tail}</span>
                        {/if}
                      </span>
                      <span class="h-3.5 w-px {copiedPrefixId === k.id ? 'bg-emerald-400/35' : isLight ? 'bg-zinc-300' : 'bg-white/15'}"></span>
                      {#if copiedPrefixId === k.id}
                        <span class="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                          <svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                          Copied
                        </span>
                      {:else}
                        <svg class="h-3.5 w-3.5 opacity-55 transition-opacity group-hover:opacity-90" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                        </svg>
                      {/if}
                    </button>
                  </td>
                  <td class="px-6 py-4">
                    {#if isKeyExpired(k)}
                      <span class="inline-flex items-center gap-1.5 rounded-full border border-red-400/35 bg-red-500/12 px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-red-300">
                        <span class="h-1.5 w-1.5 rounded-full bg-red-400"></span>
                        Expired
                      </span>
                    {:else if k.status === 'inactive'}
                      <span class="inline-flex items-center gap-1.5 rounded-full border border-zinc-400/30 bg-zinc-500/15 px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-300">
                        <span class="h-1.5 w-1.5 rounded-full bg-zinc-400"></span>
                        Inactive
                      </span>
                    {:else}
                      <span class="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/12 px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                        <span class="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                        Active
                      </span>
                    {/if}
                  </td>
                  <td class="px-6 py-4 font-mono text-[11px]">
                    {#if k.expires_at}
                      <span class="inline-flex items-center gap-1.5 opacity-80">
                        <svg class="h-3 w-3 opacity-55" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                          <rect x="3" y="4" width="18" height="18" rx="2" />
                          <line x1="16" y1="2" x2="16" y2="6" />
                          <line x1="8" y1="2" x2="8" y2="6" />
                          <line x1="3" y1="10" x2="21" y2="10" />
                        </svg>
                        {fmtDate(k.expires_at)}
                      </span>
                    {:else}
                      <span class="rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider opacity-65 {isLight ? 'border-zinc-300 bg-zinc-100' : 'border-white/12 bg-white/[0.04]'}">Never</span>
                    {/if}
                  </td>
                  <td class="px-6 py-4 font-mono text-[11px] opacity-65">{fmtDate(k.created_at)}</td>
                  <td class="px-6 py-4 text-right whitespace-nowrap">
                    <div class="inline-flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isKeyExpired(k) || togglingKeyId === k.id}
                        onclick={() => toggleKeyStatus(k)}
                        title={k.status === 'inactive' ? 'Enable key' : 'Disable key'}
                        class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-40 {k.status === 'inactive'
                          ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                          : isLight
                            ? 'border-zinc-300 bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                            : 'border-white/15 bg-white/[0.05] text-zinc-200 hover:bg-white/[0.12]'}"
                      >
                        {#if k.status === 'inactive'}
                          <span class="h-1.5 w-1.5 rounded-full bg-emerald-400"></span>
                          <span>Enable</span>
                        {:else}
                          <span class="h-1.5 w-1.5 rounded-full bg-zinc-400"></span>
                          <span>Disable</span>
                        {/if}
                      </button>

                      <button
                        type="button"
                        onclick={() => deleteKey(k.id)}
                        class="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-1.5 text-[11px] font-semibold text-red-300 transition-colors hover:border-red-400/50 hover:bg-red-500/20"
                      >
                        <svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <polyline points="3 6 5 6 21 6" />
                          <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m5 0V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v2" />
                        </svg>
                        <span>Revoke</span>
                      </button>
                    </div>
                  </td>
                </tr>
              {:else}
                <tr>
                  <td colspan="6" class="px-6 py-14 text-center">
                    <div class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border opacity-60 {isLight ? 'border-zinc-300 bg-white' : 'border-white/15 bg-black/50'}">
                      <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                        <path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4" />
                      </svg>
                    </div>
                    <div class="mt-3 text-sm font-semibold opacity-85">
                      {keySearch.trim() ? 'No matching API keys found' : 'No API keys yet'}
                    </div>
                    <p class="mt-1 text-xs opacity-55">
                      {keySearch.trim() ? 'Try a different search term.' : 'Enter a name above and click Generate Key to create your unified key.'}
                    </p>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </div>

      <!-- Right-Side Slide-Out Secret Key Sheet (opens on creation) -->
      {#if secretSheetOpen && secretSheetKey}
        <div
          class="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="New API key created"
        >
          <div class="flex h-full w-full max-w-md flex-col justify-between overflow-y-auto border-l p-4 shadow-2xl sm:p-6 {isLight
            ? 'border-zinc-300 bg-white text-zinc-900'
            : 'border-white/15 bg-gradient-to-b from-[#1d1d21] via-[#101012] to-[#070708] text-zinc-100'}">
            <div>
              <div class="flex items-center justify-between border-b pb-4 {isLight ? 'border-zinc-200' : 'border-white/10'}">
                <div>
                  <span class="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-400">Key Generated</span>
                  <h3 class="mt-1 text-lg font-bold tracking-tight">Save Your Secret Key</h3>
                </div>
                <button
                  type="button"
                  aria-label="Close secret key sheet"
                  onclick={() => (secretSheetOpen = false)}
                  class="cursor-pointer rounded-full border px-2.5 py-1 text-xs opacity-70 hover:opacity-100 {isLight ? 'border-zinc-300' : 'border-white/15'}"
                >
                  ✕
                </button>
              </div>

              <p class="mt-4 text-xs leading-relaxed opacity-75">
                This unified API key works across all endpoints (TTS, STT, voice cloning, and streaming). For security, it is only shown <strong class="opacity-100">once</strong> — copy and store it safely now.
              </p>

              <div class="mt-5 space-y-3 rounded-2xl border p-4 {isLight ? 'border-zinc-300 bg-zinc-50' : 'border-white/12 bg-black/50'}">
                <div class="flex items-center justify-between text-xs">
                  <span class="opacity-60">Key Name</span>
                  <span class="font-semibold">{secretSheetKey.name}</span>
                </div>
                <div class="flex items-center justify-between text-xs">
                  <span class="opacity-60">Expiry Date</span>
                  <span class="font-mono font-semibold">{secretSheetKey.expires_at ? fmtDate(secretSheetKey.expires_at) : 'Never expires'}</span>
                </div>
                <div class="flex items-center justify-between text-xs">
                  <span class="opacity-60">Access</span>
                  <span class="font-mono text-[10px] font-bold uppercase text-emerald-400">Unified (All APIs)</span>
                </div>
              </div>

              <div class="mt-5">
                <span class="block font-mono text-[10px] font-bold uppercase tracking-wider opacity-60">Secret Key</span>
                <div class="mt-2 break-all rounded-xl border p-3.5 font-mono text-xs sm:text-sm select-all {isLight ? 'border-zinc-300 bg-zinc-100 text-zinc-900' : 'border-white/20 bg-black/75 text-white'}">
                  {newlyCreatedKey}
                </div>
                <button
                  type="button"
                  onclick={() => {
                    copyText(newlyCreatedKey)
                    copiedSecret = true
                  }}
                  class="api-unlock-btn mt-3 w-full cursor-pointer rounded-full py-2.5 text-xs font-bold transition-all"
                >
                  {copiedSecret ? 'Copied to Clipboard!' : 'Copy Secret Key'}
                </button>
              </div>
            </div>

            <button
              type="button"
              onclick={() => {
                secretSheetOpen = false
                newlyCreatedKey = ''
              }}
              class="mt-6 w-full cursor-pointer rounded-full border py-2.5 text-xs font-bold transition-all {isLight ? 'border-zinc-300 hover:bg-zinc-100' : 'border-white/15 bg-white/[0.04] hover:bg-white/[0.09]'}"
            >
              Done, I've Saved It
            </button>
          </div>
        </div>
      {/if}

      <!-- How to Implement Section (Animated Devices & AI Vector Flow + API Docs CTA) -->
      <div
        class="relative mt-5 overflow-hidden rounded-2xl border p-5 sm:p-6 {isLight
          ? 'border-zinc-300/80 bg-gradient-to-br from-[#f6f6f8] via-[#ececf0] to-[#e4e4e9] text-zinc-900'
          : 'border-white/12 bg-gradient-to-br from-[#202024] via-[#111113] to-[#070708] text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'}"
      >
        <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
        <div
          class="pointer-events-none absolute inset-0 {isLight
            ? 'bg-[radial-gradient(ellipse_65%_85%_at_85%_50%,rgba(255,255,255,0.5),transparent_70%)]'
            : 'bg-[radial-gradient(ellipse_65%_85%_at_85%_50%,rgba(255,255,255,0.07),transparent_70%)]'}"
          aria-hidden="true"
        ></div>

        <div class="relative z-10 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div class="max-w-lg">
            <span class="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.18em] {isLight ? 'border-zinc-900 bg-zinc-950 text-white' : 'border-white/20 bg-black text-zinc-200'}">
              How to Implement
            </span>
            <h3 class="mt-2.5 text-lg font-bold tracking-tight">Integrate into Websites, Devices &amp; AI Agents</h3>
            <p class="mt-1.5 text-xs leading-relaxed opacity-70">
              Use your single unified API key inside your websites, mobile apps, connected devices, or AI voice agents. Copy the ready-made cURL, JavaScript, or Python snippets and follow the API Docs to go live in minutes.
            </p>
            <div class="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onclick={() => (onOpenDocs ? onOpenDocs('tts') : (activeTab = 'docs'))}
                class="api-unlock-btn cursor-pointer rounded-full px-5 py-2 text-xs font-bold transition-all hover:-translate-y-0.5 active:scale-[0.98]"
              >
                Follow the API Docs →
              </button>
              <button
                type="button"
                onclick={() => (onOpenDocs ? onOpenDocs('stt') : (activeTab = 'docs'))}
                class="cursor-pointer rounded-full border px-4 py-2 text-xs font-semibold transition-all {isLight ? 'border-zinc-300 bg-white hover:bg-zinc-100' : 'border-white/15 bg-white/[0.04] hover:bg-white/10'}"
              >
                View STT Guide
              </button>
              <button
                type="button"
                onclick={() => (onOpenDocs ? onOpenDocs('tts') : (activeTab = 'docs'))}
                class="cursor-pointer rounded-full border px-4 py-2 text-xs font-semibold transition-all {isLight ? 'border-zinc-300 bg-white hover:bg-zinc-100' : 'border-white/15 bg-white/[0.04] hover:bg-white/10'}"
              >
                View TTS Guide
              </button>
            </div>
          </div>

          <!-- Animated Integration Ecosystem Vector (API Key -> Tablet / Mobile / AI Bot) -->
          <svg class="h-auto max-h-32 w-full max-w-[380px] shrink-0" viewBox="0 0 380 128" fill="none" aria-hidden="true">
            <!-- Connector rails -->
            <path d="M84 64 C138 64, 152 24, 214 24" stroke={isLight ? '#3f3f46' : '#e4e4e7'} stroke-opacity="0.45" stroke-width="1.3" stroke-dasharray="4 4" class="ud-dash-flow" />
            <path d="M84 64 H214" stroke={isLight ? '#3f3f46' : '#fafafa'} stroke-opacity="0.5" stroke-width="1.3" stroke-dasharray="4 4" class="ud-dash-flow" />
            <path d="M84 64 C138 64, 152 104, 214 104" stroke={isLight ? '#3f3f46' : '#a1a1aa'} stroke-opacity="0.45" stroke-width="1.3" stroke-dasharray="4 4" class="ud-dash-flow" />

            <!-- Central Key Hub -->
            <circle cx="52" cy="64" r="32" stroke={isLight ? '#52525b' : '#ffffff'} stroke-opacity="0.18" stroke-dasharray="4 5" class="ud-vec-spin" />
            <circle cx="52" cy="64" r="22" fill={isLight ? '#18181b' : '#050506'} stroke={isLight ? '#18181b' : 'rgba(255,255,255,0.45)'} stroke-width="1.5" />
            <text x="52" y="68" text-anchor="middle" fill="#fafafa" font-size="9.5" font-family="monospace" font-weight="800">KEY</text>

            <!-- Traveling signal pulses -->
            <circle r="2.5" fill={isLight ? '#18181b' : '#fafafa'}>
              <animateMotion dur="2.1s" repeatCount="indefinite" path="M84 64 C138 64, 152 24, 214 24" />
            </circle>
            <circle r="2.5" fill={isLight ? '#3f3f46' : '#ffffff'}>
              <animateMotion dur="1.8s" begin="0.5s" repeatCount="indefinite" path="M84 64 H214" />
            </circle>
            <circle r="2.5" fill={isLight ? '#52525b' : '#d4d4d8'}>
              <animateMotion dur="2.3s" begin="1s" repeatCount="indefinite" path="M84 64 C138 64, 152 104, 214 104" />
            </circle>

            <!-- 1. Tablet / Laptop -->
            <g transform="translate(216, 6)">
              <rect x="0" y="0" width="36" height="36" rx="10" fill={isLight ? '#18181b' : '#0b0b0e'} stroke={isLight ? '#18181b' : 'rgba(255,255,255,0.35)'} stroke-width="1.2" />
              <rect x="9" y="10" width="18" height="13" rx="2" stroke="#fafafa" stroke-width="1.4" />
              <circle cx="18" cy="20.5" r="0.9" fill="#a1a1aa" />
              <line x1="6" y1="26" x2="30" y2="26" stroke="#fafafa" stroke-width="1.3" stroke-linecap="round" />
              <text x="46" y="21" fill={isLight ? '#18181b' : '#e4e4e7'} font-size="10" font-family="monospace" font-weight="700">WEBSITES &amp; DEVICES</text>
            </g>

            <!-- 2. Mobile -->
            <g transform="translate(216, 46)">
              <rect x="0" y="0" width="36" height="36" rx="10" fill={isLight ? '#27272a' : '#0b0b0e'} stroke={isLight ? '#27272a' : 'rgba(255,255,255,0.35)'} stroke-width="1.2" />
              <rect x="12" y="7" width="12" height="22" rx="2.4" stroke="#fafafa" stroke-width="1.4" />
              <circle cx="18" cy="25.5" r="1" fill="#fafafa" />
              <line x1="15.5" y1="10.5" x2="20.5" y2="10.5" stroke="#a1a1aa" stroke-width="1.2" stroke-linecap="round" />
              <text x="46" y="21" fill={isLight ? '#18181b' : '#e4e4e7'} font-size="10" font-family="monospace" font-weight="700">MOBILE APPS</text>
            </g>

            <!-- 3. AI Agent / Bot -->
            <g transform="translate(216, 86)">
              <rect x="0" y="0" width="36" height="36" rx="10" fill={isLight ? '#18181b' : '#0b0b0e'} stroke={isLight ? '#18181b' : 'rgba(255,255,255,0.35)'} stroke-width="1.2" />
              <line x1="18" y1="7" x2="18" y2="11" stroke="#fafafa" stroke-width="1.3" stroke-linecap="round" />
              <circle cx="18" cy="6.2" r="1.4" fill="#fafafa" />
              <rect x="9.5" y="11" width="17" height="14" rx="3.5" stroke="#fafafa" stroke-width="1.4" />
              <circle cx="14.5" cy="17.5" r="1.5" fill="#fafafa" />
              <circle cx="21.5" cy="17.5" r="1.5" fill="#fafafa" />
              <line x1="14.5" y1="21.5" x2="21.5" y2="21.5" stroke="#d4d4d8" stroke-width="1.1" stroke-linecap="round" />
              <text x="46" y="21" fill={isLight ? '#18181b' : '#e4e4e7'} font-size="10" font-family="monospace" font-weight="700">AI AGENTS</text>
            </g>
          </svg>
        </div>
      </div>

    {:else if activeTab === 'plans'}
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 class="text-2xl font-bold tracking-tight">Plans &amp; Billing</h1>
          <p class="mt-1 text-sm opacity-65">Manage your subscription for TTS, STT, voice cloning &amp; live streaming.</p>
        </div>
        <span class="rounded-lg border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider {isLight ? 'border-zinc-900 bg-zinc-950 text-white' : 'border-white/20 bg-black text-zinc-100'}">
          50% Off Deal Active
        </span>
      </div>

      <!-- Active Plan Felt Hero Banner (Flagship Machined Mascot-Dark Card) -->
      <div
        class="relative mt-6 overflow-hidden rounded-3xl border transition-all {isLight
          ? 'border-zinc-300/90 bg-gradient-to-br from-[#fafafc] via-[#f0f0f3] to-[#e6e6eb] text-zinc-900 shadow-[0_14px_36px_rgba(0,0,0,0.06)]'
          : 'border-white/14 bg-gradient-to-br from-[#232327] via-[#121215] to-[#060607] text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_26px_64px_rgba(0,0,0,0.62)]'}"
      >
        <!-- Felt micro-texture & subtle top specular hairline -->
        <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-45" aria-hidden="true"></div>
        <div
          class="pointer-events-none absolute inset-x-10 top-0 h-px {isLight
            ? 'bg-gradient-to-r from-transparent via-white to-transparent'
            : 'bg-gradient-to-r from-transparent via-white/45 to-transparent'}"
          aria-hidden="true"
        ></div>
        <div
          class="pointer-events-none absolute inset-0 {isLight
            ? 'bg-[radial-gradient(ellipse_55%_85%_at_8%_0%,rgba(255,255,255,0.85),transparent_65%),radial-gradient(ellipse_45%_70%_at_92%_100%,rgba(244,63,94,0.05),transparent_65%)]'
            : 'bg-[radial-gradient(ellipse_50%_90%_at_6%_0%,rgba(253,164,175,0.12),transparent_62%),radial-gradient(ellipse_55%_75%_at_88%_0%,rgba(255,255,255,0.07),transparent_64%),radial-gradient(ellipse_40%_65%_at_50%_115%,rgba(255,255,255,0.04),transparent_65%)]'}"
          aria-hidden="true"
        ></div>

        <!-- Subtle decorative dotted waveform on far right bottom edge (behind nothing important) -->
        <svg
          class="pointer-events-none absolute right-0 top-0 h-full w-64 opacity-[0.16] hidden sm:block"
          viewBox="0 0 260 180"
          fill="none"
          aria-hidden="true"
        >
          <path d="M20 130 C70 50, 120 165, 175 88 C210 38, 238 68, 260 44" stroke={isLight ? '#18181b' : '#fafafa'} stroke-width="1.2" stroke-dasharray="4 5" class="ud-dash-flow" />
          <path d="M40 155 C95 85, 145 170, 200 110 C225 82, 244 96, 260 80" stroke={isLight ? '#be123c' : '#fda4af'} stroke-width="1.1" stroke-dasharray="3 6" class="ud-dash-flow-rev" />
          <circle cx="212" cy="44" r="36" stroke={isLight ? '#18181b' : '#fafafa'} stroke-opacity="0.45" stroke-width="1" stroke-dasharray="3 5" class="ud-vec-spin" />
        </svg>

        <!-- Main 3-Zone Body -->
        <div class="relative z-10 grid grid-cols-1 items-center gap-6 p-4 sm:p-6 lg:p-7 xl:grid-cols-[minmax(250px,1.05fr)_minmax(260px,1.35fr)_auto]">
          <!-- Zone 1: Plan Identity + Included Tags -->
          <div class="flex items-start gap-4 min-w-0">
            <div
              class="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border {isLight
                ? 'border-zinc-300 bg-white shadow-sm'
                : 'border-white/18 bg-black/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_10px_28px_rgba(0,0,0,0.65)]'}"
            >
              <svg class="h-8 w-8" viewBox="0 0 36 36" fill="none" aria-hidden="true">
                <circle cx="18" cy="18" r="15.5" stroke={isLight ? '#be123c' : '#fda4af'} stroke-opacity="0.28" stroke-width="1" stroke-dasharray="3 4" class="ud-vec-spin" />
                <path
                  d="M18 5.5 L28.5 10 V17.5 C28.5 23.8 24 28.4 18 30.6 C12 28.4 7.5 23.8 7.5 17.5 V10 Z"
                  stroke={isLight ? '#18181b' : '#fafafa'}
                  stroke-width="1.6"
                  stroke-linejoin="round"
                  fill={isLight ? 'rgba(24,24,27,0.04)' : 'rgba(255,255,255,0.05)'}
                />
                <path
                  d="M13.5 18.2 L16.6 21.3 L22.8 14.8"
                  stroke={isLight ? '#18181b' : '#fda4af'}
                  stroke-width="2.1"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  class="ud-vec-pulse"
                />
              </svg>
            </div>

            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-mono text-[9.5px] font-bold uppercase tracking-[0.2em] opacity-55">Your Active Plan</span>
                <span class="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/12 px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-emerald-300">
                  <span class="relative flex h-1.5 w-1.5">
                    <span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"></span>
                    <span class="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-400"></span>
                  </span>
                  Active
                </span>
              </div>

              <div class="mt-1.5 flex flex-wrap items-baseline gap-2.5">
                <span
                  class="text-3xl font-extrabold tracking-tight leading-none {isLight
                    ? 'text-zinc-950'
                    : 'bg-gradient-to-b from-white via-zinc-100 to-zinc-400 bg-clip-text text-transparent'}"
                >
                  {user.plan_name}
                </span>
                <span
                  class="inline-flex items-baseline gap-0.5 rounded-lg border px-2 py-0.5 font-mono text-xs font-bold tabular-nums {isLight
                    ? 'border-zinc-300 bg-white text-zinc-800'
                    : 'border-white/14 bg-black/65 text-[#fda4af]'}"
                >
                  ${user.plan_price}<span class="text-[10px] font-normal opacity-65">/mo</span>
                </span>
              </div>

              <div class="mt-2.5 flex flex-wrap items-center gap-1.5">
                {#each ['TTS & STT', 'Live Stream', 'Voice Clone'] as perk}
                  <span
                    class="rounded-md border px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-wider {isLight
                      ? 'border-zinc-300/80 bg-white/80 text-zinc-600'
                      : 'border-white/10 bg-white/[0.04] text-zinc-300/85'}"
                  >
                    {perk}
                  </span>
                {/each}
              </div>
            </div>
          </div>

          <!-- Zone 2: Precision Character Quota Meter -->
          <div class="xl:border-x xl:px-7 {isLight ? 'border-zinc-300/75' : 'border-white/10'}">
            <div class="flex flex-wrap items-end justify-between gap-x-4 gap-y-1.5">
              <div>
                <div class="font-mono text-[9.5px] font-bold uppercase tracking-[0.18em] opacity-55">Character Quota</div>
                <div class="mt-1 flex items-baseline gap-1.5 font-mono tabular-nums">
                  <span class="text-xl font-extrabold leading-none tracking-tight">{fmtNumber(user.chars_used)}</span>
                  <span class="text-xs font-medium opacity-45">/ {fmtNumber(user.chars_limit)}</span>
                </div>
              </div>
              <span
                class="rounded-full border px-2.5 py-0.5 font-mono text-[10.5px] font-bold tabular-nums {isLight
                  ? 'border-zinc-300 bg-white text-zinc-900'
                  : 'border-white/18 bg-black/75 text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'}"
              >
                {Math.min(100, Math.round((user.chars_used / Math.max(1, user.chars_limit)) * 100))}% Used
              </span>
            </div>

            <!-- Precision Notched Progress Bar -->
            <div class="relative mt-3 h-3 w-full overflow-hidden rounded-full border {isLight ? 'border-zinc-300/80 bg-white/85' : 'border-white/10 bg-black/75 shadow-[inset_0_1px_3px_rgba(0,0,0,0.65)]'}">
              <!-- Subtle 25/50/75% ruler ticks -->
              <span class="pointer-events-none absolute inset-y-0 left-1/4 w-px {isLight ? 'bg-zinc-300/70' : 'bg-white/[0.08]'}" aria-hidden="true"></span>
              <span class="pointer-events-none absolute inset-y-0 left-1/2 w-px {isLight ? 'bg-zinc-300/70' : 'bg-white/[0.08]'}" aria-hidden="true"></span>
              <span class="pointer-events-none absolute inset-y-0 left-3/4 w-px {isLight ? 'bg-zinc-300/70' : 'bg-white/[0.08]'}" aria-hidden="true"></span>
              <!-- Active fill bar with luminous tip -->
              <div
                class="relative h-full rounded-full transition-all duration-500 {isLight
                  ? 'bg-gradient-to-r from-zinc-900 via-rose-600 to-rose-400'
                  : 'bg-gradient-to-r from-[#be123c] via-[#fb7185] to-[#fafafa] shadow-[0_0_16px_rgba(253,164,175,0.5)]'}"
                style="width: {Math.max(user.chars_used > 0 ? 3 : 0, Math.min(100, Math.round((user.chars_used / Math.max(1, user.chars_limit)) * 100)))}%"
              >
                <span class="absolute right-0.5 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.9)]" aria-hidden="true"></span>
              </div>
            </div>

            <div class="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono opacity-60">
              <span class="tabular-nums">{fmtNumber(Math.max(0, user.chars_limit - user.chars_used))} chars remaining</span>
              <span class="uppercase tracking-[0.14em] text-[9.5px]">Resets Monthly</span>
            </div>
          </div>

          <!-- Zone 3: Paired Compact Stat Tiles (Zero Overlap) -->
          <div class="grid grid-cols-2 gap-2.5 sm:flex sm:items-stretch sm:gap-3">
            <!-- Voice Clones Tile -->
            <div
              class="min-w-0 rounded-2xl border p-3 transition-colors sm:min-w-[132px] sm:p-3.5 {isLight
                ? 'border-zinc-300/80 bg-white/85 shadow-sm'
                : 'border-white/12 bg-black/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] hover:border-white/22'}"
            >
              <div class="font-mono text-[9px] font-bold uppercase tracking-[0.16em] opacity-55">Voice Clones</div>
              <div class="mt-1.5 flex items-baseline gap-1 font-mono tabular-nums leading-none">
                <span class="text-xl font-extrabold">{summary.clones_used}</span>
                <span class="text-[11px] font-medium opacity-45">/ {summary.clones_limit}</span>
              </div>
              <div class="mt-2.5 h-1 w-full overflow-hidden rounded-full {isLight ? 'bg-zinc-200' : 'bg-white/10'}">
                <div
                  class="h-full rounded-full {isLight ? 'bg-zinc-800' : 'bg-gradient-to-r from-[#fda4af] to-white'}"
                  style="width: {Math.max(summary.clones_used > 0 ? 4 : 0, Math.min(100, Math.round((summary.clones_used / Math.max(1, summary.clones_limit)) * 100)))}%"
                ></div>
              </div>
            </div>

            <!-- Active Keys Tile -->
            <button
              type="button"
              onclick={() => (activeTab = 'keys')}
              class="group min-w-0 cursor-pointer rounded-2xl border p-3 text-left transition-all hover:-translate-y-0.5 sm:min-w-[132px] sm:p-3.5 {isLight
                ? 'border-zinc-300/80 bg-white/85 shadow-sm hover:border-zinc-400'
                : 'border-white/12 bg-black/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] hover:border-white/25'}"
            >
              <div class="flex items-center justify-between gap-2">
                <span class="font-mono text-[9px] font-bold uppercase tracking-[0.16em] opacity-55">API Keys</span>
                <span class="font-mono text-[10px] opacity-45 transition-transform group-hover:translate-x-0.5 group-hover:opacity-100">→</span>
              </div>
              <div class="mt-1.5 flex items-baseline gap-1.5 font-mono tabular-nums leading-none">
                <span class="text-xl font-extrabold">{summary.active_keys}</span>
                <span class="text-[10.5px] font-medium opacity-45">active</span>
              </div>
              <div class="mt-2 text-[9.5px] font-mono uppercase tracking-[0.14em] opacity-50 group-hover:opacity-85">Manage Keys</div>
            </button>
          </div>
        </div>

        <!-- Bottom Action & Status Strip -->
        <div
          class="relative z-10 flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 sm:px-7 {isLight
            ? 'border-zinc-300/70 bg-white/55'
            : 'border-white/[0.08] bg-black/40'}"
        >
          <div class="flex items-center gap-2 text-[11px] opacity-65">
            <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400"></span>
            <span class="font-mono">All 4 engines enabled · Unified secret key ready</span>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onclick={() => (onOpenDocs ? onOpenDocs('tts') : (activeTab = 'docs'))}
              class="cursor-pointer rounded-full border px-3.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-all {isLight
                ? 'border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-900 hover:text-white'
                : 'border-white/18 bg-white/[0.05] text-zinc-100 hover:bg-white hover:text-black'}"
            >
              API Docs →
            </button>
            <button
              type="button"
              onclick={() => (activeTab = 'keys')}
              class="cursor-pointer rounded-full border px-3.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-all {isLight
                ? 'border-zinc-900 bg-zinc-900 text-white hover:bg-zinc-800'
                : 'border-white/60 bg-gradient-to-r from-[#fafafa] to-[#d4d4d8] text-[#111113] hover:brightness-105'}"
            >
              Manage Keys
            </button>
          </div>
        </div>
      </div>

      <!-- 3-Column Plan Cards Grid (Mascot Dark Grey/Black Felt Theme + Tier SVG Icons) -->
      <div class="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
        {#each plans as p (p.id)}
          {@const isCurrent = p.id === user.plan_id}
          <div
            class="group relative flex flex-col overflow-hidden rounded-3xl border p-5 transition-all duration-200 hover:-translate-y-1 sm:p-6 {p.is_featured
              ? isLight
                ? 'border-zinc-900 bg-gradient-to-br from-[#ffffff] via-[#f4f4f6] to-[#e7e7ec] text-zinc-900 shadow-[0_20px_50px_rgba(0,0,0,0.12)]'
                : 'border-white/30 bg-gradient-to-br from-[#27272c] via-[#141417] to-[#060607] text-zinc-50 shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_24px_60px_rgba(0,0,0,0.72)]'
              : isLight
                ? 'border-zinc-300/80 bg-gradient-to-br from-[#f8f8fa] via-[#efefef] to-[#e7e7ec] text-zinc-900 hover:border-zinc-400 shadow-sm'
                : 'border-white/12 bg-gradient-to-br from-[#1e1e22] via-[#101012] to-[#070708] text-zinc-100 hover:border-white/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'}"
          >
            <!-- Mascot felt texture & neutral silver sheen (no red shade) -->
            <div class="gv-card-felt pointer-events-none absolute inset-0 {p.is_featured ? 'opacity-50' : 'opacity-35'}" aria-hidden="true"></div>
            <div
              class="pointer-events-none absolute inset-0 {p.is_featured
                ? isLight
                  ? 'bg-[radial-gradient(ellipse_70%_70%_at_80%_0%,rgba(0,0,0,0.04),transparent_70%)]'
                  : 'bg-[radial-gradient(ellipse_70%_70%_at_80%_0%,rgba(255,255,255,0.12),transparent_70%)]'
                : 'bg-[radial-gradient(ellipse_65%_65%_at_80%_0%,rgba(255,255,255,0.05),transparent_70%)]'}"
              aria-hidden="true"
            ></div>

            <div class="relative z-10 flex flex-1 flex-col">
              <!-- Header Row: Tier Icon Tile + Plan Name + Badge -->
              <div class="flex items-start justify-between gap-2">
                <div class="flex items-center gap-3">
                  <span
                    class="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border {p.is_featured
                      ? isLight
                        ? 'border-zinc-900 bg-zinc-950 text-white shadow-sm'
                        : 'border-white/30 bg-gradient-to-br from-[#fafafa] via-[#e4e4e7] to-[#b4b4bd] text-[#111] shadow-[0_6px_18px_rgba(255,255,255,0.14)]'
                      : isLight
                        ? 'border-zinc-300 bg-white text-zinc-800 shadow-sm'
                        : 'border-white/15 bg-black/65 text-zinc-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'}"
                  >
                    {#if p.id === 'free'}
                      <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M12 2L15 8.5L22 9.3L17 14L18.2 21L12 17.5L5.8 21L7 14L2 9.3L9 8.5L12 2Z" />
                      </svg>
                    {:else if p.is_featured}
                      <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                      </svg>
                    {:else}
                      <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                        <polygon points="12 2 2 7 12 12 22 7 12 2" />
                        <polyline points="2 17 12 22 22 17" />
                        <polyline points="2 12 12 17 22 12" />
                      </svg>
                    {/if}
                  </span>
                  <div>
                    <h3 class="text-lg font-extrabold tracking-tight leading-tight">{p.name}</h3>
                    <p class="mt-0.5 text-[11px] opacity-60">{p.tagline}</p>
                  </div>
                </div>

                {#if isCurrent}
                  <span class="shrink-0 inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-emerald-300">
                    <span class="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                    Current
                  </span>
                {:else if p.is_featured}
                  <span class="shrink-0 rounded-lg border px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider {isLight ? 'border-zinc-900 bg-zinc-950 text-white' : 'border-white/25 bg-black text-zinc-100'}">Popular</span>
                {/if}
              </div>

              <!-- Price Block (supports coupon discount preview) -->
              <div class="mt-6 flex flex-wrap items-baseline gap-2">
                {#if appliedCoupon && p.price_monthly > 0}
                  <span class="font-mono text-xl font-bold line-through opacity-45">${p.price_monthly}</span>
                  <span class="font-mono text-4xl font-extrabold tracking-tight">${discountedPrice(p.price_monthly)}</span>
                  <span class="rounded-md border border-emerald-400/40 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                    -{appliedCoupon.discount_percent}%
                  </span>
                {:else}
                  <span class="font-mono text-4xl font-extrabold tracking-tight">${p.price_monthly}</span>
                {/if}
                <span class="text-xs font-medium opacity-55">/month</span>
              </div>

              <!-- Quota Highlight Pills -->
              <div class="mt-4 grid grid-cols-2 gap-2">
                <div class="rounded-xl border px-3 py-2 {isLight ? 'border-zinc-300/70 bg-white/75' : 'border-white/10 bg-black/45'}">
                  <div class="font-mono text-[9px] font-bold uppercase tracking-wider opacity-50">Characters</div>
                  <div class="mt-0.5 font-mono text-xs font-extrabold">{fmtNumber(p.chars_limit)}</div>
                </div>
                <div class="rounded-xl border px-3 py-2 {isLight ? 'border-zinc-300/70 bg-white/75' : 'border-white/10 bg-black/45'}">
                  <div class="font-mono text-[9px] font-bold uppercase tracking-wider opacity-50">Voice Clones</div>
                  <div class="mt-0.5 font-mono text-xs font-extrabold">{p.clones_limit}</div>
                </div>
              </div>

              <div class="my-5 h-px w-full {isLight ? 'bg-zinc-300/70' : 'bg-white/10'}"></div>

              <!-- Feature List with Crisp SVG Check Icons -->
              <ul class="flex-1 space-y-2.5 text-xs opacity-85">
                {#each p.features as f}
                  <li class="flex items-start gap-2.5">
                    <span
                      class="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border {isLight
                        ? 'border-zinc-400 bg-white text-zinc-900'
                        : 'border-white/20 bg-white/[0.08] text-emerald-300'}"
                    >
                      <svg class="h-2.5 w-2.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    </span>
                    <span>{f}</span>
                  </li>
                {/each}
              </ul>

              {#if p.price_monthly > 0}
                <form
                  onsubmit={(e) => { e.preventDefault(); applyCoupon() }}
                  class="mt-5 flex items-center gap-2"
                >
                  <input
                    type="text"
                    bind:value={couponInput}
                    placeholder="Coupon code"
                    disabled={couponBusy}
                    class="min-w-0 flex-1 rounded-xl border px-3 py-2 font-mono text-[11px] font-semibold uppercase tracking-wider outline-none transition-all {isLight
                      ? 'border-zinc-300 bg-white text-zinc-900 placeholder:text-zinc-400 placeholder:normal-case placeholder:font-normal focus:border-zinc-900'
                      : 'border-white/15 bg-black/55 text-white placeholder:text-zinc-500 placeholder:normal-case placeholder:font-normal focus:border-white/40'}"
                  />
                  {#if appliedCoupon}
                    <button
                      type="button"
                      onclick={removeCoupon}
                      class="shrink-0 cursor-pointer rounded-xl border border-red-400/35 bg-red-500/10 px-3 py-2 text-[11px] font-bold text-red-300 hover:bg-red-500/20"
                    >
                      Remove
                    </button>
                  {:else}
                    <button
                      type="submit"
                      disabled={couponBusy}
                      class="shrink-0 cursor-pointer rounded-xl border px-3 py-2 text-[11px] font-bold transition-all disabled:opacity-60 {isLight
                        ? 'border-zinc-900 bg-zinc-950 text-white hover:bg-zinc-800'
                        : 'border-white/20 bg-white/[0.08] text-zinc-100 hover:bg-white hover:text-black'}"
                    >
                      {couponBusy ? '...' : 'Apply'}
                    </button>
                  {/if}
                </form>
              {/if}

              <button
                type="button"
                disabled={isCurrent}
                onclick={() => subscribePlan(p.id)}
                class="{p.price_monthly > 0 ? 'mt-3' : 'mt-6'} w-full rounded-full py-3 text-xs font-bold transition-all {isCurrent
                  ? isLight
                    ? 'border border-zinc-300 bg-zinc-200/70 text-zinc-600 cursor-default'
                    : 'border border-white/15 bg-white/[0.05] text-zinc-400 cursor-default'
                  : 'api-unlock-btn cursor-pointer hover:-translate-y-0.5 active:scale-[0.98]'}"
              >
                {isCurrent ? 'Current Active Plan' : `Buy ${p.name} →`}
              </button>
            </div>
          </div>
        {/each}
      </div>

    {:else if activeTab === 'earn'}
      <EarnPanel {theme} onNotify={showNotice} onError={(msg) => (error = msg)} />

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

      <div class="mt-5 rounded-2xl border p-4 sm:p-6 {cardCls}">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex min-w-0 flex-wrap items-center gap-2">
            <span class="shrink-0 rounded-lg bg-emerald-500/20 px-2.5 py-1 font-mono text-xs font-bold text-emerald-300">{doc.method}</span>
            <code class="break-all font-mono text-xs font-bold sm:text-sm">{doc.path}</code>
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

<style>
  .ud-eq {
    transform-box: fill-box;
    transform-origin: center;
    animation: ud-eq-bounce 1.25s ease-in-out infinite;
  }
  .ud-eq-1 { animation-delay: 0s; }
  .ud-eq-2 { animation-delay: 0.2s; }
  .ud-eq-3 { animation-delay: 0.4s; }
  .ud-eq-4 { animation-delay: 0.6s; }

  @keyframes ud-eq-bounce {
    0%, 100% { transform: scaleY(0.5); opacity: 0.65; }
    50% { transform: scaleY(1.15); opacity: 1; }
  }

  .ud-vec-spin {
    transform-box: fill-box;
    transform-origin: center;
    animation: ud-spin 14s linear infinite;
  }
  .ud-vec-spin-rev {
    transform-box: fill-box;
    transform-origin: center;
    animation: ud-spin 10s linear infinite reverse;
  }

  @keyframes ud-spin {
    to { transform: rotate(360deg); }
  }

  .ud-vec-pulse {
    transform-box: fill-box;
    transform-origin: center;
    animation: ud-pulse 2.2s ease-in-out infinite;
  }
  .ud-vec-pulse-delay {
    transform-box: fill-box;
    transform-origin: center;
    animation: ud-pulse 2.2s ease-in-out 1.1s infinite;
  }

  @keyframes ud-pulse {
    0%, 100% { transform: scale(0.88); opacity: 0.5; }
    50% { transform: scale(1.18); opacity: 1; }
  }

  .ud-bg-svg {
    filter: drop-shadow(0 0 8px rgba(251, 113, 133, 0.3));
  }

  .ud-bg-float {
    animation: ud-bg-bob 5s ease-in-out infinite;
    transform-origin: center;
  }

  @keyframes ud-bg-bob {
    0%, 100% { transform: translateY(0px); }
    50% { transform: translateY(-4px); }
  }

  .ud-dash-flow {
    animation: ud-dash 4s linear infinite;
  }
  .ud-dash-flow-rev {
    animation: ud-dash 4.5s linear infinite reverse;
  }

  @keyframes ud-dash {
    from { stroke-dashoffset: 0; }
    to { stroke-dashoffset: -36; }
  }

  .ud-line-glow {
    filter: drop-shadow(0 0 6px rgba(253, 164, 175, 0.35));
  }
</style>
