export type ActiveTab =
  | 'login'
  | 'home'
  | 'flow'
  | 'endpoint'
  | 'connections'
  | 'combos'
  | 'analytics'
  | 'token-saver'
// Cache Analytics and Compression Analytics are sections of the Usage page
// (issue #200), not sidebar destinations. They keep their own paths so a
// section stays linkable and survives a reload.
  | 'usage-cache'
  | 'usage-compression'
  | 'cli-tools'
  | 'media-embedding'
  | 'media-image'
  | 'media-tts'
  | 'media-stt'
  | 'media-video'
  | 'media-systemone'
  | 'media-web'
  | 'proxy-pools'
  | 'proxy-ip'
  | 'database'
  | 'console-log'
  | 'terminal'
  | 'settings'
  | 'global-settings'
  | 'plans'
  | 'jailbreak'
  | 'pipe-models'
  | 'users'
  | 'projects'
  | 'keys' // legacy alias for the endpoint tab; see ROUTE_TO_TAB below
  | 'manage-models'
  | 'api-keys'
  | 'api-docs'
  | 'logs'
  | 'playground'

export const TAB_ROUTES: Record<ActiveTab, string> = {
  login: '/login',
  home: '/dashboard',
  flow: '/dashboard/flow',
  endpoint: '/dashboard/endpoint',
  connections: '/dashboard/providers',
  combos: '/dashboard/combos',
  analytics: '/dashboard/usage',
  'token-saver': '/dashboard/token-saver',
  'usage-cache': '/dashboard/usage/cache',
  'usage-compression': '/dashboard/usage/compression',
  'cli-tools': '/dashboard/cli-tools',
  'media-embedding': '/dashboard/media-providers/embedding',
  'media-image': '/dashboard/media-providers/image',
  'media-tts': '/dashboard/media-providers/tts',
  'media-stt': '/dashboard/media-providers/stt',
  'media-video': '/dashboard/media-providers/video',
  'media-systemone': '/dashboard/media-providers/systemone',
  'media-web': '/dashboard/media-providers/web',
  'proxy-pools': '/dashboard/proxy-pools',
  'proxy-ip': '/dashboard/proxy-ip',
  database: '/dashboard/database',
  'console-log': '/dashboard/console-log',
  terminal: '/dashboard/console-log',
  settings: '/dashboard/profile',
  'global-settings': '/dashboard/settings',
  plans: '/dashboard/plans',
  jailbreak: '/dashboard/jailbreak',
  'pipe-models': '/dashboard/pipe-models',
  users: '/dashboard/users',
  projects: '/dashboard/projects',
  // Legacy alias: keys are managed on the endpoint tab (issue #199), so both
  // tabs resolve to the same route rather than leaving one unreachable.
  keys: '/dashboard/endpoint',
  // Cheaprouter sidebar parity: Pipe Models, the standalone API Keys page,
  // the in-dashboard API reference, the request log view and the chat
  // playground.
  'manage-models': '/dashboard/manage-models',
  'api-keys': '/dashboard/api-keys',
  'api-docs': '/dashboard/api-reference',
  logs: '/dashboard/logs',
  playground: '/dashboard/playground',
}

const ROUTE_TO_TAB: Record<string, ActiveTab> = {
  '/login': 'login',

  // reseller & models studio
  '/dashboard/pipe-models': 'pipe-models',
  '/dashboard/curation': 'pipe-models',
  '/pipe-models': 'pipe-models',
  '/dashboard/limits': 'pipe-models',
  '/limits': 'pipe-models',

  // endpoint
  '/': 'analytics',
  '/dashboard': 'analytics',
  '/dashboard/endpoint': 'endpoint',
  '/endpoint': 'endpoint',

  // home redirects to Usage / analytics
  '/dashboard/home': 'analytics',
  '/home': 'analytics',

  // connections / providers
  '/dashboard/flow': 'flow',
  '/flow': 'flow',
  '/dashboard/providers': 'connections',
  '/dashboard/connections': 'connections',
  '/providers': 'connections',
  '/connections': 'connections',

  // combos
  '/dashboard/combos': 'combos',
  '/combos': 'combos',

  // usage / analytics
  '/dashboard/usage': 'analytics',
  '/dashboard/analytics': 'analytics',
  '/usage': 'analytics',
  '/analytics': 'analytics',

  // Cache + compression analytics, sections of the Usage page (issue #200).
  '/dashboard/usage/cache': 'usage-cache',
  '/dashboard/usage/compression': 'usage-compression',

  // The pre-move paths stay resolvable so an old bookmark or a tab left open
  // across the upgrade lands on the Usage section instead of the endpoint view
  // the substring fallback would otherwise pick.
  '/dashboard/cache': 'usage-cache',
  '/dashboard/analytics/compression': 'usage-compression',
  '/cache': 'usage-cache',
  '/analytics/compression': 'usage-compression',

  // token saver
  '/dashboard/token-saver': 'token-saver',
  '/token-saver': 'token-saver',

  // cli-tools
  '/dashboard/cli-tools': 'cli-tools',
  '/cli-tools': 'cli-tools',

  // The old key URLs now land on the standalone API Keys page (cheaprouter
  // sidebar parity); the page hosts the same ApiKeysTable the endpoint tab
  // renders inline.
  '/dashboard/keys': 'users',
  '/keys': 'users',

  // media providers
  '/dashboard/media-providers/embedding': 'media-embedding',
  '/media-providers/embedding': 'media-embedding',
  '/media/embedding': 'media-embedding',

  '/dashboard/media-providers/image': 'media-image',
  '/media-providers/image': 'media-image',
  '/media/image': 'media-image',

  '/dashboard/media-providers/tts': 'media-tts',
  '/media-providers/tts': 'media-tts',
  '/media/tts': 'media-tts',

  '/dashboard/media-providers/stt': 'media-stt',
  '/media-providers/stt': 'media-stt',
  '/media/stt': 'media-stt',

  '/dashboard/media-providers/video': 'media-video',
  '/media-providers/video': 'media-video',
  '/media/video': 'media-video',
  '/dashboard/media-providers/systemone': 'media-systemone',
  '/media-providers/systemone': 'media-systemone',
  '/media/systemone': 'media-systemone',
  '/dashboard/media-providers/web': 'media-web',
  '/dashboard/media-providers': 'media-web',
  '/media-providers/web': 'media-web',
  '/media/web': 'media-web',
  '/media': 'media-web',

  // proxy pools
  '/dashboard/proxy-pools': 'proxy-pools',
  '/proxy-pools': 'proxy-pools',
  '/dashboard/proxy-ip': 'proxy-ip',
  '/proxy-ip': 'proxy-ip',
  '/dashboard/settings': 'global-settings',
  '/settings': 'global-settings',
  '/dashboard/database': 'database',
  '/database': 'database',

  // console-log / terminal
  '/dashboard/console-log': 'console-log',
  '/dashboard/terminal': 'console-log',
  '/dashboard/console-logs': 'console-log',
  '/console-log': 'console-log',
  '/terminal': 'console-log',

  // logs: the request log view (cheaprouter sidebar parity)
  '/dashboard/logs': 'logs',
  '/logs': 'logs',

  // cheaprouter sidebar parity
  // cheaprouter parity: the reseller users page (Websites & Scopes).
  '/dashboard/users': 'users',
  '/dashboard/projects': 'projects',
  '/users': 'users',
  '/dashboard/manage-models': 'manage-models',
  '/manage-models': 'manage-models',
  '/dashboard/api-keys': 'users',
  '/api-keys': 'users',
  '/dashboard/api-reference': 'api-docs',
  '/dashboard/api-docs': 'api-docs',
  '/api-reference': 'api-docs',
  '/api-docs': 'api-docs',
  '/dashboard/playground': 'playground',
  '/playground': 'playground',

  // settings / profile
  '/dashboard/profile': 'settings',
  '/profile': 'settings',

  // plans: reusable policy templates the API keys inherit from (F-3)
  '/dashboard/plans': 'plans',
  '/plans': 'plans',
  '/dashboard/jailbreak': 'jailbreak',
  '/jailbreak': 'jailbreak',
}

// The Usage page's sections. Cache Analytics and Compression Analytics joined
// Overview and Details as sections (issue #200): they report on the same
// traffic as the Overview, and as top-level sidebar entries they read as
// separate products. Each section that owns a path gets its own tab, so the
// section is linkable and survives a reload.
export type UsageSection = 'overview' | 'cache' | 'compression' | 'details'

export const USAGE_SECTIONS: { value: UsageSection; label: string; icon: string }[] = [
  { value: 'overview', label: 'Overview', icon: 'bar_chart' },
  { value: 'cache', label: 'Cache Analytics', icon: 'cached' },
  { value: 'compression', label: 'Compression Analytics', icon: 'compress' },
  { value: 'details', label: 'Details', icon: 'receipt_long' },
]

// USAGE_SECTION_BY_VALUE is partial on purpose: Overview and Details share the
// 'analytics' tab, so the page owns their path and only the two moved sections
// need a tab of their own.
export const USAGE_SECTION_BY_VALUE: Partial<Record<UsageSection, ActiveTab>> = {
  cache: 'usage-cache',
  compression: 'usage-compression',
}

// USAGE_SECTION_BY_TAB is the reverse lookup, and is deliberately absent for
// 'analytics': one path serves both Overview and Details, so only the two moved
// sections can be recovered from a URL.
export const USAGE_SECTION_BY_TAB: Partial<Record<ActiveTab, UsageSection>> = {
  'usage-cache': 'cache',
  'usage-compression': 'compression',
}

export function pathToTab(pathname: string): ActiveTab {
  if (!pathname) return 'endpoint'
  const clean = pathname.trim().split('?')[0].split('#')[0]
  const normalized = (clean.replace(/\/+$/, '') || '/').toLowerCase()
  if (ROUTE_TO_TAB[normalized]) {
    return ROUTE_TO_TAB[normalized]
  }
  if (normalized.includes('login')) return 'login'
  if (normalized.includes('flow')) return 'flow'
  if (normalized.includes('home')) return 'home'
  if (normalized.includes('endpoint')) return 'endpoint'
  if (normalized.includes('embedding')) return 'media-embedding'
  if (normalized.includes('image')) return 'media-image'
  if (normalized.includes('tts')) return 'media-tts'
  if (normalized.includes('stt')) return 'media-stt'
  if (normalized.includes('video')) return 'media-video'
  if (normalized.includes('systemone')) return 'media-systemone'
  if (normalized.includes('media')) return 'media-web'
  if (normalized.includes('token-saver')) return 'token-saver'
  if (normalized.includes('cli-tools')) return 'cli-tools'
  if (normalized.includes('proxy-pools')) return 'proxy-pools'
  if (normalized.includes('proxy-ip')) return 'proxy-ip'
  if (normalized.includes('database')) return 'database'
  if (normalized.includes('console-log') || normalized.includes('terminal')) {
    return 'console-log'
  }
  if (normalized.includes('manage-models')) return 'manage-models'
  if (normalized.startsWith('/dashboard/users') || normalized.startsWith('/users')) return 'users'
  if (normalized.includes('api-keys')) return 'users'
  if (normalized.includes('api-reference') || normalized.includes('api-docs')) return 'api-docs'
  if (normalized.includes('playground')) return 'playground'
  if (normalized.includes('usage') || normalized.includes('analytics')) return 'analytics'
  if (normalized.includes('combos')) return 'combos'
  if (normalized.includes('providers') || normalized.includes('connections')) return 'connections'
  if (normalized.includes('logs')) return 'logs'
  if (normalized.includes('keys')) return 'users'
  if (normalized.includes('plans')) return 'plans'
  if (normalized.includes('profile') || normalized.includes('settings') || normalized.includes('appearance')) return 'settings'
  return 'analytics'
}

export function parseProviderId(pathname: string): string | null {
  if (!pathname) return null
  const clean = pathname.trim().split('?')[0].split('#')[0]
  const normalized = clean.replace(/\/+$/, '')
  const match = normalized.match(/^(?:\/dashboard)?\/providers\/([^/]+)$/)
  if (match) {
    const id = match[1].toLowerCase()
    if (id !== 'new' && id !== 'providers') {
      return match[1]
    }
  }
  return null
}

export function providerPath(providerId: string): string {
  return `/dashboard/providers/${encodeURIComponent(providerId)}`
}

export function parseUserId(pathname: string): string | null {
  if (!pathname) return null
  const clean = pathname.trim().split('?')[0].split('#')[0]
  const normalized = clean.replace(/\/+$/, '')
  const match = normalized.match(/^(?:\/dashboard)?\/users\/([^/]+)$/)
  if (match) {
    const id = match[1].toLowerCase()
    if (id !== 'new' && id !== 'users') {
      return decodeURIComponent(match[1])
    }
  }
  return null
}

export function userPath(userId: string): string {
  return `/dashboard/users/${encodeURIComponent(userId)}`
}

export interface MediaProviderRoute {
  kind: string
  providerId: string
}

export function parseMediaProvider(pathname: string): MediaProviderRoute | null {
  if (!pathname) return null
  const clean = pathname.trim().split('?')[0].split('#')[0]
  const normalized = clean.replace(/\/+$/, '')
  const match = normalized.match(/^(?:\/dashboard)?\/media-providers\/([^/]+)\/([^/]+)$/)
  if (match) {
    const kind = match[1]
    const providerId = match[2]
    if (kind !== 'combo') {
      return { kind, providerId }
    }
  }
  return null
}

export function mediaProviderPath(kind: string, providerId: string): string {
  return `/dashboard/media-providers/${encodeURIComponent(kind)}/${encodeURIComponent(providerId)}`
}
