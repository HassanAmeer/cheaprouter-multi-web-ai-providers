<script lang="ts">
  import { onMount } from 'svelte'

  let { theme = 'dark' }: { theme?: 'dark' | 'light' } = $props()

  const isLight = $derived(theme === 'light')

  // All 12 icons participate in smooth random 2–3 spotlight scaling
  const ICON_IDS = [
    'codex',
    'facebook',
    'mobile',
    'youtube',
    'laptop',
    'claude',
    'tiktok',
    'aibot',
    'instagram',
    'desktop',
    'wave1',
    'wave2',
  ] as const

  // Overlapping asynchronous wave: 2–3 icons glide smoothly up/down without jarring beats
  let activeSet = $state<Set<string>>(new Set(['codex', 'youtube', 'mobile']))
  const timers = new Map<string, ReturnType<typeof setTimeout>>()

  function scheduleCycle() {
    // Pick 1 icon currently active to gently release (if >2 active) and 1 fresh icon to smoothly rise
    const current = Array.from(activeSet)
    const fresh = ICON_IDS.filter((id) => !activeSet.has(id))
    const next = new Set(activeSet)

    const targetCount = Math.random() < 0.45 ? 2 : 3
    if (next.size >= targetCount && current.length > 0) {
      const drop = current[Math.floor(Math.random() * current.length)]
      next.delete(drop)
    }
    if (next.size < targetCount && fresh.length > 0) {
      const pick = fresh[Math.floor(Math.random() * fresh.length)]
      next.add(pick)
    }
    activeSet = next
  }

  onMount(() => {
    const id = setInterval(scheduleCycle, 650)
    timers.set('main', id)
    return () => {
      clearInterval(id)
      timers.clear()
    }
  })

  // Ambient stars & tiny '+' sparkles arranged in a circular halo
  const STARS: Array<{ x: number; y: number; kind: 'dot' | 'plus'; s: number; d: string; dl: string; c: string }> = [
    { x: 148, y: 42, kind: 'plus', s: 4.2, d: '3.2s', dl: '0.2s', c: '#fda4af' },
    { x: 288, y: 36, kind: 'dot', s: 1.8, d: '2.6s', dl: '0.8s', c: '#ffe4e6' },
    { x: 332, y: 74, kind: 'plus', s: 3.6, d: '3.8s', dl: '1.1s', c: '#fb7185' },
    { x: 102, y: 92, kind: 'dot', s: 1.7, d: '2.9s', dl: '0.4s', c: '#fecdd3' },
    { x: 64, y: 124, kind: 'plus', s: 3.4, d: '4.1s', dl: '1.6s', c: '#fda4af' },
    { x: 382, y: 106, kind: 'dot', s: 1.6, d: '3.1s', dl: '0.5s', c: '#ffe4e6' },
    { x: 406, y: 204, kind: 'plus', s: 3.8, d: '3.5s', dl: '0.9s', c: '#fb7185' },
    { x: 356, y: 282, kind: 'dot', s: 1.8, d: '2.8s', dl: '1.3s', c: '#fecdd3' },
    { x: 274, y: 318, kind: 'plus', s: 3.5, d: '3.9s', dl: '0.3s', c: '#fda4af' },
    { x: 196, y: 336, kind: 'dot', s: 1.6, d: '2.7s', dl: '1.8s', c: '#ffe4e6' },
    { x: 88, y: 278, kind: 'plus', s: 4.0, d: '3.4s', dl: '0.7s', c: '#fb7185' },
    { x: 42, y: 218, kind: 'dot', s: 1.8, d: '3.0s', dl: '1.2s', c: '#fecdd3' },
    { x: 186, y: 74, kind: 'dot', s: 1.4, d: '2.4s', dl: '0.1s', c: '#fda4af' },
    { x: 266, y: 104, kind: 'plus', s: 2.9, d: '3.6s', dl: '1.4s', c: '#ffe4e6' },
    { x: 312, y: 196, kind: 'dot', s: 1.5, d: '2.5s', dl: '0.6s', c: '#fb7185' },
    { x: 132, y: 216, kind: 'plus', s: 3.1, d: '3.7s', dl: '1.9s', c: '#fecdd3' },
    { x: 194, y: 266, kind: 'dot', s: 1.4, d: '2.9s', dl: '1.0s', c: '#fda4af' },
    { x: 238, y: 132, kind: 'dot', s: 1.2, d: '2.3s', dl: '0.5s', c: '#ffe4e6' },
    { x: 162, y: 138, kind: 'dot', s: 1.3, d: '3.3s', dl: '1.5s', c: '#fb7185' },
    { x: 338, y: 236, kind: 'dot', s: 1.4, d: '2.7s', dl: '0.4s', c: '#ffe4e6' },
    { x: 112, y: 248, kind: 'dot', s: 1.3, d: '3.1s', dl: '1.7s', c: '#fda4af' },
    { x: 256, y: 282, kind: 'dot', s: 1.5, d: '2.6s', dl: '0.9s', c: '#fecdd3' },
    { x: 212, y: 24, kind: 'dot', s: 1.5, d: '3.4s', dl: '0.2s', c: '#fda4af' },
    { x: 392, y: 246, kind: 'dot', s: 1.3, d: '2.8s', dl: '1.1s', c: '#fb7185' },
  ]
</script>

<div
  class="voice-constellation group relative mx-auto w-full select-none"
  aria-label="Cheap Voices connected with Codex, Claude, YouTube, TikTok, Facebook, Mobile, Laptop, Desktop and AI Bot"
>
  <svg
    viewBox="0 0 440 360"
    class="vc-svg block h-auto w-full overflow-visible"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    role="img"
    aria-label="Animated hub connecting Cheap Voices to Codex, Claude, YouTube, TikTok, Facebook, Mobile, Laptop, Desktop, Instagram, and AI Bot"
  >
    <defs>
      <!-- Atmospheric radial glow behind center emblem -->
      <radialGradient id="vcHubAura" cx="50%" cy="50%" r="50%">
        {#if isLight}
          <stop offset="0%" stop-color="#f43f5e" stop-opacity="0.22" />
          <stop offset="40%" stop-color="#e11d48" stop-opacity="0.09" />
          <stop offset="75%" stop-color="#fda4af" stop-opacity="0.02" />
          <stop offset="100%" stop-color="#fda4af" stop-opacity="0" />
        {:else}
          <stop offset="0%" stop-color="#f43f5e" stop-opacity="0.34" />
          <stop offset="32%" stop-color="#be123c" stop-opacity="0.18" />
          <stop offset="68%" stop-color="#881337" stop-opacity="0.06" />
          <stop offset="100%" stop-color="#150409" stop-opacity="0" />
        {/if}
      </radialGradient>

      <radialGradient id="vcOuterNebula" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#fb7185" stop-opacity={isLight ? '0.07' : '0.1'} />
        <stop offset="60%" stop-color="#9f1239" stop-opacity={isLight ? '0.02' : '0.04'} />
        <stop offset="100%" stop-color="#9f1239" stop-opacity="0" />
      </radialGradient>

      <!-- Active spotlight glow halo behind each popped tile -->
      <radialGradient id="vcSpotHalo" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#fb7185" stop-opacity={isLight ? '0.45' : '0.62'} />
        <stop offset="55%" stop-color="#e11d48" stop-opacity={isLight ? '0.14' : '0.22'} />
        <stop offset="100%" stop-color="#e11d48" stop-opacity="0" />
      </radialGradient>

      <!-- Glossy featured hero tile gradients -->
      <linearGradient id="vcTileLight" x1="0" y1="0" x2="1" y2="1">
        {#if isLight}
          <stop offset="0%" stop-color="#ffffff" />
          <stop offset="100%" stop-color="#ffe4e6" />
        {:else}
          <stop offset="0%" stop-color="#ffffff" />
          <stop offset="70%" stop-color="#fff1f2" />
          <stop offset="100%" stop-color="#fecdd3" />
        {/if}
      </linearGradient>

      <linearGradient id="vcTileClaude" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#fff7ed" />
        <stop offset="100%" stop-color="#fed7aa" />
      </linearGradient>

      <linearGradient id="vcTileMobile" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#fff1f2" />
        <stop offset="100%" stop-color="#fecdd3" />
      </linearGradient>

      <linearGradient id="vcTileLaptop" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#f8fafc" />
        <stop offset="100%" stop-color="#e2e8f0" />
      </linearGradient>

      <linearGradient id="vcTileYoutube" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#fff1f2" />
        <stop offset="100%" stop-color="#fecdd3" />
      </linearGradient>

      <linearGradient id="vcTileFacebook" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#eff6ff" />
        <stop offset="100%" stop-color="#bfdbfe" />
      </linearGradient>

      <linearGradient id="vcTileTikTok" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#18181b" />
        <stop offset="100%" stop-color="#3f1022" />
      </linearGradient>

      <!-- Path glow gradients -->
      <linearGradient id="vcRayTop" x1="220" y1="180" x2="220" y2="54" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#fb7185" stop-opacity="0.55" />
        <stop offset="100%" stop-color="#ffe4e6" stop-opacity={isLight ? '0.72' : '0.95'} />
      </linearGradient>
      <linearGradient id="vcRayUR" x1="220" y1="180" x2="320" y2="82" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#fb7185" stop-opacity="0.5" />
        <stop offset="100%" stop-color="#93c5fd" stop-opacity={isLight ? '0.75' : '0.95'} />
      </linearGradient>
      <linearGradient id="vcRayRight" x1="220" y1="180" x2="366" y2="160" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#fb7185" stop-opacity="0.55" />
        <stop offset="100%" stop-color="#fda4af" stop-opacity={isLight ? '0.75' : '0.95'} />
      </linearGradient>
      <linearGradient id="vcRayBR" x1="220" y1="180" x2="310" y2="264" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#fb7185" stop-opacity="0.5" />
        <stop offset="100%" stop-color="#fda4af" stop-opacity="0.92" />
      </linearGradient>
      <linearGradient id="vcRayBL" x1="220" y1="180" x2="138" y2="286" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#fb7185" stop-opacity="0.55" />
        <stop offset="100%" stop-color="#e2e8f0" stop-opacity={isLight ? '0.75' : '0.95'} />
      </linearGradient>
      <linearGradient id="vcRayLeft" x1="220" y1="180" x2="74" y2="170" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#fb7185" stop-opacity="0.55" />
        <stop offset="100%" stop-color="#fdba74" stop-opacity={isLight ? '0.75' : '0.95'} />
      </linearGradient>
      <linearGradient id="vcRayUL" x1="220" y1="180" x2="116" y2="86" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#fb7185" stop-opacity="0.5" />
        <stop offset="100%" stop-color="#fda4af" stop-opacity={isLight ? '0.72' : '0.92'} />
      </linearGradient>

      <!-- Filters (only on static/light elements for crisp 60fps rendering) -->
      <filter id="vcSoftGlow" x="-45%" y="-45%" width="190%" height="190%">
        <feGaussianBlur stdDeviation="4" result="blur" />
        <feMerge>
          <feMergeNode in="blur" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>

      <filter id="vcCenterGlow" x="-45%" y="-45%" width="190%" height="190%">
        <feGaussianBlur stdDeviation="7" result="blur" />
        <feMerge>
          <feMergeNode in="blur" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>

      <!-- Reusable curved pathways for motion pulses (7 featured nodes) -->
      <path id="vcPathTop" d="M220 170 Q220 116 220 54" />
      <path id="vcPathUR" d="M230 170 Q278 128 320 82" />
      <path id="vcPathRight" d="M232 178 Q302 170 366 160" />
      <path id="vcPathBR" d="M230 188 Q272 228 310 264" />
      <path id="vcPathBL" d="M210 188 Q176 238 138 286" />
      <path id="vcPathLeft" d="M208 180 Q140 178 74 170" />
      <path id="vcPathUL" d="M210 170 Q162 128 116 86" />
    </defs>

    <!-- 1. Atmospheric glow & faint concentric rings -->
    <ellipse cx="220" cy="180" rx="194" ry="164" fill="url(#vcOuterNebula)" />
    <ellipse cx="220" cy="180" rx="118" ry="104" fill="url(#vcHubAura)" class="vc-aura-breathe" />

    <circle cx="220" cy="180" r="76" stroke={isLight ? 'rgba(225,29,72,0.14)' : 'rgba(253,164,175,0.12)'} stroke-width="0.9" stroke-dasharray="3 6" class="vc-orbit-slow" />
    <circle cx="220" cy="180" r="130" stroke={isLight ? 'rgba(225,29,72,0.08)' : 'rgba(255,228,230,0.06)'} stroke-width="0.8" />

    <!-- Expanding center signal rings -->
    <circle cx="220" cy="180" r="34" stroke={isLight ? '#f43f5e' : '#fda4af'} stroke-width="1.2" opacity="0.5" class="vc-pulse-ring" />
    <circle cx="220" cy="180" r="34" stroke={isLight ? '#e11d48' : '#fb7185'} stroke-width="1" opacity="0.4" class="vc-pulse-ring vc-pulse-delay" />

    <!-- 2. Secondary faint spoke rays (sync-brighten when icon is active!) -->
    <g stroke-linecap="round">
      <line x1="220" y1="180" x2="178" y2="121" stroke={isLight ? '#e11d48' : '#fda4af'} class="vc-ray-sec {activeSet.has('aibot') ? 'is-lit' : ''}" />
      <line x1="220" y1="180" x2="278" y2="124" stroke={isLight ? '#e11d48' : '#fda4af'} class="vc-ray-sec {activeSet.has('wave1') ? 'is-lit' : ''}" />
      <line x1="220" y1="180" x2="366" y2="226" stroke={isLight ? '#e11d48' : '#fda4af'} class="vc-ray-sec {activeSet.has('instagram') ? 'is-lit' : ''}" />
      <line x1="220" y1="180" x2="226" y2="288" stroke={isLight ? '#e11d48' : '#fda4af'} class="vc-ray-sec {activeSet.has('desktop') ? 'is-lit' : ''}" />
      <line x1="220" y1="180" x2="163" y2="229" stroke={isLight ? '#e11d48' : '#fda4af'} class="vc-ray-sec {activeSet.has('wave2') ? 'is-lit' : ''}" />
    </g>

    <!-- 3. Primary curved glowing connection paths (smoothly brighten in sync with active spotlight!) -->
    <g fill="none" stroke-linecap="round">
      <use href="#vcPathTop" stroke="url(#vcRayTop)" class="vc-ray {activeSet.has('codex') ? 'is-lit' : ''}" />
      <use href="#vcPathUR" stroke="url(#vcRayUR)" class="vc-ray {activeSet.has('facebook') ? 'is-lit' : ''}" />
      <use href="#vcPathRight" stroke="url(#vcRayRight)" class="vc-ray {activeSet.has('mobile') ? 'is-lit' : ''}" />
      <use href="#vcPathBR" stroke="url(#vcRayBR)" class="vc-ray {activeSet.has('youtube') ? 'is-lit' : ''}" />
      <use href="#vcPathBL" stroke="url(#vcRayBL)" class="vc-ray {activeSet.has('laptop') ? 'is-lit' : ''}" />
      <use href="#vcPathLeft" stroke="url(#vcRayLeft)" class="vc-ray {activeSet.has('claude') ? 'is-lit' : ''}" />
      <use href="#vcPathUL" stroke="url(#vcRayUL)" class="vc-ray {activeSet.has('tiktok') ? 'is-lit' : ''}" />
    </g>

    <!-- 4. Traveling comet light pulses along primary pathways -->
    <g filter="url(#vcSoftGlow)">
      <circle r="2.7" fill="#ffffff">
        <animateMotion dur="3.4s" repeatCount="indefinite" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0.4 0 0.2 1">
          <mpath href="#vcPathTop" />
        </animateMotion>
      </circle>
      <circle r="2.5" fill="#bfdbfe">
        <animateMotion dur="3.9s" begin="1.1s" repeatCount="indefinite" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0.4 0 0.2 1">
          <mpath href="#vcPathUR" />
        </animateMotion>
      </circle>
      <circle r="2.7" fill="#ffe4e6">
        <animateMotion dur="4.1s" begin="0.8s" repeatCount="indefinite" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0.4 0 0.2 1">
          <mpath href="#vcPathRight" />
        </animateMotion>
      </circle>
      <circle r="2.5" fill="#fda4af">
        <animateMotion dur="3.6s" begin="1.9s" repeatCount="indefinite" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0.4 0 0.2 1">
          <mpath href="#vcPathBR" />
        </animateMotion>
      </circle>
      <circle r="2.7" fill="#e2e8f0">
        <animateMotion dur="4.3s" begin="0.4s" repeatCount="indefinite" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0.4 0 0.2 1">
          <mpath href="#vcPathBL" />
        </animateMotion>
      </circle>
      <circle r="2.7" fill="#fed7aa">
        <animateMotion dur="3.8s" begin="1.4s" repeatCount="indefinite" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0.4 0 0.2 1">
          <mpath href="#vcPathLeft" />
        </animateMotion>
      </circle>
      <circle r="2.5" fill="#fda4af">
        <animateMotion dur="4.0s" begin="2.3s" repeatCount="indefinite" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0.4 0 0.2 1">
          <mpath href="#vcPathUL" />
        </animateMotion>
      </circle>
    </g>

    <!-- 5. Twinkling starfield & '+' sparkles -->
    <g>
      {#each STARS as st}
        {#if st.kind === 'dot'}
          <circle
            cx={st.x}
            cy={st.y}
            r={st.s}
            fill={isLight ? '#f43f5e' : st.c}
            class="vc-twinkle"
            style="--vc-dur: {st.d}; --vc-delay: {st.dl};"
          />
        {:else}
          <g
            transform="translate({st.x}, {st.y})"
            stroke={isLight ? '#e11d48' : st.c}
            stroke-width="1.2"
            stroke-linecap="round"
            class="vc-twinkle"
            style="--vc-dur: {st.d}; --vc-delay: {st.dl};"
          >
            <line x1={-st.s} y1="0" x2={st.s} y2="0" />
            <line x1="0" y1={-st.s} x2="0" y2={st.s} />
          </g>
        {/if}
      {/each}
    </g>

    <!-- 6. Secondary Icons (explicit exact center transform-origin = zero wobble!) -->
    <!-- ONLY ONE AI Bot Face (center: 178, 121) -->
    <g class="vc-rand {activeSet.has('aibot') ? 'is-up' : ''}" style="transform-origin: 178px 121px;">
      <title>AI Voice Bot</title>
      <circle cx="178" cy="121" r="24" fill="url(#vcSpotHalo)" class="vc-halo" />
      <rect x="164" y="108" width="28" height="26" rx="8" fill={isLight ? '#ffe4e6' : '#881337'} stroke="rgba(255,228,230,0.52)" stroke-width="0.95" />
      <line x1="178" y1="104" x2="178" y2="108" stroke="#fda4af" stroke-width="1.5" stroke-linecap="round" />
      <circle cx="178" cy="103" r="1.5" fill="#fb7185" />
      <rect x="171.5" y="116" width="3.2" height="5" rx="1.6" fill={isLight ? '#881337' : '#fff1f2'} />
      <rect x="181.3" y="116" width="3.2" height="5" rx="1.6" fill={isLight ? '#881337' : '#fff1f2'} />
      <path d="M174 125.5 Q178 128.5 182 125.5" stroke={isLight ? '#e11d48' : '#fda4af'} stroke-width="1.6" stroke-linecap="round" fill="none" />
    </g>

    <!-- Instagram (center: 366, 226) -->
    <g class="vc-rand {activeSet.has('instagram') ? 'is-up' : ''}" style="transform-origin: 366px 226px;">
      <title>Instagram</title>
      <circle cx="366" cy="226" r="24" fill="url(#vcSpotHalo)" class="vc-halo" />
      <rect x="352" y="212" width="28" height="28" rx="8" fill={isLight ? '#fff1f2' : 'rgba(48,10,24,0.92)'} stroke="rgba(244,63,94,0.55)" stroke-width="0.95" />
      <rect x="359" y="219" width="14" height="14" rx="4" stroke={isLight ? '#e11d48' : '#fda4af'} stroke-width="1.5" fill="none" />
      <circle cx="366" cy="226" r="3.2" stroke={isLight ? '#be123c' : '#ffe4e6'} stroke-width="1.4" fill="none" />
      <circle cx="370" cy="222" r="1" fill="#fb7185" />
    </g>

    <!-- Mini Waveform Card #1 (center: 278, 124) -->
    <g class="vc-rand {activeSet.has('wave1') ? 'is-up' : ''}" style="transform-origin: 278px 124px;">
      <title>Live Audio Stream</title>
      <circle cx="278" cy="124" r="24" fill="url(#vcSpotHalo)" class="vc-halo" />
      <rect x="260" y="114" width="36" height="20" rx="6" fill={isLight ? 'rgba(255,241,242,0.95)' : 'rgba(26,6,13,0.94)'} stroke="rgba(251,113,133,0.52)" stroke-width="0.95" />
      <rect x="267" y="121" width="2" height="6" rx="1" fill="#f43f5e" class="vc-eq" style="animation-delay: 0.1s;" />
      <rect x="272" y="118" width="2" height="12" rx="1" fill="#fda4af" class="vc-eq" style="animation-delay: 0.35s;" />
      <rect x="277" y="116" width="2" height="16" rx="1" fill={isLight ? '#be123c' : '#ffe4e6'} class="vc-eq" style="animation-delay: 0.55s;" />
      <rect x="282" y="119" width="2" height="10" rx="1" fill="#fb7185" class="vc-eq" style="animation-delay: 0.75s;" />
      <rect x="287" y="121" width="2" height="6" rx="1" fill="#f43f5e" class="vc-eq" style="animation-delay: 1.0s;" />
    </g>

    <!-- Desktop Monitor (center: 226, 288) -->
    <g class="vc-rand {activeSet.has('desktop') ? 'is-up' : ''}" style="transform-origin: 226px 288px;">
      <title>Desktop Studio</title>
      <circle cx="226" cy="288" r="26" fill="url(#vcSpotHalo)" class="vc-halo" />
      <rect x="208" y="274" width="36" height="28" rx="8" fill={isLight ? 'rgba(255,255,255,0.96)' : 'rgba(34,9,18,0.92)'} stroke="rgba(253,164,175,0.5)" stroke-width="0.95" />
      <rect x="215" y="280" width="22" height="12.5" rx="2" stroke={isLight ? '#be123c' : '#ffe4e6'} stroke-width="1.4" fill={isLight ? '#ffe4e6' : '#4c0519'} />
      <line x1="226" y1="292.5" x2="226" y2="296" stroke="#fda4af" stroke-width="1.5" />
      <line x1="221" y1="296.5" x2="231" y2="296.5" stroke="#fda4af" stroke-width="1.5" stroke-linecap="round" />
    </g>

    <!-- Mini Waveform Card #2 (center: 163, 229) -->
    <g class="vc-rand {activeSet.has('wave2') ? 'is-up' : ''}" style="transform-origin: 163px 229px;">
      <title>Audio Sync</title>
      <circle cx="163" cy="229" r="22" fill="url(#vcSpotHalo)" class="vc-halo" />
      <rect x="148" y="220" width="30" height="18" rx="5.5" fill={isLight ? '#fff1f2' : 'rgba(136,19,55,0.52)'} stroke="rgba(255,228,230,0.38)" stroke-width="0.85" />
      <path d="M154 229 H158 L160 224 L163 234 L165 229 H172" stroke="#ffe4e6" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" fill="none" />
    </g>

    <!-- 7. SEVEN FEATURED GLOSSY HERO TILES (exact tile-center origins + smooth halo glow!) -->
    <!-- [1] TOP: OpenAI Codex (center: 220, 54) -->
    <g class="vc-rand {activeSet.has('codex') ? 'is-up' : ''}" style="transform-origin: 220px 54px;">
      <title>Codex</title>
      <circle cx="220" cy="54" r="36" fill="url(#vcSpotHalo)" class="vc-halo" />
      <rect x="198" y="32" width="44" height="44" rx="12.5" fill="url(#vcTileLight)" stroke="#ffffff" stroke-opacity="0.92" stroke-width="1" />
      <rect x="202" y="36" width="36" height="12" rx="6" fill="#ffffff" fill-opacity="0.45" />
      <path d="M210.5 48.5 L206.5 54 L210.5 59.5" stroke="#18181b" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" fill="none" />
      <path d="M229.5 48.5 L233.5 54 L229.5 59.5" stroke="#18181b" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" fill="none" />
      <path d="M222.5 46.5 L217.5 61.5" stroke="#e11d48" stroke-width="2.5" stroke-linecap="round" />
      <text x="220" y="88" text-anchor="middle" fill={isLight ? '#881337' : 'rgba(255,228,230,0.9)'} font-size="8.0" font-weight="700" letter-spacing="0.06em" font-family="ui-monospace, SFMono-Regular, monospace">CODEX</text>
    </g>

    <!-- [2] UPPER-RIGHT: Facebook (center: 320, 82) -->
    <g class="vc-rand {activeSet.has('facebook') ? 'is-up' : ''}" style="transform-origin: 320px 82px;">
      <title>Facebook</title>
      <circle cx="320" cy="82" r="36" fill="url(#vcSpotHalo)" class="vc-halo" />
      <rect x="298" y="60" width="44" height="44" rx="12.5" fill="url(#vcTileFacebook)" stroke="#ffffff" stroke-opacity="0.92" stroke-width="1" />
      <rect x="302" y="64" width="36" height="12" rx="6" fill="#ffffff" fill-opacity="0.48" />
      <path d="M323.5 94v-11h3.6l.6-4.2h-4.2v-2.7c0-1.2.4-2.1 2.1-2.1h2.2v-3.7c-.4-.1-1.7-.2-3.2-.2-3.2 0-5.4 1.9-5.4 5.5v3.2h-3.6V83h3.6v11h4.3z" fill="#1d4ed8" />
      <text x="320" y="116" text-anchor="middle" fill={isLight ? '#1e3a8a' : 'rgba(191,219,254,0.9)'} font-size="7.6" font-weight="700" letter-spacing="0.04em" font-family="ui-monospace, SFMono-Regular, monospace">FACEBOOK</text>
    </g>

    <!-- [3] RIGHT: Mobile (center: 366, 160) -->
    <g class="vc-rand {activeSet.has('mobile') ? 'is-up' : ''}" style="transform-origin: 366px 160px;">
      <title>Mobile</title>
      <circle cx="366" cy="160" r="36" fill="url(#vcSpotHalo)" class="vc-halo" />
      <rect x="344" y="138" width="44" height="44" rx="12.5" fill="url(#vcTileMobile)" stroke="#ffffff" stroke-opacity="0.92" stroke-width="1" />
      <rect x="348" y="142" width="36" height="12" rx="6" fill="#ffffff" fill-opacity="0.42" />
      <rect x="357" y="147" width="18" height="26" rx="4" stroke="#881337" stroke-width="2.1" fill="#ffffff" fill-opacity="0.72" />
      <rect x="363" y="150" width="6" height="1.5" rx="0.75" fill="#be123c" />
      <rect x="361" y="158" width="1.8" height="6" rx="0.9" fill="#f43f5e" class="vc-eq" style="animation-delay: 0s;" />
      <rect x="364.2" y="155" width="1.8" height="12" rx="0.9" fill="#be123c" class="vc-eq" style="animation-delay: 0.25s;" />
      <rect x="367.4" y="157" width="1.8" height="8" rx="0.9" fill="#fb7185" class="vc-eq" style="animation-delay: 0.5s;" />
      <rect x="370.4" y="159" width="1.6" height="4" rx="0.8" fill="#e11d48" class="vc-eq" style="animation-delay: 0.75s;" />
      <circle cx="366" cy="170" r="1.2" fill="#881337" />
      <text x="366" y="194" text-anchor="middle" fill={isLight ? '#9f1239' : 'rgba(255,228,230,0.9)'} font-size="8.0" font-weight="700" letter-spacing="0.06em" font-family="ui-monospace, SFMono-Regular, monospace">MOBILE</text>
    </g>

    <!-- [4] LOWER-RIGHT: YouTube (center: 310, 264) -->
    <g class="vc-rand {activeSet.has('youtube') ? 'is-up' : ''}" style="transform-origin: 310px 264px;">
      <title>YouTube</title>
      <circle cx="310" cy="264" r="36" fill="url(#vcSpotHalo)" class="vc-halo" />
      <rect x="288" y="242" width="44" height="44" rx="12.5" fill="url(#vcTileYoutube)" stroke="#ffffff" stroke-opacity="0.92" stroke-width="1" />
      <rect x="292" y="246" width="36" height="12" rx="6" fill="#ffffff" fill-opacity="0.42" />
      <rect x="297" y="255" width="26" height="18" rx="5.5" fill="#ef4444" />
      <polygon points="307.5,259.5 315.5,264 307.5,268.5" fill="#ffffff" />
      <text x="310" y="298" text-anchor="middle" fill={isLight ? '#9f1239' : 'rgba(255,228,230,0.9)'} font-size="7.8" font-weight="700" letter-spacing="0.05em" font-family="ui-monospace, SFMono-Regular, monospace">YOUTUBE</text>
    </g>

    <!-- [5] BOTTOM-LEFT: Laptop (center: 138, 286) -->
    <g class="vc-rand {activeSet.has('laptop') ? 'is-up' : ''}" style="transform-origin: 138px 286px;">
      <title>Laptop</title>
      <circle cx="138" cy="286" r="36" fill="url(#vcSpotHalo)" class="vc-halo" />
      <rect x="116" y="264" width="44" height="44" rx="12.5" fill="url(#vcTileLaptop)" stroke="#ffffff" stroke-opacity="0.92" stroke-width="1" />
      <rect x="120" y="268" width="36" height="12" rx="6" fill="#ffffff" fill-opacity="0.55" />
      <rect x="126" y="276" width="24" height="15" rx="2.6" stroke="#18181b" stroke-width="2" fill="#ffe4e6" />
      <rect x="131" y="281.5" width="2" height="5" rx="1" fill="#f43f5e" class="vc-eq" style="animation-delay: 0.1s;" />
      <rect x="135" y="279" width="2" height="10" rx="1" fill="#be123c" class="vc-eq" style="animation-delay: 0.35s;" />
      <rect x="139" y="280.5" width="2" height="7" rx="1" fill="#e11d48" class="vc-eq" style="animation-delay: 0.6s;" />
      <rect x="143" y="282" width="2" height="4" rx="1" fill="#fb7185" class="vc-eq" style="animation-delay: 0.85s;" />
      <path d="M123 294 H153" stroke="#18181b" stroke-width="2.6" stroke-linecap="round" />
      <text x="138" y="320" text-anchor="middle" fill={isLight ? '#334155' : 'rgba(226,232,240,0.92)'} font-size="8.0" font-weight="700" letter-spacing="0.06em" font-family="ui-monospace, SFMono-Regular, monospace">LAPTOP</text>
    </g>

    <!-- [6] LEFT: Claude (center: 74, 170) -->
    <g class="vc-rand {activeSet.has('claude') ? 'is-up' : ''}" style="transform-origin: 74px 170px;">
      <title>Claude</title>
      <circle cx="74" cy="170" r="36" fill="url(#vcSpotHalo)" class="vc-halo" />
      <rect x="52" y="148" width="44" height="44" rx="12.5" fill="url(#vcTileClaude)" stroke="#ffffff" stroke-opacity="0.92" stroke-width="1" />
      <rect x="56" y="152" width="36" height="12" rx="6" fill="#ffffff" fill-opacity="0.45" />
      <g transform="translate(74, 170)" stroke="#ea580c" stroke-width="2.6" stroke-linecap="round">
        <line x1="0" y1="-11" x2="0" y2="11" />
        <line x1="-11" y1="0" x2="11" y2="0" />
        <line x1="-7.8" y1="-7.8" x2="7.8" y2="7.8" />
        <line x1="-7.8" y1="7.8" x2="7.8" y2="-7.8" />
      </g>
      <circle cx="74" cy="170" r="2.8" fill="#c2410c" />
      <text x="74" y="204" text-anchor="middle" fill={isLight ? '#9a3412' : 'rgba(254,215,170,0.9)'} font-size="8.0" font-weight="700" letter-spacing="0.05em" font-family="ui-monospace, SFMono-Regular, monospace">CLAUDE</text>
    </g>

    <!-- [7] UPPER-LEFT: TikTok (center: 116, 86) -->
    <g class="vc-rand {activeSet.has('tiktok') ? 'is-up' : ''}" style="transform-origin: 116px 86px;">
      <title>TikTok</title>
      <circle cx="116" cy="86" r="36" fill="url(#vcSpotHalo)" class="vc-halo" />
      <rect x="94" y="64" width="44" height="44" rx="12.5" fill="url(#vcTileTikTok)" stroke="rgba(253,164,175,0.78)" stroke-width="1" />
      <rect x="98" y="68" width="36" height="12" rx="6" fill="#ffffff" fill-opacity="0.12" />
      <path d="M121.5 75.5v13.2a4.6 4.6 0 1 1-3.2-4.4v3.2a1.7 1.7 0 1 0 1.1 1.6v-13.6h2.1c.3 2 1.8 3.6 3.9 3.9v2.2c-1.5-.2-2.9-.9-3.9-1.9z" fill="#22d3ee" transform="translate(-1.2,-0.8)" opacity="0.85" />
      <path d="M121.5 75.5v13.2a4.6 4.6 0 1 1-3.2-4.4v3.2a1.7 1.7 0 1 0 1.1 1.6v-13.6h2.1c.3 2 1.8 3.6 3.9 3.9v2.2c-1.5-.2-2.9-.9-3.9-1.9z" fill="#fb7185" transform="translate(1.2,0.8)" opacity="0.85" />
      <path d="M121.5 75.5v13.2a4.6 4.6 0 1 1-3.2-4.4v3.2a1.7 1.7 0 1 0 1.1 1.6v-13.6h2.1c.3 2 1.8 3.6 3.9 3.9v2.2c-1.5-.2-2.9-.9-3.9-1.9z" fill="#ffffff" />
      <text x="116" y="120" text-anchor="middle" fill={isLight ? '#881337' : 'rgba(255,228,230,0.9)'} font-size="7.8" font-weight="700" letter-spacing="0.06em" font-family="ui-monospace, SFMono-Regular, monospace">TIKTOK</text>
    </g>

    <!-- 8. CENTER CHEAP VOICES LOGO ICON (focal hub) -->
    <g class="vc-center-hub" filter="url(#vcCenterGlow)">
      <rect
        x="189"
        y="149"
        width="62"
        height="62"
        rx="16"
        fill={isLight ? 'rgba(255,255,255,0.65)' : 'rgba(244,63,94,0.18)'}
        stroke={isLight ? 'rgba(225,29,72,0.35)' : 'rgba(255,228,230,0.45)'}
        stroke-width="1.2"
      />
      <image
        href="/logo-icon.svg"
        x="193"
        y="153"
        width="54"
        height="54"
        preserveAspectRatio="xMidYMid meet"
      />
    </g>
  </svg>
</div>

<style>
  .voice-constellation {
    max-width: 440px;
  }

  .vc-svg {
    filter: drop-shadow(0 10px 28px rgba(225, 29, 72, 0.16));
    transition: filter 0.45s ease;
  }
  .voice-constellation:hover .vc-svg {
    filter: drop-shadow(0 14px 36px rgba(244, 63, 94, 0.28));
  }

  .vc-aura-breathe {
    transform-origin: 220px 180px;
    animation: vcAuraBreathe 5.2s ease-in-out infinite;
  }
  @keyframes vcAuraBreathe {
    0%, 100% { transform: scale(0.95); opacity: 0.85; }
    50% { transform: scale(1.06); opacity: 1; }
  }

  .vc-orbit-slow {
    transform-origin: 220px 180px;
    animation: vcSpinSlow 42s linear infinite;
  }
  @keyframes vcSpinSlow {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }

  .vc-pulse-ring {
    transform-origin: 220px 180px;
    animation: vcRingExpand 3.4s ease-out infinite;
  }
  .vc-pulse-delay {
    animation-delay: 1.7s;
  }
  @keyframes vcRingExpand {
    0% { transform: scale(0.75); opacity: 0.55; }
    100% { transform: scale(2.65); opacity: 0; }
  }

  .vc-center-hub {
    transform-origin: 220px 180px;
    animation: vcCenterFloat 4.8s ease-in-out infinite;
  }
  @keyframes vcCenterFloat {
    0%, 100% { transform: translateY(0) scale(1); }
    50% { transform: translateY(-2.5px) scale(1.03); }
  }

  /* Synchronized silky glowing connection rays */
  .vc-ray {
    stroke-width: 1.2;
    opacity: 0.34;
    transition: opacity 0.8s cubic-bezier(0.4, 0, 0.2, 1), stroke-width 0.8s cubic-bezier(0.4, 0, 0.2, 1);
  }
  .vc-ray.is-lit {
    stroke-width: 2.2;
    opacity: 0.94;
  }

  .vc-ray-sec {
    stroke-width: 0.75;
    opacity: 0.14;
    transition: opacity 0.8s cubic-bezier(0.4, 0, 0.2, 1), stroke-width 0.8s cubic-bezier(0.4, 0, 0.2, 1);
  }
  .vc-ray-sec.is-lit {
    stroke-width: 1.6;
    opacity: 0.74;
  }

  /* Velvet-smooth overlapping glide: icons swell up & recede one by one with zero harsh beats */
  .vc-rand {
    transform: scale(0.88);
    opacity: 0.56;
    transition:
      transform 0.85s cubic-bezier(0.4, 0, 0.2, 1),
      opacity 0.85s cubic-bezier(0.4, 0, 0.2, 1);
  }
  .vc-rand.is-up {
    transform: scale(1.16);
    opacity: 1;
  }

  /* Radial spotlight halo glides smoothly behind active icon */
  .vc-halo {
    opacity: 0;
    transition: opacity 0.85s cubic-bezier(0.4, 0, 0.2, 1);
    pointer-events: none;
  }
  .vc-rand.is-up .vc-halo {
    opacity: 1;
  }

  .vc-eq {
    transform-box: fill-box;
    transform-origin: center;
    animation: vcEqBounce 1.15s ease-in-out infinite alternate;
  }
  @keyframes vcEqBounce {
    0% { transform: scaleY(0.38); }
    100% { transform: scaleY(1); }
  }

  .vc-twinkle {
    transform-box: fill-box;
    transform-origin: center;
    animation: vcTwinkle var(--vc-dur, 3s) ease-in-out infinite;
    animation-delay: var(--vc-delay, 0s);
  }
  @keyframes vcTwinkle {
    0%, 100% { opacity: 0.25; transform: scale(0.8); }
    50% { opacity: 0.95; transform: scale(1.15); }
  }

  @media (prefers-reduced-motion: reduce) {
    .vc-aura-breathe,
    .vc-orbit-slow,
    .vc-pulse-ring,
    .vc-center-hub,
    .vc-eq,
    .vc-twinkle {
      animation: none;
    }
    .vc-rand,
    .vc-ray,
    .vc-ray-sec,
    .vc-halo {
      transition: none;
    }
    .vc-rand {
      transform: scale(1);
      opacity: 1;
    }
  }
</style>
