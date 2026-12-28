<script lang="ts">
  let {
    theme = 'dark',
  }: {
    theme?: 'dark' | 'light'
  } = $props()

  const isLight = $derived(theme === 'light')

  // Equalizer bars filling the clipped "25K+" letterforms.
  // Heights are tuned so the waveform creates stepped cutouts across 2, 5, K, and +
  // while leaving crisp hollow outlines above shorter peaks.
  const BAR_COUNT = 48
  const BAR_START_X = 2
  const BAR_STEP = 9.0
  const BAR_WIDTH = 5.4
  const BASELINE_Y = 156
  const MAX_BAR_H = 140

  const HEIGHT_PROFILE = [
    // "2"
    0.92, 0.90, 0.86, 0.72, 0.54, 0.42, 0.48, 0.68, 0.86, 0.92, 0.88,
    // "5"
    0.34, 0.82, 0.74, 0.60, 0.56, 0.62, 0.68, 0.74, 0.84, 0.78, 0.62,
    // "K"
    0.96, 0.96, 0.92, 0.72, 0.50, 0.40, 0.62, 0.84, 0.94, 0.78, 0.56, 0.40,
    // gap
    0.0, 0.0,
    // "+"
    0.66, 0.66, 0.66, 0.90, 0.82, 0.74, 0.66, 0.66, 0.66, 0.66, 0.60, 0.54,
  ]

  const BARS = Array.from({ length: BAR_COUNT }, (_, i) => {
    const ratio = HEIGHT_PROFILE[i] ?? 0
    const waveOffset = Math.sin(i * 0.75) * 0.04
    const finalRatio = ratio > 0 ? Math.max(0.24, Math.min(1, ratio + waveOffset)) : 0
    const h = Math.round(finalRatio * MAX_BAR_H)
    // Negative delay aligns the initial frame so the glowing sweep sits on the left arm of "+"
    // and sweeps continuously left-to-right across 2 -> 5 -> K -> +.
    const sweepDuration = 5.4
    const peakOffset = 0.71 * sweepDuration
    const sweepDelay = (i - 37) * (sweepDuration / BAR_COUNT) - peakOffset
    return {
      i,
      x: BAR_START_X + i * BAR_STEP,
      y: BASELINE_Y - h,
      h,
      pulseDelay: -((i * 0.14) % 2.4),
      pulseDuration: 1.55 + (i % 5) * 0.22,
      sweepDelay: Number(sweepDelay.toFixed(3)),
      sweepDuration,
    }
  }).filter((b) => b.h > 0)
</script>

<div
  class="vc-banner relative z-10 mx-auto mb-8 flex w-full max-w-[1460px] flex-col items-start gap-5 sm:mb-12 sm:gap-8 lg:mb-14 lg:flex-row lg:items-center lg:justify-between lg:gap-10 xl:gap-14 {isLight ? 'vc-light' : ''}"
>
  <!-- Left: Outlined "25K+" filled with animated waveform equalizer bars -->
  <div class="relative w-full max-w-[300px] shrink-0 sm:max-w-[400px] md:max-w-[440px] lg:w-[44%] lg:max-w-[480px]">
    <svg
      class="vc-svg block h-auto w-full"
      viewBox="0 -6 448 174"
      preserveAspectRatio="xMinYMid meet"
      role="img"
      aria-label="25K+ voices"
    >
      <defs>
        <clipPath id="vc-text-clip">
          <text
            x="2"
            y="148"
            font-family="'Inter', system-ui, -apple-system, sans-serif"
            font-size="172"
            font-weight="800"
            letter-spacing="-6"
          >25K<tspan dx="-2" dy="-10" font-size="144">+</tspan></text>
        </clipPath>

        <filter id="vc-bar-glow" x="-60%" y="-20%" width="220%" height="140%">
          <feGaussianBlur stdDeviation="3.5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      <!-- Subtle hollow glyph backdrop so the outlines stay readable over felt texture -->
      <text
        x="2"
        y="148"
        font-family="'Inter', system-ui, -apple-system, sans-serif"
        font-size="172"
        font-weight="800"
        letter-spacing="-6"
        class="vc-glyph-bg"
      >25K<tspan dx="-2" dy="-10" font-size="144">+</tspan></text>

      <!-- Animated vertical equalizer bars clipped strictly inside "25K+" -->
      <g clip-path="url(#vc-text-clip)">
        {#each BARS as bar (bar.i)}
          <rect
            class="vc-bar"
            x={bar.x}
            y={bar.y}
            width={BAR_WIDTH}
            height={bar.h}
            rx="0.6"
            style="
              animation-delay: {bar.pulseDelay}s, {bar.sweepDelay}s;
              animation-duration: {bar.pulseDuration}s, {bar.sweepDuration}s;
            "
          />
        {/each}
      </g>

      <!-- Razor-sharp hollow outline rendered on top of the bars -->
      <text
        x="2"
        y="148"
        font-family="'Inter', system-ui, -apple-system, sans-serif"
        font-size="172"
        font-weight="800"
        letter-spacing="-6"
        fill="none"
        class="vc-glyph-outline"
      >25K<tspan dx="-2" dy="-10" font-size="144">+</tspan></text>
    </svg>
  </div>

  <!-- Right: Copy block matching reference layout & our theme typography -->
  <div class="w-full max-w-2xl min-w-0 flex-1">
    <h3
      class="text-2xl font-extrabold leading-[1.1] tracking-[-0.03em] sm:text-4xl lg:text-[42px] xl:text-[48px] {isLight
        ? 'text-zinc-900'
        : 'text-white'}"
    >
      A voice for every<br />video you make
    </h3>
    <p
      class="mt-3 max-w-[560px] text-sm leading-relaxed sm:mt-3.5 sm:text-[15px] {isLight
        ? 'text-zinc-600'
        : 'text-zinc-400'}"
    >
      Narrators, news anchors, trailer voices, ad reads and cartoon characters.
      Every ElevenLabs v3 and v2 voice plus MiniMax, all in one library.
    </p>
  </div>
</div>

<style>
  .vc-glyph-bg {
    fill: rgba(18, 7, 12, 0.55);
  }
  .vc-light .vc-glyph-bg {
    fill: rgba(255, 241, 242, 0.72);
  }

  .vc-glyph-outline {
    stroke: rgba(253, 164, 175, 0.34);
    stroke-width: 1.4;
    stroke-linejoin: round;
  }
  .vc-light .vc-glyph-outline {
    stroke: rgba(190, 18, 60, 0.44);
    stroke-width: 1.45;
  }

  .vc-bar {
    fill: rgba(244, 114, 152, 0.62);
    transform-box: fill-box;
    transform-origin: center bottom;
    animation-name: vcBarPulse, vcBarSweepDark;
    animation-timing-function: ease-in-out, ease-in-out;
    animation-iteration-count: infinite, infinite;
    will-change: transform, fill;
  }

  .vc-light .vc-bar {
    fill: rgba(190, 18, 60, 0.46);
    animation-name: vcBarPulse, vcBarSweepLight;
  }

  @keyframes vcBarPulse {
    0%, 100% {
      transform: scaleY(0.74);
    }
    50% {
      transform: scaleY(1.06);
    }
  }

  /* Travelling 3-4 bar active accent sweep matching our Crimson Obsidian theme */
  @keyframes vcBarSweepDark {
    0%, 62%, 82%, 100% {
      fill: rgba(244, 114, 152, 0.58);
      filter: none;
    }
    68%, 74% {
      fill: #fb7185;
      filter: url(#vc-bar-glow);
    }
  }

  /* Travelling active accent sweep for Pearl Rose light theme */
  @keyframes vcBarSweepLight {
    0%, 62%, 82%, 100% {
      fill: rgba(190, 18, 60, 0.44);
      filter: none;
    }
    68%, 74% {
      fill: #e11d48;
      filter: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .vc-bar {
      animation: none;
    }
  }
</style>
