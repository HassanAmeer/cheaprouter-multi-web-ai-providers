import { describe, expect, test } from 'bun:test'
import {
  appendExampleHeaderJson,
  CUSTOM_HEADERS_PLACEHOLDER,
  formatCustomHeadersJson,
  parseCustomHeadersJson,
} from './customHeaders'

describe('customHeaders JSON helpers', () => {
  test('treats empty input as valid empty headers', () => {
    expect(parseCustomHeadersJson('')).toEqual({ headers: {}, error: null })
    expect(parseCustomHeadersJson('   \n  ')).toEqual({ headers: {}, error: null })
  })

  test('parses valid JSON object and coerces primitive values to strings', () => {
    const res = parseCustomHeadersJson('{"X-Api-Key": "secret", "X-Retry": 3, "X-Flag": true}')
    expect(res).toEqual({
      headers: {
        'X-Api-Key': 'secret',
        'X-Retry': '3',
        'X-Flag': 'true',
      },
      error: null,
    })
  })

  test('rejects invalid JSON, arrays, primitives, and nested object values', () => {
    expect(parseCustomHeadersJson('{bad json').error).toContain('valid JSON object')
    expect(parseCustomHeadersJson('["a"]').error).toContain('JSON object')
    expect(parseCustomHeadersJson('"hello"').error).toContain('JSON object')
    expect(parseCustomHeadersJson('{"X-Nested": {"a": 1}}').error).toContain('string, number, or boolean')
  })

  test('formats existing headers as pretty JSON and returns empty for empty map', () => {
    expect(formatCustomHeadersJson(undefined)).toBe('')
    expect(formatCustomHeadersJson({})).toBe('')
    expect(formatCustomHeadersJson({ 'X-Api-Key': 'abc' })).toBe('{\n  "X-Api-Key": "abc"\n}')
  })

  test('appendExampleHeaderJson seeds and appends unique example keys', () => {
    const first = appendExampleHeaderJson('')
    expect(JSON.parse(first)).toEqual({ 'X-Api-Key': 'value' })

    const second = appendExampleHeaderJson(first)
    expect(JSON.parse(second)).toEqual({
      'X-Api-Key': 'value',
      'X-Custom-Header': 'value',
    })

    // Does not overwrite invalid JSON
    expect(appendExampleHeaderJson('{invalid')).toBe('{invalid')
  })

  test('placeholder itself is valid JSON', () => {
    const res = parseCustomHeadersJson(CUSTOM_HEADERS_PLACEHOLDER)
    expect(res.error).toBeNull()
    expect(Object.keys(res.headers).length).toBeGreaterThan(0)
  })
})
