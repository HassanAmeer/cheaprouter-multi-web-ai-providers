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

export async function login(root, ctx) {
  const next = new URLSearchParams(window.location.search).get('next') || '/dashboard'
  root.innerHTML = `
  <div class="auth-wrap"><div class="auth-card card">
    <div class="stat-icon mb-2">${icon('lock', 18)}</div>
    <h1>Welcome back</h1>
    <p class="muted small">Sign in to manage your keys, providers and usage.</p>
    <form id="login-form" class="mt-2">
      <div class="field"><label for="login-email">Email</label><input id="login-email" class="input" type="email" autocomplete="email" required placeholder="you@example.com" /></div>
      <div class="field"><label for="login-password">Password</label><input id="login-password" class="input" type="password" autocomplete="current-password" required placeholder="••••••••" /></div>
      <div id="login-status"></div>
      <button class="btn btn-primary btn-block mt-2" type="submit">Sign in ${icon('arrowRight', 15)}</button>
    </form>
    <div class="auth-alt">New here? <a href="/register" data-link>Create an account</a></div>
  </div></div>`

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
  if (ctx.state.site && ctx.state.site.registrationEnabled === false) {
    root.innerHTML = `<div class="auth-wrap"><div class="auth-card card center">
      <div class="stat-icon" style="margin:0 auto 14px">${icon('lock', 18)}</div>
      <h1>Registration is closed</h1>
      <p class="muted">This deployment is not accepting new accounts right now.</p>
      <a class="btn btn-outline" href="/contact" data-link>Contact us</a>
    </div></div>`
    return
  }
  root.innerHTML = `
  <div class="auth-wrap"><div class="auth-card card">
    <div class="stat-icon mb-2">${icon('rocket', 18)}</div>
    <h1>Create your account</h1>
    <p class="muted small">Free plan included. Your first API key is created automatically.</p>
    <form id="register-form" class="mt-2">
      <div class="field"><label for="reg-name">Name</label><input id="reg-name" class="input" required minlength="2" autocomplete="name" placeholder="Your name" /></div>
      <div class="field"><label for="reg-email">Email</label><input id="reg-email" class="input" type="email" required autocomplete="email" placeholder="you@example.com" /></div>
      <div class="field"><label for="reg-password">Password</label><input id="reg-password" class="input" type="password" required minlength="6" autocomplete="new-password" placeholder="At least 6 characters" /></div>
      <div class="field"><label for="reg-confirm">Confirm password</label><input id="reg-confirm" class="input" type="password" required minlength="6" autocomplete="new-password" placeholder="Repeat password" /></div>
      <div id="register-status"></div>
      <button class="btn btn-primary btn-block mt-2" type="submit">Create account ${icon('arrowRight', 15)}</button>
    </form>
    <div class="auth-alt">Already have an account? <a href="/login" data-link>Sign in</a></div>
  </div></div>`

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
