// Format translation between the Anthropic Messages API and the OpenAI
// Chat Completions API. Used by the router when a client speaks one protocol
// but the upstream provider only implements the other one.

type Json = Record<string, unknown>

const asRecord = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {})
const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

// ── Anthropic → OpenAI (request) ────────────────────────────────────────────

function blocksToText(content: unknown): string {
  if (typeof content === 'string') return content
  const parts: string[] = []
  for (const block of asArray(content)) {
    const b = asRecord(block)
    if (b.type === 'text' && typeof b.text === 'string') parts.push(b.text)
    else if (b.type === 'tool_result') parts.push(blocksToText(b.content))
  }
  return parts.join('\n')
}

function userBlocksToOpenAI(blocks: unknown[]): string | Json[] {
  const parts: Json[] = []
  for (const block of blocks) {
    const b = asRecord(block)
    if (b.type === 'text') parts.push({ type: 'text', text: str(b.text) })
    else if (b.type === 'image') {
      const src = asRecord(b.source)
      if (src.type === 'base64') {
        parts.push({
          type: 'image_url',
          image_url: { url: `data:${str(src.media_type) || 'image/png'};base64,${str(src.data)}` },
        })
      } else if (src.type === 'url' && str(src.url)) {
        parts.push({ type: 'image_url', image_url: { url: str(src.url) } })
      }
    } else if (b.type === 'document') {
      const src = asRecord(b.source)
      if (src.type === 'text') parts.push({ type: 'text', text: str(src.data) })
    }
  }
  if (parts.length > 0 && parts.every((p) => p.type === 'text')) {
    return parts.map((p) => str(p.text)).join('\n')
  }
  return parts
}

function anthropicToolChoiceToOpenAI(choice: unknown): unknown {
  const c = asRecord(choice)
  switch (c.type) {
    case 'auto':
      return 'auto'
    case 'any':
      return 'required'
    case 'none':
      return 'none'
    case 'tool':
      return { type: 'function', function: { name: str(c.name) } }
    default:
      return undefined
  }
}

export function anthropicToOpenAIRequest(body: Json): Json {
  const out: Json = {}
  const messages: Json[] = []

  const systemText = blocksToText(body.system)
  if (systemText) messages.push({ role: 'system', content: systemText })

  for (const raw of asArray(body.messages)) {
    const m = asRecord(raw)
    const role = m.role === 'assistant' ? 'assistant' : 'user'
    const blocks: unknown[] =
      typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : asArray(m.content)

    const toolResults = blocks.filter((b) => asRecord(b).type === 'tool_result').map(asRecord)
    const rest = blocks.filter((b) => asRecord(b).type !== 'tool_result')

    if (toolResults.length > 0) {
      for (const tr of toolResults) {
        messages.push({
          role: 'tool',
          tool_call_id: str(tr.tool_use_id),
          content: blocksToText(tr.content),
        })
      }
      if (rest.length > 0) messages.push({ role: 'user', content: userBlocksToOpenAI(rest) })
      continue
    }

    if (role === 'assistant') {
      const texts = blocks
        .map(asRecord)
        .filter((b) => b.type === 'text')
        .map((b) => str(b.text))
        .join('\n')
      const toolUses = blocks.map(asRecord).filter((b) => b.type === 'tool_use')
      const msg: Json = { role: 'assistant', content: texts || null }
      if (toolUses.length > 0) {
        msg.tool_calls = toolUses.map((t) => ({
          id: str(t.id),
          type: 'function',
          function: { name: str(t.name), arguments: JSON.stringify(t.input ?? {}) },
        }))
      }
      messages.push(msg)
    } else {
      messages.push({ role: 'user', content: userBlocksToOpenAI(blocks) })
    }
  }

  out.messages = messages
  if (body.model !== undefined) out.model = body.model
  if (body.max_tokens !== undefined) out.max_tokens = body.max_tokens
  if (body.temperature !== undefined) out.temperature = body.temperature
  if (body.top_p !== undefined) out.top_p = body.top_p
  if (Array.isArray(body.stop_sequences) && body.stop_sequences.length > 0) out.stop = body.stop_sequences
  if (body.stream !== undefined) out.stream = body.stream
  if (body.metadata !== undefined) out.metadata = body.metadata

  const tools = asArray(body.tools)
  if (tools.length > 0) {
    out.tools = tools.map((t) => {
      const tool = asRecord(t)
      return {
        type: 'function',
        function: {
          name: str(tool.name),
          description: str(tool.description) || undefined,
          parameters: tool.input_schema ?? { type: 'object', properties: {} },
        },
      }
    })
    const tc = anthropicToolChoiceToOpenAI(body.tool_choice)
    if (tc !== undefined) out.tool_choice = tc
  }

  return out
}

// ── OpenAI → Anthropic (response) ───────────────────────────────────────────

function mapStopReason(finishReason: unknown): string {
  switch (str(finishReason)) {
    case 'length':
      return 'max_tokens'
    case 'tool_calls':
    case 'function_call':
      return 'tool_use'
    case 'content_filter':
      return 'end_turn'
    default:
      return 'end_turn'
  }
}

function safeJsonParse(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw ?? {}
  try {
    return JSON.parse(raw)
  } catch {
    return {}
  }
}

export function openAIToAnthropicResponse(res: Json, fallbackModel: string): Json {
  const err = asRecord(res.error)
  if (Object.keys(err).length > 0) {
    return {
      type: 'error',
      error: { type: 'api_error', message: str(err.message) || 'Upstream error' },
    }
  }

  const choice = asRecord(asArray(res.choices)[0])
  const msg = asRecord(choice.message)
  const content: Json[] = []

  const text = msg.content
  if (typeof text === 'string' && text) content.push({ type: 'text', text })
  else if (Array.isArray(text)) {
    for (const part of text) {
      const p = asRecord(part)
      if (p.type === 'text' && typeof p.text === 'string') content.push({ type: 'text', text: p.text })
    }
  }

  for (const raw of asArray(msg.tool_calls)) {
    const tc = asRecord(raw)
    const fn = asRecord(tc.function)
    content.push({
      type: 'tool_use',
      id: str(tc.id) || `toolu_${Date.now()}`,
      name: str(fn.name),
      input: safeJsonParse(fn.arguments),
    })
  }

  const usage = asRecord(res.usage)
  return {
    id: str(res.id) || `msg_${Date.now()}`,
    type: 'message',
    role: 'assistant',
    model: str(res.model) || fallbackModel,
    content: content.length > 0 ? content : [{ type: 'text', text: '' }],
    stop_reason: mapStopReason(choice.finish_reason),
    stop_sequence: null,
    usage: {
      input_tokens: Number(usage.prompt_tokens ?? usage.input_tokens ?? 0),
      output_tokens: Number(usage.completion_tokens ?? usage.output_tokens ?? 0),
    },
  }
}

// ── OpenAI SSE → Anthropic SSE (streaming) ──────────────────────────────────

interface ToolStreamState {
  blockIndex: number
  id: string
  name: string
  started: boolean
}

export interface AnthropicStreamTranslator {
  push(chunk: string): string
  end(): string
  getUsage(): { inputTokens: number; outputTokens: number }
}

export function createAnthropicStreamTranslator(opts: { model: string; id?: string }): AnthropicStreamTranslator {
  let buffer = ''
  let started = false
  let finished = false
  let nextIndex = 0
  let textBlock: number | null = null
  const tools = new Map<number, ToolStreamState>()
  let stopReason = 'end_turn'
  let inputTokens = 0
  let outputTokens = 0
  let out = ''
  const messageId = opts.id || `msg_${Date.now()}`

  const emit = (event: string, data: unknown) => {
    out += `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
  }

  const ensureStart = () => {
    if (started) return
    started = true
    emit('message_start', {
      type: 'message_start',
      message: {
        id: messageId,
        type: 'message',
        role: 'assistant',
        model: opts.model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 0, output_tokens: 0 },
      },
    })
  }

  const startToolBlock = (st: ToolStreamState) => {
    if (st.started) return
    st.started = true
    emit('content_block_start', {
      type: 'content_block_start',
      index: st.blockIndex,
      content_block: { type: 'tool_use', id: st.id, name: st.name, input: {} },
    })
  }

  const handleChunk = (obj: Json) => {
    ensureStart()
    const usage = asRecord(obj.usage)
    if (Object.keys(usage).length > 0) {
      inputTokens = Number(usage.prompt_tokens ?? usage.input_tokens ?? inputTokens)
      outputTokens = Number(usage.completion_tokens ?? usage.output_tokens ?? outputTokens)
    }
    const choice = asRecord(asArray(obj.choices)[0])
    if (Object.keys(choice).length === 0) return
    const delta = asRecord(choice.delta)

    if (typeof delta.content === 'string' && delta.content.length > 0) {
      if (textBlock === null) {
        textBlock = nextIndex++
        emit('content_block_start', {
          type: 'content_block_start',
          index: textBlock,
          content_block: { type: 'text', text: '' },
        })
      }
      emit('content_block_delta', {
        type: 'content_block_delta',
        index: textBlock,
        delta: { type: 'text_delta', text: delta.content },
      })
    }

    for (const raw of asArray(delta.tool_calls)) {
      const tc = asRecord(raw)
      const idx = Number(tc.index ?? 0)
      const fn = asRecord(tc.function)
      let st = tools.get(idx)
      if (!st) {
        st = {
          blockIndex: nextIndex++,
          id: str(tc.id) || `toolu_${Date.now()}_${idx}`,
          name: str(fn.name),
          started: false,
        }
        tools.set(idx, st)
      }
      if (fn.name && !st.name) st.name = str(fn.name)
      if (typeof fn.arguments === 'string' && fn.arguments.length > 0) {
        startToolBlock(st)
        emit('content_block_delta', {
          type: 'content_block_delta',
          index: st.blockIndex,
          delta: { type: 'input_json_delta', partial_json: fn.arguments },
        })
      }
    }

    if (choice.finish_reason) stopReason = mapStopReason(choice.finish_reason)
  }

  const finish = () => {
    if (finished) return
    finished = true
    ensureStart()
    if (textBlock !== null) emit('content_block_stop', { type: 'content_block_stop', index: textBlock })
    for (const st of tools.values()) {
      startToolBlock(st)
      emit('content_block_stop', { type: 'content_block_stop', index: st.blockIndex })
    }
    emit('message_delta', {
      type: 'message_delta',
      delta: { stop_reason: stopReason, stop_sequence: null },
      usage: { output_tokens: outputTokens },
    })
    emit('message_stop', { type: 'message_stop' })
  }

  const flushLines = (final: boolean) => {
    const lines = buffer.split('\n')
    buffer = final ? '' : lines.pop() || ''
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data:')) continue
      const data = trimmed.slice(5).trim()
      if (!data) continue
      if (data === '[DONE]') {
        finish()
        continue
      }
      try {
        handleChunk(asRecord(JSON.parse(data)))
      } catch {
        // ignore malformed chunk
      }
    }
  }

  return {
    push(chunk: string): string {
      buffer += chunk
      flushLines(false)
      const result = out
      out = ''
      return result
    },
    end(): string {
      if (buffer.trim()) {
        buffer += '\n'
        flushLines(true)
      }
      finish()
      const result = out
      out = ''
      return result
    },
    getUsage() {
      return { inputTokens, outputTokens }
    },
  }
}
