<script lang="ts">
  import { api, type APIKey } from '../api/client'
  import ApiKeysTable from './keys/ApiKeysTable.svelte'
  import { notifications } from '../lib/notifications'
  import { getWebsiteScope } from '../lib/websiteScope.svelte'

  interface Props {
    apiKeys?: APIKey[]
    onRefresh?: () => void | Promise<void>
    onNavigateEndpoint?: () => void
  }

  let { apiKeys = [], onRefresh = () => {}, onNavigateEndpoint = () => {} }: Props = $props()

  const scope = getWebsiteScope()
  const scopedApiKeys = $derived(
    scope.selectedWebsiteId === 'all'
      ? apiKeys
      : apiKeys.filter(
          (key) => (key as APIKey & { userId?: string }).userId === scope.selectedWebsiteId
        )
  )

  let showCreate = $state(false)
  let name = $state('')
  let tokenQuota = $state('')
  let contextLimit = $state('')
  let creating = $state(false)
  let createdKey = $state<string | null>(null)
  let copied = $state(false)
  let showBackendSetup = $state(false)
  let setupTab = $state<'curl' | 'node' | 'python'>('curl')
  let copiedSnippet = $state(false)
  let creatingAdminKey = $state(false)

  const baseUrl = $derived(typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:20130')
  const snippetAdminKey = $derived(createdKey || '<YOUR_ADMIN_API_KEY>')

  const backendSnippet = $derived.by(() => {
    if (setupTab === 'node') {
      return `// Run on your Website / App Backend Server (never expose ADMIN_KEY in frontend)
const ROUTER_URL = '${baseUrl}';
const ADMIN_KEY = '${snippetAdminKey}';

// 1. Optional: create user record in router
const userRes = await fetch(\`\${ROUTER_URL}/api/users\`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': \`Bearer \${ADMIN_KEY}\`,
  },
  body: JSON.stringify({ name: 'Ali', email: 'ali@example.com', planTier: 'free' }),
});
const { user } = await userRes.json();

// 2. Generate user's sk-... API key
const keyRes = await fetch(\`\${ROUTER_URL}/api/keys\`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': \`Bearer \${ADMIN_KEY}\`,
  },
  body: JSON.stringify({ name: 'ali-app-key', userId: user.id }),
});
const { key } = await keyRes.json(); // returns "sk-..."`
    }
    if (setupTab === 'python') {
      return `# Run on your Website / App Backend Server
import requests

ROUTER_URL = "${baseUrl}"
ADMIN_KEY = "${snippetAdminKey}"
HEADERS = {"Authorization": f"Bearer {ADMIN_KEY}"}

# 1. Optional: create user record
user = requests.post(
    f"{ROUTER_URL}/api/users",
    headers=HEADERS,
    json={"name": "Ali", "email": "ali@example.com", "planTier": "free"},
).json()["user"]

# 2. Generate user's sk-... API key
api_key = requests.post(
    f"{ROUTER_URL}/api/keys",
    headers=HEADERS,
    json={"name": "ali-app-key", "userId": user["id"]},
).json()["key"]`
    }
    return `# 1. Optional: create user record
curl -X POST ${baseUrl}/api/users \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${snippetAdminKey}" \\
  -d '{"name":"Ali","email":"ali@example.com","planTier":"free"}'

# 2. Generate API key for that user
curl -X POST ${baseUrl}/api/keys \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${snippetAdminKey}" \\
  -d '{"name":"ali-app-key","userId":"<USER_ID>"}'`
  })

  async function createBackendAdminKey() {
    if (creatingAdminKey) return
    creatingAdminKey = true
    try {
      const res = await api.createApiKey({ name: 'website-app-backend-admin' })
      if (res.key) {
        createdKey = res.key
        showBackendSetup = true
        await onRefresh()
        notifications.success('Backend Admin Key generated')
      }
    } catch (err) {
      notifications.error(`Failed to create admin key: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      creatingAdminKey = false
    }
  }

  async function copySnippet() {
    try {
      await navigator.clipboard.writeText(backendSnippet)
      copiedSnippet = true
      setTimeout(() => (copiedSnippet = false), 1500)
    } catch {
      notifications.error('Could not copy snippet')
    }
  }

  const activeCount = $derived(scopedApiKeys.filter((key) => key.isActive === 1).length)

  async function createKey(event: SubmitEvent) {
    event.preventDefault()
    if (!name.trim() || creating) return

    creating = true
    try {
      const res = await api.createApiKey({
        name: name.trim(),
        ...(tokenQuota.trim() ? { tokenQuota: Number(tokenQuota.trim()) } : {}),
        ...(contextLimit.trim() ? { contextLimit: Number(contextLimit.trim()) } : {}),
        ...(scope.selectedWebsiteId !== 'all' ? { userId: scope.selectedWebsiteId } : {}),
      } as Parameters<typeof api.createApiKey>[0])
      if (res.key) {
        createdKey = res.key
        name = ''
        tokenQuota = ''
        contextLimit = ''
        showCreate = false
        await onRefresh()
      }
    } catch (err) {
      notifications.error(`Failed to create key: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      creating = false
    }
  }

  async function copyCreatedKey() {
    if (!createdKey) return
    try {
      await navigator.clipboard.writeText(createdKey)
      copied = true
      setTimeout(() => (copied = false), 1500)
    } catch {
      notifications.error('Could not copy the key to the clipboard')
    }
  }
</script>

<div class="space-y-6">
  <!-- Header -->
  <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
    <div>
      <div class="flex items-center gap-3">
        <span class="material-symbols-outlined text-[28px] text-brand-500">vpn_key</span>
        <h1 class="text-2xl font-bold text-text-main">API Keys</h1>
      </div>
      <p class="mt-1 max-w-2xl text-sm text-text-muted">
        Client keys for the gateway <code class="rounded bg-surface-2 px-1 py-0.5 text-[12px]">/v1</code> endpoints.
        {activeCount} active of {scopedApiKeys.length} issued. Quotas and access rules are edited per key below.
      </p>
    </div>

    <button
      type="button"
      onclick={() => (showBackendSetup = !showBackendSetup)}
      class="inline-flex items-center gap-1.5 rounded-[10px] border border-brand-500/40 bg-brand-500/10 px-3.5 py-2 text-xs font-semibold text-brand-400 hover:bg-brand-500/20 transition-colors cursor-pointer shrink-0"
    >
      <span class="material-symbols-outlined text-[16px]">code</span>
      <span>{showBackendSetup ? 'Hide Backend API Setup' : 'Website & App API Setup'}</span>
    </button>
  </div>

  {#if showBackendSetup}
    <div class="rounded-[10px] border border-border bg-surface p-4 space-y-3">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 class="text-sm font-semibold text-text-main">Website &amp; App Backend Key Generation Setup</h2>
          <p class="text-xs text-text-muted">
            Call <code class="rounded bg-surface-2 px-1 py-0.5">/api/users</code> and <code class="rounded bg-surface-2 px-1 py-0.5">/api/keys</code> from your website or app backend using an Admin Key.
          </p>
        </div>
        <button
          type="button"
          onclick={createBackendAdminKey}
          disabled={creatingAdminKey}
          class="inline-flex items-center gap-1.5 rounded-[10px] bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-50 cursor-pointer shrink-0"
        >
          <span class="material-symbols-outlined text-[15px]">add_moderator</span>
          <span>{creatingAdminKey ? 'Generating...' : 'Generate Backend Admin Key'}</span>
        </button>
      </div>

      <div class="flex items-center justify-between gap-2 border-b border-border pb-2">
        <div class="flex items-center gap-1.5">
          {#each [['curl', 'cURL'], ['node', 'Node.js / Next.js'], ['python', 'Python']] as [tabId, tabLabel] (tabId)}
            <button
              type="button"
              onclick={() => (setupTab = tabId as typeof setupTab)}
              class="rounded-lg px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer {setupTab === tabId ? 'bg-brand-500/20 text-brand-400 border border-brand-500/40' : 'text-text-muted hover:text-text-main'}"
            >
              {tabLabel}
            </button>
          {/each}
        </div>
        <button
          type="button"
          onclick={copySnippet}
          class="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-2 px-2.5 py-1 text-xs font-medium text-text-muted hover:text-text-main cursor-pointer"
        >
          <span class="material-symbols-outlined text-[14px]">{copiedSnippet ? 'check' : 'content_copy'}</span>
          <span>{copiedSnippet ? 'Copied' : 'Copy'}</span>
        </button>
      </div>

      <pre class="overflow-x-auto rounded-[10px] border border-border bg-surface-2 p-3 text-xs font-code text-text-main leading-relaxed">{backendSnippet}</pre>
    </div>
  {/if}

  <!-- One-time secret reveal -->
  {#if createdKey}
    <div class="rounded-[10px] border border-brand-500/40 bg-brand-500/5 p-4">
      <div class="flex items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="text-xs font-semibold uppercase tracking-wide text-brand-500">Key created — store it now</p>
          <p class="mt-1 break-all font-code text-sm text-text-main">{createdKey}</p>
        </div>
        <button
          type="button"
          class="shrink-0 rounded-[10px] border border-border bg-surface-2 p-2 text-text-muted hover:text-text-main"
          title="Copy key"
          onclick={copyCreatedKey}
        >
          <span class="material-symbols-outlined text-[20px]">{copied ? 'check' : 'content_copy'}</span>
        </button>
      </div>
      <p class="mt-2 text-[11px] text-text-subtle">This secret is shown once. It is stored masked in the database; a lost key cannot be recovered.</p>
      <button
        type="button"
        class="mt-3 inline-flex items-center gap-1.5 rounded-[10px] bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary-hover"
        onclick={() => (createdKey = null)}
      >
        Done
      </button>
    </div>
  {/if}

  <!-- Keys table — the table's own “Create Key” button toggles the inline form -->
  <ApiKeysTable apiKeys={scopedApiKeys} onRefresh={onRefresh} onCreate={() => (showCreate = !showCreate)} />

  {#if showCreate}
    <form onsubmit={createKey} class="rounded-[10px] border border-border bg-surface p-4 space-y-3">
      <h2 class="text-sm font-semibold text-text-main">New client key</h2>
      <label for="key-name-input" class="text-[10px] font-semibold uppercase tracking-wide text-text-subtle">
        Key Name
      </label>
      <input
        id="key-name-input"
        type="text"
        bind:value={name}
        placeholder="Name (e.g. ci-runner, laptop)"
        class="w-full rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-sm text-text-main placeholder:text-text-subtle focus:outline-none focus:ring-1 focus:ring-brand-500/20"
      />
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <input
          type="text"
          inputmode="numeric"
          bind:value={tokenQuota}
          placeholder="Token budget (0 = unlimited)"
          class="w-full rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-sm text-text-main placeholder:text-text-subtle focus:outline-none focus:ring-1 focus:ring-brand-500/20"
        />
        <input
          type="text"
          inputmode="numeric"
          bind:value={contextLimit}
          placeholder="Context limit (0 = model default)"
          class="w-full rounded-[10px] border border-border bg-surface-2 px-3 py-2 text-sm text-text-main placeholder:text-text-subtle focus:outline-none focus:ring-1 focus:ring-brand-500/20"
        />
      </div>
      <div class="flex items-center gap-3">
        <button
          type="submit"
          disabled={!name.trim() || creating}
          class="rounded-[10px] bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
        >
          {creating ? 'Creating…' : 'Create key'}
        </button>
        <button
          type="button"
          class="text-xs text-text-muted hover:text-text-main underline underline-offset-2"
          onclick={onNavigateEndpoint}
        >
          Bulk create &amp; machine IDs live on the API Endpoints page →
        </button>
      </div>
    </form>
  {/if}
</div>
