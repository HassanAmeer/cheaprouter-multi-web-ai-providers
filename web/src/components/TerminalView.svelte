<script lang="ts">
  // Console Log page. Owns the authenticated SSE transport, the server log
  // level, the buffer window, and full request/response/headers trace inspection.
  import { ChevronDown, ChevronRight, RefreshCw, Trash2 } from 'lucide-svelte'
  import ConsoleLogStream from './ConsoleLogStream.svelte'
  import Button from '../lib/ui/Button.svelte'
  import Card from '../lib/ui/Card.svelte'
  import CustomSelect from '../lib/ui/CustomSelect.svelte'
  import { getAuthHeaders, responseErrorMessage } from '../api/client'
  import { notifications } from '../lib/notifications'
  import { toConsoleEntry, type ConsoleEntry } from '../lib/consoleLog'

  const MAX_LINES = 200
  const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const

  interface TraceEntry {
    id: string
    time: string
    method: string
    path: string
    status: number
    ok: boolean
    latencyMs: number
    userId?: string
    userName?: string
    plan?: string
    apiKeyId?: string
    provider?: string
    model?: string
    requestHeaders: Record<string, string>
    requestBody: unknown
    responseHeaders: Record<string, string>
    responseBody: unknown
  }

  let entries = $state<ConsoleEntry[]>([])
  let traces = $state<TraceEntry[]>([])
  let traceCounts = $state<{ all: number; success: number; error: number }>({ all: 0, success: 0, error: 0 })
  let activeView = $state<'all' | 'success' | 'error' | 'stream'>('all')
  let expandedTraceId = $state<string | null>(null)
  let traceSearch = $state('')
  let logLevel = $state<string>('info')
  let levelBusy = $state(false)
  let seq = 0

  function adoptBuffer(raw: unknown[]): void {
    seq = 0
    entries = raw.map((item) => toConsoleEntry(item as Record<string, unknown>, seq++))
  }

  async function fetchTraces() {
    try {
      const res = await fetch('/api/translator/console-logs/traces?filter=all', {
        headers: getAuthHeaders(),
      })
      if (!res.ok) return
      const data = await res.json()
      traces = Array.isArray(data?.traces) ? data.traces : []
      if (data?.counts) traceCounts = data.counts
    } catch {
      // ignore
    }
  }

  let filteredTraces = $derived.by(() => {
    let list = traces
    if (activeView === 'success') {
      list = list.filter((t) => t.ok && t.status < 400)
    } else if (activeView === 'error') {
      list = list.filter((t) => !t.ok || t.status >= 400)
    }
    const q = traceSearch.trim().toLowerCase()
    if (q) {
      list = list.filter((t) =>
        [t.path, t.userId, t.userName, t.plan, t.provider, t.model, String(t.status)].some((v) =>
          (v || '').toLowerCase().includes(q),
        ),
      )
    }
    return list
  })

  async function fetchLogLevel() {
    try {
      const res = await fetch('/api/translator/console-logs/level', {
        headers: getAuthHeaders(),
      })
      if (!res.ok) return
      const data = await res.json()
      if (typeof data.level === 'string') logLevel = data.level
    } catch {
      // keep default
    }
  }

  async function handleLevelChange(next: string) {
    const prev = logLevel
    logLevel = next
    levelBusy = true
    try {
      const res = await fetch('/api/translator/console-logs/level', {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ level: next }),
      })
      if (!res.ok) throw new Error(await responseErrorMessage(res, `HTTP ${res.status}`))
      const data = await res.json()
      if (!data?.success) throw new Error('Log level update was rejected')
      logLevel = data.level || next
      notifications.success(`Log level set to ${logLevel} (no restart needed)`)
    } catch (err) {
      logLevel = prev
      notifications.error(`Failed to set log level: ${err instanceof Error ? err.message : err}`)
    } finally {
      levelBusy = false
    }
  }

  async function handleClear() {
    try {
      const res = await fetch('/api/translator/console-logs', {
        method: 'DELETE',
        headers: getAuthHeaders(),
      })
      if (!res.ok) throw new Error(await responseErrorMessage(res, `HTTP ${res.status}`))
      traces = []
      entries = []
      traceCounts = { all: 0, success: 0, error: 0 }
    } catch (err) {
      notifications.error(`Failed to clear console logs: ${err instanceof Error ? err.message : err}`)
    }
  }

  fetchLogLevel()
  fetchTraces()

  $effect(() => {
    let cancelled = false
    let controller: AbortController | null = null

    const connect = async () => {
      try {
        controller = new AbortController()
        const res = await fetch('/api/translator/console-logs/stream', {
          headers: getAuthHeaders(),
          signal: controller.signal,
        })
        if (!res.ok) throw new Error(await responseErrorMessage(res, `HTTP ${res.status}`))

        const reader = res.body?.getReader()
        if (!reader) return

        const decoder = new TextDecoder()
        let buffer = ''
        while (!cancelled) {
          const { done, value } = await reader.read()
          if (done) break

          buffer += decoder.decode(value, { stream: true })
          const frames = buffer.split('\n')
          buffer = frames.pop() || ''

          for (const frame of frames) {
            const trimmed = frame.trim()
            if (!trimmed.startsWith('data: ')) continue

            let msg: Record<string, unknown>
            try {
              msg = JSON.parse(trimmed.slice(6))
            } catch {
              continue
            }

            if (msg.type === 'init') {
              adoptBuffer(Array.isArray(msg.entries) ? msg.entries : [])
            } else if (msg.type === 'line') {
              entries = [...entries, toConsoleEntry(msg.entry as Record<string, unknown>, seq++)].slice(
                -MAX_LINES
              )
              void fetchTraces()
            } else if (msg.type === 'clear') {
              entries = []
              traces = []
              traceCounts = { all: 0, success: 0, error: 0 }
            }
          }
        }
      } catch {
        // stream closed or aborted
      }

      if (!cancelled) setTimeout(connect, 5000)
    }

    connect()

    return () => {
      cancelled = true
      controller?.abort()
    }
  })
</script>

<Card padding="none" class="flex flex-col">
  <div class="flex flex-wrap items-center gap-2 border-b border-border-subtle px-4 py-2.5">
    <div class="inline-flex rounded-lg border border-border bg-surface-2 p-0.5 text-xs">
      <button
        type="button"
        onclick={() => (activeView = 'all')}
        class="rounded-md px-2.5 py-1 font-semibold cursor-pointer {activeView === 'all' ? 'bg-brand-600 text-white' : 'text-text-muted hover:text-text-main'}"
      >
        All ({traceCounts.all})
      </button>
      <button
        type="button"
        onclick={() => (activeView = 'success')}
        class="rounded-md px-2.5 py-1 font-semibold cursor-pointer {activeView === 'success' ? 'bg-emerald-600 text-white' : 'text-text-muted hover:text-text-main'}"
      >
        Success ({traceCounts.success})
      </button>
      <button
        type="button"
        onclick={() => (activeView = 'error')}
        class="rounded-md px-2.5 py-1 font-semibold cursor-pointer {activeView === 'error' ? 'bg-red-600 text-white' : 'text-text-muted hover:text-text-main'}"
      >
        Error ({traceCounts.error})
      </button>
      <button
        type="button"
        onclick={() => (activeView = 'stream')}
        class="rounded-md px-2.5 py-1 font-semibold cursor-pointer {activeView === 'stream' ? 'bg-brand-600 text-white' : 'text-text-muted hover:text-text-main'}"
      >
        Raw Stream ({entries.length})
      </button>
    </div>

    <div class="flex items-center gap-2">
      <label class="text-xs text-text-muted" for="console-log-level">Level</label>
      <CustomSelect
        id="console-log-level"
        ariaLabel="Console log level"
        value={logLevel}
        disabled={levelBusy}
        minWidth="6.5rem"
        onChange={handleLevelChange}
        options={LOG_LEVELS.map((level) => ({ value: level, label: level }))}
      />
    </div>

    {#if activeView !== 'stream'}
      <input
        type="text"
        bind:value={traceSearch}
        placeholder="Filter user, plan, model, status..."
        class="rounded-lg border border-border bg-surface-2 px-2.5 py-1 text-xs text-text-main placeholder:text-text-subtle outline-none w-48"
      />
    {/if}

    <div class="ml-auto flex items-center gap-2">
      <Button size="sm" variant="outline" onclick={fetchTraces}>
        <RefreshCw class="h-3.5 w-3.5" />
        Refresh
      </Button>
      <Button size="sm" variant="outline" onclick={handleClear}>
        <Trash2 class="h-3.5 w-3.5" />
        Clear
      </Button>
    </div>
  </div>

  {#if activeView === 'stream'}
    <ConsoleLogStream {entries} />
  {:else}
    <div class="divide-y divide-border-subtle max-h-[70vh] overflow-y-auto custom-scrollbar">
      {#if filteredTraces.length === 0}
        <div class="py-12 text-center text-xs text-text-muted">
          No {activeView === 'all' ? '' : activeView} request/response logs yet. Send a request from Playground or an API client to inspect full headers and payloads.
        </div>
      {:else}
        {#each filteredTraces as tr (tr.id)}
          {@const isOpen = expandedTraceId === tr.id}
          <div class="p-3 space-y-2 hover:bg-surface-2/30 transition-colors">
            <button
              type="button"
              onclick={() => (expandedTraceId = isOpen ? null : tr.id)}
              class="w-full flex flex-wrap items-center justify-between gap-2 text-left cursor-pointer"
            >
              <div class="flex flex-wrap items-center gap-2 min-w-0 font-code text-xs">
                {#if isOpen}
                  <ChevronDown class="w-3.5 h-3.5 text-text-muted shrink-0" />
                {:else}
                  <ChevronRight class="w-3.5 h-3.5 text-text-muted shrink-0" />
                {/if}
                <span class="rounded px-1.5 py-0.5 text-[10px] font-semibold {tr.ok && tr.status < 400 ? 'bg-emerald-500/15 text-emerald-400' : 'bg-red-500/15 text-red-400'}">
                  HTTP {tr.status}
                </span>
                <span class="font-semibold text-text-main">{tr.method} {tr.path}</span>
                {#if tr.model}
                  <span class="rounded border border-border bg-surface-2 px-1.5 py-0.5 text-[10px] text-brand-300">{tr.model}</span>
                {/if}
                {#if tr.plan}
                  <span class="text-[11px] text-text-muted">Plan: {tr.plan}</span>
                {/if}
                {#if tr.userId}
                  <span class="text-[11px] text-text-subtle">User: {tr.userName || tr.userId}</span>
                {/if}
              </div>

              <div class="flex items-center gap-2 font-code text-[11px] text-text-muted shrink-0">
                <span>{(tr.latencyMs / 1000).toFixed(2)}s ({tr.latencyMs}ms)</span>
                <span class="text-text-subtle">{new Date(tr.time).toLocaleTimeString()}</span>
              </div>
            </button>

            {#if isOpen}
              <div class="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-2 border-t border-border-subtle/60 font-code text-[11px]">
                <div class="space-y-2">
                  <div class="rounded-lg border border-border-subtle bg-surface-2 p-2.5">
                    <div class="text-[10px] font-semibold uppercase text-brand-400 mb-1">Response Headers</div>
                    <pre class="whitespace-pre-wrap break-all text-text-main">{JSON.stringify(tr.responseHeaders, null, 2)}</pre>
                  </div>
                  <div class="rounded-lg border border-border-subtle bg-surface-2 p-2.5">
                    <div class="text-[10px] font-semibold uppercase text-text-muted mb-1">Request Headers</div>
                    <pre class="whitespace-pre-wrap break-all text-text-main">{JSON.stringify(tr.requestHeaders, null, 2)}</pre>
                  </div>
                </div>
                <div class="space-y-2">
                  <div class="rounded-lg border border-border-subtle bg-surface-2 p-2.5 max-h-60 overflow-y-auto">
                    <div class="text-[10px] font-semibold uppercase {tr.ok && tr.status < 400 ? 'text-emerald-400' : 'text-red-400'} mb-1">
                      {tr.ok && tr.status < 400 ? 'Success Response Body' : 'Error Response Body'}
                    </div>
                    <pre class="whitespace-pre-wrap break-all text-text-main">{JSON.stringify(tr.responseBody, null, 2)}</pre>
                  </div>
                  <div class="rounded-lg border border-border-subtle bg-surface-2 p-2.5 max-h-60 overflow-y-auto">
                    <div class="text-[10px] font-semibold uppercase text-text-muted mb-1">Request Body</div>
                    <pre class="whitespace-pre-wrap break-all text-text-main">{JSON.stringify(tr.requestBody, null, 2)}</pre>
                  </div>
                </div>
              </div>
            {/if}
          </div>
        {/each}
      {/if}
    </div>
  {/if}
</Card>
