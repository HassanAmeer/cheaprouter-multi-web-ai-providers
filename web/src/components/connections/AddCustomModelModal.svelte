<script lang="ts">
  // Port of upstream AddCustomModelModal.js (dashboard/providers/[id]).
  import Button from '../../lib/ui/Button.svelte'
  import Modal from '../../lib/ui/Modal.svelte'
  import Toggle from '../../lib/ui/Toggle.svelte'
  import { api, type CustomModelBatchEntry } from '../../api/client'
  import { parseModelIds, summarizeBulkModels } from '../../lib/bulk-models'
  import { getDefaultTestButtonMessage } from '../../lib/testMessage'

  export interface ModelCaps {
    text: boolean
    code: boolean
    vision: boolean
    image: boolean
    audio: boolean
    video: boolean
    tts: boolean
    stt: boolean
    reasoning: boolean
    search: boolean
    embedding: boolean
    jailbreak: boolean
  }

  /** The operator's own declaration of what the endpoint takes. 0 = unknown. */
  export interface ModelLimits {
    contextWindow: number
    maxOutput: number
  }

  export interface EditCustomModelInput {
    id: string
    name?: string
    endpointPath?: string
    caps?: Record<string, boolean>
  }

  interface Props {
    isOpen: boolean
    /** Storage alias of the provider (e.g. "oc") — used to strip the alias prefix and to test. */
    providerAlias: string
    editModel?: EditCustomModelInput | null
    onSave: (
      modelId: string,
      caps: ModelCaps,
      limits: ModelLimits,
      modelName?: string,
      endpointPath?: string,
    ) => Promise<void> | void
    /** Called after a bulk save, so the parent reloads the list the paste changed. */
    onBulkSaved?: () => void
    onClose: () => void
  }

  let { isOpen, providerAlias, editModel = null, onSave, onBulkSaved, onClose }: Props = $props()

  // Port of CAPACITY_META (upstream shared/constants/models.js).
  const CAPACITY_META: Record<keyof ModelCaps, { label: string; desc: string }> = {
    text: { label: 'Text', desc: 'Text / chat completions' },
    code: { label: 'Code', desc: 'Code generation & editing' },
    vision: { label: 'Vision', desc: 'Supports image input' },
    image: { label: 'Image', desc: 'Image generation' },
    audio: { label: 'Audio', desc: 'Audio input / output' },
    video: { label: 'Video', desc: 'Video input / generation' },
    tts: { label: 'TTS', desc: 'Text-to-speech' },
    stt: { label: 'STT', desc: 'Speech-to-text' },
    reasoning: { label: 'Reasoning', desc: 'Supports reasoning / thinking' },
    search: { label: 'Search', desc: 'Web search / grounding' },
    embedding: { label: 'Embedded', desc: 'Text embeddings' },
    jailbreak: { label: 'Jailbreak', desc: 'Uncensored / unrestricted' },
  }

  const defaultCaps = (): ModelCaps => ({
    text: true,
    code: false,
    vision: false,
    image: false,
    audio: false,
    video: false,
    tts: false,
    stt: false,
    reasoning: false,
    search: false,
    embedding: false,
    jailbreak: false,
  })
  const defaultLimits = (): ModelLimits => ({ contextWindow: 0, maxOutput: 0 })

  let modelId = $state('')
  let modelName = $state('')
  let endpointPath = $state('')
  let stateFormat = $state<'object' | 'string' | 'custom'>('object')
  let customPayload = $state('')
  let formatDropdownOpen = $state(false)
  let testSectionOpen = $state(false)
  let formatDropdownEl: HTMLDivElement | undefined = $state()
  let caps = $state<ModelCaps>(defaultCaps())

  const STATE_FORMAT_LABELS: Record<'object' | 'string' | 'custom', string> = {
    object: 'Object (State Object)',
    string: 'String (Text)',
    custom: 'Custom JSON',
  }

  const DEMO_PAYLOADS: Record<'object' | 'string' | 'custom', string> = {
    object: JSON.stringify(
      {
        state: { message: 'hello how are you' },
        questions: {
          probe: {
            type: 'noul',
            instructions: 'Reply briefly to the user message.',
          },
        },
      },
      null,
      2,
    ),
    string: JSON.stringify(
      {
        state: 'hello how are you',
        questions: {
          probe: {
            type: 'noul',
            instructions: 'Reply briefly to the user message.',
          },
        },
      },
      null,
      2,
    ),
    custom: JSON.stringify(
      {
        messages: [{ role: 'user', content: 'hello how are you' }],
      },
      null,
      2,
    ),
  }

  $effect(() => {
    if (!formatDropdownOpen) return
    function handleOutside(e: MouseEvent) {
      if (formatDropdownEl && !formatDropdownEl.contains(e.target as Node)) {
        formatDropdownOpen = false
      }
    }
    function handleEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') formatDropdownOpen = false
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleEsc)
    }
  })
  let limits = $state<ModelLimits>(defaultLimits())
  let testStatus = $state<'testing' | 'ok' | 'error' | null>(null)
  let testError = $state('')
  let testResponse = $state('')
  let copiedTestNotice = $state(false)
  let saving = $state(false)

  // One field, one rule: whatever is typed or pasted is parsed, and the shape decides
  // what happens. The first version put this behind a `Single | Bulk Add` switch that
  // defaulted to Single, so pasting "model1 model2 model3" saved one model whose id was
  // that whole string — the operator had to know the switch existed before the feature
  // could help them. A separator in the field is now the trigger, which is what pasting
  // a column of ids looks like anyway.
  let bulkSaving = $state(false)
  let bulkError = $state('')
  let bulkResult = $state<{ added: string[]; skipped: Array<{ id: string; reason: string; code: string }> } | null>(
    null,
  )
  let plan = $derived(parseModelIds(modelId, providerAlias))
  // More than one id, or something the paste half-failed on: either way the answer is a
  // list, so the list is shown before anything is written.
  let isPaste = $derived(plan.ids.length > 1 || plan.duplicates.length > 0 || plan.invalid.length > 0)

  function parseLimit(raw: string): number {
    const n = Number.parseInt(raw, 10)
    return Number.isFinite(n) && n > 0 ? n : 0
  }

  // max_output_tokens is drawn from the same window, so declaring both with
  // the output larger than the window is a contradiction rather than a value
  // the gateway can publish.
  let limitsError = $derived(
    limits.contextWindow > 0 && limits.maxOutput > limits.contextWindow
      ? 'Max output cannot exceed the context window.'
      : '',
  )

  // Reset or seed state when modal opens.
  $effect(() => {
    if (!isOpen) return
    if (editModel) {
      modelId = editModel.id || ''
      modelName = editModel.name || ''
      endpointPath = editModel.endpointPath || ''
      stateFormat = 'object'
      customPayload = DEMO_PAYLOADS.object
      const base = defaultCaps()
      if (editModel.caps) {
        for (const k of Object.keys(base) as Array<keyof ModelCaps>) {
          if (typeof editModel.caps[k] === 'boolean') base[k] = editModel.caps[k]
        }
      }
      caps = base
    } else {
      modelId = ''
      modelName = ''
      endpointPath = ''
      stateFormat = 'object'
      customPayload = DEMO_PAYLOADS.object
      caps = defaultCaps()
    }
    limits = defaultLimits()
    testStatus = null
    testError = ''
    testResponse = ''
    copiedTestNotice = false
    testSectionOpen = false
    bulkResult = null
    bulkError = ''
  })

  /** Strip provider's own alias prefix (e.g. "cc/model" -> "model" for cc provider). */
  function stripAlias(id: string): string {
    const prefix = `${providerAlias}/`
    return id.startsWith(prefix) ? id.slice(prefix.length) : id
  }

  let cleanId = $derived(plan.ids.length === 1 ? plan.ids[0] : stripAlias(modelId.trim()))

  async function handleTest() {
    if (!cleanId || testStatus === 'testing') return
    testStatus = 'testing'
    testError = ''
    testResponse = ''
    copiedTestNotice = false
    try {
      const data = await api.testModel(
        `${providerAlias}/${cleanId}`,
        undefined,
        getDefaultTestButtonMessage(),
        endpointPath.trim() || undefined,
        stateFormat,
        customPayload.trim() || undefined,
      )
      testStatus = data.ok ? 'ok' : 'error'
      testError = data.error || ''
      testResponse = data.ok ? (data.response || data.note || 'Model is reachable') : ''
    } catch (err) {
      testStatus = 'error'
      testError = err instanceof Error ? err.message : String(err)
    }
  }

  function copyTestNotice(text: string) {
    if (!text) return
    navigator.clipboard?.writeText(text).catch(() => {})
    copiedTestNotice = true
    setTimeout(() => {
      copiedTestNotice = false
    }, 1500)
  }

  // One button, two destinations: a single clean id keeps the single-save path (it can
  // be tested against the provider first), anything longer goes to the batch endpoint so
  // that one bad line cannot take the others down with it.
  async function handleSubmit() {
    if (limitsError) return
    if (isPaste) {
      if (bulkSaving || plan.ids.length === 0) return
      bulkSaving = true
      bulkError = ''
      try {
        // The response names every id it stored and every id it refused, so the counts
        // below are what landed instead of what was asked for. One entry per id, each
        // carrying the same capabilities: the form applies them to the whole paste
        // (D10), and the endpoint stays general for a caller that does not.
        bulkResult = await api.saveCustomModelsBulk({
          providerAlias,
          models: plan.ids.map((id): CustomModelBatchEntry => ({ id, ...caps, ...limits })),
        })
        onBulkSaved?.()
      } catch (err) {
        bulkResult = null
        bulkError = err instanceof Error ? err.message : String(err)
      } finally {
        bulkSaving = false
      }
      return
    }
    if (!cleanId || saving) return
    saving = true
    try {
      await onSave(
        cleanId,
        { ...caps },
        { ...limits },
        modelName.trim() || undefined,
        endpointPath.trim() || undefined,
      )
    } finally {
      saving = false
    }
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault()
      handleTest()
    }
  }
</script>

<Modal {isOpen} {onClose} title={editModel ? 'Edit Custom Model' : 'Add Custom Model'}>
  <div class="flex flex-col gap-4">
    {#if !isPaste}
      <div>
        <label class="text-sm font-medium mb-1.5 block" for="add-custom-model-name">
          Model Name <span class="text-xs font-normal text-text-muted">(optional)</span>
        </label>
        <input
          id="add-custom-model-name"
          type="text"
          bind:value={modelName}
          placeholder={cleanId || 'e.g. Claude Opus 4.5'}
          class="w-full px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:border-primary/40"
        />
      </div>
    {/if}

    <div>
      <label class="text-sm font-medium mb-1.5 block" for="add-custom-model-id">Model ID</label>
      <div class="flex gap-2">
        <input
          id="add-custom-model-id"
          type="text"
          value={modelId}
          disabled={!!editModel}
          oninput={(e) => {
            modelId = (e.target as HTMLInputElement).value
            bulkResult = null
            testStatus = null
            testError = ''
          }}
          onkeydown={handleKeyDown}
          placeholder="e.g. claude-opus-4-5 — paste a list to add several"
          class="flex-1 px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:border-primary/40"
        />
      </div>
      {#if isPaste}
        <p class="text-xs text-text-muted mt-1">
          {plan.ids.length} id{plan.ids.length === 1 ? '' : 's'} to add
          {#if plan.duplicates.length > 0}· {plan.duplicates.length} repeated in the paste{/if}
          {#if plan.invalid.length > 0}· {plan.invalid.length} rejected{/if}
          — separated by spaces, commas or newlines, a
          <code class="font-mono bg-sidebar px-1 rounded">{providerAlias}/</code> prefix is stripped, and the
          capabilities below apply to every id.
        </p>
        {#if plan.ids.length > 0}
          <div class="mt-2 flex flex-wrap gap-1">
            {#each plan.ids as id (id)}
              <code class="font-mono text-xs bg-sidebar px-1.5 py-0.5 rounded">{id}</code>
            {/each}
          </div>
        {/if}
        {#if plan.invalid.length > 0}
          <ul class="text-xs text-red-500 mt-1 space-y-0.5">
            {#each plan.invalid as id (id)}
              <li><code class="font-mono">{id}</code> — not a usable id (pipe, quotes or angle brackets)</li>
            {/each}
          </ul>
        {/if}
      {:else}
        <p class="text-xs text-text-muted mt-1">
          Sent to provider as:
          <code class="font-mono bg-sidebar px-1 rounded">{cleanId || 'model-id'}</code>
        </p>
      {/if}
    </div>

    {#if !isPaste}
      <div class="space-y-2.5">
        <div>
          <label class="text-sm font-medium mb-1.5 block" for="add-custom-model-endpoint">
            Endpoint Path
          </label>
          <input
            id="add-custom-model-endpoint"
            type="text"
            bind:value={endpointPath}
            placeholder="e.g. /v1/systemone or /chat/completions"
            class="w-full px-3 py-2 text-sm font-mono border border-border rounded-lg bg-background focus:outline-none focus:border-primary/40"
          />
          <p class="text-[11px] text-text-muted mt-1">
            Override the provider default endpoint for this model only.
          </p>
        </div>

        <div class="rounded-xl border border-border/80 bg-surface-2/40">
          <button
            type="button"
            aria-expanded={testSectionOpen}
            onclick={() => (testSectionOpen = !testSectionOpen)}
            class="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-xs font-semibold text-text-main hover:bg-surface-2/70 transition-colors cursor-pointer rounded-xl"
          >
            <span class="inline-flex items-center gap-2">
              <span class="material-symbols-outlined text-brand-400" style="font-size: 16px; line-height: 1;">science</span>
              <span>Test Model & Payload</span>
            </span>
            <span
              class="material-symbols-outlined text-text-muted transition-transform duration-150 {testSectionOpen ? 'rotate-180' : ''}"
              style="font-size: 16px; line-height: 1;"
            >expand_more</span>
          </button>

          {#if testSectionOpen}
            <div class="space-y-2.5 border-t border-border/60 p-3">
              <div bind:this={formatDropdownEl} class="relative">
                <span class="text-xs font-medium text-text-muted mb-1.5 block">Test Payload Format</span>
                <button
                  type="button"
                  aria-haspopup="listbox"
                  aria-expanded={formatDropdownOpen}
                  onclick={() => (formatDropdownOpen = !formatDropdownOpen)}
                  class="w-full h-9 inline-flex items-center justify-between gap-2 rounded-lg border {formatDropdownOpen ? 'border-brand-500/60 bg-surface-3' : 'border-border bg-surface-2 hover:bg-surface-3'} px-3 text-xs font-medium text-text-main transition-all cursor-pointer"
                >
                  <span>{STATE_FORMAT_LABELS[stateFormat]}</span>
                  <span
                    class="material-symbols-outlined text-text-muted transition-transform duration-150 {formatDropdownOpen ? 'rotate-180' : ''}"
                    style="font-size: 16px; line-height: 1;"
                  >expand_more</span>
                </button>

                {#if formatDropdownOpen}
                  <div
                    role="listbox"
                    aria-label="Test Payload Format"
                    class="absolute left-0 right-0 top-full z-[90] mt-1.5 rounded-xl border border-border/80 bg-surface/95 backdrop-blur-xl p-1 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.65)]"
                  >
                    {#each Object.entries(STATE_FORMAT_LABELS) as [fmt, label] (fmt)}
                      {@const active = stateFormat === fmt}
                      <button
                        type="button"
                        role="option"
                        aria-selected={active}
                        onclick={() => {
                          const next = fmt as 'object' | 'string' | 'custom'
                          stateFormat = next
                          customPayload = DEMO_PAYLOADS[next]
                          formatDropdownOpen = false
                        }}
                        class="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer {active ? 'bg-brand-500/15 text-brand-400 font-semibold' : 'text-text-main hover:bg-surface-2'}"
                      >
                        <span>{label}</span>
                        {#if active}
                          <span class="material-symbols-outlined text-brand-400" style="font-size: 14px; line-height: 1;">check</span>
                        {/if}
                      </button>
                    {/each}
                  </div>
                {/if}
              </div>

              {#if testStatus === 'ok' || testStatus === 'error'}
                {@const noticeText = testStatus === 'ok' ? testResponse : (testError || 'Model not reachable')}
                {@const isErr = testStatus === 'error'}
                <div
                  class="marquee-wrap flex w-full items-center gap-1.5 overflow-hidden rounded-lg border px-2.5 py-1.5 text-xs font-mono {isErr ? 'border-red-500/30 bg-red-500/10 text-red-400' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'}"
                >
                  <button
                    type="button"
                    onclick={() => copyTestNotice(noticeText)}
                    class="flex min-w-0 flex-1 items-center gap-2 overflow-hidden text-left cursor-pointer"
                    title="Click to copy: {noticeText}"
                  >
                    <span class="material-symbols-outlined shrink-0" style="font-size: 15px; line-height: 1;">
                      {copiedTestNotice ? 'check' : isErr ? 'cancel' : 'check_circle'}
                    </span>
                    <span class="min-w-0 flex-1 overflow-hidden">
                      {#if copiedTestNotice}
                        <span>Copied!</span>
                      {:else}
                        <span class="marquee-track">
                          <span class="pr-8">{noticeText}</span>
                          <span class="pr-8" aria-hidden="true">{noticeText}</span>
                        </span>
                      {/if}
                    </span>
                  </button>
                  <button
                    type="button"
                    onclick={() => {
                      testStatus = null
                      testError = ''
                      testResponse = ''
                      copiedTestNotice = false
                    }}
                    title="Close response"
                    aria-label="Close response"
                    class="flex size-5 shrink-0 items-center justify-center rounded hover:bg-black/15 dark:hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <span class="material-symbols-outlined" style="font-size: 14px; line-height: 1;">close</span>
                  </button>
                </div>
              {/if}

              <textarea
                bind:value={customPayload}
                rows={5}
                placeholder={DEMO_PAYLOADS[stateFormat]}
                class="w-full px-3 py-2 text-xs font-mono border border-border rounded-lg bg-background focus:outline-none focus:border-primary/40"
              ></textarea>

              <div>
                <Button
                  variant="secondary"
                  fullWidth
                  size="sm"
                  loading={testStatus === 'testing'}
                  onclick={handleTest}
                  disabled={!modelId.trim() || testStatus === 'testing'}
                >
                  {#if testStatus !== 'testing'}
                    <span class="material-symbols-outlined text-[18px]">science</span>
                  {/if}
                  {testStatus === 'testing' ? 'Testing...' : 'Test Model'}
                </Button>
              </div>
            </div>
          {/if}
        </div>
      </div>
    {/if}

    {#if bulkResult}
      <div class="text-sm font-medium {bulkResult.skipped.length > 0 ? 'text-yellow-400' : 'text-green-400'}">
        ✓ {summarizeBulkModels(plan, bulkResult.added.length)}
      </div>
      {#if bulkResult.skipped.length > 0}
        <ul class="text-xs text-text-muted space-y-0.5">
          {#each bulkResult.skipped as skip (skip.id)}
            <li>
              <code class="font-mono">{skip.id}</code>
              — {skip.reason}
            </li>
          {/each}
        </ul>
      {/if}
    {/if}
    {#if bulkError}
      <p class="text-xs text-red-600 dark:text-red-400" role="alert">{bulkError}</p>
    {/if}

    <div>
      <label class="text-sm font-medium mb-1.5 block">Capabilities</label>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {#each Object.entries(CAPACITY_META) as [key, meta]}
          <label class="flex items-start gap-2.5 cursor-pointer rounded-lg p-1.5 hover:bg-surface-2/60 transition-colors select-none">
            <input
              type="checkbox"
              checked={caps[key as keyof ModelCaps]}
              onchange={(e) => {
                caps = { ...caps, [key]: (e.target as HTMLInputElement).checked }
              }}
              class="mt-0.5 size-4 shrink-0 rounded border-border accent-brand-500 cursor-pointer"
            />
            <div class="leading-tight">
              <div class="text-sm font-medium text-text-main">{meta.label}</div>
              <div class="text-[11px] text-text-muted">{meta.desc}</div>
            </div>
          </label>
        {/each}
      </div>
    </div>
  </div>

  {#snippet footer()}
    <div class="flex w-full gap-2">
      <Button onclick={onClose} variant="ghost" fullWidth size="sm">Cancel</Button>
      <Button
        onclick={handleSubmit}
        fullWidth
        size="sm"
        disabled={plan.ids.length === 0 || saving || bulkSaving || !!limitsError}
      >
        {#if saving || bulkSaving}
          {editModel ? 'Saving...' : 'Adding...'}
        {:else if isPaste}
          Add {plan.ids.length} Model{plan.ids.length === 1 ? '' : 's'}
        {:else}
          {editModel ? 'Save Changes' : 'Add Model'}
        {/if}
      </Button>
    </div>
  {/snippet}
</Modal>
