import fs from 'node:fs'
import path from 'node:path'
import { spawn, type ChildProcess } from 'node:child_process'
import os from 'node:os'

export const POKKA_ROOT = path.resolve(import.meta.dir, '../providers/media-providers/built-in/pokka')
export const POKKA_CONFIG_PATH = path.join(POKKA_ROOT, 'config.json')
export const POKKA_SERVER_SCRIPT = path.join(POKKA_ROOT, 'server.py')
export const POKKA_CLONE_DIR = path.join(POKKA_ROOT, 'cloned_voices')
export const POKKA_PROJECTS_CLONE_DIR = path.join(POKKA_CLONE_DIR, 'projects')
export const POKKA_DEFAULT_DEMO_HTML = '/home/hasan/Documents/reactjs/cloud1/pokka-test/index.html'
export const POKKA_HF_CACHE_DIR = path.join(os.homedir(), '.cache', 'huggingface', 'hub', 'models--bgub--pokka')

export interface PokkaConfig {
  model: string
  variant: string
  host: string
  port: number
  defaultLang: string
  defaultVoice: string
  temp: number
  seed: number
  pauseSeconds: number
  paragraphPauseSeconds: number
  trimSilence: boolean
  splitBySentence: boolean
  maxRefSeconds: number
  pricePer1kCharsUsd: number
  externalDemoPath: string
  parallelWorkers?: number
  allowedLanguages?: string[]
  allowedGenders?: string[]
  allowedVoices: string[]
  apiCapabilities: {
    allowClones: boolean
    allowTempOverride: boolean
    allowSeedOverride: boolean
    allowPauseOverride: boolean
    allowStreaming: boolean
  }
}

const DEFAULT_CONFIG: PokkaConfig = {
  model: 'bgub/pokka',
  variant: 'pokka',
  host: '127.0.0.1',
  port: 8787,
  defaultLang: 'ur',
  defaultVoice: 'ur',
  temp: 0.25,
  seed: 470,
  pauseSeconds: 0.22,
  paragraphPauseSeconds: 0.45,
  trimSilence: true,
  splitBySentence: true,
  maxRefSeconds: 5.0,
  pricePer1kCharsUsd: 0.015,
  externalDemoPath: POKKA_DEFAULT_DEMO_HTML,
  parallelWorkers: 1,
  allowedLanguages: [],
  allowedGenders: ['male', 'female'],
  allowedVoices: [],
  apiCapabilities: {
    allowClones: true,
    allowTempOverride: true,
    allowSeedOverride: true,
    allowPauseOverride: true,
    allowStreaming: true,
  },
}

let workerProc: ChildProcess | null = null
let workerProcs: Map<number, ChildProcess> = new Map()
let roundRobinIdx = 0
let workerStarting = false
let workerLogs: string[] = []
let lastError = ''
let installInProgress = false
let installLogs: string[] = []
let installError = ''

function pushLog(buf: string[], line: string, max = 120) {
  const clean = line.trim()
  if (!clean) return
  buf.push(`[${new Date().toISOString().slice(11, 19)}] ${clean}`)
  if (buf.length > max) buf.splice(0, buf.length - max)
}

export function loadPokkaConfig(): PokkaConfig {
  try {
    if (fs.existsSync(POKKA_CONFIG_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(POKKA_CONFIG_PATH, 'utf-8'))
      if (parsed && typeof parsed === 'object') {
        return { ...DEFAULT_CONFIG, ...parsed }
      }
    }
  } catch {
    // ignore corrupt config
  }
  return { ...DEFAULT_CONFIG }
}

export function savePokkaConfig(patch: Partial<PokkaConfig>): PokkaConfig {
  const current = loadPokkaConfig()
  const next: PokkaConfig = {
    ...current,
    ...(patch.variant !== undefined ? { variant: String(patch.variant).trim() || 'pokka' } : {}),
    ...(patch.host !== undefined ? { host: String(patch.host).trim() || '127.0.0.1' } : {}),
    ...(patch.port !== undefined ? { port: Math.max(1024, Math.min(65535, Number(patch.port) || 8787)) } : {}),
    ...(patch.defaultLang !== undefined ? { defaultLang: String(patch.defaultLang).trim() || 'ur' } : {}),
    ...(patch.defaultVoice !== undefined ? { defaultVoice: String(patch.defaultVoice).trim() } : {}),
    ...(patch.temp !== undefined ? { temp: Math.max(0, Math.min(1, Number(patch.temp))) } : {}),
    ...(patch.seed !== undefined ? { seed: Math.max(0, Math.floor(Number(patch.seed) || 0)) } : {}),
    ...(patch.pauseSeconds !== undefined ? { pauseSeconds: Math.max(0, Math.min(3, Number(patch.pauseSeconds))) } : {}),
    ...(patch.paragraphPauseSeconds !== undefined
      ? { paragraphPauseSeconds: Math.max(0, Math.min(5, Number(patch.paragraphPauseSeconds))) }
      : {}),
    ...(patch.trimSilence !== undefined ? { trimSilence: Boolean(patch.trimSilence) } : {}),
    ...(patch.splitBySentence !== undefined ? { splitBySentence: Boolean(patch.splitBySentence) } : {}),
    ...(patch.maxRefSeconds !== undefined
      ? { maxRefSeconds: Math.max(1, Math.min(30, Number(patch.maxRefSeconds) || 5)) }
      : {}),
    ...(patch.pricePer1kCharsUsd !== undefined
      ? { pricePer1kCharsUsd: Math.max(0, Number(patch.pricePer1kCharsUsd) || 0) }
      : {}),
    ...(patch.externalDemoPath !== undefined
      ? { externalDemoPath: String(patch.externalDemoPath).trim() || POKKA_DEFAULT_DEMO_HTML }
      : {}),
    ...(patch.parallelWorkers !== undefined
      ? { parallelWorkers: Math.max(1, Math.min(8, Math.floor(Number(patch.parallelWorkers) || 1))) }
      : {}),
    ...(Array.isArray(patch.allowedLanguages)
      ? { allowedLanguages: patch.allowedLanguages.map((v) => String(v).trim()).filter(Boolean) }
      : {}),
    ...(Array.isArray(patch.allowedGenders)
      ? { allowedGenders: patch.allowedGenders.map((v) => String(v).trim().toLowerCase()).filter(Boolean) }
      : {}),
    ...(Array.isArray(patch.allowedVoices)
      ? { allowedVoices: patch.allowedVoices.map((v) => String(v).trim()).filter(Boolean) }
      : {}),
    ...(patch.apiCapabilities && typeof patch.apiCapabilities === 'object'
      ? {
          apiCapabilities: {
            allowClones: patch.apiCapabilities.allowClones !== undefined ? Boolean(patch.apiCapabilities.allowClones) : current.apiCapabilities.allowClones,
            allowTempOverride: patch.apiCapabilities.allowTempOverride !== undefined ? Boolean(patch.apiCapabilities.allowTempOverride) : current.apiCapabilities.allowTempOverride,
            allowSeedOverride: patch.apiCapabilities.allowSeedOverride !== undefined ? Boolean(patch.apiCapabilities.allowSeedOverride) : current.apiCapabilities.allowSeedOverride,
            allowPauseOverride: patch.apiCapabilities.allowPauseOverride !== undefined ? Boolean(patch.apiCapabilities.allowPauseOverride) : current.apiCapabilities.allowPauseOverride,
            allowStreaming: patch.apiCapabilities.allowStreaming !== undefined ? Boolean(patch.apiCapabilities.allowStreaming) : current.apiCapabilities.allowStreaming,
          },
        }
      : {}),
  }
  fs.mkdirSync(POKKA_ROOT, { recursive: true })
  fs.writeFileSync(POKKA_CONFIG_PATH, JSON.stringify(next, null, 2) + '\n', 'utf-8')
  return next
}

export function pokkaBaseUrl(cfg?: PokkaConfig): string {
  const c = cfg || loadPokkaConfig()
  return `http://${c.host || '127.0.0.1'}:${c.port || 8787}`
}

function safeProjectId(raw?: string | null): string {
  if (!raw) return ''
  return String(raw).trim().replace(/[^a-zA-Z0-9_\-]/g, '_').replace(/^_+|_+$/g, '').slice(0, 80)
}

function safeVoiceName(raw?: string | null): string {
  if (!raw) return ''
  return String(raw).trim().replace(/[^a-zA-Z0-9_\-]/g, '_').replace(/^_+|_+$/g, '').slice(0, 64)
}

function getDirSizeBytes(dirPath: string, dereference = false, seen = new Set<string>()): number {
  let total = 0
  if (!dirPath || !fs.existsSync(dirPath)) return 0
  let entries: string[] = []
  try {
    entries = fs.readdirSync(dirPath)
  } catch {
    return 0
  }
  for (const name of entries) {
    const full = path.join(dirPath, name)
    try {
      const st = dereference ? fs.statSync(full) : fs.lstatSync(full)
      if (st.isDirectory()) {
        total += getDirSizeBytes(full, dereference, seen)
      } else {
        if (dereference) {
          const key = `${st.dev}:${st.ino}`
          if (seen.has(key)) continue
          seen.add(key)
        }
        total += st.size
      }
    } catch {
      // ignore broken symlink / permission error
    }
  }
  return total
}

function toMB(bytes: number): number {
  return Math.round((bytes / (1024 * 1024)) * 100) / 100
}

function detectPythonPackage(): { installed: boolean; packagePath: string; packageMB: number } {
  try {
    const res = Bun.spawnSync(
      ['python3', '-c', 'import pokka, pathlib; print(pathlib.Path(pokka.__file__).resolve().parent)'],
      { stdout: 'pipe', stderr: 'pipe' },
    )
    if (res.exitCode === 0) {
      const pkgPath = res.stdout.toString().trim()
      const pkgBytes = pkgPath ? getDirSizeBytes(pkgPath, false) : 0
      return { installed: true, packagePath: pkgPath, packageMB: toMB(pkgBytes) }
    }
  } catch {
    // ignore
  }
  return { installed: false, packagePath: '', packageMB: 0 }
}

export function getPokkaDiskUsage() {
  const pkg = detectPythonPackage()
  const providerBytes = getDirSizeBytes(POKKA_ROOT, false)
  const clonesBytes = getDirSizeBytes(POKKA_CLONE_DIR, false)
  const weightsBytes = getDirSizeBytes(POKKA_HF_CACHE_DIR, true)
  const totalRomBytes = providerBytes + weightsBytes + (pkg.installed ? pkg.packageMB * 1024 * 1024 : 0)
  return {
    providerFolderPath: POKKA_ROOT,
    providerFolderMB: toMB(providerBytes),
    clonesFolderMB: toMB(clonesBytes),
    modelCachePath: POKKA_HF_CACHE_DIR,
    modelWeightsMB: toMB(weightsBytes),
    weightsDownloaded: weightsBytes > 10 * 1024 * 1024,
    packageInstalled: pkg.installed,
    packagePath: pkg.packagePath,
    packageMB: pkg.packageMB,
    totalRomMB: toMB(totalRomBytes),
  }
}

export function listClonesFromDisk(projectId?: string | null) {
  const pid = safeProjectId(projectId)
  const clones: Array<{
    name: string
    id: string
    scope: 'project' | 'global'
    projectId: string | null
    lang: string
    showInDropdown: boolean
    sizeKB: number
    updatedAt: string
  }> = []

  const scan = (dir: string, scope: 'project' | 'global', proj: string | null) => {
    if (!fs.existsSync(dir)) return
    for (const f of fs.readdirSync(dir).sort()) {
      if (!f.toLowerCase().endsWith('.wav')) continue
      const full = path.join(dir, f)
      const metaPath = full.slice(0, -4) + '.json'
      let lang = 'all'
      let showInDropdown = true
      try {
        if (fs.existsSync(metaPath)) {
          const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'))
          if (meta?.lang) lang = String(meta.lang)
          if (meta?.showInDropdown !== undefined) showInDropdown = Boolean(meta.showInDropdown)
        }
      } catch {
        // ignore corrupt meta
      }
      try {
        const st = fs.statSync(full)
        clones.push({
          name: f.slice(0, -4),
          id: `clone:${f.slice(0, -4)}`,
          scope,
          projectId: proj,
          lang,
          showInDropdown,
          sizeKB: Math.round((st.size / 1024) * 10) / 10,
          updatedAt: st.mtime.toISOString(),
        })
      } catch {
        // ignore
      }
    }
  }

  if (pid) scan(path.join(POKKA_PROJECTS_CLONE_DIR, pid), 'project', pid)
  scan(POKKA_CLONE_DIR, 'global', null)
  return clones
}

export function getPokkaLogs() {
  return {
    ok: true,
    installInProgress,
    installError,
    lastError,
    starting: workerStarting,
    installLogs: installLogs.slice(-60),
    workerLogs: workerLogs.slice(-60),
  }
}

function readProcMemory(pid: number): { rssBytes: number; vmsBytes: number; peakRssBytes: number } | null {
  try {
    const raw = fs.readFileSync(`/proc/${pid}/status`, 'utf-8')
    const grabKB = (key: string) => {
      const m = raw.match(new RegExp(`^${key}:\\s*(\\d+)\\s*kB`, 'm'))
      return m ? Number(m[1]) * 1024 : 0
    }
    const rssBytes = grabKB('VmRSS')
    const vmsBytes = grabKB('VmSize')
    const peakRssBytes = grabKB('VmHWM') || rssBytes
    if (rssBytes > 0) return { rssBytes, vmsBytes, peakRssBytes }
  } catch {
    // ignore if /proc not available or process exited
  }
  return null
}

function listRunningPokkaPids(): number[] {
  try {
    const res = Bun.spawnSync(['pgrep', '-f', POKKA_SERVER_SCRIPT], { stdout: 'pipe', stderr: 'pipe' })
    if (res.exitCode !== 0) return []
    return res.stdout
      .toString()
      .split(/\r?\n/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0 && n !== process.pid)
  } catch {
    return []
  }
}

export async function getPokkaStatus(projectId?: string | null) {
  const cfg = loadPokkaConfig()
  const disk = getPokkaDiskUsage()
  const baseUrl = pokkaBaseUrl(cfg)
  const basePort = Number(cfg.port || 8787)
  const host = cfg.host || '127.0.0.1'
  const count = Math.max(1, Math.min(8, Math.floor(Number(cfg.parallelWorkers) || 1)))
  const clones = listClonesFromDisk(projectId)
  const demoExists = fs.existsSync(cfg.externalDemoPath || POKKA_DEFAULT_DEMO_HTML)

  const osPids = listRunningPokkaPids()
  const portsToCheck = Math.max(count, osPids.length, 1)

  const workerResults = await Promise.all(
    Array.from({ length: portsToCheck }, async (_, i) => {
      const port = basePort + i
      try {
        const res = await fetch(`http://${host}:${port}/api/stats`, { signal: AbortSignal.timeout(1200) })
        if (res.ok) {
          const data = (await res.json()) as Record<string, any>
          const pid = Number(data?.pid || 0) || null
          const procMem = pid ? readProcMemory(pid) : null
          return { port, pid, data, procMem }
        }
      } catch {
        // worker not reachable
      }
      return null
    }),
  )

  const active = workerResults.filter(
    (w): w is { port: number; pid: number | null; data: Record<string, any>; procMem: ReturnType<typeof readProcMemory> } =>
      w !== null,
  )
  const loaded = active.length > 0
  const remoteStats = active[0]?.data ?? null

  const seenPids = new Set<number>()
  const totalMemory = active.reduce(
    (acc, w) => {
      if (w.pid) {
        if (seenPids.has(w.pid)) return acc
        seenPids.add(w.pid)
      }
      if (w.procMem) {
        acc.rssBytes += w.procMem.rssBytes
        acc.vmsBytes += w.procMem.vmsBytes
        acc.peakRssBytes += w.procMem.peakRssBytes
      } else {
        const m = w.data?.memory || {}
        acc.rssBytes += Number(m.rssBytes || 0)
        acc.vmsBytes += Number(m.vmsBytes || 0)
        acc.peakRssBytes += Number(m.peakRssMB || 0) * 1024 * 1024
      }
      return acc
    },
    { rssBytes: 0, vmsBytes: 0, peakRssBytes: 0 },
  )
  const formattedMemory = {
    rssBytes: totalMemory.rssBytes,
    rssMB: toMB(totalMemory.rssBytes),
    vmsBytes: totalMemory.vmsBytes,
    vmsMB: toMB(totalMemory.vmsBytes),
    peakRssMB: toMB(totalMemory.peakRssBytes),
  }

  const totalMetrics = active.reduce(
    (acc, w) => {
      const mt = w.data?.metrics || {}
      acc.generations += Number(mt.generations || 0)
      acc.totalAudioSeconds += Number(mt.totalAudioSeconds || 0)
      acc.totalGenSeconds += Number(mt.totalGenSeconds || 0)
      acc.totalChars += Number(mt.totalChars || 0)
      if (mt.lastGen && (!acc.lastGen || String(mt.lastGen.timestamp || '') > String(acc.lastGen.timestamp || ''))) {
        acc.lastGen = mt.lastGen
      }
      return acc
    },
    {
      generations: 0,
      totalAudioSeconds: 0,
      totalGenSeconds: 0,
      totalChars: 0,
      avgRt: 0,
      avgTtfaMs: 0,
      lastGen: null as Record<string, any> | null,
    },
  )
  if (totalMetrics.totalAudioSeconds > 0) {
    totalMetrics.avgRt = Math.round((totalMetrics.totalGenSeconds / totalMetrics.totalAudioSeconds) * 100) / 100
  }
  const ttfaValues = active.map((w) => Number(w.data?.metrics?.avgTtfaMs || 0)).filter((v) => v > 0)
  if (ttfaValues.length > 0) {
    totalMetrics.avgTtfaMs = Math.round(ttfaValues.reduce((a, b) => a + b, 0) / ttfaValues.length)
  }

  return {
    ok: true,
    installed: disk.packageInstalled,
    weightsDownloaded: disk.weightsDownloaded,
    installInProgress,
    installError,
    loaded,
    activeWorkers: active.length,
    workerPool: active.map((w) => ({
      port: w.port,
      pid: w.pid,
      backend: w.data?.backend ?? null,
      rssMB: w.procMem ? toMB(w.procMem.rssBytes) : Number(w.data?.memory?.rssMB || 0),
    })),
    starting: workerStarting && !loaded,
    managedPid: workerProc?.pid ?? remoteStats?.pid ?? null,
    lastError,
    baseUrl,
    demoExists,
    demoUrl: '/api/media-providers/builtin/pokka/demo',
    externalDemoPath: cfg.externalDemoPath || POKKA_DEFAULT_DEMO_HTML,
    backend: remoteStats?.backend ?? null,
    sampleRate: remoteStats?.sampleRate ?? 24000,
    uptimeSeconds: remoteStats?.uptimeSeconds ?? 0,
    loadTimeS: remoteStats?.loadTimeS ?? null,
    memory: loaded ? formattedMemory : { rssBytes: 0, rssMB: 0, vmsBytes: 0, vmsMB: 0, peakRssMB: 0 },
    disk: remoteStats?.disk ? { ...disk, ...remoteStats.disk } : disk,
    metrics: loaded ? totalMetrics : {
      generations: 0,
      totalAudioSeconds: 0,
      totalGenSeconds: 0,
      totalChars: 0,
      avgRt: 0,
      avgTtfaMs: 0,
      lastGen: null,
    },
    clones,
    config: cfg,
  }
}

export async function startPokkaWorker(): Promise<{ ok: boolean; status: string; pid?: number; workers?: number; error?: string }> {
  const cfg = loadPokkaConfig()
  const basePort = Number(cfg.port || 8787)
  const host = cfg.host || '127.0.0.1'
  const count = Math.max(1, Math.min(8, Math.floor(Number(cfg.parallelWorkers) || 1)))

  if (!fs.existsSync(POKKA_SERVER_SCRIPT)) {
    lastError = `Worker script missing at ${POKKA_SERVER_SCRIPT}`
    return { ok: false, status: 'error', error: lastError }
  }

  workerStarting = true
  lastError = ''
  let spawned = 0
  let firstPid: number | undefined

  for (let i = 0; i < count; i++) {
    const port = basePort + i
    const url = `http://${host}:${port}/api/health`
    try {
      const ping = await fetch(url, { signal: AbortSignal.timeout(700) })
      if (ping.ok) continue
    } catch {
      // not running yet
    }
    const existing = workerProcs.get(port)
    if (existing && !existing.killed && existing.exitCode === null) continue

    pushLog(workerLogs, `Starting Pokka worker #${i + 1}/${count} on http://${host}:${port} (variant=${cfg.variant})...`)
    const proc = spawn('python3', [POKKA_SERVER_SCRIPT], {
      cwd: POKKA_ROOT,
      env: {
        ...process.env,
        POKKA_HOST: host,
        POKKA_PORT: String(port),
        POKKA_VARIANT: cfg.variant || 'pokka',
        PYTHONUNBUFFERED: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    if (i === 0) workerProc = proc
    if (!firstPid) firstPid = proc.pid
    workerProcs.set(port, proc)
    spawned++

    proc.stdout?.on('data', (chunk) => {
      for (const line of chunk.toString().split(/\r?\n/)) pushLog(workerLogs, `[w${i + 1}:${port}] ${line}`)
    })
    proc.stderr?.on('data', (chunk) => {
      for (const line of chunk.toString().split(/\r?\n/)) {
        pushLog(workerLogs, `[w${i + 1}:${port}] ${line}`)
        if (line.toLowerCase().includes('error') || line.toLowerCase().includes('traceback')) {
          lastError = line.trim()
        }
      }
    })
    proc.on('exit', (code) => {
      pushLog(workerLogs, `Pokka worker #${i + 1} (port ${port}) exited with code ${code}`)
      if (workerProcs.get(port) === proc) workerProcs.delete(port)
      if (workerProc === proc) workerProc = null
      if (workerProcs.size === 0) workerStarting = false
    })
  }

  return {
    ok: true,
    status: spawned > 0 ? 'starting' : 'already_loaded',
    pid: firstPid ?? workerProc?.pid,
    workers: count,
  }
}

export async function stopPokkaWorker(): Promise<{ ok: boolean; status: string; stopped: number }> {
  workerStarting = false
  const procs = Array.from(workerProcs.values())
  if (workerProc && !procs.includes(workerProc)) procs.push(workerProc)
  workerProcs.clear()
  workerProc = null

  let stopped = 0
  for (const p of procs) {
    try {
      if (p.exitCode === null) {
        p.kill('SIGTERM')
        stopped++
      }
    } catch {
      // ignore
    }
  }

  // Also stop any external/orphan managed pokka/server.py processes so toggle OFF always frees RAM
  const findOrphanPids = (): number[] => {
    try {
      const res = Bun.spawnSync(['pgrep', '-f', POKKA_SERVER_SCRIPT], { stdout: 'pipe', stderr: 'pipe' })
      if (res.exitCode !== 0) return []
      return res.stdout
        .toString()
        .split(/\r?\n/)
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n) && n > 0 && n !== process.pid)
    } catch {
      return []
    }
  }

  const orphanPids = findOrphanPids()
  for (const pid of orphanPids) {
    try {
      process.kill(pid, 'SIGTERM')
      stopped++
    } catch {
      // ignore
    }
  }

  if (stopped === 0) return { ok: true, status: 'not_running', stopped: 0 }

  // Wait briefly for graceful shutdown, then force kill stragglers
  await new Promise((r) => setTimeout(r, 600))
  for (const p of procs) {
    try {
      if (p.exitCode === null) p.kill('SIGKILL')
    } catch {
      // ignore
    }
  }
  for (const pid of findOrphanPids()) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      // ignore
    }
  }
  // Give kernel a moment to release port
  await new Promise((r) => setTimeout(r, 150))
  pushLog(workerLogs, `Stopped ${stopped} Pokka worker process(es).`)
  return { ok: true, status: 'stopped', stopped }
}

export async function triggerPokkaInstall(downloadWeights = true): Promise<{ ok: boolean; status: string; error?: string }> {
  if (installInProgress) return { ok: true, status: 'already_installing' }
  installInProgress = true
  installError = ''
  installLogs = []
  pushLog(installLogs, 'Starting Pokka install / weight download check...')

  const cfg = loadPokkaConfig()

  ;(async () => {
    try {
      const existing = detectPythonPackage()
      if (existing.installed) {
        pushLog(installLogs, `pokka-tts package already installed at ${existing.packagePath} (${existing.packageMB} MB). Skipping pip install.`)
      } else {
        pushLog(installLogs, 'Installing pokka-tts via pip (--user --break-system-packages)...')
        const pip = spawn(
          'python3',
          ['-m', 'pip', 'install', '--user', '--break-system-packages', '-U', 'pokka-tts'],
          {
            env: { ...process.env, PYTHONUNBUFFERED: '1' },
            stdio: ['ignore', 'pipe', 'pipe'],
          },
        )
        await new Promise<void>((resolve, reject) => {
          pip.stdout?.on('data', (c) => c.toString().split(/\r?\n/).forEach((l: string) => pushLog(installLogs, l)))
          pip.stderr?.on('data', (c) => c.toString().split(/\r?\n/).forEach((l: string) => pushLog(installLogs, l)))
          pip.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`pip exited with code ${code}`))))
          pip.on('error', reject)
        })
        pushLog(installLogs, 'pokka-tts Python package installed successfully.')
      }

      if (downloadWeights) {
        pushLog(installLogs, `Downloading/verifying HuggingFace model weights: bgub/pokka (${cfg.variant})...`)
        const dl = spawn(
          'python3',
          [
            '-c',
            `from pokka import PokkaTTS; PokkaTTS.from_pretrained('bgub/pokka', variant='${cfg.variant.replace(/'/g, '')}'); print('Weights ready')`,
          ],
          { env: { ...process.env, PYTHONUNBUFFERED: '1' }, stdio: ['ignore', 'pipe', 'pipe'] },
        )
        await new Promise<void>((resolve, reject) => {
          dl.stdout?.on('data', (c) => c.toString().split(/\r?\n/).forEach((l: string) => pushLog(installLogs, l)))
          dl.stderr?.on('data', (c) => c.toString().split(/\r?\n/).forEach((l: string) => pushLog(installLogs, l)))
          dl.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`weight download exited with code ${code}`))))
          dl.on('error', reject)
        })
      }
      pushLog(installLogs, 'Pokka installation complete.')
    } catch (err) {
      installError = err instanceof Error ? err.message : String(err)
      pushLog(installLogs, `Install error: ${installError}`)
    } finally {
      installInProgress = false
    }
  })()

  return { ok: true, status: 'installing' }
}

export async function proxyPokkaJson(
  subPath: string,
  opts: { method?: string; body?: unknown; projectId?: string | null; timeoutMs?: number } = {},
): Promise<{ status: number; data: any }> {
  const cfg = loadPokkaConfig()
  const basePort = Number(cfg.port || 8787)
  const host = cfg.host || '127.0.0.1'
  const count = Math.max(1, Math.min(8, Math.floor(Number(cfg.parallelWorkers) || 1)))
  const startIdx = roundRobinIdx++ % count

  const headers: Record<string, string> = { Accept: 'application/json' }
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  if (opts.projectId) headers['X-Project-Id'] = safeProjectId(opts.projectId)

  let lastErr: unknown = null
  for (let attempt = 0; attempt < count; attempt++) {
    const port = basePort + ((startIdx + attempt) % count)
    try {
      const res = await fetch(`http://${host}:${port}${subPath}`, {
        method: opts.method || 'GET',
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: AbortSignal.timeout(opts.timeoutMs ?? 120_000),
      })
      const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }))
      return { status: res.status, data }
    } catch (err) {
      lastErr = err
    }
  }
  throw lastErr ?? new Error('No Pokka workers reachable')
}

export function updateCloneMetaOnDisk(
  name: string,
  opts: { projectId?: string | null; scope?: string; lang?: string; showInDropdown?: boolean },
): boolean {
  const safeName = safeVoiceName(name)
  if (!safeName) return false
  const pid = safeProjectId(opts.projectId)
  const target =
    pid && opts.scope === 'project'
      ? path.join(POKKA_PROJECTS_CLONE_DIR, pid, `${safeName}.wav`)
      : path.join(POKKA_CLONE_DIR, `${safeName}.wav`)
  if (!fs.existsSync(target)) return false
  const metaPath = target.slice(0, -4) + '.json'
  let cur: Record<string, any> = {}
  try {
    if (fs.existsSync(metaPath)) cur = JSON.parse(fs.readFileSync(metaPath, 'utf-8'))
  } catch {
    cur = {}
  }
  const next = {
    lang: opts.lang !== undefined ? String(opts.lang) : String(cur.lang || 'all'),
    showInDropdown: opts.showInDropdown !== undefined ? Boolean(opts.showInDropdown) : cur.showInDropdown !== false,
  }
  fs.writeFileSync(metaPath, JSON.stringify(next, null, 2) + '\n', 'utf-8')
  return true
}

export function getCloneAudioPath(name: string, projectId?: string | null, scope?: string): string | null {
  const safeName = safeVoiceName(name)
  if (!safeName) return null
  const pid = safeProjectId(projectId)
  if (pid && scope !== 'global') {
    const p = path.join(POKKA_PROJECTS_CLONE_DIR, pid, `${safeName}.wav`)
    if (fs.existsSync(p)) return p
  }
  if (scope !== 'project') {
    const p = path.join(POKKA_CLONE_DIR, `${safeName}.wav`)
    if (fs.existsSync(p)) return p
  }
  return null
}

export function deleteCloneFromDisk(name: string, projectId?: string | null, scope?: string): boolean {
  const safeName = safeVoiceName(name)
  if (!safeName) return false
  const pid = safeProjectId(projectId)
  if (pid && scope !== 'global') {
    const p = path.join(POKKA_PROJECTS_CLONE_DIR, pid, `${safeName}.wav`)
    if (fs.existsSync(p)) {
      fs.unlinkSync(p)
      return true
    }
  }
  if (scope !== 'project') {
    const p = path.join(POKKA_CLONE_DIR, `${safeName}.wav`)
    if (fs.existsSync(p)) {
      fs.unlinkSync(p)
      return true
    }
  }
  return false
}

export function parsePokkaModelSpec(requestedModel: string, bodyVoice?: string, bodyLang?: string): {
  lang: string
  voice: string | null
} {
  const cfg = loadPokkaConfig()
  const trimmed = String(requestedModel || '').replace(/^pokka\//i, '').trim()
  const parts = trimmed.split('/').filter(Boolean)

  let lang = String(bodyLang || cfg.defaultLang || 'ur').trim()
  let voice: string | null = bodyVoice ? String(bodyVoice).trim() : null

  if (!voice) {
    if (parts.length >= 2) {
      lang = parts[0]
      voice = parts.slice(1).join('/')
    } else if (parts.length === 1) {
      const p0 = parts[0]
      if (p0.startsWith('clone:')) {
        voice = p0
      } else if (p0.length === 2 || p0.length === 3) {
        lang = p0
        voice = p0
      } else if (p0 !== 'bgub' && p0 !== 'pokka' && p0 !== 'tts-1' && p0 !== 'spoken-tts-25') {
        voice = p0
      }
    }
  }

  return { lang, voice: voice || cfg.defaultVoice || null }
}

export function estimatePokkaCostMicros(chars: number): number {
  const cfg = loadPokkaConfig()
  const usd = (Math.max(0, chars) / 1000) * (Number(cfg.pricePer1kCharsUsd) || 0)
  return Math.round(usd * 1_000_000)
}
