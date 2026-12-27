<script lang="ts">
  import { onDestroy, onMount } from 'svelte'
  import { getWebsiteScope } from '../lib/websiteScope.svelte'
  import { api, type APIKey, type CurationModelItem, type Plan, type ResellerUser } from '../api/client'
  import { fmtTokens } from '../lib/compactNumber'
  import { PROVIDER_CATALOG, loadProviderCatalog } from '../lib/providers'
  import CustomSelect, { type SelectOption } from '../lib/ui/CustomSelect.svelte'
  import {
    SPOKEN_TTS_LANGUAGES,
    SPOKEN_TTS_LANGUAGE_NAMES,
    SPOKEN_TTS_REGION_NAMES,
    SPOKEN_TTS_NATIVE_VOICES,
    SPOKEN_TTS_SAMPLE_TEXTS,
    SPOKEN_TTS_STREAM_CHUNK_OPTIONS,
  } from '../lib/spokenTtsCatalog'

  type DebugPerspective = 'from_user' | 'bridge' | 'to_upstream'
  type ResponsePerspective = 'from_upstream' | 'bridge' | 'to_user'
  type UserViewTabId = 'request' | 'headers'
  type UpstreamViewTabId = 'provider' | 'headers' | 'payload'
  type ResponseViewTabId = 'full_response' | 'response_headers' | 'upstream_response' | 'upstream_headers'

  interface MessageDebugInfo {
    fromUser: {
      request: {
        timestamp: string
        method: string
        url: string
        path: string
        model: string
        payload: Record<string, unknown>
      }
      headers: Record<string, string>
    }
    toUpstream: {
      provider: {
        currentProvider: string | null
        modelId: string
        modelName: string
        upstreamModel: string | null
        upstreamUrl: string | null
        baseUrl?: string | null
        method?: string | null
        authMode?: string | null
        upstreamToken?: string | null
        connection?: { id?: unknown; name?: unknown } | null
        nodeId?: unknown
        timeoutMs?: number | null
        proxy?: Record<string, unknown> | null
        checks?: Record<string, unknown> | null
        status?: number | null
        latencyMs?: number | null
      }
      headers: Record<string, string> | null
      payload: Record<string, unknown> | null
    }
    responseHeaders: Record<string, string> | null
    fullResponse: unknown
    upstreamResponseHeaders?: Record<string, string> | null
    upstreamResponseMeta?: Record<string, unknown> | null
    actualResponse?: unknown
  }

  interface ChatMessage {
    role: 'user' | 'assistant'
    content: string
    pending?: boolean
    error?: boolean
    requestJson?: string
    responseJson?: string
    errorJson?: string
    debugInfo?: MessageDebugInfo
    latencyMs?: number
    model?: string
    status?: number
    inputTokens?: number
    outputTokens?: number
    cacheTokens?: number
    totalTokens?: number
    audioUrl?: string
    audioDurationS?: number
  }

  interface ConnectionItem {
    provider?: string
    isActive?: boolean | number
    testStatus?: string | null
  }

  interface Props {
    connections?: ConnectionItem[]
  }

  let { connections = [] }: Props = $props()

  const storedKey = typeof localStorage !== 'undefined' ? (localStorage.getItem('cheaprouter_key') ?? '') : ''

  let apiKey = $state(storedKey)
  let showApiKey = $state(false)
  let lookingUpUserByKey = $state(false)
  let keyLookupTimer: ReturnType<typeof setTimeout> | null = null
  let model = $state('')
  let capability = $state<
    'text' | 'code' | 'vision' | 'image' | 'audio' | 'video' | 'tts' | 'stt' | 'reasoning' | 'search' | 'embedded' | 'jailbreak'
  >('text')

  // TTS & STT Playground settings (Full Studio Mode)
  let ttsLang = $state('ur')
  let ttsRegion = $state('')
  let ttsVoice = $state('ur')
  let ttsCustomVoice = $state('')
  let ttsText = $state(SPOKEN_TTS_SAMPLE_TEXTS.ur)
  let ttsTemp = $state(0.25)
  let ttsPauseSec = $state(0.22)
  let ttsParagraphPauseSec = $state(0.45)
  let ttsSeed = $state('')
  let ttsTrimSilence = $state(true)
  let ttsSplitBySentence = $state(true)
  let ttsPlaybackSpeed = $state(1.0)
  let ttsStreamChunkTokens = $state('')
  let ttsDropdownOpen = $state<'lang' | 'region' | 'voice' | 'chunk' | null>(null)
  let ttsClones = $state<Array<{ id: string; name: string; lang: string; scope?: string }>>([])
  let ttsClonesLoaded = $state(false)
  let ttsShowPayload = $state(false)
  let ttsAudioEl = $state<HTMLAudioElement | null>(null)

  let ttsRunning = $state(false)
  let ttsStreaming = $state(false)
  let ttsElapsedMs = $state(0)
  let ttsLastGenMs = $state(0)
  let ttsError = $state('')
  let ttsAudioUrl = $state('')
  let ttsStats = $state<{
    duration_s: number
    gen_s: number
    rt: number
    ttfa_ms: number
    chunks: number
    chars_per_sec?: number
    costUsd?: number
    promptTokens?: number
    sample_rate?: number
    backend?: string
  } | null>(null)
  let ttsStreamStatus = $state('')
  let ttsStreamChunks = $state<Array<{ index: number; durationMs: number; elapsedMs: number; bytes: number; text?: string }>>([])
  let ttsStreamSegments = $state<Array<{ index: number; text: string; tokens: number; seconds: number; elapsedMs: number }>>([])
  let ttsStreamTotalDurationMs = $state(0)
  let ttsStreamTtfaMs = $state(0)
  let ttsStreamDoneMs = $state(0)
  let ttsUsageTotals = $state({ input: 0, outputSec: 0, requests: 0, costUsd: 0 })

  $effect(() => {
    if (ttsAudioEl) {
      ttsAudioEl.playbackRate = ttsPlaybackSpeed
    }
  })

  // STT Studio state (mirrors TinyASR Use tab, connected via user API key)
  interface SttPackMeta {
    id: string
    label: string
    languages: string[]
    installed: boolean
    loaded?: boolean
    featured?: boolean
  }

  const STT_LANG_NAMES: Record<string, string> = {
    ur: 'Urdu', en: 'English', hi: 'Hindi', ar: 'Arabic', ru: 'Russian', uk: 'Ukrainian',
    fa: 'Persian (Farsi)', mr: 'Marathi', tr: 'Turkish', az: 'Azerbaijani', bn: 'Bengali',
    pa: 'Punjabi', gu: 'Gujarati', si: 'Sinhala', or: 'Odia', as: 'Assamese',
    ta: 'Tamil', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam', es: 'Spanish', it: 'Italian',
    pt: 'Portuguese', fr: 'French', de: 'German', zh: 'Chinese (Simplified)', 'zh-TW': 'Chinese (Traditional)',
    yue: 'Cantonese', ja: 'Japanese', ko: 'Korean', id: 'Indonesian', ms: 'Malay',
    vi: 'Vietnamese', th: 'Thai', lo: 'Lao', my: 'Burmese', km: 'Khmer',
    pl: 'Polish', cs: 'Czech', sk: 'Slovak', nl: 'Dutch', sv: 'Swedish',
    no: 'Norwegian', da: 'Danish', is: 'Icelandic', af: 'Afrikaans', hu: 'Hungarian',
    fi: 'Finnish', et: 'Estonian', bg: 'Bulgarian', sr: 'Serbian', hr: 'Croatian',
    bs: 'Bosnian', sl: 'Slovenian', mk: 'Macedonian', ro: 'Romanian', sq: 'Albanian',
    el: 'Greek', he: 'Hebrew', be: 'Belarusian', lt: 'Lithuanian', lv: 'Latvian',
    ka: 'Georgian', hy: 'Armenian', uz: 'Uzbek', kk: 'Kazakh', ky: 'Kyrgyz',
    tg: 'Tajik', tk: 'Turkmen', tt: 'Tatar', ba: 'Bashkir', ku: 'Kurdish',
    am: 'Amharic', mn: 'Mongolian',
  }
  const STT_POPULAR_LANGS = ['ur', 'en', 'hi', 'ar', 'ru', 'fa', 'tr', 'bn', 'pa', 'es', 'fr', 'de', 'zh']

  let sttPacks = $state<SttPackMeta[]>([])
  let sttPacksLoaded = $state(false)
  let sttShowPayload = $state(false)
  let sttShowAdvanced = $state(false)
  let sttUsageTotals = $state({ inputSec: 0, words: 0, requests: 0, costUsd: 0 })

  // Step 1: Live Streaming Dictation state
  let sttStreamLang = $state('')
  let sttStreamModelId = $state('')
  let sttStreamActive = $state(false)
  let sttStreamBusy = $state(false)
  let sttStreamText = $state('')
  let sttStreamStatus = $state('')
  let sttStreamErr = $state('')
  let sttStreamElapsed = $state(0)
  let sttStreamCopied = $state(false)
  let sttStreamAudioCtx: AudioContext | null = null
  let sttStreamSource: MediaStreamAudioSourceNode | null = null
  let sttStreamProcessor: ScriptProcessorNode | null = null
  let sttStreamMic: MediaStream | null = null
  let sttStreamPcmBuffer: Float32Array[] = []
  let sttStreamChunkTimer: ReturnType<typeof setInterval> | null = null
  let sttStreamClockTimer: ReturnType<typeof setInterval> | null = null
  let sttStreamInFlight = false
  let sttStreamSessionId = ''

  // Step 2: Audio File / Clip Test state
  let sttFile = $state<File | null>(null)
  let sttFileInputEl = $state<HTMLInputElement | null>(null)
  let sttPreviewUrl = $state('')
  let sttLanguage = $state('')
  let sttModelId = $state('')
  let sttFormat = $state<'json' | 'text' | 'verbose_json' | 'srt' | 'vtt'>('json')
  let sttPrompt = $state('')
  let sttTemp = $state(0)
  let sttRunning = $state(false)
  let sttElapsedMs = $state(0)
  let sttLastGenMs = $state(0)
  let sttError = $state('')
  let sttOutputText = $state('')
  let sttOutputRaw = $state('')
  let sttResultMeta = $state<{
    language?: string
    detectedLanguage?: string | null
    packId?: string
    duration?: number
    genSeconds?: number
    rt?: number
    costUsd?: number
  } | null>(null)
  let sttCopied = $state(false)
  let sttRecording = $state(false)
  let sttRecordSec = $state(0)
  let sttMediaRecorder: MediaRecorder | null = null
  let sttRecordTimer: ReturnType<typeof setInterval> | null = null
  let sttRecordChunks: Blob[] = []

  const STT_FORMAT_OPTIONS: Array<{ value: 'json' | 'text' | 'verbose_json' | 'srt' | 'vtt'; label: string; desc: string }> = [
    { value: 'json', label: 'JSON', desc: 'Standard { text }' },
    { value: 'verbose_json', label: 'Verbose JSON', desc: 'With timestamps & segments' },
    { value: 'text', label: 'Plain Text', desc: 'Raw transcript string' },
    { value: 'srt', label: 'SRT Subtitles', desc: 'SubRip caption format' },
    { value: 'vtt', label: 'WebVTT', desc: 'Web video caption format' },
  ]

  const sttFormatSelectOptions: SelectOption[] = STT_FORMAT_OPTIONS.map((o) => ({
    value: o.value,
    label: o.label,
    hint: o.desc,
  }))

  const sttLanguageOptions = $derived.by((): SelectOption[] => {
    const codes = new Set<string>(STT_POPULAR_LANGS)
    for (const key of Object.keys(STT_LANG_NAMES)) codes.add(key)
    for (const p of sttPacks) {
      for (const l of p.languages) codes.add(l)
    }
    const ordered = Array.from(codes).sort((a, b) => {
      const ia = STT_POPULAR_LANGS.indexOf(a)
      const ib = STT_POPULAR_LANGS.indexOf(b)
      if (ia !== -1 && ib !== -1) return ia - ib
      if (ia !== -1) return -1
      if (ib !== -1) return 1
      return (STT_LANG_NAMES[a] || a).localeCompare(STT_LANG_NAMES[b] || b)
    })
    return [
      { value: '', label: 'Auto-detect (TinyLID / API)' },
      ...ordered.map((code) => ({
        value: code,
        label: `${STT_LANG_NAMES[code] || code} (${code})`,
      })),
    ]
  })

  const sttPackOptions = $derived.by((): SelectOption[] => {
    const sorted = [...sttPacks].sort(
      (a, b) => Number(b.installed) - Number(a.installed) || Number(Boolean(b.featured)) - Number(Boolean(a.featured)),
    )
    return [
      { value: '', label: 'Auto-select best pack' },
      ...sorted.map((p) => ({
        value: p.id,
        label: `${p.installed ? '✓ ' : ''}${p.label} (${p.id})`,
      })),
    ]
  })

  const sttBuiltPayloadPreview = $derived.by(() => ({
    endpoint: 'POST /v1/audio/transcriptions',
    auth: apiKey.trim() ? `Bearer ${apiKey.trim().slice(0, 8)}••••${apiKey.trim().slice(-4)}` : '(missing API key)',
    model: model || 'tinyasr-local',
    language: sttLanguage || 'auto',
    ...(sttModelId ? { modelId: sttModelId } : {}),
    response_format: sttFormat,
    ...(sttPrompt.trim() ? { prompt: sttPrompt.trim() } : {}),
    ...(sttTemp > 0 ? { temperature: sttTemp } : {}),
    file: sttFile ? { name: sttFile.name, sizeBytes: sttFile.size, type: sttFile.type } : '(select or record audio)',
  }))

  function sttFloatToWav16k(samples: Float32Array, sampleRate: number): File {
    let data = samples
    if (sampleRate !== 16000 && samples.length > 0) {
      const ratio = sampleRate / 16000
      const targetLen = Math.max(1, Math.round(samples.length / ratio))
      const out = new Float32Array(targetLen)
      for (let i = 0; i < targetLen; i++) {
        const src = i * ratio
        const idx = Math.floor(src)
        const frac = src - idx
        const a = samples[idx] ?? 0
        const b = samples[Math.min(idx + 1, samples.length - 1)] ?? a
        out[i] = a + (b - a) * frac
      }
      data = out
    }
    const buf = new ArrayBuffer(44 + data.length * 2)
    const view = new DataView(buf)
    const ws = (off: number, s: string) => {
      for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i))
    }
    ws(0, 'RIFF')
    view.setUint32(4, 36 + data.length * 2, true)
    ws(8, 'WAVE')
    ws(12, 'fmt ')
    view.setUint32(16, 16, true)
    view.setUint16(20, 1, true)
    view.setUint16(22, 1, true)
    view.setUint32(24, 16000, true)
    view.setUint32(28, 32000, true)
    view.setUint16(32, 2, true)
    view.setUint16(34, 16, true)
    ws(36, 'data')
    view.setUint32(40, data.length * 2, true)
    for (let i = 0; i < data.length; i++) {
      const s = Math.max(-1, Math.min(1, data[i]))
      view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true)
    }
    return new File([buf], 'stream-chunk.wav', { type: 'audio/wav' })
  }

  async function sttConvertToWav16k(blob: Blob): Promise<File> {
    const arr = await blob.arrayBuffer()
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ctx = new AudioCtx()
    try {
      const decoded = await ctx.decodeAudioData(arr)
      const targetRate = 16000
      const targetLen = Math.max(1, Math.round(decoded.duration * targetRate))
      const offline = new OfflineAudioContext(1, targetLen, targetRate)
      const src = offline.createBufferSource()
      src.buffer = decoded
      src.connect(offline.destination)
      src.start(0)
      const rendered = await offline.startRendering()
      const samples = rendered.getChannelData(0)
      const file = sttFloatToWav16k(samples, targetRate)
      return new File([file], 'audio-16k.wav', { type: 'audio/wav' })
    } finally {
      await ctx.close().catch(() => {})
    }
  }

  function setSttFile(f: File | null) {
    if (sttPreviewUrl) {
      URL.revokeObjectURL(sttPreviewUrl)
      sttPreviewUrl = ''
    }
    sttFile = f
    if (f) {
      sttPreviewUrl = URL.createObjectURL(f)
    }
  }

  async function handleSttFileSelect(ev: Event) {
    const input = ev.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    if (!file) return
    sttError = ''
    try {
      const wavFile = file.name.toLowerCase().endsWith('.wav') ? file : await sttConvertToWav16k(file)
      setSttFile(wavFile)
    } catch {
      setSttFile(file)
    }
  }

  async function flushSttStreamChunk(force = false) {
    if (sttStreamInFlight && !force) return
    if (sttStreamPcmBuffer.length === 0) return
    const totalLen = sttStreamPcmBuffer.reduce((s, a) => s + a.length, 0)
    if (totalLen < 4000 && !force) return
    const merged = new Float32Array(totalLen)
    let off = 0
    for (const chunk of sttStreamPcmBuffer) {
      merged.set(chunk, off)
      off += chunk.length
    }
    sttStreamPcmBuffer = []
    const sr = sttStreamAudioCtx?.sampleRate || 16000
    const wavFile = sttFloatToWav16k(merged, sr)

    saveKey()
    const key = apiKey.trim()
    const sttPath = '/v1/audio/transcriptions'
    const fd = new FormData()
    fd.append('model', model)
    fd.append('file', wavFile)
    fd.append('response_format', 'json')
    if (sttStreamLang.trim()) fd.append('language', sttStreamLang.trim())
    if (sttStreamModelId.trim()) fd.append('modelId', sttStreamModelId.trim())
    if (sttStreamSessionId) fd.append('session_id', sttStreamSessionId)
    if (force && sttStreamSessionId) fd.append('finalize', '1')

    lastRequestDump = JSON.stringify(
      {
        method: 'POST',
        url: typeof window !== 'undefined' ? `${window.location.origin}${sttPath}` : sttPath,
        mode: 'live_stream_chunk',
        model,
        language: sttStreamLang.trim() || 'auto',
        ...(sttStreamModelId.trim() ? { modelId: sttStreamModelId.trim() } : {}),
        file: { name: wavFile.name, size: wavFile.size, type: wavFile.type },
        headers: {
          ...(key ? { Authorization: `Bearer ${key.slice(0, 8)}••••${key.slice(-4)}` } : {}),
        },
      },
      null,
      2,
    )

    const started = performance.now()
    sttStreamInFlight = true
    sttStreamBusy = true
    sttStreamStatus = 'Transcribing via API…'
    try {
      const res = await fetch(sttPath, {
        method: 'POST',
        headers: {
          ...(key ? { Authorization: `Bearer ${key}` } : {}),
          'X-Gateway-Debug': '1',
          ...(scope.selectedWebsiteId !== 'all' ? { 'X-Project-Id': scope.selectedWebsiteId } : {}),
          ...(selectedUser?.id ? { 'X-User-Id': selectedUser.id } : {}),
        },
        body: fd,
      })
      lastStatus = res.status
      const hdrs: Array<{ name: string; value: string }> = []
      res.headers.forEach((value, name) => hdrs.push({ name, value }))
      lastHeadersList = hdrs.sort((a, b) => a.name.localeCompare(b.name))
      const rawText = await res.text().catch(() => '')
      let data: Record<string, unknown> | null = null
      try { data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null } catch { data = null }
      const totalMs = Math.round(performance.now() - started)
      lastLatencyMs = totalMs
      lastResponseDump = data ? JSON.stringify(data, null, 2) : rawText
      if (!res.ok) {
        const errObj = (data?.error as Record<string, unknown> | undefined) || null
        throw new Error(String(errObj?.message || rawText || `HTTP ${res.status}`))
      }
      const chunkText = String(data?.text ?? '').trim()
      if (chunkText) {
        sttStreamText = sttStreamText ? `${sttStreamText} ${chunkText}` : chunkText
      }
      const dur = Number(data?.duration) || 0
      const genS = Number(data?.gen_s) || totalMs / 1000
      const rt = Number(data?.rt) || (dur > 0 ? Number((genS / dur).toFixed(2)) : 0)
      const costUsd = (Number(data?.costMicros) || 0) / 1_000_000
      const wordCount = chunkText ? chunkText.split(/\s+/).length : 0
      sttUsageTotals = {
        inputSec: Math.round((sttUsageTotals.inputSec + dur) * 10) / 10,
        words: sttUsageTotals.words + wordCount,
        requests: sttUsageTotals.requests + 1,
        costUsd: sttUsageTotals.costUsd + costUsd,
      }
      sttStreamStatus = `Live API · ${data?.language || sttStreamLang || 'auto'} · ${genS.toFixed(2)}s${rt ? ` (${rt}× RT)` : ''}`
      sttStreamErr = ''
    } catch (e) {
      sttStreamErr = e instanceof Error ? e.message : String(e)
      sttStreamStatus = 'Error'
    } finally {
      sttStreamInFlight = false
      sttStreamBusy = false
    }
  }

  async function stopSttLiveStream(flush = true) {
    if (!sttStreamActive && !sttStreamAudioCtx && !sttStreamMic) return
    sttStreamActive = false
    if (sttStreamChunkTimer) { clearInterval(sttStreamChunkTimer); sttStreamChunkTimer = null }
    if (sttStreamClockTimer) { clearInterval(sttStreamClockTimer); sttStreamClockTimer = null }
    sttStreamProcessor?.disconnect()
    sttStreamSource?.disconnect()
    sttStreamMic?.getTracks().forEach((t) => t.stop())
    if (flush && sttStreamPcmBuffer.length > 0) {
      sttStreamStatus = 'Finishing final chunk…'
      await flushSttStreamChunk(true)
    } else if (flush && sttStreamSessionId) {
      // Flush accumulated in-memory session usage into ONE single DB row
      const key = apiKey.trim()
      const fd = new FormData()
      fd.append('model', model || 'tinyasr-local')
      fd.append('session_id', sttStreamSessionId)
      fd.append('finalize', '1')
      await fetch('/v1/audio/transcriptions', {
        method: 'POST',
        headers: {
          ...(key ? { Authorization: `Bearer ${key}` } : {}),
          ...(scope.selectedWebsiteId !== 'all' ? { 'X-Project-Id': scope.selectedWebsiteId } : {}),
          ...(selectedUser?.id ? { 'X-User-Id': selectedUser.id } : {}),
        },
        body: fd,
      }).catch(() => {})
    }
    sttStreamSessionId = ''
    await sttStreamAudioCtx?.close().catch(() => {})
    sttStreamAudioCtx = null
    sttStreamProcessor = null
    sttStreamSource = null
    sttStreamMic = null
    if (!sttStreamErr && flush) sttStreamStatus = 'Stopped'
  }

  async function toggleSttLiveStream() {
    if (sttStreamActive) {
      await stopSttLiveStream(true)
      return
    }
    sttStreamErr = ''
    sttStreamStatus = 'Requesting microphone…'
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      sttStreamMic = await navigator.mediaDevices.getUserMedia({ audio: true })
      sttStreamAudioCtx = new AudioCtx()
      sttStreamSource = sttStreamAudioCtx.createMediaStreamSource(sttStreamMic)
      sttStreamProcessor = sttStreamAudioCtx.createScriptProcessor(4096, 1, 1)
      sttStreamPcmBuffer = []
      sttStreamProcessor.onaudioprocess = (ev) => {
        if (!sttStreamActive) return
        const input = ev.inputBuffer.getChannelData(0)
        sttStreamPcmBuffer.push(new Float32Array(input))
      }
      sttStreamSource.connect(sttStreamProcessor)
      sttStreamProcessor.connect(sttStreamAudioCtx.destination)

      sttStreamElapsed = 0
      sttStreamSessionId = `stt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
      sttStreamActive = true
      sttStreamStatus = 'Listening… speak now'
      sttStreamClockTimer = setInterval(() => { sttStreamElapsed += 1 }, 1000)
      sttStreamChunkTimer = setInterval(() => { void flushSttStreamChunk(false) }, 2600)
    } catch (e) {
      sttStreamErr = `Mic error: ${e instanceof Error ? e.message : String(e)}`
      sttStreamStatus = ''
      sttStreamActive = false
    }
  }

  async function copySttStreamText() {
    if (!sttStreamText) return
    try {
      await navigator.clipboard.writeText(sttStreamText)
      sttStreamCopied = true
      setTimeout(() => { sttStreamCopied = false }, 1500)
    } catch {
      sttStreamErr = 'Could not copy transcript.'
    }
  }

  async function toggleSttRecording() {
    if (sttRecording && sttMediaRecorder) {
      sttMediaRecorder.stop()
      return
    }
    sttError = ''
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      sttRecordChunks = []
      const rec = new MediaRecorder(stream)
      sttMediaRecorder = rec
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) sttRecordChunks.push(ev.data)
      }
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop())
        if (sttRecordTimer) {
          clearInterval(sttRecordTimer)
          sttRecordTimer = null
        }
        sttRecording = false
        const blob = new Blob(sttRecordChunks, { type: rec.mimeType || 'audio/webm' })
        try {
          const wav = await sttConvertToWav16k(blob)
          setSttFile(wav)
        } catch {
          const ext = (rec.mimeType || '').includes('ogg') ? 'ogg' : 'webm'
          setSttFile(new File([blob], `recording-${Date.now()}.${ext}`, { type: blob.type }))
        }
      }
      rec.start()
      sttRecording = true
      sttRecordSec = 0
      sttRecordTimer = setInterval(() => {
        sttRecordSec = Math.round((sttRecordSec + 1))
      }, 1000)
    } catch (e) {
      sttError = e instanceof Error ? e.message : 'Microphone access denied'
    }
  }

  function copySttOutput() {
    if (!sttOutputText && !sttOutputRaw) return
    void navigator.clipboard.writeText(sttFormat === 'json' || sttFormat === 'text' ? (sttOutputText || sttOutputRaw) : sttOutputRaw)
    sttCopied = true
    setTimeout(() => (sttCopied = false), 1500)
  }

  const ttsWordCount = $derived(ttsText.trim() ? ttsText.trim().split(/\s+/).length : 0)
  const ttsEstimatedTokens = $derived(Math.ceil(ttsText.trim().length / 4))

  const ttsAvailableRegions = $derived.by(() => {
    const set = new Set<string>()
    for (const v of SPOKEN_TTS_NATIVE_VOICES) {
      if (v.lang === ttsLang && v.variety) set.add(v.variety)
    }
    return Array.from(set)
  })

  const ttsFilteredVoices = $derived.by(() => {
    return SPOKEN_TTS_NATIVE_VOICES.filter((v) => {
      if (v.lang !== ttsLang) return false
      if (ttsRegion && v.variety !== ttsRegion) return false
      return true
    })
  })

  const ttsSelectedVoiceLabel = $derived.by(() => {
    const custom = ttsCustomVoice.trim()
    if (custom) return custom
    const native = SPOKEN_TTS_NATIVE_VOICES.find((v) => v.id === ttsVoice)
    if (native) return native.label
    const clone = ttsClones.find((c) => c.id === ttsVoice || `clone:${c.name}` === ttsVoice)
    if (clone) return `${clone.name} (Clone)`
    return ttsVoice || 'Select voice'
  })

  const ttsApiModelId = $derived(
    model.toLowerCase() === 'spoken-tts-25'
      ? 'spoken-tts-25'
      : model.includes('/')
        ? model
        : `${selectedModelMeta?.providerId || 'pokka'}/${model || 'spoken-tts-25'}`,
  )

  const ttsBuiltPayload = $derived.by(() => {
    const parsedSeed = ttsSeed.trim() !== '' && Number.isFinite(Number(ttsSeed)) ? Math.floor(Number(ttsSeed)) : undefined
    const effectiveVoice = ttsCustomVoice.trim() || ttsVoice.trim() || ttsLang || 'ur'
    const isClone = effectiveVoice.startsWith('clone:')
    return {
      model: ttsApiModelId,
      input: ttsText.trim(),
      voice: effectiveVoice,
      ...(ttsLang && !isClone ? { language: ttsLang } : {}),
      ...(ttsRegion && !isClone ? { variety: ttsRegion } : {}),
      temp: Number(ttsTemp),
      pause_seconds: Number(ttsPauseSec),
      paragraph_pause_seconds: Number(ttsParagraphPauseSec),
      trim_silence: ttsTrimSilence,
      split_by_sentence: ttsSplitBySentence,
      ...(parsedSeed !== undefined ? { seed: parsedSeed } : {}),
    }
  })

  function selectTtsLang(lg: string) {
    ttsLang = lg
    ttsRegion = ''
    ttsCustomVoice = ''
    const firstVoice = SPOKEN_TTS_NATIVE_VOICES.find((v) => v.lang === lg)
    ttsVoice = firstVoice?.id || lg
    const sample = SPOKEN_TTS_SAMPLE_TEXTS[lg]
    if (sample) ttsText = sample
    ttsDropdownOpen = null
  }

  function selectTtsRegion(reg: string) {
    ttsRegion = reg
    ttsCustomVoice = ''
    const firstMatch = SPOKEN_TTS_NATIVE_VOICES.find((v) => v.lang === ttsLang && (!reg || v.variety === reg))
    if (firstMatch) ttsVoice = firstMatch.id
    ttsDropdownOpen = null
  }

  function selectTtsVoice(voiceId: string) {
    ttsVoice = voiceId
    ttsCustomVoice = ''
    ttsDropdownOpen = null
  }

  function pcmChunksToWavBlob(chunks: Int16Array[], sampleRate = 24000): Blob {
    let totalSamples = 0
    for (const c of chunks) totalSamples += c.length
    const dataBytes = totalSamples * 2
    const buf = new ArrayBuffer(44 + dataBytes)
    const view = new DataView(buf)
    const writeStr = (off: number, s: string) => {
      for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i))
    }
    writeStr(0, 'RIFF')
    view.setUint32(4, 36 + dataBytes, true)
    writeStr(8, 'WAVE')
    writeStr(12, 'fmt ')
    view.setUint32(16, 16, true)
    view.setUint16(20, 1, true)
    view.setUint16(22, 1, true)
    view.setUint32(24, sampleRate, true)
    view.setUint32(28, sampleRate * 2, true)
    view.setUint16(32, 2, true)
    view.setUint16(34, 16, true)
    writeStr(36, 'data')
    view.setUint32(40, dataBytes, true)
    const out = new Int16Array(buf, 44, totalSamples)
    let offset = 0
    for (const c of chunks) {
      out.set(c, offset)
      offset += c.length
    }
    return new Blob([buf], { type: 'audio/wav' })
  }

  async function runTtsGenerate() {
    const text = ttsText.trim()
    if (!text || ttsRunning || ttsStreaming) return
    saveKey()
    const key = apiKey.trim()
    ttsRunning = true
    ttsError = ''
    ttsElapsedMs = 0
    ttsStats = null
    if (ttsAudioUrl && ttsAudioUrl.startsWith('blob:')) {
      URL.revokeObjectURL(ttsAudioUrl)
    }
    ttsAudioUrl = ''
    const started = performance.now()
    const timer = setInterval(() => {
      ttsElapsedMs = Math.round(performance.now() - started)
    }, 100)
    const endpointPath = '/v1/audio/speech?response_format=json'
    const payload = ttsBuiltPayload
    lastRequestDump = JSON.stringify(
      {
        method: 'POST',
        url: typeof window !== 'undefined' ? `${window.location.origin}${endpointPath}` : endpointPath,
        headers: {
          'Content-Type': 'application/json',
          ...(key ? { Authorization: `Bearer ${key.slice(0, 8)}••••${key.slice(-4)}` } : {}),
        },
        body: payload,
      },
      null,
      2,
    )
    try {
      const res = await fetch(endpointPath, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(key ? { Authorization: `Bearer ${key}` } : {}),
          'X-Gateway-Debug': '1',
          ...(scope.selectedWebsiteId !== 'all' ? { 'X-Project-Id': scope.selectedWebsiteId } : {}),
          ...(selectedUser?.id ? { 'X-User-Id': selectedUser.id } : {}),
        },
        body: JSON.stringify(payload),
      })
      lastStatus = res.status
      const hdrs: Array<{ name: string; value: string }> = []
      res.headers.forEach((value, name) => hdrs.push({ name, value }))
      lastHeadersList = hdrs.sort((a, b) => a.name.localeCompare(b.name))
      const rawText = await res.text().catch(() => '')
      let body: Record<string, unknown> | null = null
      try {
        body = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null
      } catch {
        body = null
      }
      const totalMs = Math.round(performance.now() - started)
      ttsLastGenMs = totalMs
      lastLatencyMs = totalMs
      lastResponseDump = body ? JSON.stringify({ ...body, audio: body.audio ? '<base64 wav>' : undefined }, null, 2) : rawText
      if (!res.ok || !body?.audio) {
        const errObj = (body?.error as Record<string, unknown> | undefined) || null
        throw new Error(String(errObj?.message || rawText || `HTTP ${res.status}`))
      }
      const dur = Number(body.duration_s) || 0
      const genS = Number(body.gen_s) || totalMs / 1000
      const costUsd = (Number(body.costMicros) || 0) / 1_000_000
      const promptToks = Math.ceil(text.length / 4)
      ttsAudioUrl = `data:audio/wav;base64,${String(body.audio)}`
      ttsStats = {
        duration_s: Number(dur.toFixed(2)),
        gen_s: Number(genS.toFixed(2)),
        rt: Number(body.rt) || (dur > 0 ? Number((genS / dur).toFixed(2)) : 0),
        ttfa_ms: Math.round(Number(body.ttfa_ms) || totalMs),
        chunks: 1,
        chars_per_sec: genS > 0 ? Math.round(text.length / genS) : 0,
        costUsd,
        promptTokens: promptToks,
        sample_rate: Number(body.sample_rate) || 24000,
        backend: body.backend ? String(body.backend) : undefined,
      }
      ttsUsageTotals = {
        input: ttsUsageTotals.input + promptToks,
        outputSec: Math.round((ttsUsageTotals.outputSec + dur) * 10) / 10,
        requests: ttsUsageTotals.requests + 1,
        costUsd: ttsUsageTotals.costUsd + costUsd,
      }
    } catch (e) {
      ttsError = e instanceof Error ? e.message : String(e)
      ttsLastGenMs = Math.round(performance.now() - started)
    } finally {
      clearInterval(timer)
      ttsRunning = false
    }
  }

  async function runTtsStream() {
    const text = ttsText.trim()
    if (!text || ttsRunning || ttsStreaming) return
    saveKey()
    const key = apiKey.trim()
    ttsStreaming = true
    ttsError = ''
    ttsStreamStatus = 'Connecting live stream…'
    ttsStreamChunks = []
    ttsStreamSegments = []
    ttsStreamTotalDurationMs = 0
    ttsStreamTtfaMs = 0
    ttsStreamDoneMs = 0
    ttsStats = null
    if (ttsAudioUrl && ttsAudioUrl.startsWith('blob:')) {
      URL.revokeObjectURL(ttsAudioUrl)
    }
    ttsAudioUrl = ''
    const started = performance.now()
    const endpointPath = '/v1/audio/speech'
    const streamPayload: Record<string, unknown> = {
      ...ttsBuiltPayload,
      stream: true,
      ...(ttsStreamChunkTokens ? { max_tokens_per_chunk: Number(ttsStreamChunkTokens) } : {}),
    }
    lastRequestDump = JSON.stringify(
      {
        method: 'POST',
        url: typeof window !== 'undefined' ? `${window.location.origin}${endpointPath}` : endpointPath,
        headers: {
          'Content-Type': 'application/json',
          ...(key ? { Authorization: `Bearer ${key.slice(0, 8)}••••${key.slice(-4)}` } : {}),
        },
        body: streamPayload,
      },
      null,
      2,
    )
    let audioCtx: AudioContext | null = null
    try {
      const res = await fetch(endpointPath, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(key ? { Authorization: `Bearer ${key}` } : {}),
          'X-Gateway-Debug': '1',
          ...(scope.selectedWebsiteId !== 'all' ? { 'X-Project-Id': scope.selectedWebsiteId } : {}),
          ...(selectedUser?.id ? { 'X-User-Id': selectedUser.id } : {}),
        },
        body: JSON.stringify(streamPayload),
      })
      lastStatus = res.status
      const hdrs: Array<{ name: string; value: string }> = []
      res.headers.forEach((value, name) => hdrs.push({ name, value }))
      lastHeadersList = hdrs.sort((a, b) => a.name.localeCompare(b.name))
      if (!res.ok || !res.body) {
        const rawErr = await res.text().catch(() => '')
        let parsed: Record<string, any> | null = null
        try { parsed = rawErr ? JSON.parse(rawErr) : null } catch {}
        lastResponseDump = parsed ? JSON.stringify(parsed, null, 2) : rawErr
        throw new Error(String(parsed?.error?.message || rawErr || `Stream HTTP ${res.status}`))
      }
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      audioCtx = new AudioCtx()
      let nextPlayTime = audioCtx.currentTime
      let sampleRate = 24000
      let ttfaMs = 0
      let chunkCount = 0
      let totalDurationMs = 0
      const allChunks: Int16Array[] = []
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() || ''
        for (const raw of lines) {
          const line = raw.trim()
          if (!line) continue
          let msg: any
          try { msg = JSON.parse(line) } catch { continue }
          if (msg.type === 'error') throw new Error(msg.error || 'Stream error')
          if (msg.type === 'chunk' && msg.pcm16_b64) {
            chunkCount += 1
            sampleRate = Number(msg.sample_rate) || 24000
            if (chunkCount === 1) {
              ttfaMs = Number(msg.elapsed_ms) || Math.round(performance.now() - started)
              ttsStreamTtfaMs = ttfaMs
            }
            const durMs = Number(msg.duration_ms) || 0
            const elapMs = Number(msg.elapsed_ms) || 0
            totalDurationMs += durMs
            ttsStreamTotalDurationMs = totalDurationMs
            const bin = atob(msg.pcm16_b64)
            const bytes = new Uint8Array(bin.length)
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
            const i16 = new Int16Array(bytes.buffer)
            allChunks.push(i16)
            ttsStreamChunks = [
              ...ttsStreamChunks,
              {
                index: chunkCount,
                durationMs: durMs,
                elapsedMs: elapMs,
                bytes: bytes.length,
                text: msg.text ? String(msg.text) : undefined,
              },
            ]
            const f32 = new Float32Array(i16.length)
            for (let i = 0; i < i16.length; i++) f32[i] = i16[i] / 32768.0
            const audioBuf = audioCtx.createBuffer(1, f32.length, sampleRate)
            audioBuf.copyToChannel(f32, 0)
            const src = audioCtx.createBufferSource()
            src.buffer = audioBuf
            src.playbackRate.value = ttsPlaybackSpeed
            src.connect(audioCtx.destination)
            const startAt = Math.max(audioCtx.currentTime, nextPlayTime)
            src.start(startAt)
            nextPlayTime = startAt + audioBuf.duration / ttsPlaybackSpeed
            ttsStreamStatus = `Streaming chunk #${chunkCount} · First chunk ${(ttfaMs / 1000).toFixed(2)}s / ${Math.round(ttfaMs)} ms`
          } else if (msg.type === 'segment') {
            const segIdx = Number(msg.index) || ttsStreamSegments.length + 1
            const segText = String(msg.text || '')
            ttsStreamSegments = [
              ...ttsStreamSegments,
              {
                index: segIdx,
                text: segText,
                tokens: Number(msg.tokens) || 0,
                seconds: Number(msg.seconds) || 0,
                elapsedMs: Number(msg.elapsed_ms) || 0,
              },
            ]
            if (segText) {
              ttsStreamChunks = ttsStreamChunks.map((ch) =>
                ch.index === segIdx && !ch.text ? { ...ch, text: segText } : ch,
              )
            }
          } else if (msg.type === 'done') {
            if (Array.isArray(msg.segments) && msg.segments.length > ttsStreamSegments.length) {
              ttsStreamSegments = msg.segments.map((s: any, i: number) => ({
                index: Number(s.index) || i + 1,
                text: String(s.text || ''),
                tokens: Number(s.tokens) || 0,
                seconds: Number(s.seconds) || 0,
                elapsedMs: Number(msg.total_ms) || 0,
              }))
            }
            ttsStreamDoneMs = Number(msg.total_ms) || Math.round(performance.now() - started)
          }
        }
      }
      const totalMs = ttsStreamDoneMs || Math.round(performance.now() - started)
      const genS = totalMs / 1000
      const durS = totalDurationMs / 1000
      lastLatencyMs = totalMs
      ttsLastGenMs = totalMs
      if (allChunks.length > 0) {
        const blob = pcmChunksToWavBlob(allChunks, sampleRate)
        ttsAudioUrl = URL.createObjectURL(blob)
      }
      const promptToks = Math.ceil(text.length / 4)
      ttsStats = {
        duration_s: Number(durS.toFixed(2)),
        gen_s: Number(genS.toFixed(2)),
        rt: durS > 0 ? Number((genS / durS).toFixed(2)) : 0,
        ttfa_ms: Math.round(ttfaMs),
        chunks: chunkCount,
        chars_per_sec: genS > 0 ? Math.round(text.length / genS) : 0,
        promptTokens: promptToks,
        sample_rate: sampleRate,
      }
      ttsUsageTotals = {
        input: ttsUsageTotals.input + promptToks,
        outputSec: Math.round((ttsUsageTotals.outputSec + durS) * 10) / 10,
        requests: ttsUsageTotals.requests + 1,
        costUsd: ttsUsageTotals.costUsd,
      }
      lastResponseDump = JSON.stringify(
        { stream: true, chunks: chunkCount, ttfa_ms: Math.round(ttfaMs), total_ms: totalMs, duration_s: Number(durS.toFixed(2)), sample_rate: sampleRate },
        null,
        2,
      )
      ttsStreamStatus = `Completed · ${chunkCount} chunks · ${durS.toFixed(2)}s audio in ${genS.toFixed(2)}s`
    } catch (e) {
      ttsError = e instanceof Error ? e.message : String(e)
      ttsStreamStatus = ''
    } finally {
      ttsStreaming = false
      if (audioCtx) {
        setTimeout(() => {
          void audioCtx?.close().catch(() => {})
        }, 1200)
      }
    }
  }

  async function runSttTranscribe() {
    if (!sttFile || sttRunning) return
    saveKey()
    const key = apiKey.trim()
    sttRunning = true
    sttError = ''
    sttOutputText = ''
    sttOutputRaw = ''
    sttResultMeta = null
    sttElapsedMs = 0
    const started = performance.now()
    const timer = setInterval(() => {
      sttElapsedMs = Math.round(performance.now() - started)
    }, 100)
    const sttPath = '/v1/audio/transcriptions'
    const fd = new FormData()
    fd.append('model', model)
    fd.append('file', sttFile)
    if (sttLanguage.trim()) fd.append('language', sttLanguage.trim())
    if (sttModelId.trim()) fd.append('modelId', sttModelId.trim())
    if (sttFormat) fd.append('response_format', sttFormat)
    if (sttPrompt.trim()) fd.append('prompt', sttPrompt.trim())
    if (sttTemp > 0) fd.append('temperature', String(sttTemp))
    lastRequestDump = JSON.stringify(
      {
        method: 'POST',
        url: typeof window !== 'undefined' ? `${window.location.origin}${sttPath}` : sttPath,
        headers: {
          ...(key ? { Authorization: `Bearer ${key.slice(0, 8)}••••${key.slice(-4)}` } : {}),
        },
        file: { name: sttFile.name, size: sttFile.size, type: sttFile.type },
        model,
        language: sttLanguage.trim() || 'auto',
        ...(sttModelId.trim() ? { modelId: sttModelId.trim() } : {}),
        response_format: sttFormat,
        prompt: sttPrompt.trim() || undefined,
        temperature: sttTemp || undefined,
      },
      null,
      2,
    )
    try {
      const res = await fetch(sttPath, {
        method: 'POST',
        headers: {
          ...(key ? { Authorization: `Bearer ${key}` } : {}),
          'X-Gateway-Debug': '1',
          ...(scope.selectedWebsiteId !== 'all' ? { 'X-Project-Id': scope.selectedWebsiteId } : {}),
          ...(selectedUser?.id ? { 'X-User-Id': selectedUser.id } : {}),
        },
        body: fd,
      })
      lastStatus = res.status
      const hdrs: Array<{ name: string; value: string }> = []
      res.headers.forEach((value, name) => hdrs.push({ name, value }))
      lastHeadersList = hdrs.sort((a, b) => a.name.localeCompare(b.name))
      const rawText = await res.text().catch(() => '')
      let parsed: Record<string, unknown> | null = null
      try {
        parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null
      } catch {
        parsed = null
      }
      const totalMs = Math.round(performance.now() - started)
      sttLastGenMs = totalMs
      lastLatencyMs = totalMs
      sttOutputRaw = parsed ? JSON.stringify(parsed, null, 2) : rawText
      lastResponseDump = sttOutputRaw
      if (!res.ok) {
        const errObj = (parsed?.error as Record<string, unknown> | undefined) || null
        throw new Error(String(errObj?.message || rawText || `HTTP ${res.status}`))
      }
      sttOutputText = String(parsed?.text ?? rawText ?? '').trim()
      const dur = Number(parsed?.duration) || 0
      const genS = Number(parsed?.gen_s) || totalMs / 1000
      const rt = Number(parsed?.rt) || (dur > 0 ? Number((genS / dur).toFixed(2)) : 0)
      const costUsd = parsed?.costMicros !== undefined ? (Number(parsed.costMicros) || 0) / 1_000_000 : undefined
      const hdrPack = res.headers.get('x-pack-id') || ''
      sttResultMeta = {
        language: parsed?.language ? String(parsed.language) : sttLanguage || 'auto',
        detectedLanguage: parsed?.detected_language ? String(parsed.detected_language) : null,
        packId: parsed?.packId ? String(parsed.packId) : (hdrPack || sttModelId || undefined),
        duration: dur ? Number(dur.toFixed(2)) : undefined,
        genSeconds: Number(genS.toFixed(2)),
        rt: rt ? Number(rt.toFixed(2)) : undefined,
        costUsd,
      }
      const wordCount = sttOutputText ? sttOutputText.split(/\s+/).length : 0
      sttUsageTotals = {
        inputSec: Math.round((sttUsageTotals.inputSec + dur) * 10) / 10,
        words: sttUsageTotals.words + wordCount,
        requests: sttUsageTotals.requests + 1,
        costUsd: sttUsageTotals.costUsd + (costUsd || 0),
      }
    } catch (e) {
      sttError = e instanceof Error ? e.message : String(e)
      sttLastGenMs = Math.round(performance.now() - started)
    } finally {
      clearInterval(timer)
      sttRunning = false
    }
  }

  async function loadTinyasrPacksIfNeeded() {
    if (sttPacksLoaded) return
    sttPacksLoaded = true
    try {
      const res = await fetch('/api/media-providers/builtin/tinyasr/status', {
        credentials: 'include',
      })
      if (!res.ok) return
      const data = (await res.json().catch(() => null)) as { models?: Array<Record<string, unknown>> } | null
      if (Array.isArray(data?.models)) {
        sttPacks = data.models.map((m) => ({
          id: String(m.id || ''),
          label: String(m.label || m.id || ''),
          languages: Array.isArray(m.languages) ? m.languages.map((l) => String(l)) : [],
          installed: Boolean(m.installed),
          loaded: Boolean(m.loaded),
          featured: Boolean(m.featured),
        })).filter((m) => m.id)
      }
    } catch {
      // ignore pack list errors in playground
    }
  }

  async function loadTtsClonesIfNeeded() {
    if (ttsClonesLoaded) return
    ttsClonesLoaded = true
    try {
      const qs = scope.selectedWebsiteId !== 'all' ? `?projectId=${encodeURIComponent(scope.selectedWebsiteId)}` : ''
      const res = await fetch(`/api/media-providers/builtin/spoken-tts-25/clones${qs}`, {
        credentials: 'include',
      })
      if (!res.ok) return
      const data = (await res.json().catch(() => null)) as { clones?: Array<Record<string, unknown>> } | null
      if (Array.isArray(data?.clones)) {
        ttsClones = data.clones
          .filter((c) => c.showInDropdown !== false)
          .map((c) => ({
            id: String(c.id || `clone:${c.name || ''}`),
            name: String(c.name || c.id || 'clone'),
            lang: String(c.lang || 'all'),
            scope: c.scope ? String(c.scope) : undefined,
          }))
          .filter((c) => c.name)
      }
    } catch {
      // ignore clone list errors in playground
    }
  }

  $effect(() => {
    if (isTtsMode) {
      void loadTtsClonesIfNeeded()
    }
    if (isSttMode) {
      void loadTinyasrPacksIfNeeded()
    } else if (sttStreamActive) {
      void stopSttLiveStream(false)
    }
  })

  onDestroy(() => {
    void stopSttLiveStream(false)
    if (sttRecordTimer) {
      clearInterval(sttRecordTimer)
      sttRecordTimer = null
    }
    if (sttPreviewUrl) {
      URL.revokeObjectURL(sttPreviewUrl)
      sttPreviewUrl = ''
    }
  })
  let selectedCapabilities = $state<string[]>(['text'])
  let openMenu = $state<'user' | 'model' | null>(null)
  let rightTab = $state<'manage' | 'logs'>('manage')
  let mobileSheetOpen = $state(false)

  let allUsers = $state<ResellerUser[]>([])
  let allApiKeys = $state<APIKey[]>([])
  let allPlans = $state<Plan[]>([])
  let curationModels = $state<CurationModelItem[]>([])
  let loadingData = $state(false)

  let selectedUserId = $state('')
  let userSearch = $state('')
  let modelSearch = $state('')
  let selectedPlanId = $state('')

  const scope = getWebsiteScope()

  const CAPABILITIES = [
    { id: 'text', label: 'Text', icon: 'chat' },
    { id: 'code', label: 'Code', icon: 'code' },
    { id: 'vision', label: 'Vision', icon: 'visibility' },
    { id: 'image', label: 'Image', icon: 'image' },
    { id: 'audio', label: 'Audio', icon: 'graphic_eq' },
    { id: 'video', label: 'Video', icon: 'videocam' },
    { id: 'tts', label: 'TTS', icon: 'record_voice_over' },
    { id: 'stt', label: 'STT', icon: 'mic' },
    { id: 'reasoning', label: 'Reasoning', icon: 'psychology' },
    { id: 'search', label: 'Search', icon: 'travel_explore' },
    { id: 'embedded', label: 'Embedded', icon: 'data_array' },
    { id: 'jailbreak', label: 'Jailbreak', icon: 'lock_open' },
  ] as const

  const CAPABILITY_IDS = new Set<string>(CAPABILITIES.map((c) => c.id))

  function inferModelCapabilities(m: {
    id: string
    name: string
    providerId?: string
    rawCaps?: unknown
  }): string[] {
    let raw = m.rawCaps
    if (typeof raw === 'string' && raw.trim()) {
      try {
        raw = JSON.parse(raw)
      } catch {
        raw = null
      }
    }
    if (Array.isArray(raw) && raw.length > 0) {
      const parsed = raw
        .map((c) => String(c || '').trim().toLowerCase())
        .map((c) => (c === 'embedding' ? 'embedded' : c))
        .filter((c) => CAPABILITY_IDS.has(c))
      if (parsed.length > 0) return Array.from(new Set(parsed))
    }
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const obj = raw as Record<string, unknown>
      const out = new Set<string>()
      for (const [k, v] of Object.entries(obj)) {
        if (v !== true) continue
        const key = k.trim().toLowerCase()
        const mapped = key === 'embedding' ? 'embedded' : key
        if (CAPABILITY_IDS.has(mapped)) out.add(mapped)
      }
      if (obj.billingMode === 'stt') out.add('stt')
      if (obj.billingMode === 'tts') out.add('tts')
      if (out.size > 0) return Array.from(out)
    }

    const pid = String(m.providerId || '').trim().toLowerCase()
    const hay = `${pid} ${m.id} ${m.name}`.toLowerCase()
    const caps = new Set<string>()

    if (pid === 'tinyasr' || /(tinyasr|whisper|transcribe|\bstt\b|\basr\b)/.test(hay)) {
      caps.add('stt')
    }
    if (pid === 'pokka' || /(pokka|spoken-tts|speech|voice|\btts\b)/.test(hay)) {
      caps.add('tts')
    }
    if (/(embed|embedding)/.test(hay)) caps.add('embedded')
    if (/(image|dall|flux|midjourney|banana)/.test(hay)) caps.add('image')
    if (/(video|sora|veo|runway)/.test(hay)) caps.add('video')
    if (/(search|perplexity|sonar)/.test(hay)) caps.add('search')

    if (pid && !caps.has('stt') && !caps.has('tts')) {
      const cat = PROVIDER_CATALOG.find(
        (p) => p.id.toLowerCase() === pid || (p.alias || '').toLowerCase() === pid,
      )
      const kinds = cat?.serviceKinds
      if (Array.isArray(kinds) && kinds.length > 0 && !kinds.includes('llm')) {
        if (kinds.includes('stt')) caps.add('stt')
        if (kinds.includes('tts')) caps.add('tts')
        if (kinds.includes('embedding')) caps.add('embedded')
        if (kinds.includes('image')) caps.add('image')
        if (kinds.includes('video')) caps.add('video')
        if (kinds.includes('webSearch')) caps.add('search')
      }
    }

    const isMediaOnly =
      pid === 'tinyasr' ||
      pid === 'pokka' ||
      caps.has('stt') ||
      caps.has('tts') ||
      caps.has('embedded') ||
      caps.has('image') ||
      caps.has('video')

    if (!isMediaOnly) {
      caps.add('text')
      if (/(code|coder|codex|deepseek|sonnet|opus|grok|glm)/.test(hay)) caps.add('code')
      if (/(reason|think|o1|o3|r1|grok-4|deepseek-v4)/.test(hay)) caps.add('reasoning')
      if (/(vision|vl|4o|gemini|claude|grok-4)/.test(hay)) caps.add('vision')
    }

    return caps.size > 0 ? Array.from(caps) : ['text']
  }

  onMount(() => {
    void loadPlaygroundData()
  })

  async function loadPlaygroundData() {
    loadingData = true
    try {
      const [usersRes, keysRes, plansRes, curationRes] = await Promise.all([
        api.getResellerUsers().catch(() => ({ users: [] })),
        api.getApiKeys().catch(() => []),
        api.getPlans().catch(() => ({ plans: [] })),
        api.getModelCuration().catch(() => ({ models: [], providers: [] })),
        loadProviderCatalog().catch(() => []),
      ])
      allUsers = (usersRes?.users ?? []).slice().sort((a, b) => {
        const ta = Date.parse(a.createdAt || a.updatedAt || '') || 0
        const tb = Date.parse(b.createdAt || b.updatedAt || '') || 0
        return tb - ta
      })
      allApiKeys = Array.isArray(keysRes) ? keysRes : []
      allPlans = plansRes?.plans ?? []
      curationModels = curationRes?.models ?? []

      if (apiKey.trim()) {
        const trimmed = apiKey.trim()
        const matchedKey = await api.lookupApiKey(trimmed).catch(() => null)
        let matchedUser =
          (matchedKey?.userId ? allUsers.find((u) => u.id === matchedKey.userId) : undefined) ||
          allUsers.find((u) => u.apiKey === trimmed)
        if (!matchedUser) {
          const freshUsersRes = await api.getResellerUsers().catch(() => null)
          if (freshUsersRes?.users) {
            allUsers = freshUsersRes.users.slice().sort((a, b) => {
              const ta = Date.parse(a.createdAt || a.updatedAt || '') || 0
              const tb = Date.parse(b.createdAt || b.updatedAt || '') || 0
              return tb - ta
            })
            matchedUser =
              (matchedKey?.userId ? allUsers.find((u) => u.id === matchedKey.userId) : undefined) ||
              allUsers.find((u) => u.apiKey === trimmed)
          }
        }
        if (matchedUser) {
          selectedUserId = matchedUser.id
          selectedPlanId = resolveUserPlanId(matchedUser)
        }
      }
      if (selectedUserId && !filteredNewestUsers.some((u) => u.id === selectedUserId)) {
        selectedUserId = ''
      }
      if (!model && visibleModelOptions.length > 0) {
        selectModelOption(visibleModelOptions[0])
      }
    } finally {
      loadingData = false
    }
  }

  let filteredNewestUsers = $derived.by(() => {
    // Exclude top-level project rows (e.g. usr-1 / usr-2 whose userEmail is a domain without '@')
    let list = allUsers.filter((u) => Boolean(u.userEmail && u.userEmail.includes('@')) || u.id.startsWith('usr_'))
    if (scope.selectedWebsiteId !== 'all') {
      const projSub = scope.activeWebsite?.projectApiLink || ''
      list = list.filter((u) => {
        const uWebsiteId = (u as unknown as { websiteId?: string | null }).websiteId
        return (
          u.projectApiLink === scope.selectedWebsiteId ||
          u.projectId === scope.selectedWebsiteId ||
          (projSub && u.projectApiLink === projSub) ||
          uWebsiteId === scope.selectedWebsiteId
        )
      })
    }
    const q = userSearch.trim().toLowerCase()
    if (q) {
      list = list.filter((u) => {
        const planName = String(parsePlanSetup(u.planSetup)?.planName || '')
        return [u.userName, u.id, u.userEmail, planName].some((v) => (v || '').toLowerCase().includes(q))
      })
    }
    return list.slice(0, 10)
  })

  let selectedUser = $derived(allUsers.find((u) => u.id === selectedUserId) || null)

  let scopedPlans = $derived.by(() =>
    allPlans.filter(
      (p) => scope.selectedWebsiteId === 'all' || !p.websiteId || p.websiteId === scope.selectedWebsiteId,
    ),
  )

  function parsePlanSetup(raw: unknown): Record<string, any> | null {
    if (!raw) return null
    if (typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, any>
    if (typeof raw === 'string') {
      try {
        const parsed = JSON.parse(raw)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, any>
      } catch {}
    }
    return null
  }

  let selectedUserPlanSetup = $derived(parsePlanSetup(selectedUser?.planSetup))

  let selectedPlan = $derived(allPlans.find((p) => p.id === selectedPlanId) || null)

  interface PlaygroundModelOption {
    id: string
    name: string
    alias: string
    providerId: string
    contextWindow: number
    rpmLimit?: number
    maxQueueReq?: number
    tokenLimit?: number
    usedTokens?: number
    remainingTokens?: number | null
    capabilities: string[]
  }

  let visibleModelOptions = $derived.by((): PlaygroundModelOption[] => {
    const byKey = new Map<string, CurationModelItem>()
    for (const cm of curationModels) {
      const full = `${cm.providerId}/${cm.originalModelId}`.toLowerCase()
      const pipeKey = `${cm.providerId}::${cm.originalModelId}`.toLowerCase()
      if (cm.id) byKey.set(String(cm.id).toLowerCase(), cm)
      byKey.set(pipeKey, cm)
      byKey.set(full, cm)
      byKey.set(cm.originalModelId.toLowerCase(), cm)
      if (cm.forShowModelId) byKey.set(cm.forShowModelId.toLowerCase(), cm)
      if (cm.forShowModelName) byKey.set(cm.forShowModelName.toLowerCase(), cm)
    }

    const toOption = (
      rawTarget: string,
      rule?: {
        modelName?: string
        rpmLimit?: number
        maxQueueReq?: number
        tokenLimit?: number
        usedTokens?: number
        remainingTokens?: number | null
      },
    ): PlaygroundModelOption => {
      const needle = rawTarget.trim().toLowerCase()
      const cm = byKey.get(needle) || byKey.get(needle.replace('/', '::')) || byKey.get(needle.replace('::', '/'))
      const id = cm ? ((cm.forShowModelName || '').trim() || cm.originalModelId) : (rule?.modelName || rawTarget)
      const name = cm
        ? (cm.forShowModelId || cm.forShowModelName || cm.originalModelName || cm.originalModelId)
        : rule?.modelName || (rawTarget.includes('/') ? rawTarget.slice(rawTarget.indexOf('/') + 1) : rawTarget)
      const contextWindow = cm ? Number(cm.forShowContextWindow || cm.originalContextWindow || 0) : 0
      const providerId =
        cm?.providerId ||
        (rawTarget.includes('/')
          ? rawTarget.split('/')[0]
          : rawTarget.includes('::')
            ? rawTarget.split('::')[0]
            : '')
      const rawCaps = cm?.capabilities
      return {
        id,
        name,
        alias: cm?.forShowModelName || '',
        providerId,
        contextWindow,
        rpmLimit: rule?.rpmLimit,
        maxQueueReq: rule?.maxQueueReq,
        tokenLimit: rule?.tokenLimit,
        usedTokens: rule?.usedTokens,
        remainingTokens: rule?.remainingTokens,
        capabilities: inferModelCapabilities({ id, name, providerId, rawCaps }),
      }
    }

    // 1. Prefer purchased plan snapshot from `selectedUser.planSetup` when it matches the active plan
    const setupMatchesSelectedPlan =
      !selectedPlan ||
      !selectedUserPlanSetup?.planName ||
      String(selectedUserPlanSetup.planName).trim().toLowerCase() === selectedPlan.name.toLowerCase()
    const setupModels =
      setupMatchesSelectedPlan && Array.isArray(selectedUserPlanSetup?.assignedModels)
        ? selectedUserPlanSetup.assignedModels
        : []
    if (setupModels.length > 0) {
      const map = new Map<string, PlaygroundModelOption>()
      for (const r of setupModels) {
        const ref = String(r?.refidfrompipemodel || r?.selectedPipeModelId || r?.modelId || r?.model || r?.modelName || '').trim()
        if (!ref) continue
        const opt = toOption(ref, r)
        map.set(opt.id.toLowerCase(), opt)
      }
      if (map.size > 0) return Array.from(map.values())
    }

    // 2. Otherwise use the matched `plans` row
    if (selectedPlan) {
      const map = new Map<string, PlaygroundModelOption>()
      for (const r of selectedPlan.assignedModels ?? []) {
        const ref = String(r?.refidfrompipemodel || r?.selectedPipeModelId || r?.modelId || r?.model || r?.modelName || '').trim()
        if (!ref) continue
        const opt = toOption(ref, r)
        map.set(opt.id.toLowerCase(), opt)
      }
      for (const am of selectedPlan.allowedModels ?? []) {
        if (!am) continue
        const opt = toOption(am)
        if (!map.has(opt.id.toLowerCase())) {
          map.set(opt.id.toLowerCase(), opt)
        }
      }
      return Array.from(map.values())
    }

    // 3. Fallback to all active pipe models
    return curationModels
      .filter((m) => m.isActive !== false && m.isActive !== 0)
      .map((cm) => toOption(`${cm.providerId}::${cm.originalModelId}`))
  })

  let filteredModelOptions = $derived.by(() => {
    const q = modelSearch.trim().toLowerCase()
    if (!q) return visibleModelOptions
    return visibleModelOptions.filter((m) =>
      [m.name, m.id, m.alias, m.providerId].some((v) => (v || '').toLowerCase().includes(q)),
    )
  })

  let selectedModelMeta = $derived(
    visibleModelOptions.find((m) => m.id === model || m.alias === model) || null,
  )

  let modelSummaryLine = $derived.by(() => {
    if (!selectedModelMeta) return ''
    const parts = [
      selectedModelMeta.name,
      selectedModelMeta.id,
      selectedModelMeta.contextWindow > 0 ? `${fmtTokens(selectedModelMeta.contextWindow)} ctx` : 'N/A ctx',
      ...selectedModelMeta.capabilities.map(
        (c) => CAPABILITIES.find((x) => x.id === c)?.label || c,
      ),
    ]
    return parts.join(', ')
  })

  function resolveUserPlanId(u: ResellerUser): string {
    const setup = parsePlanSetup(u.planSetup)
    const setupId = String(setup?.planId || '').trim().toLowerCase()
    const setupName = String(setup?.planName || '').trim().toLowerCase()
    const findPlan = (c: string) =>
      scopedPlans.find((p) => p.id.toLowerCase() === c || p.name.toLowerCase() === c) ||
      allPlans.find((p) => p.id.toLowerCase() === c || p.name.toLowerCase() === c)
    const idMatch = setupId ? findPlan(setupId) : undefined
    const nameMatch = setupName ? findPlan(setupName) : undefined
    if (nameMatch && (!idMatch || idMatch.id !== nameMatch.id)) {
      return nameMatch.id
    }
    if (idMatch) return idMatch.id
    return setup?.planId ? String(setup.planId) : ''
  }

  async function selectUser(u: ResellerUser) {
    if (keyLookupTimer) {
      clearTimeout(keyLookupTimer)
      keyLookupTimer = null
    }
    lookingUpUserByKey = false
    selectedUserId = u.id
    openMenu = null
    let userKeys = allApiKeys.filter((k) => k.userId === u.id)
    if (userKeys.length === 0) {
      const freshKeys = await api.getApiKeys().catch(() => null)
      if (Array.isArray(freshKeys)) {
        allApiKeys = freshKeys
        userKeys = freshKeys.filter((k) => k.userId === u.id)
      }
    }
    const activeKey = userKeys.find((k) => k.isActive) || userKeys[0]
    const revealed = activeKey?.id ? await api.revealApiKey(activeKey.id).catch(() => null) : null
    apiKey = revealed?.key || u.apiKey || ''
    saveKey()
    selectedPlanId = resolveUserPlanId(u)
    if (visibleModelOptions.length > 0 && !visibleModelOptions.some((m) => m.id === model)) {
      selectModelOption(visibleModelOptions[0])
    }
  }

  function handleApiKeyInput() {
    saveKey()
    if (keyLookupTimer) {
      clearTimeout(keyLookupTimer)
      keyLookupTimer = null
    }
    const trimmed = apiKey.trim()
    if (!trimmed) {
      lookingUpUserByKey = false
      return
    }
    lookingUpUserByKey = true
    keyLookupTimer = setTimeout(async () => {
      try {
        const matchedKey = await api.lookupApiKey(trimmed).catch(() => null)
        let matchedUser =
          (matchedKey?.userId ? allUsers.find((u) => u.id === matchedKey.userId) : undefined) ||
          allUsers.find((u) => u.apiKey === trimmed)
        if (!matchedUser) {
          const freshUsersRes = await api.getResellerUsers().catch(() => null)
          if (freshUsersRes?.users) {
            allUsers = freshUsersRes.users.slice().sort((a, b) => {
              const ta = Date.parse(a.createdAt || a.updatedAt || '') || 0
              const tb = Date.parse(b.createdAt || b.updatedAt || '') || 0
              return tb - ta
            })
            matchedUser =
              (matchedKey?.userId ? allUsers.find((u) => u.id === matchedKey.userId) : undefined) ||
              allUsers.find((u) => u.apiKey === trimmed)
          }
        }
        if (matchedUser) {
          selectedUserId = matchedUser.id
          selectedPlanId = resolveUserPlanId(matchedUser)
          if (visibleModelOptions.length > 0 && !visibleModelOptions.some((m) => m.id === model)) {
            selectModelOption(visibleModelOptions[0])
          }
        }
      } finally {
        lookingUpUserByKey = false
        keyLookupTimer = null
      }
    }, 1000)
  }

  function selectModelOption(opt: PlaygroundModelOption) {
    model = opt.id
    selectedCapabilities = [...opt.capabilities]
    if (opt.capabilities.includes('tts')) {
      capability = 'tts'
    } else if (opt.capabilities.includes('stt')) {
      capability = 'stt'
    } else if (opt.capabilities.length > 0) {
      capability = opt.capabilities[0] as typeof capability
    }
    modelSearch = ''
    openMenu = null
  }

  let input = $state('')
  let messages = $state<ChatMessage[]>([])
  let expandedDebugIndices = $state<Record<number, boolean>>({})
  let activeDebugViewByIndex = $state<Record<number, DebugPerspective>>({})
  let activeUserTabByIndex = $state<Record<number, UserViewTabId>>({})
  let activeUpstreamTabByIndex = $state<Record<number, UpstreamViewTabId>>({})
  let activeResponsePerspectiveByIndex = $state<Record<number, ResponsePerspective>>({})
  let activeResponseTabByIndex = $state<Record<number, ResponseViewTabId>>({})

  const USER_VIEW_TABS: Array<{ id: UserViewTabId; label: string }> = [
    { id: 'request', label: 'Request & Payload' },
    { id: 'headers', label: 'Headers' },
  ]

  const UPSTREAM_VIEW_TABS: Array<{ id: UpstreamViewTabId; label: string }> = [
    { id: 'provider', label: 'Provider' },
    { id: 'headers', label: 'Headers' },
    { id: 'payload', label: 'Payload' },
  ]

  const RESPONSE_DEBUG_TABS: Array<{ id: ResponseViewTabId; label: string }> = [
    { id: 'full_response', label: 'Full Response' },
    { id: 'response_headers', label: 'Response Headers' },
  ]

  const UPSTREAM_RESPONSE_TABS: Array<{ id: ResponseViewTabId; label: string }> = [
    { id: 'upstream_response', label: 'Actual Response' },
    { id: 'upstream_headers', label: 'Upstream Headers' },
  ]

  function parseJsonHeader<T>(raw?: string): T | null {
    if (!raw) return null
    try {
      const parsed = JSON.parse(raw)
      return parsed && typeof parsed === 'object' ? (parsed as T) : null
    } catch {
      return null
    }
  }

  function formatSentViewJson(
    info: MessageDebugInfo,
    view: DebugPerspective,
    userTab: UserViewTabId,
    upstreamTab: UpstreamViewTabId,
  ): string {
    if (view === 'from_user') {
      return userTab === 'request'
        ? JSON.stringify(info.fromUser.request, null, 2)
        : JSON.stringify(info.fromUser.headers, null, 2)
    }
    if (view === 'bridge') {
      const p = info.toUpstream.provider
      return JSON.stringify(
        {
          requestedModel: p.modelId,
          displayName: p.modelName,
          routedProvider: p.currentProvider,
          upstreamModel: p.upstreamModel,
          connection: p.connection ?? null,
          nodeId: p.nodeId ?? null,
          timeoutMs: p.timeoutMs ?? null,
          proxy: p.proxy ?? { enabled: false },
          checks: p.checks ?? null,
        },
        null,
        2,
      )
    }
    if (upstreamTab === 'provider') {
      const {
        modelId: _mId,
        modelName: _mName,
        connection: _conn,
        nodeId: _nId,
        timeoutMs: _tMs,
        proxy: _proxy,
        checks: _checks,
        ...upstreamOnly
      } = info.toUpstream.provider
      return JSON.stringify(upstreamOnly, null, 2)
    }
    if (upstreamTab === 'headers') {
      return info.toUpstream.headers
        ? JSON.stringify(info.toUpstream.headers, null, 2)
        : '"Waiting for router upstream headers..."'
    }
    return info.toUpstream.payload
      ? JSON.stringify(info.toUpstream.payload, null, 2)
      : '"Waiting for router upstream payload..."'
  }

  function formatBridgeResponseJson(info: MessageDebugInfo): string {
    const p = info.toUpstream.provider
    return JSON.stringify(
      {
        provider: p.currentProvider,
        upstreamModel: p.upstreamModel,
        publicModel: p.modelId,
        displayName: p.modelName,
        status: p.status ?? null,
        latencyMs: p.latencyMs ?? null,
        connection: p.connection ?? null,
        nodeId: p.nodeId ?? null,
        proxy: p.proxy ?? { enabled: false },
        checks: p.checks ?? null,
        debugHeaders: info.responseHeaders ?? null,
      },
      null,
      2,
    )
  }

  const INTERNAL_DEBUG_RESPONSE_HEADERS = new Set([
    'x-jailbreak',
    'x-jailbreak-preset',
    'x-project-id',
    'x-project-system-message',
    'x-key-id',
    'x-provider',
    'x-upstream-config',
    'x-plan-rpm-limit',
    'x-plan-queue-limit',
    'x-cache',
  ])

  function stripInternalDebugHeaders(headers: Record<string, string> | null | undefined): Record<string, string> | null {
    if (!headers) return null
    const clean: Record<string, string> = {}
    for (const [k, v] of Object.entries(headers)) {
      if (!INTERNAL_DEBUG_RESPONSE_HEADERS.has(k.toLowerCase())) clean[k] = v
    }
    return clean
  }

  function formatResponseViewJson(info: MessageDebugInfo, tab: ResponseViewTabId): string {
    if (tab === 'upstream_headers') {
      return info.upstreamResponseHeaders
        ? JSON.stringify(info.upstreamResponseHeaders, null, 2)
        : '"No upstream response headers captured."'
    }
    if (tab === 'upstream_response') {
      const hasMeta = info.upstreamResponseMeta && Object.keys(info.upstreamResponseMeta).length > 0
      if (hasMeta) {
        return JSON.stringify(
          {
            ...info.upstreamResponseMeta,
            headers: info.upstreamResponseHeaders ?? null,
            body: info.actualResponse ?? null,
          },
          null,
          2,
        )
      }
      return info.actualResponse !== null && info.actualResponse !== undefined
        ? typeof info.actualResponse === 'string'
          ? info.actualResponse
          : JSON.stringify(info.actualResponse, null, 2)
        : '"Waiting for upstream response..."'
    }
    if (tab === 'response_headers') {
      return info.responseHeaders
        ? JSON.stringify(stripInternalDebugHeaders(info.responseHeaders), null, 2)
        : '"Waiting for response headers..."'
    }
    if (info.fullResponse !== null && info.fullResponse !== undefined) {
      if (typeof info.fullResponse === 'string') return info.fullResponse
      const cloned = { ...(info.fullResponse as Record<string, unknown>) }
      if (cloned.headers && typeof cloned.headers === 'object' && !Array.isArray(cloned.headers)) {
        cloned.headers = stripInternalDebugHeaders(cloned.headers as Record<string, string>)
      }
      return JSON.stringify(cloned, null, 2)
    }
    return '"Waiting for response..."'
  }
  let sending = $state(false)
  let elapsedMs = $state(0)
  let lastLatencyMs = $state<number | null>(null)

  let sessionUsage = $derived.by(() => {
    let input = 0
    let output = 0
    let cache = 0
    let total = 0
    let responses = 0
    for (const m of messages) {
      if (m.role === 'assistant' && !m.pending && !m.error) {
        responses += 1
        input += m.inputTokens ?? 0
        output += m.outputTokens ?? 0
        cache += m.cacheTokens ?? 0
        total += m.totalTokens ?? ((m.inputTokens ?? 0) + (m.outputTokens ?? 0))
      }
    }
    return { input, output, cache, total, responses }
  })

  let inspectTab = $state<'headers' | 'response' | 'request'>('headers')
  let lastStatus = $state<number | null>(null)
  let lastRequestDump = $state<string>('')
  let lastResponseDump = $state<string>('')
  let lastHeadersList = $state<Array<{ name: string; value: string }>>([])

  const INTERNAL_UPSTREAM_HEADERS = new Set([
    'x-provider',
    'x-upstream-url',
    'x-upstream-model',
    'x-upstream-headers',
    'x-upstream-payload',
  ])

  const userApiHeadersList = $derived(
    lastHeadersList.filter((h) => !INTERNAL_UPSTREAM_HEADERS.has(h.name.toLowerCase())),
  )

  function formatUserApiLogEntry(m: ChatMessage): string {
    if (m.debugInfo) {
      if (m.role === 'user') {
        return JSON.stringify(
          {
            method: m.debugInfo.fromUser.request.method,
            url: '/v1/chat/completions',
            headers: m.debugInfo.fromUser.headers,
            body: m.debugInfo.fromUser.request.payload,
          },
          null,
          2,
        )
      }
      return typeof m.debugInfo.fullResponse === 'string'
        ? m.debugInfo.fullResponse
        : JSON.stringify(m.debugInfo.fullResponse, null, 2)
    }
    return m.requestJson || m.errorJson || m.responseJson || ''
  }

  const isTtsMode = $derived(
    capability === 'tts' ||
      selectedModelMeta?.capabilities?.includes('tts') === true ||
      (selectedModelMeta?.providerId || '').toLowerCase() === 'pokka' ||
      model.toLowerCase().startsWith('pokka/') ||
      model.toLowerCase().includes('spoken-tts'),
  )
  const isSttMode = $derived(
    !isTtsMode &&
      (capability === 'stt' ||
        selectedModelMeta?.capabilities?.includes('stt') === true ||
        (selectedModelMeta?.providerId || '').toLowerCase() === 'tinyasr' ||
        model.toLowerCase().startsWith('tinyasr/') ||
        model.toLowerCase().includes('tinyasr') ||
        /(stt|whisper|transcribe|\basr\b)/.test(model.toLowerCase())),
  )
  const canSend = $derived(
    !!model && !sending && (isSttMode ? sttFile !== null : input.trim().length > 0),
  )

  function saveKey() {
    try {
      localStorage.setItem('cheaprouter_key', apiKey.trim())
    } catch {
      // storage unavailable
    }
  }

  async function send() {
    const text = input.trim()
    if (!canSend) return
    if (!isSttMode && !text) return
    saveKey()
    const key = apiKey.trim()
    const history = messages.filter((m) => !m.pending && !m.error).map((m) => ({ role: m.role, content: m.content }))
    const userDisplay = isSttMode
      ? `Audio: ${sttFile?.name || 'file'}${text ? ` — ${text}` : ''}`
      : text
    messages = [...messages, { role: 'user', content: userDisplay }, { role: 'assistant', content: '', pending: true }]
    input = ''
    sending = true
    elapsedMs = 0
    const started = performance.now()
    const timer = setInterval(() => {
      elapsedMs = Math.round(performance.now() - started)
    }, 100)

    const reqHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
    }
    if (key) reqHeaders.Authorization = `Bearer ${key}`

    const reqBody = {
      model,
      messages: [...history, { role: 'user', content: text }],
    }
    const fullUrl =
      typeof window !== 'undefined' ? `${window.location.origin}/v1/chat/completions` : '/v1/chat/completions'
    const modelName = selectedModelMeta?.name || model
    const maskedHeaders = {
      ...reqHeaders,
      ...(key ? { Authorization: `Bearer ${key.slice(0, 8)}••••${key.slice(-4)}` } : {}),
    }
    const currentProvider =
      selectedModelMeta?.providerId || (model.includes('/') ? model.split('/')[0] : '') || 'direct'
    const isTtsRequest = isTtsMode
    if (isSttMode && sttFile) {
      const sttPath = '/v1/audio/transcriptions'
      const sttUrl = typeof window !== 'undefined' ? `${window.location.origin}${sttPath}` : sttPath
      const fd = new FormData()
      fd.append('model', model)
      fd.append('file', sttFile)
      if (sttLanguage.trim()) fd.append('language', sttLanguage.trim())
      if (sttFormat) fd.append('response_format', sttFormat)
      const effectivePrompt = (text || sttPrompt).trim()
      if (effectivePrompt) fd.append('prompt', effectivePrompt)
      const sttReqJson = JSON.stringify(
        {
          timestamp: new Date().toISOString(),
          method: 'POST',
          url: sttUrl,
          path: sttPath,
          model,
          file: { name: sttFile.name, size: sttFile.size, type: sttFile.type },
          language: sttLanguage.trim() || 'auto',
          response_format: sttFormat,
          prompt: effectivePrompt || undefined,
        },
        null,
        2,
      )
      lastRequestDump = sttReqJson
      const userIdx = messages.length - 2
      messages = messages.map((m, idx) => (idx === userIdx ? { ...m, requestJson: sttReqJson } : m))
      try {
        const res = await fetch(sttPath, {
          method: 'POST',
          headers: {
            ...(key ? { Authorization: `Bearer ${key}` } : {}),
            'X-Gateway-Debug': '1',
            ...(scope.selectedWebsiteId !== 'all' ? { 'X-Project-Id': scope.selectedWebsiteId } : {}),
            ...(selectedUser?.id ? { 'X-User-Id': selectedUser.id } : {}),
          },
          body: fd,
        })
        lastStatus = res.status
        const rawText = await res.text().catch(() => '')
        let parsed: Record<string, unknown> | null = null
        try {
          parsed = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null
        } catch {
          parsed = null
        }
        const totalMs = Math.round(performance.now() - started)
        lastLatencyMs = totalMs
        lastResponseDump = parsed ? JSON.stringify(parsed, null, 2) : rawText
        const lastIdx = messages.length - 1
        if (!res.ok) {
          const errObj = (parsed?.error as Record<string, unknown> | undefined) || null
          const errMsg = String(errObj?.message || rawText || `HTTP ${res.status}`)
          messages = messages.map((m, idx) =>
            idx === lastIdx
              ? { ...m, pending: false, error: true, content: errMsg, status: res.status, latencyMs: totalMs, errorJson: lastResponseDump }
              : m,
          )
        } else {
          const outText = String(parsed?.text ?? rawText ?? '').trim() || '(empty transcription)'
          messages = messages.map((m, idx) =>
            idx === lastIdx
              ? { ...m, pending: false, content: outText, status: res.status, latencyMs: totalMs, responseJson: lastResponseDump }
              : m,
          )
        }
      } catch (e) {
        const totalMs = Math.round(performance.now() - started)
        const lastIdx = messages.length - 1
        messages = messages.map((m, idx) =>
          idx === lastIdx
            ? { ...m, pending: false, error: true, content: e instanceof Error ? e.message : String(e), latencyMs: totalMs }
            : m,
        )
      } finally {
        clearInterval(timer)
        sending = false
      }
      return
    }
    const endpointPath = isTtsRequest ? '/v1/audio/speech?response_format=json' : '/v1/chat/completions'
    const parsedSeed = ttsSeed.trim() !== '' && Number.isFinite(Number(ttsSeed)) ? Math.floor(Number(ttsSeed)) : undefined
    const effectiveVoice = ttsCustomVoice.trim() || ttsVoice.trim() || ttsLang || 'ur'
    const effectiveBody = isTtsRequest
      ? {
          model: model.toLowerCase() === 'spoken-tts-25'
            ? 'spoken-tts-25'
            : model.includes('/')
              ? model
              : `${currentProvider || 'pokka'}/${model}`,
          input: text,
          voice: effectiveVoice,
          ...(ttsLang && !effectiveVoice.startsWith('clone:') ? { language: ttsLang } : {}),
          ...(ttsRegion && !effectiveVoice.startsWith('clone:') ? { variety: ttsRegion } : {}),
          temp: Number(ttsTemp) || 0.25,
          pause_seconds: Number(ttsPauseSec) || 0.22,
          paragraph_pause_seconds: Number(ttsParagraphPauseSec) || 0.45,
          ...(parsedSeed !== undefined ? { seed: parsedSeed } : {}),
        }
      : reqBody
    const effectiveUrl =
      typeof window !== 'undefined' ? `${window.location.origin}${endpointPath}` : endpointPath

    if (isTtsRequest) {
      const ttsReqJson = JSON.stringify(
        {
          timestamp: new Date().toISOString(),
          method: 'POST',
          url: effectiveUrl,
          path: endpointPath,
          model: effectiveBody.model,
          payload: effectiveBody,
          headers: maskedHeaders,
        },
        null,
        2,
      )
      lastRequestDump = ttsReqJson
      const userIdx = messages.length - 2
      messages = messages.map((m, idx) => (idx === userIdx ? { ...m, requestJson: ttsReqJson } : m))
      try {
        const res = await fetch(endpointPath, {
          method: 'POST',
          headers: {
            ...reqHeaders,
            'X-Gateway-Debug': '1',
            ...(scope.selectedWebsiteId !== 'all' ? { 'X-Project-Id': scope.selectedWebsiteId } : {}),
            ...(selectedUser?.id ? { 'X-User-Id': selectedUser.id } : {}),
          },
          body: JSON.stringify(effectiveBody),
        })
        lastStatus = res.status
        const rawText = await res.text().catch(() => '')
        let body: Record<string, unknown> | null = null
        try {
          body = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : null
        } catch {
          body = null
        }
        const totalMs = Math.round(performance.now() - started)
        lastLatencyMs = totalMs
        lastResponseDump = body ? JSON.stringify(body, null, 2) : rawText
        const lastIdx = messages.length - 1
        if (!res.ok || !body?.audio) {
          const errObj = (body?.error as Record<string, unknown> | undefined) || null
          const errMsg = String(errObj?.message || rawText || `HTTP ${res.status}`)
          messages = messages.map((m, idx) =>
            idx === lastIdx
              ? {
                  ...m,
                  pending: false,
                  error: true,
                  content: errMsg,
                  status: res.status,
                  latencyMs: totalMs,
                  errorJson: lastResponseDump,
                }
              : m,
          )
        } else {
          const dur = Number(body.duration_s) || 0
          const costUsd = (Number(body.costMicros) || 0) / 1_000_000
          const promptToks = Math.ceil(text.length / 4)
          messages = messages.map((m, idx) =>
            idx === lastIdx
              ? {
                  ...m,
                  pending: false,
                  content: `Audio generated (${dur.toFixed(2)}s · $${costUsd.toFixed(5)} · ${(totalMs / 1000).toFixed(2)}s)`,
                  audioUrl: `data:audio/wav;base64,${String(body.audio)}`,
                  audioDurationS: dur,
                  status: res.status,
                  latencyMs: totalMs,
                  inputTokens: promptToks,
                  outputTokens: Math.round(dur * 10) / 10,
                  totalTokens: promptToks,
                  responseJson: JSON.stringify({ ...body, audio: '<base64 wav>' }, null, 2),
                }
              : m,
          )
        }
      } catch (e) {
        const totalMs = Math.round(performance.now() - started)
        const lastIdx = messages.length - 1
        messages = messages.map((m, idx) =>
          idx === lastIdx
            ? {
                ...m,
                pending: false,
                error: true,
                content: e instanceof Error ? e.message : String(e),
                latencyMs: totalMs,
              }
            : m,
        )
      } finally {
        clearInterval(timer)
        sending = false
      }
      return
    }

    const fromUserRequest = {
      timestamp: new Date().toISOString(),
      method: 'POST',
      url: fullUrl,
      path: '/v1/chat/completions',
      model,
      payload: reqBody,
    }
    const initialDebugInfo: MessageDebugInfo = {
      fromUser: {
        request: fromUserRequest,
        headers: maskedHeaders,
      },
      toUpstream: {
        provider: {
          currentProvider,
          modelId: model,
          modelName,
          upstreamModel: null,
          upstreamUrl: null,
          status: null,
          latencyMs: null,
        },
        headers: null,
        payload: null,
      },
      responseHeaders: null,
      fullResponse: null,
    }
    const requestDumpObj = {
      ...fromUserRequest,
      headers: maskedHeaders,
    }
    const userRequestJson = JSON.stringify(requestDumpObj, null, 2)
    lastRequestDump = JSON.stringify(
      {
        method: 'POST',
        url: '/v1/chat/completions',
        headers: maskedHeaders,
        body: reqBody,
      },
      null,
      2,
    )
    const userMsgIdx = messages.length - 2
    messages = messages.map((m, idx) =>
      idx === userMsgIdx && m.role === 'user'
        ? { ...m, requestJson: userRequestJson, debugInfo: initialDebugInfo }
        : m,
    )

    let errorPayload: unknown = null
    let rawResponseText = ''
    let responseHeadersObj: Record<string, string> = {}
    let responseStatusText = ''
    try {
      const res = await fetch('/v1/chat/completions', {
        method: 'POST',
        headers: {
          ...reqHeaders,
          'X-Gateway-Debug': '1',
          ...(scope.selectedWebsiteId !== 'all' ? { 'X-Project-Id': scope.selectedWebsiteId } : {}),
          ...(selectedUser?.id ? { 'X-User-Id': selectedUser.id } : {}),
        },
        body: JSON.stringify(reqBody),
      })
      lastStatus = res.status
      responseStatusText = res.statusText
      const hdrs: Array<{ name: string; value: string }> = []
      res.headers.forEach((value, name) => {
        hdrs.push({ name, value })
      })
      lastHeadersList = hdrs.sort((a, b) => a.name.localeCompare(b.name))
      responseHeadersObj = Object.fromEntries(lastHeadersList.map((h) => [h.name, h.value]))

      rawResponseText = await res.text().catch(() => '')
      let body: Record<string, unknown> | null = null
      try {
        body = rawResponseText ? (JSON.parse(rawResponseText) as Record<string, unknown>) : null
      } catch {
        body = null
      }
      errorPayload = body
      lastResponseDump = body ? JSON.stringify(body, null, 2) : rawResponseText
      const totalMs = Math.round(performance.now() - started)
      lastLatencyMs = totalMs

      const errObj = body?.error as { message?: string } | undefined
      if (!res.ok) throw new Error(errObj?.message || `HTTP ${res.status}`)
      const choices = body?.choices as Array<{ message?: { content?: string }; finish_reason?: string }> | undefined
      const reply: string = choices?.[0]?.message?.content ?? '(empty response)'
      const u = (body?.usage || {}) as {
        prompt_tokens?: number
        completion_tokens?: number
        total_tokens?: number
        input_tokens?: number
        output_tokens?: number
        cached_tokens?: number
        cache_read_input_tokens?: number
        prompt_tokens_details?: { cached_tokens?: number }
      }
      const inTok = Number(u.prompt_tokens ?? u.input_tokens ?? 0)
      const outTok = Number(u.completion_tokens ?? u.output_tokens ?? 0)
      const cacheTok = Number(u.prompt_tokens_details?.cached_tokens ?? u.cached_tokens ?? u.cache_read_input_tokens ?? 0)
      const totTok = Number(u.total_tokens ?? (inTok + outTok))
      const publicResponseHeadersObj = Object.fromEntries(
        Object.entries(responseHeadersObj).filter(([k]) => {
          const low = k.toLowerCase()
          return !low.startsWith('x-upstream-') && low !== 'x-provider'
        }),
      )
      if (publicResponseHeadersObj['x-model']) {
        publicResponseHeadersObj['x-model'] = model
      }
      const resolvedProvider = responseHeadersObj['x-provider'] || currentProvider
      const resolvedUpstreamUrl = responseHeadersObj['x-upstream-url'] || null
      const resolvedUpstreamModel = responseHeadersObj['x-upstream-model'] || null
      const resolvedUpstreamHeaders = parseJsonHeader<Record<string, string>>(
        responseHeadersObj['x-upstream-headers'],
      )
      const resolvedUpstreamPayload = parseJsonHeader<Record<string, unknown>>(
        responseHeadersObj['x-upstream-payload'],
      )
      const resolvedUpstreamConfig = parseJsonHeader<Record<string, unknown>>(
        responseHeadersObj['x-upstream-config'],
      )
      const resolvedUpstreamRespHeaders = parseJsonHeader<Record<string, string>>(
        responseHeadersObj['x-upstream-response-headers'],
      )
      const resolvedUpstreamRespMeta = parseJsonHeader<Record<string, unknown>>(
        responseHeadersObj['x-upstream-response-meta'],
      )
      const fullResponsePayload = {
        status: res.status,
        statusText: res.statusText,
        headers: publicResponseHeadersObj,
        body: body ?? rawResponseText,
      }
      const completedDebugInfo: MessageDebugInfo = {
        fromUser: {
          request: fromUserRequest,
          headers: maskedHeaders,
        },
        toUpstream: {
          provider: {
            currentProvider: resolvedProvider,
            modelId: String(body?.model || model),
            modelName,
            upstreamModel: resolvedUpstreamModel,
            upstreamUrl: resolvedUpstreamUrl,
            ...(resolvedUpstreamConfig || {}),
            status: res.status,
            latencyMs: totalMs,
          },
          headers: resolvedUpstreamHeaders,
          payload: resolvedUpstreamPayload,
        },
        responseHeaders: publicResponseHeadersObj,
        fullResponse: fullResponsePayload,
        upstreamResponseHeaders: resolvedUpstreamRespHeaders,
        upstreamResponseMeta: resolvedUpstreamRespMeta,
        actualResponse: body ?? rawResponseText,
      }
      const resolvedResponseJson = JSON.stringify(
        {
          ...fullResponsePayload,
          headers: responseHeadersObj,
        },
        null,
        2,
      )
      messages = messages.map((m, idx) =>
        m.pending
          ? {
              role: 'assistant' as const,
              content: reply,
              responseJson: resolvedResponseJson,
              debugInfo: completedDebugInfo,
              latencyMs: totalMs,
              model: String(body?.model || model),
              status: res.status,
              inputTokens: inTok,
              outputTokens: outTok,
              cacheTokens: cacheTok,
              totalTokens: totTok,
            }
          : idx === userMsgIdx && m.role === 'user'
            ? { ...m, debugInfo: completedDebugInfo }
            : m,
      )
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      const totalMs = Math.round(performance.now() - started)
      lastLatencyMs = totalMs
      const publicResponseHeadersObj = Object.fromEntries(
        Object.entries(responseHeadersObj).filter(([k]) => {
          const low = k.toLowerCase()
          return !low.startsWith('x-upstream-') && low !== 'x-provider'
        }),
      )
      if (publicResponseHeadersObj['x-model']) {
        publicResponseHeadersObj['x-model'] = model
      }
      const resolvedProvider = responseHeadersObj['x-provider'] || currentProvider
      const resolvedUpstreamUrl = responseHeadersObj['x-upstream-url'] || null
      const resolvedUpstreamModel = responseHeadersObj['x-upstream-model'] || null
      const resolvedUpstreamHeaders = parseJsonHeader<Record<string, string>>(
        responseHeadersObj['x-upstream-headers'],
      )
      const resolvedUpstreamPayload = parseJsonHeader<Record<string, unknown>>(
        responseHeadersObj['x-upstream-payload'],
      )
      const resolvedUpstreamConfig = parseJsonHeader<Record<string, unknown>>(
        responseHeadersObj['x-upstream-config'],
      )
      const resolvedUpstreamRespHeaders = parseJsonHeader<Record<string, string>>(
        responseHeadersObj['x-upstream-response-headers'],
      )
      const resolvedUpstreamRespMeta = parseJsonHeader<Record<string, unknown>>(
        responseHeadersObj['x-upstream-response-meta'],
      )
      const errorResponsePayload = {
        status: lastStatus ?? null,
        statusText: responseStatusText || null,
        headers: publicResponseHeadersObj,
        body: errorPayload ?? (rawResponseText || {
          error: {
            name: err instanceof Error ? err.name : 'Error',
            message: msg,
          },
        }),
      }
      const failedDebugInfo: MessageDebugInfo = {
        fromUser: {
          request: fromUserRequest,
          headers: maskedHeaders,
        },
        toUpstream: {
          provider: {
            currentProvider: resolvedProvider,
            modelId: model,
            modelName,
            upstreamModel: resolvedUpstreamModel,
            upstreamUrl: resolvedUpstreamUrl,
            ...(resolvedUpstreamConfig || {}),
            status: lastStatus ?? null,
            latencyMs: totalMs,
          },
          headers: resolvedUpstreamHeaders,
          payload: resolvedUpstreamPayload,
        },
        responseHeaders: Object.keys(publicResponseHeadersObj).length > 0 ? publicResponseHeadersObj : null,
        fullResponse: errorResponsePayload,
        upstreamResponseHeaders: resolvedUpstreamRespHeaders,
        upstreamResponseMeta: resolvedUpstreamRespMeta,
        actualResponse: errorPayload ?? rawResponseText ?? msg,
      }
      const resolvedErrorJson = JSON.stringify(
        {
          ...errorResponsePayload,
          headers: responseHeadersObj,
        },
        null,
        2,
      )
      messages = messages.map((m, idx) =>
        m.pending
          ? {
              role: 'assistant' as const,
              content: `Error: ${msg}`,
              error: true,
              errorJson: resolvedErrorJson,
              debugInfo: failedDebugInfo,
              latencyMs: totalMs,
              model,
              status: lastStatus ?? undefined,
            }
          : idx === userMsgIdx && m.role === 'user'
            ? { ...m, debugInfo: failedDebugInfo }
            : m,
      )
    } finally {
      clearInterval(timer)
      sending = false
    }
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void send()
    }
  }

  function clearChat() {
    messages = []
    expandedDebugIndices = {}
    activeDebugViewByIndex = {}
    activeUserTabByIndex = {}
    activeUpstreamTabByIndex = {}
    activeResponseTabByIndex = {}
    lastLatencyMs = null
    lastStatus = null
    lastRequestDump = ''
    lastResponseDump = ''
    lastHeadersList = []
  }
</script>

<div class="flex h-[calc(100vh-7rem)] min-w-0 flex-col gap-2.5 overflow-hidden lg:flex-row">
  <!-- Transcript & Request/Response Inspector (Left) -->
  <div class="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
    <div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[10px] border border-border bg-surface">
      <div class="flex items-center justify-between gap-2 border-b border-border-subtle px-2.5 py-1.5 lg:hidden">
        <div class="min-w-0 truncate text-xs text-text-muted">
          <span class="font-semibold text-text-main">{selectedUser?.userName || 'No user'}</span>
          <span class="mx-1">·</span>
          <span class="font-code text-[11px]">{selectedModelMeta?.name || model || 'No model'}</span>
        </div>
        <button
          type="button"
          onclick={() => (mobileSheetOpen = true)}
          class="inline-flex shrink-0 items-center gap-1 rounded-[8px] border border-border bg-surface-2 px-2.5 py-1 text-[11px] font-semibold text-text-main hover:border-brand-500/50 cursor-pointer"
        >
          <span class="material-symbols-outlined text-[14px]">tune</span>
          <span>Manage / Logs</span>
        </button>
      </div>

      {#if isTtsMode}
        <!-- ══════════════ FULL TTS STUDIO WORKSPACE ══════════════ -->
        <div class="flex min-h-0 flex-1 flex-col overflow-y-auto custom-scrollbar">
          <!-- Studio Header -->
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-2/40 px-4 py-2.5">
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-500/15 text-brand-400">
                <span class="material-symbols-outlined text-[18px]">record_voice_over</span>
              </span>
              <div class="min-w-0">
                <div class="flex items-center gap-2">
                  <span class="text-sm font-semibold text-text-main truncate">TTS Studio</span>
                  <span class="rounded-full border border-brand-500/30 bg-brand-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-brand-300">
                    {ttsApiModelId}
                  </span>
                </div>
                <p class="text-[11px] text-text-muted truncate">
                  Test as API user · <span class="font-mono">POST /v1/audio/speech</span> · {SPOKEN_TTS_LANGUAGES.length} languages · {SPOKEN_TTS_NATIVE_VOICES.length} voices{ttsClones.length > 0 ? ` · ${ttsClones.length} clones` : ''}
                </p>
              </div>
            </div>
            <button
              type="button"
              onclick={() => (ttsShowPayload = !ttsShowPayload)}
              class="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-text-muted hover:text-text-main hover:border-brand-500/50 transition-colors cursor-pointer"
            >
              <span class="material-symbols-outlined text-[14px]">data_object</span>
              <span>{ttsShowPayload ? 'Hide API JSON' : 'View API JSON'}</span>
            </button>
          </div>

          <div class="p-4 space-y-4">
            <!-- Row 1: Voice Selection (Language · Region · Voice) -->
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <!-- Custom Language Dropdown -->
              <div class="relative space-y-1">
                <span class="block text-[10px] font-semibold uppercase tracking-wide text-text-subtle">Language</span>
                <button
                  type="button"
                  onclick={() => (ttsDropdownOpen = ttsDropdownOpen === 'lang' ? null : 'lang')}
                  class="flex w-full items-center justify-between gap-2 rounded-lg border border-border bg-surface-2 px-3 py-2 text-left text-xs text-text-main hover:border-brand-500/60 transition-colors cursor-pointer"
                >
                  <span class="truncate font-medium">
                    {SPOKEN_TTS_LANGUAGE_NAMES[ttsLang] || ttsLang} - <span class="font-mono text-text-muted">{ttsLang}</span>
                  </span>
                  <span class="material-symbols-outlined text-[16px] text-text-muted shrink-0">
                    {ttsDropdownOpen === 'lang' ? 'expand_less' : 'expand_more'}
                  </span>
                </button>
                {#if ttsDropdownOpen === 'lang'}
                  <div class="absolute left-0 right-0 z-40 mt-1 max-h-60 overflow-y-auto rounded-lg border border-brand-500/40 bg-surface p-1 shadow-2xl custom-scrollbar">
                    {#each SPOKEN_TTS_LANGUAGES as lg (lg)}
                      <button
                        type="button"
                        onclick={() => selectTtsLang(lg)}
                        class="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer {ttsLang === lg ? 'bg-brand-500/15 text-brand-300 font-semibold' : 'text-text-main hover:bg-surface-2'}"
                      >
                        <span class="truncate">{SPOKEN_TTS_LANGUAGE_NAMES[lg] || lg} - <span class="font-mono opacity-75">{lg}</span></span>
                        {#if ttsLang === lg}
                          <span class="material-symbols-outlined text-[14px] text-brand-400">check</span>
                        {/if}
                      </button>
                    {/each}
                  </div>
                {/if}
              </div>

              <!-- Custom Region / Accent Dropdown -->
              <div class="relative space-y-1">
                <span class="block text-[10px] font-semibold uppercase tracking-wide text-text-subtle">Region / Accent</span>
                <button
                  type="button"
                  onclick={() => {
                    if (ttsAvailableRegions.length > 0) {
                      ttsDropdownOpen = ttsDropdownOpen === 'region' ? null : 'region'
                    }
                  }}
                  disabled={ttsAvailableRegions.length === 0}
                  class="flex w-full items-center justify-between gap-2 rounded-lg border border-border bg-surface-2 px-3 py-2 text-left text-xs text-text-main hover:border-brand-500/60 disabled:opacity-55 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <span class="truncate font-medium">
                    {ttsAvailableRegions.length === 0
                      ? 'Default'
                      : ttsRegion
                        ? SPOKEN_TTS_REGION_NAMES[ttsRegion] || ttsRegion
                        : 'All regions'}
                  </span>
                  <span class="material-symbols-outlined text-[16px] text-text-muted shrink-0">
                    {ttsDropdownOpen === 'region' ? 'expand_less' : 'expand_more'}
                  </span>
                </button>
                {#if ttsDropdownOpen === 'region' && ttsAvailableRegions.length > 0}
                  <div class="absolute left-0 right-0 z-40 mt-1 max-h-52 overflow-y-auto rounded-lg border border-brand-500/40 bg-surface p-1 shadow-2xl custom-scrollbar">
                    <button
                      type="button"
                      onclick={() => selectTtsRegion('')}
                      class="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer {!ttsRegion ? 'bg-brand-500/15 text-brand-300 font-semibold' : 'text-text-main hover:bg-surface-2'}"
                    >
                      <span>All regions</span>
                      {#if !ttsRegion}<span class="material-symbols-outlined text-[14px] text-brand-400">check</span>{/if}
                    </button>
                    {#each ttsAvailableRegions as reg (reg)}
                      <button
                        type="button"
                        onclick={() => selectTtsRegion(reg)}
                        class="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer {ttsRegion === reg ? 'bg-brand-500/15 text-brand-300 font-semibold' : 'text-text-main hover:bg-surface-2'}"
                      >
                        <span class="truncate">{SPOKEN_TTS_REGION_NAMES[reg] || reg}</span>
                        {#if ttsRegion === reg}<span class="material-symbols-outlined text-[14px] text-brand-400">check</span>{/if}
                      </button>
                    {/each}
                  </div>
                {/if}
              </div>

              <!-- Custom Voice Dropdown (Male/Female + Cloned Voices) -->
              <div class="relative space-y-1">
                <span class="block text-[10px] font-semibold uppercase tracking-wide text-text-subtle">Voice (Native &amp; Clones)</span>
                <button
                  type="button"
                  onclick={() => (ttsDropdownOpen = ttsDropdownOpen === 'voice' ? null : 'voice')}
                  class="flex w-full items-center justify-between gap-2 rounded-lg border border-border bg-surface-2 px-3 py-2 text-left text-xs text-text-main hover:border-brand-500/60 transition-colors cursor-pointer"
                >
                  <span class="truncate font-medium">{ttsSelectedVoiceLabel}</span>
                  <span class="material-symbols-outlined text-[16px] text-text-muted shrink-0">
                    {ttsDropdownOpen === 'voice' ? 'expand_less' : 'expand_more'}
                  </span>
                </button>
                {#if ttsDropdownOpen === 'voice'}
                  <div class="absolute left-0 right-0 z-40 mt-1 max-h-64 overflow-y-auto rounded-lg border border-brand-500/40 bg-surface p-1 shadow-2xl custom-scrollbar">
                    {#each ttsFilteredVoices as v (v.id)}
                      <button
                        type="button"
                        onclick={() => selectTtsVoice(v.id)}
                        class="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer {!ttsCustomVoice && ttsVoice === v.id ? 'bg-brand-500/15 text-brand-300 font-semibold' : 'text-text-main hover:bg-surface-2'}"
                      >
                        <span class="truncate">{v.label}</span>
                        <span class="flex items-center gap-1 shrink-0">
                          <span class="rounded-full px-1.5 py-0.5 text-[9px] font-semibold {v.gender === 'Male' ? 'bg-sky-500/15 text-sky-300' : 'bg-pink-500/15 text-pink-300'}">
                            {v.gender}
                          </span>
                          {#if !ttsCustomVoice && ttsVoice === v.id}
                            <span class="material-symbols-outlined text-[14px] text-brand-400">check</span>
                          {/if}
                        </span>
                      </button>
                    {/each}
                    {#if ttsClones.length > 0}
                      <div class="my-1.5 flex items-center gap-2 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-text-subtle">
                        <span class="h-px flex-1 bg-border"></span>
                        <span>Cloned Voices</span>
                        <span class="h-px flex-1 bg-border"></span>
                      </div>
                      {#each ttsClones as cl (cl.id)}
                        <button
                          type="button"
                          onclick={() => selectTtsVoice(cl.id)}
                          class="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer {!ttsCustomVoice && ttsVoice === cl.id ? 'bg-brand-500/15 text-brand-300 font-semibold' : 'text-text-main hover:bg-surface-2'}"
                        >
                          <span class="truncate font-mono">{cl.name}</span>
                          <span class="rounded-full bg-purple-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-purple-300">Clone</span>
                        </button>
                      {/each}
                    {/if}
                  </div>
                {/if}
              </div>
            </div>

            <!-- Row 2: Text / Paragraph Input -->
            <div class="space-y-1.5">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="text-[10px] font-semibold uppercase tracking-wide text-text-subtle">Text / Paragraph Input</span>
                <div class="flex items-center gap-2 text-[10px] font-mono text-text-muted">
                  <span>{ttsWordCount} words · {ttsText.length} chars · ~{ttsEstimatedTokens} tok</span>
                  <button
                    type="button"
                    onclick={() => {
                      const s = SPOKEN_TTS_SAMPLE_TEXTS[ttsLang]
                      if (s) ttsText = s
                    }}
                    class="rounded border border-border bg-surface-2 px-1.5 py-0.5 text-[10px] font-sans font-medium text-brand-400 hover:border-brand-500/50 cursor-pointer"
                  >
                    Load Sample
                  </button>
                  <button
                    type="button"
                    onclick={() => (ttsText = '')}
                    class="rounded border border-border bg-surface-2 px-1.5 py-0.5 text-[10px] font-sans font-medium text-text-muted hover:text-text-main cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <textarea
                bind:value={ttsText}
                rows="4"
                dir={ttsLang === 'ur' || ttsLang === 'ar' || ttsLang === 'fa' ? 'rtl' : 'ltr'}
                placeholder="Enter text or multi-sentence paragraphs to convert into speech…"
                class="w-full resize-y rounded-[10px] border border-border bg-surface-2 px-3.5 py-2.5 text-sm leading-relaxed text-text-main placeholder:text-text-subtle focus:outline-none focus:ring-1 focus:ring-brand-500/40"
              ></textarea>
            </div>

            <!-- Row 3: All API Parameters Grid -->
            <div class="rounded-[10px] border border-border-subtle bg-surface-2/40 p-3 space-y-3">
              <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label class="flex flex-col gap-1">
                  <span class="text-[10px] font-semibold uppercase tracking-wide text-text-subtle">Custom Voice ID</span>
                  <input
                    type="text"
                    bind:value={ttsCustomVoice}
                    placeholder="e.g. clone:myvoice"
                    class="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-mono text-text-main placeholder:text-text-subtle focus:outline-none focus:border-brand-500/60"
                  />
                </label>
                <label class="flex flex-col gap-1">
                  <span class="text-[10px] font-semibold uppercase tracking-wide text-text-subtle">Seed (Optional)</span>
                  <input
                    type="text"
                    bind:value={ttsSeed}
                    inputmode="numeric"
                    placeholder="auto"
                    class="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-mono text-text-main placeholder:text-text-subtle focus:outline-none focus:border-brand-500/60"
                  />
                </label>
                <label class="flex flex-col gap-1">
                  <span class="text-[10px] font-semibold uppercase tracking-wide text-text-subtle">Sentence Pause (s)</span>
                  <input
                    type="number"
                    min="0"
                    max="3"
                    step="0.05"
                    bind:value={ttsPauseSec}
                    class="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-mono text-text-main focus:outline-none focus:border-brand-500/60"
                  />
                </label>
                <label class="flex flex-col gap-1">
                  <span class="text-[10px] font-semibold uppercase tracking-wide text-text-subtle">Paragraph Pause (s)</span>
                  <input
                    type="number"
                    min="0"
                    max="5"
                    step="0.05"
                    bind:value={ttsParagraphPauseSec}
                    class="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-mono text-text-main focus:outline-none focus:border-brand-500/60"
                  />
                </label>
              </div>

              <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 items-center pt-1 border-t border-border-subtle">
                <label class="flex flex-col gap-1">
                  <div class="flex items-center justify-between text-[10px]">
                    <span class="font-semibold uppercase tracking-wide text-text-subtle">Temperature</span>
                    <span class="font-mono text-brand-300">{ttsTemp.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    bind:value={ttsTemp}
                    class="w-full accent-brand-500 cursor-pointer"
                  />
                </label>
                <label class="flex flex-col gap-1">
                  <div class="flex items-center justify-between text-[10px]">
                    <span class="font-semibold uppercase tracking-wide text-text-subtle">Playback Speed</span>
                    <span class="font-mono text-brand-300">{ttsPlaybackSpeed.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min="0.5"
                    max="2"
                    step="0.05"
                    bind:value={ttsPlaybackSpeed}
                    class="w-full accent-brand-500 cursor-pointer"
                  />
                </label>
                <div class="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onclick={() => (ttsTrimSilence = !ttsTrimSilence)}
                    class="inline-flex items-center gap-1.5 text-xs text-text-main cursor-pointer"
                  >
                    <span class="flex h-4 w-4 items-center justify-center rounded border transition-colors {ttsTrimSilence ? 'border-brand-500 bg-brand-500 text-white' : 'border-border bg-surface'}">
                      {#if ttsTrimSilence}<span class="material-symbols-outlined text-[12px]">check</span>{/if}
                    </span>
                    <span>Trim Silence</span>
                  </button>
                  <button
                    type="button"
                    onclick={() => (ttsSplitBySentence = !ttsSplitBySentence)}
                    class="inline-flex items-center gap-1.5 text-xs text-text-main cursor-pointer"
                  >
                    <span class="flex h-4 w-4 items-center justify-center rounded border transition-colors {ttsSplitBySentence ? 'border-brand-500 bg-brand-500 text-white' : 'border-border bg-surface'}">
                      {#if ttsSplitBySentence}<span class="material-symbols-outlined text-[12px]">check</span>{/if}
                    </span>
                    <span>Split Sentences</span>
                  </button>
                </div>
              </div>
            </div>

            <!-- Row 4: Action Buttons (Generate Speech + Stream Chunk Size + Stream Live) -->
            <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_210px_1fr] items-end">
              <button
                type="button"
                onclick={() => void runTtsGenerate()}
                disabled={ttsRunning || ttsStreaming || !ttsText.trim() || !model}
                class="inline-flex h-10 w-full items-center justify-center gap-2 rounded-[10px] bg-primary px-4 text-xs font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-45 cursor-pointer"
              >
                <span class="material-symbols-outlined text-[18px]">{ttsRunning ? 'hourglass_top' : 'volume_up'}</span>
                <span>
                  {#if ttsRunning}
                    Generating… {(ttsElapsedMs / 1000).toFixed(1)}s
                  {:else if ttsLastGenMs > 0}
                    Generate Speech · Last {(ttsLastGenMs / 1000).toFixed(2)}s
                  {:else}
                    Generate Speech (WAV)
                  {/if}
                </span>
              </button>

              <!-- Custom Stream Chunk Size Dropdown -->
              <div class="relative space-y-1">
                <span class="block text-[9px] font-semibold uppercase tracking-wide text-text-subtle">Stream Chunk Size</span>
                <button
                  type="button"
                  onclick={() => (ttsDropdownOpen = ttsDropdownOpen === 'chunk' ? null : 'chunk')}
                  class="flex h-10 w-full items-center justify-between gap-1.5 rounded-[10px] border border-border bg-surface-2 px-3 text-left text-xs text-text-main hover:border-brand-500/60 transition-colors cursor-pointer"
                >
                  <span class="truncate">
                    {SPOKEN_TTS_STREAM_CHUNK_OPTIONS.find((o) => o.value === ttsStreamChunkTokens)?.label || 'Auto'}
                  </span>
                  <span class="material-symbols-outlined text-[16px] text-text-muted shrink-0">expand_more</span>
                </button>
                {#if ttsDropdownOpen === 'chunk'}
                  <div class="absolute left-0 right-0 bottom-11 z-40 rounded-lg border border-brand-500/40 bg-surface p-1 shadow-2xl">
                    {#each SPOKEN_TTS_STREAM_CHUNK_OPTIONS as opt (opt.value)}
                      <button
                        type="button"
                        onclick={() => {
                          ttsStreamChunkTokens = opt.value
                          ttsDropdownOpen = null
                        }}
                        class="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs cursor-pointer {ttsStreamChunkTokens === opt.value ? 'bg-brand-500/15 text-brand-300 font-semibold' : 'text-text-main hover:bg-surface-2'}"
                      >
                        <span>{opt.label}</span>
                        {#if ttsStreamChunkTokens === opt.value}
                          <span class="material-symbols-outlined text-[14px] text-brand-400">check</span>
                        {/if}
                      </button>
                    {/each}
                  </div>
                {/if}
              </div>

              <button
                type="button"
                onclick={() => void runTtsStream()}
                disabled={ttsRunning || ttsStreaming || !ttsText.trim() || !model}
                class="inline-flex h-10 w-full items-center justify-center gap-2 rounded-[10px] border border-emerald-500/50 bg-emerald-500/15 px-4 text-xs font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/25 disabled:opacity-45 cursor-pointer"
              >
                <span class="material-symbols-outlined text-[18px]">{ttsStreaming ? 'graphic_eq' : 'sensors'}</span>
                <span>{ttsStreaming ? 'Streaming Live…' : 'Stream Live (NDJSON)'}</span>
              </button>
            </div>

            {#if ttsError}
              <div class="flex items-start gap-2 rounded-[10px] border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                <span class="material-symbols-outlined text-[16px] shrink-0 mt-0.5">error</span>
                <span class="break-words">{ttsError}</span>
              </div>
            {/if}

            <!-- Audio Output Player (shown above Live Stream Monitor) -->
            {#if ttsAudioUrl}
              <div class="rounded-[10px] border border-border bg-surface-2/60 p-3 space-y-2.5">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="flex items-center gap-2 text-xs font-semibold text-text-main">
                    <span class="material-symbols-outlined text-[16px] text-emerald-400">check_circle</span>
                    <span>Generated Audio Output</span>
                    <span class="font-mono text-[10px] text-text-muted">({ttsPlaybackSpeed.toFixed(2)}x playback)</span>
                  </div>
                  <a
                    href={ttsAudioUrl}
                    download={`${ttsApiModelId}-${ttsLang}.wav`}
                    class="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-[11px] font-medium text-text-main hover:border-brand-500/50 transition-colors"
                  >
                    <span class="material-symbols-outlined text-[14px]">download</span>
                    <span>Download WAV</span>
                  </a>
                </div>
                <audio bind:this={ttsAudioEl} controls src={ttsAudioUrl} class="w-full h-9"></audio>
                {#if ttsStats}
                  <div class="grid grid-cols-2 gap-1.5 sm:grid-cols-5 font-mono text-[10px]">
                    <div class="rounded-md border border-border-subtle bg-surface px-2 py-1">
                      <div class="text-[9px] text-text-subtle uppercase">Audio Len</div>
                      <div class="font-semibold text-text-main">{ttsStats.duration_s}s</div>
                    </div>
                    <div class="rounded-md border border-border-subtle bg-surface px-2 py-1">
                      <div class="text-[9px] text-text-subtle uppercase">Gen Time</div>
                      <div class="font-semibold text-emerald-400">{ttsStats.gen_s}s</div>
                    </div>
                    <div class="rounded-md border border-border-subtle bg-surface px-2 py-1">
                      <div class="text-[9px] text-text-subtle uppercase">RT Factor</div>
                      <div class="font-semibold text-text-main">{ttsStats.rt}x</div>
                    </div>
                    <div class="rounded-md border border-border-subtle bg-surface px-2 py-1">
                      <div class="text-[9px] text-text-subtle uppercase">First Chunk</div>
                      <div class="font-semibold text-text-main">{(ttsStats.ttfa_ms / 1000).toFixed(2)}s</div>
                    </div>
                    <div class="rounded-md border border-border-subtle bg-surface px-2 py-1">
                      <div class="text-[9px] text-text-subtle uppercase">Est. Cost</div>
                      <div class="font-semibold text-brand-300">{ttsStats.costUsd !== undefined ? `$${ttsStats.costUsd.toFixed(5)}` : '—'}</div>
                    </div>
                  </div>
                {/if}
              </div>
            {/if}

            <!-- Live Stream Monitor -->
            {#if ttsStreaming || ttsStreamChunks.length > 0 || ttsStreamStatus}
              <div class="rounded-[10px] border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-2">
                <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div class="flex items-center gap-2 font-semibold text-emerald-300">
                    <span class="h-2 w-2 rounded-full {ttsStreaming ? 'bg-emerald-400 animate-ping' : 'bg-emerald-500'}"></span>
                    <span>Live Stream Monitor</span>
                  </div>
                  <span class="font-mono text-[10px] text-text-muted">{ttsStreamStatus}</span>
                </div>
                <div class="grid grid-cols-2 gap-1.5 sm:grid-cols-4 font-mono text-[10px]">
                  <div class="rounded border border-border-subtle bg-surface px-2 py-1">
                    <div class="text-[9px] text-text-subtle">CHUNKS</div>
                    <div class="font-semibold text-text-main">{ttsStreamChunks.length}</div>
                  </div>
                  <div class="rounded border border-border-subtle bg-surface px-2 py-1">
                    <div class="text-[9px] text-text-subtle">FIRST CHUNK</div>
                    <div class="font-semibold text-emerald-400">
                      {ttsStreamTtfaMs > 0 ? `${(ttsStreamTtfaMs / 1000).toFixed(2)}s / ${Math.round(ttsStreamTtfaMs)} ms` : '—'}
                    </div>
                  </div>
                  <div class="rounded border border-border-subtle bg-surface px-2 py-1">
                    <div class="text-[9px] text-text-subtle">STREAMED AUDIO</div>
                    <div class="font-semibold text-text-main">{(ttsStreamTotalDurationMs / 1000).toFixed(2)}s</div>
                  </div>
                  <div class="rounded border border-border-subtle bg-surface px-2 py-1">
                    <div class="text-[9px] text-text-subtle">WORDS</div>
                    <div class="font-semibold text-text-main">{ttsWordCount}</div>
                  </div>
                </div>
                {#if ttsStreamChunks.length > 0}
                  <div class="max-h-36 overflow-y-auto space-y-1 rounded-md border border-border-subtle bg-surface p-2 font-mono text-[10px] custom-scrollbar">
                    {#each ttsStreamChunks as ch (ch.index)}
                      <div class="flex items-start justify-between gap-2 border-b border-border-subtle/40 pb-1 last:border-0 last:pb-0">
                        <span class="text-emerald-400 shrink-0">Chunk #{ch.index}</span>
                        <span class="text-text-main truncate flex-1">{ch.text ? `— ${ch.text}` : ''}</span>
                        <span class="text-text-muted shrink-0">{(ch.durationMs / 1000).toFixed(2)}s · {(ch.bytes / 1024).toFixed(1)} KB</span>
                      </div>
                    {/each}
                  </div>
                {/if}
              </div>
            {/if}

            <!-- Collapsible Exact API Payload Preview -->
            {#if ttsShowPayload}
              <div class="rounded-[10px] border border-border bg-surface-2/60 p-3 space-y-1.5">
                <div class="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                  <span>Exact API Payload (POST /v1/audio/speech)</span>
                  <button
                    type="button"
                    onclick={() => void navigator.clipboard.writeText(JSON.stringify(ttsBuiltPayload, null, 2))}
                    class="text-brand-400 hover:underline cursor-pointer"
                  >
                    Copy JSON
                  </button>
                </div>
                <pre class="max-h-48 overflow-auto font-mono text-[11px] leading-relaxed text-text-main custom-scrollbar">{JSON.stringify(ttsBuiltPayload, null, 2)}</pre>
              </div>
            {/if}
          </div>
        </div>
      {:else if isSttMode}
        <!-- ══════════════ FULL STT STUDIO WORKSPACE (2-Step Live & File Flow via User API Key) ══════════════ -->
        <div class="flex min-h-0 flex-1 flex-col overflow-y-auto custom-scrollbar">
          <!-- Studio Header -->
          <div class="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-2/40 px-4 py-2.5">
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-500/15 text-brand-400">
                <span class="material-symbols-outlined text-[18px]">mic</span>
              </span>
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-sm font-semibold text-text-main truncate">STT Studio</span>
                  <span class="rounded-full border border-brand-500/30 bg-brand-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-brand-300">
                    {model}
                  </span>
                  <span class="rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold {apiKey.trim()
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-400'}">
                    {apiKey.trim() ? `API Key · ${apiKey.trim().slice(0, 6)}••` : 'No API Key'}
                  </span>
                </div>
                <p class="text-[11px] text-text-muted truncate">
                  Test as API user · <span class="font-mono">POST /v1/audio/transcriptions</span> · Live stream dictation &amp; audio file test{sttPacks.length > 0 ? ` · ${sttPacks.length} packs` : ''}
                </p>
              </div>
            </div>
            <button
              type="button"
              onclick={() => (sttShowPayload = !sttShowPayload)}
              class="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] font-medium text-text-muted hover:text-text-main hover:border-brand-500/50 transition-colors cursor-pointer"
            >
              <span class="material-symbols-outlined text-[14px]">data_object</span>
              <span>{sttShowPayload ? 'Hide API JSON' : 'View API JSON'}</span>
            </button>
          </div>

          <div class="p-4 space-y-4">
            <!-- Connected Vertical Stepper (1 → 2) — mirrors Built-in TinyASR Use tab -->
            <div class="relative flex flex-col gap-5 pl-10">
              <div class="pointer-events-none absolute left-[15px] top-6 bottom-6 w-[2px] bg-gradient-to-b from-emerald-500/70 to-primary/50 rounded-full" aria-hidden="true"></div>

              <!-- STEP 1: Live Streaming Dictation (Mic → Real-Time Textarea via User API Key) -->
              <section class="relative p-4 rounded-xl border {sttStreamActive ? 'border-primary/50 bg-primary/[0.04]' : 'border-border-subtle bg-surface-2/30'} flex flex-col gap-3">
                <span class="absolute -left-10 top-4 inline-flex items-center justify-center w-8 h-8 rounded-full bg-surface border-2 border-emerald-500 text-emerald-600 dark:text-emerald-400 text-xs font-bold shadow-sm ring-4 ring-surface {sttStreamActive ? 'animate-pulse' : ''}">1</span>
                <div class="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <h3 class="text-sm font-semibold text-text-main leading-tight">Live Streaming Dictation</h3>
                    <p class="text-[11px] text-text-muted">Select a language and speak — chunks stream through <span class="font-mono">POST /v1/audio/transcriptions</span> using your API key.</p>
                  </div>
                  {#if sttStreamStatus}
                    <span class="rounded-full border px-2.5 py-0.5 text-[10px] font-semibold {sttStreamActive
                      ? 'border-brand-500/40 bg-brand-500/15 text-brand-300'
                      : sttStreamErr
                        ? 'border-red-500/40 bg-red-500/10 text-red-300'
                        : 'border-border bg-surface text-text-muted'}">
                      {sttStreamStatus}
                    </span>
                  {/if}
                </div>

                <div class="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs items-end">
                  <div class="flex flex-col gap-1">
                    <span class="text-[10px] font-semibold uppercase tracking-wide text-text-subtle">Stream Language</span>
                    <CustomSelect
                      bind:value={sttStreamLang}
                      options={sttLanguageOptions}
                      disabled={sttStreamActive}
                      ariaLabel="Stream Language"
                      class="w-full"
                    />
                  </div>
                  <div class="flex flex-col gap-1">
                    <span class="text-[10px] font-semibold uppercase tracking-wide text-text-subtle">Pack Override (optional)</span>
                    <CustomSelect
                      bind:value={sttStreamModelId}
                      options={sttPackOptions}
                      disabled={sttStreamActive || sttPacks.length === 0}
                      placeholder={sttPacks.length === 0 ? 'Auto (API default)' : 'Auto-select best pack'}
                      ariaLabel="Stream Pack Override"
                      class="w-full"
                    />
                  </div>
                  <div class="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!model}
                      onclick={() => void toggleSttLiveStream()}
                      class="inline-flex items-center justify-center gap-1.5 h-8 px-3.5 rounded-lg text-xs font-semibold cursor-pointer flex-1 transition-colors disabled:opacity-45 {sttStreamActive
                        ? 'bg-rose-500 hover:bg-rose-600 text-white'
                        : 'bg-emerald-600 hover:bg-emerald-700 text-white'}"
                    >
                      <span class="material-symbols-outlined text-sm {sttStreamActive ? 'animate-pulse' : ''}">{sttStreamActive ? 'stop_circle' : 'mic'}</span>
                      {sttStreamActive ? `Stop Stream (${sttStreamElapsed}s)` : 'Start Live Stream'}
                    </button>
                  </div>
                </div>

                <div class="flex flex-col gap-1.5">
                  <div class="flex items-center justify-between text-[11px]">
                    <span class="text-text-muted">
                      Live Transcript Output {sttStreamBusy ? '· updating…' : ''}
                    </span>
                    <div class="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!sttStreamText}
                        onclick={() => void copySttStreamText()}
                        class="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-surface hover:bg-surface-2 text-text-main text-[10px] font-semibold cursor-pointer disabled:opacity-40"
                      >
                        <span class="material-symbols-outlined text-xs">{sttStreamCopied ? 'check' : 'content_copy'}</span>
                        {sttStreamCopied ? 'Copied!' : 'Copy'}
                      </button>
                      <button
                        type="button"
                        disabled={!sttStreamText}
                        onclick={() => { sttStreamText = ''; sttStreamStatus = '' }}
                        class="px-2 py-0.5 rounded border border-border bg-surface hover:bg-surface-2 text-text-muted hover:text-text-main text-[10px] font-semibold cursor-pointer disabled:opacity-40"
                      >Clear</button>
                    </div>
                  </div>
                  <textarea
                    dir="auto"
                    rows="4"
                    bind:value={sttStreamText}
                    placeholder="Press Start Live Stream and start speaking — your Urdu, English, Hindi, or Russian speech will appear here live…"
                    class="w-full p-3 rounded-xl border border-border bg-surface text-sm text-text-main leading-relaxed focus:outline-none focus:border-primary resize-y"
                  ></textarea>
                </div>

                {#if sttStreamErr}
                  <div class="flex items-start gap-2 px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-300 text-xs">
                    <span class="material-symbols-outlined text-[16px] shrink-0 mt-0.5">error</span>
                    <span class="break-words">{sttStreamErr}</span>
                  </div>
                {/if}
              </section>

              <!-- STEP 2: Audio File / Clip Test (via User API Key) -->
              <section class="relative p-4 rounded-xl border border-border-subtle bg-surface-2/30 flex flex-col gap-4">
                <span class="absolute -left-10 top-4 inline-flex items-center justify-center w-8 h-8 rounded-full bg-surface border-2 border-primary text-primary text-xs font-bold shadow-sm ring-4 ring-surface">2</span>
                <div class="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <h3 class="text-sm font-semibold text-text-main leading-tight">Audio File / Clip Test</h3>
                    <p class="text-[11px] text-text-muted">First select language, pack &amp; response format, then upload or record audio, and run transcription via your API key.</p>
                  </div>
                  <button
                    type="button"
                    onclick={() => (sttShowAdvanced = !sttShowAdvanced)}
                    class="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-1 text-[10px] font-semibold text-text-muted hover:text-text-main cursor-pointer"
                  >
                    <span class="material-symbols-outlined text-[13px]">{sttShowAdvanced ? 'expand_less' : 'tune'}</span>
                    <span>{sttShowAdvanced ? 'Hide Advanced' : 'Advanced API'}</span>
                  </button>
                </div>

                <!-- Row 1: Language, Pack & Response Format -->
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div class="flex flex-col gap-1">
                    <span class="text-[10px] font-semibold uppercase tracking-wide text-text-subtle">1. Language</span>
                    <CustomSelect
                      bind:value={sttLanguage}
                      options={sttLanguageOptions}
                      ariaLabel="Test Language"
                      class="w-full"
                    />
                  </div>
                  <div class="flex flex-col gap-1">
                    <span class="text-[10px] font-semibold uppercase tracking-wide text-text-subtle">2. Specific Pack (optional)</span>
                    <CustomSelect
                      bind:value={sttModelId}
                      options={sttPackOptions}
                      disabled={sttPacks.length === 0}
                      placeholder={sttPacks.length === 0 ? 'Auto (API default)' : 'Auto-select best pack'}
                      ariaLabel="Test Specific Pack"
                      class="w-full"
                    />
                  </div>
                  <div class="flex flex-col gap-1">
                    <span class="text-[10px] font-semibold uppercase tracking-wide text-text-subtle">3. Response Format</span>
                    <CustomSelect
                      bind:value={sttFormat}
                      options={sttFormatSelectOptions}
                      ariaLabel="Response Format"
                      class="w-full"
                    />
                  </div>
                </div>

                {#if sttShowAdvanced}
                  <div class="grid grid-cols-1 sm:grid-cols-[1fr_220px] gap-3 rounded-lg border border-border-subtle bg-surface/60 p-3 text-xs">
                    <label class="flex flex-col gap-1">
                      <span class="text-[10px] font-semibold uppercase tracking-wide text-text-subtle">Prompt / Vocabulary Hint (Optional)</span>
                      <input
                        type="text"
                        bind:value={sttPrompt}
                        placeholder="Optional domain terms, names, or expected language context…"
                        class="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-text-main placeholder:text-text-subtle focus:outline-none focus:border-brand-500/60"
                      />
                    </label>
                    <label class="flex flex-col gap-1">
                      <div class="flex items-center justify-between text-[10px]">
                        <span class="font-semibold uppercase tracking-wide text-text-subtle">Temperature</span>
                        <span class="font-mono text-brand-300">{sttTemp.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        bind:value={sttTemp}
                        class="mt-1.5 w-full accent-brand-500 cursor-pointer"
                      />
                    </label>
                  </div>
                {/if}

                <!-- Row 2: Styled Audio Source Bar (Upload file OR Record clip) -->
                <div class="flex flex-col gap-1.5 text-xs">
                  <span class="text-[10px] font-semibold uppercase tracking-wide text-text-subtle">4. Audio Source (MP3 / WAV / M4A / OGG / WebM / FLAC — auto-converts to 16 kHz WAV)</span>
                  <input
                    bind:this={sttFileInputEl}
                    type="file"
                    accept="audio/*,.wav,.mp3,.m4a,.ogg,.webm,.flac"
                    onchange={(e) => void handleSttFileSelect(e)}
                    class="hidden"
                  />
                  <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-2 rounded-xl border border-dashed border-border bg-surface/60">
                    <button
                      type="button"
                      onclick={() => sttFileInputEl?.click()}
                      class="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg border border-border bg-surface-2 hover:bg-surface text-text-main text-xs font-semibold cursor-pointer shrink-0 transition-colors"
                    >
                      <span class="material-symbols-outlined text-sm text-primary">upload_file</span>
                      Choose Audio File
                    </button>

                    <button
                      type="button"
                      onclick={() => void toggleSttRecording()}
                      class="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg border text-xs font-semibold cursor-pointer shrink-0 transition-colors {sttRecording
                        ? 'bg-rose-500 text-white border-rose-500 animate-pulse'
                        : 'border-border bg-surface hover:bg-surface-2 text-text-main'}"
                    >
                      <span class="material-symbols-outlined text-sm">{sttRecording ? 'stop_circle' : 'mic'}</span>
                      {sttRecording ? `Stop (${sttRecordSec}s)` : 'Record Clip'}
                    </button>

                    <div class="flex items-center justify-between gap-2 min-w-0 flex-1 px-2">
                      {#if sttFile}
                        <div class="inline-flex items-center gap-1.5 min-w-0 text-xs">
                          <span class="material-symbols-outlined text-sm text-emerald-500 shrink-0">audio_file</span>
                          <span class="font-mono text-text-main truncate" title={sttFile.name}>{sttFile.name}</span>
                          <span class="text-[11px] text-text-muted shrink-0">({(sttFile.size / 1024).toFixed(1)} KB)</span>
                        </div>
                        <button
                          type="button"
                          onclick={() => { setSttFile(null); if (sttFileInputEl) sttFileInputEl.value = '' }}
                          title="Remove file"
                          class="inline-flex items-center justify-center w-6 h-6 rounded-md hover:bg-black/10 dark:hover:bg-white/10 text-text-muted hover:text-text-main cursor-pointer shrink-0"
                        >
                          <span class="material-symbols-outlined text-sm">close</span>
                        </button>
                      {:else}
                        <span class="text-[11px] text-text-muted italic">No audio selected yet</span>
                      {/if}
                    </div>
                  </div>
                  {#if sttPreviewUrl}
                    <audio controls src={sttPreviewUrl} class="w-full h-9 mt-1"></audio>
                  {/if}
                </div>

                <!-- Row 3: Primary Action Bar -->
                <div class="flex items-center justify-between gap-2 pt-1 border-t border-border-subtle/60 flex-wrap">
                  <span class="text-[11px] text-text-muted">
                    {sttFile ? 'Ready to transcribe via POST /v1/audio/transcriptions' : 'Select or record audio to enable transcription'}
                  </span>
                  <button
                    type="button"
                    disabled={sttRunning || !sttFile || !model}
                    onclick={() => void runSttTranscribe()}
                    class="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold cursor-pointer disabled:opacity-50 transition-colors shrink-0"
                  >
                    <span class="material-symbols-outlined text-sm {sttRunning ? 'animate-spin' : ''}">{sttRunning ? 'progress_activity' : 'play_arrow'}</span>
                    <span>
                      {#if sttRunning}
                        Transcribing… {(sttElapsedMs / 1000).toFixed(1)}s
                      {:else if sttLastGenMs > 0}
                        Run Transcription · Last {(sttLastGenMs / 1000).toFixed(2)}s
                      {:else}
                        Run Transcription
                      {/if}
                    </span>
                  </button>
                </div>

                {#if sttError}
                  <div class="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                    <span class="material-symbols-outlined text-[16px] shrink-0 mt-0.5">error</span>
                    <span class="break-words">{sttError}</span>
                  </div>
                {/if}

                {#if sttOutputText || sttOutputRaw}
                  <div class="p-3 rounded-xl border border-emerald-500/20 bg-emerald-500/5 flex flex-col gap-2">
                    <div class="flex items-center justify-between gap-2 flex-wrap">
                      <div class="flex flex-wrap gap-3 text-[11px] text-text-muted font-mono">
                        {#if sttResultMeta?.language}<span>lang: <strong class="text-text-main">{sttResultMeta.language}</strong></span>{/if}
                        {#if sttResultMeta?.detectedLanguage}<span>detected: <strong class="text-text-main">{sttResultMeta.detectedLanguage}</strong></span>{/if}
                        {#if sttResultMeta?.packId}<span>pack: <strong class="text-text-main">{sttResultMeta.packId}</strong></span>{/if}
                        {#if sttResultMeta?.duration !== undefined}<span>audio: <strong class="text-text-main">{sttResultMeta.duration}s</strong></span>{/if}
                        {#if sttResultMeta?.genSeconds !== undefined}<span>time: <strong class="text-text-main">{sttResultMeta.genSeconds}s</strong></span>{/if}
                        {#if sttResultMeta?.rt !== undefined}<span>rt: <strong class="text-text-main">{sttResultMeta.rt}×</strong></span>{/if}
                        {#if sttResultMeta?.costUsd !== undefined}<span>cost: <strong class="text-brand-300">${sttResultMeta.costUsd.toFixed(5)}</strong></span>{/if}
                        <span>format: <strong class="text-text-main">{sttFormat}</strong></span>
                      </div>
                      <button
                        type="button"
                        onclick={copySttOutput}
                        class="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-surface hover:bg-surface-2 text-text-main text-[10px] font-semibold cursor-pointer"
                      >
                        <span class="material-symbols-outlined text-xs">{sttCopied ? 'check' : 'content_copy'}</span>
                        {sttCopied ? 'Copied!' : 'Copy'}
                      </button>
                    </div>
                    <textarea
                      readonly
                      dir="auto"
                      rows={sttFormat === 'json' || sttFormat === 'text' ? 3 : 6}
                      class="w-full p-2.5 rounded-lg border border-emerald-500/20 bg-surface text-sm text-text-main leading-relaxed resize-y {sttFormat === 'json' || sttFormat === 'text' ? '' : 'font-mono text-xs'}"
                    >{sttFormat === 'json' || sttFormat === 'text' ? (sttOutputText || sttOutputRaw || '(empty transcript)') : sttOutputRaw}</textarea>
                  </div>
                {/if}
              </section>
            </div>

            <!-- Collapsible Exact API Payload Preview -->
            {#if sttShowPayload}
              <div class="rounded-[10px] border border-border bg-surface-2/60 p-3 space-y-1.5">
                <div class="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                  <span>Exact API Payload (POST /v1/audio/transcriptions)</span>
                  <button
                    type="button"
                    onclick={() => void navigator.clipboard.writeText(JSON.stringify(sttBuiltPayloadPreview, null, 2))}
                    class="text-brand-400 hover:underline cursor-pointer"
                  >
                    Copy JSON
                  </button>
                </div>
                <pre class="max-h-48 overflow-auto font-mono text-[11px] leading-relaxed text-text-main custom-scrollbar">{JSON.stringify(sttBuiltPayloadPreview, null, 2)}</pre>
              </div>
            {/if}
          </div>
        </div>
      {:else}
      <div class="min-w-0 flex-1 space-y-2 overflow-y-auto overflow-x-hidden p-2.5 custom-scrollbar">
        {#if messages.length === 0}
          <div class="flex h-full flex-col items-center justify-center gap-2 text-center">
            <span class="material-symbols-outlined text-[36px] text-text-subtle">forum</span>
            <p class="text-sm text-text-subtle">
              Select a user or plan, pick a model, and test live requests with full header &amp; response inspection.
            </p>
          </div>
        {:else}
          {#each messages as message, i (i)}
            <div class="flex min-w-0 w-full flex-col {message.role === 'user' ? 'items-end' : 'items-start'}">
              <div
                class="max-w-[85%] min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] rounded-[14px] px-4 py-2 text-sm leading-relaxed {message.role === 'user'
                  ? 'bg-brand-500/15 text-text-main'
                  : message.error
                    ? 'border border-red-500/30 bg-red-500/10 text-red-300'
                    : 'bg-surface-2 text-text-main'}"
              >{#if message.pending}<span class="animate-pulse text-text-muted">Thinking… {(elapsedMs / 1000).toFixed(1)}s</span>{:else}{message.content}{#if message.audioUrl}<audio controls src={message.audioUrl} class="mt-2 w-full min-w-[260px] h-9"></audio>{/if}{/if}</div>
              {#if message.role === 'user' && message.requestJson}
                <div class="mt-1 flex items-center gap-2 px-1">
                  <button
                    type="button"
                    onclick={() => (expandedDebugIndices = { ...expandedDebugIndices, [i]: !expandedDebugIndices[i] })}
                    class="inline-flex items-center gap-1 rounded border border-border bg-surface-2 px-2 py-0.5 font-code text-[10px] font-medium text-text-muted hover:text-text-main transition-colors cursor-pointer"
                  >
                    <span class="material-symbols-outlined text-[12px]">
                      {expandedDebugIndices[i] ? 'expand_less' : 'data_object'}
                    </span>
                    <span>{expandedDebugIndices[i] ? 'Hide Request JSON' : 'View Request JSON'}</span>
                  </button>
                </div>
                {#if expandedDebugIndices[i]}
                  {#if message.debugInfo}
                    {@const activeView = activeDebugViewByIndex[i] ?? 'from_user'}
                    {@const activeUserTab = activeUserTabByIndex[i] ?? 'request'}
                    {@const activeUpstreamTab = activeUpstreamTabByIndex[i] ?? 'provider'}
                    <div class="mt-1.5 w-full max-w-[85%] min-w-0 overflow-hidden rounded-[10px] border border-border bg-surface-2">
                      <div class="flex items-center justify-between gap-2 border-b border-border-subtle bg-surface px-2.5 py-2">
                        <div class="flex w-full items-center text-[10px] font-code">
                          <button
                            type="button"
                            onclick={() => (activeDebugViewByIndex = { ...activeDebugViewByIndex, [i]: 'from_user' })}
                            class="shrink-0 rounded-md border px-2.5 py-1 font-semibold transition-colors cursor-pointer {activeView === 'from_user'
                              ? 'border-brand-500 bg-brand-600 text-white shadow-sm'
                              : 'border-border bg-surface-2 text-text-muted hover:text-text-main'}"
                          >
                            From User API
                          </button>
                          <div class="flex items-center" aria-hidden="true">
                            <span class="h-px w-2.5 bg-zinc-500/60"></span>
                            <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-zinc-500/60 text-zinc-400">
                              <svg class="h-2.5 w-2.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M3 8h10M9 4l4 4-4 4" />
                              </svg>
                            </span>
                            <span class="h-px w-2.5 bg-zinc-500/60"></span>
                          </div>
                          <button
                            type="button"
                            onclick={() => (activeDebugViewByIndex = { ...activeDebugViewByIndex, [i]: 'bridge' })}
                            class="shrink-0 rounded-md border px-2.5 py-1 font-semibold transition-colors cursor-pointer {activeView === 'bridge'
                              ? 'border-brand-500 bg-brand-600 text-white shadow-sm'
                              : 'border-border bg-surface-2 text-text-muted hover:text-text-main'}"
                          >
                            Bridge
                          </button>
                          <div class="flex items-center" aria-hidden="true">
                            <span class="h-px w-2.5 bg-zinc-500/60"></span>
                            <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-zinc-500/60 text-zinc-400">
                              <svg class="h-2.5 w-2.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M3 8h10M9 4l4 4-4 4" />
                              </svg>
                            </span>
                            <span class="h-px w-2.5 bg-zinc-500/60"></span>
                          </div>
                          <button
                            type="button"
                            onclick={() => (activeDebugViewByIndex = { ...activeDebugViewByIndex, [i]: 'to_upstream' })}
                            class="shrink-0 rounded-md border px-2.5 py-1 font-semibold transition-colors cursor-pointer {activeView === 'to_upstream'
                              ? 'border-brand-500 bg-brand-600 text-white shadow-sm'
                              : 'border-border bg-surface-2 text-text-muted hover:text-text-main'}"
                          >
                            To Upstream Router
                          </button>
                        </div>
                      </div>
                      {#if activeView !== 'bridge'}
                      <div class="flex flex-wrap items-center gap-1 border-b border-border-subtle bg-surface/60 px-2 py-1">
                        {#if activeView === 'from_user'}
                          {#each USER_VIEW_TABS as tab (tab.id)}
                            <button
                              type="button"
                              onclick={() => (activeUserTabByIndex = { ...activeUserTabByIndex, [i]: tab.id })}
                              class="rounded-md px-2 py-0.5 font-code text-[10px] font-semibold transition-colors cursor-pointer {activeUserTab === tab.id
                                ? 'bg-brand-500/20 text-brand-400 border border-brand-500/40'
                                : 'text-text-muted hover:bg-surface-2 hover:text-text-main'}"
                            >
                              {tab.label}
                            </button>
                          {/each}
                        {:else}
                          {#each UPSTREAM_VIEW_TABS as tab (tab.id)}
                            <button
                              type="button"
                              onclick={() => (activeUpstreamTabByIndex = { ...activeUpstreamTabByIndex, [i]: tab.id })}
                              class="rounded-md px-2 py-0.5 font-code text-[10px] font-semibold transition-colors cursor-pointer {activeUpstreamTab === tab.id
                                ? 'bg-brand-500/20 text-brand-400 border border-brand-500/40'
                                : 'text-text-muted hover:bg-surface-2 hover:text-text-main'}"
                            >
                              {tab.label}
                            </button>
                          {/each}
                        {/if}
                      </div>
                      {/if}
                      <pre class="max-h-72 min-w-0 max-w-full overflow-x-auto overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] p-3 font-code text-[11px] leading-relaxed text-text-main custom-scrollbar">{formatSentViewJson(message.debugInfo, activeView, activeUserTab, activeUpstreamTab)}</pre>
                    </div>
                  {:else}
                    <pre class="mt-1.5 max-h-72 max-w-[85%] min-w-0 overflow-x-auto overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded-[10px] border border-border bg-surface-2 p-3 font-code text-[11px] leading-relaxed text-text-main custom-scrollbar">{message.requestJson}</pre>
                  {/if}
                {/if}
              {/if}
              {#if message.role === 'assistant' && !message.pending && message.latencyMs !== undefined}
                <div class="mt-1 px-1 font-code text-[10px] text-text-subtle flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  {#if message.model}
                    <span class="text-text-muted">{message.model}</span>
                  {/if}
                  <span class={message.error ? 'text-red-400' : 'text-emerald-400'}>
                    {(message.latencyMs / 1000).toFixed(2)}s
                  </span>
                  {#if !message.error}
                    <span>in: {message.inputTokens ?? 0}</span>
                    <span>out: {message.outputTokens ?? 0}</span>
                    <span>cache: {message.cacheTokens ?? 0}</span>
                    <span class="text-text-muted">total: {message.totalTokens ?? 0}</span>
                  {/if}
                  {#if message.status}
                    <span>HTTP {message.status}</span>
                  {/if}
                  {#if message.error && message.errorJson}
                    <button
                      type="button"
                      onclick={() => (expandedDebugIndices = { ...expandedDebugIndices, [i]: !expandedDebugIndices[i] })}
                      class="inline-flex items-center gap-1 rounded border border-red-500/30 bg-red-500/10 px-1.5 py-0.5 text-[10px] font-medium text-red-300 hover:bg-red-500/20 transition-colors cursor-pointer"
                    >
                      <span class="material-symbols-outlined text-[12px]">
                        {expandedDebugIndices[i] ? 'expand_less' : 'data_object'}
                      </span>
                      <span>{expandedDebugIndices[i] ? 'Hide Error JSON' : 'View Error JSON'}</span>
                    </button>
                  {:else if !message.error && message.responseJson}
                    <button
                      type="button"
                      onclick={() => (expandedDebugIndices = { ...expandedDebugIndices, [i]: !expandedDebugIndices[i] })}
                      class="inline-flex items-center gap-1 rounded border border-border bg-surface-2 px-1.5 py-0.5 text-[10px] font-medium text-text-muted hover:text-text-main transition-colors cursor-pointer"
                    >
                      <span class="material-symbols-outlined text-[12px]">
                        {expandedDebugIndices[i] ? 'expand_less' : 'data_object'}
                      </span>
                      <span>{expandedDebugIndices[i] ? 'Hide Response JSON' : 'View Response JSON'}</span>
                    </button>
                  {/if}
                </div>
                {#if (message.error && message.errorJson || !message.error && message.responseJson) && expandedDebugIndices[i]}
                  {#if message.debugInfo}
                    {@const respPerspective = activeResponsePerspectiveByIndex[i] ?? 'from_upstream'}
                    {@const activeTab = activeResponseTabByIndex[i] ?? (respPerspective === 'from_upstream' ? 'upstream_response' : 'full_response')}
                    <div class="mt-1.5 w-full max-w-[85%] min-w-0 overflow-hidden rounded-[10px] border {message.error ? 'border-red-500/30' : 'border-border'} bg-surface-2">
                      <div class="flex items-center justify-between gap-2 border-b border-border-subtle bg-surface px-2.5 py-2">
                        <div class="flex w-full items-center text-[10px] font-code">
                          <button
                            type="button"
                            onclick={() => {
                              activeResponsePerspectiveByIndex = { ...activeResponsePerspectiveByIndex, [i]: 'from_upstream' }
                              activeResponseTabByIndex = { ...activeResponseTabByIndex, [i]: 'upstream_response' }
                            }}
                            class="shrink-0 rounded-md border px-2.5 py-1 font-semibold transition-colors cursor-pointer {respPerspective === 'from_upstream'
                              ? 'border-brand-500 bg-brand-600 text-white shadow-sm'
                              : 'border-border bg-surface-2 text-text-muted hover:text-text-main'}"
                          >
                            From Upstream
                          </button>
                          <div class="flex items-center" aria-hidden="true">
                            <span class="h-px w-2.5 bg-zinc-500/60"></span>
                            <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-zinc-500/60 text-zinc-400">
                              <svg class="h-2.5 w-2.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M3 8h10M9 4l4 4-4 4" />
                              </svg>
                            </span>
                            <span class="h-px w-2.5 bg-zinc-500/60"></span>
                          </div>
                          <button
                            type="button"
                            onclick={() => {
                              activeResponsePerspectiveByIndex = { ...activeResponsePerspectiveByIndex, [i]: 'bridge' }
                            }}
                            class="shrink-0 rounded-md border px-2.5 py-1 font-semibold transition-colors cursor-pointer {respPerspective === 'bridge'
                              ? 'border-brand-500 bg-brand-600 text-white shadow-sm'
                              : 'border-border bg-surface-2 text-text-muted hover:text-text-main'}"
                          >
                            Bridge
                          </button>
                          <div class="flex items-center" aria-hidden="true">
                            <span class="h-px w-2.5 bg-zinc-500/60"></span>
                            <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-zinc-500/60 text-zinc-400">
                              <svg class="h-2.5 w-2.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M3 8h10M9 4l4 4-4 4" />
                              </svg>
                            </span>
                            <span class="h-px w-2.5 bg-zinc-500/60"></span>
                          </div>
                          <button
                            type="button"
                            onclick={() => {
                              activeResponsePerspectiveByIndex = { ...activeResponsePerspectiveByIndex, [i]: 'to_user' }
                              activeResponseTabByIndex = { ...activeResponseTabByIndex, [i]: 'full_response' }
                            }}
                            class="shrink-0 rounded-md border px-2.5 py-1 font-semibold transition-colors cursor-pointer {respPerspective === 'to_user'
                              ? 'border-brand-500 bg-brand-600 text-white shadow-sm'
                              : 'border-border bg-surface-2 text-text-muted hover:text-text-main'}"
                          >
                            To User API
                          </button>
                        </div>
                      </div>
                      {#if respPerspective !== 'bridge'}
                      <div class="flex flex-wrap items-center gap-1 border-b border-border-subtle bg-surface/60 px-2 py-1">
                        {#each (respPerspective === 'from_upstream' ? UPSTREAM_RESPONSE_TABS : RESPONSE_DEBUG_TABS) as tab (tab.id)}
                          <button
                            type="button"
                            onclick={() => (activeResponseTabByIndex = { ...activeResponseTabByIndex, [i]: tab.id })}
                            class="rounded-md px-2 py-0.5 font-code text-[10px] font-semibold transition-colors cursor-pointer {activeTab === tab.id
                              ? 'bg-brand-500/20 text-brand-400 border border-brand-500/40'
                              : 'text-text-muted hover:bg-surface-2 hover:text-text-main'}"
                          >
                            {tab.label}
                          </button>
                        {/each}
                      </div>
                      {/if}
                      <pre class="max-h-72 min-w-0 max-w-full overflow-x-auto overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] p-3 font-code text-[11px] leading-relaxed {message.error && respPerspective !== 'bridge' && (activeTab === 'full_response' || activeTab === 'upstream_response') ? 'text-red-200' : 'text-text-main'} custom-scrollbar">{respPerspective === 'bridge' ? formatBridgeResponseJson(message.debugInfo) : formatResponseViewJson(message.debugInfo, activeTab)}</pre>
                    </div>
                  {:else if message.error && message.errorJson}
                    <pre class="mt-1.5 max-h-72 max-w-[85%] min-w-0 overflow-x-auto overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded-[10px] border border-red-500/30 bg-surface-2 p-3 font-code text-[11px] leading-relaxed text-red-200 custom-scrollbar">{message.errorJson}</pre>
                  {:else}
                    <pre class="mt-1.5 max-h-72 max-w-[85%] min-w-0 overflow-x-auto overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded-[10px] border border-border bg-surface-2 p-3 font-code text-[11px] leading-relaxed text-text-main custom-scrollbar">{message.responseJson}</pre>
                  {/if}
                {/if}
              {/if}
            </div>
          {/each}
        {/if}
      </div>
      <div class="border-t border-border-subtle p-2 space-y-2">
        {#if isSttMode}
          <div class="flex flex-wrap items-center gap-2 rounded-[10px] border border-dashed border-brand-500/40 bg-brand-500/5 px-3 py-2 text-xs">
            <label class="inline-flex items-center gap-1.5 rounded-lg bg-brand-500/15 px-2.5 py-1 font-semibold text-brand-400 hover:bg-brand-500/25 cursor-pointer transition-colors">
              <span class="material-symbols-outlined text-[15px]">upload_file</span>
              <span>{sttFile ? 'Change Audio' : 'Upload Audio File'}</span>
              <input
                type="file"
                accept="audio/*,.wav,.mp3,.m4a,.ogg,.webm,.flac"
                class="hidden"
                onchange={(e) => {
                  const files = (e.currentTarget as HTMLInputElement).files
                  sttFile = files && files[0] ? files[0] : null
                }}
              />
            </label>
            {#if sttFile}
              <span class="truncate font-mono text-[11px] text-text-main">{sttFile.name}</span>
              <span class="text-[10px] text-text-muted">({(sttFile.size / 1024).toFixed(1)} KB)</span>
              <button
                type="button"
                onclick={() => (sttFile = null)}
                class="ml-auto text-[10px] text-text-muted hover:text-red-400 cursor-pointer"
              >
                Remove
              </button>
            {:else}
              <span class="text-[11px] text-text-muted">WAV, MP3, M4A, OGG, WebM, FLAC</span>
            {/if}
          </div>
        {/if}
        <div class="flex items-end gap-1.5">
          <textarea
            bind:value={input}
            onkeydown={onKeydown}
            rows="2"
            placeholder={isTtsMode
              ? 'Type text to convert to speech… (Enter to generate)'
              : isSttMode
                ? 'Optional prompt/hint for transcription…'
                : 'Type a prompt… (Enter to send, Shift+Enter for a new line)'}
            class="max-h-48 min-h-[2.75rem] flex-1 resize-y rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-sm text-text-main placeholder:text-text-subtle focus:outline-none focus:ring-1 focus:ring-brand-500/20"
          ></textarea>
          <button
            type="button"
            onclick={() => void send()}
            disabled={!canSend}
            class="inline-flex h-11 items-center gap-1.5 rounded-[10px] bg-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-40 cursor-pointer"
          >
            {sending ? (isTtsMode ? 'Generating…' : isSttMode ? 'Transcribing…' : 'Sending…') : (isTtsMode ? 'Generate' : isSttMode ? 'Transcribe' : 'Send')}
            <span class="material-symbols-outlined text-[18px]">{isTtsMode ? 'volume_up' : isSttMode ? 'mic' : 'send'}</span>
          </button>
        </div>
      </div>
      {/if}
    </div>
  </div>

  <!-- Mobile backdrop for 90% sheet -->
  {#if mobileSheetOpen}
    <button
      type="button"
      aria-label="Close panel"
      onclick={() => (mobileSheetOpen = false)}
      class="fixed inset-0 z-40 bg-black/60 backdrop-blur-[1px] lg:hidden"
    ></button>
  {/if}

  <!-- Right Sidebar Controls & Logs (90% sheet on mobile, compact sidebar on desktop) -->
  <aside
    class="{mobileSheetOpen
      ? 'fixed inset-x-0 bottom-0 z-50 flex h-[90dvh] flex-col rounded-t-[16px] shadow-[var(--shadow-elev)]'
      : 'hidden'} w-full shrink-0 space-y-2.5 overflow-y-auto border border-border bg-surface p-2.5 custom-scrollbar lg:static lg:flex lg:h-auto lg:w-[547px] lg:flex-col lg:rounded-[10px]"
  >
    <div class="flex items-center justify-between gap-2 lg:hidden">
      <span class="text-[11px] font-semibold uppercase tracking-wide text-text-muted">Playground Panel</span>
      <button
        type="button"
        onclick={() => (mobileSheetOpen = false)}
        class="inline-flex items-center gap-1 rounded-[8px] border border-border bg-surface-2 px-2 py-1 text-[11px] font-semibold text-text-muted hover:text-text-main cursor-pointer"
      >
        <span class="material-symbols-outlined text-[14px]">close</span>
        <span>Close</span>
      </button>
    </div>
    <div class="grid grid-cols-2 rounded-[10px] border border-border bg-surface-2 p-0.5">
      <button
        type="button"
        onclick={() => (rightTab = 'manage')}
        class="w-full rounded-[8px] px-3 py-1.5 text-center text-xs font-semibold transition-colors cursor-pointer {rightTab === 'manage'
          ? 'bg-primary text-white shadow-sm'
          : 'text-text-muted hover:text-text-main'}"
      >
        Manage
      </button>
      <button
        type="button"
        onclick={() => (rightTab = 'logs')}
        class="w-full rounded-[8px] px-3 py-1.5 text-center text-xs font-semibold transition-colors cursor-pointer {rightTab === 'logs'
          ? 'bg-primary text-white shadow-sm'
          : 'text-text-muted hover:text-text-main'}"
      >
        Logs
      </button>
    </div>

    {#if rightTab === 'manage'}
    <!-- User Selector (Latest 10 + Search) -->
    <div class="relative space-y-1.5">
      <div class="flex items-center justify-between gap-2">
        <span class="block text-[10px] font-semibold uppercase tracking-wide text-text-subtle">
          User (Latest 10)
        </span>
        <button
          type="button"
          onclick={() => void loadPlaygroundData()}
          disabled={loadingData}
          class="text-[10px] font-semibold text-brand-400 hover:underline cursor-pointer disabled:opacity-50"
        >
          {loadingData ? 'Syncing…' : 'Refresh'}
        </button>
      </div>
      <button
        type="button"
        onclick={() => {
          const next = openMenu === 'user' ? null : 'user'
          openMenu = next
          if (next === 'user') {
            void Promise.all([
              api.getResellerUsers().catch(() => null),
              api.getApiKeys().catch(() => null),
            ]).then(([uRes, kRes]) => {
              if (uRes?.users) {
                allUsers = uRes.users.slice().sort((a, b) => {
                  const ta = Date.parse(a.createdAt || a.updatedAt || '') || 0
                  const tb = Date.parse(b.createdAt || b.updatedAt || '') || 0
                  return tb - ta
                })
              }
              if (Array.isArray(kRes)) allApiKeys = kRes
            })
          }
        }}
        class="flex w-full items-center justify-between gap-2 rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-left text-xs text-text-main transition-colors hover:border-brand-500/50 cursor-pointer"
      >
        <span class="truncate font-medium">
          {selectedUser ? `${selectedUser.userName || selectedUser.id} (${String(parsePlanSetup(selectedUser.planSetup)?.planName || 'Free')})` : 'Select user (auto-fills key)…'}
        </span>
        <span class="material-symbols-outlined text-[16px] text-text-muted transition-transform {openMenu === 'user' ? 'rotate-180' : ''}">expand_more</span>
      </button>
      {#if openMenu === 'user'}
        <div class="absolute z-30 mt-1 w-full rounded-[10px] border border-border bg-surface-2 p-1.5 shadow-[var(--shadow-elev)] space-y-1.5">
          <input
            type="text"
            bind:value={userSearch}
            placeholder="Search latest 10 users..."
            class="w-full rounded-[8px] border border-border bg-surface px-2.5 py-1.5 text-xs text-text-main placeholder:text-text-subtle outline-none"
          />
          <div class="max-h-52 overflow-y-auto space-y-0.5">
            {#if filteredNewestUsers.length === 0}
              <div class="px-2.5 py-2 text-[11px] text-text-subtle">No matching users found</div>
            {:else}
              {#each filteredNewestUsers as u (u.id)}
                <button
                  type="button"
                  onclick={() => selectUser(u)}
                  class="flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer {selectedUserId === u.id ? 'bg-brand-500/15 font-semibold text-brand-400' : 'text-text-main hover:bg-surface-3'}"
                >
                  <div class="min-w-0">
                    <div class="truncate">{u.userName || u.id}</div>
                    <div class="truncate text-[10px] text-text-subtle font-code">{u.id} · {String(parsePlanSetup(u.planSetup)?.planName || 'Free')}</div>
                  </div>
                  {#if selectedUserId === u.id}<span class="material-symbols-outlined text-[15px] shrink-0">check</span>{/if}
                </button>
              {/each}
            {/if}
          </div>
        </div>
      {/if}
    </div>

    <!-- Client API Key -->
    <label class="block space-y-1.5">
      <div class="flex items-center justify-between gap-2">
        <span class="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-text-subtle">
          <span>Client API key</span>
          {#if lookingUpUserByKey}
            <span class="inline-flex items-center gap-1 text-brand-400 normal-case font-normal">
              <span class="h-2.5 w-2.5 animate-spin rounded-full border border-brand-400 border-t-transparent"></span>
              <span>Finding user…</span>
            </span>
          {/if}
        </span>
        <button
          type="button"
          onclick={() => (showApiKey = !showApiKey)}
          class="text-[10px] font-semibold text-text-muted hover:text-text-main cursor-pointer"
        >
          {showApiKey ? 'Hide' : 'Show'}
        </button>
      </div>
      <div class="relative">
        <input
          type={showApiKey ? 'text' : 'password'}
          bind:value={apiKey}
          oninput={handleApiKeyInput}
          onchange={saveKey}
          placeholder="cr-... or paste any API key"
          autocomplete="off"
          class="w-full rounded-[10px] border border-border bg-surface-2 px-3 py-2 {lookingUpUserByKey ? 'pr-8' : ''} font-code text-xs text-text-main placeholder:text-text-subtle focus:outline-none focus:ring-1 focus:ring-brand-500/20"
        />
        {#if lookingUpUserByKey}
          <span
            aria-label="Searching user for API key"
            class="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 animate-spin rounded-full border-2 border-brand-400 border-t-transparent"
          ></span>
        {/if}
      </div>
    </label>

    <!-- User's Assigned Plan (Static text) -->
    <div class="flex items-center justify-between gap-2 px-0.5 text-xs">
      <span class="text-[10px] font-semibold uppercase tracking-wide text-text-subtle">Assigned Plan</span>
      <span class="font-semibold text-text-main">
        {selectedPlan?.name || String(parsePlanSetup(selectedUser?.planSetup)?.planName || '—')}
      </span>
    </div>

    <!-- AI Model Selector -->
    <div class="relative space-y-1.5">
      <div class="flex items-center justify-between gap-2">
        <span class="text-[10px] font-semibold uppercase tracking-wide text-text-subtle">
          AI Model ({visibleModelOptions.length})
        </span>
        <button
          type="button"
          onclick={() => void loadPlaygroundData()}
          disabled={loadingData}
          class="text-[10px] font-semibold text-brand-400 hover:underline cursor-pointer disabled:opacity-50"
        >
          {loadingData ? 'Reloading…' : 'Reload'}
        </button>
      </div>
      <button
        type="button"
        onclick={() => (openMenu = openMenu === 'model' ? null : 'model')}
        class="flex w-full items-center justify-between gap-2 rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-left text-xs text-text-main transition-colors hover:border-brand-500/50 cursor-pointer"
      >
        <span class="truncate font-medium">
          {selectedModelMeta ? `${selectedModelMeta.name} (${selectedModelMeta.id})` : (model || 'Select model…')}
        </span>
        <span class="material-symbols-outlined text-[16px] text-text-muted transition-transform {openMenu === 'model' ? 'rotate-180' : ''}">expand_more</span>
      </button>

      {#if modelSummaryLine}
        <p class="text-[11px] text-text-muted leading-snug break-words">
          {modelSummaryLine}
        </p>
      {/if}

      {#if openMenu === 'model'}
        <div class="absolute z-30 mt-1 w-full rounded-[10px] border border-border bg-surface-2 p-1.5 shadow-[var(--shadow-elev)] space-y-1.5">
          {#if visibleModelOptions.length === 0}
            <div class="space-y-1.5 p-1">
              <p class="text-[11px] text-text-subtle">No models found in this plan. Enter a model ID:</p>
              <input
                type="text"
                bind:value={model}
                placeholder="provider/model-id"
                class="w-full rounded-[8px] border border-border bg-surface px-2.5 py-1.5 font-code text-xs text-text-main placeholder:text-text-subtle outline-none"
              />
            </div>
          {:else}
            <input
              type="text"
              bind:value={modelSearch}
              placeholder="Search models..."
              class="w-full rounded-[8px] border border-border bg-surface px-2.5 py-1.5 text-xs text-text-main placeholder:text-text-subtle outline-none"
            />
            <div class="max-h-52 overflow-y-auto space-y-0.5">
              {#if filteredModelOptions.length === 0}
                <div class="px-2.5 py-2 text-[11px] text-text-subtle">No matching models found</div>
              {:else}
                {#each filteredModelOptions as m (m.id)}
                  <button
                    type="button"
                    onclick={() => selectModelOption(m)}
                    class="flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer {model === m.id ? 'bg-brand-500/15 font-semibold text-brand-400' : 'text-text-main hover:bg-surface-3'}"
                  >
                    <div class="min-w-0">
                      <div class="truncate font-medium">{m.name}</div>
                      {#if m.id !== m.name || m.contextWindow > 0}
                        <div class="truncate text-[10px] text-text-subtle font-code">
                          {m.id !== m.name ? m.id : ''}{m.id !== m.name && m.contextWindow > 0 ? ' · ' : ''}{m.contextWindow > 0 ? fmtTokens(m.contextWindow) : ''}
                        </div>
                      {/if}
                    </div>
                    {#if model === m.id}<span class="material-symbols-outlined text-[15px] shrink-0">check</span>{/if}
                  </button>
                {/each}
              {/if}
            </div>
          {/if}
        </div>
      {/if}
    </div>

    <!-- Capabilities (auto-selected from chosen model) -->
    <div class="space-y-1">
      <span class="block text-[10px] font-semibold uppercase tracking-wide text-text-subtle">Capabilities</span>
      <div class="grid grid-cols-2 gap-1">
        {#each CAPABILITIES as cap (cap.id)}
          {@const active = selectedCapabilities.includes(cap.id)}
          <button
            type="button"
            onclick={() => {
              capability = cap.id
              selectedCapabilities = active
                ? selectedCapabilities.filter((c) => c !== cap.id)
                : [...selectedCapabilities, cap.id]
            }}
            class="flex items-center gap-1 rounded-full border px-2 py-1 text-left text-[11px] font-medium transition-colors cursor-pointer {active
              ? 'border-brand-500 bg-brand-500/15 text-brand-400'
              : 'border-border bg-surface-2 text-text-muted hover:border-border-subtle hover:text-text-main'}"
          >
            <span class="material-symbols-outlined text-[13px]">{cap.icon}</span>
            <span class="truncate">{cap.label}</span>
          </button>
        {/each}
      </div>
    </div>

    <!-- Active Studio Mode Indicator (full controls are in main workspace) -->
    {#if isTtsMode}
      <div class="flex items-center gap-2 rounded-[10px] border border-brand-500/30 bg-brand-500/5 px-3 py-2 text-[11px] text-brand-300">
        <span class="material-symbols-outlined text-[16px] shrink-0">record_voice_over</span>
        <span>TTS Studio active — all voice, language, pause, speed &amp; streaming controls are open on the left.</span>
      </div>
    {:else if isSttMode}
      <div class="flex items-center gap-2 rounded-[10px] border border-brand-500/30 bg-brand-500/5 px-3 py-2 text-[11px] text-brand-300">
        <span class="material-symbols-outlined text-[16px] shrink-0">mic</span>
        <span>STT Studio active — live streaming dictation, language/pack dropdowns, audio file test &amp; API key checks are open on the left.</span>
      </div>
    {/if}

    <!-- Session Usage Summary -->
    <div class="rounded-[10px] border border-border-subtle bg-surface-2/60 p-2 space-y-1.5">
      <div class="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-text-muted">
        <span>Usage Summary</span>
        {#if lastLatencyMs !== null}
          <span class="font-code text-emerald-400">{(lastLatencyMs / 1000).toFixed(2)}s</span>
        {/if}
      </div>
      <div class="grid grid-cols-2 gap-1 font-code text-[11px]">
        <div class="rounded-md border border-border-subtle bg-surface px-2 py-1">
          <div class="text-[9px] text-text-subtle uppercase">{isSttMode ? 'Audio (s)' : 'Input'}</div>
          <div class="font-semibold text-text-main">{(isTtsMode ? ttsUsageTotals.input : isSttMode ? sttUsageTotals.inputSec : sessionUsage.input).toLocaleString()}{isSttMode ? 's' : ''}</div>
        </div>
        <div class="rounded-md border border-border-subtle bg-surface px-2 py-1">
          <div class="text-[9px] text-text-subtle uppercase">{isTtsMode ? 'Output (s)' : isSttMode ? 'Words' : 'Output'}</div>
          <div class="font-semibold text-text-main">{(isTtsMode ? ttsUsageTotals.outputSec : isSttMode ? sttUsageTotals.words : sessionUsage.output).toLocaleString()}{isTtsMode ? 's' : ''}</div>
        </div>
        <div class="rounded-md border border-border-subtle bg-surface px-2 py-1">
          <div class="text-[9px] text-text-subtle uppercase">{isTtsMode || isSttMode ? 'Requests' : 'Cache'}</div>
          <div class="font-semibold text-emerald-400">{(isTtsMode ? ttsUsageTotals.requests : isSttMode ? sttUsageTotals.requests : sessionUsage.cache).toLocaleString()}</div>
        </div>
        <div class="rounded-md border border-border-subtle bg-surface px-2 py-1">
          <div class="text-[9px] text-text-subtle uppercase">{isTtsMode || isSttMode ? 'Est. Cost' : 'Total'}</div>
          <div class="font-semibold text-brand-400">{isTtsMode ? `$${ttsUsageTotals.costUsd.toFixed(5)}` : isSttMode ? `$${sttUsageTotals.costUsd.toFixed(5)}` : sessionUsage.total.toLocaleString()}</div>
        </div>
      </div>
      <div class="flex items-center justify-between border-t border-border-subtle pt-1.5 font-code text-[10px] text-text-muted">
        <span>Context Window</span>
        <span class="text-text-main">
          {selectedModelMeta && selectedModelMeta.contextWindow > 0 ? fmtTokens(selectedModelMeta.contextWindow) : 'N/A'}
        </span>
      </div>
    </div>

    {#if messages.length > 0 || lastRequestDump}
      <button type="button" onclick={clearChat} class="text-[11px] font-semibold text-text-muted underline underline-offset-2 hover:text-text-main cursor-pointer">
        Clear conversation
      </button>
    {/if}
    {:else}
      <div class="space-y-2">
        <div class="flex items-center gap-1.5 rounded-md border border-border-subtle bg-surface-2/40 px-2 py-1 text-[10px] text-text-subtle">
          <span class="material-symbols-outlined text-[13px] text-brand-400 shrink-0">info</span>
          <span>How users interact via API (logs here) — shows client request &amp; response without upstream internals.</span>
        </div>
        {#if lastRequestDump || lastResponseDump || userApiHeadersList.length > 0}
          <div class="space-y-1.5 rounded-[10px] border border-border-subtle bg-surface-2/60 p-2">
            <div class="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-text-muted">
              <span>Latest Exchange</span>
              <div class="flex items-center gap-1.5 font-code">
                {#if lastStatus !== null}
                  <span class="rounded px-1.5 py-0.5 font-semibold {lastStatus < 400 ? 'bg-emerald-500/15 text-emerald-400' : 'bg-red-500/15 text-red-400'}">HTTP {lastStatus}</span>
                {/if}
                {#if lastLatencyMs !== null}
                  <span class="text-text-main">{(lastLatencyMs / 1000).toFixed(2)}s ({lastLatencyMs} ms)</span>
                {/if}
              </div>
            </div>
            <div class="inline-flex w-full rounded-lg border border-border bg-surface p-0.5 text-[10px]">
              <button
                type="button"
                onclick={() => (inspectTab = 'headers')}
                class="flex-1 rounded-md px-2 py-1 font-semibold cursor-pointer {inspectTab === 'headers' ? 'bg-brand-600 text-white' : 'text-text-muted hover:text-text-main'}"
              >
                Response Headers ({userApiHeadersList.length})
              </button>
              <button
                type="button"
                onclick={() => (inspectTab = 'response')}
                class="flex-1 rounded-md px-2 py-1 font-semibold cursor-pointer {inspectTab === 'response' ? 'bg-brand-600 text-white' : 'text-text-muted hover:text-text-main'}"
              >
                Full Response
              </button>
              <button
                type="button"
                onclick={() => (inspectTab = 'request')}
                class="flex-1 rounded-md px-2 py-1 font-semibold cursor-pointer {inspectTab === 'request' ? 'bg-brand-600 text-white' : 'text-text-muted hover:text-text-main'}"
              >
                Full Request
              </button>
            </div>
            <div class="max-h-72 overflow-y-auto font-code text-[11px] leading-relaxed custom-scrollbar">
              {#if inspectTab === 'headers'}
                {#if userApiHeadersList.length === 0}
                  <p class="text-text-subtle">(no response headers)</p>
                {:else}
                  <div class="space-y-1">
                    {#each userApiHeadersList as h (h.name)}
                      <div class="flex items-start justify-between gap-2 border-b border-border-subtle/50 pb-1 last:border-0">
                        <span class="shrink-0 text-brand-400">{h.name}</span>
                        <span class="break-all text-right text-text-main">{h.value}</span>
                      </div>
                    {/each}
                  </div>
                {/if}
              {:else if inspectTab === 'response'}
                <pre class="whitespace-pre-wrap break-all text-text-main">{lastResponseDump || '(empty)'}</pre>
              {:else}
                <pre class="whitespace-pre-wrap break-all text-text-main">{lastRequestDump || '(empty)'}</pre>
              {/if}
            </div>
          </div>
        {:else}
          <div class="rounded-[10px] border border-dashed border-border p-6 text-center text-xs text-text-subtle">
            No logs yet. Send a message in the playground to inspect request, response, and header logs here.
          </div>
        {/if}

        {#if messages.some((m) => m.requestJson || m.responseJson || m.errorJson)}
          <div class="space-y-2">
            <span class="block text-[10px] font-semibold uppercase tracking-wide text-text-subtle">
              Conversation Logs
            </span>
            <div class="space-y-1.5">
              {#each messages as m, idx (idx)}
                {#if m.requestJson || m.responseJson || m.errorJson}
                  <div class="rounded-[10px] border border-border-subtle bg-surface-2/50 p-2.5 space-y-1.5">
                    <div class="flex items-center justify-between text-[10px] font-code">
                      <span class="font-semibold {m.role === 'user' ? 'text-brand-400' : m.error ? 'text-red-400' : 'text-emerald-400'}">
                        {m.role === 'user' ? 'REQUEST' : m.error ? 'ERROR' : 'RESPONSE'}
                      </span>
                      <span class="text-text-subtle">
                        {m.status ? `HTTP ${m.status}` : ''}{m.latencyMs !== undefined ? ` · ${(m.latencyMs / 1000).toFixed(2)}s` : ''}
                      </span>
                    </div>
                    <pre class="max-h-40 overflow-y-auto whitespace-pre-wrap break-words font-code text-[10px] leading-relaxed text-text-main custom-scrollbar">{formatUserApiLogEntry(m)}</pre>
                  </div>
                {/if}
              {/each}
            </div>
          </div>
        {/if}
      </div>
    {/if}
  </aside>
</div>
