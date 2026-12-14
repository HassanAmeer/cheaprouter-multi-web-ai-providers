import { describe, expect, test } from 'bun:test'
import { getIconPath, getProviderGlyph, getProviderStats, providerAuthTypes } from './types'
import { __setProviderCatalogForTest } from '../../lib/providers'
import type { ProviderConnection } from '../../api/client'

function conn(overrides: Partial<ProviderConnection> = {}): ProviderConnection {
  return {
    id: 'conn-1',
    provider: 'antigravity',
    authType: 'oauth',
    isActive: 1,
    testStatus: 'active',
    lastError: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  } as ProviderConnection
}

describe('providerAuthTypes', () => {
  test('counts a cookie connection rendered in the API key section', () => {
    // deepseek-web stores authType 'cookie' (its add modal derives it from the
    // catalog's webCookie category) while its card lives in the API Key
    // section, so a fixed ['apikey','api_key'] list matched nothing and the
    // tile read "No connections" beside a live connection.
    const types = providerAuthTypes({ authType: 'cookie', authModes: undefined }, ['apikey', 'api_key'])
    expect(types).toContain('cookie')

    const stats = getProviderStats(
      [conn({ provider: 'deepseek-web', authType: 'cookie', isActive: 1, testStatus: 'active' })],
      'deepseek-web',
      types
    )
    expect(stats.total).toBe(1)
    expect(stats.connected).toBe(1)
  })

  test('keeps the apikey and api_key spellings interchangeable', () => {
    expect(providerAuthTypes(undefined, ['apikey'])).toContain('api_key')
    expect(providerAuthTypes(undefined, ['api_key'])).toContain('apikey')
  })

  test('leaves a section list alone when the catalog declares nothing', () => {
    expect(providerAuthTypes(undefined, ['oauth'])).toEqual(['oauth'])
  })
})


describe('getProviderStats', () => {
  test('counts active connection as connected even when soft lastError is present', () => {
    const list = [
      conn({ id: 'c1', testStatus: 'active', lastError: 'Model mimo-v2.5-free is not supported' }),
      conn({ id: 'c2', testStatus: 'active', lastError: null }),
    ]
    const stats = getProviderStats(list, 'antigravity')
    expect(stats.connected).toBe(2)
    expect(stats.errorCount).toBe(0)
  })

  test('counts failed or error status in errorCount', () => {
    const list = [
      conn({ id: 'c1', testStatus: 'error', lastError: 'Invalid API key' }),
      conn({ id: 'c2', testStatus: 'failed', lastError: 'Network timeout' }),
      conn({ id: 'c3', testStatus: 'active', lastError: null }),
    ]
    const stats = getProviderStats(list, 'antigravity')
    expect(stats.connected).toBe(1)
    expect(stats.errorCount).toBe(2)
  })

  test('counts inactive connections correctly', () => {
    const list = [
      conn({ id: 'c1', isActive: 0, testStatus: 'active' }),
      conn({ id: 'c2', isActive: 0, testStatus: 'active' }),
    ]
    const stats = getProviderStats(list, 'antigravity')
    expect(stats.allDisabled).toBe(true)
    expect(stats.connected).toBe(0)
    expect(stats.errorCount).toBe(0)
  })
})

describe('getIconPath', () => {
  test('resolves a catalog alias to the id its artwork is filed under', () => {
    __setProviderCatalogForTest([
      { id: 'antigravity', name: 'Antigravity', category: 'oauth', alias: 'ag' },
    ])
    expect(getIconPath('ag')).toBe('/providers/antigravity.png')
    expect(getIconPath('antigravity')).toBe('/providers/antigravity.png')
  })

  test('borrows another provider mark for an id that shares its brand', () => {
    // zai-search is a Go registry entry with no upstream counterpart, so
    // /providers/zai-search.png 404s; it resolves to GLM's mark instead.
    expect(getIconPath('zai-search')).toBe('/providers/glm.png')
    // zcode is a real catalog id that shares Z.ai's mark. It resolves through
    // the alias too, which is why no second copy of glm.png is committed: a
    // duplicate would never be requested and would silently drift.
    expect(getIconPath('zcode')).toBe('/providers/glm.png')
  })

  test('returns empty path for compatible nodes and unknown ids so they render initials badges', () => {
    expect(getIconPath('openai-compatible-chat-100m')).toBe('')
    expect(getIconPath('openai-compatible-chat-100m', 'responses')).toBe('')
    expect(getIconPath('openai-compatible-responses-x', 'responses')).toBe('')
    expect(getIconPath('anthropic-compatible-x')).toBe('')
    expect(getIconPath('google-gemini-x')).toBe('')
    expect(getIconPath('custom-embedding-x')).toBe('')
    expect(getIconPath('my-reverse-proxy')).toBe('')
    expect(getIconPath(undefined)).toBe('')
  })
})

describe('getProviderGlyph', () => {
  test('uses explicit name when provided for custom providers', () => {
    expect(getProviderGlyph('openai-compatible-chat-100m', '100m')).toEqual({
      name: '100m',
      color: '#6B7280',
      initials: '10',
    })
  })

  test('strips custom node prefixes when name is omitted', () => {
    expect(getProviderGlyph('openai-compatible-chat-100m')).toEqual({
      name: '100m',
      color: '#6B7280',
      initials: '10',
    })
    expect(getProviderGlyph('openai-compatible-responses-my-proxy').initials).toBe('MP')
    expect(getProviderGlyph('anthropic-compatible-claude-relay').initials).toBe('CR')
    expect(getProviderGlyph('custom-embedding-bge').initials).toBe('BG')
    expect(getProviderGlyph('google-gemini-custom').initials).toBe('CU')
  })

  test('falls back to catalog entry or Custom when id is absent', () => {
    __setProviderCatalogForTest([
      { id: 'dahl-inference', name: 'Dahl Inference', category: 'apikey', color: '#123456' },
    ])
    expect(getProviderGlyph('dahl-inference')).toEqual({
      name: 'Dahl Inference',
      color: '#123456',
      initials: 'DI',
    })
    expect(getProviderGlyph(undefined)).toEqual({
      name: 'Custom',
      color: '#6B7280',
      initials: 'CU',
    })
  })
})
