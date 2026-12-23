// Sign in and sign up.
import { api } from '../api.js'
import { esc, icon, openModal, copyText, toast } from '../ui.js'

function showKeyOnce(key, title = 'Your API key') {
  const modal = openModal({
    title,
    body: `
      <div class="alert alert-warn mb-2">${icon('alert', 16)} <span>This key is shown in full only once. Store it somewhere safe.</span></div>
      <div class="copy-field"><code>${esc(key)}</code><button type="button" class="btn btn-outline btn-sm" data-copy-key>${icon('copy', 13)} Copy</button></div>`,
    footer: `<button type="button" class="btn btn-primary" data-modal-close>I saved it</button>`,
  })
  modal.el.querySelector('[data-copy-key]').addEventListener('click', () => copyText(key, 'API key copied'))
}

const RH_LOGO = `
<svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
  <path d="M14 2.5L24 8.2L14 13.9L4 8.2L14 2.5Z" stroke="#34d399" stroke-width="2.2" stroke-linejoin="round" fill="rgba(16,185,129,0.16)"/>
  <path d="M4 14L14 19.7L24 14" stroke="#10b981" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M4 19.6L14 25.3L24 19.6" stroke="#059669" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`

const ICON_USER = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20c1.8-4 14.2-4 16 0"/></svg>`
const ICON_MAIL = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>`
const ICON_LOCK = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`
const ICON_EYE = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`
const ICON_BACK = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>`

function wirePasswordToggles(root) {
  root.querySelectorAll('[data-toggle-pw]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = root.querySelector(`#${btn.dataset.togglePw}`)
      if (!target) return
      target.type = target.type === 'password' ? 'text' : 'password'
    })
  })
}

export async function login(root, ctx) {
  const next = new URLSearchParams(window.location.search).get('next') || '/dashboard'
  const siteName = (ctx.state.site && ctx.state.site.siteName) || 'RouterHub'
  root.innerHTML = `
  <div class="rh-auth-page">
    <div class="rh-auth-shell">
      <div class="rh-auth-topbar">
        <a href="/" data-link class="rh-back-btn" aria-label="Back to home">${ICON_BACK}</a>
        <h1 class="rh-auth-heading">Sign in to your account</h1>
        <span class="rh-back-spacer" aria-hidden="true"></span>
      </div>
      <div class="rh-auth-card">
        <div class="rh-brand">
          ${RH_LOGO}
          <span>${esc(siteName)}</span>
        </div>
        <p class="rh-subtitle">Sign in to manage your API keys, providers and usage.</p>
        <form id="login-form" class="rh-form">
          <div class="rh-field">
            <label for="login-email">Email</label>
            <div class="rh-input-wrap">
              <span class="rh-input-icon">${ICON_MAIL}</span>
              <input id="login-email" class="rh-input" type="email" autocomplete="email" required placeholder="you@example.com" />
            </div>
          </div>
          <div class="rh-field">
            <label for="login-password">Password</label>
            <div class="rh-input-wrap">
              <span class="rh-input-icon">${ICON_LOCK}</span>
              <input id="login-password" class="rh-input has-action" type="password" autocomplete="current-password" required placeholder="••••••••" />
              <button type="button" class="rh-pw-toggle" data-toggle-pw="login-password" aria-label="Toggle password">${ICON_EYE}</button>
            </div>
          </div>
          <div id="login-status"></div>
          <button class="rh-submit-btn" type="submit">Sign in</button>
        </form>
        <div class="rh-divider"><span>OR</span></div>
        <a href="/register" data-link class="rh-alt-btn">Create a free account</a>
        <div class="rh-switch">New here? <a href="/register" data-link>Create account</a></div>
      </div>
      <p class="rh-legal">
        By continuing, you agree to our <a href="/docs" data-link>Terms of Service</a> and <a href="/docs" data-link>Privacy Policy</a>.
      </p>
    </div>
  </div>`

  wirePasswordToggles(root)

  root.querySelector('#login-form').addEventListener('submit', async (event) => {
    event.preventDefault()
    const button = event.target.querySelector('button[type=submit]')
    const status = root.querySelector('#login-status')
    button.disabled = true
    status.innerHTML = ''
    try {
      const data = await api.login({
        email: root.querySelector('#login-email').value.trim(),
        password: root.querySelector('#login-password').value,
      })
      ctx.state.me = data.user
      toast(`Welcome back, ${data.user.name || 'there'}`, 'success')
      ctx.navigate(data.user.role === 'admin' && next === '/dashboard' ? '/admin' : next, { replace: true })
    } catch (error) {
      status.innerHTML = `<div class="form-error">${esc(error.message)}</div>`
      button.disabled = false
    }
  })
}

export async function register(root, ctx) {
  const siteName = (ctx.state.site && ctx.state.site.siteName) || 'RouterHub'
  if (ctx.state.site && ctx.state.site.registrationEnabled === false) {
    root.innerHTML = `<div class="rh-auth-page"><div class="rh-auth-shell"><div class="rh-auth-card center">
      <div class="rh-brand">${RH_LOGO}<span>${esc(siteName)}</span></div>
      <h1 style="font-size:20px;margin:10px 0 8px">Registration is closed</h1>
      <p class="rh-subtitle">This deployment is not accepting new accounts right now.</p>
      <a class="rh-alt-btn" href="/contact" data-link>Contact us</a>
    </div></div></div>`
    return
  }
  root.innerHTML = `
  <div class="rh-auth-page">
    <div class="rh-auth-shell">
      <div class="rh-auth-topbar">
        <a href="/" data-link class="rh-back-btn" aria-label="Back to home">${ICON_BACK}</a>
        <h1 class="rh-auth-heading">Create your account</h1>
        <span class="rh-back-spacer" aria-hidden="true"></span>
      </div>
      <div class="rh-auth-card">
        <div class="rh-brand">
          ${RH_LOGO}
          <span>${esc(siteName)}</span>
        </div>
        <p class="rh-subtitle">Create a free account. Your first API key is ready instantly.</p>
        <form id="register-form" class="rh-form">
          <div class="rh-field">
            <label for="reg-name">Username</label>
            <div class="rh-input-wrap">
              <span class="rh-input-icon">${ICON_USER}</span>
              <input id="reg-name" class="rh-input" required minlength="2" autocomplete="name" placeholder="Your name" />
            </div>
          </div>
          <div class="rh-field">
            <label for="reg-email">Email</label>
            <div class="rh-input-wrap">
              <span class="rh-input-icon">${ICON_MAIL}</span>
              <input id="reg-email" class="rh-input" type="email" required autocomplete="email" placeholder="you@example.com" />
            </div>
          </div>
          <div class="rh-field">
            <label for="reg-password">Password</label>
            <div class="rh-input-wrap">
              <span class="rh-input-icon">${ICON_LOCK}</span>
              <input id="reg-password" class="rh-input has-action" type="password" required minlength="6" autocomplete="new-password" placeholder="••••••••" />
              <button type="button" class="rh-pw-toggle" data-toggle-pw="reg-password" aria-label="Toggle password">${ICON_EYE}</button>
            </div>
          </div>
          <div class="rh-field">
            <label for="reg-confirm">Confirm password</label>
            <div class="rh-input-wrap">
              <span class="rh-input-icon">${ICON_LOCK}</span>
              <input id="reg-confirm" class="rh-input has-action" type="password" required minlength="6" autocomplete="new-password" placeholder="Repeat password" />
              <button type="button" class="rh-pw-toggle" data-toggle-pw="reg-confirm" aria-label="Toggle password">${ICON_EYE}</button>
            </div>
          </div>
          <div id="register-status"></div>
          <button class="rh-submit-btn" type="submit">Create account</button>
        </form>
        <div class="rh-divider"><span>OR</span></div>
        <a href="/login" data-link class="rh-alt-btn">Sign in with existing account</a>
        <div class="rh-switch">Already have an account? <a href="/login" data-link>Sign in</a></div>
      </div>
      <p class="rh-legal">
        By continuing, you agree to our <a href="/docs" data-link>Terms of Service</a> and <a href="/docs" data-link>Privacy Policy</a> and confirm you are at least 18.
      </p>
    </div>
  </div>`

  wirePasswordToggles(root)

  root.querySelector('#register-form').addEventListener('submit', async (event) => {
    event.preventDefault()
    const button = event.target.querySelector('button[type=submit]')
    const status = root.querySelector('#register-status')
    const password = root.querySelector('#reg-password').value
    if (password !== root.querySelector('#reg-confirm').value) {
      status.innerHTML = `<div class="form-error">Passwords do not match</div>`
      return
    }
    button.disabled = true
    status.innerHTML = ''
    try {
      const data = await api.register({
        name: root.querySelector('#reg-name').value.trim(),
        email: root.querySelector('#reg-email').value.trim(),
        password,
      })
      ctx.state.me = data.user
      if (data.apiKey) showKeyOnce(data.apiKey, 'Your first API key')
      toast('Account created', 'success')
      ctx.navigate('/dashboard', { replace: true })
    } catch (error) {
      status.innerHTML = `<div class="form-error">${esc(error.message)}</div>`
      button.disabled = false
    }
  })
}
