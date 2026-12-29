<script lang="ts">
  import { onMount } from 'svelte'

  let { theme = 'dark' }: { theme?: 'dark' | 'light' } = $props()

  let containerEl: HTMLDivElement | undefined = $state()
  let canvasEl: HTMLCanvasElement | undefined = $state()

  let currentTheme = $state<'dark' | 'light'>('dark')
  $effect(() => {
    currentTheme = theme
  })

  // Smooth mouse parallax offsets (px)
  let px = $state(0)
  let py = $state(0)
  let targetPx = 0
  let targetPy = 0

  function handlePointerMove(e: PointerEvent) {
    if (!containerEl) return
    const rect = containerEl.getBoundingClientRect()
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1 // [-1..1]
    const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1
    targetPx = nx
    targetPy = ny
  }

  function handlePointerLeave() {
    targetPx = 0
    targetPy = 0
  }

  type RibbonSpec = {
    side: -1 | 1
    y1: number
    y2: number
    y3: number
    freq: number
    phase: number
    speed: number
    spread: number
    strands: number
    isAmbient?: boolean
    // 100% pure site theme palette: Crimson / Ruby / Rose / Burgundy / Pearl-Platinum
    darkColors: [string, string, string]
    lightColors: [string, string, string]
    glowDark: string
    glowLight: string
    cometSpeed: number
    cometOffset: number
  }

  const RIBBONS: RibbonSpec[] = [
    // Subtle deep background silk veils for extra depth & softness
    {
      side: -1,
      y1: -0.68,
      y2: -0.34,
      y3: -0.58,
      freq: 1.7,
      phase: 1.1,
      speed: 0.42,
      spread: 0.22,
      strands: 16,
      isAmbient: true,
      darkColors: ['rgba(190,18,60,0.55)', 'rgba(136,19,55,0.45)', 'rgba(76,5,25,0.22)'],
      lightColors: ['rgba(244,63,94,0.24)', 'rgba(251,113,133,0.18)', 'rgba(254,205,211,0.12)'],
      glowDark: 'rgba(136, 19, 55, 0.14)',
      glowLight: 'rgba(244, 63, 94, 0.05)',
      cometSpeed: 0,
      cometOffset: 0,
    },
    {
      side: 1,
      y1: 0.62,
      y2: 0.28,
      y3: 0.54,
      freq: 1.8,
      phase: 3.6,
      speed: 0.40,
      spread: 0.22,
      strands: 16,
      isAmbient: true,
      darkColors: ['rgba(244,63,94,0.48)', 'rgba(159,18,57,0.40)', 'rgba(76,5,25,0.20)'],
      lightColors: ['rgba(225,29,72,0.20)', 'rgba(253,164,175,0.16)', 'rgba(254,205,211,0.10)'],
      glowDark: 'rgba(159, 18, 57, 0.14)',
      glowLight: 'rgba(225, 29, 72, 0.05)',
      cometSpeed: 0,
      cometOffset: 0,
    },
    // Left Main Silk Ribbons (Voices -> Core Orb)
    {
      side: -1,
      y1: -0.46,
      y2: -0.66,
      y3: -0.18,
      freq: 2.35,
      phase: 0.4,
      speed: 0.72,
      spread: 0.175,
      strands: 34,
      darkColors: ['#fff1f2', '#fb7185', '#9f1239'],
      lightColors: ['#f43f5e', '#e11d48', '#881337'],
      glowDark: 'rgba(244, 63, 94, 0.30)',
      glowLight: 'rgba(244, 63, 94, 0.14)',
      cometSpeed: 0.22,
      cometOffset: 0.06,
    },
    {
      side: -1,
      y1: -0.06,
      y2: 0.24,
      y3: -0.40,
      freq: 2.75,
      phase: 2.1,
      speed: 0.84,
      spread: 0.155,
      strands: 32,
      darkColors: ['#ffffff', '#fda4af', '#be123c'],
      lightColors: ['#fb7185', '#be123c', '#9f1239'],
      glowDark: 'rgba(225, 29, 72, 0.34)',
      glowLight: 'rgba(225, 29, 72, 0.12)',
      cometSpeed: 0.19,
      cometOffset: 0.44,
    },
    {
      side: -1,
      y1: 0.38,
      y2: 0.62,
      y3: 0.16,
      freq: 2.05,
      phase: 4.0,
      speed: 0.64,
      spread: 0.165,
      strands: 32,
      darkColors: ['#fecdd3', '#f43f5e', '#881337'],
      lightColors: ['#fda4af', '#e11d48', '#9f1239'],
      glowDark: 'rgba(190, 18, 60, 0.30)',
      glowLight: 'rgba(190, 18, 60, 0.11)',
      cometSpeed: 0.25,
      cometOffset: 0.78,
    },
    // Right Main Silk Ribbons (Core Orb -> AI & APIs)
    {
      side: 1,
      y1: -0.34,
      y2: -0.72,
      y3: -0.22,
      freq: 2.15,
      phase: 1.3,
      speed: 0.74,
      spread: 0.175,
      strands: 34,
      darkColors: ['#ffe4e6', '#f43f5e', '#881337'],
      lightColors: ['#e11d48', '#be123c', '#881337'],
      glowDark: 'rgba(244, 63, 94, 0.28)',
      glowLight: 'rgba(225, 29, 72, 0.12)',
      cometSpeed: 0.21,
      cometOffset: 0.20,
    },
    {
      side: 1,
      y1: -0.02,
      y2: 0.34,
      y3: -0.24,
      freq: 2.7,
      phase: 3.3,
      speed: 0.86,
      spread: 0.16,
      strands: 32,
      darkColors: ['#ffffff', '#e4e4e7', '#fb7185'],
      lightColors: ['#9f1239', '#71717a', '#be123c'],
      glowDark: 'rgba(255, 228, 230, 0.24)',
      glowLight: 'rgba(159, 18, 57, 0.10)',
      cometSpeed: 0.24,
      cometOffset: 0.58,
    },
    {
      side: 1,
      y1: 0.36,
      y2: 0.62,
      y3: 0.24,
      freq: 2.25,
      phase: 5.0,
      speed: 0.68,
      spread: 0.165,
      strands: 32,
      darkColors: ['#fda4af', '#be123c', '#52525b'],
      lightColors: ['#be123c', '#9f1239', '#52525b'],
      glowDark: 'rgba(190, 18, 60, 0.26)',
      glowLight: 'rgba(136, 19, 55, 0.10)',
      cometSpeed: 0.18,
      cometOffset: 0.86,
    },
  ]

  type DustParticle = {
    x: number
    y: number
    r: number
    vx: number
    vy: number
    twinkleFreq: number
    twinklePhase: number
    alpha: number
    isBokeh: boolean
    tint: number
  }

  const EQ_BARS = [
    { x: 18, baseH: 14, delay: '0s', dur: '1.10s' },
    { x: 26, baseH: 30, delay: '0.16s', dur: '0.92s' },
    { x: 34, baseH: 20, delay: '0.32s', dur: '1.22s' },
    { x: 42, baseH: 44, delay: '0.08s', dur: '1.02s' },
    { x: 50, baseH: 56, delay: '0.24s', dur: '0.86s' },
    { x: 58, baseH: 40, delay: '0.40s', dur: '1.14s' },
    { x: 66, baseH: 26, delay: '0.12s', dur: '0.96s' },
    { x: 74, baseH: 34, delay: '0.36s', dur: '1.18s' },
    { x: 82, baseH: 14, delay: '0.48s', dur: '1.06s' },
  ]

  function createParticles(count: number): DustParticle[] {
    const out: DustParticle[] = []
    for (let i = 0; i < count; i++) {
      const isBokeh = i % 7 === 0
      out.push({
        x: Math.random(),
        y: (Math.random() + Math.random()) * 0.5,
        r: isBokeh ? 4.5 + Math.random() * 6 : 0.65 + Math.random() * 1.4,
        vx: (Math.random() - 0.5) * 0.008,
        vy: -0.003 - Math.random() * 0.008,
        twinkleFreq: 0.7 + Math.random() * 1.8,
        twinklePhase: Math.random() * Math.PI * 2,
        alpha: isBokeh ? 0.06 + Math.random() * 0.08 : 0.22 + Math.random() * 0.55,
        isBokeh,
        tint: i % 3,
      })
    }
    return out
  }

  function evalRibbonY(
    r: RibbonSpec,
    d: number,
    time: number,
    halfH: number,
    tiltY: number
  ): number {
    const inv = 1 - d
    const base =
      3 * inv * inv * d * r.y1 +
      3 * inv * d * d * r.y2 +
      d * d * d * r.y3

    const envelope = Math.sin(Math.min(1, d * 1.05) * Math.PI) * 0.62 + Math.pow(d, 0.85) * 0.38
    const wave =
      Math.sin(d * Math.PI * r.freq - time * r.speed * r.side + r.phase) * 0.10 * envelope +
      Math.cos(d * Math.PI * (r.freq * 0.58) - time * r.speed * 0.52 + r.phase * 1.4) * 0.042 * d

    return (base + wave) * halfH + tiltY * d * 12
  }

  onMount(() => {
    const canvas = canvasEl
    const container = containerEl
    if (!canvas || !container) return

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const particles = createParticles(72)
    let width = 0
    let height = 0
    let dpr = 1
    let rafId: number | null = null
    let isVisible = true
    let lastTs = performance.now()
    let simTime = 1.8
    let smoothPx = 0
    let smoothPy = 0

    const resize = () => {
      const rect = container.getBoundingClientRect()
      width = Math.max(320, rect.width)
      height = Math.max(240, rect.height)
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    const drawFrame = (t: number, dt: number) => {
      const isLight = currentTheme === 'light'
      ctx.clearRect(0, 0, width, height)

      // Smooth pointer lerp
      smoothPx += (targetPx - smoothPx) * Math.min(1, dt * 4.5)
      smoothPy += (targetPy - smoothPy) * Math.min(1, dt * 4.5)
      px = smoothPx
      py = smoothPy

      const cx = width * 0.5 + smoothPx * 6
      const cy = height * 0.49 + smoothPy * 4
      const halfW = width * 0.52
      const halfH = height * 0.48
      const orbRadius = Math.max(36, Math.min(60, width * 0.044))

      // Layered atmospheric crimson-burgundy studio bloom behind the orb
      const halo = ctx.createRadialGradient(
        cx,
        cy,
        orbRadius * 0.25,
        cx,
        cy,
        Math.max(width * 0.42, 300)
      )
      if (isLight) {
        halo.addColorStop(0, 'rgba(244, 63, 94, 0.16)')
        halo.addColorStop(0.28, 'rgba(251, 113, 133, 0.08)')
        halo.addColorStop(0.62, 'rgba(254, 205, 211, 0.04)')
        halo.addColorStop(1, 'rgba(255, 255, 255, 0)')
      } else {
        halo.addColorStop(0, 'rgba(244, 63, 94, 0.34)')
        halo.addColorStop(0.22, 'rgba(190, 18, 60, 0.20)')
        halo.addColorStop(0.50, 'rgba(76, 5, 25, 0.16)')
        halo.addColorStop(1, 'rgba(0, 0, 0, 0)')
      }
      ctx.fillStyle = halo
      ctx.fillRect(0, 0, width, height)

      // Ambient sparkles & soft crimson bokeh orbs
      for (let i = 0; i < particles.length; i++) {
        const s = particles[i]
        if (!prefersReduced) {
          s.x += s.vx * dt
          s.y += s.vy * dt
          if (s.x < 0) s.x += 1
          if (s.x > 1) s.x -= 1
          if (s.y < 0.02) {
            s.y = 0.98
            s.x = Math.random()
          }
        }
        const twinkle = 0.42 + 0.58 * Math.sin(t * s.twinkleFreq + s.twinklePhase)
        const edgeFade = Math.sin(s.y * Math.PI)
        const a = s.alpha * twinkle * edgeFade * (isLight ? 0.55 : 0.95)
        if (a < 0.015) continue

        const dx = s.x * width + smoothPx * (s.isBokeh ? 10 : 4)
        const dy = s.y * height + smoothPy * (s.isBokeh ? 8 : 3)

        if (s.isBokeh) {
          const bg = ctx.createRadialGradient(dx, dy, 0, dx, dy, s.r)
          if (isLight) {
            bg.addColorStop(0, `rgba(225, 29, 72, ${(a * 0.9).toFixed(3)})`)
            bg.addColorStop(1, 'rgba(225, 29, 72, 0)')
          } else {
            bg.addColorStop(0, s.tint === 0 ? `rgba(255, 228, 230, ${a.toFixed(3)})` : `rgba(244, 63, 94, ${a.toFixed(3)})`)
            bg.addColorStop(1, 'rgba(244, 63, 94, 0)')
          }
          ctx.fillStyle = bg
          ctx.beginPath()
          ctx.arc(dx, dy, s.r, 0, Math.PI * 2)
          ctx.fill()
        } else {
          ctx.beginPath()
          ctx.arc(dx, dy, s.r, 0, Math.PI * 2)
          if (isLight) {
            ctx.fillStyle =
              s.tint === 0
                ? `rgba(225, 29, 72, ${a.toFixed(3)})`
                : s.tint === 1
                  ? `rgba(159, 18, 57, ${a.toFixed(3)})`
                  : `rgba(113, 113, 122, ${(a * 0.7).toFixed(3)})`
          } else {
            ctx.fillStyle =
              s.tint === 0
                ? `rgba(255, 241, 242, ${a.toFixed(3)})`
                : s.tint === 1
                  ? `rgba(251, 113, 133, ${a.toFixed(3)})`
                  : `rgba(228, 228, 231, ${(a * 0.8).toFixed(3)})`
          }
          ctx.fill()
        }
      }

      // Lush silk ribbon mesh
      ctx.save()
      ctx.globalCompositeOperation = isLight ? 'source-over' : 'lighter'

      const steps = width < 640 ? 48 : 80

      for (let ri = 0; ri < RIBBONS.length; ri++) {
        const r = RIBBONS[ri]
        const colors = isLight ? r.lightColors : r.darkColors
        const grad = ctx.createLinearGradient(cx, cy, cx + r.side * halfW, cy)
        grad.addColorStop(0, colors[0])
        grad.addColorStop(0.45, colors[1])
        grad.addColorStop(1, colors[2])

        // 1. Soft wide diffused velvet glow beneath the ribbon
        ctx.beginPath()
        for (let step = 0; step <= steps; step++) {
          const d = step / steps
          const x = cx + r.side * (d * halfW)
          const y = cy + evalRibbonY(r, d, t, halfH, smoothPy)
          if (step === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.strokeStyle = isLight ? r.glowLight : r.glowDark
        ctx.lineWidth = r.isAmbient ? 36 : width < 640 ? 18 : 28
        ctx.lineCap = 'round'
        ctx.stroke()

        // 2. Silky multi-strand braided mesh (spread smoothly even near center so NO harsh wire seam forms)
        const strandCount = width < 640 ? Math.round(r.strands * 0.58) : r.strands
        ctx.strokeStyle = grad

        for (let si = 0; si < strandCount; si++) {
          const u = strandCount === 1 ? 0 : (si / (strandCount - 1)) * 2 - 1 // [-1..1]
          const bell = Math.exp(-u * u * 1.65)
          const baseAlpha = r.isAmbient
            ? isLight ? 0.06 : 0.08
            : isLight
              ? 0.032 + bell * 0.095
              : 0.042 + bell * 0.195

          ctx.globalAlpha = baseAlpha
          ctx.lineWidth = r.isAmbient ? 0.9 : isLight ? 0.72 + bell * 0.52 : 0.68 + bell * 0.68
          ctx.beginPath()

          for (let step = 0; step <= steps; step++) {
            const d = step / steps
            const x = cx + r.side * (d * halfW)
            const centerY = evalRibbonY(r, d, t, halfH, smoothPy)

            // Keep tiny base separation at the orb rim (d = 0) so strands fan cleanly out of the sphere instead of collapsing to a hard line
            const pinch = 0.065 + Math.pow(d, 0.72) * 0.935
            const twist =
              Math.sin(d * 5.0 + r.phase * 1.15 - t * 0.42 * r.side) * 0.48 + 0.66
            // Gentle cross-strand lag prevents artificial flat sheet look
            const strandWave =
              Math.sin(d * 8.2 + u * 2.2 - t * 0.95 * r.side + r.phase) * 3.8 * pinch
            const fanOffset = u * r.spread * height * pinch * twist

            const y = cy + centerY + fanOffset + strandWave
            if (step === 0) ctx.moveTo(x, y)
            else ctx.lineTo(x, y)
          }
          ctx.stroke()
        }

        // 3. Tapered luminous energy comet racing from Voices -> Orb -> AI & APIs
        if (!prefersReduced && !r.isAmbient && r.cometSpeed > 0) {
          const headP = (t * r.cometSpeed + r.cometOffset) % 1
          const tailLen = 0.11
          const segs = 12
          for (let sg = 0; sg < segs; sg++) {
            const f0 = sg / segs
            const f1 = (sg + 1) / segs
            const p0 = headP - f0 * tailLen
            const p1 = headP - f1 * tailLen
            if (p1 < 0 || p0 > 1) continue

            const d0 = r.side === -1 ? 1 - p0 : p0
            const d1 = r.side === -1 ? 1 - p1 : p1
            const x0 = cx + r.side * (d0 * halfW)
            const y0 = cy + evalRibbonY(r, d0, t, halfH, smoothPy)
            const x1 = cx + r.side * (d1 * halfW)
            const y1 = cy + evalRibbonY(r, d1, t, halfH, smoothPy)

            const fade = Math.pow(1 - f0, 1.8) * Math.sin(headP * Math.PI)
            ctx.globalAlpha = fade * (isLight ? 0.55 : 0.95)
            ctx.strokeStyle = isLight
              ? f0 < 0.25 ? '#be123c' : '#fb7185'
              : f0 < 0.22 ? '#ffffff' : '#fda4af'
            ctx.lineWidth = (1 - f0 * 0.72) * (isLight ? 2.4 : 3.2)
            ctx.lineCap = 'round'
            ctx.beginPath()
            ctx.moveTo(x0, y0)
            ctx.lineTo(x1, y1)
            ctx.stroke()
          }

          // Bright comet spark head
          const hd = r.side === -1 ? 1 - headP : headP
          const hx = cx + r.side * (hd * halfW)
          const hy = cy + evalRibbonY(r, hd, t, halfH, smoothPy)
          const ha = Math.sin(headP * Math.PI) * (isLight ? 0.72 : 1)
          const hg = ctx.createRadialGradient(hx, hy, 0, hx, hy, 10)
          hg.addColorStop(0, isLight ? '#e11d48' : '#ffffff')
          hg.addColorStop(0.4, '#fda4af')
          hg.addColorStop(1, 'rgba(244,63,94,0)')
          ctx.globalAlpha = ha
          ctx.fillStyle = hg
          ctx.beginPath()
          ctx.arc(hx, hy, 10, 0, Math.PI * 2)
          ctx.fill()
        }
      }

      ctx.restore()
      ctx.globalAlpha = 1
    }

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000))
      lastTs = now
      simTime += dt
      drawFrame(simTime, dt)
      if (isVisible && !prefersReduced) {
        rafId = requestAnimationFrame(tick)
      } else {
        rafId = null
      }
    }

    const startLoop = () => {
      if (rafId !== null || prefersReduced) return
      lastTs = performance.now()
      rafId = requestAnimationFrame(tick)
    }

    const stopLoop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
        rafId = null
      }
    }

    resize()
    drawFrame(simTime, 0)

    const ro = new ResizeObserver(() => {
      resize()
      if (prefersReduced || !isVisible) {
        drawFrame(simTime, 0)
      }
    })
    ro.observe(container)

    const io = new IntersectionObserver(
      (entries) => {
        isVisible = entries[0]?.isIntersecting ?? true
        if (isVisible) startLoop()
        else stopLoop()
      },
      { threshold: 0.02 }
    )
    io.observe(container)

    if (!prefersReduced) startLoop()

    return () => {
      stopLoop()
      ro.disconnect()
      io.disconnect()
    }
  })
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  bind:this={containerEl}
  onpointermove={handlePointerMove}
  onpointerleave={handlePointerLeave}
  class="fwb-root relative w-full overflow-hidden select-none {theme === 'light'
    ? 'fwb-light'
    : 'fwb-dark'}"
>
  <!-- Soft signature plush felt texture behind the center orb -->
  <div class="fwb-felt pointer-events-none absolute inset-0" aria-hidden="true"></div>

  <!-- High-DPI volumetric crimson-obsidian silk wave canvas -->
  <canvas bind:this={canvasEl} class="relative z-[1] block h-full w-full" aria-hidden="true"></canvas>

  <!-- Seamless edge dissolves (blends smoothly from FAQ above into Footer below) -->
  <div class="fwb-fade-top pointer-events-none absolute inset-x-0 top-0 z-[2] h-16 sm:h-24" aria-hidden="true"></div>
  <div class="fwb-fade-bottom pointer-events-none absolute inset-x-0 bottom-0 z-[2] h-16 sm:h-24" aria-hidden="true"></div>
  <div class="fwb-fade-left pointer-events-none absolute inset-y-0 left-0 z-[2] w-12 sm:w-24" aria-hidden="true"></div>
  <div class="fwb-fade-right pointer-events-none absolute inset-y-0 right-0 z-[2] w-12 sm:w-24" aria-hidden="true"></div>

  <!-- ══════════ LEFT: 3 GLASS-MEDALLION VOICE CREATOR NODES ══════════ -->
  <!-- Node 1: Studio Voices (puff buns + rose-gold headphones) -->
  <div
    class="fwb-node fwb-float-a hidden sm:flex"
    style="left: calc(28.5% + {px * -7}px); top: calc(26% + {py * -5}px);"
  >
    <div class="fwb-medallion-col group">
      <div class="fwb-medallion fwb-medallion-rose">
        <div class="fwb-medallion-pulse"></div>
        <!-- Mini outgoing wave arcs toward core -->
        <svg class="fwb-mini-wave -right-3" viewBox="0 0 14 28" fill="none" aria-hidden="true">
          <path d="M2 8C6 11 6 17 2 20" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" opacity="0.7" />
          <path d="M7 4C12 9 12 19 7 24" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" opacity="0.38" />
        </svg>
        <svg class="relative z-10 h-11 w-11 md:h-12 md:w-12" viewBox="0 0 64 64" fill="none">
          <defs>
            <radialGradient id="fwb-v2-skin1" cx="38%" cy="30%" r="68%">
              <stop offset="0%" stop-color="#c98e6b" />
              <stop offset="65%" stop-color="#8b5235" />
              <stop offset="100%" stop-color="#582e1b" />
            </radialGradient>
            <radialGradient id="fwb-v2-hair1" cx="36%" cy="28%" r="72%">
              <stop offset="0%" stop-color="#4b3b44" />
              <stop offset="100%" stop-color="#191016" />
            </radialGradient>
            <linearGradient id="fwb-v2-rosegold" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="#ffe4e6" />
              <stop offset="48%" stop-color="#fb7185" />
              <stop offset="100%" stop-color="#9f1239" />
            </linearGradient>
          </defs>
          <circle cx="17" cy="18" r="8.5" fill="url(#fwb-v2-hair1)" />
          <circle cx="47" cy="18" r="8.5" fill="url(#fwb-v2-hair1)" />
          <path d="M13 33C13 21.5 21.5 14 32 14C42.5 14 51 21.5 51 33" stroke="#2a161d" stroke-width="4.2" stroke-linecap="round" />
          <ellipse cx="32" cy="24" rx="14.5" ry="10.5" fill="url(#fwb-v2-hair1)" />
          <rect x="17" y="20" width="30" height="28" rx="13" fill="url(#fwb-v2-skin1)" />
          <ellipse cx="28" cy="26" rx="7" ry="3.4" fill="#fff" opacity="0.2" />
          <ellipse cx="23.5" cy="39" rx="3.2" ry="1.8" fill="#fb7185" opacity="0.34" />
          <ellipse cx="40.5" cy="39" rx="3.2" ry="1.8" fill="#fb7185" opacity="0.34" />
          <rect x="26.2" y="31.5" width="3.4" height="7.5" rx="1.7" fill="#181214" />
          <rect x="34.4" y="31.5" width="3.4" height="7.5" rx="1.7" fill="#181214" />
          <circle cx="27.5" cy="33.3" r="0.95" fill="#fff" opacity="0.9" />
          <circle cx="35.7" cy="33.3" r="0.95" fill="#fff" opacity="0.9" />
          <!-- Rose-gold studio headphones matching site theme -->
          <rect x="10.5" y="28.5" width="8.5" height="15" rx="4.2" fill="url(#fwb-v2-rosegold)" />
          <rect x="12" y="31" width="2.2" height="8" rx="1.1" fill="#fff1f2" opacity="0.72" />
          <rect x="45" y="28.5" width="8.5" height="15" rx="4.2" fill="url(#fwb-v2-rosegold)" />
          <rect x="46.5" y="31" width="2.2" height="8" rx="1.1" fill="#fff1f2" opacity="0.72" />
        </svg>
      </div>
      <span class="fwb-chip">Studio</span>
    </div>
  </div>

  <!-- Node 2: Creators (signature crimson cap) -->
  <div
    class="fwb-node fwb-float-b hidden md:flex"
    style="left: calc(11% + {px * -10}px); top: calc(49% + {py * -6}px);"
  >
    <div class="fwb-medallion-col group">
      <div class="fwb-medallion fwb-medallion-crimson">
        <div class="fwb-medallion-pulse"></div>
        <svg class="fwb-mini-wave -right-3" viewBox="0 0 14 28" fill="none" aria-hidden="true">
          <path d="M2 8C6 11 6 17 2 20" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" opacity="0.7" />
          <path d="M7 4C12 9 12 19 7 24" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" opacity="0.38" />
        </svg>
        <svg class="relative z-10 h-11 w-11 md:h-12 md:w-12" viewBox="0 0 64 64" fill="none">
          <defs>
            <radialGradient id="fwb-v2-skin2" cx="40%" cy="32%" r="68%">
              <stop offset="0%" stop-color="#fde4cf" />
              <stop offset="68%" stop-color="#e5b08d" />
              <stop offset="100%" stop-color="#b47656" />
            </radialGradient>
            <linearGradient id="fwb-v2-cap2" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="#fb7185" />
              <stop offset="45%" stop-color="#e11d48" />
              <stop offset="100%" stop-color="#881337" />
            </linearGradient>
            <linearGradient id="fwb-v2-brim2" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="#f43f5e" />
              <stop offset="100%" stop-color="#4c0519" />
            </linearGradient>
          </defs>
          <circle cx="17.5" cy="36" r="4" fill="#d99d77" />
          <circle cx="46.5" cy="36" r="4" fill="#d99d77" />
          <rect x="18" y="21" width="28" height="27" rx="12" fill="url(#fwb-v2-skin2)" />
          <path d="M18 26C18 29 19 32 21 33L19 25Z" fill="#522c20" />
          <path d="M46 26C46 29 45 32 43 33L45 25Z" fill="#522c20" />
          <ellipse cx="24" cy="40.5" rx="3" ry="1.6" fill="#f43f5e" opacity="0.28" />
          <ellipse cx="40" cy="40.5" rx="3" ry="1.6" fill="#f43f5e" opacity="0.28" />
          <rect x="26.5" y="32" width="3.3" height="7.5" rx="1.65" fill="#181214" />
          <rect x="34.2" y="32" width="3.3" height="7.5" rx="1.65" fill="#181214" />
          <circle cx="27.8" cy="33.8" r="0.95" fill="#fff" opacity="0.9" />
          <circle cx="35.5" cy="33.8" r="0.95" fill="#fff" opacity="0.9" />
          <path d="M16 27C16 17.8 23.2 12 32 12C40.8 12 48 17.8 48 27H16Z" fill="url(#fwb-v2-cap2)" />
          <ellipse cx="27" cy="18" rx="6.5" ry="2.8" fill="#ffe4e6" opacity="0.32" />
          <path d="M13 26.5C13 24.5 22 23 33 23C44 23 51 24.8 51 27C51 28.8 43 29.8 32 29.8C20 29.8 13 28.6 13 26.5Z" fill="url(#fwb-v2-brim2)" />
          <ellipse cx="32" cy="12.5" rx="3" ry="1.6" fill="#fda4af" />
        </svg>
      </div>
      <span class="fwb-chip">Creators</span>
    </div>
  </div>

  <!-- Node 3: Narrators (espresso-auburn bob + pearl-rose studs) -->
  <div
    class="fwb-node fwb-float-c hidden sm:flex"
    style="left: calc(20% + {px * -8}px); top: calc(72% + {py * -4}px);"
  >
    <div class="fwb-medallion-col group">
      <div class="fwb-medallion fwb-medallion-ruby">
        <div class="fwb-medallion-pulse"></div>
        <svg class="fwb-mini-wave -right-3" viewBox="0 0 14 28" fill="none" aria-hidden="true">
          <path d="M2 8C6 11 6 17 2 20" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" opacity="0.7" />
          <path d="M7 4C12 9 12 19 7 24" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" opacity="0.38" />
        </svg>
        <svg class="relative z-10 h-11 w-11 md:h-12 md:w-12" viewBox="0 0 64 64" fill="none">
          <defs>
            <radialGradient id="fwb-v2-skin3" cx="38%" cy="30%" r="68%">
              <stop offset="0%" stop-color="#fde8d8" />
              <stop offset="68%" stop-color="#ebb69a" />
              <stop offset="100%" stop-color="#bd8063" />
            </radialGradient>
            <linearGradient id="fwb-v2-hair3" x1="15%" y1="0%" x2="85%" y2="100%">
              <stop offset="0%" stop-color="#8b4248" />
              <stop offset="55%" stop-color="#58232a" />
              <stop offset="100%" stop-color="#2a0f14" />
            </linearGradient>
          </defs>
          <path d="M12 42C10 24 19 12 32 12C45 12 54 24 52 42C51 47 47 49 43 49H21C17 49 13 47 12 42Z" fill="url(#fwb-v2-hair3)" />
          <rect x="18" y="21" width="28" height="27" rx="12" fill="url(#fwb-v2-skin3)" />
          <path d="M17 27C18 18 24 14 32 14C40 14 46 18 47 27C41 25 36 22 31 20C28 24 23 26.5 17 27Z" fill="url(#fwb-v2-hair3)" />
          <path d="M24 17.5C28 15.5 34 15.5 39 17.8" stroke="#fda4af" stroke-width="1.2" stroke-linecap="round" opacity="0.32" />
          <ellipse cx="24" cy="40.5" rx="3" ry="1.6" fill="#fb7185" opacity="0.32" />
          <ellipse cx="40" cy="40.5" rx="3" ry="1.6" fill="#fb7185" opacity="0.32" />
          <rect x="26.5" y="32" width="3.3" height="7.5" rx="1.65" fill="#181214" />
          <rect x="34.2" y="32" width="3.3" height="7.5" rx="1.65" fill="#181214" />
          <circle cx="27.8" cy="33.8" r="0.95" fill="#fff" opacity="0.9" />
          <circle cx="35.5" cy="33.8" r="0.95" fill="#fff" opacity="0.9" />
          <circle cx="17.5" cy="38.5" r="1.7" fill="#ffe4e6" />
          <circle cx="46.5" cy="38.5" r="1.7" fill="#ffe4e6" />
        </svg>
      </div>
      <span class="fwb-chip">Narrators</span>
    </div>
  </div>

  <!-- ══════════ CENTER: LUXURY CRIMSON-OBSIDIAN STUDIO ORB ══════════ -->
  <div
    class="fwb-orb-anchor"
    style="left: calc(50% + {px * 5}px); top: calc(49% + {py * 4}px);"
  >
    <!-- Concentric expanding sonar ripples -->
    <div class="fwb-sonar-ring fwb-sonar-1"></div>
    <div class="fwb-sonar-ring fwb-sonar-2"></div>
    <div class="fwb-sonar-ring fwb-sonar-3"></div>

    <!-- Ambient volumetric glow bloom -->
    <div class="fwb-orb-halo"></div>

    <!-- Counter-rotating machined HUD orbital arcs + orbiting satellite -->
    <svg class="fwb-orb-hud-a" viewBox="0 0 160 160" fill="none" aria-hidden="true">
      <circle cx="80" cy="80" r="72" stroke="currentColor" stroke-width="1" stroke-dasharray="14 10 3 10" opacity="0.45" />
      <circle cx="80" cy="8" r="3" fill="currentColor" opacity="0.95" />
    </svg>
    <svg class="fwb-orb-hud-b" viewBox="0 0 160 160" fill="none" aria-hidden="true">
      <circle cx="80" cy="80" r="61" stroke="currentColor" stroke-width="1.2" stroke-dasharray="26 22" opacity="0.38" />
    </svg>

    <!-- Core sculpted glass sphere -->
    <div class="fwb-orb-sphere">
      <div class="fwb-orb-spec"></div>
      <div class="fwb-orb-rim"></div>
      <svg class="relative z-10 h-[56%] w-[56%] drop-shadow-[0_0_10px_rgba(255,228,230,0.45)]" viewBox="0 0 100 72" fill="none">
        {#each EQ_BARS as b (b.x)}
          <rect
            class="fwb-eq-bar"
            x={b.x - 2.3}
            y={36 - b.baseH / 2}
            width="4.6"
            height={b.baseH}
            rx="2.3"
            fill="currentColor"
            style="animation-delay: {b.delay}; animation-duration: {b.dur};"
          />
        {/each}
      </svg>
    </div>
  </div>

  <!-- ══════════ RIGHT: 3 MACHINED GLASS AI & API MEDALLIONS ══════════ -->
  <!-- Badge 1: AI Agents (4-point sparkle in luminous ruby-rose glass orb) -->
  <div
    class="fwb-node fwb-float-b hidden sm:flex"
    style="left: calc(72% + {px * 8}px); top: calc(27% + {py * -4}px);"
  >
    <div class="fwb-medallion-col group">
      <div class="fwb-medallion fwb-medallion-crimson">
        <div class="fwb-medallion-pulse"></div>
        <svg class="relative z-10 h-10 w-10 md:h-11 md:w-11" viewBox="0 0 60 60" fill="none">
          <defs>
            <radialGradient id="fwb-v2-ai1" cx="30%" cy="26%" r="74%">
              <stop offset="0%" stop-color="#ffe4e6" />
              <stop offset="30%" stop-color="#f43f5e" />
              <stop offset="72%" stop-color="#be123c" />
              <stop offset="100%" stop-color="#4c0519" />
            </radialGradient>
          </defs>
          <circle cx="30" cy="30" r="24" fill="url(#fwb-v2-ai1)" stroke="rgba(255,228,230,0.52)" stroke-width="1.2" />
          <ellipse cx="24" cy="18" rx="9.5" ry="4.6" fill="#fff" opacity="0.32" transform="rotate(-18 24 18)" />
          <path
            class="fwb-spark-pulse"
            d="M30 14.5C30 23.4 33.6 27 42.5 30C33.6 33 30 36.6 30 45.5C30 36.6 26.4 33 17.5 30C26.4 27 30 23.4 30 14.5Z"
            fill="#ffffff"
          />
          <circle cx="40.5" cy="19.5" r="2" fill="#ffe4e6" opacity="0.9" />
        </svg>
      </div>
      <span class="fwb-chip">AI Agents</span>
    </div>
  </div>

  <!-- Badge 2: Voice Engine (8-ray spinning starburst in signature crimson-ruby orb) -->
  <div
    class="fwb-node fwb-float-a hidden md:flex"
    style="left: calc(88.5% + {px * 10}px); top: calc(49% + {py * -5}px);"
  >
    <div class="fwb-medallion-col group">
      <div class="fwb-medallion fwb-medallion-rose">
        <div class="fwb-medallion-pulse"></div>
        <svg class="relative z-10 h-10 w-10 md:h-11 md:w-11" viewBox="0 0 60 60" fill="none">
          <defs>
            <radialGradient id="fwb-v2-ai2" cx="30%" cy="26%" r="74%">
              <stop offset="0%" stop-color="#fff1f2" />
              <stop offset="32%" stop-color="#fb7185" />
              <stop offset="70%" stop-color="#e11d48" />
              <stop offset="100%" stop-color="#881337" />
            </radialGradient>
          </defs>
          <circle cx="30" cy="30" r="24" fill="url(#fwb-v2-ai2)" stroke="rgba(255,228,230,0.55)" stroke-width="1.2" />
          <ellipse cx="24" cy="18" rx="9.5" ry="4.6" fill="#fff" opacity="0.30" transform="rotate(-18 24 18)" />
          <g class="fwb-star-spin" stroke="#ffffff" stroke-width="2.9" stroke-linecap="round">
            <line x1="30" y1="16" x2="30" y2="44" />
            <line x1="16" y1="30" x2="44" y2="30" />
            <line x1="20.1" y1="20.1" x2="39.9" y2="39.9" />
            <line x1="39.9" y1="20.1" x2="20.1" y2="39.9" />
            <line x1="24.6" y1="17.1" x2="35.4" y2="42.9" stroke-width="1.75" opacity="0.88" />
            <line x1="17.1" y1="24.6" x2="42.9" y2="35.4" stroke-width="1.75" opacity="0.88" />
            <line x1="17.1" y1="35.4" x2="42.9" y2="24.6" stroke-width="1.75" opacity="0.88" />
            <line x1="24.6" y1="42.9" x2="35.4" y2="17.1" stroke-width="1.75" opacity="0.88" />
          </g>
        </svg>
      </div>
      <span class="fwb-chip">Voice Engine</span>
    </div>
  </div>

  <!-- Badge 3: REST & API (metallic obsidian-crimson glass orb with >_ cloud terminal) -->
  <div
    class="fwb-node fwb-float-c hidden sm:flex"
    style="left: calc(78.5% + {px * 8}px); top: calc(72% + {py * -4}px);"
  >
    <div class="fwb-medallion-col group">
      <div class="fwb-medallion fwb-medallion-metal">
        <div class="fwb-medallion-pulse"></div>
        <svg class="relative z-10 h-10 w-10 md:h-11 md:w-11" viewBox="0 0 60 60" fill="none">
          <defs>
            <radialGradient id="fwb-v2-ai3" cx="30%" cy="26%" r="74%">
              <stop offset="0%" stop-color="#f4f4f5" />
              <stop offset="30%" stop-color="#9f1239" />
              <stop offset="72%" stop-color="#3b0714" />
              <stop offset="100%" stop-color="#0d0306" />
            </radialGradient>
          </defs>
          <circle cx="30" cy="30" r="24" fill="url(#fwb-v2-ai3)" stroke="rgba(253,164,175,0.48)" stroke-width="1.2" />
          <ellipse cx="24" cy="18" rx="9.5" ry="4.6" fill="#fff" opacity="0.24" transform="rotate(-18 24 18)" />
          <path
            d="M22.5 39H38.5C41.8 39 44.5 36.4 44.5 33.2C44.5 30.3 42.4 27.9 39.6 27.5C38.8 23.2 35.1 20 30.6 20C26.3 20 22.7 22.9 21.7 26.9C18.5 27.2 16 29.8 16 33C16 36.3 18.9 39 22.5 39Z"
            fill="#ffffff"
          />
          <path d="M25.5 28.8L29.5 31.6L25.5 34.4" stroke="#18181b" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
          <line x1="31.5" y1="34.4" x2="35.8" y2="34.4" stroke="#e11d48" stroke-width="2.2" stroke-linecap="round" />
        </svg>
      </div>
      <span class="fwb-chip">REST &amp; API</span>
    </div>
  </div>

  <!-- Subtle editorial flow caption anchoring the bottom of the wave stage -->
  <div class="fwb-caption pointer-events-none absolute inset-x-0 bottom-3 z-[9] flex items-center justify-center gap-2.5 text-[10px] font-semibold uppercase tracking-[0.2em] sm:bottom-4 sm:gap-3.5 sm:text-[11px]">
    <span>Human Voices</span>
    <span class="fwb-caption-dot"></span>
    <span class="fwb-caption-core">Cheap Voices Core</span>
    <span class="fwb-caption-dot"></span>
    <span>AI &amp; Live APIs</span>
  </div>
</div>

<style>
  .fwb-root {
    height: clamp(256px, 31vw, 392px);
  }

  /* Seamless atmospheric backdrop matching page flow (zero harsh strip contrast) */
  .fwb-dark {
    background: linear-gradient(180deg, #030102 0%, #0d0206 48%, #000000 100%);
  }
  .fwb-light {
    background: linear-gradient(180deg, #f9f5f7 0%, #fff4f6 48%, #ffffff 100%);
  }

  /* Signature plush felt texture softly revealed around the center wave stage */
  .fwb-dark .fwb-felt {
    background-image: url('/felt-texture.png');
    background-repeat: repeat;
    background-size: 380px 380px;
    opacity: 0.34;
    -webkit-mask-image: radial-gradient(ellipse 68% 72% at 50% 50%, rgba(0,0,0,0.9) 0%, transparent 100%);
    mask-image: radial-gradient(ellipse 68% 72% at 50% 50%, rgba(0,0,0,0.9) 0%, transparent 100%);
  }
  .fwb-light .fwb-felt {
    background-image: url('/felt-texture-light.png');
    background-repeat: repeat;
    background-size: 380px 380px;
    opacity: 0.48;
    -webkit-mask-image: radial-gradient(ellipse 68% 72% at 50% 50%, rgba(0,0,0,0.85) 0%, transparent 100%);
    mask-image: radial-gradient(ellipse 68% 72% at 50% 50%, rgba(0,0,0,0.85) 0%, transparent 100%);
  }

  /* Edge dissolves seamlessly tying FAQ above -> Footer below */
  .fwb-dark .fwb-fade-top {
    background: linear-gradient(to bottom, #000000 0%, rgba(0, 0, 0, 0) 100%);
  }
  .fwb-dark .fwb-fade-bottom {
    background: linear-gradient(to top, #000000 0%, rgba(0, 0, 0, 0) 100%);
  }
  .fwb-dark .fwb-fade-left {
    background: linear-gradient(to right, #000000 0%, rgba(0, 0, 0, 0) 100%);
  }
  .fwb-dark .fwb-fade-right {
    background: linear-gradient(to left, #000000 0%, rgba(0, 0, 0, 0) 100%);
  }

  .fwb-light .fwb-fade-top {
    background: linear-gradient(to bottom, #f9f5f7 0%, rgba(249, 245, 247, 0) 100%);
  }
  .fwb-light .fwb-fade-bottom {
    background: linear-gradient(to top, #ffffff 0%, rgba(255, 255, 255, 0) 100%);
  }
  .fwb-light .fwb-fade-left {
    background: linear-gradient(to right, #fdfafc 0%, rgba(253, 250, 252, 0) 100%);
  }
  .fwb-light .fwb-fade-right {
    background: linear-gradient(to left, #fdfafc 0%, rgba(253, 250, 252, 0) 100%);
  }

  /* ── Frosted Studio Glass Medallions ── */
  .fwb-node {
    position: absolute;
    z-index: 6;
    transform: translate(-50%, -50%);
    transition: left 0.14s ease-out, top 0.14s ease-out;
  }

  .fwb-medallion-col {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 7px;
  }

  .fwb-medallion {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 60px;
    height: 60px;
    border-radius: 999px;
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
    transition: transform 0.32s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.32s ease, border-color 0.32s ease;
  }
  @media (min-width: 768px) {
    .fwb-medallion {
      width: 66px;
      height: 66px;
    }
  }

  .fwb-dark .fwb-medallion {
    background: linear-gradient(155deg, rgba(46, 12, 24, 0.80) 0%, rgba(14, 4, 8, 0.88) 100%);
    border: 1px solid rgba(253, 164, 175, 0.34);
    box-shadow:
      0 10px 28px rgba(0, 0, 0, 0.56),
      0 0 24px rgba(244, 63, 94, 0.24),
      inset 0 1px 0 rgba(255, 228, 230, 0.24);
  }
  .fwb-light .fwb-medallion {
    background: linear-gradient(155deg, rgba(255, 255, 255, 0.94) 0%, rgba(255, 241, 244, 0.86) 100%);
    border: 1px solid rgba(225, 29, 72, 0.22);
    box-shadow:
      0 12px 26px rgba(136, 19, 55, 0.14),
      0 0 0 4px rgba(254, 205, 211, 0.24),
      inset 0 1px 0 rgba(255, 255, 255, 0.9);
  }

  .fwb-medallion-col:hover .fwb-medallion {
    transform: scale(1.1) translateY(-3px);
  }
  .fwb-dark .fwb-medallion-col:hover .fwb-medallion {
    border-color: rgba(253, 164, 175, 0.72);
    box-shadow:
      0 14px 36px rgba(0, 0, 0, 0.65),
      0 0 38px rgba(244, 63, 94, 0.52),
      inset 0 1px 0 rgba(255, 241, 242, 0.38);
  }
  .fwb-light .fwb-medallion-col:hover .fwb-medallion {
    border-color: rgba(225, 29, 72, 0.52);
    box-shadow:
      0 16px 32px rgba(225, 29, 72, 0.24),
      0 0 0 6px rgba(254, 205, 211, 0.38),
      inset 0 1px 0 #ffffff;
  }

  .fwb-medallion-pulse {
    position: absolute;
    inset: -5px;
    border-radius: 999px;
    border: 1px solid rgba(244, 63, 94, 0.34);
    opacity: 0;
    animation: fwbNodePulse 3.6s ease-out infinite;
    pointer-events: none;
  }
  .fwb-float-b .fwb-medallion-pulse { animation-delay: 1.2s; }
  .fwb-float-c .fwb-medallion-pulse { animation-delay: 2.3s; }

  .fwb-mini-wave {
    position: absolute;
    top: 50%;
    width: 14px;
    height: 28px;
    transform: translateY(-50%);
    pointer-events: none;
    animation: fwbMiniWave 2.4s ease-in-out infinite;
  }
  .fwb-dark .fwb-mini-wave { color: #fda4af; }
  .fwb-light .fwb-mini-wave { color: #e11d48; }

  /* Subtle frosted micro-label chip below each node */
  .fwb-chip {
    border-radius: 999px;
    padding: 2px 9px;
    font-size: 9.5px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    white-space: nowrap;
    transition: opacity 0.25s ease, transform 0.25s ease, border-color 0.25s ease, color 0.25s ease;
  }
  .fwb-dark .fwb-chip {
    background: rgba(18, 5, 10, 0.78);
    border: 1px solid rgba(253, 164, 175, 0.22);
    color: rgba(255, 228, 230, 0.82);
  }
  .fwb-light .fwb-chip {
    background: rgba(255, 255, 255, 0.90);
    border: 1px solid rgba(225, 29, 72, 0.18);
    color: #9f1239;
    box-shadow: 0 2px 8px rgba(136, 19, 55, 0.08);
  }
  .fwb-medallion-col:hover .fwb-chip {
    transform: translateY(1px);
  }
  .fwb-dark .fwb-medallion-col:hover .fwb-chip {
    border-color: rgba(253, 164, 175, 0.55);
    color: #ffffff;
  }
  .fwb-light .fwb-medallion-col:hover .fwb-chip {
    border-color: rgba(225, 29, 72, 0.45);
    color: #be123c;
  }

  /* ── Central Studio Orb ── */
  .fwb-orb-anchor {
    position: absolute;
    z-index: 8;
    width: clamp(82px, 9.8vw, 122px);
    height: clamp(82px, 9.8vw, 122px);
    transform: translate(-50%, -50%);
    display: flex;
    align-items: center;
    justify-content: center;
    transition: left 0.14s ease-out, top 0.14s ease-out;
  }

  .fwb-sonar-ring {
    position: absolute;
    inset: 0;
    border-radius: 999px;
    border: 1px solid rgba(244, 63, 94, 0.42);
    opacity: 0;
    pointer-events: none;
    animation: fwbSonar 4.8s cubic-bezier(0.16, 1, 0.3, 1) infinite;
  }
  .fwb-light .fwb-sonar-ring {
    border-color: rgba(225, 29, 72, 0.30);
  }
  .fwb-sonar-2 { animation-delay: 1.6s; }
  .fwb-sonar-3 { animation-delay: 3.2s; }

  .fwb-orb-halo {
    position: absolute;
    inset: -34%;
    border-radius: 999px;
    background: radial-gradient(
      circle,
      rgba(255, 228, 230, 0.42) 0%,
      rgba(244, 63, 94, 0.44) 30%,
      rgba(159, 18, 57, 0.22) 56%,
      transparent 76%
    );
    filter: blur(22px);
    animation: fwbHaloPulse 4.2s ease-in-out infinite;
    pointer-events: none;
  }
  .fwb-light .fwb-orb-halo {
    background: radial-gradient(
      circle,
      rgba(244, 63, 94, 0.26) 0%,
      rgba(251, 113, 133, 0.16) 44%,
      transparent 74%
    );
  }

  .fwb-orb-hud-a {
    position: absolute;
    inset: -26%;
    width: 152%;
    height: 152%;
    animation: fwbSpinSlow 24s linear infinite;
    pointer-events: none;
  }
  .fwb-orb-hud-b {
    position: absolute;
    inset: -16%;
    width: 132%;
    height: 132%;
    animation: fwbSpinRev 18s linear infinite;
    pointer-events: none;
  }
  .fwb-dark .fwb-orb-hud-a,
  .fwb-dark .fwb-orb-hud-b { color: #fda4af; }
  .fwb-light .fwb-orb-hud-a,
  .fwb-light .fwb-orb-hud-b { color: #be123c; }

  .fwb-orb-sphere {
    position: relative;
    width: 100%;
    height: 100%;
    border-radius: 999px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #ffffff;
    overflow: hidden;
    background: radial-gradient(
      circle at 30% 24%,
      rgba(255, 228, 230, 0.62) 0%,
      rgba(244, 63, 94, 0.80) 26%,
      rgba(159, 18, 57, 0.94) 60%,
      rgba(32, 4, 14, 0.98) 100%
    );
    border: 1.5px solid rgba(255, 228, 230, 0.68);
    box-shadow:
      0 0 0 1px rgba(244, 63, 94, 0.34),
      0 0 38px rgba(244, 63, 94, 0.52),
      0 0 80px rgba(159, 18, 57, 0.34),
      inset 0 10px 24px rgba(255, 255, 255, 0.38),
      inset 0 -12px 26px rgba(12, 0, 5, 0.62);
  }
  .fwb-light .fwb-orb-sphere {
    background: radial-gradient(
      circle at 30% 24%,
      rgba(255, 241, 242, 0.96) 0%,
      rgba(251, 113, 133, 0.92) 28%,
      rgba(225, 29, 72, 0.96) 66%,
      rgba(136, 19, 55, 0.98) 100%
    );
    border-color: rgba(255, 255, 255, 0.92);
    box-shadow:
      0 18px 42px rgba(190, 18, 60, 0.34),
      0 0 0 6px rgba(254, 205, 211, 0.36),
      inset 0 10px 20px rgba(255, 255, 255, 0.56),
      inset 0 -10px 20px rgba(136, 19, 55, 0.42);
  }

  .fwb-orb-spec {
    position: absolute;
    top: 8%;
    left: 16%;
    width: 48%;
    height: 25%;
    border-radius: 999px;
    background: linear-gradient(to bottom, rgba(255, 255, 255, 0.62), rgba(255, 255, 255, 0));
    transform: rotate(-18deg);
    pointer-events: none;
  }

  .fwb-orb-rim {
    position: absolute;
    bottom: 6%;
    right: 12%;
    width: 54%;
    height: 18%;
    border-radius: 999px;
    background: linear-gradient(to top, rgba(255, 228, 230, 0.54), transparent);
    filter: blur(6px);
    transform: rotate(-16deg);
    pointer-events: none;
  }

  /* Bottom editorial caption */
  .fwb-dark .fwb-caption { color: rgba(255, 228, 230, 0.42); }
  .fwb-light .fwb-caption { color: rgba(136, 19, 55, 0.56); }
  .fwb-dark .fwb-caption-core { color: rgba(255, 241, 242, 0.88); }
  .fwb-light .fwb-caption-core { color: #be123c; }
  .fwb-caption-dot {
    width: 4px;
    height: 4px;
    border-radius: 999px;
    background: #f43f5e;
    box-shadow: 0 0 8px rgba(244, 63, 94, 0.8);
  }

  /* Animations */
  .fwb-eq-bar {
    transform-origin: center;
    transform-box: fill-box;
    animation: fwbEqPulse 1.05s ease-in-out infinite alternate;
  }
  .fwb-star-spin {
    transform-origin: 30px 30px;
    animation: fwbSpinSlow 16s linear infinite;
  }
  .fwb-spark-pulse {
    transform-origin: 30px 30px;
    animation: fwbSparkPulse 2.8s ease-in-out infinite;
  }
  .fwb-float-a { animation: fwbFloatA 5.4s ease-in-out infinite; }
  .fwb-float-b { animation: fwbFloatB 6.2s ease-in-out infinite; }
  .fwb-float-c { animation: fwbFloatC 5.8s ease-in-out infinite; }

  @keyframes fwbFloatA {
    0%, 100% { transform: translate(-50%, -50%) translateY(0px); }
    50% { transform: translate(-50%, -50%) translateY(-8px); }
  }
  @keyframes fwbFloatB {
    0%, 100% { transform: translate(-50%, -50%) translateY(2px); }
    50% { transform: translate(-50%, -50%) translateY(-9px); }
  }
  @keyframes fwbFloatC {
    0%, 100% { transform: translate(-50%, -50%) translateY(-2px); }
    50% { transform: translate(-50%, -50%) translateY(7px); }
  }
  @keyframes fwbEqPulse {
    0% { transform: scaleY(0.55); opacity: 0.84; }
    100% { transform: scaleY(1.18); opacity: 1; }
  }
  @keyframes fwbHaloPulse {
    0%, 100% { transform: scale(0.94); opacity: 0.78; }
    50% { transform: scale(1.12); opacity: 1; }
  }
  @keyframes fwbSonar {
    0% { transform: scale(0.95); opacity: 0.65; }
    100% { transform: scale(2.05); opacity: 0; }
  }
  @keyframes fwbNodePulse {
    0% { transform: scale(0.96); opacity: 0.6; }
    100% { transform: scale(1.38); opacity: 0; }
  }
  @keyframes fwbMiniWave {
    0%, 100% { opacity: 0.45; transform: translateY(-50%) scaleX(0.9); }
    50% { opacity: 1; transform: translateY(-50%) scaleX(1.12); }
  }
  @keyframes fwbSparkPulse {
    0%, 100% { transform: scale(0.92); opacity: 0.9; }
    50% { transform: scale(1.08); opacity: 1; }
  }
  @keyframes fwbSpinSlow {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }
  @keyframes fwbSpinRev {
    from { transform: rotate(360deg); }
    to { transform: rotate(0deg); }
  }

  @media (prefers-reduced-motion: reduce) {
    .fwb-float-a,
    .fwb-float-b,
    .fwb-float-c,
    .fwb-eq-bar,
    .fwb-orb-halo,
    .fwb-orb-hud-a,
    .fwb-orb-hud-b,
    .fwb-sonar-ring,
    .fwb-medallion-pulse,
    .fwb-mini-wave,
    .fwb-spark-pulse,
    .fwb-star-spin {
      animation: none !important;
    }
  }
</style>
