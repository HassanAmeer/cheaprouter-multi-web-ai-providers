<script lang="ts">
  import { onMount } from 'svelte'
  import {
    AlertTriangle,
    CheckSquare,
    Database,
    Download,
    HardDrive,
    RefreshCw,
    RotateCcw,
    Sparkles,
    Square,
    Trash2,
    Upload,
  } from 'lucide-svelte'
  import { notifications } from '../lib/notifications'
  import CustomSelect from '../lib/ui/CustomSelect.svelte'
  import Skeleton from '../lib/ui/Skeleton.svelte'

  interface DbOverview {
    dbPath: string
    journalMode: string
    dbBytes: number
    walBytes: number
    counts: Record<string, number>
  }

  interface CategoryItem {
    id: string
    label: string
    description: string
    countKey: string
  }

  const CATEGORIES: CategoryItem[] = [
    { id: 'projects', label: 'Projects', description: 'Websites & project scopes', countKey: 'projects' },
    { id: 'providers', label: 'Custom Providers & Nodes', description: 'Connections & provider nodes', countKey: 'providers' },
    { id: 'combos', label: 'Combos', description: 'Model routing combos', countKey: 'combos' },
    { id: 'pipeModels', label: 'Pipe Models', description: 'Custom model mappings', countKey: 'pipeModels' },
    { id: 'users', label: 'End Users', description: 'Users scoped by project', countKey: 'users' },
    { id: 'apiKeys', label: 'API Keys', description: 'Gateway client keys (cr-)', countKey: 'apiKeys' },
    { id: 'plans', label: 'Plans', description: 'Subscription plan tiers', countKey: 'plans' },
    { id: 'usageLogs', label: 'Usage Logs', description: 'Live token & request ledger', countKey: 'usageLogs' },
    { id: 'cacheEntries', label: 'Cache Entries', description: 'Cached prompt entries', countKey: 'cacheEntries' },
    { id: 'settings', label: 'Settings & Prompts', description: 'Global, Token Saver & project system messages', countKey: 'settings' },
  ]

  let overview = $state<DbOverview | null>(null)
  let loading = $state(true)
  let busyAction = $state<string | null>(null)
  let selected = $state<Record<string, boolean>>({
    projects: true,
    providers: true,
    combos: true,
    pipeModels: true,
    users: true,
    apiKeys: true,
    plans: true,
    usageLogs: true,
    cacheEntries: true,
    settings: true,
  })
  let importMode = $state<'merge' | 'replace'>('merge')
  let fileInputEl = $state<HTMLInputElement | null>(null)

  let selectedIds = $derived(CATEGORIES.filter((c) => selected[c.id]).map((c) => c.id))
  let allSelected = $derived(selectedIds.length === CATEGORIES.length)

  function formatBytes(bytes: number): string {
    if (!bytes) return '0 B'
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
  }

  async function loadOverview() {
    loading = true
    try {
      const res = await fetch('/api/database/overview')
      if (!res.ok) throw new Error('Failed to load database overview')
      overview = (await res.json()) as DbOverview
    } catch (err) {
      notifications.error(err instanceof Error ? err.message : 'Failed to load database info')
    } finally {
      loading = false
    }
  }

  onMount(loadOverview)

  function toggleAll() {
    const next = !allSelected
    const updated: Record<string, boolean> = {}
    for (const c of CATEGORIES) updated[c.id] = next
    selected = updated
  }

  function toggleCategory(id: string) {
    selected = { ...selected, [id]: !selected[id] }
  }

  async function handleVacuum() {
    if (busyAction) return
    busyAction = 'vacuum'
    try {
      const res = await fetch('/api/settings/database/vacuum', { method: 'POST' })
      if (!res.ok) throw new Error('Failed to optimize SQLite database')
      notifications.success('SQLite database optimized (VACUUM complete)')
      await loadOverview()
    } catch (err) {
      notifications.error(err instanceof Error ? err.message : 'Optimize failed')
    } finally {
      busyAction = null
    }
  }

  async function handleExportBackup() {
    if (busyAction) return
    busyAction = 'export'
    try {
      const res = await fetch('/api/database/export')
      if (!res.ok) throw new Error('Failed to export database')
      const data = await res.json()
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `finalrouter-backup-${new Date().toISOString().slice(0, 10)}.json`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      notifications.success('Database backup downloaded')
    } catch (err) {
      notifications.error(err instanceof Error ? err.message : 'Export failed')
    } finally {
      busyAction = null
    }
  }

  async function handleImportFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    if (!file) return
    busyAction = 'import'
    try {
      const text = await file.text()
      const parsed = JSON.parse(text) as unknown
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Invalid backup JSON file: expected an object snapshot')
      }
      const res = await fetch('/api/database/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...(parsed as Record<string, unknown>), mode: importMode }),
      })
      if (!res.ok) {
        const errData = (await res.json().catch(() => null)) as { error?: string } | null
        throw new Error(errData?.error || `Import failed (HTTP ${res.status})`)
      }
      notifications.success(`Database imported (${importMode} mode)`)
      await loadOverview()
    } catch (err) {
      notifications.error(err instanceof Error ? err.message : 'Invalid backup JSON file')
    } finally {
      input.value = ''
      busyAction = null
    }
  }

  async function handleFormat(formatAll: boolean) {
    if (busyAction) return
    if (!formatAll && selectedIds.length === 0) return
    const msg = formatAll
      ? 'Format the ENTIRE SQLite database? This will permanently delete all projects, users, keys, providers, combos, plans, usage logs, cache entries, and settings.'
      : `Format ${selectedIds.length} selected module(s)? This will delete their rows from SQLite.`
    if (!confirm(msg)) return

    busyAction = formatAll ? 'format-all' : 'format-selected'
    try {
      const res = await fetch('/api/database/format', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formatAll ? { all: true } : { categories: selectedIds }),
      })
      if (!res.ok) throw new Error('Format failed')
      notifications.success(formatAll ? 'Entire database formatted & vacuumed' : 'Selected modules formatted')
      await loadOverview()
    } catch (err) {
      notifications.error(err instanceof Error ? err.message : 'Format failed')
    } finally {
      busyAction = null
    }
  }
</script>

<div class="space-y-6">
  <div class="flex flex-wrap items-center justify-between gap-3">
    <div class="flex items-center gap-3">
      <div class="flex h-10 w-10 items-center justify-center rounded-[12px] border border-brand-500/30 bg-brand-500/10 text-brand-400">
        <Database class="h-5 w-5" />
      </div>
      <div>
        <div class="flex items-center gap-2">
          <h1 class="text-lg font-bold text-text-main">Database Management</h1>
          <span class="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-400">
            SQLite · {overview?.journalMode || 'WAL'}
          </span>
        </div>
        <p class="text-xs text-text-muted font-code">{overview?.dbPath || 'data/finalrouter.db'}</p>
      </div>
    </div>

    <button
      type="button"
      onclick={loadOverview}
      disabled={loading}
      class="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-border bg-surface-2 px-3 text-xs font-medium text-text-main hover:border-brand-500/50 cursor-pointer disabled:opacity-50"
    >
      <RefreshCw class="h-3.5 w-3.5 {loading ? 'animate-spin' : ''}" />
      <span>Refresh</span>
    </button>
  </div>

  {#if loading && !overview}
    <div class="space-y-6" role="status" aria-label="Loading database overview">
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {#each Array(4) as _, idx (idx)}
          <div class="bg-surface border border-border-subtle rounded-[14px] p-3.5 space-y-2">
            <Skeleton class="h-3 w-20" rounded="sm" />
            <Skeleton class="h-5 w-16" rounded="sm" />
          </div>
        {/each}
      </div>

      <div class="bg-surface border border-border-subtle rounded-[14px] p-4 space-y-3">
        <Skeleton class="h-4 w-48" rounded="sm" />
        <Skeleton class="h-3 w-80 max-w-full" rounded="sm" />
        <div class="flex flex-wrap gap-2.5 pt-1">
          <Skeleton class="h-9 w-36" rounded="md" />
          <Skeleton class="h-9 w-64" rounded="md" />
        </div>
      </div>

      <div class="bg-surface border border-border-subtle rounded-[14px] p-4 space-y-4">
        <div class="flex items-center justify-between gap-2">
          <div class="space-y-1.5">
            <Skeleton class="h-4 w-56" rounded="sm" />
            <Skeleton class="h-3 w-72 max-w-full" rounded="sm" />
          </div>
          <Skeleton class="h-8 w-24" rounded="md" />
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {#each Array(6) as _, idx (idx)}
            <Skeleton class="h-14 w-full" rounded="md" />
          {/each}
        </div>
      </div>
    </div>
  {:else}
  <!-- Storage & WAL Status -->
  <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
    <div class="rounded-[12px] border border-border bg-surface-1/70 p-3.5">
      <p class="text-[11px] text-text-muted">Journal Mode</p>
      <p class="mt-1 font-code text-base font-bold uppercase text-emerald-400">{overview?.journalMode || 'wal'}</p>
    </div>
    <div class="rounded-[12px] border border-border bg-surface-1/70 p-3.5">
      <p class="text-[11px] text-text-muted">Database Size</p>
      <p class="mt-1 font-code text-base font-bold text-text-main">{formatBytes(overview?.dbBytes || 0)}</p>
    </div>
    <div class="rounded-[12px] border border-border bg-surface-1/70 p-3.5">
      <p class="text-[11px] text-text-muted">WAL Buffer</p>
      <p class="mt-1 font-code text-base font-bold text-text-main">{formatBytes(overview?.walBytes || 0)}</p>
    </div>
    <div class="rounded-[12px] border border-border bg-surface-1/70 p-3.5">
      <p class="text-[11px] text-text-muted">Users / API Keys</p>
      <p class="mt-1 font-code text-base font-bold text-brand-300">
        {overview?.counts?.users ?? 0} / {overview?.counts?.apiKeys ?? 0}
      </p>
    </div>
  </div>

  <!-- Backup: Export & Import -->
  <div class="rounded-[14px] border border-border bg-surface-1/70 p-4 space-y-3">
    <div class="flex items-center gap-2">
      <HardDrive class="h-4 w-4 text-brand-400" />
      <h2 class="text-sm font-bold text-text-main">Backup & Restore (Import / Export)</h2>
    </div>
    <p class="text-xs text-text-muted">
      Export or restore a full JSON snapshot of all 6 SQLite tables (`users`, `api_keys`, `settings`, `resources`, `usage_logs`, `cache_entries`).
    </p>
    <div class="flex flex-wrap items-center gap-2.5">
      <button
        type="button"
        onclick={handleExportBackup}
        disabled={busyAction !== null}
        class="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[8px] bg-brand-500 px-3.5 text-xs font-semibold text-white hover:bg-brand-600 cursor-pointer disabled:opacity-50"
      >
        <Download class="h-3.5 w-3.5" />
        <span>{busyAction === 'export' ? 'Exporting...' : 'Download Backup'}</span>
      </button>

      <div class="flex flex-wrap items-center gap-2">
        <div class="w-48">
          <CustomSelect
            bind:value={importMode}
            ariaLabel="Backup import mode"
            options={[
              { value: 'merge', label: 'Merge with existing' },
              { value: 'replace', label: 'Replace entire DB' },
            ]}
          />
        </div>
        <input
          bind:this={fileInputEl}
          type="file"
          accept=".json,application/json"
          class="hidden"
          onchange={handleImportFile}
        />
        <button
          type="button"
          onclick={() => fileInputEl?.click()}
          disabled={busyAction !== null}
          class="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[8px] border border-border bg-surface-2 px-3.5 text-xs font-semibold text-text-main hover:border-brand-500/50 hover:bg-surface-3 cursor-pointer disabled:opacity-50"
        >
          <Upload class="h-3.5 w-3.5" />
          <span>{busyAction === 'import' ? 'Importing...' : 'Import Backup'}</span>
        </button>
      </div>
    </div>
  </div>

  <!-- SQLite Module Manager & Selective Format -->
  <div class="rounded-[14px] border border-border bg-surface-1/70 p-4 space-y-4">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <Database class="h-4 w-4 text-emerald-400" />
        <div>
          <h2 class="text-sm font-bold text-text-main">SQLite Module Manager</h2>
          <p class="text-xs text-text-muted">Live SQLite + WAL table counts (demo seeding is disabled). Optimize or format selected modules.</p>
        </div>
      </div>

      <button
        type="button"
        onclick={toggleAll}
        class="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-border bg-surface-2 px-3 text-xs font-medium text-text-main hover:border-brand-500/50 cursor-pointer"
      >
        {#if allSelected}
          <CheckSquare class="h-3.5 w-3.5 text-brand-400" />
        {:else}
          <Square class="h-3.5 w-3.5 text-text-muted" />
        {/if}
        <span>{allSelected ? 'Deselect All' : 'Select All'}</span>
      </button>
    </div>

    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
      {#each CATEGORIES as cat (cat.id)}
        <button
          type="button"
          onclick={() => toggleCategory(cat.id)}
          class="flex items-start justify-between gap-2 rounded-[10px] border p-3 text-left transition-colors cursor-pointer {selected[cat.id]
            ? 'border-brand-500/50 bg-brand-500/10'
            : 'border-border bg-surface-2/40 hover:border-border-subtle'}"
        >
          <div class="flex items-start gap-2.5 min-w-0">
            {#if selected[cat.id]}
              <CheckSquare class="h-4 w-4 shrink-0 text-brand-400 mt-0.5" />
            {:else}
              <Square class="h-4 w-4 shrink-0 text-text-muted mt-0.5" />
            {/if}
            <div class="min-w-0">
              <p class="text-xs font-semibold text-text-main truncate">{cat.label}</p>
              <p class="text-[11px] text-text-muted truncate">{cat.description}</p>
            </div>
          </div>
          <span class="shrink-0 rounded-full border border-border bg-surface-1 px-2 py-0.5 font-code text-[10px] font-semibold text-text-main">
            {overview?.counts?.[cat.countKey] ?? 0}
          </span>
        </button>
      {/each}
    </div>

    <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
      <button
        type="button"
        onclick={handleVacuum}
        disabled={busyAction !== null}
        class="inline-flex h-9 items-center gap-1.5 rounded-[8px] bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer disabled:opacity-50"
      >
        <Sparkles class="h-3.5 w-3.5" />
        <span>{busyAction === 'vacuum' ? 'Optimizing...' : 'Optimize DB (VACUUM)'}</span>
      </button>

      <button
        type="button"
        onclick={() => handleFormat(false)}
        disabled={selectedIds.length === 0 || busyAction !== null}
        class="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-red-500/40 bg-red-500/10 px-3.5 text-xs font-semibold text-red-400 hover:bg-red-500/20 cursor-pointer disabled:opacity-50"
      >
        <RotateCcw class="h-3.5 w-3.5" />
        <span>{busyAction === 'format-selected' ? 'Formatting...' : `Format Selected (${selectedIds.length})`}</span>
      </button>
    </div>
  </div>

  <!-- Danger Zone: Format Entire Database -->
  <div class="rounded-[14px] border border-red-500/30 bg-red-950/15 p-4 flex flex-wrap items-center justify-between gap-3">
    <div class="flex items-start gap-2.5">
      <AlertTriangle class="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
      <div>
        <h3 class="text-xs font-bold text-red-300">Format Entire Database</h3>
        <p class="text-[11px] text-text-muted">
          Wipes all SQLite tables, truncates the WAL log, and runs VACUUM. Take a backup first if needed.
        </p>
      </div>
    </div>
    <button
      type="button"
      onclick={() => handleFormat(true)}
      disabled={busyAction !== null}
      class="inline-flex h-9 items-center gap-1.5 rounded-[8px] bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-500 cursor-pointer disabled:opacity-50"
    >
      <Trash2 class="h-3.5 w-3.5" />
      <span>{busyAction === 'format-all' ? 'Formatting...' : 'Format Database'}</span>
    </button>
  </div>
  {/if}
</div>
