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

// ── OpenAI → Anthropic (request) ────────────────────────────────────────────

function openAIContentToAnthropicBlocks(content: unknown): Json[] {
  if (typeof content === 'string') return content ? [{ type: 'text', text: content }] : []
  const blocks: Json[] = []
  for (const raw of asArray(content)) {
    const part = asRecord(raw)
    if (part.type === 'text' && typeof part.text === 'string') {
      if (part.text) blocks.push({ type: 'text', text: part.text })
    } else if (part.type === 'image_url') {
      const image = asRecord(part.image_url)
      const url = str(image.url)
      const dataMatch = url.match(/^data:([^;]+);base64,(.*)$/)
      if (dataMatch) {
        blocks.push({ type: 'image', source: { type: 'base64', media_type: dataMatch[1], data: dataMatch[2] } })
      } else if (url) {
        blocks.push({ type: 'image', source: { type: 'url', url } })
      }
    }
  }
  return blocks
}

function openAIToolChoiceToAnthropic(choice: unknown): unknown {
  if (choice === 'auto') return { type: 'auto' }
  if (choice === 'required') return { type: 'any' }
  if (choice === 'none') return { type: 'none' }
  const c = asRecord(choice)
  const fn = asRecord(c.function)
  if (c.type === 'function' && str(fn.name)) return { type: 'tool', name: str(fn.name) }
  return undefined
}

export function openAIToAnthropicRequest(body: Json): Json {
  const out: Json = {}
  const messages: Json[] = []
  const systemParts: string[] = []

  for (const raw of asArray(body.messages)) {
    const m = asRecord(raw)
    const role = str(m.role)
    if (role === 'system' || role === 'developer') {
      const text = typeof m.content === 'string' ? m.content : blocksToText(m.content)
      if (text) systemParts.push(text)
      continue
    }
    if (role === 'tool') {
      messages.push({
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: str(m.tool_call_id), content: blocksToText(m.content) },
        ],
      })
      continue
    }
    if (role === 'assistant') {
      const blocks: Json[] = openAIContentToAnthropicBlocks(m.content)
      for (const rawCall of asArray(m.tool_calls)) {
        const call = asRecord(rawCall)
        const fn = asRecord(call.function)
        blocks.push({
          type: 'tool_use',
          id: str(call.id) || `toolu_${Date.now()}`,
          name: str(fn.name),
          input: safeJsonParse(fn.arguments),
        })
      }
      messages.push({ role: 'assistant', content: blocks.length > 0 ? blocks : [{ type: 'text', text: '' }] })
      continue
    }
    messages.push({ role: 'user', content: openAIContentToAnthropicBlocks(m.content) })
  }

  if (systemParts.length > 0) out.system = systemParts.join('\n\n')
  out.messages = messages
  if (body.model !== undefined) out.model = body.model
  // Anthropic requires max_tokens, while OpenAI clients often omit it.
  out.max_tokens = Number(body.max_tokens ?? body.max_completion_tokens ?? 4096) || 4096
  for (const key of ['temperature', 'top_p', 'metadata']) {
    if (body[key] !== undefined) out[key] = body[key]
  }
  if (body.stop !== undefined) {
    out.stop_sequences = Array.isArray(body.stop) ? body.stop : [body.stop]
  }
  if (body.stream !== undefined) out.stream = body.stream

  const tools = asArray(body.tools)
  if (tools.length > 0) {
    out.tools = tools.map((raw) => {
      const tool = asRecord(raw)
      const fn = asRecord(tool.function)
      return {
        name: str(fn.name),
        description: str(fn.description) || undefined,
        input_schema: fn.parameters ?? { type: 'object', properties: {} },
      }
    })
    const tc = openAIToolChoiceToAnthropic(body.tool_choice)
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

// ── Anthropic → OpenAI (response) ───────────────────────────────────────────

function mapAnthropicStopToOpenAI(stop: unknown): string {
  switch (str(stop)) {
    case 'max_tokens':
      return 'length'
    case 'tool_use':
      return 'tool_calls'
    case 'end_turn':
    case 'stop_sequence':
    default:
      return 'stop'
  }
}

export function anthropicToOpenAIResponse(res: Json, fallbackModel: string): Json {
  const err = asRecord(res.error)
  if (Object.keys(err).length > 0) {
    return { error: { message: str(err.message) || 'Upstream error', type: 'upstream_error' } }
  }
  let text = ''
  const toolCalls: Json[] = []
  for (const raw of asArray(res.content)) {
    const block = asRecord(raw)
    if (block.type === 'text') text += str(block.text)
    else if (block.type === 'tool_use') {
      toolCalls.push({
        id: str(block.id),
        type: 'function',
        function: { name: str(block.name), arguments: JSON.stringify(block.input ?? {}) },
      })
    }
  }
  const usage = asRecord(res.usage)
  const promptTokens = Number(usage.input_tokens ?? 0)
  const completionTokens = Number(usage.output_tokens ?? 0)
  return {
    id: str(res.id) || `chatcmpl_${Date.now()}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: str(res.model) || fallbackModel,
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content: text || null,
          ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
        },
        finish_reason: mapAnthropicStopToOpenAI(res.stop_reason),
      },
    ],
    usage: {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens,
    },
  }
}

// ── Responses API ↔ Chat Completions ────────────────────────────────────────

function responsesContentToText(content: unknown): string {
  if (typeof content === 'string') return content
  const parts: string[] = []
  for (const raw of asArray(content)) {
    const p = asRecord(raw)
    if (typeof p.text === 'string') parts.push(p.text)
    else if (typeof p.output_text === 'string') parts.push(p.output_text)
  }
  return parts.join('\n')
}

export function responsesToChatRequest(body: Json): Json {
  const messages: Json[] = []
  if (typeof body.instructions === 'string' && body.instructions.trim()) {
    messages.push({ role: 'system', content: body.instructions })
  }
  const input = body.input
  if (typeof input === 'string') {
    messages.push({ role: 'user', content: input })
  } else {
    for (const raw of asArray(input)) {
      const item = asRecord(raw)
      const type = str(item.type) || (item.role ? 'message' : '')
      if (type === 'function_call_output') {
        messages.push({ role: 'tool', tool_call_id: str(item.call_id), content: responsesContentToText(item.output) })
      } else if (type === 'function_call') {
        messages.push({
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: str(item.call_id) || str(item.id),
              type: 'function',
              function: { name: str(item.name), arguments: str(item.arguments) || '{}' },
            },
          ],
        })
      } else if (type === 'message' || item.role) {
        const role = str(item.role) === 'assistant' ? 'assistant' : str(item.role) === 'system' ? 'system' : 'user'
        messages.push({ role, content: responsesContentToText(item.content) })
      }
    }
  }
  const out: Json = { messages }
  if (body.model !== undefined) out.model = body.model
  if (body.max_output_tokens !== undefined) out.max_tokens = body.max_output_tokens
  for (const key of ['temperature', 'top_p', 'stream', 'metadata', 'parallel_tool_calls']) {
    if (body[key] !== undefined) out[key] = body[key]
  }
  if (body.tools !== undefined) {
    out.tools = asArray(body.tools).map((raw) => {
      const tool = asRecord(raw)
      if (tool.type === 'function' && tool.function) return tool
      return {
        type: 'function',
        function: { name: str(tool.name), description: str(tool.description) || undefined, parameters: tool.parameters ?? {} },
      }
    })
  }
  if (body.tool_choice !== undefined) out.tool_choice = body.tool_choice
  return out
}

export function chatToResponsesResponse(res: Json, fallbackModel: string): Json {
  const err = asRecord(res.error)
  if (Object.keys(err).length > 0) {
    return {
      id: `resp_${Date.now()}`,
      object: 'response',
      status: 'failed',
      error: { code: str(err.code) || 'upstream_error', message: str(err.message) || 'Upstream error' },
    }
  }
  const choice = asRecord(asArray(res.choices)[0])
  const msg = asRecord(choice.message)
  const output: Json[] = []
  const text = typeof msg.content === 'string' ? msg.content : responsesContentToText(msg.content)
  if (text) {
    output.push({
      type: 'message',
      id: `msg_${Date.now()}`,
      status: 'completed',
      role: 'assistant',
      content: [{ type: 'output_text', text, annotations: [] }],
    })
  }
  for (const raw of asArray(msg.tool_calls)) {
    const call = asRecord(raw)
    const fn = asRecord(call.function)
    output.push({
      type: 'function_call',
      id: `fc_${Date.now()}`,
      call_id: str(call.id),
      name: str(fn.name),
      arguments: str(fn.arguments) || '{}',
      status: 'completed',
    })
  }
  const usage = asRecord(res.usage)
  const inputTokens = Number(usage.prompt_tokens ?? 0)
  const outputTokens = Number(usage.completion_tokens ?? 0)
  return {
    id: str(res.id).startsWith('resp_') ? str(res.id) : `resp_${Date.now()}`,
    object: 'response',
    created_at: Number(res.created ?? Math.floor(Date.now() / 1000)),
    status: 'completed',
    model: str(res.model) || fallbackModel,
    output,
    output_text: text,
    usage: {
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      total_tokens: Number(usage.total_tokens ?? inputTokens + outputTokens),
    },
  }
}

// ── Gemini native API ──────────────────────────────────────────────────────

export function geminiToOpenAIRequest(body: Json): Json {
  const messages: Json[] = []
  const sys = asRecord(body.systemInstruction)
  const sysText = responsesContentToText(sys.parts)
  if (sysText) messages.push({ role: 'system', content: sysText })
  for (const raw of asArray(body.contents)) {
    const c = asRecord(raw)
    const role = str(c.role) === 'model' ? 'assistant' : 'user'
    const parts: Json[] = []
    for (const rawPart of asArray(c.parts)) {
      const p = asRecord(rawPart)
      if (typeof p.text === 'string') parts.push({ type: 'text', text: p.text })
      else if (p.inlineData) {
        const inline = asRecord(p.inlineData)
        parts.push({
          type: 'image_url',
          image_url: { url: `data:${str(inline.mimeType) || 'image/png'};base64,${str(inline.data)}` },
        })
      } else if (p.functionResponse) {
        const fr = asRecord(p.functionResponse)
        messages.push({
          role: 'tool',
          tool_call_id: str(fr.id) || str(fr.name),
          content: JSON.stringify(fr.response ?? {}),
        })
      } else if (p.functionCall) {
        const fc = asRecord(p.functionCall)
        messages.push({
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: str(fc.id) || `call_${Date.now()}`,
              type: 'function',
              function: { name: str(fc.name), arguments: JSON.stringify(fc.args ?? {}) },
            },
          ],
        })
      }
    }
    if (parts.length > 0) messages.push({ role, content: parts })
  }
  const out: Json = { messages }
  const gen = asRecord(body.generationConfig)
  if (gen.temperature !== undefined) out.temperature = gen.temperature
  if (gen.topP !== undefined) out.top_p = gen.topP
  if (gen.maxOutputTokens !== undefined) out.max_tokens = gen.maxOutputTokens
  if (Array.isArray(gen.stopSequences)) out.stop = gen.stopSequences
  const tools = asArray(asRecord(body.tools).functionDeclarations)
  if (tools.length > 0) {
    out.tools = tools.map((raw) => {
      const t = asRecord(raw)
      return {
        type: 'function',
        function: { name: str(t.name), description: str(t.description), parameters: t.parameters ?? {} },
      }
    })
  }
  return out
}

export function openAIToGeminiResponse(res: Json, fallbackModel: string): Json {
  const err = asRecord(res.error)
  if (Object.keys(err).length > 0) {
    return { error: { code: Number(err.code) || 502, message: str(err.message) || 'Upstream error', status: 'UPSTREAM_ERROR' } }
  }
  const choice = asRecord(asArray(res.choices)[0])
  const msg = asRecord(choice.message)
  const parts: Json[] = []
  const text = typeof msg.content === 'string' ? msg.content : responsesContentToText(msg.content)
  if (text) parts.push({ text })
  for (const raw of asArray(msg.tool_calls)) {
    const call = asRecord(raw)
    const fn = asRecord(call.function)
    parts.push({ functionCall: { name: str(fn.name), args: safeJsonParse(fn.arguments) } })
  }
  const usage = asRecord(res.usage)
  const finish = str(choice.finish_reason)
  return {
    candidates: [
      {
        content: { role: 'model', parts },
        finishReason: finish === 'length' ? 'MAX_TOKENS' : finish === 'tool_calls' ? 'STOP' : 'STOP',
        index: 0,
      },
    ],
    usageMetadata: {
      promptTokenCount: Number(usage.prompt_tokens ?? 0),
      candidatesTokenCount: Number(usage.completion_tokens ?? 0),
      totalTokenCount: Number(usage.total_tokens ?? 0),
    },
    modelVersion: str(res.model) || fallbackModel,
  }
}

// ── Ollama native API ──────────────────────────────────────────────────────

export function ollamaToOpenAIRequest(body: Json): Json {
  const messages = asArray(body.messages).map((raw) => {
    const m = asRecord(raw)
    return { role: str(m.role) || 'user', content: m.content ?? '' }
  })
  const out: Json = { messages }
  if (body.model !== undefined) out.model = body.model
  if (body.stream !== undefined) out.stream = body.stream
  const opts = asRecord(body.options)
  if (opts.temperature !== undefined) out.temperature = opts.temperature
  if (opts.top_p !== undefined) out.top_p = opts.top_p
  if (opts.num_predict !== undefined) out.max_tokens = opts.num_predict
  if (Array.isArray(opts.stop)) out.stop = opts.stop
  const tools = asArray(body.tools)
  if (tools.length > 0) {
    out.tools = tools.map((raw) => {
      const t = asRecord(raw)
      const fn = asRecord(t.function)
      return {
        type: 'function',
        function: { name: str(fn.name), description: str(fn.description), parameters: fn.parameters ?? {} },
      }
    })
  }
  return out
}

export function openAIToOllamaResponse(res: Json, fallbackModel: string): Json {
  const choice = asRecord(asArray(res.choices)[0])
  const msg = asRecord(choice.message)
  const toolCalls = asArray(msg.tool_calls).map((raw) => {
    const call = asRecord(raw)
    const fn = asRecord(call.function)
    return { function: { name: str(fn.name), arguments: safeJsonParse(fn.arguments) } }
  })
  const usage = asRecord(res.usage)
  return {
    model: str(res.model) || fallbackModel,
    created_at: new Date().toISOString(),
    message: {
      role: 'assistant',
      content: typeof msg.content === 'string' ? msg.content : responsesContentToText(msg.content),
      ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
    },
    done: true,
    done_reason: str(choice.finish_reason) || 'stop',
    prompt_eval_count: Number(usage.prompt_tokens ?? 0),
    eval_count: Number(usage.completion_tokens ?? 0),
  }
}

/**
 * Wraps a complete JSON answer in the client's streaming envelope. Used when
 * the client asked for a stream but the upstream had to be called without
 * streaming (a protocol combination with no incremental translator yet): the
 * client still receives a syntactically valid stream instead of broken JSON.
 */
export function wrapJsonAsStream(
  format: 'openai' | 'responses' | 'gemini' | 'ollama',
  payload: Json,
  fallbackModel: string,
): string {
  const model = str(payload.model) || fallbackModel
  if (format === 'ollama') {
    const ollama = payload.done !== undefined ? payload : openAIToOllamaResponse(payload, fallbackModel)
    return `${JSON.stringify(ollama)}\n`
  }
  if (format === 'gemini') {
    const gemini = payload.candidates ? payload : openAIToGeminiResponse(payload, fallbackModel)
    return `data: ${JSON.stringify(gemini)}\n\n`
  }
  if (format === 'responses') {
    const response = payload.object === 'response' ? payload : chatToResponsesResponse(payload, fallbackModel)
    const events: string[] = []
    const emit = (type: string, data: Json) => events.push(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
    emit('response.created', { response: { ...response, status: 'in_progress' } })
    const output = asArray(response.output)
    for (const raw of output) {
      const item = asRecord(raw)
      if (item.type === 'message') {
        for (const rawPart of asArray(item.content)) {
          const part = asRecord(rawPart)
          if (part.type === 'output_text') {
            emit('response.output_text.delta', { item_id: str(item.id), output_index: 0, content_index: 0, delta: str(part.text) })
          }
        }
      }
    }
    emit('response.completed', { response })
    return events.join('')
  }
  const choice = asRecord(asArray(payload.choices)[0])
  const message = asRecord(choice.message)
  const chunk = {
    id: str(payload.id) || `chatcmpl_${Date.now()}`,
    object: 'chat.completion.chunk',
    created: Number(payload.created ?? Math.floor(Date.now() / 1000)),
    model,
    choices: [
      {
        index: 0,
        delta: {
          role: 'assistant',
          content: message.content ?? '',
          ...(message.tool_calls ? { tool_calls: message.tool_calls } : {}),
        },
        finish_reason: choice.finish_reason ?? 'stop',
      },
    ],
    usage: payload.usage,
  }
  return `data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`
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
