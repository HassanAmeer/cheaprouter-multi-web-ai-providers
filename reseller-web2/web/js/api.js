// Thin JSON client for the reseller-web2 API. Cookies are the dashboard session.
export class ApiError extends Error {
  constructor(message, status, data) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.data = data
  }
}

async function request(path, { method = 'GET', body, headers = {} } = {}) {
  const init = {
    method,
    credentials: 'same-origin',
    headers: { ...headers },
  }
  if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(body)
  }
  let response
  try {
    response = await fetch(path, init)
  } catch {
    throw new ApiError('Network error. Is the server running?', 0, null)
  }
  const text = await response.text()
  let data = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
  }
  if (!response.ok) {
    const message =
      data && typeof data === 'object' && data.error
        ? String(data.error)
        : `Request failed (${response.status})`
    throw new ApiError(message, response.status, data)
  }
  return data
}

const qs = (params) => {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params || {})) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}

export const api = {
  health: () => request('/api/health'),
  site: () => request('/api/public/site'),
  plans: () => request('/api/public/plans'),
  models: () => request('/api/public/models'),
  contact: (body) => request('/api/public/contact', { method: 'POST', body }),

  register: (body) => request('/api/auth/register', { method: 'POST', body }),
  login: (body) => request('/api/auth/login', { method: 'POST', body }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  me: () => request('/api/auth/me'),

  overview: () => request('/api/user/overview'),
  keys: () => request('/api/user/keys'),
  createKey: (name) => request('/api/user/keys', { method: 'POST', body: { name } }),
  rotateKey: (id) => request(`/api/user/keys/${encodeURIComponent(id)}/rotate`, { method: 'POST' }),
  revealKey: (id) => request(`/api/user/keys/${encodeURIComponent(id)}/reveal`),
  updateKey: (id, body) => request(`/api/user/keys/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  deleteKey: (id) => request(`/api/user/keys/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  providers: () => request('/api/user/providers'),
  createProvider: (body) => request('/api/user/providers', { method: 'POST', body }),
  updateProvider: (id, body) => request(`/api/user/providers/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  deleteProvider: (id) => request(`/api/user/providers/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  usage: (days = 30, limit = 25, offset = 0) => request(`/api/user/usage${qs({ days, limit, offset })}`),
  userPlans: () => request('/api/user/plans'),
  requestPlan: (body) => request('/api/user/plan-request', { method: 'POST', body }),
  profile: () => request('/api/user/profile'),
  updateProfile: (body) => request('/api/user/profile', { method: 'PUT', body }),
  project: () => request('/api/user/project'),

  admin: {
    overview: () => request('/api/admin/overview'),
    users: (params) => request(`/api/admin/users${qs(params)}`),
    updateUser: (id, body) => request(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
    disableUser: (id) => request(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    plans: () => request('/api/admin/plans'),
    createPlan: (body) => request('/api/admin/plans', { method: 'POST', body }),
    updatePlan: (id, body) => request(`/api/admin/plans/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
    deletePlan: (id) => request(`/api/admin/plans/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    models: () => request('/api/admin/models'),
    createModel: (body) => request('/api/admin/models', { method: 'POST', body }),
    updateModel: (id, body) => request(`/api/admin/models/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
    deleteModel: (id) => request(`/api/admin/models/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    importModels: () => request('/api/admin/models/import-gateway', { method: 'POST' }),
    requests: (status) => request(`/api/admin/requests${qs({ status })}`),
    updateRequest: (id, status) => request(`/api/admin/requests/${encodeURIComponent(id)}`, { method: 'PATCH', body: { status } }),
    deleteRequest: (id) => request(`/api/admin/requests/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    providers: () => request('/api/admin/providers'),
    usage: (days = 30) => request(`/api/admin/usage${qs({ days })}`),
    settings: () => request('/api/admin/settings'),
    saveSettings: (body) => request('/api/admin/settings', { method: 'PUT', body }),
    rotateWebhook: () => request('/api/admin/settings/rotate-webhook', { method: 'POST' }),
  },

  // New `/panel/*` Gateway Proxy APIs (from /dashboard/api-reference)
  panel: {
    projectDetail: (period = '30d') => request(`/api/panel/project-detail${qs({ period })}`),
    models: () => request('/api/panel/models'),
    plans: () => request('/api/panel/plans'),

    planUsage: () => request('/api/panel/me/planusage'),
    requestDetails: (params = {}) => request(`/api/panel/me/requests${qs(params)}`),
    keys: () => request('/api/panel/me/keys'),
    createKey: (body) => request('/api/panel/me/keys', { method: 'POST', body }),
    providers: () => request('/api/panel/me/providers'),
    addProvider: (body) => request('/api/panel/me/providers', { method: 'POST', body }),
    updateProvider: (connId, body) =>
      request(`/api/panel/me/providers/${encodeURIComponent(connId)}`, { method: 'PUT', body }),
    deleteProvider: (connId) =>
      request(`/api/panel/me/providers/${encodeURIComponent(connId)}`, { method: 'DELETE' }),
    redeemCoupon: (couponCode) =>
      request('/api/panel/me/redeem-coupon', { method: 'POST', body: { couponCode } }),

    admin: {
      users: () => request('/api/panel/admin/users'),
      userDetail: (uid) => request(`/api/panel/admin/users/${encodeURIComponent(uid)}`),
      createUser: (body) => request('/api/panel/admin/users', { method: 'POST', body }),
      updateUser: (body) => request('/api/panel/admin/users/update', { method: 'POST', body }),
      banUser: (id, isBanned) =>
        request('/api/panel/admin/users/ban', { method: 'POST', body: { id, isBanned } }),
      deleteUser: (uid) =>
        request(`/api/panel/admin/users/${encodeURIComponent(uid)}`, { method: 'DELETE' }),
      assignPlan: (id, planId) =>
        request('/api/panel/admin/users/assign-plan', { method: 'PATCH', body: { id, planId } }),
      createPlan: (body) => request('/api/panel/admin/plans', { method: 'POST', body }),
      editPlan: (planId, body) =>
        request(`/api/panel/admin/plans/${encodeURIComponent(planId)}`, { method: 'PUT', body }),
      deletePlan: (planId) =>
        request(`/api/panel/admin/plans/${encodeURIComponent(planId)}`, { method: 'DELETE' }),
    },
  },
}
