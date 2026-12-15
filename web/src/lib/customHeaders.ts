export const CUSTOM_HEADERS_PLACEHOLDER = `{
  "X-Api-Key": "your-api-key",
  "X-Custom-Header": "value"
}`

export interface ParsedCustomHeadersResult {
  headers: Record<string, string>
  error: string | null
}

/**
 * Parses a JSON object string into a flat HTTP header map.
 * Empty input is valid (returns an empty map) because custom headers are optional.
 */
export function parseCustomHeadersJson(raw: string): ParsedCustomHeadersResult {
  const trimmed = raw.trim()
  if (!trimmed) {
    return { headers: {}, error: null }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return {
      headers: {},
      error: 'Enter a valid JSON object (e.g. {"X-Api-Key": "value"}).',
    }
  }

  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      headers: {},
      error: 'Custom headers must be a JSON object of key-value pairs.',
    }
  }

  const headers: Record<string, string> = {}
  for (const [rawKey, val] of Object.entries(parsed as Record<string, unknown>)) {
    const key = rawKey.trim()
    if (!key) continue
    if (val !== null && typeof val === 'object') {
      return {
        headers: {},
        error: `Header "${key}" value must be a string, number, or boolean.`,
      }
    }
    headers[key] = val == null ? '' : String(val)
  }

  return { headers, error: null }
}

/**
 * Formats a header map as pretty-printed JSON for editing, or empty string when empty.
 */
export function formatCustomHeadersJson(headers?: Record<string, string>): string {
  if (!headers || Object.keys(headers).length === 0) return ''
  return JSON.stringify(headers, null, 2)
}

/**
 * Inserts a sample header entry into the existing JSON object without overwriting invalid user input.
 */
export function appendExampleHeaderJson(raw: string): string {
  if (!raw.trim()) {
    return JSON.stringify({ 'X-Api-Key': 'value' }, null, 2)
  }
  const { headers, error } = parseCustomHeadersJson(raw)
  if (error) return raw

  const next: Record<string, string> = { ...headers }
  if (!('X-Api-Key' in next)) {
    next['X-Api-Key'] = 'value'
  } else if (!('X-Custom-Header' in next)) {
    next['X-Custom-Header'] = 'value'
  } else {
    let idx = 2
    while (`X-Custom-Header-${idx}` in next) idx += 1
    next[`X-Custom-Header-${idx}`] = 'value'
  }

  return JSON.stringify(next, null, 2)
}
