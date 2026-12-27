<script lang="ts">
  import { onDestroy, onMount } from 'svelte'
  import Badge from '../../lib/ui/Badge.svelte'
  import CustomSelect, { type SelectOption } from '../../lib/ui/CustomSelect.svelte'
  import Toggle from '../../lib/ui/Toggle.svelte'

  interface TinyasrAsset {
    id: string
    file: string
    extractedFile: string
    label: string
    languages: string[]
    sizeMiB: number
    ramMB: number
    featured?: boolean
    kind: 'asr' | 'helper'
    description?: string
    installed: boolean
    loaded?: boolean
    diskMB: number
    download: { progress: number; status: string } | null
    stats?: {
      calls: number
      audioSeconds: number
      genSeconds: number
      chars: number
      lastUsedAt: string
    }
  }

  interface TinyasrConfig {
    modelAlias: string
    displayName: string
    defaultLang: string
    autoDetectLang: boolean
    useParagraphs: boolean
    threads: number
    maxRamMB: number
    maxLoadedModels: number
    maxQueueSize: number
    beam: number
    pricePerMinuteUsd: number
    allowedLanguages: string[]
    preloadModels: string[]
  }

  interface TinyasrStatus {
    ok: boolean
    engineBuilt: boolean
    installInProgress: boolean
    installError: string
    installStep?: string
    installProgress?: number
    installStartedAt?: number
    installLogs: string[]
    runtimeLogs: string[]
    lastError: string
    enabled: boolean
    loadedModels: string[]
    vadInstalled: boolean
    lidInstalled: boolean
    paraInstalled: boolean
    activeQueue: number
    peakQueue: number
    memory: {
      estimatedRamMB: number
      maxRamMB: number
      maxLoadedModels: number
      utilizationPct: number
      hostTotalMB: number
      hostFreeMB: number
    }
    disk: {
      providerFolderPath: string
      modelsDirPath: string
      binPath: string
      modelsMB: number
      engineBinMB: number
      totalRomMB: number
    }
    metrics: {
      transcriptions: number
      totalAudioSeconds: number
      totalGenSeconds: number
      totalChars: number
      avgRt: number
      lastTranscription: {
        modelId: string
        lang: string
        detectedLang: string | null
        audioSeconds: number
        genSeconds: number
        rt: number
        chars: number
        words: number
        timestamp: string
      } | null
    }
    helpers: TinyasrAsset[]
    models: TinyasrAsset[]
    config: TinyasrConfig
  }

  let activeTab = $state<'setup' | 'analytics' | 'use'>('setup')
  let status = $state<TinyasrStatus | null>(null)
  let loading = $state(true)
  let busy = $state<string | null>(null)
  let msg = $state('')
  let err = $state('')
  let copiedLogs = $state<'banner' | 'main' | null>(null)
  let showBuildBanner = $state(false)
  let pollTimer: ReturnType<typeof setInterval> | null = null

  async function copyLogs(which: 'banner' | 'main') {
    if (!status) return
    const text =
      which === 'banner'
        ? status.installLogs.join('\n')
        : [...status.installLogs, ...status.runtimeLogs].join('\n')
    try {
      await navigator.clipboard.writeText(text || 'No logs yet.')
      copiedLogs = which
      setTimeout(() => {
        if (copiedLogs === which) copiedLogs = null
      }, 1500)
    } catch {
      err = 'Could not copy logs to clipboard.'
    }
  }

  // Model filtering
  let modelQuery = $state('')
  let modelFilter = $state<'all' | 'featured' | 'installed' | 'loaded'>('all')

  // Config draft (for Use tab edit)
  let draft = $state<TinyasrConfig>({
    modelAlias: 'tinyasr-local',
    displayName: 'TinyASR (Built-in)',
    defaultLang: 'ur',
    autoDetectLang: true,
    useParagraphs: true,
    threads: 2,
    maxRamMB: 512,
    maxLoadedModels: 4,
    maxQueueSize: 16,
    beam: 4,
    pricePerMinuteUsd: 0,
    allowedLanguages: [],
    preloadModels: [],
  })
  let configDirty = $state(false)
  let savingConfig = $state(false)

  // Live Streaming Dictation state (Step 3)
  let streamLang = $state('')
  let streamModelId = $state('')
  let streamActive = $state(false)
  let streamBusy = $state(false)
  let streamText = $state('')
  let streamStatus = $state('')
  let streamErr = $state('')
  let streamElapsed = $state(0)
  let streamCopied = $state(false)
  let streamAudioCtx: AudioContext | null = null
  let streamSource: MediaStreamAudioSourceNode | null = null
  let streamProcessor: ScriptProcessorNode | null = null
  let streamMic: MediaStream | null = null
  let streamPcmBuffer: Float32Array[] = []
  let streamChunkTimer: ReturnType<typeof setInterval> | null = null
  let streamClockTimer: ReturnType<typeof setInterval> | null = null
  let streamInFlight = false

  function floatToWav16k(samples: Float32Array, sampleRate: number): File {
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

  async function flushStreamChunk(force = false) {
    if (streamInFlight && !force) return
    if (streamPcmBuffer.length === 0) return
    const totalLen = streamPcmBuffer.reduce((s, a) => s + a.length, 0)
    if (totalLen < 4000 && !force) return
    const merged = new Float32Array(totalLen)
    let off = 0
    for (const chunk of streamPcmBuffer) {
      merged.set(chunk, off)
      off += chunk.length
    }
    streamPcmBuffer = []
    const sr = streamAudioCtx?.sampleRate || 16000
    const wavFile = floatToWav16k(merged, sr)

    streamInFlight = true
    streamBusy = true
    streamStatus = 'Transcribing live chunk…'
    try {
      const fd = new FormData()
      fd.append('file', wavFile)
      if (streamLang.trim()) fd.append('language', streamLang.trim())
      if (streamModelId.trim()) fd.append('modelId', streamModelId.trim())
      const res = await fetch('/api/media-providers/builtin/tinyasr/test', { method: 'POST', body: fd })
      const data = await res.json()
      if (res.ok && data.ok) {
        const chunkText = String(data.text || '').trim()
        if (chunkText) {
          streamText = streamText ? `${streamText} ${chunkText}` : chunkText
        }
        streamStatus = `Live · ${data.language} · ${data.genSeconds}s (${data.rt}× RT)`
        streamErr = ''
      } else {
        streamErr = data.error || `HTTP ${res.status}`
        streamStatus = 'Error'
      }
    } catch (e) {
      streamErr = e instanceof Error ? e.message : String(e)
      streamStatus = 'Error'
    } finally {
      streamInFlight = false
      streamBusy = false
    }
  }

  async function toggleLiveStream() {
    if (streamActive) {
      streamActive = false
      if (streamChunkTimer) { clearInterval(streamChunkTimer); streamChunkTimer = null }
      if (streamClockTimer) { clearInterval(streamClockTimer); streamClockTimer = null }
      streamProcessor?.disconnect()
      streamSource?.disconnect()
      streamMic?.getTracks().forEach((t) => t.stop())
      streamStatus = 'Finishing final chunk…'
      await flushStreamChunk(true)
      await streamAudioCtx?.close().catch(() => {})
      streamAudioCtx = null
      streamProcessor = null
      streamSource = null
      streamMic = null
      if (!streamErr) streamStatus = 'Stopped'
      await fetchStatus(false)
      return
    }

    streamErr = ''
    streamStatus = 'Requesting microphone…'
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
      streamMic = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamAudioCtx = new AudioCtx()
      streamSource = streamAudioCtx.createMediaStreamSource(streamMic)
      streamProcessor = streamAudioCtx.createScriptProcessor(4096, 1, 1)
      streamPcmBuffer = []
      streamProcessor.onaudioprocess = (ev) => {
        if (!streamActive) return
        const input = ev.inputBuffer.getChannelData(0)
        streamPcmBuffer.push(new Float32Array(input))
      }
      streamSource.connect(streamProcessor)
      streamProcessor.connect(streamAudioCtx.destination)

      streamElapsed = 0
      streamActive = true
      streamStatus = 'Listening… speak now'
      streamClockTimer = setInterval(() => { streamElapsed += 1 }, 1000)
      streamChunkTimer = setInterval(() => { void flushStreamChunk(false) }, 2600)
    } catch (e) {
      streamErr = `Mic error: ${e instanceof Error ? e.message : String(e)}`
      streamStatus = ''
      streamActive = false
    }
  }

  async function copyStreamText() {
    try {
      await navigator.clipboard.writeText(streamText)
      streamCopied = true
      setTimeout(() => { streamCopied = false }, 1500)
    } catch {
      streamErr = 'Could not copy transcript.'
    }
  }

  // Live Test state (Step 4)
  let testLang = $state('')
  let testModelId = $state('')
  let testCopied = $state(false)
  let testFileInputEl = $state<HTMLInputElement | null>(null)

  async function copyTestResult() {
    if (!testResult?.text) return
    try {
      await navigator.clipboard.writeText(String(testResult.text))
      testCopied = true
      setTimeout(() => { testCopied = false }, 1500)
    } catch {
      testErr = 'Could not copy transcript.'
    }
  }

  let testFile = $state<File | null>(null)
  let testBusy = $state(false)
  let testResult = $state<any>(null)
  let testErr = $state('')
  let recording = $state(false)
  let recSeconds = $state(0)
  let mediaRecorder: MediaRecorder | null = null
  let recStream: MediaStream | null = null
  let recTimer: ReturnType<typeof setInterval> | null = null
  let recChunks: BlobPart[] = []

  function fmtMB(mb: number | undefined): string {
    if (!mb || mb <= 0) return '0 MB'
    if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`
    return `${mb.toFixed(1)} MB`
  }

  let installedCount = $derived(status ? status.models.filter((m) => m.installed).length : 0)
  let helpersRomMB = $derived(status ? status.helpers.reduce((s, h) => s + (h.sizeMiB || 0), 0) : 0)
  let helpersRamMB = $derived(status ? status.helpers.reduce((s, h) => s + (h.ramMB || 0), 0) : 0)
  let allModelsRomMB = $derived(status ? status.models.reduce((s, m) => s + (m.sizeMiB || 0), 0) + helpersRomMB : 0)
  let allModelsRamMB = $derived(status ? status.models.reduce((s, m) => s + (m.ramMB || 0), 0) + helpersRamMB : 0)
  let installedModelsRamMB = $derived(
    status ? status.models.filter((m) => m.installed).reduce((s, m) => s + (m.ramMB || 0), 0) + helpersRamMB : 0
  )
  let allHelpersInstalled = $derived(
    status ? status.helpers.every((h) => h.installed) : false
  )

  async function quickPatchConfig(patch: Partial<TinyasrConfig>) {
    try {
      const res = await fetch('/api/media-providers/builtin/tinyasr/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
      const data = await res.json()
      if (res.ok && data.ok) {
        draft = { ...draft, ...data.config }
        await fetchStatus(false)
      }
    } catch {
      // ignore
    }
  }
  let filteredModels = $derived.by(() => {
    if (!status) return []
    const q = modelQuery.trim().toLowerCase()
    return status.models.filter((m) => {
      if (modelFilter === 'featured' && !m.featured) return false
      if (modelFilter === 'installed' && !m.installed) return false
      if (modelFilter === 'loaded' && !m.loaded) return false
      if (!q) return true
      return (
        m.id.toLowerCase().includes(q) ||
        m.label.toLowerCase().includes(q) ||
        m.languages.some((l) => l.toLowerCase().includes(q))
      )
    })
  })

  const LANG_NAMES: Record<string, string> = {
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

  const POPULAR_LANGS = ['ur', 'en', 'hi', 'ar', 'ru', 'fa', 'tr', 'bn', 'pa', 'es', 'fr', 'de', 'zh']

  const RAM_OPTIONS = [
    { value: 128, label: '128 MB (~2 models)' },
    { value: 256, label: '256 MB (~5 models)' },
    { value: 512, label: '512 MB (~10 models)' },
    { value: 768, label: '768 MB (~15 models)' },
    { value: 1024, label: '1 GB (~20 models)' },
    { value: 1536, label: '1.5 GB (~30 models)' },
    { value: 2048, label: '2 GB (All models)' },
    { value: 4096, label: '4 GB' },
    { value: 8192, label: '8 GB' },
  ]
  const LOADED_MODELS_OPTIONS = [1, 2, 3, 4, 6, 8, 12, 16, 24, 38]
  const QUEUE_OPTIONS = [4, 8, 16, 32, 64, 128, 256]
  const THREAD_OPTIONS = [1, 2, 3, 4, 6, 8, 12, 16]
  const BEAM_OPTIONS = [
    { value: 1, label: '1 — Fastest' },
    { value: 2, label: '2 — Balanced' },
    { value: 4, label: '4 — Default (Recommended)' },
    { value: 6, label: '6 — High Accuracy' },
    { value: 8, label: '8 — Max Accuracy' },
  ]
  const PRICE_OPTIONS = [
    { value: 0, label: '$0.000 / min (Free)' },
    { value: 0.005, label: '$0.005 / min' },
    { value: 0.01, label: '$0.010 / min' },
    { value: 0.015, label: '$0.015 / min' },
    { value: 0.03, label: '$0.030 / min' },
    { value: 0.06, label: '$0.060 / min ($0.001/s)' },
    { value: 0.1, label: '$0.100 / min' },
    { value: 0.25, label: '$0.250 / min' },
  ]

  let languageOptions = $derived.by(() => {
    const codes = new Set<string>(POPULAR_LANGS)
    if (status) {
      for (const m of status.models) {
        for (const l of m.languages) codes.add(l)
      }
    }
    const ordered = Array.from(codes).sort((a, b) => {
      const ia = POPULAR_LANGS.indexOf(a)
      const ib = POPULAR_LANGS.indexOf(b)
      if (ia !== -1 && ib !== -1) return ia - ib
      if (ia !== -1) return -1
      if (ib !== -1) return 1
      return (LANG_NAMES[a] || a).localeCompare(LANG_NAMES[b] || b)
    })
    return ordered.map((code) => ({
      value: code,
      label: `${LANG_NAMES[code] || code} (${code})`,
    }))
  })

  let packOptions = $derived.by(() => {
    if (!status) return []
    return [...status.models]
      .sort((a, b) => Number(b.installed) - Number(a.installed) || Number(Boolean(b.featured)) - Number(Boolean(a.featured)))
      .map((m) => ({
        value: m.id,
        label: `${m.installed ? '✓ ' : ''}${m.label} (${m.id})`,
      }))
  })

  let analyticsLoading = $state(false)

  async function refreshAnalytics() {
    analyticsLoading = true
    try {
      await fetchStatus(false)
    } finally {
      analyticsLoading = false
    }
  }

  let tableModels = $derived(
    status
      ? status.models
          .filter((m) => m.installed || m.loaded || (m.stats?.calls || 0) > 0)
          .sort((a, b) => Number(Boolean(b.loaded)) - Number(Boolean(a.loaded)) || (b.stats?.calls || 0) - (a.stats?.calls || 0) || b.diskMB - a.diskMB)
      : []
  )

  let ramSelectOptions = $derived<SelectOption[]>(
    RAM_OPTIONS.some((o) => o.value === draft.maxRamMB)
      ? RAM_OPTIONS.map((o) => ({ value: String(o.value), label: o.label }))
      : [...RAM_OPTIONS.map((o) => ({ value: String(o.value), label: o.label })), { value: String(draft.maxRamMB), label: `${draft.maxRamMB} MB (Custom)` }]
  )
  let loadedSelectOptions = $derived<SelectOption[]>(
    LOADED_MODELS_OPTIONS.includes(draft.maxLoadedModels)
      ? LOADED_MODELS_OPTIONS.map((n) => ({ value: String(n), label: n === 38 ? '38 (All packs)' : `${n} model${n > 1 ? 's' : ''}` }))
      : [...LOADED_MODELS_OPTIONS.map((n) => ({ value: String(n), label: n === 38 ? '38 (All packs)' : `${n} model${n > 1 ? 's' : ''}` })), { value: String(draft.maxLoadedModels), label: `${draft.maxLoadedModels} (Custom)` }]
  )
  let queueSelectOptions = $derived<SelectOption[]>(
    QUEUE_OPTIONS.includes(draft.maxQueueSize)
      ? QUEUE_OPTIONS.map((n) => ({ value: String(n), label: `${n} requests` }))
      : [...QUEUE_OPTIONS.map((n) => ({ value: String(n), label: `${n} requests` })), { value: String(draft.maxQueueSize), label: `${draft.maxQueueSize} (Custom)` }]
  )
  let threadSelectOptions = $derived<SelectOption[]>(
    THREAD_OPTIONS.includes(draft.threads)
      ? THREAD_OPTIONS.map((n) => ({ value: String(n), label: `${n} parallel` }))
      : [...THREAD_OPTIONS.map((n) => ({ value: String(n), label: `${n} parallel` })), { value: String(draft.threads), label: `${draft.threads} (Custom)` }]
  )
  let beamSelectOptions: SelectOption[] = BEAM_OPTIONS.map((o) => ({ value: String(o.value), label: o.label }))
  let autoLanguageOptions = $derived<SelectOption[]>([
    { value: '', label: 'Auto-detect (TinyLID)' },
    ...languageOptions,
  ])
  let autoPackOptions = $derived<SelectOption[]>([
    { value: '', label: 'Auto-select best pack' },
    ...packOptions,
  ])

  let usedModels = $derived(
    status ? status.models.filter((m) => (m.stats?.calls || 0) > 0).sort((a, b) => (b.stats?.calls || 0) - (a.stats?.calls || 0)) : []
  )

  async function fetchStatus(syncDraft = false) {
    try {
      const res = await fetch('/api/media-providers/builtin/tinyasr/status')
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = (await res.json()) as TinyasrStatus
      status = data
      if (syncDraft && !configDirty && data.config) {
        draft = { ...data.config }
      }
    } catch (e) {
      err = e instanceof Error ? e.message : String(e)
    } finally {
      loading = false
    }
  }

  function startPolling() {
    if (pollTimer) clearInterval(pollTimer)
    pollTimer = setInterval(() => {
      const hasDl =
        status?.installInProgress ||
        status?.models.some((m) => m.download) ||
        status?.helpers.some((h) => h.download)
      if (hasDl || activeTab === 'setup' || activeTab === 'analytics') {
        void fetchStatus(false)
      }
    }, 1500)
  }

  onMount(() => {
    void fetchStatus(true)
    startPolling()
  })

  onDestroy(() => {
    if (pollTimer) clearInterval(pollTimer)
    if (recTimer) clearInterval(recTimer)
    if (recStream) recStream.getTracks().forEach((t) => t.stop())
  })

  async function callPost(url: string, body?: any, busyKey?: string, okMsg?: string) {
    busy = busyKey || url
    msg = ''
    err = ''
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : '{}',
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.ok === false) throw new Error(data.error || `HTTP ${res.status}`)
      if (okMsg) msg = okMsg
      await fetchStatus(false)
    } catch (e) {
      err = e instanceof Error ? e.message : String(e)
    } finally {
      busy = null
    }
  }

  async function toggleRuntime() {
    if (!status) return
    if (status.enabled) {
      await callPost('/api/media-providers/builtin/tinyasr/unload', {}, 'toggle', 'TinyASR runtime stopped.')
    } else {
      await callPost('/api/media-providers/builtin/tinyasr/load', {}, 'toggle', 'TinyASR runtime enabled.')
    }
  }

  async function saveConfig() {
    savingConfig = true
    msg = ''
    err = ''
    try {
      const res = await fetch('/api/media-providers/builtin/tinyasr/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      })
      const data = await res.json()
      if (!res.ok || data.ok === false) throw new Error(data.error || `HTTP ${res.status}`)
      draft = { ...data.config }
      configDirty = false
      msg = 'Configuration saved.'
      await fetchStatus(false)
    } catch (e) {
      err = e instanceof Error ? e.message : String(e)
    } finally {
      savingConfig = false
    }
  }

  // Convert any browser-decodable audio Blob/File to 16 kHz mono 16-bit WAV
  async function convertToWav16k(blob: Blob): Promise<File> {
    const arr = await blob.arrayBuffer()
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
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

      const buffer = new ArrayBuffer(44 + samples.length * 2)
      const view = new DataView(buffer)
      const writeStr = (off: number, s: string) => {
        for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i))
      }
      writeStr(0, 'RIFF')
      view.setUint32(4, 36 + samples.length * 2, true)
      writeStr(8, 'WAVE')
      writeStr(12, 'fmt ')
      view.setUint32(16, 16, true)
      view.setUint16(20, 1, true)
      view.setUint16(22, 1, true)
      view.setUint32(24, targetRate, true)
      view.setUint32(28, targetRate * 2, true)
      view.setUint16(32, 2, true)
      view.setUint16(34, 16, true)
      writeStr(36, 'data')
      view.setUint32(40, samples.length * 2, true)
      for (let i = 0; i < samples.length; i++) {
        const s = Math.max(-1, Math.min(1, samples[i]))
        view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true)
      }
      return new File([buffer], 'audio-16k.wav', { type: 'audio/wav' })
    } finally {
      await ctx.close().catch(() => {})
    }
  }

  async function toggleRecord() {
    if (recording) {
      mediaRecorder?.stop()
      recording = false
      if (recTimer) { clearInterval(recTimer); recTimer = null }
      return
    }
    testErr = ''
    try {
      recStream = await navigator.mediaDevices.getUserMedia({ audio: true })
      recChunks = []
      mediaRecorder = new MediaRecorder(recStream)
      mediaRecorder.ondataavailable = (e) => { if (e.data.size > 0) recChunks.push(e.data) }
      mediaRecorder.onstop = async () => {
        recStream?.getTracks().forEach((t) => t.stop())
        recStream = null
        try {
          const blob = new Blob(recChunks, { type: mediaRecorder?.mimeType || 'audio/webm' })
          testFile = await convertToWav16k(blob)
        } catch (e) {
          testErr = `Mic conversion error: ${e instanceof Error ? e.message : String(e)}`
        }
      }
      recSeconds = 0
      recording = true
      mediaRecorder.start()
      recTimer = setInterval(() => { recSeconds += 1 }, 1000)
    } catch (e) {
      testErr = `Mic error: ${e instanceof Error ? e.message : String(e)}`
    }
  }

  async function handleFileSelect(ev: Event) {
    const input = ev.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    if (!file) return
    testErr = ''
    try {
      testFile = file.name.toLowerCase().endsWith('.wav') ? file : await convertToWav16k(file)
    } catch {
      testFile = file
    }
  }

  async function runTranscribeTest() {
    if (!testFile) {
      testErr = 'Please upload or record an audio sample first.'
      return
    }
    testBusy = true
    testErr = ''
    testResult = null
    try {
      const fd = new FormData()
      fd.append('file', testFile)
      if (testLang.trim()) fd.append('language', testLang.trim())
      if (testModelId.trim()) fd.append('modelId', testModelId.trim())
      const res = await fetch('/api/media-providers/builtin/tinyasr/test', { method: 'POST', body: fd })
      const data = await res.json()
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`)
      testResult = data
      await fetchStatus(false)
    } catch (e) {
      testErr = e instanceof Error ? e.message : String(e)
    } finally {
      testBusy = false
    }
  }
</script>

<div class="tinyasr-panel flex flex-col">
  <!-- Connected Folder Tabs (mirrors PokkaBuiltinPanel) -->
  <div class="flex items-end gap-1.5 px-2 -mb-px relative z-10" role="tablist" aria-label="TinyASR sections">
    <button
      type="button"
      role="tab"
      aria-selected={activeTab === 'setup'}
      onclick={() => (activeTab = 'setup')}
      class="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-t-xl border transition-colors cursor-pointer {activeTab === 'setup'
        ? 'bg-surface text-text-main border-border-subtle border-b-surface'
        : 'bg-sidebar/60 text-text-muted border-transparent hover:text-text-main hover:bg-surface-2/60'}"
    >
      <span class="material-symbols-outlined text-sm">build</span>
      Setup
    </button>
    <button
      type="button"
      role="tab"
      aria-selected={activeTab === 'analytics'}
      onclick={() => { activeTab = 'analytics'; void fetchStatus(false) }}
      class="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-t-xl border transition-colors cursor-pointer {activeTab === 'analytics'
        ? 'bg-surface text-text-main border-border-subtle border-b-surface'
        : 'bg-sidebar/60 text-text-muted border-transparent hover:text-text-main hover:bg-surface-2/60'}"
    >
      <span class="material-symbols-outlined text-sm">monitoring</span>
      Analytics
    </button>
    <button
      type="button"
      role="tab"
      aria-selected={activeTab === 'use'}
      onclick={() => { activeTab = 'use'; void fetchStatus(true) }}
      class="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-t-xl border transition-colors cursor-pointer {activeTab === 'use'
        ? 'bg-surface text-text-main border-border-subtle border-b-surface'
        : 'bg-sidebar/60 text-text-muted border-transparent hover:text-text-main hover:bg-surface-2/60'}"
    >
      <span class="material-symbols-outlined text-sm">tune</span>
      Use
    </button>
  </div>

  <!-- Seamless Connected Panel Body -->
  <div class="bg-surface border border-border-subtle rounded-b-[14px] rounded-tr-[14px] shadow-[var(--shadow-soft)] p-6 flex flex-col gap-6">
    {#if msg}
      <div class="px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs">{msg}</div>
    {/if}
    {#if err}
      <div class="px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-300 text-xs">{err}</div>
    {/if}

    {#if loading && !status}
      <div class="text-xs text-text-muted py-6">Loading TinyASR status…</div>
    {:else if status && activeTab === 'setup'}
      <!-- Header & Runtime Toggle -->
      <div class="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div class="min-w-0">
          <h2 class="text-lg font-semibold text-text-main tracking-tight">Built-in Setup &amp; Runtime</h2>
          <p class="text-xs text-text-muted font-mono truncate mt-0.5" title={status.disk.providerFolderPath}>
            {status.disk.providerFolderPath}
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2 shrink-0">
          <div class="inline-flex items-center gap-2 h-8 px-3 rounded-lg border border-border bg-surface-2">
            <span class="text-xs font-medium {status.enabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-text-muted'}">
              {status.enabled ? `Enabled (${status.loadedModels.length} loaded)` : 'Disabled (Idle)'}
            </span>
            <Toggle size="sm" checked={status.enabled} disabled={busy === 'toggle'} onchange={() => void toggleRuntime()} />
          </div>

          <button
            type="button"
            disabled={status.installInProgress || busy === 'install'}
            onclick={() => { showBuildBanner = true; void callPost('/api/media-providers/builtin/tinyasr/install', { downloadHelpers: true }, 'install', 'Engine build started — live progress below!') }}
            class="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            <span class="material-symbols-outlined text-sm {status.installInProgress ? 'animate-spin' : ''}">
              {status.installInProgress ? 'progress_activity' : 'download'}
            </span>
            {status.installInProgress ? `Building… ${status.installProgress || 0}%` : status.engineBuilt ? 'Rebuild Engine' : 'Build Engine + Helpers'}
          </button>
        </div>
      </div>

      <!-- Live Build Progress Banner (stays visible after build until user clicks ×) -->
      {#if status.installInProgress || status.installError || showBuildBanner}
        {@const buildDone = !status.installInProgress && !status.installError}
        <div class="rounded-xl border {status.installError ? 'border-rose-500/30 bg-rose-500/5' : buildDone ? 'border-emerald-500/30 bg-emerald-500/5' : 'border-primary/30 bg-primary/5'} p-3.5 flex flex-col gap-2">
          <div class="flex items-center justify-between gap-2 text-xs">
            <div class="inline-flex items-center gap-2 font-semibold {status.installError ? 'text-rose-600 dark:text-rose-400' : buildDone ? 'text-emerald-600 dark:text-emerald-400' : 'text-primary'}">
              {#if status.installInProgress}
                <span class="material-symbols-outlined text-sm animate-spin">progress_activity</span>
              {:else if status.installError}
                <span class="material-symbols-outlined text-sm">error</span>
              {:else}
                <span class="material-symbols-outlined text-sm">check_circle</span>
              {/if}
              <span>{status.installStep || (status.installError ? `Build failed: ${status.installError}` : buildDone ? 'Build complete!' : 'Building TinyASR engine…')}</span>
            </div>
            <div class="inline-flex items-center gap-2">
              <span class="font-mono text-[11px] text-text-muted">
                {buildDone ? 100 : status.installProgress || 0}%
                {#if status.installStartedAt && status.installInProgress}
                  · {Math.max(0, Math.round((Date.now() - status.installStartedAt) / 1000))}s
                {/if}
              </span>
              {#if !status.installInProgress}
                <button
                  type="button"
                  onclick={() => (showBuildBanner = false)}
                  aria-label="Hide build logs"
                  title="Hide build logs"
                  class="inline-flex items-center justify-center w-6 h-6 rounded-md hover:bg-black/10 dark:hover:bg-white/10 text-text-muted hover:text-text-main cursor-pointer"
                >
                  <span class="material-symbols-outlined text-sm">close</span>
                </button>
              {/if}
            </div>
          </div>
          <div class="h-1.5 rounded-full bg-border overflow-hidden">
            <div
              class="h-full transition-all duration-500 {status.installError ? 'bg-rose-500' : buildDone ? 'bg-emerald-500' : 'bg-primary'}"
              style="width: {status.installError || buildDone ? 100 : Math.max(5, status.installProgress || 5)}%"
            ></div>
          </div>
          {#if status.installLogs.length > 0}
            <div class="relative">
              <button
                type="button"
                onclick={() => void copyLogs('banner')}
                class="absolute top-1.5 right-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-zinc-200 text-[10px] font-medium cursor-pointer"
              >
                <span class="material-symbols-outlined text-xs">{copiedLogs === 'banner' ? 'check' : 'content_copy'}</span>
                {copiedLogs === 'banner' ? 'Copied' : 'Copy'}
              </button>
              <pre class="rounded-lg bg-black/85 text-emerald-300 text-[10px] font-mono p-2 pr-16 max-h-24 overflow-y-auto whitespace-pre-wrap">{status.installLogs.slice(-5).join('\n')}</pre>
            </div>
          {/if}
        </div>
      {/if}

      <!-- Resource Summary Cards (Live vs Max vs All-38 Totals) -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div class="p-3 rounded-xl border border-border-subtle bg-surface-2/40">
          <div class="text-[11px] text-text-muted font-medium">Native Engine</div>
          <div class="mt-1 flex items-center gap-2">
            <Badge tone={status.engineBuilt ? 'success' : 'warning'} size="sm">
              {status.engineBuilt ? 'Built' : 'Not Built'}
            </Badge>
            <span class="text-xs font-mono text-text-muted">{fmtMB(status.disk.engineBinMB)}</span>
          </div>
          <div class="text-[10px] text-text-muted mt-1">Zero-dep Rust + C bridge</div>
        </div>
        <div class="p-3 rounded-xl border border-border-subtle bg-surface-2/40">
          <div class="text-[11px] text-text-muted font-medium">RAM Used / Budget</div>
          <div class="mt-1 text-sm font-semibold text-text-main">
            {fmtMB(status.memory.estimatedRamMB)} <span class="text-xs font-normal text-text-muted">/ {fmtMB(status.memory.maxRamMB)}</span>
          </div>
          <div class="mt-1.5 h-1.5 rounded-full bg-border overflow-hidden">
            <div class="h-full bg-primary transition-all" style="width: {status.memory.utilizationPct}%"></div>
          </div>
          <div class="text-[10px] text-text-muted mt-1">If all {status.models.length} loaded: ~{fmtMB(allModelsRamMB)}</div>
        </div>
        <div class="p-3 rounded-xl border border-border-subtle bg-surface-2/40">
          <div class="text-[11px] text-text-muted font-medium">Disk / ROM Used</div>
          <div class="mt-1 text-sm font-semibold text-text-main">
            {fmtMB(status.disk.totalRomMB)} <span class="text-xs font-normal text-text-muted">/ ~{fmtMB(allModelsRomMB)}</span>
          </div>
          <div class="text-[10px] text-text-muted mt-1">{installedCount} / {status.models.length} packs · All {status.models.length}: ~{fmtMB(allModelsRomMB)}</div>
        </div>
        <div class="p-3 rounded-xl border border-border-subtle bg-surface-2/40">
          <div class="text-[11px] text-text-muted font-medium">Active Queue / Max In-Queue</div>
          <div class="mt-1 text-sm font-semibold text-text-main">
            {status.activeQueue} <span class="text-xs font-normal text-text-muted">/ {status.config.maxQueueSize}</span>
          </div>
          <div class="text-[10px] text-text-muted mt-1">Peak: {status.peakQueue} · Parallel: {status.config.threads} · LRU: {status.config.maxLoadedModels}</div>
        </div>
      </div>

      <!-- Model Specifications & Capabilities (mirrors PokkaBuiltinPanel) -->
      <div class="rounded-xl border border-border bg-sidebar/30 p-4 flex flex-col gap-3">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <h3 class="text-xs font-semibold text-text-main uppercase tracking-wider flex items-center gap-1.5">
            <span class="material-symbols-outlined text-sm text-primary">info</span>
            Model Specifications
          </h3>
          <div class="flex items-center gap-1.5 flex-wrap">
            <a
              href="https://dkaraush.github.io/tinyasr/web/"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md border border-border bg-surface hover:bg-surface-2 text-text-main text-[11px] font-medium transition-colors"
              title="Open official online TinyASR live demo"
            >
              <span class="material-symbols-outlined text-xs text-primary">open_in_new</span>
              Live Online Demo
            </a>
            <Badge variant="default" size="sm">INT4 Quantized</Badge>
            <Badge tone="primary" size="sm">dkaraush/tinyasr</Badge>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
          <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border bg-surface/60">
            <span class="text-text-muted">Languages</span>
            <span class="font-semibold text-text-main">75 supported ({status.models.length} packs)</span>
          </div>
          <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border bg-surface/60">
            <span class="text-text-muted">Auto Language ID</span>
            <span class="font-semibold text-emerald-600 dark:text-emerald-400">Yes (TinyLID · 78 langs)</span>
          </div>
          <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border bg-surface/60">
            <span class="text-text-muted">Auto Paragraphs</span>
            <span class="font-semibold text-emerald-600 dark:text-emerald-400">Yes (TinyPar · ~0.7 MiB)</span>
          </div>
          <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border bg-surface/60">
            <span class="text-text-muted">Voice Activity Detection</span>
            <span class="font-semibold text-emerald-600 dark:text-emerald-400">Yes (Silero VAD)</span>
          </div>
          <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border bg-surface/60">
            <span class="text-text-muted">Expected RAM (1 pack / All {status.models.length})</span>
            <span class="font-mono text-text-main">~41–48 MB / ~{fmtMB(allModelsRamMB)}</span>
          </div>
          <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border bg-surface/60">
            <span class="text-text-muted">Expected ROM (1 pack / All {status.models.length})</span>
            <span class="font-mono text-text-main">~29–38 MB / ~{fmtMB(allModelsRomMB)}</span>
          </div>
        </div>

        <div class="flex flex-col gap-1.5 text-[11px] pt-2 border-t border-border/60">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <strong class="text-text-main uppercase tracking-wider text-[10px]">Need Tools &amp; Storage Breakdown</strong>
            <span class="text-text-muted">Helpers: ~{fmtMB(helpersRomMB)} · Installed RAM Est.: ~{fmtMB(installedModelsRamMB)} · All {status.models.length} Packs: ~{fmtMB(allModelsRomMB)}</span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            <div class="flex items-center justify-between px-2.5 py-1.5 rounded-md border border-border bg-surface/60">
              <span class="text-text-muted">Rust / Cargo + GCC</span>
              <span class="font-mono text-emerald-600 dark:text-emerald-400">System toolchain</span>
            </div>
            <div class="flex items-center justify-between px-2.5 py-1.5 rounded-md border border-border bg-surface/60">
              <span class="text-text-muted">tinyasr_cli (libtinyasr.a)</span>
              <span class="font-mono text-text-main tabular-nums">{status.engineBuilt ? fmtMB(status.disk.engineBinMB) : '~4–8 MB'}</span>
            </div>
            <div class="flex items-center justify-between px-2.5 py-1.5 rounded-md border border-border bg-surface/60">
              <span class="text-text-muted">silero_vad.onnx (Required)</span>
              <span class="font-mono text-text-main tabular-nums">~1.85 MiB (~6 MB RAM)</span>
            </div>
            <div class="flex items-center justify-between px-2.5 py-1.5 rounded-md border border-border bg-surface/60">
              <span class="text-text-muted">tinylid.bin (Auto Lang)</span>
              <span class="font-mono text-text-main tabular-nums">~3.70 MiB (~8 MB RAM)</span>
            </div>
            <div class="flex items-center justify-between px-2.5 py-1.5 rounded-md border border-border bg-surface/60">
              <span class="text-text-muted">tinypar.tpar (Paragraphs)</span>
              <span class="font-mono text-text-main tabular-nums">~0.68 MiB (~3 MB RAM)</span>
            </div>
            <div class="flex items-center justify-between px-2.5 py-1.5 rounded-md border border-border bg-surface/60">
              <span class="text-text-muted">All {status.models.length} ASR Packs (HF)</span>
              <span class="font-mono text-text-main tabular-nums">~{fmtMB(allModelsRomMB - helpersRomMB)} (~{fmtMB(allModelsRamMB - helpersRamMB)} RAM)</span>
            </div>
          </div>
          <p class="text-[10px] text-text-muted mt-0.5">
            Requirements: <code class="font-mono">cargo</code>, <code class="font-mono">rustc</code>, <code class="font-mono">gcc</code> (zero external Rust dependencies). Audio input: 16 kHz mono WAV (UI test tab auto-resamples MP3/WebM/OGG in browser).
          </p>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] pt-1 border-t border-border/60">
          <div class="flex flex-col gap-0.5 min-w-0">
            <span class="text-text-muted">Runtime &amp; Engine Path</span>
            <code class="font-mono text-text-main truncate" title={status.disk.providerFolderPath}>{status.disk.providerFolderPath}</code>
          </div>
          <div class="flex flex-col gap-0.5 min-w-0">
            <span class="text-text-muted">Models Directory Path</span>
            <code class="font-mono text-text-main truncate" title={status.disk.modelsDirPath}>{status.disk.modelsDirPath}</code>
          </div>
        </div>

        <div class="flex flex-col gap-1 text-[11px] text-text-muted pt-1 border-t border-border/60">
          <div>
            <strong class="text-text-main">Popular Packs:</strong>
            hi-mr-ur (Hindi/Marathi/Urdu), en-ru-uk (English/Russian/Ukrainian), en-es-it-pt, ar (Arabic + 11 dialects), fr-de, zh, tr-az
          </div>
          <div>
            <strong class="text-text-main">Controls:</strong>
            RAM Budget (LRU auto-eviction), Max Loaded Models, Max In-Queue Requests, Parallel Workers (CPU), Beam Size, Auto-detect (TinyLID), Auto Paragraphs (TinyPar), Word Timestamps.
          </div>
        </div>
      </div>

      <!-- Response Speed & Real-Time Performance (mirrors PokkaBuiltinPanel) -->
      <div class="rounded-xl border border-border bg-sidebar/30 p-4 flex flex-col gap-2.5">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <h3 class="text-xs font-semibold text-text-main uppercase tracking-wider flex items-center gap-1.5">
            <span class="material-symbols-outlined text-sm text-emerald-500">speed</span>
            Response Speed &amp; Real-Time Benchmark
          </h3>
          <span class="text-[10px] font-mono text-text-muted">Official full-context pass (beam=4)</span>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
          <div class="flex flex-col gap-0.5 px-3 py-2 rounded-lg border border-emerald-500/25 bg-emerald-500/5">
            <span class="text-text-muted text-[11px]">Desktop CPU (4 threads)</span>
            <span class="font-mono font-semibold text-emerald-600 dark:text-emerald-400">~155× Real-Time</span>
            <span class="text-[10px] text-text-muted">Apple Silicon M5 Pro ref</span>
          </div>
          <div class="flex flex-col gap-0.5 px-3 py-2 rounded-lg border border-border bg-surface/60">
            <span class="text-text-muted text-[11px]">Mobile ARM (NEON)</span>
            <span class="font-mono font-semibold text-text-main">~48× Real-Time</span>
            <span class="text-[10px] text-text-muted">Galaxy Z Fold7 ref</span>
          </div>
          <div class="flex flex-col gap-0.5 px-3 py-2 rounded-lg border border-border bg-surface/60">
            <span class="text-text-muted text-[11px]">WebAssembly (1 thread)</span>
            <span class="font-mono font-semibold text-text-main">~65× Real-Time</span>
            <span class="text-[10px] text-text-muted">~90×+ with 4 threads</span>
          </div>
          <div class="flex flex-col gap-0.5 px-3 py-2 rounded-lg border border-border bg-surface/60">
            <span class="text-text-muted text-[11px]">Audio RAM Overhead</span>
            <span class="font-mono font-semibold text-text-main">~2–3 MiB</span>
            <span class="text-[10px] text-text-muted">Constant sliding window</span>
          </div>
        </div>
      </div>

      <!-- Runtime Configuration (One-time Setup) -->
      <div class="rounded-xl border border-border bg-sidebar/30 p-4 flex flex-col gap-3">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-1.5">
            <span class="material-symbols-outlined text-sm text-primary">tune</span>
            <h3 class="text-xs font-semibold text-text-main uppercase tracking-wider">RAM, Queue &amp; Runtime Defaults</h3>
          </div>
          <button
            type="button"
            disabled={savingConfig}
            onclick={() => void saveConfig()}
            class="h-7 px-3 rounded-lg bg-primary hover:bg-primary-hover text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
          >{savingConfig ? 'Saving…' : configDirty ? 'Save Settings *' : 'Save Settings'}</button>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <div class="flex flex-col gap-1">
            <span class="text-text-muted">Default Language</span>
            <CustomSelect
              value={draft.defaultLang}
              options={languageOptions}
              ariaLabel="Default Language"
              class="w-full"
              onChange={(val) => { draft.defaultLang = val; configDirty = true }}
            />
          </div>
          <div class="flex flex-col gap-1">
            <span class="text-text-muted">Max RAM Budget</span>
            <CustomSelect
              value={String(draft.maxRamMB)}
              options={ramSelectOptions}
              ariaLabel="Max RAM Budget"
              class="w-full"
              onChange={(val) => { draft.maxRamMB = Number(val); configDirty = true }}
            />
          </div>
          <div class="flex flex-col gap-1">
            <span class="text-text-muted">Max Loaded (LRU)</span>
            <CustomSelect
              value={String(draft.maxLoadedModels)}
              options={loadedSelectOptions}
              ariaLabel="Max Loaded Models"
              class="w-full"
              onChange={(val) => { draft.maxLoadedModels = Number(val); configDirty = true }}
            />
          </div>
          <div class="flex flex-col gap-1">
            <span class="text-text-muted">Max In-Queue</span>
            <CustomSelect
              value={String(draft.maxQueueSize)}
              options={queueSelectOptions}
              ariaLabel="Max In-Queue"
              class="w-full"
              onChange={(val) => { draft.maxQueueSize = Number(val); configDirty = true }}
            />
          </div>
          <div class="flex flex-col gap-1">
            <span class="text-text-muted">Parallel (CPU)</span>
            <CustomSelect
              value={String(draft.threads)}
              options={threadSelectOptions}
              ariaLabel="Parallel CPU Workers"
              class="w-full"
              onChange={(val) => { draft.threads = Number(val); configDirty = true }}
            />
          </div>
          <div class="flex flex-col gap-1">
            <span class="text-text-muted">Beam Size</span>
            <CustomSelect
              value={String(draft.beam)}
              options={beamSelectOptions}
              ariaLabel="Beam Size"
              class="w-full"
              onChange={(val) => { draft.beam = Number(val); configDirty = true }}
            />
          </div>
        </div>

        <div class="flex flex-wrap gap-6 pt-1 text-xs">
          <label class="inline-flex items-center gap-2 cursor-pointer">
            <Toggle size="sm" checked={draft.autoDetectLang} onchange={() => { draft.autoDetectLang = !draft.autoDetectLang; configDirty = true }} />
            <span>Auto-detect language (TinyLID)</span>
          </label>
          <label class="inline-flex items-center gap-2 cursor-pointer">
            <Toggle size="sm" checked={draft.useParagraphs} onchange={() => { draft.useParagraphs = !draft.useParagraphs; configDirty = true }} />
            <span>Auto paragraphs (TinyPar)</span>
          </label>
        </div>
      </div>

      <!-- Status Strip -->
      <div class="flex flex-col gap-2">
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border bg-sidebar/40">
            <span class="text-text-muted">State</span>
            {#if status.enabled}
              <Badge tone="success" size="sm">Active ({status.loadedModels.length})</Badge>
            {:else}
              <Badge variant="default" size="sm">Stopped</Badge>
            {/if}
          </div>
          <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border bg-sidebar/40">
            <span class="text-text-muted">Engine</span>
            <span class="font-mono font-semibold text-text-main">{status.engineBuilt ? 'tinyasr_cli' : '—'}</span>
          </div>
          <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border bg-sidebar/40">
            <span class="text-text-muted">Helpers</span>
            <Badge tone={allHelpersInstalled ? 'success' : status.vadInstalled ? 'warning' : 'default'} size="sm">
              {allHelpersInstalled ? 'All 3 Ready' : status.vadInstalled ? 'VAD Ready' : 'Missing'}
            </Badge>
          </div>
          <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-border bg-sidebar/40">
            <span class="text-text-muted">Sample Rate</span>
            <span class="font-mono font-semibold text-text-main tabular-nums">16000 Hz</span>
          </div>
        </div>
      </div>

      <!-- Shared Helper Assets -->
      <div class="flex flex-col gap-2">
        <h3 class="text-xs font-semibold text-text-main uppercase tracking-wider flex items-center gap-1.5">
          <span class="material-symbols-outlined text-sm text-primary">extension</span>
          Shared Core Assets (VAD / Language ID / Paragraphs)
        </h3>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
          {#each status.helpers as h (h.id)}
            <div class="p-3 rounded-xl border border-border-subtle bg-surface-2/30 flex flex-col gap-2">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <div class="text-xs font-semibold text-text-main truncate">{h.label}</div>
                  <div class="text-[11px] text-text-muted font-mono">{h.extractedFile} · {h.sizeMiB} MiB</div>
                </div>
                <Badge tone={h.installed ? 'success' : 'default'} size="sm">{h.installed ? 'Installed' : 'Missing'}</Badge>
              </div>
              <p class="text-[11px] text-text-muted leading-snug">{h.description}</p>
              <div class="flex items-center justify-end gap-2 mt-auto">
                {#if h.download}
                  <span class="text-[11px] text-primary font-medium">{h.download.status} {h.download.progress}%</span>
                {:else if h.installed}
                  <button
                    type="button"
                    onclick={() => void callPost('/api/media-providers/builtin/tinyasr/models/delete', { id: h.id }, `del-${h.id}`)}
                    class="text-[11px] text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                  >Delete</button>
                {:else}
                  <button
                    type="button"
                    onclick={() => void callPost('/api/media-providers/builtin/tinyasr/models/download', { id: h.id }, `dl-${h.id}`, `Downloading ${h.label}…`)}
                    class="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-primary/10 text-primary hover:bg-primary/20 text-[11px] font-semibold cursor-pointer"
                  >Download</button>
                {/if}
              </div>
            </div>
          {/each}
        </div>
      </div>

      <!-- 38 ASR Model Packs -->
      <div class="flex flex-col gap-3">
        <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <h3 class="text-xs font-semibold text-text-main uppercase tracking-wider flex items-center gap-1.5">
            <span class="material-symbols-outlined text-sm text-primary">inventory_2</span>
            Language Model Packs ({status.models.length})
          </h3>
          <div class="flex flex-wrap items-center gap-2">
            <input
              type="text"
              bind:value={modelQuery}
              placeholder="Search ur, en, hi, ru…"
              class="h-8 px-2.5 rounded-lg border border-border bg-surface text-xs text-text-main w-44 focus:outline-none focus:border-primary"
            />
            {#each [['all', 'All'], ['featured', 'Popular'], ['installed', 'Installed'], ['loaded', 'Loaded']] as [fKey, fLabel]}
              <button
                type="button"
                onclick={() => (modelFilter = fKey as any)}
                class="h-7 px-2.5 rounded-md text-[11px] font-semibold cursor-pointer border transition-colors {modelFilter === fKey
                  ? 'bg-primary text-white border-primary'
                  : 'bg-surface-2 text-text-muted border-border hover:text-text-main'}"
              >{fLabel}</button>
            {/each}
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 max-h-[420px] overflow-y-auto pr-1">
          {#each filteredModels as m (m.id)}
            <div class="p-3 rounded-xl border {m.loaded ? 'border-primary/40 bg-primary/[0.03]' : 'border-border-subtle bg-surface-2/20'} flex flex-col gap-2">
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <div class="text-xs font-semibold text-text-main truncate" title={m.label}>{m.label}</div>
                  <div class="text-[11px] text-text-muted font-mono truncate">{m.id} · {m.sizeMiB} MiB · ~{m.ramMB} MB RAM</div>
                </div>
                {#if m.loaded}
                  <Badge tone="primary" size="sm">Loaded</Badge>
                {:else if m.installed}
                  <Badge tone="success" size="sm">Ready</Badge>
                {:else}
                  <Badge variant="default" size="sm">Remote</Badge>
                {/if}
              </div>

              <div class="flex flex-wrap gap-1">
                {#each m.languages as code}
                  <span class="px-1.5 py-0.5 rounded bg-surface border border-border text-[10px] font-mono text-text-muted">{code}</span>
                {/each}
              </div>

              <div class="flex items-center justify-between gap-2 mt-auto pt-1 border-t border-border-subtle/60">
                <span class="text-[10px] text-text-muted">{m.installed ? fmtMB(m.diskMB) + ' on disk' : 'Not downloaded'}</span>
                <div class="flex items-center gap-1.5">
                  {#if m.download}
                    <span class="text-[11px] text-primary font-semibold">{m.download.status} {m.download.progress}%</span>
                  {:else if !m.installed}
                    <button
                      type="button"
                      onclick={() => void callPost('/api/media-providers/builtin/tinyasr/models/download', { id: m.id }, `dl-${m.id}`, `Downloading ${m.id}…`)}
                      class="px-2 py-1 rounded-md bg-primary/10 text-primary hover:bg-primary/20 text-[11px] font-semibold cursor-pointer"
                    >Download</button>
                  {:else}
                    <button
                      type="button"
                      onclick={() => void callPost(m.loaded ? '/api/media-providers/builtin/tinyasr/models/unload' : '/api/media-providers/builtin/tinyasr/models/load', { id: m.id }, `ld-${m.id}`)}
                      class="px-2 py-1 rounded-md {m.loaded ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300' : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'} text-[11px] font-semibold cursor-pointer"
                    >{m.loaded ? 'Unload' : 'Load'}</button>
                    <button
                      type="button"
                      onclick={() => void callPost('/api/media-providers/builtin/tinyasr/models/delete', { id: m.id }, `del-${m.id}`)}
                      class="px-2 py-1 rounded-md bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[11px] font-semibold cursor-pointer"
                    >Delete</button>
                  {/if}
                </div>
              </div>
            </div>
          {/each}
        </div>
      </div>

      <!-- Logs -->
      <div class="flex flex-col gap-2">
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-xs font-semibold text-text-main uppercase tracking-wider flex items-center gap-1.5">
            <span class="material-symbols-outlined text-sm text-primary">terminal</span>
            Build &amp; Runtime Logs
          </h3>
          <button
            type="button"
            onclick={() => void copyLogs('main')}
            class="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-border bg-surface-2 hover:bg-surface text-text-main text-[11px] font-semibold cursor-pointer"
          >
            <span class="material-symbols-outlined text-xs">{copiedLogs === 'main' ? 'check' : 'content_copy'}</span>
            {copiedLogs === 'main' ? 'Copied!' : 'Copy Logs'}
          </button>
        </div>
        <pre class="p-3 rounded-xl bg-black/90 text-emerald-300 text-[11px] font-mono max-h-40 overflow-y-auto whitespace-pre-wrap">{[...status.installLogs.slice(-15), ...status.runtimeLogs.slice(-15)].join('\n') || 'No logs yet.'}</pre>
      </div>
    {:else if status && activeTab === 'analytics'}
      <!-- ANALYTICS TAB (mirrors PokkaBuiltinPanel) -->
      {@const hasGen = status.metrics.transcriptions > 0}
      {@const avgRt = hasGen ? Number(status.metrics.avgRt || 0) : 0}
      {@const speedPct = hasGen ? Math.min(100, Math.max(6, Math.round((avgRt / 1.5) * 100))) : 0}
      {@const speedLabel = !hasGen ? 'No test yet' : avgRt <= 0.5 ? 'Fast (>2× real-time)' : avgRt <= 1.0 ? 'Real-time' : 'Slower than real-time'}
      {@const speedBarClass = !hasGen ? 'bg-border' : avgRt <= 0.5 ? 'bg-emerald-500' : avgRt <= 1.0 ? 'bg-amber-500' : 'bg-rose-500'}
      {@const speedTextClass = !hasGen ? 'text-text-muted' : avgRt <= 0.5 ? 'text-emerald-600 dark:text-emerald-400' : avgRt <= 1.0 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'}
      <div class="flex flex-col gap-5">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="min-w-0">
            <h2 class="text-lg font-semibold text-text-main tracking-tight">Resource Analytics</h2>
            <p class="text-xs text-text-muted mt-0.5">Live RAM, ROM / disk, speed, queue capacity, and per-model usage breakdown.</p>
          </div>
          <button
            type="button"
            onclick={() => void refreshAnalytics()}
            disabled={analyticsLoading}
            class="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-border bg-surface-2 hover:bg-surface text-text-main text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
          >
            <span class="material-symbols-outlined text-sm {analyticsLoading ? 'animate-spin' : ''}">{analyticsLoading ? 'progress_activity' : 'refresh'}</span>
            {analyticsLoading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>

        <!-- 4 Aligned Resource Cards -->
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-stretch">
          <!-- RAM Usage -->
          <div class="rounded-xl border border-border bg-sidebar/50 p-4 flex flex-col justify-between gap-3">
            <div>
              <div class="flex items-center justify-between gap-2 mb-1.5">
                <span class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">RAM Usage</span>
                <span class="material-symbols-outlined text-base text-primary">memory</span>
              </div>
              <div class="text-2xl font-semibold text-text-main tabular-nums">
                {fmtMB(status.memory.estimatedRamMB)}
              </div>
              <span class="inline-block mt-1.5 px-2 py-0.5 rounded bg-surface-2 text-text-muted text-[10px] font-medium">
                Budget: {fmtMB(status.memory.maxRamMB)} · All {status.models.length}: ~{fmtMB(allModelsRamMB)}
              </span>
            </div>
            <div class="flex flex-col gap-1 pt-2 border-t border-border/60 text-[11px]">
              <div class="flex items-center justify-between">
                <span class="text-text-muted">Loaded / LRU Max</span>
                <span class="font-mono text-text-main tabular-nums">{status.loadedModels.length} / {status.memory.maxLoadedModels}</span>
              </div>
              <div class="flex items-center justify-between">
                <span class="text-text-muted">Installed Est. RAM</span>
                <span class="font-mono text-text-main tabular-nums">~{fmtMB(installedModelsRamMB)}</span>
              </div>
              <div class="flex items-center justify-between">
                <span class="text-text-muted">Host Free / Total</span>
                <span class="font-mono text-text-main tabular-nums">{fmtMB(status.memory.hostFreeMB)} / {fmtMB(status.memory.hostTotalMB)}</span>
              </div>
            </div>
          </div>

          <!-- ROM / Disk -->
          <div class="rounded-xl border border-border bg-sidebar/50 p-4 flex flex-col justify-between gap-3">
            <div>
              <div class="flex items-center justify-between gap-2 mb-1.5">
                <span class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">ROM / Disk</span>
                <span class="material-symbols-outlined text-base text-blue-500">hard_drive</span>
              </div>
              <div class="text-2xl font-semibold text-text-main tabular-nums">
                {fmtMB(status.disk.totalRomMB)}
              </div>
              <span class="inline-block mt-1.5 px-2 py-0.5 rounded bg-surface-2 text-text-muted text-[10px] font-medium">
                All {status.models.length} packs: ~{fmtMB(allModelsRomMB)} ROM
              </span>
            </div>
            <div class="flex flex-col gap-1 pt-2 border-t border-border/60 text-[11px]">
              <div class="flex items-center justify-between">
                <span class="text-text-muted">Model Weights</span>
                <span class="font-mono text-text-main tabular-nums">{fmtMB(status.disk.modelsMB)}</span>
              </div>
              <div class="flex items-center justify-between">
                <span class="text-text-muted">Engine Binary</span>
                <span class="font-mono text-text-main tabular-nums">{fmtMB(status.disk.engineBinMB)}</span>
              </div>
              <div class="flex items-center justify-between">
                <span class="text-text-muted">Downloaded Packs</span>
                <span class="font-mono text-text-main tabular-nums">{installedCount} / {status.models.length}</span>
              </div>
            </div>
          </div>

          <!-- Speed -->
          <div class="rounded-xl border border-border bg-sidebar/50 p-4 flex flex-col justify-between gap-3">
            <div class="flex flex-col gap-2">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">Speed</span>
                <span class="material-symbols-outlined text-base text-emerald-500">speed</span>
              </div>
              <div class="flex items-baseline justify-between gap-2">
                <div class="text-2xl font-semibold text-text-main tabular-nums">
                  {hasGen ? `${avgRt}× RT` : '—'}
                </div>
                <span class="text-[10px] font-medium {speedTextClass}">{speedLabel}</span>
              </div>
              <div
                class="h-2 w-full rounded-full bg-surface-2 overflow-hidden"
                title={hasGen ? `Avg ${avgRt}× Real-Time (lower is faster)` : 'Run a test transcription to measure live speed'}
              >
                <div class="h-full transition-all {speedBarClass}" style="width: {speedPct}%"></div>
              </div>
            </div>
            <div class="flex flex-col gap-1 pt-2 border-t border-border/60 text-[11px]">
              <div class="flex items-center justify-between">
                <span class="text-text-muted">Audio Processed</span>
                <span class="font-mono text-text-main tabular-nums">{status.metrics.totalAudioSeconds.toFixed(1)}s</span>
              </div>
              <div class="flex items-center justify-between">
                <span class="text-text-muted">Total Processing</span>
                <span class="font-mono text-text-main tabular-nums">{status.metrics.totalGenSeconds.toFixed(2)}s</span>
              </div>
            </div>
          </div>

          <!-- Throughput & Queue -->
          <div class="rounded-xl border border-border bg-sidebar/50 p-4 flex flex-col justify-between gap-3">
            <div>
              <div class="flex items-center justify-between gap-2 mb-1.5">
                <span class="text-[11px] font-semibold text-text-muted uppercase tracking-wider">Throughput</span>
                <span class="material-symbols-outlined text-base text-amber-500">queue</span>
              </div>
              <div class="text-2xl font-semibold text-text-main tabular-nums">
                {status.metrics.transcriptions}
              </div>
              <span class="inline-block mt-1.5 px-2 py-0.5 rounded bg-surface-2 text-text-muted text-[10px] font-medium">
                {status.metrics.totalChars.toLocaleString()} total chars
              </span>
            </div>
            <div class="flex flex-col gap-1 pt-2 border-t border-border/60 text-[11px]">
              <div class="flex items-center justify-between">
                <span class="text-text-muted">Queue / Max</span>
                <span class="font-mono text-text-main tabular-nums">{status.activeQueue} / {status.config.maxQueueSize}</span>
              </div>
              <div class="flex items-center justify-between">
                <span class="text-text-muted">Peak Queue</span>
                <span class="font-mono text-text-main tabular-nums">{status.peakQueue}</span>
              </div>
              <div class="flex items-center justify-between">
                <span class="text-text-muted">Parallel (CPU)</span>
                <span class="font-mono text-text-main tabular-nums">{status.config.threads}</span>
              </div>
            </div>
          </div>
        </div>

        {#if status.metrics.lastTranscription}
          <div class="p-4 rounded-xl border border-border-subtle bg-surface-2/30">
            <div class="text-xs font-semibold text-text-main mb-2">Last Transcription</div>
            <div class="flex flex-wrap gap-4 text-xs text-text-muted font-mono">
              <span>pack: <strong class="text-text-main">{status.metrics.lastTranscription.modelId}</strong></span>
              <span>lang: <strong class="text-text-main">{status.metrics.lastTranscription.lang}</strong></span>
              {#if status.metrics.lastTranscription.detectedLang}
                <span>detected: <strong class="text-text-main">{status.metrics.lastTranscription.detectedLang}</strong></span>
              {/if}
              <span>audio: <strong class="text-text-main">{status.metrics.lastTranscription.audioSeconds}s</strong></span>
              <span>gen: <strong class="text-text-main">{status.metrics.lastTranscription.genSeconds}s</strong></span>
              <span>rt: <strong class="text-text-main">{status.metrics.lastTranscription.rt}×</strong></span>
              <span>words: <strong class="text-text-main">{status.metrics.lastTranscription.words}</strong></span>
            </div>
          </div>
        {/if}

        <div class="flex flex-col gap-2">
          <div class="flex items-center justify-between">
            <h3 class="text-xs font-semibold text-text-main uppercase tracking-wider">Model-wise Usage &amp; Storage</h3>
            <span class="text-[11px] text-text-muted">{tableModels.length} installed / active</span>
          </div>
          {#if tableModels.length === 0}
            <div class="text-xs text-text-muted p-6 border border-dashed border-border rounded-xl text-center">No models downloaded or used yet.</div>
          {:else}
            <div class="overflow-x-auto border border-border-subtle rounded-xl">
              <table class="w-full text-xs">
                <thead class="bg-surface-2 text-text-muted text-[11px] uppercase">
                  <tr>
                    <th class="text-left px-3 py-2">Model Pack</th>
                    <th class="text-left px-3 py-2">Status</th>
                    <th class="text-right px-3 py-2">Disk</th>
                    <th class="text-right px-3 py-2">Est. RAM</th>
                    <th class="text-right px-3 py-2">Calls</th>
                    <th class="text-right px-3 py-2">Audio (s)</th>
                    <th class="text-right px-3 py-2">Gen (s)</th>
                    <th class="text-right px-3 py-2">Chars</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-border-subtle">
                  {#each tableModels as m (m.id)}
                    <tr>
                      <td class="px-3 py-2 font-mono">{m.id} <span class="text-text-muted font-sans text-[10px]">({m.languages.join(', ')})</span></td>
                      <td class="px-3 py-2">
                        {#if m.loaded}
                          <Badge tone="primary" size="sm">Loaded</Badge>
                        {:else if m.installed}
                          <Badge tone="success" size="sm">Ready</Badge>
                        {:else}
                          <Badge variant="default" size="sm">Remote</Badge>
                        {/if}
                      </td>
                      <td class="px-3 py-2 text-right font-mono">{m.installed ? fmtMB(m.diskMB) : '—'}</td>
                      <td class="px-3 py-2 text-right font-mono">~{m.ramMB} MB</td>
                      <td class="px-3 py-2 text-right tabular-nums">{m.stats?.calls || 0}</td>
                      <td class="px-3 py-2 text-right tabular-nums">{(m.stats?.audioSeconds || 0).toFixed(1)}</td>
                      <td class="px-3 py-2 text-right tabular-nums">{(m.stats?.genSeconds || 0).toFixed(2)}</td>
                      <td class="px-3 py-2 text-right tabular-nums">{m.stats?.chars || 0}</td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
        </div>
      </div>
    {:else if status && activeTab === 'use'}
      <!-- USE TAB — CLEAN 2-STEP LIVE DICTATION & FILE TEST FLOW -->
      <div class="flex flex-col gap-5">
        <div>
          <h2 class="text-lg font-semibold text-text-main tracking-tight">Use &amp; Test</h2>
          <p class="text-xs text-text-muted mt-0.5">Live streaming dictation and audio file transcription. (Limits are in Setup · Pricing is in Pipe Models.)</p>
        </div>

        <!-- Connected Vertical Stepper (1 → 2) -->
        <div class="relative flex flex-col gap-5 pl-10">
          <!-- Continuous vertical rail connecting nodes 1–2 -->
          <div class="pointer-events-none absolute left-[15px] top-6 bottom-6 w-[2px] bg-gradient-to-b from-emerald-500/70 to-primary/50 rounded-full" aria-hidden="true"></div>

          <!-- STEP 1: Live Streaming Dictation (Mic → Real-Time Textarea) -->
          <section class="relative p-4 rounded-xl border {streamActive ? 'border-primary/50 bg-primary/[0.04]' : 'border-border-subtle bg-surface-2/30'} flex flex-col gap-3">
            <span class="absolute -left-10 top-4 inline-flex items-center justify-center w-8 h-8 rounded-full bg-surface border-2 border-emerald-500 text-emerald-600 dark:text-emerald-400 text-xs font-bold shadow-sm ring-4 ring-surface {streamActive ? 'animate-pulse' : ''}">1</span>
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <div class="flex items-center gap-2">
                <div>
                  <h3 class="text-sm font-semibold text-text-main leading-tight">Live Streaming Dictation</h3>
                  <p class="text-[11px] text-text-muted">Select a language and speak — transcript streams live into the box below every ~2.5 seconds.</p>
                </div>
              </div>
            {#if streamStatus}
              <Badge tone={streamActive ? 'primary' : streamErr ? 'error' : 'default'} size="sm">{streamStatus}</Badge>
            {/if}
          </div>

          <div class="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs items-end">
            <div class="flex flex-col gap-1">
              <span class="text-text-muted">Stream Language</span>
              <CustomSelect
                bind:value={streamLang}
                options={autoLanguageOptions}
                disabled={streamActive}
                ariaLabel="Stream Language"
                class="w-full"
              />
            </div>
            <div class="flex flex-col gap-1">
              <span class="text-text-muted">Pack Override (optional)</span>
              <CustomSelect
                bind:value={streamModelId}
                options={autoPackOptions}
                disabled={streamActive}
                ariaLabel="Stream Pack Override"
                class="w-full"
              />
            </div>
            <div class="flex items-center gap-2">
              <button
                type="button"
                onclick={() => void toggleLiveStream()}
                class="inline-flex items-center justify-center gap-1.5 h-8 px-3.5 rounded-lg text-xs font-semibold cursor-pointer flex-1 transition-colors {streamActive
                  ? 'bg-rose-500 hover:bg-rose-600 text-white'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'}"
              >
                <span class="material-symbols-outlined text-sm {streamActive ? 'animate-pulse' : ''}">{streamActive ? 'stop_circle' : 'mic'}</span>
                {streamActive ? `Stop Stream (${streamElapsed}s)` : 'Start Live Stream'}
              </button>
            </div>
          </div>

          <div class="flex flex-col gap-1.5">
            <div class="flex items-center justify-between text-[11px]">
              <span class="text-text-muted">
                Live Transcript Output {streamBusy ? '· updating…' : ''}
              </span>
              <div class="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!streamText}
                  onclick={() => void copyStreamText()}
                  class="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-surface hover:bg-surface-2 text-text-main text-[10px] font-semibold cursor-pointer disabled:opacity-40"
                >
                  <span class="material-symbols-outlined text-xs">{streamCopied ? 'check' : 'content_copy'}</span>
                  {streamCopied ? 'Copied!' : 'Copy'}
                </button>
                <button
                  type="button"
                  disabled={!streamText}
                  onclick={() => { streamText = ''; streamStatus = '' }}
                  class="px-2 py-0.5 rounded border border-border bg-surface hover:bg-surface-2 text-text-muted hover:text-text-main text-[10px] font-semibold cursor-pointer disabled:opacity-40"
                >Clear</button>
              </div>
            </div>
            <textarea
              dir="auto"
              rows="4"
              bind:value={streamText}
              placeholder="Press Start Live Stream and start speaking — your Urdu, English, Hindi, or Russian speech will appear here live…"
              class="w-full p-3 rounded-xl border border-border bg-surface text-sm text-text-main leading-relaxed focus:outline-none focus:border-primary resize-y"
            ></textarea>
          </div>

          {#if streamErr}
            <div class="px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-300 text-xs">{streamErr}</div>
          {/if}
        </section>

          <!-- STEP 2: Audio File Test -->
          <section class="relative p-4 rounded-xl border border-border-subtle bg-surface-2/30 flex flex-col gap-4">
            <span class="absolute -left-10 top-4 inline-flex items-center justify-center w-8 h-8 rounded-full bg-surface border-2 border-primary text-primary text-xs font-bold shadow-sm ring-4 ring-surface">2</span>
            <div class="flex items-center gap-2">
              <div>
                <h3 class="text-sm font-semibold text-text-main leading-tight">Audio File / Clip Test</h3>
                <p class="text-[11px] text-text-muted">First select language &amp; pack, then upload an audio file or record a clip, and run transcription.</p>
              </div>
            </div>

            <!-- Row 1: Language & Pack selection (aligned 2-column grid) -->
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div class="flex flex-col gap-1">
                <span class="text-text-muted">1. Language</span>
                <CustomSelect
                  bind:value={testLang}
                  options={autoLanguageOptions}
                  ariaLabel="Test Language"
                  class="w-full"
                />
              </div>
              <div class="flex flex-col gap-1">
                <span class="text-text-muted">2. Specific Pack (optional)</span>
                <CustomSelect
                  bind:value={testModelId}
                  options={autoPackOptions}
                  ariaLabel="Test Specific Pack"
                  class="w-full"
                />
              </div>
            </div>

            <!-- Row 2: Styled Audio Input (Upload file OR Record clip) -->
            <div class="flex flex-col gap-1.5 text-xs">
              <span class="text-text-muted">3. Audio Source (MP3 / WAV / M4A / OGG / WebM — auto-converts to 16 kHz WAV)</span>
              <input
                bind:this={testFileInputEl}
                type="file"
                accept="audio/*"
                onchange={handleFileSelect}
                class="hidden"
              />
              <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-2 rounded-xl border border-dashed border-border bg-surface/60">
                <button
                  type="button"
                  onclick={() => testFileInputEl?.click()}
                  class="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg border border-border bg-surface-2 hover:bg-surface text-text-main text-xs font-semibold cursor-pointer shrink-0 transition-colors"
                >
                  <span class="material-symbols-outlined text-sm text-primary">upload_file</span>
                  Choose Audio File
                </button>

                <button
                  type="button"
                  onclick={() => void toggleRecord()}
                  class="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg border text-xs font-semibold cursor-pointer shrink-0 transition-colors {recording
                    ? 'bg-rose-500 text-white border-rose-500 animate-pulse'
                    : 'border-border bg-surface hover:bg-surface-2 text-text-main'}"
                >
                  <span class="material-symbols-outlined text-sm">{recording ? 'stop_circle' : 'mic'}</span>
                  {recording ? `Stop (${recSeconds}s)` : 'Record Clip'}
                </button>

                <div class="flex items-center justify-between gap-2 min-w-0 flex-1 px-2">
                  {#if testFile}
                    <div class="inline-flex items-center gap-1.5 min-w-0 text-xs">
                      <span class="material-symbols-outlined text-sm text-emerald-500 shrink-0">audio_file</span>
                      <span class="font-mono text-text-main truncate" title={testFile.name}>{testFile.name}</span>
                      <span class="text-[11px] text-text-muted shrink-0">({(testFile.size / 1024).toFixed(1)} KB)</span>
                    </div>
                    <button
                      type="button"
                      onclick={() => { testFile = null; if (testFileInputEl) testFileInputEl.value = '' }}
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
            </div>

            <!-- Row 3: Primary Action -->
            <div class="flex items-center justify-between gap-2 pt-1 border-t border-border-subtle/60">
              <span class="text-[11px] text-text-muted">
                {testFile ? 'Ready to transcribe' : 'Select or record audio to enable transcription'}
              </span>
              <button
                type="button"
                disabled={testBusy || !testFile}
                onclick={() => void runTranscribeTest()}
                class="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold cursor-pointer disabled:opacity-50 transition-colors shrink-0"
              >
                <span class="material-symbols-outlined text-sm {testBusy ? 'animate-spin' : ''}">{testBusy ? 'progress_activity' : 'play_arrow'}</span>
                {testBusy ? 'Transcribing…' : 'Run Transcription'}
              </button>
            </div>

            {#if testErr}
              <div class="px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-300 text-xs">{testErr}</div>
            {/if}

            {#if testResult}
              <div class="p-3 rounded-xl border border-emerald-500/20 bg-emerald-500/5 flex flex-col gap-2">
                <div class="flex items-center justify-between gap-2 flex-wrap">
                  <div class="flex flex-wrap gap-3 text-[11px] text-text-muted font-mono">
                    <span>lang: <strong class="text-text-main">{testResult.language}</strong></span>
                    {#if testResult.detectedLanguage}<span>detected: <strong class="text-text-main">{testResult.detectedLanguage}</strong></span>{/if}
                    <span>pack: <strong class="text-text-main">{testResult.packId}</strong></span>
                    <span>audio: <strong class="text-text-main">{testResult.duration}s</strong></span>
                    <span>time: <strong class="text-text-main">{testResult.genSeconds}s</strong></span>
                    <span>rt: <strong class="text-text-main">{testResult.rt}×</strong></span>
                  </div>
                  <button
                    type="button"
                    onclick={() => void copyTestResult()}
                    class="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-border bg-surface hover:bg-surface-2 text-text-main text-[10px] font-semibold cursor-pointer"
                  >
                    <span class="material-symbols-outlined text-xs">{testCopied ? 'check' : 'content_copy'}</span>
                    {testCopied ? 'Copied!' : 'Copy'}
                  </button>
                </div>
                <textarea
                  readonly
                  dir="auto"
                  rows="3"
                  class="w-full p-2.5 rounded-lg border border-emerald-500/20 bg-surface text-sm text-text-main leading-relaxed resize-y"
                >{testResult.text || '(empty transcript)'}</textarea>
              </div>
            {/if}
          </section>
        </div>
      </div>
    {/if}
  </div>
</div>
