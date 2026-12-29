<script lang="ts">
  import { onDestroy, onMount } from 'svelte'
  import {
    CHROME_STT_LANGUAGES,
    STT_MARQUEE_FLAGS,
    STT_REGIONS,
    type SttRegion,
  } from '../../lib/chromeSttLanguages'
  import {
    isExternalHref,
    safeHref,
    type ContactButtonItem,
    type UserProfile,
  } from '../../lib/api'
  import Logo from '../../components/Logo.svelte'
  import SiteIcons from '../../components/SiteIcons.svelte'

  let {
    theme = 'dark',
    user = null,
    contactButtons = [],
    onToggleTheme,
    onBackHome,
    onOpenTts,
    onOpenAuth,
    onOpenDashboard,
    onOpenAdmin,
    onOpenDocs,
    onOpenContact,
    onNavigateHref,
  }: {
    theme?: 'dark' | 'light'
    user?: UserProfile | null
    contactButtons?: ContactButtonItem[]
    onToggleTheme: () => void
    onBackHome: () => void
    onOpenTts: () => void
    onOpenAuth: (mode: 'login' | 'register') => void
    onOpenDashboard: () => void
    onOpenAdmin: () => void
    onOpenDocs: (engine?: 'tts' | 'stt') => void
    onOpenContact: () => void
    onNavigateHref?: (url: string, e?: Event) => void
  } = $props()

  const isLight = $derived(theme === 'light')

  // Ambient drifting particles matching landing & TTS Studio canvas
  const AMBIENT_PARTICLES = Array.from({ length: 130 }, (_, i) => {
    const s = ['h-1 w-1', 'h-1.5 w-1.5', 'h-1 w-1', 'h-1.5 w-1.5 blur-[1px]', 'h-2 w-2 blur-[1px]'][i % 5]
    const c = ['bg-zinc-100', 'bg-zinc-200', 'bg-zinc-300', 'bg-zinc-400', 'bg-rose-100'][(i * 3) % 5]
    const l = `${((i * 37.3 + (i % 7) * 4.1) % 97) + 1.5}%`
    const t = `${((i * 19.7 + Math.floor(i / 10) * 2.3) % 96) + 2}%`
    const d = `${(7.0 + ((i * 17) % 45) / 10).toFixed(1)}s`
    const dl = `${(((i * 13) % 36) / 10).toFixed(1)}s`
    const dr = `${(i % 2 === 0 ? 1 : -1) * (8 + (i % 9))}px`
    const o = (0.22 + ((i * 7) % 26) / 100).toFixed(2)
    return { l, t, s, c, d, dl, dr, o }
  })

  // Default Auto-Detect language option (browser/system locale detection)
  const AUTO_DETECT_LANG = {
    code: 'auto',
    label: 'Auto Detect',
    native: 'Automatic',
    country: 'Browser Default',
    flag: '🌐',
    region: 'Global' as const,
    rtl: false,
  }

  // Split all Chrome/Edge STT languages into 3 alternating auto-scrolling rows
  // Row 1 → right, Row 2 ← left, Row 3 → right
  const STT_LANG_ROWS = (() => {
    const buckets: Array<typeof CHROME_STT_LANGUAGES> = [[], [], []]
    CHROME_STT_LANGUAGES.forEach((item, idx) => {
      buckets[idx % 3].push(item)
    })
    return [
      { id: 'r1', dir: 'right' as const, duration: 132, items: buckets[0] },
      { id: 'r2', dir: 'left' as const, duration: 148, items: buckets[1] },
      { id: 'r3', dir: 'right' as const, duration: 164, items: buckets[2] },
    ]
  })()

  // ── UI & Studio State ───────────────────────────────────────────
  let mobileMenuOpen = $state(false)
  let langPickerOpen = $state(false)
  let langSearch = $state('')
  let activeRegion = $state<'All' | SttRegion>('All')
  let selectedLangCode = $state('auto')
  let transcript = $state('')
  let lastCleared = $state('')
  let showUndo = $state(false)
  let fontSize = $state<'sm' | 'md' | 'lg'>('md')
  let interimText = $state('')
  let isListening = $state(false)
  let browserSupported = $state(true)
  let errorMsg = $state('')
  let copied = $state(false)
  let copiedPrompt = $state(false)
  let sessionSec = $state(0)
  let confidencePct = $state<number | null>(null)
  let micLevels = $state<number[]>(Array.from({ length: 28 }, () => 14))
  let interimScrollEl = $state<HTMLDivElement | null>(null)

  let recognition: any = null
  let baseTranscript = ''
  let finalBuffer = ''
  let sessionTimer: ReturnType<typeof setInterval> | null = null
  let copyTimer: ReturnType<typeof setTimeout> | null = null
  let copyPromptTimer: ReturnType<typeof setTimeout> | null = null
  let undoTimer: ReturnType<typeof setTimeout> | null = null
  let audioCtx: AudioContext | null = null
  let analyser: AnalyserNode | null = null
  let mediaStream: MediaStream | null = null
  let rafId: number | null = null

  const isAutoDetect = $derived(selectedLangCode === 'auto')
  const browserAutoLocale = $derived.by(() => {
    if (typeof navigator === 'undefined') return 'en-US'
    return navigator.language || 'en-US'
  })
  const activeLang = $derived.by(() => {
    if (selectedLangCode === 'auto') {
      const autoRtl = /^(ar|ur|fa|he|ps|sd|yi)\b/i.test(browserAutoLocale)
      return { ...AUTO_DETECT_LANG, native: browserAutoLocale, rtl: autoRtl }
    }
    return CHROME_STT_LANGUAGES.find((l) => l.code === selectedLangCode) || AUTO_DETECT_LANG
  })

  const filteredLanguages = $derived.by(() => {
    const q = langSearch.trim().toLowerCase()
    return CHROME_STT_LANGUAGES.filter((l) => {
      if (activeRegion !== 'All' && l.region !== activeRegion) return false
      if (q) {
        const hay = `${l.label} ${l.native} ${l.country} ${l.code} ${l.region}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  })

  const wordCount = $derived(transcript.trim() ? transcript.trim().split(/\s+/).length : 0)
  const charCount = $derived(transcript.length)
  const formattedTime = $derived(
    `${String(Math.floor(sessionSec / 60)).padStart(2, '0')}:${String(sessionSec % 60).padStart(2, '0')}`,
  )
  const textSizeCls = $derived(
    fontSize === 'sm' ? 'text-[13px] sm:text-sm' : fontSize === 'lg' ? 'text-base sm:text-lg' : 'text-sm sm:text-[15.5px]',
  )

  // Split unique country flags into 4 balanced alternating marquee rows
  const FLAG_ROWS = (() => {
    const rows: Array<typeof STT_MARQUEE_FLAGS> = [[], [], [], []]
    STT_MARQUEE_FLAGS.forEach((item, idx) => {
      rows[idx % 4].push(item)
    })
    return rows.map((row, idx) => ({
      id: idx,
      dir: idx % 2 === 0 ? 'right' : 'left',
      duration: 44 + idx * 7,
      items: row,
    }))
  })()

  $effect(() => {
    void interimText
    if (interimScrollEl) {
      interimScrollEl.scrollLeft = interimScrollEl.scrollWidth
    }
  })

  onMount(() => {
    const w = window as unknown as Record<string, any>
    browserSupported = Boolean(w.SpeechRecognition || w.webkitSpeechRecognition)
  })

  function handleWindowKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && langPickerOpen) {
      langPickerOpen = false
      return
    }
    if (e.altKey && (e.key === 'r' || e.key === 'R')) {
      e.preventDefault()
      toggleListening()
    }
  }

  function cleanupAudioVisualizer() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId)
      rafId = null
    }
    if (mediaStream) {
      mediaStream.getTracks().forEach((t) => t.stop())
      mediaStream = null
    }
    if (audioCtx) {
      audioCtx.close().catch(() => {})
      audioCtx = null
    }
    analyser = null
    micLevels = Array.from({ length: 28 }, () => 14)
  }

  async function startAudioVisualizer() {
    try {
      if (!navigator.mediaDevices?.getUserMedia) return
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      mediaStream = stream
      const AudioCtor = window.AudioContext || (window as any).webkitAudioContext
      if (!AudioCtor) return
      audioCtx = new AudioCtor()
      const src = audioCtx.createMediaStreamSource(stream)
      analyser = audioCtx.createAnalyser()
      analyser.fftSize = 64
      analyser.smoothingTimeConstant = 0.78
      src.connect(analyser)
      const data = new Uint8Array(analyser.frequencyBinCount)

      const tick = () => {
        if (!analyser || !isListening) return
        analyser.getByteFrequencyData(data)
        const half = 14
        const rightSide: number[] = []
        for (let i = 0; i < half; i++) {
          const val = data[i % data.length] ?? 0
          rightSide.push(Math.max(12, Math.min(100, Math.round((val / 255) * 100))))
        }
        // Symmetrical mirrored waveform radiating outward from center
        micLevels = [...rightSide.slice().reverse(), ...rightSide]
        rafId = requestAnimationFrame(tick)
      }
      rafId = requestAnimationFrame(tick)
    } catch {
      // Optional live level analyzer; Web Speech API continues normally
    }
  }

  function stopListening() {
    if (recognition) {
      try { recognition.stop() } catch {}
    }
    isListening = false
    interimText = ''
    if (sessionTimer) {
      clearInterval(sessionTimer)
      sessionTimer = null
    }
    cleanupAudioVisualizer()
  }

  function startListening() {
    errorMsg = ''
    interimText = ''
    const w = window as unknown as Record<string, any>
    const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition
    if (!SpeechRec) {
      browserSupported = false
      errorMsg = 'Live Speech-to-Text requires Google Chrome, Microsoft Edge, or a Chromium-based browser with Web Speech API support.'
      return
    }
    try {
      if (recognition) {
        try { recognition.abort() } catch {}
      }
      const rec = new SpeechRec()
      if (selectedLangCode === 'auto') {
        const autoLang = typeof navigator !== 'undefined' ? navigator.language : ''
        if (autoLang) rec.lang = autoLang
      } else {
        rec.lang = selectedLangCode
      }
      rec.continuous = true
      rec.interimResults = true
      rec.maxAlternatives = 1

      baseTranscript = transcript.trim() ? `${transcript.trim()} ` : ''
      finalBuffer = ''

      rec.onstart = () => {
        isListening = true
        errorMsg = ''
        if (sessionTimer) clearInterval(sessionTimer)
        sessionTimer = setInterval(() => { sessionSec += 1 }, 1000)
        void startAudioVisualizer()
      }

      rec.onresult = (event: any) => {
        let interim = ''
        let finals = ''
        let lastConf: number | null = null
        for (let i = 0; i < event.results.length; i++) {
          const alt = event.results[i][0]
          const piece = String(alt?.transcript || '')
          if (event.results[i].isFinal) {
            finals += `${piece.trim()} `
            if (typeof alt?.confidence === 'number' && alt.confidence > 0) {
              lastConf = Math.round(alt.confidence * 100)
            }
          } else {
            interim += piece
          }
        }
        finalBuffer = finals
        transcript = `${baseTranscript}${finalBuffer}`.trimStart()
        interimText = interim.trim()
        if (lastConf !== null) confidencePct = lastConf
      }

      rec.onerror = (event: any) => {
        const code = String(event?.error || '')
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          errorMsg = 'Microphone access was denied. Please allow microphone permission in your browser bar.'
        } else if (code === 'no-speech') {
          errorMsg = 'No speech detected yet — speak clearly close to your microphone and try again.'
        } else if (code === 'network') {
          errorMsg = 'Speech recognition needs an active internet connection in Chrome/Edge.'
        } else if (code !== 'aborted') {
          errorMsg = `Recognition error: ${code || 'unknown'}`
        }
        stopListening()
      }

      rec.onend = () => {
        if (isListening) {
          isListening = false
          interimText = ''
          if (sessionTimer) {
            clearInterval(sessionTimer)
            sessionTimer = null
          }
          cleanupAudioVisualizer()
        }
      }

      recognition = rec
      rec.start()
    } catch (e: any) {
      errorMsg = e?.message || 'Unable to start speech recognition.'
      stopListening()
    }
  }

  function toggleListening() {
    if (isListening) stopListening()
    else startListening()
  }

  function selectLanguage(code: string, scrollUp = false) {
    const wasListening = isListening
    if (wasListening) stopListening()
    selectedLangCode = code
    confidencePct = null
    errorMsg = ''
    if (scrollUp) {
      document.getElementById('stt-studio')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
    if (wasListening) {
      setTimeout(() => startListening(), 120)
    }
  }

  async function copyTranscript() {
    if (!transcript.trim()) return
    try {
      await navigator.clipboard.writeText(transcript)
      copied = true
      if (copyTimer) clearTimeout(copyTimer)
      copyTimer = setTimeout(() => { copied = false }, 1800)
    } catch {
      errorMsg = 'Could not copy automatically — please select and copy the text.'
    }
  }

  function downloadFile(ext: 'txt' | 'md') {
    if (!transcript.trim()) return
    const content =
      ext === 'md'
        ? `# Transcript (${activeLang.label} · ${activeLang.code})\n\n- **Country:** ${activeLang.country}\n- **Words:** ${wordCount}\n- **Date:** ${new Date().toLocaleString()}\n\n---\n\n${transcript}\n`
        : transcript
    const mime = ext === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8'
    const blob = new Blob([content], { type: mime })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `transcript-${selectedLangCode}-${Date.now()}.${ext}`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function clearTranscript() {
    if (isListening) stopListening()
    if (transcript.trim()) {
      lastCleared = transcript
      showUndo = true
      if (undoTimer) clearTimeout(undoTimer)
      undoTimer = setTimeout(() => {
        showUndo = false
        lastCleared = ''
      }, 6500)
    }
    transcript = ''
    interimText = ''
    baseTranscript = ''
    finalBuffer = ''
    sessionSec = 0
    confidencePct = null
    errorMsg = ''
  }

  function undoClear() {
    if (!lastCleared) return
    transcript = lastCleared
    lastCleared = ''
    showUndo = false
    if (undoTimer) clearTimeout(undoTimer)
  }

  async function copyAiPrompt() {
    const promptText = `Integrate Live Speech-to-Text (STT) using the Cheap Voices STT API (/docs/stt) for real-time voice transcription across Website, Mobile, Laptop, and AI apps. Default locale: ${activeLang.code} (${activeLang.label}, ${activeLang.rtl ? 'RTL' : 'LTR'}). Include start/stop microphone controls, live interim streaming text, language switching, error handling, and copy/export actions.`
    try {
      await navigator.clipboard.writeText(promptText)
      copiedPrompt = true
      if (copyPromptTimer) clearTimeout(copyPromptTimer)
      copyPromptTimer = setTimeout(() => { copiedPrompt = false }, 2200)
    } catch {
      errorMsg = 'Could not copy AI prompt automatically.'
    }
  }

  onDestroy(() => {
    stopListening()
    if (recognition) {
      try { recognition.abort() } catch {}
      recognition = null
    }
    if (copyTimer) clearTimeout(copyTimer)
    if (copyPromptTimer) clearTimeout(copyPromptTimer)
    if (undoTimer) clearTimeout(undoTimer)
  })
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<div class="lower-themed-surface relative min-h-screen w-full overflow-x-clip">
  <!-- Plush velvet / micro-felt fiber layer matching TTS Studio & landing theme -->
  <div class="plush-felt-layer pointer-events-none absolute inset-0 z-0" aria-hidden="true"></div>
  <!-- Ambient drifting particles -->
  <div class="pointer-events-none absolute inset-0 z-0" aria-hidden="true">
    {#each AMBIENT_PARTICLES as pt, idx (idx)}
      <span
        class="ambient-particle {pt.s} {pt.c}"
        style="left: {pt.l}; top: {pt.t}; --p-dur: {pt.d}; --p-delay: {pt.dl}; --p-drift: {pt.dr}; --p-opacity: {pt.o};"
      ></span>
    {/each}
  </div>

  <!-- Top Navbar matching TtsPage -->
  <header class="sticky top-0 z-40 w-full border-b backdrop-blur-xl transition-colors {isLight ? 'border-zinc-900/10 bg-white/70' : 'border-white/[0.08] bg-[#0b0407]/70'}">
    <div class="mx-auto flex max-w-[1720px] items-center justify-between gap-2 px-4 py-3.5 sm:gap-4 sm:px-8 sm:py-4 lg:px-16">
      <div class="flex shrink-0 items-center gap-3">
        <button
          type="button"
          onclick={onBackHome}
          class="flex cursor-pointer items-center transition-opacity hover:opacity-85"
          aria-label="Back to Cheap Voices Home"
        >
          <Logo size="md" {theme} />
        </button>
      </div>

      <nav class="hidden items-center gap-4 text-sm font-medium whitespace-nowrap md:flex lg:gap-5 {isLight ? 'text-zinc-700' : 'text-white/80'}">
        <button type="button" onclick={onBackHome} class="cursor-pointer transition-colors {isLight ? 'hover:text-rose-600' : 'hover:text-rose-300'}">← Home</button>
        <button type="button" onclick={onOpenTts} class="cursor-pointer transition-colors {isLight ? 'hover:text-rose-600' : 'hover:text-rose-300'}">TTS Studio</button>
        <a
          href="#stt-flags"
          onclick={(e) => { e.preventDefault(); document.getElementById('stt-flags')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}
          class="transition-colors {isLight ? 'hover:text-rose-600' : 'hover:text-rose-300'}"
        >Countries</a>
        <button type="button" onclick={() => onOpenDocs('stt')} class="cursor-pointer transition-colors {isLight ? 'hover:text-rose-600' : 'hover:text-rose-300'}">API Docs</button>
        <button type="button" onclick={onOpenContact} class="cursor-pointer transition-colors {isLight ? 'hover:text-rose-600' : 'hover:text-rose-300'}">Contact</button>
      </nav>

      <div class="flex shrink-0 items-center gap-1.5 sm:gap-2">
        {#each contactButtons.slice(0, 1) as cb (cb.id)}
          <a
            href={safeHref(cb.url)}
            target={isExternalHref(cb.url) ? '_blank' : undefined}
            rel={isExternalHref(cb.url) ? 'noopener noreferrer' : undefined}
            onclick={(e) => onNavigateHref?.(cb.url, e)}
            class="hidden lg:inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium backdrop-blur-md transition-all {isLight ? 'border-zinc-300 bg-white/75 text-zinc-800 hover:bg-white' : 'border-white/20 bg-white/[0.08] text-white/90 hover:border-white/40 hover:bg-white/15'}"
          >
            <SiteIcons name={cb.type} cls="h-3.5 w-3.5" />
            <span>{cb.label}</span>
          </a>
        {/each}

        <button
          type="button"
          onclick={onToggleTheme}
          aria-label="Toggle light and dark theme"
          class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium backdrop-blur-md transition-all sm:h-auto sm:px-3 sm:py-1.5 {isLight ? 'border-zinc-300 bg-white/80 text-zinc-800 hover:border-rose-400 hover:bg-rose-50' : 'border-white/20 bg-white/10 text-white hover:border-rose-300/60 hover:bg-rose-500/20'}"
        >
          {#if theme === 'dark'}
            <svg class="h-3.5 w-3.5 text-rose-200" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="4"></circle>
              <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l1.41 1.41"></path>
            </svg>
            <span class="hidden sm:inline">Light</span>
          {:else}
            <svg class="h-3.5 w-3.5 text-rose-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
            </svg>
            <span class="hidden sm:inline">Dark</span>
          {/if}
        </button>

        {#if user}
          <button
            type="button"
            onclick={onOpenDashboard}
            class="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-rose-400/40 bg-rose-500/20 px-2.5 text-xs font-semibold backdrop-blur-sm transition-colors hover:bg-rose-500/35 sm:h-auto sm:px-3.5 sm:py-1.5 {isLight ? 'text-rose-800' : 'text-white'}"
          >
            <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400"></span>
            <span>Dashboard</span>
          </button>
          {#if user.role === 'admin'}
            <button
              type="button"
              onclick={onOpenAdmin}
              class="hidden sm:inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-amber-400/40 bg-amber-500/20 px-3.5 py-1.5 text-xs font-semibold backdrop-blur-sm transition-colors hover:bg-amber-500/35 {isLight ? 'text-amber-900' : 'text-amber-100'}"
            >Admin</button>
          {/if}
        {:else}
          <button
            type="button"
            onclick={() => onOpenAuth('login')}
            class="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full bg-rose-500 px-3 text-xs font-bold text-white shadow-[0_6px_18px_rgba(225,29,72,0.35)] transition-colors hover:bg-rose-400 sm:h-auto sm:px-4 sm:py-1.5"
          >Sign In</button>
        {/if}

        <button
          type="button"
          onclick={() => (mobileMenuOpen = !mobileMenuOpen)}
          aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
          aria-expanded={mobileMenuOpen}
          class="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border backdrop-blur-md transition-colors md:hidden {isLight ? 'border-zinc-300 bg-white/80 text-zinc-800' : 'border-white/20 bg-white/10 text-white'}"
        >
          {#if mobileMenuOpen}
            <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
          {:else}
            <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
          {/if}
        </button>
      </div>
    </div>

    {#if mobileMenuOpen}
      <div class="border-t px-4 py-3 md:hidden {isLight ? 'border-zinc-900/10 bg-white/95 text-zinc-800' : 'border-white/10 bg-black/90 text-zinc-100'}">
        <div class="flex flex-col gap-1 text-sm font-medium">
          <button type="button" onclick={() => { mobileMenuOpen = false; onBackHome() }} class="rounded-xl px-3 py-2 text-left transition-colors {isLight ? 'hover:bg-zinc-100' : 'hover:bg-white/10'}">← Home</button>
          <button type="button" onclick={() => { mobileMenuOpen = false; onOpenTts() }} class="rounded-xl px-3 py-2 text-left transition-colors {isLight ? 'hover:bg-zinc-100' : 'hover:bg-white/10'}">TTS Studio</button>
          <a href="#stt-flags" onclick={(e) => { e.preventDefault(); mobileMenuOpen = false; document.getElementById('stt-flags')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }} class="rounded-xl px-3 py-2 transition-colors {isLight ? 'hover:bg-zinc-100' : 'hover:bg-white/10'}">Supported Countries</a>
          <button type="button" onclick={() => { mobileMenuOpen = false; onOpenDocs('stt') }} class="rounded-xl px-3 py-2 text-left transition-colors {isLight ? 'hover:bg-zinc-100' : 'hover:bg-white/10'}">API Docs</button>
          <button type="button" onclick={() => { mobileMenuOpen = false; onOpenContact() }} class="rounded-xl px-3 py-2 text-left transition-colors {isLight ? 'hover:bg-zinc-100' : 'hover:bg-white/10'}">Contact Support</button>
        </div>
      </div>
    {/if}
  </header>

  <!-- ══════════ MAIN STT STUDIO SECTION ══════════ -->
  <section id="stt-studio" class="relative z-10 mx-auto w-full max-w-[1720px] px-4 pt-10 pb-10 sm:px-8 sm:pt-16 sm:pb-14 lg:px-16 lg:pt-20">
    <!-- Ambient crimson spotlights -->
    <div class="pointer-events-none absolute -left-24 top-16 h-[440px] w-[440px] rounded-full bg-rose-700/18 blur-[140px]" aria-hidden="true"></div>
    <div class="pointer-events-none absolute -right-20 top-36 h-[400px] w-[400px] rounded-full bg-red-600/16 blur-[140px]" aria-hidden="true"></div>

    <!-- Hero Row + Premium Neural Speech-to-Text Engine SVG -->
    <div class="relative z-10 mb-10 flex flex-col justify-between gap-8 sm:mb-12 lg:flex-row lg:items-center">
      <div class="max-w-3xl">
        <h1 class="heading-metallic text-4xl font-extrabold tracking-[-0.035em] sm:text-5xl lg:text-[62px] lg:leading-[1.03]">
          Speech to Text
        </h1>
        <p class="mt-3 max-w-2xl text-sm leading-relaxed sm:text-base {isLight ? 'text-zinc-600' : 'text-zinc-300/85'}">
          Turn natural voice into clean text in real time across world languages, dialects, and right-to-left scripts — powered directly in your browser.
        </p>
      </div>

      <!-- Right Animated Neural STT Pipeline SVG -->
      <div class="hidden shrink-0 items-center lg:flex" aria-hidden="true">
        <svg class="h-28 w-[440px]" viewBox="0 0 440 112" fill="none">
          <defs>
            <linearGradient id="sttPipeGrad" x1="0" y1="0" x2="440" y2="0" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#f43f5e" stop-opacity="0.15" />
              <stop offset="45%" stop-color="#fb7185" stop-opacity="0.95" />
              <stop offset="100%" stop-color="#fda4af" stop-opacity="0.28" />
            </linearGradient>
            <linearGradient id="sttBarGrad" x1="0" y1="20" x2="0" y2="92" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#ffe4e6" />
              <stop offset="50%" stop-color="#fb7185" />
              <stop offset="100%" stop-color="#be123c" />
            </linearGradient>
            <filter id="sttSoftGlow" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="2.8" result="b" />
              <feMerge>
                <feMergeNode in="b" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          <!-- Connecting signal conduits -->
          <path class="wave-flow-anim" d="M88 56 C 128 18, 174 94, 214 56 S 266 28, 298 56" stroke="url(#sttPipeGrad)" stroke-width="1.6" stroke-dasharray="10 6" />
          <path class="wave-flow-anim-slow" d="M88 56 C 132 88, 176 24, 218 56 S 268 82, 298 56" stroke="url(#sttPipeGrad)" stroke-width="1" stroke-dasharray="4 6" opacity="0.55" />

          <!-- Left Mic Radar Node -->
          <g transform="translate(52, 56)">
            <circle class="stt-orbit" r="42" stroke="rgba(251,113,133,0.42)" stroke-width="1" stroke-dasharray="3 6" />
            <circle class="stt-orbit-rev" r="34" stroke="rgba(244,63,94,0.34)" stroke-width="1.2" stroke-dasharray="14 10" />
            <circle class="stt-ring-pulse" r="26" stroke="#f43f5e" stroke-width="1.4" opacity="0.6" />
            <circle r="22" fill={isLight ? '#18181b' : '#1b0910'} stroke="rgba(251,113,133,0.55)" stroke-width="1.3" filter="url(#sttSoftGlow)" />
            <rect x="-5" y="-11" width="10" height="15" rx="5" stroke="#fff1f2" stroke-width="1.6" />
            <path d="M-9 -2C-9 3.5 -5 7.5 0 7.5C5 7.5 9 3.5 9 -2M0 7.5V12.5M-5 12.5H5" stroke="#fb7185" stroke-width="1.6" stroke-linecap="round" />
          </g>

          <!-- Center Live Equalizer Cluster -->
          {#each [26, 48, 72, 42, 92, 58, 84, 38, 62, 34] as bh, idx (idx)}
            <rect
              class="stt-eq-bar"
              x={124 + idx * 14.5}
              y={56 - Math.round((bh / 100) * 30)}
              width="4.8"
              height={Math.round((bh / 100) * 60)}
              rx="2.4"
              fill={idx % 3 === 1 ? 'url(#sttBarGrad)' : (isLight ? '#3f3f46' : '#fda4af')}
              opacity={0.58 + (idx % 3) * 0.14}
              style="animation-delay: {idx * 0.08}s;"
            />
          {/each}

          <!-- Right Frosted Live Transcript Card -->
          <g transform="translate(292, 16)">
            <rect x="0" y="0" width="140" height="80" rx="16" fill={isLight ? 'rgba(255,255,255,0.88)' : 'rgba(24,8,14,0.88)'} stroke="rgba(251,113,133,0.45)" stroke-width="1.3" />
            <circle cx="18" cy="18" r="3.5" fill="#fb7185" class="stt-dot-blink" />
            <rect x="28" y="15.5" width="38" height="4.8" rx="2.4" fill="#fb7185" opacity="0.85" />
            <!-- Animated lines -->
            <rect class="stt-line-shimmer" x="16" y="31" width="92" height="5" rx="2.5" fill={isLight ? '#27272a' : '#fff1f2'} opacity="0.82" />
            <rect class="stt-line-shimmer" x="16" y="43" width="108" height="5" rx="2.5" fill={isLight ? '#52525b' : '#f4f4f5'} opacity="0.58" style="animation-delay: 0.25s" />
            <rect class="stt-line-shimmer" x="16" y="55" width="64" height="5" rx="2.5" fill={isLight ? '#71717a' : '#fda4af'} opacity="0.7" style="animation-delay: 0.45s" />
            <rect class="stt-cursor" x="84" y="53" width="2.4" height="9" rx="1.2" fill="#f43f5e" />
            <!-- Floating checkmark pill -->
            <g transform="translate(114, -8)">
              <circle r="11" fill="#e11d48" stroke={isLight ? '#fff1f2' : '#14060b'} stroke-width="2" />
              <path d="M-4 0.5 L-1.2 3.2 L4.4 -2.8" stroke="#fff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" />
            </g>
          </g>
        </svg>
      </div>
    </div>

    <!-- 2-Column Main Studio Grid -->
    <div class="relative z-10 grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_400px] xl:grid-cols-[minmax(0,1fr)_460px] lg:items-center lg:gap-10 xl:gap-14">
      <!-- ── LEFT: Signature Acoustic Glass STT Console ── -->
      <div class="studio-step-glass stt-console-shell relative overflow-hidden rounded-[28px] p-4 sm:p-6 lg:p-7 space-y-5 transition-all duration-500 {isListening ? 'stt-card-live' : ''}">
        <!-- Layered Theme-Matched Acoustic Background & Vector Artwork -->
        <div class="studio-dot-grid pointer-events-none absolute inset-0 opacity-75" aria-hidden="true"></div>
        <div class="card-top-specular pointer-events-none absolute inset-x-0 top-0 h-px" aria-hidden="true"></div>
        <div
          class="pointer-events-none absolute inset-x-10 top-0 h-[2px] transition-opacity duration-500 {isListening ? 'opacity-100' : 'opacity-35'}"
          style="background: linear-gradient(90deg, transparent 0%, rgba(251,113,133,0.95) 50%, transparent 100%);"
          aria-hidden="true"
        ></div>

        <!-- Radial ambient glow pools -->
        <div
          class="pointer-events-none absolute -right-16 -top-12 h-64 w-64 rounded-full blur-[90px] transition-opacity duration-500 {isLight ? 'bg-rose-400/20' : 'bg-rose-600/22'} {isListening ? 'opacity-100' : 'opacity-70'}"
          aria-hidden="true"
        ></div>
        <div
          class="pointer-events-none absolute -bottom-20 left-1/4 h-64 w-72 -translate-x-1/2 rounded-full blur-[95px] transition-opacity duration-500 {isLight ? 'bg-rose-300/22' : 'bg-red-700/20'} {isListening ? 'opacity-100' : 'opacity-65'}"
          aria-hidden="true"
        ></div>

        <!-- Full-card Top Flowing Soundwave SVG -->
        <svg class="pointer-events-none absolute inset-x-0 top-3 h-28 w-full select-none {isLight ? 'text-rose-500/[0.16]' : 'text-rose-300/[0.22]'}" viewBox="0 0 960 120" preserveAspectRatio="none" fill="none" aria-hidden="true">
          <defs>
            <linearGradient id="sttCardWaveGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stop-color="currentColor" stop-opacity="0" />
              <stop offset="22%" stop-color="currentColor" stop-opacity="0.55" />
              <stop offset="50%" stop-color="currentColor" stop-opacity="0.95" />
              <stop offset="78%" stop-color="currentColor" stop-opacity="0.55" />
              <stop offset="100%" stop-color="currentColor" stop-opacity="0" />
            </linearGradient>
          </defs>
          <path class="wave-flow-anim" d="M 0 58 Q 80 12, 160 58 T 320 58 T 480 58 T 640 58 T 800 58 T 960 58" stroke="url(#sttCardWaveGrad)" stroke-width="1.3" stroke-dasharray="14 8" />
          <path class="wave-flow-anim-slow" d="M 0 68 Q 100 106, 200 68 T 400 68 T 600 68 T 800 68 T 960 68" stroke="url(#sttCardWaveGrad)" stroke-width="0.95" opacity="0.58" />
          <path d="M 0 46 Q 120 74, 240 46 T 480 46 T 720 46 T 960 46" stroke="url(#sttCardWaveGrad)" stroke-width="0.7" opacity="0.32" />
        </svg>

        <!-- Background Concentric Acoustic Voiceprint Rings (behind mic dock) -->
        <svg class="pointer-events-none absolute -bottom-16 left-1/2 h-[300px] w-[520px] -translate-x-1/2 select-none {isLight ? 'text-rose-500/[0.11]' : 'text-rose-300/[0.13]'}" viewBox="0 0 520 300" fill="none" aria-hidden="true">
          <defs>
            <radialGradient id="sttVoiceprintFade" cx="50%" cy="62%" r="52%">
              <stop offset="0%" stop-color="currentColor" stop-opacity="0.9" />
              <stop offset="70%" stop-color="currentColor" stop-opacity="0.25" />
              <stop offset="100%" stop-color="currentColor" stop-opacity="0" />
            </radialGradient>
          </defs>
          <circle cx="260" cy="186" r="168" stroke="url(#sttVoiceprintFade)" stroke-width="1" stroke-dasharray="3 8" class={isListening ? 'stt-vp-spin' : ''} />
          <circle cx="260" cy="186" r="130" stroke="url(#sttVoiceprintFade)" stroke-width="1" stroke-dasharray="8 6" class={isListening ? 'stt-vp-spin-rev' : ''} />
          <circle cx="260" cy="186" r="94" stroke="url(#sttVoiceprintFade)" stroke-width="0.9" />
          <circle cx="260" cy="186" r="62" stroke="url(#sttVoiceprintFade)" stroke-width="0.9" stroke-dasharray="2 5" />
          <!-- Crosshair ticks -->
          <line x1="68" y1="186" x2="452" y2="186" stroke="url(#sttVoiceprintFade)" stroke-width="0.7" stroke-dasharray="4 10" />
          <!-- Subtle constellation nodes -->
          <circle cx="136" cy="146" r="2" fill="currentColor" opacity="0.75" />
          <circle cx="384" cy="152" r="2" fill="currentColor" opacity="0.75" />
          <circle cx="192" cy="84" r="1.8" fill="currentColor" opacity="0.55" />
          <circle cx="328" cy="86" r="1.8" fill="currentColor" opacity="0.55" />
        </svg>

        <!-- Faint Background Spectrum Watermark along Bottom Edge -->
        <svg class="pointer-events-none absolute inset-x-0 bottom-0 h-20 w-full select-none {isLight ? 'text-rose-500/[0.07]' : 'text-rose-300/[0.08]'}" viewBox="0 0 800 80" preserveAspectRatio="none" fill="currentColor" aria-hidden="true">
          {#each Array.from({ length: 40 }, (_, i) => ({ idx: i, bh: 10 + Math.round(Math.abs(Math.sin(i * 0.48 + 0.7)) * 46) })) as bar (bar.idx)}
            <rect x={bar.idx * 20 + 6} y={80 - bar.bh} width="6" height={bar.bh} rx="3" />
          {/each}
        </svg>

        <!-- Corner Studio HUD Brackets -->
        <svg class="pointer-events-none absolute left-3 top-3 h-5 w-5 select-none {isLight ? 'text-rose-500/35' : 'text-rose-300/40'}" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M1 8V2a1 1 0 0 1 1-1h6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
        </svg>
        <svg class="pointer-events-none absolute right-3 top-3 h-5 w-5 select-none {isLight ? 'text-rose-500/35' : 'text-rose-300/40'}" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M19 8V2a1 1 0 0 0-1-1h-6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
        </svg>
        <svg class="pointer-events-none absolute bottom-3 left-3 h-5 w-5 select-none {isLight ? 'text-rose-500/25' : 'text-rose-300/30'}" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M1 12v6a1 1 0 0 0 1 1h6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
        </svg>
        <svg class="pointer-events-none absolute bottom-3 right-3 h-5 w-5 select-none {isLight ? 'text-rose-500/25' : 'text-rose-300/30'}" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="M19 12v6a1 1 0 0 1-1 1h-6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
        </svg>

        <!-- ── 1. 3-Line Auto-Scrolling Horizontal Language Marquee + Auto Detect & Expand Sheet ── -->
        <div class="relative z-20 space-y-3">
          <!-- Header row: Title + Selected Language Badge + Engine status -->
          <div class="flex flex-wrap items-center justify-between gap-2.5">
            <div class="flex items-center gap-2.5">
              <span class="relative flex h-9 w-9 items-center justify-center rounded-xl border {isLight ? 'border-rose-200 bg-rose-50/90 text-rose-600 shadow-sm' : 'border-rose-400/30 bg-gradient-to-br from-rose-500/25 to-red-900/30 text-rose-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]'}">
                <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10Z"/>
                </svg>
              </span>
              <div>
                <p class="text-[11px] font-bold uppercase tracking-[0.2em] {isLight ? 'text-rose-600' : 'text-rose-300'}">
                  Voice Input Language
                </p>
                <p class="text-[11.5px] {isLight ? 'text-zinc-500' : 'text-zinc-400'}">
                  {CHROME_STT_LANGUAGES.length} Chrome &amp; Edge dialects · Auto RTL
                </p>
              </div>
            </div>

            <!-- Right actions: 1-click Reset to Auto (when custom lang picked) + Engine Ready Dot -->
            <div class="flex flex-wrap items-center gap-2">
              {#if !isAutoDetect}
                <button
                  type="button"
                  onclick={() => selectLanguage('auto')}
                  class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-all {isLight
                    ? 'border-rose-200 bg-rose-50 text-rose-700 hover:border-rose-300 hover:bg-rose-100'
                    : 'border-rose-400/30 bg-rose-500/12 text-rose-200 hover:border-rose-400/60 hover:bg-rose-500/20'}"
                  title="Switch back to Auto Detect"
                >
                  <svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
                  </svg>
                  <span>Auto Detect</span>
                </button>
              {/if}

              <button
                type="button"
                onclick={() => (langPickerOpen = !langPickerOpen)}
                class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-all {isLight
                  ? 'border-zinc-200 bg-white/90 text-zinc-700 hover:border-rose-300 hover:text-rose-700'
                  : 'border-white/12 bg-white/[0.05] text-zinc-200 hover:border-rose-400/50 hover:bg-rose-500/15 hover:text-white'}"
                aria-expanded={langPickerOpen}
              >
                <svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>
                </svg>
                <span>{langPickerOpen ? 'Hide' : 'Search All'}</span>
              </button>

              <span class="hidden items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold sm:inline-flex {browserSupported
                ? isLight
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300'
                : isLight
                  ? 'border-amber-200 bg-amber-50 text-amber-700'
                  : 'border-amber-400/30 bg-amber-500/10 text-amber-300'}">
                <span class="h-1.5 w-1.5 rounded-full {browserSupported ? 'bg-emerald-400' : 'bg-amber-400'}"></span>
                <span>{CHROME_STT_LANGUAGES.length}+ Languages · {STT_MARQUEE_FLAGS.length} Countries · Chrome &amp; Edge</span>
              </span>
            </div>
          </div>

          <!-- 3-Row Alternating Horizontal Language Strip with Vertical Left & Right Expand Buttons -->
          <div class="relative flex items-stretch gap-2 rounded-2xl border p-2 {isLight
            ? 'border-zinc-200/90 bg-white/80 shadow-[inset_0_1px_4px_rgba(15,23,42,0.04)]'
            : 'border-white/[0.09] bg-black/40 shadow-[inset_0_2px_14px_rgba(0,0,0,0.45)]'}">
            <!-- Left Tall Vertical Prev / Expand Icon Button -->
            <button
              type="button"
              onclick={() => (langPickerOpen = !langPickerOpen)}
              class="group flex w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border transition-all sm:w-9 {isLight
                ? 'border-zinc-200 bg-white text-zinc-600 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600'
                : 'border-white/10 bg-white/[0.04] text-zinc-300 hover:border-rose-400/50 hover:bg-rose-500/15 hover:text-white'}"
              aria-label={langPickerOpen ? 'Collapse language list' : 'Expand and search all languages'}
              aria-expanded={langPickerOpen}
              title={langPickerOpen ? 'Close language sheet' : 'Expand & search all languages'}
            >
              <svg class="h-4 w-4 transition-transform duration-200 {langPickerOpen ? 'rotate-90 text-rose-400' : 'group-hover:-translate-x-0.5'}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                <path d="m15 18-6-6 6-6" />
              </svg>
            </button>

            <!-- First Pinned Card: "SELECTED" Display with Animated Female Voice Waves SVG Background -->
            <button
              type="button"
              onclick={() => (langPickerOpen = !langPickerOpen)}
              class="group relative flex w-[126px] shrink-0 cursor-pointer flex-col items-start justify-center overflow-hidden rounded-xl border px-3 py-2.5 text-left transition-all sm:w-[156px] sm:px-3.5 {isLight
                ? 'border-rose-300/90 bg-gradient-to-br from-rose-100/90 via-white to-rose-50/90 text-zinc-900 shadow-[0_6px_22px_-10px_rgba(225,29,72,0.35),inset_0_1px_0_rgba(255,255,255,0.95)] hover:border-rose-400'
                : 'border-rose-400/70 bg-gradient-to-br from-[#2d0b18] via-[#1b060e] to-[#0f0307] text-white shadow-[0_0_26px_-8px_rgba(244,63,94,0.85),inset_0_1px_0_rgba(255,220,230,0.18)] hover:border-rose-300/90'}"
              aria-expanded={langPickerOpen}
              title="Click to switch or search language"
            >
              <!-- Soft crimson glow aura behind speaking female vector -->
              <span
                class="pointer-events-none absolute -right-4 top-1/2 h-24 w-24 -translate-y-1/2 rounded-full blur-xl {isLight ? 'bg-rose-400/25' : 'bg-rose-500/35'}"
                aria-hidden="true"
              ></span>

              <!-- Pure Vector Female Speaking Character + Voicewaves Background SVG -->
              <img
                src="/female-voice-emblem.svg"
                alt=""
                aria-hidden="true"
                class="stt-female-pulse pointer-events-none absolute -right-3 -bottom-2 h-[88px] w-[88px] select-none object-contain sm:-right-2 sm:h-[98px] sm:w-[98px] {isLight ? 'opacity-25' : 'opacity-40'}"
              />

              <!-- Animated outgoing SVG voicewave arcs radiating from speaker -->
              <svg
                class="pointer-events-none absolute right-0 top-1/2 h-16 w-14 -translate-y-1/2 select-none {isLight ? 'text-rose-500/50' : 'text-rose-300/65'}"
                viewBox="0 0 56 64"
                fill="none"
                aria-hidden="true"
              >
                <path class="stt-wave-arc" d="M 18 22 A 14 14 0 0 1 18 42" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
                <path class="stt-wave-arc stt-wave-arc-2" d="M 27 14 A 24 24 0 0 1 27 50" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" />
                <path class="stt-wave-arc stt-wave-arc-3" d="M 36 8 A 32 32 0 0 1 36 56" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" />
              </svg>

              <!-- Subtle foreground readability fade -->
              <span
                class="pointer-events-none absolute inset-0"
                style="background: linear-gradient(90deg, {isLight ? 'rgba(255,241,242,0.82) 0%, rgba(255,255,255,0.45) 55%, rgba(255,255,255,0) 100%' : 'rgba(24,5,12,0.82) 0%, rgba(24,5,12,0.45) 58%, rgba(24,5,12,0) 100%'});"
                aria-hidden="true"
              ></span>

              <!-- Top Label: SELECTED -->
              <span class="relative z-10 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-mono text-[8.5px] font-bold uppercase tracking-[0.16em] {isLight ? 'bg-rose-600 text-white' : 'bg-rose-500/85 text-white shadow-[0_0_10px_rgba(244,63,94,0.5)]'}">
                <span class="h-1 w-1 rounded-full bg-white animate-pulse"></span>
                <span>Selected</span>
              </span>

              <!-- Bold Primary Value: Auto Detect (or chosen Flag + Language) -->
              {#if isAutoDetect}
                <span class="relative z-10 mt-1.5 text-[15px] font-black leading-[1.08] tracking-[-0.02em] sm:text-[17px] {isLight ? 'text-zinc-900' : 'text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.65)]'}">
                  Auto<br />Detect
                </span>
              {:else}
                <span class="relative z-10 mt-1.5 flex w-full items-center gap-1.5 pr-1">
                  <span class="shrink-0 text-base leading-none">{activeLang.flag}</span>
                  <span class="truncate text-[13px] font-black leading-tight tracking-tight sm:text-[14.5px] {isLight ? 'text-zinc-900' : 'text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.65)]'}">
                    {activeLang.label}
                  </span>
                </span>
                <span class="relative z-10 mt-0.5 inline-flex items-center gap-1 font-mono text-[9.5px] font-semibold {isLight ? 'text-rose-700' : 'text-rose-200/90'}">
                  <span>{activeLang.code}</span>
                  {#if activeLang.rtl}
                    <span class="rounded border border-rose-400/50 bg-rose-500/20 px-1 text-[8px] font-bold uppercase">RTL</span>
                  {/if}
                </span>
              {/if}
            </button>

            <!-- 3 Alternating Horizontal Auto-Scrolling Language Rows -->
            <div class="stt-lang-mask relative min-w-0 flex-1 space-y-1.5 overflow-hidden py-0.5">
              {#each STT_LANG_ROWS as row (row.id)}
                <div class="stt-marquee-row overflow-hidden">
                  <div
                    class="stt-marquee-track flex w-max items-center gap-1.5 {row.dir === 'right' ? 'stt-scroll-right' : 'stt-scroll-left'}"
                    style="animation-duration: {row.duration}s;"
                  >
                    {#each [...row.items, ...row.items] as lang, dupIdx (`${row.id}-${lang.code}-${dupIdx}`)}
                      <button
                        type="button"
                        onclick={() => selectLanguage(lang.code)}
                        class="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-all duration-150 {selectedLangCode === lang.code
                          ? 'border-rose-400/90 bg-gradient-to-r from-red-600/80 to-rose-600/75 text-white shadow-[0_0_14px_-3px_rgba(244,63,94,0.85)]'
                          : isLight
                            ? 'border-zinc-200/90 bg-white text-zinc-700 hover:border-rose-300 hover:bg-rose-50 hover:text-zinc-900'
                            : 'border-white/[0.09] bg-white/[0.045] text-zinc-200 hover:border-rose-400/50 hover:bg-rose-500/15 hover:text-white'}"
                      >
                        <span class="text-sm leading-none">{lang.flag}</span>
                        <span>{lang.label}</span>
                        <span class="font-mono text-[9.5px] opacity-55">{lang.code}</span>
                      </button>
                    {/each}
                  </div>
                </div>
              {/each}
            </div>

            <!-- Right Tall Vertical Next / Expand Icon Button -->
            <button
              type="button"
              onclick={() => (langPickerOpen = !langPickerOpen)}
              class="group flex w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border transition-all sm:w-9 {isLight
                ? 'border-rose-200 bg-rose-50/80 text-rose-600 hover:border-rose-400 hover:bg-rose-100'
                : 'border-rose-400/30 bg-rose-500/10 text-rose-200 hover:border-rose-400/65 hover:bg-rose-500/20 hover:text-white'}"
              aria-label={langPickerOpen ? 'Collapse language list' : 'Expand and search all languages'}
              aria-expanded={langPickerOpen}
              title={langPickerOpen ? 'Close language sheet' : 'Expand & search all languages'}
            >
              <svg class="h-4 w-4 transition-transform duration-200 {langPickerOpen ? '-rotate-90 text-rose-300' : 'group-hover:translate-x-0.5'}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                <path d="m9 18 6-6-6-6" />
              </svg>
            </button>
          </div>

          <!-- Expanded Searchable & Scrollable All-Languages Sheet -->
          {#if langPickerOpen}
            <div
              class="stt-drawer-in rounded-2xl border p-3.5 sm:p-4 space-y-3 {isLight
                ? 'border-zinc-200 bg-white/95 shadow-xl'
                : 'border-rose-500/25 bg-[#12060b]/95 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)] backdrop-blur-xl'}"
            >
              <div class="flex flex-wrap items-center gap-2">
                <div class="relative min-w-[200px] flex-1">
                  <svg class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 {isLight ? 'text-zinc-400' : 'text-zinc-500'}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
                  </svg>
                  <input
                    type="search"
                    bind:value={langSearch}
                    placeholder="Search country, language, native name or code (e.g. Urdu, ur-PK, Arabic)..."
                    class="w-full rounded-xl border py-2 pl-9 pr-3 text-xs outline-none transition-colors {isLight
                      ? 'border-zinc-200 bg-zinc-50 text-zinc-900 placeholder:text-zinc-400 focus:border-rose-400'
                      : 'border-white/10 bg-black/50 text-white placeholder:text-zinc-500 focus:border-rose-400/60'}"
                  />
                </div>
                <span class="rounded-lg border px-2.5 py-2 font-mono text-[11px] tabular-nums {isLight ? 'border-zinc-200 bg-zinc-50 text-zinc-600' : 'border-white/10 bg-white/[0.04] text-zinc-300'}">
                  {filteredLanguages.length} / {CHROME_STT_LANGUAGES.length}
                </span>
                <button
                  type="button"
                  onclick={() => (langPickerOpen = false)}
                  class="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-2 text-[11px] font-semibold transition-colors {isLight
                    ? 'border-zinc-200 bg-zinc-50 text-zinc-600 hover:border-rose-300 hover:text-zinc-900'
                    : 'border-white/10 bg-white/[0.04] text-zinc-300 hover:border-rose-400/45 hover:text-white'}"
                >
                  Close
                </button>
              </div>

              <div class="stt-scroll flex items-center gap-1.5 overflow-x-auto pb-1">
                {#each ['All', ...STT_REGIONS] as reg (reg)}
                  <button
                    type="button"
                    onclick={() => (activeRegion = reg as 'All' | SttRegion)}
                    class="shrink-0 cursor-pointer rounded-full border px-3 py-1 text-[11px] font-semibold transition-all {activeRegion === reg
                      ? 'border-rose-400/60 bg-gradient-to-r from-red-600/50 to-rose-700/45 text-white shadow-[0_0_14px_rgba(225,29,72,0.3)]'
                      : isLight
                        ? 'border-zinc-200 bg-zinc-50 text-zinc-600 hover:border-rose-300 hover:text-zinc-900'
                        : 'border-white/10 bg-white/[0.04] text-zinc-300 hover:border-rose-400/35 hover:text-white'}"
                  >
                    {reg}
                  </button>
                {/each}
              </div>

              <div class="stt-scroll grid max-h-[290px] grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2 xl:grid-cols-3">
                <!-- Auto Detect is always the very first option when unfiltered -->
                {#if activeRegion === 'All' && (!langSearch.trim() || 'auto detect browser default automatic'.includes(langSearch.trim().toLowerCase()))}
                  <button
                    type="button"
                    onclick={() => { selectLanguage('auto'); langPickerOpen = false }}
                    class="flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-all {isAutoDetect
                      ? 'border-rose-400/75 bg-rose-500/25 text-white shadow-[0_0_18px_-6px_rgba(244,63,94,0.7)]'
                      : isLight
                        ? 'border-rose-200 bg-rose-50/70 text-rose-800 hover:border-rose-400'
                        : 'border-rose-400/25 bg-rose-500/10 text-rose-100 hover:border-rose-400/55 hover:bg-rose-500/20'}"
                  >
                    <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border {isLight ? 'border-rose-200 bg-white text-rose-600' : 'border-rose-400/35 bg-rose-500/20 text-rose-200'}">
                      <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/></svg>
                    </span>
                    <div class="min-w-0 flex-1">
                      <div class="truncate text-xs font-bold">Auto Detect</div>
                      <div class="flex items-center gap-1.5 text-[10px] opacity-70">
                        <span class="truncate">Browser default</span>
                        <span>·</span>
                        <span class="font-mono">{browserAutoLocale}</span>
                      </div>
                    </div>
                    {#if isAutoDetect}
                      <span class="h-2 w-2 shrink-0 rounded-full bg-rose-300"></span>
                    {/if}
                  </button>
                {/if}

                {#each filteredLanguages as item (item.code)}
                  <button
                    type="button"
                    onclick={() => { selectLanguage(item.code); langPickerOpen = false }}
                    class="flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-all {selectedLangCode === item.code
                      ? 'border-rose-400/65 bg-rose-500/20 text-white shadow-[0_0_16px_-6px_rgba(244,63,94,0.6)]'
                      : isLight
                        ? 'border-zinc-200/80 bg-zinc-50/70 text-zinc-800 hover:border-rose-300 hover:bg-rose-50/60'
                        : 'border-white/[0.07] bg-white/[0.03] text-zinc-200 hover:border-rose-400/35 hover:bg-white/[0.07]'}"
                  >
                    <span class="shrink-0 text-lg leading-none">{item.flag}</span>
                    <div class="min-w-0 flex-1">
                      <div class="truncate text-xs font-semibold">{item.label}</div>
                      <div class="flex items-center gap-1.5 text-[10px] opacity-65">
                        <span class="truncate">{item.native}</span>
                        <span>·</span>
                        <span class="font-mono">{item.code}</span>
                      </div>
                    </div>
                    {#if selectedLangCode === item.code}
                      <span class="h-2 w-2 shrink-0 rounded-full bg-rose-400"></span>
                    {/if}
                  </button>
                {:else}
                  <div class="col-span-full py-8 text-center text-xs {isLight ? 'text-zinc-500' : 'text-zinc-400'}">
                    No matching language found for "{langSearch}".
                  </div>
                {/each}
              </div>
            </div>
          {/if}
        </div>

        <!-- ── 2. Sculpted Studio Transcript Canvas ── -->
        <div class="relative z-10 space-y-2">
          <div
            class="stt-transcript-screen relative overflow-hidden rounded-2xl border transition-all duration-300 {isListening
              ? isLight
                ? 'border-rose-400/90 bg-white/95 shadow-[0_0_0_1px_rgba(244,63,94,0.22),0_14px_38px_-14px_rgba(225,29,72,0.28)]'
                : 'border-rose-400/75 bg-black/55 shadow-[0_0_0_1px_rgba(244,63,94,0.28),0_0_40px_-10px_rgba(244,63,94,0.45)]'
              : isLight
                ? 'border-zinc-200/90 bg-white/92 shadow-[inset_0_1px_3px_rgba(15,23,42,0.04)] focus-within:border-rose-400/70'
                : 'border-white/[0.11] bg-black/48 shadow-[inset_0_2px_18px_rgba(0,0,0,0.45)] focus-within:border-rose-400/50'}"
          >
            <!-- Top screen status chrome bar -->
            <div class="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 {isLight ? 'border-zinc-200/75 bg-rose-50/40' : 'border-white/[0.07] bg-white/[0.025]'}">
              <div class="flex items-center gap-2.5">
                <svg class="h-3.5 w-3.5 {isListening ? 'text-rose-400' : isLight ? 'text-rose-500/80' : 'text-rose-300/75'}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M2 10v4M6 6v12M10 3v18M14 8v8M18 5v14M22 10v4" />
                </svg>
                <label for="stt-transcript" class="font-mono text-[10.5px] font-bold uppercase tracking-[0.2em] {isLight ? 'text-zinc-700' : 'text-zinc-200'}">
                  Live Transcript
                </label>
                {#if isListening}
                  <span class="inline-flex items-center gap-1.5 rounded-full border border-rose-400/60 bg-rose-500/20 px-2 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider {isLight ? 'text-rose-700' : 'text-rose-200'}">
                    <span class="h-1.5 w-1.5 rounded-full bg-rose-400 animate-ping"></span>
                    <span>REC · {formattedTime}</span>
                  </span>
                {:else if confidencePct !== null}
                  <span class="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-semibold {isLight ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300'}">
                    {confidencePct}% match
                  </span>
                {/if}
              </div>

              <div class="flex items-center gap-2.5">
                <span class="hidden font-mono text-[10.5px] tabular-nums sm:inline {isLight ? 'text-zinc-500' : 'text-zinc-400'}">
                  {wordCount}w · {charCount}c
                </span>
                <!-- Font size switcher -->
                <div class="inline-flex items-center overflow-hidden rounded-lg border {isLight ? 'border-zinc-200 bg-white' : 'border-white/10 bg-black/40'}">
                  <button
                    type="button"
                    onclick={() => (fontSize = 'sm')}
                    class="cursor-pointer px-2 py-0.5 text-[10px] font-bold transition-colors {fontSize === 'sm' ? 'bg-rose-500/25 text-rose-400' : 'opacity-50 hover:opacity-100'}"
                    aria-label="Small font"
                  >A-</button>
                  <button
                    type="button"
                    onclick={() => (fontSize = 'md')}
                    class="cursor-pointer px-2 py-0.5 text-[10.5px] font-bold transition-colors {fontSize === 'md' ? 'bg-rose-500/25 text-rose-400' : 'opacity-50 hover:opacity-100'}"
                    aria-label="Default font"
                  >A</button>
                  <button
                    type="button"
                    onclick={() => (fontSize = 'lg')}
                    class="cursor-pointer px-2 py-0.5 text-[11.5px] font-bold transition-colors {fontSize === 'lg' ? 'bg-rose-500/25 text-rose-400' : 'opacity-50 hover:opacity-100'}"
                    aria-label="Large font"
                  >A+</button>
                </div>
              </div>
            </div>

            <!-- Subtle faint acoustic lines watermark inside empty transcript canvas -->
            {#if !transcript.trim() && !isListening}
              <svg class="pointer-events-none absolute right-5 bottom-4 h-16 w-44 select-none {isLight ? 'text-rose-500/[0.08]' : 'text-rose-300/[0.08]'}" viewBox="0 0 180 64" fill="none" aria-hidden="true">
                <path d="M2 32 C 18 10, 34 54, 52 32 S 86 12, 104 32 S 138 54, 156 32 S 170 20, 178 32" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
                <path d="M2 32 C 22 48, 42 16, 62 32 S 102 48, 122 32 S 162 18, 178 32" stroke="currentColor" stroke-width="1" stroke-dasharray="3 4" />
              </svg>
            {/if}

            <textarea
              id="stt-transcript"
              bind:value={transcript}
              dir={activeLang.rtl ? 'rtl' : 'ltr'}
              rows="8"
              placeholder={activeLang.rtl
                ? 'نیچے مائیک دبائیں اور بولیں — آپ کی آواز فوراً یہاں ٹیکسٹ میں بدل جائے گی...'
                : 'Tap the microphone below (or press Alt + R) and start speaking — your live transcript appears here...'}
              class="relative z-10 w-full resize-y bg-transparent px-4 py-4 leading-relaxed outline-none sm:px-5 sm:py-5 {textSizeCls} {isLight
                ? 'text-zinc-900 placeholder:text-zinc-400'
                : 'text-white placeholder:text-zinc-500'}"
            ></textarea>

            <!-- Live Interim Streaming Strip -->
            {#if isListening || interimText}
              <div class="flex items-center gap-2.5 border-t px-4 py-2.5 {isLight ? 'border-rose-200/80 bg-rose-50/85' : 'border-rose-500/25 bg-gradient-to-r from-rose-950/60 via-rose-900/35 to-rose-950/60'}">
                <span class="flex items-center gap-0.5" aria-hidden="true">
                  <span class="stt-mini-bar h-2 w-0.5 rounded-full bg-rose-400"></span>
                  <span class="stt-mini-bar h-3.5 w-0.5 rounded-full bg-rose-400" style="animation-delay:0.12s"></span>
                  <span class="stt-mini-bar h-4 w-0.5 rounded-full bg-rose-300" style="animation-delay:0.24s"></span>
                  <span class="stt-mini-bar h-3 w-0.5 rounded-full bg-rose-400" style="animation-delay:0.36s"></span>
                  <span class="stt-mini-bar h-2 w-0.5 rounded-full bg-rose-400" style="animation-delay:0.48s"></span>
                </span>
                <div
                  bind:this={interimScrollEl}
                  class="min-w-0 flex-1 overflow-x-auto whitespace-nowrap text-xs font-medium {isLight ? 'text-rose-700' : 'text-rose-100'}"
                  aria-live="polite"
                >
                  {interimText || `Listening live in ${activeLang.label}… speak clearly`}
                </div>
                <span class="shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold {isLight ? 'bg-rose-100 text-rose-700' : 'bg-rose-500/20 text-rose-200'}">
                  {confidencePct !== null ? `${confidencePct}%` : 'LIVE'}
                </span>
              </div>
            {/if}
          </div>

          {#if showUndo}
            <div class="flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2 text-xs {isLight ? 'border-amber-300 bg-amber-50 text-amber-800' : 'border-amber-400/30 bg-amber-500/12 text-amber-200'}">
              <span>Transcript cleared.</span>
              <button type="button" onclick={undoClear} class="cursor-pointer font-bold underline hover:opacity-80">Undo</button>
            </div>
          {/if}

          {#if !browserSupported || errorMsg}
            <div class="flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs {isLight ? 'border-rose-300 bg-rose-50 text-rose-700' : 'border-rose-500/35 bg-rose-500/15 text-rose-200'}">
              <svg class="mt-0.5 h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg>
              <span>{errorMsg || 'Web Speech API is not supported in this browser. Please open this page in Google Chrome or Microsoft Edge.'}</span>
            </div>
          {/if}
        </div>

        <!-- ── 3. Centerpiece Interactive Mic Deck + Export Toolbar ── -->
        <div class="relative z-10 flex flex-col items-center gap-4 rounded-2xl border px-4 py-4 sm:px-6 sm:py-5 {isLight
          ? 'border-rose-200/75 bg-gradient-to-b from-white/75 via-rose-50/45 to-white/70 shadow-[inset_0_1px_0_rgba(255,255,255,0.95)]'
          : 'border-white/[0.08] bg-gradient-to-b from-white/[0.03] via-rose-950/20 to-black/30 shadow-[inset_0_1px_0_rgba(255,220,228,0.08)]'}">
          <!-- Symmetrical Reactive Visualizer + Sculpted Circular Mic Button -->
          <div class="flex w-full items-center justify-center gap-3 sm:gap-5">
            <!-- Left 12 Spectrum Bars (mirrored outward) -->
            <div class="hidden h-12 flex-1 items-center justify-end gap-1 sm:flex" aria-hidden="true">
              {#each micLevels.slice(2, 14).reverse() as lvl, i (i)}
                <span
                  class="w-1 rounded-full transition-all duration-100 {isListening
                    ? 'bg-gradient-to-t from-red-600 via-rose-500 to-rose-300 shadow-[0_0_8px_rgba(244,63,94,0.55)]'
                    : isLight
                      ? 'bg-rose-400/35 stt-idle-wave'
                      : 'bg-rose-300/28 stt-idle-wave'}"
                  style="height: {isListening ? Math.max(16, Math.round(lvl * 0.95)) : 18 + Math.round(Math.sin(i * 0.72) * 10 + 10)}%; animation-delay: {i * 0.09}s;"
                ></span>
              {/each}
            </div>

            <!-- Interactive Sculpted Circular Mic Trigger -->
            <div class="relative flex shrink-0 items-center justify-center">
              <!-- Ambient outer glow aura -->
              <span
                class="pointer-events-none absolute -inset-4 rounded-full blur-xl transition-opacity duration-300 {isListening
                  ? 'bg-rose-500/45 opacity-100'
                  : isLight
                    ? 'bg-rose-400/20 opacity-65'
                    : 'bg-rose-500/25 opacity-60'}"
                aria-hidden="true"
              ></span>

              <!-- Expanding concentric ripple rings while recording -->
              {#if isListening}
                <span class="stt-mic-ripple pointer-events-none absolute -inset-1.5 rounded-full border border-rose-400/70" aria-hidden="true"></span>
                <span class="stt-mic-ripple stt-mic-ripple-2 pointer-events-none absolute -inset-1.5 rounded-full border border-rose-300/50" aria-hidden="true"></span>
              {/if}

              <!-- Precision orbital SVG ring around the mic button -->
              <svg
                class="pointer-events-none absolute -inset-2.5 h-[calc(100%+20px)] w-[calc(100%+20px)] {isListening ? 'stt-orbit-fast text-rose-400' : isLight ? 'stt-orbit text-rose-400/55' : 'stt-orbit text-rose-300/45'}"
                viewBox="0 0 100 100"
                fill="none"
                aria-hidden="true"
              >
                <circle cx="50" cy="50" r="46" stroke="currentColor" stroke-width="1" stroke-dasharray={isListening ? '18 8 6 8' : '4 8'} />
                <circle cx="50" cy="4" r="2.2" fill="currentColor" />
                {#if isListening}
                  <circle cx="50" cy="96" r="2.2" fill="currentColor" />
                {/if}
              </svg>

              <button
                type="button"
                onclick={toggleListening}
                aria-label={isListening ? 'Stop live transcription' : 'Start live microphone transcription'}
                aria-pressed={isListening}
                title={isListening ? 'Stop listening (Alt + R)' : 'Tap mic to speak (Alt + R)'}
                class="stt-mic-dome group relative flex h-[70px] w-[70px] cursor-pointer items-center justify-center rounded-full border text-white transition-all duration-200 active:scale-95 sm:h-[76px] sm:w-[76px] {isListening
                  ? 'stt-mic-dome-live border-rose-200/80'
                  : 'border-rose-300/55 hover:scale-[1.05]'}"
              >
                <!-- Specular glass sheen arc -->
                <span class="pointer-events-none absolute inset-x-3 top-1.5 h-5 rounded-full bg-gradient-to-b from-white/40 to-transparent blur-[1px]" aria-hidden="true"></span>

                {#if isListening}
                  <!-- Live Stop + Acoustic Pulse Glyph -->
                  <svg class="relative z-10 h-7 w-7 drop-shadow-[0_2px_8px_rgba(0,0,0,0.35)]" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <rect x="6.5" y="6.5" width="11" height="11" rx="2.6" fill="currentColor" />
                  </svg>
                {:else}
                  <!-- Crisp Studio Condenser Microphone SVG -->
                  <svg class="relative z-10 h-8 w-8 drop-shadow-[0_2px_10px_rgba(0,0,0,0.35)] transition-transform duration-200 group-hover:scale-105" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <rect x="9" y="2.5" width="6" height="11" rx="3" fill="currentColor" fill-opacity="0.22" />
                    <line x1="9.5" y1="6.5" x2="14.5" y2="6.5" stroke-width="1.2" opacity="0.65" />
                    <line x1="9.5" y1="9.5" x2="14.5" y2="9.5" stroke-width="1.2" opacity="0.65" />
                    <path d="M5 10.5v1.5a7 7 0 0 0 14 0v-1.5" />
                    <path d="M12 19v2.8M8.8 21.8h6.4" />
                  </svg>
                {/if}
              </button>
            </div>

            <!-- Right 12 Spectrum Bars (mirrored outward) -->
            <div class="hidden h-12 flex-1 items-center justify-start gap-1 sm:flex" aria-hidden="true">
              {#each micLevels.slice(14, 26) as lvl, i (i)}
                <span
                  class="w-1 rounded-full transition-all duration-100 {isListening
                    ? 'bg-gradient-to-t from-red-600 via-rose-500 to-rose-300 shadow-[0_0_8px_rgba(244,63,94,0.55)]'
                    : isLight
                      ? 'bg-rose-400/35 stt-idle-wave'
                      : 'bg-rose-300/28 stt-idle-wave'}"
                  style="height: {isListening ? Math.max(16, Math.round(lvl * 0.95)) : 18 + Math.round(Math.sin(i * 0.72 + 1.1) * 10 + 10)}%; animation-delay: {(i + 3) * 0.09}s;"
                ></span>
              {/each}
            </div>
          </div>

          <!-- Compact Mobile Spectrum (shown below mic on small phones) -->
          {#if isListening}
            <div class="flex h-6 items-center gap-0.5 sm:hidden" aria-hidden="true">
              {#each micLevels.slice(6, 22) as lvl, i (i)}
                <span
                  class="w-1 rounded-full bg-gradient-to-t from-red-600 to-rose-300 transition-all duration-75"
                  style="height: {Math.max(20, Math.round(lvl * 0.9))}%;"
                ></span>
              {/each}
            </div>
          {/if}

          <!-- Status Micro-Caption + Utility Export Toolbar -->
          <div class="flex w-full flex-wrap items-center justify-between gap-3 border-t pt-3.5 {isLight ? 'border-zinc-200/80' : 'border-white/[0.07]'}">
            <div class="flex items-center gap-2 text-xs">
              <span class="h-2 w-2 rounded-full {isListening ? 'bg-rose-500 animate-ping' : browserSupported ? 'bg-emerald-400' : 'bg-amber-400'}"></span>
              <span class="font-medium {isLight ? 'text-zinc-700' : 'text-zinc-200'}">
                {#if isListening}
                  Listening live · <span class="font-mono text-rose-400">{formattedTime}</span> · tap mic to stop
                {:else}
                  Tap mic to speak <span class="hidden opacity-60 sm:inline">· or press</span>
                  <kbd class="hidden rounded border px-1.5 py-0.5 font-mono text-[10px] sm:inline {isLight ? 'border-zinc-300 bg-white text-zinc-600' : 'border-white/15 bg-white/[0.06] text-zinc-300'}">Alt+R</kbd>
                {/if}
              </span>
            </div>

            <div class="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onclick={copyTranscript}
                disabled={!transcript.trim()}
                class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11.5px] font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-35 {copied
                  ? isLight
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                    : 'border-emerald-400/45 bg-emerald-500/15 text-emerald-300'
                  : isLight
                    ? 'border-zinc-200 bg-white text-zinc-700 hover:border-rose-300 hover:text-zinc-900'
                    : 'border-white/10 bg-white/[0.05] text-zinc-200 hover:border-rose-400/50 hover:bg-white/10'}"
              >
                <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  {#if copied}
                    <path d="M20 6 9 17l-5-5" />
                  {:else}
                    <rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                  {/if}
                </svg>
                <span>{copied ? 'Copied!' : 'Copy'}</span>
              </button>
              <button
                type="button"
                onclick={() => downloadFile('txt')}
                disabled={!transcript.trim()}
                class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11.5px] font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-35 {isLight
                  ? 'border-zinc-200 bg-white text-zinc-700 hover:border-rose-300 hover:text-zinc-900'
                  : 'border-white/10 bg-white/[0.05] text-zinc-200 hover:border-rose-400/50 hover:bg-white/10'}"
              >
                <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>
                <span>.TXT</span>
              </button>
              <button
                type="button"
                onclick={() => downloadFile('md')}
                disabled={!transcript.trim()}
                class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11.5px] font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-35 {isLight
                  ? 'border-zinc-200 bg-white text-zinc-700 hover:border-rose-300 hover:text-zinc-900'
                  : 'border-white/10 bg-white/[0.05] text-zinc-200 hover:border-rose-400/50 hover:bg-white/10'}"
              >
                <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/></svg>
                <span>.MD</span>
              </button>
              <button
                type="button"
                onclick={clearTranscript}
                disabled={!transcript && !isListening}
                class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11.5px] font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-35 {isLight
                  ? 'border-zinc-200 bg-white text-rose-600 hover:border-rose-300 hover:bg-rose-50'
                  : 'border-white/10 bg-white/[0.05] text-rose-300 hover:border-rose-400/45 hover:bg-rose-500/15'}"
              >
                <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
                <span>Clear</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- ── RIGHT: Cardless Seamless SVG Blueprint Diagram (modeled after API Docs banner) ── -->
      <aside class="relative flex flex-col items-center justify-center gap-6 py-2 lg:py-4">
        <!-- Minimal floating title -->
        <div class="text-center">
          <h2 class="text-2xl font-extrabold tracking-[-0.025em] sm:text-[28px] {isLight ? 'text-zinc-900' : 'text-white'}">
            Live Transcribe
          </h2>
          <p class="mt-1.5 text-sm {isLight ? 'text-zinc-500' : 'text-zinc-400'}">
            Attach with your devices or with AI
          </p>
        </div>

        <!-- Pure Vector SVG Blueprint Flow (NO card background, floats seamlessly on canvas) -->
        <svg
          class="block h-auto w-full max-w-[460px] overflow-visible"
          viewBox="0 0 460 272"
          fill="none"
          role="img"
          aria-label="Live Speech-to-Text API connected to Website, Laptop, Mobile, and AI Bot"
        >
          <!-- Subtle concentric blueprint arcs around central API Hub (226, 136) -->
          <circle
            cx="226"
            cy="136"
            r="64"
            stroke={isLight ? '#be123c' : '#fda4af'}
            stroke-opacity={isLight ? '0.22' : '0.20'}
            stroke-width="1"
            stroke-dasharray="4 6"
            class="stt-api-spin"
          />
          <circle
            cx="226"
            cy="136"
            r="45"
            stroke={isLight ? '#e11d48' : '#fb7185'}
            stroke-opacity={isLight ? '0.32' : '0.28'}
            stroke-width="1.2"
            stroke-dasharray="8 4"
            class="stt-api-spin-rev"
          />

          <!-- Flowing connector rail: Equalizer -> STT Pill -> API Hub -->
          <path
            d="M72 136 H202"
            stroke={isLight ? '#3f3f46' : '#fda4af'}
            stroke-opacity="0.48"
            stroke-width="1.35"
            stroke-dasharray="4 4"
            class="stt-api-dash"
          />

          <!-- Flowing connector rails: API Hub (250, 136) -> Website / Laptop / Mobile / AI Bot -->
          <path
            d="M250 136 C 288 136, 296 34, 342 34"
            stroke={isLight ? '#3f3f46' : '#fecdd3'}
            stroke-opacity="0.5"
            stroke-width="1.35"
            stroke-dasharray="4 4"
            class="stt-api-dash"
          />
          <path
            d="M250 136 C 286 136, 298 102, 342 102"
            stroke={isLight ? '#27272a' : '#fff1f2'}
            stroke-opacity="0.5"
            stroke-width="1.35"
            stroke-dasharray="4 4"
            class="stt-api-dash"
          />
          <path
            d="M250 136 C 286 136, 298 170, 342 170"
            stroke={isLight ? '#3f3f46' : '#fda4af'}
            stroke-opacity="0.5"
            stroke-width="1.35"
            stroke-dasharray="4 4"
            class="stt-api-dash"
          />
          <path
            d="M250 136 C 288 136, 296 238, 342 238"
            stroke={isLight ? '#52525b' : '#fb7185'}
            stroke-opacity="0.5"
            stroke-width="1.35"
            stroke-dasharray="4 4"
            class="stt-api-dash"
          />

          <!-- Live animated equalizer bars (left input) -->
          <g transform="translate(8, 114)">
            <rect x="0" y="13" width="4.2" height="18" rx="2.1" fill={isLight ? '#18181b' : '#fff1f2'} class="stt-eq-bar" />
            <rect x="10" y="5" width="4.2" height="34" rx="2.1" fill={isLight ? '#be123c' : '#fb7185'} class="stt-eq-bar" style="animation-delay:0.12s" />
            <rect x="20" y="0" width="4.2" height="44" rx="2.1" fill={isLight ? '#18181b' : '#fff1f2'} class="stt-eq-bar" style="animation-delay:0.24s" />
            <rect x="30" y="9" width="4.2" height="26" rx="2.1" fill={isLight ? '#52525b' : '#fda4af'} class="stt-eq-bar" style="animation-delay:0.36s" />
            <rect x="40" y="3" width="4.2" height="38" rx="2.1" fill={isLight ? '#be123c' : '#f43f5e'} class="stt-eq-bar" style="animation-delay:0.18s" />
            <rect x="50" y="11" width="4.2" height="22" rx="2.1" fill={isLight ? '#3f3f46' : '#fecdd3'} class="stt-eq-bar" style="animation-delay:0.08s" />
          </g>

          <!-- STT Pill Node -->
          <g transform="translate(98, 122)">
            <rect
              x="0"
              y="0"
              width="58"
              height="28"
              rx="14"
              fill={isLight ? '#18181b' : '#14060b'}
              stroke={isLight ? '#18181b' : 'rgba(251,113,133,0.48)'}
              stroke-width="1.3"
            />
            <text x="29" y="17.5" text-anchor="middle" fill="#fff1f2" font-size="10.5" font-family="ui-monospace, SFMono-Regular, monospace" font-weight="700" letter-spacing="0.8">STT</text>
          </g>

          <!-- Central API Core Hub -->
          <g transform="translate(226, 136)">
            <circle r="24" fill={isLight ? '#18181b' : '#090306'} stroke={isLight ? '#be123c' : 'rgba(251,113,133,0.82)'} stroke-width="1.6" />
            <text x="0" y="4" text-anchor="middle" fill="#fff1f2" font-size="11" font-family="ui-monospace, SFMono-Regular, monospace" font-weight="800" letter-spacing="0.8">API</text>
          </g>

          <!-- 1. Website Node -->
          <g transform="translate(342, 14)">
            <rect x="0" y="0" width="40" height="40" rx="11" fill={isLight ? '#18181b' : '#12060b'} stroke={isLight ? '#18181b' : 'rgba(251,113,133,0.45)'} stroke-width="1.3" />
            <rect x="9" y="11" width="22" height="18" rx="2.5" stroke="#fff1f2" stroke-width="1.4" />
            <line x1="9" y1="16.5" x2="31" y2="16.5" stroke="#fda4af" stroke-width="1.1" />
            <circle cx="13" cy="13.8" r="1" fill="#fb7185" />
            <circle cx="16.5" cy="13.8" r="1" fill="#fda4af" />
            <line x1="13" y1="21" x2="25" y2="21" stroke="#d4d4d8" stroke-width="1.2" stroke-linecap="round" />
            <line x1="13" y1="24.5" x2="21" y2="24.5" stroke="#fb7185" stroke-width="1.2" stroke-linecap="round" />
            <text x="50" y="23.5" fill={isLight ? '#18181b' : '#f4f4f5'} font-size="10.5" font-family="ui-monospace, SFMono-Regular, monospace" font-weight="700" letter-spacing="0.8">WEBSITE</text>
          </g>

          <!-- 2. Laptop Node -->
          <g transform="translate(342, 82)">
            <rect x="0" y="0" width="40" height="40" rx="11" fill={isLight ? '#18181b' : '#12060b'} stroke={isLight ? '#18181b' : 'rgba(251,113,133,0.45)'} stroke-width="1.3" />
            <rect x="10" y="11" width="20" height="13.5" rx="2" stroke="#fff1f2" stroke-width="1.4" />
            <line x1="7" y1="27.5" x2="33" y2="27.5" stroke="#fff1f2" stroke-width="1.5" stroke-linecap="round" />
            <line x1="14" y1="16" x2="26" y2="16" stroke="#fb7185" stroke-width="1.3" stroke-linecap="round" />
            <line x1="14" y1="19.5" x2="22" y2="19.5" stroke="#a1a1aa" stroke-width="1.2" stroke-linecap="round" />
            <text x="50" y="23.5" fill={isLight ? '#18181b' : '#f4f4f5'} font-size="10.5" font-family="ui-monospace, SFMono-Regular, monospace" font-weight="700" letter-spacing="0.8">LAPTOP</text>
          </g>

          <!-- 3. Mobile Node -->
          <g transform="translate(342, 150)">
            <rect x="0" y="0" width="40" height="40" rx="11" fill={isLight ? '#27272a' : '#12060b'} stroke={isLight ? '#27272a' : 'rgba(251,113,133,0.45)'} stroke-width="1.3" />
            <rect x="13" y="8" width="14" height="24" rx="2.6" stroke="#fff1f2" stroke-width="1.4" />
            <circle cx="20" cy="28" r="1.1" fill="#fb7185" />
            <line x1="17" y1="11.5" x2="23" y2="11.5" stroke="#fda4af" stroke-width="1.2" stroke-linecap="round" />
            <line x1="17" y1="17.5" x2="17" y2="22" stroke="#fb7185" stroke-width="1.3" stroke-linecap="round" />
            <line x1="20" y1="15.5" x2="20" y2="23.5" stroke="#fff1f2" stroke-width="1.3" stroke-linecap="round" />
            <line x1="23" y1="17.5" x2="23" y2="22" stroke="#fb7185" stroke-width="1.3" stroke-linecap="round" />
            <text x="50" y="23.5" fill={isLight ? '#18181b' : '#f4f4f5'} font-size="10.5" font-family="ui-monospace, SFMono-Regular, monospace" font-weight="700" letter-spacing="0.8">MOBILE</text>
          </g>

          <!-- 4. AI Bot Node -->
          <g transform="translate(342, 218)">
            <rect x="0" y="0" width="40" height="40" rx="11" fill={isLight ? '#18181b' : '#12060b'} stroke={isLight ? '#18181b' : 'rgba(251,113,133,0.45)'} stroke-width="1.3" />
            <line x1="20" y1="7.5" x2="20" y2="12" stroke="#fff1f2" stroke-width="1.4" stroke-linecap="round" />
            <circle cx="20" cy="6.8" r="1.5" fill="#fb7185" class="stt-dot-blink" />
            <rect x="10.5" y="12" width="19" height="15.5" rx="4" stroke="#fff1f2" stroke-width="1.4" />
            <circle cx="16" cy="19.2" r="1.7" fill="#fb7185" />
            <circle cx="24" cy="19.2" r="1.7" fill="#fb7185" />
            <line x1="8" y1="17.5" x2="8" y2="22" stroke="#fda4af" stroke-width="1.4" stroke-linecap="round" />
            <line x1="32" y1="17.5" x2="32" y2="22" stroke="#fda4af" stroke-width="1.4" stroke-linecap="round" />
            <line x1="16" y1="23.8" x2="24" y2="23.8" stroke="#fecdd3" stroke-width="1.2" stroke-linecap="round" />
            <text x="50" y="23.5" fill={isLight ? '#18181b' : '#f4f4f5'} font-size="10.5" font-family="ui-monospace, SFMono-Regular, monospace" font-weight="700" letter-spacing="0.8">AI BOT</text>
          </g>

          <!-- Real traveling signal pulses along every conduit -->
          <circle r="2.8" fill={isLight ? '#be123c' : '#fff1f2'}>
            <animateMotion dur="2.2s" repeatCount="indefinite" path="M72 136 H202" />
          </circle>
          <circle r="2.5" fill={isLight ? '#18181b' : '#fb7185'}>
            <animateMotion dur="2.1s" begin="0.2s" repeatCount="indefinite" path="M250 136 C 288 136, 296 34, 342 34" />
          </circle>
          <circle r="2.5" fill={isLight ? '#be123c' : '#fff1f2'}>
            <animateMotion dur="1.9s" begin="0.7s" repeatCount="indefinite" path="M250 136 C 286 136, 298 102, 342 102" />
          </circle>
          <circle r="2.5" fill={isLight ? '#3f3f46' : '#fda4af'}>
            <animateMotion dur="2.0s" begin="1.1s" repeatCount="indefinite" path="M250 136 C 286 136, 298 170, 342 170" />
          </circle>
          <circle r="2.5" fill={isLight ? '#be123c' : '#fb7185'}>
            <animateMotion dur="2.4s" begin="1.5s" repeatCount="indefinite" path="M250 136 C 288 136, 296 238, 342 238" />
          </circle>
        </svg>

        <!-- Copy AI Prompt Label + Read API Documents Button (no card box) -->
        <div class="flex w-full max-w-[280px] flex-col items-center gap-3 text-center">
          <button
            type="button"
            onclick={copyAiPrompt}
            class="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold transition-colors {copiedPrompt
              ? 'text-emerald-400'
              : isLight ? 'text-rose-700 hover:text-rose-600' : 'text-rose-200 hover:text-white'}"
          >
            <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              {#if copiedPrompt}
                <path d="M20 6 9 17l-5-5" />
              {:else}
                <rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
              {/if}
            </svg>
            <span>{copiedPrompt ? 'AI Prompt Copied!' : 'Also can copy AI prompt'}</span>
          </button>

          <button
            type="button"
            onclick={() => onOpenDocs('stt')}
            class="stt-btn-shimmer group relative inline-flex w-full cursor-pointer items-center justify-center gap-2 overflow-hidden rounded-full bg-gradient-to-r from-[#fb7185] via-[#f43f5e] to-[#be123c] px-5 py-3 text-xs font-extrabold uppercase tracking-[0.14em] text-white shadow-[0_10px_28px_-8px_rgba(225,29,72,0.8)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_14px_34px_-8px_rgba(225,29,72,0.95)] active:scale-[0.98]"
          >
            <svg class="relative z-10 h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
              <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" />
            </svg>
            <span class="relative z-10">Read API Documents</span>
            <svg class="relative z-10 h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-1" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <path d="M5 12h14M12 5l7 7-7 7" />
            </svg>
          </button>
        </div>
      </aside>
    </div>
  </section>

  <!-- ══════════ FULL-WIDTH ALTERNATING COUNTRY FLAGS MARQUEE (4 ROWS) ══════════ -->
  <section id="stt-flags" class="relative z-10 w-full overflow-hidden pt-10 pb-20 sm:pt-14 sm:pb-28">
    <div class="mx-auto mb-9 max-w-4xl px-6 text-center">
      <!-- Animated Orbiting Globe Header Icon -->
      <div class="mx-auto mb-3.5 flex h-14 w-14 items-center justify-center rounded-full border {isLight ? 'border-rose-300 bg-rose-50' : 'border-rose-400/35 bg-rose-500/12 shadow-[0_0_28px_-6px_rgba(244,63,94,0.55)]'}" aria-hidden="true">
        <svg class="h-7 w-7 text-rose-400 stt-globe-drift" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="9" />
          <ellipse cx="12" cy="12" rx="4" ry="9" />
          <path d="M3 12h18" />
          <path d="M4.5 7.5h15M4.5 16.5h15" opacity="0.55" />
        </svg>
      </div>
      <h2 class="heading-metallic text-2xl font-bold tracking-[-0.03em] sm:text-4xl lg:text-[42px]">
        {STT_MARQUEE_FLAGS.length}+ Supported Countries &amp; Dialects
      </h2>
      <p class="mt-2 text-xs sm:text-sm {isLight ? 'text-zinc-600' : 'text-zinc-400'}">
        Hover any row to pause · Click any flag to switch the live Speech-to-Text recognizer immediately.
      </p>
    </div>

    <!-- Edge-faded & shaded full-width 4-row alternating marquee -->
    <div class="stt-marquee-mask relative w-full space-y-3 sm:space-y-4">
      <div
        class="pointer-events-none absolute inset-y-0 left-0 z-20 w-20 backdrop-blur-[2px] sm:w-36 lg:w-52 {isLight
          ? 'bg-gradient-to-r from-[#fff1f2] via-[#fff1f2]/80 to-transparent'
          : 'bg-gradient-to-r from-[#090306] via-[#090306]/80 to-transparent'}"
        aria-hidden="true"
      ></div>
      <div
        class="pointer-events-none absolute inset-y-0 right-0 z-20 w-20 backdrop-blur-[2px] sm:w-36 lg:w-52 {isLight
          ? 'bg-gradient-to-l from-[#fff1f2] via-[#fff1f2]/80 to-transparent'
          : 'bg-gradient-to-l from-[#090306] via-[#090306]/80 to-transparent'}"
        aria-hidden="true"
      ></div>

      {#each FLAG_ROWS as row (row.id)}
        <div class="stt-marquee-row overflow-hidden py-0.5">
          <div
            class="stt-marquee-track flex w-max gap-3 sm:gap-4 {row.dir === 'right' ? 'stt-scroll-right' : 'stt-scroll-left'}"
            style="animation-duration: {row.duration}s;"
          >
            {#each [...row.items, ...row.items] as flagItem, idx (`${row.id}-${flagItem.country}-${idx}`)}
              <button
                type="button"
                onclick={() => selectLanguage(flagItem.code, true)}
                class="group relative inline-flex shrink-0 cursor-pointer items-center gap-2.5 overflow-hidden rounded-2xl border px-4 py-2.5 backdrop-blur-md transition-all duration-200 hover:-translate-y-0.5 {selectedLangCode === flagItem.code
                  ? 'border-rose-400/75 bg-gradient-to-r from-red-600/35 to-rose-700/30 text-white shadow-[0_0_24px_-6px_rgba(244,63,94,0.8)]'
                  : isLight
                    ? 'border-zinc-200 bg-white/88 text-zinc-800 shadow-sm hover:border-rose-300 hover:bg-rose-50'
                    : 'border-white/[0.09] bg-black/50 text-zinc-200 hover:border-rose-400/50 hover:bg-rose-950/40 hover:text-white'}"
              >
                <span class="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-rose-400/35 to-transparent opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true"></span>
                <span class="text-xl leading-none sm:text-2xl">{flagItem.flag}</span>
                <div class="text-left">
                  <div class="flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold sm:text-[13px]">
                    <span>{flagItem.country}</span>
                    {#if selectedLangCode === flagItem.code}
                      <span class="h-1.5 w-1.5 rounded-full bg-rose-400"></span>
                    {/if}
                  </div>
                  <div class="font-mono text-[10px] opacity-60">{flagItem.code}</div>
                </div>
              </button>
            {/each}
          </div>
        </div>
      {/each}
    </div>
  </section>

  <footer class="relative z-10 border-t px-4 py-6 text-center text-xs {isLight ? 'border-zinc-900/10 text-zinc-500' : 'border-white/[0.06] text-zinc-500'}">
    © {new Date().getFullYear()} Cheap Voices · Speech to Text Studio · Powered by Chrome &amp; Edge Web Speech API
  </footer>
</div>

<style>
  .stt-scroll::-webkit-scrollbar {
    width: 6px;
    height: 6px;
  }
  .stt-scroll::-webkit-scrollbar-thumb {
    background: rgba(244, 63, 94, 0.35);
    border-radius: 9999px;
  }
  .stt-scroll::-webkit-scrollbar-track {
    background: transparent;
  }

  /* Active recording subtle luminous border glow on main card */
  .stt-card-live {
    box-shadow:
      0 0 0 1px rgba(244, 63, 94, 0.5),
      0 28px 80px -24px rgba(225, 29, 72, 0.5),
      inset 0 1px 0 rgba(255, 210, 222, 0.2);
  }

  /* Sculpted Studio Microphone Dome */
  .stt-mic-dome {
    background: radial-gradient(
      circle at 32% 24%,
      #fda4af 0%,
      #f43f5e 38%,
      #be123c 78%,
      #881337 100%
    );
    box-shadow:
      0 14px 36px -6px rgba(225, 29, 72, 0.72),
      0 0 0 5px rgba(244, 63, 94, 0.14),
      inset 0 2px 6px rgba(255, 255, 255, 0.35),
      inset 0 -8px 14px rgba(76, 5, 25, 0.55);
  }
  .stt-mic-dome:hover {
    box-shadow:
      0 18px 42px -6px rgba(225, 29, 72, 0.88),
      0 0 0 6px rgba(244, 63, 94, 0.2),
      inset 0 2px 8px rgba(255, 255, 255, 0.45),
      inset 0 -8px 14px rgba(76, 5, 25, 0.5);
  }
  .stt-mic-dome-live {
    background: radial-gradient(
      circle at 34% 26%,
      #fecdd3 0%,
      #ef4444 36%,
      #e11d48 72%,
      #881337 100%
    );
    box-shadow:
      0 0 0 6px rgba(244, 63, 94, 0.26),
      0 16px 46px -4px rgba(225, 29, 72, 0.95),
      inset 0 2px 8px rgba(255, 255, 255, 0.4),
      inset 0 -8px 16px rgba(76, 5, 25, 0.6);
    animation: sttMicBreathe 1.4s ease-in-out infinite;
  }
  @keyframes sttMicBreathe {
    0%, 100% { transform: scale(1); }
    50% { transform: scale(1.045); }
  }

  /* Expanding ripple rings around active mic */
  .stt-mic-ripple {
    animation: sttMicRipple 1.65s cubic-bezier(0, 0, 0.2, 1) infinite;
  }
  .stt-mic-ripple-2 {
    animation-delay: 0.65s;
  }
  @keyframes sttMicRipple {
    0% { transform: scale(0.95); opacity: 0.85; }
    100% { transform: scale(1.52); opacity: 0; }
  }

  /* Gentle idle wave pulse beside mic */
  .stt-idle-wave {
    animation: sttIdleWave 2.4s ease-in-out infinite alternate;
  }
  @keyframes sttIdleWave {
    0% { transform: scaleY(0.55); opacity: 0.45; }
    100% { transform: scaleY(1.22); opacity: 0.95; }
  }

  /* Background voiceprint rings rotation when listening */
  .stt-vp-spin {
    transform-origin: 260px 186px;
    animation: sttSpin 34s linear infinite;
  }
  .stt-vp-spin-rev {
    transform-origin: 260px 186px;
    animation: sttSpin 24s linear infinite reverse;
  }

  /* Drawer smooth reveal */
  .stt-drawer-in {
    animation: sttDrawerIn 0.22s ease-out both;
  }
  @keyframes sttDrawerIn {
    from { opacity: 0; transform: translateY(-6px); }
    to { opacity: 1; transform: translateY(0); }
  }

  /* Soft edge fade mask for the 3-row horizontal language strip */
  .stt-lang-mask {
    -webkit-mask-image: linear-gradient(to right, transparent 0%, black 7%, black 93%, transparent 100%);
    mask-image: linear-gradient(to right, transparent 0%, black 7%, black 93%, transparent 100%);
  }

  /* Subtle living animations on the speaking female emblem inside Selected card */
  .stt-female-pulse {
    transform-origin: center bottom;
    animation: sttFemaleBreathe 3.8s ease-in-out infinite;
  }
  @keyframes sttFemaleBreathe {
    0%, 100% { transform: scale(1) translateY(0); }
    50% { transform: scale(1.04) translateY(-1.5px); }
  }
  .stt-wave-arc {
    opacity: 0;
    animation: sttWaveEmit 2.2s ease-out infinite;
  }
  .stt-wave-arc-2 {
    animation-delay: 0.45s;
  }
  .stt-wave-arc-3 {
    animation-delay: 0.9s;
  }
  @keyframes sttWaveEmit {
    0% { opacity: 0; transform: translateX(-2px); }
    35% { opacity: 0.9; }
    100% { opacity: 0; transform: translateX(4px); }
  }

  /* Alternating smooth full-width flag marquee */
  .stt-marquee-mask {
    -webkit-mask-image: linear-gradient(to right, transparent 0%, black 12%, black 88%, transparent 100%);
    mask-image: linear-gradient(to right, transparent 0%, black 12%, black 88%, transparent 100%);
  }
  .stt-marquee-row:hover .stt-marquee-track {
    animation-play-state: paused;
  }
  .stt-scroll-right {
    animation-name: sttMarqueeRight;
    animation-timing-function: linear;
    animation-iteration-count: infinite;
  }
  .stt-scroll-left {
    animation-name: sttMarqueeLeft;
    animation-timing-function: linear;
    animation-iteration-count: infinite;
  }
  @keyframes sttMarqueeRight {
    from { transform: translate3d(-50%, 0, 0); }
    to { transform: translate3d(0%, 0, 0); }
  }
  @keyframes sttMarqueeLeft {
    from { transform: translate3d(0%, 0, 0); }
    to { transform: translate3d(-50%, 0, 0); }
  }

  /* Radar mic orb pulsing rings & SVG micro-animations */
  .stt-orb-ping {
    animation: sttPing 1.6s cubic-bezier(0, 0, 0.2, 1) infinite;
  }
  .stt-orb-ping-delay {
    animation: sttPing 1.6s cubic-bezier(0, 0, 0.2, 1) 0.55s infinite;
  }
  @keyframes sttPing {
    0% { transform: scale(1); opacity: 0.72; }
    100% { transform: scale(1.42); opacity: 0; }
  }
  .stt-orbit {
    transform-box: fill-box;
    transform-origin: center;
    animation: sttSpin 24s linear infinite;
  }
  .stt-orbit-fast {
    transform-box: fill-box;
    transform-origin: center;
    animation: sttSpin 9s linear infinite;
  }
  .stt-orbit-rev {
    transform-box: fill-box;
    transform-origin: center;
    animation: sttSpin 18s linear infinite reverse;
  }
  @keyframes sttSpin {
    to { transform: rotate(360deg); }
  }
  .stt-ring-pulse {
    transform-box: fill-box;
    transform-origin: center;
    animation: sttRingOut 2.2s ease-out infinite;
  }
  @keyframes sttRingOut {
    0% { transform: scale(0.88); opacity: 0.6; }
    100% { transform: scale(1.26); opacity: 0; }
  }
  .stt-eq-bar {
    transform-box: fill-box;
    transform-origin: center;
    animation: sttEq 1.25s ease-in-out infinite alternate;
  }
  @keyframes sttEq {
    0% { transform: scaleY(0.38); }
    100% { transform: scaleY(1); }
  }
  .stt-mini-bar {
    animation: sttMini 0.7s ease-in-out infinite alternate;
  }
  @keyframes sttMini {
    0% { transform: scaleY(0.45); opacity: 0.55; }
    100% { transform: scaleY(1.25); opacity: 1; }
  }
  .stt-line-shimmer {
    animation: sttShimmer 2.4s ease-in-out infinite alternate;
  }
  @keyframes sttShimmer {
    0% { opacity: 0.35; }
    100% { opacity: 0.92; }
  }
  .stt-cursor {
    animation: sttBlink 1s steps(2, start) infinite;
  }
  .stt-dot-blink {
    animation: sttBlink 1.5s ease-in-out infinite;
  }
  @keyframes sttBlink {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.2; }
  }
  .stt-api-spin {
    transform-origin: 226px 136px;
    animation: sttSpin 24s linear infinite;
  }
  .stt-api-spin-rev {
    transform-origin: 226px 136px;
    animation: sttSpin 16s linear infinite reverse;
  }
  .stt-api-dash {
    animation: sttApiDash 2.2s linear infinite;
  }
  @keyframes sttApiDash {
    to { stroke-dashoffset: -24; }
  }
  .stt-globe-drift {
    animation: sttFloat 4.8s ease-in-out infinite;
  }
  @keyframes sttFloat {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(-2px) rotate(6deg); }
  }

  @media (prefers-reduced-motion: reduce) {
    .stt-marquee-track,
    .stt-drawer-in,
    .stt-mic-dome-live,
    .stt-mic-ripple,
    .stt-idle-wave,
    .stt-vp-spin,
    .stt-vp-spin-rev,
    .stt-female-pulse,
    .stt-wave-arc,
    .stt-api-spin,
    .stt-api-spin-rev,
    .stt-api-dash,
    .stt-orbit,
    .stt-orbit-fast,
    .stt-orbit-rev,
    .stt-ring-pulse,
    .stt-eq-bar,
    .stt-mini-bar,
    .stt-line-shimmer,
    .stt-cursor,
    .stt-dot-blink,
    .stt-globe-drift {
      animation: none;
    }
  }
</style>
