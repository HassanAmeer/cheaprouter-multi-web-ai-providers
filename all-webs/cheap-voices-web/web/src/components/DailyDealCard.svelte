<script lang="ts">
  import { onDestroy } from 'svelte'

  let {
    theme = 'dark',
    onClaim,
  }: {
    theme?: 'dark' | 'light'
    onClaim?: () => void
  } = $props()

  const isLight = $derived(theme === 'light')

  // Daily rotating deal — a new offer every local calendar day
  const DAILY_DEALS = [
    { value: '70% OFF', title: 'Voice Clone Studio', desc: 'Clone any voice in seconds with studio-grade fidelity and instant WAV export.', pills: ['Unlimited Clones', 'Instant Export'], accent: 'Clone Deal' },
    { value: '2X CREDITS', title: 'Double Streaming Minutes', desc: 'Get twice the live NDJSON streaming credits on every Pro plan today.', pills: ['Live NDJSON', 'Low Latency'], accent: 'Streaming Deal' },
    { value: 'FREE 100K', title: 'Bonus STT Minutes', desc: 'Transcribe 100,000 minutes of speech free with fast multilingual Whisper STT.', pills: ['25+ Languages', 'Fast STT'], accent: 'STT Deal' },
    { value: '+5 CLONES', title: 'Extra Voice Slots', desc: 'Unlock five additional saved voice clones on your account for 24 hours.', pills: ['Voice Clone', 'Priority Queue'], accent: 'Creator Deal' },
    { value: '60% OFF', title: 'Enterprise Upgrade', desc: 'Scale to 5,000,000 characters a month with dedicated low-latency audio.', pills: ['5M Characters', 'Team Seats'], accent: 'Team Deal' },
    { value: 'FREE LICENSE', title: 'Commercial Rights', desc: 'Use every generated voice and clone in commercial apps, podcasts & ads.', pills: ['Commercial Use', 'All Voices'], accent: 'Business Deal' },
    { value: '3X SPEED', title: 'Priority Audio Rush', desc: 'Jump the queue with 3x faster synthesis across TTS, streaming & cloning.', pills: ['Priority NDJSON', 'Fast STT'], accent: 'Flash Deal' },
  ]

  function getDayNumber(): number {
    const d = new Date()
    return Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 86400000)
  }

  function secondsUntilMidnight(): number {
    const d = new Date()
    const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime()
    return Math.max(0, Math.floor((next - d.getTime()) / 1000))
  }

  let dealDayNumber = $state(getDayNumber())
  const dailyDeal = $derived(DAILY_DEALS[((dealDayNumber % DAILY_DEALS.length) + DAILY_DEALS.length) % DAILY_DEALS.length])
  let dealSecondsLeft = $state(secondsUntilMidnight())
  const dealHours = $derived(String(Math.floor(dealSecondsLeft / 3600)).padStart(2, '0'))
  const dealMinutes = $derived(String(Math.floor((dealSecondsLeft % 3600) / 60)).padStart(2, '0'))
  const dealSecs = $derived(String(dealSecondsLeft % 60).padStart(2, '0'))

  const dealTimer = setInterval(() => {
    const today = getDayNumber()
    if (today !== dealDayNumber) dealDayNumber = today
    dealSecondsLeft = secondsUntilMidnight()
  }, 1000)

  onDestroy(() => clearInterval(dealTimer))
</script>

<div class="relative mt-6 pt-2">
  <!-- Subtle animated glow spilling outward, mostly on the right side -->
  {#if !isLight}
    <div class="daily-outer-glow pointer-events-none absolute right-0 -top-4 bottom-4 w-[68%] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(225,29,72,0.42),transparent_70%)] blur-[38px] sm:-right-8 sm:-top-6 lg:-right-12" aria-hidden="true"></div>
    <div class="daily-outer-glow-slow pointer-events-none absolute right-0 top-1/3 h-40 w-40 rounded-full bg-[radial-gradient(circle,rgba(251,113,133,0.28),transparent_70%)] blur-[34px] sm:-right-6 lg:-right-8" aria-hidden="true"></div>
  {:else}
    <div class="daily-outer-glow pointer-events-none absolute right-0 -top-4 bottom-4 w-[60%] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(225,29,72,0.18),transparent_70%)] blur-[36px] sm:-right-6 lg:-right-10" aria-hidden="true"></div>
  {/if}

  <div
    class="daily-ghost pointer-events-none absolute inset-x-0 -bottom-4 top-7 rounded-[26px] border {isLight
      ? 'border-zinc-200 bg-white/60'
      : 'border-white/[0.09] bg-white/[0.025]'}"
    aria-hidden="true"
  ></div>

  <div
    class="daily-ticket relative rounded-[24px] border px-5 pb-6 pt-7 text-center sm:rounded-[26px] sm:px-8 sm:pb-8 sm:pt-9 {isLight
      ? 'border-rose-200 bg-gradient-to-b from-white via-white to-rose-50/80 shadow-[0_28px_70px_-34px_rgba(190,18,60,0.3)]'
      : 'border-rose-400/50 bg-[linear-gradient(160deg,#26181d_0%,#181114_52%,#120d10_100%)] shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9),0_0_60px_-24px_rgba(225,29,72,0.45),0_0_0_1px_rgba(251,113,133,0.10)]'}"
  >
    <div class="pointer-events-none absolute inset-0 overflow-hidden rounded-[26px]" aria-hidden="true">
      <div class="absolute -left-10 bottom-0 h-48 w-48 rounded-full bg-rose-600/25 blur-[65px]"></div>
      <div class="absolute -right-10 top-0 h-44 w-44 rounded-full bg-rose-500/18 blur-[65px]"></div>
      <div class="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-rose-300/70 to-transparent"></div>
    </div>

    <div class="relative z-10">
      <div class="flex flex-wrap items-center justify-center gap-2">
        <span class="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[10px] font-extrabold uppercase tracking-[0.16em] {isLight
          ? 'border-rose-300/70 bg-rose-50 text-rose-600'
          : 'border-rose-400/45 bg-rose-500/15 text-rose-200'}">
          <svg class="h-3 w-3 text-rose-400" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.3 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8L12 2Z" />
          </svg>
          Today's Deal
        </span>
        <span class="font-mono text-[10px] tabular-nums {isLight ? 'text-zinc-500' : 'text-rose-200/60'}">
          Resets in {dealHours}:{dealMinutes}:{dealSecs}
        </span>
      </div>

      <div class="daily-value mt-4 text-[28px] font-black leading-none tracking-[-0.04em] sm:text-[36px] lg:text-[40px] {isLight ? 'text-rose-600' : ''}">
        {dailyDeal.value}
      </div>
      <div class="mt-1.5 text-[10px] font-bold uppercase tracking-[0.24em] {isLight ? 'text-zinc-500' : 'text-rose-300/75'}">
        {dailyDeal.accent}
      </div>

      <h4 class="mt-3 text-[20px] font-extrabold leading-tight tracking-[-0.025em] sm:text-[22px] {isLight ? 'text-zinc-900' : 'text-white'}">
        {dailyDeal.title}
      </h4>
      <p class="mx-auto mt-2 max-w-[300px] text-[12.5px] leading-relaxed {isLight ? 'text-zinc-600' : 'text-rose-100/75'}">
        {dailyDeal.desc}
      </p>

      <div class="mt-4 flex flex-wrap items-center justify-center gap-2">
        {#each dailyDeal.pills as pill}
          <span class="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[10.5px] font-medium {isLight
            ? 'border-zinc-200 bg-white/80 text-zinc-700'
            : 'border-white/15 bg-white/[0.06] text-zinc-200'}">
            <span class="h-1.5 w-1.5 rounded-full bg-rose-400"></span>
            {pill}
          </span>
        {/each}
      </div>

      <div class="relative -mx-5 my-5 flex items-center sm:-mx-8 sm:my-6">
        <span
          class="daily-notch absolute -left-2.5 top-1/2 h-5 w-5 -translate-y-1/2 rounded-full {isLight
            ? 'bg-[#fff1f2]'
            : 'bg-[#0a0608]'}"
          aria-hidden="true"
        ></span>
        <div class="h-px w-full border-t border-dashed {isLight ? 'border-rose-200' : 'border-white/25'}"></div>
        <span
          class="daily-notch absolute -right-2.5 top-1/2 h-5 w-5 -translate-y-1/2 rounded-full {isLight
            ? 'bg-[#fff1f2]'
            : 'bg-[#0a0608]'}"
          aria-hidden="true"
        ></span>
      </div>

      <button
        type="button"
        onclick={() => onClaim?.()}
        class="daily-shimmer group relative inline-flex w-full cursor-pointer items-center justify-center gap-2 overflow-hidden rounded-full bg-gradient-to-r from-[#fb7185] via-[#f43f5e] to-[#be123c] px-5 py-3 text-[11px] font-extrabold uppercase tracking-[0.12em] text-white shadow-[0_10px_30px_-8px_rgba(225,29,72,0.8),inset_0_1px_0_rgba(255,255,255,0.32)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_14px_38px_-8px_rgba(225,29,72,0.95)] active:scale-[0.98] sm:px-6 sm:text-[12px] sm:tracking-[0.14em]"
      >
        <span class="relative z-10">Claim Today's Deal</span>
        <svg class="relative z-10 h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M5 12h14M12 5l7 7-7 7" />
        </svg>
      </button>

      <p class="mt-2.5 flex flex-wrap items-center justify-center gap-x-1 gap-y-0.5 text-[10px] {isLight ? 'text-zinc-500' : 'text-zinc-400/80'}">
        <span><span class="text-rose-400">•</span> New deal every day</span>
        <span class="mx-0.5 {isLight ? 'text-zinc-300' : 'text-white/20'}">|</span>
        <span><span class="text-rose-400">•</span> Valid for 24 hours</span>
      </p>
    </div>
  </div>
</div>

<style>
  .daily-outer-glow {
    animation: dailyGlowBreathe 5.6s ease-in-out infinite;
  }
  @keyframes dailyGlowBreathe {
    0%, 100% { opacity: 0.65; transform: translateX(0) scale(1); }
    50% { opacity: 1; transform: translateX(10px) scale(1.08); }
  }
  .daily-outer-glow-slow {
    animation: dailyGlowFloat 7.4s ease-in-out infinite;
  }
  @keyframes dailyGlowFloat {
    0%, 100% { opacity: 0.5; transform: translate(0, 0); }
    50% { opacity: 0.9; transform: translate(12px, -14px); }
  }
  .daily-value:not(.text-rose-600) {
    background: linear-gradient(180deg, #fb7185 0%, #f43f5e 100%);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    filter: drop-shadow(0 0 18px rgba(244, 63, 94, 0.35));
  }
  .daily-ticket {
    transform: rotate(-2deg);
    transition: transform 0.35s ease;
  }
  .daily-ghost {
    transform: rotate(2deg) translate(8px, 6px);
  }
  .daily-ticket:hover {
    transform: rotate(-0.6deg) translateY(-4px);
  }
  @media (max-width: 1023px) {
    .daily-ticket,
    .daily-ghost,
    .daily-ticket:hover {
      transform: none;
    }
  }
  .daily-shimmer::after {
    content: '';
    position: absolute;
    inset: 0;
    transform: translateX(-120%);
    background: linear-gradient(105deg, transparent 25%, rgba(255, 255, 255, 0.28) 50%, transparent 75%);
    animation: dailyBtnShimmer 3.8s ease-in-out infinite;
  }
  @keyframes dailyBtnShimmer {
    0%, 55% { transform: translateX(-120%); }
    100% { transform: translateX(120%); }
  }
</style>
