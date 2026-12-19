import { describe, expect, it } from 'bun:test'
import {
  addSession,
  corsHeaders,
  legacySessions,
  normalizeSessions,
  parseAllowedOrigins,
  parseCookie,
  removeSession,
  resolveCorsOrigin,
  secretsMatch,
} from './security'

describe('parseCookie', () => {
  it('reads a named cookie and decodes it', () => {
    expect(parseCookie('a=1; fr_session=sess%2Dabc; b=2', 'fr_session')).toBe('sess-abc')
  })

  it('returns empty for missing or malformed cookies', () => {
    expect(parseCookie('', 'fr_session')).toBe('')
    expect(parseCookie('a=1; b', 'fr_session')).toBe('')
    expect(parseCookie('a=1', 'fr_session')).toBe('')
  })
})

describe('sessions', () => {
  const now = 1_000_000

  it('drops expired and malformed entries and de-duplicates tokens', () => {
    const out = normalizeSessions(
      [
        { token: 'a', expiresAt: now + 10 },
        { token: 'a', expiresAt: now + 20 },
        { token: 'b', expiresAt: now - 1 },
        { token: '', expiresAt: now + 5 },
        null,
      ],
      now,
    )
    expect(out).toEqual([{ token: 'a', expiresAt: now + 20, createdAt: 0 }])
  })

  it('migrates the legacy single-session object', () => {
    expect(legacySessions({ token: 'old', expiresAt: now + 5 }, now)).toEqual([
      { token: 'old', expiresAt: now + 5, createdAt: 0 },
    ])
    expect(legacySessions({ token: 'old', expiresAt: now - 5 }, now)).toEqual([])
  })

  it('adds, replaces and caps sessions', () => {
    const one = addSession([], { token: 'a', expiresAt: now + 1, createdAt: now })
    const two = addSession(one, { token: 'b', expiresAt: now + 2, createdAt: now })
    expect(two.map((s) => s.token)).toEqual(['a', 'b'])
    const replaced = addSession(two, { token: 'a', expiresAt: now + 3, createdAt: now })
    expect(replaced.map((s) => [s.token, s.expiresAt])).toEqual([
      ['b', now + 2],
      ['a', now + 3],
    ])
    const capped = addSession(replaced, { token: 'c', expiresAt: now + 4, createdAt: now }, 2)
    expect(capped.map((s) => s.token)).toEqual(['a', 'c'])
  })

  it('removes only the requested token', () => {
    const sessions = [
      { token: 'a', expiresAt: now + 1, createdAt: now },
      { token: 'b', expiresAt: now + 2, createdAt: now },
    ]
    expect(removeSession(sessions, 'a').map((s) => s.token)).toEqual(['b'])
    expect(removeSession(sessions, '')).toHaveLength(2)
  })
})

describe('CORS allowlist', () => {
  it('parses arrays and comma-separated values', () => {
    expect(parseAllowedOrigins('https://a.com, https://b.com/')).toEqual(['https://a.com', 'https://b.com'])
    expect(parseAllowedOrigins(['https://a.com', 'https://a.com', ''])).toEqual(['https://a.com'])
    expect(parseAllowedOrigins(null)).toEqual([])
  })

  it('allows exact and wildcard origins only', () => {
    const allowed = ['https://app.example.com', 'https://*.mysite.com']
    expect(resolveCorsOrigin('https://app.example.com', allowed)).toBe('https://app.example.com')
    expect(resolveCorsOrigin('https://shop.mysite.com', allowed)).toBe('https://shop.mysite.com')
    expect(resolveCorsOrigin('https://evil.com', allowed)).toBeNull()
    expect(resolveCorsOrigin('', allowed)).toBeNull()
    expect(resolveCorsOrigin('https://evil.com', [])).toBeNull()
  })

  it('returns a wildcard only when explicitly configured', () => {
    expect(resolveCorsOrigin('https://anything.com', ['*'])).toBe('*')
  })

  it('emits no CORS headers without a resolved origin', () => {
    expect(corsHeaders(null)).toEqual({})
    expect(corsHeaders('https://a.com')['Access-Control-Allow-Origin']).toBe('https://a.com')
    const headers = corsHeaders('https://a.com')
    expect(headers['Access-Control-Allow-Headers']).toContain('X-Provider-Id')
    expect(headers['Access-Control-Allow-Headers']).toContain('X-Project-Id')
  })
})

describe('secretsMatch', () => {
  it('matches equal non-empty secrets', () => {
    expect(secretsMatch('abc123', 'abc123')).toBe(true)
  })

  it('rejects empty, shorter and different secrets', () => {
    expect(secretsMatch('', '')).toBe(false)
    expect(secretsMatch('', 'abc')).toBe(false)
    expect(secretsMatch('abc', 'abcd')).toBe(false)
    expect(secretsMatch('abc', 'abd')).toBe(false)
  })
})
