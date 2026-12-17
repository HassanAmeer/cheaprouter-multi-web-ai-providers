<script lang="ts">
  import { Check, Save, MessageSquare } from 'lucide-svelte'
  import {
    DEFAULT_TEST_BUTTON_MESSAGE,
    getDefaultTestButtonMessage,
    setDefaultTestButtonMessage,
  } from '../lib/testMessage'
  import { notifications } from '../lib/notifications'

  let testMessage = $state(getDefaultTestButtonMessage())
  let saved = $state(false)

  function handleSave(e: SubmitEvent) {
    e.preventDefault()
    const next = setDefaultTestButtonMessage(testMessage)
    testMessage = next
    saved = true
    notifications.success('Default test button message saved')
    setTimeout(() => {
      saved = false
    }, 2000)
  }
</script>

<div class="space-y-6">
  <div class="flex items-center justify-between">
    <div>
      <h1 class="text-xl font-bold text-text-main tracking-tight">Settings</h1>
      <p class="text-xs text-text-muted mt-0.5">
        Global configuration for dashboard actions and defaults
      </p>
    </div>
  </div>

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
