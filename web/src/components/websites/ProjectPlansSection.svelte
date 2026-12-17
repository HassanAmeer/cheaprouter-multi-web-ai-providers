<script lang="ts">
  import { api, type Plan, type PlanInput, type PlanModelRule, type PlanPeriod } from '../../api/client'
  import { Check, Copy, Layers, Loader2, Pencil, Plus, Trash2, X } from 'lucide-svelte'
  import CustomSelect from '../../lib/ui/CustomSelect.svelte'

  interface Props {
    projectId: string
    projectName: string
    availableModels?: string[]
  }

  let { projectId, projectName, availableModels = [] }: Props = $props()

  const PERIODS: { id: PlanPeriod; label: string }[] = [
    { id: 'daily', label: 'Daily' },
    { id: 'weekly', label: 'Weekly' },
    { id: 'monthly', label: 'Monthly' },
    { id: 'total', label: 'Total (Lifetime)' },
  ]

  let allPlans = $state<Plan[]>([])
  let loading = $state(false)
  let error = $state<string | null>(null)
  let copiedApi = $state(false)

  let editorOpen = $state(false)
  let editingId = $state<string | null>(null)
  let saving = $state(false)
  let formName = $state('')
  let formDescription = $state('')
  let formPeriod = $state<PlanPeriod>('monthly')
  let formOldPriceUsd = $state('0')
  let formBudgetUsd = $state('0')
  let formHardCutoff = $state(true)
  let formOfferLabel = $state('')
  let formIsRecommended = $state(false)
  let formAnnouncement = $state('')
  let formShowAnnouncement = $state(false)
  let formModelRules = $state<Array<{ model: string; rpmLimit: string; tokensM: string; period: PlanPeriod }>>([])

  let projectPlans = $derived(
    allPlans.filter((p) => !p.websiteId || p.websiteId === projectId),
  )

  let apiUrl = $derived(`/api/external/plans?websiteId=${encodeURIComponent(projectId)}`)

  async function loadPlans() {
    loading = true
    error = null
    try {
      const res = await api.getPlans()
      allPlans = res.plans ?? []
    } catch (err) {
      error = err instanceof Error ? err.message : String(err)
    } finally {
      loading = false
    }
  }

  $effect(() => {
    void projectId
    void loadPlans()
  })

  function openCreate() {
    editingId = null
    formName = ''
    formDescription = ''
    formPeriod = 'monthly'
    formOldPriceUsd = '0'
    formBudgetUsd = '0'
    formHardCutoff = true
    formOfferLabel = ''
    formIsRecommended = false
    formAnnouncement = ''
    formShowAnnouncement = false
    formModelRules = []
    error = null
    editorOpen = true
  }

  function openEdit(plan: Plan) {
    editingId = plan.id
    formName = plan.name
    formDescription = plan.description ?? ''
    formPeriod = plan.period ?? 'monthly'
    formOldPriceUsd = plan.oldLimitMicros && plan.oldLimitMicros > 0 ? String(plan.oldLimitMicros / 1_000_000) : '0'
    formBudgetUsd = String((plan.limitMicros ?? 0) / 1_000_000)
    formHardCutoff = plan.hardCutoff ?? true
    formOfferLabel = plan.offerLabel ?? ''
    formIsRecommended = Boolean(plan.isRecommended)
    formAnnouncement = plan.announcement ?? ''
    formShowAnnouncement = Boolean(plan.showAnnouncement)
    formModelRules = (plan.modelRules ?? []).map((r) => ({
      model: r.model || '',
      rpmLimit: String(r.rpmLimit ?? 0),
      tokensM: r.tokenLimit && r.tokenLimit > 0 ? String(Number((r.tokenLimit / 1_000_000).toFixed(2))) : '0',
      period: r.period ?? plan.period ?? 'monthly',
    }))
    error = null
    editorOpen = true
  }

  async function savePlan(e: SubmitEvent) {
    e.preventDefault()
    const name = formName.trim()
    if (!name) {
      error = 'Plan name is required'
      return
    }
    const oldUsdVal = Number(formOldPriceUsd) || 0
    const usdVal = Number(formBudgetUsd) || 0
    const rules: PlanModelRule[] = formModelRules
      .map((r): PlanModelRule | null => {
        const model = r.model.trim()
        if (!model) return null
        const mTokens = Number(r.tokensM) || 0
        return {
          model,
          rpmLimit: Math.max(0, Math.floor(Number(r.rpmLimit) || 0)),
          tokenLimit: mTokens > 0 ? Math.floor(mTokens * 1_000_000) : 0,
          period: r.period,
        }
      })
      .filter((r): r is PlanModelRule => r !== null)

    const payload: PlanInput = {
      websiteId: projectId,
      name,
      description: formDescription.trim(),
      period: formPeriod,
      oldLimitMicros: oldUsdVal > 0 ? Math.round(oldUsdVal * 1_000_000) : 0,
      limitMicros: usdVal > 0 ? Math.round(usdVal * 1_000_000) : 0,
      rpmLimit: 0,
      tpmLimit: 0,
      concurrencyLimit: 0,
      limitTokens: 0,
      alertPct: 80,
      hardCutoff: formHardCutoff,
      allowedModels: [],
      modelRules: rules,
      offerLabel: formOfferLabel.trim(),
      isRecommended: formIsRecommended,
      announcement: formAnnouncement.trim(),
      showAnnouncement: formShowAnnouncement,
    }
    saving = true
    error = null
    try {
      if (editingId) {
        await api.updatePlan(editingId, payload)
      } else {
        await api.createPlan(payload)
      }
      editorOpen = false
      await loadPlans()
    } catch (err) {
      error = err instanceof Error ? err.message : String(err)
    } finally {
      saving = false
    }
  }

  async function removePlan(plan: Plan) {
    try {
      await api.deletePlan(plan.id)
      await loadPlans()
    } catch (err) {
      error = err instanceof Error ? err.message : String(err)
    }
  }

  function copyApiUrl() {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(apiUrl)
      copiedApi = true
      setTimeout(() => (copiedApi = false), 2000)
    }
  }

  function formatTokens(t?: number): string {
    if (!t || t <= 0) return 'Unlimited'
    if (t >= 1_000_000) return `${Number((t / 1_000_000).toFixed(1))}M`
    if (t >= 1_000) return `${Math.round(t / 1_000)}K`
    return String(t)
  }
</script>

<div class="rounded-2xl border border-[var(--proj-border)] bg-[var(--proj-bg-inner)] p-4 space-y-3">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <div class="flex items-center gap-2">
      <Layers class="w-4 h-4 text-brand-400" />
      <h4 class="text-xs font-semibold text-text-main uppercase tracking-wider">
        Project Plans ({projectPlans.length})
      </h4>
      <span class="text-[11px] text-text-subtle">· {projectName}</span>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onclick={copyApiUrl}
        class="inline-flex items-center gap-1.5 rounded-lg border border-[var(--proj-border)] bg-black/20 px-2.5 py-1 text-[11px] font-mono text-text-muted hover:text-text-main cursor-pointer"
        title="Copy External Website Plans API endpoint"
      >
        {#if copiedApi}
          <Check class="w-3 h-3 text-emerald-400" />
          <span class="text-emerald-400">Copied API</span>
        {:else}
          <Copy class="w-3 h-3" />
          <span>{apiUrl}</span>
        {/if}
      </button>

      <button
        type="button"
        onclick={openCreate}
        class="inline-flex items-center gap-1.5 rounded-lg bg-brand-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-600 cursor-pointer"
      >
        <Plus class="w-3.5 h-3.5" />
        New Plan
      </button>
    </div>
  </div>

  {#if error}
    <div class="rounded-lg border border-red-500/40 bg-red-950/30 px-3 py-2 text-xs text-red-300">
      {error}
    </div>
  {/if}

  {#if loading}
    <div class="flex items-center gap-2 text-xs text-text-subtle py-2">
      <Loader2 class="w-3.5 h-3.5 animate-spin" />
      Loading plans...
    </div>
  {:else if projectPlans.length === 0}
    <p class="text-xs text-text-subtle py-2">
      No plans created yet for this project. Click <strong>New Plan</strong> to create Starter, Pro, or custom plans.
    </p>
  {:else}
    <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
      {#each projectPlans as plan (plan.id)}
        <div class="rounded-xl border border-[var(--proj-border)] bg-black/25 p-3.5 space-y-2.5 flex flex-col justify-between">
          <div class="space-y-1.5">
            <div class="flex items-start justify-between gap-2">
              <div>
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="text-sm font-semibold text-text-main">{plan.name}</span>
                  <span class="rounded px-1.5 py-0.5 text-[10px] font-medium bg-surface-2 text-text-muted capitalize">
                    {plan.period}
                  </span>
                  {#if plan.isRecommended}
                    <span class="rounded-full border border-brand-500/40 bg-brand-500/15 px-2 py-0.5 text-[10px] font-semibold text-brand-300">
                      Recommended
                    </span>
                  {/if}
                  {#if plan.offerLabel}
                    <span class="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                      {plan.offerLabel}
                    </span>
                  {/if}
                </div>
                {#if plan.description}
                  <p class="text-[11px] text-text-subtle mt-0.5">{plan.description}</p>
                {/if}
                {#if plan.showAnnouncement && plan.announcement}
                  <p class="text-[11px] text-emerald-300/90 mt-1 rounded bg-emerald-500/10 border border-emerald-500/20 px-2 py-1">
                    {plan.announcement}
                  </p>
                {/if}
              </div>
              <div class="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onclick={() => openEdit(plan)}
                  class="rounded-md p-1 text-text-muted hover:text-text-main hover:bg-surface-2 cursor-pointer"
                  title="Edit plan"
                >
                  <Pencil class="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onclick={() => removePlan(plan)}
                  class="rounded-md p-1 text-text-muted hover:text-red-400 hover:bg-red-950/30 cursor-pointer"
                  title="Delete plan"
                >
                  <Trash2 class="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-2 text-[11px] font-mono text-text-muted pt-1">
              {#if plan.oldLimitMicros && plan.oldLimitMicros > 0}
                <span class="rounded bg-surface-2/60 px-2 py-0.5 line-through text-text-subtle">
                  ${(plan.oldLimitMicros / 1_000_000).toFixed(2)}
                </span>
              {/if}
              <span class="rounded bg-surface-2 px-2 py-0.5 font-semibold text-text-main">
                {plan.limitMicros > 0 ? `$${(plan.limitMicros / 1_000_000).toFixed(2)}` : 'Free / $0'}
              </span>
            </div>

            {#if plan.modelRules && plan.modelRules.length > 0}
              <div class="pt-1.5 border-t border-[var(--proj-border)] space-y-1">
                <div class="text-[10px] uppercase tracking-wider text-text-subtle">Per-Model Limits</div>
                {#each plan.modelRules as r}
                  <div class="flex items-center justify-between gap-2 text-[11px] font-mono">
                    <span class="text-text-main truncate">{r.model}</span>
                    <span class="text-text-muted shrink-0">
                      {r.rpmLimit && r.rpmLimit > 0 ? `${r.rpmLimit} RPM` : 'Unlim RPM'} · {formatTokens(r.tokenLimit)}
                    </span>
                  </div>
                {/each}
              </div>
            {/if}
          </div>
        </div>
      {/each}
    </div>
  {/if}
</div>

{#if editorOpen}
  <div class="fixed inset-0 z-[100] flex justify-end">
    <button
      type="button"
      class="absolute inset-0 bg-black/55 backdrop-blur-sm"
      aria-label="Close plan sheet"
      onclick={() => (editorOpen = false)}
    ></button>
    <aside
      class="relative z-10 flex h-full w-[90vw] md:w-[40vw] flex-col border-l border-border-subtle bg-surface/95 backdrop-blur-xl shadow-[-16px_0_48px_-12px_rgba(0,0,0,0.75)]"
      role="dialog"
      aria-label={editingId ? 'Edit Project Plan' : 'New Project Plan'}
    >
      <div class="flex items-center justify-between border-b border-border px-5 py-4 shrink-0">
        <div>
          <h3 class="text-base font-semibold text-text-main">
            {editingId ? 'Edit Project Plan' : 'New Project Plan'}
          </h3>
          <p class="text-xs text-text-muted">{projectName}</p>
        </div>
        <button
          type="button"
          onclick={() => (editorOpen = false)}
          class="rounded-lg p-1.5 text-text-muted hover:text-text-main hover:bg-surface-2 cursor-pointer"
        >
          <X class="w-4 h-4" />
        </button>
      </div>

      <form onsubmit={savePlan} class="flex flex-1 flex-col overflow-hidden">
        <div class="flex-1 overflow-y-auto p-5 space-y-4">

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label class="flex flex-col gap-1">
          <span class="text-xs text-text-muted">Plan Name (e.g. Starter, Pro)</span>
          <input
            bind:value={formName}
            required
            placeholder="Starter / Pro"
            class="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-text-main"
          />
        </label>
        <label class="flex flex-col gap-1">
          <span class="text-xs text-text-muted">Billing / Reset Period</span>
          <CustomSelect
            bind:value={formPeriod}
            options={PERIODS.map((p) => ({ value: p.id, label: p.label }))}
            ariaLabel="Billing / Reset Period"
            size="md"
            class="w-full"
          />
        </label>
      </div>

      <label class="flex flex-col gap-1">
        <span class="text-xs text-text-muted">Description</span>
        <input
          bind:value={formDescription}
          placeholder="Shown on your external website pricing card"
          class="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm text-text-main"
        />
      </label>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label class="flex flex-col gap-1">
          <span class="text-xs text-text-muted">Old Price ($ USD, optional)</span>
          <input
            bind:value={formOldPriceUsd}
            inputmode="decimal"
            placeholder="e.g. 20.00"
            class="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm font-mono text-text-main"
          />
        </label>
        <label class="flex flex-col gap-1">
          <span class="text-xs text-text-muted">Current Price ($ USD, 0=Free)</span>
          <input
            bind:value={formBudgetUsd}
            inputmode="decimal"
            placeholder="e.g. 10.00"
            class="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm font-mono text-text-main"
          />
        </label>
      </div>

      <div class="space-y-3 rounded-xl border border-border bg-surface-2/50 p-3.5">
        <div class="text-xs font-semibold text-text-main">Promotion &amp; Badges (for External Website)</div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <label class="flex flex-col gap-1">
            <span class="text-[11px] text-text-muted">Offer Badge (e.g. 50% OFF)</span>
            <input
              bind:value={formOfferLabel}
              placeholder="e.g. 50% OFF"
              class="rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-text-main"
            />
          </label>
          <label class="flex items-center gap-2 pb-1.5 text-xs text-text-main cursor-pointer">
            <input type="checkbox" bind:checked={formIsRecommended} class="rounded" />
            Show <strong>Recommended</strong> badge
          </label>
        </div>
        <div class="space-y-1.5">
          <div class="flex items-center gap-2">
            <button
              type="button"
              role="switch"
              aria-checked={formShowAnnouncement}
              aria-label="Toggle announcement visibility"
              onclick={() => (formShowAnnouncement = !formShowAnnouncement)}
              class="relative inline-flex h-4 w-7 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 {formShowAnnouncement ? 'bg-emerald-500' : 'bg-zinc-700'}"
            >
              <span
                class="pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow transition duration-200 {formShowAnnouncement ? 'translate-x-3' : 'translate-x-0'}"
              ></span>
            </button>
            <span class="text-[11px] text-text-muted">Announcement Message</span>
          </div>
          <input
            bind:value={formAnnouncement}
            placeholder="e.g. Launch special: 50% off for first 3 months!"
            class="w-full rounded-lg border border-border bg-surface px-3 py-1.5 text-xs text-text-main"
          />
        </div>
      </div>

      <div class="space-y-2 rounded-xl border border-border bg-surface-2/50 p-3.5">
        <div class="flex items-center justify-between gap-2">
          <div>
            <div class="text-xs font-semibold text-text-main">Per-Model Limits (0 = Unlimited)</div>
            <div class="text-[11px] text-text-subtle">
              Set specific tokens (e.g. 10M, 200M) or RPM for individual models in this plan.
            </div>
          </div>
          <button
            type="button"
            onclick={() =>
              (formModelRules = [
                ...formModelRules,
                { model: availableModels[0] || '', rpmLimit: '30', tokensM: '10', period: formPeriod },
              ])}
            class="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-xs text-text-main hover:bg-surface-2 cursor-pointer"
          >
            <Plus class="w-3.5 h-3.5" />
            Add Model Limit
          </button>
        </div>

        {#if availableModels.length > 0}
          <datalist id="project-plan-models">
            {#each availableModels as m}
              <option value={m}></option>
            {/each}
          </datalist>
        {/if}

        {#if formModelRules.length > 0}
          <div class="space-y-2 pt-1">
            {#each formModelRules as rule, idx}
              <div class="grid grid-cols-[1.5fr_0.7fr_0.8fr_0.9fr_auto] gap-2 items-center">
                <input
                  bind:value={rule.model}
                  list={availableModels.length > 0 ? 'project-plan-models' : undefined}
                  placeholder="openai/gpt-4o"
                  class="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-mono text-text-main"
                />
                <input
                  bind:value={rule.rpmLimit}
                  inputmode="numeric"
                  placeholder="RPM (0=unlim)"
                  title="RPM (0 = unlimited)"
                  class="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-mono text-text-main"
                />
                <input
                  bind:value={rule.tokensM}
                  inputmode="decimal"
                  placeholder="Tokens M (0=unlim)"
                  title="Tokens in Millions (e.g. 10 = 10M, 200 = 200M, 0 = unlimited)"
                  class="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-mono text-text-main"
                />
                <CustomSelect
                  bind:value={rule.period}
                  options={PERIODS.map((p) => ({ value: p.id, label: p.label }))}
                  ariaLabel="Model rule period"
                  size="sm"
                  minWidth="7rem"
                  class="w-full"
                />
                <button
                  type="button"
                  onclick={() => (formModelRules = formModelRules.filter((_, i) => i !== idx))}
                  class="p-1.5 text-text-muted hover:text-red-400 cursor-pointer"
                  title="Remove"
                >
                  <Trash2 class="w-3.5 h-3.5" />
                </button>
              </div>
            {/each}
          </div>
        {/if}
      </div>

        </div>

        <div class="flex items-center justify-end gap-2 border-t border-border px-5 py-3.5 shrink-0">
          <button
            type="button"
            onclick={() => (editorOpen = false)}
            class="rounded-lg border border-border px-3 py-2 text-xs text-text-muted hover:text-text-main cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            class="inline-flex items-center gap-1.5 rounded-lg bg-brand-500 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-600 disabled:opacity-50 cursor-pointer"
          >
            {#if saving}
              <Loader2 class="w-3.5 h-3.5 animate-spin" />
            {/if}
            Save Plan
          </button>
        </div>
      </form>
    </aside>
  </div>
{/if}
