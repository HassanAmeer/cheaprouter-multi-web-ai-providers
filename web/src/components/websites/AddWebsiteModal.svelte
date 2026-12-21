<script lang="ts">
  import Modal from '../../lib/ui/Modal.svelte'
  import { api, type ResellerUser } from '../../api/client'
  import { getWebsiteScope } from '../../lib/websiteScope.svelte'
  import { notifications } from '../../lib/notifications'
  import { Link2 } from 'lucide-svelte'

  let {
    isOpen = false,
    onClose,
    onSuccess,
  }: {
    isOpen?: boolean
    onClose?: () => void
    onSuccess?: (created: ResellerUser) => void
  } = $props()

  const scope = getWebsiteScope()

  let websiteTitle = $state('')
  let websiteLink = $state('')
  let isSaving = $state(false)

  function parseLink(raw: string): { host: string; origin: string } | null {
    let value = raw.trim()
    if (!value) return null
    if (!/^https?:\/\//i.test(value)) value = 'https://' + value
    try {
      const url = new URL(value)
      const host = url.hostname.replace(/^www\./, '')
      if (!host) return null
      return { host, origin: url.origin }
    } catch {
      return null
    }
  }

  async function handleSave() {
    const parsed = parseLink(websiteLink)
    if (!parsed) {
      alert('Enter a valid website link')
      return
    }
    isSaving = true
    const title = websiteTitle.trim() || parsed.host
    try {
      const res = await api.createResellerUser({
        userName: title,
        projectName: title,
        userEmail: parsed.host,
        projectApiLink: `${parsed.origin.replace(/^https?:\/\//, '')}/v1`,
        planTier: 'pro',
        planSetup: JSON.stringify({
          allowedModels: '*',
          tokenBudget: 50_000_000,
          rpmLimit: 60,
        }),
        isBanned: false,
      })

      notifications.success(`Website "${parsed.host}" connected with scoped API key!`)
      await scope.loadWebsites()
      if (res && res.user && res.user.id) {
        scope.selectedWebsiteId = res.user.id
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('cheaprouter:refresh-api-keys'))
      }
      if (onSuccess && res.user) {
        onSuccess(res.user)
      }
      websiteTitle = ''
      websiteLink = ''
      if (onClose) onClose()
    } catch (err) {
      alert('Save failed: ' + (err instanceof Error ? err.message : String(err)))
    } finally {
      isSaving = false
    }
  }
</script>

<Modal
  {isOpen}
  {onClose}
  title="Add Website"
  size="md"
>
  <div class="space-y-4">
    <div>
      <label for="website-title" class="block text-xs font-semibold font-mono text-zinc-400 mb-1">
        <span>Website Title</span>
      </label>
      <input
        id="website-title"
        type="text"
        bind:value={websiteTitle}
        placeholder="My Brand Store"
        class="w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-text-main placeholder:text-text-subtle focus:outline-none focus:ring-1 focus:ring-primary/20"
      />
    </div>
    <div>
      <label class="block text-xs font-semibold font-mono text-zinc-400 mb-1 flex items-center gap-1.5">
        <Link2 class="w-3.5 h-3.5" />
        <span>Website Link</span>
      </label>
      <input
        type="text"
        bind:value={websiteLink}
        placeholder="https://store.mybrand.com"
        class="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-xs font-mono text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-brand-500/40"
      />
    </div>

    <div class="flex justify-end gap-2 pt-4 border-t border-zinc-800/80">
      <button
        type="button"
        onclick={onClose}
        class="px-3 py-1.5 rounded-lg text-xs font-mono border border-zinc-800 bg-zinc-900 text-zinc-300 hover:bg-zinc-800 transition-colors cursor-pointer"
      >
        Cancel
      </button>
      <button
        type="button"
        onclick={handleSave}
        disabled={isSaving}
        class="px-4 py-1.5 rounded-lg text-xs font-mono font-semibold bg-purple-600 hover:bg-purple-500 text-white transition-colors cursor-pointer disabled:opacity-50"
      >
        {isSaving ? 'Adding...' : 'Add Website'}
      </button>
    </div>
  </div>
</Modal>
