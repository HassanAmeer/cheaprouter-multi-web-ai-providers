<script lang="ts">
  import type { WithdrawIconKey } from '../lib/api'

  let {
    name = 'dollar',
    cls = 'h-5 w-5',
  }: {
    name?: WithdrawIconKey | string
    cls?: string
  } = $props()
</script>

{#if name === 'bitcoin'}
  <svg class={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9.5" />
    <path d="M9.5 7.5h4a2.2 2.2 0 0 1 0 4.4H9.5z" />
    <path d="M9.5 11.9h4.6a2.3 2.3 0 0 1 0 4.6H9.5z" />
    <path d="M11 5.5v2M13.5 5.5v2M11 16.5v2M13.5 16.5v2" />
  </svg>
{:else if name === 'binance'}
  <svg class={cls} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 2.5 15.8 6.3 13.7 8.4 12 6.7 10.3 8.4 8.2 6.3 12 2.5Zm6.2 6.2L20.3 10.8 18.2 12.9 16.1 10.8 18.2 8.7ZM12 9.4l2.6 2.6-2.6 2.6L9.4 12 12 9.4ZM5.8 8.7 7.9 10.8 5.8 12.9 3.7 10.8 5.8 8.7ZM12 17.3l1.7-1.7 2.1 2.1L12 21.5l-3.8-3.8 2.1-2.1 1.7 1.7Z" />
  </svg>
{:else if name === 'paypal'}
  <svg class={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M7.5 19.5H5l2.6-14.5h6.1c2.9 0 4.7 1.5 4.2 4.3-.4 2.6-2.5 4.2-5.4 4.2H9.6L8.4 19.5" />
    <path d="M11 14.5h2.2c2.5 0 4.3 1.2 3.9 3.5-.3 1.7-1.8 2.5-3.9 2.5h-2.8l.6-6z" opacity="0.7" />
  </svg>
{:else if name === 'stripe'}
  <svg class={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="3" y="4" width="18" height="16" rx="4" />
    <path d="M15.2 9.2c-.8-.6-1.8-.9-3-.9-1.7 0-2.9.8-2.9 2 0 2.5 5.9 1.6 5.9 4.2 0 1.4-1.3 2.2-3.2 2.2-1.3 0-2.4-.4-3.2-1" />
  </svg>
{:else if name === 'link'}
  <svg class={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M10 13a5 5 0 0 0 7.07 0l2.12-2.12a5 5 0 1 0-7.07-7.07L10.9 5.03" />
    <path d="M14 11a5 5 0 0 0-7.07 0l-2.12 2.12a5 5 0 0 0 7.07 7.07l1.22-1.22" />
  </svg>
{:else if name === 'card'}
  <svg class={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="2.5" y="5" width="19" height="14" rx="2.5" />
    <path d="M2.5 10h19M6.5 15h4" />
  </svg>
{:else if name === 'wallet'}
  <svg class={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M3.5 7.5A2.5 2.5 0 0 1 6 5h12.5a2 2 0 0 1 2 2v2H16a3 3 0 0 0 0 6h4.5v2a2 2 0 0 1-2 2H6a2.5 2.5 0 0 1-2.5-2.5v-9Z" />
    <circle cx="16.5" cy="12" r="1" fill="currentColor" />
  </svg>
{:else}
  <svg class={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9.5" />
    <path d="M12 6.5v11M15 9.2c-.5-.9-1.6-1.4-3-1.4-1.7 0-3 .8-3 2s1.2 1.8 3 2.1c1.8.3 3 .9 3 2.2s-1.3 2.1-3 2.1c-1.5 0-2.6-.6-3.1-1.6" />
  </svg>
{/if}
