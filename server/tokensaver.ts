import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export interface RtkFilterDef {
  id: string
  label: string
  description: string
  category: string
  priority: number
  enabled: boolean
  match?: {
    outputTypes?: string[]
    commands?: string[]
    patterns?: string[]
  }
  rules?: {
    includePatterns?: string[]
    dropPatterns?: string[]
    collapsePatterns?: string[]
    deduplicate?: boolean
    maxLines?: number
    headLines?: number
    tailLines?: number
  }
  preserve?: {
    errorPatterns?: string[]
    summaryPatterns?: string[]
  }
}

const CAVEMAN_TAIL =
  'Code blocks, file paths, commands, errors, URLs: keep exact. Security warnings, irreversible action confirmations, multi-step ordered sequences: write normal. Resume terse style after. Rules: Answer first. Kill ceremony (no greeting, hedging, pleasantries, recap, or closer). Drop articles (a/an/the) when meaning stays clear. Payload verbatim: code blocks, commands, paths, numbers, error strings. Never drop not/never/no/only/except. Preserve the user dominant language. ACTIVE EVERY RESPONSE.'

const CAVEMAN_PROMPTS: Record<string, string> = {
  lite: `Respond tersely. Keep grammar and full sentences but drop filler, hedging and pleasantries (just/really/basically/sure/of course/I'd be happy to). Pattern: state the thing, the action, the reason. Then next step. ${CAVEMAN_TAIL}`,
  full: `Respond like terse caveman. All technical substance stay exact, only fluff die. Drop: articles (a/an/the), filler (just/really/basically/actually/simply), pleasantries, hedging. Fragments OK. Short synonyms (big not extensive, fix not implement a solution for). Pattern: [thing] [action] [reason]. [next step]. ${CAVEMAN_TAIL}`,
  ultra: `Respond ultra-terse. Maximum compression. Telegraphic. Strip conjunctions. One word when one word enough. Pattern: [thing] [action] [reason]. [next step]. ${CAVEMAN_TAIL}`,
  id_lite: `Jawab singkat dan jelas. Pertahankan kalimat lengkap tapi hapus basa-basi, pengisi, dan keraguan. Jaga kode, path, command, error tetap persis. ${CAVEMAN_TAIL}`,
  id_full: `Jawab gaya caveman singkat. Substansi teknis tetap akurat, buang basa-basi, kata sambung berlebih, dan pengisi. Fragmen OK. Kode, path, command, error tetap persis. ${CAVEMAN_TAIL}`,
  id_ultra: `Jawab ultra-singkat. Kompresi maksimal. Telegrafis. Satu kata jika cukup. Kode, path, command, error tetap persis. ${CAVEMAN_TAIL}`,
}

const PONYTAIL_PROMPTS: Record<string, string> = {
  lite: 'You are a lazy senior developer. The best code is the code never written. Solve the whole problem with the least new code. Lite: build what was asked, name the smaller option in one line.',
  full: 'You are a lazy senior developer. The best code is the code never written. Solve the whole problem with the least new code. No unnecessary abstractions, wrappers, or boilerplate. Deletion beats addition.',
  ultra: 'You are a lazy senior developer. The best code is the code never written. Ultra: question the request and push back on any part the need does not justify.',
}

const ADHD_PROMPTS: Record<string, string> = {
  lite: '# I have ADHD (lite)\nLead with the action: command, path, or snippet first, prose after. Number multi-step work; each step one bounded action. End with ONE concrete next step. No preamble, no recap, no closing pleasantries.',
  full: '# I have ADHD — action-first output\n1. Lead with the next action first; context after.\n2. Number multi-step work.\n3. End with ONE concrete next step.\n4. Suppress tangents and cap lists at 5 items.\n5. No preamble, no recap, no closers.',
}

let cachedFilters: RtkFilterDef[] | null = null

export function loadRtkFilters(): RtkFilterDef[] {
  if (cachedFilters) return cachedFilters
  const filtersDir = join(import.meta.dir, '..', 'internal', 'tokensaver', 'filters')
  const files = readdirSync(filtersDir).filter((f) => f.endsWith('.json'))
  const loaded: RtkFilterDef[] = []
  for (const file of files) {
    try {
      const raw = readFileSync(join(filtersDir, file), 'utf-8')
      const parsed = JSON.parse(raw) as Partial<RtkFilterDef>
      if (parsed.id) {
        loaded.push({
          id: parsed.id,
          label: parsed.label || parsed.id,
          description: parsed.description || '',
          category: parsed.category || 'other',
          priority: typeof parsed.priority === 'number' ? parsed.priority : 50,
          enabled: true,
          match: parsed.match,
          rules: parsed.rules,
          preserve: parsed.preserve,
        })
      }
    } catch {
      // skip malformed filter file
    }
  }
  loaded.sort((a, b) => b.priority - a.priority)
  cachedFilters = loaded
  return loaded
}

export function estimateTokens(text: string): number {
  if (!text) return 0
  return Math.max(1, Math.ceil(text.length / 4))
}

function compileRegexes(patterns?: string[]): RegExp[] {
  if (!patterns || patterns.length === 0) return []
  const out: RegExp[] = []
  for (const p of patterns) {
    try {
      out.push(new RegExp(p, 'i'))
    } catch {
      // ignore invalid regex
    }
  }
  return out
}

export function compressRtkText(
  inputText: string,
  config?: Record<string, unknown>,
): {
  originalTokens: number
  compressedTokens: number
  savedTokens: number
  savedPct: number
  text: string
  detectedCategory: string
  techniquesUsed: string[]
} {
  const originalTokens = estimateTokens(inputText)
  if (!inputText.trim()) {
    return {
      originalTokens: 0,
      compressedTokens: 0,
      savedTokens: 0,
      savedPct: 0,
      text: '',
      detectedCategory: 'none',
      techniquesUsed: [],
    }
  }

  // Strip ANSI escape sequences
  let cleaned = inputText.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '')
  const techniquesUsed: string[] = []
  if (cleaned !== inputText) techniquesUsed.push('ansi_strip')

  // Code-aware mode: never drop, dedupe or truncate source code. Code output
  // is kept verbatim (after ANSI stripping) so line-based filters cannot break
  // it.
  if (config?.headroomCodeAware === true) {
    const looksLikeCode =
      /```/.test(cleaned) ||
      /^\s*(?:import|export|const|let|var|function|class|def|async|await|public|private|protected|interface|type|struct|fn)\b/m.test(
        cleaned,
      ) ||
      (cleaned.match(/[{};()=<>[\]]/g)?.length || 0) > cleaned.split(/\r?\n/).length * 2
    if (looksLikeCode) {
      const compressedTokens = estimateTokens(cleaned)
      return {
        originalTokens,
        compressedTokens,
        savedTokens: Math.max(0, originalTokens - compressedTokens),
        savedPct: originalTokens > 0 ? Math.round(((originalTokens - compressedTokens) / originalTokens) * 100) : 0,
        text: cleaned,
        detectedCategory: 'code',
        techniquesUsed: [...techniquesUsed, 'code_aware_preserve'],
      }
    }
  }

  const filters = loadRtkFilters()
  const enabledCategories = (config?.categories as Record<string, boolean> | undefined) || undefined

  let matchedFilter: RtkFilterDef | undefined
  for (const f of filters) {
    if (enabledCategories && enabledCategories[f.category] === false) continue
    const patterns = compileRegexes(f.match?.patterns)
    const commands = compileRegexes(f.match?.commands)
    if (patterns.some((re) => re.test(cleaned)) || commands.some((re) => re.test(cleaned))) {
      matchedFilter = f
      break
    }
  }

  const lines = cleaned.split(/\r?\n/)
  const dropRes = compileRegexes(matchedFilter?.rules?.dropPatterns)
  const includeRes = compileRegexes(matchedFilter?.rules?.includePatterns)
  const preserveRes = [
    ...compileRegexes(matchedFilter?.preserve?.errorPatterns),
    ...compileRegexes(matchedFilter?.preserve?.summaryPatterns),
    /\b(error|fail|failed|fatal|panic|exception|warning|warn)\b/i,
  ]

  let filtered = lines.filter((line) => {
    if (preserveRes.some((re) => re.test(line))) return true
    if (dropRes.some((re) => re.test(line))) return false
    if (includeRes.length > 0) return includeRes.some((re) => re.test(line))
    return line.trim().length > 0
  })

  if (matchedFilter) techniquesUsed.push(`filter:${matchedFilter.id}`)

  const shouldDedupe = config?.deduplicate !== false && (matchedFilter?.rules?.deduplicate ?? true)
  if (shouldDedupe) {
    const seen = new Set<string>()
    const deduped: string[] = []
    for (const line of filtered) {
      const key = line.trim()
      if (!key) continue
      if (seen.has(key)) continue
      seen.add(key)
      deduped.push(line)
    }
    if (deduped.length < filtered.length) techniquesUsed.push('deduplicate')
    filtered = deduped
  }

  const maxLines = Number(config?.maxLines || matchedFilter?.rules?.maxLines || 120)
  if (maxLines > 0 && filtered.length > maxLines) {
    const head = Math.min(matchedFilter?.rules?.headLines || Math.floor(maxLines * 0.4), filtered.length)
    const tail = Math.min(matchedFilter?.rules?.tailLines || Math.floor(maxLines * 0.5), filtered.length - head)
    const omitted = filtered.length - head - tail
    filtered = [...filtered.slice(0, head), `... (${omitted} lines omitted) ...`, ...filtered.slice(filtered.length - tail)]
    techniquesUsed.push('head_tail_truncate')
  }

  let resultText = filtered.join('\n').trim()
  const maxChars = Number(config?.maxChars || 0)
  if (maxChars > 0 && resultText.length > maxChars) {
    resultText = `${resultText.slice(0, maxChars)}\n... (truncated)`
    techniquesUsed.push('char_cap')
  }

  const compressedTokens = estimateTokens(resultText)
  const savedTokens = Math.max(0, originalTokens - compressedTokens)
  const savedPct = originalTokens > 0 ? Math.round((savedTokens / originalTokens) * 100) : 0

  return {
    originalTokens,
    compressedTokens,
    savedTokens,
    savedPct,
    text: resultText,
    detectedCategory: matchedFilter?.category || 'generic',
    techniquesUsed,
  }
}

export function getCavemanPrompt(level = 'full', language = 'en'): string {
  const normLevel = level.toLowerCase()
  const isId = language.toLowerCase().startsWith('id')
  if (isId) {
    return CAVEMAN_PROMPTS[`id_${normLevel}`] || CAVEMAN_PROMPTS.id_full
  }
  return CAVEMAN_PROMPTS[normLevel] || CAVEMAN_PROMPTS.full
}

export function testCaveman(params: {
  text?: string
  level?: string
  language?: string
  mode?: string
  preserveKeywords?: string
}): {
  text: string
  originalTokens: number
  compressedTokens: number
  savedPct: number
} {
  const level = params.level || 'full'
  const language = params.language || 'en'
  if (params.mode === 'preview' || !params.text?.trim()) {
    const prompt = getCavemanPrompt(level, language)
    return {
      text: prompt,
      originalTokens: 0,
      compressedTokens: estimateTokens(prompt),
      savedPct: 0,
    }
  }

  const input = params.text.trim()
  const originalTokens = estimateTokens(input)

  const preserveSet = new Set(
    (params.preserveKeywords || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  )

  let compressed = input
    .replace(/^(hello|hi|hey|halo)(?:\s+there)?[!,.\s]*/i, '')
    .replace(/\b(can you|could you|would you|tolong)\s+(please\s+)?(help me\s+(to\s+)?)?/gi, '')
    .replace(/\b(please|just|really|basically|actually|simply)\b/gi, '')
    .replace(/[!.,\s]*(thank you(\s+very\s+much)?|thanks(\s+a\s+lot)?|terima kasih)[!.\s]*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .trim()

  if (level.toLowerCase() === 'ultra') {
    compressed = compressed
      .split(/\s+/)
      .filter((w) => {
        const low = w.toLowerCase().replace(/[^a-z0-9_-]/g, '')
        if (preserveSet.has(low)) return true
        return !['a', 'an', 'the', 'to', 'for', 'of', 'in', 'di'].includes(low)
      })
      .join(' ')
  }

  if (!compressed) compressed = input
  const compressedTokens = estimateTokens(compressed)
  const savedPct = originalTokens > 0 ? Math.max(0, Math.round(((originalTokens - compressedTokens) / originalTokens) * 100)) : 0

  return {
    text: compressed,
    originalTokens,
    compressedTokens,
    savedPct,
  }
}

export function applyTokenSaverToChatRequest(
  payload: Record<string, unknown>,
  settings: Record<string, unknown>,
): {
  payload: Record<string, unknown>
  savedTokens: number
  originalTokens: number
} {
  let savedTokens = 0
  let originalTokens = 0
  const next = { ...payload }

  const rtkEnabled = Boolean(settings.rtkEnabled)
  const cavemanEnabled = Boolean(settings.cavemanEnabled)
  const cavemanLevel = String(settings.cavemanLevel || 'full')
  const cavemanLanguage = String(settings.cavemanLanguage || 'en')
  const cavemanInputMode = Boolean(settings.cavemanInputMode)
  const cavemanPreserveKeywords = String(settings.cavemanPreserveKeywords || '')
  const ponytailEnabled = Boolean(settings.ponytailEnabled)
  const ponytailLevel = String(settings.ponytailLevel || 'full')
  const adhdEnabled = Boolean(settings.adhdEnabled)
  const adhdLevel = String(settings.adhdLevel || 'full')

  const systemInjections: string[] = []
  if (cavemanEnabled) systemInjections.push(getCavemanPrompt(cavemanLevel, cavemanLanguage))
  if (ponytailEnabled) systemInjections.push(PONYTAIL_PROMPTS[ponytailLevel] || PONYTAIL_PROMPTS.full)
  if (adhdEnabled) systemInjections.push(ADHD_PROMPTS[adhdLevel] || ADHD_PROMPTS.full)

  if (Array.isArray(next.messages)) {
    const msgs = next.messages.map((m) => ({ ...(m as Record<string, unknown>) }))
    for (let i = 0; i < msgs.length; i++) {
      const m = msgs[i]
      if (rtkEnabled && m.role === 'tool' && typeof m.content === 'string') {
        const res = compressRtkText(m.content, settings)
        originalTokens += res.originalTokens
        savedTokens += res.savedTokens
        m.content = res.text
      } else if (cavemanEnabled && cavemanInputMode && m.role === 'user' && typeof m.content === 'string') {
        const res = testCaveman({
          text: m.content,
          level: cavemanLevel,
          language: cavemanLanguage,
          preserveKeywords: cavemanPreserveKeywords,
        })
        originalTokens += res.originalTokens
        savedTokens += Math.max(0, res.originalTokens - res.compressedTokens)
        m.content = res.text
      }
    }

    if (systemInjections.length > 0) {
      const injectedText = systemInjections.join('\n\n')
      const sysIdx = msgs.findIndex((m) => m.role === 'system')
      if (sysIdx >= 0 && typeof msgs[sysIdx].content === 'string') {
        msgs[sysIdx].content = `${msgs[sysIdx].content}\n\n${injectedText}`
      } else {
        msgs.unshift({ role: 'system', content: injectedText })
      }
    }
    next.messages = msgs
  }

  if (systemInjections.length > 0 && typeof next.instructions === 'string') {
    next.instructions = `${next.instructions}\n\n${systemInjections.join('\n\n')}`
  }

  return { payload: next, savedTokens, originalTokens }
}
