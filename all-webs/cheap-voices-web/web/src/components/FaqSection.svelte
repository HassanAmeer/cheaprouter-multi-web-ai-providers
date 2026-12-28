<script lang="ts">
  let {
    theme = 'dark',
    onOpenDocs,
    onOpenSupport,
  }: {
    theme?: 'dark' | 'light'
    onOpenDocs?: () => void
    onOpenSupport?: () => void
  } = $props()

  interface FaqItem {
    id: string
    question: string
    answer: string
    action?: 'docs' | 'support'
    actionLabel?: string
  }

  const faqs: FaqItem[] = [
    {
      id: 'credits',
      question: 'What counts as a character credit?',
      answer:
        'Every character you synthesize through Text-to-Speech or Live Streaming counts toward your monthly quota (10,000/mo on Free, 500,000/mo on Pro, and 5,000,000/mo on Enterprise). Previewing built-in voices in the showcase is completely free.',
    },
    {
      id: 'plan-duration',
      question: 'How long does a plan last?',
      answer:
        'Paid plans run monthly and unlock higher character limits, priority NDJSON streaming, and more saved voice clones immediately. You can stay on the Free plan as long as you like or apply promo codes like CHEAP50 when upgrading.',
    },
    {
      id: 'audio-retention',
      question: 'How long are my audio files kept?',
      answer:
        'Generated WAV clips play and download directly from your browser session so you keep full control of your recordings. Any voice clones you save remain available in your workspace until you delete them.',
    },
    {
      id: 'voice-cloning',
      question: 'Can I clone my own voice?',
      answer:
        'Yes. Upload or record a clean 5–10 second sample in the Voice Cloning studio to create a reusable voice profile across 25+ languages. Free includes 2 saved clones, Pro includes 25, and Enterprise includes unlimited clones.',
    },
    {
      id: 'api-access',
      question: 'Can I use Cheap Voices in my own apps via API?',
      answer:
        'Yes. Generate a unified sk-cv- API key from your dashboard to call REST TTS, real-time streaming, voice cloning, and Speech-to-Text endpoints from any language or framework.',
      action: 'docs',
      actionLabel: 'Explore API Docs →',
    },
    {
      id: 'commercial-use',
      question: 'Can I use generated voices for commercial projects?',
      answer:
        'Pro and Enterprise plans include a commercial usage license for YouTube videos, TikTok clips, podcasts, client ads, and production apps.',
    },
    {
      id: 'signin-support',
      question: 'How do I sign in or contact support?',
      answer:
        'Sign up or sign in with your email and password right from the studio—no third-party account required. Need help with setup, billing, or API integration? Reach our team anytime via live chat.',
      action: 'support',
      actionLabel: 'Open Live Support →',
    },
  ]

  let openId = $state<string | null>(null)

  function toggle(id: string) {
    openId = openId === id ? null : id
  }
</script>

<section
  id="faq"
  aria-labelledby="faq-heading"
  class="relative z-10 mx-auto max-w-6xl px-4 pb-16 pt-12 sm:px-6 sm:pb-24 sm:pt-16 lg:px-8"
>
  <div class="mb-8 sm:mb-10">
    <h2
      id="faq-heading"
      class="text-3xl font-bold tracking-tight sm:text-4xl lg:text-[42px] {theme === 'light'
        ? 'text-zinc-900'
        : 'text-white'}"
    >
      Questions, answered
    </h2>
  </div>

  <div
    class="border-t {theme === 'light' ? 'border-zinc-900/12' : 'border-white/[0.1]'}"
  >
    {#each faqs as item (item.id)}
      {@const isOpen = openId === item.id}
      <div
        class="border-b transition-colors {theme === 'light'
          ? 'border-zinc-900/12'
          : 'border-white/[0.1]'}"
      >
        <button
          type="button"
          onclick={() => toggle(item.id)}
          aria-expanded={isOpen}
          aria-controls="faq-panel-{item.id}"
          class="group flex w-full cursor-pointer items-center justify-between gap-4 py-5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/60 sm:py-6"
        >
          <span
            class="text-[15px] font-medium leading-snug transition-colors sm:text-base {isOpen
              ? theme === 'light'
                ? 'text-rose-600'
                : 'text-rose-300'
              : theme === 'light'
                ? 'text-zinc-900 group-hover:text-rose-600'
                : 'text-zinc-100 group-hover:text-white'}"
          >
            {item.question}
          </span>
          <span
            class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-all duration-200 {isOpen
              ? theme === 'light'
                ? 'rotate-45 bg-rose-500/10 text-rose-600'
                : 'rotate-45 bg-rose-500/15 text-rose-300'
              : theme === 'light'
                ? 'text-zinc-600 group-hover:bg-zinc-900/5 group-hover:text-rose-600'
                : 'text-zinc-300 group-hover:bg-white/[0.06] group-hover:text-rose-300'}"
            aria-hidden="true"
          >
            <svg class="h-4 w-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
              <path d="M8 3v10M3 8h10" />
            </svg>
          </span>
        </button>

        <div
          id="faq-panel-{item.id}"
          role="region"
          class="grid transition-[grid-template-rows,opacity] duration-250 ease-out {isOpen
            ? 'grid-rows-[1fr] opacity-100'
            : 'grid-rows-[0fr] opacity-0'}"
        >
          <div class="overflow-hidden">
            <div class="max-w-3xl pb-5 pr-8 text-sm leading-relaxed sm:pb-6 sm:text-[15px] {theme === 'light' ? 'text-zinc-600' : 'text-zinc-400'}">
              <p>{item.answer}</p>
              {#if item.action === 'docs' && onOpenDocs}
                <button
                  type="button"
                  onclick={onOpenDocs}
                  class="mt-3 inline-flex cursor-pointer items-center text-xs font-semibold transition-colors sm:text-[13px] {theme === 'light'
                    ? 'text-rose-600 hover:text-rose-700'
                    : 'text-rose-300 hover:text-rose-200'}"
                >
                  {item.actionLabel}
                </button>
              {:else if item.action === 'support' && onOpenSupport}
                <button
                  type="button"
                  onclick={onOpenSupport}
                  class="mt-3 inline-flex cursor-pointer items-center text-xs font-semibold transition-colors sm:text-[13px] {theme === 'light'
                    ? 'text-rose-600 hover:text-rose-700'
                    : 'text-rose-300 hover:text-rose-200'}"
                >
                  {item.actionLabel}
                </button>
              {/if}
            </div>
          </div>
        </div>
      </div>
    {/each}
  </div>
</section>
