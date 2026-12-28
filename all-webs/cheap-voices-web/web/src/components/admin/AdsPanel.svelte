<script lang="ts">
  import { onMount } from 'svelte'
  import {
    AD_ICON_OPTIONS,
    apiFetch,
    CHAT_IMAGE_ACCEPT,
    uploadAdImage,
    validateChatImageFile,
    type AdIconKey,
    type AdItem,
    type AdPlacement,
  } from '../../lib/api'
  import SiteIcons from '../SiteIcons.svelte'

  let {
    theme = 'dark',
    onNotify,
    onError,
    onCountChange,
  }: {
    theme: 'dark' | 'light'
    onNotify: (msg: string) => void
    onError: (msg: string) => void
    onCountChange?: (activeCount: number) => void
  } = $props()

  let loading = $state(false)
  let ads = $state<AdItem[]>([])
  let filter = $state<'all' | AdPlacement>('all')

  let editorOpen = $state(false)
  let editingId = $state<string | null>(null)
  let saving = $state(false)
  let uploading = $state(false)
  let uploadError = $state('')
  let fileInputEl = $state<HTMLInputElement | null>(null)

  let form = $state<{
    placement: AdPlacement
    title: string
    subtitle: string
    badge: string
    icon_key: AdIconKey
    image_url: string
    cta_text: string
    cta_url: string
    active: boolean
    sort_order: number
  }>({
    placement: 'banner',
    title: '',
    subtitle: '',
    badge: '',
    icon_key: 'sparkles',
    image_url: '',
    cta_text: 'Apply Now',
    cta_url: '',
    active: true,
    sort_order: 1,
  })

  const isLight = $derived(theme === 'light')
  const cardCls = $derived(
    isLight
      ? 'border-zinc-300/80 bg-gradient-to-br from-[#f8f8fa] via-[#efefef] to-[#e7e7ec] text-zinc-900 shadow-sm'
      : 'border-white/12 bg-gradient-to-br from-[#202024] via-[#111113] to-[#070708] text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.09)]',
  )
  const cardHoverCls = $derived(isLight ? 'hover:border-zinc-400' : 'hover:border-white/25')
  const itemCls = $derived(
    isLight
      ? 'border-zinc-300/80 bg-white/85 text-zinc-900'
      : 'border-white/10 bg-black/45 text-zinc-100',
  )
  const iconTileCls = $derived(
    isLight
      ? 'border-zinc-300 bg-white text-zinc-800 shadow-sm'
      : 'border-white/15 bg-black/65 text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]',
  )
  const pillBtnCls = $derived(
    isLight
      ? 'border-zinc-300 bg-white text-zinc-900 hover:bg-zinc-900 hover:text-white'
      : 'border-white/20 bg-white/[0.06] text-zinc-100 hover:bg-white hover:text-black',
  )
  const inputCls = $derived(
    isLight
      ? 'border-zinc-300 bg-white text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900'
      : 'border-white/15 bg-black/65 text-white placeholder:text-zinc-500 focus:border-white/40',
  )
  const sheenCls = $derived(
    isLight
      ? 'bg-[radial-gradient(ellipse_75%_80%_at_90%_10%,rgba(255,255,255,0.55),transparent_70%)]'
      : 'bg-[radial-gradient(ellipse_75%_80%_at_90%_10%,rgba(255,255,255,0.07),transparent_70%)]',
  )

  const PLACEMENTS: Array<{ id: AdPlacement; label: string; desc: string }> = [
    { id: 'header', label: 'Header Bar', desc: 'Compact promo strip at the very top of the page above navbar.' },
    { id: 'banner', label: 'Hero Banner', desc: 'Featured banner card displayed inside the landing page.' },
    { id: 'bottom', label: 'Bottom Bar', desc: 'Full-width promotional strip right above the footer.' },
  ]

  const filteredAds = $derived(
    filter === 'all' ? ads : ads.filter((a) => a.placement === filter),
  )

  const activeCount = $derived(ads.filter((a) => a.active).length)

  $effect(() => {
    onCountChange?.(activeCount)
  })

  function countFor(p: AdPlacement): number {
    return ads.filter((a) => a.placement === p).length
  }

  async function loadAds() {
    loading = true
    try {
      const res = await apiFetch<{ ads: AdItem[] }>('/api/admin/ads')
      ads = Array.isArray(res.ads) ? res.ads : []
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to load ads.')
    } finally {
      loading = false
    }
  }

  function openNewAd(defaultPlacement: AdPlacement = 'banner') {
    editingId = null
    uploadError = ''
    form = {
      placement: filter === 'all' ? defaultPlacement : filter,
      title: '',
      subtitle: '',
      badge: 'NEW',
      icon_key: 'sparkles',
      image_url: '',
      cta_text: 'Apply Now',
      cta_url: '',
      active: true,
      sort_order: 1,
    }
    editorOpen = true
  }

  function openEditAd(ad: AdItem) {
    editingId = ad.id
    uploadError = ''
    form = {
      placement: ad.placement,
      title: ad.title,
      subtitle: ad.subtitle || '',
      badge: ad.badge || '',
      icon_key: ad.icon_key || 'sparkles',
      image_url: ad.image_url || '',
      cta_text: ad.cta_text || '',
      cta_url: ad.cta_url || '',
      active: ad.active,
      sort_order: ad.sort_order || 0,
    }
    editorOpen = true
  }

  function closeEditor() {
    editorOpen = false
    editingId = null
    uploadError = ''
  }

  async function handleImagePick(e: Event) {
    const input = e.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    const vErr = validateChatImageFile(file)
    if (vErr) {
      uploadError = vErr
      return
    }
    uploadError = ''
    uploading = true
    try {
      const url = await uploadAdImage(file)
      form.image_url = url
    } catch (err) {
      uploadError = err instanceof Error ? err.message : 'Failed to upload image.'
    } finally {
      uploading = false
    }
  }

  async function saveAd(e: Event) {
    e.preventDefault()
    if (!form.title.trim()) {
      onError('Ad title is required.')
      return
    }
    saving = true
    try {
      const payload = {
        placement: form.placement,
        title: form.title.trim(),
        subtitle: form.subtitle.trim(),
        badge: form.badge.trim(),
        icon_key: form.icon_key,
        image_url: form.image_url.trim() || null,
        cta_text: form.cta_text.trim(),
        cta_url: form.cta_url.trim(),
        active: form.active,
        sort_order: Number(form.sort_order || 0),
      }
      if (editingId) {
        const res = await apiFetch<{ ad: AdItem }>(`/api/admin/ads/${encodeURIComponent(editingId)}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        })
        ads = ads.map((a) => (a.id === editingId ? res.ad : a))
        onNotify('Ad updated.')
      } else {
        const res = await apiFetch<{ ad: AdItem }>('/api/admin/ads', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        ads = [res.ad, ...ads]
        onNotify('Ad created.')
      }
      closeEditor()
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save ad.')
    } finally {
      saving = false
    }
  }

  async function toggleAdActive(ad: AdItem) {
    try {
      const res = await apiFetch<{ ad: AdItem }>(`/api/admin/ads/${encodeURIComponent(ad.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !ad.active }),
      })
      ads = ads.map((a) => (a.id === ad.id ? res.ad : a))
      onNotify(res.ad.active ? `"${res.ad.title}" is now live.` : `"${res.ad.title}" paused.`)
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to toggle ad.')
    }
  }

  async function deleteAd(ad: AdItem) {
    if (!confirm(`Delete ad "${ad.title}"?`)) return
    try {
      await apiFetch(`/api/admin/ads/${encodeURIComponent(ad.id)}`, { method: 'DELETE' })
      ads = ads.filter((a) => a.id !== ad.id)
      if (editingId === ad.id) closeEditor()
      onNotify(`Deleted "${ad.title}".`)
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to delete ad.')
    }
  }

  function placementLabel(p: AdPlacement): string {
    return PLACEMENTS.find((x) => x.id === p)?.label || p
  }

  onMount(loadAds)
</script>

<div class="mb-6 flex flex-wrap items-end justify-between gap-4">
  <div>
    <span class="inline-block font-mono text-[10px] font-bold uppercase tracking-[0.18em] opacity-50">Promotions</span>
    <h1 class="mt-0.5 text-xl font-bold tracking-tight sm:text-2xl">Ads Manager</h1>
    <p class="mt-0.5 text-sm opacity-60">
      Run promotional ads in <strong>Header</strong>, <strong>Banner</strong>, or <strong>Bottom</strong> slots with title, subtitle, icon/image, and CTA button link.
    </p>
  </div>

  <div class="flex flex-wrap items-center gap-2">
    <button
      type="button"
      onclick={loadAds}
      disabled={loading}
      class="cursor-pointer rounded-full border px-4 py-1.5 font-mono text-[10.5px] font-bold uppercase tracking-wider transition-all disabled:opacity-50 {pillBtnCls}"
    >
      {loading ? 'Refreshing…' : 'Refresh'}
    </button>
    <button
      type="button"
      onclick={() => openNewAd('banner')}
      class="cursor-pointer rounded-full border px-5 py-1.5 font-mono text-[10.5px] font-bold uppercase tracking-wider transition-all {isLight
        ? 'border-zinc-900 bg-zinc-900 text-white hover:bg-black'
        : 'border-white bg-white text-black hover:bg-zinc-200'}"
    >
      + New Ad
    </button>
  </div>
</div>

<!-- Placement Filter Pills -->
<div class="mb-5 flex flex-wrap gap-2">
  <button
    type="button"
    onclick={() => (filter = 'all')}
    class="inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider transition-all sm:px-4 sm:py-2 sm:text-[10.5px] {filter === 'all'
      ? isLight ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-white bg-white text-black'
      : pillBtnCls}"
  >
    All Slots
    <span class="rounded-full px-1.5 py-0.5 text-[9.5px] {filter === 'all' ? (isLight ? 'bg-white/20 text-white' : 'bg-black/15 text-black') : 'bg-white/10'}">
      {ads.length}
    </span>
  </button>
  {#each PLACEMENTS as p (p.id)}
    <button
      type="button"
      onclick={() => (filter = p.id)}
      class="inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider transition-all sm:px-4 sm:py-2 sm:text-[10.5px] {filter === p.id
        ? isLight ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-white bg-white text-black'
        : pillBtnCls}"
    >
      {p.label}
      <span class="rounded-full px-1.5 py-0.5 text-[9.5px] {filter === p.id ? (isLight ? 'bg-white/20 text-white' : 'bg-black/15 text-black') : 'bg-white/10'}">
        {countFor(p.id)}
      </span>
    </button>
  {/each}
</div>

<!-- Ads List -->
<div class="grid grid-cols-1 gap-4 xl:grid-cols-2">
  {#each filteredAds as ad (ad.id)}
    <div class="group relative flex flex-col justify-between overflow-hidden rounded-2xl border p-4 transition-all duration-200 sm:p-5 {cardCls} {cardHoverCls}">
      <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
      <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>

      <div class="relative z-10">
        <div class="flex flex-wrap items-start justify-between gap-2.5 sm:flex-nowrap sm:gap-3">
          <div class="flex min-w-0 flex-1 items-start gap-3">
            {#if ad.image_url}
              <img
                src={ad.image_url}
                alt={ad.title}
                class="h-12 w-12 shrink-0 rounded-xl border border-white/15 object-cover"
              />
            {:else if ad.icon_key !== 'none'}
              <span class="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border {iconTileCls}">
                <SiteIcons name={ad.icon_key} cls="h-5 w-5" />
              </span>
            {/if}

            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider {isLight ? 'border-zinc-300 bg-white text-zinc-700' : 'border-white/20 bg-white/[0.06] text-zinc-200'}">
                  {placementLabel(ad.placement)}
                </span>
                {#if ad.badge}
                  <span class="rounded-full border border-[#fda4af]/35 bg-[#fda4af]/15 px-2 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#fda4af]">
                    {ad.badge}
                  </span>
                {/if}
              </div>
              <h3 class="mt-1.5 text-sm font-bold tracking-tight leading-snug">{ad.title}</h3>
              {#if ad.subtitle}
                <p class="mt-1 text-xs leading-relaxed opacity-65">{ad.subtitle}</p>
              {/if}
            </div>
          </div>

          <button
            type="button"
            onclick={() => toggleAdActive(ad)}
            class="shrink-0 cursor-pointer rounded-full border px-3 py-1 font-mono text-[9.5px] font-bold uppercase tracking-wider transition-all {ad.active
              ? isLight ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
              : isLight ? 'border-zinc-300 bg-zinc-100 text-zinc-600' : 'border-white/15 bg-white/[0.04] text-zinc-400'}"
          >
            {ad.active ? 'Live ●' : 'Paused'}
          </button>
        </div>

        {#if ad.cta_text || ad.cta_url}
          <div class="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border px-3 py-2 font-mono text-[10.5px] {isLight ? 'border-zinc-300 bg-white/75' : 'border-white/10 bg-black/45'}">
            <span class="shrink-0 font-bold opacity-85">CTA: {ad.cta_text || '—'}</span>
            <span class="shrink-0 opacity-40">→</span>
            <span class="min-w-0 max-w-full flex-1 truncate opacity-60">{ad.cta_url || '—'}</span>
          </div>
        {/if}
      </div>

      <div class="relative z-10 mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-3 {isLight ? 'border-zinc-300/70' : 'border-white/10'}">
        <span class="font-mono text-[10px] opacity-45">Order: {ad.sort_order}</span>
        <div class="flex items-center gap-2">
          <button
            type="button"
            onclick={() => openEditAd(ad)}
            class="cursor-pointer rounded-full border px-3.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition-all {pillBtnCls}"
          >
            Edit
          </button>
          <button
            type="button"
            onclick={() => deleteAd(ad)}
            class="cursor-pointer rounded-full border border-rose-400/30 bg-rose-500/10 px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-rose-300 transition-colors hover:bg-rose-500/20"
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  {:else}
    <div class="col-span-full rounded-2xl border border-dashed py-14 text-center text-sm opacity-60 {isLight ? 'border-zinc-300' : 'border-white/15'}">
      No ads found in this slot. Click <strong>+ New Ad</strong> to create one.
    </div>
  {/each}
</div>

<!-- Right-Side Ad Editor Sheet / Drawer -->
{#if editorOpen}
  <div class="fixed inset-0 z-[95] flex justify-end" role="dialog" aria-modal="true" aria-label={editingId ? 'Edit Ad' : 'Create New Ad'}>
    <button
      type="button"
      onclick={closeEditor}
      aria-label="Close ad editor"
      class="absolute inset-0 cursor-pointer bg-black/65 backdrop-blur-[2px]"
    ></button>

    <aside
      class="relative z-10 flex h-full w-full max-w-[520px] flex-col overflow-hidden border-l shadow-2xl {isLight
        ? 'border-zinc-300 bg-gradient-to-b from-[#fafafa] via-[#f2f2f4] to-[#e9e9ee] text-zinc-900'
        : 'border-white/15 bg-gradient-to-b from-[#1a1a1d] via-[#101012] to-[#070708] text-zinc-100'}"
    >
      <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
      <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>

      <header class="relative z-10 flex items-center justify-between gap-3 border-b px-4 py-3.5 sm:px-5 sm:py-4 {isLight ? 'border-zinc-300/80 bg-white/80' : 'border-white/10 bg-black/45'}">
        <div class="min-w-0">
          <h2 class="text-base font-bold tracking-tight">{editingId ? 'Edit Ad' : 'Create New Ad'}</h2>
          <p class="text-xs opacity-55">Configure placement, copy, icon/image, and CTA button.</p>
        </div>
        <button
          type="button"
          onclick={closeEditor}
          aria-label="Close"
          class="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border transition-colors {pillBtnCls}"
        >✕</button>
      </header>

      <form onsubmit={saveAd} class="docs-scroll relative z-10 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5 sm:py-5">
        <!-- Placement -->
        <div>
          <div class="mb-2 font-mono text-[10px] font-bold uppercase tracking-[0.14em] opacity-60">Placement</div>
          <div class="grid grid-cols-1 gap-2 min-[420px]:grid-cols-3">
            {#each PLACEMENTS as p (p.id)}
              <button
                type="button"
                onclick={() => (form.placement = p.id)}
                class="cursor-pointer rounded-xl border px-3 py-2 text-center transition-all min-[420px]:px-2.5 min-[420px]:py-2.5 min-[420px]:text-left sm:px-3 {form.placement === p.id
                  ? isLight ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-white bg-white text-black'
                  : itemCls + ' ' + cardHoverCls}"
              >
                <div class="font-mono text-[10px] font-bold uppercase tracking-wider">{p.label}</div>
              </button>
            {/each}
          </div>
          <p class="mt-1.5 text-[11px] opacity-55">{PLACEMENTS.find((p) => p.id === form.placement)?.desc}</p>
        </div>

        <!-- Title & Badge -->
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div class="sm:col-span-2">
            <label for="ad-title" class="mb-1 block font-mono text-[10px] font-bold uppercase tracking-wider opacity-60">Title *</label>
            <input
              id="ad-title"
              type="text"
              bind:value={form.title}
              required
              placeholder="e.g. 50% off Pro Voice Studio"
              class="w-full rounded-xl border px-3 py-2.5 text-xs outline-none {inputCls}"
            />
          </div>
          <div>
            <label for="ad-badge" class="mb-1 block font-mono text-[10px] font-bold uppercase tracking-wider opacity-60">Badge</label>
            <input
              id="ad-badge"
              type="text"
              bind:value={form.badge}
              placeholder="NEW / DEAL"
              class="w-full rounded-xl border px-3 py-2.5 font-mono text-xs uppercase outline-none {inputCls}"
            />
          </div>
        </div>

        <!-- Subtitle -->
        <div>
          <label for="ad-subtitle" class="mb-1 block font-mono text-[10px] font-bold uppercase tracking-wider opacity-60">Subtitle / Description</label>
          <textarea
            id="ad-subtitle"
            rows="2"
            bind:value={form.subtitle}
            placeholder="Short supporting text shown beside or under the title..."
            class="w-full resize-none rounded-xl border px-3 py-2.5 text-xs outline-none {inputCls}"
          ></textarea>
        </div>

        <!-- Icon & Image Upload -->
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label for="ad-icon" class="mb-1 block font-mono text-[10px] font-bold uppercase tracking-wider opacity-60">Preset Icon</label>
            <select
              id="ad-icon"
              bind:value={form.icon_key}
              class="w-full rounded-xl border px-3 py-2.5 text-xs outline-none {inputCls}"
            >
              {#each AD_ICON_OPTIONS as opt (opt.value)}
                <option value={opt.value}>{opt.label}</option>
              {/each}
            </select>
          </div>
          <div>
            <label for="ad-order" class="mb-1 block font-mono text-[10px] font-bold uppercase tracking-wider opacity-60">Sort Order</label>
            <input
              id="ad-order"
              type="number"
              bind:value={form.sort_order}
              class="w-full rounded-xl border px-3 py-2.5 font-mono text-xs outline-none {inputCls}"
            />
          </div>
        </div>

        <div>
          <div class="mb-1 flex flex-wrap items-center justify-between gap-2">
            <label for="ad-image-url" class="font-mono text-[10px] font-bold uppercase tracking-wider opacity-60">Image (Upload or URL — optional)</label>
            <button
              type="button"
              onclick={() => fileInputEl?.click()}
              disabled={uploading}
              class="shrink-0 cursor-pointer font-mono text-[10px] font-bold uppercase tracking-wider text-[#fda4af] hover:underline disabled:opacity-50"
            >
              {uploading ? 'Uploading…' : 'Upload Image'}
            </button>
          </div>
          <input
            bind:this={fileInputEl}
            type="file"
            accept={CHAT_IMAGE_ACCEPT}
            onchange={handleImagePick}
            class="hidden"
          />
          <input
            id="ad-image-url"
            type="text"
            bind:value={form.image_url}
            placeholder="https://... or upload PNG/JPG/WebP/GIF"
            class="w-full rounded-xl border px-3 py-2.5 font-mono text-xs outline-none {inputCls}"
          />
          {#if uploadError}
            <p class="mt-1.5 text-[11px] text-rose-300">{uploadError}</p>
          {/if}
          {#if form.image_url}
            <div class="mt-2 flex flex-wrap items-center gap-3 rounded-xl border p-2 sm:flex-nowrap {isLight ? 'border-zinc-300 bg-white' : 'border-white/10 bg-black/50'}">
              <img src={form.image_url} alt="Ad preview" class="h-12 w-12 shrink-0 rounded-lg border border-white/15 object-cover" />
              <span class="min-w-0 flex-1 truncate font-mono text-[10px] opacity-65">{form.image_url}</span>
              <button
                type="button"
                onclick={() => (form.image_url = '')}
                class="shrink-0 cursor-pointer rounded-full border border-rose-400/30 px-2.5 py-1 font-mono text-[9.5px] font-bold text-rose-300"
              >Remove</button>
            </div>
          {/if}
        </div>

        <!-- CTA Button -->
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label for="ad-cta-text" class="mb-1 block font-mono text-[10px] font-bold uppercase tracking-wider opacity-60">Button Text</label>
            <input
              id="ad-cta-text"
              type="text"
              bind:value={form.cta_text}
              placeholder="Apply Now / Claim Offer"
              class="w-full rounded-xl border px-3 py-2.5 text-xs outline-none {inputCls}"
            />
          </div>
          <div>
            <label for="ad-cta-url" class="mb-1 block font-mono text-[10px] font-bold uppercase tracking-wider opacity-60">Button Link</label>
            <input
              id="ad-cta-url"
              type="text"
              bind:value={form.cta_url}
              placeholder="https://... or /signup"
              class="w-full rounded-xl border px-3 py-2.5 font-mono text-xs outline-none {inputCls}"
            />
          </div>
        </div>

        <!-- Active Toggle -->
        <label class="flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-3 sm:px-4 {isLight ? 'border-zinc-300 bg-white' : 'border-white/12 bg-black/45'}">
          <div class="min-w-0">
            <div class="text-xs font-bold">Active (Show Live)</div>
            <div class="text-[11px] opacity-55">Display this ad on the website immediately when saved.</div>
          </div>
          <input type="checkbox" bind:checked={form.active} class="h-4 w-4 shrink-0 accent-emerald-500" />
        </label>

        <!-- Live Mini Preview -->
        <div>
          <div class="mb-2 font-mono text-[10px] font-bold uppercase tracking-[0.14em] opacity-60">Live Preview ({placementLabel(form.placement)})</div>
          <div class="relative flex flex-wrap items-center justify-between gap-3 overflow-hidden rounded-2xl border px-3.5 py-3 text-slate-100 shadow-lg sm:px-4 {form.placement === 'header'
            ? 'border-[#94a3ff]/18 bg-gradient-to-r from-[#04060d] via-[#0a0f22] to-[#04060d]'
            : 'border-white/12 bg-gradient-to-br from-[#18181b] via-[#0f0f11] to-[#09090b]'}">
            <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-60" aria-hidden="true"></div>
            <div class="relative z-10 flex min-w-0 max-w-full flex-1 items-center gap-3">
              {#if form.image_url}
                <img src={form.image_url} alt="Preview" class="h-9 w-9 shrink-0 rounded-lg border border-white/15 object-cover" />
              {:else if form.icon_key !== 'none'}
                <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/[0.06] text-slate-200">
                  <SiteIcons name={form.icon_key} cls="h-4 w-4" />
                </span>
              {/if}
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-1.5">
                  {#if form.badge}
                    <span class="shrink-0 rounded-full border border-white/15 bg-white/[0.07] px-2 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider text-slate-200">
                      {form.badge}
                    </span>
                  {/if}
                  <span class="min-w-0 truncate text-xs font-bold">{form.title || 'Your ad title here'}</span>
                </div>
                {#if form.subtitle}
                  <p class="mt-0.5 truncate text-[11px] text-slate-300/75">{form.subtitle}</p>
                {/if}
              </div>
            </div>
            {#if form.cta_text}
              <span class="relative z-10 shrink-0 rounded-full bg-white px-3.5 py-1.5 text-[10.5px] font-bold text-[#070a16]">
                {form.cta_text}
              </span>
            {/if}
          </div>
        </div>

        <!-- Actions -->
        <div class="flex flex-wrap items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onclick={closeEditor}
            class="cursor-pointer rounded-full border px-4 py-2 font-mono text-[10.5px] font-bold uppercase tracking-wider {pillBtnCls}"
          >Cancel</button>
          <button
            type="submit"
            disabled={saving || uploading}
            class="cursor-pointer rounded-full border px-5 py-2 font-mono text-[10.5px] font-bold uppercase tracking-wider transition-all disabled:opacity-50 {isLight
              ? 'border-zinc-900 bg-zinc-900 text-white hover:bg-black'
              : 'border-white bg-white text-black hover:bg-zinc-200'}"
          >
            {saving ? 'Saving…' : editingId ? 'Save Changes' : 'Create Ad'}
          </button>
        </div>
      </form>
    </aside>
  </div>
{/if}
