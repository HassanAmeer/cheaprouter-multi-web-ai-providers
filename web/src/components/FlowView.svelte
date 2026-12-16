<script lang="ts">
  import type { ActiveTab } from '../lib/router'

  interface Props {
    navigate?: (tab: ActiveTab) => void
  }

  let { navigate = () => {} }: Props = $props()
  let showDiagram = $state(false)

  function openTabFromDiagram(tab: ActiveTab) {
    showDiagram = false
    navigate(tab)
  }

  interface StepDetail {
    label?: string
    tag?: 'Required' | 'Optional'
    text: string
    children?: StepDetail[]
    paragraphs?: string[]
    howItWorks?: string
    info?: string
  }

  interface ParallelBranch {
    title: string
    icon: string
    badge: 'Optional' | 'Required'
    summary: string
    bullets: string[]
    tab: ActiveTab
    actionLabel: string
  }

  interface FlowStep {
    number: string
    title: string
    icon: string
    badge?: string
    summary: string
    sectionLabel?: string
    details: StepDetail[]
    parallelBranches?: ParallelBranch[]
    tab: ActiveTab
    actionLabel: string
  }

  const steps: FlowStep[] = [
    {
      number: '01',
      title: 'To Connect Providers',
      icon: 'dns',
      badge: 'Required',
      summary: 'Start from the left sidebar to connect your AI and media providers.',
      sectionLabel: 'In Left Side Bar',
      details: [
        {
          label: 'Providers',
          tag: 'Required',
          text: 'Connect chat and IDE providers across these categories:',
          children: [
            {
              label: 'Custom Providers',
              text: 'OpenAI-compatible, Anthropic-compatible, and Google Gemini endpoints.',
              paragraphs: [
                'You can add or edit a Custom Provider from the right-side sheet using the same fields: Name, Format Type, Base URL, Endpoint Path (optional), API Key (optional), Custom HTTP Headers in JSON (optional), and Model IDs. You can also check OpenCode / Responses API Mode to send the native User-Agent: opencode/1.0 header for OpenCode IDE gateways, pass custom headers, and load models automatically.',
                'On the provider detail page, you can add or edit AI models anytime, test models live to inspect the real-time response, and copy responses or errors directly.',
                'You can also Import or Export custom providers as JSON (.cheaprouter.json, cheaprouter://, or /add#… links).',
              ],
            },
            {
              label: 'OAuth Providers',
              text: 'Connect IDE and subscription accounts via OAuth login.',
            },
            {
              label: 'Built-in / Free Tier Providers',
              text: 'Ready-to-use built-in providers (both free and paid tiers).',
            },
            {
              label: 'Web Cookies Providers',
              text: 'No-OAuth providers that give free-tier access via browser session cookies — such as AI Horde, Cloudflare Workers, DuckDuckGo, ChatGPT Web, Claude Web, Blackbox Web, Adapta.org, and similar web gateways.',
              howItWorks:
                'These providers do not require an OAuth app or paid API key. You simply sign in to the provider in your browser, copy your active session cookie, and paste it into CheapRouter. CheapRouter attaches that cookie to outbound requests so you can route through their free or web tier seamlessly.',
            },
            {
              label: 'API Key Providers',
              text: 'Connect standard providers using your API keys.',
            },
          ],
        },
        {
          label: 'Media Providers',
          tag: 'Optional',
          text: 'Connect media-type providers from the Media Providers accordion (Embedding, Text to Image, Text To Speech, Speech To Text, Video, System One, Web Fetch & Search).',
        },
      ],
      tab: 'connections',
      actionLabel: 'Open Providers',
    },
    {
      number: '02',
      title: 'Create Project & Distribute Providers',
      icon: 'web',
      badge: 'Required',
      summary:
        'Create a project, assign its providers and AI models in the two Manage tabs, and scope every downstream feature to those selections.',
      details: [
        {
          label: 'Add or Delete Projects',
          tag: 'Required',
          text: 'Open Projects and click + Add Project to add a website link (required) and title (optional), or delete projects anytime.',
          info: 'Projects let you distribute or resell API access across multiple websites through separate API links. Each website gets only the providers and AI models you assign to it.',
        },
        {
          label: 'Tab 1: Select Providers (Manage Sheet)',
          tag: 'Required',
          text: 'Click Manage on a project card to open the right-side sheet. In the Providers tab, select which connected providers are assigned to this project.',
        },
        {
          label: 'Tab 2: Select AI Models (Manage Sheet)',
          tag: 'Required',
          text: 'Switch to the AI Models tab inside the Manage sheet to choose which specific AI models from those selected providers are enabled for this project.',
          info: 'Only the providers and AI models selected across these two tabs will flow forward: only those models can be piped in Pipe Models, combined in Combos, used by Users via the project API, and counted in Project Usage & Limits.',
        },
        {
          label: 'Open Project Workspace',
          text: 'Click the project card (or its website link) to open that project — this unlocks the project-scoped tabs in the sidebar for Pipe Models, Combos, Users & API Keys, and Usage.',
        },
      ],
      tab: 'projects',
      actionLabel: 'Open Projects',
    },
    {
      number: '03',
      title: 'Combos & Pipe Models',
      icon: 'alt_route',
      summary: 'Both Combos and Pipe Models are optional — use either or both to route, curate models, and configure limits.',
      details: [],
      parallelBranches: [
        {
          title: 'Combos',
          icon: 'layers',
          badge: 'Optional',
          summary: 'Group multiple models under one virtual combo name for automatic failover or smart routing.',
          bullets: [
            'Choose a routing strategy: Fallback, Round Robin, Smart, Fusion, Cascade, or Tokenmaxxing.',
            'Arrange model priority order, optionally add a custom system prompt or response timeout, and test draft models live.',
          ],
          tab: 'combos',
          actionLabel: 'Open Combos',
        },
        {
          title: 'Pipe Models (Model Gate)',
          icon: 'alt_route',
          badge: 'Optional',
          summary: 'Control which AI models pass through to client APIs and configure per-model token limits and exhaustion.',
          bullets: [
            'Toggle the switch ON for every AI model you want active — disabled models stay hidden from clients.',
            'Optionally customize display name, model ID/alias, context window, and input/output/cache pricing, or run a live ping test.',
          ],
          tab: 'pipe-models',
          actionLabel: 'Open Pipe Models',
        },
      ],
      tab: 'pipe-models',
      actionLabel: 'Open Pipe Models',
    },
    {
      number: '04',
      title: 'Configure Limits & Exhaustion',
      icon: 'account_balance_wallet',
      summary: 'Manage token quotas, exhaustion rules, and rate limits for AI models and combos inside Pipe Models.',
      details: [
        {
          label: 'Token Pool',
          text: 'All token pools and exhaustion rules for active AI models and combos are configured inside Pipe Models.',
        },
        {
          label: 'Consumed vs. Remaining',
          text: 'Monitor real-time consumed tokens, remaining balance, and toggle entries ON/OFF per model or combo.',
        },
        {
          label: 'Requests Per Minute (RPM)',
          tag: 'Optional',
          text: 'Leave at 0 for unlimited requests, or enter a cap (e.g. 60) to rate-limit requests per minute per user.',
          info: 'Pipe Models is the single place to control token pools, exhaustion, and RPM caps at the project level, protecting your upstream provider credits.',
        },
      ],
      tab: 'pipe-models',
      actionLabel: 'Open Pipe Models',
    },
    {
      number: '05',
      title: 'Users & Keys',
      icon: 'group',
      badge: 'Optional',
      summary: 'Connect your external website via API so every user, plan, API key, and custom provider syncs here automatically.',
      details: [
        {
          label: 'Website API Sync & User ID',
          text: 'When a user registers on your connected website, their User ID is automatically created here via API and their selected Plan updates in real time.',
        },
        {
          label: 'API Keys',
          text: 'Any API keys the user generates on your website are created, stored, and managed directly under their profile here.',
        },
        {
          label: 'Custom Providers',
          tag: 'Optional',
          text: 'Users can optionally attach unlimited custom providers/models from your website and enable or disable them anytime.',
        },
        {
          label: 'Plan & Status Visibility',
          text: 'View which Plan each user selected, how many custom providers they have connected, and which ones are enabled or disabled — with full pause/resume/revoke controls.',
          info: 'Users & Keys acts as the live reseller/client registry synced with your external website through the CheapRouter API.',
        },
      ],
      tab: 'users',
      actionLabel: 'Open Users & Keys',
    },
    {
      number: '06',
      title: 'API Endpoints & Usage',
      icon: 'api',
      summary: 'Copy your /v1 Base URL & API keys to connect apps, and monitor live traffic and costs.',
      details: [
        {
          label: 'API Endpoints',
          tag: 'Required',
          text: 'Copy your project’s /v1 Base URL and API keys (or bulk-generate keys) to plug into any OpenAI-compatible app or IDE.',
        },
        {
          label: 'Usage & Analytics',
          text: 'Track real-time KPIs, token & cost breakdowns, activity heatmaps, node health, and request details.',
        },
        {
          label: 'API Docs',
          tag: 'Optional',
          text: 'Copy ready-made cURL, Python, and JS/TS integration snippets for your endpoint.',
        },
      ],
      tab: 'endpoint',
      actionLabel: 'Open API Endpoints',
    },
    {
      number: '07',
      title: 'Dev Tools & Bottom Settings',
      icon: 'settings',
      badge: 'Optional',
      summary: 'Test prompts, save tokens, set up CLI tools, and manage global gateway settings.',
      details: [
        {
          label: 'Dev Tools (Project)',
          tag: 'Optional',
          text: 'Token Saver (RTK + Caveman compression), Playground (live chat testing), and CLI Tools (one-click config for Claude Code, Codex, OpenCode).',
        },
        {
          label: 'Settings (Bottom Sidebar)',
          tag: 'Optional',
          text: 'Manage Proxy Pools, inspect live Logs, and customize Appearance (theme, branding, sidebar visibility).',
        },
      ],
      tab: 'settings',
      actionLabel: 'Open Appearance',
    },
  ]
</script>

<div class="w-full space-y-5 p-3 sm:p-4">
  <div class="flex flex-wrap items-center justify-between gap-4">
    <div class="flex min-w-0 items-center gap-3">
      <div
        class="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-brand-500/10 text-brand-500 shadow-[var(--shadow-warm)]"
      >
        <span class="material-symbols-outlined text-[26px]" aria-hidden="true">account_tree</span>
      </div>
      <div class="min-w-0">
        <h1 class="font-headline text-2xl font-bold text-text-main sm:text-3xl">Flow</h1>
        <p class="truncate text-xs text-text-muted sm:text-sm">
          Step-by-step setup and request routing flow
        </p>
      </div>
    </div>

    <button
      type="button"
      onclick={() => (showDiagram = true)}
      class="inline-flex items-center gap-2 rounded-[10px] border border-brand-500/30 bg-brand-500/10 px-3.5 py-2 text-xs font-semibold text-brand-500 transition-colors hover:bg-brand-500/15 cursor-pointer"
    >
      <span class="material-symbols-outlined text-[18px]" aria-hidden="true">schema</span>
      <span>Flow Diagram</span>
    </button>
  </div>

  <ol class="relative space-y-3.5">
    {#each steps as step, index (step.number)}
      <li class="relative">
        {#if step.parallelBranches && step.parallelBranches.length > 0}
          <!-- Top split node connector -->
          <div class="flex flex-col items-center" aria-hidden="true">
            <div class="h-3 w-0.5 bg-brand-500/40"></div>
            <div class="flex items-center gap-1.5 rounded-full border border-brand-500/30 bg-surface px-2.5 py-0.5">
              <span class="h-2 w-2 rounded-full bg-brand-500"></span>
              <span class="font-code text-[10px] font-semibold uppercase tracking-wider text-text-subtle">
                STEP {step.number} · Optional Paths
              </span>
            </div>
            <div class="h-3 w-0.5 bg-brand-500/40 md:hidden"></div>
            <div class="hidden md:block relative h-5 w-full">
              <div class="absolute left-1/2 top-0 h-2.5 w-0.5 -translate-x-1/2 bg-brand-500/40"></div>
              <div class="absolute left-1/4 right-1/4 top-2.5 h-0.5 bg-brand-500/40"></div>
              <div class="absolute left-1/4 top-2.5 h-2.5 w-0.5 -translate-x-1/2 bg-brand-500/40"></div>
              <div class="absolute right-1/4 top-2.5 h-2.5 w-0.5 translate-x-1/2 bg-brand-500/40"></div>
              <div class="absolute left-1/4 bottom-0 h-2 w-2 -translate-x-1/2 translate-y-1/2 rounded-full bg-brand-500"></div>
              <div class="absolute right-1/4 bottom-0 h-2 w-2 translate-x-1/2 translate-y-1/2 rounded-full bg-brand-500"></div>
            </div>
          </div>

          <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
            {#each step.parallelBranches as branch (branch.title)}
              <div class="bg-surface border border-border rounded-[12px] shadow-[var(--shadow-warm)] p-4 sm:p-5 transition-colors hover:border-brand-500/40 flex flex-col justify-between gap-4">
                <div class="space-y-2.5">
                  <div class="flex items-start justify-between gap-3">
                    <div class="flex items-center gap-2.5 min-w-0">
                      <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-brand-500/10 text-brand-500">
                        <span class="material-symbols-outlined text-[20px]" aria-hidden="true">{branch.icon}</span>
                      </div>
                      <div class="flex flex-wrap items-center gap-2 min-w-0">
                        <h2 class="text-base font-semibold text-text-main">{branch.title}</h2>
                        <span class="rounded-full border border-brand-500/30 bg-brand-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-brand-500">
                          {branch.badge}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onclick={() => navigate(branch.tab)}
                      class="inline-flex shrink-0 items-center gap-1.5 rounded-[8px] border border-border bg-bg/60 px-2.5 py-1.5 text-xs font-medium text-text-main transition-colors hover:border-brand-500/50 hover:text-brand-500 cursor-pointer"
                    >
                      <span>{branch.actionLabel}</span>
                      <span class="material-symbols-outlined text-[15px]" aria-hidden="true">arrow_forward</span>
                    </button>
                  </div>
                  <p class="text-xs sm:text-sm text-text-muted">{branch.summary}</p>
                  <ul class="space-y-1.5 text-xs text-text-muted sm:text-sm">
                    {#each branch.bullets as bullet (bullet)}
                      <li class="flex items-start gap-2">
                        <span class="material-symbols-outlined mt-0.5 text-[15px] text-brand-500 shrink-0" aria-hidden="true">check_circle</span>
                        <span class="leading-relaxed">{bullet}</span>
                      </li>
                    {/each}
                  </ul>
                </div>
              </div>
            {/each}
          </div>

          <!-- Bottom merge node connector -->
          <div class="flex flex-col items-center" aria-hidden="true">
            <div class="h-3 w-0.5 bg-brand-500/40 md:hidden"></div>
            <div class="hidden md:block relative h-5 w-full">
              <div class="absolute left-1/4 top-0 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand-500"></div>
              <div class="absolute right-1/4 top-0 h-2 w-2 translate-x-1/2 -translate-y-1/2 rounded-full bg-brand-500"></div>
              <div class="absolute left-1/4 top-0 h-2.5 w-0.5 -translate-x-1/2 bg-brand-500/40"></div>
              <div class="absolute right-1/4 top-0 h-2.5 w-0.5 translate-x-1/2 bg-brand-500/40"></div>
              <div class="absolute left-1/4 right-1/4 top-2.5 h-0.5 bg-brand-500/40"></div>
              <div class="absolute left-1/2 top-2.5 h-2.5 w-0.5 -translate-x-1/2 bg-brand-500/40"></div>
            </div>
            <div class="h-2 w-2 rounded-full bg-brand-500"></div>
          </div>
        {:else}
        <div
          class="bg-surface border border-border rounded-[12px] shadow-[var(--shadow-warm)] p-4 sm:p-5 transition-colors hover:border-brand-500/40"
        >
          <div class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div class="flex items-start gap-3.5 min-w-0 flex-1">
              <div class="flex flex-col items-center gap-1.5 shrink-0">
                <div
                  class="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-brand-500/10 text-brand-500"
                >
                  <span class="material-symbols-outlined text-[22px]" aria-hidden="true">
                    {step.icon}
                  </span>
                </div>
                <span class="font-code text-[11px] font-semibold text-text-subtle">
                  STEP {step.number}
                </span>
              </div>

              <div class="min-w-0 flex-1 space-y-2.5">
                <div>
                  <div class="flex flex-wrap items-center gap-2">
                    <h2 class="text-base font-semibold text-text-main sm:text-lg">
                      {step.title}
                    </h2>
                    {#if step.badge}
                      <span
                        class="rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide {step.badge === 'Required'
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                          : 'border-brand-500/30 bg-brand-500/10 text-brand-500'}"
                      >
                        {step.badge}
                      </span>
                    {/if}
                  </div>
                  <p class="text-sm text-text-muted mt-0.5">{step.summary}</p>
                </div>

                {#if step.sectionLabel}
                  <div class="pt-1 text-[11px] font-semibold uppercase tracking-wider text-text-subtle">
                    {step.sectionLabel}
                  </div>
                {/if}

                <ul class="space-y-2 text-xs text-text-muted sm:text-sm">
                  {#each step.details as detail (detail.text)}
                    <li class="space-y-1.5">
                      <div class="flex items-start gap-2">
                        <span
                          class="material-symbols-outlined mt-0.5 text-[15px] text-brand-500 shrink-0"
                          aria-hidden="true"
                        >
                          check_circle
                        </span>
                        <span class="leading-relaxed">
                          {#if detail.label}
                            <strong class="font-semibold text-text-main">{detail.label}</strong>
                          {/if}
                          {#if detail.tag}
                            <span
                              class="ml-1.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide align-middle {detail.tag === 'Required'
                                ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                : 'bg-surface-2 text-text-subtle border border-border-subtle'}"
                            >
                              {detail.tag}
                            </span>
                          {/if}
                          {#if detail.label}
                            <span class="text-text-subtle mx-1">—</span>
                          {/if}
                          {detail.text}
                        </span>
                      </div>

                      {#if detail.info}
                        <div class="ml-6 rounded-[10px] border border-border-subtle bg-surface-2/40 p-3 text-xs leading-relaxed text-text-muted">
                          <div class="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-brand-500">
                            <span class="material-symbols-outlined text-[14px]" aria-hidden="true">info</span>
                            <span>Info</span>
                          </div>
                          <p>{detail.info}</p>
                        </div>
                      {/if}

                      {#if detail.children && detail.children.length > 0}
                        <ul class="ml-6 space-y-2 border-l border-border-subtle pl-3.5 pt-0.5">
                          {#each detail.children as child (child.label || child.text)}
                            <li class="space-y-1.5">
                              <div class="flex items-start gap-2">
                                <span class="mt-1.5 h-1.5 w-1.5 rounded-full bg-brand-500 shrink-0" aria-hidden="true"></span>
                                <span class="leading-relaxed">
                                  {#if child.label}
                                    <strong class="font-medium text-text-main">{child.label}</strong>
                                    <span class="text-text-subtle mx-1">—</span>
                                  {/if}
                                  {child.text}
                                </span>
                              </div>
                              {#if child.paragraphs && child.paragraphs.length > 0}
                                <div class="ml-3.5 space-y-1.5 rounded-[10px] border border-border-subtle bg-surface-2/40 p-3 text-xs leading-relaxed text-text-muted">
                                  {#each child.paragraphs as para (para)}
                                    <p>{para}</p>
                                  {/each}
                                </div>
                              {/if}
                              {#if child.howItWorks}
                                <div class="ml-3.5 rounded-[10px] border border-border-subtle bg-surface-2/40 p-3 text-xs leading-relaxed text-text-muted">
                                  <div class="mb-1 text-[10px] font-semibold uppercase tracking-wider text-brand-500">
                                    How It Works
                                  </div>
                                  <p>{child.howItWorks}</p>
                                </div>
                              {/if}
                            </li>
                          {/each}
                        </ul>
                      {/if}
                    </li>
                  {/each}
                </ul>
              </div>
            </div>

            <div class="flex shrink-0 items-center sm:pt-1">
              <button
                type="button"
                onclick={() => navigate(step.tab)}
                class="inline-flex items-center gap-1.5 rounded-[8px] border border-border bg-bg/60 px-3 py-1.5 text-xs font-medium text-text-main transition-colors hover:border-brand-500/50 hover:text-brand-500 cursor-pointer"
              >
                <span>{step.actionLabel}</span>
                <span class="material-symbols-outlined text-[16px]" aria-hidden="true">
                  arrow_forward
                </span>
              </button>
            </div>
          </div>
        </div>
        {/if}

        {#if index < steps.length - 1}
          <div class="flex justify-center py-0.5" aria-hidden="true">
            <span class="material-symbols-outlined text-[20px] text-text-subtle">
              arrow_downward
            </span>
          </div>
        {/if}
      </li>
    {/each}
  </ol>
</div>

{#if showDiagram}
  <div
    class="fixed inset-0 z-[100] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
    role="dialog"
    aria-modal="true"
    aria-label="CheapRouter Visual Flow Diagram"
    tabindex="-1"
    onclick={(e) => {
      if (e.target === e.currentTarget) showDiagram = false
    }}
    onkeydown={(e) => {
      if (e.key === 'Escape') showDiagram = false
    }}
  >
    <div class="w-full max-w-5xl max-h-[90vh] overflow-y-auto rounded-2xl border border-border bg-surface p-5 sm:p-6 shadow-2xl space-y-5">
      <div class="flex items-center justify-between gap-3 border-b border-border-subtle pb-3">
        <div class="flex items-center gap-2.5">
          <div class="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-500/10 text-brand-500">
            <span class="material-symbols-outlined text-[20px]" aria-hidden="true">schema</span>
          </div>
          <div>
            <h2 class="text-base font-semibold text-text-main sm:text-lg">CheapRouter Visual Flow Diagram</h2>
            <p class="text-xs text-text-muted">Click any stage to open that page directly.</p>
          </div>
        </div>
        <button
          type="button"
          onclick={() => (showDiagram = false)}
          aria-label="Close diagram"
          class="rounded-lg p-1.5 text-text-muted hover:bg-surface-2 hover:text-text-main transition-colors cursor-pointer"
        >
          <span class="material-symbols-outlined text-[20px]">close</span>
        </button>
      </div>

      <!-- Phase 1: Setup & Scoping -->
      <div class="space-y-2">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-text-subtle">
          Phase 1 — Provider &amp; Project Setup
        </div>
        <div class="grid grid-cols-1 gap-2.5 md:grid-cols-[1fr_auto_1fr_auto_1fr] md:items-center">
          <button
            type="button"
            onclick={() => openTabFromDiagram('connections')}
            class="h-full rounded-[10px] border border-emerald-500/30 bg-surface-2/60 p-3.5 text-left transition-colors hover:border-brand-500/50 cursor-pointer"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="font-code text-[11px] font-semibold text-brand-500">STEP 01</span>
              <span class="rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase bg-emerald-500/10 text-emerald-400">Required</span>
            </div>
            <div class="mt-1.5 text-sm font-semibold text-text-main">Providers &amp; Custom</div>
            <div class="mt-0.5 text-xs text-text-muted">Connect, edit, add &amp; test models</div>
          </button>

          <div class="hidden md:flex justify-center text-text-subtle">
            <span class="material-symbols-outlined text-[20px]">arrow_forward</span>
          </div>

          <button
            type="button"
            onclick={() => openTabFromDiagram('projects')}
            class="h-full rounded-[10px] border border-emerald-500/30 bg-surface-2/60 p-3.5 text-left transition-colors hover:border-brand-500/50 cursor-pointer"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="font-code text-[11px] font-semibold text-brand-500">STEP 02</span>
              <span class="rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase bg-emerald-500/10 text-emerald-400">Required</span>
            </div>
            <div class="mt-1.5 text-sm font-semibold text-text-main">Projects &amp; Manage</div>
            <div class="mt-0.5 text-xs text-text-muted">Create app &amp; select providers</div>
          </button>

          <div class="hidden md:flex justify-center text-text-subtle">
            <span class="material-symbols-outlined text-[20px]">arrow_forward</span>
          </div>

          <button
            type="button"
            onclick={() => openTabFromDiagram('projects')}
            class="h-full rounded-[10px] border border-border bg-surface-2/60 p-3.5 text-left transition-colors hover:border-brand-500/50 cursor-pointer"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="font-code text-[11px] font-semibold text-brand-500">WORKSPACE</span>
            </div>
            <div class="mt-1.5 text-sm font-semibold text-text-main">Open Project Card</div>
            <div class="mt-0.5 text-xs text-text-muted">Unlock scoped project tabs</div>
          </button>
        </div>
      </div>

      <div class="flex justify-center text-text-subtle">
        <span class="material-symbols-outlined text-[20px]">arrow_downward</span>
      </div>

      <!-- Phase 2: Routing, Gating & Quotas -->
      <div class="space-y-2">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-text-subtle">
          Phase 2 — Routing, Model Gate &amp; Quotas
        </div>
        <div class="grid grid-cols-1 gap-2.5 md:grid-cols-[1fr_auto_1fr_auto_1fr] md:items-center">
          <button
            type="button"
            onclick={() => openTabFromDiagram('combos')}
            class="h-full rounded-[10px] border border-brand-500/30 bg-surface-2/60 p-3.5 text-left transition-colors hover:border-brand-500/50 cursor-pointer"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="font-code text-[11px] font-semibold text-brand-500">STEP 03</span>
              <span class="rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase bg-brand-500/10 text-brand-500">Optional</span>
            </div>
            <div class="mt-1.5 text-sm font-semibold text-text-main">Combos</div>
            <div class="mt-0.5 text-xs text-text-muted">Fallback, Round Robin, Smart</div>
          </button>

          <div class="hidden md:flex justify-center text-text-subtle">
            <span class="material-symbols-outlined text-[20px]">arrow_forward</span>
          </div>

          <button
            type="button"
            onclick={() => openTabFromDiagram('pipe-models')}
            class="h-full rounded-[10px] border border-brand-500/30 bg-surface-2/60 p-3.5 text-left transition-colors hover:border-brand-500/50 cursor-pointer"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="font-code text-[11px] font-semibold text-brand-500">STEP 03</span>
              <span class="rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase bg-brand-500/10 text-brand-500">Optional</span>
            </div>
            <div class="mt-1.5 text-sm font-semibold text-text-main">Pipe Models</div>
            <div class="mt-0.5 text-xs text-text-muted">Switch ON models &amp; pricing</div>
          </button>

          <div class="hidden md:flex justify-center text-text-subtle">
            <span class="material-symbols-outlined text-[20px]">arrow_forward</span>
          </div>

          <button
            type="button"
            onclick={() => openTabFromDiagram('pipe-models')}
            class="h-full rounded-[10px] border border-border bg-surface-2/60 p-3.5 text-left transition-colors hover:border-brand-500/50 cursor-pointer"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="font-code text-[11px] font-semibold text-brand-500">STEP 04</span>
            </div>
            <div class="mt-1.5 text-sm font-semibold text-text-main">Limits &amp; Exhaustion</div>
            <div class="mt-0.5 text-xs text-text-muted">Configured in Pipe Models</div>
          </button>
        </div>
      </div>

      <div class="flex justify-center text-text-subtle">
        <span class="material-symbols-outlined text-[20px]">arrow_downward</span>
      </div>

      <!-- Phase 3: Endpoints, Monitoring & Settings -->
      <div class="space-y-2">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-text-subtle">
          Phase 3 — Client Integration, Dev Tools &amp; Global Settings
        </div>
        <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <button
            type="button"
            onclick={() => openTabFromDiagram('users')}
            class="rounded-[10px] border border-brand-500/30 bg-surface-2/60 p-3.5 text-left transition-colors hover:border-brand-500/50 cursor-pointer"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="font-code text-[11px] font-semibold text-brand-500">STEP 05</span>
              <span class="rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase bg-brand-500/10 text-brand-500">Optional</span>
            </div>
            <div class="mt-1.5 text-sm font-semibold text-text-main">Users &amp; Keys</div>
            <div class="mt-0.5 text-xs text-text-muted">Per-key budgets, expiry &amp; plans</div>
          </button>

          <button
            type="button"
            onclick={() => openTabFromDiagram('endpoint')}
            class="rounded-[10px] border border-border bg-surface-2/60 p-3.5 text-left transition-colors hover:border-brand-500/50 cursor-pointer"
          >
            <div class="font-code text-[11px] font-semibold text-brand-500">STEP 06 · CLIENTS</div>
            <div class="mt-1.5 text-sm font-semibold text-text-main">/v1 Endpoints &amp; Usage</div>
            <div class="mt-0.5 text-xs text-text-muted">Copy Base URL, keys &amp; view Usage</div>
          </button>

          <button
            type="button"
            onclick={() => openTabFromDiagram('playground')}
            class="rounded-[10px] border border-border bg-surface-2/60 p-3.5 text-left transition-colors hover:border-brand-500/50 cursor-pointer"
          >
            <div class="font-code text-[11px] font-semibold text-brand-500">STEP 07 · DEV TOOLS</div>
            <div class="mt-1.5 text-sm font-semibold text-text-main">Playground, Token Saver &amp; CLI</div>
            <div class="mt-0.5 text-xs text-text-muted">Live test, RTK/Caveman, CLI setup</div>
          </button>

          <button
            type="button"
            onclick={() => openTabFromDiagram('settings')}
            class="rounded-[10px] border border-border bg-surface-2/60 p-3.5 text-left transition-colors hover:border-brand-500/50 cursor-pointer"
          >
            <div class="font-code text-[11px] font-semibold text-brand-500">SETTINGS</div>
            <div class="mt-1.5 text-sm font-semibold text-text-main">Proxy Pools, Logs &amp; Appearance</div>
            <div class="mt-0.5 text-xs text-text-muted">Proxies, console logs, theme &amp; nav</div>
          </button>
        </div>
      </div>
    </div>
  </div>
{/if}
