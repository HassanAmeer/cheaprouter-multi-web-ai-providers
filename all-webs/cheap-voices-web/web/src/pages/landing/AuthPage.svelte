<script lang="ts">
  import { onDestroy, onMount } from 'svelte'
  import { apiFetch, REF_CODE_STORAGE_KEY, setStoredToken, type UserProfile } from '../../lib/api'
  import Logo from '../../components/Logo.svelte'

  let {
    theme = 'dark',
    initialMode = 'login',
    onAuthenticated,
    onBackHome,
  }: {
    theme: 'dark' | 'light'
    initialMode?: 'login' | 'register'
    onAuthenticated: (user: UserProfile) => void
    onBackHome: () => void
  } = $props()

  let mode = $state<'login' | 'register'>('login')
  let name = $state('')
  let email = $state('')
  let password = $state('')
  let referralCode = $state('')
  let editingRef = $state(false)
  let loading = $state(false)
  let error = $state('')

  function readSavedRefCode(): string {
    try {
      const fromUrl = (new URLSearchParams(window.location.search).get('ref') || '').trim().toUpperCase()
      if (fromUrl) {
        localStorage.setItem(REF_CODE_STORAGE_KEY, fromUrl)
        return fromUrl
      }
      return (localStorage.getItem(REF_CODE_STORAGE_KEY) || '').trim().toUpperCase()
    } catch {
      return ''
    }
  }

  function clearReferralCode() {
    referralCode = ''
    editingRef = false
    try {
      localStorage.removeItem(REF_CODE_STORAGE_KEY)
    } catch {}
  }

  // Persistent live countdown timer
  const OFFER_DURATION_MS = 14 * 3600 * 1000 + 37 * 60 * 1000 + 42 * 1000
  let remainingSec = $state(Math.floor(OFFER_DURATION_MS / 1000))
  let timerId: ReturnType<typeof setInterval> | null = null

  const hh = $derived(String(Math.floor(remainingSec / 3600)).padStart(2, '0'))
  const mm = $derived(String(Math.floor((remainingSec % 3600) / 60)).padStart(2, '0'))
  const ss = $derived(String(remainingSec % 60).padStart(2, '0'))

  const isLight = $derived(theme === 'light')

  onMount(() => {
    mode = initialMode
    referralCode = readSavedRefCode()
    try {
      const savedEnd = Number(localStorage.getItem('cheap_voices_offer_end') || '0')
      const end = savedEnd > Date.now() ? savedEnd : Date.now() + OFFER_DURATION_MS
      localStorage.setItem('cheap_voices_offer_end', String(end))
      const update = () => {
        remainingSec = Math.max(0, Math.floor((end - Date.now()) / 1000))
      }
      update()
      timerId = setInterval(update, 1000)
    } catch {
      timerId = setInterval(() => {
        if (remainingSec > 0) remainingSec -= 1
      }, 1000)
    }
  })

  onDestroy(() => {
    if (timerId) clearInterval(timerId)
  })

  async function handleSubmit(e: Event) {
    e.preventDefault()
    error = ''
    loading = true
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register'
      const cleanRef = referralCode.trim().toUpperCase()
      const payload =
        mode === 'login'
          ? { email, password }
          : cleanRef
            ? { name, email, password, referral_code: cleanRef }
            : { name, email, password }
      const res = await apiFetch<{ token: string; user: UserProfile }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      if (mode === 'register' && cleanRef) {
        try { localStorage.removeItem(REF_CODE_STORAGE_KEY) } catch {}
      }
      setStoredToken(res.token)
      onAuthenticated(res.user)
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
    } catch (err) {
      error = err instanceof Error ? err.message : 'Login failed.'
    } finally {
      loading = false
    }
  }
</script>

<div
  class="min-h-screen w-full overflow-x-hidden grid grid-cols-1 lg:grid-cols-2 {isLight
    ? 'bg-[#fff5f7] text-zinc-900'
    : 'bg-[#070103] text-rose-50'}"
>
  <!-- ══════════ LEFT 50%: CLEAN LAVA FLOW + BORDERLESS CAPABILITY ITEMS ══════════ -->
  <section
    class="relative flex flex-col justify-between overflow-hidden px-4 py-6 sm:px-10 sm:py-10 lg:px-14 lg:py-11 {isLight
      ? 'bg-gradient-to-br from-[#fce4ea] via-[#fff3f6] to-[#fbd5de] border-b lg:border-b-0 lg:border-r border-rose-200'
      : 'bg-gradient-to-br from-[#2a040e] via-[#120206] to-[#080103] border-b lg:border-b-0 lg:border-r border-rose-400/15'}"
  >
    <!-- Authentic site felt texture & ambient radial ember -->
    <div class="gv-card-felt pointer-events-none absolute inset-0" aria-hidden="true"></div>
    <div class="gv-card-glow pointer-events-none absolute inset-0" aria-hidden="true"></div>

    <!-- Original Molten LAVA / Lightning Cracks (matching App.svelte fractal displacement) -->
    <svg
      class="api-lava-veins pointer-events-none absolute inset-0 h-full w-full"
      viewBox="0 0 760 940"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <filter id="authLavaCrack" x="-20%" y="-20%" width="140%" height="140%">
          <feTurbulence type="fractalNoise" baseFrequency="0.022 0.038" numOctaves="4" seed="7" result="noise" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale="26" xChannelSelector="R" yChannelSelector="G" result="displaced" />
          <feGaussianBlur in="displaced" stdDeviation="4.5" result="glowWide" />
          <feGaussianBlur in="displaced" stdDeviation="1.4" result="glowTight" />
          <feMerge>
            <feMergeNode in="glowWide" />
            <feMergeNode in="glowTight" />
            <feMergeNode in="displaced" />
          </feMerge>
        </filter>
        <radialGradient id="authEmberLeft" cx="0.22" cy="0.32" r="0.46">
          <stop offset="0%" stop-color="#dc2626" stop-opacity={isLight ? '0.18' : '0.34'} />
          <stop offset="55%" stop-color="#7f1d1d" stop-opacity={isLight ? '0.07' : '0.14'} />
          <stop offset="100%" stop-color="#000000" stop-opacity="0" />
        </radialGradient>
        <radialGradient id="authEmberRight" cx="0.8" cy="0.58" r="0.44">
          <stop offset="0%" stop-color="#dc2626" stop-opacity={isLight ? '0.15' : '0.3'} />
          <stop offset="55%" stop-color="#7f1d1d" stop-opacity={isLight ? '0.06' : '0.12'} />
          <stop offset="100%" stop-color="#000000" stop-opacity="0" />
        </radialGradient>
        <linearGradient id="authLavaGradLeft" x1="1" y1="0.5" x2="0" y2="0.25">
          <stop offset="0%" stop-color="#ef4444" stop-opacity="1" />
          <stop offset="34%" stop-color="#dc2626" stop-opacity="0.92" />
          <stop offset="72%" stop-color="#991b1b" stop-opacity="0.52" />
          <stop offset="100%" stop-color="#450a0a" stop-opacity="0" />
        </linearGradient>
        <linearGradient id="authLavaGradRight" x1="0" y1="0.5" x2="1" y2="0.25">
          <stop offset="0%" stop-color="#ef4444" stop-opacity="1" />
          <stop offset="34%" stop-color="#dc2626" stop-opacity="0.92" />
          <stop offset="72%" stop-color="#991b1b" stop-opacity="0.52" />
          <stop offset="100%" stop-color="#450a0a" stop-opacity="0" />
        </linearGradient>
        <linearGradient id="authLavaGradDown" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ef4444" stop-opacity="0.95" />
          <stop offset="48%" stop-color="#b91c1c" stop-opacity="0.68" />
          <stop offset="100%" stop-color="#450a0a" stop-opacity="0" />
        </linearGradient>
        <linearGradient id="authLavaGradUp" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0%" stop-color="#ef4444" stop-opacity="0.92" />
          <stop offset="52%" stop-color="#991b1b" stop-opacity="0.56" />
          <stop offset="100%" stop-color="#450a0a" stop-opacity="0" />
        </linearGradient>
      </defs>

      <!-- Ambient crimson ember clouds -->
      <rect x="0" y="0" width="760" height="940" fill="url(#authEmberLeft)" />
      <rect x="0" y="0" width="760" height="940" fill="url(#authEmberRight)" />

      <g filter="url(#authLavaCrack)" stroke-linecap="round" stroke-linejoin="round" opacity={isLight ? '0.45' : '0.9'}>
        <!-- ── TOP LEFT BURST (connected from shifted top-left hub 230,260) ── -->
        <path d="M230 260 L178 175 L120 125 L62 68 L12 18 L-24 -12" stroke="url(#authLavaGradLeft)" stroke-width="4.2" />
        <path d="M230 260 L178 175 L120 125 L62 68 L12 18 L-24 -12" stroke="#090204" stroke-width="1.8" stroke-dasharray="14 26" class="api-lava-flow" opacity="0.72" />
        <path d="M178 175 L148 92 L106 32 L78 -14" stroke="url(#authLavaGradLeft)" stroke-width="1.9" opacity="0.86" />
        <path d="M120 125 L68 152 L16 158 L-24 142" stroke="url(#authLavaGradLeft)" stroke-width="1.7" opacity="0.76" />

        <!-- ── TOP RIGHT BURST (connected from shifted top-left hub 230,260) ── -->
        <path d="M230 260 L375 232 L525 198 L582 155 L642 110 L702 62 L752 18 L790 -14" stroke="url(#authLavaGradRight)" stroke-width="4.2" />
        <path d="M230 260 L375 232 L525 198 L582 155 L642 110 L702 62 L752 18 L790 -14" stroke="#090204" stroke-width="1.8" stroke-dasharray="14 26" class="api-lava-flow-rev" opacity="0.72" />
        <path d="M582 155 L616 82 L662 30 L696 -10" stroke="url(#authLavaGradRight)" stroke-width="1.9" opacity="0.86" />
        <path d="M642 110 L696 142 L748 154 L792 138" stroke="url(#authLavaGradRight)" stroke-width="1.7" opacity="0.76" />

        <!-- ── TOP CENTER FISSURE (connected from shifted top-left hub 230,260) ── -->
        <path d="M230 260 L262 178 L312 108 L348 46 L366 -14" stroke="url(#authLavaGradUp)" stroke-width="3.2" opacity="0.82" />
        <path d="M230 260 L262 178 L312 108 L348 46 L366 -14" stroke="#090204" stroke-width="1.6" stroke-dasharray="14 26" class="api-lava-flow-slow" opacity="0.72" />

        <!-- ── LEFT LOWER BURST (connected from shifted top-left hub 230,260) ── -->
        <path d="M230 260 L198 415 L162 565 L122 628 L72 708 L26 806 L-18 908" stroke="url(#authLavaGradLeft)" stroke-width="4" />
        <path d="M230 260 L198 415 L162 565 L122 628 L72 708 L26 806 L-18 908" stroke="#090204" stroke-width="1.8" stroke-dasharray="14 26" class="api-lava-flow-slow" opacity="0.72" />
        <path d="M122 628 L64 618 L12 640 L-26 632" stroke="url(#authLavaGradLeft)" stroke-width="1.8" opacity="0.74" />
        <path d="M72 708 L112 790 L94 872 L118 954" stroke="url(#authLavaGradDown)" stroke-width="2.4" />
        <path d="M72 708 L112 790 L94 872 L118 954" stroke="#dc2626" stroke-width="1.5" stroke-dasharray="12 28" class="api-lava-flow" opacity="0.88" />
      </g>
    </svg>

    <!-- Top Brand Row -->
    <div class="relative z-10 flex items-center justify-between gap-2 sm:gap-4">
      <button type="button" onclick={onBackHome} class="min-w-0 cursor-pointer text-left transition-opacity hover:opacity-90">
        <span class="sm:hidden"><Logo size="sm" subtitle="Voice AI Studio" {theme} /></span>
        <span class="hidden sm:inline-flex"><Logo size="md" subtitle="Voice AI Studio" {theme} /></span>
      </button>
      <button
        type="button"
        onclick={onBackHome}
        class="shrink-0 whitespace-nowrap cursor-pointer rounded-full border px-3 sm:px-4 py-1.5 text-xs font-medium backdrop-blur-md transition-all {isLight
          ? 'border-rose-300 bg-white/80 text-zinc-800 hover:bg-white'
          : 'border-rose-300/25 bg-black/30 text-rose-100 hover:border-rose-300/60 hover:bg-rose-500/15'}"
      >
        ← Studio
      </button>
    </div>

    <!-- Centered Hero Heading near the top -->
    <div class="relative z-10 mx-auto mt-5 mb-2 w-full max-w-[520px] text-center">
      <p class="text-[10px] font-mono font-semibold uppercase tracking-[0.24em] text-rose-400">
        Cheap Voices Engine
      </p>
      <h1 class="mt-2 text-[28px] font-extrabold tracking-tight leading-[1.12] sm:text-[38px] {isLight ? 'text-zinc-900' : 'text-white'}">
        Speak, Clone &amp;
        <span class="bg-gradient-to-r from-rose-300 via-pink-200 to-rose-400 bg-clip-text text-transparent">
          Stream Live.
        </span>
      </h1>
    </div>

    <!-- Centerpiece: Sleek Transparent Feature List centered beneath hero -->
    <div class="relative z-10 my-4 mx-auto w-full max-w-[440px]">

      <!-- Borderless Vertical Icon + Title/Subtitle List (Stepped subtly down-right, NO card boxes) -->
      <div class="relative flex flex-col gap-4 pl-2 text-left">
        <!-- Subtle vertical pulsing rail connecting list icons -->
        <div
          class="pointer-events-none absolute left-[29px] top-6 bottom-6 w-px bg-gradient-to-b from-rose-400/55 via-pink-400/45 to-rose-400/15"
          aria-hidden="true"
        ></div>

        <!-- 1. TTS -->
        <div class="relative flex items-center gap-4">
          <span class="relative z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-full border {isLight
            ? 'border-rose-400/70 text-rose-600'
            : 'border-rose-400/55 text-rose-300 shadow-[0_0_18px_rgba(244,63,94,0.28)]'} backdrop-blur-sm">
            <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" y1="19" x2="12" y2="23" />
              <line x1="8" y1="23" x2="16" y2="23" />
            </svg>
          </span>
          <div class="min-w-0">
            <h3 class="text-[15px] font-extrabold tracking-tight {isLight ? 'text-zinc-900' : 'text-white'}">TTS</h3>
            <p class="text-xs leading-snug {isLight ? 'text-zinc-700' : 'text-rose-100/80'}">Text to Speech</p>
          </div>
        </div>

        <!-- 2. STT -->
        <div class="relative flex items-center gap-4 sm:pl-4">
          <span class="relative z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-full border {isLight
            ? 'border-pink-400/70 text-pink-600'
            : 'border-pink-400/55 text-pink-300 shadow-[0_0_18px_rgba(244,114,182,0.28)]'} backdrop-blur-sm">
            <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">
              <path d="M4 12v0M8 7v10M12 3v18M16 7v10M20 12v0" />
            </svg>
          </span>
          <div class="min-w-0">
            <h3 class="text-[15px] font-extrabold tracking-tight {isLight ? 'text-zinc-900' : 'text-white'}">STT</h3>
            <p class="text-xs leading-snug {isLight ? 'text-zinc-700' : 'text-rose-100/80'}">Speech to Text</p>
          </div>
        </div>

        <!-- 3. Clone -->
        <div class="relative flex items-center gap-4 sm:pl-8">
          <span class="relative z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-full border {isLight
            ? 'border-rose-400/70 text-rose-600'
            : 'border-rose-400/55 text-rose-300 shadow-[0_0_18px_rgba(244,63,94,0.28)]'} backdrop-blur-sm">
            <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
              <circle cx="8.5" cy="7" r="4" />
              <line x1="20" y1="8" x2="20" y2="14" />
              <line x1="23" y1="11" x2="17" y2="11" />
            </svg>
          </span>
          <div class="min-w-0">
            <h3 class="text-[15px] font-extrabold tracking-tight {isLight ? 'text-zinc-900' : 'text-white'}">Clone</h3>
            <p class="text-xs leading-snug {isLight ? 'text-zinc-700' : 'text-rose-100/80'}">You can clone any voice</p>
          </div>
        </div>

        <!-- 4. Stream -->
        <div class="relative flex items-center gap-4 sm:pl-12">
          <span class="relative z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-full border {isLight
            ? 'border-pink-400/70 text-pink-600'
            : 'border-pink-400/55 text-pink-300 shadow-[0_0_18px_rgba(244,114,182,0.28)]'} backdrop-blur-sm">
            <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
              <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
            </svg>
          </span>
          <div class="min-w-0">
            <h3 class="text-[15px] font-extrabold tracking-tight {isLight ? 'text-zinc-900' : 'text-white'}">Stream</h3>
            <p class="text-xs leading-snug {isLight ? 'text-zinc-700' : 'text-rose-100/80'}">Real-time low latency</p>
          </div>
        </div>

        <!-- 5. API -->
        <div class="relative flex items-center gap-4 sm:pl-16">
          <span class="relative z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-full border {isLight
            ? 'border-rose-400 text-rose-600'
            : 'border-rose-300/75 text-rose-200 shadow-[0_0_24px_rgba(244,63,94,0.4)]'} backdrop-blur-sm">
            <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="16 18 22 12 16 6" />
              <polyline points="8 6 2 12 8 18" />
              <line x1="14" y1="4" x2="10" y2="20" />
            </svg>
          </span>
          <div class="min-w-0">
            <h3 class="text-[15px] font-extrabold tracking-tight {isLight ? 'text-zinc-900' : 'text-white'}">API</h3>
            <p class="text-xs leading-snug {isLight ? 'text-zinc-700' : 'text-rose-100/80'}">API Supported · REST &amp; live streaming</p>
          </div>
        </div>
      </div>

      <!-- Animated Background-Style Vector Ecosystem (Laptop · Mobile · AI Bot with live internal animations & flowing data streams) -->
      <div class="mt-6 pt-4 border-t text-center {isLight ? 'border-rose-300/45' : 'border-rose-300/15'}">
        <p class="auth-shimmer-text text-[10px] sm:text-[11px] font-mono font-bold uppercase tracking-[0.18em] sm:tracking-[0.24em]">
          You can use in your project
        </p>

        <svg
          class="mx-auto mt-2.5 h-auto aspect-[560/156] w-full max-w-[490px] overflow-hidden"
          viewBox="0 0 560 156"
          fill="none"
          aria-label="Animated vector illustration of Laptop, Mobile and AI Bot connected via live data streams"
        >
          <defs>
            <linearGradient id="vecLineGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stop-color="#fb7185" stop-opacity="0.2" />
              <stop offset="50%" stop-color="#fda4af" stop-opacity="0.9" />
              <stop offset="100%" stop-color="#f43f5e" stop-opacity="0.2" />
            </linearGradient>
            <radialGradient id="vecGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stop-color="#fb7185" stop-opacity={isLight ? '0.16' : '0.22'} />
              <stop offset="100%" stop-color="#fb7185" stop-opacity="0" />
            </radialGradient>
            <filter id="vecSoftGlow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="2.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          <!-- Subtle ambient radial halos behind each vector blueprint -->
          <ellipse cx="96" cy="82" rx="72" ry="48" fill="url(#vecGlow)" />
          <ellipse cx="280" cy="82" rx="58" ry="52" fill="url(#vecGlow)" />
          <ellipse cx="464" cy="82" rx="72" ry="50" fill="url(#vecGlow)" />

          <!-- Subtle background dashed horizon rail -->
          <path d="M18 128 H542" stroke="#fb7185" stroke-opacity="0.14" stroke-width="1" stroke-dasharray="3 7" />

          <!-- Flowing Bezier Data Streams connecting Laptop <-> Mobile <-> AI Bot -->
          <path id="streamLM" d="M160 66 C194 42, 214 42, 244 64" stroke="url(#vecLineGrad)" stroke-width="1.25" stroke-dasharray="4 6" class="api-dash-flow" />
          <path id="streamML" d="M244 98 C214 120, 194 120, 160 96" stroke="#f472b6" stroke-opacity="0.4" stroke-width="1.15" stroke-dasharray="3 7" class="api-dash-flow-rev" />

          <path id="streamMR" d="M316 64 C346 42, 366 42, 404 66" stroke="url(#vecLineGrad)" stroke-width="1.25" stroke-dasharray="4 6" class="api-dash-flow" />
          <path id="streamRM" d="M404 96 C366 120, 346 120, 316 98" stroke="#f472b6" stroke-opacity="0.4" stroke-width="1.15" stroke-dasharray="3 7" class="api-dash-flow-rev" />

          <!-- Long overhead sync arc linking Laptop directly to AI Bot -->
          <path id="streamArc" d="M96 34 C205 -6, 355 -6, 464 34" stroke="#fb7185" stroke-opacity="0.28" stroke-width="1.1" stroke-dasharray="4 8" class="api-dash-flow" />

          <!-- Travelling glowing signal packets moving along the exact streams -->
          <g filter="url(#vecSoftGlow)">
            <circle r="3" fill="#fff1f2">
              <animateMotion dur="2.6s" repeatCount="indefinite" path="M160 66 C194 42, 214 42, 244 64" />
            </circle>
            <circle r="2.6" fill="#f9a8d4">
              <animateMotion dur="3.1s" repeatCount="indefinite" path="M244 98 C214 120, 194 120, 160 96" />
            </circle>
            <circle r="3" fill="#fff1f2">
              <animateMotion dur="2.4s" begin="0.6s" repeatCount="indefinite" path="M316 64 C346 42, 366 42, 404 66" />
            </circle>
            <circle r="2.6" fill="#f9a8d4">
              <animateMotion dur="3s" begin="0.4s" repeatCount="indefinite" path="M404 96 C366 120, 346 120, 316 98" />
            </circle>
            <circle r="2.2" fill="#fda4af">
              <animateMotion dur="4.2s" repeatCount="indefinite" path="M96 34 C205 -6, 355 -6, 464 34" />
            </circle>
          </g>

          <!-- ═══ 1. LAPTOP VECTOR BLUEPRINT (animated floating + live voice bars on screen) ═══ -->
          <g class="vec-float-a">
            <!-- Outer blueprint corner ticks -->
            <path d="M26 48 V40 H34 M166 48 V40 H158" stroke="#fb7185" stroke-opacity="0.38" stroke-width="1" />
            <!-- Screen bezel (fine wireframe) -->
            <rect x="38" y="42" width="116" height="68" rx="6" stroke={isLight ? '#be123c' : '#fda4af'} stroke-opacity="0.82" stroke-width="1.4" fill={isLight ? 'rgba(255,241,242,0.35)' : 'rgba(251,113,133,0.06)'} />
            <!-- Inner screen window -->
            <rect x="44" y="48" width="104" height="56" rx="3" stroke="#fb7185" stroke-opacity="0.3" stroke-width="0.9" />
            <!-- Tiny camera dot -->
            <circle cx="96" cy="45" r="1.2" fill="#fb7185" opacity="0.7" />
            <!-- Live scrolling code / API lines -->
            <rect x="52" y="56" width="38" height="2.4" rx="1.2" fill="#fda4af" opacity="0.72" />
            <rect x="52" y="62" width="54" height="2" rx="1" fill="#fb7185" opacity="0.38" />
            <rect x="52" y="67" width="30" height="2" rx="1" fill="#f472b6" opacity="0.48" />
            <!-- Animated live waveform equalizer inside laptop screen -->
            <g transform="translate(52, 80)">
              <rect x="0" y="6" width="3" height="10" rx="1.5" fill="#fb7185" class="vec-eq vec-eq-1" />
              <rect x="8" y="2" width="3" height="16" rx="1.5" fill="#fda4af" class="vec-eq vec-eq-2" />
              <rect x="16" y="4" width="3" height="12" rx="1.5" fill="#f472b6" class="vec-eq vec-eq-3" />
              <rect x="24" y="0" width="3" height="19" rx="1.5" fill="#fda4af" class="vec-eq vec-eq-4" />
              <rect x="32" y="5" width="3" height="11" rx="1.5" fill="#fb7185" class="vec-eq vec-eq-2" />
              <rect x="40" y="2" width="3" height="15" rx="1.5" fill="#f472b6" class="vec-eq vec-eq-1" />
              <rect x="48" y="6" width="3" height="9" rx="1.5" fill="#fda4af" class="vec-eq vec-eq-3" />
              <rect x="56" y="3" width="3" height="14" rx="1.5" fill="#fb7185" class="vec-eq vec-eq-4" />
              <rect x="64" y="7" width="3" height="8" rx="1.5" fill="#f472b6" class="vec-eq vec-eq-2" />
              <rect x="72" y="4" width="3" height="13" rx="1.5" fill="#fda4af" class="vec-eq vec-eq-1" />
              <rect x="80" y="7" width="3" height="7" rx="1.5" fill="#fb7185" class="vec-eq vec-eq-3" />
            </g>
            <!-- Laptop base deck -->
            <path d="M24 110 H168 L161 119 C159.5 120.8 157.5 121.5 155 121.5 H37 C34.5 121.5 32.5 120.8 31 119 Z" stroke={isLight ? '#be123c' : '#fda4af'} stroke-opacity="0.82" stroke-width="1.4" fill={isLight ? 'rgba(255,241,242,0.4)' : 'rgba(251,113,133,0.08)'} />
            <line x1="82" y1="115" x2="110" y2="115" stroke="#fda4af" stroke-opacity="0.55" stroke-width="1.5" stroke-linecap="round" />
            <!-- Node anchor dot -->
            <circle cx="160" cy="66" r="2.8" fill="#fb7185" class="api-node-pulse" />
          </g>

          <!-- ═══ 2. MOBILE VECTOR BLUEPRINT (animated floating + live voice bars) ═══ -->
          <g class="vec-float-b">
            <!-- Outer pulsing signal rings behind phone -->
            <circle cx="280" cy="80" r="38" stroke="#fb7185" stroke-opacity="0.16" stroke-width="1" stroke-dasharray="3 6" class="vec-spin-slow" />
            <!-- Phone body wireframe -->
            <rect x="252" y="34" width="56" height="92" rx="10" stroke={isLight ? '#db2777' : '#f9a8d4'} stroke-opacity="0.86" stroke-width="1.4" fill={isLight ? 'rgba(255,241,242,0.38)' : 'rgba(244,114,182,0.07)'} />
            <!-- Notch -->
            <rect x="271" y="39" width="18" height="3" rx="1.5" fill="#f9a8d4" opacity="0.65" />
            <!-- Screen viewport -->
            <rect x="257" y="45" width="46" height="71" rx="5" stroke="#f9a8d4" stroke-opacity="0.28" stroke-width="0.9" />
            <!-- Live voice ring pulse inside mobile -->
            <circle cx="280" cy="64" r="9" stroke="#f472b6" stroke-opacity="0.55" stroke-width="1.1" class="api-node-pulse" />
            <circle cx="280" cy="64" r="4" fill="#fda4af" opacity="0.9" />
            <!-- Animated live sound bars inside mobile -->
            <g transform="translate(263, 86)">
              <rect x="0" y="6" width="3" height="9" rx="1.5" fill="#fb7185" class="vec-eq vec-eq-3" />
              <rect x="7" y="2" width="3" height="17" rx="1.5" fill="#f9a8d4" class="vec-eq vec-eq-1" />
              <rect x="14" y="0" width="3" height="21" rx="1.5" fill="#fda4af" class="vec-eq vec-eq-4" />
              <rect x="21" y="3" width="3" height="15" rx="1.5" fill="#f9a8d4" class="vec-eq vec-eq-2" />
              <rect x="28" y="6" width="3" height="9" rx="1.5" fill="#fb7185" class="vec-eq vec-eq-1" />
            </g>
            <!-- Home bar -->
            <rect x="271" y="120" width="18" height="2.2" rx="1.1" fill="#f9a8d4" opacity="0.58" />
            <!-- Anchor dots -->
            <circle cx="244" cy="64" r="2.6" fill="#f9a8d4" class="api-node-pulse-delay" />
            <circle cx="316" cy="64" r="2.6" fill="#f9a8d4" class="api-node-pulse" />
          </g>

          <!-- ═══ 3. AI BOT / NEURAL VECTOR BLUEPRINT (animated floating + pulsing neural arcs + blinking visor) ═══ -->
          <g class="vec-float-c">
            <!-- Radiating neural arcs (NO heavy box or hexagon) -->
            <path d="M402 80 C392 66, 392 94, 402 80" stroke="#fb7185" stroke-opacity="0.2" stroke-width="1" />
            <circle cx="464" cy="80" r="46" stroke="#fb7185" stroke-opacity="0.16" stroke-width="1" stroke-dasharray="4 7" class="vec-spin-rev" />
            <!-- Direct neural spokes radiating out -->
            <line x1="464" y1="36" x2="464" y2="23" stroke="#fb7185" stroke-opacity="0.55" stroke-width="1.2" />
            <circle cx="464" cy="20" r="3" fill="#f43f5e" class="api-node-pulse" />
            <line x1="504" y1="54" x2="518" y2="44" stroke="#fb7185" stroke-opacity="0.45" stroke-width="1" />
            <circle cx="520" cy="42" r="2.4" fill="#fda4af" class="api-node-pulse-delay" />
            <line x1="506" y1="100" x2="520" y2="108" stroke="#f472b6" stroke-opacity="0.45" stroke-width="1" />
            <circle cx="522" cy="110" r="2.4" fill="#f472b6" class="api-node-pulse" />
            <line x1="422" y1="100" x2="408" y2="108" stroke="#fb7185" stroke-opacity="0.4" stroke-width="1" />
            <circle cx="406" cy="110" r="2.2" fill="#fda4af" class="api-node-pulse-delay" />

            <!-- Ear audio pods (wireframe) -->
            <rect x="418" y="64" width="7" height="22" rx="3.5" stroke={isLight ? '#be123c' : '#fda4af'} stroke-opacity="0.72" stroke-width="1.3" fill={isLight ? 'rgba(255,241,242,0.3)' : 'rgba(251,113,133,0.08)'} />
            <rect x="503" y="64" width="7" height="22" rx="3.5" stroke={isLight ? '#be123c' : '#fda4af'} stroke-opacity="0.72" stroke-width="1.3" fill={isLight ? 'rgba(255,241,242,0.3)' : 'rgba(251,113,133,0.08)'} />

            <!-- Sculpted robot head wireframe -->
            <rect x="427" y="42" width="74" height="58" rx="18" stroke={isLight ? '#be123c' : '#fda4af'} stroke-opacity="0.88" stroke-width="1.5" fill={isLight ? 'rgba(255,241,242,0.38)' : 'rgba(251,113,133,0.08)'} />
            <!-- Inner visor -->
            <rect x="437" y="54" width="54" height="26" rx="10" stroke="#fb7185" stroke-opacity="0.52" stroke-width="1.1" fill={isLight ? 'rgba(42,4,14,0.85)' : 'rgba(18,3,8,0.68)'} />
            <!-- Animated glowing robot eyes -->
            <g filter="url(#vecSoftGlow)" class="vec-blink">
              <circle cx="453" cy="67" r="4.6" fill="#fda4af" />
              <circle cx="475" cy="67" r="4.6" fill="#fda4af" />
              <circle cx="454.5" cy="65.5" r="1.4" fill="#fff1f2" />
              <circle cx="476.5" cy="65.5" r="1.4" fill="#fff1f2" />
            </g>
            <!-- Friendly voice wave smile -->
            <path d="M454 88 Q464 94 474 88" stroke="#fda4af" stroke-width="1.6" stroke-linecap="round" fill="none" />
            <!-- Sleek neck + shoulder wireframe -->
            <rect x="456" y="100" width="16" height="7" rx="2" stroke="#fb7185" stroke-opacity="0.65" stroke-width="1.1" />
            <path d="M434 122 C434 111 446 107 464 107 C482 107 494 111 494 122" stroke={isLight ? '#be123c' : '#fda4af'} stroke-opacity="0.72" stroke-width="1.3" stroke-linecap="round" fill={isLight ? 'rgba(255,241,242,0.22)' : 'rgba(251,113,133,0.06)'} />
            <circle cx="464" cy="116" r="2.8" fill="#f43f5e" class="api-node-pulse" />
            <!-- Anchor dot -->
            <circle cx="404" cy="66" r="2.8" fill="#fb7185" class="api-node-pulse-delay" />
          </g>
        </svg>
      </div>
    </div>

    <!-- Bottom: Sleek Countdown Offer Panel -->
    <div
      class="relative z-10 mx-auto w-full max-w-[440px] rounded-2xl border px-3.5 py-3.5 sm:px-5 sm:py-4 backdrop-blur-xl {isLight
        ? 'border-rose-300/80 bg-white/80 shadow-sm'
        : 'border-rose-300/20 bg-[#140308]/60 shadow-[inset_0_1px_0_rgba(255,228,230,0.12)]'}"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="inline-flex items-center gap-2 text-[10px] font-mono font-semibold uppercase tracking-[0.16em] sm:tracking-[0.2em] text-rose-400">
          <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-rose-400 animate-pulse"></span>
          Limited Offer · 50% Off
        </span>
        <span class="shrink-0 rounded-full bg-rose-500/20 px-2.5 py-0.5 font-mono text-[10px] font-bold text-rose-300">PRO</span>
      </div>

      <div class="mt-3.5 grid grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-1.5 sm:gap-2 text-center">
        <div class="rounded-xl border py-2 {isLight ? 'border-rose-200 bg-rose-50' : 'border-rose-400/20 bg-black/45'}">
          <div class="font-mono text-xl sm:text-2xl font-extrabold tracking-tight {isLight ? 'text-rose-700' : 'text-white'}">{hh}</div>
          <div class="text-[9px] font-mono uppercase tracking-[0.18em] opacity-55">Hrs</div>
        </div>
        <span class="font-mono text-base sm:text-lg font-bold text-rose-400/60">:</span>
        <div class="rounded-xl border py-2 {isLight ? 'border-rose-200 bg-rose-50' : 'border-rose-400/20 bg-black/45'}">
          <div class="font-mono text-xl sm:text-2xl font-extrabold tracking-tight {isLight ? 'text-rose-700' : 'text-white'}">{mm}</div>
          <div class="text-[9px] font-mono uppercase tracking-[0.18em] opacity-55">Min</div>
        </div>
        <span class="font-mono text-base sm:text-lg font-bold text-rose-400/60">:</span>
        <div class="rounded-xl border py-2 {isLight ? 'border-rose-200 bg-rose-50' : 'border-rose-400/20 bg-black/45'}">
          <div class="font-mono text-xl sm:text-2xl font-extrabold tracking-tight text-rose-400">{ss}</div>
          <div class="text-[9px] font-mono uppercase tracking-[0.18em] opacity-55">Sec</div>
        </div>
      </div>
    </div>
  </section>

  <!-- ══════════ RIGHT 50%: PURE BLACK MASCOT BACKDROP + FROSTED GLASSMORPHISM AUTH CARD ══════════ -->
  <section
    class="relative flex flex-col items-center justify-center overflow-hidden px-4 py-8 sm:px-10 sm:py-10 lg:px-12 {isLight
      ? 'bg-[#fff7f8] text-zinc-900'
      : 'bg-[#000000] text-zinc-50'}"
  >
    <!-- Pure Black Mascot Hair/Portrait Backdrop (no red wash, right text completely hidden) -->
    <img
      src={isLight ? '/hero-tts-light.jpg' : '/hero-tts.jpg?v=dark2'}
      alt=""
      aria-hidden="true"
      class="pointer-events-none absolute inset-0 h-full w-full object-cover object-[16%_34%] scale-105 {isLight
        ? 'opacity-28'
        : 'opacity-46 grayscale contrast-125 brightness-75'}"
    />
    <!-- Pure black edge vignette blending mascot cleanly into solid black -->
    <div
      class="pointer-events-none absolute inset-0 {isLight
        ? 'bg-gradient-to-t from-[#fff7f8]/82 via-[#fff7f8]/58 to-[#fff7f8]/58'
        : 'bg-gradient-to-r from-black/35 via-black/68 to-black'}"
      aria-hidden="true"
    ></div>

    <!-- True Frosted Glassmorphism Auth Card -->
    <div
      class="relative z-10 w-full max-w-[470px] rounded-3xl sm:rounded-[2rem] border p-5 backdrop-blur-2xl sm:p-8 lg:p-10 {isLight
        ? 'border-rose-200/80 bg-white/55 shadow-[0_28px_80px_-20px_rgba(225,29,72,0.22)]'
        : 'border-white/15 bg-white/[0.045] shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_32px_90px_-16px_rgba(0,0,0,0.92)]'}"
    >
      <div>
        <p class="text-[10px] font-mono font-semibold uppercase tracking-[0.22em] {isLight ? 'text-rose-500' : 'text-zinc-300/80'}">
          {mode === 'login' ? 'Welcome Back' : 'New Workspace'}
        </p>
        <h2 class="mt-2 text-2xl font-extrabold tracking-tight sm:text-[34px] {isLight ? 'text-zinc-900' : 'text-white'}">
          {mode === 'login' ? 'Sign in' : 'Create account'}
        </h2>
        <p class="mt-1.5 text-sm {isLight ? 'text-zinc-700' : 'text-zinc-300/75'}">
          {mode === 'login'
            ? 'Access your API keys, usage analytics & active plan.'
            : 'Start building with TTS, STT, cloning & live streaming.'}
        </p>
      </div>

      <!-- Theme-Matched Metallic Pill Switcher (matches site's api-unlock-btn theme) -->
      <div
        class="mt-5 sm:mt-7 grid grid-cols-2 rounded-full border p-1 backdrop-blur-xl {isLight
          ? 'border-rose-200/80 bg-white/55'
          : 'border-white/14 bg-black/45'}"
      >
        <button
          type="button"
          onclick={() => { mode = 'login'; error = '' }}
          class="cursor-pointer rounded-full py-2.5 text-xs font-bold transition-all {mode === 'login'
            ? 'bg-gradient-to-br from-[#fafafa] via-[#e4e4e7] to-[#b4b4bd] text-[#19070c] border border-white/60 shadow-[0_6px_20px_rgba(255,255,255,0.16)]'
            : isLight
              ? 'text-zinc-700 hover:text-zinc-900'
              : 'text-zinc-300/80 hover:text-white'}"
        >
          Sign In
        </button>
        <button
          type="button"
          onclick={() => { mode = 'register'; error = '' }}
          class="cursor-pointer rounded-full py-2.5 text-xs font-bold transition-all {mode === 'register'
            ? 'bg-gradient-to-br from-[#fafafa] via-[#e4e4e7] to-[#b4b4bd] text-[#19070c] border border-white/60 shadow-[0_6px_20px_rgba(255,255,255,0.16)]'
            : isLight
              ? 'text-zinc-700 hover:text-zinc-900'
              : 'text-zinc-300/80 hover:text-white'}"
        >
          Sign Up
        </button>
      </div>

      <!-- Form -->
      <form onsubmit={handleSubmit} class="mt-6 flex flex-col gap-4">
        {#if error}
          <div class="break-words rounded-xl border border-red-400/40 bg-red-500/15 px-4 py-2.5 text-xs text-red-200 backdrop-blur-md">
            {error}
          </div>
        {/if}

        {#if mode === 'register'}
          <label class="flex flex-col gap-1.5 text-xs font-medium">
            <span class="opacity-85">Full Name</span>
            <div class="relative flex items-center">
              <svg class="pointer-events-none absolute left-4 h-4 w-4 text-rose-400/90" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                <circle cx="12" cy="7" r="4"></circle>
              </svg>
              <input
                type="text"
                required
                bind:value={name}
                placeholder="Your full name"
                class="auth-input w-full pl-11 pr-4 py-3 text-sm {isLight ? 'auth-input-light' : 'auth-input-dark'}"
              />
            </div>
          </label>
        {/if}

        <label class="flex flex-col gap-1.5 text-xs font-medium">
          <span class="opacity-85">Email Address</span>
          <div class="relative flex items-center">
            <svg class="pointer-events-none absolute left-4 h-4 w-4 text-rose-400/90" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="2" y="4" width="20" height="16" rx="2"></rect>
              <path d="m22 7-10 6L2 7"></path>
            </svg>
            <input
              type="email"
              required
              bind:value={email}
              placeholder="name@company.com"
              class="auth-input w-full pl-11 pr-4 py-3 text-sm {isLight ? 'auth-input-light' : 'auth-input-dark'}"
            />
          </div>
        </label>

          <label class="flex flex-col gap-1.5 text-xs font-medium">
            <span class="opacity-85">Password</span>
            <div class="relative flex items-center">
              <svg class="pointer-events-none absolute left-4 h-4 w-4 text-rose-400/90" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <rect x="3" y="11" width="18" height="11" rx="2"></rect>
                <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
              </svg>
              <input
                type="password"
                required
                minlength="6"
                bind:value={password}
                placeholder="••••••••"
                class="auth-input w-full pl-11 pr-4 py-3 text-sm {isLight ? 'auth-input-light' : 'auth-input-dark'}"
              />
            </div>
          </label>

        {#if mode === 'register' && (referralCode.trim() || editingRef)}
          <div
            class="flex flex-col gap-2 rounded-2xl border px-3.5 py-2.5 text-xs backdrop-blur-md {isLight
              ? 'border-rose-300/80 bg-rose-50/80 text-rose-900'
              : 'border-rose-400/30 bg-rose-500/10 text-rose-100'}"
          >
            {#if editingRef}
              <div class="flex items-center gap-2">
                <input
                  type="text"
                  bind:value={referralCode}
                  placeholder="Enter referral code"
                  class="auth-input min-w-0 flex-1 px-3 py-1.5 font-mono text-xs uppercase tracking-wider {isLight ? 'auth-input-light' : 'auth-input-dark'}"
                />
                <button
                  type="button"
                  onclick={() => (editingRef = false)}
                  class="shrink-0 cursor-pointer rounded-lg border px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase {isLight
                    ? 'border-rose-300 bg-white text-rose-700 hover:bg-rose-100'
                    : 'border-rose-400/35 bg-rose-500/20 text-rose-100 hover:bg-rose-500/30'}"
                >
                  Done
                </button>
                <button
                  type="button"
                  onclick={clearReferralCode}
                  aria-label="Clear referral code"
                  class="shrink-0 cursor-pointer px-1.5 py-1 opacity-70 hover:opacity-100"
                >
                  ✕
                </button>
              </div>
            {:else}
              <div class="flex items-center justify-between gap-2">
                <div class="flex min-w-0 items-center gap-2">
                  <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400"></span>
                  <span class="truncate">
                    Invited with code: <strong class="font-mono tracking-wider">{referralCode.trim().toUpperCase()}</strong>
                  </span>
                </div>
                <div class="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onclick={() => (editingRef = true)}
                    class="cursor-pointer font-mono text-[10px] font-bold uppercase underline opacity-75 hover:opacity-100"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onclick={clearReferralCode}
                    aria-label="Remove referral code"
                    class="cursor-pointer opacity-70 hover:opacity-100"
                  >
                    ✕
                  </button>
                </div>
              </div>
            {/if}
          </div>
        {/if}

        <button
          type="submit"
          disabled={loading}
          class="api-unlock-btn mt-2 inline-flex cursor-pointer items-center justify-center gap-2 rounded-full py-3.5 text-sm font-bold transition-all hover:-translate-y-0.5 active:scale-[0.99] disabled:opacity-50"
        >
          <span>{loading ? 'Please wait…' : mode === 'login' ? 'Sign In' : 'Create Account'}</span>
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">
            <path d="M5 12h14M13 5l7 7-7 7" />
          </svg>
        </button>
      </form>

      <!-- Subtle Divider + Demo Buttons -->
      <div class="mt-7 flex items-center gap-3 text-[10px] font-mono uppercase tracking-[0.18em] opacity-60">
        <span class="h-px flex-1 {isLight ? 'bg-rose-300/60' : 'bg-white/15'}"></span>
        <span>Quick Demo</span>
        <span class="h-px flex-1 {isLight ? 'bg-rose-300/60' : 'bg-white/15'}"></span>
      </div>

      <div class="mt-4 grid grid-cols-2 gap-2.5 sm:gap-3">
        <button
          type="button"
          disabled={loading}
          onclick={() => quickLogin('user@cheapvoices.com', 'user123')}
          class="cursor-pointer whitespace-nowrap rounded-full border px-2 py-2.5 text-xs font-semibold backdrop-blur-md transition-all {isLight
            ? 'border-rose-300 bg-white/60 text-rose-700 hover:bg-white'
            : 'border-white/18 bg-white/[0.06] text-zinc-100 hover:border-white/40 hover:bg-white/[0.12]'}"
        >
          User Demo
        </button>
        <button
          type="button"
          disabled={loading}
          onclick={() => quickLogin('admin@cheapvoices.com', 'admin123')}
          class="cursor-pointer whitespace-nowrap rounded-full border px-2 py-2.5 text-xs font-semibold backdrop-blur-md transition-all {isLight
            ? 'border-amber-300 bg-amber-50/70 text-amber-800 hover:bg-amber-50'
            : 'border-white/18 bg-white/[0.06] text-zinc-100 hover:border-white/40 hover:bg-white/[0.12]'}"
        >
          Admin Demo
        </button>
      </div>
    </div>
  </section>
</div>

<style>
  .auth-input {
    border-radius: 0.9rem;
    border-width: 1px;
    outline: none;
    backdrop-filter: blur(16px);
    transition: border-color 0.2s ease, box-shadow 0.2s ease, background-color 0.2s ease;
  }

  .auth-input-dark {
    background: rgba(10, 2, 5, 0.42);
    border-color: rgba(253, 164, 175, 0.24);
    color: #fff1f2;
  }

  .auth-input-dark::placeholder {
    color: rgba(253, 164, 175, 0.42);
  }

  .auth-input-dark:focus {
    border-color: rgba(251, 113, 133, 0.85);
    background: rgba(14, 3, 7, 0.62);
    box-shadow: 0 0 0 3px rgba(244, 63, 94, 0.22);
  }

  .auth-input-light {
    background: rgba(255, 255, 255, 0.58);
    border-color: rgba(244, 63, 94, 0.24);
    color: #18181b;
  }

  .auth-input-light:focus {
    border-color: rgba(225, 29, 72, 0.72);
    background: rgba(255, 255, 255, 0.88);
    box-shadow: 0 0 0 3px rgba(244, 63, 94, 0.16);
  }

  .auth-shimmer-text {
    background: linear-gradient(
      110deg,
      rgba(251, 113, 133, 0.78) 20%,
      #fff1f2 48%,
      #fda4af 56%,
      rgba(251, 113, 133, 0.78) 80%
    );
    background-size: 240% 100%;
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    animation: auth-shimmer 3.2s linear infinite;
  }

  @keyframes auth-shimmer {
    from {
      background-position: 140% center;
    }
    to {
      background-position: -100% center;
    }
  }

  /* Animated vector blueprint ecosystem */
  .vec-float-a {
    animation: vec-float 5.2s ease-in-out infinite;
    transform-origin: 96px 82px;
  }
  .vec-float-b {
    animation: vec-float 4.6s ease-in-out -1.4s infinite;
    transform-origin: 280px 80px;
  }
  .vec-float-c {
    animation: vec-float 5.6s ease-in-out -2.8s infinite;
    transform-origin: 464px 80px;
  }

  @keyframes vec-float {
    0%, 100% { transform: translateY(0px); }
    50% { transform: translateY(-4px); }
  }

  .vec-spin-slow {
    transform-origin: 280px 80px;
    animation: vec-spin 22s linear infinite;
  }
  .vec-spin-rev {
    transform-origin: 464px 80px;
    animation: vec-spin 26s linear infinite reverse;
  }

  @keyframes vec-spin {
    to { transform: rotate(360deg); }
  }

  .vec-eq {
    transform-box: fill-box;
    transform-origin: bottom center;
  }
  .vec-eq-1 { animation: vec-eq-bounce 1.2s ease-in-out infinite; }
  .vec-eq-2 { animation: vec-eq-bounce 0.95s ease-in-out 0.2s infinite; }
  .vec-eq-3 { animation: vec-eq-bounce 1.35s ease-in-out 0.45s infinite; }
  .vec-eq-4 { animation: vec-eq-bounce 1.05s ease-in-out 0.1s infinite; }

  @keyframes vec-eq-bounce {
    0%, 100% { transform: scaleY(0.45); opacity: 0.6; }
    50% { transform: scaleY(1.15); opacity: 1; }
  }

  .vec-blink {
    transform-box: fill-box;
    transform-origin: center;
    animation: vec-eye-blink 4.8s ease-in-out infinite;
  }

  @keyframes vec-eye-blink {
    0%, 92%, 100% { transform: scaleY(1); }
    95% { transform: scaleY(0.12); }
  }
</style>
