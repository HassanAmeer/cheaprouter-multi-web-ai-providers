<script lang="ts">
  import { api, type ProviderNode } from '../../api/client'
  import {
    appendExampleHeaderJson,
    CUSTOM_HEADERS_PLACEHOLDER,
    formatCustomHeadersJson,
    parseCustomHeadersJson,
  } from '../../lib/customHeaders'
  import Button from '../../lib/ui/Button.svelte'
  import CustomSelect from '../../lib/ui/CustomSelect.svelte'
  import Input from '../../lib/ui/Input.svelte'
  import RightSheet from '../../lib/ui/RightSheet.svelte'

  export type CompatibleNodeType =
    | 'openai-compatible'
    | 'anthropic-compatible'
    | 'google-gemini'
    | 'custom-embedding'

  interface Props {
    isOpen: boolean
    type?: CompatibleNodeType
    allowedTypes?: CompatibleNodeType[]
    isSubmitting?: boolean
    editNode?: ProviderNode | null
    onClose: () => void
    onSubmit: (data: {
      name: string
      prefix: string
      baseUrl: string
      apiType?: 'chat' | 'responses'
      type: string
      urlSuffix: string
      endpointPath?: string
      apiKey?: string
      modelIds?: string[]
      customHeaders?: Record<string, string>
      opencode?: boolean
    }) => Promise<void> | void
  }

  let {
    isOpen,
    type = 'openai-compatible',
    allowedTypes = ['openai-compatible', 'anthropic-compatible', 'google-gemini'],
    editNode = null,
    onClose,
    onSubmit,
  }: Props = $props()

  let isEdit = $derived(!!editNode)

  let selectedType = $state<CompatibleNodeType>('openai-compatible')
  let formName = $state('')
  let formBaseUrl = $state('')
  let formEndpointPath = $state('/chat/completions')
  let opencode = $state(false)
  let formApiKey = $state('')
  let customHeadersText = $state('')
  let modelIdsText = $state('')
  let prefix = $state('')
  let urlSuffix = $state('')
  let submitting = $state(false)
  let loadingModels = $state(false)
  let rawModelsJson = $state('')
  let showRawModelsJson = $state(false)
  let loadModelsStatus = $state('')
  let loadModelsError = $state('')

  let formModelIds = $derived(
    modelIdsText.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean),
  )
  let customHeadersResult = $derived(parseCustomHeadersJson(customHeadersText))
  let parsedCustomHeaders = $derived(customHeadersResult.headers)
  let customHeadersError = $derived(customHeadersResult.error)

  function slugify(value: string): string {
    return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'custom'
  }

  let seededNodeId: string | null = null
  let wasOpen = false

  $effect(() => {
    const open = isOpen
    const id = editNode?.id ?? null
    const openingOrSwitchedToAdd = open && !editNode && (!wasOpen || seededNodeId !== null)
    const shouldSeed = open && !!editNode && (!wasOpen || id !== seededNodeId)
    wasOpen = open

    if (openingOrSwitchedToAdd) {
      seededNodeId = null
      selectedType = type
      formName = ''
      formBaseUrl = ''
      formEndpointPath = '/chat/completions'
      opencode = false
      formApiKey = ''
      customHeadersText = ''
      modelIdsText = ''
      prefix = ''
      urlSuffix = ''
      loadModelsStatus = ''
      loadModelsError = ''
      return
    }

    if (!shouldSeed || !editNode) return

    seededNodeId = id
    selectedType =
      editNode.type === 'anthropic-compatible'
        ? 'anthropic-compatible'
        : editNode.type === 'google-gemini'
          ? 'google-gemini'
          : type
    formName = editNode.name || ''
    formBaseUrl = editNode.baseUrl || ''
    formEndpointPath = editNode.endpointPath || '/chat/completions'
    opencode = !!editNode.opencode
    formApiKey = editNode.apiKey || ''
    customHeadersText = formatCustomHeadersJson(editNode.customHeaders)
    modelIdsText = (editNode.modelIds || []).join(', ')
    prefix = editNode.prefix || ''
    urlSuffix = editNode.urlSuffix || ''
    loadModelsStatus = ''
    loadModelsError = ''
  })

  function selectType(next: CompatibleNodeType) {
    selectedType = next
    loadModelsStatus = ''
    loadModelsError = ''
  }

  function toggleOpencode(checked: boolean) {
    opencode = checked
    const trimmed = formEndpointPath.trim()
    if (checked && (trimmed === '' || trimmed === '/chat/completions')) {
      formEndpointPath = '/responses'
    } else if (!checked && (trimmed === '' || trimmed === '/responses')) {
      formEndpointPath = '/chat/completions'
    }
  }

  function addHeader() {
    customHeadersText = appendExampleHeaderJson(customHeadersText)
  }

  async function handleLoadModels() {
    if (loadingModels || !formBaseUrl.trim() || customHeadersError) return
    loadingModels = true
    loadModelsStatus = ''
    loadModelsError = ''
    try {
      const res = await api.discoverProviderNodeModels({
        baseUrl: formBaseUrl.trim(),
        apiKey: formApiKey.trim(),
        type: selectedType,
        customHeaders: parsedCustomHeaders,
        opencode,
      })
      rawModelsJson = JSON.stringify(res?.rawResponse ?? res, null, 2)
      const discovered = (res.models || []).map((m) => m.trim()).filter(Boolean)
      if (discovered.length === 0) {
        loadModelsStatus = 'No models returned from /models.'
        return
      }
      const merged = Array.from(new Set([...formModelIds, ...discovered]))
      modelIdsText = merged.join(', ')
      const details = Array.isArray(res.modelDetails) ? res.modelDetails : []
      if (details.length > 0) {
        const alias = (isEdit ? (prefix || slugify(formName)) : slugify(formName)).trim()
        if (alias) {
          void Promise.allSettled(
            details
              .filter((d) => (d.contextWindow || 0) > 0 || (d.maxOutput || 0) > 0 || (d.inputPrice || 0) > 0 || (d.outputPrice || 0) > 0)
              .map((d) =>
                api.saveCustomModel(`${alias}:${d.id}`, {
                    id: d.id,
                    providerAlias: alias,
                    ...(d.contextWindow && d.contextWindow > 0 ? { contextWindow: d.contextWindow } : {}),
                    ...(d.maxOutput && d.maxOutput > 0 ? { maxOutput: d.maxOutput } : {}),
                    ...(d.inputPrice && d.inputPrice > 0 ? { inputPrice: d.inputPrice } : {}),
                    ...(d.cachePrice && d.cachePrice > 0 ? { cachePrice: d.cachePrice } : {}),
                    ...(d.outputPrice && d.outputPrice > 0 ? { outputPrice: d.outputPrice } : {}),
                })
              )
          )
        }
      }
      loadModelsStatus = `Loaded ${discovered.length} model${discovered.length === 1 ? '' : 's'}.`
    } catch (err) {
      loadModelsError = err instanceof Error ? err.message : String(err)
    } finally {
      loadingModels = false
    }
  }

  function handleSubmit() {
    if (!formName.trim() || !formBaseUrl.trim() || !!customHeadersError || submitting) return
    submitting = true
    Promise.resolve(onSubmit({
      name: formName.trim(),
      prefix: isEdit ? (prefix || slugify(formName)) : slugify(formName),
      baseUrl: formBaseUrl.trim(),
      apiType: opencode ? 'responses' : 'chat',
      type: selectedType,
      urlSuffix,
      endpointPath: formEndpointPath.trim() || (opencode ? '/responses' : '/chat/completions'),
      apiKey: formApiKey.trim(),
      modelIds: formModelIds,
      customHeaders: parsedCustomHeaders,
      opencode,
    })).finally(() => {
      submitting = false
    })
  }
</script>

<RightSheet
  {isOpen}
  title={isEdit ? `Edit Custom Provider: ${editNode?.name || ''}` : 'Add Custom Provider'}
  {onClose}
>
  <div class="flex flex-col gap-5">
    <div>
      <label class="text-sm font-medium text-text-main mb-1.5 block" for="provider-name">
        Provider Name <span class="text-brand-400">*</span>
      </label>
      <Input
        id="provider-name"
        bind:value={formName}
        placeholder="e.g. My Local Ollama, OpenRouter, Self-Hosted LLM"
        required
      />
    </div>

    <div class="flex flex-col gap-1.5">
      <label class="text-sm font-medium text-text-main" for="provider-format-type">
        Provider Format Type <span class="text-brand-400">*</span>
      </label>
      <CustomSelect
        id="provider-format-type"
        ariaLabel="Provider Format Type"
        size="md"
        value={selectedType}
        onChange={(v) => selectType(v as CompatibleNodeType)}
        options={allowedTypes.map((option) => ({
          value: option,
          label:
            option === 'openai-compatible'
              ? 'OpenAI Compatible (Ollama, vLLM, OpenRouter, LM Studio)'
              : option === 'anthropic-compatible'
                ? 'Anthropic Compatible (Messages API)'
                : option === 'google-gemini'
                  ? 'Google Gemini (Gemini API)'
                  : option === 'custom-embedding'
                    ? 'Custom Embedding'
                    : option,
        }))}
      />
    </div>

    <div>
      <label class="text-sm font-medium text-text-main mb-1.5 block" for="provider-base-url">
        API Base URL <span class="text-brand-400">*</span>
      </label>
      <Input
        id="provider-base-url"
        bind:value={formBaseUrl}
        placeholder="http://127.0.0.1:11434/v1 or https://openrouter.ai/api/v1"
        inputClass="font-mono"
        required
      />
      <p class="text-xs text-text-muted mt-1.5 leading-relaxed">
        Standard endpoint URL without endpoints like /chat/completions (e.g. http://127.0.0.1:11434/v1).
      </p>
    </div>

    <div>
      <label class="text-sm font-medium text-text-main mb-1.5 block" for="provider-endpoint-path">
        Endpoint Path (Optional)
      </label>
      <p class="text-xs text-text-muted mb-1.5">Editable endpoint path (default: /chat/completions)</p>
      <Input
        id="provider-endpoint-path"
        bind:value={formEndpointPath}
        inputClass="font-mono"
      />
    </div>

    <label class="flex items-start gap-2.5 cursor-pointer">
      <input
        type="checkbox"
        checked={opencode}
        onchange={(e) => toggleOpencode(e.currentTarget.checked)}
        class="mt-1 accent-brand-500"
      />
      <span class="flex flex-col gap-1">
        <span class="text-sm font-medium text-text-main">OpenCode / Responses API Mode</span>
        <span class="text-xs text-text-muted leading-relaxed">
          Uses /v1/responses + User-Agent: opencode/1.0 for coding-client-only gateways (leave OFF for standard Chat Completions).
        </span>
      </span>
    </label>

    <div class="flex flex-col gap-4 rounded-xl border border-border-subtle bg-surface-2/40 p-4">
      <div>
        <label class="text-sm font-medium text-text-main mb-1.5 block" for="provider-api-key">API Key (Optional)</label>
        <p class="text-xs text-text-muted mb-1.5">Leave empty for local servers or unauthenticated gateways</p>
        <Input
          id="provider-api-key"
          type="password"
          toggleable
          bind:value={formApiKey}
          placeholder="sk-... (optional)"
          inputClass="font-mono"
        />
      </div>

      <div>
        <label class="text-sm font-medium text-text-main mb-1.5 block" for="provider-headers">Custom HTTP Headers (Optional)</label>
        <p class="text-xs text-text-muted mb-1.5">Enter headers as a JSON object (e.g. {'{"X-Api-Key": "your-api-key"}'})</p>
        <textarea
          id="provider-headers"
          bind:value={customHeadersText}
          rows="4"
          spellcheck="false"
          placeholder={CUSTOM_HEADERS_PLACEHOLDER}
          class="w-full rounded-[10px] border bg-surface-2 px-3 py-2.5 text-xs text-text-main placeholder:text-text-muted focus:outline-none font-mono {customHeadersError ? 'border-red-500 focus:border-red-500' : 'border-border focus:border-brand-500/40'}"
        ></textarea>
        {#if customHeadersError}
          <p class="mt-1 text-xs text-red-500">{customHeadersError}</p>
        {/if}
        <div class="mt-2">
          <Button type="button" onclick={addHeader} disabled={!!customHeadersError} variant="ghost" class="w-full sm:w-auto">Add Header</Button>
        </div>
      </div>

      <div>
        <label class="text-sm font-medium text-text-main mb-1.5 block" for="provider-model-ids">Model IDs &amp; Discovery</label>
        <p class="text-xs text-text-muted mb-2 leading-relaxed">
          Click "Load Models" to auto-discover models or type model slugs manually.
        </p>
        <div class="mb-2 flex flex-wrap items-center gap-2">
          <Button
            type="button"
            onclick={handleLoadModels}
            disabled={loadingModels || !formBaseUrl.trim()}
            variant="ghost"
            class="w-full sm:w-auto"
          >
            <span class="material-symbols-outlined text-[15px]">{loadingModels ? 'progress_activity' : 'download'}</span>
            {loadingModels ? 'Loading...' : 'Load Models'}
          </Button>
          <Button
            type="button"
            onclick={async () => {
              if (!rawModelsJson && !loadingModels && formBaseUrl.trim() && !customHeadersError) {
                await handleLoadModels()
              }
              showRawModelsJson = !showRawModelsJson
            }}
            disabled={loadingModels || !formBaseUrl.trim()}
            variant="ghost"
            class="w-full sm:w-auto"
          >
            <span class="material-symbols-outlined text-[15px]">data_object</span>
            Raw JSON
          </Button>
          {#if loadModelsStatus}<span class="text-xs text-emerald-500">{loadModelsStatus}</span>{/if}
          {#if loadModelsError}<span class="text-xs text-red-500">{loadModelsError}</span>{/if}
        </div>
        <textarea
          id="provider-model-ids"
          bind:value={modelIdsText}
          rows="3"
          placeholder="Enter model IDs separated by commas or newlines (e.g. qwen2.5-coder:7b, llama3.3, claude-3-5-sonnet)"
          class="w-full rounded-[10px] border border-border bg-surface-2 px-3 py-2.5 text-xs text-text-main placeholder:text-text-muted focus:border-brand-500/40 focus:outline-none font-mono"
        ></textarea>
        {#if showRawModelsJson}
          <div class="mt-2.5 rounded-[10px] border border-border bg-surface-2 overflow-hidden">
            <div class="flex items-center justify-between px-3 py-1.5 border-b border-border/60">
              <span class="text-[11px] font-semibold uppercase tracking-wide text-text-muted">Raw Models JSON</span>
              <div class="flex items-center gap-3">
                <button
                  type="button"
                  onclick={() => navigator.clipboard?.writeText(rawModelsJson || '')}
                  class="text-[11px] font-medium text-brand-500 hover:underline cursor-pointer"
                >
                  Copy JSON
                </button>
                <button
                  type="button"
                  onclick={() => (showRawModelsJson = false)}
                  class="text-[11px] font-medium text-text-muted hover:text-text-main cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
            <textarea
              readonly
              rows="10"
              value={rawModelsJson || 'No response yet. Click "Load Models" first.'}
              class="w-full bg-transparent px-3 py-2 text-[11px] leading-relaxed text-text-main font-mono focus:outline-none resize-y"
            ></textarea>
          </div>
        {/if}
      </div>
    </div>
  </div>

  {#snippet footer()}
    <Button
      type="button"
      onclick={handleSubmit}
      fullWidth
      disabled={!formName.trim() || !formBaseUrl.trim() || !!customHeadersError || submitting}
    >
      {submitting ? (isEdit ? 'Saving...' : 'Creating...') : isEdit ? 'Save Changes' : 'Create'}
    </Button>
    <Button onclick={onClose} variant="ghost" fullWidth>Cancel</Button>
  {/snippet}
</RightSheet>
