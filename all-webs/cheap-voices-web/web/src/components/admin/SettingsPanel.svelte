<script lang="ts">
  import { onMount } from 'svelte'
  import {
    apiFetch,
    CONTACT_TYPE_OPTIONS,
    SOCIAL_PLATFORM_OPTIONS,
    type ContactButtonItem,
    type ContactButtonType,
    type NavLinkItem,
    type SiteSettings,
    type SocialLinkItem,
    type SocialPlatform,
  } from '../../lib/api'
  import SiteIcons from '../SiteIcons.svelte'

  let {
    theme = 'dark',
    onNotify,
    onError,
  }: {
    theme: 'dark' | 'light'
    onNotify: (msg: string) => void
    onError: (msg: string) => void
  } = $props()

  let loading = $state(false)
  let saving = $state(false)
  let dirty = $state(false)
  let section = $state<'social' | 'contact' | 'nav'>('social')

  let socialLinks = $state<SocialLinkItem[]>([])
  let contactButtons = $state<ContactButtonItem[]>([])
  let navLinks = $state<NavLinkItem[]>([])

  const isLight = $derived(theme === 'light')
  const cardCls = $derived(
    isLight
      ? 'border-zinc-300/80 bg-gradient-to-br from-[#f8f8fa] via-[#efefef] to-[#e7e7ec] text-zinc-900 shadow-sm'
      : 'border-white/12 bg-gradient-to-br from-[#202024] via-[#111113] to-[#070708] text-zinc-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.09)]',
  )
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

  function uid(prefix: string): string {
    return `${prefix}_${Math.random().toString(36).slice(2, 8)}`
  }

  function markDirty() {
    dirty = true
  }

  async function loadSettings() {
    loading = true
    try {
      const res = await apiFetch<{ settings: SiteSettings }>('/api/admin/settings')
      socialLinks = Array.isArray(res.settings?.social_links) ? res.settings.social_links : []
      contactButtons = Array.isArray(res.settings?.contact_buttons) ? res.settings.contact_buttons : []
      navLinks = Array.isArray(res.settings?.nav_links) ? res.settings.nav_links : []
      dirty = false
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to load settings.')
    } finally {
      loading = false
    }
  }

  async function saveSettings() {
    saving = true
    try {
      const res = await apiFetch<{ ok: boolean; settings: SiteSettings }>('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          social_links: socialLinks,
          contact_buttons: contactButtons,
          nav_links: navLinks,
        }),
      })
      socialLinks = res.settings.social_links
      contactButtons = res.settings.contact_buttons
      navLinks = res.settings.nav_links
      dirty = false
      onNotify('Settings saved and updated live on the website.')
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save settings.')
    } finally {
      saving = false
    }
  }

  function addSocial() {
    socialLinks = [
      ...socialLinks,
      { id: uid('soc'), platform: 'youtube' as SocialPlatform, label: 'YouTube', url: 'https://youtube.com/@yourchannel', enabled: true, show_footer: true },
    ]
    markDirty()
  }

  function removeSocial(id: string) {
    socialLinks = socialLinks.filter((s) => s.id !== id)
    markDirty()
  }

  function moveItem<T extends { id: string }>(arr: T[], idx: number, dir: -1 | 1): T[] {
    const nextIdx = idx + dir
    if (nextIdx < 0 || nextIdx >= arr.length) return arr
    const copy = [...arr]
    const [moved] = copy.splice(idx, 1)
    copy.splice(nextIdx, 0, moved)
    return copy
  }

  function addContactButton() {
    contactButtons = [
      ...contactButtons,
      {
        id: uid('cnt'),
        type: 'whatsapp' as ContactButtonType,
        label: 'WhatsApp',
        url: 'https://wa.me/923000000000',
        enabled: true,
        show_header: false,
        show_footer: true,
        show_chat: true,
      },
    ]
    markDirty()
  }

  function removeContactButton(id: string) {
    contactButtons = contactButtons.filter((c) => c.id !== id)
    markDirty()
  }

  function addNavLink() {
    navLinks = [
      ...navLinks,
      { id: uid('nav'), label: 'New Link', url: '#studio', enabled: true, show_header: true, show_footer: true },
    ]
    markDirty()
  }

  function removeNavLink(id: string) {
    navLinks = navLinks.filter((n) => n.id !== id)
    markDirty()
  }

  function contactPlaceholder(t: ContactButtonType): string {
    return CONTACT_TYPE_OPTIONS.find((o) => o.value === t)?.placeholder || 'https://...'
  }

  onMount(loadSettings)
</script>

<div class="mb-6 flex flex-wrap items-end justify-between gap-4">
  <div>
    <span class="inline-block font-mono text-[10px] font-bold uppercase tracking-[0.18em] opacity-50">Site Configuration</span>
    <h1 class="mt-0.5 text-xl font-bold tracking-tight sm:text-2xl">Settings &amp; Links</h1>
    <p class="mt-0.5 text-sm opacity-60">
      Manage footer social icons, contact/join buttons (Header, Footer &amp; Chat Popup), and navigation links.
    </p>
  </div>

  <div class="flex flex-wrap items-center gap-2">
    {#if dirty}
      <span class="rounded-full border border-[#fda4af]/35 bg-[#fda4af]/12 px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-[#fda4af]">
        Unsaved changes
      </span>
    {/if}
    <button
      type="button"
      onclick={loadSettings}
      disabled={loading || saving}
      class="cursor-pointer rounded-full border px-4 py-1.5 font-mono text-[10.5px] font-bold uppercase tracking-wider transition-all disabled:opacity-50 {pillBtnCls}"
    >
      {loading ? 'Loading…' : 'Reload'}
    </button>
    <button
      type="button"
      onclick={saveSettings}
      disabled={saving || loading}
      class="cursor-pointer rounded-full border px-5 py-1.5 font-mono text-[10.5px] font-bold uppercase tracking-wider transition-all disabled:opacity-50 {isLight
        ? 'border-zinc-900 bg-zinc-900 text-white hover:bg-black'
        : 'border-white bg-white text-black hover:bg-zinc-200'}"
    >
      {saving ? 'Saving…' : 'Save Settings'}
    </button>
  </div>
</div>

<!-- Section Tabs -->
<div class="mb-5 flex flex-wrap gap-2">
  <button
    type="button"
    onclick={() => (section = 'social')}
    class="inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider transition-all sm:px-4 sm:py-2 sm:text-[10.5px] {section === 'social'
      ? isLight
        ? 'border-zinc-900 bg-zinc-900 text-white'
        : 'border-white bg-white text-black'
      : pillBtnCls}"
  >
    Social Links
    <span class="rounded-full px-1.5 py-0.5 text-[9.5px] {section === 'social' ? (isLight ? 'bg-white/20 text-white' : 'bg-black/15 text-black') : 'bg-white/10'}">
      {socialLinks.length}
    </span>
  </button>

  <button
    type="button"
    onclick={() => (section = 'contact')}
    class="inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider transition-all sm:px-4 sm:py-2 sm:text-[10.5px] {section === 'contact'
      ? isLight
        ? 'border-zinc-900 bg-zinc-900 text-white'
        : 'border-white bg-white text-black'
      : pillBtnCls}"
  >
    Contact &amp; Join Buttons
    <span class="rounded-full px-1.5 py-0.5 text-[9.5px] {section === 'contact' ? (isLight ? 'bg-white/20 text-white' : 'bg-black/15 text-black') : 'bg-white/10'}">
      {contactButtons.length}
    </span>
  </button>

  <button
    type="button"
    onclick={() => (section = 'nav')}
    class="inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider transition-all sm:px-4 sm:py-2 sm:text-[10.5px] {section === 'nav'
      ? isLight
        ? 'border-zinc-900 bg-zinc-900 text-white'
        : 'border-white bg-white text-black'
      : pillBtnCls}"
  >
    Navigation Links
    <span class="rounded-full px-1.5 py-0.5 text-[9.5px] {section === 'nav' ? (isLight ? 'bg-white/20 text-white' : 'bg-black/15 text-black') : 'bg-white/10'}">
      {navLinks.length}
    </span>
  </button>
</div>

<!-- Main Card -->
<div class="relative overflow-hidden rounded-2xl border p-4 sm:p-6 {cardCls}">
  <div class="gv-card-felt pointer-events-none absolute inset-0 opacity-40" aria-hidden="true"></div>
  <div class="pointer-events-none absolute inset-0 {sheenCls}" aria-hidden="true"></div>

  <div class="relative z-10">
    {#if section === 'social'}
      <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 class="text-base font-bold tracking-tight">Footer Social Media Icons &amp; Links</h2>
          <p class="text-xs opacity-60">Show clickable social icons and labels inside the website footer.</p>
        </div>
        <button
          type="button"
          onclick={addSocial}
          class="cursor-pointer rounded-full border px-4 py-1.5 font-mono text-[10.5px] font-bold uppercase tracking-wider transition-all {pillBtnCls}"
        >
          + Add Social Link
        </button>
      </div>

      <div class="flex flex-col gap-3">
        {#each socialLinks as item, idx (item.id)}
          <div class="rounded-2xl border p-3.5 sm:p-4 {itemCls}">
            <div class="flex flex-col gap-3 xl:flex-row xl:items-center">
              <div class="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
                <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {iconTileCls}">
                  <SiteIcons name={item.platform} cls="h-4.5 w-4.5" />
                </div>

                <div class="grid min-w-0 flex-1 grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <select
                    bind:value={item.platform}
                    onchange={markDirty}
                    aria-label="Social platform"
                    class="w-full min-w-0 rounded-xl border px-3 py-2 text-xs font-medium outline-none {inputCls}"
                  >
                    {#each SOCIAL_PLATFORM_OPTIONS as opt (opt.value)}
                      <option value={opt.value}>{opt.label}</option>
                    {/each}
                  </select>
                  <input
                    type="text"
                    bind:value={item.label}
                    oninput={markDirty}
                    placeholder="Button label (e.g. YouTube)"
                    class="w-full min-w-0 rounded-xl border px-3 py-2 text-xs outline-none {inputCls}"
                  />
                  <input
                    type="text"
                    bind:value={item.url}
                    oninput={markDirty}
                    placeholder="https://..."
                    class="w-full min-w-0 rounded-xl border px-3 py-2 font-mono text-xs outline-none {inputCls}"
                  />
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-2 xl:shrink-0">
                <label class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider {item.enabled ? (isLight ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-emerald-400/40 bg-emerald-500/12 text-emerald-300') : 'border-white/15 opacity-55'}">
                  <input type="checkbox" bind:checked={item.enabled} onchange={markDirty} class="accent-emerald-500" />
                  Active
                </label>
                <label class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider {item.show_footer ? (isLight ? 'border-zinc-400 bg-zinc-100 text-zinc-900' : 'border-white/30 bg-white/10 text-white') : 'border-white/15 opacity-55'}">
                  <input type="checkbox" bind:checked={item.show_footer} onchange={markDirty} class="accent-zinc-200" />
                  Footer
                </label>
                <button
                  type="button"
                  onclick={() => { socialLinks = moveItem(socialLinks, idx, -1); markDirty() }}
                  disabled={idx === 0}
                  aria-label="Move up"
                  class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border text-xs transition-opacity disabled:opacity-25 {pillBtnCls}"
                >↑</button>
                <button
                  type="button"
                  onclick={() => { socialLinks = moveItem(socialLinks, idx, 1); markDirty() }}
                  disabled={idx === socialLinks.length - 1}
                  aria-label="Move down"
                  class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border text-xs transition-opacity disabled:opacity-25 {pillBtnCls}"
                >↓</button>
                <button
                  type="button"
                  onclick={() => removeSocial(item.id)}
                  aria-label="Remove social link"
                  class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-rose-400/30 bg-rose-500/10 text-xs text-rose-300 transition-colors hover:bg-rose-500/20"
                >✕</button>
              </div>
            </div>
          </div>
        {:else}
          <div class="rounded-2xl border border-dashed py-10 text-center text-sm opacity-55 {isLight ? 'border-zinc-300' : 'border-white/15'}">
            No social links yet. Click <strong>+ Add Social Link</strong> to add YouTube, Discord, Instagram, etc.
          </div>
        {/each}
      </div>
    {:else if section === 'contact'}
      <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 class="text-base font-bold tracking-tight">Contact, WhatsApp, Email &amp; Join Buttons</h2>
          <p class="text-xs opacity-60">
            Update button name, link/email/number, and choose exactly where it appears: <strong>Top Navbar</strong>, <strong>Footer</strong>, and/or <strong>Chat Popup</strong>.
          </p>
        </div>
        <button
          type="button"
          onclick={addContactButton}
          class="cursor-pointer rounded-full border px-4 py-1.5 font-mono text-[10.5px] font-bold uppercase tracking-wider transition-all {pillBtnCls}"
        >
          + Add Contact Button
        </button>
      </div>

      <div class="flex flex-col gap-3">
        {#each contactButtons as item, idx (item.id)}
          <div class="rounded-2xl border p-3.5 sm:p-4 {itemCls}">
            <div class="flex flex-col gap-3 xl:flex-row xl:items-start">
              <div class="flex min-w-0 flex-1 items-start gap-3">
                <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border {iconTileCls}">
                  <SiteIcons name={item.type} cls="h-4.5 w-4.5" />
                </div>

                <div class="min-w-0 flex-1 space-y-2.5">
                  <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <select
                      bind:value={item.type}
                      onchange={markDirty}
                      aria-label="Button type"
                      class="w-full min-w-0 rounded-xl border px-3 py-2 text-xs font-medium outline-none {inputCls}"
                    >
                      {#each CONTACT_TYPE_OPTIONS as opt (opt.value)}
                        <option value={opt.value}>{opt.label}</option>
                      {/each}
                    </select>
                    <input
                      type="text"
                      bind:value={item.label}
                      oninput={markDirty}
                      placeholder="Button name (e.g. Join Group)"
                      class="w-full min-w-0 rounded-xl border px-3 py-2 text-xs outline-none {inputCls}"
                    />
                    <input
                      type="text"
                      bind:value={item.url}
                      oninput={markDirty}
                      placeholder={contactPlaceholder(item.type)}
                      class="w-full min-w-0 rounded-xl border px-3 py-2 font-mono text-xs outline-none {inputCls}"
                    />
                  </div>

                  <div class="flex flex-wrap items-center gap-2">
                    <span class="font-mono text-[10px] font-bold uppercase tracking-wider opacity-50">Show in:</span>
                    <label class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider {item.show_header ? (isLight ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-white/50 bg-white/15 text-white') : 'border-white/15 opacity-55'}">
                      <input type="checkbox" bind:checked={item.show_header} onchange={markDirty} class="accent-white" />
                      Top Header
                    </label>
                    <label class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider {item.show_footer ? (isLight ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-white/50 bg-white/15 text-white') : 'border-white/15 opacity-55'}">
                      <input type="checkbox" bind:checked={item.show_footer} onchange={markDirty} class="accent-white" />
                      Footer
                    </label>
                    <label class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-wider {item.show_chat ? 'border-[#fda4af]/45 bg-[#fda4af]/15 text-[#fda4af]' : 'border-white/15 opacity-55'}">
                      <input type="checkbox" bind:checked={item.show_chat} onchange={markDirty} class="accent-rose-400" />
                      Chat Box
                    </label>
                  </div>
                </div>
              </div>

              <div class="flex flex-wrap items-center gap-2 xl:shrink-0">
                <label class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider {item.enabled ? (isLight ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-emerald-400/40 bg-emerald-500/12 text-emerald-300') : 'border-white/15 opacity-55'}">
                  <input type="checkbox" bind:checked={item.enabled} onchange={markDirty} class="accent-emerald-500" />
                  Active
                </label>
                <button
                  type="button"
                  onclick={() => { contactButtons = moveItem(contactButtons, idx, -1); markDirty() }}
                  disabled={idx === 0}
                  aria-label="Move up"
                  class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border text-xs transition-opacity disabled:opacity-25 {pillBtnCls}"
                >↑</button>
                <button
                  type="button"
                  onclick={() => { contactButtons = moveItem(contactButtons, idx, 1); markDirty() }}
                  disabled={idx === contactButtons.length - 1}
                  aria-label="Move down"
                  class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border text-xs transition-opacity disabled:opacity-25 {pillBtnCls}"
                >↓</button>
                <button
                  type="button"
                  onclick={() => removeContactButton(item.id)}
                  aria-label="Remove contact button"
                  class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-rose-400/30 bg-rose-500/10 text-xs text-rose-300 transition-colors hover:bg-rose-500/20"
                >✕</button>
              </div>
            </div>
          </div>
        {:else}
          <div class="rounded-2xl border border-dashed py-10 text-center text-sm opacity-55 {isLight ? 'border-zinc-300' : 'border-white/15'}">
            No contact or join buttons yet. Add WhatsApp, Email, Telegram/Discord group links, and toggle where they appear.
          </div>
        {/each}
      </div>
    {:else}
      <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 class="text-base font-bold tracking-tight">Navigation Links (Header &amp; Footer)</h2>
          <p class="text-xs opacity-60">Customize menu links shown in the top navbar and footer columns.</p>
        </div>
        <button
          type="button"
          onclick={addNavLink}
          class="cursor-pointer rounded-full border px-4 py-1.5 font-mono text-[10.5px] font-bold uppercase tracking-wider transition-all {pillBtnCls}"
        >
          + Add Nav Link
        </button>
      </div>

      <div class="flex flex-col gap-3">
        {#each navLinks as item, idx (item.id)}
          <div class="rounded-2xl border p-3.5 sm:p-4 {itemCls}">
            <div class="flex flex-col gap-3 xl:flex-row xl:items-center">
              <div class="grid w-full min-w-0 flex-1 grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input
                  type="text"
                  bind:value={item.label}
                  oninput={markDirty}
                  placeholder="Label (e.g. Pricing)"
                  class="w-full min-w-0 rounded-xl border px-3 py-2 text-xs outline-none {inputCls}"
                />
                <input
                  type="text"
                  bind:value={item.url}
                  oninput={markDirty}
                  placeholder="#studio, /docs, or https://..."
                  class="w-full min-w-0 rounded-xl border px-3 py-2 font-mono text-xs outline-none {inputCls}"
                />
              </div>

              <div class="flex flex-wrap items-center gap-2 xl:shrink-0">
                <label class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider {item.enabled ? (isLight ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-emerald-400/40 bg-emerald-500/12 text-emerald-300') : 'border-white/15 opacity-55'}">
                  <input type="checkbox" bind:checked={item.enabled} onchange={markDirty} class="accent-emerald-500" />
                  Active
                </label>
                <label class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider {item.show_header ? (isLight ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-white/50 bg-white/15 text-white') : 'border-white/15 opacity-55'}">
                  <input type="checkbox" bind:checked={item.show_header} onchange={markDirty} class="accent-white" />
                  Header
                </label>
                <label class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-wider {item.show_footer ? (isLight ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-white/50 bg-white/15 text-white') : 'border-white/15 opacity-55'}">
                  <input type="checkbox" bind:checked={item.show_footer} onchange={markDirty} class="accent-white" />
                  Footer
                </label>
                <button
                  type="button"
                  onclick={() => { navLinks = moveItem(navLinks, idx, -1); markDirty() }}
                  disabled={idx === 0}
                  aria-label="Move up"
                  class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border text-xs transition-opacity disabled:opacity-25 {pillBtnCls}"
                >↑</button>
                <button
                  type="button"
                  onclick={() => { navLinks = moveItem(navLinks, idx, 1); markDirty() }}
                  disabled={idx === navLinks.length - 1}
                  aria-label="Move down"
                  class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border text-xs transition-opacity disabled:opacity-25 {pillBtnCls}"
                >↓</button>
                <button
                  type="button"
                  onclick={() => removeNavLink(item.id)}
                  aria-label="Remove nav link"
                  class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-rose-400/30 bg-rose-500/10 text-xs text-rose-300 transition-colors hover:bg-rose-500/20"
                >✕</button>
              </div>
            </div>
          </div>
        {:else}
          <div class="rounded-2xl border border-dashed py-10 text-center text-sm opacity-55 {isLight ? 'border-zinc-300' : 'border-white/15'}">
            No custom navigation links. Add links to show in the top navbar or footer.
          </div>
        {/each}
      </div>
    {/if}
  </div>
</div>
