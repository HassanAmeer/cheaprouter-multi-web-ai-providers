<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte'
  import { api } from '../api/client'

  let {
    onSuccess,
  }: {
    onSuccess?: () => void
  } = $props()

  let password = $state('')
  let newPassword = $state('')
  let showPassword = $state(false)
  let isLoading = $state(false)
  let errorMessage = $state('')
  let errorTimer: ReturnType<typeof setTimeout> | undefined
  let resetHint = $state('')
  let retryAfter = $state(0)
  let hasPassword = $state<boolean | null>(null)
  // Whether "pppp" is the password the server will actually accept. Only true
  // when no password has been stored and INITIAL_PASSWORD is unset; the hint
  // below must not advertise a password the backend will reject.
  let defaultPasswordActive = $state(false)
  let authMode = $state('password')
  let ssoType = $state('oidc')
  let oidcConfigured = $state(false)
  let oidcLoginLabel = $state('Sign in with OIDC')
  let samlConfigured = $state(false)
  let samlLoginLabel = $state('Sign in with SAML SSO')
  let mustChange = $state(false)

  // Show a login error in place of the hint line for a few seconds, then
  // restore the hint instead of leaving the message stuck on screen.
  function flashLoginError(message: string, durationMs = 4000) {
    errorMessage = message
    if (errorTimer) clearTimeout(errorTimer)
    errorTimer = setTimeout(() => {
      errorMessage = ''
      errorTimer = undefined
    }, durationMs)
  }

  function clearLoginError() {
    if (errorTimer) clearTimeout(errorTimer)
    errorTimer = undefined
    errorMessage = ''
  }

  onDestroy(() => {
    if (errorTimer) clearTimeout(errorTimer)
  })

  // Countdown for rate-limit lockout (upstream retryAfter).
  $effect(() => {
    if (retryAfter <= 0) return
    const id = setInterval(() => {
      retryAfter = retryAfter > 0 ? retryAfter - 1 : 0
    }, 1000)
    return () => clearInterval(id)
  })

  onMount(() => {
    // Surface SSO callback failures (?error=...) like upstream /login.
    const queryError = new URLSearchParams(window.location.search).get('error')
    if (queryError) errorMessage = queryError
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 5000)
    fetch('/api/auth/status', { signal: controller.signal })
      .then(async (res) => {
        clearTimeout(timeoutId)

        if (!res.ok) {
          // Safe fallback to avoid an infinite loading state.
          hasPassword = true
          tick().then(focusPasswordField)
          return
        }
        const data = await res.json()
        if (data.authenticated === true || data.requireLogin === false) {
          if (onSuccess) {
            onSuccess()
          } else {
            window.location.assign('/dashboard')
          }
          return
        }
        hasPassword = !!data.hasPassword
        defaultPasswordActive = data.defaultPasswordActive === true
        authMode = data.authMode || 'password'
        ssoType = data.ssoType || 'oidc'
        oidcConfigured = data.oidcConfigured === true
        oidcLoginLabel = data.oidcLoginLabel || 'Sign in with OIDC'
        samlConfigured = data.samlConfigured === true
        samlLoginLabel = data.samlLoginLabel || 'Sign in with SAML SSO'
        // The form only exists once hasPassword has left null, so focus it as
        // soon as the state that reveals it has been applied.
        tick().then(focusPasswordField)
      })
      .catch(() => {
        clearTimeout(timeoutId)
        hasPassword = true
        tick().then(focusPasswordField)
      })
  })

  // Focus the field the user has to type into, once the form is on screen.
  //
  // The `autofocus` attribute was the obvious way to do this and it warned in
  // the console: "Autofocus processing was blocked because a document already
  // has a focused element." Reached from /dashboard without a session the app
  // mounts this view beside the page it was already showing, and the browser
  // resolves autofocus per document — the body had already taken focus, so the
  // attribute was refused. Asking for focus after mount gets the same result
  // without asking the browser to arbitrate.
  function focusPasswordField() {
    document.querySelector<HTMLElement>('#login-password')?.focus()
  }

  type LoginFailure = Error & {
    retryAfter?: number
    resetHint?: string
    mustChangePassword?: boolean
  }

  async function handleSubmit(e: SubmitEvent) {
    e.preventDefault()
    if (!password.trim() || isLoading || retryAfter > 0) return

    isLoading = true
    clearLoginError()
    resetHint = ''

    try {
      const res = await api.login(password)
      if (res.success) {
        if (onSuccess) {
          onSuccess()
        } else {
          window.location.assign('/dashboard')
        }
      } else {
        flashLoginError(res.error || 'Invalid password')
      }
    } catch (err: unknown) {
      const failure = err as LoginFailure
      if (failure?.mustChangePassword) {
        // Remote fresh install on the well-known default: rotate first. The
        // login attempt never issues a session, so set the new password from
        // the local host (or set INITIAL_PASSWORD) before retrying.
        mustChange = true
        errorMessage = err instanceof Error ? err.message : 'Default password must be changed before remote access.'
      } else {
        flashLoginError(err instanceof Error ? err.message : 'Invalid password')
        if (typeof failure?.retryAfter === 'number') retryAfter = failure.retryAfter
        if (typeof failure?.resetHint === 'string') resetHint = failure.resetHint
      }
    } finally {
      isLoading = false
    }
  }

  // Force a new password before entering the dashboard (default + remote).
  async function handleSetNewPassword(e: SubmitEvent) {
    e.preventDefault()
    if (!newPassword || isLoading) return

    isLoading = true
    errorMessage = ''

    try {
      const res = await api.login(password, newPassword)
      if (res.success) {
        if (onSuccess) {
          onSuccess()
        } else {
          window.location.assign('/dashboard')
        }
      } else {
        errorMessage = res.error || 'Failed to set password'
      }
    } catch (err: unknown) {
      errorMessage = err instanceof Error ? err.message : 'Failed to set password'
    } finally {
      isLoading = false
    }
  }

  function handleOidcLogin() {
    window.location.href = '/api/auth/oidc/start'
  }

  function handleSamlLogin() {
    window.location.href = '/api/auth/saml/start'
  }

  const isSsoEnabled = $derived(['sso', 'oidc', 'saml', 'both'].includes(authMode))
  const activeSsoType = $derived(ssoType || (authMode === 'saml' ? 'saml' : 'oidc'))
  const samlAvailable = $derived(isSsoEnabled && activeSsoType === 'saml' && samlConfigured)
  const oidcAvailable = $derived(isSsoEnabled && activeSsoType === 'oidc' && oidcConfigured)
  const ssoAvailable = $derived(samlAvailable || oidcAvailable)
  const passwordAvailable = $derived(authMode === 'password' || authMode === 'both' || !ssoAvailable)
</script>

<div class="min-h-screen flex items-center justify-center bg-black p-4 relative overflow-hidden">
  <img
    src="/login-bg.jpg"
    alt=""
    aria-hidden="true"
    class="login-bg-rise pointer-events-none select-none fixed inset-0 w-full h-full object-cover object-bottom"
  />
  <div
    class="pointer-events-none fixed inset-0 bg-gradient-to-b from-black/55 via-black/20 to-transparent"
    aria-hidden="true"
  ></div>

  <div class="relative z-10 w-full max-w-[390px] translate-y-8 sm:translate-y-12">
    {#if hasPassword === null}
      <div class="text-center">
        <div class="inline-block animate-spin rounded-full h-8 w-8 border-2 border-brand-500/20 border-t-brand-500"></div>
        <p class="text-text-muted mt-4 text-sm">Loading...</p>
      </div>
    {:else}
      <!-- CheapRouter Logo & Branding -->
      <div class="login-logo-drop text-center mb-7 flex flex-col items-center">
        <img src="/logo.png" alt="CheapRouter" class="size-32 object-contain mb-3 drop-shadow-[0_12px_32px_rgba(168,85,247,0.35)]" />
        <h1 class="cheaprouter-shimmer text-5xl font-extrabold tracking-tight leading-tight">CheapRouter</h1>
      </div>

      <!-- Transparent gradient blurry glass card -->
      <div class="login-card-rise bg-gradient-to-b from-white/[0.10] via-brand-500/[0.08] to-black/30 backdrop-blur-2xl border border-white/15 rounded-[28px] shadow-[0_24px_64px_-16px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.14)] px-6 pt-6 pb-[7px]">
        {#if mustChange || !hasPassword}
          <form onsubmit={handleSetNewPassword} class="flex flex-col gap-4">
            <div class="flex flex-col gap-2">
              <label for="login-new-password" class="text-[12px] font-semibold text-text-muted px-1">
                {mustChange ? 'New Password' : 'Create Password'}
              </label>
              <div class="relative">
                <input
                  id="login-new-password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Enter new password"
                  bind:value={newPassword}
                  required
                  minlength="4"
                  data-login-focus
                  class="w-full h-12 rounded-[16px] bg-surface-2/85 border border-white/10 px-4 pr-11 text-[15px] text-text-main placeholder:text-text-subtle/70 shadow-inner focus:outline-none focus:ring-2 focus:ring-brand-500/40 focus:border-brand-500/60 transition-all"
                />
                <button
                  type="button"
                  onclick={() => (showPassword = !showPassword)}
                  class="absolute inset-y-0 right-0 flex items-center pr-3.5 text-text-muted hover:text-text-main transition-colors cursor-pointer"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  <span class="material-symbols-outlined text-[19px]">
                    {showPassword ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>
              {#if errorMessage}
                <p class="text-xs text-red-400 px-1">{errorMessage}</p>
              {/if}
              <p class="text-[11px] text-text-muted px-1">
                {mustChange ? 'Create a new password to secure your dashboard' : 'Set a password to protect your SQLite dashboard'}
              </p>
            </div>
            <button
              type="submit"
              disabled={isLoading || newPassword.length < 4}
              class="w-full h-12 px-4 text-[15px] rounded-[16px] font-semibold bg-brand-500 hover:bg-brand-600 active:scale-[0.99] text-white shadow-[0_8px_20px_-6px_rgba(99,102,241,0.55)] disabled:bg-surface-3 disabled:text-text-muted disabled:shadow-none disabled:cursor-not-allowed transition-all flex items-center justify-center gap-2 cursor-pointer"
            >
              {#if isLoading}
                <span class="inline-block animate-spin rounded-full h-4 w-4 border-2 border-white/25 border-t-white"></span>
                <span>Saving...</span>
              {:else}
                <span>Save &amp; Continue</span>
              {/if}
            </button>
          </form>
        {:else}
          <div class="flex flex-col gap-4">
            {#if samlAvailable}
              <button
                type="button"
                onclick={handleSamlLogin}
                class="w-full h-12 px-4 text-[15px] rounded-[16px] font-semibold bg-brand-500 hover:bg-brand-600 text-white shadow-sm transition-all cursor-pointer"
              >
                {samlLoginLabel}
              </button>
            {/if}

            {#if oidcAvailable}
              <button
                type="button"
                onclick={handleOidcLogin}
                class="w-full h-12 px-4 text-[15px] rounded-[16px] font-semibold bg-brand-500 hover:bg-brand-600 text-white shadow-sm transition-all cursor-pointer"
              >
                {oidcLoginLabel}
              </button>
            {/if}

            {#if ssoAvailable && passwordAvailable}
              <div class="h-px bg-border-subtle"></div>
            {/if}

            {#if passwordAvailable}
              <form onsubmit={handleSubmit} class="flex flex-col gap-2.5">
                <div class="relative flex items-center">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Enter password"
                    aria-label="Password"
                    bind:value={password}
                    oninput={() => errorMessage && clearLoginError()}
                    required
                    data-login-focus
                    class="w-full h-12 rounded-full bg-surface-2/85 border border-white/15 pl-5 pr-24 text-[15px] text-text-main placeholder:text-text-subtle/70 shadow-inner focus:outline-none focus:ring-2 focus:ring-brand-500/40 focus:border-brand-500/60 transition-all"
                  />
                  <div class="absolute inset-y-0 right-1.5 flex items-center gap-1">
                    <button
                      type="button"
                      onclick={() => (showPassword = !showPassword)}
                      class="flex h-9 w-9 items-center justify-center rounded-full text-text-muted hover:text-text-main hover:bg-white/10 transition-colors cursor-pointer"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      <span class="material-symbols-outlined text-[18px]">
                        {showPassword ? 'visibility_off' : 'visibility'}
                      </span>
                    </button>
                    <button
                      type="submit"
                      disabled={isLoading || !password || retryAfter > 0}
                      aria-label="Sign in"
                      class="flex h-9 w-9 items-center justify-center rounded-full bg-brand-500 hover:bg-brand-600 text-white shadow-[0_4px_14px_rgba(168,85,247,0.45)] disabled:bg-white/10 disabled:text-text-muted disabled:shadow-none disabled:cursor-not-allowed transition-all cursor-pointer"
                    >
                      {#if isLoading}
                        <span class="inline-block animate-spin rounded-full h-4 w-4 border-2 border-white/25 border-t-white"></span>
                      {:else}
                        <span class="material-symbols-outlined text-[18px]">arrow_forward</span>
                      {/if}
                    </button>
                  </div>
                </div>
                <p
                  class="min-h-[11px] text-[11px] leading-none text-center px-1 transition-colors"
                  class:text-red-400={!!errorMessage}
                  class:text-text-muted={!errorMessage}
                  aria-live="polite"
                >
                  {errorMessage || 'Enter your password to unlock the dashboard'}
                </p>
                {#if retryAfter > 0}
                  <p class="text-xs text-amber-400 text-center px-1">
                    Locked. Retry in <span class="font-mono">{retryAfter}s</span>.
                  </p>
                {/if}
                {#if resetHint}
                  <p class="text-xs text-text-muted text-center px-1">{resetHint}</p>
                {/if}
              </form>
            {:else if errorMessage}
              <p class="text-xs text-red-400">{errorMessage}</p>
            {/if}
          </div>
        {/if}
      </div>
    {/if}
  </div>

  {#if hasPassword !== null}
    <footer class="pointer-events-none fixed inset-x-0 bottom-5 z-10 px-4 text-center">
      <p class="footer-silver-shimmer text-xs font-medium tracking-wide">
        Sale your providers by multiple projects
      </p>
    </footer>
  {/if}
</div>

<style>
  @keyframes loginBgRise {
    from {
      opacity: 0;
      transform: translateY(42px) scale(1.05);
    }
    to {
      opacity: 0.95;
      transform: translateY(0) scale(1);
    }
  }

  @keyframes loginLogoDropZoom {
    0% {
      opacity: 0;
      transform: translateY(-34px) scale(0.78);
    }
    65% {
      opacity: 1;
      transform: translateY(4px) scale(1.06);
    }
    100% {
      opacity: 1;
      transform: translateY(0) scale(1.02);
    }
  }

  @keyframes loginCardRise {
    from {
      opacity: 0;
      transform: translateY(22px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .login-bg-rise {
    animation: loginBgRise 1.1s cubic-bezier(0.16, 1, 0.3, 1) forwards;
  }

  .login-logo-drop {
    animation: loginLogoDropZoom 0.95s cubic-bezier(0.16, 1, 0.3, 1) both;
  }

  .login-card-rise {
    animation: loginCardRise 0.8s cubic-bezier(0.16, 1, 0.3, 1) 0.14s both;
  }

  @keyframes cheaprouterShimmer {
    0% {
      background-position: 0% 50%;
    }
    100% {
      background-position: 200% 50%;
    }
  }

  .cheaprouter-shimmer {
    background: linear-gradient(
      90deg,
      #e2e8f0 0%,
      #c084fc 22%,
      #f8fafc 45%,
      #a855f7 68%,
      #e2e8f0 100%
    );
    background-size: 200% auto;
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    animation: cheaprouterShimmer 3.6s linear infinite;
  }

  @keyframes footerSilverShimmer {
    from {
      background-position: 200% 50%, 0 0;
    }
    to {
      background-position: 0% 50%, 0 0;
    }
  }

  /* Grey text with a subtle 30%-opacity theme-purple + silver-grey
     shimmer passing over it. No white anywhere: the base layer is a
     solid grey and the moving layer only lightens it slightly.
     background-position runs high -> low so the highlight travels
     left to right across the text. */
  .footer-silver-shimmer {
    background-image:
      linear-gradient(
        90deg,
        rgba(168, 85, 247, 0) 0%,
        rgba(168, 85, 247, 0.3) 36%,
        rgba(203, 213, 225, 0.3) 50%,
        rgba(168, 85, 247, 0.3) 64%,
        rgba(168, 85, 247, 0) 100%
      ),
      linear-gradient(rgba(148, 163, 184, 0.3), rgba(148, 163, 184, 0.3));
    background-size: 200% 100%, 100% 100%;
    background-repeat: repeat, repeat;
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    animation: footerSilverShimmer 5.5s linear infinite;
    will-change: background-position;
  }

  @media (prefers-reduced-motion: reduce) {
    .login-bg-rise,
    .login-logo-drop,
    .login-card-rise,
    .cheaprouter-shimmer,
    .footer-silver-shimmer {
      animation: none;
    }
  }
</style>
