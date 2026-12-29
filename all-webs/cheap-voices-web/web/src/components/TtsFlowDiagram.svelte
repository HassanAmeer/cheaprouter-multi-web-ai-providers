<script lang="ts">
  let { theme = 'dark' }: { theme?: 'dark' | 'light' } = $props()

  const isLight = $derived(theme === 'light')
</script>

<div
  class="tts-flow-diagram mx-auto w-full select-none"
  aria-label="Top-to-bottom flow connecting vertical audio waves to API hub, Connect With Your Apps, and Website, Laptop, Mobile, and AI Bot"
>
  <svg
    viewBox="0 0 380 282"
    class="block h-auto w-full overflow-visible"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    role="img"
    aria-label="Top to bottom flow diagram: vertical audio waves to API to Connect With Your Apps to Website, Laptop, Mobile, and AI Bot"
  >
    <defs>
      <filter id="tfdDotGlow" x="-120%" y="-120%" width="340%" height="340%">
        <feGaussianBlur stdDeviation="2.5" result="blur" />
        <feMerge>
          <feMergeNode in="blur" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>

      <radialGradient id="tfdApiAura" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#f43f5e" stop-opacity={isLight ? '0.16' : '0.24'} />
        <stop offset="65%" stop-color="#be123c" stop-opacity={isLight ? '0.04' : '0.07'} />
        <stop offset="100%" stop-color="#150409" stop-opacity="0" />
      </radialGradient>

      <!-- Strictly top -> bottom: Waves -> API -> Connect With Your Apps -> 4 destinations -->
      <path id="tfdApiToPill" d="M190 112 L190 138" />

      <path id="tfdBranch1" d="M190 172 C190 194, 48 184, 48 214" />
      <path id="tfdBranch2" d="M190 172 C190 192, 142 186, 142 214" />
      <path id="tfdBranch3" d="M190 172 C190 192, 238 186, 238 214" />
      <path id="tfdBranch4" d="M190 172 C190 194, 332 184, 332 214" />
    </defs>

    <!-- Soft ambient aura behind API node -->
    <circle cx="190" cy="84" r="50" fill="url(#tfdApiAura)" />

    <!-- Dashed vertical flow connectors -->
    <g
      stroke={isLight ? 'rgba(190,18,60,0.42)' : 'rgba(251,113,133,0.46)'}
      stroke-width="1.3"
      stroke-dasharray="4 5"
      stroke-linecap="round"
      fill="none"
    >
      <use href="#tfdApiToPill" class="tfd-dash-flow" />
      <use href="#tfdBranch1" class="tfd-dash-branch" />
      <use href="#tfdBranch2" class="tfd-dash-branch" />
      <use href="#tfdBranch3" class="tfd-dash-branch" />
      <use href="#tfdBranch4" class="tfd-dash-branch" />
    </g>

    <!-- Traveling signal dots moving top -> bottom smoothly -->
    <g filter="url(#tfdDotGlow)">
      <!-- API -> Connect With Your Apps -->
      <circle r="2.8" fill={isLight ? '#be123c' : '#ffffff'}>
        <animateMotion dur="1.3s" repeatCount="indefinite" keyPoints="0;1" keyTimes="0;1" calcMode="linear">
          <mpath href="#tfdApiToPill" />
        </animateMotion>
      </circle>

      <!-- Connect With Your Apps -> Website, Laptop, Mobile, AI Bot -->
      <circle r="2.5" fill="#fb7185">
        <animateMotion dur="2.0s" begin="0.1s" repeatCount="indefinite" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0.35 0 0.25 1">
          <mpath href="#tfdBranch1" />
        </animateMotion>
      </circle>
      <circle r="2.5" fill={isLight ? '#be123c' : '#ffffff'}>
        <animateMotion dur="2.0s" begin="0.6s" repeatCount="indefinite" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0.35 0 0.25 1">
          <mpath href="#tfdBranch2" />
        </animateMotion>
      </circle>
      <circle r="2.5" fill="#fb7185">
        <animateMotion dur="2.0s" begin="1.1s" repeatCount="indefinite" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0.35 0 0.25 1">
          <mpath href="#tfdBranch3" />
        </animateMotion>
      </circle>
      <circle r="2.5" fill={isLight ? '#be123c' : '#ffffff'}>
        <animateMotion dur="2.0s" begin="1.6s" repeatCount="indefinite" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines="0.35 0 0.25 1">
          <mpath href="#tfdBranch4" />
        </animateMotion>
      </circle>
    </g>

    <!-- ══════════ ROW 1 (COMPACT): VERTICAL ANIMATED WAVES (tucked inside bottom of upper constellation) ══════════ -->
    <g aria-hidden="true">
      <rect x="183" y="4"  width="14" height="3" rx="1.5" fill={isLight ? '#fda4af' : '#ffe4e6'} class="tfd-vbar" style="animation-delay: 0.00s;" />
      <rect x="176" y="12" width="28" height="3" rx="1.5" fill="#fb7185" class="tfd-vbar" style="animation-delay: 0.14s;" />
      <rect x="170" y="20" width="40" height="3" rx="1.5" fill={isLight ? '#be123c' : '#ffffff'} class="tfd-vbar" style="animation-delay: 0.28s;" />
      <rect x="177" y="28" width="26" height="3" rx="1.5" fill="#f43f5e" class="tfd-vbar" style="animation-delay: 0.42s;" />
      <rect x="182" y="36" width="16" height="3" rx="1.5" fill={isLight ? '#fda4af' : '#fb7185'} class="tfd-vbar" style="animation-delay: 0.56s;" />
      <circle cx="190" cy="48" r="2.3" fill={isLight ? '#e11d48' : '#fb7185'} filter="url(#tfdDotGlow)" />
    </g>

    <!-- ══════════ ROW 2 (MOVED UP): API CIRCLE HUB WITH ROTATING DASHED ORBIT ══════════ -->
    <g>
      <circle
        cx="190"
        cy="84"
        r="38"
        stroke={isLight ? 'rgba(225,29,72,0.28)' : 'rgba(251,113,133,0.34)'}
        stroke-width="1"
        stroke-dasharray="5 6"
        class="tfd-orbit"
      />
      <circle
        cx="190"
        cy="84"
        r="29"
        stroke="#fb7185"
        stroke-width="1.1"
        class="tfd-pulse"
      />
      <circle
        cx="190"
        cy="84"
        r="28"
        fill={isLight ? '#ffffff' : 'rgba(18,4,9,0.96)'}
        stroke={isLight ? '#e11d48' : '#fb7185'}
        stroke-width="1.55"
      />
      <text
        x="190"
        y="88.5"
        text-anchor="middle"
        fill={isLight ? '#881337' : '#ffffff'}
        font-size="12"
        font-weight="700"
        letter-spacing="0.16em"
        font-family="ui-monospace, SFMono-Regular, Menlo, monospace"
      >API</text>
    </g>

    <!-- ══════════ ROW 3 (BELOW API): CONNECT WITH YOUR APPS PILL ══════════ -->
    <g>
      <rect
        x="76"
        y="138"
        width="228"
        height="34"
        rx="17"
        fill={isLight ? '#ffffff' : 'rgba(20,5,10,0.94)'}
        stroke={isLight ? 'rgba(225,29,72,0.52)' : 'rgba(251,113,133,0.58)'}
        stroke-width="1.3"
      />
      <text
        x="190"
        y="159"
        text-anchor="middle"
        fill={isLight ? '#881337' : '#fff1f2'}
        font-size="10.2"
        font-weight="700"
        letter-spacing="0.14em"
        font-family="ui-monospace, SFMono-Regular, Menlo, monospace"
      >CONNECT WITH YOUR APPS</text>
    </g>

    <!-- Junction dot right below pill where the 4 branches fan out -->
    <circle cx="190" cy="172" r="2.6" fill={isLight ? '#e11d48' : '#fb7185'} filter="url(#tfdDotGlow)" />

    <!-- ══════════ ROW 4 (BOTTOM): 4 CRISP PROFESSIONAL LINE-ICON CARDS ══════════ -->
    <!-- [1] WEBSITE -->
    <g class="tfd-node" style="animation-delay: 0.1s;">
      <rect
        x="24"
        y="214"
        width="46"
        height="46"
        rx="12.5"
        fill={isLight ? '#ffffff' : 'rgba(20,5,10,0.92)'}
        stroke={isLight ? 'rgba(225,29,72,0.48)' : 'rgba(251,113,133,0.52)'}
        stroke-width="1.25"
      />
      <g stroke={isLight ? '#881337' : '#fff1f2'} stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="none">
        <rect x="35.5" y="227.5" width="23" height="18.5" rx="2.5" />
        <line x1="35.5" y1="233.5" x2="58.5" y2="233.5" />
        <circle cx="39" cy="230.5" r="0.7" fill={isLight ? '#e11d48' : '#fb7185'} stroke="none" />
        <circle cx="42" cy="230.5" r="0.7" fill={isLight ? '#e11d48' : '#fb7185'} stroke="none" />
        <line x1="40.5" y1="238" x2="49" y2="238" stroke="#fb7185" />
        <line x1="40.5" y1="242" x2="54" y2="242" />
      </g>
      <text x="47" y="274" text-anchor="middle" fill={isLight ? '#3f3f46' : 'rgba(255,241,242,0.88)'} font-size="8.4" font-weight="600" letter-spacing="0.14em" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">WEBSITE</text>
    </g>

    <!-- [2] LAPTOP -->
    <g class="tfd-node" style="animation-delay: 0.6s;">
      <rect
        x="119"
        y="214"
        width="46"
        height="46"
        rx="12.5"
        fill={isLight ? '#ffffff' : 'rgba(20,5,10,0.92)'}
        stroke={isLight ? 'rgba(225,29,72,0.48)' : 'rgba(251,113,133,0.52)'}
        stroke-width="1.25"
      />
      <g stroke={isLight ? '#881337' : '#fff1f2'} stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="none">
        <rect x="131" y="228.5" width="22" height="14" rx="2" />
        <line x1="135.5" y1="233.5" x2="143" y2="233.5" stroke="#fb7185" />
        <line x1="135.5" y1="237.5" x2="148.5" y2="237.5" />
        <path d="M128 245.5 H156" stroke-width="1.7" />
      </g>
      <text x="142" y="274" text-anchor="middle" fill={isLight ? '#3f3f46' : 'rgba(255,241,242,0.88)'} font-size="8.4" font-weight="600" letter-spacing="0.14em" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">LAPTOP</text>
    </g>

    <!-- [3] MOBILE -->
    <g class="tfd-node" style="animation-delay: 1.1s;">
      <rect
        x="215"
        y="214"
        width="46"
        height="46"
        rx="12.5"
        fill={isLight ? '#ffffff' : 'rgba(20,5,10,0.92)'}
        stroke={isLight ? 'rgba(225,29,72,0.48)' : 'rgba(251,113,133,0.52)'}
        stroke-width="1.25"
      />
      <g stroke={isLight ? '#881337' : '#fff1f2'} stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="none">
        <rect x="230.5" y="225.5" width="15" height="23" rx="2.8" />
        <line x1="235.5" y1="236" x2="235.5" y2="238" stroke="#fb7185" />
        <line x1="238" y1="233" x2="238" y2="241" stroke="#fb7185" />
        <line x1="240.5" y1="235.5" x2="240.5" y2="238.5" stroke="#fb7185" />
        <line x1="236" y1="245" x2="240" y2="245" />
      </g>
      <text x="238" y="274" text-anchor="middle" fill={isLight ? '#3f3f46' : 'rgba(255,241,242,0.88)'} font-size="8.4" font-weight="600" letter-spacing="0.14em" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">MOBILE</text>
    </g>

    <!-- [4] AI BOT -->
    <g class="tfd-node" style="animation-delay: 1.6s;">
      <rect
        x="309"
        y="214"
        width="46"
        height="46"
        rx="12.5"
        fill={isLight ? '#ffffff' : 'rgba(20,5,10,0.92)'}
        stroke={isLight ? 'rgba(225,29,72,0.48)' : 'rgba(251,113,133,0.52)'}
        stroke-width="1.25"
      />
      <g stroke={isLight ? '#881337' : '#fff1f2'} stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="none">
        <line x1="332" y1="226" x2="332" y2="230" />
        <circle cx="332" cy="225.2" r="1.2" fill={isLight ? '#e11d48' : '#fb7185'} stroke="none" />
        <rect x="322.5" y="230" width="19" height="15" rx="4" />
        <line x1="319.5" y1="237.5" x2="322.5" y2="237.5" />
        <line x1="341.5" y1="237.5" x2="344.5" y2="237.5" />
        <circle cx="328" cy="236" r="1.4" fill={isLight ? '#e11d48' : '#fb7185'} stroke="none" />
        <circle cx="336" cy="236" r="1.4" fill={isLight ? '#e11d48' : '#fb7185'} stroke="none" />
        <line x1="328.5" y1="241" x2="335.5" y2="241" />
      </g>
      <text x="332" y="274" text-anchor="middle" fill={isLight ? '#3f3f46' : 'rgba(255,241,242,0.88)'} font-size="8.4" font-weight="600" letter-spacing="0.14em" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">AI BOT</text>
    </g>
  </svg>
</div>

<style>
  .tfd-dash-flow {
    animation: tfdDashMove 1.1s linear infinite;
  }
  .tfd-dash-branch {
    animation: tfdDashMove 1.5s linear infinite;
  }
  @keyframes tfdDashMove {
    from { stroke-dashoffset: 18; }
    to { stroke-dashoffset: 0; }
  }

  .tfd-vbar {
    transform-box: fill-box;
    transform-origin: center;
    animation: tfdVWave 1.1s ease-in-out infinite alternate;
  }
  @keyframes tfdVWave {
    0% { transform: scaleX(0.35); opacity: 0.55; }
    100% { transform: scaleX(1.06); opacity: 1; }
  }

  .tfd-orbit {
    transform-origin: 190px 84px;
    animation: tfdSpin 24s linear infinite;
  }
  @keyframes tfdSpin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }

  .tfd-pulse {
    transform-origin: 190px 84px;
    animation: tfdPulse 2.8s ease-out infinite;
  }
  @keyframes tfdPulse {
    0% { transform: scale(1); opacity: 0.52; }
    100% { transform: scale(1.4); opacity: 0; }
  }

  .tfd-node {
    animation: tfdNodePing 2.0s ease-in-out infinite;
  }
  @keyframes tfdNodePing {
    0%, 72%, 100% { opacity: 0.86; }
    88% { opacity: 1; }
  }

  @media (prefers-reduced-motion: reduce) {
    .tfd-dash-flow,
    .tfd-dash-branch,
    .tfd-vbar,
    .tfd-orbit,
    .tfd-pulse,
    .tfd-node {
      animation: none;
    }
  }
</style>
