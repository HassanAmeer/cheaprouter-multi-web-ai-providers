<script lang="ts">
  import { onMount } from 'svelte'
  import {
    SPOKEN_TTS_LANGUAGES,
    SPOKEN_TTS_LANGUAGE_NAMES,
    SPOKEN_TTS_REGION_NAMES,
    SPOKEN_TTS_NATIVE_VOICES,
    SPOKEN_TTS_SAMPLE_TEXTS,
    SPOKEN_TTS_STREAM_CHUNK_OPTIONS,
  } from './lib/spokenTtsCatalog'

  interface ClonedVoiceItem {
    id: string
    name: string
    lang: string
    audioUrl: string
    blob?: Blob
    createdAt: string
  }

  // ── Theme Toggle (Dark Crimson Obsidian <-> Light Pearl Rose) ───
  let theme = $state<'dark' | 'light'>('dark')

  function toggleTheme() {
    theme = theme === 'dark' ? 'light' : 'dark'
    try { localStorage.setItem('spoken_tts_theme', theme) } catch {}
  }

  // ── Studio State ────────────────────────────────────────────────
  let selectedLang = $state('ur')
  let selectedRegion = $state('')
  let selectedVoice = $state('ur')
  let text = $state(SPOKEN_TTS_SAMPLE_TEXTS.ur)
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
  let cloneLang = $state('ur')
  let cloneFile = $state<File | null>(null)
  let clonePreviewUrl = $state('')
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

  const MAX_RECORD_SEC = 10
  let maxRecordSec = $state<5 | 10>(10)

  // ── Live Usage Counters (persisted locally + ticks up on actions) ─
  let totalCloned = $state(12840)
  let totalGenerated = $state(84920)

  function bumpCounter(kind: 'clone' | 'generate') {
    if (kind === 'clone') {
      totalCloned += 1
      try { localStorage.setItem('spoken_tts_cloned', String(totalCloned)) } catch {}
    } else {
      totalGenerated += 1
      try { localStorage.setItem('spoken_tts_generated', String(totalGenerated)) } catch {}
    }
  }

  $effect(() => {
    if (audioEl) audioEl.playbackRate = speed
  })

  const wordCount = $derived(text.trim() ? text.trim().split(/\s+/).length : 0)
  const estTokens = $derived(Math.ceil(text.length / 4))
  const effectiveVoice = $derived(customVoiceId.trim() || selectedVoice)

  const availableRegions = $derived.by(() => {
    const set = new Set<string>()
    for (const v of SPOKEN_TTS_NATIVE_VOICES) {
      if (v.lang === selectedLang && v.variety) set.add(v.variety)
    }
    return Array.from(set)
  })

  const filteredVoices = $derived.by(() =>
    SPOKEN_TTS_NATIVE_VOICES.filter((v) => {
      if (v.lang !== selectedLang) return false
      if (selectedRegion && v.variety !== selectedRegion) return false
      return true
    }),
  )

  const selectedVoiceLabel = $derived.by(() => {
    const native = SPOKEN_TTS_NATIVE_VOICES.find((v) => v.id === selectedVoice)
    if (native) return native.label
    const cl = clones.find((c) => c.id === selectedVoice || `clone:${c.name}` === selectedVoice)
    if (cl) return `${cl.name} (Clone)`
    return selectedVoice || 'Select Voice'
  })

  function pickLang(lg: string) {
    selectedLang = lg
    selectedRegion = ''
    const first = SPOKEN_TTS_NATIVE_VOICES.find((v) => v.lang === lg)
    selectedVoice = first?.id || lg
    const sample = SPOKEN_TTS_SAMPLE_TEXTS[lg]
    if (sample) text = sample
    openDropdown = null
  }

  function pickRegion(reg: string) {
    selectedRegion = reg
    const match = SPOKEN_TTS_NATIVE_VOICES.find((v) => v.lang === selectedLang && (!reg || v.variety === reg))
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
        throw new Error(body?.error?.message || `TTS server unavailable (HTTP ${res.status}). Start the Go backend connected to spoken-tts-25.`)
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
        throw new Error(err?.error?.message || `Live stream unavailable (HTTP ${res.status}). Start the Go backend connected to spoken-tts-25.`)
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
  function setCloneFile(f: File | null) {
    if (clonePreviewUrl) {
      URL.revokeObjectURL(clonePreviewUrl)
      clonePreviewUrl = ''
    }
    cloneFile = f
    if (f) clonePreviewUrl = URL.createObjectURL(f)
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
        cloneRecording = false
        const blob = new Blob(recChunks, { type: rec.mimeType || 'audio/webm' })
        const file = new File([blob], `voice-sample-${Date.now()}.webm`, { type: blob.type })
        setCloneFile(file)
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

  onMount(() => {
    try {
      const savedTheme = localStorage.getItem('spoken_tts_theme')
      if (savedTheme === 'light' || savedTheme === 'dark') theme = savedTheme
      const c = Number(localStorage.getItem('spoken_tts_cloned') || 0)
      const g = Number(localStorage.getItem('spoken_tts_generated') || 0)
      if (c > totalCloned) totalCloned = c
      if (g > totalGenerated) totalGenerated = g
    } catch {}
    void loadRemoteClones()
    const tick = setInterval(() => {
      totalGenerated += 1
      try { localStorage.setItem('spoken_tts_generated', String(totalGenerated)) } catch {}
    }, 2000)
    return () => clearInterval(tick)
  })

  const features = [
    { title: '25+ Languages', desc: 'Native Urdu, English, Hindi, Arabic, Persian, Turkish, Spanish, Chinese, and more with regional accents.' },
    { title: '10s Voice Cloning', desc: 'Record straight from your mic or upload any clean sample to create your own reusable cloned voice instantly.' },
    { title: 'Real-Time Streaming', desc: 'Chunk-by-chunk NDJSON PCM audio streaming starts playing within milliseconds before generation finishes.' },
    { title: '100% Free & Unlimited', desc: 'Zero per-character billing, zero subscription walls, and free lossless WAV downloads for every clip.' },
    { title: 'Full Control', desc: 'Tune Male/Female voices, regional accents, temperature, speed, sentence pause, and paragraph pause.' },
    { title: 'Creator Ready', desc: 'Built for YouTube narration, Facebook reels, TikTok voiceovers, Threads audio clips, and podcasts.' },
  ]
</script>

<div class="tts-gradient-page min-h-screen text-rose-50" data-theme={theme}>
  <!-- ══════════ FULL-BLEED HERO + SEAMLESS NAVBAR (Zoes Style) ══════════ -->
  <section id="top" class="tts-hero w-full">
    <div class="tts-hero-grid" aria-hidden="true"></div>
    <div class="tts-hero-glow" aria-hidden="true"></div>

    <!-- Seamless Floating Navbar (zero separate bar, blends straight into hero gradient) -->
    <header class="absolute top-0 inset-x-0 z-20 w-full bg-transparent">
      <div class="mx-auto flex max-w-7xl items-center justify-between gap-4 px-6 py-5">
        <a href="#top" class="flex items-center gap-2.5 text-base font-bold tracking-tight text-white">
          <span class="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-500/20 border border-rose-400/35 text-rose-300">
            <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
              <path d="M4 12v0M8 8v8M12 4v16M16 8v8M20 12v0" />
            </svg>
          </span>
          <span>Spoken<span class="text-rose-400">TTS</span></span>
        </a>
        <nav class="hidden items-center gap-7 text-sm font-medium text-white/75 md:flex">
          <a href="#studio" class="hover:text-rose-300 transition-colors">Studio</a>
          <a href="#cloning" class="hover:text-rose-300 transition-colors">Voice Cloning</a>
          <a href="#features" class="hover:text-rose-300 transition-colors">Features</a>
          <a href="#creators" class="hover:text-rose-300 transition-colors">Creators</a>
        </nav>
        <div class="flex items-center gap-2.5">
          <button
            type="button"
            onclick={toggleTheme}
            aria-label="Toggle light and dark theme"
            class="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md hover:border-rose-300/60 hover:bg-rose-500/20 cursor-pointer transition-all"
          >
            {#if theme === 'dark'}
              <svg class="h-3.5 w-3.5 text-rose-200" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="4"></circle>
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path>
              </svg>
              <span>Light</span>
            {:else}
              <svg class="h-3.5 w-3.5 text-rose-200" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
              </svg>
              <span>Dark</span>
            {/if}
          </button>
          <a
            href="#studio"
            class="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-4 py-1.5 text-xs font-semibold text-white backdrop-blur-sm hover:border-rose-300/50 hover:bg-rose-500/15 transition-colors"
          >
            <span class="h-1.5 w-1.5 rounded-full bg-rose-400"></span>
            <span>100% Free</span>
          </a>
        </div>
      </div>
    </header>

    <!-- Floating Centered Headline Above Artwork Horizon -->
    <div class="relative z-10 mx-auto max-w-4xl px-5 pt-24 pb-6 text-center sm:pt-28 sm:pb-8">
      <h1 class="text-4xl font-extrabold tracking-tight text-white sm:text-6xl md:text-[64px] leading-[1.06] drop-shadow-[0_6px_28px_rgba(0,0,0,0.65)]">
        Your voices.
        <span class="block relative mx-auto w-fit bg-gradient-to-r from-rose-300 via-red-200 to-rose-400 bg-clip-text text-transparent pb-1.5">
          One studio.
          <svg class="absolute -bottom-0.5 left-0 w-full h-3 text-rose-400/80" viewBox="0 0 320 14" fill="none" preserveAspectRatio="none">
            <path d="M3 10.5C88 2.5 232 2.5 317 9.5" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" />
          </svg>
        </span>
      </h1>

      <p class="mx-auto mt-3.5 max-w-xl text-sm text-rose-50/80 sm:text-base leading-relaxed drop-shadow-[0_2px_14px_rgba(0,0,0,0.7)]">
        Generate lifelike speech, stream live audio, and clone any voice in 10 seconds — 100% free.
      </p>

      <div class="mt-5 flex flex-wrap items-center justify-center gap-3">
        <a
          href="#studio"
          class="inline-flex items-center gap-2 rounded-full bg-rose-400 px-6 py-2.5 text-xs sm:text-sm font-bold text-[#1a0508] shadow-[0_8px_30px_rgba(225,29,72,0.45)] hover:bg-rose-300 transition-colors"
        >
          <span>Start Generating Free</span>
        </a>
        <a
          href="#cloning"
          class="inline-flex items-center gap-2 rounded-full border border-white/20 bg-black/40 px-6 py-2.5 text-xs sm:text-sm font-semibold text-white backdrop-blur-md hover:border-rose-300/60 hover:bg-black/60 transition-colors"
        >
          <span class="text-rose-300">▸</span>
          <span>Clone a Voice</span>
        </a>
      </div>
    </div>

    <!-- Full-Width Uncropped 16:9 Artwork Blending Seamlessly Into Top & Bottom -->
    <div class="tts-hero-artwork">
      <img
        src={theme === 'light' ? '/hero-tts-light.jpg' : '/hero-tts.jpg?v=dark2'}
        alt="SpokenTTS AI voice streaming and cloning studio"
        width="1024"
        height="576"
        loading="eager"
      />
      <div class="tts-hero-red-tint" aria-hidden="true"></div>
      <div class="tts-hero-artwork-fade" aria-hidden="true"></div>
    </div>
  </section>

  <!-- ══════════ FULL-WIDTH LOWER CANVAS WITH CONTINUOUS AMBIENT PARTICLES ══════════ -->
  <div class="lower-themed-surface relative w-full overflow-hidden">
    <!-- Plush velvet / micro-felt fiber layer matching the mascot table surface -->
    <div class="plush-felt-layer pointer-events-none absolute inset-0 z-0" aria-hidden="true"></div>
    <!-- Seamless top gradient bridge so hero bottom melts smoothly into felt canvas -->
    <div class="plush-seam-fade pointer-events-none absolute inset-x-0 top-0 z-0 h-44 sm:h-56" aria-hidden="true"></div>
    <!-- Full-section drifting ambient particles spanning 100% width down to footer -->
    <div class="pointer-events-none absolute inset-0 z-0" aria-hidden="true">
      {#each [
        { l: '3%', t: '3%', s: 'h-1 w-1', c: 'bg-zinc-200', d: '7.4s', dl: '0s', dr: '14px', o: '0.48' },
        { l: '8%', t: '9%', s: 'h-1.5 w-1.5 blur-[1px]', c: 'bg-zinc-300', d: '9.2s', dl: '1.1s', dr: '-12px', o: '0.38' },
        { l: '14%', t: '5%', s: 'h-1 w-1', c: 'bg-zinc-100', d: '8.0s', dl: '2.3s', dr: '11px', o: '0.44' },
        { l: '21%', t: '12%', s: 'h-2 w-2 blur-[1px]', c: 'bg-zinc-300', d: '10.6s', dl: '0.5s', dr: '-16px', o: '0.30' },
        { l: '29%', t: '6%', s: 'h-1 w-1', c: 'bg-zinc-200', d: '7.6s', dl: '1.8s', dr: '13px', o: '0.45' },
        { l: '36%', t: '14%', s: 'h-1.5 w-1.5', c: 'bg-zinc-400', d: '9.8s', dl: '2.9s', dr: '-10px', o: '0.36' },
        { l: '44%', t: '4%', s: 'h-1 w-1', c: 'bg-zinc-100', d: '8.3s', dl: '0.3s', dr: '15px', o: '0.42' },
        { l: '51%', t: '10%', s: 'h-2 w-2 blur-[1px]', c: 'bg-zinc-200', d: '9.5s', dl: '1.6s', dr: '-14px', o: '0.28' },
        { l: '58%', t: '6%', s: 'h-1 w-1', c: 'bg-zinc-300', d: '7.9s', dl: '3.1s', dr: '12px', o: '0.44' },
        { l: '65%', t: '13%', s: 'h-1.5 w-1.5', c: 'bg-zinc-100', d: '8.8s', dl: '0.8s', dr: '-13px', o: '0.38' },
        { l: '73%', t: '4%', s: 'h-1 w-1', c: 'bg-zinc-200', d: '7.5s', dl: '2.4s', dr: '16px', o: '0.46' },
        { l: '80%', t: '11%', s: 'h-1.5 w-1.5 blur-[1px]', c: 'bg-zinc-300', d: '10.1s', dl: '1.3s', dr: '-11px', o: '0.34' },
        { l: '88%', t: '6%', s: 'h-1 w-1', c: 'bg-zinc-100', d: '8.4s', dl: '0.6s', dr: '14px', o: '0.45' },
        { l: '95%', t: '10%', s: 'h-2 w-2 blur-[1px]', c: 'bg-zinc-400', d: '9.6s', dl: '2.7s', dr: '-12px', o: '0.30' },
        { l: '5%', t: '21%', s: 'h-1.5 w-1.5', c: 'bg-zinc-200', d: '10.2s', dl: '1.4s', dr: '15px', o: '0.36' },
        { l: '17%', t: '24%', s: 'h-1 w-1', c: 'bg-zinc-300', d: '8.1s', dl: '2.8s', dr: '-12px', o: '0.44' },
        { l: '26%', t: '20%', s: 'h-1 w-1', c: 'bg-zinc-100', d: '9.0s', dl: '0.2s', dr: '10px', o: '0.40' },
        { l: '39%', t: '25%', s: 'h-1.5 w-1.5 blur-[1px]', c: 'bg-zinc-300', d: '10.8s', dl: '1.9s', dr: '-14px', o: '0.32' },
        { l: '50%', t: '22%', s: 'h-1 w-1', c: 'bg-zinc-200', d: '7.7s', dl: '2.5s', dr: '12px', o: '0.42' },
        { l: '62%', t: '26%', s: 'h-1.5 w-1.5', c: 'bg-zinc-400', d: '9.4s', dl: '0.9s', dr: '-15px', o: '0.34' },
        { l: '71%', t: '21%', s: 'h-1 w-1', c: 'bg-zinc-100', d: '8.2s', dl: '3.3s', dr: '13px', o: '0.44' },
        { l: '83%', t: '25%', s: 'h-2 w-2 blur-[1px]', c: 'bg-zinc-200', d: '10.4s', dl: '1.2s', dr: '-11px', o: '0.28' },
        { l: '92%', t: '22%', s: 'h-1 w-1', c: 'bg-zinc-300', d: '7.8s', dl: '0.4s', dr: '14px', o: '0.40' },
        { l: '7%', t: '36%', s: 'h-1 w-1', c: 'bg-zinc-100', d: '8.6s', dl: '1.7s', dr: '-12px', o: '0.42' },
        { l: '15%', t: '40%', s: 'h-1.5 w-1.5 blur-[1px]', c: 'bg-zinc-300', d: '10.9s', dl: '0.6s', dr: '16px', o: '0.30' },
        { l: '24%', t: '34%', s: 'h-1 w-1', c: 'bg-zinc-200', d: '7.9s', dl: '2.1s', dr: '-10px', o: '0.40' },
        { l: '34%', t: '38%', s: 'h-1.5 w-1.5', c: 'bg-zinc-400', d: '9.3s', dl: '1.0s', dr: '13px', o: '0.32' },
        { l: '47%', t: '35%', s: 'h-1 w-1', c: 'bg-zinc-100', d: '8.4s', dl: '2.6s', dr: '-14px', o: '0.42' },
        { l: '56%', t: '41%', s: 'h-2 w-2 blur-[1px]', c: 'bg-zinc-300', d: '11.0s', dl: '0.3s', dr: '11px', o: '0.26' },
        { l: '67%', t: '36%', s: 'h-1 w-1', c: 'bg-zinc-200', d: '7.5s', dl: '1.8s', dr: '-13px', o: '0.40' },
        { l: '76%', t: '39%', s: 'h-1.5 w-1.5', c: 'bg-zinc-300', d: '9.1s', dl: '3.0s', dr: '12px', o: '0.34' },
        { l: '86%', t: '35%', s: 'h-1 w-1', c: 'bg-zinc-100', d: '8.3s', dl: '0.9s', dr: '-15px', o: '0.42' },
        { l: '96%', t: '41%', s: 'h-1.5 w-1.5 blur-[1px]', c: 'bg-zinc-400', d: '10.0s', dl: '2.2s', dr: '10px', o: '0.30' },
        { l: '4%', t: '52%', s: 'h-1.5 w-1.5', c: 'bg-zinc-200', d: '9.7s', dl: '1.5s', dr: '14px', o: '0.34' },
        { l: '13%', t: '56%', s: 'h-1 w-1', c: 'bg-zinc-300', d: '8.2s', dl: '0.5s', dr: '-11px', o: '0.38' },
        { l: '22%', t: '51%', s: 'h-2 w-2 blur-[1px]', c: 'bg-zinc-200', d: '10.5s', dl: '2.9s', dr: '13px', o: '0.26' },
        { l: '32%', t: '57%', s: 'h-1 w-1', c: 'bg-zinc-100', d: '7.8s', dl: '1.2s', dr: '-14px', o: '0.38' },
        { l: '42%', t: '50%', s: 'h-1.5 w-1.5', c: 'bg-zinc-400', d: '9.6s', dl: '2.0s', dr: '12px', o: '0.30' },
        { l: '53%', t: '55%', s: 'h-1 w-1', c: 'bg-zinc-200', d: '8.5s', dl: '0.7s', dr: '-10px', o: '0.38' },
        { l: '63%', t: '52%', s: 'h-1.5 w-1.5 blur-[1px]', c: 'bg-zinc-300', d: '10.3s', dl: '1.6s', dr: '15px', o: '0.28' },
        { l: '74%', t: '57%', s: 'h-1 w-1', c: 'bg-zinc-100', d: '7.6s', dl: '2.4s', dr: '-12px', o: '0.38' },
        { l: '84%', t: '51%', s: 'h-1.5 w-1.5', c: 'bg-zinc-300', d: '9.2s', dl: '0.4s', dr: '11px', o: '0.32' },
        { l: '94%', t: '56%', s: 'h-1 w-1', c: 'bg-zinc-200', d: '8.0s', dl: '1.9s', dr: '-13px', o: '0.38' },
        { l: '9%', t: '69%', s: 'h-1 w-1', c: 'bg-zinc-200', d: '8.7s', dl: '0.8s', dr: '13px', o: '0.34' },
        { l: '19%', t: '73%', s: 'h-1.5 w-1.5 blur-[1px]', c: 'bg-zinc-300', d: '10.1s', dl: '2.2s', dr: '-12px', o: '0.26' },
        { l: '30%', t: '68%', s: 'h-1 w-1', c: 'bg-zinc-100', d: '7.9s', dl: '1.3s', dr: '11px', o: '0.36' },
        { l: '41%', t: '74%', s: 'h-1.5 w-1.5', c: 'bg-zinc-400', d: '9.5s', dl: '2.8s', dr: '-15px', o: '0.28' },
        { l: '51%', t: '69%', s: 'h-1 w-1', c: 'bg-zinc-200', d: '8.3s', dl: '0.3s', dr: '14px', o: '0.34' },
        { l: '61%', t: '75%', s: 'h-2 w-2 blur-[1px]', c: 'bg-zinc-300', d: '11.2s', dl: '1.7s', dr: '-10px', o: '0.24' },
        { l: '70%', t: '70%', s: 'h-1 w-1', c: 'bg-zinc-100', d: '8.6s', dl: '2.6s', dr: '12px', o: '0.36' },
        { l: '81%', t: '74%', s: 'h-1.5 w-1.5', c: 'bg-zinc-300', d: '9.0s', dl: '0.5s', dr: '-13px', o: '0.28' },
        { l: '91%', t: '68%', s: 'h-1 w-1', c: 'bg-zinc-200', d: '7.7s', dl: '1.4s', dr: '10px', o: '0.34' },
        { l: '6%', t: '84%', s: 'h-1.5 w-1.5 blur-[1px]', c: 'bg-zinc-300', d: '10.4s', dl: '1.0s', dr: '12px', o: '0.24' },
        { l: '18%', t: '89%', s: 'h-1 w-1', c: 'bg-zinc-200', d: '8.9s', dl: '2.3s', dr: '-11px', o: '0.30' },
        { l: '28%', t: '83%', s: 'h-1 w-1', c: 'bg-zinc-100', d: '9.4s', dl: '0.6s', dr: '13px', o: '0.28' },
        { l: '40%', t: '90%', s: 'h-1.5 w-1.5', c: 'bg-zinc-400', d: '8.2s', dl: '1.8s', dr: '-14px', o: '0.24' },
        { l: '54%', t: '86%', s: 'h-2 w-2 blur-[1px]', c: 'bg-zinc-200', d: '10.8s', dl: '2.5s', dr: '10px', o: '0.22' },
        { l: '66%', t: '91%', s: 'h-1 w-1', c: 'bg-zinc-300', d: '7.8s', dl: '0.9s', dr: '-12px', o: '0.28' },
        { l: '78%', t: '85%', s: 'h-1.5 w-1.5', c: 'bg-zinc-200', d: '9.6s', dl: '1.5s', dr: '14px', o: '0.26' },
        { l: '89%', t: '92%', s: 'h-1 w-1', c: 'bg-zinc-300', d: '8.4s', dl: '2.1s', dr: '-11px', o: '0.26' },
      ] as pt, idx (idx)}
        <span
          class="ambient-particle {pt.s} {pt.c}"
          style="left: {pt.l}; top: {pt.t}; --p-dur: {pt.d}; --p-delay: {pt.dl}; --p-drift: {pt.dr}; --p-opacity: {pt.o};"
        ></span>
      {/each}
    </div>

  <!-- ══════════ 3-STEP WORKFLOW (LEFT) + VISUAL GLASS CARDS (RIGHT) ══════════ -->
  <section id="studio" class="relative z-10 mx-auto w-full max-w-[1720px] px-6 sm:px-10 lg:px-16 pt-24 pb-24 sm:pt-32 sm:pb-28">
    <!-- Subtle ambient crimson rim spotlights echoing the hero table glow -->
    <div class="pointer-events-none absolute -left-24 top-28 h-[420px] w-[420px] rounded-full bg-rose-700/15 blur-[130px]" aria-hidden="true"></div>
    <div class="pointer-events-none absolute -right-20 top-48 h-[380px] w-[380px] rounded-full bg-red-600/15 blur-[130px]" aria-hidden="true"></div>

    <div class="relative z-10 mb-16 sm:mb-20 flex flex-wrap items-end justify-between gap-6">
      <div>
        <div class="inline-flex items-center gap-2 rounded-full border border-rose-400/25 bg-rose-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-rose-200">
          <span class="h-1.5 w-1.5 rounded-full bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.9)]"></span>
          <span>Guided Studio Workflow</span>
        </div>
        <h2 class="heading-metallic mt-3 text-3xl font-bold tracking-[-0.03em] sm:text-5xl">Choose, Clone &amp; Generate Speech</h2>
        <p class="mt-2.5 max-w-3xl text-sm text-zinc-300/85">Clone voices like Obama, Elon Musk &amp; Iron Man, choose your language or voice path, stream live, and download WAV files anytime.</p>
      </div>
      <div class="inline-flex items-center gap-2 rounded-full border border-rose-300/25 bg-rose-950/40 px-4 py-1.5 font-mono text-xs text-rose-100 backdrop-blur-md shadow-[0_0_24px_rgba(225,29,72,0.16)]">
        <span class="h-1.5 w-1.5 rounded-full bg-rose-400 animate-pulse"></span>
        <span>Free · $0.00 · Unlimited WAV</span>
      </div>
    </div>

    <div class="relative z-10 grid grid-cols-1 gap-16 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px] lg:items-start lg:gap-20 xl:gap-28 2xl:gap-36">
      <!-- ── LEFT COLUMN: Connected 3-Step Workflow ── -->
      <div class="relative min-w-0">
        <!-- ── STEP 1: Choose or Record Voice ── -->
        <div id="cloning" class="relative grid grid-cols-1 gap-5 pb-20 md:grid-cols-[56px_1fr] md:gap-10">
          <!-- Left Node Column -->
          <div class="flex items-center gap-3 md:flex-col md:items-center">
            <div class="step-node-badge relative z-10 flex h-12 w-12 shrink-0 items-center justify-center rounded-full font-mono text-sm font-bold text-zinc-100">
              <span>01</span>
            </div>
            <div class="hidden step-node-line md:block" aria-hidden="true"></div>
            <span class="text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-200 md:hidden">Step 01 · Choose Voice</span>
          </div>

        <div class="studio-step-glass rounded-3xl p-6 sm:p-8 space-y-5">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div class="flex items-center gap-2.5">
                <span class="hidden md:inline rounded-md border border-rose-400/25 bg-rose-500/10 px-2 py-0.5 text-[10px] font-mono font-semibold uppercase tracking-[0.16em] text-rose-200">Step 01</span>
                <h3 class="text-lg font-semibold tracking-tight text-white">Choose or Record Voice</h3>
                <span class="rounded-full border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-zinc-400">Optional</span>
              </div>
              <p class="mt-1 text-xs text-zinc-400">Upload an MP3/WAV clip or record your voice for cloning.</p>
            </div>
            <!-- 5s / 10s Quality Toggle -->
            <div class="inline-flex rounded-xl border border-white/10 bg-black/45 p-1 text-[11px]">
              <button
                type="button"
                onclick={() => (maxRecordSec = 5)}
                class="rounded-lg px-2.5 py-1 font-medium cursor-pointer transition-colors {maxRecordSec === 5 ? 'bg-white/15 text-white' : 'text-zinc-400 hover:text-white'}"
              >
                5s Normal
              </button>
              <button
                type="button"
                onclick={() => (maxRecordSec = 10)}
                class="rounded-lg px-2.5 py-1 font-medium cursor-pointer transition-colors {maxRecordSec === 10 ? 'bg-white/15 text-white' : 'text-zinc-400 hover:text-white'}"
              >
                10s Best
              </button>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onclick={() => void toggleCloneRecord()}
              class="flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold cursor-pointer transition-colors {cloneRecording ? 'border-red-500/60 bg-red-500/20 text-red-200' : 'border-white/20 bg-white/[0.08] text-zinc-200 hover:bg-white/15'}"
            >
              <span class="h-2 w-2 rounded-full {cloneRecording ? 'bg-red-400 animate-pulse' : 'bg-zinc-300'}"></span>
              <span>{cloneRecording ? `Stop (${cloneRecordSec.toFixed(1)}s / ${maxRecordSec}s)` : `Record Mic (max ${maxRecordSec}s)`}</span>
            </button>

            <label class="studio-input rounded-xl px-4 py-2.5 text-xs font-medium text-zinc-200 hover:text-white cursor-pointer">
              <span>{cloneFile ? 'Change Audio File' : 'Upload MP3 / WAV'}</span>
              <input type="file" accept="audio/*,.wav,.mp3,.m4a,.ogg,.webm,.flac" class="hidden" onchange={(e) => {
                const fs = (e.currentTarget as HTMLInputElement).files
                setCloneFile(fs && fs[0] ? fs[0] : null)
              }} />
            </label>
          </div>

          {#if cloneRecording}
            <div class="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
              <div class="h-full bg-gradient-to-r from-zinc-400 to-zinc-100 transition-all" style="width: {Math.min(100, (cloneRecordSec / maxRecordSec) * 100)}%"></div>
            </div>
          {/if}

          {#if clonePreviewUrl}
            <div class="studio-subcard rounded-xl p-3 space-y-2">
              <div class="flex items-center justify-between text-xs text-zinc-300">
                <span class="truncate font-mono">{cloneFile?.name || 'Recorded sample'}</span>
                <button type="button" onclick={() => setCloneFile(null)} class="text-zinc-200 hover:underline cursor-pointer">Remove</button>
              </div>
              <audio controls src={clonePreviewUrl} class="w-full h-9"></audio>
            </div>
          {/if}
        </div>
      </div>

      <!-- ── STEP 2: Save Voice Clone (Optional) ── -->
      <div class="relative grid grid-cols-1 gap-4 pb-16 md:grid-cols-[52px_1fr] md:gap-8">
        <!-- Left Node Column -->
        <div class="flex items-center gap-3 md:flex-col md:items-center">
          <div class="step-node-badge relative z-10 flex h-12 w-12 shrink-0 items-center justify-center rounded-full font-mono text-sm font-bold text-zinc-100">
            <span>02</span>
          </div>
          <div class="hidden step-node-line md:block" aria-hidden="true"></div>
          <span class="text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-200 md:hidden">Step 02 · Clone Voice</span>
        </div>

        <div class="studio-step-glass rounded-3xl p-6 sm:p-8 space-y-5">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div class="flex items-center gap-2.5">
                <span class="hidden md:inline rounded-md border border-rose-400/25 bg-rose-500/10 px-2 py-0.5 text-[10px] font-mono font-semibold uppercase tracking-[0.16em] text-rose-200">Step 02</span>
                <h3 class="text-lg font-semibold tracking-tight text-white">Save Voice Clone</h3>
                <span class="rounded-full border border-white/[0.1] bg-white/[0.04] px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-zinc-300">Optional</span>
              </div>
              <p class="mt-1 text-xs text-zinc-400">Clone voices like Obama, Elon Musk &amp; more — name your sample to reuse it anytime, or skip straight to Step 03.</p>
            </div>
            <span class="rounded-full border border-white/[0.06] bg-black/35 px-2.5 py-1 font-mono text-[11px] text-zinc-400">{clones.length} saved</span>
          </div>

          <div class="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <label class="space-y-1">
              <span class="block text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">Voice Name *</span>
              <input
                type="text"
                bind:value={cloneName}
                placeholder="e.g. my-studio-voice"
                class="studio-input w-full rounded-xl px-3.5 py-2.5 text-sm font-mono text-white placeholder:text-zinc-600"
              />
            </label>

            <div class="relative space-y-1">
              <span class="block text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">Language</span>
              <button
                type="button"
                onclick={() => (openDropdown = openDropdown === 'cloneLang' ? null : 'cloneLang')}
                class="studio-input flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm text-white cursor-pointer"
              >
                <span>{SPOKEN_TTS_LANGUAGE_NAMES[cloneLang] || cloneLang} - <span class="font-mono text-zinc-400">{cloneLang}</span></span>
                <span class="text-zinc-400 text-xs">▾</span>
              </button>
              {#if openDropdown === 'cloneLang'}
                <div class="custom-scroll studio-popover absolute left-0 right-0 z-40 mt-1.5 max-h-48 overflow-y-auto rounded-xl p-1.5">
                  {#each SPOKEN_TTS_LANGUAGES as lg (lg)}
                    <button type="button" onclick={() => { cloneLang = lg; openDropdown = null }} class="flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-left text-xs cursor-pointer {cloneLang === lg ? 'bg-white/15 text-white font-semibold' : 'text-zinc-300 hover:bg-white/5'}">
                      <span>{SPOKEN_TTS_LANGUAGE_NAMES[lg] || lg} - {lg}</span>
                    </button>
                  {/each}
                </div>
              {/if}
            </div>

            <button
              type="button"
              onclick={() => void saveClone()}
              disabled={cloneSaving}
              class="btn-crimson h-[42px] rounded-xl px-5 text-xs font-semibold text-white disabled:opacity-45 cursor-pointer"
            >
              {cloneSaving ? 'Cloning…' : 'Save Clone (Free)'}
            </button>
          </div>

          {#if cloneError}<div class="text-xs text-red-300">{cloneError}</div>{/if}
          {#if cloneNotice}<div class="text-xs text-zinc-200">{cloneNotice}</div>{/if}

          {#if clones.length > 0}
            <div class="custom-scroll max-h-56 overflow-y-auto divide-y divide-white/[0.06] rounded-2xl border border-white/[0.07] bg-black/30">
              {#each clones as cl (cl.id)}
                <div class="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                  <div class="min-w-0">
                    <div class="truncate font-mono text-sm font-medium text-white">{cl.name}</div>
                    <div class="text-[11px] text-zinc-500">{SPOKEN_TTS_LANGUAGE_NAMES[cl.lang] || cl.lang} · {cl.createdAt}</div>
                  </div>
                  <div class="flex items-center gap-1.5">
                    <button type="button" onclick={() => playClone(cl)} class="rounded-lg border border-white/15 bg-white/[0.08] px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-white/15 cursor-pointer">
                      {playingCloneId === cl.id ? 'Stop' : 'Play'}
                    </button>
                    <button type="button" onclick={() => { selectedVoice = cl.id; document.getElementById('step-generate')?.scrollIntoView({ behavior: 'smooth' }) }} class="rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-white/10 cursor-pointer">
                      Use in Step 3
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

      <!-- ── STEP 3: Generate Speech & Live Streaming ── -->
      <div id="step-generate" class="relative grid grid-cols-1 gap-4 md:grid-cols-[52px_1fr] md:gap-8">
        <!-- Left Node Column -->
        <div class="flex items-center gap-3 md:flex-col md:items-center">
          <div class="step-node-badge relative z-10 flex h-12 w-12 shrink-0 items-center justify-center rounded-full font-mono text-sm font-bold text-zinc-100">
            <span>03</span>
          </div>
          <span class="text-[11px] font-semibold uppercase tracking-[0.16em] text-zinc-200 md:hidden">Step 03 · Generate Speech</span>
        </div>

        <div class="studio-step-glass rounded-3xl p-6 sm:p-8 space-y-6">
          <div>
            <div class="flex items-center gap-2.5">
              <span class="hidden md:inline rounded-md border border-rose-400/25 bg-rose-500/10 px-2 py-0.5 text-[10px] font-mono font-semibold uppercase tracking-[0.16em] text-rose-200">Step 03</span>
              <h3 class="text-lg font-semibold tracking-tight text-white">Generate Speech &amp; Live Stream</h3>
            </div>
            <p class="mt-1.5 text-xs text-zinc-400">Use your cloned voice or any built-in language &amp; accent — powered by <code class="font-mono text-rose-200">spoken-tts-25</code>.</p>
          </div>

          <!-- Row 1: Language / Region / Voice -->
          <div class="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <!-- Language -->
            <div class="relative space-y-1.5">
              <span class="block text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">Language</span>
              <button
                type="button"
                onclick={() => (openDropdown = openDropdown === 'lang' ? null : 'lang')}
                class="studio-input flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm text-white cursor-pointer"
              >
                <span class="truncate">{SPOKEN_TTS_LANGUAGE_NAMES[selectedLang] || selectedLang} - <span class="font-mono text-zinc-400">{selectedLang}</span></span>
                <span class="text-zinc-400 text-xs">▾</span>
              </button>
              {#if openDropdown === 'lang'}
                <div class="custom-scroll studio-popover absolute left-0 right-0 z-40 mt-1.5 max-h-60 overflow-y-auto rounded-xl p-1.5">
                  {#each SPOKEN_TTS_LANGUAGES as lg (lg)}
                    <button
                      type="button"
                      onclick={() => pickLang(lg)}
                      class="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs cursor-pointer transition-colors {selectedLang === lg ? 'bg-white/15 text-white font-semibold' : 'text-zinc-300 hover:bg-white/5'}"
                    >
                      <span>{SPOKEN_TTS_LANGUAGE_NAMES[lg] || lg} - <span class="font-mono text-zinc-400">{lg}</span></span>
                      {#if selectedLang === lg}<span class="text-zinc-200">✓</span>{/if}
                    </button>
                  {/each}
                </div>
              {/if}
            </div>

            <!-- Region / Accent -->
            <div class="relative space-y-1.5">
              <span class="block text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">Region / Accent</span>
              <button
                type="button"
                disabled={availableRegions.length === 0}
                onclick={() => (openDropdown = openDropdown === 'region' ? null : 'region')}
                class="studio-input flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm text-white disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                <span class="truncate">{availableRegions.length === 0 ? 'Default' : selectedRegion ? (SPOKEN_TTS_REGION_NAMES[selectedRegion] || selectedRegion) : 'All regions'}</span>
                <span class="text-zinc-400 text-xs">▾</span>
              </button>
              {#if openDropdown === 'region' && availableRegions.length > 0}
                <div class="custom-scroll studio-popover absolute left-0 right-0 z-40 mt-1.5 max-h-52 overflow-y-auto rounded-xl p-1.5">
                  <button type="button" onclick={() => pickRegion('')} class="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs cursor-pointer {!selectedRegion ? 'bg-white/15 text-white font-semibold' : 'text-zinc-300 hover:bg-white/5'}">
                    <span>All regions</span>{#if !selectedRegion}<span class="text-zinc-200">✓</span>{/if}
                  </button>
                  {#each availableRegions as reg (reg)}
                    <button type="button" onclick={() => pickRegion(reg)} class="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs cursor-pointer {selectedRegion === reg ? 'bg-white/15 text-white font-semibold' : 'text-zinc-300 hover:bg-white/5'}">
                      <span>{SPOKEN_TTS_REGION_NAMES[reg] || reg}</span>{#if selectedRegion === reg}<span class="text-zinc-200">✓</span>{/if}
                    </button>
                  {/each}
                </div>
              {/if}
            </div>

            <!-- Voice (Native & Clones) -->
            <div class="relative space-y-1.5">
              <span class="block text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">Voice (Native &amp; Clones)</span>
              <button
                type="button"
                onclick={() => (openDropdown = openDropdown === 'voice' ? null : 'voice')}
                class="studio-input flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm text-white cursor-pointer"
              >
                <span class="truncate">{selectedVoiceLabel}</span>
                <span class="text-zinc-400 text-xs">▾</span>
              </button>
              {#if openDropdown === 'voice'}
                <div class="custom-scroll studio-popover absolute left-0 right-0 z-40 mt-1.5 max-h-64 overflow-y-auto rounded-xl p-1.5">
                  {#each filteredVoices as v (v.id)}
                    <button type="button" onclick={() => pickVoice(v.id)} class="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs cursor-pointer {selectedVoice === v.id ? 'bg-white/15 text-white font-semibold' : 'text-zinc-300 hover:bg-white/5'}">
                      <span class="truncate">{v.label}</span>
                      <span class="rounded-full px-2 py-0.5 text-[10px] font-semibold {v.gender === 'Male' ? 'bg-white/10 text-zinc-200' : 'bg-white/10 text-zinc-300'}">{v.gender}</span>
                    </button>
                  {/each}
                  {#if clones.length > 0}
                    <div class="my-1.5 flex items-center gap-2 px-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                      <span class="h-px flex-1 bg-white/10"></span>
                      <span>Cloned Voices</span>
                      <span class="h-px flex-1 bg-white/10"></span>
                    </div>
                    {#each clones as cl (cl.id)}
                      <button type="button" onclick={() => pickVoice(cl.id)} class="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs cursor-pointer {selectedVoice === cl.id ? 'bg-white/15 text-white font-semibold' : 'text-zinc-300 hover:bg-white/5'}">
                        <span class="truncate font-mono">{cl.name}</span>
                        <span class="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-zinc-200">Clone</span>
                      </button>
                    {/each}
                  {/if}
                </div>
              {/if}
            </div>
          </div>

          <!-- Row 2: Text / Paragraph Input -->
          <div class="space-y-2">
            <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span class="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">Text / Paragraph Input</span>
              <div class="flex items-center gap-2 font-mono text-[11px] text-zinc-400">
                <span>{wordCount} words · {text.length} chars · ~{estTokens} tok</span>
                <button type="button" onclick={() => (text = SPOKEN_TTS_SAMPLE_TEXTS[selectedLang] || '')} class="rounded-md border border-white/10 bg-white/[0.04] px-2.5 py-1 font-sans text-[11px] text-zinc-200 hover:bg-white/10 cursor-pointer transition-colors">Load Sample</button>
                <button type="button" onclick={() => (text = '')} class="rounded-md border border-white/10 bg-white/[0.04] px-2.5 py-1 font-sans text-[11px] text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer transition-colors">Clear</button>
              </div>
            </div>
            <textarea
              bind:value={text}
              rows="4"
              dir={selectedLang === 'ur' || selectedLang === 'ar' || selectedLang === 'fa' ? 'rtl' : 'ltr'}
              placeholder="Type or paste a paragraph to convert into lifelike speech…"
              class="studio-input w-full resize-y rounded-2xl p-4 text-[15px] leading-relaxed text-white placeholder:text-zinc-600"
            ></textarea>
          </div>

          <!-- Row 3 & 4: Advanced Studio Parameters (Borderless open layout) -->
          <div class="border-t border-white/[0.07] pt-5 space-y-5">
            <div class="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
              <label class="space-y-1">
                <span class="block text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">Custom Voice ID</span>
                <input
                  type="text"
                  bind:value={customVoiceId}
                  placeholder="e.g. clone:myvoice"
                  class="studio-input w-full rounded-lg px-3 py-2 font-mono text-xs text-white placeholder:text-zinc-600"
                />
              </label>
              <label class="space-y-1">
                <span class="block text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">Seed (Optional)</span>
                <input
                  type="text"
                  bind:value={seed}
                  placeholder="auto"
                  class="studio-input w-full rounded-lg px-3 py-2 font-mono text-xs text-white placeholder:text-zinc-600"
                />
              </label>
              <label class="space-y-1">
                <span class="block text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">Sentence Pause (s)</span>
                <input
                  type="number"
                  min="0"
                  max="3"
                  step="0.05"
                  bind:value={sentencePause}
                  class="studio-input w-full rounded-lg px-3 py-2 font-mono text-xs text-white"
                />
              </label>
              <label class="space-y-1">
                <span class="block text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">Paragraph Pause (s)</span>
                <input
                  type="number"
                  min="0"
                  max="5"
                  step="0.05"
                  bind:value={paragraphPause}
                  class="studio-input w-full rounded-lg px-3 py-2 font-mono text-xs text-white"
                />
              </label>
            </div>

            <div class="grid grid-cols-1 gap-4 border-t border-white/[0.06] pt-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
              <label class="space-y-2">
                <div class="flex justify-between text-[11px]"><span class="uppercase tracking-[0.1em] text-zinc-400">Temperature</span><span class="font-mono text-zinc-200">{temp.toFixed(2)}</span></div>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  bind:value={temp}
                  class="studio-slider"
                  style="background: linear-gradient(to right, #71717a 0%, #e4e4e7 {temp * 100}%, rgba(255,255,255,0.12) {temp * 100}%, rgba(255,255,255,0.12) 100%);"
                />
              </label>
              <label class="space-y-2">
                <div class="flex justify-between text-[11px]"><span class="uppercase tracking-[0.1em] text-zinc-400">Playback Speed</span><span class="font-mono text-zinc-200">{speed.toFixed(2)}x</span></div>
                <input
                  type="range"
                  min="0.5"
                  max="2"
                  step="0.05"
                  bind:value={speed}
                  class="studio-slider"
                  style="background: linear-gradient(to right, #71717a 0%, #e4e4e7 {((speed - 0.5) / 1.5) * 100}%, rgba(255,255,255,0.12) {((speed - 0.5) / 1.5) * 100}%, rgba(255,255,255,0.12) 100%);"
                />
              </label>
              <div class="flex flex-wrap items-center gap-5 pb-0.5 text-xs text-zinc-300">
                <label class="flex items-center gap-2 cursor-pointer select-none">
                  <input type="checkbox" bind:checked={trimSilence} class="h-4 w-4 rounded accent-zinc-300 cursor-pointer" />
                  <span>Trim Silence</span>
                </label>
                <label class="flex items-center gap-2 cursor-pointer select-none">
                  <input type="checkbox" bind:checked={splitSentences} class="h-4 w-4 rounded accent-zinc-300 cursor-pointer" />
                  <span>Split Sentences</span>
                </label>
              </div>
            </div>
          </div>

          <!-- Row 5: Action Bar -->
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_230px_1fr] sm:items-end">
            <button
              type="button"
              onclick={() => void generateSpeech()}
              disabled={generating || streaming || !text.trim()}
              class="btn-crimson flex h-12 items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold text-white disabled:opacity-45 cursor-pointer"
            >
              {#if generating}Generating… {(elapsedMs / 1000).toFixed(1)}s{:else if lastGenMs > 0}Generate Speech (WAV) · {(lastGenMs / 1000).toFixed(2)}s{:else}Generate Speech (WAV){/if}
            </button>

            <div class="relative space-y-1">
              <span class="block text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">Stream Chunk Size</span>
              <button
                type="button"
                onclick={() => (openDropdown = openDropdown === 'chunk' ? null : 'chunk')}
                class="studio-input flex h-12 w-full items-center justify-between rounded-xl px-3.5 text-xs text-zinc-200 cursor-pointer"
              >
                <span class="truncate">{SPOKEN_TTS_STREAM_CHUNK_OPTIONS.find((o) => o.value === streamChunkTokens)?.label || 'Auto (Recommended)'}</span>
                <span class="text-zinc-400">▾</span>
              </button>
              {#if openDropdown === 'chunk'}
                <div class="studio-popover absolute bottom-14 left-0 right-0 z-40 rounded-xl p-1.5">
                  {#each SPOKEN_TTS_STREAM_CHUNK_OPTIONS as o (o.value)}
                    <button type="button" onclick={() => { streamChunkTokens = o.value; openDropdown = null }} class="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs cursor-pointer {streamChunkTokens === o.value ? 'bg-white/15 text-white font-semibold' : 'text-zinc-300 hover:bg-white/5'}">
                      <span>{o.label}</span>{#if streamChunkTokens === o.value}<span class="text-zinc-200">✓</span>{/if}
                    </button>
                  {/each}
                </div>
              {/if}
            </div>

            <button
              type="button"
              onclick={() => void streamLive()}
              disabled={generating || streaming || !text.trim()}
              class="btn-crimson-ghost flex h-12 items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold text-rose-100 disabled:opacity-45 cursor-pointer"
            >
              <span class="h-2 w-2 rounded-full bg-rose-400 {streaming ? 'animate-ping' : 'shadow-[0_0_8px_rgba(251,113,133,0.9)]'}"></span>
              <span>{streaming ? 'Streaming Live…' : 'Stream Live (NDJSON)'}</span>
            </button>
          </div>

          {#if errorMsg}
            <div class="rounded-xl border border-red-500/25 bg-red-950/35 px-4 py-3 text-xs text-red-200">{errorMsg}</div>
          {/if}

          {#if audioUrl}
            <div class="studio-subcard rounded-2xl p-4 space-y-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="text-xs font-semibold text-zinc-200">Audio Ready · {speed.toFixed(2)}x Playback · <span class="text-zinc-200">$0.00 Free</span></span>
                <a href={audioUrl} download="spoken-tts-{selectedLang}.wav" class="rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/12 transition-colors">
                  Download WAV
                </a>
              </div>
              <audio bind:this={audioEl} controls src={audioUrl} class="w-full h-10"></audio>
              {#if audioStats}
                <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-4 font-mono text-xs">
                  <div class="rounded-xl border border-white/[0.06] bg-black/45 px-3 py-2.5"><div class="text-[10px] text-zinc-500">DURATION</div><div class="mt-0.5 font-semibold text-white">{audioStats.durationS}s</div></div>
                  <div class="rounded-xl border border-white/[0.06] bg-black/45 px-3 py-2.5"><div class="text-[10px] text-zinc-500">GEN TIME</div><div class="mt-0.5 font-semibold text-zinc-200">{audioStats.genS}s</div></div>
                  <div class="rounded-xl border border-white/[0.06] bg-black/45 px-3 py-2.5"><div class="text-[10px] text-zinc-500">FIRST CHUNK</div><div class="mt-0.5 font-semibold text-white">{(audioStats.ttfaMs / 1000).toFixed(2)}s</div></div>
                  <div class="rounded-xl border border-white/[0.06] bg-black/45 px-3 py-2.5"><div class="text-[10px] text-zinc-500">COST</div><div class="mt-0.5 font-semibold text-zinc-200">FREE ($0)</div></div>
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
                    <div class="flex items-center justify-between gap-2 border-b border-white/[0.05] py-1.5 last:border-0">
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

      <!-- ── RIGHT COLUMN: Glass Counter + Avatar Clone Showcase + Highlights + Locked Prompt Card ── -->
      <aside aria-label="Generated voices counter and studio highlights" class="lg:sticky lg:top-24 space-y-6">
        <!-- 1. Live Curved Counter Glass Card -->
        <div class="side-glass-card counter-halo relative flex flex-col items-center text-center rounded-3xl px-5 py-6">
          <svg class="w-full max-w-[330px] h-auto overflow-visible" viewBox="0 0 500 135" role="img" aria-label="{totalGenerated.toLocaleString()}+ Generated Voices">
            <defs>
              <linearGradient id="spokenCounterGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stop-color={theme === 'light' ? '#be123c' : '#fda4af'} />
                <stop offset="50%" stop-color={theme === 'light' ? '#18181b' : '#ffffff'} />
                <stop offset="100%" stop-color={theme === 'light' ? '#e11d48' : '#fb7185'} />
              </linearGradient>
              <path id="counterSmileArc" d="M 30,28 Q 250,118 470,28" fill="none" />
            </defs>
            {#key totalGenerated}
              <text
                class="counter-tick-anim"
                fill="url(#spokenCounterGrad)"
                font-family="'JetBrains Mono', ui-monospace, monospace"
                font-size="60"
                font-weight="900"
                letter-spacing="1"
              >
                <textPath href="#counterSmileArc" startOffset="50%" text-anchor="middle">
                  {totalGenerated.toLocaleString()}+
                </textPath>
              </text>
            {/key}
            <path
              d="M 88,68 Q 250,148 412,68"
              fill="none"
              stroke="url(#spokenCounterGrad)"
              stroke-width="4.5"
              stroke-linecap="round"
              opacity="0.92"
            />
          </svg>
          <span class="mt-2 text-sm font-bold tracking-wide text-white">Generated Voices</span>
          <span class="mt-1.5 inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.18em] text-rose-200/80">
            <span class="relative flex h-2 w-2">
              <span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-75"></span>
              <span class="relative inline-flex h-2 w-2 rounded-full bg-rose-400"></span>
            </span>
            <span>Live · Updates every 2s</span>
          </span>
        </div>

        <!-- 2. Iconic Voices Clone Showcase Card (Cropped directly from Hero) -->
        <div class="side-glass-card rounded-3xl p-5 space-y-4">
          <div class="flex items-center justify-between gap-2">
            <p class="text-[10px] font-mono font-semibold uppercase tracking-[0.2em] text-rose-200">Ready to Clone</p>
            <span class="rounded-full border border-rose-400/25 bg-rose-500/10 px-2 py-0.5 font-mono text-[10px] text-rose-200">5–10s Sample</span>
          </div>
          <div class="grid grid-cols-3 gap-3 text-center">
            {#each [
              { name: 'Obama', tag: 'Keynote', img: '/avatar-obama.jpg' },
              { name: 'Elon Musk', tag: 'Founder', img: '/avatar-elon.jpg' },
              { name: 'Iron Man', tag: 'Cinema', img: '/avatar-iron.jpg' },
            ] as person (person.name)}
              <div class="group flex flex-col items-center gap-2 rounded-2xl border border-white/[0.06] bg-black/35 p-2.5 transition-all hover:-translate-y-0.5 hover:border-rose-400/40 hover:bg-rose-950/25">
                <img
                  src={person.img}
                  alt="{person.name} clone sample"
                  class="h-14 w-14 rounded-full object-cover ring-2 ring-rose-400/45 shadow-[0_0_18px_rgba(244,63,94,0.3)] transition-all group-hover:ring-rose-300/80"
                />
                <div class="leading-tight">
                  <div class="text-[11px] font-semibold text-white">{person.name}</div>
                  <div class="text-[10px] text-zinc-400">{person.tag}</div>
                </div>
              </div>
            {/each}
          </div>
          <p class="text-[11px] text-zinc-400 leading-relaxed">
            Upload any clean 5–10s clip in Step 01 or record your mic to clone styles, download WAV &amp; reuse anywhere.
          </p>
        </div>

        <!-- 3. What You Can Do Glass Card -->
        <div class="side-glass-card rounded-3xl p-5 space-y-4 text-left">
          <p class="text-[10px] font-mono font-semibold uppercase tracking-[0.2em] text-rose-200">What You Can Do</p>
          <ul class="space-y-3 text-xs text-zinc-300 leading-relaxed">
            <li class="flex items-start gap-3">
              <span class="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-rose-400/25 bg-rose-500/10 text-rose-200">
                <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path>
                  <path d="M19 10v2a7 7 0 0 1-14 0v-2"></path>
                  <line x1="12" y1="19" x2="12" y2="23"></line>
                </svg>
              </span>
              <span>Clone iconic voices like <strong class="font-semibold text-white">Obama, Elon Musk</strong> &amp; custom creators.</span>
            </li>
            <li class="flex items-start gap-3">
              <span class="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-rose-400/25 bg-rose-500/10 text-rose-200">
                <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                  <polyline points="7 10 12 15 17 10"></polyline>
                  <line x1="12" y1="15" x2="12" y2="3"></line>
                </svg>
              </span>
              <span><strong class="font-semibold text-white">Download WAV</strong> audio directly with zero cost.</span>
            </li>
            <li class="flex items-start gap-3">
              <span class="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-rose-400/25 bg-rose-500/10 text-rose-200">
                <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <line x1="4" y1="21" x2="4" y2="14"></line>
                  <line x1="4" y1="10" x2="4" y2="3"></line>
                  <line x1="12" y1="21" x2="12" y2="12"></line>
                  <line x1="12" y1="8" x2="12" y2="3"></line>
                  <line x1="20" y1="21" x2="20" y2="16"></line>
                  <line x1="20" y1="12" x2="20" y2="3"></line>
                </svg>
              </span>
              <span><strong class="font-semibold text-white">Choose voice path,</strong> language, region &amp; pauses.</span>
            </li>
            <li class="flex items-start gap-3">
              <span class="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-rose-400/25 bg-rose-500/10 text-rose-200">
                <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M2 12h3l2-6 4 12 3-9 2 3h6"></path>
                </svg>
              </span>
              <span>Stream live <strong class="font-semibold text-white">NDJSON chunks</strong> with low latency.</span>
            </li>
          </ul>
        </div>

        <!-- 4. RIGHT-SIDE LOCKED CARD: COPY AI PROMPTS (Ruby Glass + Shimmer Effect) -->
        <div class="space-y-2.5">
          <div class="flex items-center justify-between gap-2 px-1">
            <span class="text-[10px] font-mono font-semibold uppercase tracking-[0.18em] text-rose-200">Copy AI Prompts</span>
            <span class="font-mono text-[10px] text-zinc-400">25+ Presets</span>
          </div>
          <div class="prompt-shimmer-card rounded-3xl p-6 min-h-[225px]">
            <!-- Dimmed preview layer underneath the lock -->
            <div class="select-none space-y-3.5 opacity-35 blur-[1.5px]" aria-hidden="true">
              <div class="rounded-xl border border-white/[0.08] bg-black/50 p-3 font-mono text-[11px] text-zinc-300 leading-relaxed">
                "Clone a calm keynote voice inspired by Obama or Elon Musk. Steady pacing (1.0x), pause 420ms, export WAV, path /voices/keynote.wav…"
              </div>
              <div class="flex items-center justify-between gap-2">
                <span class="text-[10px] text-zinc-500">Language, accent &amp; path flags</span>
                <span class="rounded-lg bg-zinc-200 px-3 py-1.5 text-[10px] font-semibold text-black">Copy</span>
              </div>
            </div>

            <!-- Crisp Centered Lock Overlay -->
            <div class="prompt-lock-overlay absolute inset-0 z-10 flex flex-col items-center justify-center bg-black/55 px-4 py-5 text-center backdrop-blur-[2px]">
              <div class="prompt-lock-icon flex h-11 w-11 items-center justify-center rounded-full border border-zinc-300/35 bg-zinc-900/90 text-zinc-100 shadow-[0_0_24px_rgba(255,255,255,0.12)]">
                <svg class="h-4.5 w-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
                  <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
                </svg>
              </div>
              <h4 class="mt-3 text-sm font-semibold tracking-tight text-white">Copy AI Prompts Locked</h4>
              <p class="mt-1 text-[11px] text-zinc-400">This is allowed for only paid plans.</p>
              <button
                type="button"
                disabled
                class="mt-3 inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-4 py-2 text-xs font-medium text-zinc-400 cursor-not-allowed"
              >
                <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                </svg>
                <span>Copy AI Prompt</span>
              </button>
            </div>
          </div>
        </div>
      </aside>
    </div>
  </section>

  <!-- ══════════ FEATURES & CREATORS (OBS -> BLACK) ══════════ -->
  <section id="features" class="mx-auto max-w-6xl px-5 py-16">
    <div class="mb-10 text-center">
      <p class="text-[11px] font-semibold uppercase tracking-[0.2em] text-zinc-400">Capabilities</p>
      <h2 class="mt-2 text-3xl font-bold tracking-tight text-white sm:text-4xl">Everything You Need for Voice AI</h2>
    </div>
    <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {#each features as f (f.title)}
        <div class="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-6 space-y-2.5 hover:border-white/15 hover:bg-white/[0.04] transition-colors">
          <div class="h-1.5 w-6 rounded-full bg-gradient-to-r from-zinc-300 to-zinc-600"></div>
          <h3 class="text-base font-semibold text-white">{f.title}</h3>
          <p class="text-sm text-zinc-400 leading-relaxed">{f.desc}</p>
        </div>
      {/each}
    </div>
  </section>

  <section id="creators" class="mx-auto max-w-5xl px-5 pb-24 pt-6 text-center">
    <p class="text-[11px] font-semibold uppercase tracking-[0.2em] text-zinc-500">Built for Every Platform</p>
    <div class="mt-6 flex flex-wrap items-center justify-center gap-3">
      {#each ['YouTube', 'Facebook', 'TikTok', 'Threads', 'Clips', 'Podcasts', 'Video Editing'] as platform (platform)}
        <span class="rounded-full border border-white/10 bg-white/[0.03] px-5 py-2 text-xs font-medium text-zinc-300">
          {platform}
        </span>
      {/each}
    </div>
  </section>

  <!-- ══════════ PURE BLACK FOOTER ══════════ -->
  <footer class="border-t border-white/[0.08] bg-black">
    <div class="mx-auto grid max-w-6xl grid-cols-1 gap-10 px-5 py-14 sm:grid-cols-4">
      <div class="sm:col-span-2 space-y-3">
        <div class="flex items-center gap-2.5 text-base font-bold tracking-tight text-white">
          <span class="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 border border-white/15 text-zinc-200">
            <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
              <path d="M4 12v0M8 8v8M12 4v16M16 8v8M20 12v0" />
            </svg>
          </span>
          <span>Spoken<span class="text-zinc-200">TTS</span></span>
        </div>
        <p class="max-w-sm text-sm text-zinc-500 leading-relaxed">
          Free AI Text-to-Speech, Live Audio Streaming, and 10-Second Voice Cloning powered by Go + Svelte and <code class="font-mono text-zinc-300">spoken-tts-25</code>.
        </p>
      </div>
      <div class="space-y-2.5 text-sm">
        <div class="text-xs font-semibold uppercase tracking-[0.14em] text-zinc-300">Studio</div>
        <a href="#studio" class="block text-zinc-500 hover:text-white transition-colors">Generate Speech</a>
        <a href="#studio" class="block text-zinc-500 hover:text-white transition-colors">Live Streaming</a>
        <a href="#cloning" class="block text-zinc-500 hover:text-white transition-colors">Voice Cloning</a>
      </div>
      <div class="space-y-2.5 text-sm">
        <div class="text-xs font-semibold uppercase tracking-[0.14em] text-zinc-300">Resources</div>
        <a href="#features" class="block text-zinc-500 hover:text-white transition-colors">25+ Languages</a>
        <a href="#creators" class="block text-zinc-500 hover:text-white transition-colors">Social Creators</a>
        <span class="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-200">
          <span class="h-1.5 w-1.5 rounded-full bg-zinc-200"></span>
          100% Free · $0 Cost
        </span>
      </div>
    </div>
    <div class="border-t border-white/[0.06] py-6 text-center text-xs text-zinc-600">
      © {new Date().getFullYear()} SpokenTTS · Built with Go + Svelte · Free Forever
    </div>
  </footer>
  </div>
</div>
