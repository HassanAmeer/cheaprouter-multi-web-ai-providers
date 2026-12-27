import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import zlib from 'node:zlib'
import { spawn } from 'node:child_process'

export const TINYASR_ROOT = path.resolve(import.meta.dir, '../providers/media-providers/built-in/tinyasr')
export const TINYASR_CONFIG_PATH = path.join(TINYASR_ROOT, 'config.json')
export const TINYASR_MODELS_DIR = path.join(TINYASR_ROOT, 'models')
export const TINYASR_BIN_DIR = path.join(TINYASR_ROOT, 'bin')
export const TINYASR_SRC_DIR = path.join(TINYASR_ROOT, 'src-repo')
export const TINYASR_CLI_SOURCE = path.join(TINYASR_ROOT, 'engine', 'tinyasr_cli.c')
export const TINYASR_CLI_BIN = path.join(TINYASR_BIN_DIR, 'tinyasr_cli')
export const TINYASR_HF_BASE = 'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models'
export const TINYASR_GITHUB_REPO = 'https://github.com/dkaraush/tinyasr.git'

export interface TinyasrModelDef {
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
}

export const TINYASR_HELPER_ASSETS: TinyasrModelDef[] = [
  {
    id: 'silero_vad',
    file: 'silero_vad.onnx.gz',
    extractedFile: 'silero_vad.onnx',
    label: 'Silero VAD (Required)',
    languages: [],
    sizeMiB: 1.85,
    ramMB: 6,
    kind: 'helper',
    description: 'Voice activity detection required by all ASR packs.',
  },
  {
    id: 'tinylid',
    file: 'tinylid.bin.gz',
    extractedFile: 'tinylid.bin',
    label: 'TinyLID (Auto Language)',
    languages: [],
    sizeMiB: 3.7,
    ramMB: 8,
    kind: 'helper',
    description: '78-language spoken language identification (~4 MiB).',
  },
  {
    id: 'tinypar',
    file: 'tinypar.tpar.gz',
    extractedFile: 'tinypar.tpar',
    label: 'TinyPar (Paragraphs)',
    languages: [],
    sizeMiB: 0.68,
    ramMB: 3,
    kind: 'helper',
    description: 'Auto paragraph & line-break formatting for long transcripts.',
  },
]

export const TINYASR_MODELS: TinyasrModelDef[] = [
  { id: 'hi-mr-ur', file: 'hi-mr-ur.tzf.gz', extractedFile: 'hi-mr-ur.tzf', label: 'Hindi / Marathi / Urdu', languages: ['hi', 'mr', 'ur'], sizeMiB: 30.37, ramMB: 44, featured: true, kind: 'asr' },
  { id: 'en-ru-uk', file: 'en-ru-uk.tzf.gz', extractedFile: 'en-ru-uk.tzf', label: 'English / Russian / Ukrainian', languages: ['en', 'ru', 'uk'], sizeMiB: 31.85, ramMB: 46, featured: true, kind: 'asr' },
  { id: 'en-es-it-pt', file: 'en-es-it-pt.tzf.gz', extractedFile: 'en-es-it-pt.tzf', label: 'English / Spanish / Italian / Portuguese', languages: ['en', 'es', 'it', 'pt'], sizeMiB: 30.71, ramMB: 44, featured: true, kind: 'asr' },
  { id: 'ar', file: 'ar.tzf.gz', extractedFile: 'ar.tzf', label: 'Arabic (Standard + Dialects)', languages: ['ar'], sizeMiB: 29.84, ramMB: 42, featured: true, kind: 'asr' },
  { id: 'fr-de', file: 'fr-de.tzf.gz', extractedFile: 'fr-de.tzf', label: 'French / German', languages: ['fr', 'de'], sizeMiB: 30.78, ramMB: 44, featured: true, kind: 'asr' },
  { id: 'zh', file: 'zh.tzf.gz', extractedFile: 'zh.tzf', label: 'Chinese (Simplified & Traditional)', languages: ['zh', 'zh-TW'], sizeMiB: 35.52, ramMB: 46, featured: true, kind: 'asr' },
  { id: 'tr-az', file: 'tr-az.tzf.gz', extractedFile: 'tr-az.tzf', label: 'Turkish / Azerbaijani', languages: ['tr', 'az'], sizeMiB: 29.86, ramMB: 42, featured: true, kind: 'asr' },
  { id: 'fa', file: 'fa.tzf.gz', extractedFile: 'fa.tzf', label: 'Persian (Farsi)', languages: ['fa'], sizeMiB: 34.16, ramMB: 45, kind: 'asr' },
  { id: 'en-fa', file: 'en-fa.tzf.gz', extractedFile: 'en-fa.tzf', label: 'English / Persian', languages: ['en', 'fa'], sizeMiB: 28.72, ramMB: 41, kind: 'asr' },
  { id: 'en-km', file: 'en-km.tzf.gz', extractedFile: 'en-km.tzf', label: 'English / Khmer', languages: ['en', 'km'], sizeMiB: 28.73, ramMB: 41, kind: 'asr' },
  { id: 'bn', file: 'bn.tzf.gz', extractedFile: 'bn.tzf', label: 'Bengali', languages: ['bn'], sizeMiB: 34.17, ramMB: 45, kind: 'asr' },
  { id: 'gu-bn-pa-si-or-as', file: 'gu-bn-pa-si-or-as.tzf.gz', extractedFile: 'gu-bn-pa-si-or-as.tzf', label: 'Gujarati / Bengali / Punjabi / Sinhala / Odia / Assamese', languages: ['gu', 'bn', 'pa', 'si', 'or', 'as'], sizeMiB: 36.52, ramMB: 46, kind: 'asr' },
  { id: 'ta-te-kn-ml', file: 'ta-te-kn-ml.tzf.gz', extractedFile: 'ta-te-kn-ml.tzf', label: 'Tamil / Telugu / Kannada / Malayalam', languages: ['ta', 'te', 'kn', 'ml'], sizeMiB: 36.95, ramMB: 47, kind: 'asr' },
  { id: 'id-ms', file: 'id-ms.tzf.gz', extractedFile: 'id-ms.tzf', label: 'Indonesian / Malay', languages: ['id', 'ms'], sizeMiB: 29.86, ramMB: 42, kind: 'asr' },
  { id: 'ja', file: 'ja.tzf.gz', extractedFile: 'ja.tzf', label: 'Japanese', languages: ['ja'], sizeMiB: 36.97, ramMB: 47, kind: 'asr' },
  { id: 'ko', file: 'ko.tzf.gz', extractedFile: 'ko.tzf', label: 'Korean', languages: ['ko'], sizeMiB: 36.02, ramMB: 46, kind: 'asr' },
  { id: 'yue', file: 'yue.tzf.gz', extractedFile: 'yue.tzf', label: 'Cantonese', languages: ['yue'], sizeMiB: 37.89, ramMB: 48, kind: 'asr' },
  { id: 'vi', file: 'vi.tzf.gz', extractedFile: 'vi.tzf', label: 'Vietnamese', languages: ['vi'], sizeMiB: 35.09, ramMB: 45, kind: 'asr' },
  { id: 'th-lo', file: 'th-lo.tzf.gz', extractedFile: 'th-lo.tzf', label: 'Thai / Lao', languages: ['th', 'lo'], sizeMiB: 35.1, ramMB: 45, kind: 'asr' },
  { id: 'my', file: 'my.tzf.gz', extractedFile: 'my.tzf', label: 'Burmese', languages: ['my'], sizeMiB: 34.18, ramMB: 44, kind: 'asr' },
  { id: 'pl-cs-sk', file: 'pl-cs-sk.tzf.gz', extractedFile: 'pl-cs-sk.tzf', label: 'Polish / Czech / Slovak', languages: ['pl', 'cs', 'sk'], sizeMiB: 30.34, ramMB: 43, kind: 'asr' },
  { id: 'nl-sv-no-da-is-af', file: 'nl-sv-no-da-is-af.tzf.gz', extractedFile: 'nl-sv-no-da-is-af.tzf', label: 'Dutch / Swedish / Norwegian / Danish / Icelandic / Afrikaans', languages: ['nl', 'sv', 'no', 'da', 'is', 'af'], sizeMiB: 36.5, ramMB: 46, kind: 'asr' },
  { id: 'hu-fi-et', file: 'hu-fi-et.tzf.gz', extractedFile: 'hu-fi-et.tzf', label: 'Hungarian / Finnish / Estonian', languages: ['hu', 'fi', 'et'], sizeMiB: 36.02, ramMB: 46, kind: 'asr' },
  { id: 'bg-sr-hr-bs-sl-mk', file: 'bg-sr-hr-bs-sl-mk.tzf.gz', extractedFile: 'bg-sr-hr-bs-sl-mk.tzf', label: 'Bulgarian / Serbian / Croatian / Bosnian / Slovenian / Macedonian', languages: ['bg', 'sr', 'hr', 'bs', 'sl', 'mk'], sizeMiB: 35.09, ramMB: 45, kind: 'asr' },
  { id: 'ro-sq', file: 'ro-sq.tzf.gz', extractedFile: 'ro-sq.tzf', label: 'Romanian / Albanian', languages: ['ro', 'sq'], sizeMiB: 35.1, ramMB: 45, kind: 'asr' },
  { id: 'el', file: 'el.tzf.gz', extractedFile: 'el.tzf', label: 'Greek', languages: ['el'], sizeMiB: 34.18, ramMB: 44, kind: 'asr' },
  { id: 'he', file: 'he.tzf.gz', extractedFile: 'he.tzf', label: 'Hebrew', languages: ['he'], sizeMiB: 36.05, ramMB: 46, kind: 'asr' },
  { id: 'be', file: 'be.tzf.gz', extractedFile: 'be.tzf', label: 'Belarusian', languages: ['be'], sizeMiB: 35.07, ramMB: 45, kind: 'asr' },
  { id: 'lt-lv', file: 'lt-lv.tzf.gz', extractedFile: 'lt-lv.tzf', label: 'Lithuanian / Latvian', languages: ['lt', 'lv'], sizeMiB: 35.1, ramMB: 45, kind: 'asr' },
  { id: 'ka-hy', file: 'ka-hy.tzf.gz', extractedFile: 'ka-hy.tzf', label: 'Georgian / Armenian', languages: ['ka', 'hy'], sizeMiB: 35.11, ramMB: 45, kind: 'asr' },
  { id: 'uz', file: 'uz.tzf.gz', extractedFile: 'uz.tzf', label: 'Uzbek', languages: ['uz'], sizeMiB: 32.61, ramMB: 43, kind: 'asr' },
  { id: 'kk-ky', file: 'kk-ky.tzf.gz', extractedFile: 'kk-ky.tzf', label: 'Kazakh / Kyrgyz', languages: ['kk', 'ky'], sizeMiB: 36.02, ramMB: 46, kind: 'asr' },
  { id: 'tg', file: 'tg.tzf.gz', extractedFile: 'tg.tzf', label: 'Tajik', languages: ['tg'], sizeMiB: 35.04, ramMB: 45, kind: 'asr' },
  { id: 'tk', file: 'tk.tzf.gz', extractedFile: 'tk.tzf', label: 'Turkmen', languages: ['tk'], sizeMiB: 35.07, ramMB: 45, kind: 'asr' },
  { id: 'tt-ba', file: 'tt-ba.tzf.gz', extractedFile: 'tt-ba.tzf', label: 'Tatar / Bashkir', languages: ['tt', 'ba'], sizeMiB: 36.01, ramMB: 46, kind: 'asr' },
  { id: 'ku', file: 'ku.tzf.gz', extractedFile: 'ku.tzf', label: 'Kurdish', languages: ['ku'], sizeMiB: 35.08, ramMB: 45, kind: 'asr' },
  { id: 'am', file: 'am.tzf.gz', extractedFile: 'am.tzf', label: 'Amharic', languages: ['am'], sizeMiB: 35.03, ramMB: 45, kind: 'asr' },
  { id: 'mn', file: 'mn.tzf.gz', extractedFile: 'mn.tzf', label: 'Mongolian', languages: ['mn'], sizeMiB: 35.01, ramMB: 45, kind: 'asr' },
]

export const ALL_TINYASR_ASSETS: TinyasrModelDef[] = [...TINYASR_HELPER_ASSETS, ...TINYASR_MODELS]

export interface TinyasrConfig {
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

const DEFAULT_CONFIG: TinyasrConfig = {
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
}

export interface TinyasrTranscriptionMetric {
  modelId: string
  lang: string
  detectedLang: string | null
  audioSeconds: number
  genSeconds: number
  rt: number
  chars: number
  words: number
  timestamp: string
}

interface ModelUsageStat {
  calls: number
  audioSeconds: number
  genSeconds: number
  chars: number
  lastUsedAt: string
}

let enabled = false
let loadedModels: string[] = []
let activeQueue = 0
let peakQueue = 0
let installInProgress = false
let installError = ''
let installStep = ''
let installProgress = 0
let installStartedAt = 0
let installLogs: string[] = []
let runtimeLogs: string[] = []
let lastError = ''
const activeDownloads = new Map<string, { progress: number; status: string }>()

let totalTranscriptions = 0
let totalAudioSeconds = 0
let totalGenSeconds = 0
let totalChars = 0
let lastTranscription: TinyasrTranscriptionMetric | null = null
const perModelStats = new Map<string, ModelUsageStat>()

function pushLog(buf: string[], line: string, max = 140) {
  const clean = line.trim()
  if (!clean) return
  buf.push(`[${new Date().toISOString().slice(11, 19)}] ${clean}`)
  if (buf.length > max) buf.splice(0, buf.length - max)
}

function toMB(bytes: number): number {
  return Math.round((bytes / (1024 * 1024)) * 100) / 100
}

function getDirSizeBytes(dirPath: string): number {
  if (!dirPath || !fs.existsSync(dirPath)) return 0
  let total = 0
  try {
    for (const name of fs.readdirSync(dirPath)) {
      const full = path.join(dirPath, name)
      const st = fs.lstatSync(full)
      if (st.isDirectory()) total += getDirSizeBytes(full)
      else total += st.size
    }
  } catch {
    // ignore
  }
  return total
}

export function loadTinyasrConfig(): TinyasrConfig {
  try {
    if (fs.existsSync(TINYASR_CONFIG_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(TINYASR_CONFIG_PATH, 'utf-8'))
      if (parsed && typeof parsed === 'object') {
        return { ...DEFAULT_CONFIG, ...parsed }
      }
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_CONFIG }
}

export function saveTinyasrConfig(patch: Partial<TinyasrConfig>): TinyasrConfig {
  const cur = loadTinyasrConfig()
  const next: TinyasrConfig = {
    ...cur,
    ...(patch.modelAlias !== undefined ? { modelAlias: String(patch.modelAlias).trim() || 'tinyasr-local' } : {}),
    ...(patch.displayName !== undefined ? { displayName: String(patch.displayName).trim() || 'TinyASR (Built-in)' } : {}),
    ...(patch.defaultLang !== undefined ? { defaultLang: String(patch.defaultLang).trim() || 'ur' } : {}),
    ...(patch.autoDetectLang !== undefined ? { autoDetectLang: Boolean(patch.autoDetectLang) } : {}),
    ...(patch.useParagraphs !== undefined ? { useParagraphs: Boolean(patch.useParagraphs) } : {}),
    ...(patch.threads !== undefined ? { threads: Math.max(1, Math.min(16, Math.floor(Number(patch.threads) || 2))) } : {}),
    ...(patch.maxRamMB !== undefined ? { maxRamMB: Math.max(64, Math.min(16384, Math.floor(Number(patch.maxRamMB) || 512))) } : {}),
    ...(patch.maxLoadedModels !== undefined ? { maxLoadedModels: Math.max(1, Math.min(38, Math.floor(Number(patch.maxLoadedModels) || 4))) } : {}),
    ...(patch.maxQueueSize !== undefined ? { maxQueueSize: Math.max(1, Math.min(256, Math.floor(Number(patch.maxQueueSize) || 16))) } : {}),
    ...(patch.beam !== undefined ? { beam: Math.max(1, Math.min(8, Math.floor(Number(patch.beam) || 4))) } : {}),
    ...(patch.pricePerMinuteUsd !== undefined ? { pricePerMinuteUsd: Math.max(0, Number(patch.pricePerMinuteUsd) || 0) } : {}),
    ...(Array.isArray(patch.allowedLanguages)
      ? { allowedLanguages: patch.allowedLanguages.map((v) => String(v).trim()).filter(Boolean) }
      : {}),
    ...(Array.isArray(patch.preloadModels)
      ? { preloadModels: patch.preloadModels.map((v) => String(v).trim()).filter(Boolean) }
      : {}),
  }
  fs.mkdirSync(TINYASR_ROOT, { recursive: true })
  fs.writeFileSync(TINYASR_CONFIG_PATH, JSON.stringify(next, null, 2) + '\n', 'utf-8')
  return next
}

function modelFilePath(def: TinyasrModelDef): string {
  return path.join(TINYASR_MODELS_DIR, def.extractedFile)
}

function findModelDef(id: string): TinyasrModelDef | undefined {
  return ALL_TINYASR_ASSETS.find((m) => m.id === id)
}

function isEngineBuilt(): boolean {
  return fs.existsSync(TINYASR_CLI_BIN)
}

function getInstalledModelSet(): Set<string> {
  const out = new Set<string>()
  for (const def of ALL_TINYASR_ASSETS) {
    if (fs.existsSync(modelFilePath(def))) {
      try {
        if (fs.statSync(modelFilePath(def)).size > 100 * 1024) out.add(def.id)
      } catch {
        // ignore
      }
    }
  }
  return out
}

function enforceRamBudget(cfg: TinyasrConfig) {
  while (loadedModels.length > cfg.maxLoadedModels) {
    const evicted = loadedModels.shift()
    if (evicted) pushLog(runtimeLogs, `Evicted model ${evicted} (maxLoadedModels=${cfg.maxLoadedModels})`)
  }
  const estimate = () =>
    loadedModels.reduce((sum, id) => sum + (findModelDef(id)?.ramMB || 45), 0) +
    (getInstalledModelSet().has('silero_vad') ? 6 : 0) +
    (cfg.autoDetectLang && getInstalledModelSet().has('tinylid') ? 8 : 0) +
    (cfg.useParagraphs && getInstalledModelSet().has('tinypar') ? 3 : 0)
  while (loadedModels.length > 1 && estimate() > cfg.maxRamMB) {
    const evicted = loadedModels.shift()
    if (evicted) pushLog(runtimeLogs, `Evicted model ${evicted} (RAM budget ${cfg.maxRamMB} MB)`)
  }
}

export function getTinyasrLogs() {
  return {
    ok: true,
    installInProgress,
    installError,
    installStep,
    installProgress,
    installStartedAt,
    installLogs,
    runtimeLogs,
    lastError,
  }
}

export function getTinyasrDiskUsage() {
  const modelsBytes = getDirSizeBytes(TINYASR_MODELS_DIR)
  const binBytes = getDirSizeBytes(TINYASR_BIN_DIR)
  const providerBytes = getDirSizeBytes(TINYASR_ROOT) - getDirSizeBytes(TINYASR_SRC_DIR)
  return {
    providerFolderPath: TINYASR_ROOT,
    modelsDirPath: TINYASR_MODELS_DIR,
    binPath: TINYASR_CLI_BIN,
    modelsMB: toMB(modelsBytes),
    engineBinMB: toMB(binBytes),
    totalRomMB: toMB(Math.max(0, providerBytes)),
  }
}

export function getTinyasrStatus() {
  const cfg = loadTinyasrConfig()
  const installedSet = getInstalledModelSet()
  loadedModels = loadedModels.filter((id) => installedSet.has(id))
  const disk = getTinyasrDiskUsage()
  const vadInstalled = installedSet.has('silero_vad')
  const lidInstalled = installedSet.has('tinylid')
  const paraInstalled = installedSet.has('tinypar')
  const estimatedRamMB = enabled
    ? loadedModels.reduce((sum, id) => sum + (findModelDef(id)?.ramMB || 45), 0) +
      (vadInstalled ? 6 : 0) +
      (cfg.autoDetectLang && lidInstalled ? 8 : 0) +
      (cfg.useParagraphs && paraInstalled ? 3 : 0)
    : 0

  const models = TINYASR_MODELS.map((m) => {
    const full = modelFilePath(m)
    const installed = installedSet.has(m.id)
    let diskMB = 0
    if (installed) {
      try {
        diskMB = toMB(fs.statSync(full).size)
      } catch {
        diskMB = 0
      }
    }
    const dl = activeDownloads.get(m.id) || null
    const st = perModelStats.get(m.id)
    return {
      ...m,
      installed,
      loaded: enabled && loadedModels.includes(m.id),
      diskMB,
      download: dl,
      stats: st || { calls: 0, audioSeconds: 0, genSeconds: 0, chars: 0, lastUsedAt: '' },
    }
  })

  const helpers = TINYASR_HELPER_ASSETS.map((h) => {
    const full = modelFilePath(h)
    const installed = installedSet.has(h.id)
    let diskMB = 0
    if (installed) {
      try {
        diskMB = toMB(fs.statSync(full).size)
      } catch {
        diskMB = 0
      }
    }
    return {
      ...h,
      installed,
      diskMB,
      download: activeDownloads.get(h.id) || null,
    }
  })

  const avgRt = totalAudioSeconds > 0 ? Math.round((totalGenSeconds / totalAudioSeconds) * 1000) / 1000 : 0

  return {
    ok: true,
    engineBuilt: isEngineBuilt(),
    installInProgress,
    installError,
    installStep,
    installProgress,
    installStartedAt,
    installLogs: installLogs.slice(-60),
    runtimeLogs: runtimeLogs.slice(-50),
    lastError,
    enabled,
    loadedModels,
    vadInstalled,
    lidInstalled,
    paraInstalled,
    activeQueue,
    peakQueue,
    memory: {
      estimatedRamMB,
      maxRamMB: cfg.maxRamMB,
      maxLoadedModels: cfg.maxLoadedModels,
      utilizationPct: cfg.maxRamMB > 0 ? Math.min(100, Math.round((estimatedRamMB / cfg.maxRamMB) * 100)) : 0,
      hostTotalMB: Math.round(os.totalmem() / (1024 * 1024)),
      hostFreeMB: Math.round(os.freemem() / (1024 * 1024)),
    },
    disk,
    metrics: {
      transcriptions: totalTranscriptions,
      totalAudioSeconds: Math.round(totalAudioSeconds * 100) / 100,
      totalGenSeconds: Math.round(totalGenSeconds * 100) / 100,
      totalChars,
      avgRt,
      lastTranscription,
    },
    helpers,
    models,
    config: cfg,
  }
}

export async function downloadTinyasrAsset(id: string): Promise<{ ok: boolean; error?: string; id: string }> {
  const def = findModelDef(id)
  if (!def) return { ok: false, error: `Unknown model id: ${id}`, id }
  if (activeDownloads.has(id)) return { ok: true, id }

  fs.mkdirSync(TINYASR_MODELS_DIR, { recursive: true })
  const url = `${TINYASR_HF_BASE}/${def.file}`
  const tmpGz = path.join(TINYASR_MODELS_DIR, `.${def.file}.part`)
  const outPath = modelFilePath(def)
  const tmpOut = `${outPath}.part`

  activeDownloads.set(id, { progress: 1, status: 'downloading' })
  pushLog(installLogs, `Downloading ${def.label} (${def.file})…`)

  ;(async () => {
    try {
      const res = await fetch(url)
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} fetching ${def.file}`)
      const total = Number(res.headers.get('content-length') || 0)
      const reader = res.body.getReader()
      const file = fs.createWriteStream(tmpGz)
      let received = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        file.write(value)
        received += value.byteLength
        if (total > 0) {
          activeDownloads.set(id, { progress: Math.min(90, Math.round((received / total) * 90)), status: 'downloading' })
        }
      }
      await new Promise<void>((resolve, reject) => {
        file.end((err?: Error | null) => (err ? reject(err) : resolve()))
      })

      activeDownloads.set(id, { progress: 93, status: 'extracting' })
      pushLog(installLogs, `Extracting ${def.extractedFile}…`)
      await new Promise<void>((resolve, reject) => {
        const inp = fs.createReadStream(tmpGz)
        const gunzip = zlib.createGunzip()
        const out = fs.createWriteStream(tmpOut)
        inp.pipe(gunzip).pipe(out)
        out.on('finish', () => resolve())
        inp.on('error', reject)
        gunzip.on('error', reject)
        out.on('error', reject)
      })
      fs.renameSync(tmpOut, outPath)
      try { fs.unlinkSync(tmpGz) } catch { /* ignore */ }
      pushLog(installLogs, `Installed ${def.label} -> ${def.extractedFile}`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      installError = msg
      pushLog(installLogs, `ERROR downloading ${def.id}: ${msg}`)
      try { fs.unlinkSync(tmpGz) } catch { /* ignore */ }
      try { fs.unlinkSync(tmpOut) } catch { /* ignore */ }
    } finally {
      activeDownloads.delete(id)
    }
  })()

  return { ok: true, id }
}

export function deleteTinyasrAsset(id: string): { ok: boolean; error?: string } {
  const def = findModelDef(id)
  if (!def) return { ok: false, error: `Unknown model id: ${id}` }
  const full = modelFilePath(def)
  try {
    if (fs.existsSync(full)) fs.unlinkSync(full)
    loadedModels = loadedModels.filter((m) => m !== id)
    pushLog(runtimeLogs, `Deleted model ${def.extractedFile}`)
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

export function loadTinyasrRuntime(modelIds?: string[]) {
  const cfg = loadTinyasrConfig()
  const installedSet = getInstalledModelSet()
  enabled = true
  if (Array.isArray(modelIds) && modelIds.length > 0) {
    for (const id of modelIds) {
      if (installedSet.has(id) && !loadedModels.includes(id)) loadedModels.push(id)
    }
  } else if (loadedModels.length === 0) {
    const preferred = cfg.preloadModels.length > 0 ? cfg.preloadModels : ['hi-mr-ur', 'en-ru-uk']
    for (const id of preferred) {
      if (installedSet.has(id) && !loadedModels.includes(id)) loadedModels.push(id)
    }
  }
  enforceRamBudget(cfg)
  pushLog(runtimeLogs, `TinyASR runtime enabled (${loadedModels.length} model(s) pinned in RAM budget)`)
  return { ok: true, enabled, loadedModels }
}

export function unloadTinyasrRuntime() {
  enabled = false
  loadedModels = []
  pushLog(runtimeLogs, 'TinyASR runtime stopped (0 MB active RAM)')
  return { ok: true, enabled, loadedModels }
}

export function toggleTinyasrModelLoaded(id: string, load: boolean) {
  const def = findModelDef(id)
  if (!def || def.kind !== 'asr') return { ok: false, error: `Invalid ASR model id: ${id}` }
  const installedSet = getInstalledModelSet()
  if (load) {
    if (!installedSet.has(id)) return { ok: false, error: `Model ${id} is not downloaded yet.` }
    enabled = true
    loadedModels = loadedModels.filter((m) => m !== id)
    loadedModels.push(id)
    enforceRamBudget(loadTinyasrConfig())
    pushLog(runtimeLogs, `Loaded model ${id}`)
  } else {
    loadedModels = loadedModels.filter((m) => m !== id)
    pushLog(runtimeLogs, `Unloaded model ${id}`)
  }
  return { ok: true, enabled, loadedModels }
}

function runShell(cmd: string, args: string[], cwd?: string): Promise<number> {
  return new Promise((resolve) => {
    const proc = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
    const handleChunk = (d: Buffer) => {
      const lines = d.toString().split(/[\r\n]+/)
      for (const line of lines) {
        if (line.trim()) pushLog(installLogs, line)
      }
    }
    proc.stdout.on('data', handleChunk)
    proc.stderr.on('data', handleChunk)
    proc.on('close', (code) => resolve(code ?? 1))
    proc.on('error', (err) => {
      pushLog(installLogs, `spawn error (${cmd}): ${err.message}`)
      resolve(1)
    })
  })
}

export async function triggerTinyasrInstall(downloadHelpers = true) {
  if (installInProgress) return { ok: true, message: 'Install already in progress' }
  installInProgress = true
  installError = ''
  installStep = 'Preparing directories…'
  installProgress = 5
  installStartedAt = Date.now()
  pushLog(installLogs, 'Starting TinyASR native engine install/build (lightweight sparse clone)…')

  ;(async () => {
    try {
      fs.mkdirSync(TINYASR_ROOT, { recursive: true })
      fs.mkdirSync(TINYASR_BIN_DIR, { recursive: true })
      fs.mkdirSync(TINYASR_MODELS_DIR, { recursive: true })

      if (!fs.existsSync(path.join(TINYASR_SRC_DIR, 'Cargo.toml'))) {
        // Remove any incomplete previous clone before sparse cloning
        if (fs.existsSync(TINYASR_SRC_DIR)) {
          fs.rmSync(TINYASR_SRC_DIR, { recursive: true, force: true })
        }
        installStep = 'Cloning TinyASR source only (<1 MB, skipping 2 GB git models)…'
        installProgress = 15
        pushLog(installLogs, `Sparse cloning ${TINYASR_GITHUB_REPO} (source only, <1 MB)…`)
        const rc = await runShell('git', [
          'clone',
          '--depth', '1',
          '--filter=blob:none',
          '--sparse',
          '--progress',
          TINYASR_GITHUB_REPO,
          TINYASR_SRC_DIR,
        ])
        if (rc !== 0) throw new Error('git sparse clone dkaraush/tinyasr failed')
        installStep = 'Checking out Rust source & C headers…'
        installProgress = 25
        const rcSparse = await runShell(
          'git',
          ['sparse-checkout', 'set', 'src', 'include'],
          TINYASR_SRC_DIR,
        )
        if (rcSparse !== 0) throw new Error('git sparse-checkout failed')
      } else {
        installProgress = 25
        pushLog(installLogs, 'Source repo already present, skipping clone.')
      }

      installStep = 'Building libtinyasr.a (cargo build --release --features c-api)…'
      installProgress = 45
      pushLog(installLogs, 'Building libtinyasr.a (cargo build --release --features c-api)…')
      const rcBuild = await runShell('cargo', ['build', '--release', '--features', 'c-api'], TINYASR_SRC_DIR)
      if (rcBuild !== 0) throw new Error('cargo build failed — ensure rustc/cargo are installed')

      const libPath = path.join(TINYASR_SRC_DIR, 'target', 'release', 'libtinyasr.a')
      const incDir = path.join(TINYASR_SRC_DIR, 'include')
      installStep = 'Compiling tinyasr_cli C bridge with gcc…'
      installProgress = 80
      pushLog(installLogs, 'Compiling tinyasr_cli bridge with gcc…')
      const rcCc = await runShell('gcc', [
        '-O3',
        TINYASR_CLI_SOURCE,
        `-I${incDir}`,
        libPath,
        '-lpthread',
        '-ldl',
        '-lm',
        '-o',
        TINYASR_CLI_BIN,
      ])
      if (rcCc !== 0) throw new Error('gcc compile of tinyasr_cli failed')

      pushLog(installLogs, `Engine built successfully at ${TINYASR_CLI_BIN}`)

      if (downloadHelpers) {
        installStep = 'Downloading core helpers (VAD / TinyLID / TinyPar)…'
        installProgress = 90
        const installedSet = getInstalledModelSet()
        for (const h of TINYASR_HELPER_ASSETS) {
          if (!installedSet.has(h.id)) {
            await downloadTinyasrAsset(h.id)
          }
        }
      }
      installStep = 'Build complete!'
      installProgress = 100
    } catch (err) {
      installError = err instanceof Error ? err.message : String(err)
      installStep = `Failed: ${installError}`
      pushLog(installLogs, `INSTALL ERROR: ${installError}`)
    } finally {
      installInProgress = false
    }
  })()

  return { ok: true, message: 'Install started' }
}

/**
 * Pure TypeScript WAV PCM -> 16 kHz mono float32 PCM parser.
 * Supports 16-bit signed PCM and 32-bit IEEE float WAV.
 */
function wavToFloat32Mono16k(buf: Buffer): { pcm: Float32Array; durationSec: number } {
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Unsupported audio format: please send 16-bit/32-bit WAV (or install ffmpeg on host for MP3/OGG/WebM).')
  }
  let offset = 12
  let audioFormat = 1
  let numChannels = 1
  let sampleRate = 16000
  let bitsPerSample = 16
  let dataStart = -1
  let dataSize = 0
  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4)
    const chunkSize = buf.readUInt32LE(offset + 4)
    if (chunkId === 'fmt ') {
      audioFormat = buf.readUInt16LE(offset + 8)
      numChannels = buf.readUInt16LE(offset + 10)
      sampleRate = buf.readUInt32LE(offset + 12)
      bitsPerSample = buf.readUInt16LE(offset + 22)
    } else if (chunkId === 'data') {
      dataStart = offset + 8
      dataSize = Math.min(chunkSize, buf.length - dataStart)
      break
    }
    offset += 8 + chunkSize + (chunkSize % 2)
  }
  if (dataStart < 0 || dataSize <= 0) throw new Error('Invalid WAV: missing data chunk')
  const bytesPerSample = bitsPerSample / 8
  const frameCount = Math.floor(dataSize / (bytesPerSample * numChannels))
  const mono = new Float32Array(frameCount)
  for (let i = 0; i < frameCount; i++) {
    let sum = 0
    for (let ch = 0; ch < numChannels; ch++) {
      const p = dataStart + (i * numChannels + ch) * bytesPerSample
      if (audioFormat === 3 && bitsPerSample === 32) {
        sum += buf.readFloatLE(p)
      } else if (bitsPerSample === 16) {
        sum += buf.readInt16LE(p) / 32768
      } else if (bitsPerSample === 8) {
        sum += (buf.readUInt8(p) - 128) / 128
      }
    }
    mono[i] = Math.max(-1, Math.min(1, sum / numChannels))
  }
  const durationSec = sampleRate > 0 ? frameCount / sampleRate : 0
  if (sampleRate === 16000) return { pcm: mono, durationSec }
  const targetLen = Math.max(1, Math.round((frameCount * 16000) / sampleRate))
  const out = new Float32Array(targetLen)
  const ratio = sampleRate / 16000
  for (let i = 0; i < targetLen; i++) {
    const src = i * ratio
    const idx = Math.floor(src)
    const frac = src - idx
    const a = mono[idx] ?? 0
    const b = mono[Math.min(idx + 1, frameCount - 1)] ?? a
    out[i] = a + (b - a) * frac
  }
  return { pcm: out, durationSec }
}

function runCliJson(args: string[], timeoutMs = 120000): Promise<any> {
  return new Promise((resolve, reject) => {
    const proc = spawn(TINYASR_CLI_BIN, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    const timer = setTimeout(() => {
      proc.kill('SIGKILL')
      reject(new Error(`tinyasr_cli timed out after ${timeoutMs}ms`))
    }, timeoutMs)
    proc.stdout.on('data', (d) => (out += d.toString()))
    proc.stderr.on('data', (d) => (err += d.toString()))
    proc.on('close', (code) => {
      clearTimeout(timer)
      const line = out.trim().split('\n').pop() || ''
      try {
        const parsed = JSON.parse(line)
        if (!parsed.ok && code !== 0) reject(new Error(parsed.error || err || `exit ${code}`))
        else resolve(parsed)
      } catch {
        reject(new Error(err || out || `tinyasr_cli failed (exit ${code})`))
      }
    })
    proc.on('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
  })
}

function pickModelForLang(lang: string, installedSet: Set<string>): TinyasrModelDef | null {
  const norm = String(lang || '').trim().toLowerCase()
  const candidates = TINYASR_MODELS.filter(
    (m) => installedSet.has(m.id) && m.languages.some((l) => l.toLowerCase() === norm || l.toLowerCase().split('-')[0] === norm)
  )
  return candidates[0] || null
}

export async function transcribeWithTinyasr(opts: {
  audioBuffer: Buffer
  filename?: string
  language?: string | null
  modelId?: string | null
}) {
  const cfg = loadTinyasrConfig()
  if (!isEngineBuilt()) {
    throw new Error('TinyASR native engine is not built yet. Open Media Providers → Speech To Text → TinyASR → Setup and click Build Engine.')
  }
  const installedSet = getInstalledModelSet()
  if (!installedSet.has('silero_vad')) {
    throw new Error('Silero VAD model is not downloaded yet. Download silero_vad in Setup.')
  }
  if (activeQueue >= cfg.maxQueueSize) {
    throw new Error(`TinyASR queue is full (${cfg.maxQueueSize}). Try again shortly.`)
  }

  activeQueue += 1
  if (activeQueue > peakQueue) peakQueue = activeQueue
  const t0 = performance.now()
  const tmpPcm = path.join(os.tmpdir(), `tinyasr-${Date.now()}-${Math.random().toString(36).slice(2)}.f32`)

  try {
    const { pcm, durationSec } = wavToFloat32Mono16k(opts.audioBuffer)
    fs.writeFileSync(tmpPcm, Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength))

    const vadPath = path.join(TINYASR_MODELS_DIR, 'silero_vad.onnx')
    let chosenLang = String(opts.language || '').trim().toLowerCase()
    let detectedLang: string | null = null

    if (!chosenLang && cfg.autoDetectLang && installedSet.has('tinylid')) {
      const availLangs = Array.from(
        new Set(
          TINYASR_MODELS.filter((m) => installedSet.has(m.id)).flatMap((m) => m.languages)
        )
      )
      if (availLangs.length > 0) {
        const lidPath = path.join(TINYASR_MODELS_DIR, 'tinylid.bin')
        const det = await runCliJson([
          'detect',
          '--lid', lidPath,
          '--vad', vadPath,
          '--pcm', tmpPcm,
          '--langs', availLangs.join(','),
        ])
        if (det?.detected && det.lang) {
          chosenLang = String(det.lang).toLowerCase()
          detectedLang = chosenLang
        }
      }
    }

    if (!chosenLang) chosenLang = cfg.defaultLang || 'ur'

    let modelDef = opts.modelId ? findModelDef(opts.modelId) : undefined
    if (!modelDef || !installedSet.has(modelDef.id)) {
      modelDef = pickModelForLang(chosenLang, installedSet) || undefined
    }
    if (!modelDef) {
      throw new Error(`No downloaded TinyASR model supports language "${chosenLang}". Download a pack in Setup.`)
    }
    if (!modelDef.languages.some((l) => l.toLowerCase() === chosenLang || l.toLowerCase().split('-')[0] === chosenLang)) {
      chosenLang = modelDef.languages[0]
    }

    const args = [
      'transcribe',
      '--asr', modelFilePath(modelDef),
      '--vad', vadPath,
      '--lang', chosenLang,
      '--pcm', tmpPcm,
      '--threads', String(cfg.threads || 2),
      '--beam', String(cfg.beam || 4),
    ]
    if (cfg.useParagraphs && installedSet.has('tinypar')) {
      args.push('--para', path.join(TINYASR_MODELS_DIR, 'tinypar.tpar'))
    }

    const res = await runCliJson(args)
    const genSeconds = Math.max(0.001, (performance.now() - t0) / 1000)
    const rawChunks: any[] = Array.isArray(res?.chunks) ? res.chunks : []
    const wordList: Array<{ text: string; start?: number; end?: number; join?: boolean }> = []
    for (const ch of rawChunks) {
      if (Array.isArray(ch)) {
        for (const w of ch) {
          if (w && typeof w === 'object' && w.text !== undefined) wordList.push(w)
        }
      }
    }
    const text = wordList.length > 0
      ? wordList
          .map((w, i) => (i > 0 && !w.join && !String(w.text).startsWith('\n') ? ' ' : '') + String(w.text))
          .join('')
          .replace(/ +\n/g, '\n')
          .trim()
      : String(res?.result?.text || '').trim()
    const words = wordList.length > 0 ? wordList.length : (text ? text.split(/\s+/).length : 0)
    const rt = durationSec > 0 ? Math.round((genSeconds / durationSec) * 1000) / 1000 : 0

    // Touch LRU cache
    enabled = true
    loadedModels = loadedModels.filter((m) => m !== modelDef!.id)
    loadedModels.push(modelDef.id)
    enforceRamBudget(cfg)

    // Update analytics
    totalTranscriptions += 1
    totalAudioSeconds += durationSec
    totalGenSeconds += genSeconds
    totalChars += text.length
    const prev = perModelStats.get(modelDef.id) || { calls: 0, audioSeconds: 0, genSeconds: 0, chars: 0, lastUsedAt: '' }
    perModelStats.set(modelDef.id, {
      calls: prev.calls + 1,
      audioSeconds: prev.audioSeconds + durationSec,
      genSeconds: prev.genSeconds + genSeconds,
      chars: prev.chars + text.length,
      lastUsedAt: new Date().toISOString(),
    })
    lastTranscription = {
      modelId: modelDef.id,
      lang: chosenLang,
      detectedLang,
      audioSeconds: Math.round(durationSec * 100) / 100,
      genSeconds: Math.round(genSeconds * 100) / 100,
      rt,
      chars: text.length,
      words,
      timestamp: new Date().toISOString(),
    }

    return {
      ok: true,
      text,
      language: chosenLang,
      detectedLanguage: detectedLang,
      model: cfg.modelAlias,
      packId: modelDef.id,
      duration: Math.round(durationSec * 100) / 100,
      genSeconds: Math.round(genSeconds * 100) / 100,
      rt,
      words: wordList,
    }
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err)
    pushLog(runtimeLogs, `TRANSCRIBE ERROR: ${lastError}`)
    throw err
  } finally {
    activeQueue = Math.max(0, activeQueue - 1)
    try { if (fs.existsSync(tmpPcm)) fs.unlinkSync(tmpPcm) } catch { /* ignore */ }
  }
}
