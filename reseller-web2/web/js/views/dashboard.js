// User dashboard: overview, API keys, custom providers, usage, plan, profile, docs.
import { api } from '../api.js'
import {
  esc,
  icon,
  toast,
  openModal,
  confirmDialog,
  formatNumber,
  compactNumber,
  formatMoney,
  formatDate,
  timeAgo,
  copyText,
  barChart,
  emptyState,
  statusBadge,
  skeletonRows,
  badge,
} from '../ui.js'

function statCard(label, value, sub, iconName) {
  return `<div class="card stat-card"><div class="row-between"><div><div class="stat-label">${esc(label)}</div><div class="stat-value">${esc(value)}</div><div class="stat-sub">${esc(sub || '')}</div></div><div class="stat-icon">${icon(iconName, 17)}</div></div></div>`
}

function showKeyOnce(key, title = 'API key') {
  const modal = openModal({
    title,
    body: `<div class="alert alert-warn mb-2">${icon('alert', 16)} <span>This key is shown in full only once. Store it safely.</span></div>
      <div class="copy-field"><code>${esc(key)}</code><button type="button" class="btn btn-outline btn-sm" data-copy-key>${icon('copy', 13)} Copy</button></div>`,
    footer: `<button type="button" class="btn btn-primary" data-modal-close>I saved it</button>`,
  })
  modal.el.querySelector('[data-copy-key]').addEventListener('click', () => copyText(key, 'API key copied'))
}

function quotaTone(percent) {
  return percent >= 90 ? 'danger' : percent >= 70 ? 'warn' : ''
}

export async function overview(root, ctx) {
  const data = await api.overview()
  const quota = data.quota || {}
  const user = data.user || {}
  const plan = data.plan
  const gatewayReady = ctx.state.site?.gatewayConfigured
  root.innerHTML = `
    <div class="page-head">
      <div>
        <h2>Welcome back, ${esc((user.name || 'there').split(' ')[0])} 👋</h2>
        <p>Here is what is happening with your API this month.</p>
      </div>
      <div class="row">
        <a class="btn btn-outline" href="/dashboard/docs" data-link>${icon('book', 14)} API docs</a>
        <a class="btn btn-primary" href="/dashboard/keys" data-link>${icon('plus', 14)} New API key</a>
      </div>
    </div>
    ${gatewayReady === false ? `<div class="alert alert-warn mb-3">${icon('alert', 16)} <span>This website is not linked to a router project yet. An admin can set the gateway URL and project id in Admin → Settings. Local accounts and keys still work.</span></div>` : ''}
    <div class="grid grid-4 mb-3">
      ${statCard('Requests', formatNumber(data.usage.requests), 'this month', 'activity')}
      ${statCard('Tokens', compactNumber(data.usage.tokens), 'this month', 'layers')}
      ${statCard('Active keys', String(data.keyCount), 'API access', 'key')}
      ${statCard('Providers', String(data.providerCount), 'custom connections', 'server')}
    </div>
    <div class="grid grid-2 mb-3" style="grid-template-columns:1.15fr .85fr">
      <div class="card">
        <div class="row-between mb-2"><strong>Requests · last 14 days</strong><span class="badge badge-muted">${formatNumber(data.usage.requests)} total</span></div>
        ${barChart(data.series, 'requests')}
      </div>
      <div class="card card-red">
        <div class="row-between mb-1"><span class="stat-label">Current plan</span>${plan ? `<span class="plan-chip">${icon('plan', 12)} ${esc(plan.name)}</span>` : badge('No plan', 'muted')}</div>
        <div class="row-between mt-2 mb-1"><strong style="font-size:20px">${compactNumber(quota.used)} <span class="muted small">/ ${quota.limit ? compactNumber(quota.limit) : '∞'} tokens</span></strong><span class="small muted">${quota.percent || 0}%</span></div>
        <div class="progress ${quotaTone(quota.percent || 0)}"><span style="width:${Math.min(quota.percent || 0, 100)}%"></span></div>
        <div class="grid grid-2 mt-3" style="gap:10px">
          <div class="kv" style="display:block;border:0;padding:0"><span class="tiny muted" style="display:block">RPM limit</span><strong>${quota.rpm || 0} req/min</strong></div>
          <div class="kv" style="display:block;border:0;padding:0"><span class="tiny muted" style="display:block">Remaining</span><strong>${compactNumber(quota.remaining)} tokens</strong></div>
        </div>
        <a class="btn btn-outline btn-sm mt-3" href="/dashboard/plan" data-link>Manage plan ${icon('arrowRight', 13)}</a>
      </div>
    </div>
    <div class="grid grid-2 mb-3">
      <div class="card card-pad-0">
        <div class="row-between" style="padding:16px 18px 10px"><strong>Top models</strong><a class="small" href="/dashboard/usage" data-link>View usage</a></div>
        ${data.topModels.length ? `<div style="padding:0 18px 14px">${data.topModels.map((model) => `<div class="model-row"><span class="grow truncate">${esc(model.model)}</span><span class="small muted">${compactNumber(model.tokens)} tokens</span></div>`).join('')}</div>` : emptyState('No model usage yet', 'chart')}
      </div>
      <div class="card card-pad-0">
        <div class="row-between" style="padding:16px 18px 10px"><strong>Recent requests</strong><a class="small" href="/dashboard/usage" data-link>All logs</a></div>
        ${data.recent.length ? `<div class="table-wrap"><table class="table"><tbody>${data.recent.map((event) => `<tr><td><strong>${esc(event.model || 'unknown')}</strong><div class="tiny faint">${esc(event.provider || '')}</div></td><td class="right small">${compactNumber(event.total_tokens)} tok</td><td class="right tiny faint nowrap">${timeAgo(event.created_at)}</td></tr>`).join('')}</tbody></table></div>` : emptyState('No requests recorded yet', 'activity')}
      </div>
    </div>
    <div class="card">
      <div class="row-between mb-2"><strong>Quick start</strong><span class="badge badge-red">${icon('zap', 12)} Gateway</span></div>
      <div class="endpoint"><span class="method method-post">POST</span><span>${esc((ctx.state.site?.gatewayConfigured ? '' : '') + 'https://your-gateway/v1/chat/completions')}</span></div>
      <p class="small muted" style="margin:0">Create a key, then call any model through the project API link shown in API Docs.</p>
    </div>`
}

export async function keys(root, ctx) {
  const refresh = () => keys(root, ctx)
  const data = await api.keys()
  root.innerHTML = `
    <div class="page-head">
      <div><h2>API Keys</h2><p>Create, reveal, rotate or revoke the keys your users call the gateway with.</p></div>
      <button class="btn btn-primary" data-create>${icon('plus', 14)} Create key</button>
    </div>
    <div class="alert alert-info mb-3">${icon('info', 16)} <span>Keys are stored encrypted at rest. A full key is shown only when it is created or rotated. ${data.activeCount} of ${data.maxKeys} active on your plan.</span></div>
    <div class="card card-pad-0">
      ${data.keys.length ? `<div class="table-wrap"><table class="table">
        <thead><tr><th>Name</th><th>Key</th><th>Status</th><th>Requests</th><th>Tokens</th><th>Last used</th><th class="right">Actions</th></tr></thead>
        <tbody>${data.keys.map((key) => `<tr>
          <td><strong>${esc(key.name)}</strong><div class="tiny faint">${formatDate(key.createdAt)}</div></td>
          <td><code class="tiny">${esc(key.masked)}</code></td>
          <td>${statusBadge(key.status)}</td>
          <td>${formatNumber(key.requests)}</td>
          <td>${compactNumber(key.tokens)}</td>
          <td class="tiny">${timeAgo(key.lastUsedAt)}</td>
          <td><div class="actions">
            <button class="btn btn-ghost btn-sm" data-action="reveal" data-id="${esc(key.id)}" title="Reveal key">${icon('eye', 13)}</button>
            <button class="btn btn-ghost btn-sm" data-action="rotate" data-id="${esc(key.id)}" title="Rotate key">${icon('refresh', 13)}</button>
            <button class="btn btn-ghost btn-sm" data-action="toggle" data-id="${esc(key.id)}" data-status="${esc(key.status)}" title="${key.status === 'active' ? 'Revoke' : 'Re-enable'}">${icon(key.status === 'active' ? 'lock' : 'check', 13)}</button>
            <button class="btn btn-ghost btn-sm" data-action="delete" data-id="${esc(key.id)}" title="Delete key">${icon('trash', 13)}</button>
          </div></td>
        </tr>`).join('')}</tbody>
      </table></div>` : emptyState('No API keys yet. Create your first key.', 'key')}
    </div>`

  root.querySelector('[data-create]')?.addEventListener('click', () => {
    const modal = openModal({
      title: 'Create API key',
      body: `<div class="field"><label for="key-name">Key name</label><input id="key-name" class="input" placeholder="Production" maxlength="60" /></div>`,
      footer: `<button type="button" class="btn btn-ghost" data-modal-close>Cancel</button><button type="button" class="btn btn-primary" data-save>Create key</button>`,
    })
    modal.el.querySelector('[data-save]').addEventListener('click', async () => {
      const name = modal.el.querySelector('#key-name').value.trim() || 'API key'
      const button = modal.el.querySelector('[data-save]')
      button.disabled = true
      try {
        const created = await api.createKey(name)
        modal.close()
        showKeyOnce(created.key, 'New API key')
        toast('API key created', 'success')
        await refresh()
      } catch (error) {
        button.disabled = false
        toast(error.message, 'error')
      }
    })
  })

  root.querySelectorAll('[data-action]').forEach((button) => {
    button.addEventListener('click', async () => {
      const id = button.dataset.id
      const action = button.dataset.action
      if (action === 'reveal') {
        try {
          const result = await api.revealKey(id)
          showKeyOnce(result.key, 'API key')
        } catch (error) {
          toast(error.message, 'error')
        }
        return
      }
      if (action === 'rotate') {
        const ok = await confirmDialog({ title: 'Rotate key?', message: 'The old key stops working immediately. Copy the new key when it is shown.', confirmLabel: 'Rotate key' })
        if (!ok) return
        try {
          const result = await api.rotateKey(id)
          showKeyOnce(result.key, 'Rotated API key')
          toast('API key rotated', 'success')
          await refresh()
        } catch (error) {
          toast(error.message, 'error')
        }
        return
      }
      if (action === 'toggle') {
        const revoking = button.dataset.status === 'active'
        const ok = await confirmDialog({ title: revoking ? 'Revoke key?' : 'Re-enable key?', message: revoking ? 'Clients using this key will get 401 until you enable it again.' : 'This key will start working again.', confirmLabel: revoking ? 'Revoke' : 'Enable', danger: revoking })
        if (!ok) return
        try {
          await api.updateKey(id, { status: revoking ? 'revoked' : 'active' })
          toast(revoking ? 'Key revoked' : 'Key enabled', 'success')
          await refresh()
        } catch (error) {
          toast(error.message, 'error')
        }
        return
      }
      if (action === 'delete') {
        const ok = await confirmDialog({ title: 'Delete key?', message: 'This cannot be undone. Usage history stays, but the key is gone.', confirmLabel: 'Delete', danger: true })
        if (!ok) return
        try {
          await api.deleteKey(id)
          toast('Key deleted', 'success')
          await refresh()
        } catch (error) {
          toast(error.message, 'error')
        }
      }
    })
  })
}

function providerForm(provider) {
  const isEdit = Boolean(provider)
  return `<form id="provider-form">
    <div class="field"><label for="p-name">Provider name</label><input id="p-name" class="input" required value="${esc(provider?.name || '')}" placeholder="My OpenAI account" /></div>
    <div class="grid grid-2" style="gap:12px">
      <div class="field"><label for="p-type">Type</label><select id="p-type" class="select">${['openai', 'anthropic', 'gemini', 'ollama', 'custom'].map((type) => `<option value="${type}" ${provider?.type === type ? 'selected' : ''}>${type}</option>`).join('')}</select></div>
      <div class="field"><label for="p-status">Status</label><select id="p-status" class="select"><option value="active" ${provider?.status !== 'inactive' ? 'selected' : ''}>active</option><option value="inactive" ${provider?.status === 'inactive' ? 'selected' : ''}>inactive</option></select></div>
    </div>
    <div class="field"><label for="p-url">Base URL</label><input id="p-url" class="input" required value="${esc(provider?.baseUrl || '')}" placeholder="https://api.openai.com/v1" /></div>
    <div class="field"><label for="p-key">API key ${isEdit ? '<span class="faint">(leave blank to keep current)</span>' : ''}</label><input id="p-key" class="input" type="password" autocomplete="off" value="" placeholder="${isEdit ? esc(provider?.apiKeyHint || '••••••') : 'sk-…'}" /></div>
    <div class="field"><label for="p-models">Models <span class="faint">(comma separated)</span></label><input id="p-models" class="input" value="${esc((provider?.models || []).join(', '))}" placeholder="gpt-4o, gpt-4o-mini" /></div>
    <div class="form-hint">Private/localhost base URLs are rejected for user accounts. Ask an admin if you need one.</div>
  </form>`
}

export async function providers(root) {
  const refresh = () => providers(root)
  const data = await api.providers()
  root.innerHTML = `
    <div class="page-head">
      <div><h2>Custom Providers</h2><p>Bring your own OpenAI-compatible provider accounts and use them with your keys.</p></div>
      <button class="btn btn-primary" data-add>${icon('plus', 14)} Add provider</button>
    </div>
    ${data.providers.length ? `<div class="grid grid-2">${data.providers.map((provider) => `
      <div class="card">
        <div class="row-between mb-1"><strong>${esc(provider.name)}</strong>${statusBadge(provider.status)}</div>
        <div class="row wrap mb-2"><span class="badge badge-red">${esc(provider.type)}</span><span class="badge badge-muted">${icon('key', 11)} ${esc(provider.apiKeyHint || 'no key')}</span>${provider.models.slice(0, 3).map((model) => `<span class="badge badge-muted">${esc(model)}</span>`).join('')}${provider.models.length > 3 ? `<span class="badge badge-muted">+${provider.models.length - 3}</span>` : ''}</div>
        <div class="copy-field mb-2"><code>${esc(provider.baseUrl)}</code><button type="button" class="btn btn-ghost btn-sm" data-copy-url="${esc(provider.baseUrl)}">${icon('copy', 12)}</button></div>
        <div class="row-between"><span class="tiny faint">Added ${formatDate(provider.createdAt)}</span><div class="row" style="gap:6px">
          <button class="btn btn-ghost btn-sm" data-edit="${esc(provider.id)}">${icon('edit', 13)} Edit</button>
          <button class="btn btn-ghost btn-sm" data-delete="${esc(provider.id)}" style="color:var(--danger)">${icon('trash', 13)}</button>
        </div></div>
      </div>`).join('')}</div>` : `<div class="card">${emptyState('No custom providers yet. Add your first provider.', 'server')}</div>`}`

  const openForm = (provider) => {
    const modal = openModal({
      title: provider ? 'Edit provider' : 'Add provider',
      body: providerForm(provider),
      footer: `<button type="button" class="btn btn-ghost" data-modal-close>Cancel</button><button type="button" class="btn btn-primary" data-save>${provider ? 'Save changes' : 'Add provider'}</button>`,
    })
    modal.el.querySelector('[data-save]').addEventListener('click', async () => {
      const form = modal.el.querySelector('#provider-form')
      if (!form.reportValidity()) return
      const payload = {
        name: modal.el.querySelector('#p-name').value.trim(),
        type: modal.el.querySelector('#p-type').value,
        baseUrl: modal.el.querySelector('#p-url').value.trim(),
        apiKey: modal.el.querySelector('#p-key').value.trim(),
        models: modal.el.querySelector('#p-models').value.split(',').map((item) => item.trim()).filter(Boolean),
        status: modal.el.querySelector('#p-status').value,
      }
      const button = modal.el.querySelector('[data-save]')
      button.disabled = true
      try {
        if (provider) await api.updateProvider(provider.id, payload)
        else await api.createProvider(payload)
        modal.close()
        toast(provider ? 'Provider updated' : 'Provider added', 'success')
        await refresh()
      } catch (error) {
        button.disabled = false
        toast(error.message, 'error')
      }
    })
  }

  root.querySelector('[data-add]')?.addEventListener('click', () => openForm(null))
  root.querySelectorAll('[data-copy-url]').forEach((button) => button.addEventListener('click', () => copyText(button.dataset.copyUrl)))
  root.querySelectorAll('[data-edit]').forEach((button) => button.addEventListener('click', () => openForm(data.providers.find((provider) => provider.id === button.dataset.edit))))
  root.querySelectorAll('[data-delete]').forEach((button) => button.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: 'Delete provider?', message: 'Any keys relying on this provider configuration should be updated first.', confirmLabel: 'Delete', danger: true })
    if (!ok) return
    try {
      await api.deleteProvider(button.dataset.delete)
      toast('Provider deleted', 'success')
      await refresh()
    } catch (error) {
      toast(error.message, 'error')
    }
  }))
}

export async function usage(root) {
  let days = 30
  let offset = 0
  const limit = 20

  const draw = async () => {
    root.innerHTML = `<div class="page-head"><div><h2>Usage</h2><p>Requests, tokens and cost for your account.</p></div>
      <div class="seg">${[7, 30, 90].map((value) => `<button type="button" data-days="${value}" class="${days === value ? 'active' : ''}">${value}d</button>`).join('')}</div></div>
      <div id="usage-body">${skeletonRows(4, 60)}</div>`
    root.querySelectorAll('[data-days]').forEach((button) => button.addEventListener('click', () => { days = Number(button.dataset.days); offset = 0; draw() }))
    const data = await api.usage(days, limit, offset)
    const body = root.querySelector('#usage-body')
    body.innerHTML = `
      <div class="grid grid-4 mb-3">
        ${statCard('Requests', formatNumber(data.summary.requests), `last ${days} days`, 'activity')}
        ${statCard('Total tokens', compactNumber(data.summary.tokens), `${compactNumber(data.summary.inputTokens)} in · ${compactNumber(data.summary.outputTokens)} out`, 'layers')}
        ${statCard('Cost', formatMoney(data.summary.costCents), 'recorded cost', 'wallet')}
        ${statCard('Events', formatNumber(data.total), 'usage records', 'database')}
      </div>
      <div class="card mb-3"><div class="row-between mb-2"><strong>Daily requests</strong><span class="badge badge-muted">${days} days</span></div>${barChart(data.series, 'requests')}</div>
      <div class="grid grid-2 mb-3">
        <div class="card"><strong class="mb-2" style="display:block">Top models</strong>${data.topModels.length ? data.topModels.map((model) => `<div class="model-row"><span class="grow truncate">${esc(model.model)}</span><span class="small muted">${compactNumber(model.tokens)} tok</span><span class="tiny faint">${formatNumber(model.requests)} req</span></div>`).join('') : emptyState('No models yet', 'layers')}</div>
        <div class="card"><strong class="mb-2" style="display:block">Cost by day</strong>${barChart(data.series, 'costCents')}</div>
      </div>
      <div class="card card-pad-0">
        <div style="padding:16px 18px 10px"><strong>Request log</strong></div>
        ${data.events.length ? `<div class="table-wrap"><table class="table">
          <thead><tr><th>Model</th><th>Provider</th><th>Requests</th><th>Tokens</th><th>Cost</th><th>When</th></tr></thead>
          <tbody>${data.events.map((event) => `<tr><td><strong>${esc(event.model || 'unknown')}</strong></td><td>${esc(event.provider || '—')}</td><td>${formatNumber(event.requests)}</td><td>${formatNumber(event.total_tokens)}</td><td>${formatMoney(event.cost_cents)}</td><td class="tiny">${timeAgo(event.created_at)}</td></tr>`).join('')}</tbody>
        </table></div>
        <div class="pagination"><span>Showing ${offset + 1}–${Math.min(offset + limit, data.total)} of ${formatNumber(data.total)}</span><div class="row" style="gap:6px"><button class="btn btn-outline btn-sm" data-page="prev" ${offset === 0 ? 'disabled' : ''}>Previous</button><button class="btn btn-outline btn-sm" data-page="next" ${offset + limit >= data.total ? 'disabled' : ''}>Next</button></div></div>` : emptyState('No usage in this range', 'activity')}
      </div>`
    body.querySelector('[data-page="prev"]')?.addEventListener('click', () => { offset = Math.max(offset - limit, 0); draw() })
    body.querySelector('[data-page="next"]')?.addEventListener('click', () => { offset += limit; draw() })
  }
  await draw()
}

export async function plan(root, ctx) {
  const data = await api.userPlans()
  const current = data.plans.find((plan) => plan.id === data.currentPlanId)
  root.innerHTML = `
    <div class="page-head"><div><h2>Plan &amp; Billing</h2><p>Your plan controls monthly tokens, RPM and how many keys you can keep active.</p></div>
      ${current ? `<span class="plan-chip">${icon('plan', 12)} Current: ${esc(current.name)}</span>` : ''}</div>
    <div class="alert alert-info mb-3">${icon('info', 16)} <span>Payments are handled by contact deal for now. Send a request and our team will arrange the plan with you.</span></div>
    <div class="grid grid-3">
      ${data.plans.map((planItem) => `
        <div class="card plan-card ${planItem.popular ? 'popular' : ''}">
          <div class="row-between"><span class="card-title">${esc(planItem.name)}</span>${planItem.id === data.currentPlanId ? badge('Current', 'green') : planItem.popular ? badge('Popular', 'red') : ''}</div>
          <div class="plan-price">${formatMoney(planItem.priceCents)}<span> /mo</span></div>
          <p class="tiny muted">${formatNumber(planItem.monthlyTokens)} tokens · ${planItem.rpm} RPM · ${planItem.maxKeys} keys</p>
          <ul class="plan-features">${(planItem.features || []).map((feature) => `<li>${icon('check', 14)} ${esc(feature)}</li>`).join('')}</ul>
          <button class="btn ${planItem.id === data.currentPlanId ? 'btn-outline' : 'btn-primary'} btn-block" data-plan="${esc(planItem.id)}">${planItem.id === data.currentPlanId ? 'Current plan' : 'Request this plan'}</button>
        </div>`).join('')}
    </div>`

  root.querySelectorAll('[data-plan]').forEach((button) => button.addEventListener('click', () => {
    const planItem = data.plans.find((entry) => entry.id === button.dataset.plan)
    if (!planItem || planItem.id === data.currentPlanId) return
    const modal = openModal({
      title: `Request ${planItem.name}`,
      body: `<p class="small muted">Tell us anything useful: how many users, which models, expected traffic. We reply by email.</p>
        <div class="field"><label for="plan-message">Message</label><textarea id="plan-message" class="textarea" placeholder="I want to upgrade because…"></textarea></div>`,
      footer: `<button type="button" class="btn btn-ghost" data-modal-close>Cancel</button><button type="button" class="btn btn-primary" data-send>Send request</button>`,
    })
    modal.el.querySelector('[data-send]').addEventListener('click', async () => {
      const buttonEl = modal.el.querySelector('[data-send]')
      buttonEl.disabled = true
      try {
        const result = await api.requestPlan({ planId: planItem.id, message: modal.el.querySelector('#plan-message').value.trim() })
        modal.close()
        toast(result.message || 'Request sent', 'success')
      } catch (error) {
        buttonEl.disabled = false
        toast(error.message, 'error')
      }
    })
  }))
}

export async function profile(root, ctx) {
  const data = await api.profile()
  const user = data.user
  root.innerHTML = `
    <div class="page-head"><div><h2>Profile</h2><p>Your account details and password.</p></div></div>
    <div class="grid grid-2" style="align-items:start">
      <div class="card">
        <strong class="mb-2" style="display:block">Account</strong>
        <form id="profile-form">
          <div class="field"><label for="pf-name">Name</label><input id="pf-name" class="input" required value="${esc(user.name)}" /></div>
          <div class="field"><label for="pf-email">Email</label><input id="pf-email" class="input" type="email" required value="${esc(user.email)}" /></div>
          <div id="profile-status"></div>
          <button class="btn btn-primary mt-2" type="submit">Save profile</button>
        </form>
      </div>
      <div class="card">
        <strong class="mb-2" style="display:block">Change password</strong>
        <form id="password-form">
          <div class="field"><label for="pw-current">Current password</label><input id="pw-current" class="input" type="password" autocomplete="current-password" required /></div>
          <div class="field"><label for="pw-new">New password</label><input id="pw-new" class="input" type="password" minlength="6" autocomplete="new-password" required /></div>
          <div id="password-status"></div>
          <button class="btn btn-outline mt-2" type="submit">Update password</button>
        </form>
      </div>
    </div>
    <div class="card mt-3">
      <strong class="mb-2" style="display:block">Account info</strong>
      <div class="kv"><span>Role</span><span>${esc(user.role)}</span></div>
      <div class="kv"><span>Plan</span><span>${esc(user.plan?.name || 'No plan')}</span></div>
      <div class="kv"><span>Member since</span><span>${formatDate(user.createdAt)}</span></div>
      <div class="kv"><span>Gateway user id</span><span>${esc(user.gatewayUserId || 'Not linked')}</span></div>
    </div>`

  root.querySelector('#profile-form').addEventListener('submit', async (event) => {
    event.preventDefault()
    const status = root.querySelector('#profile-status')
    try {
      const result = await api.updateProfile({
        name: root.querySelector('#pf-name').value.trim(),
        email: root.querySelector('#pf-email').value.trim(),
      })
      ctx.state.me = result.user
      status.innerHTML = `<div class="form-success">Profile saved</div>`
      toast('Profile updated', 'success')
    } catch (error) {
      status.innerHTML = `<div class="form-error">${esc(error.message)}</div>`
    }
  })
  root.querySelector('#password-form').addEventListener('submit', async (event) => {
    event.preventDefault()
    const status = root.querySelector('#password-status')
    try {
      await api.updateProfile({
        currentPassword: root.querySelector('#pw-current').value,
        newPassword: root.querySelector('#pw-new').value,
      })
      root.querySelector('#pw-current').value = ''
      root.querySelector('#pw-new').value = ''
      status.innerHTML = `<div class="form-success">Password updated</div>`
      toast('Password updated', 'success')
    } catch (error) {
      status.innerHTML = `<div class="form-error">${esc(error.message)}</div>`
    }
  })
}

export async function docs(root, ctx) {
  const project = await api.project()
  const apiBase = project.apiBaseUrl || 'https://your-gateway.example.com/v1'
  root.innerHTML = `
    <div class="page-head"><div><h2>API Docs</h2><p>Your project endpoint, keys and integration snippets.</p></div>
      <a class="btn btn-outline" href="/docs" data-link>${icon('book', 14)} Full documentation</a></div>
    ${!project.gatewayConfigured ? `<div class="alert alert-warn mb-3">${icon('alert', 16)} <span>No router project is linked yet. An admin can add the gateway URL, website id and secret in Admin → Settings. Keys created here still work locally.</span></div>` : ''}
    <div class="grid grid-2 mb-3" style="align-items:start">
      <div class="card card-red">
        <div class="stat-label mb-1">Your API base URL</div>
        <div class="copy-field mb-2"><code>${esc(apiBase)}</code><button class="btn btn-ghost btn-sm" data-copy="${esc(apiBase)}">${icon('copy', 13)}</button></div>
        <div class="kv"><span>Project / website id</span><span>${esc(project.websiteId || 'Not set')}</span></div>
        <div class="kv"><span>Gateway user id</span><span>${esc(project.gatewayUserId || 'Not linked')}</span></div>
        <div class="kv"><span>Project key</span><span>${project.projectKeyPresent ? 'Configured' : 'Not set'}</span></div>
      </div>
      <div class="card">
        <strong class="mb-2" style="display:block">Your active keys</strong>
        ${project.keys.length ? project.keys.map((key) => `<div class="model-row"><span class="grow"><strong>${esc(key.name)}</strong><div class="tiny faint mono">${esc(key.masked)}</div></span><button class="btn btn-ghost btn-sm" data-reveal="${esc(key.id)}">${icon('eye', 13)}</button></div>`).join('') : `<p class="small muted">No active keys. Create one on the API Keys page.</p>`}
        <a class="btn btn-outline btn-sm mt-2" href="/dashboard/keys" data-link>Manage keys</a>
      </div>
    </div>
    <div class="card mb-3">
      <strong class="mb-2" style="display:block">Chat completion</strong>
      <div class="code-block" data-code="curl ${esc(apiBase)}/chat/completions \\&#10;  -H &quot;Authorization: Bearer YOUR_KEY&quot; \\&#10;  -H &quot;Content-Type: application/json&quot; \\&#10;  -d '{&quot;model&quot;:&quot;openai/gpt-4o-mini&quot;,&quot;messages&quot;:[{&quot;role&quot;:&quot;user&quot;,&quot;content&quot;:&quot;Hello!&quot;}]}'">curl ${esc(apiBase)}/chat/completions \\
  -H "Authorization: Bearer YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"openai/gpt-4o-mini","messages":[{"role":"user","content":"Hello!"}]}'<button class="btn btn-ghost btn-sm copy-code" data-copy-btn>${icon('copy', 13)} Copy</button></div>
    </div>
    <div class="card">
      <strong class="mb-2" style="display:block">Usage webhook (for the router project)</strong>
      <p class="small muted">POST usage to this website so analytics and quotas stay in sync:</p>
      <div class="copy-field"><code>${esc(window.location.origin)}${esc(project.webhookPath)}</code><button class="btn btn-ghost btn-sm" data-copy="${esc(window.location.origin + project.webhookPath)}">${icon('copy', 13)}</button></div>
      <p class="tiny faint mt-2">Header: <code>X-Webhook-Secret</code> · the secret is in Admin → Settings.</p>
    </div>`

  root.querySelectorAll('[data-copy]').forEach((button) => button.addEventListener('click', () => copyText(button.dataset.copy)))
  root.querySelectorAll('[data-copy-btn]').forEach((button) => button.addEventListener('click', () => copyText(button.closest('[data-code]').dataset.code)))
  root.querySelectorAll('[data-reveal]').forEach((button) => button.addEventListener('click', async () => {
    try {
      const result = await api.revealKey(button.dataset.reveal)
      showKeyOnce(result.key)
    } catch (error) {
      toast(error.message, 'error')
    }
  }))
}
