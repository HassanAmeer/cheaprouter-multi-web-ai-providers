// reseller-web2 SPA: history routing, layout shells and view mounting.
import { api } from './api.js'
import { esc, icon, toast } from './ui.js'
import * as publicViews from './views/public.js?v=8'
import * as authViews from './views/auth.js'
import * as dashViews from './views/dashboard.js'
import * as adminViews from './views/admin.js'

export const state = { me: null, site: null, ready: false }

const routes = [
  { path: /^\/$/, id: 'home', view: publicViews.landing, label: 'Home' },
  { path: /^\/pricing$/, id: 'pricing', view: publicViews.pricing, label: 'Pricing' },
  { path: /^\/models$/, id: 'models', view: publicViews.models, label: 'AI Models' },
  { path: /^\/docs$/, id: 'docs', view: publicViews.docs, label: 'Documentation' },
  { path: /^\/contact$/, id: 'contact', view: publicViews.contact, label: 'Contact' },
  { path: /^\/login$/, id: 'login', view: authViews.login, label: 'Sign in' },
  { path: /^\/register$/, id: 'register', view: authViews.register, label: 'Create account' },

  { path: /^\/dashboard$/, id: 'd-overview', view: dashViews.overview, label: 'Overview', shell: 'user', auth: true, nav: '/dashboard' },
  { path: /^\/dashboard\/keys$/, id: 'd-keys', view: dashViews.keys, label: 'API Keys', shell: 'user', auth: true, nav: '/dashboard/keys' },
  { path: /^\/dashboard\/providers$/, id: 'd-providers', view: dashViews.providers, label: 'Custom Providers', shell: 'user', auth: true, nav: '/dashboard/providers' },
  { path: /^\/dashboard\/usage$/, id: 'd-usage', view: dashViews.usage, label: 'Usage', shell: 'user', auth: true, nav: '/dashboard/usage' },
  { path: /^\/dashboard\/plan$/, id: 'd-plan', view: dashViews.plan, label: 'Plan & Billing', shell: 'user', auth: true, nav: '/dashboard/plan' },
  { path: /^\/dashboard\/profile$/, id: 'd-profile', view: dashViews.profile, label: 'Profile', shell: 'user', auth: true, nav: '/dashboard/profile' },
  { path: /^\/dashboard\/docs$/, id: 'd-docs', view: dashViews.docs, label: 'API Docs', shell: 'user', auth: true, nav: '/dashboard/docs' },

  { path: /^\/admin$/, id: 'a-overview', view: adminViews.overview, label: 'Admin Overview', shell: 'admin', auth: true, admin: true, nav: '/admin' },
  { path: /^\/admin\/users$/, id: 'a-users', view: adminViews.users, label: 'Users', shell: 'admin', auth: true, admin: true, nav: '/admin/users' },
  { path: /^\/admin\/plans$/, id: 'a-plans', view: adminViews.plans, label: 'Plans', shell: 'admin', auth: true, admin: true, nav: '/admin/plans' },
  { path: /^\/admin\/models$/, id: 'a-models', view: adminViews.models, label: 'Models', shell: 'admin', auth: true, admin: true, nav: '/admin/models' },
  { path: /^\/admin\/requests$/, id: 'a-requests', view: adminViews.requests, label: 'Deal Requests', shell: 'admin', auth: true, admin: true, nav: '/admin/requests' },
  { path: /^\/admin\/providers$/, id: 'a-providers', view: adminViews.providers, label: 'Providers', shell: 'admin', auth: true, admin: true, nav: '/admin/providers' },
  { path: /^\/admin\/usage$/, id: 'a-usage', view: adminViews.usage, label: 'Usage', shell: 'admin', auth: true, admin: true, nav: '/admin/usage' },
  { path: /^\/admin\/settings$/, id: 'a-settings', view: adminViews.settings, label: 'Settings', shell: 'admin', auth: true, admin: true, nav: '/admin/settings' },
]

function currentPath() {
  const path = window.location.pathname.replace(/\/+$/, '')
  return path || '/'
}

function matchRoute() {
  const path = currentPath()
  return routes.find((entry) => entry.path.test(path)) || null
}

export function navigate(path, { replace = false } = {}) {
  if (path === currentPath()) return
  if (replace) window.history.replaceState({}, '', path)
  else window.history.pushState({}, '', path)
  render()
}

const initials = (name) =>
  String(name || 'U')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('') || 'U'

const RH_SHELL_LOGO = `<svg width="24" height="24" viewBox="0 0 28 28" fill="none" aria-hidden="true">
  <path d="M14 2.5L24 8.2L14 13.9L4 8.2L14 2.5Z" stroke="#34d399" stroke-width="2.2" stroke-linejoin="round" fill="rgba(16,185,129,0.16)"/>
  <path d="M4 14L14 19.7L24 14" stroke="#10b981" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M4 19.6L14 25.3L24 19.6" stroke="#059669" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`

function brandMarkup() {
  const name = state.site?.name || 'RouterHub'
  return `<a class="rh-side-brand" href="/" data-link>${RH_SHELL_LOGO}<span>${esc(name)}</span></a>`
}

function footer() {
  const name = state.site?.name || 'RouterHub'
  return `<footer class="site-footer"><div class="container footer-bottom">
    <span>© ${new Date().getFullYear()} ${esc(name)}. All rights reserved.</span>
    <span>v${esc(state.site?.version || '1.0')} · Powered by ${esc(name)}</span>
  </div></footer>`
}

function publicShell(route) {
  if (route?.id === 'home' || route?.id === 'login' || route?.id === 'register') {
    return `<div id="view-root"></div>`
  }
  const active = currentPath()
  const navGroup = (title, items) => `
    <div class="rh-nav-group">
      <div class="rh-nav-title">${title}</div>
      ${items
        .map(
          ([href, label, ic]) =>
            `<a href="${href}" data-link class="rh-nav-item ${active === href ? 'active' : ''}">${icon(ic, 15)}<span>${label}</span></a>`,
        )
        .join('')}
    </div>`

  const accountFooter = state.me
    ? `<div class="rh-side-user">
        <div class="rh-avatar">${esc(initials(state.me.name))}</div>
        <div class="rh-side-user-meta">
          <strong>${esc(state.me.name || 'Account')}</strong>
          <span>${esc(state.me.role === 'admin' ? 'Admin' : 'Active plan')}</span>
        </div>
        <a class="rh-side-signin" href="${state.me.role === 'admin' ? '/admin' : '/dashboard'}" data-link>Open</a>
      </div>`
    : `<div class="rh-promo-card">
        <div class="rh-promo-title">Start free with <span>API access</span></div>
        <p>Create a free account to access all connected models and get your API key instantly.</p>
        <a href="/register" data-link class="rh-promo-btn">Create a free account</a>
      </div>
      <div class="rh-side-user">
        <div class="rh-avatar guest">G</div>
        <div class="rh-side-user-meta">
          <strong>Guest</strong>
          <span>Not signed in</span>
        </div>
        <a class="rh-side-signin" href="/login" data-link>Sign in</a>
      </div>`

  return `<div class="rh-layout">
    <aside class="rh-sidebar">
      <div class="rh-sidebar-head">${brandMarkup()}</div>
      <nav class="rh-sidebar-nav">
        ${navGroup('EXPLORE', [
          ['/', 'Home', 'home'],
          ['/models', 'Models', 'layers'],
          ['/pricing', 'Pricing', 'plan'],
        ])}
        ${navGroup('DEVELOPERS', [
          ['/docs', 'API & docs', 'book'],
          ['/contact', 'Contact', 'message'],
        ])}
      </nav>
      <div class="rh-sidebar-foot">${accountFooter}</div>
    </aside>
    <div class="rh-main">
      <main class="rh-content" id="view-root"></main>
      ${footer()}
    </div>
  </div>`
}

const userNav = [
  {
    title: 'Workspace',
    items: [
      ['/dashboard', 'Overview', 'dashboard'],
      ['/dashboard/keys', 'API Keys', 'key'],
      ['/dashboard/providers', 'Providers', 'server'],
      ['/dashboard/usage', 'Usage', 'chart'],
      ['/dashboard/docs', 'API Docs', 'book'],
    ],
  },
  {
    title: 'Account',
    items: [
      ['/dashboard/plan', 'Plan & Billing', 'plan'],
      ['/dashboard/profile', 'Profile', 'user'],
    ],
  },
]

const adminNav = [
  {
    title: 'Admin',
    items: [
      ['/admin', 'Overview', 'dashboard'],
      ['/admin/users', 'Users', 'users'],
      ['/admin/plans', 'Plans', 'plan'],
      ['/admin/models', 'Models', 'layers'],
      ['/admin/requests', 'Deal Requests', 'message'],
      ['/admin/providers', 'Providers', 'server'],
      ['/admin/usage', 'Usage', 'chart'],
      ['/admin/settings', 'Settings', 'settings'],
    ],
  },
  {
    title: 'User panel',
    items: [['/dashboard', 'My Dashboard', 'user']],
  },
]

function sidebar(route, nav, admin) {
  const me = state.me
  return `<aside class="sidebar">
    <div class="sidebar-head">
      ${brandMarkup()}
      ${admin ? `<div class="mt-2">${`<span class="badge badge-red">${icon('shield', 12)} ADMIN PANEL</span>`}</div>` : ''}
    </div>
    <nav class="sidebar-nav">
      ${nav
        .map(
          (group) => `<div class="nav-section">${esc(group.title)}</div>${group.items
            .map(
              ([href, label, iconName]) =>
                `<a class="nav-item ${route.nav === href ? 'active' : ''}" href="${href}" data-link>${icon(iconName, 16)} <span>${esc(label)}</span></a>`,
            )
            .join('')}`,
        )
        .join('')}
      <div class="nav-section">External</div>
      <a class="nav-item" href="/" data-link>${icon('globe', 16)} <span>View website</span></a>
    </nav>
    <div class="sidebar-foot">
      <div class="user-chip">
        <span class="avatar">${esc(initials(me?.name))}</span>
        <div class="grow truncate">
          <div class="small" style="color:var(--text);font-weight:600">${esc(me?.name || '')}</div>
          <div class="tiny truncate muted">${esc(me?.email || '')}</div>
        </div>
      </div>
    </div>
  </aside>`
}

function topbar(route, admin) {
  return `<header class="topbar">
    <div class="grow">
      <div class="crumbs">${admin ? 'Admin' : 'Dashboard'} ${route.nav !== '/dashboard' && route.nav !== '/admin' ? ` / ${esc(route.label)}` : ''}</div>
      <h1>${esc(route.label)}</h1>
    </div>
    ${state.me?.role === 'admin' && !admin ? `<a class="btn btn-outline btn-sm" href="/admin" data-link>${icon('shield', 14)} Admin panel</a>` : ''}
    ${admin ? `<a class="btn btn-ghost btn-sm" href="/dashboard" data-link>${icon('user', 14)} User panel</a>` : ''}
    <button type="button" class="btn btn-ghost btn-sm" data-logout>${icon('logout', 14)} Sign out</button>
  </header>`
}

function appShell(route, nav, admin) {
  return `<div class="app-shell">
    ${sidebar(route, nav, admin)}
    <div class="main-col">
      ${topbar(route, admin)}
      <div class="content"><div class="content-narrow" id="view-root"></div></div>
    </div>
  </div>`
}

function notFoundView() {
  return `<div class="container section center">
    <div style="font-size:64px;font-weight:800" class="gradient-text">404</div>
    <h1>Page not found</h1>
    <p class="muted">The link may be old or mistyped.</p>
    <div class="row" style="justify-content:center"><a class="btn btn-primary" href="/" data-link>Back home</a><a class="btn btn-outline" href="/docs" data-link>Documentation</a></div>
  </div>`
}

function forbiddenView() {
  return `<div class="container section center">
    <div class="card" style="max-width:520px;margin:0 auto">
      <div class="stat-icon" style="margin:0 auto 14px">${icon('lock', 18)}</div>
      <h1 style="font-size:22px">Admin access required</h1>
      <p class="muted">Your account does not have permission to open the admin panel.</p>
      <div class="row" style="justify-content:center"><a class="btn btn-primary" href="/dashboard" data-link>Open dashboard</a><a class="btn btn-outline" href="/" data-link>Back home</a></div>
    </div>
  </div>`
}

async function refreshMe() {
  try {
    state.me = (await api.me()).user
  } catch {
    state.me = null
  }
  return state.me
}

async function render() {
  const route = matchRoute()
  const app = document.getElementById('app')
  if (!route) {
    app.innerHTML = publicShell(null).replace('<main class="page-main" id="view-root"></main>', `<main class="page-main" id="view-root">${notFoundView()}</main>`)
    return
  }
  if (route.auth && !state.me) {
    navigate(`/login?next=${encodeURIComponent(currentPath())}`, { replace: true })
    return
  }
  if (route.admin && state.me?.role !== 'admin') {
    app.innerHTML = publicShell(route).replace('<main class="page-main" id="view-root"></main>', `<main class="page-main" id="view-root">${forbiddenView()}</main>`)
    return
  }
  if (route.shell === 'admin') app.innerHTML = appShell(route, adminNav, true)
  else if (route.shell === 'user') app.innerHTML = appShell(route, userNav, false)
  else app.innerHTML = publicShell(route)

  const root = app.querySelector('#view-root')
  if (route.shell) {
    root.innerHTML = `<div class="grid" style="gap:12px">${'<div class="skeleton" style="height:90px"></div>'.repeat(4)}</div>`
  }
  try {
    await route.view(root, { state, navigate, route, refreshMe })
  } catch (error) {
    if (error && error.status === 401) {
      state.me = null
      navigate('/login', { replace: true })
      return
    }
    root.innerHTML = `<div class="section-sm"><div class="alert alert-danger">${icon('alert', 16)} <span>${esc(error?.message || 'Something went wrong')}</span></div></div>`
  }
}

document.addEventListener('click', (event) => {
  const logout = event.target.closest('[data-logout]')
  if (logout) {
    event.preventDefault()
    api
      .logout()
      .catch(() => {})
      .finally(() => {
        state.me = null
        toast('Signed out', 'success')
        navigate('/')
      })
    return
  }
  const link = event.target.closest('a[data-link]')
  if (!link) return
  if (event.metaKey || event.ctrlKey || event.shiftKey || link.target === '_blank') return
  const href = link.getAttribute('href')
  if (!href || href.startsWith('http') || href.startsWith('#')) return
  event.preventDefault()
  navigate(href)
})

window.addEventListener('popstate', render)

async function boot() {
  const results = await Promise.allSettled([api.site(), api.me()])
  if (results[0].status === 'fulfilled') state.site = results[0].value
  if (results[1].status === 'fulfilled') state.me = results[1].value.user
  state.ready = true
  document.title = `${state.site?.name || 'Reseller Web2'} · ${state.site?.tagline || 'AI models, one clean API'}`
  render()
}

boot()
