<script lang="ts">
  import { onDestroy } from 'svelte'
  import {
    CHEAP_VOICES_LANGUAGES,
    CHEAP_VOICES_LANGUAGE_NAMES,
    CHEAP_VOICES_LANGUAGE_FLAGS,
    CHEAP_VOICES_REGION_FLAGS,
    CHEAP_VOICES_NATIVE_VOICES,
    CHEAP_VOICES_SAMPLE_TEXTS,
    type CheapVoice,
  } from '../lib/cheapVoicesCatalog'
  import VoiceCountBanner from './VoiceCountBanner.svelte'

  let {
    theme = 'dark',
    selectedVoice = '',
    showOffer = true,
    onUseVoice,
    onClaimOffer,
  }: {
    theme?: 'dark' | 'light'
    selectedVoice?: string
    showOffer?: boolean
    onUseVoice: (voice: CheapVoice) => void
    onClaimOffer?: () => void
  } = $props()

  // Live countdown offer banner (can be dismissed by the user)
  let showOfferBanner = $state(true)
  let offerSecondsLeft = $state(13 * 3600 + 31 * 60 + 50)
  const offerHours = $derived(String(Math.floor(offerSecondsLeft / 3600)).padStart(2, '0'))
  const offerMinutes = $derived(String(Math.floor((offerSecondsLeft % 3600) / 60)).padStart(2, '0'))
  const offerSeconds = $derived(String(offerSecondsLeft % 60).padStart(2, '0'))
  const offerTimer = setInterval(() => {
    if (offerSecondsLeft > 0) offerSecondsLeft -= 1
  }, 1000)

  // Decorative acoustic waveform for the offer progress track
  const OFFER_WAVE_BARS = Array.from({ length: 96 }, (_, i) => {
    const envelope = Math.sin((i / 95) * Math.PI)
    const spike = Math.abs(Math.sin(i * 1.73) * Math.cos(i * 0.41))
    const accent = i % 19 === 9 ? 0.45 : 0
    return Math.max(0.08, Math.min(1, (0.14 + spike * 0.62 + accent) * (0.5 + envelope * 0.6)))
  })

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
    for (const v of CHEAP_VOICES_NATIVE_VOICES) {
      map[v.lang] = (map[v.lang] || 0) + 1
    }
    return map
  })

  const filteredVoices = $derived.by(() => {
    const q = searchQuery.trim().toLowerCase()
    return CHEAP_VOICES_NATIVE_VOICES.filter((v) => {
      if (activeLang !== 'all' && v.lang !== activeLang) return false
      if (genderFilter !== 'all' && v.gender !== genderFilter) return false
      if (q) {
        const langName = (CHEAP_VOICES_LANGUAGE_NAMES[v.lang] || '').toLowerCase()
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

  function cleanVoiceTitle(v: CheapVoice): string {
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

  function pickBrowserVoice(v: CheapVoice): SpeechSynthesisVoice | null {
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

  function togglePlay(v: CheapVoice) {
    if (playingId === v.id) {
      stopPlayback()
      return
    }
    stopPlayback()
    playingId = v.id
    const sample = CHEAP_VOICES_SAMPLE_TEXTS[v.lang] || CHEAP_VOICES_SAMPLE_TEXTS.en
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
  class="relative z-10 mx-auto w-full max-w-[1720px] overflow-x-clip px-4 sm:px-8 lg:px-16 {showOffer ? 'pt-16 sm:pt-24 lg:pt-32' : 'pt-10 sm:pt-14 lg:pt-16'} pb-12"
>
  <!-- Limited-Time Offer: Countdown Card + Pro Upgrade Ticket -->
  {#if showOffer && showOfferBanner}
    <div class="relative z-10 mb-12 sm:mb-16">

      <div class="relative z-10 mx-auto grid max-w-[1460px] grid-cols-1 items-center gap-10 lg:grid-cols-[minmax(0,1.85fr)_minmax(320px,0.95fr)] lg:gap-12">
        <!-- LEFT: Countdown + Promotional Offer Card -->
        <div
          class="vl-offer-card relative overflow-hidden rounded-[24px] border px-5 py-5 sm:rounded-[26px] sm:px-10 sm:py-7 xl:px-14 xl:py-8 {isLight
            ? 'border-zinc-200 bg-gradient-to-br from-white via-rose-50/40 to-white shadow-[0_24px_60px_-32px_rgba(190,18,60,0.25)]'
            : 'border-white/[0.11] bg-[linear-gradient(140deg,#171316_0%,#110d10_55%,#0d0a0c_100%)] shadow-[0_30px_80px_-40px_rgba(0,0,0,0.9)]'}"
        >
          <!-- Inner radial highlights + top rim light -->
          <div
            class="pointer-events-none absolute inset-0 {isLight
              ? 'bg-[radial-gradient(ellipse_55%_45%_at_80%_70%,rgba(225,29,72,0.10),transparent_70%)]'
              : 'bg-[radial-gradient(ellipse_60%_55%_at_78%_68%,rgba(225,29,72,0.18),transparent_70%),radial-gradient(ellipse_45%_40%_at_10%_10%,rgba(190,18,60,0.11),transparent_70%)]'}"
            aria-hidden="true"
          ></div>
          <div class="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-rose-400/40 to-transparent" aria-hidden="true"></div>

          <!-- Decorative orbital seal + flowing acoustic ribbons -->
          <svg
            class="vl-offer-decor pointer-events-none absolute bottom-0 right-[-26%] h-[230px] w-[300px] sm:bottom-2 sm:right-[-16%] sm:h-[300px] sm:w-[400px] lg:bottom-4 lg:right-[-12%] lg:h-[350px] lg:w-[480px] {isLight
              ? 'opacity-[0.35] sm:opacity-[0.6] lg:opacity-[0.78]'
              : 'opacity-40 sm:opacity-75 lg:opacity-95'}"
            viewBox="0 0 430 365"
            overflow="visible"
            fill="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="vlRibbonGrad" x1="110" y1="240" x2="430" y2="50" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#f43f5e" stop-opacity="0.06" />
                <stop offset="45%" stop-color="#fb7185" stop-opacity="0.65" />
                <stop offset="100%" stop-color="#e11d48" stop-opacity="0.06" />
              </linearGradient>
              <radialGradient id="vlSealGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stop-color="#f43f5e" stop-opacity="0.32" />
                <stop offset="100%" stop-color="#f43f5e" stop-opacity="0" />
              </radialGradient>
            </defs>

            <!-- Ambient seal glow -->
            <circle cx="172" cy="212" r="140" fill="url(#vlSealGlow)" />

            <!-- Flowing sine-wave ribbon fan -->
            <path d="M108 224 C 214 240, 244 90, 324 80 S 390 36, 430 14" stroke="url(#vlRibbonGrad)" stroke-width="0.8" opacity="0.35" />
            <path d="M108 228 C 214 244, 244 98, 324 88 S 390 44, 430 22" stroke="url(#vlRibbonGrad)" stroke-width="0.85" opacity="0.45" />
            <path d="M110 232 C 210 258, 250 120, 330 104 S 395 64, 430 42" stroke="url(#vlRibbonGrad)" stroke-width="1.15" />
            <path d="M110 236 C 206 272, 262 142, 336 120 S 400 84, 430 62" stroke="url(#vlRibbonGrad)" stroke-width="1.1" opacity="0.9" />
            <path d="M110 240 C 202 286, 272 164, 342 136 S 404 104, 430 82" stroke="url(#vlRibbonGrad)" stroke-width="1" opacity="0.78" />
            <path d="M110 244 C 198 300, 282 186, 348 152 S 408 124, 430 102" stroke="url(#vlRibbonGrad)" stroke-width="0.95" opacity="0.62" />
            <path d="M110 248 C 194 314, 292 208, 354 168 S 412 144, 430 122" stroke="url(#vlRibbonGrad)" stroke-width="0.9" opacity="0.48" />
            <path d="M110 252 C 190 326, 298 230, 360 184 S 416 164, 430 142" stroke="url(#vlRibbonGrad)" stroke-width="0.8" opacity="0.32" />

            <!-- Concentric dashed orbital rings -->
            <circle class="vl-orbit" cx="172" cy="212" r="128" stroke="#f43f5e" stroke-opacity="0.5" stroke-width="1.1" stroke-dasharray="3 9" />
            <circle class="vl-orbit-rev" cx="172" cy="212" r="110" stroke="#fb7185" stroke-opacity="0.6" stroke-width="1.2" stroke-dasharray="2 6" />
            <circle cx="172" cy="212" r="92" stroke="#f43f5e" stroke-opacity="0.5" stroke-width="9" stroke-dasharray="1.6 6.6" />
            <circle cx="172" cy="212" r="74" stroke="rgba(255,255,255,0.16)" stroke-width="1" />
            <image href="/female-voice-emblem.svg?v=8" x="112" y="152" width="120" height="120" />
          </svg>

          <div class="relative z-10">
            <!-- Giant countdown digits -->
            <div class="flex items-start gap-2 font-mono tabular-nums select-none sm:gap-5 lg:gap-4 xl:gap-8" aria-label="Offer countdown timer">
              <div class="flex flex-col items-center">
                <span class="text-[42px] font-extrabold leading-none tracking-[-0.05em] sm:text-[68px] lg:text-[64px] xl:text-[94px] {isLight ? 'text-zinc-900' : 'vl-timer-num'}">
                  {offerHours}
                </span>
                <span class="mt-2 text-[9px] font-semibold uppercase tracking-[0.22em] sm:mt-3 sm:text-[10px] sm:tracking-[0.30em] {isLight ? 'text-zinc-500' : 'text-zinc-500'}">HRS</span>
              </div>

              <span class="vl-colon-blink text-[34px] font-light leading-none sm:text-[56px] lg:text-[52px] xl:text-[78px] {isLight ? 'text-rose-400' : 'text-rose-400/85'}">:</span>

              <div class="flex flex-col items-center">
                <span class="text-[42px] font-extrabold leading-none tracking-[-0.05em] sm:text-[68px] lg:text-[64px] xl:text-[94px] {isLight ? 'text-zinc-900' : 'vl-timer-num'}">
                  {offerMinutes}
                </span>
                <span class="mt-2 text-[9px] font-semibold uppercase tracking-[0.22em] sm:mt-3 sm:text-[10px] sm:tracking-[0.30em] {isLight ? 'text-zinc-500' : 'text-zinc-500'}">MIN</span>
              </div>

              <span class="vl-colon-blink text-[34px] font-light leading-none sm:text-[56px] lg:text-[52px] xl:text-[78px] {isLight ? 'text-rose-400' : 'text-rose-400/85'}">:</span>

              <div class="flex flex-col items-center">
                <span class="text-[42px] font-extrabold leading-none tracking-[-0.05em] sm:text-[68px] lg:text-[64px] xl:text-[94px] {isLight ? 'text-rose-600' : 'vl-timer-num-accent'}">
                  {offerSeconds}
                </span>
                <span class="mt-2 text-[9px] font-semibold uppercase tracking-[0.22em] sm:mt-3 sm:text-[10px] sm:tracking-[0.30em] {isLight ? 'text-rose-500' : 'text-rose-300/85'}">SEC</span>
              </div>
            </div>

            <!-- Waveform progress track -->
            <div class="mt-4 flex items-center sm:mt-5" aria-hidden="true">
              <span class="h-3 w-3 shrink-0 rounded-full bg-rose-500 shadow-[0_0_16px_4px_rgba(244,63,94,0.9)]"></span>
              <div class="relative h-10 flex-1">
                <div class="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-gradient-to-r from-rose-500/75 via-zinc-500/30 to-zinc-600/25"></div>
                <div class="absolute left-0 top-1/2 h-[2px] w-[44%] -translate-y-1/2 rounded-full bg-gradient-to-r from-rose-500 to-rose-400 shadow-[0_0_14px_rgba(244,63,94,0.85)]"></div>
                <svg class="vl-offer-waveform relative h-full w-full" viewBox="0 0 600 32" preserveAspectRatio="none" fill="none">
                  {#each OFFER_WAVE_BARS as bar, i}
                    <rect
                      x={i * 6.25 + 1}
                      y={16 - bar * 14}
                      width="2"
                      height={bar * 28}
                      rx="1"
                      fill={i < 42 ? '#fb7185' : (isLight ? '#a1a1aa' : '#71717a')}
                      opacity={i < 42 ? (0.45 + bar * 0.55).toFixed(2) : (0.18 + bar * 0.30).toFixed(2)}
                    />
                  {/each}
                </svg>
              </div>
              <span class="h-2.5 w-2.5 shrink-0 rounded-full {isLight ? 'bg-zinc-400' : 'bg-zinc-600'}"></span>
            </div>

            <!-- Promotional headline -->
            <div class="relative mt-5 sm:mt-7 lg:mt-8 xl:mt-10">
              <div class="relative z-10">
                <p class="max-w-md text-[14px] leading-relaxed sm:text-[16px] {isLight ? 'text-zinc-600' : 'text-zinc-300/85'}">
                  Unlock unlimited speech synthesis, cloning, and streaming.
                </p>

                <div class="mt-1.5 text-[52px] font-black leading-[0.92] tracking-[-0.05em] sm:text-[84px] lg:text-[76px] xl:text-[116px] {isLight ? 'text-zinc-900' : 'vl-offer-gradient-text'}">
                  50% OFF
                </div>
              </div>

              <!-- Subtle outlined "TODAY DEAL" background watermark matching "50% OFF" width -->
              <div
                class="pointer-events-none relative z-0 mt-1 flex select-none items-center gap-3 whitespace-nowrap"
                aria-hidden="true"
              >
                <span class="vl-today-bg-text {isLight ? 'vl-today-bg-light' : ''} text-[34px] font-black uppercase leading-none tracking-[0.02em] sm:text-[54px] lg:text-[49px] xl:text-[74px]">
                  TODAY DEAL
                </span>
                <span class="hidden h-[1.5px] w-12 bg-gradient-to-r from-rose-500/45 to-transparent sm:block xl:w-16"></span>
              </div>
            </div>
          </div>
        </div>

        <!-- RIGHT: Tilted Pro Upgrade Ticket Card -->
        <div class="relative mx-auto w-full max-w-[420px] pt-4 lg:pt-0">
          <!-- Stacked ghost card behind -->
          <div
            class="vl-offer-ghost pointer-events-none absolute inset-x-0 -bottom-4 top-7 rounded-[26px] border {isLight
              ? 'border-zinc-200 bg-white/60'
              : 'border-white/[0.09] bg-white/[0.025]'}"
            aria-hidden="true"
          ></div>

          <div
            class="vl-offer-ticket relative rounded-[24px] border px-5 pb-7 pt-8 text-center sm:rounded-[26px] sm:px-8 sm:pb-8 sm:pt-9 {isLight
              ? 'border-rose-200 bg-gradient-to-b from-white via-white to-rose-50/80 shadow-[0_28px_70px_-34px_rgba(190,18,60,0.3)]'
              : 'border-rose-400/50 bg-[linear-gradient(160deg,#26181d_0%,#181114_52%,#120d10_100%)] shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9),0_0_60px_-24px_rgba(225,29,72,0.45),0_0_0_1px_rgba(251,113,133,0.10)]'}"
          >
            <!-- Inner clipped glows -->
            <div class="pointer-events-none absolute inset-0 overflow-hidden rounded-[26px]" aria-hidden="true">
              <div class="absolute -left-10 bottom-0 h-48 w-48 rounded-full bg-rose-600/25 blur-[65px]"></div>
              <div class="absolute -right-10 top-0 h-44 w-44 rounded-full bg-rose-500/18 blur-[65px]"></div>
              <div class="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-rose-300/70 to-transparent"></div>
            </div>

            <!-- Dismiss -->
            <button
              type="button"
              aria-label="Dismiss offer"
              onclick={() => { showOfferBanner = false }}
              class="absolute right-3.5 top-3.5 z-20 inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border transition-colors sm:right-4 sm:top-4 sm:h-7 sm:w-7 {isLight
                ? 'border-zinc-200 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-800'
                : 'border-white/10 bg-black/25 text-zinc-400 hover:border-rose-400/45 hover:bg-rose-500/15 hover:text-white'}"
            >
              <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>

            <div class="relative z-10">
              <span class="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[10px] font-extrabold uppercase tracking-[0.16em] {isLight
                ? 'border-rose-300/70 bg-rose-50 text-rose-600'
                : 'border-rose-400/45 bg-rose-500/15 text-rose-200'}">
                <svg class="h-3 w-3 text-rose-400" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.3 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8L12 2Z" />
                </svg>
                Today Deal
              </span>

              <h3 class="mt-5 text-[30px] font-extrabold leading-[1.05] tracking-[-0.035em] sm:text-[36px] lg:text-[34px] xl:text-[46px] {isLight ? 'text-zinc-900' : 'vl-ticket-heading'}">
                <span class="whitespace-nowrap">Upgrade to</span><br />Pro Plan
              </h3>

              <p class="mx-auto mt-3.5 max-w-[290px] text-[14px] leading-relaxed {isLight ? 'text-zinc-600' : 'text-rose-100/80'}">
                Lock in <span class="font-bold {isLight ? 'text-rose-600' : 'text-rose-200'}">50% off</span> monthly credits before the timer hits zero.
              </p>

              <!-- Feature pills -->
              <div class="mt-5 flex flex-wrap items-center justify-center gap-2">
                <span class="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-medium {isLight
                  ? 'border-zinc-200 bg-white/80 text-zinc-700'
                  : 'border-white/15 bg-white/[0.06] text-zinc-200'}">
                  <svg class="h-3.5 w-3.5 text-rose-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <rect x="9" y="2" width="6" height="12" rx="3" />
                    <path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3" />
                  </svg>
                  TTS Voices
                </span>
                <span class="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-medium {isLight
                  ? 'border-zinc-200 bg-white/80 text-zinc-700'
                  : 'border-white/15 bg-white/[0.06] text-zinc-200'}">
                  <svg class="h-3.5 w-3.5 text-rose-400" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8Z" />
                  </svg>
                  Fast STT
                </span>
                <span class="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-medium {isLight
                  ? 'border-zinc-200 bg-white/80 text-zinc-700'
                  : 'border-white/15 bg-white/[0.06] text-zinc-200'}">
                  <svg class="h-3.5 w-3.5 text-rose-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M2 10v3M6 6v11M10 3v18M14 8v7M18 5v13M22 10v3" />
                  </svg>
                  Voice Clone
                </span>
              </div>

              <!-- Ticket perforation with side notches -->
              <div class="relative -mx-5 my-6 flex items-center sm:-mx-8 sm:my-7">
                <span
                  class="vl-ticket-notch absolute -left-2.5 top-1/2 h-5 w-5 -translate-y-1/2 rounded-full {isLight
                    ? 'bg-[#fff1f2]'
                    : 'bg-[#0a0608]'}"
                  aria-hidden="true"
                ></span>
                <div class="h-px w-full border-t border-dashed {isLight ? 'border-rose-200' : 'border-white/25'}"></div>
                <span
                  class="vl-ticket-notch absolute -right-2.5 top-1/2 h-5 w-5 -translate-y-1/2 rounded-full {isLight
                    ? 'bg-[#fff1f2]'
                    : 'bg-[#0a0608]'}"
                  aria-hidden="true"
                ></span>
              </div>

              <!-- Claim CTA -->
              <button
                type="button"
                onclick={() => onClaimOffer?.()}
                class="vl-shimmer-btn group relative inline-flex w-full cursor-pointer items-center justify-center gap-2 overflow-hidden rounded-full bg-gradient-to-r from-[#fb7185] via-[#f43f5e] to-[#be123c] px-6 py-4 text-[14px] font-extrabold uppercase tracking-[0.15em] text-white shadow-[0_12px_34px_-8px_rgba(225,29,72,0.85),inset_0_1px_0_rgba(255,255,255,0.35)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_16px_44px_-8px_rgba(225,29,72,1)] active:scale-[0.98]"
              >
                <span class="relative z-10">Claim 50% Off</span>
                <svg class="relative z-10 h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M5 12h14M12 5l7 7-7 7" />
                </svg>
              </button>

              <p class="mt-3 text-[10px] xl:text-[11px] {isLight ? 'text-zinc-500' : 'text-zinc-400/80'}">
                <span class="text-rose-400">•</span> Cancel anytime
                <span class="mx-1 {isLight ? 'text-zinc-300' : 'text-white/20'}">|</span>
                <span class="text-rose-400">•</span> Lock-in pricing guaranteed
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  {/if}

  <!-- 25K+ Voices Animated Waveform Banner (above Voice Library) -->
  <VoiceCountBanner {theme} />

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
      class="relative hidden shrink-0 items-center justify-end md:flex"
      aria-hidden="true"
    >
      <svg class="relative z-10 h-24 w-[440px] lg:h-28 lg:w-[520px]" viewBox="0 0 300 64" fill="none">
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
      class="vs-tabs-strip relative z-10 flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto overscroll-x-contain px-1 py-0.5 scroll-smooth"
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
            : 'bg-white/[0.08] text-zinc-400'}">{CHEAP_VOICES_NATIVE_VOICES.length}</span>
      </button>

      <div class="h-5 w-px shrink-0 {isLight ? 'bg-zinc-200' : 'bg-white/10'}" aria-hidden="true"></div>

      {#each CHEAP_VOICES_LANGUAGES as code (code)}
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
          <span class="text-sm leading-none">{CHEAP_VOICES_LANGUAGE_FLAGS[code] || '🌐'}</span>
          <span>{CHEAP_VOICES_LANGUAGE_NAMES[code] || code.toUpperCase()}</span>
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
      class="relative z-10 flex flex-wrap items-center justify-between gap-2.5 border-b px-4 py-3 sm:gap-3 sm:px-5 lg:px-5 xl:px-6 {isLight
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
          class="w-full rounded-xl border py-1.5 pl-9 pr-3 text-base outline-none transition-colors sm:text-xs {isLight
            ? 'border-zinc-200 bg-white text-zinc-800 placeholder:text-zinc-400 focus:border-zinc-400'
            : 'border-rose-500/20 bg-black/50 text-zinc-100 placeholder:text-zinc-500 focus:border-rose-400/55'}"
        />
      </div>

      <div class="flex flex-wrap items-center gap-1.5">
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
      class="relative z-10 hidden items-center border-b py-3 text-[10px] font-semibold uppercase tracking-[0.16em] lg:grid lg:grid-cols-[minmax(0,1.65fr)_96px_88px_216px_92px] lg:gap-3 lg:px-5 xl:grid-cols-[minmax(0,1.65fr)_120px_96px_240px_96px] xl:gap-4 xl:px-6 {isLight
        ? 'border-zinc-200 bg-zinc-50/70 text-zinc-500'
        : 'border-white/[0.06] bg-black/25 text-zinc-400'}"
    >
      <div class="flex items-center gap-2">
        <span>
          {activeLang === 'all'
            ? 'All Voices'
            : `${CHEAP_VOICES_LANGUAGE_NAMES[activeLang] || activeLang} Voices`}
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

    <!-- Mobile & Tablet header -->
    <div
      class="relative z-10 flex items-center justify-between border-b px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] sm:px-5 lg:hidden {isLight
        ? 'border-zinc-200 bg-zinc-50 text-zinc-500'
        : 'border-white/[0.06] bg-black/25 text-zinc-400'}"
    >
      <span>{activeLang === 'all' ? 'All Voices' : `${CHEAP_VOICES_LANGUAGE_FLAGS[activeLang] || ''} ${CHEAP_VOICES_LANGUAGE_NAMES[activeLang] || activeLang}`}</span>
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
            class="group grid grid-cols-1 items-center gap-3 px-4 py-3.5 transition-colors sm:px-5 md:grid-cols-[minmax(0,1fr)_auto] md:gap-4 lg:grid-cols-[minmax(0,1.65fr)_96px_88px_216px_92px] lg:gap-3 lg:px-5 xl:grid-cols-[minmax(0,1.65fr)_120px_96px_240px_96px] xl:gap-4 xl:px-6 {playingId === v.id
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
                  <span>{CHEAP_VOICES_REGION_FLAGS[v.variety] || CHEAP_VOICES_LANGUAGE_FLAGS[v.lang] || '🌐'}</span>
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
                  {CHEAP_VOICES_SAMPLE_TEXTS[v.lang] || CHEAP_VOICES_SAMPLE_TEXTS.en}
                </p>
                <div class="mt-1.5 flex flex-wrap items-center gap-1.5 lg:hidden">
                  <span class="rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums {isLight
                    ? 'border-zinc-200 bg-zinc-100 text-zinc-700'
                    : 'border-white/10 bg-black/45 text-zinc-300'}">
                    {v.variety || v.lang.toUpperCase()}
                  </span>
                  <span class="inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium {v.gender === 'Female'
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
              </div>
            </div>

            <!-- Col 2: Region Code -->
            <div class="hidden lg:flex items-center">
              <span class="rounded-lg border px-2 py-1 font-mono text-[11px] font-medium tabular-nums {isLight
                ? 'border-zinc-200 bg-zinc-100 text-zinc-700'
                : 'border-white/10 bg-black/45 text-zinc-300'}">
                {v.variety || v.lang.toUpperCase()}
              </span>
            </div>

            <!-- Col 3: Gender Pill -->
            <div class="hidden lg:flex items-center">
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

            <!-- Col 4: Inline Audio Player (Fixed Aligned Width on Desktop) -->
            <div class="flex min-w-0 items-center justify-between gap-2 lg:justify-start">
              <div class="flex min-w-0 flex-1 items-center gap-2 rounded-full border px-2 py-1.5 transition-all sm:gap-2.5 md:w-[196px] md:flex-none lg:w-[208px] xl:w-[232px] {playingId === v.id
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
                <div class="flex h-5 min-w-0 flex-1 items-center gap-[1.5px] sm:gap-[2px]" aria-hidden="true">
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

              <!-- Mobile & Tablet Use Button -->
              <button
                type="button"
                onclick={() => onUseVoice(v)}
                class="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-3.5 py-2 text-xs font-semibold transition-all lg:hidden {selectedVoice === v.id
                  ? 'border border-rose-400/50 bg-gradient-to-r from-red-600/45 to-rose-700/35 text-white shadow-[0_0_16px_rgba(225,29,72,0.3)]'
                  : isLight
                    ? 'border border-zinc-300 bg-white text-zinc-800'
                    : 'border border-white/15 bg-white/[0.06] text-zinc-100'}"
              >
                <span>{selectedVoice === v.id ? 'Active' : 'Use'}</span>
              </button>
            </div>

            <!-- Col 5: Desktop Action Button (Aligned Right) -->
            <div class="hidden justify-end lg:flex">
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

  /* Two-card limited-time offer showcase */
  .vl-ticket-heading {
    background: linear-gradient(180deg, #ffffff 0%, #ffe4e6 100%);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
  }
  .vl-timer-num {
    background: linear-gradient(180deg, #fff1f2 0%, #fecdd3 55%, #fda4af 100%);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
  }
  .vl-timer-num-accent {
    background: linear-gradient(180deg, #fb7185 0%, #f43f5e 100%);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    filter: drop-shadow(0 0 18px rgba(244, 63, 94, 0.35));
  }
  .vl-offer-gradient-text {
    background: linear-gradient(95deg, #ffffff 0%, #ffe4e6 42%, #fda4af 72%, #f43f5e 100%);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
  }
  .vl-offer-decor {
    animation: vlDecorFloat 9s ease-in-out infinite;
  }
  @keyframes vlDecorFloat {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(-8px); }
  }
  .vl-offer-waveform {
    transform-origin: center;
    animation: vlWaveBreathe 2.6s ease-in-out infinite;
  }
  @keyframes vlWaveBreathe {
    0%, 100% { transform: scaleY(1); }
    50% { transform: scaleY(1.12); }
  }
  .vl-offer-ticket {
    transform: rotate(2.6deg);
    transition: transform 0.35s ease;
  }
  .vl-offer-ghost {
    transform: rotate(-2.2deg) translate(-14px, 10px);
  }
  .vl-offer-ticket:hover {
    transform: rotate(1.2deg) translateY(-4px);
  }
  @media (max-width: 1023px) {
    .vl-offer-ticket,
    .vl-offer-ghost,
    .vl-offer-ticket:hover {
      transform: none;
    }
  }
  .vl-orbit-rev {
    transform-box: fill-box;
    transform-origin: center;
    animation: vlSpin 32s linear infinite reverse;
  }
  .vl-today-bg-text {
    color: transparent;
    -webkit-text-stroke: 1.4px rgba(244, 63, 94, 0.34);
    text-shadow: 0 0 24px rgba(244, 63, 94, 0.14);
  }
  .vl-today-bg-light {
    -webkit-text-stroke: 1.4px rgba(225, 29, 72, 0.24);
    text-shadow: none;
  }
  .vl-colon-blink {
    animation: vlColonPulse 1s ease-in-out infinite;
  }
  @keyframes vlColonPulse {
    0%, 100% { opacity: 0.9; }
    50% { opacity: 0.35; }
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
