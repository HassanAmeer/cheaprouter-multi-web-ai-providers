<script lang="ts">
  import Logo from '../../components/Logo.svelte'
  import { apiFetch, setStoredToken, type UserProfile } from '../../lib/api'

  let {
    theme = 'dark',
    onAuthenticated,
    onBackHome,
  }: {
    theme?: 'dark' | 'light'
    onAuthenticated: (admin: UserProfile) => void
    onBackHome: () => void
  } = $props()

  let email = $state('')
  let password = $state('')
  let showPassword = $state(false)
  let loading = $state(false)
  let error = $state('')

  const isLight = $derived(theme === 'light')

  async function handleAdminLogin(e: Event) {
    e.preventDefault()
    error = ''
    loading = true
    try {
      const res = await apiFetch<{ token: string; user: UserProfile }>(
        '/api/admin/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ email: email.trim(), password }),
        },
        'admin',
      )
      setStoredToken(res.token, 'admin')
      onAuthenticated(res.user)
    } catch (err) {
      error = err instanceof Error ? err.message : 'Admin authentication failed.'
    } finally {
      loading = false
    }
  }

  function fillDemoAdmin() {
    email = 'admin@cheapvoices.com'
    password = 'admin123'
    error = ''
  }
</script>

<div
  class="relative flex min-h-screen w-full items-center justify-center overflow-x-hidden px-4 py-8 sm:px-6 sm:py-10 {isLight
    ? 'bg-[#f4f4f6] text-zinc-900'
    : 'bg-[#050506] text-zinc-100'}"
>
  <!-- Mascot dark felt texture & subtle neutral radial sheen -->
  <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-45" aria-hidden="true"></div>
  <div
    class="pointer-events-none absolute inset-0 {isLight
      ? 'bg-[radial-gradient(ellipse_65%_55%_at_50%_0%,rgba(0,0,0,0.06),transparent_72%)]'
      : 'bg-[radial-gradient(ellipse_65%_55%_at_50%_0%,rgba(255,255,255,0.09),transparent_72%)]'}"
    aria-hidden="true"
  ></div>

  <!-- Subtle architectural grid lines -->
  <div
    class="pointer-events-none absolute inset-0 opacity-20"
    style="background-image: linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px); background-size: 48px 48px;"
    aria-hidden="true"
  ></div>

  <div class="relative z-10 w-full max-w-[440px]">
    <!-- Top Brand + Back -->
    <div class="mb-5 sm:mb-6 flex items-center justify-between gap-3">
      <button type="button" onclick={onBackHome} class="min-w-0 cursor-pointer text-left">
        <span class="sm:hidden"><Logo size="sm" subtitle="Admin Portal" {theme} /></span>
        <span class="hidden sm:inline-flex"><Logo size="md" subtitle="Admin Portal" {theme} /></span>
      </button>
      <button
        type="button"
        onclick={onBackHome}
        class="shrink-0 whitespace-nowrap cursor-pointer rounded-full border px-3 sm:px-3.5 py-1.5 text-xs font-semibold transition-all {isLight
          ? 'border-zinc-300 bg-white hover:bg-zinc-100'
          : 'border-white/15 bg-white/[0.04] text-zinc-300 hover:bg-white/10'}"
      >
        ← Home
      </button>
    </div>

    <!-- Admin Security Card -->
    <div
      class="relative overflow-hidden rounded-3xl sm:rounded-[2rem] border p-5 sm:p-9 backdrop-blur-2xl {isLight
        ? 'border-zinc-300 bg-white/95 shadow-[0_24px_70px_rgba(0,0,0,0.12)]'
        : 'border-white/15 bg-gradient-to-br from-[#202024]/95 via-[#101012]/95 to-[#060607]/95 shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_32px_90px_rgba(0,0,0,0.85)]'}"
    >
      <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-35" aria-hidden="true"></div>

      <div class="relative z-10">
        <!-- Shield Icon + Badge -->
        <div class="flex items-center gap-3">
          <span
            class="flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-2xl border {isLight
              ? 'border-zinc-900 bg-zinc-950 text-white'
              : 'border-white/25 bg-black/80 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]'}"
          >
            <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              <path d="M9 12l2 2 4-4" />
            </svg>
          </span>
          <div class="min-w-0">
            <span class="inline-flex flex-wrap items-center gap-1.5 font-mono text-[9.5px] sm:text-[10px] font-bold uppercase tracking-[0.14em] sm:tracking-[0.2em] text-zinc-400">
              <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400 animate-pulse"></span>
              Isolated Admin Session
            </span>
            <h1 class="text-lg sm:text-xl font-extrabold tracking-tight">Admin Sign In</h1>
          </div>
        </div>

        <p class="mt-3 text-xs leading-relaxed opacity-65">
          Restricted console for managing users, support threads, and platform telemetry. Regular user accounts cannot sign in here.
        </p>

        {#if error}
          <div class="mt-4 break-words rounded-xl border border-rose-400/35 bg-rose-500/12 px-3.5 py-2.5 text-xs font-medium text-rose-300">
            {error}
          </div>
        {/if}

        <form onsubmit={handleAdminLogin} class="mt-5 flex flex-col gap-4">
          <label class="flex flex-col gap-1.5 text-xs font-medium">
            <span class="font-mono text-[10px] uppercase tracking-wider opacity-65">Admin Email</span>
            <input
              type="email"
              required
              bind:value={email}
              placeholder="admin@cheapvoices.com"
              class="w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none transition-all {isLight
                ? 'border-zinc-300 bg-white text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900'
                : 'border-white/15 bg-black/65 text-white placeholder:text-zinc-500 focus:border-white/40'}"
            />
          </label>

          <label class="flex flex-col gap-1.5 text-xs font-medium">
            <span class="font-mono text-[10px] uppercase tracking-wider opacity-65">Password</span>
            <div class="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                bind:value={password}
                placeholder="Enter admin password"
                class="w-full rounded-xl border px-3.5 py-2.5 pr-16 text-sm outline-none transition-all {isLight
                  ? 'border-zinc-300 bg-white text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900'
                  : 'border-white/15 bg-black/65 text-white placeholder:text-zinc-500 focus:border-white/40'}"
              />
              <button
                type="button"
                onclick={() => (showPassword = !showPassword)}
                class="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer font-mono text-[10px] font-bold uppercase opacity-60 hover:opacity-100"
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </label>

          <button
            type="submit"
            disabled={loading}
            class="api-unlock-btn mt-1 w-full cursor-pointer rounded-full px-4 py-3 text-sm font-bold transition-all hover:-translate-y-0.5 active:scale-[0.98] disabled:opacity-60"
          >
            {loading ? 'Verifying...' : 'Sign In to Admin Console →'}
          </button>
        </form>

        <!-- Quick Demo Admin Fill -->
        <div class="mt-5 flex flex-wrap items-center justify-between gap-2 border-t pt-4 text-[11px] {isLight ? 'border-zinc-200' : 'border-white/10'}">
          <span class="min-w-0 break-all sm:break-normal opacity-55">Demo: <code class="font-mono">admin@cheapvoices.com</code></span>
          <button
            type="button"
            onclick={fillDemoAdmin}
            class="shrink-0 whitespace-nowrap cursor-pointer rounded-md border px-2.5 py-1 font-mono text-[10px] font-bold transition-all {isLight
              ? 'border-zinc-300 bg-zinc-100 hover:bg-zinc-200'
              : 'border-white/15 bg-white/[0.06] text-zinc-200 hover:bg-white/12'}"
          >
            Fill Demo
          </button>
        </div>
      </div>
    </div>
  </div>
</div>
