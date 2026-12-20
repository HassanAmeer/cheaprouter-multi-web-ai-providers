// Admin panel: overview, users, plans, models, deal requests, providers, usage, settings.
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

export async function overview(root) {
  const data = await api.admin.overview()
  root.innerHTML = `
    <div class="page-head"><div><h2>Platform overview</h2><p>Users, usage and deals across the whole reseller site.</p></div>
      <div class="row"><a class="btn btn-outline" href="/admin/settings" data-link>${icon('settings', 14)} Settings</a><a class="btn btn-primary" href="/admin/plans" data-link>${icon('plus', 14)} Manage plans</a></div></div>
    ${!data.gatewayConfigured ? `<div class="alert alert-warn mb-3">${icon('alert', 16)} <span>Router gateway not configured. Add the gateway URL, website id and secret in Settings to link users and models.</span></div>` : ''}
    <div class="grid grid-4 mb-3">
      ${statCard('Users', formatNumber(data.counts.users), `${data.counts.newUsers7d} new in 7 days`, 'users')}
      ${statCard('Active keys', formatNumber(data.counts.keys), 'API access', 'key')}
      ${statCard('Monthly revenue', formatMoney(data.monthlyRevenueCents), 'plan value', 'wallet')}
      ${statCard('Open deals', formatNumber(data.counts.openRequests), 'new requests', 'message')}
    </div>
    <div class="grid grid-4 mb-3">
      ${statCard('Requests', formatNumber(data.usage.requests), 'this month', 'activity')}
      ${statCard('Tokens', compactNumber(data.usage.tokens), 'this month', 'layers')}
      ${statCard('Providers', formatNumber(data.counts.providers), 'custom connections', 'server')}
      ${statCard('Models', formatNumber(data.counts.models), 'in catalog', 'box')}
    </div>
    <div class="grid grid-2 mb-3">
      <div class="card"><div class="row-between mb-2"><strong>Requests · last 14 days</strong><span class="badge badge-muted">all users</span></div>${barChart(data.series, 'requests')}</div>
      <div class="card"><strong class="mb-2" style="display:block">Top models</strong>${data.topModels.length ? data.topModels.map((model) => `<div class="model-row"><span class="grow truncate">${esc(model.model)}</span><span class="small muted">${compactNumber(model.tokens)} tok</span><span class="tiny faint">${formatNumber(model.requests)} req</span></div>`).join('') : emptyState('No usage yet', 'chart')}</div>
    </div>
    <div class="grid grid-2">
      <div class="card card-pad-0"><div class="row-between" style="padding:16px 18px 10px"><strong>New users</strong><a class="small" href="/admin/users" data-link>All users</a></div>
        ${data.recentUsers.length ? `<div class="table-wrap"><table class="table"><tbody>${data.recentUsers.map((user) => `<tr><td><strong>${esc(user.name || user.email)}</strong><div class="tiny faint">${esc(user.email)}</div></td><td>${user.plan ? badge(user.plan, 'red') : badge('No plan', 'muted')}</td><td>${statusBadge(user.status)}</td><td class="tiny faint nowrap">${timeAgo(user.created_at)}</td></tr>`).join('')}</tbody></table></div>` : emptyState('No users yet', 'users')}
      </div>
      <div class="card card-pad-0"><div class="row-between" style="padding:16px 18px 10px"><strong>Deal requests</strong><a class="small" href="/admin/requests" data-link>Manage</a></div>
        ${data.recentRequests.length ? `<div class="table-wrap"><table class="table"><tbody>${data.recentRequests.map((request) => `<tr><td><strong>${esc(request.name)}</strong><div class="tiny faint">${esc(request.email)}</div></td><td>${badge(request.plan || 'Custom', 'muted')}</td><td>${statusBadge(request.status)}</td><td class="tiny faint nowrap">${timeAgo(request.created_at)}</td></tr>`).join('')}</tbody></table></div>` : emptyState('No deal requests yet', 'message')}
      </div>
    </div>`
}

export async function users(root) {
  let query = ''
  const refresh = () => users(root)

  const draw = async () => {
    root.innerHTML = `
      <div class="page-head"><div><h2>Users</h2><p>Every account on this reseller site, with plan, keys and token usage.</p></div>
        <div class="search-box" style="width:min(320px,100%)">${icon('search', 15)}<input id="user-search" class="input" placeholder="Search name or email…" value="${esc(query)}" /></div></div>
      <div id="users-body">${skeletonRows(5, 46)}</div>`
    root.querySelector('#user-search').addEventListener('input', (event) => { query = event.target.value.trim() })
    root.querySelector('#user-search').addEventListener('keydown', (event) => { if (event.key === 'Enter') draw() })
    const data = await api.admin.users({ q: query, limit: 50 })
    const plans = (await api.admin.plans()).plans
    const body = root.querySelector('#users-body')
    body.innerHTML = `<div class="card card-pad-0">${data.users.length ? `<div class="table-wrap"><table class="table">
      <thead><tr><th>User</th><th>Role</th><th>Plan</th><th>Status</th><th>Keys</th><th>Tokens</th><th>Joined</th><th class="right">Actions</th></tr></thead>
      <tbody>${data.users.map((user) => `<tr>
        <td><strong>${esc(user.name || 'Unnamed')}</strong><div class="tiny faint">${esc(user.email)}</div></td>
        <td>${badge(user.role, user.role === 'admin' ? 'red' : 'muted')}</td>
        <td>${user.plan ? badge(user.plan, 'red') : badge('None', 'muted')}</td>
        <td>${statusBadge(user.status)}</td>
        <td>${formatNumber(user.key_count)}</td>
        <td>${compactNumber(user.tokens)}</td>
        <td class="tiny">${formatDate(user.created_at)}</td>
        <td><div class="actions">
          <button class="btn btn-ghost btn-sm" data-edit="${esc(user.id)}" title="Edit">${icon('edit', 13)}</button>
          <button class="btn btn-ghost btn-sm" data-disable="${esc(user.id)}" title="Disable" ${user.status !== 'active' ? 'disabled' : ''}>${icon('lock', 13)}</button>
        </div></td>
      </tr>`).join('')}</tbody></table></div>
      <div class="pagination"><span>${data.total} user(s)</span><span class="tiny faint">Showing ${data.users.length}</span></div>` : emptyState('No users found', 'users')}</div>`

    body.querySelectorAll('[data-edit]').forEach((button) => button.addEventListener('click', () => editUser(data.users.find((user) => user.id === button.dataset.edit), plans, refresh)))
    body.querySelectorAll('[data-disable]').forEach((button) => button.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Disable user?', message: 'They will be signed out and cannot use the API until re-enabled.', confirmLabel: 'Disable', danger: true })
      if (!ok) return
      try {
        await api.admin.disableUser(button.dataset.disable)
        toast('User disabled', 'success')
        await refresh()
      } catch (error) {
        toast(error.message, 'error')
      }
    }))
  }
  await draw()
}

function editUser(user, plans, refresh) {
  if (!user) return
  const modal = openModal({
    title: `Edit ${user.email}`,
    wide: true,
    body: `<form id="edit-user-form">
      <div class="grid grid-2" style="gap:12px">
        <div class="field"><label for="eu-name">Name</label><input id="eu-name" class="input" value="${esc(user.name || '')}" /></div>
        <div class="field"><label for="eu-email">Email</label><input id="eu-email" class="input" type="email" value="${esc(user.email)}" /></div>
      </div>
      <div class="grid grid-2" style="gap:12px">
        <div class="field"><label for="eu-role">Role</label><select id="eu-role" class="select"><option value="user" ${user.role === 'user' ? 'selected' : ''}>user</option><option value="admin" ${user.role === 'admin' ? 'selected' : ''}>admin</option></select></div>
        <div class="field"><label for="eu-status">Status</label><select id="eu-status" class="select"><option value="active" ${user.status === 'active' ? 'selected' : ''}>active</option><option value="disabled" ${user.status === 'disabled' ? 'selected' : ''}>disabled</option></select></div>
      </div>
      <div class="grid grid-2" style="gap:12px">
        <div class="field"><label for="eu-plan">Plan</label><select id="eu-plan" class="select"><option value="">No plan</option>${plans.map((plan) => `<option value="${esc(plan.id)}" ${user.plan_id === plan.id ? 'selected' : ''}>${esc(plan.name)} · ${formatMoney(plan.priceCents)}</option>`).join('')}</select></div>
        <div class="field"><label for="eu-password">Reset password <span class="faint">(optional)</span></label><input id="eu-password" class="input" type="password" autocomplete="new-password" placeholder="Leave blank to keep" /></div>
      </div>
      <div class="field"><label for="eu-notes">Notes</label><textarea id="eu-notes" class="textarea" placeholder="Internal notes…">${esc(user.notes || '')}</textarea></div>
    </form>`,
    footer: `<button type="button" class="btn btn-ghost" data-modal-close>Cancel</button><button type="button" class="btn btn-primary" data-save>Save changes</button>`,
  })
  modal.el.querySelector('[data-save]').addEventListener('click', async () => {
    const button = modal.el.querySelector('[data-save]')
    button.disabled = true
    try {
      await api.admin.updateUser(user.id, {
        name: modal.el.querySelector('#eu-name').value.trim(),
        email: modal.el.querySelector('#eu-email').value.trim(),
        role: modal.el.querySelector('#eu-role').value,
        status: modal.el.querySelector('#eu-status').value,
        planId: modal.el.querySelector('#eu-plan').value,
        password: modal.el.querySelector('#eu-password').value,
        notes: modal.el.querySelector('#eu-notes').value,
      })
      modal.close()
      toast('User updated', 'success')
      await refresh()
    } catch (error) {
      button.disabled = false
      toast(error.message, 'error')
    }
  })
}

export async function plans(root) {
  const refresh = () => plans(root)
  const data = await api.admin.plans()
  root.innerHTML = `
    <div class="page-head"><div><h2>Plans</h2><p>What users can buy: monthly tokens, RPM, key limits and features.</p></div>
      <button class="btn btn-primary" data-add>${icon('plus', 14)} New plan</button></div>
    <div class="grid grid-3">
      ${data.plans.map((plan) => `
        <div class="card plan-card ${plan.popular ? 'popular' : ''}">
          <div class="row-between"><strong>${esc(plan.name)}</strong>${plan.status === 'active' ? badge('active', 'green') : badge('inactive', 'muted')}</div>
          <div class="plan-price">${formatMoney(plan.priceCents)}<span> /mo</span></div>
          <div class="tiny muted">${formatNumber(plan.monthlyTokens)} tokens · ${plan.rpm} RPM · ${plan.maxKeys} keys</div>
          <ul class="plan-features">${(plan.features || []).slice(0, 4).map((feature) => `<li>${icon('check', 13)} ${esc(feature)}</li>`).join('')}</ul>
          <div class="row-between"><span class="tiny faint">slug: ${esc(plan.slug)}</span><div class="row" style="gap:6px">
            <button class="btn btn-ghost btn-sm" data-edit="${esc(plan.id)}">${icon('edit', 13)}</button>
            <button class="btn btn-ghost btn-sm" data-delete="${esc(plan.id)}" style="color:var(--danger)">${icon('trash', 13)}</button>
          </div></div>
        </div>`).join('')}
    </div>`

  const openPlanForm = (plan) => {
    const modal = openModal({
      title: plan ? `Edit ${plan.name}` : 'New plan',
      wide: true,
      body: `<form id="plan-form">
        <div class="grid grid-2" style="gap:12px">
          <div class="field"><label for="pl-name">Name</label><input id="pl-name" class="input" required value="${esc(plan?.name || '')}" /></div>
          <div class="field"><label for="pl-slug">Slug</label><input id="pl-slug" class="input" value="${esc(plan?.slug || '')}" placeholder="starter" /></div>
        </div>
        <div class="grid grid-3" style="gap:12px">
          <div class="field"><label for="pl-price">Price (USD / mo)</label><input id="pl-price" class="input" type="number" min="0" step="0.01" value="${plan ? (plan.priceCents / 100).toFixed(2) : '9.00'}" /></div>
          <div class="field"><label for="pl-tokens">Monthly tokens</label><input id="pl-tokens" class="input" type="number" min="0" value="${plan?.monthlyTokens ?? 2000000}" /></div>
          <div class="field"><label for="pl-rpm">RPM</label><input id="pl-rpm" class="input" type="number" min="1" value="${plan?.rpm ?? 60}" /></div>
        </div>
        <div class="grid grid-3" style="gap:12px">
          <div class="field"><label for="pl-keys">Max keys</label><input id="pl-keys" class="input" type="number" min="1" value="${plan?.maxKeys ?? 5}" /></div>
          <div class="field"><label for="pl-sort">Sort order</label><input id="pl-sort" class="input" type="number" value="${plan?.sortOrder ?? 100}" /></div>
          <div class="field"><label for="pl-status">Status</label><select id="pl-status" class="select"><option value="active" ${plan?.status !== 'inactive' ? 'selected' : ''}>active</option><option value="inactive" ${plan?.status === 'inactive' ? 'selected' : ''}>inactive</option></select></div>
        </div>
        <div class="field"><label for="pl-features">Features <span class="faint">(one per line)</span></label><textarea id="pl-features" class="textarea" placeholder="2M tokens / month&#10;60 requests / minute">${esc((plan?.features || []).join('\n'))}</textarea></div>
        <div class="field"><label for="pl-models">Allowed models <span class="faint">(comma separated, empty = all)</span></label><input id="pl-models" class="input" value="${esc((plan?.allowedModels || []).join(', '))}" /></div>
        <label class="checkbox"><input type="checkbox" id="pl-popular" ${plan?.popular ? 'checked' : ''} /> Highlight as most popular</label>
      </form>`,
      footer: `<button type="button" class="btn btn-ghost" data-modal-close>Cancel</button><button type="button" class="btn btn-primary" data-save>${plan ? 'Save plan' : 'Create plan'}</button>`,
    })
    modal.el.querySelector('[data-save]').addEventListener('click', async () => {
      const form = modal.el.querySelector('#plan-form')
      if (!form.reportValidity()) return
      const button = modal.el.querySelector('[data-save]')
      button.disabled = true
      const payload = {
        name: modal.el.querySelector('#pl-name').value.trim(),
        slug: modal.el.querySelector('#pl-slug').value.trim(),
        priceCents: Math.round(Number(modal.el.querySelector('#pl-price').value || 0) * 100),
        monthlyTokens: Number(modal.el.querySelector('#pl-tokens').value || 0),
        rpm: Number(modal.el.querySelector('#pl-rpm').value || 60),
        maxKeys: Number(modal.el.querySelector('#pl-keys').value || 3),
        sortOrder: Number(modal.el.querySelector('#pl-sort').value || 100),
        status: modal.el.querySelector('#pl-status').value,
        features: modal.el.querySelector('#pl-features').value.split('\n').map((line) => line.trim()).filter(Boolean),
        allowedModels: modal.el.querySelector('#pl-models').value.split(',').map((item) => item.trim()).filter(Boolean),
        popular: modal.el.querySelector('#pl-popular').checked,
      }
      try {
        if (plan) await api.admin.updatePlan(plan.id, payload)
        else await api.admin.createPlan(payload)
        modal.close()
        toast(plan ? 'Plan updated' : 'Plan created', 'success')
        await refresh()
      } catch (error) {
        button.disabled = false
        toast(error.message, 'error')
      }
    })
  }

  root.querySelector('[data-add]').addEventListener('click', () => openPlanForm(null))
  root.querySelectorAll('[data-edit]').forEach((button) => button.addEventListener('click', () => openPlanForm(data.plans.find((plan) => plan.id === button.dataset.edit))))
  root.querySelectorAll('[data-delete]').forEach((button) => button.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: 'Delete plan?', message: 'Plans assigned to users cannot be deleted until those users are moved.', confirmLabel: 'Delete', danger: true })
    if (!ok) return
    try {
      await api.admin.deletePlan(button.dataset.delete)
      toast('Plan deleted', 'success')
      await refresh()
    } catch (error) {
      toast(error.message, 'error')
    }
  }))
}

export async function models(root) {
  const refresh = () => models(root)
  let query = ''
  const draw = async () => {
    const data = await api.admin.models()
    const list = data.models.filter((model) => !query || `${model.name} ${model.provider} ${model.category}`.toLowerCase().includes(query))
    root.innerHTML = `
      <div class="page-head"><div><h2>Models</h2><p>The catalog users see on the models and pricing pages.</p></div>
        <div class="row"><button class="btn btn-outline" data-import>${icon('download', 14)} Import from gateway</button><button class="btn btn-primary" data-add>${icon('plus', 14)} New model</button></div></div>
      <div class="row mb-3"><div class="search-box grow" style="max-width:380px">${icon('search', 15)}<input id="model-search" class="input" placeholder="Search models…" value="${esc(query)}" /></div><span class="badge badge-muted">${list.length} shown</span></div>
      <div class="card card-pad-0">${list.length ? `<div class="table-wrap"><table class="table">
        <thead><tr><th>Model</th><th>Provider</th><th>Category</th><th>Context</th><th>In / Out per M</th><th>Status</th><th class="right">Actions</th></tr></thead>
        <tbody>${list.map((model) => `<tr>
          <td><strong>${esc(model.name)}</strong>${model.description ? `<div class="tiny faint truncate" style="max-width:280px">${esc(model.description)}</div>` : ''}</td>
          <td>${esc(model.provider || '—')}</td>
          <td>${badge(model.category, 'muted')}</td>
          <td>${model.context ? formatNumber(model.context) : '—'}</td>
          <td class="tiny">$${model.inputPrice} / $${model.outputPrice}</td>
          <td>${statusBadge(model.status)}</td>
          <td><div class="actions"><button class="btn btn-ghost btn-sm" data-edit="${esc(model.id)}">${icon('edit', 13)}</button><button class="btn btn-ghost btn-sm" data-delete="${esc(model.id)}" style="color:var(--danger)">${icon('trash', 13)}</button></div></td>
        </tr>`).join('')}</tbody></table></div>` : emptyState('No models found', 'layers')}</div>`
    root.querySelector('#model-search').addEventListener('input', (event) => { query = event.target.value.trim().toLowerCase(); clearTimeout(window.__modelSearch); window.__modelSearch = setTimeout(draw, 250) })
    root.querySelector('[data-add]').addEventListener('click', () => openModelForm(null, refresh))
    root.querySelector('[data-import]').addEventListener('click', async () => {
      try {
        const result = await api.admin.importModels()
        toast(`Imported ${result.imported} model(s) from ${result.found} gateway model(s)`, 'success')
        await refresh()
      } catch (error) {
        toast(error.message, 'error')
      }
    })
    root.querySelectorAll('[data-edit]').forEach((button) => button.addEventListener('click', () => openModelForm(list.find((model) => model.id === button.dataset.edit), refresh)))
    root.querySelectorAll('[data-delete]').forEach((button) => button.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Delete model?', message: 'It disappears from the public catalog immediately.', confirmLabel: 'Delete', danger: true })
      if (!ok) return
      try {
        await api.admin.deleteModel(button.dataset.delete)
        toast('Model deleted', 'success')
        await refresh()
      } catch (error) {
        toast(error.message, 'error')
      }
    }))
  }
  await draw()
}

function openModelForm(model, refresh) {
  const modal = openModal({
    title: model ? `Edit ${model.name}` : 'New model',
    wide: true,
    body: `<form id="model-form">
      <div class="field"><label for="m-name">Model id</label><input id="m-name" class="input" required value="${esc(model?.name || '')}" placeholder="openai/gpt-4o-mini" /></div>
      <div class="grid grid-2" style="gap:12px">
        <div class="field"><label for="m-provider">Provider</label><input id="m-provider" class="input" value="${esc(model?.provider || '')}" placeholder="openai" /></div>
        <div class="field"><label for="m-category">Category</label><select id="m-category" class="select">${['text', 'code', 'vision', 'image', 'embedding', 'video', 'audio', 'tts', 'stt', 'music', 'reasoning', 'search', 'fetch'].map((cat) => `<option value="${cat}" ${model?.category === cat ? 'selected' : ''}>${cat}</option>`).join('')}</select></div>
      </div>
      <div class="grid grid-3" style="gap:12px">
        <div class="field"><label for="m-context">Context window</label><input id="m-context" class="input" type="number" min="0" value="${model?.context ?? 0}" /></div>
        <div class="field"><label for="m-in">Input $ / M</label><input id="m-in" class="input" type="number" min="0" step="0.01" value="${model?.inputPrice ?? 0}" /></div>
        <div class="field"><label for="m-out">Output $ / M</label><input id="m-out" class="input" type="number" min="0" step="0.01" value="${model?.outputPrice ?? 0}" /></div>
      </div>
      <div class="grid grid-2" style="gap:12px">
        <div class="field"><label for="m-status">Status</label><select id="m-status" class="select"><option value="active" ${model?.status !== 'inactive' ? 'selected' : ''}>active</option><option value="inactive" ${model?.status === 'inactive' ? 'selected' : ''}>inactive</option></select></div>
        <div class="field"><label for="m-desc">Description</label><input id="m-desc" class="input" value="${esc(model?.description || '')}" /></div>
      </div>
    </form>`,
    footer: `<button type="button" class="btn btn-ghost" data-modal-close>Cancel</button><button type="button" class="btn btn-primary" data-save>${model ? 'Save model' : 'Create model'}</button>`,
  })
  modal.el.querySelector('[data-save]').addEventListener('click', async () => {
    const form = modal.el.querySelector('#model-form')
    if (!form.reportValidity()) return
    const button = modal.el.querySelector('[data-save]')
    button.disabled = true
    const payload = {
      name: modal.el.querySelector('#m-name').value.trim(),
      provider: modal.el.querySelector('#m-provider').value.trim(),
      category: modal.el.querySelector('#m-category').value,
      context: Number(modal.el.querySelector('#m-context').value || 0),
      inputPrice: Number(modal.el.querySelector('#m-in').value || 0),
      outputPrice: Number(modal.el.querySelector('#m-out').value || 0),
      status: modal.el.querySelector('#m-status').value,
      description: modal.el.querySelector('#m-desc').value.trim(),
    }
    try {
      if (model) await api.admin.updateModel(model.id, payload)
      else await api.admin.createModel(payload)
      modal.close()
      toast(model ? 'Model updated' : 'Model created', 'success')
      await refresh()
    } catch (error) {
      button.disabled = false
      toast(error.message, 'error')
    }
  })
}

export async function requests(root) {
  const refresh = () => requests(root)
  let filter = ''
  const draw = async () => {
    const data = await api.admin.requests(filter || undefined)
    root.innerHTML = `
      <div class="page-head"><div><h2>Deal Requests</h2><p>Plan upgrades and contact-form inquiries. Payments are handled by contact deal.</p></div></div>
      <div class="seg mb-3">${[['', 'All'], ['new', 'New'], ['contacted', 'Contacted'], ['won', 'Won'], ['closed', 'Closed']].map(([value, label]) => `<button type="button" data-filter="${value}" class="${filter === value ? 'active' : ''}">${label}</button>`).join('')}</div>
      <div class="card card-pad-0">${data.requests.length ? `<div class="table-wrap"><table class="table">
        <thead><tr><th>From</th><th>Plan</th><th>Message</th><th>Status</th><th>Date</th><th class="right">Actions</th></tr></thead>
        <tbody>${data.requests.map((request) => `<tr>
          <td><strong>${esc(request.name)}</strong><div class="tiny faint">${esc(request.email)}${request.company ? ' · ' + esc(request.company) : ''}</div></td>
          <td>${badge(request.plan || 'Custom', 'red')}</td>
          <td class="small" style="max-width:320px">${esc(request.message)}</td>
          <td><select class="select" data-status="${esc(request.id)}" style="height:30px;font-size:12px;min-width:110px">${['new', 'contacted', 'won', 'closed'].map((status) => `<option value="${status}" ${request.status === status ? 'selected' : ''}>${status}</option>`).join('')}</select></td>
          <td class="tiny">${formatDate(request.created_at)}</td>
          <td><div class="actions"><button class="btn btn-ghost btn-sm" data-delete="${esc(request.id)}" style="color:var(--danger)">${icon('trash', 13)}</button></div></td>
        </tr>`).join('')}</tbody></table></div>` : emptyState('No requests in this filter', 'message')}</div>`
    root.querySelectorAll('[data-filter]').forEach((button) => button.addEventListener('click', () => { filter = button.dataset.filter; draw() }))
    root.querySelectorAll('[data-status]').forEach((select) => select.addEventListener('change', async () => {
      try {
        await api.admin.updateRequest(select.dataset.status, select.value)
        toast('Request updated', 'success')
      } catch (error) {
        toast(error.message, 'error')
      }
    }))
    root.querySelectorAll('[data-delete]').forEach((button) => button.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Delete request?', message: 'The request is removed permanently.', confirmLabel: 'Delete', danger: true })
      if (!ok) return
      try {
        await api.admin.deleteRequest(button.dataset.delete)
        toast('Request deleted', 'success')
        await refresh()
      } catch (error) {
        toast(error.message, 'error')
      }
    }))
  }
  await draw()
}

export async function providers(root) {
  const data = await api.admin.providers()
  root.innerHTML = `
    <div class="page-head"><div><h2>Providers</h2><p>Custom provider connections users added from their dashboards.</p></div><span class="badge badge-muted">${data.providers.length} total</span></div>
    <div class="card card-pad-0">${data.providers.length ? `<div class="table-wrap"><table class="table">
      <thead><tr><th>Name</th><th>Owner</th><th>Type</th><th>Base URL</th><th>Key</th><th>Models</th><th>Status</th><th>Added</th></tr></thead>
      <tbody>${data.providers.map((provider) => `<tr>
        <td><strong>${esc(provider.name)}</strong></td>
        <td>${esc(provider.user_email || '—')}</td>
        <td>${badge(provider.type, 'muted')}</td>
        <td class="tiny mono" style="max-width:260px"><div class="truncate">${esc(provider.base_url)}</div></td>
        <td>${esc(provider.api_key_hint || 'none')}</td>
        <td class="tiny">${(provider.models || []).slice(0, 2).map((model) => esc(model)).join(', ') || '—'}${(provider.models || []).length > 2 ? ` +${provider.models.length - 2}` : ''}</td>
        <td>${statusBadge(provider.status)}</td>
        <td class="tiny">${formatDate(provider.created_at)}</td>
      </tr>`).join('')}</tbody></table></div>` : emptyState('No custom providers yet', 'server')}</div>`
}

export async function usage(root) {
  let days = 30
  const draw = async () => {
    const data = await api.admin.usage(days)
    root.innerHTML = `
      <div class="page-head"><div><h2>Usage</h2><p>Platform-wide requests, tokens and top consumers.</p></div>
        <div class="seg">${[7, 30, 90].map((value) => `<button type="button" data-days="${value}" class="${days === value ? 'active' : ''}">${value}d</button>`).join('')}</div></div>
      <div class="grid grid-4 mb-3">
        ${statCard('Requests', formatNumber(data.summary.requests), `last ${days} days`, 'activity')}
        ${statCard('Tokens', compactNumber(data.summary.tokens), `${compactNumber(data.summary.inputTokens)} in · ${compactNumber(data.summary.outputTokens)} out`, 'layers')}
        ${statCard('Cost', formatMoney(data.summary.costCents), 'recorded', 'wallet')}
        ${statCard('Events', formatNumber(data.recent.length), 'recent rows', 'database')}
      </div>
      <div class="grid grid-2 mb-3">
        <div class="card"><div class="row-between mb-2"><strong>Daily requests</strong><span class="badge badge-muted">${days} days</span></div>${barChart(data.series, 'requests')}</div>
        <div class="card"><strong class="mb-2" style="display:block">Top models</strong>${data.topModels.length ? data.topModels.map((model) => `<div class="model-row"><span class="grow truncate">${esc(model.model)}</span><span class="small muted">${compactNumber(model.tokens)} tok</span></div>`).join('') : emptyState('No models yet', 'layers')}</div>
      </div>
      <div class="grid grid-2 mb-3">
        <div class="card"><strong class="mb-2" style="display:block">Top users</strong>${data.topUsers.length ? data.topUsers.map((user) => `<div class="model-row"><span class="grow truncate"><strong>${esc(user.name || user.email)}</strong><div class="tiny faint">${esc(user.email)}</div></span><span class="small muted">${compactNumber(user.tokens)} tok</span></div>`).join('') : emptyState('No usage yet', 'users')}</div>
        <div class="card card-pad-0"><div style="padding:16px 18px 10px"><strong>Recent events</strong></div>
          <div class="table-wrap" style="max-height:360px;overflow-y:auto"><table class="table"><thead><tr><th>Model</th><th>Tokens</th><th>When</th></tr></thead><tbody>${data.recent.length ? data.recent.map((event) => `<tr><td><strong>${esc(event.model || 'unknown')}</strong><div class="tiny faint">${esc(event.provider || '')}</div></td><td>${compactNumber(event.total_tokens)}</td><td class="tiny faint nowrap">${timeAgo(event.created_at)}</td></tr>`).join('') : `<tr><td colspan="3">${emptyState('No events yet', 'activity')}</td></tr>`}</tbody></table></div>
        </div>
      </div>`
    root.querySelectorAll('[data-days]').forEach((button) => button.addEventListener('click', () => { days = Number(button.dataset.days); draw() }))
  }
  await draw()
}

export async function settings(root) {
  const draw = async () => {
    const data = await api.admin.settings()
    const settings = data.settings
    root.innerHTML = `
      <div class="page-head"><div><h2>Settings</h2><p>Site identity, router gateway link and integration secrets.</p></div>
        <button class="btn btn-primary" data-save>${icon('check', 14)} Save settings</button></div>
      <div class="grid grid-2" style="align-items:start">
        <div class="card">
          <strong class="mb-2" style="display:block">Site</strong>
          <div class="field"><label for="s-name">Site name</label><input id="s-name" class="input" value="${esc(settings.siteName)}" /></div>
          <div class="field"><label for="s-tagline">Tagline</label><input id="s-tagline" class="input" value="${esc(settings.siteTagline)}" /></div>
          <div class="grid grid-2" style="gap:12px">
            <div class="field"><label for="s-support">Support email</label><input id="s-support" class="input" type="email" value="${esc(settings.supportEmail)}" /></div>
            <div class="field"><label for="s-currency">Currency</label><input id="s-currency" class="input" value="${esc(settings.currency)}" /></div>
          </div>
          <div class="grid grid-2" style="gap:12px">
            <div class="field"><label for="s-default-plan">Default plan slug</label><input id="s-default-plan" class="input" value="${esc(settings.defaultPlanSlug)}" /></div>
            <div class="field"><label for="s-origins">Allowed CORS origins <span class="faint">(comma sep.)</span></label><input id="s-origins" class="input" value="${esc((settings.allowedOrigins || []).join(', '))}" placeholder="https://mywebsite.com" /></div>
          </div>
          <label class="checkbox mb-1"><input type="checkbox" id="s-registration" ${settings.registrationEnabled ? 'checked' : ''} /> Registration enabled</label>
          <label class="checkbox"><input type="checkbox" id="s-contact-deal" ${settings.contactDealOnly ? 'checked' : ''} /> Payments by contact deal only</label>
        </div>
        <div class="card">
          <div class="row-between mb-2"><strong>Router gateway</strong>${data.gatewayConfigured ? badge('Connected', 'green') : badge('Not configured', 'yellow')}</div>
          <div class="field"><label for="s-gw-url">Gateway base URL</label><input id="s-gw-url" class="input" value="${esc(settings.gatewayBaseUrl)}" placeholder="https://api.tokendeal.cloud" /></div>
          <div class="field"><label for="s-gw-id">Website / project id</label><input id="s-gw-id" class="input" value="${esc(settings.gatewayWebsiteId)}" placeholder="project id" /></div>
          <div class="field"><label for="s-gw-key">Project API key <span class="faint">(${settings.gatewayProjectKeySet ? 'set' : 'not set'}; leave blank to keep)</span></label><input id="s-gw-key" class="input" type="password" autocomplete="off" placeholder="sk-…" /></div>
          <div class="field"><label for="s-gw-secret">External API secret <span class="faint">(${settings.gatewaySecretSet ? 'set' : 'not set'}; leave blank to keep)</span></label><input id="s-gw-secret" class="input" type="password" autocomplete="off" placeholder="secret" /></div>
          <label class="checkbox"><input type="checkbox" id="s-clear-key" /> Clear stored project key</label>
          <label class="checkbox mt-1"><input type="checkbox" id="s-clear-secret" /> Clear stored external secret</label>
        </div>
      </div>
      <div class="card mt-3">
        <div class="row-between mb-2"><strong>Usage webhook</strong><button class="btn btn-outline btn-sm" data-rotate>${icon('refresh', 13)} Rotate secret</button></div>
        <p class="small muted">The router project posts usage here. Header: <code>X-Webhook-Secret</code>.</p>
        <div class="copy-field"><code id="webhook-secret">${esc(data.webhookSecret)}</code><button class="btn btn-ghost btn-sm" data-copy-secret>${icon('copy', 13)} Copy</button></div>
        <div class="form-hint mt-2">Endpoint: ${esc(window.location.origin)}/api/webhooks/usage</div>
      </div>
      <div class="card mt-3">
        <strong class="mb-2" style="display:block">System</strong>
        <div class="kv"><span>Version</span><span>1.0</span></div>
        <div class="kv"><span>Database</span><span class="mono tiny">${esc(data.dbPath)}</span></div>
        <div class="kv"><span>Runtime</span><span>Bun + TypeScript</span></div>
      </div>`

    root.querySelector('[data-copy-secret]').addEventListener('click', () => copyText(root.querySelector('#webhook-secret').textContent, 'Webhook secret copied'))
    root.querySelector('[data-rotate]').addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Rotate webhook secret?', message: 'The old secret stops working. Update the router project configuration after rotating.', confirmLabel: 'Rotate', danger: true })
      if (!ok) return
      try {
        const result = await api.admin.rotateWebhook()
        root.querySelector('#webhook-secret').textContent = result.webhookSecret
        toast('Webhook secret rotated', 'success')
      } catch (error) {
        toast(error.message, 'error')
      }
    })
    root.querySelector('[data-save]').addEventListener('click', async () => {
      const button = root.querySelector('[data-save]')
      button.disabled = true
      try {
        await api.admin.saveSettings({
          siteName: root.querySelector('#s-name').value.trim(),
          siteTagline: root.querySelector('#s-tagline').value.trim(),
          supportEmail: root.querySelector('#s-support').value.trim(),
          currency: root.querySelector('#s-currency').value.trim(),
          defaultPlanSlug: root.querySelector('#s-default-plan').value.trim(),
          allowedOrigins: root.querySelector('#s-origins').value.split(',').map((item) => item.trim()).filter(Boolean),
          registrationEnabled: root.querySelector('#s-registration').checked,
          contactDealOnly: root.querySelector('#s-contact-deal').checked,
          gatewayBaseUrl: root.querySelector('#s-gw-url').value.trim(),
          gatewayWebsiteId: root.querySelector('#s-gw-id').value.trim(),
          gatewayProjectKey: root.querySelector('#s-gw-key').value.trim(),
          gatewaySecret: root.querySelector('#s-gw-secret').value.trim(),
          clearGatewayProjectKey: root.querySelector('#s-clear-key').checked,
          clearGatewaySecret: root.querySelector('#s-clear-secret').checked,
        })
        toast('Settings saved', 'success')
        await draw()
      } catch (error) {
        button.disabled = false
        toast(error.message, 'error')
      }
    })
  }
  await draw()
}
