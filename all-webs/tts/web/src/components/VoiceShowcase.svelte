<script lang="ts">
  import { onDestroy } from 'svelte'
  import {
    SPOKEN_TTS_LANGUAGES,
    SPOKEN_TTS_LANGUAGE_NAMES,
    SPOKEN_TTS_LANGUAGE_FLAGS,
    SPOKEN_TTS_REGION_FLAGS,
    SPOKEN_TTS_NATIVE_VOICES,
    SPOKEN_TTS_SAMPLE_TEXTS,
    type SpokenTtsVoice,
  } from '../lib/spokenTtsCatalog'

  let {
    theme = 'dark',
    selectedVoice = '',
    onUseVoice,
    onClaimOffer,
  }: {
    theme?: 'dark' | 'light'
    selectedVoice?: string
    onUseVoice: (voice: SpokenTtsVoice) => void
    onClaimOffer?: () => void
  } = $props()

  // Live countdown offer banner (can be dismissed by the user)
  let showOfferBanner = $state(true)
  let offerSecondsLeft = $state(13 * 3600 + 31 * 60 + 50)
  const offerHours = $derived(String(Math.floor(offerSecondsLeft / 3600)).padStart(2, '0'))
  const offerMinutes = $derived(String(Math.floor((offerSecondsLeft % 3600) / 60)).padStart(2, '0'))
  const offerSeconds = $derived(String(offerSecondsLeft % 60).padStart(2, '0'))
  const offerSecNum = $derived(offerSecondsLeft % 60)
  const OFFER_RING_CIRC = 2 * Math.PI * 38
  const offerRingOffset = $derived(OFFER_RING_CIRC * (1 - offerSecNum / 60))

  const offerTimer = setInterval(() => {
    if (offerSecondsLeft > 0) offerSecondsLeft -= 1
  }, 1000)

  let activeLang = $state<string>('en')
  let genderFilter = $state<'all' | 'Female' | 'Male'>('all')
  let searchQuery = $state<string>('')
  let playingId = $state<string | null>(null)
  let progress = $state<number>(0)
  let elapsedSec = $state<number>(0)
  let totalSec = $state<number>(5)
  let timer: ReturnType<typeof setInterval> | null = null
  let tabsEl: HTMLDivElement | null = null

  const WAVE_BARS = [28, 54, 80, 44, 92, 64, 36, 96, 72, 50, 84, 42, 66, 94, 58, 40, 76, 60, 34, 70, 48, 82, 52, 36]
  const HERO_EQ = [24, 48, 72, 38, 88, 60, 96, 44, 78, 54, 90, 34, 68, 84, 46, 62, 30, 52]

  const langCounts = $derived.by(() => {
    const map: Record<string, number> = {}
    for (const v of SPOKEN_TTS_NATIVE_VOICES) {
      map[v.lang] = (map[v.lang] || 0) + 1
    }
    return map
  })

  const filteredVoices = $derived.by(() => {
    const q = searchQuery.trim().toLowerCase()
    return SPOKEN_TTS_NATIVE_VOICES.filter((v) => {
      if (activeLang !== 'all' && v.lang !== activeLang) return false
      if (genderFilter !== 'all' && v.gender !== genderFilter) return false
      if (q) {
        const langName = (SPOKEN_TTS_LANGUAGE_NAMES[v.lang] || '').toLowerCase()
        const hay = `${v.label} ${v.variety} ${v.lang} ${langName} ${v.gender}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  })

  function scrollTabs(dir: -1 | 1) {
    if (!tabsEl) return
    tabsEl.scrollBy({ left: dir * 280, behavior: 'smooth' })
  }

  function formatSec(sec: number): string {
    const s = Math.max(0, Math.floor(sec))
    const m = Math.floor(s / 60)
    const r = s % 60
    return `${m}:${String(r).padStart(2, '0')}`
  }

  function cleanVoiceTitle(v: SpokenTtsVoice): string {
    return v.label.replace(/\s*-\s*\(([^)]+)\)/, ' — $1')
  }

  function stopPlayback() {
    if (timer) {
      clearInterval(timer)
      timer = null
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel()
      } catch {}
    }
    playingId = null
    progress = 0
    elapsedSec = 0
  }

  function pickBrowserVoice(v: SpokenTtsVoice): SpeechSynthesisVoice | null {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null
    const all = window.speechSynthesis.getVoices()
    if (!all.length) return null
    const targetPrefix = (v.variety || v.lang).toLowerCase()
    const exact = all.find((bv) => bv.lang.toLowerCase() === targetPrefix)
    if (exact) return exact
    const byLang = all.filter((bv) => bv.lang.toLowerCase().startsWith(v.lang.toLowerCase()))
    if (!byLang.length) return null
    const genderHint = v.gender === 'Female'
      ? /female|zira|aria|samantha|karen|victoria|susan|heera|hazel|google.*uk.*female/i
      : /male|david|mark|george|daniel|alex|ravi|fred|google.*uk.*male/i
    return byLang.find((bv) => genderHint.test(bv.name)) || byLang[0]
  }

  function togglePlay(v: SpokenTtsVoice) {
    if (playingId === v.id) {
      stopPlayback()
      return
    }
    stopPlayback()
    playingId = v.id
    const sample = SPOKEN_TTS_SAMPLE_TEXTS[v.lang] || SPOKEN_TTS_SAMPLE_TEXTS.en
    const approxDur = Math.max(4, Math.min(9, Math.round(sample.length / 18)))
    totalSec = approxDur
    elapsedSec = 0
    progress = 0

    const startTime = Date.now()
    timer = setInterval(() => {
      const elapsed = (Date.now() - startTime) / 1000
      elapsedSec = Math.min(totalSec, elapsed)
      progress = Math.min(1, elapsed / totalSec)
      if (elapsed >= totalSec) {
        stopPlayback()
      }
    }, 80)

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        const utter = new SpeechSynthesisUtterance(sample.slice(0, 140))
        utter.lang = v.variety || v.lang
        const bv = pickBrowserVoice(v)
        if (bv) utter.voice = bv
        utter.rate = 0.98
        utter.pitch = v.gender === 'Female' ? 1.06 : 0.94
        utter.onend = () => {
          if (playingId === v.id) stopPlayback()
        }
        utter.onerror = () => {}
        window.speechSynthesis.speak(utter)
      } catch {}
    }
  }

  onDestroy(() => {
    stopPlayback()
    clearInterval(offerTimer)
  })

  const isLight = $derived(theme === 'light')
</script>

<section
  id="voices"
  class="relative z-10 mx-auto w-full max-w-[1720px] px-6 sm:px-10 lg:px-16 pt-20 sm:pt-28 lg:pt-32 pb-12"
>
  <!-- Ambient Crimson Glass spotlights -->
  {#if !isLight}
    <div class="pointer-events-none absolute -left-24 top-16 h-[420px] w-[420px] rounded-full bg-red-700/18 blur-[140px]" aria-hidden="true"></div>
    <div class="pointer-events-none absolute -right-20 top-24 h-[380px] w-[380px] rounded-full bg-rose-700/16 blur-[140px]" aria-hidden="true"></div>
    <div class="pointer-events-none absolute inset-x-10 top-32 h-56 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(190,18,60,0.16),transparent_70%)] blur-2xl" aria-hidden="true"></div>
  {/if}

  <!-- Open, Studio-Grade Editorial Offer Announcement Section -->
  {#if showOfferBanner}
    <div
      class="relative z-10 mb-14 overflow-visible border-b pb-12 pt-4 {isLight
        ? 'border-zinc-200'
        : 'border-rose-500/22'}"
    >
      <!-- Full-width seamless ambient crimson backdrop glow (no box edges) -->
      {#if !isLight}
        <div
          class="pointer-events-none absolute -inset-x-6 -inset-y-6 bg-[radial-gradient(ellipse_62%_75%_at_50%_45%,rgba(225,29,72,0.16),transparent_72%)] blur-xl"
          aria-hidden="true"
        ></div>
      {/if}

      <!-- Subtle masked vector dot-mesh fading out on all sides -->
      <div
        class="vl-offer-grid pointer-events-none absolute inset-x-0 -top-6 bottom-0 {isLight ? 'opacity-[0.22]' : 'opacity-[0.26]'}"
        aria-hidden="true"
      ></div>

      <!-- Dual flowing animated acoustic SVG ribbons connecting timer -> emblem -> offer -->
      <svg
        class="pointer-events-none absolute inset-x-0 -top-2 h-full w-full {isLight ? 'opacity-[0.14]' : 'opacity-[0.28]'}"
        viewBox="0 0 1400 180"
        preserveAspectRatio="none"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="offerFlowGrad" x1="0" y1="0" x2="1400" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#e11d48" stop-opacity="0" />
            <stop offset="22%" stop-color="#fb7185" stop-opacity="0.72" />
            <stop offset="50%" stop-color="#ffffff" stop-opacity="0.78" />
            <stop offset="78%" stop-color="#e11d48" stop-opacity="0.75" />
            <stop offset="100%" stop-color="#be123c" stop-opacity="0" />
          </linearGradient>
        </defs>
        <path
          class="vl-offer-wave"
          d="M0 96 C 210 22, 420 156, 700 84 S 1120 18, 1400 92"
          stroke="url(#offerFlowGrad)"
          stroke-width="1.4"
          stroke-dasharray="6 7"
        />
        <path
          class="vl-offer-wave-rev"
          d="M0 112 C 260 158, 520 26, 820 104 S 1180 142, 1400 62"
          stroke="url(#offerFlowGrad)"
          stroke-width="0.95"
          opacity="0.55"
        />
      </svg>

      <!-- Floating ambient sparkle dots -->
      <span class="vl-float-dot pointer-events-none absolute left-[24%] top-2 h-1.5 w-1.5 rounded-full bg-rose-400/90 shadow-[0_0_12px_rgba(244,63,94,0.95)]" aria-hidden="true"></span>
      <span class="vl-float-dot-slow pointer-events-none absolute left-[52%] top-0 h-1 w-1 rounded-full bg-white/80 shadow-[0_0_10px_rgba(255,255,255,0.9)]" aria-hidden="true"></span>
      <span class="vl-float-dot pointer-events-none absolute right-[20%] bottom-8 h-1.5 w-1.5 rounded-full bg-rose-300/80 shadow-[0_0_12px_rgba(253,164,175,0.9)]" aria-hidden="true"></span>

      <!-- Top-right subtle dismiss button -->
      <button
        type="button"
        aria-label="Dismiss offer"
        onclick={() => { showOfferBanner = false }}
        class="absolute right-0 top-1 z-20 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border transition-colors {isLight
          ? 'border-zinc-200 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800'
          : 'border-white/10 bg-black/30 text-zinc-500 hover:border-rose-400/40 hover:bg-rose-500/15 hover:text-white'}"
      >
        <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>

      <!-- Main 3-Zone Editorial Grid: Big Timer | Animated 50% OFF Seal SVG | Title + Features + CTA -->
      <div class="relative z-10 grid grid-cols-1 items-center gap-8 lg:grid-cols-[minmax(0,1fr)_auto] xl:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] xl:gap-10">
        <!-- LEFT ZONE: Giant Countdown Timer with Live Seconds Radial Progress Ring -->
        <div class="flex flex-col items-start gap-3.5">
          <div class="inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.26em] {isLight ? 'text-rose-600' : 'text-rose-300/90'}">
            <svg class="h-3.5 w-3.5 text-rose-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="9" opacity="0.55" />
              <path d="M12 7v5l3 2" />
            </svg>
            <span>Offer Ends In</span>
            <span class="h-px w-12 bg-gradient-to-r from-rose-500/80 to-transparent" aria-hidden="true"></span>
          </div>

          <div class="flex items-center gap-2.5 sm:gap-4 font-mono tabular-nums select-none" aria-label="Offer countdown timer">
            <!-- Hours -->
            <div class="flex flex-col items-center">
              <span class="text-5xl font-black leading-none tracking-[-0.045em] sm:text-6xl lg:text-7xl {isLight ? 'text-zinc-900' : 'heading-metallic'}">
                {offerHours}
              </span>
              <span class="mt-2 text-[10px] font-semibold uppercase tracking-[0.22em] {isLight ? 'text-zinc-500' : 'text-zinc-400'}">
                Hours
              </span>
            </div>

            <span class="vl-colon-blink -mt-5 text-4xl font-light leading-none sm:text-5xl lg:text-6xl {isLight ? 'text-rose-400' : 'text-rose-500/80'}">:</span>

            <!-- Minutes -->
            <div class="flex flex-col items-center">
              <span class="text-5xl font-black leading-none tracking-[-0.045em] sm:text-6xl lg:text-7xl {isLight ? 'text-zinc-900' : 'heading-metallic'}">
                {offerMinutes}
              </span>
              <span class="mt-2 text-[10px] font-semibold uppercase tracking-[0.22em] {isLight ? 'text-zinc-500' : 'text-zinc-400'}">
                Minutes
              </span>
            </div>

            <span class="vl-colon-blink -mt-5 text-4xl font-light leading-none sm:text-5xl lg:text-6xl {isLight ? 'text-rose-400' : 'text-rose-500/80'}">:</span>

            <!-- Seconds with Live Radial Progress Ring SVG -->
            <div class="flex flex-col items-center">
              <div class="relative flex h-[78px] w-[78px] items-center justify-center sm:h-[88px] sm:w-[88px] lg:h-[96px] lg:w-[96px]">
                <svg class="absolute inset-0 h-full w-full -rotate-90" viewBox="0 0 88 88" fill="none" aria-hidden="true">
                  <circle
                    cx="44"
                    cy="44"
                    r="38"
                    stroke={isLight ? 'rgba(225,29,72,0.16)' : 'rgba(244,63,94,0.2)'}
                    stroke-width="2.5"
                  />
                  <circle
                    cx="44"
                    cy="44"
                    r="38"
                    stroke="#f43f5e"
                    stroke-width="2.8"
                    stroke-linecap="round"
                    stroke-dasharray={OFFER_RING_CIRC}
                    stroke-dashoffset={offerRingOffset}
                    class="transition-all duration-700 ease-linear drop-shadow-[0_0_8px_rgba(244,63,94,0.85)]"
                  />
                </svg>
                <span class="relative z-10 text-4xl font-black leading-none tracking-[-0.04em] sm:text-[42px] lg:text-5xl {isLight ? 'text-rose-600' : 'text-rose-400 drop-shadow-[0_0_24px_rgba(225,29,72,0.65)]'}">
                  {offerSeconds}
                </span>
              </div>
              <span class="mt-1.5 text-[10px] font-semibold uppercase tracking-[0.22em] {isLight ? 'text-rose-600' : 'text-rose-300/90'}">
                Seconds
              </span>
            </div>
          </div>

          <!-- Soft glowing baseline under timer -->
          <div class="h-[2px] w-full max-w-[340px] rounded-full bg-gradient-to-r from-rose-500/80 via-rose-300/50 to-transparent shadow-[0_0_12px_rgba(244,63,94,0.65)]" aria-hidden="true"></div>
        </div>

        <!-- CENTER ZONE (Desktop): Architectural Animated 50% OFF Seal & Studio Wave SVG -->
        <div class="relative hidden shrink-0 items-center justify-center xl:flex" aria-hidden="true">
          <svg class="h-44 w-44" viewBox="0 0 180 180" fill="none">
            <defs>
              <linearGradient id="offerSealGrad" x1="20" y1="20" x2="160" y2="160" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#fda4af" stop-opacity="0.95" />
                <stop offset="45%" stop-color="#e11d48" stop-opacity="0.7" />
                <stop offset="100%" stop-color="#ffffff" stop-opacity="0.2" />
              </linearGradient>
              <radialGradient id="offerSealBg" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stop-color="#e11d48" stop-opacity="0.32" />
                <stop offset="65%" stop-color="#881337" stop-opacity="0.1" />
                <stop offset="100%" stop-color="#881337" stop-opacity="0" />
              </radialGradient>
            </defs>

            <!-- Soft radial core glow -->
            <circle cx="90" cy="90" r="82" fill="url(#offerSealBg)" />

            <!-- Outer rotating dotted ring -->
            <circle class="vl-orbit" cx="90" cy="90" r="76" stroke="url(#offerSealGrad)" stroke-width="1.2" stroke-dasharray="3 7" />

            <!-- Counter-rotating technical arc ring -->
            <circle class="vl-orbit-rev" cx="90" cy="90" r="64" stroke="rgba(255,255,255,0.22)" stroke-width="1" stroke-dasharray="28 16 10 16" />

            <!-- Pulsing halo -->
            <circle class="vl-pulse-ring" cx="90" cy="90" r="54" stroke="#f43f5e" stroke-width="1.5" opacity="0.6" />

            <!-- Inner dark obsidian seal disc -->
            <circle cx="90" cy="90" r="50" fill={isLight ? '#18181b' : '#16060b'} stroke="url(#offerSealGrad)" stroke-width="1.5" />

            <!-- Tiny equalizer accents inside seal -->
            <rect x="64" y="114" width="3" height="10" rx="1.5" fill="#fb7185" opacity="0.65" class="vl-eq-bar" style="animation-delay: 0s;" />
            <rect x="70" y="111" width="3" height="16" rx="1.5" fill="#ffffff" opacity="0.8" class="vl-eq-bar" style="animation-delay: 0.14s;" />
            <rect x="107" y="111" width="3" height="16" rx="1.5" fill="#ffffff" opacity="0.8" class="vl-eq-bar" style="animation-delay: 0.24s;" />
            <rect x="113" y="114" width="3" height="10" rx="1.5" fill="#fb7185" opacity="0.65" class="vl-eq-bar" style="animation-delay: 0.36s;" />

            <!-- Lightning bolt crown -->
            <path d="M91 53L83 65H89.5L88 73L97 61H90.5L91 53Z" fill="#fda4af" />

            <!-- Crisp vector typography inside seal -->
            <text x="90" y="96" text-anchor="middle" fill="#ffffff" font-family="ui-monospace, SFMono-Regular, monospace" font-size="26" font-weight="900" letter-spacing="-1">
              50%
            </text>
            <text x="90" y="110" text-anchor="middle" fill="#fda4af" font-family="ui-sans-serif, system-ui, sans-serif" font-size="10" font-weight="800" letter-spacing="3.5">
              OFF
            </text>
          </svg>
        </div>

        <!-- RIGHT ZONE: Clean Title + Value Micro-Pills + Shimmering CTA -->
        <div class="flex flex-col items-start lg:items-end lg:pr-8 lg:text-right">
          <div class="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.22em] {isLight ? 'text-rose-600' : 'text-rose-300'}">
            <span class="h-1.5 w-1.5 rounded-full bg-rose-500 animate-pulse shadow-[0_0_12px_rgba(244,63,94,0.95)]" aria-hidden="true"></span>
            <span>Limited-Time Deal</span>
          </div>

          <h3 class="mt-2 text-2xl font-extrabold tracking-[-0.03em] sm:text-3xl lg:text-4xl {isLight ? 'text-zinc-900' : 'heading-metallic'}">
            Upgrade to Pro Plan
          </h3>

          <p class="mt-2 max-w-md text-sm leading-relaxed sm:text-[15px] {isLight ? 'text-zinc-600' : 'text-zinc-300/85'}">
            Lock in <span class="font-extrabold {isLight ? 'text-rose-600' : 'text-rose-300'}">50% Off</span> monthly credits before the timer hits zero.
          </p>

          <!-- Value micro-pills with crisp vector icons -->
          <div class="mt-3.5 flex flex-wrap items-center gap-2 lg:justify-end">
            <span class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium {isLight
              ? 'border-zinc-200 bg-white/80 text-zinc-700'
              : 'border-rose-400/20 bg-rose-500/[0.08] text-rose-100/90'}">
              <svg class="h-3 w-3 text-rose-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              </svg>
              <span>TTS Voices</span>
            </span>
            <span class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium {isLight
              ? 'border-zinc-200 bg-white/80 text-zinc-700'
              : 'border-rose-400/20 bg-rose-500/[0.08] text-rose-100/90'}">
              <svg class="h-3 w-3 text-rose-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M2 10v3M6 6v11M10 3v18M14 8v7M18 5v13M22 10v3" />
              </svg>
              <span>Fast STT</span>
            </span>
            <span class="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium {isLight
              ? 'border-zinc-200 bg-white/80 text-zinc-700'
              : 'border-rose-400/20 bg-rose-500/[0.08] text-rose-100/90'}">
              <svg class="h-3 w-3 text-rose-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 3l1.9 5.8h6.1l-4.9 3.6 1.9 5.8-5-3.6-5 3.6 1.9-5.8-4.9-3.6h6.1z" />
              </svg>
              <span>Voice Clone</span>
            </span>
          </div>

          <!-- Shimmering Claim CTA + Mobile 50% badge -->
          <div class="mt-5 flex flex-wrap items-center gap-3 lg:justify-end">
            <span class="inline-flex items-center rounded-full border border-rose-400/35 bg-rose-500/15 px-3 py-1 font-mono text-[11px] font-extrabold text-rose-200 xl:hidden">
              50% OFF
            </span>
            <button
              type="button"
              onclick={() => onClaimOffer?.()}
              class="vl-shimmer-btn group relative inline-flex cursor-pointer items-center gap-2.5 overflow-hidden rounded-full border border-rose-400/65 bg-gradient-to-r from-red-600/75 via-rose-600/65 to-red-700/75 px-7 py-2.5 text-xs font-bold uppercase tracking-[0.14em] text-white shadow-[0_0_28px_rgba(225,29,72,0.45)] transition-all duration-200 hover:-translate-y-0.5 hover:border-rose-300/85 hover:shadow-[0_0_40px_rgba(225,29,72,0.65)] active:scale-[0.98]"
            >
              <svg class="relative z-10 h-3.5 w-3.5 text-rose-100 transition-transform duration-200 group-hover:scale-110" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8Z" />
              </svg>
              <span class="relative z-10">Claim 50% Off</span>
              <svg class="relative z-10 h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M5 12h14M12 5l7 7-7 7" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  {/if}

  <!-- Header Row + Right Animated Acoustic SVG Illustration -->
  <div class="relative z-10 mb-6 flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
    <div class="max-w-2xl">
      <h2 class="heading-metallic text-3xl font-bold tracking-[-0.03em] sm:text-5xl">
        Voice Library
      </h2>
      <p class="mt-2.5 text-sm leading-relaxed {isLight ? 'text-zinc-600' : 'text-zinc-300/85'}">
        You can try different languages as you like to test voices live and load them straight into the studio.
      </p>
    </div>

    <!-- Custom Animated Voice Wave & Studio Mic SVG Illustration -->
    <div
      class="relative hidden shrink-0 items-center justify-end overflow-hidden rounded-2xl border px-5 py-3 md:flex {isLight
        ? 'border-zinc-200 bg-white/80 shadow-sm'
        : 'border-rose-500/20 bg-gradient-to-br from-[#1b090f]/90 to-[#0c0407]/90 shadow-[0_14px_40px_-20px_rgba(190,18,60,0.5)]'}"
      aria-hidden="true"
    >
      <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-35"></div>
      <div class="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-rose-400/45 to-transparent"></div>

      <svg class="relative z-10 h-16 w-[300px]" viewBox="0 0 300 64" fill="none">
        <defs>
          <linearGradient id="vlWaveGrad" x1="0" y1="0" x2="300" y2="0" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#e11d48" stop-opacity="0.12" />
            <stop offset="35%" stop-color="#fb7185" stop-opacity="0.8" />
            <stop offset="70%" stop-color="#ffffff" stop-opacity="0.95" />
            <stop offset="100%" stop-color="#be123c" stop-opacity="0.15" />
          </linearGradient>
          <linearGradient id="vlRingGrad" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#fb7185" stop-opacity="0.72" />
            <stop offset="100%" stop-color="#ffffff" stop-opacity="0.16" />
          </linearGradient>
        </defs>

        <!-- Acoustic flowing ribbon lines -->
        <path
          class="vl-wave-path"
          d="M0 32 C 28 10, 56 54, 84 32 S 140 10, 168 32 S 224 54, 252 32 S 282 18, 300 32"
          stroke="url(#vlWaveGrad)"
          stroke-width="1.5"
          stroke-linecap="round"
        />
        <path
          class="vl-wave-path-slow"
          d="M0 32 C 30 50, 62 14, 94 32 S 158 50, 190 32 S 254 14, 300 32"
          stroke="url(#vlWaveGrad)"
          stroke-width="1"
          stroke-dasharray="4 4"
          opacity="0.55"
        />

        <!-- Left animated equalizer bars -->
        {#each HERO_EQ as barH, idx (idx)}
          <rect
            class="vl-eq-bar"
            x={10 + idx * 10}
            y={32 - Math.round((barH / 100) * 18)}
            width="3.2"
            height={Math.max(6, Math.round((barH / 100) * 36))}
            rx="1.6"
            fill={idx % 3 === 0 ? '#e11d48' : isLight ? '#3f3f46' : '#e4e4e7'}
            opacity={0.45 + (idx % 4) * 0.14}
            style="animation-delay: {idx * 0.09}s;"
          />
        {/each}

        <!-- Orbiting Studio Mic Emblem on Right -->
        <g transform="translate(248, 32)">
          <circle class="vl-orbit" r="24" stroke="url(#vlRingGrad)" stroke-width="1" stroke-dasharray="3 4" opacity="0.7" />
          <circle class="vl-pulse-ring" r="18" stroke="#e11d48" stroke-width="1.2" opacity="0.45" />
          <circle r="14" fill={isLight ? '#18181b' : '#1c080e'} stroke="rgba(244,63,94,0.35)" stroke-width="1" />
          <!-- Minimal vector microphone -->
          <rect x="-3.2" y="-7.5" width="6.4" height="10.2" rx="3.2" stroke="#ffffff" stroke-width="1.4" />
          <path d="M-6 -1.5C-6 2.1 -3.3 4.8 0 4.8C3.3 4.8 6 2.1 6 -1.5M0 4.8V8M-3.5 8H3.5" stroke="#fb7185" stroke-width="1.4" stroke-linecap="round" />
        </g>
      </svg>
    </div>
  </div>

  <!-- Language Tabs Bar (Deep Crimson Glass + Felt Surface + Chevron Scroll) -->
  <div
    class="relative z-10 mb-5 flex items-center gap-2 overflow-hidden rounded-2xl border p-1.5 backdrop-blur-md {isLight
      ? 'border-zinc-200 bg-white/90 shadow-sm'
      : 'border-rose-500/20 bg-gradient-to-b from-[#1a090f]/92 to-[#0d0407]/92 shadow-[0_14px_38px_-18px_rgba(159,18,57,0.45)]'}"
  >
    <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
    <div class="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-rose-400/40 to-transparent" aria-hidden="true"></div>

    <!-- Left scroll button -->
    <button
      type="button"
      onclick={() => scrollTabs(-1)}
      aria-label="Scroll languages left"
      class="relative z-10 hidden h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border transition-colors sm:inline-flex {isLight
        ? 'border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
        : 'border-rose-500/20 bg-black/45 text-zinc-400 hover:border-rose-400/45 hover:text-white'}"
    >
      <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M15 18l-6-6 6-6" />
      </svg>
    </button>

    <!-- Scrollable Tabs Strip -->
    <div
      bind:this={tabsEl}
      class="vs-tabs-strip relative z-10 flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto px-1 py-0.5 scroll-smooth"
      role="tablist"
      aria-label="Supported languages"
    >
      <button
        type="button"
        role="tab"
        aria-selected={activeLang === 'all'}
        onclick={() => { activeLang = 'all' }}
        class="shrink-0 inline-flex cursor-pointer items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all duration-150 {activeLang === 'all'
          ? 'border border-rose-400/50 bg-gradient-to-r from-red-600/45 to-rose-700/35 text-white shadow-[0_0_20px_rgba(225,29,72,0.3)]'
          : isLight
            ? 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
            : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white'}"
      >
        <span>All</span>
        <span class="rounded-md px-1.5 py-0.5 font-mono text-[10px] tabular-nums {activeLang === 'all'
          ? 'bg-black/25 text-rose-100'
          : isLight
            ? 'bg-zinc-200/80 text-zinc-600'
            : 'bg-white/[0.08] text-zinc-400'}">{SPOKEN_TTS_NATIVE_VOICES.length}</span>
      </button>

      <div class="h-5 w-px shrink-0 {isLight ? 'bg-zinc-200' : 'bg-white/10'}" aria-hidden="true"></div>

      {#each SPOKEN_TTS_LANGUAGES as code (code)}
        <button
          type="button"
          role="tab"
          aria-selected={activeLang === code}
          onclick={() => { activeLang = code }}
          class="shrink-0 inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium transition-all duration-150 {activeLang === code
            ? 'border border-rose-400/50 bg-gradient-to-r from-red-600/45 to-rose-700/35 font-semibold text-white shadow-[0_0_20px_rgba(225,29,72,0.3)]'
            : isLight
              ? 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
              : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white'}"
        >
          <span class="text-sm leading-none">{SPOKEN_TTS_LANGUAGE_FLAGS[code] || '🌐'}</span>
          <span>{SPOKEN_TTS_LANGUAGE_NAMES[code] || code.toUpperCase()}</span>
          <span class="rounded-md px-1.5 py-0.5 font-mono text-[10px] tabular-nums {activeLang === code
            ? 'bg-black/25 text-rose-100'
            : isLight
              ? 'bg-zinc-200/80 text-zinc-500'
              : 'bg-white/[0.07] text-zinc-400'}">{langCounts[code] || 0}</span>
        </button>
      {/each}
    </div>

    <!-- Right scroll button -->
    <button
      type="button"
      onclick={() => scrollTabs(1)}
      aria-label="Scroll languages right"
      class="relative z-10 hidden h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border transition-colors sm:inline-flex {isLight
        ? 'border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
        : 'border-rose-500/20 bg-black/45 text-zinc-400 hover:border-rose-400/45 hover:text-white'}"
    >
      <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M9 18l6-6-6-6" />
      </svg>
    </button>
  </div>

  <!-- Main Voices Card (Deep Crimson Glass + Felt Surface + Filter Toolbar + Subtle SVG Bg + Aligned Grid) -->
  <div
    class="relative z-10 overflow-hidden rounded-3xl border shadow-[0_28px_80px_-28px_rgba(0,0,0,0.85)] {isLight
      ? 'border-zinc-200 bg-white'
      : 'border-rose-500/20 bg-gradient-to-b from-[#1a0a10] via-[#10060a] to-[#070305] shadow-[0_28px_90px_-28px_rgba(190,18,60,0.32)]'}"
  >
    <div class="gv-card-felt pointer-events-none absolute inset-0" aria-hidden="true"></div>
    {#if !isLight}
      <div class="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_75%_45%_at_50%_0%,rgba(225,29,72,0.14),transparent_70%)]" aria-hidden="true"></div>
    {/if}
    <div class="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-rose-400/50 to-transparent" aria-hidden="true"></div>

    <!-- Subtle acoustic SVG watermark running behind the voice rows -->
    <svg
      class="pointer-events-none absolute inset-x-0 bottom-0 h-44 w-full {isLight ? 'opacity-[0.06]' : 'opacity-[0.08]'}"
      viewBox="0 0 1200 160"
      preserveAspectRatio="none"
      fill="none"
      aria-hidden="true"
    >
      <path d="M0 95 C 150 20, 320 150, 480 85 S 820 18, 980 92 S 1120 140, 1200 72" stroke="#e11d48" stroke-width="1.5" />
      <path d="M0 118 C 190 55, 360 158, 560 98 S 900 40, 1080 112 S 1160 130, 1200 95" stroke="#ffffff" stroke-width="1" stroke-dasharray="5 5" />
    </svg>

    <!-- Toolbar: Search + Gender Filter Chips -->
    <div
      class="relative z-10 flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3 md:px-6 {isLight
        ? 'border-zinc-200 bg-zinc-50/85'
        : 'border-rose-500/15 bg-black/45'}"
    >
      <div class="relative w-full sm:w-64">
        <svg
          class="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 {isLight ? 'text-zinc-400' : 'text-zinc-500'}"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.3-4.3" />
        </svg>
        <input
          type="text"
          bind:value={searchQuery}
          placeholder="Search voice or region..."
          class="w-full rounded-xl border py-1.5 pl-9 pr-3 text-xs outline-none transition-colors {isLight
            ? 'border-zinc-200 bg-white text-zinc-800 placeholder:text-zinc-400 focus:border-zinc-400'
            : 'border-rose-500/20 bg-black/50 text-zinc-100 placeholder:text-zinc-500 focus:border-rose-400/55'}"
        />
      </div>

      <div class="flex items-center gap-1.5">
        {#each (['all', 'Female', 'Male'] as const) as g (g)}
          <button
            type="button"
            onclick={() => { genderFilter = g }}
            class="cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-all {genderFilter === g
              ? isLight
                ? 'border-zinc-900 bg-zinc-900 text-white'
                : 'border-rose-400/45 bg-red-600/25 text-rose-100'
              : isLight
                ? 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100'
                : 'border-white/10 bg-black/40 text-zinc-400 hover:border-white/25 hover:text-zinc-200'}"
          >
            {g === 'all' ? 'All Genders' : g}
          </button>
        {/each}
      </div>
    </div>

    <!-- Aligned Column Header -->
    <div
      class="relative z-10 hidden items-center gap-4 border-b px-6 py-3 text-[10px] font-semibold uppercase tracking-[0.16em] md:grid md:grid-cols-[minmax(0,1.65fr)_120px_96px_240px_96px] {isLight
        ? 'border-zinc-200 bg-zinc-50/70 text-zinc-500'
        : 'border-white/[0.06] bg-black/25 text-zinc-400'}"
    >
      <div class="flex items-center gap-2">
        <span>
          {activeLang === 'all'
            ? 'All Voices'
            : `${SPOKEN_TTS_LANGUAGE_NAMES[activeLang] || activeLang} Voices`}
        </span>
        <span class="rounded-full border px-2 py-0.5 font-mono text-[10px] {isLight
          ? 'border-zinc-300 text-zinc-600'
          : 'border-white/10 bg-white/[0.04] text-zinc-300'}">{filteredVoices.length}</span>
      </div>
      <div>Region</div>
      <div>Gender</div>
      <div class="text-left">Audio Preview</div>
      <div class="text-right">Action</div>
    </div>

    <!-- Mobile header -->
    <div
      class="relative z-10 flex items-center justify-between border-b px-5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] md:hidden {isLight
        ? 'border-zinc-200 bg-zinc-50 text-zinc-500'
        : 'border-white/[0.06] bg-black/25 text-zinc-400'}"
    >
      <span>{activeLang === 'all' ? 'All Voices' : `${SPOKEN_TTS_LANGUAGE_FLAGS[activeLang] || ''} ${SPOKEN_TTS_LANGUAGE_NAMES[activeLang] || activeLang}`}</span>
      <span class="font-mono">{filteredVoices.length}</span>
    </div>

    <!-- Scrollable Rows Container -->
    <div
      class="vs-list-scroll relative z-10 divide-y {isLight ? 'divide-zinc-200/80' : 'divide-white/[0.06]'} {filteredVoices.length > 6 ? 'max-h-[480px] overflow-y-auto' : ''}"
    >
      {#if filteredVoices.length === 0}
        <div class="flex flex-col items-center justify-center gap-2.5 px-6 py-14 text-center">
          <svg class="h-10 w-10 {isLight ? 'text-zinc-300' : 'text-zinc-600'}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
            <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
            <line x1="12" x2="12" y1="19" y2="22" />
          </svg>
          <p class="text-sm font-medium {isLight ? 'text-zinc-600' : 'text-zinc-400'}">No voices match your filter.</p>
          <button
            type="button"
            onclick={() => { searchQuery = ''; genderFilter = 'all' }}
            class="cursor-pointer rounded-full border px-3.5 py-1 text-xs font-semibold transition-colors {isLight
              ? 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100'
              : 'border-white/15 bg-white/[0.06] text-zinc-200 hover:border-rose-400/40'}"
          >
            Reset Filters
          </button>
        </div>
      {:else}
        {#each filteredVoices as v (v.id)}
          <div
            class="group grid grid-cols-1 items-center gap-3 px-5 py-3.5 transition-colors md:grid-cols-[minmax(0,1.65fr)_120px_96px_240px_96px] md:gap-4 md:px-6 {playingId === v.id
              ? isLight
                ? 'bg-rose-50/75'
                : 'bg-red-600/[0.12]'
              : isLight
                ? 'hover:bg-zinc-50/90'
                : 'hover:bg-rose-500/[0.05]'}"
          >
            <!-- Col 1: Avatar / Live Equalizer + Title + Sample Text -->
            <div class="flex min-w-0 items-center gap-3.5">
              <div
                class="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border text-base transition-all {playingId === v.id
                  ? isLight
                    ? 'border-rose-300 bg-rose-100/80'
                    : 'border-rose-400/50 bg-red-600/20 shadow-[0_0_18px_rgba(225,29,72,0.35)]'
                  : isLight
                    ? 'border-zinc-200 bg-zinc-100'
                    : 'border-white/10 bg-black/50 group-hover:border-white/20'}"
              >
                {#if playingId === v.id}
                  <div class="flex h-4 items-end gap-[2.5px]" aria-hidden="true">
                    <span class="vl-mini-bar w-[2.5px] rounded-full bg-rose-400" style="animation-delay: 0s;"></span>
                    <span class="vl-mini-bar w-[2.5px] rounded-full bg-white" style="animation-delay: 0.16s;"></span>
                    <span class="vl-mini-bar w-[2.5px] rounded-full bg-rose-300" style="animation-delay: 0.32s;"></span>
                  </div>
                {:else}
                  <span>{SPOKEN_TTS_REGION_FLAGS[v.variety] || SPOKEN_TTS_LANGUAGE_FLAGS[v.lang] || '🌐'}</span>
                {/if}
              </div>

              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2">
                  <span class="truncate text-sm font-semibold {isLight ? 'text-zinc-900' : 'text-zinc-100'}">
                    {cleanVoiceTitle(v)}
                  </span>
                  {#if selectedVoice === v.id}
                    <span class="shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold {isLight
                      ? 'border-rose-300 bg-rose-50 text-rose-700'
                      : 'border-rose-400/40 bg-red-600/20 text-rose-100'}">
                      Active
                    </span>
                  {/if}
                </div>
                <p
                  class="mt-0.5 truncate text-xs {isLight ? 'text-zinc-500' : 'text-zinc-400/90'}"
                  dir={v.lang === 'ur' || v.lang === 'ar' || v.lang === 'fa' ? 'rtl' : 'ltr'}
                >
                  {SPOKEN_TTS_SAMPLE_TEXTS[v.lang] || SPOKEN_TTS_SAMPLE_TEXTS.en}
                </p>
              </div>
            </div>

            <!-- Col 2: Region Code -->
            <div class="hidden md:flex items-center">
              <span class="rounded-lg border px-2 py-1 font-mono text-[11px] font-medium tabular-nums {isLight
                ? 'border-zinc-200 bg-zinc-100 text-zinc-700'
                : 'border-white/10 bg-black/45 text-zinc-300'}">
                {v.variety || v.lang.toUpperCase()}
              </span>
            </div>

            <!-- Col 3: Gender Pill -->
            <div class="hidden md:flex items-center">
              <span class="inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium {v.gender === 'Female'
                ? isLight
                  ? 'border-rose-200 bg-rose-50 text-rose-700'
                  : 'border-rose-400/30 bg-red-600/18 text-rose-100'
                : isLight
                  ? 'border-zinc-300 bg-zinc-100 text-zinc-700'
                  : 'border-white/12 bg-white/[0.05] text-zinc-200'}">
                <span class="h-1.5 w-1.5 rounded-full {v.gender === 'Female' ? 'bg-rose-400' : 'bg-zinc-400'}"></span>
                <span>{v.gender}</span>
              </span>
            </div>

            <!-- Col 4: Inline Audio Player (Fixed Aligned Width) -->
            <div class="flex items-center justify-between gap-2 md:justify-start">
              <div class="flex w-full items-center gap-2.5 rounded-full border px-2 py-1.5 transition-all md:w-[232px] {playingId === v.id
                ? isLight
                  ? 'border-rose-300 bg-rose-50'
                  : 'border-rose-400/45 bg-black/75 shadow-[0_0_22px_rgba(225,29,72,0.28)]'
                : isLight
                  ? 'border-zinc-200 bg-zinc-50'
                  : 'border-white/[0.1] bg-black/50 group-hover:border-white/20'}">
                <button
                  type="button"
                  onclick={() => togglePlay(v)}
                  aria-label={playingId === v.id ? `Pause ${v.label}` : `Preview ${v.label}`}
                  class="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full transition-all duration-150 {playingId === v.id
                    ? 'bg-red-600 text-white shadow-[0_0_16px_rgba(225,29,72,0.65)]'
                    : isLight
                      ? 'bg-zinc-200 text-zinc-800 hover:bg-rose-600 hover:text-white'
                      : 'bg-white/[0.1] text-zinc-100 hover:bg-red-600 hover:text-white'}"
                >
                  {#if playingId === v.id}
                    <svg class="h-3 w-3" viewBox="0 0 24 24" fill="currentColor">
                      <rect x="6" y="5" width="4" height="14" rx="1" />
                      <rect x="14" y="5" width="4" height="14" rx="1" />
                    </svg>
                  {:else}
                    <svg class="h-3 w-3 translate-x-[0.5px]" viewBox="0 0 24 24" fill="currentColor">
                      <polygon points="6,4 20,12 6,20" />
                    </svg>
                  {/if}
                </button>

                <!-- Waveform Progress -->
                <div class="flex h-5 flex-1 items-center gap-[2px]" aria-hidden="true">
                  {#each WAVE_BARS as h, idx (idx)}
                    <span
                      class="flex-1 rounded-full transition-all duration-150 {playingId === v.id && idx / WAVE_BARS.length <= progress
                        ? 'bg-rose-500'
                        : isLight
                          ? 'bg-zinc-300'
                          : 'bg-white/20'}"
                      style="height: {Math.max(22, h)}%;"
                    ></span>
                  {/each}
                </div>

                <!-- Duration -->
                <span class="w-8 pr-1 text-right font-mono text-[10px] tabular-nums {playingId === v.id
                  ? isLight ? 'text-rose-700' : 'text-rose-200'
                  : isLight ? 'text-zinc-500' : 'text-zinc-400'}">
                  {playingId === v.id ? formatSec(elapsedSec) : '0:05'}
                </span>
              </div>

              <!-- Mobile Use Button -->
              <button
                type="button"
                onclick={() => onUseVoice(v)}
                class="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-3.5 py-2 text-xs font-semibold transition-all md:hidden {selectedVoice === v.id
                  ? 'border border-rose-400/50 bg-gradient-to-r from-red-600/45 to-rose-700/35 text-white shadow-[0_0_16px_rgba(225,29,72,0.3)]'
                  : isLight
                    ? 'border border-zinc-300 bg-white text-zinc-800'
                    : 'border border-white/15 bg-white/[0.06] text-zinc-100'}"
              >
                <span>{selectedVoice === v.id ? 'Active' : 'Use'}</span>
              </button>
            </div>

            <!-- Col 5: Desktop Action Button (Aligned Right) -->
            <div class="hidden justify-end md:flex">
              <button
                type="button"
                onclick={() => onUseVoice(v)}
                class="inline-flex w-[86px] cursor-pointer items-center justify-center gap-1 rounded-full py-2 text-xs font-semibold transition-all duration-150 {selectedVoice === v.id
                  ? 'border border-rose-400/50 bg-gradient-to-r from-red-600/45 to-rose-700/35 text-white shadow-[0_0_18px_rgba(225,29,72,0.32)]'
                  : isLight
                    ? 'border border-zinc-300 bg-white text-zinc-800 hover:border-zinc-900 hover:bg-zinc-900 hover:text-white'
                    : 'border border-white/15 bg-white/[0.05] text-zinc-200 hover:border-rose-400/50 hover:bg-red-600/25 hover:text-white'}"
              >
                <span>{selectedVoice === v.id ? 'Active' : 'Use'}</span>
                <svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M5 12h14M12 5l7 7-7 7" />
                </svg>
              </button>
            </div>
          </div>
        {/each}
      {/if}
    </div>

    <!-- Subtle bottom fade mask so scrolled rows blend softly into obsidian edge -->
    {#if filteredVoices.length > 6}
      <div
        class="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-10 bg-gradient-to-t {isLight
          ? 'from-white via-white/60 to-transparent'
          : 'from-[#070305] via-[#070305]/65 to-transparent'}"
        aria-hidden="true"
      ></div>
    {/if}
  </div>
</section>

<style>
  /* Hide horizontal scrollbar on language strip */
  .vs-tabs-strip {
    scrollbar-width: none;
    -ms-overflow-style: none;
  }
  .vs-tabs-strip::-webkit-scrollbar {
    display: none;
  }

  /* Match exact mascot dark-silver vertical scrollbar from app.css */
  .vs-list-scroll {
    scrollbar-width: thin;
    scrollbar-color: rgba(161, 161, 170, 0.34) #070708;
  }
  .vs-list-scroll::-webkit-scrollbar {
    width: 6px;
  }
  .vs-list-scroll::-webkit-scrollbar-track {
    background: rgba(7, 7, 8, 0.85);
  }
  .vs-list-scroll::-webkit-scrollbar-thumb {
    background: linear-gradient(180deg, rgba(212, 212, 216, 0.38), rgba(113, 113, 122, 0.32));
    border-radius: 9999px;
  }
  .vs-list-scroll::-webkit-scrollbar-thumb:hover {
    background: linear-gradient(180deg, rgba(244, 244, 245, 0.58), rgba(161, 161, 170, 0.45));
  }

  /* Animated header SVG equalizer & studio emblem */
  .vl-eq-bar {
    transform-box: fill-box;
    transform-origin: center;
    animation: vlEqPulse 1.6s ease-in-out infinite alternate;
  }
  @keyframes vlEqPulse {
    0% { transform: scaleY(0.45); }
    100% { transform: scaleY(1); }
  }
  .vl-orbit {
    transform-box: fill-box;
    transform-origin: center;
    animation: vlSpin 24s linear infinite;
  }
  @keyframes vlSpin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }
  .vl-pulse-ring {
    transform-box: fill-box;
    transform-origin: center;
    animation: vlRingPulse 2.4s ease-out infinite;
  }
  @keyframes vlRingPulse {
    0% { transform: scale(0.92); opacity: 0.55; }
    100% { transform: scale(1.22); opacity: 0; }
  }
  .vl-wave-path-slow {
    animation: vlDash 12s linear infinite;
  }
  @keyframes vlDash {
    to { stroke-dashoffset: -48; }
  }
  .vl-mini-bar {
    height: 100%;
    animation: vlMiniBounce 0.7s ease-in-out infinite alternate;
  }
  @keyframes vlMiniBounce {
    0% { height: 28%; }
    100% { height: 100%; }
  }

  /* Open offer strip animations */
  .vl-offer-grid {
    background-image: radial-gradient(rgba(251, 113, 133, 0.35) 1px, transparent 1px);
    background-size: 24px 24px;
    mask-image: radial-gradient(ellipse 75% 85% at 50% 45%, #000 10%, transparent 78%);
    -webkit-mask-image: radial-gradient(ellipse 75% 85% at 50% 45%, #000 10%, transparent 78%);
  }
  .vl-offer-wave {
    animation: vlOfferDash 16s linear infinite;
  }
  .vl-offer-wave-rev {
    animation: vlOfferDash 22s linear infinite reverse;
  }
  .vl-orbit-rev {
    transform-box: fill-box;
    transform-origin: center;
    animation: vlSpin 32s linear infinite reverse;
  }
  @keyframes vlOfferDash {
    to { stroke-dashoffset: -72; }
  }
  .vl-colon-blink {
    animation: vlColonPulse 1s ease-in-out infinite;
  }
  @keyframes vlColonPulse {
    0%, 100% { opacity: 0.9; }
    50% { opacity: 0.25; }
  }
  .vl-float-dot {
    animation: vlFloatY 3.6s ease-in-out infinite;
  }
  .vl-float-dot-slow {
    animation: vlFloatY 5.2s ease-in-out infinite reverse;
  }
  @keyframes vlFloatY {
    0%, 100% { transform: translateY(0); opacity: 0.5; }
    50% { transform: translateY(-10px); opacity: 1; }
  }
  .vl-shimmer-btn::after {
    content: '';
    position: absolute;
    inset: 0;
    transform: translateX(-120%);
    background: linear-gradient(105deg, transparent 25%, rgba(255, 255, 255, 0.28) 50%, transparent 75%);
    animation: vlBtnShimmer 3.8s ease-in-out infinite;
  }
  @keyframes vlBtnShimmer {
    0%, 55% { transform: translateX(-120%); }
    100% { transform: translateX(120%); }
  }
</style>
