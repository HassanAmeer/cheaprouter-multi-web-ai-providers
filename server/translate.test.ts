import { describe, expect, test } from 'bun:test'
import {
  anthropicToOpenAIRequest,
  createAnthropicStreamTranslator,
  openAIToAnthropicResponse,
} from './translate'

describe('anthropicToOpenAIRequest', () => {
  test('converts system, text messages and sampling params', () => {
    const out = anthropicToOpenAIRequest({
      model: 'claude-test',
      system: 'You are helpful.',
      max_tokens: 128,
      temperature: 0.5,
      stop_sequences: ['END'],
      messages: [
        { role: 'user', content: 'Hello' },
        { role: 'assistant', content: [{ type: 'text', text: 'Hi there' }] },
      ],
    })
    expect(out.model).toBe('claude-test')
    expect(out.max_tokens).toBe(128)
    expect(out.temperature).toBe(0.5)
    expect(out.stop).toEqual(['END'])
    const messages = out.messages as Array<Record<string, unknown>>
    expect(messages[0]).toEqual({ role: 'system', content: 'You are helpful.' })
    expect(messages[1]).toEqual({ role: 'user', content: 'Hello' })
    expect(messages[2]).toEqual({ role: 'assistant', content: 'Hi there' })
  })

  test('converts tool_use and tool_result blocks', () => {
    const out = anthropicToOpenAIRequest({
      model: 'm',
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'weather?' }] },
        {
          role: 'assistant',
          content: [{ type: 'tool_use', id: 'toolu_1', name: 'get_weather', input: { city: 'Lahore' } }],
        },
        {
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'sunny' }],
        },
      ],
      tools: [{ name: 'get_weather', description: 'Weather', input_schema: { type: 'object' } }],
      tool_choice: { type: 'tool', name: 'get_weather' },
    })
    const messages = out.messages as Array<Record<string, unknown>>
    const assistant = messages.find((m) => m.role === 'assistant')!
    expect(assistant.tool_calls).toEqual([
      {
        id: 'toolu_1',
        type: 'function',
        function: { name: 'get_weather', arguments: JSON.stringify({ city: 'Lahore' }) },
      },
    ])
    expect(messages.find((m) => m.role === 'tool')).toEqual({
      role: 'tool',
      tool_call_id: 'toolu_1',
      content: 'sunny',
    })
    expect(out.tool_choice).toEqual({ type: 'function', function: { name: 'get_weather' } })
  })

  test('converts base64 images to data URLs', () => {
    const out = anthropicToOpenAIRequest({
      model: 'm',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'what is this?' },
            { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
          ],
        },
      ],
    })
    const messages = out.messages as Array<Record<string, unknown>>
    expect(messages[0].content).toEqual([
      { type: 'text', text: 'what is this?' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
    ])
  })
})

describe('openAIToAnthropicResponse', () => {
  test('converts text completion', () => {
    const out = openAIToAnthropicResponse(
      {
        id: 'chatcmpl-1',
        model: 'gpt-x',
        choices: [{ message: { content: 'Hello!' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      },
      'fallback',
    )
    expect(out.type).toBe('message')
    expect(out.model).toBe('gpt-x')
    expect(out.content).toEqual([{ type: 'text', text: 'Hello!' }])
    expect(out.stop_reason).toBe('end_turn')
    expect(out.usage).toEqual({ input_tokens: 10, output_tokens: 5 })
  })

  test('converts tool calls and length stop', () => {
    const out = openAIToAnthropicResponse(
      {
        choices: [
          {
            message: {
              content: null,
              tool_calls: [{ id: 'call_1', function: { name: 'search', arguments: '{"q":"x"}' } }],
            },
            finish_reason: 'length',
          },
        ],
      },
      'm',
    )
    expect(out.stop_reason).toBe('max_tokens')
    expect(out.content).toEqual([{ type: 'tool_use', id: 'call_1', name: 'search', input: { q: 'x' } }])
  })

  test('converts error payloads', () => {
    const out = openAIToAnthropicResponse({ error: { message: 'bad key' } }, 'm')
    expect(out).toEqual({ type: 'error', error: { type: 'api_error', message: 'bad key' } })
  })
})

describe('createAnthropicStreamTranslator', () => {
  const chunk = (obj: unknown) => `data: ${JSON.stringify(obj)}\n\n`

  test('translates text stream into Anthropic events', () => {
    const t = createAnthropicStreamTranslator({ model: 'm', id: 'msg_1' })
    let out = ''
    out += t.push(chunk({ choices: [{ delta: { role: 'assistant', content: 'Hel' } }] }))
    out += t.push(chunk({ choices: [{ delta: { content: 'lo' } }] }))
    out += t.push(chunk({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { completion_tokens: 2 } }))
    out += t.push('data: [DONE]\n\n')
    out += t.end()

    expect(out).toContain('event: message_start')
    expect(out).toContain('"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}')
    expect(out).toContain('"type":"text_delta","text":"Hel"')
    expect(out).toContain('"type":"text_delta","text":"lo"')
    expect(out).toContain('"type":"content_block_stop","index":0')
    expect(out).toContain('"delta":{"stop_reason":"end_turn","stop_sequence":null}')
    expect(out).toContain('event: message_stop')
    // The final message_stop must be emitted exactly once.
    expect(out.match(/event: message_stop/g)?.length).toBe(1)
  })

  test('translates tool call deltas', () => {
    const t = createAnthropicStreamTranslator({ model: 'm' })
    let out = ''
    out += t.push(
      chunk({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'search' } }] } }] }),
    )
    out += t.push(chunk({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '{"q"' } }] } }] }))
    out += t.push(chunk({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: ':1}' } }] } }] }))
    out += t.push(chunk({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] }))
    out += t.end()

    expect(out).toContain('"content_block":{"type":"tool_use","id":"call_1","name":"search","input":{}}')
    expect(out).toContain('"partial_json":"{\\"q\\""')
    expect(out).toContain('"partial_json":":1}"')
    expect(out).toContain('"stop_reason":"tool_use"')
  })

  test('handles chunks split across reads', () => {
    const t = createAnthropicStreamTranslator({ model: 'm' })
    const full = chunk({ choices: [{ delta: { content: 'split' } }] })
    let out = t.push(full.slice(0, 15))
    expect(out).toBe('')
    out += t.push(full.slice(15))
    expect(out).toContain('"text_delta","text":"split"')
  })
})
