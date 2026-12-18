<script lang="ts">
  import { onMount } from 'svelte'
  import { Check, Save, MessageSquare, Lock, Eye, EyeOff } from 'lucide-svelte'
  import {
    DEFAULT_TEST_BUTTON_MESSAGE,
    getDefaultTestButtonMessage,
    setDefaultTestButtonMessage,
  } from '../lib/testMessage'
  import { notifications } from '../lib/notifications'

  let testMessage = $state(getDefaultTestButtonMessage())
  let saved = $state(false)

  // Admin Password state (SQLite-backed, mandatory login)
  let hasPassword = $state(false)
  let currentPassword = $state('')
  let newPassword = $state('')
  let confirmPassword = $state('')
  let showPasswords = $state(false)
  let savingPassword = $state(false)
  let passwordError = $state('')

  onMount(async () => {
    try {
      const res = await fetch('/api/auth/status')
      if (res.ok) {
        const data = await res.json()
        hasPassword = Boolean(data.hasPassword)
      }
    } catch {
      // ignore initial status fetch error
    }
  })

  async function handleSave(e: SubmitEvent) {
    e.preventDefault()
    const next = setDefaultTestButtonMessage(testMessage)
    testMessage = next
    saved = true
    notifications.success('Default test button message saved')
    setTimeout(() => {
      saved = false
    }, 2000)
  }

  async function handlePasswordUpdate(e: SubmitEvent) {
    e.preventDefault()
    passwordError = ''
    if (!newPassword || newPassword.length < 4) {
      passwordError = 'New password must be at least 4 characters.'
      return
    }
    if (newPassword !== confirmPassword) {
      passwordError = 'New password and confirmation do not match.'
      return
    }
    savingPassword = true
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        passwordError = data.error || 'Failed to update password'
        notifications.error(passwordError)
        return
      }
      hasPassword = true
      currentPassword = ''
      newPassword = ''
      confirmPassword = ''
      notifications.success('Admin password updated in SQLite')
    } catch (err) {
      passwordError = err instanceof Error ? err.message : 'Failed to update password'
      notifications.error(passwordError)
    } finally {
      savingPassword = false
    }
  }
</script>

<div class="space-y-6">
  <div class="flex items-center justify-between">
    <div>
      <h1 class="text-xl font-bold text-text-main tracking-tight">Settings</h1>
      <p class="text-xs text-text-muted mt-0.5">
        Manage admin password and default dashboard settings
      </p>
    </div>
  </div>

  <!-- Admin Password Change (Mandatory Login) -->
  <div class="max-w-2xl rounded-xl border border-border-subtle bg-surface p-5 space-y-4">
    <div class="flex items-center justify-between">
      <div class="flex items-center gap-2.5">
        <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-500/15 text-brand-400">
          <Lock class="h-4 w-4" />
        </div>
        <div>
          <h2 class="text-sm font-semibold text-text-main">
            {hasPassword ? 'Change Admin Password' : 'Set Admin Password'}
          </h2>
          <p class="text-xs text-text-muted">CheapRouter login password (30-minute session)</p>
        </div>
      </div>
      <button
        type="button"
        onclick={() => (showPasswords = !showPasswords)}
        class="inline-flex items-center gap-1 text-[11px] text-text-muted hover:text-text-main cursor-pointer"
      >
        {#if showPasswords}
          <EyeOff class="h-3.5 w-3.5" />
          <span>Hide</span>
        {:else}
          <Eye class="h-3.5 w-3.5" />
          <span>Show</span>
        {/if}
      </button>
    </div>

    <form onsubmit={handlePasswordUpdate} class="space-y-3.5">
      {#if hasPassword}
        <input
          type={showPasswords ? 'text' : 'password'}
          bind:value={currentPassword}
          placeholder="Current password"
          required
          class="w-full h-11 rounded-[14px] border border-border-subtle bg-surface-2/85 px-4 text-sm text-text-main placeholder:text-text-subtle focus:border-brand-500/60 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
        />
      {/if}

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <input
          type={showPasswords ? 'text' : 'password'}
          bind:value={newPassword}
          placeholder="New password (min 4 chars)"
          required
          minlength="4"
          class="w-full h-11 rounded-[14px] border border-border-subtle bg-surface-2/85 px-4 text-sm text-text-main placeholder:text-text-subtle focus:border-brand-500/60 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
        />
        <input
          type={showPasswords ? 'text' : 'password'}
          bind:value={confirmPassword}
          placeholder="Confirm new password"
          required
          minlength="4"
          class="w-full h-11 rounded-[14px] border border-border-subtle bg-surface-2/85 px-4 text-sm text-text-main placeholder:text-text-subtle focus:border-brand-500/60 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
        />
      </div>

      {#if passwordError}
        <p class="text-xs text-red-400">{passwordError}</p>
      {/if}

      <div class="flex justify-end">
        <button
          type="submit"
          disabled={savingPassword || !newPassword || !confirmPassword}
          class="inline-flex h-10 items-center gap-1.5 rounded-[12px] bg-brand-500 px-4 text-xs font-semibold text-white hover:bg-brand-600 transition-colors cursor-pointer disabled:opacity-50"
        >
          <Save class="h-3.5 w-3.5" />
          <span>{savingPassword ? 'Updating...' : hasPassword ? 'Update Password' : 'Save Password'}</span>
        </button>
      </div>
    </form>
  </div>

  <!-- Default Test Button Message -->
  <form
    onsubmit={handleSave}
    class="max-w-2xl rounded-xl border border-border-subtle bg-surface p-5 space-y-4"
  >
    <div class="flex items-center gap-2 text-sm font-semibold text-text-main">
      <MessageSquare class="w-4 h-4 text-primary" />
      <label for="default-test-message-input">Default Test Button Message</label>
    </div>

    <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
      <input
        id="default-test-message-input"
        type="text"
        bind:value={testMessage}
        placeholder={DEFAULT_TEST_BUTTON_MESSAGE}
        class="flex-1 rounded-lg border border-border-subtle bg-surface-2 px-3 py-2 text-sm text-text-main placeholder:text-text-subtle focus:border-primary/40 focus:outline-none"
      />
      <button
        type="submit"
        class="inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary-hover transition-colors cursor-pointer shrink-0"
      >
        {#if saved}
          <Check class="w-3.5 h-3.5" />
          <span>Saved</span>
        {:else}
          <Save class="w-3.5 h-3.5" />
          <span>Save</span>
        {/if}
      </button>
    </div>

    <p class="text-xs text-text-muted leading-relaxed">
      When you click the Test button to test AI models, this default message will be sent automatically.
    </p>
  </form>
</div>
