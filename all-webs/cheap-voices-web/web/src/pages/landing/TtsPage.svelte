<script lang="ts">
  import { onMount } from 'svelte'
  import {
    CHEAP_VOICES_LANGUAGES,
    CHEAP_VOICES_LANGUAGE_NAMES,
    CHEAP_VOICES_LANGUAGE_FLAGS,
    CHEAP_VOICES_REGION_NAMES,
    CHEAP_VOICES_REGION_FLAGS,
    CHEAP_VOICES_NATIVE_VOICES,
    CHEAP_VOICES_SAMPLE_TEXTS,
    CHEAP_VOICES_STREAM_CHUNK_OPTIONS,
  } from '../../lib/cheapVoicesCatalog'
  import {
    isExternalHref,
    safeHref,
    type ContactButtonItem,
    type NavLinkItem,
    type UserProfile,
  } from '../../lib/api'
  import Logo from '../../components/Logo.svelte'
  import SiteIcons from '../../components/SiteIcons.svelte'
  import DailyDealCard from '../../components/DailyDealCard.svelte'
  import VoiceShowcase from '../../components/VoiceShowcase.svelte'

  const TTS_HERO_EQ = [24, 48, 72, 38, 88, 60, 96, 44, 78, 54, 90, 34, 68, 84, 46, 62, 30, 52]

  let {
    theme = 'dark',
    user = null,
    navLinks = [],
    contactButtons = [],
    initialVoice = null,
    initialScrollTarget = null,
    onToggleTheme,
    onBackHome,
    onOpenAuth,
    onOpenDashboard,
    onOpenAdmin,
    onOpenDocs,
    onOpenStt,
    onOpenContact,
    onClaimOffer,
    onNavigateHref,
    onScrollHandled,
  }: {
    theme?: 'dark' | 'light'
    user?: UserProfile | null
    navLinks?: NavLinkItem[]
    contactButtons?: ContactButtonItem[]
    initialVoice?: { id: string; lang: string; region: string } | null
    initialScrollTarget?: 'cloning' | 'step-generate' | null
    onToggleTheme: () => void
    onBackHome: () => void
    onOpenAuth: (mode: 'login' | 'register') => void
    onOpenDashboard: () => void
    onOpenAdmin: () => void
    onOpenDocs: (engine?: 'tts' | 'stt') => void
    onOpenStt?: () => void
    onOpenContact: () => void
    onClaimOffer: () => void
    onNavigateHref?: (url: string, e?: Event) => void
    onScrollHandled?: () => void
  } = $props()

  let mobileMenuOpen = $state(false)

  interface ClonedVoiceItem {
    id: string
    name: string
    lang: string
    audioUrl: string
    blob?: Blob
    createdAt: string
  }

  const AMBIENT_PARTICLES = Array.from({ length: 150 }, (_, i) => {
    const s = ['h-1 w-1', 'h-1.5 w-1.5', 'h-1 w-1', 'h-1.5 w-1.5 blur-[1px]', 'h-2 w-2 blur-[1px]'][i % 5]
    const c = ['bg-zinc-100', 'bg-zinc-200', 'bg-zinc-300', 'bg-zinc-400', 'bg-rose-100'][(i * 3) % 5]
    const l = `${((i * 37.3 + (i % 7) * 4.1) % 97) + 1.5}%`
    const t = `${((i * 19.7 + Math.floor(i / 10) * 2.3) % 96) + 2}%`
    const d = `${(7.0 + ((i * 17) % 45) / 10).toFixed(1)}s`
    const dl = `${(((i * 13) % 36) / 10).toFixed(1)}s`
    const dr = `${((i % 2 === 0 ? 1 : -1) * (8 + (i % 9)))}px`
    const o = (0.24 + ((i * 7) % 28) / 100).toFixed(2)
    return { l, t, s, c, d, dl, dr, o }
  })

  // ── Studio State ────────────────────────────────────────────────
  let selectedLang = $state('en')
  let selectedRegion = $state('')
  let selectedVoice = $state('en-us-f')
  let voiceFilter = $state<'all' | 'Male' | 'Female' | 'clone'>('all')
  let text = $state(CHEAP_VOICES_SAMPLE_TEXTS.en)
  let temp = $state(0.25)
  let speed = $state(1.0)
  let sentencePause = $state(0.22)
  let paragraphPause = $state(0.45)
  let customVoiceId = $state('')
  let seed = $state('')
  let trimSilence = $state(true)
  let splitSentences = $state(true)
  let streamChunkTokens = $state('')
  let openDropdown = $state<'lang' | 'region' | 'voice' | 'chunk' | 'cloneLang' | null>(null)
  let cloneLangExpanded = $state(false)
  let allLangsExpanded = $state(false)

  const QUICK_CLONE_LANGS = ['en', 'ur', 'hi', 'ar']
  const quickCloneLangList = $derived.by(() =>
    QUICK_CLONE_LANGS.includes(cloneLang) ? QUICK_CLONE_LANGS : [cloneLang, ...QUICK_CLONE_LANGS.slice(0, 3)],
  )
  const visibleStep2Langs = $derived.by(() => {
    if (allLangsExpanded) return CHEAP_VOICES_LANGUAGES
    const top = CHEAP_VOICES_LANGUAGES.slice(0, 10)
    return top.includes(selectedLang) ? top : [selectedLang, ...top.slice(0, 9)]
  })

  let generating = $state(false)
  let streaming = $state(false)
  let elapsedMs = $state(0)
  let lastGenMs = $state(0)
  let statusMsg = $state('')
  let errorMsg = $state('')
  let audioUrl = $state('')
  let audioEl = $state<HTMLAudioElement | null>(null)
  let audioStats = $state<{ durationS: number; genS: number; ttfaMs: number; chunks: number } | null>(null)
  let streamChunks = $state<Array<{ index: number; durationMs: number; bytes: number; text?: string }>>([])

  // ── Voice Cloning State ─────────────────────────────────────────
  let cloneName = $state('')
  let cloneLang = $state('en')
  let cloneFile = $state<File | null>(null)
  let cloneDragOver = $state(false)
  let clonePreviewUrl = $state('')
  let clonePlayerEl = $state<HTMLAudioElement | null>(null)
  let clonePlaying = $state(false)
  let cloneCurrentSec = $state(0)
  let cloneDurationSec = $state(0)
  let cloneMuted = $state(false)
  let cloneWaveformPeaks = $state<number[]>([])
  let cloneRecording = $state(false)
  let cloneRecordSec = $state(0)
  let cloneSaving = $state(false)
  let cloneNotice = $state('')
  let cloneError = $state('')
  let clones = $state<ClonedVoiceItem[]>([])
  let playingCloneId = $state<string | null>(null)
  let previewAudio: HTMLAudioElement | null = null
  let recorder: MediaRecorder | null = null
  let recTimer: ReturnType<typeof setInterval> | null = null
  let recChunks: Blob[] = []

  // ── Chrome Built-in Speech-to-Text (Web Speech API) ─────────────
  const STT_LANGUAGES: Array<{ code: string; label: string; flag: string }> = [
    { code: 'en-US', label: 'English (US)', flag: '🇺🇸' },
    { code: 'en-GB', label: 'English (UK)', flag: '🇬🇧' },
    { code: 'en-AU', label: 'English (Australia)', flag: '🇦🇺' },
    { code: 'en-IN', label: 'English (India)', flag: '🇮🇳' },
    { code: 'ur-PK', label: 'Urdu (Pakistan)', flag: '🇵🇰' },
    { code: 'ur-IN', label: 'Urdu (India)', flag: '🇮🇳' },
    { code: 'hi-IN', label: 'Hindi (India)', flag: '🇮🇳' },
    { code: 'ar-SA', label: 'Arabic (Saudi Arabia)', flag: '🇸🇦' },
    { code: 'ar-AE', label: 'Arabic (UAE)', flag: '🇦🇪' },
    { code: 'ar-EG', label: 'Arabic (Egypt)', flag: '🇪🇬' },
    { code: 'fa-IR', label: 'Persian (Iran)', flag: '🇮🇷' },
    { code: 'bn-BD', label: 'Bengali (Bangladesh)', flag: '🇧🇩' },
    { code: 'bn-IN', label: 'Bengali (India)', flag: '🇮🇳' },
    { code: 'tr-TR', label: 'Turkish', flag: '🇹🇷' },
    { code: 'fr-FR', label: 'French', flag: '🇫🇷' },
    { code: 'de-DE', label: 'German', flag: '🇩🇪' },
    { code: 'es-ES', label: 'Spanish (Spain)', flag: '🇪🇸' },
    { code: 'es-MX', label: 'Spanish (Mexico)', flag: '🇲🇽' },
    { code: 'it-IT', label: 'Italian', flag: '🇮🇹' },
    { code: 'pt-BR', label: 'Portuguese (Brazil)', flag: '🇧🇷' },
    { code: 'pt-PT', label: 'Portuguese (Portugal)', flag: '🇵🇹' },
    { code: 'ru-RU', label: 'Russian', flag: '🇷🇺' },
    { code: 'zh-CN', label: 'Chinese (Mandarin)', flag: '🇨🇳' },
    { code: 'zh-HK', label: 'Cantonese (Hong Kong)', flag: '🇭🇰' },
    { code: 'ja-JP', label: 'Japanese', flag: '🇯🇵' },
    { code: 'ko-KR', label: 'Korean', flag: '🇰🇷' },
    { code: 'cs-CZ', label: 'Czech', flag: '🇨🇿' },
    { code: 'uk-UA', label: 'Ukrainian', flag: '🇺🇦' },
    { code: 'id-ID', label: 'Indonesian', flag: '🇮🇩' },
    { code: 'pl-PL', label: 'Polish', flag: '🇵🇱' },
    { code: 'nl-NL', label: 'Dutch', flag: '🇳🇱' },
    { code: 'vi-VN', label: 'Vietnamese', flag: '🇻🇳' },
    { code: 'sv-SE', label: 'Swedish', flag: '🇸🇪' },
    { code: 'th-TH', label: 'Thai', flag: '🇹🇭' },
    { code: 'pa-PK', label: 'Punjabi (Shahmukhi)', flag: '🇵🇰' },
    { code: 'pa-Guru-IN', label: 'Punjabi (Gurmukhi)', flag: '🇮🇳' },
  ]

  let sttListening = $state(false)
  let sttLang = $state('en-US')
  let sttLangOpen = $state(false)
  let sttInterim = $state('')
  let sttError = $state('')
  let sttInterimEl = $state<HTMLDivElement | null>(null)
  let sttBaseText = ''

  $effect(() => {
    void sttInterim
    if (sttInterimEl) {
      sttInterimEl.scrollLeft = sttInterimEl.scrollWidth
    }
  })
  let sttFinalBuffer = ''
  let sttRecognition: {
    lang: string
    continuous: boolean
    interimResults: boolean
    maxAlternatives: number
    start: () => void
    stop: () => void
    abort: () => void
    onstart: (() => void) | null
    onresult: ((ev: any) => void) | null
    onerror: ((ev: any) => void) | null
    onend: (() => void) | null
  } | null = null

  const activeSttLang = $derived(STT_LANGUAGES.find((l) => l.code === sttLang) || STT_LANGUAGES[0])

  function stopStt() {
    if (sttRecognition) {
      try { sttRecognition.stop() } catch {}
    }
    sttListening = false
    sttInterim = ''
  }

  function startStt() {
    sttError = ''
    sttInterim = ''
    const w = window as unknown as Record<string, any>
    const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition
    if (!SpeechRec) {
      sttError = 'Speech-to-text requires Chrome, Edge, or a Chromium browser with Web Speech API support.'
      return
    }
    try {
      if (sttRecognition) {
        try { sttRecognition.abort() } catch {}
      }
      const rec = new SpeechRec()
      rec.lang = sttLang
      rec.continuous = true
      rec.interimResults = true
      rec.maxAlternatives = 1

      sttBaseText = text.trim() ? `${text.trim()} ` : ''
      sttFinalBuffer = ''

      rec.onstart = () => {
        sttListening = true
        sttError = ''
      }

      rec.onresult = (event: any) => {
        let interim = ''
        let finals = ''
        for (let i = 0; i < event.results.length; i++) {
          const transcript = String(event.results[i][0]?.transcript || '')
          if (event.results[i].isFinal) {
            finals += `${transcript.trim()} `
          } else {
            interim += transcript
          }
        }
        sttFinalBuffer = finals
        sttInterim = interim.trim()
        const combined = `${sttBaseText}${sttFinalBuffer}${sttInterim}`.trim()
        text = combined
      }

      rec.onerror = (event: any) => {
        const code = String(event?.error || '')
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          sttError = 'Microphone permission blocked. Allow mic access in your browser address bar and try again.'
        } else if (code === 'no-speech') {
          sttError = 'No speech detected. Click the mic and speak clearly.'
        } else if (code !== 'aborted') {
          sttError = `Speech recognition error (${code || 'unknown'}).`
        }
        sttListening = false
        sttInterim = ''
      }

      rec.onend = () => {
        sttListening = false
        sttInterim = ''
        sttRecognition = null
      }

      sttRecognition = rec
      rec.start()
    } catch (e) {
      sttError = e instanceof Error ? e.message : 'Unable to start speech recognition.'
      sttListening = false
    }
  }

  function toggleStt() {
    sttLangOpen = false
    if (sttListening) {
      stopStt()
    } else {
      startStt()
    }
  }

  function pickSttLang(code: string) {
    sttLang = code
    sttLangOpen = false
    if (sttListening) {
      stopStt()
      setTimeout(() => startStt(), 140)
    }
  }

  const MAX_RECORD_SEC = 10
  let maxRecordSec = $state<5 | 10>(10)

  // ── Live Usage Counters (persisted locally + smooth rolling odometer) ─
  let totalCloned = $state(12840)
  let totalGenerated = $state(84920)
  let onlineUsers = $state(642)
  let lastOnlineUsers = $state(588)

  const DIGIT_STRIP = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]

  function splitCounterChars(val: number): string[] {
    return val.toLocaleString().split('')
  }

  const generatedChars = $derived(splitCounterChars(totalGenerated))
  const onlineChars = $derived(splitCounterChars(onlineUsers))


  let advancedOpen = $state(false)

  function bumpCounter(kind: 'clone' | 'generate') {
    if (kind === 'clone') {
      totalCloned += 1
      try { localStorage.setItem('cheap_voices_cloned', String(totalCloned)) } catch {}
    } else {
      totalGenerated += 1
      try { localStorage.setItem('cheap_voices_generated', String(totalGenerated)) } catch {}
    }
  }

  $effect(() => {
    if (audioEl) audioEl.playbackRate = speed
  })

  const wordCount = $derived(text.trim() ? text.trim().split(/\s+/).length : 0)
  const estTokens = $derived(Math.ceil(text.length / 4))
  const effectiveVoice = $derived(selectedVoice)

  const availableRegions = $derived.by(() => {
    const set = new Set<string>()
    for (const v of CHEAP_VOICES_NATIVE_VOICES) {
      if (v.lang === selectedLang && v.variety) set.add(v.variety)
    }
    return Array.from(set)
  })

  const filteredVoices = $derived.by(() =>
    CHEAP_VOICES_NATIVE_VOICES.filter((v) => {
      if (v.lang !== selectedLang) return false
      if (selectedRegion && v.variety !== selectedRegion) return false
      if (voiceFilter === 'Male' || voiceFilter === 'Female') return v.gender === voiceFilter
      if (voiceFilter === 'clone') return false
      return true
    }),
  )

  const showClonesInVoiceList = $derived(voiceFilter === 'all' || voiceFilter === 'clone')

  const selectedVoiceLabel = $derived.by(() => {
    const native = CHEAP_VOICES_NATIVE_VOICES.find((v) => v.id === selectedVoice)
    if (native) return native.label
    const cl = clones.find((c) => c.id === selectedVoice || `clone:${c.name}` === selectedVoice)
    if (cl) return `${cl.name} (Clone)`
    return selectedVoice || 'Select Voice'
  })

  function pickLang(lg: string) {
    selectedLang = lg
    selectedRegion = ''
    const first = CHEAP_VOICES_NATIVE_VOICES.find((v) => v.lang === lg)
    selectedVoice = first?.id || lg
    const sample = CHEAP_VOICES_SAMPLE_TEXTS[lg]
    if (sample) text = sample
    openDropdown = null
  }

  function pickRegion(reg: string) {
    selectedRegion = reg
    const match = CHEAP_VOICES_NATIVE_VOICES.find((v) => v.lang === selectedLang && (!reg || v.variety === reg))
    if (match) selectedVoice = match.id
    openDropdown = null
  }

  function pickVoice(id: string) {
    selectedVoice = id
    openDropdown = null
  }

  function pcmToWavBlob(chunks: Int16Array[], sampleRate = 24000): Blob {
    let total = 0
    for (const c of chunks) total += c.length
    const dataBytes = total * 2
    const buf = new ArrayBuffer(44 + dataBytes)
    const view = new DataView(buf)
    const write = (off: number, s: string) => {
      for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i))
    }
    write(0, 'RIFF')
    view.setUint32(4, 36 + dataBytes, true)
    write(8, 'WAVE')
    write(12, 'fmt ')
    view.setUint32(16, 16, true)
    view.setUint16(20, 1, true)
    view.setUint16(22, 1, true)
    view.setUint32(24, sampleRate, true)
    view.setUint32(28, sampleRate * 2, true)
    view.setUint16(32, 2, true)
    view.setUint16(34, 16, true)
    write(36, 'data')
    view.setUint32(40, dataBytes, true)
    const out = new Int16Array(buf, 44, total)
    let off = 0
    for (const c of chunks) {
      out.set(c, off)
      off += c.length
    }
    return new Blob([buf], { type: 'audio/wav' })
  }

  async function generateSpeech() {
    if (!text.trim() || generating || streaming) return
    generating = true
    errorMsg = ''
    statusMsg = ''
    audioStats = null
    elapsedMs = 0
    if (audioUrl && audioUrl.startsWith('blob:')) URL.revokeObjectURL(audioUrl)
    audioUrl = ''
    const started = performance.now()
    const timer = setInterval(() => (elapsedMs = Math.round(performance.now() - started)), 100)
    try {
      const res = await fetch('/api/tts/speech?response_format=json', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'spoken-tts-25',
          input: text.trim(),
          voice: effectiveVoice,
          ...(effectiveVoice.startsWith('clone:') ? {} : { language: selectedLang }),
          ...(selectedRegion && !effectiveVoice.startsWith('clone:') ? { variety: selectedRegion } : {}),
          temp,
          ...(seed.trim() ? { seed: Number(seed) } : {}),
          pause_seconds: sentencePause,
          paragraph_pause_seconds: paragraphPause,
          trim_silence: trimSilence,
          split_sentences: splitSentences,
        }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok || !body?.audio) {
        throw new Error(body?.error?.message || `TTS server unavailable (HTTP ${res.status}). Start the Go backend connected to Cheap Voices.`)
      }
      const totalMs = Math.round(performance.now() - started)
      lastGenMs = totalMs
      audioUrl = `data:audio/wav;base64,${String(body.audio)}`
      audioStats = {
        durationS: Number((Number(body.duration_s) || 0).toFixed(2)),
        genS: Number((Number(body.gen_s) || totalMs / 1000).toFixed(2)),
        ttfaMs: Math.round(Number(body.ttfa_ms) || totalMs),
        chunks: 1,
      }
      bumpCounter('generate')
      statusMsg = `Generated ${audioStats.durationS}s audio in ${audioStats.genS}s — 100% Free`
    } catch (e) {
      errorMsg = e instanceof Error ? e.message : String(e)
    } finally {
      clearInterval(timer)
      generating = false
    }
  }

  async function streamLive() {
    if (!text.trim() || generating || streaming) return
    streaming = true
    errorMsg = ''
    statusMsg = 'Connecting live stream…'
    streamChunks = []
    audioStats = null
    if (audioUrl && audioUrl.startsWith('blob:')) URL.revokeObjectURL(audioUrl)
    audioUrl = ''
    const started = performance.now()
    let audioCtx: AudioContext | null = null
    try {
      const res = await fetch('/api/tts/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'spoken-tts-25',
          input: text.trim(),
          voice: effectiveVoice,
          ...(effectiveVoice.startsWith('clone:') ? {} : { language: selectedLang }),
          ...(selectedRegion && !effectiveVoice.startsWith('clone:') ? { variety: selectedRegion } : {}),
          temp,
          ...(seed.trim() ? { seed: Number(seed) } : {}),
          pause_seconds: sentencePause,
          paragraph_pause_seconds: paragraphPause,
          trim_silence: trimSilence,
          split_sentences: splitSentences,
          stream: true,
          ...(streamChunkTokens ? { max_tokens_per_chunk: Number(streamChunkTokens) } : {}),
        }),
      })
      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => null)
        throw new Error(err?.error?.message || `Live stream unavailable (HTTP ${res.status}). Start the Go backend connected to Cheap Voices.`)
      }
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      audioCtx = new AudioCtx()
      let nextTime = audioCtx.currentTime
      let sr = 24000
      let ttfa = 0
      let totalDurMs = 0
      let count = 0
      const all: Int16Array[] = []
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buf = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buf += decoder.decode(value, { stream: true })
        const lines = buf.split('\n')
        buf = lines.pop() || ''
        for (const raw of lines) {
          const line = raw.trim()
          if (!line) continue
          let evt: any
          try {
            evt = JSON.parse(line)
          } catch {
            continue
          }
          if (evt.type === 'error') throw new Error(evt.error || 'Stream error')
          if (evt.type === 'chunk' && evt.pcm16_b64) {
            count++
            sr = Number(evt.sample_rate) || 24000
            if (count === 1) ttfa = Number(evt.elapsed_ms) || Math.round(performance.now() - started)
            const durMs = Number(evt.duration_ms) || 0
            totalDurMs += durMs
            const bin = atob(evt.pcm16_b64)
            const bytes = new Uint8Array(bin.length)
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
            const i16 = new Int16Array(bytes.buffer)
            all.push(i16)
            streamChunks = [...streamChunks, { index: count, durationMs: durMs, bytes: bytes.length, text: evt.text }]
            const f32 = new Float32Array(i16.length)
            for (let i = 0; i < i16.length; i++) f32[i] = i16[i] / 32768
            const ab = audioCtx.createBuffer(1, f32.length, sr)
            ab.copyToChannel(f32, 0)
            const src = audioCtx.createBufferSource()
            src.buffer = ab
            src.playbackRate.value = speed
            src.connect(audioCtx.destination)
            const at = Math.max(audioCtx.currentTime, nextTime)
            src.start(at)
            nextTime = at + ab.duration / speed
            statusMsg = `Streaming chunk #${count} · First chunk ${(ttfa / 1000).toFixed(2)}s / ${Math.round(ttfa)} ms`
          }
        }
      }
      const totalMs = Math.round(performance.now() - started)
      lastGenMs = totalMs
      if (all.length > 0) audioUrl = URL.createObjectURL(pcmToWavBlob(all, sr))
      audioStats = {
        durationS: Number((totalDurMs / 1000).toFixed(2)),
        genS: Number((totalMs / 1000).toFixed(2)),
        ttfaMs: Math.round(ttfa),
        chunks: count,
      }
      bumpCounter('generate')
      statusMsg = `Completed · ${count} chunks · ${audioStats.durationS}s audio`
    } catch (e) {
      errorMsg = e instanceof Error ? e.message : String(e)
      statusMsg = ''
    } finally {
      streaming = false
      if (audioCtx) setTimeout(() => void audioCtx?.close().catch(() => {}), 1200)
    }
  }

  // ── Voice Cloning Handlers ──────────────────────────────────────
  function formatAudioTime(sec: number): string {
    if (!Number.isFinite(sec) || sec < 0) return '0:00'
    const total = Math.floor(sec)
    const m = Math.floor(total / 60)
    const s = total % 60
    return `${m}:${String(s).padStart(2, '0')}`
  }

  const DEFAULT_WAVE_PEAKS = Array.from({ length: 48 }, (_, i) => {
    const wave = Math.abs(Math.sin(i * 0.42) * 0.6 + Math.cos(i * 0.19) * 0.4)
    return Math.max(0.18, Math.min(0.96, wave))
  })

  async function extractWaveformPeaks(f: File, bars = 48) {
    cloneWaveformPeaks = DEFAULT_WAVE_PEAKS
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (!AudioCtx) return
      const ctx = new AudioCtx()
      const buf = await f.arrayBuffer()
      const decoded = await ctx.decodeAudioData(buf.slice(0))
      if (Number.isFinite(decoded.duration) && decoded.duration > 0) {
        cloneDurationSec = decoded.duration
      }
      const data = decoded.getChannelData(0)
      const blockSize = Math.max(1, Math.floor(data.length / bars))
      const raw: number[] = []
      let maxPeak = 0.01
      for (let i = 0; i < bars; i++) {
        let sum = 0
        const start = i * blockSize
        const end = Math.min(data.length, start + blockSize)
        for (let j = start; j < end; j++) {
          const v = Math.abs(data[j])
          if (v > sum) sum = v
        }
        raw.push(sum)
        if (sum > maxPeak) maxPeak = sum
      }
      cloneWaveformPeaks = raw.map((p) => Math.max(0.14, Math.min(1, p / maxPeak)))
      void ctx.close().catch(() => {})
    } catch {
      cloneWaveformPeaks = DEFAULT_WAVE_PEAKS
    }
  }

  function setCloneFile(f: File | null, knownDurationSec = 0) {
    if (clonePlayerEl) {
      clonePlayerEl.pause()
    }
    clonePlaying = false
    cloneCurrentSec = 0
    cloneDurationSec = knownDurationSec > 0 ? knownDurationSec : 0
    cloneWaveformPeaks = f ? DEFAULT_WAVE_PEAKS : []
    if (clonePreviewUrl) {
      URL.revokeObjectURL(clonePreviewUrl)
      clonePreviewUrl = ''
    }
    cloneFile = f
    if (f) {
      clonePreviewUrl = URL.createObjectURL(f)
      void extractWaveformPeaks(f, 48)
    }
  }

  function seekCloneWaveform(e: MouseEvent) {
    if (!clonePlayerEl || cloneDurationSec <= 0) return
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    const target = ratio * cloneDurationSec
    clonePlayerEl.currentTime = target
    cloneCurrentSec = target
  }

  function toggleClonePreviewPlay() {
    if (!clonePlayerEl) return
    if (clonePlayerEl.paused) {
      void clonePlayerEl.play().catch(() => {})
    } else {
      clonePlayerEl.pause()
    }
  }

  function seekClonePreview(e: Event) {
    const val = Number((e.currentTarget as HTMLInputElement).value)
    if (clonePlayerEl && Number.isFinite(val)) {
      clonePlayerEl.currentTime = val
      cloneCurrentSec = val
    }
  }

  async function toggleCloneRecord() {
    if (cloneRecording && recorder) {
      recorder.stop()
      return
    }
    cloneError = ''
    cloneNotice = ''
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      recChunks = []
      const rec = new MediaRecorder(stream)
      recorder = rec
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recChunks.push(ev.data)
      }
      rec.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop())
        if (recTimer) {
          clearInterval(recTimer)
          recTimer = null
        }
        const recordedLen = cloneRecordSec
        cloneRecording = false
        const blob = new Blob(recChunks, { type: rec.mimeType || 'audio/webm' })
        const file = new File([blob], `voice-sample-${Date.now()}.webm`, { type: blob.type })
        setCloneFile(file, recordedLen)
      }
      rec.start()
      cloneRecording = true
      cloneRecordSec = 0
      recTimer = setInterval(() => {
        cloneRecordSec = Math.round((cloneRecordSec + 0.1) * 10) / 10
        if (cloneRecordSec >= maxRecordSec && recorder?.state === 'recording') {
          recorder.stop()
        }
      }, 100)
    } catch (e) {
      cloneError = e instanceof Error ? e.message : 'Microphone permission denied.'
    }
  }

  async function blobToBase64(b: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => {
        const res = String(reader.result || '')
        resolve(res.includes(',') ? res.split(',')[1] : res)
      }
      reader.onerror = () => reject(new Error('Failed to read audio file'))
      reader.readAsDataURL(b)
    })
  }

  async function saveClone() {
    const cleanName = cloneName.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-')
    if (!cleanName) {
      cloneError = 'Voice Name is required.'
      return
    }
    if (!cloneFile) {
      cloneError = 'Please record (max 10s) or upload a voice sample first.'
      return
    }
    cloneSaving = true
    cloneError = ''
    cloneNotice = ''
    const localUrl = URL.createObjectURL(cloneFile)
    try {
      const audio_b64 = await blobToBase64(cloneFile)
      const res = await fetch('/api/tts/clone/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: cleanName,
          lang: cloneLang,
          audio_b64,
          scope: 'global',
        }),
      })
      const item: ClonedVoiceItem = {
        id: `clone:${cleanName}`,
        name: cleanName,
        lang: cloneLang,
        audioUrl: res.ok ? `/api/tts/clone/audio?name=${encodeURIComponent(cleanName)}&scope=global` : localUrl,
        blob: cloneFile,
        createdAt: new Date().toLocaleTimeString(),
      }
      clones = [item, ...clones.filter((c) => c.id !== item.id)]
      selectedVoice = item.id
      bumpCounter('clone')
      cloneNotice = res.ok
        ? `Voice "${cleanName}" cloned & ready to use in Studio!`
        : `Voice "${cleanName}" saved locally for preview & download (connect Go backend for live synthesis).`
      cloneName = ''
      setCloneFile(null)
    } catch {
      const item: ClonedVoiceItem = {
        id: `clone:${cleanName}`,
        name: cleanName,
        lang: cloneLang,
        audioUrl: localUrl,
        blob: cloneFile,
        createdAt: new Date().toLocaleTimeString(),
      }
      clones = [item, ...clones.filter((c) => c.id !== item.id)]
      selectedVoice = item.id
      bumpCounter('clone')
      cloneNotice = `Voice "${cleanName}" saved locally for preview & download.`
      cloneName = ''
      setCloneFile(null)
    } finally {
      cloneSaving = false
    }
  }

  function playClone(item: ClonedVoiceItem) {
    if (playingCloneId === item.id && previewAudio) {
      previewAudio.pause()
      playingCloneId = null
      return
    }
    if (previewAudio) previewAudio.pause()
    previewAudio = new Audio(item.audioUrl)
    playingCloneId = item.id
    previewAudio.onended = () => (playingCloneId = null)
    previewAudio.onerror = () => (playingCloneId = null)
    void previewAudio.play().catch(() => (playingCloneId = null))
  }

  function removeClone(id: string) {
    clones = clones.filter((c) => c.id !== id)
    if (selectedVoice === id) selectedVoice = selectedLang
  }

  async function loadRemoteClones() {
    try {
      const res = await fetch('/api/tts/clones')
      if (!res.ok) return
      const data = await res.json().catch(() => null)
      if (Array.isArray(data?.clones)) {
        clones = data.clones.map((c: Record<string, unknown>) => ({
          id: `clone:${String(c.name || c.id || '')}`,
          name: String(c.name || c.id || 'clone'),
          lang: String(c.lang || 'ur'),
          audioUrl: `/api/tts/clone/audio?name=${encodeURIComponent(String(c.name || ''))}&scope=${encodeURIComponent(String(c.scope || 'global'))}`,
          createdAt: 'Saved',
        }))
      }
    } catch {
      // backend optional during standalone UI preview
    }
  }

  $effect(() => {
    if (initialVoice) {
      selectedLang = initialVoice.lang
      selectedRegion = initialVoice.region || ''
      selectedVoice = initialVoice.id
    }
  })

  onMount(() => {
    try {
      const c = Number(localStorage.getItem('cheap_voices_cloned') || 0)
      const g = Number(localStorage.getItem('cheap_voices_generated') || 0)
      if (c > totalCloned) totalCloned = c
      if (g > totalGenerated) totalGenerated = g
    } catch {}
    void loadRemoteClones()

    if (initialScrollTarget) {
      const targetId = initialScrollTarget
      requestAnimationFrame(() => {
        setTimeout(() => {
          document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          onScrollHandled?.()
        }, 80)
      })
    }

    const tick = setInterval(() => {
      const burstRoll = Math.random()
      const burstSize = burstRoll < 0.55 ? 1 : burstRoll < 0.85 ? 2 : Math.floor(Math.random() * 3) + 3
      for (let i = 0; i < burstSize; i++) {
        setTimeout(() => {
          totalGenerated += 1
          try { localStorage.setItem('cheap_voices_generated', String(totalGenerated)) } catch {}
        }, i * 190)
      }

      lastOnlineUsers = onlineUsers
      const swingRoll = Math.random()
      let nextOnline = onlineUsers
      if (swingRoll < 0.14) {
        nextOnline = 950 + Math.floor(Math.random() * 551)
      } else if (swingRoll < 0.24) {
        nextOnline = 200 + Math.floor(Math.random() * 141)
      } else if (swingRoll < 0.78) {
        const target = 300 + Math.floor(Math.random() * 501)
        nextOnline = Math.round(onlineUsers + (target - onlineUsers) * 0.45)
      } else {
        nextOnline = onlineUsers + (Math.floor(Math.random() * 75) - 34)
      }
      onlineUsers = Math.max(200, Math.min(1500, nextOnline))
    }, 2600)

    return () => {
      clearInterval(tick)
      stopStt()
    }
  })
</script>

<div class="lower-themed-surface relative min-h-screen w-full overflow-x-clip {theme === 'light' ? '' : 'bg-[#150409]'}">
  <!-- Plush velvet / micro-felt fiber layer matching the landing theme -->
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

  <!-- Top Navbar -->
  <header class="relative z-30 w-full border-b {theme === 'light' ? 'border-zinc-900/10 bg-white/55 backdrop-blur-md' : 'border-white/[0.08] bg-black/30 backdrop-blur-md'}">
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

      <nav class="hidden items-center gap-4 text-sm font-medium whitespace-nowrap md:flex lg:gap-5 {theme === 'light' ? 'text-zinc-700' : 'text-white/80'}">
        <button
          type="button"
          onclick={onBackHome}
          class="cursor-pointer transition-colors {theme === 'light' ? 'hover:text-rose-600' : 'hover:text-rose-300'}"
        >← Home</button>
        <a
          href="#cloning"
          onclick={(e) => { e.preventDefault(); document.getElementById('cloning')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}
          class="transition-colors {theme === 'light' ? 'hover:text-rose-600' : 'hover:text-rose-300'}"
        >Clone</a>
        <a
          href="#step-generate"
          onclick={(e) => { e.preventDefault(); document.getElementById('step-generate')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}
          class="transition-colors {theme === 'light' ? 'hover:text-rose-600' : 'hover:text-rose-300'}"
        >Generate &amp; Stream</a>
        {#if onOpenStt}
          <button
            type="button"
            onclick={onOpenStt}
            class="cursor-pointer transition-colors {theme === 'light' ? 'hover:text-rose-600' : 'hover:text-rose-300'}"
          >STT Studio</button>
        {/if}
        <button
          type="button"
          onclick={() => onOpenDocs('tts')}
          class="cursor-pointer transition-colors {theme === 'light' ? 'hover:text-rose-600' : 'hover:text-rose-300'}"
        >API Docs</button>
        <button
          type="button"
          onclick={onOpenContact}
          class="cursor-pointer transition-colors {theme === 'light' ? 'hover:text-rose-600' : 'hover:text-rose-300'}"
        >Contact</button>
      </nav>

      <div class="flex shrink-0 items-center gap-1.5 sm:gap-2">
        {#each contactButtons.slice(0, 1) as cb (cb.id)}
          <a
            href={safeHref(cb.url)}
            target={isExternalHref(cb.url) ? '_blank' : undefined}
            rel={isExternalHref(cb.url) ? 'noopener noreferrer' : undefined}
            onclick={(e) => onNavigateHref?.(cb.url, e)}
            class="hidden lg:inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium backdrop-blur-md transition-all {theme === 'light' ? 'border-zinc-300 bg-white/75 text-zinc-800 hover:bg-white' : 'border-white/20 bg-white/[0.08] text-white/90 hover:border-white/40 hover:bg-white/15'}"
          >
            <SiteIcons name={cb.type} cls="h-3.5 w-3.5" />
            <span>{cb.label}</span>
          </a>
        {/each}

        <button
          type="button"
          onclick={onToggleTheme}
          aria-label="Toggle light and dark theme"
          class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium backdrop-blur-md transition-all sm:h-auto sm:px-3 sm:py-1.5 {theme === 'light' ? 'border-zinc-300 bg-white/80 text-zinc-800 hover:border-rose-400 hover:bg-rose-50' : 'border-white/20 bg-white/10 text-white hover:border-rose-300/60 hover:bg-rose-500/20'}"
        >
          {#if theme === 'dark'}
            <svg class="h-3.5 w-3.5 text-rose-200" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="4"></circle>
              <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path>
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
            class="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-rose-400/40 bg-rose-500/20 px-2.5 text-xs font-semibold backdrop-blur-sm transition-colors hover:bg-rose-500/35 sm:h-auto sm:px-3.5 sm:py-1.5 {theme === 'light' ? 'text-rose-800' : 'text-white'}"
          >
            <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400"></span>
            <span>Dashboard</span>
          </button>
          {#if user.role === 'admin'}
            <button
              type="button"
              onclick={onOpenAdmin}
              class="hidden sm:inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-amber-400/40 bg-amber-500/20 px-3.5 py-1.5 text-xs font-semibold backdrop-blur-sm transition-colors hover:bg-amber-500/35 {theme === 'light' ? 'text-amber-900' : 'text-amber-100'}"
            >
              <span>Admin</span>
            </button>
          {/if}
        {:else}
          <button
            type="button"
            onclick={() => onOpenAuth('login')}
            class="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full bg-rose-500 px-3 text-xs font-bold text-white shadow-[0_6px_18px_rgba(225,29,72,0.35)] transition-colors hover:bg-rose-400 sm:h-auto sm:px-4 sm:py-1.5"
          >
            <span>Sign In</span>
          </button>
        {/if}

        <button
          type="button"
          onclick={() => (mobileMenuOpen = !mobileMenuOpen)}
          aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
          aria-expanded={mobileMenuOpen}
          class="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border backdrop-blur-md transition-colors md:hidden {theme === 'light' ? 'border-zinc-300 bg-white/80 text-zinc-800' : 'border-white/20 bg-white/10 text-white'}"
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
      <div class="border-t px-4 py-3 md:hidden {theme === 'light' ? 'border-zinc-900/10 bg-white/95 text-zinc-800' : 'border-white/10 bg-black/90 text-zinc-100'}">
        <div class="flex flex-col gap-1 text-sm font-medium">
          <button type="button" onclick={() => { mobileMenuOpen = false; onBackHome() }} class="rounded-xl px-3 py-2 text-left transition-colors {theme === 'light' ? 'hover:bg-zinc-100' : 'hover:bg-white/10'}">← Home</button>
          <a href="#cloning" onclick={(e) => { e.preventDefault(); mobileMenuOpen = false; document.getElementById('cloning')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }} class="rounded-xl px-3 py-2 transition-colors {theme === 'light' ? 'hover:bg-zinc-100' : 'hover:bg-white/10'}">Step 01 · Clone Voice</a>
          <a href="#step-generate" onclick={(e) => { e.preventDefault(); mobileMenuOpen = false; document.getElementById('step-generate')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }} class="rounded-xl px-3 py-2 transition-colors {theme === 'light' ? 'hover:bg-zinc-100' : 'hover:bg-white/10'}">Step 02 · Generate &amp; Stream</a>
          <button type="button" onclick={() => { mobileMenuOpen = false; onOpenDocs('tts') }} class="rounded-xl px-3 py-2 text-left transition-colors {theme === 'light' ? 'hover:bg-zinc-100' : 'hover:bg-white/10'}">API Docs</button>
          <button type="button" onclick={() => { mobileMenuOpen = false; onOpenContact() }} class="rounded-xl px-3 py-2 text-left transition-colors {theme === 'light' ? 'hover:bg-zinc-100' : 'hover:bg-white/10'}">Contact Support</button>
        </div>
      </div>
    {/if}
  </header>

  <!-- ══════════ MOVED GUIDED STUDIO WORKFLOW (LEFT + RIGHT) ══════════ -->
  <!-- ══════════ 3-STEP WORKFLOW (LEFT) + VISUAL GLASS CARDS (RIGHT) ══════════ -->
  <section id="studio" class="relative z-10 mx-auto w-full max-w-[1720px] overflow-x-clip px-4 pt-14 pb-16 sm:px-8 sm:pt-24 sm:pb-28 lg:px-16 lg:pt-28">
    <div class="relative z-10 mb-10 sm:mb-16 lg:mb-20 flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
      <div class="max-w-3xl">
        <h2 class="heading-metallic text-2xl font-bold tracking-[-0.03em] sm:text-4xl lg:text-5xl">Speech to Speech, Text to Speech</h2>
        <p class="mt-2.5 text-sm text-zinc-300/85">Clone voices like Obama, Elon Musk &amp; Iron Man, choose your language or voice path, stream live, and download WAV files anytime.</p>
      </div>

      <!-- Custom Animated Voice Wave & Studio Mic SVG Illustration (copied from Voice Library) -->
      <div
        class="relative hidden shrink-0 items-center justify-end md:flex"
        aria-hidden="true"
      >
        <svg class="relative z-10 h-24 w-[440px] lg:h-28 lg:w-[520px]" viewBox="0 0 300 64" fill="none">
          <defs>
            <linearGradient id="ttsVlWaveGrad" x1="0" y1="0" x2="300" y2="0" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#e11d48" stop-opacity="0.12" />
              <stop offset="35%" stop-color="#fb7185" stop-opacity="0.8" />
              <stop offset="70%" stop-color="#ffffff" stop-opacity="0.95" />
              <stop offset="100%" stop-color="#be123c" stop-opacity="0.15" />
            </linearGradient>
            <linearGradient id="ttsVlRingGrad" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#fb7185" stop-opacity="0.72" />
              <stop offset="100%" stop-color="#ffffff" stop-opacity="0.16" />
            </linearGradient>
          </defs>

          <!-- Acoustic flowing ribbon lines -->
          <path
            class="vl-wave-path"
            d="M0 32 C 28 10, 56 54, 84 32 S 140 10, 168 32 S 224 54, 252 32 S 282 18, 300 32"
            stroke="url(#ttsVlWaveGrad)"
            stroke-width="1.5"
            stroke-linecap="round"
          />
          <path
            class="vl-wave-path-slow"
            d="M0 32 C 30 50, 62 14, 94 32 S 158 50, 190 32 S 254 14, 300 32"
            stroke="url(#ttsVlWaveGrad)"
            stroke-width="1"
            stroke-dasharray="4 4"
            opacity="0.55"
          />

          <!-- Left animated equalizer bars -->
          {#each TTS_HERO_EQ as barH, idx (idx)}
            <rect
              class="vl-eq-bar"
              x={10 + idx * 10}
              y={32 - Math.round((barH / 100) * 18)}
              width="3.2"
              height={Math.max(6, Math.round((barH / 100) * 36))}
              rx="1.6"
              fill={idx % 3 === 0 ? '#e11d48' : theme === 'light' ? '#3f3f46' : '#e4e4e7'}
              opacity={0.45 + (idx % 4) * 0.14}
              style="animation-delay: {idx * 0.09}s;"
            />
          {/each}

          <!-- Orbiting Studio Mic Emblem on Right -->
          <g transform="translate(248, 32)">
            <circle class="vl-orbit" r="24" stroke="url(#ttsVlRingGrad)" stroke-width="1" stroke-dasharray="3 4" opacity="0.7" />
            <circle class="vl-pulse-ring" r="18" stroke="#e11d48" stroke-width="1.2" opacity="0.45" />
            <circle r="14" fill={theme === 'light' ? '#18181b' : '#1c080e'} stroke="rgba(244,63,94,0.35)" stroke-width="1" />
            <!-- Minimal vector microphone -->
            <rect x="-3.2" y="-7.5" width="6.4" height="10.2" rx="3.2" stroke="#ffffff" stroke-width="1.4" />
            <path d="M-6 -1.5C-6 2.1 -3.3 4.8 0 4.8C3.3 4.8 6 2.1 6 -1.5M0 4.8V8M-3.5 8H3.5" stroke="#fb7185" stroke-width="1.4" stroke-linecap="round" />
          </g>
        </svg>
      </div>
    </div>

    <div class="relative z-10 grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_400px] lg:items-start lg:gap-12 xl:gap-24 2xl:gap-36">
      <!-- ── LEFT COLUMN: Connected 2-Step Workflow ── -->
      <div class="relative min-w-0">
        <!-- ── STEP 01: Cloning (Optional) — Choose/Record & Save Voice Clone ── -->
        <div id="cloning" class="relative grid grid-cols-1 gap-5 pb-12 sm:pb-16 md:grid-cols-[56px_1fr] md:gap-10 md:pb-20">
          <!-- Left Node Column -->
          <div class="flex items-center gap-3 md:flex-col md:items-center">
            <div class="step-node-badge relative z-10 flex h-12 w-12 shrink-0 items-center justify-center rounded-full font-mono text-sm font-bold text-zinc-100">
              <span>01</span>
            </div>
            <div class="hidden step-node-line md:block" aria-hidden="true"></div>
            <span class="text-[11px] font-semibold uppercase tracking-[0.16em] text-rose-200 md:hidden">Step 01 · Cloning (Optional)</span>
          </div>

          <div class="min-w-0 space-y-3.5">
            <!-- Outside-card Step Header: Cloning (Optional) -->
            <div class="flex flex-wrap items-end justify-between gap-3 px-1">
              <div>
                <div class="flex flex-wrap items-center gap-2.5">
                  <span class="hidden md:inline-flex items-center rounded-md border border-rose-400/30 bg-rose-500/12 px-2 py-0.5 text-[10px] font-mono font-semibold uppercase tracking-[0.16em] text-rose-200">Step 01</span>
                  <h3 class="text-xl font-bold tracking-tight text-white sm:text-2xl">Cloning <span class="font-medium text-rose-300/85">(Optional)</span></h3>
                </div>
                <p class="mt-1 text-xs text-zinc-400">Add a 5–10s sample to clone any voice, or skip straight to Step 02 for built-in voices.</p>
              </div>
              <span class="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-black/35 px-3 py-1 font-mono text-[11px] text-zinc-300">
                <span class="h-1.5 w-1.5 rounded-full bg-rose-400"></span>
                <span>{clones.length} saved</span>
              </span>
            </div>

            <!-- Step 01 Glass Card with Related Decorative SVG Background -->
            <div class="studio-step-glass relative overflow-hidden rounded-3xl p-4 sm:p-6 lg:p-8 space-y-5 sm:space-y-6">
              <!-- Subtle masked studio dot-matrix texture -->
              <div class="studio-dot-grid pointer-events-none absolute inset-0" aria-hidden="true"></div>
              <!-- Subtle top specular travelling highlight -->
              <div class="card-top-specular pointer-events-none absolute inset-x-0 top-0 h-px" aria-hidden="true"></div>
              <!-- Corner Studio Analyzer HUD Brackets -->
              <svg class="pointer-events-none absolute left-3 top-3 h-5 w-5 text-rose-300/30 select-none" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M1 7V2a1 1 0 0 1 1-1h5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
              </svg>
              <svg class="pointer-events-none absolute right-3 top-3 h-5 w-5 text-rose-300/30 select-none" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M19 7V2a1 1 0 0 0-1-1h-5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
              </svg>
              <svg class="pointer-events-none absolute left-3 bottom-3 h-5 w-5 text-rose-300/22 select-none" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M1 13v5a1 1 0 0 0 1 1h5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
              </svg>
              <svg class="pointer-events-none absolute right-3 bottom-3 h-5 w-5 text-rose-300/22 select-none" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M19 13v5a1 1 0 0 1-1 1h-5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
              </svg>
              <!-- Ambient crimson spotlight halos -->
              <div class="pointer-events-none absolute -right-12 top-16 h-60 w-60 rounded-full bg-rose-600/15 blur-[85px]" aria-hidden="true"></div>
              <div class="pointer-events-none absolute -left-12 bottom-10 h-52 w-52 rounded-full bg-rose-700/10 blur-[76px]" aria-hidden="true"></div>
              <!-- Full-width flowing soundwave vector across upper card -->
              <svg class="pointer-events-none absolute left-0 right-0 top-8 h-24 w-full text-rose-300/22 select-none" viewBox="0 0 960 100" preserveAspectRatio="none" fill="none" aria-hidden="true">
                <defs>
                  <linearGradient id="genFullWaveGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stop-color="currentColor" stop-opacity="0" />
                    <stop offset="22%" stop-color="currentColor" stop-opacity="0.45" />
                    <stop offset="55%" stop-color="currentColor" stop-opacity="0.7" />
                    <stop offset="85%" stop-color="currentColor" stop-opacity="0.45" />
                    <stop offset="100%" stop-color="currentColor" stop-opacity="0" />
                  </linearGradient>
                </defs>
                <path class="wave-flow-anim" d="M 0 54 Q 90 14, 180 54 T 360 54 T 540 54 T 720 54 T 960 54" stroke="url(#genFullWaveGrad)" stroke-width="1.35" stroke-dasharray="14 8" />
                <path class="wave-flow-anim-slow" d="M 0 62 Q 110 92, 220 62 T 440 62 T 660 62 T 960 62" stroke="url(#genFullWaveGrad)" stroke-width="1" opacity="0.5" />
              </svg>
              <!-- Bottom-left subtle acoustic ribbon vector -->
              <svg class="pointer-events-none absolute -left-6 bottom-0 h-32 w-[440px] text-rose-300/[0.13] select-none" viewBox="0 0 440 130" fill="none" aria-hidden="true">
                <path d="M 0 96 C 64 52, 132 122, 210 82 C 282 44, 344 106, 440 66" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" />
                <path d="M 0 112 C 78 66, 150 132, 232 94 C 304 60, 358 118, 440 82" stroke="currentColor" stroke-width="0.9" stroke-dasharray="5 6" />
                <circle cx="96" cy="84" r="2.2" fill="currentColor" />
                <circle cx="210" cy="82" r="2.8" fill="currentColor" />
                <circle cx="332" cy="74" r="2" fill="currentColor" />
              </svg>
              <!-- Subtle top specular travelling highlight -->
              <div class="card-top-specular pointer-events-none absolute inset-x-0 top-0 h-px" aria-hidden="true"></div>
              <!-- Corner Studio Analyzer HUD Brackets (ultra-subtle vector polish) -->
              <svg class="pointer-events-none absolute left-3 top-3 h-5 w-5 text-rose-300/30 select-none" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M1 7V2a1 1 0 0 1 1-1h5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
              </svg>
              <svg class="pointer-events-none absolute right-3 top-3 h-5 w-5 text-rose-300/30 select-none" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M19 7V2a1 1 0 0 0-1-1h-5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
              </svg>
              <svg class="pointer-events-none absolute left-3 bottom-3 h-5 w-5 text-rose-300/22 select-none" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M1 13v5a1 1 0 0 0 1 1h5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
              </svg>
              <svg class="pointer-events-none absolute right-3 bottom-3 h-5 w-5 text-rose-300/22 select-none" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M19 13v5a1 1 0 0 1-1 1h-5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
              </svg>
              <!-- Ambient crimson spotlight halo behind mic orb & upload zone -->
              <div class="pointer-events-none absolute -right-12 top-16 h-56 w-56 rounded-full bg-rose-600/15 blur-[80px]" aria-hidden="true"></div>
              <div class="pointer-events-none absolute -left-12 bottom-6 h-48 w-48 rounded-full bg-rose-700/10 blur-[72px]" aria-hidden="true"></div>
              <!-- Bottom-left subtle acoustic ribbon vector balancing the lower half -->
              <svg class="pointer-events-none absolute -left-6 bottom-0 h-32 w-[420px] text-rose-300/[0.14] select-none" viewBox="0 0 420 130" fill="none" aria-hidden="true">
                <path d="M 0 96 C 64 52, 132 122, 210 82 C 282 44, 344 106, 420 68" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" />
                <path d="M 0 110 C 78 66, 150 132, 232 94 C 304 60, 358 118, 420 84" stroke="currentColor" stroke-width="0.9" stroke-dasharray="5 6" />
                <circle cx="96" cy="84" r="2.2" fill="currentColor" />
                <circle cx="210" cy="82" r="2.8" fill="currentColor" />
                <circle cx="316" cy="76" r="2" fill="currentColor" />
              </svg>

              <!-- Full-width flowing soundwave vector across card (balances left & right) -->
              <svg class="pointer-events-none absolute left-0 right-0 top-10 h-28 w-full text-rose-300/25 select-none" viewBox="0 0 960 120" preserveAspectRatio="none" fill="none" aria-hidden="true">
                <defs>
                  <linearGradient id="fullCardWaveGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stop-color="currentColor" stop-opacity="0" />
                    <stop offset="20%" stop-color="currentColor" stop-opacity="0.45" />
                    <stop offset="55%" stop-color="currentColor" stop-opacity="0.7" />
                    <stop offset="85%" stop-color="currentColor" stop-opacity="0.45" />
                    <stop offset="100%" stop-color="currentColor" stop-opacity="0" />
                  </linearGradient>
                </defs>
                <path class="wave-flow-anim" d="M 0 68 Q 90 22, 180 68 T 360 68 T 540 68 T 720 68 T 960 68" stroke="url(#fullCardWaveGrad)" stroke-width="1.35" stroke-dasharray="14 8" />
                <path class="wave-flow-anim-slow" d="M 0 74 Q 110 108, 220 74 T 440 74 T 660 74 T 960 74" stroke="url(#fullCardWaveGrad)" stroke-width="1" opacity="0.55" />
              </svg>

              <!-- Decorative Background SVG: Studio Mic + Concentric Voiceprint Rings + Cloning Waves -->
              <svg class="step-card-bg-svg pointer-events-none absolute -right-10 -top-6 h-[290px] w-[420px] select-none" viewBox="0 0 420 290" fill="none" aria-hidden="true">
                <defs>
                  <linearGradient id="cloneWaveGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stop-color="currentColor" stop-opacity="0" />
                    <stop offset="45%" stop-color="currentColor" stop-opacity="0.65" />
                    <stop offset="100%" stop-color="currentColor" stop-opacity="0.15" />
                  </linearGradient>
                  <radialGradient id="cloneRingFade" cx="72%" cy="45%" r="55%">
                    <stop offset="0%" stop-color="currentColor" stop-opacity="0.28" />
                    <stop offset="60%" stop-color="currentColor" stop-opacity="0.10" />
                    <stop offset="100%" stop-color="currentColor" stop-opacity="0" />
                  </radialGradient>
                </defs>
                <!-- Voiceprint concentric rings -->
                <circle cx="305" cy="130" r="118" stroke="url(#cloneRingFade)" stroke-width="1" stroke-dasharray="5 6" />
                <circle cx="305" cy="130" r="88" stroke="currentColor" stroke-opacity="0.14" stroke-width="1.2" />
                <circle cx="305" cy="130" r="58" stroke="currentColor" stroke-opacity="0.18" stroke-width="1.2" />
                <!-- Flowing dual cloning waveforms -->
                <path d="M 10 132 Q 55 96, 100 132 T 190 132 T 275 132 T 370 132" stroke="url(#cloneWaveGrad)" stroke-width="1.8" stroke-linecap="round" />
                <path d="M 28 132 Q 72 162, 118 132 T 208 132 T 292 132 T 388 132" stroke="url(#cloneWaveGrad)" stroke-width="1.3" stroke-linecap="round" opacity="0.65" />
                <!-- Vertical voiceprint bars -->
                <g stroke="currentColor" stroke-opacity="0.16" stroke-width="3" stroke-linecap="round">
                  <line x1="210" y1="122" x2="210" y2="142" />
                  <line x1="222" y1="112" x2="222" y2="152" />
                  <line x1="234" y1="126" x2="234" y2="138" />
                  <line x1="246" y1="104" x2="246" y2="160" />
                  <line x1="258" y1="118" x2="258" y2="146" />
                  <line x1="352" y1="118" x2="352" y2="146" />
                  <line x1="364" y1="108" x2="364" y2="156" />
                  <line x1="376" y1="124" x2="376" y2="140" />
                </g>
                <!-- Subtle studio mic silhouette -->
                <g stroke="currentColor" stroke-opacity="0.22" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="291" y="96" width="28" height="46" rx="14" />
                  <path d="M279 128a26 26 0 0 0 52 0" />
                  <line x1="305" y1="154" x2="305" y2="174" />
                  <line x1="289" y1="174" x2="321" y2="174" />
                </g>
                <!-- Spark nodes -->
                <circle cx="164" cy="96" r="3" fill="currentColor" fill-opacity="0.28" />
                <circle cx="352" cy="74" r="2.5" fill="currentColor" fill-opacity="0.26" />
                <circle cx="248" cy="188" r="2.5" fill="currentColor" fill-opacity="0.22" />
              </svg>

              <!-- Card Heading + Upgraded 5s/10s Buttons -->
              <div class="relative z-10 flex flex-wrap items-center justify-between gap-4">
                <h4 class="text-lg font-semibold tracking-tight text-white">Voice Cloning</h4>

                <!-- Upgraded 5s / 10s Duration Segmented Cards -->
                <div class="dur-toggle-group inline-flex items-stretch gap-1.5 rounded-2xl p-1.5" role="group" aria-label="Recording duration">
                  <button
                    type="button"
                    onclick={() => (maxRecordSec = 5)}
                    class="dur-toggle-btn flex items-center gap-2 rounded-xl px-3.5 py-2 text-left cursor-pointer {maxRecordSec === 5 ? 'dur-toggle-active' : ''}"
                  >
                    <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04]">
                      <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <circle cx="12" cy="12" r="9"></circle>
                        <polyline points="12 7 12 12 15 14"></polyline>
                      </svg>
                    </span>
                    <span class="leading-tight">
                      <span class="block font-mono text-xs font-bold">5s</span>
                      <span class="block text-[10px] opacity-75">Normal</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onclick={() => (maxRecordSec = 10)}
                    class="dur-toggle-btn flex items-center gap-2 rounded-xl px-3.5 py-2 text-left cursor-pointer {maxRecordSec === 10 ? 'dur-toggle-active' : ''}"
                  >
                    <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04]">
                      <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4z"></path>
                      </svg>
                    </span>
                    <span class="leading-tight">
                      <span class="block font-mono text-xs font-bold">10s</span>
                      <span class="block text-[10px] opacity-75">Best</span>
                    </span>
                  </button>
                </div>
              </div>

              <!-- Full-width Infinite Horizontal Scrolling Celebrity & Leader Photo Marquee -->
              <div class="relative z-10 avatar-marquee-wrap overflow-hidden rounded-xl py-1" aria-label="Example voices you can clone">
                <div class="avatar-marquee-track flex w-max items-center gap-2.5">
                  {#each [0, 1] as pass (pass)}
                    {#each [
                      { name: 'Obama', img: '/avatar-obama.jpg' },
                      { name: 'Elon Musk', img: '/avatar-elon.jpg' },
                      { name: 'Iron Man', img: '/avatar-iron.jpg' },
                      { name: 'Imran Khan', img: '/avatar-imran.jpg' },
                      { name: 'Modi', img: '/avatar-modi.jpg' },
                      { name: 'MBS (Saudi)', img: '/avatar-mbs.jpg' },
                      { name: 'Pezeshkian', img: '/avatar-iran.jpg' },
                      { name: 'Trump', img: '/avatar-trump.jpg' },
                      { name: 'Erdogan', img: '/avatar-erdogan.jpg' },
                      { name: 'Putin', img: '/avatar-putin.jpg' },
                    ] as celeb (`${pass}-${celeb.name}`)}
                      <div class="inline-flex shrink-0 items-center gap-2 rounded-full border border-rose-400/20 bg-black/40 py-1 pl-1 pr-3 backdrop-blur-sm">
                        <span class="relative h-7 w-7 shrink-0 overflow-hidden rounded-full ring-1 ring-rose-400/50">
                          <img src={celeb.img} alt={celeb.name} class="h-full w-full object-cover object-top brightness-90 contrast-105" loading="lazy" />
                          <span class="pointer-events-none absolute inset-0 rounded-full shadow-[inset_0_0_6px_rgba(15,0,4,0.55)]"></span>
                        </span>
                        <span class="text-[11px] font-medium text-zinc-200 whitespace-nowrap">{celeb.name}</span>
                      </div>
                    {/each}
                  {/each}
                </div>
              </div>

              <!-- Upload Audio Card  |  wave · OR · wave  |  Record Audio Card -->
              <div class="relative z-10 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:items-center lg:gap-5">
                <!-- 1. Left: Drag & Drop Upload Audio Card (Dashed border matching ref) -->
                <label
                  class="capture-tile capture-tile-upload group flex h-full min-h-[88px] sm:min-h-[96px] items-center gap-3 sm:gap-4 rounded-2xl px-3.5 py-3.5 sm:px-5 sm:py-4 text-left cursor-pointer {cloneDragOver ? 'capture-tile-dragover' : ''}"
                  ondragover={(e) => {
                    e.preventDefault()
                    cloneDragOver = true
                  }}
                  ondragleave={() => (cloneDragOver = false)}
                  ondrop={(e) => {
                    e.preventDefault()
                    cloneDragOver = false
                    const fs = e.dataTransfer?.files
                    if (fs && fs[0]) setCloneFile(fs[0])
                  }}
                >
                  <div class="ref-upload-icon-box flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl">
                    <svg class="h-5 w-5 transition-transform duration-200 group-hover:-translate-y-0.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                      <polyline points="17 8 12 3 7 8"></polyline>
                      <line x1="12" y1="3" x2="12" y2="15"></line>
                    </svg>
                  </div>
                  <div class="min-w-0 flex-1">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="text-[15px] font-semibold tracking-tight text-white">{cloneDragOver ? 'Drop Audio File Here' : cloneFile ? 'Change Audio File' : 'Upload Audio'}</span>
                      <span class="ref-format-pill rounded-full px-2.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wide">MP3 / WAV / M4A</span>
                    </div>
                    <p class="mt-1 truncate text-xs text-zinc-400">
                      {cloneFile ? cloneFile.name : 'Click or drag & drop audio'}
                    </p>
                  </div>
                  <input type="file" accept="audio/*,.wav,.mp3,.m4a,.ogg,.webm,.flac" class="hidden" onchange={(e) => {
                    const fs = (e.currentTarget as HTMLInputElement).files
                    setCloneFile(fs && fs[0] ? fs[0] : null)
                  }} />
                </label>

                <!-- 2. Center: Symmetrical Animated Wave Bars flanking glowing OR Circle -->
                <div class="flex items-center justify-center gap-2.5 py-1" aria-hidden="true">
                  <div class="flex items-center gap-[3px] h-9">
                    {#each [6, 10, 16, 10, 24, 14, 28, 12, 18] as h, idx (idx)}
                      <span
                        class="or-wave-bar"
                        style="--bar-h: {h}px; animation-delay: {idx * 0.11}s;"
                      ></span>
                    {/each}
                  </div>
                  <span class="ref-or-circle flex h-10 w-10 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-bold uppercase tracking-wider">OR</span>
                  <div class="flex items-center gap-[3px] h-9">
                    {#each [18, 12, 28, 14, 24, 10, 16, 10, 6] as h, idx (idx)}
                      <span
                        class="or-wave-bar"
                        style="--bar-h: {h}px; animation-delay: {(8 - idx) * 0.11}s;"
                      ></span>
                    {/each}
                  </div>
                </div>

                <!-- 3. Right: Record Audio Card with Glowing Double-Ring Mic & Live Animated Waveform -->
                <button
                  type="button"
                  onclick={() => void toggleCloneRecord()}
                  aria-label={cloneRecording ? 'Stop recording' : 'Record audio sample'}
                  class="capture-tile ref-record-card group flex h-full min-h-[88px] sm:min-h-[96px] w-full items-center gap-3 sm:gap-4 rounded-2xl px-3.5 py-3.5 sm:px-5 sm:py-4 text-left cursor-pointer {cloneRecording ? 'capture-tile-recording' : ''}"
                >
                  <div class="ref-mic-ring relative flex h-14 w-14 shrink-0 items-center justify-center rounded-full {cloneRecording ? 'ref-mic-ring-active' : ''}">
                    {#if cloneRecording}
                      <span class="absolute inset-0 rounded-full bg-rose-500/35 animate-ping"></span>
                      <span class="absolute -inset-1.5 rounded-full border border-rose-400/50 animate-pulse"></span>
                      <svg class="relative h-5 w-5 text-white" viewBox="0 0 24 24" fill="currentColor">
                        <rect x="7" y="7" width="10" height="10" rx="2.5"></rect>
                      </svg>
                    {:else}
                      <span class="mic-idle-ring pointer-events-none absolute -inset-1 rounded-full border border-rose-400/40" aria-hidden="true"></span>
                      <svg class="relative h-6 w-6 text-rose-100" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"></path>
                        <path d="M19 10v2a7 7 0 0 1-14 0v-2"></path>
                        <line x1="12" y1="19" x2="12" y2="22"></line>
                        <line x1="8" y1="22" x2="16" y2="22"></line>
                      </svg>
                    {/if}
                  </div>

                  <div class="min-w-0 flex-1">
                    <div class="text-[15px] font-semibold tracking-tight text-white">
                      {cloneRecording ? 'Stop Recording' : 'Record Audio'}
                    </div>
                    <div class="mt-0.5 text-xs {cloneRecording ? 'font-mono text-rose-200' : 'text-zinc-400'}">
                      {cloneRecording ? `${cloneRecordSec.toFixed(1)}s / ${maxRecordSec}s live…` : `Speak for ${maxRecordSec === 5 ? '5s' : '5–10s'}`}
                    </div>
                  </div>

                  <!-- Animated Crimson Soundwave Bars on right side of Record Card -->
                  <div class="hidden shrink-0 items-center gap-[3px] h-10 pr-1 sm:flex" aria-hidden="true">
                    {#each [8, 14, 10, 22, 16, 30, 18, 28, 14, 22, 12, 16, 8] as h, idx (idx)}
                      <span
                        class="rec-card-wave-bar {cloneRecording ? 'rec-card-wave-live' : ''}"
                        style="--bar-h: {h}px; animation-delay: {idx * 0.08}s;"
                      ></span>
                    {/each}
                  </div>
                </button>
              </div>

              {#if cloneRecording}
                <div class="relative z-10 h-2 w-full overflow-hidden rounded-full bg-white/[0.07]">
                  <div class="h-full bg-gradient-to-r from-rose-500 via-red-400 to-rose-200 transition-all shadow-[0_0_14px_rgba(244,63,94,0.75)]" style="width: {Math.min(100, (cloneRecordSec / maxRecordSec) * 100)}%"></div>
                </div>
              {/if}

              {#if clonePreviewUrl}
                <div class="relative z-10 studio-subcard custom-audio-card rounded-2xl p-4 space-y-3">
                  <!-- Hidden native element driving playback -->
                  <audio
                    bind:this={clonePlayerEl}
                    src={clonePreviewUrl}
                    muted={cloneMuted}
                    preload="metadata"
                    class="hidden"
                    onloadedmetadata={(e) => {
                      const d = (e.currentTarget as HTMLAudioElement).duration
                      if (Number.isFinite(d) && d > 0) cloneDurationSec = d
                    }}
                    ondurationchange={(e) => {
                      const d = (e.currentTarget as HTMLAudioElement).duration
                      if (Number.isFinite(d) && d > 0) cloneDurationSec = d
                    }}
                    ontimeupdate={(e) => {
                      const el = e.currentTarget as HTMLAudioElement
                      cloneCurrentSec = el.currentTime
                      if (Number.isFinite(el.duration) && el.duration > 0) cloneDurationSec = el.duration
                    }}
                    onplay={() => (clonePlaying = true)}
                    onpause={() => (clonePlaying = false)}
                    onended={() => {
                      clonePlaying = false
                      cloneCurrentSec = 0
                    }}
                  ></audio>

                  <div class="flex items-center justify-between gap-2 text-xs">
                    <div class="flex items-center gap-2 min-w-0">
                      <span class="h-2 w-2 shrink-0 rounded-full {clonePlaying ? 'bg-rose-400 animate-ping' : 'bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.85)]'}"></span>
                      <span class="truncate font-mono text-zinc-200">{cloneFile?.name || 'Recorded sample'}</span>
                    </div>
                    <div class="flex items-center gap-1.5 shrink-0">
                      <a
                        href={clonePreviewUrl}
                        download={cloneFile?.name || 'voice-sample.webm'}
                        title="Download sample"
                        aria-label="Download sample"
                        class="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-zinc-300 hover:border-rose-400/45 hover:text-white hover:bg-rose-500/15 transition-colors"
                      >
                        <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                          <polyline points="7 10 12 15 17 10"></polyline>
                          <line x1="12" y1="15" x2="12" y2="3"></line>
                        </svg>
                      </a>
                      <button
                        type="button"
                        onclick={() => setCloneFile(null)}
                        title="Delete sample"
                        aria-label="Delete sample"
                        class="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-zinc-400 hover:border-red-400/50 hover:text-red-300 hover:bg-red-500/15 cursor-pointer transition-colors"
                      >
                        <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <polyline points="3 6 5 6 21 6"></polyline>
                          <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path>
                          <path d="M10 11v6M14 11v6"></path>
                          <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path>
                        </svg>
                      </button>
                    </div>
                  </div>

                  <!-- Sleek Custom Dark/Light Theme Waveform Audio Player -->
                  <div class="custom-audio-bar flex items-center gap-2 sm:gap-3 rounded-xl px-2.5 py-2.5 sm:px-3">
                    <button
                      type="button"
                      onclick={toggleClonePreviewPlay}
                      aria-label={clonePlaying ? 'Pause sample' : 'Play sample'}
                      class="custom-audio-play flex h-9 w-9 shrink-0 items-center justify-center rounded-full cursor-pointer"
                    >
                      {#if clonePlaying}
                        <svg class="h-4 w-4" viewBox="0 0 24 24" fill="currentColor">
                          <rect x="6" y="5" width="4.5" height="14" rx="1.2"></rect>
                          <rect x="13.5" y="5" width="4.5" height="14" rx="1.2"></rect>
                        </svg>
                      {:else}
                        <svg class="h-4 w-4 translate-x-[1px]" viewBox="0 0 24 24" fill="currentColor">
                          <path d="M7 5.2v13.6a1 1 0 0 0 1.5.86l11-6.8a1 1 0 0 0 0-1.72l-11-6.8A1 1 0 0 0 7 5.2z"></path>
                        </svg>
                      {/if}
                    </button>

                    <span class="font-mono text-[10px] sm:text-[11px] text-zinc-300 tabular-nums shrink-0 min-w-[56px] sm:min-w-[66px]">
                      {formatAudioTime(cloneCurrentSec)} <span class="text-zinc-500">/</span> {formatAudioTime(cloneDurationSec)}
                    </span>

                    <!-- Interactive Clickable Waveform Bars Progress Scrubber -->
                    <div
                      role="slider"
                      tabindex="0"
                      aria-label="Audio waveform scrubber"
                      aria-valuemin={0}
                      aria-valuemax={cloneDurationSec || 1}
                      aria-valuenow={cloneCurrentSec}
                      onclick={seekCloneWaveform}
                      onkeydown={(e) => {
                        if (!clonePlayerEl || cloneDurationSec <= 0) return
                        if (e.key === 'ArrowRight') clonePlayerEl.currentTime = Math.min(cloneDurationSec, cloneCurrentSec + 0.5)
                        if (e.key === 'ArrowLeft') clonePlayerEl.currentTime = Math.max(0, cloneCurrentSec - 0.5)
                      }}
                      class="waveform-scrubber relative flex h-10 flex-1 items-center gap-[2.5px] cursor-pointer select-none"
                    >
                      {#each (cloneWaveformPeaks.length > 0 ? cloneWaveformPeaks : DEFAULT_WAVE_PEAKS) as peak, idx (idx)}
                        {@const barsTotal = cloneWaveformPeaks.length > 0 ? cloneWaveformPeaks.length : DEFAULT_WAVE_PEAKS.length}
                        {@const progress = cloneDurationSec > 0 ? cloneCurrentSec / cloneDurationSec : 0}
                        {@const played = idx / barsTotal <= progress}
                        {@const isHead = Math.abs(idx / barsTotal - progress) < 1.5 / barsTotal && clonePlaying}
                        <span
                          class="waveform-bar flex-1 rounded-full {played ? 'waveform-bar-played' : 'waveform-bar-idle'} {isHead ? 'waveform-bar-head' : ''}"
                          style="height: {Math.round(peak * 34)}px;"
                        ></span>
                      {/each}
                    </div>

                    <button
                      type="button"
                      onclick={() => (cloneMuted = !cloneMuted)}
                      aria-label={cloneMuted ? 'Unmute' : 'Mute'}
                      class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-zinc-300 hover:text-white hover:border-rose-400/40 cursor-pointer transition-colors"
                    >
                      {#if cloneMuted}
                        <svg class="h-4 w-4 text-rose-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
                          <line x1="23" y1="9" x2="17" y2="15"></line>
                          <line x1="17" y1="9" x2="23" y2="15"></line>
                        </svg>
                      {:else}
                        <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
                          <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
                          <path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>
                        </svg>
                      {/if}
                    </button>
                  </div>
                </div>
              {/if}

              <!-- Merged Clone Save Section -->
              <div class="relative z-10 border-t border-white/[0.08] pt-5 space-y-4">
                <!-- Subtle related vector motif behind Save Clone Profile -->
                <svg class="pointer-events-none absolute -right-4 bottom-0 h-28 w-56 opacity-[0.14] text-rose-300 select-none" viewBox="0 0 220 110" fill="none" aria-hidden="true">
                  <path d="M 10 88 Q 55 48, 110 74 T 212 36" stroke="currentColor" stroke-width="1.4" stroke-dasharray="4 5" />
                  <circle cx="152" cy="58" r="24" stroke="currentColor" stroke-width="1" stroke-opacity="0.5" />
                  <circle cx="152" cy="58" r="12" stroke="currentColor" stroke-width="1" />
                  <path d="M180 26l6-6m0 0h-5m5 0v5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
                </svg>

                <div class="relative z-10 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,320px)_1fr_auto] lg:items-end">
                  <label class="space-y-1.5">
                    <span class="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                      <svg class="h-3.5 w-3.5 text-rose-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <circle cx="12" cy="8" r="4"></circle>
                        <path d="M5 20a7 7 0 0 1 14 0"></path>
                      </svg>
                      <span>Voice Name *</span>
                    </span>
                    <div class="relative">
                      <span class="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-lg border border-rose-400/25 bg-rose-500/12 text-rose-200">
                        <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                          <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"></path>
                          <line x1="7" y1="7" x2="7.01" y2="7"></line>
                        </svg>
                      </span>
                      <input
                        type="text"
                        bind:value={cloneName}
                        placeholder="e.g. my-studio-voice"
                        class="studio-input h-[44px] w-full rounded-xl pl-11 pr-3.5 text-sm font-mono text-white placeholder:text-zinc-600"
                      />
                    </div>
                  </label>

                  <!-- Balanced Middle Studio Spec Chips (fills dead space cleanly) -->
                  <div class="hidden lg:flex flex-wrap items-center justify-center gap-2 pb-1.5">
                    <span class="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 font-mono text-[10px] text-zinc-300 backdrop-blur-sm">
                      <svg class="h-3 w-3 text-rose-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 12h2M6 8v8M10 5v14M14 9v6M18 11v2M22 12h0"/></svg>
                      <span>24kHz · Zero-Shot</span>
                    </span>
                    <span class="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 font-mono text-[10px] text-zinc-300 backdrop-blur-sm">
                      <span class="h-1.5 w-1.5 rounded-full {cloneFile ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]' : 'bg-rose-400/70'}"></span>
                      <span>{cloneFile ? 'Sample Ready' : 'Waiting Audio'}</span>
                    </span>
                  </div>

                  <div class="flex justify-end">
                    <button
                      type="button"
                      onclick={() => void saveClone()}
                      disabled={cloneSaving}
                      class="btn-crimson btn-crimson-sheen inline-flex h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl px-6 text-xs font-semibold text-white disabled:opacity-45 cursor-pointer"
                    >
                      <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M12 5v14M5 12h14"></path>
                      </svg>
                      <span>{cloneSaving ? 'Saving…' : 'Save'}</span>
                    </button>
                  </div>
                </div>

                <!-- Reference-style LANGUAGE Flag Card Row with Checkmark Badge, Active Wave & Expand Arrow -->
                <div class="relative z-10 space-y-2.5 pt-1">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <span class="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                      <svg class="h-3.5 w-3.5 text-rose-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                        <circle cx="12" cy="12" r="9"></circle>
                        <line x1="3" y1="12" x2="21" y2="12"></line>
                        <path d="M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"></path>
                      </svg>
                      <span>Language</span>
                    </span>
                    <span class="text-xs text-zinc-400">Selected: <strong class="font-semibold text-white">{CHEAP_VOICES_LANGUAGE_NAMES[cloneLang] || cloneLang}</strong></span>
                  </div>

                  <div class="relative flex items-center gap-2 sm:gap-2.5">
                    <div class="grid flex-1 grid-cols-2 gap-1.5 sm:grid-cols-4 sm:gap-2 md:grid-cols-7">
                      {#each (CHEAP_VOICES_LANGUAGES.slice(0, 7).includes(cloneLang) ? CHEAP_VOICES_LANGUAGES.slice(0, 7) : [cloneLang, ...CHEAP_VOICES_LANGUAGES.slice(0, 6)]) as lg (lg)}
                        <button
                          type="button"
                          onclick={() => (cloneLang = lg)}
                          class="ref-lang-card relative flex min-w-0 flex-col items-start justify-center rounded-xl px-2.5 py-2 sm:px-3 sm:py-2.5 text-left cursor-pointer {cloneLang === lg ? 'ref-lang-card-active' : ''}"
                        >
                          {#if cloneLang === lg}
                            <span class="ref-lang-check flex h-4 w-4 items-center justify-center rounded-full" aria-hidden="true">
                              <svg class="h-2.5 w-2.5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
                                <polyline points="20 6 9 17 4 12"></polyline>
                              </svg>
                            </span>
                          {/if}
                          <div class="flex items-center gap-1.5">
                            <span class="text-base leading-none">{CHEAP_VOICES_LANGUAGE_FLAGS[lg] || '🌐'}</span>
                            <span class="font-mono text-xs font-bold uppercase tracking-wide">{lg}</span>
                          </div>
                          <div class="mt-1 flex w-full items-center gap-1.5">
                            <span class="truncate text-[11px] opacity-80">{CHEAP_VOICES_LANGUAGE_NAMES[lg] || lg}</span>
                            {#if cloneLang === lg}
                              <span class="mini-lang-wave ml-auto inline-flex items-center gap-[1.5px] h-3 shrink-0" aria-hidden="true">
                                <span style="animation-delay:0s"></span>
                                <span style="animation-delay:0.15s"></span>
                                <span style="animation-delay:0.3s"></span>
                                <span style="animation-delay:0.1s"></span>
                              </span>
                            {/if}
                          </div>
                        </button>
                      {/each}
                    </div>

                    <!-- Circular Arrow Button to Expand All 25 Languages -->
                    <button
                      type="button"
                      onclick={() => (cloneLangExpanded = !cloneLangExpanded)}
                      aria-expanded={cloneLangExpanded}
                      title={cloneLangExpanded ? 'Hide extra languages' : 'View all 25 languages'}
                      class="ref-lang-arrow-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-full cursor-pointer {cloneLangExpanded ? 'ref-lang-arrow-open' : ''}"
                    >
                      <svg class="h-4 w-4 transition-transform duration-300 {cloneLangExpanded ? 'rotate-90' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="9 18 15 12 9 6"></polyline>
                      </svg>
                    </button>
                  </div>
                </div>

                <!-- Smooth Accordion Reveal Grid for All 25 Clone Languages -->
                <div class="lang-expand-panel {cloneLangExpanded ? 'lang-expand-open' : ''}">
                  <div class="overflow-hidden">
                    <div class="lang-expand-drawer grid grid-cols-2 gap-2 rounded-2xl p-3 sm:grid-cols-4 md:grid-cols-5">
                      {#each CHEAP_VOICES_LANGUAGES as lg (lg)}
                        <button
                          type="button"
                          onclick={() => { cloneLang = lg; cloneLangExpanded = false }}
                          class="ref-lang-card relative flex flex-col items-start justify-center rounded-xl px-3 py-2 text-left cursor-pointer {cloneLang === lg ? 'ref-lang-card-active' : ''}"
                        >
                          {#if cloneLang === lg}
                            <span class="ref-lang-check flex h-4 w-4 items-center justify-center rounded-full" aria-hidden="true">
                              <svg class="h-2.5 w-2.5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
                                <polyline points="20 6 9 17 4 12"></polyline>
                              </svg>
                            </span>
                          {/if}
                          <div class="flex items-center gap-1.5">
                            <span class="text-base leading-none">{CHEAP_VOICES_LANGUAGE_FLAGS[lg] || '🌐'}</span>
                            <span class="font-mono text-xs font-bold uppercase">{lg}</span>
                          </div>
                          <span class="mt-0.5 truncate text-[11px] opacity-80">{CHEAP_VOICES_LANGUAGE_NAMES[lg] || lg}</span>
                        </button>
                      {/each}
                    </div>
                  </div>
                </div>

                {#if cloneError}<div class="text-xs text-red-300">{cloneError}</div>{/if}
                {#if cloneNotice}<div class="text-xs text-zinc-200">{cloneNotice}</div>{/if}

                {#if clones.length > 0}
                  <div class="custom-scroll max-h-56 overflow-y-auto divide-y divide-white/[0.06] rounded-2xl border border-white/[0.07] bg-black/30">
                    {#each clones as cl (cl.id)}
                      <div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:px-4">
                        <div class="flex items-center gap-3 min-w-0">
                          <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-rose-400/35 bg-rose-500/15 text-sm">{CHEAP_VOICES_LANGUAGE_FLAGS[cl.lang] || '🎙️'}</span>
                          <div class="min-w-0">
                            <div class="truncate font-mono text-sm font-medium text-white">{cl.name}</div>
                            <div class="text-[11px] text-zinc-500">{CHEAP_VOICES_LANGUAGE_NAMES[cl.lang] || cl.lang} · {cl.createdAt}</div>
                          </div>
                        </div>
                        <div class="flex flex-wrap items-center gap-1.5">
                          <button type="button" onclick={() => playClone(cl)} class="rounded-lg border border-white/15 bg-white/[0.08] px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-white/15 cursor-pointer">
                            {playingCloneId === cl.id ? 'Stop' : 'Play'}
                          </button>
                          <button type="button" onclick={() => { selectedVoice = cl.id; document.getElementById('step-generate')?.scrollIntoView({ behavior: 'smooth' }) }} class="rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-white/10 cursor-pointer">
                            Use in Step 2
                          </button>
                          <a href={cl.audioUrl} download="{cl.name}.wav" class="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-white/10">
                            WAV
                          </a>
                          <button type="button" onclick={() => removeClone(cl.id)} class="rounded-lg px-2 py-1 text-[11px] text-zinc-500 hover:text-red-400 cursor-pointer">
                            ✕
                          </button>
                        </div>
                      </div>
                    {/each}
                  </div>
                {/if}
              </div>
            </div>
          </div>
        </div>

        <!-- ── STEP 02: Generate Speech & Live Streaming ── -->
        <div id="step-generate" class="relative grid grid-cols-1 gap-5 md:grid-cols-[56px_1fr] md:gap-10">
          <!-- Left Node Column -->
          <div class="flex items-center gap-3 md:flex-col md:items-center">
            <div class="step-node-badge relative z-10 flex h-12 w-12 shrink-0 items-center justify-center rounded-full font-mono text-sm font-bold text-zinc-100">
              <span>02</span>
            </div>
            <span class="text-[11px] font-semibold uppercase tracking-[0.16em] text-rose-200 md:hidden">Step 02 · Generate Speech</span>
          </div>

          <div class="min-w-0 space-y-3.5">
            <!-- Outside-card Step Header -->
            <div class="flex flex-wrap items-end justify-between gap-3 px-1">
              <div>
                <div class="flex flex-wrap items-center gap-2.5">
                  <span class="hidden md:inline-flex items-center rounded-md border border-rose-400/30 bg-rose-500/12 px-2 py-0.5 text-[10px] font-mono font-semibold uppercase tracking-[0.16em] text-rose-200">Step 02</span>
                  <h3 class="text-xl font-bold tracking-tight text-white sm:text-2xl">Generate Speech &amp; Live Stream</h3>
                </div>
                <p class="mt-1 text-xs text-zinc-400">Use your cloned voice or any built-in language &amp; accent — powered by <code class="font-mono text-rose-200">Cheap Voices</code>.</p>
              </div>
            </div>

            <div class="studio-step-glass relative overflow-hidden rounded-3xl p-4 sm:p-6 lg:p-8 space-y-5 sm:space-y-6">
              <!-- Subtle masked studio dot-matrix texture -->
              <div class="studio-dot-grid pointer-events-none absolute inset-0" aria-hidden="true"></div>
              <!-- Subtle top specular travelling highlight -->
              <div class="card-top-specular pointer-events-none absolute inset-x-0 top-0 h-px" aria-hidden="true"></div>
              <!-- Corner Studio Analyzer HUD Brackets -->
              <svg class="pointer-events-none absolute left-3 top-3 h-5 w-5 text-rose-300/30 select-none" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M1 7V2a1 1 0 0 1 1-1h5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
              </svg>
              <svg class="pointer-events-none absolute right-3 top-3 h-5 w-5 text-rose-300/30 select-none" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M19 7V2a1 1 0 0 0-1-1h-5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
              </svg>
              <svg class="pointer-events-none absolute left-3 bottom-3 h-5 w-5 text-rose-300/22 select-none" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M1 13v5a1 1 0 0 0 1 1h5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
              </svg>
              <svg class="pointer-events-none absolute right-3 bottom-3 h-5 w-5 text-rose-300/22 select-none" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="M19 13v5a1 1 0 0 1-1 1h-5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
              </svg>
              <!-- Ambient crimson spotlight halos -->
              <div class="pointer-events-none absolute -right-12 top-16 h-60 w-60 rounded-full bg-rose-600/15 blur-[85px]" aria-hidden="true"></div>
              <div class="pointer-events-none absolute -left-12 bottom-10 h-52 w-52 rounded-full bg-rose-700/10 blur-[76px]" aria-hidden="true"></div>
              <!-- Full-width flowing soundwave vector across upper card -->
              <svg class="pointer-events-none absolute left-0 right-0 top-8 h-24 w-full text-rose-300/22 select-none" viewBox="0 0 960 100" preserveAspectRatio="none" fill="none" aria-hidden="true">
                <defs>
                  <linearGradient id="genFullWaveGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stop-color="currentColor" stop-opacity="0" />
                    <stop offset="22%" stop-color="currentColor" stop-opacity="0.45" />
                    <stop offset="55%" stop-color="currentColor" stop-opacity="0.7" />
                    <stop offset="85%" stop-color="currentColor" stop-opacity="0.45" />
                    <stop offset="100%" stop-color="currentColor" stop-opacity="0" />
                  </linearGradient>
                </defs>
                <path class="wave-flow-anim" d="M 0 54 Q 90 14, 180 54 T 360 54 T 540 54 T 720 54 T 960 54" stroke="url(#genFullWaveGrad)" stroke-width="1.35" stroke-dasharray="14 8" />
                <path class="wave-flow-anim-slow" d="M 0 62 Q 110 92, 220 62 T 440 62 T 660 62 T 960 62" stroke="url(#genFullWaveGrad)" stroke-width="1" opacity="0.5" />
              </svg>
              <!-- Bottom-left subtle acoustic ribbon vector -->
              <svg class="pointer-events-none absolute -left-6 bottom-0 h-32 w-[440px] text-rose-300/[0.13] select-none" viewBox="0 0 440 130" fill="none" aria-hidden="true">
                <path d="M 0 96 C 64 52, 132 122, 210 82 C 282 44, 344 106, 440 66" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" />
                <path d="M 0 112 C 78 66, 150 132, 232 94 C 304 60, 358 118, 440 82" stroke="currentColor" stroke-width="0.9" stroke-dasharray="5 6" />
                <circle cx="96" cy="84" r="2.2" fill="currentColor" />
                <circle cx="210" cy="82" r="2.8" fill="currentColor" />
                <circle cx="332" cy="74" r="2" fill="currentColor" />
              </svg>
              <!-- Decorative Background SVG: Equalizer Bars + Live Signal Arc + Speaker Waves -->
              <svg class="step-card-bg-svg pointer-events-none absolute -right-8 -top-4 h-[260px] w-[420px] select-none" viewBox="0 0 420 260" fill="none" aria-hidden="true">
                <defs>
                  <linearGradient id="genWaveGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stop-color="currentColor" stop-opacity="0" />
                    <stop offset="50%" stop-color="currentColor" stop-opacity="0.55" />
                    <stop offset="100%" stop-color="currentColor" stop-opacity="0.12" />
                  </linearGradient>
                </defs>
                <!-- Sweeping live stream waves -->
                <path d="M 0 110 C 75 40, 155 170, 240 96 C 305 38, 355 130, 420 82" stroke="url(#genWaveGrad)" stroke-width="1.6" stroke-linecap="round" />
                <path d="M 20 132 C 100 182, 185 56, 265 128 C 325 180, 368 88, 420 118" stroke="url(#genWaveGrad)" stroke-width="1.2" stroke-linecap="round" opacity="0.6" />
                <!-- Stylized equalizer spectrum bars -->
                <g fill="currentColor" fill-opacity="0.11">
                  <rect x="218" y="78" width="5" height="44" rx="2.5" />
                  <rect x="230" y="56" width="5" height="86" rx="2.5" />
                  <rect x="242" y="88" width="5" height="28" rx="2.5" />
                  <rect x="254" y="42" width="5" height="114" rx="2.5" />
                  <rect x="266" y="68" width="5" height="62" rx="2.5" />
                  <rect x="278" y="34" width="5" height="130" rx="2.5" />
                  <rect x="290" y="60" width="5" height="78" rx="2.5" />
                  <rect x="302" y="74" width="5" height="50" rx="2.5" />
                  <rect x="314" y="48" width="5" height="102" rx="2.5" />
                  <rect x="326" y="82" width="5" height="36" rx="2.5" />
                </g>
                <!-- Subtle broadcast / speaker icon outline -->
                <g stroke="currentColor" stroke-opacity="0.18" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M352 74a34 34 0 0 1 0 48" />
                  <path d="M366 60a54 54 0 0 1 0 76" />
                  <circle cx="344" cy="98" r="5" fill="currentColor" fill-opacity="0.22" />
                </g>
              </svg>

              <div class="relative z-10 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 class="text-base font-semibold tracking-tight text-white">Voice Script &amp; Stream Studio</h4>
                  <p class="mt-0.5 text-xs text-zinc-400">Pick language, voice &amp; pacing, then generate WAV or stream audio live chunk-by-chunk.</p>
                </div>
                <span class="rounded-full border border-rose-400/25 bg-rose-500/10 px-2.5 py-1 font-mono text-[10px] font-semibold text-rose-200">24kHz · NDJSON</span>
              </div>

          <!-- Sub-Section 1: LANGUAGE (with rotating wireframe globe vector) -->
          <div class="gen-subsection relative z-10 space-y-3">
            <svg class="gen-bg-vector -right-6 -top-6 h-32 w-32" viewBox="0 0 120 120" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true">
              <g class="vec-globe-spin">
                <circle cx="60" cy="60" r="46" />
                <ellipse cx="60" cy="60" rx="22" ry="46" />
                <ellipse cx="60" cy="60" rx="46" ry="18" />
                <line x1="14" y1="60" x2="106" y2="60" />
                <line x1="60" y1="14" x2="60" y2="106" />
              </g>
            </svg>
            <div class="relative z-10 flex flex-wrap items-center justify-between gap-2">
              <span class="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                <span class="gen-section-icon-pill flex h-6 w-6 items-center justify-center rounded-lg">
                  <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="12" cy="12" r="9"></circle>
                    <line x1="3" y1="12" x2="21" y2="12"></line>
                    <path d="M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"></path>
                  </svg>
                </span>
                <span>Language</span>
              </span>
              <span class="text-xs text-zinc-400">Selected: <strong class="font-semibold text-white">{CHEAP_VOICES_LANGUAGE_NAMES[selectedLang] || selectedLang}</strong></span>
            </div>

            <div class="relative z-10 flex items-center gap-2 sm:gap-2.5">
              <div class="grid flex-1 grid-cols-2 gap-1.5 sm:grid-cols-4 sm:gap-2 md:grid-cols-7">
                {#each (CHEAP_VOICES_LANGUAGES.slice(0, 7).includes(selectedLang) ? CHEAP_VOICES_LANGUAGES.slice(0, 7) : [selectedLang, ...CHEAP_VOICES_LANGUAGES.slice(0, 6)]) as lg (lg)}
                  <button
                    type="button"
                    onclick={() => pickLang(lg)}
                    class="ref-lang-card relative flex min-w-0 flex-col items-start justify-center rounded-xl px-2.5 py-2 sm:px-3 sm:py-2.5 text-left cursor-pointer {selectedLang === lg ? 'ref-lang-card-active' : ''}"
                  >
                    {#if selectedLang === lg}
                      <span class="ref-lang-check flex h-4 w-4 items-center justify-center rounded-full" aria-hidden="true">
                        <svg class="h-2.5 w-2.5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
                          <polyline points="20 6 9 17 4 12"></polyline>
                        </svg>
                      </span>
                    {/if}
                    <div class="flex items-center gap-1.5">
                      <span class="text-base leading-none">{CHEAP_VOICES_LANGUAGE_FLAGS[lg] || '🌐'}</span>
                      <span class="font-mono text-xs font-bold uppercase tracking-wide">{lg}</span>
                    </div>
                    <div class="mt-1 flex w-full items-center gap-1.5">
                      <span class="truncate text-[11px] opacity-80">{CHEAP_VOICES_LANGUAGE_NAMES[lg] || lg}</span>
                      {#if selectedLang === lg}
                        <span class="mini-lang-wave ml-auto inline-flex items-center gap-[1.5px] h-3 shrink-0" aria-hidden="true">
                          <span style="animation-delay:0s"></span>
                          <span style="animation-delay:0.15s"></span>
                          <span style="animation-delay:0.3s"></span>
                          <span style="animation-delay:0.1s"></span>
                        </span>
                      {/if}
                    </div>
                  </button>
                {/each}
              </div>

              <!-- Circular Arrow Button to Expand All 25 Languages -->
              <button
                type="button"
                onclick={() => (allLangsExpanded = !allLangsExpanded)}
                aria-expanded={allLangsExpanded}
                title={allLangsExpanded ? 'Hide extra languages' : 'View all 25 languages'}
                class="ref-lang-arrow-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-full cursor-pointer {allLangsExpanded ? 'ref-lang-arrow-open' : ''}"
              >
                <svg class="h-4 w-4 transition-transform duration-300 {allLangsExpanded ? 'rotate-90' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="9 18 15 12 9 6"></polyline>
                </svg>
              </button>
            </div>

            <!-- Smooth Accordion Reveal Grid for All 25 Languages -->
            <div class="lang-expand-panel {allLangsExpanded ? 'lang-expand-open' : ''}">
              <div class="overflow-hidden pt-1">
                <div class="lang-expand-drawer grid grid-cols-2 gap-2 rounded-2xl p-3 sm:grid-cols-4 md:grid-cols-5">
                  {#each CHEAP_VOICES_LANGUAGES as lg (lg)}
                    <button
                      type="button"
                      onclick={() => { pickLang(lg); allLangsExpanded = false }}
                      class="ref-lang-card relative flex flex-col items-start justify-center rounded-xl px-3 py-2 text-left cursor-pointer {selectedLang === lg ? 'ref-lang-card-active' : ''}"
                    >
                      {#if selectedLang === lg}
                        <span class="ref-lang-check flex h-4 w-4 items-center justify-center rounded-full" aria-hidden="true">
                          <svg class="h-2.5 w-2.5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
                            <polyline points="20 6 9 17 4 12"></polyline>
                          </svg>
                        </span>
                      {/if}
                      <div class="flex items-center gap-1.5">
                        <span class="text-base leading-none">{CHEAP_VOICES_LANGUAGE_FLAGS[lg] || '🌐'}</span>
                        <span class="font-mono text-xs font-bold uppercase">{lg}</span>
                      </div>
                      <span class="mt-0.5 truncate text-[11px] opacity-80">{CHEAP_VOICES_LANGUAGE_NAMES[lg] || lg}</span>
                    </button>
                  {/each}
                </div>
              </div>
            </div>
          </div>

          <!-- Sub-Sections 2 & 3: Voice Type / Gender + Region / Accent (distinct animated panels) -->
          <div class="relative z-10 grid grid-cols-1 gap-4 {availableRegions.length > 0 ? 'lg:grid-cols-[auto_1fr]' : ''}">
            <!-- Sub-Section 2: Voice Type / Gender (with breathing identity aura vector) -->
            <div class="gen-subsection space-y-3">
              <svg class="gen-bg-vector -right-4 -bottom-5 h-28 w-28" viewBox="0 0 120 120" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
                <circle class="vec-aura-pulse" cx="52" cy="64" r="24" />
                <circle class="vec-aura-pulse-delay" cx="76" cy="54" r="20" />
                <path d="M88 40l12-12m-8 0h8v8" stroke-linecap="round" stroke-linejoin="round" />
                <path d="M52 88v16m-7-7h14" stroke-linecap="round" />
              </svg>
              <div class="relative z-10 space-y-2.5">
                <span class="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                  <span class="gen-section-icon-pill flex h-6 w-6 items-center justify-center rounded-lg">
                    <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
                      <circle cx="9" cy="7" r="4"></circle>
                      <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
                      <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
                    </svg>
                  </span>
                  <span>Voice Type / Gender</span>
                </span>
                <div class="cupertino-seg-track" role="tablist" aria-label="Voice type filter">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={voiceFilter === 'all'}
                    onclick={() => (voiceFilter = 'all')}
                    class="cupertino-seg-tab {voiceFilter === 'all' ? 'cupertino-seg-tab-active' : ''}"
                  >
                    <span class="voice-avatar-icon voice-type-badge-all flex h-5 w-5 items-center justify-center rounded-full">
                      <svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <rect x="3" y="3" width="7" height="7" rx="1.8"></rect>
                        <rect x="14" y="3" width="7" height="7" rx="1.8"></rect>
                        <rect x="3" y="14" width="7" height="7" rx="1.8"></rect>
                        <rect x="14" y="14" width="7" height="7" rx="1.8"></rect>
                      </svg>
                    </span>
                    <span>All</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={voiceFilter === 'Male'}
                    onclick={() => (voiceFilter = 'Male')}
                    class="cupertino-seg-tab {voiceFilter === 'Male' ? 'cupertino-seg-tab-active' : ''}"
                  >
                    <span class="voice-avatar-icon voice-type-badge-male flex h-5 w-5 items-center justify-center rounded-full">
                      <svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <circle cx="10" cy="14" r="5.5"></circle>
                        <path d="M14 10l6-6"></path>
                        <path d="M15 4h5v5"></path>
                      </svg>
                    </span>
                    <span>Male</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={voiceFilter === 'Female'}
                    onclick={() => (voiceFilter = 'Female')}
                    class="cupertino-seg-tab {voiceFilter === 'Female' ? 'cupertino-seg-tab-active' : ''}"
                  >
                    <span class="voice-avatar-icon voice-type-badge-female flex h-5 w-5 items-center justify-center rounded-full">
                      <svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <circle cx="12" cy="9" r="5.5"></circle>
                        <path d="M12 14.5v6.5"></path>
                        <path d="M8.5 18h7"></path>
                      </svg>
                    </span>
                    <span>Female</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={voiceFilter === 'clone'}
                    onclick={() => (voiceFilter = 'clone')}
                    class="cupertino-seg-tab {voiceFilter === 'clone' ? 'cupertino-seg-tab-active' : ''}"
                  >
                    <span class="voice-avatar-icon voice-type-badge-clone flex h-5 w-5 items-center justify-center rounded-full">
                      <svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z"></path>
                        <path d="M18.5 11a6.5 6.5 0 0 1-13 0"></path>
                        <line x1="12" y1="17.5" x2="12" y2="21"></line>
                        <path d="M4.5 7.5v3M19.5 7.5v3"></path>
                      </svg>
                    </span>
                    <span>Clones</span>
                    <span class="cupertino-seg-count rounded-full px-1.5 py-0.5 font-mono text-[10px] leading-none">{clones.length}</span>
                  </button>
                </div>
              </div>
            </div>

            {#if availableRegions.length > 0}
              <!-- Sub-Section 3: Region / Accent (with expanding radar pulse pin vector) -->
              <div class="gen-subsection space-y-3">
                <svg class="gen-bg-vector -right-3 -bottom-4 h-28 w-28" viewBox="0 0 120 120" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true">
                  <circle class="vec-radar-pulse" cx="68" cy="74" r="24" />
                  <circle class="vec-radar-pulse-delay" cx="68" cy="74" r="24" />
                  <path d="M68 28a18 18 0 0 0-18 18c0 13 18 28 18 28s18-15 18-28a18 18 0 0 0-18-18z" />
                  <circle cx="68" cy="46" r="5" />
                </svg>
                <div class="relative z-10 space-y-2.5">
                  <span class="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                    <span class="gen-section-icon-pill flex h-6 w-6 items-center justify-center rounded-lg">
                      <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path>
                        <circle cx="12" cy="10" r="3"></circle>
                      </svg>
                    </span>
                    <span>Region / Accent</span>
                  </span>
                  <div class="cupertino-seg-track" role="tablist" aria-label="Region accent filter">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={!selectedRegion}
                      onclick={() => pickRegion('')}
                      class="cupertino-seg-tab {!selectedRegion ? 'cupertino-seg-tab-active' : ''}"
                    >
                      <span>🌐</span>
                      <span>All</span>
                    </button>
                    {#each availableRegions as reg (reg)}
                      <button
                        type="button"
                        role="tab"
                        aria-selected={selectedRegion === reg}
                        onclick={() => pickRegion(reg)}
                        class="cupertino-seg-tab {selectedRegion === reg ? 'cupertino-seg-tab-active' : ''}"
                      >
                        <span class="text-sm leading-none">{CHEAP_VOICES_REGION_FLAGS[reg] || '🌐'}</span>
                        <span>{reg}</span>
                      </button>
                    {/each}
                  </div>
                </div>
              </div>
            {/if}
          </div>

          <!-- Sub-Section 4: Choose Voice Name (with dancing equalizer waveform vector) -->
          <div class="gen-subsection relative z-10 space-y-3 min-w-0">
            <svg class="gen-bg-vector right-3 bottom-1 h-16 w-44" viewBox="0 0 176 64" fill="currentColor" aria-hidden="true">
              <rect class="vec-eq-bar" x="8" y="18" width="5" height="40" rx="2.5" style="animation-delay:0s;" />
              <rect class="vec-eq-bar" x="22" y="10" width="5" height="48" rx="2.5" style="animation-delay:0.25s;" />
              <rect class="vec-eq-bar" x="36" y="22" width="5" height="36" rx="2.5" style="animation-delay:0.5s;" />
              <rect class="vec-eq-bar" x="50" y="6" width="5" height="52" rx="2.5" style="animation-delay:0.15s;" />
              <rect class="vec-eq-bar" x="64" y="16" width="5" height="42" rx="2.5" style="animation-delay:0.65s;" />
              <rect class="vec-eq-bar" x="78" y="12" width="5" height="46" rx="2.5" style="animation-delay:0.35s;" />
              <rect class="vec-eq-bar" x="92" y="24" width="5" height="34" rx="2.5" style="animation-delay:0.8s;" />
              <rect class="vec-eq-bar" x="106" y="8" width="5" height="50" rx="2.5" style="animation-delay:0.1s;" />
              <rect class="vec-eq-bar" x="120" y="18" width="5" height="40" rx="2.5" style="animation-delay:0.45s;" />
              <rect class="vec-eq-bar" x="134" y="14" width="5" height="44" rx="2.5" style="animation-delay:0.7s;" />
              <rect class="vec-eq-bar" x="148" y="22" width="5" height="36" rx="2.5" style="animation-delay:0.3s;" />
              <rect class="vec-eq-bar" x="162" y="16" width="5" height="42" rx="2.5" style="animation-delay:0.55s;" />
            </svg>
            <div class="relative z-10 flex flex-wrap items-center justify-between gap-2">
              <span class="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                <span class="gen-section-icon-pill flex h-6 w-6 items-center justify-center rounded-lg">
                  <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"></path>
                    <path d="M19 10v2a7 7 0 0 1-14 0v-2"></path>
                    <line x1="12" y1="19" x2="12" y2="22"></line>
                  </svg>
                </span>
                <span>Choose Voice Name</span>
              </span>
              <span class="text-xs text-zinc-400">Active: <strong class="font-semibold text-white">{selectedVoiceLabel}</strong></span>
            </div>

            <div class="relative z-10">

              {#if filteredVoices.length === 0 && (!showClonesInVoiceList || clones.length === 0)}
                {#if voiceFilter === 'clone'}
                  <div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-violet-400/20 bg-violet-500/[0.06] px-4 py-3.5">
                    <div class="flex items-center gap-3 min-w-0">
                      <span class="voice-type-badge-clone flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border">
                        <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                          <path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z"></path>
                          <path d="M18.5 11a6.5 6.5 0 0 1-13 0"></path>
                          <line x1="12" y1="17.5" x2="12" y2="21"></line>
                          <path d="M4.5 7.5v3M19.5 7.5v3"></path>
                        </svg>
                      </span>
                      <div class="min-w-0">
                        <p class="text-xs font-semibold text-white">No clones yet</p>
                        <p class="text-[11px] text-zinc-400">Upload or record a short sample in Step 01 to clone your voice.</p>
                      </div>
                    </div>
                    <a
                      href="#cloning"
                      class="inline-flex items-center gap-1.5 rounded-xl border border-violet-400/35 bg-violet-500/15 px-3 py-1.5 text-xs font-semibold text-violet-200 hover:bg-violet-500/25 hover:text-white transition-colors shrink-0"
                    >
                      <span>Create Clone</span>
                      <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <line x1="12" y1="19" x2="12" y2="5"></line>
                        <polyline points="5 12 12 5 19 12"></polyline>
                      </svg>
                    </a>
                  </div>
                {:else}
                  <div class="rounded-xl border border-white/[0.07] bg-black/25 px-4 py-3 text-xs text-zinc-400">
                    No {voiceFilter} voices for {CHEAP_VOICES_LANGUAGE_NAMES[selectedLang] || selectedLang}. Try switching filter to "All".
                  </div>
                {/if}
              {:else}
                <div class="flex flex-wrap items-center gap-2">
                  {#each filteredVoices as v (v.id)}
                    <button
                      type="button"
                      onclick={() => pickVoice(v.id)}
                      class="voice-avatar-pill relative inline-flex items-center gap-2 rounded-xl py-1.5 pl-1.5 pr-3 text-xs cursor-pointer {selectedVoice === v.id ? 'voice-avatar-pill-active font-semibold' : ''}"
                    >
                      <span class="voice-avatar-icon flex h-7 w-7 shrink-0 items-center justify-center rounded-lg {v.gender === 'Female' ? 'voice-type-badge-female' : 'voice-type-badge-male'}">
                        {#if v.gender === 'Female'}
                          <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                            <circle cx="12" cy="9" r="5.5"></circle>
                            <path d="M12 14.5v6.5"></path>
                            <path d="M8.5 18h7"></path>
                          </svg>
                        {:else}
                          <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                            <circle cx="10" cy="14" r="5.5"></circle>
                            <path d="M14 10l6-6"></path>
                            <path d="M15 4h5v5"></path>
                          </svg>
                        {/if}
                      </span>
                      <span class="truncate max-w-[160px] sm:max-w-[190px]">{v.label.replace(' - ', ' · ')}</span>
                      {#if selectedVoice === v.id}
                        <span class="ml-0.5 text-[10px] text-rose-300">✓</span>
                      {/if}
                    </button>
                  {/each}

                  {#if showClonesInVoiceList}
                    {#each clones as cl (cl.id)}
                      <button
                        type="button"
                        onclick={() => pickVoice(cl.id)}
                        class="voice-avatar-pill inline-flex items-center gap-2 rounded-xl py-1.5 pl-1.5 pr-3 text-xs cursor-pointer {selectedVoice === cl.id ? 'voice-avatar-pill-active font-semibold' : ''}"
                      >
                        <span class="voice-avatar-icon voice-type-badge-clone flex h-7 w-7 shrink-0 items-center justify-center rounded-lg">
                          <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                            <path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z"></path>
                            <path d="M18.5 11a6.5 6.5 0 0 1-13 0"></path>
                            <line x1="12" y1="17.5" x2="12" y2="21"></line>
                            <path d="M4.5 7.5v3M19.5 7.5v3"></path>
                          </svg>
                        </span>
                        <span class="truncate font-mono max-w-[140px]">{cl.name}</span>
                        <span class="rounded-full bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-rose-200">Clone</span>
                      </button>
                    {/each}
                  {/if}
                </div>
              {/if}
            </div>
          </div>

          <!-- Row 2: Text / Paragraph Input + Chrome Built-in STT Mic -->
          <div class="relative z-10 space-y-2.5 border-t border-white/[0.06] pt-4">
            <div class="relative z-30 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span class="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
                <svg class="h-3.5 w-3.5 text-rose-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                  <polyline points="14 2 14 8 20 8"></polyline>
                  <line x1="8" y1="13" x2="16" y2="13"></line>
                  <line x1="8" y1="17" x2="13" y2="17"></line>
                </svg>
                <span>Text / Paragraph Input</span>
              </span>
              <div class="flex flex-wrap items-center gap-2 font-mono text-[11px] text-zinc-400">
                <!-- Choose Language Button for Chrome Built-in STT -->
                <div class="sm:relative">
                  <button
                    type="button"
                    onclick={() => (sttLangOpen = !sttLangOpen)}
                    aria-expanded={sttLangOpen}
                    title="Choose speech-to-text language"
                    class="stt-lang-btn inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-sans text-[11px] font-medium cursor-pointer transition-colors"
                  >
                    <span class="text-sm leading-none">{activeSttLang.flag}</span>
                    <span class="hidden sm:inline">Choose Language:</span>
                    <strong class="font-semibold">{activeSttLang.code}</strong>
                    <svg class="h-3 w-3 opacity-75 transition-transform duration-200 {sttLangOpen ? 'rotate-180' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                      <polyline points="6 9 12 15 18 9"></polyline>
                    </svg>
                  </button>
                  {#if sttLangOpen}
                    <div class="stt-lang-menu absolute left-0 right-0 top-full z-40 mt-2 w-full rounded-2xl p-2.5 shadow-2xl sm:left-auto sm:right-0 sm:w-[540px] sm:max-w-[calc(100vw-5rem)]">
                      <div class="mb-2 flex items-center justify-between px-1.5 pb-1.5 border-b border-white/[0.08]">
                        <span class="font-sans text-[10px] font-semibold uppercase tracking-[0.14em] opacity-75">Speech Recognition Languages</span>
                        <span class="font-mono text-[10px] opacity-60">{STT_LANGUAGES.length}</span>
                      </div>
                      <div class="grid grid-cols-2 sm:grid-cols-3 gap-1 max-h-[65vh] overflow-y-auto sm:max-h-none sm:overflow-visible">
                        {#each STT_LANGUAGES as item (item.code)}
                          <button
                            type="button"
                            onclick={() => pickSttLang(item.code)}
                            class="stt-lang-option flex w-full items-center justify-between gap-1.5 rounded-lg px-2 py-1.5 text-left font-sans text-[11px] cursor-pointer transition-colors {sttLang === item.code ? 'stt-lang-option-active font-semibold' : ''}"
                          >
                            <span class="flex items-center gap-1.5 truncate">
                              <span class="text-sm leading-none shrink-0">{item.flag}</span>
                              <span class="truncate">{item.label}</span>
                            </span>
                            <span class="font-mono text-[9px] opacity-55 shrink-0">{item.code}</span>
                          </button>
                        {/each}
                      </div>
                    </div>
                  {/if}
                </div>

                <button type="button" onclick={() => { stopStt(); text = '' }} class="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] px-2.5 py-1 font-sans text-[11px] text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer transition-colors">
                  <svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                  <span>Clear</span>
                </button>
              </div>
            </div>

            {#if sttListening}
              <div class="stt-speak-banner min-h-10 flex flex-nowrap items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-xs sm:h-10 sm:gap-2.5 sm:px-3.5 sm:py-0">
                <!-- Matching plush felt texture + floating particles -->
                <div class="stt-banner-felt pointer-events-none absolute inset-0" aria-hidden="true"></div>
                <div class="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
                  {#each [
                    { l: '8%', t: '62%', s: 'h-1 w-1', c: 'bg-zinc-200', d: '6.2s', dl: '0s', dr: '10px', o: '0.4' },
                    { l: '22%', t: '76%', s: 'h-1.5 w-1.5', c: 'bg-rose-200', d: '7.4s', dl: '0.8s', dr: '-8px', o: '0.32' },
                    { l: '38%', t: '58%', s: 'h-1 w-1', c: 'bg-zinc-300', d: '5.8s', dl: '1.4s', dr: '12px', o: '0.36' },
                    { l: '54%', t: '80%', s: 'h-1 w-1', c: 'bg-zinc-200', d: '6.9s', dl: '0.4s', dr: '-10px', o: '0.35' },
                    { l: '71%', t: '64%', s: 'h-1.5 w-1.5', c: 'bg-rose-200', d: '7.8s', dl: '1.1s', dr: '8px', o: '0.3' },
                    { l: '86%', t: '74%', s: 'h-1 w-1', c: 'bg-zinc-300', d: '6.5s', dl: '1.9s', dr: '-9px', o: '0.38' },
                  ] as pt, idx (idx)}
                    <span
                      class="ambient-particle {pt.s} {pt.c}"
                      style="left: {pt.l}; top: {pt.t}; --p-dur: {pt.d}; --p-delay: {pt.dl}; --p-drift: {pt.dr}; --p-opacity: {pt.o};"
                    ></span>
                  {/each}
                </div>

                <div class="relative z-10 flex flex-nowrap items-center gap-2 min-w-0 flex-1 overflow-hidden">
                  <span class="relative flex h-2.5 w-2.5 shrink-0">
                    <span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-75"></span>
                    <span class="relative inline-flex h-2.5 w-2.5 rounded-full bg-rose-400"></span>
                  </span>
                  <span class="font-semibold tracking-wide whitespace-nowrap shrink-0">You can speak now</span>
                  <span class="stt-banner-lang-pill hidden rounded-full px-2 py-0.5 font-mono text-[10px] opacity-90 whitespace-nowrap shrink-0 sm:inline-flex">{activeSttLang.flag} {activeSttLang.label}</span>
                  {#if sttInterim}
                    <div
                      bind:this={sttInterimEl}
                      class="stt-interim-scroll flex-1 min-w-0 overflow-x-auto whitespace-nowrap italic opacity-80 px-1.5"
                      title={sttInterim}
                    >
                      “{sttInterim}”
                    </div>
                  {/if}
                </div>
                <button
                  type="button"
                  onclick={stopStt}
                  class="stt-banner-stop-btn relative z-10 shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer transition-colors"
                >
                  Stop
                </button>
              </div>
            {:else if sttError}
              <div class="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200 flex items-center justify-between gap-2">
                <span>{sttError}</span>
                <button type="button" onclick={() => (sttError = '')} class="text-amber-300/80 hover:text-amber-100 cursor-pointer">✕</button>
              </div>
            {/if}

            <div class="relative">
              <textarea
                bind:value={text}
                rows="4"
                dir={selectedLang === 'ur' || selectedLang === 'ar' || selectedLang === 'fa' || sttLang.startsWith('ur') || sttLang.startsWith('ar') || sttLang.startsWith('fa') ? 'rtl' : 'ltr'}
                placeholder="Type, paste, or click the mic button to speak your paragraph…"
                class="studio-input w-full resize-y rounded-2xl p-4 pr-14 text-[15px] leading-relaxed text-white placeholder:text-zinc-600"
              ></textarea>

              <!-- Top-Right Corner Mic Button (Chrome Built-in STT) -->
              <button
                type="button"
                onclick={toggleStt}
                title={sttListening ? 'Stop listening' : `Speak to type (${activeSttLang.label})`}
                aria-label={sttListening ? 'Stop speech to text' : 'Start speech to text'}
                aria-pressed={sttListening}
                class="stt-mic-btn absolute right-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-xl cursor-pointer {sttListening ? 'stt-mic-active' : ''}"
              >
                {#if sttListening}
                  <span class="stt-mic-ring" aria-hidden="true"></span>
                {/if}
                <svg class="relative z-10 h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"></path>
                  <path d="M19 10v2a7 7 0 0 1-14 0v-2"></path>
                  <line x1="12" y1="19" x2="12" y2="22"></line>
                  <line x1="8" y1="22" x2="16" y2="22"></line>
                </svg>
              </button>
            </div>
          </div>

          <!-- Row 3 & 4: Collapsible Advanced Controls -->
          <div class="relative z-10 border-t border-white/[0.07] pt-4">
            <button
              type="button"
              onclick={() => (advancedOpen = !advancedOpen)}
              aria-expanded={advancedOpen}
              class="advanced-toggle-btn flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left transition-all"
            >
              <span class="flex items-center gap-2.5">
                <span class="advanced-toggle-icon flex h-7 w-7 items-center justify-center rounded-xl">
                  <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <line x1="4" y1="21" x2="4" y2="14"></line>
                    <line x1="4" y1="10" x2="4" y2="3"></line>
                    <line x1="12" y1="21" x2="12" y2="12"></line>
                    <line x1="12" y1="8" x2="12" y2="3"></line>
                    <line x1="20" y1="21" x2="20" y2="16"></line>
                    <line x1="20" y1="12" x2="20" y2="3"></line>
                    <line x1="1" y1="14" x2="7" y2="14"></line>
                    <line x1="9" y1="8" x2="15" y2="8"></line>
                    <line x1="17" y1="16" x2="23" y2="16"></line>
                  </svg>
                </span>
                <span class="text-xs font-semibold uppercase tracking-[0.14em]">Advanced</span>
                <span class="hidden text-[11px] font-mono text-zinc-400 sm:inline">Seed · Pauses · Temp · Speed · Switches</span>
              </span>
              <svg
                class="h-4 w-4 shrink-0 text-rose-300/80 transition-transform duration-300 {advancedOpen ? 'rotate-180' : ''}"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <polyline points="6 9 12 15 18 9"></polyline>
              </svg>
            </button>

            <div class="advanced-collapse-panel {advancedOpen ? 'advanced-collapse-open' : ''}">
              <div class="overflow-hidden">
                <div class="space-y-5 pt-4">
                  <!-- 1. Input Fields: Seed, Sentence Pause, Paragraph Pause -->
                  <div class="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                    <label class="block space-y-1.5">
                      <span class="block pl-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">Seed (Optional)</span>
                      <input
                        type="text"
                        bind:value={seed}
                        placeholder="auto"
                        class="cupertino-simple-input w-full rounded-full px-4 py-2.5 font-mono text-xs placeholder:text-zinc-500"
                      />
                    </label>

                    <label class="block space-y-1.5">
                      <span class="block pl-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">Sentence Pause (s)</span>
                      <input
                        type="number"
                        min="0"
                        max="3"
                        step="0.05"
                        bind:value={sentencePause}
                        class="cupertino-simple-input w-full rounded-full px-4 py-2.5 font-mono text-xs"
                      />
                    </label>

                    <label class="block space-y-1.5">
                      <span class="block pl-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">Paragraph Pause (s)</span>
                      <input
                        type="number"
                        min="0"
                        max="5"
                        step="0.05"
                        bind:value={paragraphPause}
                        class="cupertino-simple-input w-full rounded-full px-4 py-2.5 font-mono text-xs"
                      />
                    </label>
                  </div>

                  <!-- 2. Progress Bars: Temperature & Playback Speed -->
                  <div class="grid grid-cols-1 gap-4 border-t border-white/[0.06] pt-4 sm:grid-cols-2">
                    <!-- Thick Monochrome Temperature Bar with Unified Attached Thermometer Icon -->
                    <div class="space-y-2">
                      <div class="flex items-center justify-between text-[11px]">
                        <span class="pl-1 font-semibold uppercase tracking-[0.1em] text-zinc-400">Temperature</span>
                        <span class="cupertino-value-pill rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold">{temp.toFixed(2)}</span>
                      </div>
                      <div class="cupertino-thick-wrap">
                        <input
                          type="range"
                          min="0"
                          max="1"
                          step="0.05"
                          aria-label="Temperature"
                          bind:value={temp}
                          class="cupertino-range-native"
                        />
                        <div class="cupertino-thick-fill" style="width: {temp * 100}%;" aria-hidden="true">
                          <span class="cupertino-thick-tip-icon">
                            <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                              <path d="M14 14.76V3.5a2.5 2.5 0 0 0-5 0v11.26a4.5 4.5 0 1 0 5 0z"></path>
                            </svg>
                          </span>
                        </div>
                      </div>
                    </div>

                    <!-- Thick Monochrome Playback Speed Bar with Unified Attached Speedometer Icon -->
                    <div class="space-y-2">
                      <div class="flex items-center justify-between text-[11px]">
                        <span class="pl-1 font-semibold uppercase tracking-[0.1em] text-zinc-400">Playback Speed</span>
                        <span class="cupertino-value-pill rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold">{speed.toFixed(2)}×</span>
                      </div>
                      <div class="cupertino-thick-wrap">
                        <input
                          type="range"
                          min="0.5"
                          max="2"
                          step="0.05"
                          aria-label="Playback Speed"
                          bind:value={speed}
                          class="cupertino-range-native"
                        />
                        <div class="cupertino-thick-fill" style="width: {((speed - 0.5) / 1.5) * 100}%;" aria-hidden="true">
                          <span class="cupertino-thick-tip-icon">
                            <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                              <path d="m12 14 4-4"></path>
                              <path d="M3.34 19a10 10 0 1 1 17.32 0"></path>
                            </svg>
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <!-- 3. Switch Buttons: Trim Silence & Split Sentences -->
                  <div class="grid grid-cols-1 gap-3 border-t border-white/[0.06] pt-4 sm:grid-cols-2">
                    <label class="cupertino-switch-row flex items-center justify-between gap-3 rounded-2xl px-4 py-2.5 cursor-pointer select-none">
                      <span class="text-xs font-medium text-zinc-200 whitespace-nowrap">Trim Silence</span>
                      <input type="checkbox" bind:checked={trimSilence} class="cupertino-switch-input sr-only" />
                      <span class="cupertino-switch" aria-hidden="true">
                        <span class="cupertino-switch-knob"></span>
                      </span>
                    </label>

                    <label class="cupertino-switch-row flex items-center justify-between gap-3 rounded-2xl px-4 py-2.5 cursor-pointer select-none">
                      <span class="text-xs font-medium text-zinc-200 whitespace-nowrap">Split Sentences</span>
                      <input type="checkbox" bind:checked={splitSentences} class="cupertino-switch-input sr-only" />
                      <span class="cupertino-switch" aria-hidden="true">
                        <span class="cupertino-switch-knob"></span>
                      </span>
                    </label>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Row 5: Unified Studio Command Dock -->
          <div class="action-dock relative z-10 grid grid-cols-1 gap-2 rounded-2xl p-2 md:grid-cols-[1fr_auto_1fr] md:items-center md:rounded-full">
            <button
              type="button"
              onclick={() => void generateSpeech()}
              disabled={generating || streaming || !text.trim()}
              class="dock-btn-generate btn-crimson-sheen flex h-12 min-w-0 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold whitespace-nowrap disabled:opacity-45 cursor-pointer md:rounded-full lg:px-6"
            >
              <svg class="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"></path>
              </svg>
              <span class="truncate">{#if generating}Generating… {(elapsedMs / 1000).toFixed(1)}s{:else if lastGenMs > 0}Generate WAV · {(lastGenMs / 1000).toFixed(2)}s{:else}Generate Speech (WAV){/if}</span>
            </button>

            <div class="relative min-w-0">
              <button
                type="button"
                onclick={() => (openDropdown = openDropdown === 'chunk' ? null : 'chunk')}
                aria-expanded={openDropdown === 'chunk'}
                title="Stream Chunk Size"
                class="dock-chunk-pill flex h-12 w-full items-center justify-between gap-2.5 rounded-xl px-4 text-xs font-medium cursor-pointer md:w-[190px] md:rounded-full lg:w-[215px] {openDropdown === 'chunk' ? 'dock-chunk-pill-open' : ''}"
              >
                <span class="dock-btn-stream-felt pointer-events-none absolute inset-0" aria-hidden="true"></span>
                <span class="relative z-10 flex items-center gap-2 min-w-0">
                  <svg class="h-3.5 w-3.5 shrink-0 opacity-75" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <line x1="4" y1="6" x2="20" y2="6"></line>
                    <line x1="7" y1="12" x2="17" y2="12"></line>
                    <line x1="10" y1="18" x2="14" y2="18"></line>
                  </svg>
                  <span class="truncate">{CHEAP_VOICES_STREAM_CHUNK_OPTIONS.find((o) => o.value === streamChunkTokens)?.label || 'Auto (Recommended)'}</span>
                </span>
                <svg class="relative z-10 h-3.5 w-3.5 shrink-0 opacity-75 transition-transform duration-200 {openDropdown === 'chunk' ? 'rotate-180' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polyline points="6 9 12 15 18 9"></polyline>
                </svg>
              </button>
              {#if openDropdown === 'chunk'}
                <div class="dock-popover absolute bottom-14 left-0 right-0 z-40 rounded-2xl p-1.5 space-y-0.5">
                  <span class="dock-btn-stream-felt pointer-events-none absolute inset-0" aria-hidden="true"></span>
                  <div class="relative z-10 px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.14em] text-zinc-400">Stream Chunk Size</div>
                  {#each CHEAP_VOICES_STREAM_CHUNK_OPTIONS as o (o.value)}
                    <button
                      type="button"
                      onclick={() => { streamChunkTokens = o.value; openDropdown = null }}
                      class="relative z-10 flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition-colors cursor-pointer {streamChunkTokens === o.value ? 'bg-white/15 text-white font-semibold' : 'text-zinc-300 hover:bg-white/7'}"
                    >
                      <span>{o.label}</span>
                      {#if streamChunkTokens === o.value}
                        <svg class="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                          <polyline points="20 6 9 17 4 12"></polyline>
                        </svg>
                      {/if}
                    </button>
                  {/each}
                </div>
              {/if}
            </div>

            <button
              type="button"
              onclick={() => void streamLive()}
              disabled={generating || streaming || !text.trim()}
              class="dock-btn-stream flex h-12 min-w-0 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold whitespace-nowrap disabled:opacity-45 cursor-pointer md:rounded-full lg:px-6"
            >
              <span class="dock-btn-stream-felt pointer-events-none absolute inset-0" aria-hidden="true"></span>
              <span class="relative z-10 flex h-2.5 w-2.5 shrink-0">
                {#if streaming}
                  <span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-80"></span>
                {/if}
                <span class="relative inline-flex h-2.5 w-2.5 rounded-full {streaming ? 'bg-rose-400' : 'bg-rose-300/90 shadow-[0_0_8px_rgba(251,113,133,0.75)]'}"></span>
              </span>
              <span class="relative z-10">{streaming ? 'Streaming…' : 'Live Stream'}</span>
            </button>
          </div>

          {#if errorMsg}
            <div class="rounded-xl border border-red-500/25 bg-red-950/35 px-4 py-3 text-xs text-red-200">{errorMsg}</div>
          {/if}

          {#if audioUrl}
            <div class="studio-subcard rounded-2xl p-4 space-y-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="text-xs font-semibold text-zinc-200">Audio Ready · {speed.toFixed(2)}x Playback · <span class="text-zinc-200">$0.00 Free</span></span>
                <a href={audioUrl} download="cheap-voices-{selectedLang}.wav" class="rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/12 transition-colors">
                  Download WAV
                </a>
              </div>
              <audio bind:this={audioEl} controls src={audioUrl} class="w-full h-10"></audio>
              {#if audioStats}
                <div class="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-2.5 font-mono text-xs">
                  <div class="rounded-xl border border-white/[0.06] bg-black/45 px-2.5 py-2 sm:px-3 sm:py-2.5"><div class="text-[10px] text-zinc-500">DURATION</div><div class="mt-0.5 font-semibold text-white">{audioStats.durationS}s</div></div>
                  <div class="rounded-xl border border-white/[0.06] bg-black/45 px-2.5 py-2 sm:px-3 sm:py-2.5"><div class="text-[10px] text-zinc-500">GEN TIME</div><div class="mt-0.5 font-semibold text-zinc-200">{audioStats.genS}s</div></div>
                  <div class="rounded-xl border border-white/[0.06] bg-black/45 px-2.5 py-2 sm:px-3 sm:py-2.5"><div class="text-[10px] text-zinc-500">FIRST CHUNK</div><div class="mt-0.5 font-semibold text-white">{(audioStats.ttfaMs / 1000).toFixed(2)}s</div></div>
                  <div class="rounded-xl border border-white/[0.06] bg-black/45 px-2.5 py-2 sm:px-3 sm:py-2.5"><div class="text-[10px] text-zinc-500">COST</div><div class="mt-0.5 font-semibold text-zinc-200">FREE ($0)</div></div>
                </div>
              {/if}
            </div>
          {/if}

          {#if streaming || streamChunks.length > 0 || statusMsg}
            <div class="studio-subcard rounded-2xl p-4 space-y-2.5">
              <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div class="flex items-center gap-2 font-semibold text-white">
                  <span class="h-2 w-2 rounded-full {streaming ? 'bg-zinc-200 animate-ping' : 'bg-zinc-400'}"></span>
                  <span>Live Stream Monitor</span>
                </div>
                <span class="font-mono text-[11px] text-zinc-400">{statusMsg}</span>
              </div>
              {#if streamChunks.length > 0}
                <div class="custom-scroll max-h-36 overflow-y-auto space-y-1 font-mono text-[11px]">
                  {#each streamChunks as ch (ch.index)}
                    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.05] py-1.5 last:border-0 sm:flex-nowrap">
                      <span class="text-zinc-200 shrink-0">Chunk #{ch.index}</span>
                      <span class="truncate text-zinc-300 flex-1">{ch.text || ''}</span>
                      <span class="text-zinc-500 shrink-0">{(ch.durationMs / 1000).toFixed(2)}s · {(ch.bytes / 1024).toFixed(1)} KB</span>
                    </div>
                  {/each}
                </div>
              {/if}
            </div>
          {/if}
            </div>
          </div>
        </div>
      </div>

      <!-- ── RIGHT COLUMN: Glass Counter + Avatar Clone Showcase + Highlights + Locked Prompt Card ── -->
      <aside aria-label="Generated voices counter and studio highlights" class="lg:sticky lg:top-24 space-y-6">
        <!-- 1. Borderless Felt-Textured Card: Diagonal Top-Left / Bottom-Right with Background Animated SVG Watermarks -->
        <div class="generated-voices-card relative flex flex-col rounded-3xl px-5 py-5 sm:px-6 sm:py-6 overflow-hidden">
          <!-- Plush felt texture layer matching main canvas -->
          <div class="gv-card-felt pointer-events-none absolute inset-0" aria-hidden="true"></div>
          <!-- Ambient crimson glow halo -->
          <div class="gv-card-glow pointer-events-none absolute inset-0" aria-hidden="true"></div>

          <!-- TOP-LEFT: Generated Voices (oversized animated Mic SVG in background top-right) -->
          <div class="relative z-10 flex w-full flex-col items-start text-left pb-6">
            <svg
              class="gv-voice-icon gv-bg-watermark pointer-events-none absolute -top-5 -right-5 h-32 w-40 overflow-visible"
              viewBox="0 0 80 48"
              fill="none"
              aria-hidden="true"
            >
              <path class="gv-arc-slow" d="M23 15 C19 20, 19 28, 23 33" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
              <path class="gv-arc-slow-delay" d="M16 10 C10 18, 10 30, 16 38" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
              <path class="gv-arc-slow" d="M57 15 C61 20, 61 28, 57 33" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
              <path class="gv-arc-slow-delay" d="M64 10 C70 18, 70 30, 64 38" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
              <rect x="31" y="7" width="18" height="26" rx="9" stroke="currentColor" stroke-width="1.8" fill="currentColor" fill-opacity="0.08" />
              <rect x="35.5" y="16" width="2.2" height="8" rx="1.1" fill="currentColor" class="gv-slow-speak-bar" style="animation-delay: 0s;" />
              <rect x="39" y="12.5" width="2.2" height="15" rx="1.1" fill="currentColor" class="gv-slow-speak-bar" style="animation-delay: 0.45s;" />
              <rect x="42.5" y="16" width="2.2" height="8" rx="1.1" fill="currentColor" class="gv-slow-speak-bar" style="animation-delay: 0.9s;" />
              <path d="M29 24 C29 31.2 33.9 37 40 37 C46.1 37 51 31.2 51 24" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
              <path d="M40 37 V42.5 M34 42.5 H46" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
            </svg>

            <div class="relative z-10 flex flex-col items-start">
              <div
                class="gv-odometer font-mono text-[1.95rem] sm:text-[2.45rem] leading-none font-black tracking-tight tabular-nums flex items-center"
                aria-label="{totalGenerated.toLocaleString()}+ Generated Voices"
              >
                {#each generatedChars as ch, idx (generatedChars.length - idx)}
                  {#if ch === ','}
                    <span class="gv-odo-sep">,</span>
                  {:else}
                    <span class="gv-odo-col" aria-hidden="true">
                      <span
                        class="gv-odo-reel"
                        style="transform: translateY(-{Number(ch) * 10}%);"
                      >
                        {#each DIGIT_STRIP as d (d)}
                          <span class="gv-odo-digit">{d}</span>
                        {/each}
                      </span>
                    </span>
                  {/if}
                {/each}
                <span class="gv-hero-plus ml-0.5 text-2xl font-extrabold">+</span>
              </div>
              <span class="mt-2 text-[11px] font-bold uppercase tracking-[0.2em] text-white/90 gv-title">Generated Voices</span>
            </div>
          </div>

          <!-- Clean horizontal hairline divider -->
          <div class="gv-divider relative z-10 h-px w-full" aria-hidden="true"></div>

          <!-- BOTTOM-RIGHT: Online Users (oversized animated Users SVG in background bottom-left) -->
          <div class="relative z-10 flex w-full flex-col items-end text-right pt-6">
            <div class="gv-bg-watermark pointer-events-none absolute -bottom-5 -left-5 flex h-28 w-36 items-center justify-center" aria-hidden="true">
              <span class="gv-online-ring absolute h-24 w-24 rounded-full"></span>
              <span class="gv-online-ring-2 absolute h-24 w-24 rounded-full"></span>
              <svg class="gv-users-icon relative z-10 h-24 w-32" viewBox="0 0 64 44" fill="none">
                <circle cx="17" cy="18" r="5" stroke="currentColor" stroke-width="1.5" fill="currentColor" fill-opacity="0.1" opacity="0.72" />
                <path d="M8.5 34.5 C8.5 29.8 12.3 26 17 26 C19.5 26 21.8 27 23.3 28.7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" opacity="0.72" />
                <circle cx="47" cy="18" r="5" stroke="currentColor" stroke-width="1.5" fill="currentColor" fill-opacity="0.1" opacity="0.72" />
                <path d="M55.5 34.5 C55.5 29.8 51.7 26 47 26 C44.5 26 42.2 27 40.7 28.7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" opacity="0.72" />
                <circle cx="32" cy="14.5" r="6.5" stroke="currentColor" stroke-width="1.7" fill="currentColor" fill-opacity="0.14" />
                <path d="M20.5 35.5 C20.5 29.1 25.6 24 32 24 C38.4 24 43.5 29.1 43.5 35.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" fill="currentColor" fill-opacity="0.08" />
                <circle cx="41.5" cy="9.5" r="3" class="gv-online-dot-svg" />
              </svg>
            </div>

            <div class="relative z-10 flex flex-col items-end">
              <div
                class="gv-odometer gv-odometer-online font-mono text-[1.75rem] sm:text-[2.25rem] leading-none font-extrabold tracking-tight tabular-nums flex items-center"
                aria-label="{onlineUsers.toLocaleString()} Online Users"
              >
                {#each onlineChars as ch, idx (onlineChars.length - idx)}
                  {#if ch === ','}
                    <span class="gv-odo-sep gv-odo-sep-online">,</span>
                  {:else}
                    <span class="gv-odo-col" aria-hidden="true">
                      <span
                        class="gv-odo-reel gv-odo-reel-online"
                        style="transform: translateY(-{Number(ch) * 10}%);"
                      >
                        {#each DIGIT_STRIP as d (d)}
                          <span class="gv-odo-digit">{d}</span>
                        {/each}
                      </span>
                    </span>
                  {/if}
                {/each}
              </div>
              <span class="mt-2 text-[11px] font-bold uppercase tracking-[0.2em] text-rose-200/85 gv-stat-label">Online Users</span>
            </div>
          </div>
        </div>

        <!-- 2. For Social Media Also (NO outer card box; theme-matched icon tiles only) -->
        <div class="space-y-3 px-1">
          <p class="text-[10px] font-mono font-semibold uppercase tracking-[0.2em] text-rose-200">For Social Media Also</p>

          <div class="grid grid-cols-4 gap-2.5 sm:gap-3">
            <!-- YouTube -->
            <div class="social-icon-box rounded-[20px] text-red-400" title="YouTube" aria-label="YouTube">
              <svg class="relative z-10 h-8 w-8" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M23.5 6.2a3.02 3.02 0 0 0-2.12-2.14C19.5 3.55 12 3.55 12 3.55s-7.5 0-9.38.51A3.02 3.02 0 0 0 .5 6.2 31.3 31.3 0 0 0 0 12a31.3 31.3 0 0 0 .5 5.8 3.02 3.02 0 0 0 2.12 2.14c1.88.51 9.38.51 9.38.51s7.5 0 9.38-.51a3.02 3.02 0 0 0 2.12-2.14A31.3 31.3 0 0 0 24 12a31.3 31.3 0 0 0-.5-5.8zM9.6 15.6V8.4l6.2 3.6-6.2 3.6z"/>
              </svg>
            </div>

            <!-- TikTok -->
            <div class="social-icon-box rounded-[20px] text-zinc-100" title="TikTok" aria-label="TikTok">
              <svg class="relative z-10 h-8 w-8" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5.8 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1.84-.1z"/>
              </svg>
            </div>

            <!-- Facebook -->
            <div class="social-icon-box rounded-[20px] text-blue-400" title="Facebook" aria-label="Facebook">
              <svg class="relative z-10 h-8 w-8" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M24 12.07C24 5.41 18.63 0 12 0S0 5.4 0 12.07C0 18.1 4.39 23.1 10.13 24v-8.44H7.08v-3.49h3.04V9.41c0-3.02 1.8-4.7 4.54-4.7 1.31 0 2.68.24 2.68.24v2.97h-1.5c-1.5 0-1.96.93-1.96 1.89v2.26h3.32l-.53 3.5h-2.8V24C19.62 23.1 24 18.1 24 12.07z"/>
              </svg>
            </div>

            <!-- Threads -->
            <div class="social-icon-box rounded-[20px] text-zinc-100" title="Threads" aria-label="Threads">
              <svg class="relative z-10 h-8 w-8" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M19 12a7 7 0 1 0-2.6 5.45"/>
                <path d="M16.5 11.5v1a2.5 2.5 0 0 0 5 0v-.5a9.5 9.5 0 1 0-3.6 7.45"/>
                <circle cx="12" cy="12" r="3"/>
              </svg>
            </div>
          </div>
        </div>

        <!-- 3. TODAY'S DEAL: New rotating promo offer every day -->
        <DailyDealCard {theme} onClaim={onClaimOffer} />
      </aside>
    </div>
  </section>

  <!-- ══════════ VOICE LIBRARY (WITHOUT OFFER BANNER) ══════════ -->
  <VoiceShowcase
    {theme}
    showOffer={false}
    {selectedVoice}
    onUseVoice={(v) => {
      selectedLang = v.lang
      selectedRegion = v.variety || ''
      selectedVoice = v.id
      document.getElementById('step-generate')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }}
    onClaimOffer={onClaimOffer}
  />

  <!-- Compact Bottom Footer Bar -->
  <footer class="relative z-10 border-t px-4 py-6 {theme === 'light' ? 'border-zinc-900/10 bg-white/40 text-zinc-600' : 'border-white/[0.08] bg-black/70 text-zinc-500'}">
    <div class="mx-auto flex max-w-[1720px] flex-wrap items-center justify-between gap-3 text-xs sm:px-4 lg:px-12">
      <span>© {new Date().getFullYear()} Cheap Voices · TTS Studio</span>
      <div class="flex flex-wrap items-center gap-4">
        <button type="button" onclick={onBackHome} class="cursor-pointer transition-colors hover:text-rose-400">← Home</button>
        <button type="button" onclick={() => onOpenDocs('tts')} class="cursor-pointer transition-colors hover:text-rose-400">API Docs</button>
        <button type="button" onclick={onOpenContact} class="cursor-pointer transition-colors hover:text-rose-400">Contact</button>
      </div>
    </div>
  </footer>
</div>

<style>
  /* Animated header SVG equalizer & studio emblem (copied from Voice Library) */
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
</style>
