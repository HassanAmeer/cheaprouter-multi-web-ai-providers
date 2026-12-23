// Client for the main router's new `/panel/*` API (documented at
// /dashboard/api-reference). Every call uses `Authorization: Bearer <PROJECT_AUTH_KEY>`
// (stored as `gatewayProjectKey` in settings). Without a configured gateway the
// reseller site still works with its own SQLite database.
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

/** Configured when baseUrl and either projectKey (/panel/*) or websiteId+secret exist. */
export function gatewayConfigured(config = gatewayConfig()): boolean {
  return Boolean(config.baseUrl && (config.projectKey || (config.websiteId && config.secret)))
}

export interface GatewayResult<T> {
  ok: boolean
  data?: T
  error?: string
  status?: number
}

async function callPanel<T>(
  path: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string>; authOptional?: boolean } = {},
): Promise<GatewayResult<T>> {
  const config = gatewayConfig()
  if (!config.baseUrl) return { ok: false, error: 'Gateway base URL not configured' }
  if (!init.authOptional && !config.projectKey) {
    return { ok: false, error: 'Gateway project key not configured' }
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers ?? {}),
  }
  if (config.projectKey) {
    headers.Authorization = `Bearer ${config.projectKey}`
  }
  if (config.websiteId) headers['X-Website-Id'] = config.websiteId
  if (config.secret) headers['X-Api-Secret'] = config.secret

  try {
    const response = await fetch(`${config.baseUrl}${path}`, {
      method: init.method || 'GET',
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(10000),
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
      return { ok: false, error: message, status: response.status }
    }
    return { ok: true, data: data as T, status: response.status }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Gateway request failed' }
  }
}

/* -------------------------------------------------------------------------- */
/* Project & Public APIs                                                      */
/* -------------------------------------------------------------------------- */

/** GET /panel/project-detail?period=30d */
export async function panelProjectDetail(
  period: 'today' | '7d' | '30d' | '90d' | 'all' = '30d',
): Promise<GatewayResult<Record<string, unknown>>> {
  return callPanel(`/panel/project-detail?period=${encodeURIComponent(period)}`)
}

/** GET /panel/models (public; scoped to plan when Bearer key is present) */
export async function panelModels(): Promise<GatewayResult<unknown>> {
  return callPanel('/panel/models', { authOptional: true })
}

/* -------------------------------------------------------------------------- */
/* Plans & Coupons APIs                                                       */
/* -------------------------------------------------------------------------- */

/** GET /panel/plans */
export async function panelPlans(): Promise<GatewayResult<{ plans?: Array<Record<string, unknown>> } | Array<Record<string, unknown>>>> {
  return callPanel('/panel/plans', { authOptional: true })
}

/** POST /panel/create-plan */
export async function panelCreatePlan(payload: Record<string, unknown>): Promise<GatewayResult<Record<string, unknown>>> {
  return callPanel('/panel/create-plan', { method: 'POST', body: payload })
}

/** PUT /panel/edit-plan?planId={plan_id} */
export async function panelEditPlan(planId: string, payload: Record<string, unknown>): Promise<GatewayResult<Record<string, unknown>>> {
  return callPanel(`/panel/edit-plan?planId=${encodeURIComponent(planId)}`, {
    method: 'PUT',
    body: payload,
  })
}

/** DELETE /panel/delete-plan?planId={plan_id} */
export async function panelDeletePlan(planId: string): Promise<GatewayResult<Record<string, unknown>>> {
  return callPanel(`/panel/delete-plan?planId=${encodeURIComponent(planId)}`, {
    method: 'DELETE',
  })
}

/** POST /panel/plans/redeem-coupon?uid={user_id} */
export async function panelRedeemCoupon(userId: string, couponCode: string): Promise<GatewayResult<Record<string, unknown>>> {
  return callPanel(`/panel/plans/redeem-coupon?uid=${encodeURIComponent(userId)}`, {
    method: 'POST',
    body: { couponCode },
  })
}

/* -------------------------------------------------------------------------- */
/* Users APIs                                                                 */
/* -------------------------------------------------------------------------- */

/** GET /panel/users */
export async function panelListUsers(): Promise<GatewayResult<unknown>> {
  return callPanel('/panel/users')
}

/** GET /panel/user-detail?uid={user_id} */
export async function panelUserDetail(userId: string): Promise<GatewayResult<Record<string, unknown>>> {
  return callPanel(`/panel/user-detail?uid=${encodeURIComponent(userId)}`)
}

/** POST /panel/create-user */
export async function panelCreateUser(input: { name: string; email: string }): Promise<GatewayResult<{ user?: { id?: string }; id?: string; userId?: string }>> {
  return callPanel('/panel/create-user', { method: 'POST', body: input })
}

/** POST /panel/update-user */
export async function panelUpdateUser(payload: Record<string, unknown>): Promise<GatewayResult<Record<string, unknown>>> {
  return callPanel('/panel/update-user', { method: 'POST', body: payload })
}

/** POST /panel/ban-user */
export async function panelBanUser(userId: string, isBanned: boolean): Promise<GatewayResult<Record<string, unknown>>> {
  return callPanel('/panel/ban-user', { method: 'POST', body: { id: userId, isBanned } })
}

/** DELETE /panel/delete-user?uid={user_id} */
export async function panelDeleteUser(userId: string): Promise<GatewayResult<Record<string, unknown>>> {
  return callPanel(`/panel/delete-user?uid=${encodeURIComponent(userId)}`, { method: 'DELETE' })
}

/** PATCH /panel/assign-plan */
export async function panelAssignPlan(userId: string, planId: string): Promise<GatewayResult<unknown>> {
  return callPanel('/panel/assign-plan', {
    method: 'PATCH',
    body: { id: userId, planSetup: { planId } },
  })
}

/* -------------------------------------------------------------------------- */
/* Usage & Request Logs APIs                                                  */
/* -------------------------------------------------------------------------- */

/** GET /panel/planusage?uid={user_id} */
export async function panelPlanUsage(userId: string): Promise<GatewayResult<Record<string, unknown>>> {
  return callPanel(`/panel/planusage?uid=${encodeURIComponent(userId)}`)
}

/** GET /panel/usage/request-details?uid=&window=&limit=&offset= */
export async function panelRequestDetails(
  userId: string,
  opts: { window?: string; limit?: number; offset?: number } = {},
): Promise<GatewayResult<Record<string, unknown>>> {
  const qs = new URLSearchParams({
    uid: userId,
    window: opts.window || '30d',
    limit: String(opts.limit ?? 50),
    offset: String(opts.offset ?? 0),
  })
  return callPanel(`/panel/usage/request-details?${qs.toString()}`)
}

/* -------------------------------------------------------------------------- */
/* API Keys APIs                                                              */
/* -------------------------------------------------------------------------- */

/** GET /panel/api-key-list?uid={user_id} */
export async function panelListApiKeys(userId: string): Promise<GatewayResult<Array<Record<string, unknown>>>> {
  return callPanel(`/panel/api-key-list?uid=${encodeURIComponent(userId)}`)
}

/** POST /panel/create-api-key */
export async function panelCreateApiKey(input: {
  userId: string
  name: string
  expiresAt?: string | null
  isActive?: boolean
}): Promise<GatewayResult<{ key?: string; apiKey?: string; id?: string }>> {
  return callPanel('/panel/create-api-key', {
    method: 'POST',
    body: {
      userId: input.userId,
      name: input.name,
      isActive: input.isActive ?? true,
      ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
    },
  })
}

/* -------------------------------------------------------------------------- */
/* Custom Providers APIs                                                      */
/* -------------------------------------------------------------------------- */

/** GET /panel/get-custom-providers?uid={user_id} */
export async function panelGetCustomProviders(userId: string): Promise<GatewayResult<unknown>> {
  return callPanel(`/panel/get-custom-providers?uid=${encodeURIComponent(userId)}`)
}

/** POST /panel/add-custom-providers?uid={user_id} */
export async function panelAddCustomProvider(
  userId: string,
  payload: Record<string, unknown>,
): Promise<GatewayResult<Record<string, unknown>>> {
  return callPanel(`/panel/add-custom-providers?uid=${encodeURIComponent(userId)}`, {
    method: 'POST',
    body: payload,
  })
}

/** PUT /panel/update-custom-provider?uid={user_id}&connId={provider_conn_id} */
export async function panelUpdateCustomProvider(
  userId: string,
  connId: string,
  payload: Record<string, unknown>,
): Promise<GatewayResult<Record<string, unknown>>> {
  return callPanel(
    `/panel/update-custom-provider?uid=${encodeURIComponent(userId)}&connId=${encodeURIComponent(connId)}`,
    { method: 'PUT', body: { id: connId, ...payload } },
  )
}

/** DELETE /panel/delete-custom-provider?uid={user_id}&connId={provider_conn_id} */
export async function panelDeleteCustomProvider(
  userId: string,
  connId: string,
): Promise<GatewayResult<Record<string, unknown>>> {
  return callPanel(
    `/panel/delete-custom-provider?uid=${encodeURIComponent(userId)}&connId=${encodeURIComponent(connId)}`,
    { method: 'DELETE' },
  )
}

/* -------------------------------------------------------------------------- */
/* Backward-compatible wrappers (prefer /panel/* endpoints above)             */
/* -------------------------------------------------------------------------- */

export async function gatewaySyncUser(input: {
  email: string
  name: string
  plan?: string
  planTier?: string
  tokenBudget?: number
  rpmLimit?: number
}): Promise<GatewayResult<{ userId?: string; user?: { id?: string }; id?: string }>> {
  const res = await panelCreateUser({ name: input.name, email: input.email })
  if (res.ok) return res
  return callPanel('/api/external/users/sync', { method: 'POST', body: input })
}

export async function gatewayCreateKey(
  userId: string,
  name: string,
  _key?: string,
  _limits: { rateLimitRpm?: number; tokenQuota?: number } = {},
): Promise<GatewayResult<{ key?: string; apiKey?: string; id?: string }>> {
  return panelCreateApiKey({ userId, name, isActive: true })
}

export async function gatewayRevokeKey(
  userId: string,
  key: string,
): Promise<GatewayResult<{ id?: string; revoked?: boolean }>> {
  return callPanel(`/api/external/users/${encodeURIComponent(userId)}/keys/revoke`, {
    method: 'POST',
    body: { key },
  })
}

export async function gatewayAssignPlan(userId: string, planId: string): Promise<GatewayResult<unknown>> {
  return panelAssignPlan(userId, planId)
}

export async function gatewayQuota(userId: string): Promise<GatewayResult<unknown>> {
  return panelPlanUsage(userId)
}

export async function gatewayPlans(): Promise<GatewayResult<{ plans?: Array<Record<string, unknown>> }>> {
  const res = await panelPlans()
  if (!res.ok) return res as GatewayResult<{ plans?: Array<Record<string, unknown>> }>
  if (Array.isArray(res.data)) return { ok: true, data: { plans: res.data } }
  return { ok: true, data: res.data }
}

export async function gatewayModels(): Promise<
  GatewayResult<{ data?: Array<Record<string, unknown>>; models?: Array<Record<string, unknown>> }>
> {
  const res = await panelModels()
  if (res.ok) {
    const raw = res.data
    if (Array.isArray(raw)) return { ok: true, data: { data: raw } }
    if (raw && typeof raw === 'object') {
      return { ok: true, data: raw as { data?: Array<Record<string, unknown>>; models?: Array<Record<string, unknown>> } }
    }
  }
  return callPanel('/v1/models', { authOptional: true })
}
