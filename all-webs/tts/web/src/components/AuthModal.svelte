<script lang="ts">
  import { apiFetch, setStoredToken, type UserProfile } from '../lib/api'

  let {
    open = $bindable(false),
    theme = 'dark',
    onAuthenticated,
  }: {
    open: boolean
    theme: 'dark' | 'light'
    onAuthenticated: (user: UserProfile) => void
  } = $props()

  let mode = $state<'login' | 'register'>('login')
  let name = $state('')
  let email = $state('')
  let password = $state('')
  let loading = $state(false)
  let error = $state('')

  async function handleSubmit(e: Event) {
    e.preventDefault()
    error = ''
    loading = true
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register'
      const res = await apiFetch<{ token: string; user: UserProfile }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(mode === 'login' ? { email, password } : { name, email, password }),
      })
      setStoredToken(res.token)
      onAuthenticated(res.user)
      open = false
      password = ''
    } catch (err) {
      error = err instanceof Error ? err.message : 'Authentication failed.'
    } finally {
      loading = false
    }
  }

  async function quickLogin(demoEmail: string, demoPass: string) {
    mode = 'login'
    email = demoEmail
    password = demoPass
    error = ''
    loading = true
    try {
      const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: demoEmail, password: demoPass }),
      })
      setStoredToken(res.token)
      onAuthenticated(res.user)
      open = false
    } catch (err) {
      error = err instanceof Error ? err.message : 'Login failed.'
    } finally {
      loading = false
    }
  }
</script>

{#if open}
  <div class="fixed inset-0 z-[95] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Sign In">
    <button
      type="button"
      aria-label="Close auth modal"
      onclick={() => (open = false)}
      class="absolute inset-0 bg-black/70 backdrop-blur-sm cursor-pointer"
    ></button>

    <div
      class="relative z-10 w-full max-w-md rounded-3xl border p-6 shadow-2xl sm:p-7 {theme === 'light'
        ? 'border-rose-200 bg-white text-zinc-900'
        : 'border-rose-500/25 bg-[#15050a] text-rose-50'}"
    >
      <div class="flex items-center justify-between">
        <div>
          <h2 class="text-xl font-bold tracking-tight">
            {mode === 'login' ? 'Sign in to SpokenTTS' : 'Create your account'}
          </h2>
          <p class="mt-0.5 text-xs opacity-65">Access your dashboard, API keys, usage &amp; plans</p>
        </div>
        <button
          type="button"
          onclick={() => (open = false)}
          aria-label="Close"
          class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border {theme === 'light'
            ? 'border-zinc-200 hover:bg-rose-50'
            : 'border-white/15 hover:bg-white/10'}"
        >
          ✕
        </button>
      </div>

      <!-- Mode Switcher -->
      <div class="mt-5 grid grid-cols-2 rounded-full border p-1 {theme === 'light' ? 'border-zinc-200 bg-zinc-100' : 'border-white/10 bg-black/40'}">
        <button
          type="button"
          onclick={() => { mode = 'login'; error = '' }}
          class="cursor-pointer rounded-full py-1.5 text-xs font-semibold transition-all {mode === 'login'
            ? 'bg-rose-500 text-white'
            : 'opacity-70 hover:opacity-100'}"
        >
          Sign In
        </button>
        <button
          type="button"
          onclick={() => { mode = 'register'; error = '' }}
          class="cursor-pointer rounded-full py-1.5 text-xs font-semibold transition-all {mode === 'register'
            ? 'bg-rose-500 text-white'
            : 'opacity-70 hover:opacity-100'}"
        >
          Sign Up
        </button>
      </div>

      <form onsubmit={handleSubmit} class="mt-5 flex flex-col gap-3.5">
        {#if error}
          <div class="rounded-xl border border-red-400/40 bg-red-500/15 px-3.5 py-2.5 text-xs text-red-300">
            {error}
          </div>
        {/if}

        {#if mode === 'register'}
          <label class="flex flex-col gap-1 text-xs font-medium">
            <span class="opacity-75">Full Name</span>
            <input
              type="text"
              required
              bind:value={name}
              placeholder="Hasan Ali"
              class="rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-rose-400 {theme === 'light'
                ? 'border-zinc-200 bg-zinc-50 text-zinc-900'
                : 'border-white/12 bg-black/40 text-white'}"
            />
          </label>
        {/if}

        <label class="flex flex-col gap-1 text-xs font-medium">
          <span class="opacity-75">Email</span>
          <input
            type="email"
            required
            bind:value={email}
            placeholder="you@example.com"
            class="rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-rose-400 {theme === 'light'
              ? 'border-zinc-200 bg-zinc-50 text-zinc-900'
              : 'border-white/12 bg-black/40 text-white'}"
          />
        </label>

        <label class="flex flex-col gap-1 text-xs font-medium">
          <span class="opacity-75">Password</span>
          <input
            type="password"
            required
            minlength="6"
            bind:value={password}
            placeholder="••••••••"
            class="rounded-xl border px-3.5 py-2.5 text-sm outline-none focus:border-rose-400 {theme === 'light'
              ? 'border-zinc-200 bg-zinc-50 text-zinc-900'
              : 'border-white/12 bg-black/40 text-white'}"
          />
        </label>

        <button
          type="submit"
          disabled={loading}
          class="mt-1 cursor-pointer rounded-full bg-rose-500 py-2.5 text-sm font-bold text-white shadow-[0_8px_24px_rgba(225,29,72,0.35)] hover:bg-rose-400 disabled:opacity-50"
        >
          {loading ? 'Please wait…' : mode === 'login' ? 'Sign In' : 'Create Account'}
        </button>
      </form>

      <!-- Demo Quick Login Buttons -->
      <div class="mt-5 border-t pt-4 {theme === 'light' ? 'border-zinc-200' : 'border-white/10'}">
        <p class="mb-2.5 text-center text-[11px] font-mono uppercase tracking-wider opacity-60">Quick Demo Access (SQLite)</p>
        <div class="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={loading}
            onclick={() => quickLogin('user@spokentts.com', 'user123')}
            class="cursor-pointer rounded-xl border px-3 py-2 text-xs font-semibold transition-colors {theme === 'light'
              ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
              : 'border-rose-400/30 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20'}"
          >
            User Demo
          </button>
          <button
            type="button"
            disabled={loading}
            onclick={() => quickLogin('admin@spokentts.com', 'admin123')}
            class="cursor-pointer rounded-xl border px-3 py-2 text-xs font-semibold transition-colors {theme === 'light'
              ? 'border-zinc-300 bg-zinc-100 text-zinc-800 hover:bg-zinc-200'
              : 'border-amber-400/30 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'}"
          >
            Admin Demo
          </button>
        </div>
      </div>
    </div>
  </div>
{/if}
