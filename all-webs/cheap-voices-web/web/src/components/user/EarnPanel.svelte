<script lang="ts">
  import { onMount } from 'svelte'
  import {
    apiFetch,
    fmtDate,
    type UserReferralsResponse,
    type WithdrawMethodItem,
    type WithdrawRequestItem,
  } from '../../lib/api'
  import WithdrawIcon from '../WithdrawIcon.svelte'

  let {
    theme = 'dark',
    onNotify,
    onError,
  }: {
    theme?: 'dark' | 'light'
    onNotify?: (msg: string) => void
    onError?: (msg: string) => void
  } = $props()

  const isLight = $derived(theme === 'light')
  const cardCls = $derived(
    isLight
      ? 'border-zinc-300/80 bg-gradient-to-br from-[#f8f8fa] via-[#efefef] to-[#e7e7ec] text-zinc-900 shadow-sm'
      : 'border-white/12 bg-gradient-to-br from-[#202024] via-[#111113] to-[#070708] text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.09)]',
  )
  const heroCls = $derived(
    isLight
      ? 'border-rose-300/75 bg-gradient-to-br from-[#fff5f7] via-[#fbeaf0] to-[#f4dde5] text-zinc-900 shadow-sm'
      : 'border-rose-400/25 bg-gradient-to-br from-[#2a0c16] via-[#15060b] to-[#0b0306] text-rose-50 shadow-[inset_0_1px_0_rgba(255,228,230,0.12),0_12px_32px_rgba(0,0,0,0.45)]',
  )
  const inputCls = $derived(
    isLight
      ? 'border-zinc-300 bg-white text-zinc-900 placeholder:text-zinc-400 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20'
      : 'border-white/15 bg-black/55 text-white placeholder:text-zinc-500 focus:border-rose-400 focus:ring-2 focus:ring-rose-500/25',
  )

  let loading = $state(true)
  let refreshing = $state(false)
  let loadError = $state('')
  let data = $state<UserReferralsResponse | null>(null)

  let inlineNotice = $state('')
  let inlineError = $state('')
  let copiedTarget = $state<'code' | 'link' | ''>('')
  let copyTimer: ReturnType<typeof setTimeout> | null = null

  let selectedMethodId = $state('')
  let amountInput = $state('')
  let destination = $state('')
  let note = $state('')
  let submitting = $state(false)

  type ActivityTab = 'friends' | 'withdrawals' | 'commissions'
  let activityTab = $state<ActivityTab>('friends')

  const activeMethods = $derived.by<WithdrawMethodItem[]>(() => {
    const list = data?.withdraw_methods ?? []
    return list.filter((m) => m.enabled !== false)
  })

  const selectedMethod = $derived.by<WithdrawMethodItem | null>(() => {
    if (!activeMethods.length) return null
    return activeMethods.find((m) => m.id === selectedMethodId) ?? activeMethods[0]
  })

  const inviteLink = $derived.by(() => {
    const code = data?.referral_code || ''
    if (!code) return ''
    const origin = typeof window !== 'undefined' ? window.location.origin : ''
    return `${origin}/signup?ref=${encodeURIComponent(code)}`
  })

  function effectiveMin(method: WithdrawMethodItem | null): number {
    const globalMin = Number(data?.settings?.min_withdraw || 0)
    const methodMin = Number(method?.min_amount || 0)
    return Math.max(globalMin, methodMin)
  }

  function fmtMoney(n?: number | null): string {
    const val = Number(n || 0)
    if (!Number.isFinite(val)) return '0.00'
    return val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  }

  function notifySuccess(msg: string) {
    inlineNotice = msg
    inlineError = ''
    onNotify?.(msg)
  }

  function notifyError(msg: string) {
    inlineError = msg
    inlineNotice = ''
    onError?.(msg)
  }

  async function loadReferrals(isRefresh = false) {
    if (isRefresh) refreshing = true
    else loading = true
    loadError = ''
    try {
      const res = await apiFetch<UserReferralsResponse>('/api/user/referrals')
      data = res
      const enabled = (res.withdraw_methods ?? []).filter((m) => m.enabled !== false)
      if (enabled.length > 0 && !enabled.some((m) => m.id === selectedMethodId)) {
        selectedMethodId = enabled[0].id
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load referral data.'
      loadError = msg
    } finally {
      loading = false
      refreshing = false
    }
  }

  async function copyValue(value: string, target: 'code' | 'link') {
    if (!value) return
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value)
      } else {
        const ta = document.createElement('textarea')
        ta.value = value
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        document.body.removeChild(ta)
      }
      copiedTarget = target
      if (copyTimer) clearTimeout(copyTimer)
      copyTimer = setTimeout(() => {
        if (copiedTarget === target) copiedTarget = ''
      }, 1800)
      notifySuccess(target === 'code' ? 'Referral code copied!' : 'Invite link copied!')
    } catch {
      notifyError('Could not copy to clipboard.')
    }
  }

  function fillMaxAmount() {
    const avail = Number(data?.stats?.available_balance || 0)
    amountInput = avail > 0 ? avail.toFixed(2) : '0.00'
    inlineError = ''
  }

  async function submitWithdrawal(e: Event) {
    e.preventDefault()
    inlineNotice = ''
    inlineError = ''

    const method = selectedMethod
    if (!method) {
      notifyError('No withdrawal method is currently available.')
      return
    }

    const amount = Number(amountInput)
    const minReq = effectiveMin(method)
    const available = Number(data?.stats?.available_balance || 0)
    const dest = destination.trim()

    if (!Number.isFinite(amount) || amount <= 0) {
      notifyError('Please enter a valid withdrawal amount.')
      return
    }
    if (amount < minReq) {
      notifyError(`Minimum withdrawal for ${method.name} is $${fmtMoney(minReq)}.`)
      return
    }
    if (amount > available) {
      notifyError(`Insufficient available balance ($${fmtMoney(available)}).`)
      return
    }
    if (!dest) {
      notifyError(`Please enter your ${method.field_label || 'payout destination'}.`)
      return
    }

    submitting = true
    try {
      const res = await apiFetch<{
        ok: boolean
        withdrawal: WithdrawRequestItem
        balance: UserReferralsResponse['stats']
      }>('/api/user/withdrawals', {
        method: 'POST',
        body: JSON.stringify({
          method_id: method.id,
          amount,
          payout_destination: dest,
          note: note.trim(),
        }),
      })
      if (data && res.balance) {
        data = {
          ...data,
          stats: { ...data.stats, ...res.balance },
        }
      }
      amountInput = ''
      destination = ''
      note = ''
      activityTab = 'withdrawals'
      notifySuccess(`Withdrawal request for $${fmtMoney(amount)} via ${method.name} submitted!`)
      await loadReferrals(true)
    } catch (err) {
      notifyError(err instanceof Error ? err.message : 'Failed to submit withdrawal request.')
    } finally {
      submitting = false
    }
  }

  function statusBadgeCls(status: string): string {
    const s = String(status || '').toLowerCase()
    if (s === 'paid' || s === 'credited' || s === 'completed') {
      return isLight
        ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
        : 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300'
    }
    if (s === 'approved') {
      return isLight
        ? 'border-blue-300 bg-blue-50 text-blue-700'
        : 'border-blue-400/35 bg-blue-500/15 text-blue-300'
    }
    if (s === 'rejected' || s === 'failed') {
      return isLight
        ? 'border-red-300 bg-red-50 text-red-700'
        : 'border-red-400/35 bg-red-500/15 text-red-300'
    }
    return isLight
      ? 'border-amber-300 bg-amber-50 text-amber-800'
      : 'border-amber-400/35 bg-amber-500/15 text-amber-300'
  }

  onMount(() => {
    loadReferrals(false)
    return () => {
      if (copyTimer) clearTimeout(copyTimer)
    }
  })
</script>

<div class="mx-auto flex w-full max-w-6xl flex-col gap-5 sm:gap-6">
  <!-- Header -->
  <div class="flex flex-wrap items-center justify-between gap-3">
    <div class="min-w-0">
      <h1 class="text-xl font-bold tracking-tight sm:text-2xl">Invite &amp; Earn</h1>
      <p class="mt-0.5 text-sm opacity-65">Share your invite link, earn commission on paid plans, and withdraw anytime.</p>
    </div>
    <button
      type="button"
      disabled={loading || refreshing}
      onclick={() => loadReferrals(true)}
      class="inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-all disabled:opacity-50 {isLight
        ? 'border-zinc-300 bg-white text-zinc-800 hover:border-zinc-400 hover:bg-zinc-50'
        : 'border-white/15 bg-white/[0.06] text-zinc-100 hover:border-white/30 hover:bg-white/[0.12]'}"
    >
      <svg
        class="h-3.5 w-3.5 {refreshing ? 'animate-spin' : ''}"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M21 12a9 9 0 1 1-2.64-6.36" />
        <path d="M21 3v6h-6" />
      </svg>
      <span>{refreshing ? 'Refreshing…' : 'Refresh'}</span>
    </button>
  </div>

  {#if inlineNotice}
    <div
      role="status"
      class="flex items-start justify-between gap-3 rounded-2xl border px-4 py-3 text-xs font-medium sm:text-sm {isLight
        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
        : 'border-emerald-400/35 bg-emerald-500/12 text-emerald-200'}"
    >
      <div class="flex min-w-0 items-center gap-2.5">
        <span class="h-2 w-2 shrink-0 rounded-full bg-emerald-400"></span>
        <span class="break-words">{inlineNotice}</span>
      </div>
      <button
        type="button"
        onclick={() => (inlineNotice = '')}
        aria-label="Dismiss notice"
        class="shrink-0 cursor-pointer opacity-70 hover:opacity-100"
      >
        ✕
      </button>
    </div>
  {/if}

  {#if inlineError}
    <div
      role="alert"
      class="flex items-start justify-between gap-3 rounded-2xl border px-4 py-3 text-xs font-medium sm:text-sm {isLight
        ? 'border-red-300 bg-red-50 text-red-800'
        : 'border-red-400/35 bg-red-500/12 text-red-200'}"
    >
      <div class="flex min-w-0 items-center gap-2.5">
        <span class="h-2 w-2 shrink-0 rounded-full bg-red-400"></span>
        <span class="break-words">{inlineError}</span>
      </div>
      <button
        type="button"
        onclick={() => (inlineError = '')}
        aria-label="Dismiss error"
        class="shrink-0 cursor-pointer opacity-70 hover:opacity-100"
      >
        ✕
      </button>
    </div>
  {/if}

  {#if loading && !data}
    <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {#each [1, 2, 3, 4] as _}
        <div class="h-28 animate-pulse rounded-2xl border {cardCls}"></div>
      {/each}
    </div>
    <div class="h-52 animate-pulse rounded-3xl border {cardCls}"></div>
  {:else if loadError && !data}
    <div class="flex flex-col items-center justify-center gap-3 rounded-2xl border p-8 text-center {cardCls}">
      <p class="text-sm font-semibold {isLight ? 'text-red-700' : 'text-red-300'}">{loadError}</p>
      <button
        type="button"
        onclick={() => loadReferrals(false)}
        class="cursor-pointer rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-rose-500"
      >
        Try Again
      </button>
    </div>
  {:else if data}
    <!-- Top Hero / Invite Link Card -->
    <section class="relative overflow-hidden rounded-3xl border p-5 sm:p-6 lg:p-7 {heroCls}">
      <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-45" aria-hidden="true"></div>
      <div
        class="pointer-events-none absolute inset-0 {isLight
          ? 'bg-[radial-gradient(ellipse_70%_75%_at_88%_12%,rgba(255,255,255,0.65),transparent_70%)]'
          : 'bg-[radial-gradient(ellipse_70%_75%_at_88%_12%,rgba(244,63,94,0.2),transparent_70%)]'}"
        aria-hidden="true"
      ></div>

      <div class="relative z-10 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div class="min-w-0 max-w-xl">
          <div class="flex flex-wrap items-center gap-2">
            {#if data.settings.enabled}
              <span
                class="inline-flex items-center gap-2 rounded-full border px-3 py-1 font-mono text-[10.5px] font-bold uppercase tracking-[0.14em] {isLight
                  ? 'border-rose-300 bg-white/90 text-rose-700 shadow-sm'
                  : 'border-rose-400/40 bg-rose-500/20 text-rose-200'}"
              >
                <span class="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                Earn {data.settings.commission_percent}% Commission
              </span>
            {:else}
              <span
                class="inline-flex items-center gap-2 rounded-full border px-3 py-1 font-mono text-[10.5px] font-bold uppercase tracking-[0.14em] {isLight
                  ? 'border-amber-300 bg-amber-50 text-amber-800'
                  : 'border-amber-400/35 bg-amber-500/15 text-amber-200'}"
              >
                <span class="h-1.5 w-1.5 rounded-full bg-amber-400"></span>
                Program Paused
              </span>
            {/if}
            <span
              class="rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] {isLight
                ? 'border-zinc-300/80 bg-white/70 text-zinc-700'
                : 'border-white/15 bg-black/40 text-zinc-300'}"
            >
              Min payout ${fmtMoney(data.settings.min_withdraw)}
            </span>
          </div>

          <h2 class="mt-3 text-lg font-extrabold tracking-tight sm:text-xl lg:text-2xl">
            {#if data.settings.enabled}
              Invite friends &amp; get {data.settings.commission_percent}% on every paid plan
            {:else}
              Referral program is temporarily paused
            {/if}
          </h2>
          <p class="mt-1.5 text-xs leading-relaxed sm:text-sm {isLight ? 'text-zinc-700' : 'text-rose-100/75'}">
            {#if data.settings.enabled}
              Anyone who signs up with your link or code becomes your referral. You earn {data.settings.commission_percent}% automatically whenever they subscribe to a paid plan.
            {:else}
              New commissions are paused right now, but you can still track your invited friends and withdraw your available balance below.
            {/if}
          </p>
        </div>

        <!-- Copy Code + Copy Invite Link -->
        <div class="flex w-full min-w-0 flex-col gap-3 lg:max-w-md">
          <!-- Unique Referral Code Pill -->
          <div class="flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 {isLight ? 'border-rose-300/80 bg-white/85' : 'border-rose-400/25 bg-black/45'}">
            <div class="min-w-0">
              <div class="font-mono text-[9.5px] font-semibold uppercase tracking-[0.16em] opacity-60">Referral Code</div>
              <div class="mt-0.5 font-mono text-sm font-extrabold tracking-[0.12em] sm:text-base {isLight ? 'text-rose-700' : 'text-rose-200'}">
                {data.referral_code}
              </div>
            </div>
            <button
              type="button"
              onclick={() => copyValue(data?.referral_code || '', 'code')}
              class="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-[11px] font-bold transition-all {copiedTarget === 'code'
                ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-300'
                : isLight
                  ? 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100'
                  : 'border-rose-400/35 bg-rose-500/15 text-rose-100 hover:bg-rose-500/25'}"
            >
              {#if copiedTarget === 'code'}
                <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
                <span>Copied!</span>
              {:else}
                <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <rect x="9" y="9" width="13" height="13" rx="2" />
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                </svg>
                <span>Copy Code</span>
              {/if}
            </button>
          </div>

          <!-- Full Invite Link -->
          <div class="flex flex-col gap-2 rounded-2xl border p-2.5 sm:flex-row sm:items-center {isLight ? 'border-rose-300/80 bg-white/85' : 'border-white/15 bg-black/45'}">
            <div class="min-w-0 flex-1 px-1.5">
              <div class="font-mono text-[9.5px] font-semibold uppercase tracking-[0.16em] opacity-55">Full Invite Link</div>
              <div class="mt-0.5 truncate font-mono text-xs {isLight ? 'text-zinc-800' : 'text-zinc-200'}" title={inviteLink}>
                {inviteLink}
              </div>
            </div>
            <button
              type="button"
              onclick={() => copyValue(inviteLink, 'link')}
              class="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition-all {copiedTarget === 'link'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-rose-600 text-white shadow-[0_6px_18px_rgba(225,29,72,0.35)] hover:bg-rose-500'}"
            >
              {#if copiedTarget === 'link'}
                <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
                <span>Copied!</span>
              {:else}
                <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M10 13a5 5 0 0 0 7.07 0l2.12-2.12a5 5 0 1 0-7.07-7.07L10.9 5.03" />
                  <path d="M14 11a5 5 0 0 0-7.07 0l-2.12 2.12a5 5 0 0 0 7.07 7.07l1.22-1.22" />
                </svg>
                <span>Copy Link</span>
              {/if}
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- 4 Responsive KPI Cards -->
    <section class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <div class="rounded-2xl border p-4 sm:p-5 {cardCls}">
        <div class="font-mono text-[10px] font-bold uppercase tracking-[0.16em] opacity-60">Friends Invited</div>
        <div class="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">{data.stats.invited_count}</div>
        <div class="mt-1 text-xs opacity-65">
          {data.stats.paid_conversions} paid conversion{data.stats.paid_conversions === 1 ? '' : 's'}
        </div>
      </div>

      <div class="rounded-2xl border p-4 sm:p-5 {cardCls}">
        <div class="font-mono text-[10px] font-bold uppercase tracking-[0.16em] opacity-60">Total Earned</div>
        <div class="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">${fmtMoney(data.stats.total_earned)}</div>
        <div class="mt-1 text-xs opacity-65">Lifetime referral commissions</div>
      </div>

      <div
        class="relative overflow-hidden rounded-2xl border p-4 sm:p-5 {isLight
          ? 'border-rose-400/75 bg-gradient-to-br from-rose-50 via-white to-rose-100/80 text-zinc-900 shadow-[0_10px_28px_-10px_rgba(225,29,72,0.3)]'
          : 'border-rose-400/45 bg-gradient-to-br from-[#350d1b] via-[#1c070f] to-[#0f0408] text-rose-50 shadow-[inset_0_1px_0_rgba(255,228,230,0.18),0_10px_28px_-10px_rgba(244,63,94,0.4)]'}"
      >
        <div class="font-mono text-[10px] font-bold uppercase tracking-[0.16em] {isLight ? 'text-rose-700' : 'text-rose-300'}">
          Available Balance
        </div>
        <div class="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl {isLight ? 'text-rose-700' : 'text-white'}">
          ${fmtMoney(data.stats.available_balance)}
        </div>
        <div class="mt-1 text-xs {isLight ? 'text-rose-700/80' : 'text-rose-200/75'}">Ready to withdraw now</div>
      </div>

      <div class="rounded-2xl border p-4 sm:p-5 {cardCls}">
        <div class="font-mono text-[10px] font-bold uppercase tracking-[0.16em] opacity-60">Total Paid</div>
        <div class="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">${fmtMoney(data.stats.total_paid)}</div>
        <div class="mt-1 text-xs opacity-65">
          ${fmtMoney(data.stats.pending_withdraw)} pending withdrawal{data.stats.pending_withdraw > 0 ? '' : 's'}
        </div>
      </div>
    </section>

    <!-- Withdraw Earnings Section -->
    <section class="rounded-3xl border p-4 sm:p-6 {cardCls}">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 class="text-base font-bold tracking-tight sm:text-lg">Withdraw Earnings</h2>
          <p class="mt-0.5 text-xs opacity-65">Choose a payout method below and submit your withdrawal request.</p>
        </div>
        <div
          class="rounded-full border px-3 py-1 font-mono text-[11px] font-bold {isLight
            ? 'border-rose-300 bg-rose-50 text-rose-700'
            : 'border-rose-400/35 bg-rose-500/15 text-rose-200'}"
        >
          Balance: ${fmtMoney(data.stats.available_balance)}
        </div>
      </div>

      {#if activeMethods.length === 0}
        <div class="mt-4 rounded-2xl border border-dashed p-6 text-center text-sm opacity-70 {isLight ? 'border-zinc-300 bg-white/50' : 'border-white/15 bg-black/30'}">
          No withdrawal methods are currently enabled. Please check back soon or contact support.
        </div>
      {:else}
        <!-- Dynamic Payment Method Cards -->
        <div class="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {#each activeMethods as m (m.id)}
            {@const isSelected = selectedMethod?.id === m.id}
            {@const minAmt = effectiveMin(m)}
            <button
              type="button"
              onclick={() => {
                selectedMethodId = m.id
                inlineError = ''
              }}
              aria-pressed={isSelected}
              class="group relative flex min-w-0 cursor-pointer flex-col items-start rounded-2xl border p-4 text-left transition-all {isSelected
                ? isLight
                  ? 'border-rose-500 bg-rose-50/90 ring-2 ring-rose-500/25 shadow-[0_8px_22px_-8px_rgba(225,29,72,0.3)]'
                  : 'border-rose-400 bg-rose-500/12 ring-2 ring-rose-500/30 shadow-[0_10px_24px_-8px_rgba(244,63,94,0.38)]'
                : isLight
                  ? 'border-zinc-300/80 bg-white/75 hover:border-rose-300 hover:bg-white'
                  : 'border-white/12 bg-black/35 hover:border-rose-400/40 hover:bg-white/[0.04]'}"
            >
              <div class="flex w-full items-start justify-between gap-2">
                <span
                  class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-colors {isSelected
                    ? isLight
                      ? 'border-rose-400 bg-rose-600 text-white'
                      : 'border-rose-400/60 bg-rose-500/25 text-rose-200'
                    : isLight
                      ? 'border-zinc-200 bg-zinc-100 text-zinc-700 group-hover:text-rose-700'
                      : 'border-white/12 bg-white/[0.06] text-zinc-200 group-hover:text-rose-200'}"
                >
                  <WithdrawIcon name={m.icon_key} cls="h-5 w-5" />
                </span>
                <div class="flex items-center gap-1.5">
                  <span
                    class="rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold {isLight
                      ? 'border-zinc-300 bg-zinc-100 text-zinc-700'
                      : 'border-white/15 bg-black/50 text-zinc-300'}"
                  >
                    Min ${fmtMoney(minAmt)}
                  </span>
                  {#if isSelected}
                    <span class="flex h-5 w-5 items-center justify-center rounded-full bg-rose-500 text-white">
                      <svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M20 6 9 17l-5-5" />
                      </svg>
                    </span>
                  {/if}
                </div>
              </div>
              <div class="mt-3 w-full min-w-0">
                <div class="truncate text-sm font-bold tracking-tight">{m.name}</div>
                {#if m.subtitle}
                  <div class="mt-0.5 line-clamp-2 text-xs opacity-65">{m.subtitle}</div>
                {/if}
              </div>
            </button>
          {/each}
        </div>

        <!-- Inline Withdraw Request Form -->
        {#if selectedMethod}
          <form
            onsubmit={submitWithdrawal}
            class="mt-5 rounded-2xl border p-4 sm:p-5 {isLight
              ? 'border-rose-200/80 bg-white/80'
              : 'border-white/10 bg-black/35'}"
          >
            <div class="mb-4 flex flex-wrap items-center justify-between gap-2 border-b pb-3 {isLight ? 'border-zinc-200' : 'border-white/10'}">
              <div class="flex min-w-0 items-center gap-2.5">
                <span
                  class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border {isLight
                    ? 'border-rose-200 bg-rose-50 text-rose-700'
                    : 'border-rose-400/35 bg-rose-500/15 text-rose-200'}"
                >
                  <WithdrawIcon name={selectedMethod.icon_key} cls="h-4 w-4" />
                </span>
                <div class="min-w-0">
                  <div class="truncate text-xs font-bold sm:text-sm">Withdraw via {selectedMethod.name}</div>
                  <div class="font-mono text-[10px] opacity-60">
                    Min ${fmtMoney(effectiveMin(selectedMethod))} · Available ${fmtMoney(data.stats.available_balance)}
                  </div>
                </div>
              </div>
            </div>

            <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label class="flex flex-col gap-1.5 text-xs font-semibold">
                <span class="opacity-80">Amount (USD)</span>
                <div class="relative flex items-center">
                  <span class="pointer-events-none absolute left-3.5 font-mono text-xs opacity-60">$</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    bind:value={amountInput}
                    placeholder={effectiveMin(selectedMethod).toFixed(2)}
                    class="w-full rounded-xl border py-2.5 pl-7 pr-16 text-sm outline-none transition-all {inputCls}"
                  />
                  <button
                    type="button"
                    onclick={fillMaxAmount}
                    class="absolute right-2 cursor-pointer rounded-lg border px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-colors {isLight
                      ? 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100'
                      : 'border-rose-400/35 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30'}"
                  >
                    Max
                  </button>
                </div>
              </label>

              <label class="flex flex-col gap-1.5 text-xs font-semibold">
                <span class="opacity-80">{selectedMethod.field_label || 'Payout Destination'}</span>
                <input
                  type="text"
                  required
                  bind:value={destination}
                  placeholder={selectedMethod.field_placeholder || 'Enter wallet address, email, or account ID'}
                  class="w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none transition-all {inputCls}"
                />
              </label>
            </div>

            <div class="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
              <label class="flex flex-1 flex-col gap-1.5 text-xs font-semibold">
                <span class="opacity-80">Note <span class="font-normal opacity-60">(optional)</span></span>
                <input
                  type="text"
                  maxlength="400"
                  bind:value={note}
                  placeholder="Optional reference or payout instructions"
                  class="w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none transition-all {inputCls}"
                />
              </label>

              <button
                type="submit"
                disabled={submitting}
                class="inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl bg-rose-600 px-6 py-2.5 text-sm font-bold text-white shadow-[0_8px_22px_rgba(225,29,72,0.35)] transition-all hover:bg-rose-500 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {#if submitting}
                  <svg class="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
                    <path d="M21 12a9 9 0 1 1-6.219-8.56" />
                  </svg>
                  <span>Submitting…</span>
                {:else}
                  <span>Request Withdrawal</span>
                {/if}
              </button>
            </div>
          </form>
        {/if}
      {/if}
    </section>

    <!-- Activity Switcher & Tables -->
    <section class="rounded-3xl border p-4 sm:p-6 {cardCls}">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div
          class="flex max-w-full flex-wrap gap-1.5 rounded-2xl border p-1 {isLight
            ? 'border-zinc-300/80 bg-white/70'
            : 'border-white/10 bg-black/40'}"
        >
          <button
            type="button"
            onclick={() => (activityTab = 'friends')}
            class="cursor-pointer rounded-xl px-3.5 py-1.5 text-xs font-bold transition-all {activityTab === 'friends'
              ? isLight
                ? 'bg-zinc-900 text-white shadow-sm'
                : 'bg-rose-600 text-white shadow-sm'
              : isLight
                ? 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
                : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'}"
          >
            Invited Friends ({data.invited_friends.length})
          </button>
          <button
            type="button"
            onclick={() => (activityTab = 'withdrawals')}
            class="cursor-pointer rounded-xl px-3.5 py-1.5 text-xs font-bold transition-all {activityTab === 'withdrawals'
              ? isLight
                ? 'bg-zinc-900 text-white shadow-sm'
                : 'bg-rose-600 text-white shadow-sm'
              : isLight
                ? 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
                : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'}"
          >
            Withdrawals ({data.withdrawals.length})
          </button>
          <button
            type="button"
            onclick={() => (activityTab = 'commissions')}
            class="cursor-pointer rounded-xl px-3.5 py-1.5 text-xs font-bold transition-all {activityTab === 'commissions'
              ? isLight
                ? 'bg-zinc-900 text-white shadow-sm'
                : 'bg-rose-600 text-white shadow-sm'
              : isLight
                ? 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
                : 'text-zinc-400 hover:bg-white/[0.06] hover:text-white'}"
          >
            Commissions ({data.commissions.length})
          </button>
        </div>
      </div>

      {#if activityTab === 'friends'}
        <div class="mt-4 overflow-x-auto">
          <table class="w-full min-w-[600px] border-collapse text-left text-sm">
            <thead>
              <tr class="border-b font-mono text-[10px] uppercase tracking-[0.14em] opacity-60 {isLight ? 'border-zinc-300' : 'border-white/10'}">
                <th class="px-3 py-2.5">Friend</th>
                <th class="px-3 py-2.5">Joined</th>
                <th class="px-3 py-2.5">Current Plan</th>
                <th class="px-3 py-2.5 text-right">Earned</th>
              </tr>
            </thead>
            <tbody>
              {#if data.invited_friends.length === 0}
                <tr>
                  <td colspan="4" class="px-3 py-10 text-center text-xs opacity-60 sm:text-sm">
                    No friends invited yet. Share your invite link above to start earning!
                  </td>
                </tr>
              {:else}
                {#each data.invited_friends as f (f.id)}
                  <tr class="border-b transition-colors {isLight ? 'border-zinc-200/80 hover:bg-white/60' : 'border-white/[0.06] hover:bg-white/[0.03]'}">
                    <td class="px-3 py-3">
                      <div class="font-semibold">{f.name || 'User'}</div>
                      <div class="font-mono text-[11px] opacity-60">{f.email}</div>
                    </td>
                    <td class="px-3 py-3 font-mono text-xs opacity-75">{fmtDate(f.created_at)}</td>
                    <td class="px-3 py-3">
                      <span
                        class="inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider {f.plan_price > 0
                          ? isLight
                            ? 'border-rose-300 bg-rose-50 text-rose-700'
                            : 'border-rose-400/35 bg-rose-500/15 text-rose-200'
                          : isLight
                            ? 'border-zinc-300 bg-zinc-100 text-zinc-700'
                            : 'border-white/15 bg-white/[0.06] text-zinc-300'}"
                      >
                        {f.plan_name || f.plan_id}
                      </span>
                    </td>
                    <td class="px-3 py-3 text-right font-mono text-xs font-bold {f.earned_total > 0 ? (isLight ? 'text-emerald-700' : 'text-emerald-300') : 'opacity-55'}">
                      ${fmtMoney(f.earned_total)}
                    </td>
                  </tr>
                {/each}
              {/if}
            </tbody>
          </table>
        </div>
      {:else if activityTab === 'withdrawals'}
        <div class="mt-4 overflow-x-auto">
          <table class="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead>
              <tr class="border-b font-mono text-[10px] uppercase tracking-[0.14em] opacity-60 {isLight ? 'border-zinc-300' : 'border-white/10'}">
                <th class="px-3 py-2.5">Method</th>
                <th class="px-3 py-2.5">Amount</th>
                <th class="px-3 py-2.5">Destination</th>
                <th class="px-3 py-2.5">Status</th>
                <th class="px-3 py-2.5">Admin Note</th>
                <th class="px-3 py-2.5 text-right">Date</th>
              </tr>
            </thead>
            <tbody>
              {#if data.withdrawals.length === 0}
                <tr>
                  <td colspan="6" class="px-3 py-10 text-center text-xs opacity-60 sm:text-sm">
                    No withdrawal requests yet.
                  </td>
                </tr>
              {:else}
                {#each data.withdrawals as w (w.id)}
                  <tr class="border-b transition-colors {isLight ? 'border-zinc-200/80 hover:bg-white/60' : 'border-white/[0.06] hover:bg-white/[0.03]'}">
                    <td class="px-3 py-3">
                      <div class="flex items-center gap-2">
                        <span
                          class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border {isLight
                            ? 'border-zinc-200 bg-zinc-100 text-zinc-700'
                            : 'border-white/12 bg-white/[0.06] text-zinc-200'}"
                        >
                          <WithdrawIcon name={w.method_icon} cls="h-3.5 w-3.5" />
                        </span>
                        <span class="font-semibold">{w.method_name}</span>
                      </div>
                    </td>
                    <td class="px-3 py-3 font-mono text-xs font-bold">${fmtMoney(w.amount)}</td>
                    <td class="max-w-[200px] px-3 py-3">
                      <div class="truncate break-all font-mono text-xs opacity-80" title={w.payout_destination}>
                        {w.payout_destination}
                      </div>
                    </td>
                    <td class="px-3 py-3">
                      <span class="inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider {statusBadgeCls(w.status)}">
                        {w.status}
                      </span>
                    </td>
                    <td class="max-w-[180px] px-3 py-3 text-xs opacity-70">
                      <span class="break-words">{w.admin_note || '—'}</span>
                    </td>
                    <td class="px-3 py-3 text-right font-mono text-xs opacity-70">{fmtDate(w.created_at)}</td>
                  </tr>
                {/each}
              {/if}
            </tbody>
          </table>
        </div>
      {:else}
        <div class="mt-4 overflow-x-auto">
          <table class="w-full min-w-[620px] border-collapse text-left text-sm">
            <thead>
              <tr class="border-b font-mono text-[10px] uppercase tracking-[0.14em] opacity-60 {isLight ? 'border-zinc-300' : 'border-white/10'}">
                <th class="px-3 py-2.5">Friend</th>
                <th class="px-3 py-2.5">Plan</th>
                <th class="px-3 py-2.5">Rate</th>
                <th class="px-3 py-2.5">Commission</th>
                <th class="px-3 py-2.5">Status</th>
                <th class="px-3 py-2.5 text-right">Date</th>
              </tr>
            </thead>
            <tbody>
              {#if data.commissions.length === 0}
                <tr>
                  <td colspan="6" class="px-3 py-10 text-center text-xs opacity-60 sm:text-sm">
                    No commissions earned yet. Commissions appear here when invited friends upgrade.
                  </td>
                </tr>
              {:else}
                {#each data.commissions as c (c.id)}
                  <tr class="border-b transition-colors {isLight ? 'border-zinc-200/80 hover:bg-white/60' : 'border-white/[0.06] hover:bg-white/[0.03]'}">
                    <td class="px-3 py-3">
                      <div class="font-semibold">{c.referred_user_name || 'User'}</div>
                      <div class="font-mono text-[11px] opacity-60">{c.referred_user_email}</div>
                    </td>
                    <td class="px-3 py-3">
                      <div class="text-xs font-semibold">{c.plan_name || c.plan_id}</div>
                      <div class="font-mono text-[10px] opacity-60">${fmtMoney(c.plan_amount)}</div>
                    </td>
                    <td class="px-3 py-3 font-mono text-xs">{c.commission_percent}%</td>
                    <td class="px-3 py-3 font-mono text-xs font-bold {isLight ? 'text-emerald-700' : 'text-emerald-300'}">
                      +${fmtMoney(c.commission_amount)}
                    </td>
                    <td class="px-3 py-3">
                      <span class="inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider {statusBadgeCls(c.status)}">
                        {c.status}
                      </span>
                    </td>
                    <td class="px-3 py-3 text-right font-mono text-xs opacity-70">{fmtDate(c.created_at)}</td>
                  </tr>
                {/each}
              {/if}
            </tbody>
          </table>
        </div>
      {/if}
    </section>
  {/if}
</div>
