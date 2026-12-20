// reseller-web2 SPA: history routing, layout shells and view mounting.
import { api } from './api.js'
import { esc, icon, toast } from './ui.js'
import * as publicViews from './views/public.js'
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

function brandMarkup() {
  const name = state.site?.name || 'Reseller Web2'
  return `<a class="brand" href="/" data-link><span class="brand-mark">R</span><span>${esc(name)}</span></a>`
}

function header(route) {
  const links = [
    ['/', 'Home'],
    ['/pricing', 'Pricing'],
    ['/models', 'Models'],
    ['/docs', 'Docs'],
    ['/contact', 'Contact'],
  ]
  const actions = state.me
    ? `<a class="btn btn-ghost" href="/dashboard" data-link>Dashboard</a>
       <a class="btn btn-primary" href="${state.me.role === 'admin' ? '/admin' : '/dashboard'}" data-link>${icon('user', 15)} ${esc(state.me.name || 'Account')}</a>`
    : `<a class="btn btn-ghost" href="/login" data-link>Sign in</a>
       <a class="btn btn-primary" href="/register" data-link>Get started ${icon('arrowRight', 15)}</a>`
  return `<header class="site-header"><div class="container">
    ${brandMarkup()}
    <nav class="site-nav">${links
      .map(([href, label]) => `<a href="${href}" data-link class="${route?.id === label.toLowerCase() ? 'active' : ''}">${label}</a>`)
      .join('')}</nav>
    <div class="header-actions">${actions}</div>
  </div></header>`
}

function footer() {
  const name = state.site?.name || 'Reseller Web2'
  return `<footer class="site-footer"><div class="container">
    <div>
      ${brandMarkup()}
      <p class="mt-2 small" style="max-width:280px">${esc(state.site?.tagline || 'AI models, one clean API')}. Resell text, code, vision, image, video, audio, TTS, STT, embeddings and search from a single gateway.</p>
    </div>
    <div><h4>Product</h4>
      <a href="/models" data-link>AI Models</a>
      <a href="/pricing" data-link>Pricing</a>
      <a href="/docs" data-link>Documentation</a>
      <a href="/docs#quickstart" data-link>Quickstart</a>
    </div>
    <div><h4>Company</h4>
      <a href="/contact" data-link>Contact sales</a>
      <a href="/contact" data-link>Support</a>
      <a href="/pricing" data-link>Enterprise deals</a>
    </div>
    <div><h4>Account</h4>
      <a href="/login" data-link>Sign in</a>
      <a href="/register" data-link>Create account</a>
      <a href="/dashboard" data-link>Dashboard</a>
    </div>
  </div>
  <div class="container footer-bottom">
    <span>© ${new Date().getFullYear()} ${esc(name)}. All rights reserved.</span>
    <span>v${esc(state.site?.version || '1.0')} · Bun + SQLite</span>
  </div></footer>`
}

function publicShell(route) {
  return `<div class="page">${header(route)}<main class="page-main" id="view-root"></main>${footer()}</div>`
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
