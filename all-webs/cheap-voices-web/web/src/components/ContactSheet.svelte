<script lang="ts">
  import { apiFetch, type UserProfile } from '../lib/api'

  let {
    open = $bindable(false),
    user = null,
    theme = 'dark',
    onRequireLogin,
  }: {
    open: boolean
    user: UserProfile | null
    theme: 'dark' | 'light'
    onRequireLogin?: () => void
  } = $props()

  const DRAFT_KEY = 'cheap_voices_contact_draft'

  let name = $state('')
  let email = $state('')
  let subject = $state('API / Integration Help')
  let message = $state('')
  let sending = $state(false)
  let notice = $state('')
  let error = $state('')
  let draftLoaded = false

  function saveDraft() {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ name, email, subject, message }))
    } catch {}
  }

  function loadDraft() {
    try {
      const raw = localStorage.getItem(DRAFT_KEY)
      if (!raw) return
      const draft = JSON.parse(raw)
      if (draft.name && !name) name = String(draft.name)
      if (draft.email && !email) email = String(draft.email)
      if (draft.subject) subject = String(draft.subject)
      if (draft.message && !message) message = String(draft.message)
    } catch {}
  }

  function clearDraft() {
    try {
      localStorage.removeItem(DRAFT_KEY)
    } catch {}
  }

  $effect(() => {
    if (open) {
      if (!draftLoaded) {
        loadDraft()
        draftLoaded = true
      }
      if (user) {
        if (!name) name = user.name
        if (!email) email = user.email
      }
    }
  })

  // Auto-save draft to localStorage whenever fields change
  $effect(() => {
    if (!draftLoaded) return
    const payload = { name, email, subject, message }
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(payload))
    } catch {}
  })

  async function submit(e: Event) {
    e.preventDefault()
    error = ''
    notice = ''
    saveDraft()

    // Sheet can be opened freely; require login when sending
    if (!user) {
      open = false
      if (onRequireLogin) {
        onRequireLogin()
      } else {
        try { window.location.hash = '#login' } catch {}
      }
      return
    }

    sending = true
    try {
      const res = await apiFetch<{ message: string }>('/api/contact', {
        method: 'POST',
        body: JSON.stringify({ name, email, subject, message, account_id: user.id }),
      })
      notice = res.message || 'Message saved! Our team will reply shortly.'
      message = ''
      clearDraft()
    } catch (err) {
      error = err instanceof Error ? err.message : 'Failed to send message.'
    } finally {
      sending = false
    }
  }
</script>

{#if open}
  <div class="fixed inset-0 z-[90] flex justify-end" role="dialog" aria-modal="true" aria-label="Contact Support">
    <!-- Backdrop -->
    <button
      type="button"
      aria-label="Close contact sheet"
      onclick={() => (open = false)}
      class="absolute inset-0 bg-black/60 backdrop-blur-sm cursor-pointer"
    ></button>

    <!-- Right-Side Sliding Sheet -->
    <aside
      class="relative z-10 flex h-[100dvh] w-full flex-col border-l shadow-2xl transition-transform duration-300 sm:max-w-md {theme === 'light'
        ? 'border-rose-200 bg-white text-zinc-900'
        : 'border-rose-500/25 bg-[#120408] text-rose-50'}"
    >
      <!-- Header -->
      <div class="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-4 sm:px-6 sm:py-5 {theme === 'light' ? 'border-rose-100' : 'border-white/10'}">
        <div class="flex min-w-0 items-center gap-3">
          <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-rose-500/20 border border-rose-400/35 text-rose-300 sm:h-10 sm:w-10">
            <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
            </svg>
          </span>
          <div class="min-w-0">
            <h2 class="text-base font-bold tracking-tight sm:text-lg">Contact Support</h2>
            <p class="truncate text-xs opacity-65">Saved directly to SQLite &amp; visible in Admin</p>
          </div>
        </div>
        <button
          type="button"
          onclick={() => (open = false)}
          aria-label="Close"
          class="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors {theme === 'light'
            ? 'border-zinc-200 hover:bg-rose-50'
            : 'border-white/15 hover:bg-white/10'}"
        >
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M18 6L6 18M6 6l12 12"></path>
          </svg>
        </button>
      </div>

      <!-- Scrollable Body (keeps quick topics + form accessible on mobile landscape) -->
      <div class="flex flex-1 flex-col overflow-y-auto">
        <!-- Quick topics -->
        <div class="flex flex-wrap gap-1.5 px-4 pt-4 sm:gap-2 sm:px-6 sm:pt-5">
          {#each ['API / Integration Help', 'TTS / STT Keys', 'Billing & Plans', 'Voice Cloning'] as topic}
            <button
              type="button"
              onclick={() => (subject = topic)}
              class="cursor-pointer rounded-full border px-3 py-1 text-[11px] font-medium transition-colors {subject === topic
                ? 'border-rose-400 bg-rose-500/20 text-rose-300'
                : theme === 'light'
                  ? 'border-zinc-200 text-zinc-600 hover:border-rose-300'
                  : 'border-white/12 text-zinc-300 hover:border-rose-400/40'}"
            >
              {topic}
            </button>
          {/each}
        </div>

        <!-- Form -->
        <form onsubmit={submit} class="flex flex-1 flex-col gap-3.5 px-4 py-4 sm:gap-4 sm:px-6 sm:py-5">
          {#if user}
            <div
              class="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-[11px] font-mono {theme === 'light'
                ? 'border-rose-200 bg-rose-50/80 text-rose-800'
                : 'border-white/12 bg-black/45 text-zinc-200'}"
            >
              <span class="opacity-65 uppercase tracking-wider">Account ID</span>
              <span class="break-all font-bold text-rose-400">{user.id}</span>
            </div>
          {:else}
            <div
              class="flex items-center gap-2 rounded-xl border px-3.5 py-2 text-[11px] {theme === 'light'
                ? 'border-amber-200 bg-amber-50 text-amber-800'
                : 'border-amber-400/25 bg-amber-500/10 text-amber-200'}"
            >
              <span>Draft auto-saved. Sending will redirect you to Sign In.</span>
            </div>
          {/if}

          {#if notice}
            <div class="rounded-2xl border border-emerald-400/40 bg-emerald-500/15 px-4 py-3 text-xs text-emerald-300">
              {notice}
            </div>
          {/if}
          {#if error}
            <div class="rounded-2xl border border-red-400/40 bg-red-500/15 px-4 py-3 text-xs text-red-300">
              {error}
            </div>
          {/if}

          <label class="flex flex-col gap-1.5 text-xs font-medium">
            <span class="opacity-75">Full Name</span>
            <input
              type="text"
              required
              bind:value={name}
              placeholder="Your name"
              class="rounded-xl border px-3.5 py-2.5 text-base outline-none transition-colors focus:border-rose-400 sm:text-sm {theme === 'light'
                ? 'border-zinc-200 bg-zinc-50 text-zinc-900'
                : 'border-white/12 bg-black/40 text-white'}"
            />
          </label>

          <label class="flex flex-col gap-1.5 text-xs font-medium">
            <span class="opacity-75">Email Address</span>
            <input
              type="email"
              required
              bind:value={email}
              placeholder="you@example.com"
              class="rounded-xl border px-3.5 py-2.5 text-base outline-none transition-colors focus:border-rose-400 sm:text-sm {theme === 'light'
                ? 'border-zinc-200 bg-zinc-50 text-zinc-900'
                : 'border-white/12 bg-black/40 text-white'}"
            />
          </label>

          <label class="flex flex-col gap-1.5 text-xs font-medium">
            <span class="opacity-75">Subject</span>
            <input
              type="text"
              required
              bind:value={subject}
              class="rounded-xl border px-3.5 py-2.5 text-base outline-none transition-colors focus:border-rose-400 sm:text-sm {theme === 'light'
                ? 'border-zinc-200 bg-zinc-50 text-zinc-900'
                : 'border-white/12 bg-black/40 text-white'}"
            />
          </label>

          <label class="flex flex-1 flex-col gap-1.5 text-xs font-medium">
            <span class="opacity-75">Message</span>
            <textarea
              required
              rows="5"
              bind:value={message}
              placeholder="Tell us what you need help with (TTS, STT, API keys, plans, etc.)…"
              class="min-h-[110px] flex-1 resize-none rounded-xl border px-3.5 py-2.5 text-base outline-none transition-colors focus:border-rose-400 sm:min-h-[130px] sm:text-sm {theme === 'light'
                ? 'border-zinc-200 bg-zinc-50 text-zinc-900'
                : 'border-white/12 bg-black/40 text-white'}"
            ></textarea>
          </label>

          <button
            type="submit"
            disabled={sending}
            class="api-unlock-btn mt-1 inline-flex cursor-pointer items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-bold transition-all hover:-translate-y-0.5 active:scale-[0.99] disabled:opacity-50"
          >
            {sending ? 'Sending…' : user ? 'Send Message' : 'Sign In & Send Message'}
          </button>
        </form>
      </div>

      <!-- Footer -->
      <div class="shrink-0 border-t px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-[11px] opacity-60 sm:px-6 sm:py-4 {theme === 'light' ? 'border-rose-100' : 'border-white/10'}">
        Average response time under 2 hours · Priority support for Pro &amp; Enterprise plans.
      </div>
    </aside>
  </div>
{/if}
