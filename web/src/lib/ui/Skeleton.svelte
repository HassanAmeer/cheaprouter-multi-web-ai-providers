<script lang="ts">
  let {
    class: klass = '',
    rounded = 'md',
    ariaLabel,
  }: {
    class?: string
    rounded?: 'none' | 'sm' | 'md' | 'lg' | 'xl' | 'full'
    ariaLabel?: string
  } = $props()

  const roundedClasses: Record<string, string> = {
    none: 'rounded-none',
    sm: 'rounded-md',
    md: 'rounded-[10px]',
    lg: 'rounded-[14px]',
    xl: 'rounded-2xl',
    full: 'rounded-full',
  }
</script>

<div
  class="shimmer {roundedClasses[rounded] ?? 'rounded-[10px]'} {klass}"
  aria-hidden={ariaLabel ? undefined : 'true'}
  role={ariaLabel ? 'status' : undefined}
  aria-label={ariaLabel}
></div>
