<script lang="ts">
  // Port of decolua/9router src/shared/components/Input.js
  let {
    label = '',
    type = 'text',
    placeholder = '',
    value = $bindable(''),
    error = '',
    hint = '',
    icon = '',
    disabled = false,
    required = false,
    min = '',
    max = '',
    class: klass = '',
    inputClass = '',
    /**
     * Optional field id. Set it and the label points at the input, so clicking the
     * label focuses the field and a screen reader announces the pair; without one
     * the label is decoration.
     */
    id = '',
    /**
     * Show an eye icon button that toggles a password field between hidden and
     * visible text. Only takes effect when type === 'password'.
     */
    toggleable = false
  }: {
    label?: string
    type?: string
    placeholder?: string
    /**
     * The field's value. A number is legitimate: Svelte binds `<input
     * type="number">` as a number, so declaring only `string` described the seed
     * and not what the field actually holds after a keystroke.
     */
    value?: string | number
    error?: string
    hint?: string
    icon?: string
    disabled?: boolean
    required?: boolean
    min?: string
    max?: string
    class?: string
    inputClass?: string
    id?: string
    toggleable?: boolean
  } = $props()

  let revealed = $state(false)
  let effectiveType = $derived(type === 'password' && revealed ? 'text' : type)
</script>

<div class="flex flex-col gap-1.5 {klass}">
  {#if label}
    <label class="text-sm font-medium text-text-main" for={id || undefined}>
      {label}
      {#if required}<span class="text-red-500 ml-1">*</span>{/if}
    </label>
  {/if}

  <div class="relative">
    {#if icon}
      <div class="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none text-text-muted">
        <span class="material-symbols-outlined text-[20px]">{icon}</span>
      </div>
    {/if}
    <input
      id={id || undefined}
      type={effectiveType}
      {placeholder}
      {disabled}
      {min}
      {max}
      bind:value
      class="w-full py-2.5 px-3 text-sm text-text-main bg-surface-2 rounded-[10px] border border-transparent placeholder-text-muted/70 focus:outline-none focus:ring-1 focus:ring-brand-500/20 focus:border-brand-500/35 transition-all duration-150 ease-out disabled:opacity-50 disabled:cursor-not-allowed text-[16px] sm:text-sm {icon ? 'pl-10' : ''} {toggleable && type === 'password' ? 'pr-11' : ''} {error ? 'ring-1 ring-red-500/60 focus:ring-1 focus:ring-red-500/25 border-red-500/40' : ''} {inputClass}"
    />
    {#if toggleable && type === 'password'}
      <button
        type="button"
        aria-label={revealed ? 'Hide value' : 'Show value'}
        title={revealed ? 'Hide value' : 'Show value'}
        class="absolute inset-y-0 right-0 flex items-center pr-3 text-text-muted hover:text-text-main transition-colors"
        onclick={() => (revealed = !revealed)}
      >
        <span class="material-symbols-outlined text-[20px]">{revealed ? 'visibility_off' : 'visibility'}</span>
      </button>
    {/if}
  </div>

  {#if error}
    <p class="text-xs text-red-500 flex items-center gap-1">
      <span class="material-symbols-outlined text-[14px]">error</span>
      {error}
    </p>
  {:else if hint}
    <p class="text-xs text-text-muted">{hint}</p>
  {/if}
</div>
