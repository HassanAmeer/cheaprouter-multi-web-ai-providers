// Client for the main router's per-website external API. Everything is
// optional: without a configured gateway the reseller site still works with
// its own database, and the dashboard says so instead of pretending.
import { getSetting } from './db'

export interface GatewayConfig {
  baseUrl: string
  websiteId: string
  secret: string
  projectKey: string
}

export function gatewayConfig(): GatewayConfig {
  return {
    baseUrl: String(getSetting('gatewayBaseUrl', '') || '').replace(/\/+$/, ''),
    websiteId: String(getSetting('gatewayWebsiteId', '') || ''),
    secret: String(getSetting('gatewaySecret', '') || ''),
    projectKey: String(getSetting('gatewayProjectKey', '') || ''),
  }
}

export function gatewayConfigured(config = gatewayConfig()): boolean {
  return Boolean(config.baseUrl && config.websiteId && config.secret)
}

interface GatewayResult<T> {
  ok: boolean
  data?: T
  error?: string
}

async function call<T>(
  path: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<GatewayResult<T>> {
  const config = gatewayConfig()
  if (!gatewayConfigured(config)) return { ok: false, error: 'Gateway not configured' }
  try {
    const response = await fetch(`${config.baseUrl}${path}`, {
      method: init.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        'X-Website-Id': config.websiteId,
        'X-Api-Secret': config.secret,
        ...(init.headers ?? {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(8000),
    })
    const text = await response.text()
    let data: unknown = null
    try {
      data = text ? JSON.parse(text) : null
    } catch {
      data = text
    }
    if (!response.ok) {
      const message =
        data && typeof data === 'object' && 'error' in data
          ? String((data as { error: unknown }).error)
          : `Gateway returned ${response.status}`
      return { ok: false, error: message }
    }
    return { ok: true, data: data as T }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Gateway request failed' }
  }
}

/** Create or update this website's user inside the main router project. */
export async function gatewaySyncUser(input: {
  email: string
  name: string
  plan?: string
  planTier?: string
  tokenBudget?: number
  rpmLimit?: number
}): Promise<GatewayResult<{ userId?: string; user?: { id?: string }; id?: string }>> {
  return call('/api/external/users/sync', { method: 'POST', body: input })
}

export async function gatewayCreateKey(
  userId: string,
  name: string,
  key?: string,
  limits: { rateLimitRpm?: number; tokenQuota?: number } = {},
): Promise<GatewayResult<{ key?: string; apiKey?: string; id?: string }>> {
  return call(`/api/external/users/${encodeURIComponent(userId)}/keys`, {
    method: 'POST',
    body: {
      name,
      ...(key ? { key } : {}),
      ...(limits.rateLimitRpm ? { rateLimitRpm: limits.rateLimitRpm } : {}),
      ...(limits.tokenQuota ? { tokenQuota: limits.tokenQuota } : {}),
    },
  })
}

/** Revoke a key on the main router so a local revoke/rotate really cuts access. */
export async function gatewayRevokeKey(
  userId: string,
  key: string,
): Promise<GatewayResult<{ id?: string; revoked?: boolean }>> {
  return call(`/api/external/users/${encodeURIComponent(userId)}/keys/revoke`, {
    method: 'POST',
    body: { key },
  })
}

export async function gatewayAssignPlan(
  userId: string,
  plan: string,
): Promise<GatewayResult<unknown>> {
  return call(`/api/external/users/${encodeURIComponent(userId)}/assign-plan`, {
    method: 'POST',
    body: { planId: plan },
  })
}

export async function gatewayQuota(userId: string): Promise<GatewayResult<unknown>> {
  return call(`/api/external/users/${encodeURIComponent(userId)}/quota`)
}

/** Plans configured for this project on the main router. */
export async function gatewayPlans(): Promise<
  GatewayResult<{ plans?: Array<Record<string, unknown>> }>
> {
  return call('/api/external/plans')
}

/** Live model list from the project gateway, used to import into this site. */
export async function gatewayModels(): Promise<GatewayResult<{ data?: Array<Record<string, unknown>>; models?: Array<Record<string, unknown>> }>> {
  const config = gatewayConfig()
  if (!config.baseUrl) return { ok: false, error: 'Gateway not configured' }
  if (!config.projectKey) {
    return { ok: false, error: 'Set a project API key to load models from the gateway' }
  }
  try {
    const response = await fetch(`${config.baseUrl}/v1/models`, {
      headers: { Authorization: `Bearer ${config.projectKey}` },
      signal: AbortSignal.timeout(8000),
    })
    if (response.ok) {
      return { ok: true, data: (await response.json()) as { data?: Array<Record<string, unknown>> } }
    }
    return { ok: false, error: `Gateway returned ${response.status} for /v1/models` }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Gateway request failed' }
  }
}
