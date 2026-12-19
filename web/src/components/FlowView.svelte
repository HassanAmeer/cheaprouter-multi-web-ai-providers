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
          label: 'Search, Status Filters & Provider Detail',
          tag: 'Optional',
          text: 'Search providers and filter by All / Connected / Error / Disabled / Not Connected, then open any provider for deep management:',
          paragraphs: [
            'Models tab: filter Active / Error / Banned, search models, add or edit models, test a single model live, copy the response or error, enable/disable or delete models, import the live catalog, disable dead models, check latest models, sync deprecations, and load node models.',
            'Connections tab: add or edit connections, reorder priority, assign a proxy pool per connection, toggle Round Robin with a sticky count, run one-by-one health tests (or stop them), and override custom headers per provider.',
            'Provider header actions also include Export Keys, Share Provider, and Test All Models. Free / no-auth providers can pick a Proxy Pool and a Rotation Strategy (single pool or round-robin across active pools) to bypass IP-based limits.',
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
      title: 'Create Project, Plans & Distribute Providers',
      icon: 'web',
      badge: 'Required',
      summary:
        'Create a project, pause/resume it, assign providers and models, view project analytics, set project-wide exhaustion behavior and a system message, and create/edit plans with per-model token and RPM limits.',
      details: [
        {
          label: 'Add or Delete Projects',
          tag: 'Required',
          text: 'Open Projects and click + Add Project to add a website link (required) and title (optional), or delete projects anytime.',
          info: 'Projects let you distribute or resell API access across multiple websites through separate API links. Each website gets only the providers, AI models, and plans you assign to it.',
        },
        {
          label: 'Project Cards & Status Controls',
          text: 'Project cards sit in a horizontally scrollable row (left/right arrows). Each card shows its Active/Paused badge with a toggle, rename and delete actions, connected-provider chips, and an Open button that jumps straight to that project’s API Keys.',
        },
        {
          label: 'Expandable Project Details Section',
          tag: 'Required',
          text: 'Select a project card to open its inline panel — assign providers and AI models, configure On Exhaustion, set a project System Message, inspect live Project Analytics, and manage Project Plans.',
        },
        {
          label: 'On Exhaustion (Apply to All)',
          text: 'Choose Return Error or Silent Fallback for the whole project. Error mode lets you pick one of 12 status codes (400–504) and a custom branded message; fallback mode takes a target model or combo ID. Apply to All pushes the setting to every model limit in the project.',
        },
        {
          label: 'Project System Message',
          text: 'Toggle System Message ON/OFF, write the message, and Save. When enabled it is automatically attached to API calls that target this project’s selected providers and models.',
        },
        {
          label: 'Project Analytics',
          text: 'View project-scoped analytics inline: free vs paid models, min/max price and context-window models, users’ custom providers (with a global allow toggle), combos, providers & pipe models, total token usage, top model usage, users & API keys, top models/providers by tokens, and per-plan usage.',
        },
        {
          label: 'Project Plans, Offers & Per-Model Limits',
          tag: 'Optional',
          text: 'Create or edit pricing plans (Starter, Pro, or custom) directly inside the expanded project section — with a Billing/Reset Period (Daily, Weekly, Monthly, or Total/Lifetime), Old vs. Current Price ($ USD, each with a visibility toggle), Offer Badge (e.g. 50% OFF), Recommended toggle, Announcement Message, and HTML descriptions.',
          paragraphs: [
            'The description editor has Bold, Italic, Underline, bullet/numbered list buttons and an HTML Preview. Every plan card shows its period, badges, price, per-model limits, and coupons; the External Website Plans API endpoint can be copied from the section header.',
            'Coupon Codes can be enabled per plan, added with a code and max uses (0 = unlimited), toggled on/off, and tracked by used count.',
            'When creating or editing a plan, models and combos are loaded directly from Pipe Models (using their auto-populated custom names and custom IDs/aliases). Any updates in Pipe Models automatically sync to Plans, Limits, API Keys, and Playground.',
            'Select which models belong to each plan and set per-model Token Limits (in millions) and Requests Per Minute (RPM) limits (0 = Unlimited; enforced on /v1/chat/completions with 429 rate_limit_error). Configure error handling across 12 HTTP status codes (400–504) branded with your Project Title, or leave a status message empty to pass through the original error.',
          ],
        },
        {
          label: 'Manage Sheet & Project Workspace',
          text: 'The Manage Providers sheet walks through Step 1 Providers (grouped multi-select chips) then Step 2 AI Models. Selecting a project also unlocks its project-scoped sidebar tabs (Pipe Models, Combos, Users & API Keys, Usage).',
        },
      ],
      tab: 'projects',
      actionLabel: 'Open Projects',
    },
    {
      number: '03',
      title: 'Combos & Pipe Models',
      icon: 'alt_route',
      summary: 'Both Combos and Pipe Models are optional — build multi-model routing pipelines in Combos, and curate names, IDs, context windows, pricing, and offers in Pipe Models.',
      details: [],
      parallelBranches: [
        {
          title: 'Combos',
          icon: 'layers',
          badge: 'Optional',
          summary: 'Group multiple models under one virtual combo name with routing strategies, smart auto-match rules, and failover.',
          bullets: [
            'Choose a routing strategy: Inherit, Fallback, Round Robin, Sticky, Capacity, Smart, Fusion, Tokenmaxxing, or Cascade.',
            'Add models manually or via Smart Auto-Match Rules (pattern-based include/exclude), drag-and-drop priority order, set response timeout/grace seconds, custom system prompt, and context/token overrides, or test live.',
          ],
          tab: 'combos',
          actionLabel: 'Open Combos',
        },
        {
          title: 'Pipe Models (Model Gate)',
          icon: 'alt_route',
          badge: 'Optional',
          summary: 'Control which models and combos pass through to clients, and configure their identity, context, pricing, offers, and exhaustion rules in one place.',
          bullets: [
            'Toggle Active ON/OFF per model or bulk-toggle — disabled models stay hidden from clients and plans.',
            'Expand any model card to set Custom Model Name, Custom Model ID / Alias, Context Window, Input/Cache/Output Context (all auto-populated from original values by default and fetched/saved from custom fields), Input/Cache/Output $/1M pricing ($0 = FREE, >0 = PAID), and Offer Message. Updates sync automatically to Plans, Limits, API Keys, and Playground.',
            'Review Consumed tokens, choose Reset Window (Lifetime / Monthly / Weekly / Daily), and set On Exhaustion (Return Error or Silent Fallback), a fallback target, or a custom error message. Error mode exposes 12 supported status codes (400–504); leave the message empty to keep the original error. You can also run a live ping test.',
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
          text: 'Open a user’s API Keys sheet to create named keys with an optional expiry, reveal or copy them, enable/disable them, or delete them.',
        },
        {
          label: 'Custom Providers',
          tag: 'Optional',
          text: 'Open Custom Provider Keys to attach a provider (format, base URL, endpoint, API key, and custom headers), then pause/resume or remove it anytime.',
        },
        {
          label: 'Plan & Status Visibility',
          text: 'See each user’s Plan, activation/expiry dates, token usage against plan limits, API-key counts, custom-provider counts, and Active/Banned status. Add/Edit also supports Plan, Token Budget, RPM, Allowed Models, and ban status.',
          info: 'API requests authenticate solely via Authorization: Bearer <key>; project, plan, allowed models, RPM limits, and token budgets are resolved automatically from the API key without sending project/plan maps or X-Plan-Id headers.',
        },
      ],
      tab: 'users',
      actionLabel: 'Open Users & Keys',
    },
    {
      number: '05',
      title: 'Playground',
      icon: 'science',
      badge: 'Optional',
      summary: 'Run live chat requests as a selected user and inspect the exact request/response path from the client to the upstream router.',
      details: [
        {
          label: 'User, Plan & Client API Key',
          text: 'Pick a user from the latest 10 (searchable) to auto-fill their active API key and assigned plan, or paste a client API key to auto-match the user. The key can be shown/hidden and is saved locally.',
        },
        {
          label: 'Model & Capabilities',
          text: 'Choose a model allowed by the selected plan (searchable), or enter a model ID when none are listed. The summary shows context window and any RPM/token limits; capability chips (Text, Code, Vision, etc.) auto-select from the model.',
        },
        {
          label: 'Live Chat & Usage',
          text: 'Send a prompt with Enter (Shift+Enter for a new line). Each reply shows the model, latency, HTTP status, and input/output/cache/total tokens; the session usage summary and context window update as you chat.',
        },
        {
          label: 'Request Inspector',
          text: 'From User API shows Request & Payload and Headers. To Upstream Router shows Provider config, Headers, and Payload, including the resolved provider, fallback chain, base URL, masked token, upstream model/URL, timeout, and proxy details when available.',
        },
        {
          label: 'Response Inspector & Logs',
          text: 'From Upstream shows Actual Response and Upstream Headers; To User API shows Full Response and Response Headers. The Logs tab keeps the latest exchange plus per-message request/response/error logs, and Clear conversation resets the session.',
        },
      ],
      tab: 'playground',
      actionLabel: 'Open Playground',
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
      tab: 'api-docs',
      actionLabel: 'Open API Docs',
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
          text: 'Token Saver (RTK + Caveman compression) and CLI Tools (one-click config for Claude Code, Codex, OpenCode).',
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
            <div class="mt-0.5 text-xs text-text-muted">Connect, filter, test &amp; manage models/connections</div>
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
            <div class="mt-1.5 text-sm font-semibold text-text-main">Projects, Analytics &amp; Plans</div>
            <div class="mt-0.5 text-xs text-text-muted">Pause/resume, providers, analytics, plans, limits, exhaustion &amp; system message</div>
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
            <div class="mt-0.5 text-xs text-text-muted">Unlock scoped tabs: Pipe Models, Combos, Users &amp; Keys, Usage</div>
          </button>
        </div>
      </div>

      <div class="flex justify-center text-text-subtle">
        <span class="material-symbols-outlined text-[20px]">arrow_downward</span>
      </div>

      <!-- Phase 2: Routing & Pipe Models -->
      <div class="space-y-2">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-text-subtle">
          Phase 2 — Routing &amp; Pipe Models
        </div>
        <div class="grid grid-cols-1 gap-2.5 md:grid-cols-[1fr_auto_1fr] md:items-center">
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
            <div class="mt-0.5 text-xs text-text-muted">Strategies, rules &amp; failover</div>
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
            <div class="mt-0.5 text-xs text-text-muted">Name, ID, pricing, offers, pools &amp; fallback</div>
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
        <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          <button
            type="button"
            onclick={() => openTabFromDiagram('users')}
            class="rounded-[10px] border border-brand-500/30 bg-surface-2/60 p-3.5 text-left transition-colors hover:border-brand-500/50 cursor-pointer"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="font-code text-[11px] font-semibold text-brand-500">STEP 04</span>
              <span class="rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase bg-brand-500/10 text-brand-500">Optional</span>
            </div>
            <div class="mt-1.5 text-sm font-semibold text-text-main">Users &amp; Keys</div>
            <div class="mt-0.5 text-xs text-text-muted">Per-key budgets, expiry &amp; plans</div>
          </button>

          <button
            type="button"
            onclick={() => openTabFromDiagram('playground')}
            class="rounded-[10px] border border-brand-500/30 bg-surface-2/60 p-3.5 text-left transition-colors hover:border-brand-500/50 cursor-pointer"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="font-code text-[11px] font-semibold text-brand-500">STEP 05</span>
              <span class="rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase bg-brand-500/10 text-brand-500">Optional</span>
            </div>
            <div class="mt-1.5 text-sm font-semibold text-text-main">Playground</div>
            <div class="mt-0.5 text-xs text-text-muted">Live chat, request/response inspectors &amp; logs</div>
          </button>

          <button
            type="button"
            onclick={() => openTabFromDiagram('api-docs')}
            class="rounded-[10px] border border-border bg-surface-2/60 p-3.5 text-left transition-colors hover:border-brand-500/50 cursor-pointer"
          >
            <div class="font-code text-[11px] font-semibold text-brand-500">STEP 06 · CLIENTS</div>
            <div class="mt-1.5 text-sm font-semibold text-text-main">/v1 Endpoints &amp; Usage</div>
            <div class="mt-0.5 text-xs text-text-muted">Copy Base URL, keys &amp; view Usage</div>
          </button>

          <button
            type="button"
            onclick={() => openTabFromDiagram('token-saver')}
            class="rounded-[10px] border border-border bg-surface-2/60 p-3.5 text-left transition-colors hover:border-brand-500/50 cursor-pointer"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="font-code text-[11px] font-semibold text-brand-500">STEP 07 · DEV TOOLS</span>
              <span class="rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase bg-brand-500/10 text-brand-500">Optional</span>
            </div>
            <div class="mt-1.5 text-sm font-semibold text-text-main">Token Saver &amp; CLI Tools</div>
            <div class="mt-0.5 text-xs text-text-muted">RTK/Caveman compression &amp; one-click CLI setup</div>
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
