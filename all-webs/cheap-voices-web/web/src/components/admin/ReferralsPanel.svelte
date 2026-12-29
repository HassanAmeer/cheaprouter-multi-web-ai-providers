<script lang="ts">
  import { onMount } from 'svelte'
  import {
    apiFetch,
    fmtDate,
    WITHDRAW_ICON_OPTIONS,
    type AdminReferralsResponse,
    type InvitedFriendItem,
    type ReferralCommissionItem,
    type ReferralSettings,
    type WithdrawIconKey,
    type WithdrawMethodItem,
    type WithdrawRequestItem,
  } from '../../lib/api'
  import WithdrawIcon from '../WithdrawIcon.svelte'

  let {
    theme = 'dark',
    onNotify,
    onError,
    onPendingChange,
  }: {
    theme: 'dark' | 'light'
    onNotify?: (msg: string) => void
    onError?: (msg: string) => void
    onPendingChange?: (count: number) => void
  } = $props()

  type SubTab = 'requests' | 'settings' | 'methods' | 'activity'
  type WdrFilter = 'all' | 'pending' | 'approved' | 'paid' | 'rejected'
  type WdrActionStatus = 'approved' | 'paid' | 'rejected'

  let loading = $state(false)
  let initialized = $state(false)
  let activeSubTab = $state<SubTab>('requests')
  let wdrFilter = $state<WdrFilter>('all')

  let settings = $state<ReferralSettings>({
    enabled: true,
    commission_percent: 20,
    min_withdraw: 10,
  })
  let settingsDirty = $state(false)
  let savingSettings = $state(false)

  let stats = $state({
    total_referrals: 0,
    total_commissions: 0,
    pending_withdraw_count: 0,
    pending_withdraw_amount: 0,
    total_paid_out: 0,
  })

  let withdrawMethods = $state<WithdrawMethodItem[]>([])
  let withdrawals = $state<WithdrawRequestItem[]>([])
  let referrals = $state<InvitedFriendItem[]>([])
  let commissions = $state<ReferralCommissionItem[]>([])

  // Copy destination feedback
  let copiedId = $state<string | null>(null)

  // Withdrawal action modal state
  let actionTarget = $state<WithdrawRequestItem | null>(null)
  let actionStatus = $state<WdrActionStatus>('approved')
  let actionNote = $state('')
  let updatingWdr = $state(false)

  // Payment method editor drawer state
  let methodDrawerOpen = $state(false)
  let editingMethodId = $state<string | null>(null)
  let savingMethod = $state(false)
  let methodForm = $state<{
    name: string
    icon_key: WithdrawIconKey
    subtitle: string
    field_label: string
    field_placeholder: string
    min_amount: number
    enabled: boolean
    sort_order: number
  }>({
    name: '',
    icon_key: 'binance',
    subtitle: '',
    field_label: 'Wallet / Account / Link',
    field_placeholder: '',
    min_amount: 10,
    enabled: true,
    sort_order: 10,
  })

  const COMMISSION_PRESETS = [10, 20, 30, 40, 50]

  const isLight = $derived(theme === 'light')
  const cardCls = $derived(
    isLight
      ? 'border-zinc-300/80 bg-gradient-to-br from-[#f8f8fa] via-[#efefef] to-[#e7e7ec] text-zinc-900 shadow-sm'
      : 'border-white/12 bg-gradient-to-br from-[#202024] via-[#111113] to-[#070708] text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.09)]',
  )
  const cardHoverCls = $derived(isLight ? 'hover:border-zinc-400' : 'hover:border-white/25')
  const itemCls = $derived(
    isLight
      ? 'border-zinc-300/80 bg-white/85 text-zinc-900'
      : 'border-white/10 bg-black/45 text-zinc-100',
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
  const primaryBtnCls = $derived(
    isLight
      ? 'border-zinc-900 bg-zinc-900 text-white hover:bg-black'
      : 'border-white bg-white text-black hover:bg-zinc-200',
  )
  const activePillCls = $derived(
    isLight
      ? 'border-zinc-900 bg-zinc-900 text-white'
      : 'border-white bg-white text-black',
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
  const strokeAccent = $derived(isLight ? '#71717a' : '#fda4af')

  function fmtMoney(n: number | undefined | null): string {
    const val = Number(n || 0)
    return Number.isFinite(val) ? val.toFixed(2) : '0.00'
  }

  function roundMoney(n: number): number {
    return Math.round(n * 100) / 100
  }

  function countWdrByStatus(status: WdrFilter): number {
    if (status === 'all') return withdrawals.length
    return withdrawals.filter((w) => w.status === status).length
  }

  const filteredWithdrawals = $derived(
    wdrFilter === 'all' ? withdrawals : withdrawals.filter((w) => w.status === wdrFilter),
  )

  const sortedMethods = $derived(
    [...withdrawMethods].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)),
  )

  const samplePlanPrice = 20
  const sampleCommission = $derived(
    roundMoney((samplePlanPrice * Math.max(0, Math.min(90, Number(settings.commission_percent || 0)))) / 100),
  )

  function statusBadgeCls(status: string): string {
    if (status === 'paid') {
      return isLight
        ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
        : 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300'
    }
    if (status === 'approved') {
      return isLight
        ? 'border-sky-300 bg-sky-50 text-sky-700'
        : 'border-sky-400/35 bg-sky-500/12 text-sky-300'
    }
    if (status === 'rejected') {
      return isLight
        ? 'border-rose-300 bg-rose-50 text-rose-700'
        : 'border-rose-400/35 bg-rose-500/12 text-rose-300'
    }
    return isLight
      ? 'border-amber-300 bg-amber-50 text-amber-800'
      : 'border-amber-400/35 bg-amber-500/12 text-amber-300'
  }

  function recomputeStatsFromWithdrawals(list: WithdrawRequestItem[]) {
    const activePending = list.filter((w) => w.status === 'pending' || w.status === 'approved')
    const paid = list.filter((w) => w.status === 'paid')
    const nextPendingCount = activePending.length
    const nextPendingAmount = roundMoney(activePending.reduce((s, w) => s + Number(w.amount || 0), 0))
    const nextPaidOut = roundMoney(paid.reduce((s, w) => s + Number(w.amount || 0), 0))
    stats = {
      ...stats,
      pending_withdraw_count: nextPendingCount,
      pending_withdraw_amount: nextPendingAmount,
      total_paid_out: nextPaidOut,
    }
  }

  $effect(() => {
    if (initialized) {
      onPendingChange?.(stats.pending_withdraw_count)
    }
  })

  async function loadReferrals() {
    loading = true
    try {
      const res = await apiFetch<AdminReferralsResponse>('/api/admin/referrals')
      settings = {
        enabled: res.settings?.enabled !== false,
        commission_percent: Number(res.settings?.commission_percent ?? 20),
        min_withdraw: Number(res.settings?.min_withdraw ?? 10),
        updated_at: res.settings?.updated_at,
      }
      settingsDirty = false
      stats = {
        total_referrals: Number(res.stats?.total_referrals || 0),
        total_commissions: Number(res.stats?.total_commissions || 0),
        pending_withdraw_count: Number(res.stats?.pending_withdraw_count || 0),
        pending_withdraw_amount: Number(res.stats?.pending_withdraw_amount || 0),
        total_paid_out: Number(res.stats?.total_paid_out || 0),
      }
      withdrawMethods = Array.isArray(res.withdraw_methods) ? res.withdraw_methods : []
      withdrawals = Array.isArray(res.withdrawals) ? res.withdrawals : []
      referrals = Array.isArray(res.referrals) ? res.referrals : []
      commissions = Array.isArray(res.commissions) ? res.commissions : []

      if (!initialized) {
        initialized = true
        activeSubTab = stats.pending_withdraw_count > 0 ? 'requests' : 'settings'
      }
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Failed to load referrals data.')
    } finally {
      loading = false
    }
  }

  async function saveSettings(e?: Event) {
    e?.preventDefault()
    const pct = Number(settings.commission_percent)
    const minW = Number(settings.min_withdraw)
    if (!Number.isFinite(pct) || pct < 0 || pct > 90) {
      onError?.('Commission percentage must be between 0% and 90%.')
      return
    }
    if (!Number.isFinite(minW) || minW < 1) {
      onError?.('Minimum withdraw amount must be at least $1.')
      return
    }
    savingSettings = true
    try {
      const res = await apiFetch<{ ok: boolean; settings: ReferralSettings }>(
        '/api/admin/referrals/settings',
        {
          method: 'PUT',
          body: JSON.stringify({
            enabled: settings.enabled,
            commission_percent: roundMoney(pct),
            min_withdraw: roundMoney(minW),
          }),
        },
      )
      settings = {
        enabled: res.settings.enabled,
        commission_percent: Number(res.settings.commission_percent),
        min_withdraw: Number(res.settings.min_withdraw),
        updated_at: res.settings.updated_at,
      }
      settingsDirty = false
      onNotify?.('Referral settings saved.')
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Failed to save referral settings.')
    } finally {
      savingSettings = false
    }
  }

  async function copyDestination(w: WithdrawRequestItem) {
    try {
      await navigator.clipboard.writeText(w.payout_destination)
      copiedId = w.id
      setTimeout(() => {
        if (copiedId === w.id) copiedId = null
      }, 1600)
    } catch {
      onError?.('Could not copy to clipboard.')
    }
  }

  function openWdrAction(w: WithdrawRequestItem, status: WdrActionStatus) {
    actionTarget = w
    actionStatus = status
    actionNote = w.admin_note || ''
  }

  function closeWdrAction() {
    if (updatingWdr) return
    actionTarget = null
    actionNote = ''
  }

  async function confirmWdrAction(e: Event) {
    e.preventDefault()
    if (!actionTarget) return
    const target = actionTarget
    updatingWdr = true
    try {
      const res = await apiFetch<{ ok: boolean; withdrawal: Partial<WithdrawRequestItem> }>(
        `/api/admin/withdrawals/${encodeURIComponent(target.id)}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            status: actionStatus,
            admin_note: actionNote.trim(),
          }),
        },
      )
      const updatedList = withdrawals.map((w) =>
        w.id === target.id
          ? {
              ...w,
              status: (res.withdrawal?.status || actionStatus) as WithdrawRequestItem['status'],
              admin_note: res.withdrawal?.admin_note ?? actionNote.trim(),
              updated_at: res.withdrawal?.updated_at || new Date().toISOString(),
            }
          : w,
      )
      withdrawals = updatedList
      recomputeStatsFromWithdrawals(updatedList)
      const label =
        actionStatus === 'paid'
          ? 'marked as paid'
          : actionStatus === 'rejected'
            ? 'rejected (balance returned to user)'
            : 'approved'
      onNotify?.(`Withdrawal of $${fmtMoney(target.amount)} ${label}.`)
      actionTarget = null
      actionNote = ''
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Failed to update withdrawal request.')
    } finally {
      updatingWdr = false
    }
  }

  function openNewMethod() {
    editingMethodId = null
    methodForm = {
      name: '',
      icon_key: 'binance',
      subtitle: '',
      field_label: 'Wallet / Account / Link',
      field_placeholder: '',
      min_amount: Math.max(1, Number(settings.min_withdraw || 10)),
      enabled: true,
      sort_order: (withdrawMethods.length + 1) * 10,
    }
    methodDrawerOpen = true
  }

  function openEditMethod(m: WithdrawMethodItem) {
    editingMethodId = m.id
    methodForm = {
      name: m.name,
      icon_key: m.icon_key,
      subtitle: m.subtitle || '',
      field_label: m.field_label || 'Wallet / Account / Link',
      field_placeholder: m.field_placeholder || '',
      min_amount: Number(m.min_amount || 10),
      enabled: m.enabled,
      sort_order: Number(m.sort_order ?? 10),
    }
    methodDrawerOpen = true
  }

  function closeMethodDrawer() {
    if (savingMethod) return
    methodDrawerOpen = false
    editingMethodId = null
  }

  async function saveMethod(e: Event) {
    e.preventDefault()
    if (!methodForm.name.trim()) {
      onError?.('Payment method name is required.')
      return
    }
    const minAmt = Number(methodForm.min_amount)
    if (!Number.isFinite(minAmt) || minAmt < 1) {
      onError?.('Minimum amount must be at least $1.')
      return
    }
    savingMethod = true
    try {
      const payload = {
        name: methodForm.name.trim(),
        icon_key: methodForm.icon_key,
        subtitle: methodForm.subtitle.trim(),
        field_label: methodForm.field_label.trim() || 'Wallet / Account / Link',
        field_placeholder: methodForm.field_placeholder.trim(),
        min_amount: roundMoney(minAmt),
        enabled: methodForm.enabled,
        sort_order: Math.round(Number(methodForm.sort_order || 0)),
      }
      if (editingMethodId) {
        const res = await apiFetch<{ ok: boolean; method: WithdrawMethodItem }>(
          `/api/admin/withdraw-methods/${encodeURIComponent(editingMethodId)}`,
          {
            method: 'PUT',
            body: JSON.stringify(payload),
          },
        )
        withdrawMethods = withdrawMethods.map((m) => (m.id === editingMethodId ? res.method : m))
        onNotify?.(`Updated payment method "${res.method.name}".`)
      } else {
        const res = await apiFetch<{ ok: boolean; method: WithdrawMethodItem }>(
          '/api/admin/withdraw-methods',
          {
            method: 'POST',
            body: JSON.stringify(payload),
          },
        )
        withdrawMethods = [...withdrawMethods, res.method]
        onNotify?.(`Added payment method "${res.method.name}".`)
      }
      methodDrawerOpen = false
      editingMethodId = null
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Failed to save payment method.')
    } finally {
      savingMethod = false
    }
  }

  async function toggleMethodEnabled(m: WithdrawMethodItem) {
    try {
      const res = await apiFetch<{ ok: boolean; method: WithdrawMethodItem }>(
        `/api/admin/withdraw-methods/${encodeURIComponent(m.id)}`,
        {
          method: 'PUT',
          body: JSON.stringify({ enabled: !m.enabled }),
        },
      )
      withdrawMethods = withdrawMethods.map((x) => (x.id === m.id ? res.method : x))
      onNotify?.(
        res.method.enabled
          ? `"${res.method.name}" enabled for users.`
          : `"${res.method.name}" disabled.`,
      )
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Failed to toggle payment method.')
    }
  }

  async function deleteMethod(m: WithdrawMethodItem) {
    if (!confirm(`Delete payment method "${m.name}"?`)) return
    try {
      await apiFetch(`/api/admin/withdraw-methods/${encodeURIComponent(m.id)}`, {
        method: 'DELETE',
      })
      withdrawMethods = withdrawMethods.filter((x) => x.id !== m.id)
      if (editingMethodId === m.id) {
        methodDrawerOpen = false
        editingMethodId = null
      }
      onNotify?.(`Deleted "${m.name}".`)
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Failed to delete payment method.')
    }
  }

  function handleWindowKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      if (actionTarget) closeWdrAction()
      else if (methodDrawerOpen) closeMethodDrawer()
    }
  }

  onMount(loadReferrals)
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<!-- Header -->
<div class="mb-6 flex flex-wrap items-end justify-between gap-4">
  <div>
    <span class="inline-block font-mono text-[10px] font-bold uppercase tracking-[0.18em] opacity-50">Growth &amp; Payouts</span>
    <h1 class="mt-0.5 text-xl font-bold tracking-tight sm:text-2xl">Referrals &amp; Payouts</h1>
    <p class="mt-0.5 text-sm opacity-60">
      Manage withdrawal requests, commission rules, payout method cards, and referral earnings.
    </p>
  </div>

  <div class="flex flex-wrap items-center gap-2">
    <button
      type="button"
      onclick={loadReferrals}
      disabled={loading}
      class="inline-flex cursor-pointer items-center gap-2 rounded-full border px-4 py-1.5 font-mono text-[10.5px] font-bold uppercase tracking-wider transition-all disabled:opacity-50 {pillBtnCls}"
    >
      <svg class="h-3.5 w-3.5 {loading ? 'animate-spin' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M21 12a9 9 0 1 1-2.64-6.36" />
        <polyline points="21 3 21 9 15 9" />
      </svg>
      {loading ? 'Refreshing…' : 'Refresh'}
    </button>
    {#if activeSubTab === 'methods'}
      <button
        type="button"
        onclick={openNewMethod}
        class="cursor-pointer rounded-full border px-5 py-1.5 font-mono text-[10.5px] font-bold uppercase tracking-wider transition-all {primaryBtnCls}"
      >
        + Add Method
      </button>
    {/if}
  </div>
</div>

<!-- 4 KPI Cards -->
<div class="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
  <!-- 1. Total Referrals -->
  <div class="group relative flex min-h-[128px] flex-col justify-between overflow-hidden rounded-2xl border p-5 transition-all duration-200 hover:-translate-y-0.5 {cardCls} {cardHoverCls}">
    <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-45" aria-hidden="true"></div>
    <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>
    <div class="relative z-10 flex items-center gap-3">
      <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {iconTileCls}">
        <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke={strokePrimary} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" stroke={strokeAccent} />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" stroke={strokeAccent} />
        </svg>
      </span>
      <div class="min-w-0">
        <div class="truncate text-sm font-bold tracking-tight leading-tight">Total Referrals</div>
        <span class="mt-0.5 inline-block font-mono text-[9.5px] font-bold uppercase tracking-[0.16em] opacity-55">Invited Users</span>
      </div>
    </div>
    <div class="relative z-10 mt-4 font-mono text-2xl font-extrabold tracking-tight tabular-nums">
      {stats.total_referrals}
    </div>
  </div>

  <!-- 2. Total Commissions -->
  <div class="group relative flex min-h-[128px] flex-col justify-between overflow-hidden rounded-2xl border p-5 transition-all duration-200 hover:-translate-y-0.5 {cardCls} {cardHoverCls}">
    <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-45" aria-hidden="true"></div>
    <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>
    <div class="relative z-10 flex items-center gap-3">
      <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {iconTileCls}">
        <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke={strokePrimary} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
          <polyline points="17 6 23 6 23 12" stroke={strokeAccent} />
        </svg>
      </span>
      <div class="min-w-0">
        <div class="truncate text-sm font-bold tracking-tight leading-tight">Total Commissions</div>
        <span class="mt-0.5 inline-block font-mono text-[9.5px] font-bold uppercase tracking-[0.16em] opacity-55">Credited Earnings</span>
      </div>
    </div>
    <div class="relative z-10 mt-4 font-mono text-2xl font-extrabold tracking-tight tabular-nums">
      ${fmtMoney(stats.total_commissions)}
    </div>
  </div>

  <!-- 3. Pending Payouts -->
  <div class="group relative flex min-h-[128px] flex-col justify-between overflow-hidden rounded-2xl border p-5 transition-all duration-200 hover:-translate-y-0.5 {cardCls} {cardHoverCls}">
    <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-45" aria-hidden="true"></div>
    <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>
    <div class="relative z-10 flex items-center gap-3">
      <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {iconTileCls}">
        <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke={strokePrimary} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9.5" />
          <polyline points="12 7 12 12 15.5 14" stroke={strokeAccent} />
        </svg>
      </span>
      <div class="min-w-0">
        <div class="truncate text-sm font-bold tracking-tight leading-tight">Pending Payouts</div>
        <span class="mt-0.5 inline-block font-mono text-[9.5px] font-bold uppercase tracking-[0.16em] opacity-55">Pending &amp; Approved</span>
      </div>
    </div>
    <div class="relative z-10 mt-4 flex flex-wrap items-baseline gap-2 font-mono text-xl font-extrabold tracking-tight tabular-nums sm:text-2xl">
      <span>{stats.pending_withdraw_count}</span>
      <span class="opacity-35">·</span>
      <span class={stats.pending_withdraw_count > 0 ? (isLight ? 'text-amber-700' : 'text-amber-300') : ''}>
        ${fmtMoney(stats.pending_withdraw_amount)}
      </span>
    </div>
  </div>

  <!-- 4. Total Paid Out -->
  <div class="group relative flex min-h-[128px] flex-col justify-between overflow-hidden rounded-2xl border p-5 transition-all duration-200 hover:-translate-y-0.5 {cardCls} {cardHoverCls}">
    <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-45" aria-hidden="true"></div>
    <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>
    <div class="relative z-10 flex items-center gap-3">
      <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {iconTileCls}">
        <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke={strokePrimary} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
        </svg>
      </span>
      <div class="min-w-0">
        <div class="truncate text-sm font-bold tracking-tight leading-tight">Total Paid Out</div>
        <span class="mt-0.5 inline-block font-mono text-[9.5px] font-bold uppercase tracking-[0.16em] opacity-55">Completed</span>
      </div>
    </div>
    <div class="relative z-10 mt-4 font-mono text-2xl font-extrabold tracking-tight tabular-nums {isLight ? 'text-emerald-700' : 'text-emerald-300'}">
      ${fmtMoney(stats.total_paid_out)}
    </div>
  </div>
</div>

<!-- Sub-Tabs -->
<div class="mb-5 flex flex-wrap gap-2">
  <button
    type="button"
    onclick={() => (activeSubTab = 'requests')}
    class="inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider transition-all sm:px-4 sm:py-2 sm:text-[10.5px] {activeSubTab === 'requests' ? activePillCls : pillBtnCls}"
  >
    Withdraw Requests
    <span class="rounded-full px-1.5 py-0.5 text-[9.5px] {activeSubTab === 'requests' ? (isLight ? 'bg-white/20 text-white' : 'bg-black/15 text-black') : stats.pending_withdraw_count > 0 ? (isLight ? 'bg-amber-100 text-amber-800' : 'bg-amber-500/20 text-amber-300') : (isLight ? 'bg-zinc-200 text-zinc-700' : 'bg-white/10')}">
      {stats.pending_withdraw_count > 0 ? stats.pending_withdraw_count : withdrawals.length}
    </span>
  </button>

  <button
    type="button"
    onclick={() => (activeSubTab = 'settings')}
    class="inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider transition-all sm:px-4 sm:py-2 sm:text-[10.5px] {activeSubTab === 'settings' ? activePillCls : pillBtnCls}"
  >
    Settings
    <span class="rounded-full px-1.5 py-0.5 text-[9.5px] {activeSubTab === 'settings' ? (isLight ? 'bg-white/20 text-white' : 'bg-black/15 text-black') : (isLight ? 'bg-zinc-200 text-zinc-700' : 'bg-white/10')}">
      {settings.commission_percent}%
    </span>
  </button>

  <button
    type="button"
    onclick={() => (activeSubTab = 'methods')}
    class="inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider transition-all sm:px-4 sm:py-2 sm:text-[10.5px] {activeSubTab === 'methods' ? activePillCls : pillBtnCls}"
  >
    Payment Methods
    <span class="rounded-full px-1.5 py-0.5 text-[9.5px] {activeSubTab === 'methods' ? (isLight ? 'bg-white/20 text-white' : 'bg-black/15 text-black') : (isLight ? 'bg-zinc-200 text-zinc-700' : 'bg-white/10')}">
      {withdrawMethods.length}
    </span>
  </button>

  <button
    type="button"
    onclick={() => (activeSubTab = 'activity')}
    class="inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider transition-all sm:px-4 sm:py-2 sm:text-[10.5px] {activeSubTab === 'activity' ? activePillCls : pillBtnCls}"
  >
    Invited Friends &amp; Commissions
    <span class="rounded-full px-1.5 py-0.5 text-[9.5px] {activeSubTab === 'activity' ? (isLight ? 'bg-white/20 text-white' : 'bg-black/15 text-black') : (isLight ? 'bg-zinc-200 text-zinc-700' : 'bg-white/10')}">
      {referrals.length}
    </span>
  </button>
</div>

<!-- TAB 1: WITHDRAW REQUESTS -->
{#if activeSubTab === 'requests'}
  <div class="mb-4 flex flex-wrap gap-2">
    {#each (['all', 'pending', 'approved', 'paid', 'rejected'] as WdrFilter[]) as statusKey (statusKey)}
      <button
        type="button"
        onclick={() => (wdrFilter = statusKey)}
        class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-all {wdrFilter === statusKey ? activePillCls : pillBtnCls}"
      >
        {statusKey === 'all' ? 'All' : statusKey}
        <span class="opacity-70">{countWdrByStatus(statusKey)}</span>
      </button>
    {/each}
  </div>

  <div class="relative overflow-hidden rounded-3xl border {cardCls}">
    <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>

    <div class="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3.5 sm:px-6 sm:py-4 {isLight ? 'border-zinc-300/80 bg-white/55' : 'border-white/10 bg-black/35'}">
      <div>
        <h2 class="text-sm font-bold tracking-tight">Withdrawal Requests</h2>
        <p class="text-[11px] opacity-55">Review user payout destinations, approve, mark paid, or reject (auto-refunds balance).</p>
      </div>
      <span class="rounded-md border px-2.5 py-0.5 font-mono text-[10px] font-bold {isLight ? 'border-zinc-300 bg-zinc-100 text-zinc-800' : 'border-white/20 bg-black/60 text-zinc-200'}">
        {filteredWithdrawals.length} shown
      </span>
    </div>

    <div class="relative z-10 overflow-x-auto">
      <table class="w-full min-w-[780px] text-left text-xs">
        <thead class="border-b font-mono text-[10px] uppercase tracking-[0.14em] opacity-60 {isLight ? 'border-zinc-300/70 bg-zinc-100/70' : 'border-white/10 bg-white/[0.03]'}">
          <tr>
            <th class="px-4 py-3 sm:px-5 sm:py-3.5">User</th>
            <th class="px-3 py-3 sm:py-3.5">Method</th>
            <th class="px-3 py-3 sm:py-3.5">Amount</th>
            <th class="px-3 py-3 sm:py-3.5">Payout Destination</th>
            <th class="px-3 py-3 sm:py-3.5">Note</th>
            <th class="px-3 py-3 sm:py-3.5">Status</th>
            <th class="px-3 py-3 sm:py-3.5">Date</th>
            <th class="px-4 py-3 text-right sm:px-5 sm:py-3.5">Actions</th>
          </tr>
        </thead>
        <tbody class="divide-y {isLight ? 'divide-zinc-200/80' : 'divide-white/[0.06]'}">
          {#each filteredWithdrawals as w (w.id)}
            <tr class="align-top transition-colors {isLight ? 'hover:bg-white/75' : 'hover:bg-white/[0.045]'}">
              <td class="px-4 py-3.5 sm:px-5">
                <div class="font-semibold tracking-tight">{w.user_name || 'User'}</div>
                <div class="font-mono text-[10.5px] opacity-55">{w.user_email || w.user_id || '—'}</div>
              </td>
              <td class="px-3 py-3.5">
                <div class="inline-flex items-center gap-2">
                  <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border {iconTileCls}">
                    <WithdrawIcon name={w.method_icon} cls="h-3.5 w-3.5" />
                  </span>
                  <span class="font-medium whitespace-nowrap">{w.method_name}</span>
                </div>
              </td>
              <td class="px-3 py-3.5 font-mono text-xs font-bold tabular-nums whitespace-nowrap">
                ${fmtMoney(w.amount)}
              </td>
              <td class="px-3 py-3.5">
                <div class="flex max-w-[230px] items-center gap-1.5">
                  <code class="min-w-0 flex-1 truncate rounded-lg border px-2 py-1 font-mono text-[10.5px] {isLight ? 'border-zinc-300 bg-white text-zinc-800' : 'border-white/12 bg-black/55 text-zinc-200'}" title={w.payout_destination}>
                    {w.payout_destination}
                  </code>
                  <button
                    type="button"
                    onclick={() => copyDestination(w)}
                    title="Copy payout destination"
                    aria-label="Copy payout destination"
                    class="shrink-0 cursor-pointer rounded-lg border px-2 py-1 font-mono text-[9.5px] font-bold uppercase tracking-wider transition-all {copiedId === w.id
                      ? (isLight ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300')
                      : pillBtnCls}"
                  >
                    {copiedId === w.id ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </td>
              <td class="px-3 py-3.5 max-w-[160px]">
                {#if w.note}
                  <div class="text-[11px] leading-snug opacity-80 break-words">{w.note}</div>
                {:else}
                  <span class="opacity-35">—</span>
                {/if}
                {#if w.admin_note}
                  <div class="mt-1 rounded border px-1.5 py-0.5 font-mono text-[9.5px] leading-snug opacity-75 {isLight ? 'border-zinc-300 bg-zinc-100' : 'border-white/10 bg-white/[0.05]'}">
                    Admin: {w.admin_note}
                  </div>
                {/if}
              </td>
              <td class="px-3 py-3.5">
                <span class="inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider {statusBadgeCls(w.status)}">
                  {w.status}
                </span>
              </td>
              <td class="px-3 py-3.5 font-mono text-[10.5px] opacity-60 whitespace-nowrap">
                {fmtDate(w.created_at)}
              </td>
              <td class="px-4 py-3.5 text-right sm:px-5">
                <div class="flex flex-wrap items-center justify-end gap-1.5">
                  {#if w.status === 'pending'}
                    <button
                      type="button"
                      onclick={() => openWdrAction(w, 'approved')}
                      class="cursor-pointer rounded-full border px-2.5 py-1 font-mono text-[9.5px] font-bold uppercase tracking-wider transition-all {isLight
                        ? 'border-sky-300 bg-sky-50 text-sky-700 hover:bg-sky-600 hover:text-white'
                        : 'border-sky-400/35 bg-sky-500/12 text-sky-300 hover:bg-sky-500/25'}"
                    >
                      Approve
                    </button>
                  {/if}
                  {#if w.status === 'pending' || w.status === 'approved'}
                    <button
                      type="button"
                      onclick={() => openWdrAction(w, 'paid')}
                      class="cursor-pointer rounded-full border px-2.5 py-1 font-mono text-[9.5px] font-bold uppercase tracking-wider transition-all {isLight
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white'
                        : 'border-emerald-400/35 bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/25'}"
                    >
                      Mark Paid
                    </button>
                    <button
                      type="button"
                      onclick={() => openWdrAction(w, 'rejected')}
                      class="cursor-pointer rounded-full border px-2.5 py-1 font-mono text-[9.5px] font-bold uppercase tracking-wider transition-all {isLight
                        ? 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-600 hover:text-white'
                        : 'border-rose-400/35 bg-rose-500/12 text-rose-300 hover:bg-rose-500/25'}"
                    >
                      Reject
                    </button>
                  {:else}
                    <span class="font-mono text-[10px] opacity-40">Closed</span>
                  {/if}
                </div>
              </td>
            </tr>
          {:else}
            <tr>
              <td colspan="8" class="px-6 py-12 text-center text-xs opacity-55">
                {wdrFilter === 'all'
                  ? 'No withdrawal requests yet.'
                  : `No ${wdrFilter} withdrawal requests found.`}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </div>

<!-- TAB 2: SETTINGS -->
{:else if activeSubTab === 'settings'}
  <form onsubmit={saveSettings} class="relative overflow-hidden rounded-2xl border p-4 sm:p-6 {cardCls}">
    <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
    <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>

    <div class="relative z-10 space-y-6">
      <div class="flex flex-wrap items-center justify-between gap-3 border-b pb-4 {isLight ? 'border-zinc-300/70' : 'border-white/10'}">
        <div>
          <h2 class="text-base font-bold tracking-tight">Referral Program Settings</h2>
          <p class="text-xs opacity-60">Control commission rate, minimum payout threshold, and live availability.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          {#if settingsDirty}
            <span class="rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider {isLight ? 'border-rose-300 bg-rose-50 text-rose-700' : 'border-[#fda4af]/35 bg-[#fda4af]/12 text-[#fda4af]'}">
              Unsaved changes
            </span>
          {/if}
          <button
            type="submit"
            disabled={savingSettings || loading}
            class="cursor-pointer rounded-full border px-5 py-1.5 font-mono text-[10.5px] font-bold uppercase tracking-wider transition-all disabled:opacity-50 {primaryBtnCls}"
          >
            {savingSettings ? 'Saving…' : 'Save Settings'}
          </button>
        </div>
      </div>

      <!-- Enabled Toggle -->
      <label class="flex cursor-pointer items-center justify-between gap-4 rounded-2xl border p-4 transition-all {itemCls} {cardHoverCls}">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-sm font-bold tracking-tight">Referral Program Enabled</span>
            <span class="rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider {settings.enabled
              ? (isLight ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300')
              : (isLight ? 'border-zinc-300 bg-zinc-100 text-zinc-600' : 'border-white/15 bg-white/[0.05] text-zinc-400')}">
              {settings.enabled ? 'Active' : 'Paused'}
            </span>
          </div>
          <p class="mt-1 text-xs opacity-60">When disabled, new referral commissions are paused. Users can still withdraw existing balances.</p>
        </div>
        <input
          type="checkbox"
          bind:checked={settings.enabled}
          onchange={() => (settingsDirty = true)}
          class="h-5 w-5 shrink-0 accent-emerald-500"
        />
      </label>

      <!-- Commission & Minimum Withdraw -->
      <div class="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div class="rounded-2xl border p-4 sm:p-5 {itemCls}">
          <label for="ref-commission-pct" class="block font-mono text-[10px] font-bold uppercase tracking-[0.14em] opacity-60">
            Commission Percentage (0% – 90%)
          </label>
          <div class="mt-2.5 flex items-center gap-2">
            <input
              id="ref-commission-pct"
              type="number"
              min="0"
              max="90"
              step="0.5"
              bind:value={settings.commission_percent}
              oninput={() => (settingsDirty = true)}
              class="w-full rounded-xl border px-3.5 py-2.5 font-mono text-base font-bold outline-none {inputCls}"
            />
            <span class="shrink-0 font-mono text-base font-bold opacity-60">%</span>
          </div>
          <div class="mt-3 flex flex-wrap gap-2">
            {#each COMMISSION_PRESETS as preset (preset)}
              <button
                type="button"
                onclick={() => {
                  settings.commission_percent = preset
                  settingsDirty = true
                }}
                class="cursor-pointer rounded-full border px-3.5 py-1 font-mono text-[10.5px] font-bold transition-all {Number(settings.commission_percent) === preset ? activePillCls : pillBtnCls}"
              >
                {preset}%
              </button>
            {/each}
          </div>
        </div>

        <div class="rounded-2xl border p-4 sm:p-5 {itemCls}">
          <label for="ref-min-withdraw" class="block font-mono text-[10px] font-bold uppercase tracking-[0.14em] opacity-60">
            Minimum Withdraw ($)
          </label>
          <div class="mt-2.5 flex items-center gap-2">
            <span class="shrink-0 font-mono text-base font-bold opacity-60">$</span>
            <input
              id="ref-min-withdraw"
              type="number"
              min="1"
              step="1"
              bind:value={settings.min_withdraw}
              oninput={() => (settingsDirty = true)}
              class="w-full rounded-xl border px-3.5 py-2.5 font-mono text-base font-bold outline-none {inputCls}"
            />
          </div>
          <p class="mt-3 text-xs opacity-60">
            Users need at least <strong class="font-mono">${fmtMoney(settings.min_withdraw)}</strong> in available referral balance (or higher if a specific payment method sets a higher minimum).
          </p>
        </div>
      </div>

      <!-- Payout Preview -->
      <div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 {isLight ? 'border-zinc-300/80 bg-zinc-100/80' : 'border-white/10 bg-black/50'}">
        <div class="text-xs opacity-75">
          <span class="font-mono text-[10px] font-bold uppercase tracking-wider opacity-60">Example Payout:</span>
          When an invited friend upgrades to a <strong>${samplePlanPrice}/mo</strong> plan, the referrer earns
          <strong class="font-mono {isLight ? 'text-emerald-700' : 'text-emerald-300'}">${fmtMoney(sampleCommission)}</strong>
          ({settings.commission_percent}%).
        </div>
        {#if settings.updated_at}
          <span class="font-mono text-[10px] opacity-45">Last updated: {fmtDate(settings.updated_at)}</span>
        {/if}
      </div>
    </div>
  </form>

<!-- TAB 3: PAYMENT METHODS -->
{:else if activeSubTab === 'methods'}
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <p class="text-xs opacity-65">
      Configure the payout method cards displayed to users inside <strong>Earn &amp; Withdraw</strong>.
    </p>
    <button
      type="button"
      onclick={openNewMethod}
      class="cursor-pointer rounded-full border px-4 py-1.5 font-mono text-[10.5px] font-bold uppercase tracking-wider transition-all {primaryBtnCls}"
    >
      + Add Payment Method
    </button>
  </div>

  <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
    {#each sortedMethods as m (m.id)}
      <div class="group relative flex flex-col justify-between overflow-hidden rounded-2xl border p-4 transition-all duration-200 sm:p-5 {cardCls} {cardHoverCls}">
        <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
        <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>

        <div class="relative z-10">
          <div class="flex items-start justify-between gap-3">
            <div class="flex min-w-0 items-center gap-3">
              <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border {iconTileCls}">
                <WithdrawIcon name={m.icon_key} cls="h-5 w-5" />
              </span>
              <div class="min-w-0">
                <h3 class="truncate text-sm font-bold tracking-tight">{m.name}</h3>
                {#if m.subtitle}
                  <p class="mt-0.5 truncate text-[11px] opacity-60">{m.subtitle}</p>
                {/if}
              </div>
            </div>

            <button
              type="button"
              onclick={() => toggleMethodEnabled(m)}
              class="shrink-0 cursor-pointer rounded-full border px-2.5 py-1 font-mono text-[9.5px] font-bold uppercase tracking-wider transition-all {m.enabled
                ? (isLight ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300')
                : (isLight ? 'border-zinc-300 bg-zinc-100 text-zinc-600' : 'border-white/15 bg-white/[0.04] text-zinc-400')}"
            >
              {m.enabled ? 'Enabled ●' : 'Disabled'}
            </button>
          </div>

          <div class="mt-4 space-y-1.5 rounded-xl border px-3 py-2.5 text-[11px] {isLight ? 'border-zinc-300/80 bg-white/80' : 'border-white/10 bg-black/45'}">
            <div class="flex items-center justify-between gap-2">
              <span class="opacity-55">Field Label</span>
              <span class="truncate font-medium">{m.field_label}</span>
            </div>
            <div class="flex items-center justify-between gap-2">
              <span class="opacity-55">Minimum</span>
              <span class="font-mono font-bold">Min ${fmtMoney(m.min_amount)}</span>
            </div>
            <div class="flex items-center justify-between gap-2">
              <span class="opacity-55">Sort Order</span>
              <span class="font-mono">{m.sort_order}</span>
            </div>
          </div>
        </div>

        <div class="relative z-10 mt-4 flex items-center justify-end gap-2 border-t pt-3 {isLight ? 'border-zinc-300/70' : 'border-white/10'}">
          <button
            type="button"
            onclick={() => openEditMethod(m)}
            class="cursor-pointer rounded-full border px-3.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-all {pillBtnCls}"
          >
            Edit
          </button>
          <button
            type="button"
            onclick={() => deleteMethod(m)}
            class="cursor-pointer rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-colors {isLight
              ? 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-600 hover:text-white'
              : 'border-rose-400/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'}"
          >
            Delete
          </button>
        </div>
      </div>
    {:else}
      <div class="col-span-full rounded-2xl border border-dashed py-14 text-center text-sm opacity-60 {isLight ? 'border-zinc-300' : 'border-white/15'}">
        No payment methods configured yet. Click <strong>+ Add Payment Method</strong> to create one.
      </div>
    {/each}
  </div>

<!-- TAB 4: INVITED FRIENDS & COMMISSIONS -->
{:else if activeSubTab === 'activity'}
  <div class="space-y-6">
    <!-- (a) Invited Friends Table -->
    <div class="relative overflow-hidden rounded-3xl border {cardCls}">
      <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>

      <div class="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3.5 sm:px-6 sm:py-4 {isLight ? 'border-zinc-300/80 bg-white/55' : 'border-white/10 bg-black/35'}">
        <div>
          <h2 class="text-sm font-bold tracking-tight">Invited Friends</h2>
          <p class="text-[11px] opacity-55">Referrer to friend signups and total commission earned per referral.</p>
        </div>
        <span class="rounded-md border px-2.5 py-0.5 font-mono text-[10px] font-bold {isLight ? 'border-zinc-300 bg-zinc-100 text-zinc-800' : 'border-white/20 bg-black/60 text-zinc-200'}">
          {referrals.length}
        </span>
      </div>

      <div class="relative z-10 overflow-x-auto">
        <table class="w-full min-w-[680px] text-left text-xs">
          <thead class="border-b font-mono text-[10px] uppercase tracking-[0.14em] opacity-60 {isLight ? 'border-zinc-300/70 bg-zinc-100/70' : 'border-white/10 bg-white/[0.03]'}">
            <tr>
              <th class="px-4 py-3 sm:px-6 sm:py-3.5">Referrer</th>
              <th class="px-4 py-3 sm:py-3.5">Friend</th>
              <th class="px-4 py-3 sm:py-3.5">Plan</th>
              <th class="px-4 py-3 sm:py-3.5">Earned</th>
              <th class="px-4 py-3 text-right sm:px-6 sm:py-3.5">Joined</th>
            </tr>
          </thead>
          <tbody class="divide-y {isLight ? 'divide-zinc-200/80' : 'divide-white/[0.06]'}">
            {#each referrals as r (r.id)}
              <tr class="transition-colors {isLight ? 'hover:bg-white/75' : 'hover:bg-white/[0.045]'}">
                <td class="px-4 py-3.5 sm:px-6">
                  <div class="font-semibold">{r.referrer_name || 'Unknown'}</div>
                  <div class="font-mono text-[10.5px] opacity-55">
                    {r.referrer_email || '—'}{#if r.referrer_code} · {r.referrer_code}{/if}
                  </div>
                </td>
                <td class="px-4 py-3.5">
                  <div class="flex items-center gap-2">
                    <span class="opacity-40" aria-hidden="true">→</span>
                    <div>
                      <div class="font-semibold">{r.name}</div>
                      <div class="font-mono text-[10.5px] opacity-55">{r.email}</div>
                    </div>
                  </div>
                </td>
                <td class="px-4 py-3.5">
                  <span class="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider {isLight ? 'border-zinc-300 bg-zinc-100 text-zinc-800' : 'border-white/15 bg-black/60 text-zinc-200'}">
                    {r.plan_name || r.plan_id}
                    {#if r.plan_price > 0}
                      <span class="opacity-60">(${fmtMoney(r.plan_price)})</span>
                    {/if}
                  </span>
                </td>
                <td class="px-4 py-3.5 font-mono font-bold tabular-nums {r.earned_total > 0 ? (isLight ? 'text-emerald-700' : 'text-emerald-300') : 'opacity-50'}">
                  ${fmtMoney(r.earned_total)}
                </td>
                <td class="px-4 py-3.5 text-right font-mono text-[10.5px] opacity-60 sm:px-6 whitespace-nowrap">
                  {fmtDate(r.created_at)}
                </td>
              </tr>
            {:else}
              <tr>
                <td colspan="5" class="px-6 py-10 text-center text-xs opacity-55">No referred signups yet.</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </div>

    <!-- (b) Commission Events Table -->
    <div class="relative overflow-hidden rounded-3xl border {cardCls}">
      <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>

      <div class="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3.5 sm:px-6 sm:py-4 {isLight ? 'border-zinc-300/80 bg-white/55' : 'border-white/10 bg-black/35'}">
        <div>
          <h2 class="text-sm font-bold tracking-tight">Commission Events</h2>
          <p class="text-[11px] opacity-55">Individual plan upgrade commissions credited to referrers.</p>
        </div>
        <span class="rounded-md border px-2.5 py-0.5 font-mono text-[10px] font-bold {isLight ? 'border-zinc-300 bg-zinc-100 text-zinc-800' : 'border-white/20 bg-black/60 text-zinc-200'}">
          {commissions.length}
        </span>
      </div>

      <div class="relative z-10 overflow-x-auto">
        <table class="w-full min-w-[680px] text-left text-xs">
          <thead class="border-b font-mono text-[10px] uppercase tracking-[0.14em] opacity-60 {isLight ? 'border-zinc-300/70 bg-zinc-100/70' : 'border-white/10 bg-white/[0.03]'}">
            <tr>
              <th class="px-4 py-3 sm:px-6 sm:py-3.5">Referrer</th>
              <th class="px-4 py-3 sm:py-3.5">Friend</th>
              <th class="px-4 py-3 sm:py-3.5">Plan $</th>
              <th class="px-4 py-3 sm:py-3.5">Commission %</th>
              <th class="px-4 py-3 sm:py-3.5">Credited $</th>
              <th class="px-4 py-3 text-right sm:px-6 sm:py-3.5">Date</th>
            </tr>
          </thead>
          <tbody class="divide-y {isLight ? 'divide-zinc-200/80' : 'divide-white/[0.06]'}">
            {#each commissions as c (c.id)}
              <tr class="transition-colors {isLight ? 'hover:bg-white/75' : 'hover:bg-white/[0.045]'}">
                <td class="px-4 py-3.5 sm:px-6">
                  <div class="font-semibold">{c.referrer_name || 'Unknown'}</div>
                  <div class="font-mono text-[10.5px] opacity-55">{c.referrer_email || '—'}</div>
                </td>
                <td class="px-4 py-3.5">
                  <div class="font-medium">{c.referred_user_name}</div>
                  <div class="font-mono text-[10.5px] opacity-55">{c.referred_user_email}</div>
                </td>
                <td class="px-4 py-3.5 font-mono tabular-nums whitespace-nowrap">
                  <span class="font-semibold">${fmtMoney(c.plan_amount)}</span>
                  <span class="ml-1 opacity-50">{c.plan_name || c.plan_id}</span>
                </td>
                <td class="px-4 py-3.5 font-mono font-bold tabular-nums">
                  {c.commission_percent}%
                </td>
                <td class="px-4 py-3.5 font-mono font-bold tabular-nums {isLight ? 'text-emerald-700' : 'text-emerald-300'}">
                  +${fmtMoney(c.commission_amount)}
                </td>
                <td class="px-4 py-3.5 text-right font-mono text-[10.5px] opacity-60 sm:px-6 whitespace-nowrap">
                  {fmtDate(c.created_at)}
                </td>
              </tr>
            {:else}
              <tr>
                <td colspan="6" class="px-6 py-10 text-center text-xs opacity-55">No commission events recorded yet.</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </div>
  </div>
{/if}

<!-- WITHDRAWAL ACTION MODAL -->
{#if actionTarget}
  <div class="fixed inset-0 z-[100] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Update withdrawal request">
    <button
      type="button"
      onclick={closeWdrAction}
      aria-label="Close modal"
      class="absolute inset-0 cursor-pointer bg-black/65 backdrop-blur-[2px]"
    ></button>

    <div class="relative z-10 w-full max-w-md overflow-hidden rounded-2xl border p-5 shadow-2xl {isLight
      ? 'border-zinc-300 bg-gradient-to-b from-[#fafafa] via-[#f2f2f4] to-[#e9e9ee] text-zinc-900'
      : 'border-white/15 bg-gradient-to-b from-[#1a1a1d] via-[#101012] to-[#070708] text-zinc-100'}">
      <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
      <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>

      <form onsubmit={confirmWdrAction} class="relative z-10 space-y-4">
        <div class="flex items-start justify-between gap-3">
          <div>
            <span class="font-mono text-[10px] font-bold uppercase tracking-[0.16em] opacity-55">Confirm Payout Action</span>
            <h3 class="mt-0.5 text-base font-bold tracking-tight">
              {#if actionStatus === 'approved'}
                Approve Withdrawal
              {:else if actionStatus === 'paid'}
                Mark Withdrawal Paid
              {:else}
                Reject Withdrawal
              {/if}
            </h3>
          </div>
          <button
            type="button"
            onclick={closeWdrAction}
            aria-label="Close"
            class="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border {pillBtnCls}"
          >✕</button>
        </div>

        <div class="space-y-1.5 rounded-xl border p-3.5 text-xs {itemCls}">
          <div class="flex items-center justify-between gap-2">
            <span class="opacity-60">User</span>
            <span class="font-semibold truncate">{actionTarget.user_name || actionTarget.user_email || 'User'}</span>
          </div>
          <div class="flex items-center justify-between gap-2">
            <span class="opacity-60">Method</span>
            <span class="inline-flex items-center gap-1.5 font-medium">
              <WithdrawIcon name={actionTarget.method_icon} cls="h-3.5 w-3.5" />
              {actionTarget.method_name}
            </span>
          </div>
          <div class="flex items-center justify-between gap-2">
            <span class="opacity-60">Amount</span>
            <span class="font-mono text-sm font-extrabold">${fmtMoney(actionTarget.amount)}</span>
          </div>
          <div class="pt-1 border-t {isLight ? 'border-zinc-200' : 'border-white/10'}">
            <div class="text-[10px] font-mono uppercase tracking-wider opacity-55">Destination</div>
            <div class="mt-0.5 break-all font-mono text-[11px]">{actionTarget.payout_destination}</div>
          </div>
        </div>

        {#if actionStatus === 'rejected'}
          <div class="rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed {isLight
            ? 'border-rose-300 bg-rose-50 text-rose-800'
            : 'border-rose-400/35 bg-rose-500/12 text-rose-200'}">
            <strong>Automatic refund:</strong> Rejecting this request immediately returns
            <strong class="font-mono">${fmtMoney(actionTarget.amount)}</strong> back to the user's available referral balance.
          </div>
        {:else if actionStatus === 'paid'}
          <div class="rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed {isLight
            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
            : 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200'}">
            Confirm you have sent <strong class="font-mono">${fmtMoney(actionTarget.amount)}</strong> to the destination above.
          </div>
        {/if}

        <div>
          <label for="wdr-admin-note" class="mb-1 block font-mono text-[10px] font-bold uppercase tracking-wider opacity-60">
            Admin Note (optional)
          </label>
          <textarea
            id="wdr-admin-note"
            rows="3"
            maxlength="400"
            bind:value={actionNote}
            placeholder={actionStatus === 'paid'
              ? 'e.g. TX ID / payment reference...'
              : actionStatus === 'rejected'
                ? 'e.g. Invalid wallet address, please resubmit.'
                : 'e.g. Verified and queued for payout.'}
            class="w-full resize-none rounded-xl border px-3 py-2 text-xs outline-none {inputCls}"
          ></textarea>
        </div>

        <div class="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onclick={closeWdrAction}
            disabled={updatingWdr}
            class="cursor-pointer rounded-full border px-4 py-1.5 font-mono text-[10.5px] font-bold uppercase tracking-wider disabled:opacity-50 {pillBtnCls}"
          >Cancel</button>
          <button
            type="submit"
            disabled={updatingWdr}
            class="cursor-pointer rounded-full border px-5 py-1.5 font-mono text-[10.5px] font-bold uppercase tracking-wider transition-all disabled:opacity-50 {actionStatus === 'rejected'
              ? 'border-rose-600 bg-rose-600 text-white hover:bg-rose-700'
              : actionStatus === 'paid'
                ? 'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700'
                : primaryBtnCls}"
          >
            {updatingWdr
              ? 'Updating…'
              : actionStatus === 'approved'
                ? 'Confirm Approve'
                : actionStatus === 'paid'
                  ? 'Confirm Paid'
                  : 'Confirm Reject'}
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}

<!-- PAYMENT METHOD ADD / EDIT DRAWER -->
{#if methodDrawerOpen}
  <div class="fixed inset-0 z-[95] flex justify-end" role="dialog" aria-modal="true" aria-label={editingMethodId ? 'Edit Payment Method' : 'Add Payment Method'}>
    <button
      type="button"
      onclick={closeMethodDrawer}
      aria-label="Close payment method editor"
      class="absolute inset-0 cursor-pointer bg-black/65 backdrop-blur-[2px]"
    ></button>

    <aside class="relative z-10 flex h-full w-full max-w-[520px] flex-col overflow-hidden border-l shadow-2xl {isLight
      ? 'border-zinc-300 bg-gradient-to-b from-[#fafafa] via-[#f2f2f4] to-[#e9e9ee] text-zinc-900'
      : 'border-white/15 bg-gradient-to-b from-[#1a1a1d] via-[#101012] to-[#070708] text-zinc-100'}">
      <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
      <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>

      <header class="relative z-10 flex items-center justify-between gap-3 border-b px-4 py-3.5 sm:px-5 sm:py-4 {isLight ? 'border-zinc-300/80 bg-white/80' : 'border-white/10 bg-black/45'}">
        <div class="min-w-0">
          <h2 class="text-base font-bold tracking-tight">{editingMethodId ? 'Edit Payment Method' : 'Add Payment Method'}</h2>
          <p class="text-xs opacity-55">Customize the withdrawal card shown on the user dashboard.</p>
        </div>
        <button
          type="button"
          onclick={closeMethodDrawer}
          aria-label="Close"
          class="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border {pillBtnCls}"
        >✕</button>
      </header>

      <form onsubmit={saveMethod} class="docs-scroll relative z-10 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5 sm:py-5">
        <!-- Name -->
        <div>
          <label for="wm-name" class="mb-1 block font-mono text-[10px] font-bold uppercase tracking-wider opacity-60">Method Name *</label>
          <input
            id="wm-name"
            type="text"
            required
            bind:value={methodForm.name}
            placeholder="e.g. Binance Pay / USDT (TRC20)"
            class="w-full rounded-xl border px-3 py-2.5 text-xs outline-none {inputCls}"
          />
        </div>

        <!-- Icon Selector -->
        <div>
          <label for="wm-icon" class="mb-1 block font-mono text-[10px] font-bold uppercase tracking-wider opacity-60">Icon</label>
          <select
            id="wm-icon"
            bind:value={methodForm.icon_key}
            class="w-full rounded-xl border px-3 py-2.5 text-xs outline-none {inputCls}"
          >
            {#each WITHDRAW_ICON_OPTIONS as opt (opt.value)}
              <option value={opt.value}>{opt.label}</option>
            {/each}
          </select>
          <div class="mt-2 flex flex-wrap gap-1.5">
            {#each WITHDRAW_ICON_OPTIONS as opt (opt.value)}
              <button
                type="button"
                onclick={() => (methodForm.icon_key = opt.value)}
                title={opt.label}
                aria-label="Select icon {opt.label}"
                class="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border transition-all {methodForm.icon_key === opt.value ? activePillCls : itemCls + ' ' + cardHoverCls}"
              >
                <WithdrawIcon name={opt.value} cls="h-4 w-4" />
              </button>
            {/each}
          </div>
        </div>

        <!-- Subtitle -->
        <div>
          <label for="wm-subtitle" class="mb-1 block font-mono text-[10px] font-bold uppercase tracking-wider opacity-60">Subtitle</label>
          <input
            id="wm-subtitle"
            type="text"
            bind:value={methodForm.subtitle}
            placeholder="e.g. Instant crypto transfer · Zero fee"
            class="w-full rounded-xl border px-3 py-2.5 text-xs outline-none {inputCls}"
          />
        </div>

        <!-- Field Label & Placeholder -->
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label for="wm-field-label" class="mb-1 block font-mono text-[10px] font-bold uppercase tracking-wider opacity-60">Field Label</label>
            <input
              id="wm-field-label"
              type="text"
              bind:value={methodForm.field_label}
              placeholder="Binance ID / USDT Address"
              class="w-full rounded-xl border px-3 py-2.5 text-xs outline-none {inputCls}"
            />
          </div>
          <div>
            <label for="wm-field-ph" class="mb-1 block font-mono text-[10px] font-bold uppercase tracking-wider opacity-60">Field Placeholder</label>
            <input
              id="wm-field-ph"
              type="text"
              bind:value={methodForm.field_placeholder}
              placeholder="e.g. TRC20 address or Pay ID"
              class="w-full rounded-xl border px-3 py-2.5 text-xs outline-none {inputCls}"
            />
          </div>
        </div>

        <!-- Min Amount & Sort Order -->
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label for="wm-min" class="mb-1 block font-mono text-[10px] font-bold uppercase tracking-wider opacity-60">Min Amount ($)</label>
            <input
              id="wm-min"
              type="number"
              min="1"
              step="1"
              bind:value={methodForm.min_amount}
              class="w-full rounded-xl border px-3 py-2.5 font-mono text-xs outline-none {inputCls}"
            />
          </div>
          <div>
            <label for="wm-order" class="mb-1 block font-mono text-[10px] font-bold uppercase tracking-wider opacity-60">Sort Order</label>
            <input
              id="wm-order"
              type="number"
              step="1"
              bind:value={methodForm.sort_order}
              class="w-full rounded-xl border px-3 py-2.5 font-mono text-xs outline-none {inputCls}"
            />
          </div>
        </div>

        <!-- Enabled Toggle -->
        <label class="flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-3 {itemCls}">
          <div class="min-w-0">
            <div class="text-xs font-bold">Enabled (Visible to Users)</div>
            <div class="text-[11px] opacity-55">Show this payout card in the user Earn &amp; Withdraw tab.</div>
          </div>
          <input type="checkbox" bind:checked={methodForm.enabled} class="h-4 w-4 shrink-0 accent-emerald-500" />
        </label>

        <!-- Live Card Preview -->
        <div>
          <div class="mb-2 font-mono text-[10px] font-bold uppercase tracking-[0.14em] opacity-60">Live Card Preview</div>
          <div class="relative overflow-hidden rounded-2xl border p-4 {cardCls}">
            <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
            <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>
            <div class="relative z-10">
              <div class="flex items-start justify-between gap-3">
                <div class="flex min-w-0 items-center gap-3">
                  <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {iconTileCls}">
                    <WithdrawIcon name={methodForm.icon_key} cls="h-5 w-5" />
                  </span>
                  <div class="min-w-0">
                    <div class="truncate text-sm font-bold tracking-tight">{methodForm.name || 'Payment Method Name'}</div>
                    <div class="truncate text-[11px] opacity-60">{methodForm.subtitle || 'Fast & secure payout'}</div>
                  </div>
                </div>
                <span class="shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-[9.5px] font-bold {isLight ? 'border-zinc-300 bg-white text-zinc-800' : 'border-white/20 bg-black/55 text-zinc-200'}">
                  Min ${fmtMoney(methodForm.min_amount)}
                </span>
              </div>
              <div class="mt-3 rounded-xl border px-3 py-2 {isLight ? 'border-zinc-300 bg-white/85' : 'border-white/10 bg-black/50'}">
                <div class="font-mono text-[9.5px] font-bold uppercase tracking-wider opacity-55">
                  {methodForm.field_label || 'Wallet / Account / Link'}
                </div>
                <div class="mt-0.5 truncate text-xs opacity-45">
                  {methodForm.field_placeholder || 'Enter payout destination...'}
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Drawer Actions -->
        <div class="flex flex-wrap items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onclick={closeMethodDrawer}
            disabled={savingMethod}
            class="cursor-pointer rounded-full border px-4 py-2 font-mono text-[10.5px] font-bold uppercase tracking-wider disabled:opacity-50 {pillBtnCls}"
          >Cancel</button>
          <button
            type="submit"
            disabled={savingMethod}
            class="cursor-pointer rounded-full border px-5 py-2 font-mono text-[10.5px] font-bold uppercase tracking-wider transition-all disabled:opacity-50 {primaryBtnCls}"
          >
            {savingMethod ? 'Saving…' : editingMethodId ? 'Save Changes' : 'Create Method'}
          </button>
        </div>
      </form>
    </aside>
  </div>
{/if}
