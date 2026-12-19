import { describe, expect, it } from 'bun:test'
import { TAB_ROUTES } from './router'
import {
  ALWAYS_VISIBLE_NAV_IDS,
  DEFAULT_HIDDEN_NAV_IDS,
  NAV_CONTAINERS,
  NAV_PRESETS,
  DEFAULT_HIDDEN_NAV_ENTRIES,
  NAV_GROUPS,
  NAV_ORDER,
  activeNavPreset,
  arrangedNavGroups,
  dropNavEntry,
  isNavHidden,
  isNavLinkActive,
  moveNavEntry,
  navPresetHidden,
  normalizeHiddenNav,
  normalizeNavOrder,
  orderedNavGroups,
  setNavVisible,
  type NavEntry,
} from './nav'

const links: Extract<NavEntry, { kind: 'link' }>[] = NAV_GROUPS.flatMap((group) =>
  group.entries.flatMap((entry) => (entry.kind === 'accordion' ? entry.children : [entry]))
)

const groupIds = (groups = NAV_GROUPS): string[] =>
  groups.flatMap((group) =>
    group.entries.flatMap((entry) =>
      entry.kind === 'accordion' ? [entry.id, ...entry.children.map((child) => child.id)] : [entry.id]
    )
  )

const renderedIds = (hidden: unknown, order: unknown = []): string[] =>
  groupIds(orderedNavGroups(hidden, order))

const MEDIA_CHILD_IDS = NAV_GROUPS.flatMap((group) =>
  group.entries.flatMap((entry) => (entry.kind === 'accordion' ? entry.children.map((c) => c.id) : []))
)

describe('nav model', () => {
  it('addresses a route the router knows for every entry', () => {
    // The consumer check: an id with no route is an entry the sidebar would
    // render but the app could not open.
    for (const link of links) {
      expect(TAB_ROUTES[link.id as keyof typeof TAB_ROUTES]).toBeTruthy()
    }
  })

  it('uses every id exactly once', () => {
    expect(new Set(NAV_ORDER).size).toBe(NAV_ORDER.length)
    expect(NAV_ORDER.length).toBeGreaterThan(0)
  })

  it('hides only the defaults, and offers every row to the arrangement', () => {
    expect(DEFAULT_HIDDEN_NAV_ENTRIES.map((entry) => entry.id)).toEqual(['jailbreak'])
    for (const entry of DEFAULT_HIDDEN_NAV_ENTRIES) {
      expect(NAV_ORDER).toContain(entry.id)
      expect(ALWAYS_VISIBLE_NAV_IDS).not.toContain(entry.id)
    }
    // The arrangement reaches every row, the unhideable one included.
    const arranged = NAV_CONTAINERS.flatMap((container) => container.ids)
    expect(arranged.slice().sort()).toEqual(NAV_ORDER.slice().sort())
  })

  it('keeps the panel behind an entry it can never hide', () => {
    expect(ALWAYS_VISIBLE_NAV_IDS).toContain('settings')
    expect(renderedIds({ hidden: ['settings'] })).toContain('settings')
    expect(normalizeHiddenNav({ hidden: ['settings'] })).toEqual([])
    expect(setNavVisible([], 'settings', false)).toEqual([])
  })
})

describe('default visibility', () => {
  it('hides Persona until a list is saved', () => {
    expect([...DEFAULT_HIDDEN_NAV_IDS]).toEqual(['jailbreak'])
    for (const saved of [undefined, null, {}, 'jailbreak', { hidden: 'jailbreak' }]) {
      const ids = renderedIds(saved)
      expect(ids, JSON.stringify(saved)).not.toContain('jailbreak')
      // Limits Bank was never a default and must stay visible.
      expect(ids, JSON.stringify(saved)).toContain('pipe-models')
      expect(ids, JSON.stringify(saved)).toContain('settings')
    }
  })

  it('treats an explicit empty list as "show everything"', () => {
    expect(normalizeHiddenNav({ hidden: [] })).toEqual([])
    expect(renderedIds({ hidden: [] })).toEqual(NAV_ORDER)
  })

  it('blocks the default-hidden tab until the operator restores it', () => {
    expect(isNavHidden('jailbreak', undefined)).toBe(true)
    // Limits Bank is no longer a default: only a saved list hides it.
    expect(isNavHidden('pipe-models', undefined)).toBe(false)
    expect(isNavHidden('jailbreak', { hidden: ['jailbreak'] })).toBe(true)
  })
})

describe('visibility filtering', () => {
  it('removes only the hidden link', () => {
    const ids = renderedIds({ hidden: ['token-saver'] })
    expect(ids).not.toContain('token-saver')
    expect(ids).toContain('connections')
    expect(ids).toContain('media-video')
  })

  it('removes an accordion with its children', () => {
    const ids = renderedIds({ hidden: ['media-providers'] })
    expect(ids).not.toContain('media-providers')
    for (const child of MEDIA_CHILD_IDS) {
      expect(ids).not.toContain(child)
    }
  })

  it('drops an accordion whose children are all hidden', () => {
    const ids = renderedIds({ hidden: MEDIA_CHILD_IDS })
    expect(ids).not.toContain('media-providers')
    expect(ids).toContain('database')
  })

  it('keeps an accordion that still has one visible child', () => {
    const groups = orderedNavGroups(
      { hidden: MEDIA_CHILD_IDS.filter((id) => id !== 'media-video') },
      []
    )
    const accordion = groups
      .flatMap((group) => group.entries)
      .find((entry) => entry.kind === 'accordion')
    expect(accordion?.kind).toBe('accordion')
    expect(accordion?.kind === 'accordion' && accordion.children.map((c) => c.id)).toEqual(['media-video'])
  })

  it('ignores ids it cannot address and lower-cases the rest', () => {
    expect(normalizeHiddenNav({ hidden: ['PIPE-MODELS', 'not-an-entry', 7, 'pipe-models'] })).toEqual(['pipe-models'])
    expect(normalizeHiddenNav({ hidden: 'pipe-models' })).toEqual([...DEFAULT_HIDDEN_NAV_IDS])
    expect(renderedIds({ hidden: ['not-an-entry'] })).toEqual(NAV_ORDER)
  })
})

describe('stored hide list', () => {
  it('stores ids in render order', () => {
    const first = setNavVisible({ hidden: [] }, 'pipe-models', false)
    expect(first).toEqual(['pipe-models'])
    expect(setNavVisible(first, 'database', false)).toEqual(['pipe-models', 'database'])
    expect(setNavVisible(['pipe-models', 'database'], 'pipe-models', true)).toEqual(['database'])
  })

  it('starts from the defaults when nothing was saved', () => {
    expect(setNavVisible(undefined, 'pipe-models', true)).toEqual(['jailbreak'])
    // Hidden rows are stored in render order, and pipe-models comes before jailbreak.
    expect(setNavVisible(undefined, 'pipe-models', false)).toEqual(['pipe-models', 'jailbreak'])
  })

  it('survives a junk payload without losing a valid entry', () => {
    expect(setNavVisible({ hidden: ['pipe-models', 'bogus'] }, 'media-tts', false)).toEqual([
      'pipe-models',
      'media-tts',
    ])
  })
})

describe('route guard', () => {
  it('follows the aliases the sidebar keeps lit', () => {
    expect(isNavHidden('keys', { hidden: ['users'] })).toBe(true)
    expect(isNavHidden('api-keys', { hidden: ['users'] })).toBe(true)
    expect(isNavHidden('home', { hidden: ['analytics'] })).toBe(true)
    expect(isNavHidden('terminal', { hidden: ['console-log'] })).toBe(true)
    expect(isNavHidden('usage-cache', { hidden: ['analytics'] })).toBe(true)
    expect(isNavHidden('usage-compression', { hidden: ['analytics'] })).toBe(true)
  })

  it('treats a hidden accordion as hiding its children', () => {
    expect(isNavHidden('media-video', { hidden: ['media-providers'] })).toBe(true)
    expect(isNavHidden('media-video', { hidden: ['media-tts'] })).toBe(false)
  })

  it('never blocks the login page or an entry nobody hid', () => {
    expect(isNavHidden('login', { hidden: ['login'] })).toBe(false)
    expect(isNavHidden('pipe-models', { hidden: [] })).toBe(false)
    expect(isNavHidden('connections', undefined)).toBe(false)
  })
})

describe('active highlighting', () => {
  it('keeps the aliased entries lit', () => {
    expect(isNavLinkActive('api-keys', 'keys')).toBe(true)
    expect(isNavLinkActive('users', 'keys')).toBe(true)
    expect(isNavLinkActive('users', 'api-keys')).toBe(true)
    expect(isNavLinkActive('console-log', 'terminal')).toBe(true)
    expect(isNavLinkActive('analytics', 'usage-cache')).toBe(true)
    expect(isNavLinkActive('analytics', 'usage-compression')).toBe(true)
    expect(isNavLinkActive('analytics', 'home')).toBe(true)
    expect(isNavLinkActive('pipe-models', 'analytics')).toBe(false)
  })
})

describe('sidebar arrangement', () => {
  it('keeps only ids that address a row, in stored order', () => {
    expect(normalizeNavOrder({ order: ['pipe-models', 'pipe-models', 'not-an-entry', 'DATABASE', 7] })).toEqual([
      'pipe-models',
      'database',
    ])
    // A bare array is what the helpers hand back in, so it reads too.
    expect(normalizeNavOrder(['pipe-models'])).toEqual(['pipe-models'])
    expect(normalizeNavOrder(undefined)).toEqual([])
  })

  it('gives every container one complete list, whatever was stored', () => {
    for (const container of NAV_CONTAINERS) {
      expect(new Set(container.ids).size).toBe(container.ids.length)
    }
    // Every row is drawn exactly once, in some order, however the stored
    // arrangement was written.
    const drawn = groupIds(arrangedNavGroups({ order: ['pipe-models', 'combos'] }))
    expect(drawn.length).toBe(NAV_ORDER.length)
    for (const id of NAV_ORDER) expect(drawn).toContain(id)
  })

  it('draws the rows it was given, then the rest in declaration order', () => {
    // The top group renders first, then CheapProxy leads with the requested rows.
    const ids = groupIds(arrangedNavGroups({ order: ['analytics', 'combos'] }))
    expect(ids.slice(0, 3)).toEqual(['flow', 'connections', 'analytics'])
    expect(ids).toContain('cli-tools')
  })

  it('moves a row one place inside its own container', () => {
    // connections is the second row of the top group; a -1 move swaps it with
    // flow instead of crossing into another group.
    expect(moveNavEntry([], 'connections', -1).slice(0, 2)).toEqual(['connections', 'flow'])
    // Past an end: unchanged, which is what a disabled arrow relies on.
    expect(moveNavEntry([], 'combos', -1).slice(0, 2)).toEqual(['flow', 'connections'])
  })

  it('keeps an accordion whole and its children in their own container', () => {
    const moved = moveNavEntry([], 'playground', -1)
    const devtools = arrangedNavGroups(moved).find((group) => group.id === 'devtools')
    expect(devtools?.entries[2].id).toBe('playground')
    const system = arrangedNavGroups(moved).find((group) => group.id === 'system')
    expect(system?.entries[0].id).toBe('media-providers')
    expect(system?.entries[0].kind).toBe('accordion')
    const accordion = system?.entries[0]
    expect(accordion?.kind === 'accordion' && accordion.children.map((c) => c.id)).toEqual(
      MEDIA_CHILD_IDS
    )
    // A media child moves among its siblings, never out into the group.
    const afterMove = arrangedNavGroups(moveNavEntry([], 'media-tts', -1))
      .flatMap((group) => group.entries)
      .find((entry) => entry.kind === 'accordion')
    expect(afterMove?.kind === 'accordion' && afterMove.children.map((c) => c.id)).toEqual([
      'media-embedding',
      'media-tts',
      'media-image',
      'media-stt',
      'media-video',
      'media-systemone',
      'media-web',
    ])
  })

  it('refuses a drop into another container', () => {
    const flat = moveNavEntry([], 'connections', -1)
    expect(dropNavEntry(flat, 'media-tts', 'database', true)).toEqual(flat)
  })

  it('keeps the arrangement to one of every row', () => {
    const moved = moveNavEntry(moveNavEntry([], 'pipe-models', -1), 'media-tts', 1)
    expect(moved.length).toBe(NAV_ORDER.length)
    expect(new Set(moved).size).toBe(moved.length)
  })

  it('hides a row without losing the place it was moved to', () => {
    const order = moveNavEntry([], 'pipe-models', -1)
    const visible = renderedIds({ hidden: [] }, order)
    const slot = visible.indexOf('pipe-models')
    // The row keeps the slot it was moved into: what follows it on screen is
    // what follows it in the stored arrangement.
    expect(visible[slot + 1]).toBe(order[order.indexOf('pipe-models') + 1])
    // Hidden, the row leaves and its neighbours keep their own slots instead
    // of closing the gap.
    const hidden = renderedIds({ hidden: ['pipe-models'] }, order)
    expect(hidden).not.toContain('pipe-models')
    expect(hidden[slot]).toBe(order[order.indexOf('pipe-models') + 1])
  })
})

describe('sidebar presets', () => {
  it('offers the four sets, each one a valid hide list', () => {
    expect(NAV_PRESETS.map((preset) => preset.id)).toEqual([
      'default',
      'advanced',
      'simple',
      'super-lite',
    ])
    for (const preset of NAV_PRESETS) {
      const hidden = navPresetHidden(preset.id)
      // No preset may hide the page the panel lives on.
      expect(hidden).not.toContain('settings')
      expect(new Set(hidden).size).toBe(hidden.length)
      for (const id of hidden) expect(NAV_ORDER).toContain(id)
    }
  })

  it('starts from the build default and grows to everything', () => {
    expect(navPresetHidden('default').slice().sort()).toEqual([...DEFAULT_HIDDEN_NAV_IDS].sort())
    expect(navPresetHidden('advanced')).toEqual([])
    // Each step reveals more than the one before it.
    expect(navPresetHidden('simple').length).toBeGreaterThan(navPresetHidden('default').length)
    expect(navPresetHidden('super-lite').length).toBeGreaterThan(navPresetHidden('simple').length)
    expect(renderedIds({ hidden: navPresetHidden('super-lite') })).toEqual([
      'connections',
      'combos',
      'analytics',
      'settings',
    ])
  })

  it('reads back the preset a hide list equals, and custom otherwise', () => {
    for (const preset of NAV_PRESETS) {
      expect(activeNavPreset({ hidden: navPresetHidden(preset.id) })).toBe(preset.id)
    }
    expect(activeNavPreset(undefined)).toBe('default')
    expect(activeNavPreset({ hidden: ['pipe-models'] })).toBe('custom')
    expect(activeNavPreset({ hidden: ['pipe-models', 'database'] })).toBe('custom')
  })
})
