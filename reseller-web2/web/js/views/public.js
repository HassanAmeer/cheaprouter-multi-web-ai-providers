// Public marketing site: landing, pricing, models, docs and contact.
import { api } from '../api.js'
import {
  esc,
  icon,
  emptyState,
  formatMoney,
  formatNumber,
  categoryIcon,
  copyText,
  toast,
} from '../ui.js'

function codeBlock(code) {
  return `<div class="code-block" data-code="${esc(code)}">${esc(code)}<button type="button" class="btn btn-ghost btn-sm copy-code" data-copy>${icon('copy', 13)} Copy</button></div>`
}

function bindCopy(root) {
  root.querySelectorAll('[data-copy]').forEach((button) => {
    button.addEventListener('click', () => {
      const block = button.closest('[data-code]')
      if (block) copyText(block.dataset.code || '')
    })
  })
}

const PROVIDERS = ['OpenAI', 'Anthropic', 'Google Gemini', 'Meta Llama', 'Mistral', 'DeepSeek', 'Qwen', 'xAI Grok', 'Cohere', 'Stability', 'ElevenLabs', 'Whisper', 'Tavily', 'Jina']

const FEATURES = [
  ['zap', 'One API, every model', 'OpenAI, Anthropic and Gemini-compatible endpoints in front of every upstream provider.'],
  ['layers', 'Multi-provider routing', 'Connect many providers and accounts. Requests are routed, translated and counted.'],
  ['chart', 'Real usage analytics', 'Requests, tokens, cost and top models per user, key and project.'],
  ['key', 'Keys, plans and limits', 'Per-user API keys, monthly token quotas, RPM limits and plan allow-lists.'],
  ['server', 'Custom providers', 'Users can register their own OpenAI-compatible providers from the dashboard.'],
  ['shield', 'Admin control', 'One admin panel for users, plans, models, deal requests and gateway settings.'],
]

export async function landing(root, ctx) {
  const site = ctx.state.site || {}
  const siteName = site.name || 'VECT'
  let modelList = []
  try {
    const res = await api.panel.models()
    modelList = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : []
  } catch {
    modelList = []
  }
  if (!modelList.length) {
    try {
      const fallback = await api.models()
      modelList = fallback?.models || []
    } catch {
      modelList = []
    }
  }

  const normalize = (m) => {
    const id = m.forShowModelName || m.name || m.id || 'unknown-model'
    const provider = m.provider || m.providerId || m.owned_by || (String(id).includes('/') ? String(id).split('/')[0] : 'ai')
    const category = String(m.category || 'text').toLowerCase()
    const inPrice = Number(m.forShowInputPrice ?? m.inputPrice ?? m.input_price ?? 0)
    const outPrice = Number(m.forShowOutputPrice ?? m.outputPrice ?? m.output_price ?? 0)
    const ctxWin = Number(m.forShowContextWindow ?? m.contextWindow ?? m.context ?? 0)
    const isFree = Boolean(m.isFree || (inPrice === 0 && outPrice === 0))
    return { id, provider, category, inPrice, outPrice, ctxWin, isFree }
  }

  const items = modelList.map(normalize)
  const categories = ['all', ...Array.from(new Set(items.map((m) => m.category)))]
  const formatCat = (cat) => {
    if (cat === 'all') return '⊞ All'
    if (cat === 'tts' || cat === 'stt') return cat.toUpperCase()
    return cat.charAt(0).toUpperCase() + cat.slice(1)
  }
  const tilePalette = ['#2563eb', '#f59e0b', '#10b981', '#8b5cf6', '#ef4444', '#06b6d4', '#ec4899', '#84cc16']
  const tileColor = (str) => {
    let h = 0
    for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0
    return tilePalette[h % tilePalette.length]
  }
  const tileLabel = (str) => String(str || 'AI').replace(/[^a-zA-Z0-9]/g, '').slice(0, 2).toUpperCase() || 'AI'
  
  const showcase = (items.length ? items : []).slice(0, 12)
  const featured = (items.length ? items : PROVIDERS.map((p) => ({ provider: p, id: p, category: 'text', inPrice: 0, outPrice: 0, isFree: false }))).slice(0, 9)
  const totalModels = items.length || featured.length
  const arrow = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>'

  const renderCards = (list) => {
    if (!list.length) return `<div class="vect-empty"><strong>No models found</strong>Try a different filter or search query.</div>`
    return list
      .map((m) => {
        const bg = tileColor(m.provider)
        const shortName = m.id.includes('/') ? m.id.split('/').pop() : m.id
        return `
        <div class="vect-card">
          <div class="vect-avatar-col">
            <div class="vect-avatar" style="background:${bg}">${esc(tileLabel(m.provider))}</div>
            <span class="vect-pct ${m.isFree ? 'free' : ''}">${m.isFree ? 'FREE' : `$${m.inPrice.toFixed(2)}`}</span>
          </div>
          <div class="vect-card-body">
            <div class="vect-card-head">
              <div class="vect-card-title">
                <strong title="${esc(m.id)}">${esc(shortName)}</strong>
                <span>${esc(m.provider)} · ${esc(m.id)}</span>
              </div>
              <span class="vect-pill ${m.isFree ? 'free' : ''}">${esc(formatCat(m.category).replace('⊞ ', ''))}</span>
            </div>
            <div class="vect-metrics">
              <div><small>Input / 1M${m.ctxWin ? ` · ${m.ctxWin >= 1000 ? `${Math.round(m.ctxWin / 1000)}K` : m.ctxWin}` : ''}</small><strong>${m.isFree ? '$0.00' : `$${m.inPrice.toFixed(2)}`}</strong></div>
              <div><small>Output / 1M TOKENS</small><strong>${m.isFree ? '$0.00' : `$${m.outPrice.toFixed(2)}`}</strong></div>
            </div>
            <div class="vect-card-foot"><span>${esc(m.provider)}</span><a class="go" href="/register" data-link>Get key ${arrow}</a></div>
          </div>
        </div>`
      })
      .join('')
  }

  const slides = [
    { id: 'post-quantum', eyebrow: 'POST-QUANTUM', partner: 'POST-QUANTUM', title: 'Post-Quantum Launches', desc: 'X Layer verifies one ML-DSA-65 permit for each launch.', cta: 'Try verification', href: '/models' },
    { id: 'okb', eyebrow: 'PQ-20', partner: 'PQ-20', title: 'PQ-20 Inscriptions', desc: 'A fair, transparent token launch standard on X Layer.', cta: 'Inscribe now', href: '/models' },
    { id: 'xstocks', eyebrow: 'xStocks', partner: 'xStocks', title: 'Hold Memes. Earn xStocks.', desc: 'Hold memecoins, earn tokenized stocks as rewards.', cta: 'Explore xStocks', href: '/models' },
    { id: 'fair-launch', eyebrow: 'Fair Launch', partner: 'Fair Launch', title: 'Same Price. Every Share.', desc: 'Everyone mints at the same price — no presale, no sniping.', cta: 'Join fair launch', href: '/models' },
  ]
  const XS_LEFT = ['NVDAx', 'SPYx', 'MSFTx', 'METAx', 'NVDAx', 'SPYx', 'MSFTx', 'METAx']
  const XS_RIGHT = ['SPYx', 'MSFTx', 'METAx', 'NVDAx', 'SPYx', 'MSFTx', 'METAx', 'NVDAx']
  const XS_HI = new Set(['NVDAx'])
  const LOT_DELAYS = [0, .12, .24, .36, .48, .6, .72, .84, .96, 1.08, null, null, .16, .28, .4, .52, .64, .76, .88, 1, 1.12, null, null, null, .32, .44, .56, .68, .8, .92, 1.04, null, null, null, null, null]
  const snowFlakes = [
    'left:3%;--size:4px;--drift:-35px;--fade:0.5;animation-duration:7s;animation-delay:-0s',
    'left:41%;--size:5px;--drift:2px;--fade:0.8;animation-duration:12s;animation-delay:-3s',
    'left:80%;--size:6px;--drift:-31px;--fade:0.6;animation-duration:9s;animation-delay:-6s',
    'left:18%;--size:7px;--drift:6px;--fade:0.9;animation-duration:14s;animation-delay:-9s',
    'left:57%;--size:8px;--drift:-27px;--fade:0.7;animation-duration:11s;animation-delay:-2s',
    'left:95%;--size:9px;--drift:10px;--fade:0.5;animation-duration:8s;animation-delay:-0s',
    'left:34%;--size:4px;--drift:-23px;--fade:0.8;animation-duration:13s;animation-delay:-6s',
    'left:72%;--size:5px;--drift:14px;--fade:0.6;animation-duration:10s;animation-delay:-2s',
    'left:11%;--size:6px;--drift:-19px;--fade:0.9;animation-duration:7s;animation-delay:-5s',
    'left:49%;--size:7px;--drift:18px;--fade:0.7;animation-duration:12s;animation-delay:-5s',
    'left:88%;--size:8px;--drift:-11px;--fade:0.6;animation-duration:8s;animation-delay:-4s',
    'left:26%;--size:9px;--drift:22px;--fade:0.8;animation-duration:11s;animation-delay:-7s',
    'left:64%;--size:4px;--drift:-15px;--fade:0.5;animation-duration:9s;animation-delay:-1s',
    'left:6%;--size:5px;--drift:8px;--fade:0.7;animation-duration:13s;animation-delay:-8s',
    'left:91%;--size:6px;--drift:-28px;--fade:0.9;animation-duration:12s;animation-delay:-3s',
    'left:38%;--size:7px;--drift:12px;--fade:0.6;animation-duration:10s;animation-delay:-6s',
    'left:75%;--size:8px;--drift:-6px;--fade:0.8;animation-duration:7s;animation-delay:-2s',
    'left:22%;--size:9px;--drift:16px;--fade:0.5;animation-duration:14s;animation-delay:-9s',
    'left:53%;--size:4px;--drift:-19px;--fade:0.7;animation-duration:11s;animation-delay:-5s',
    'left:84%;--size:5px;--drift:4px;--fade:0.9;animation-duration:9s;animation-delay:-4s',
    'left:15%;--size:6px;--drift:-24px;--fade:0.6;animation-duration:12s;animation-delay:-1s',
    'left:46%;--size:7px;--drift:20px;--fade:0.8;animation-duration:8s;animation-delay:-7s',
    'left:69%;--size:8px;--drift:-9px;--fade:0.5;animation-duration:13s;animation-delay:-3s',
    'left:97%;--size:9px;--drift:14px;--fade:0.7;animation-duration:10s;animation-delay:-6s',
    'left:31%;--size:4px;--drift:-13px;--fade:0.9;animation-duration:7s;animation-delay:-2s',
    'left:58%;--size:5px;--drift:26px;--fade:0.6;animation-duration:11s;animation-delay:-8s',
  ]
  const pq20Glyphs = [
    '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/></svg>',
    '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M4 7h13M13 3l4 4-4 4M20 17H7M11 13l-4 4 4 4"/></svg>',
    '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z"/><path d="m9 12 2 2 4-4"/></svg>',
  ]
  const pq20Cards = [
    { seq: '01', tag: 'TAX', title: 'Token tax', sub: '1% – 5%', cls: '' },
    { seq: '02', tag: 'SWAP', title: 'Convert', sub: 'Uniswap V2', cls: 'hi' },
    { seq: '03', tag: 'OKB', title: 'Claim OKB', sub: 'TaxVault', cls: 'green' },
  ]
  const pq20Arrow = '<svg class="vect-pq20-arrow" viewBox="0 0 20 12" fill="none" stroke="#8b93a5" stroke-width="1.4" aria-hidden="true"><path d="M1 6h16M13 2l4 4-4 4"/></svg>'
  const xsTrack = (syms, dir) => `<div class="vect-xs-track vect-xs-${dir}">${[0, 1].map(() => `<div class="vect-xs-group">${syms.map((sym) => `<div class="vect-xs-card ${XS_HI.has(sym) ? 'hi' : ''}"><img src="/xstocks/${sym}.webp" alt="" width="38" height="38" loading="eager" /><span>${sym}</span></div>`).join('')}</div>`).join('')}</div>`
  const renderStage = (s) => {
    if (s.id === 'okb') return `<div class="vect-pq20-board"><div class="vect-pq20-row">${pq20Cards.map((c, ci) => `${ci ? pq20Arrow : ''}<div class="vect-pq20-card ${c.cls}"><div class="vect-pq20-card-top" style="display:flex;align-items:center;justify-content:space-between;width:100%"><span class="vect-pq20-seq">${c.seq}</span><span class="vect-pq20-tag">${c.tag}</span></div><div class="vect-pq20-glyph">${pq20Glyphs[ci]}</div><div class="vect-pq20-card-foot"><b>${c.title}</b><small>${c.sub}</small></div></div>`).join('')}</div></div>`
    if (s.id === 'xstocks') return `<div class="vect-xs-viewport">${xsTrack(XS_LEFT, 'left')}${xsTrack(XS_RIGHT, 'right')}</div>`
    if (s.id === 'fair-launch') return `<div class="vect-fair-matrix"><div class="vect-lot-grid">${LOT_DELAYS.map((d) => d === null ? '<span class="vect-lot-cell"></span>' : `<span class="vect-lot-cell active" style="--d:${d}s"></span>`).join('')}</div><div class="vect-lot-bar"><span class="vect-lot-bar-sale"></span><span class="vect-lot-bar-pool"></span></div><div class="vect-lot-legend"><span class="vect-lot-legend-sale">50% SALE</span><span>50% POOL</span><span class="vect-lot-legend-ratio">1:1</span></div></div>`
    return ''
  }
  const stagePlane = (s) => `<div class="vect-stage-plane ${s.id === 'post-quantum' || s.id === 'okb' ? 'vect-stage-blueprint' : ''}"></div><svg class="vect-stage-vector" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><line x1="10" y1="0" x2="0" y2="100" stroke="#FF8A1E" stroke-opacity="0.52" stroke-width="1.2" vector-effect="non-scaling-stroke"></line></svg>`
  let slideIdx = 0
  const renderSlide = (i) => {
    const s = slides[i]
    return `
      <div class="vect-banner-body">
        <span class="vect-banner-eyebrow">${esc(s.eyebrow)} <span class="vect-banner-sep">·</span> <span class="vect-banner-partner">${esc(s.partner)}</span></span>
        <h1 class="vect-banner-title">${esc(s.title)}</h1>
        <p class="vect-banner-desc">${esc(s.desc)}</p>
      </div>
      <div class="vect-banner-foot">
        <span class="vect-slide-count"><b>${String(i + 1).padStart(2, '0')}</b> / ${String(slides.length).padStart(2, '0')}</span>
        <span class="vect-slide-bars">${slides.map((_, bi) => `<button type="button" class="vect-slide-bar ${bi === i ? 'active' : ''}" data-slide="${bi}" aria-label="Slide ${bi + 1}"></button>`).join('')}</span>
        <span class="vect-banner-cta">${esc(s.cta)} ${arrow}</span>
      </div>`
  }

  const me = ctx?.state?.me
  const walletCta = me
    ? `<a class="vect-wallet-link" href="${me.role === 'admin' ? '/admin' : '/dashboard'}" data-link><span>${esc(me.name || 'Account')}</span></a>`
    : `<a class="vect-wallet-link" href="/register" data-link><span>Get API Key</span><span class="header-create-arrow" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg></span></a>`

  root.innerHTML = `
  <div class="vect-page">
    <header class="vect-header">
      <div class="vect-wrap-x vect-header-inner">
        <a href="/" data-link aria-label="${esc(siteName)}" style="display:inline-flex;align-items:center;flex-shrink:0"><svg viewBox="0 6 224 52" class="brand-full" fill="none" aria-label="VECT" role="img"><g transform="translate(-3.4 0)" class="vect-brand-mark"><path d="M33.08 36.53 L41.72 15.19 C42.94 12.18 46.17 10.00 49.42 10.00 L56.12 10.00 C58.23 10.00 58.97 11.10 58.18 13.06 L44.64 46.50 L36.20 49.40 L35.80 46.65 L37.60 46.65 C41.80 46.65 43.65 42.39 45.23 38.50 L50.38 25.79 A4.78 4.78 0 0 0 41.52 22.21 L34.40 39.80 Z" fill="var(--accent, #FF8A1E)"></path><path d="M5.82 13.06 C5.03 11.10 5.77 10.00 7.88 10.00 L14.58 10.00 C17.83 10.00 21.06 12.18 22.28 15.19 L31.52 38.00 C33.17 42.08 34.40 46.65 37.60 46.65 C42.60 47.45 45.58 44.17 46.78 41.20 L44.15 47.70 C42.67 51.35 38.74 54.00 34.80 54.00 L29.20 54.00 C25.26 54.00 21.33 51.35 19.85 47.70 Z" fill="#FFFFFF"></path></g><g fill="currentColor"><path d="M71.90 19.00 H76.85 C77.38 19.00 77.78 19.28 78.02 19.78 L87.34 38.76 C87.68 39.44 88.52 39.44 88.86 38.76 L98.18 19.78 C98.42 19.28 98.82 19.00 99.35 19.00 H104.30 C105.08 19.00 105.48 19.62 105.12 20.32 L93.80 42.60 C92.88 44.36 91.42 45.00 89.62 45.00 H86.58 C84.78 45.00 83.32 44.36 82.40 42.60 L71.08 20.32 C70.72 19.62 71.12 19.00 71.90 19.00 Z"></path><path d="M120.80 19.00 H142.35 C142.82 19.00 143.20 19.38 143.20 19.85 V23.15 C143.20 23.62 142.82 24.00 142.35 24.00 H121.20 C118.88 24.00 117.30 25.40 117.30 27.60 V29.50 H140.45 C140.92 29.50 141.30 29.88 141.30 30.35 V33.65 C141.30 34.12 140.92 34.50 140.45 34.50 H117.30 V36.40 C117.30 38.60 118.88 40.00 121.20 40.00 H142.35 C142.82 40.00 143.20 40.38 143.20 40.85 V44.15 C143.20 44.62 142.82 45.00 142.35 45.00 H120.80 C114.90 45.00 112.10 42.05 112.10 36.25 V27.75 C112.10 21.95 114.90 19.00 120.80 19.00 Z"></path><path d="M160.35 19.00 H181.45 C181.92 19.00 182.30 19.38 182.30 19.85 V23.15 C182.30 23.62 181.92 24.00 181.45 24.00 H160.75 C157.95 24.00 156.25 25.75 156.25 28.55 V35.45 C156.25 38.25 157.95 40.00 160.75 40.00 H181.45 C181.92 40.00 182.30 40.38 182.30 40.85 V44.15 C182.30 44.62 181.92 45.00 181.45 45.00 H160.35 C154.15 45.00 151.05 41.75 151.05 35.60 V28.40 C151.05 22.25 154.15 19.00 160.35 19.00 Z"></path><path d="M189.45 19.00 H219.15 C219.62 19.00 220.00 19.38 220.00 19.85 V23.15 C220.00 23.62 219.62 24.00 219.15 24.00 H206.90 V44.15 C206.90 44.62 206.52 45.00 206.05 45.00 H202.55 C202.08 45.00 201.70 44.62 201.70 44.15 V24.00 H189.45 C188.98 24.00 188.60 23.62 188.60 23.15 V19.85 C188.60 19.38 188.98 19.00 189.45 19.00 Z"></path></g></svg> <svg viewBox="4 8 56 48" class="brand-compact" fill="none" aria-hidden="true"><path d="M33.08 36.53 L41.72 15.19 C42.94 12.18 46.17 10.00 49.42 10.00 L56.12 10.00 C58.23 10.00 58.97 11.10 58.18 13.06 L44.64 46.50 L36.20 49.40 L35.80 46.65 L37.60 46.65 C41.80 46.65 43.65 42.39 45.23 38.50 L50.38 25.79 A4.78 4.78 0 0 0 41.52 22.21 L34.40 39.80 Z" fill="var(--accent, #FF8A1E)"></path><path d="M5.82 13.06 C5.03 11.10 5.77 10.00 7.88 10.00 L14.58 10.00 C17.83 10.00 21.06 12.18 22.28 15.19 L31.52 38.00 C33.17 42.08 34.40 46.65 37.60 46.65 C42.60 47.45 45.58 44.17 46.78 41.20 L44.15 47.70 C42.67 51.35 38.74 54.00 34.80 54.00 L29.20 54.00 C25.26 54.00 21.33 51.35 19.85 47.70 Z" fill="#FFFFFF"></path></svg></a>
        <nav aria-label="Primary">
          <a href="/" data-link class="active"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg> Discover</a>
          <a href="/models" data-link><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/></svg> Models<span class="vect-nav-soon">New</span></a>
          <a href="/pricing" data-link><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></svg> Pricing</a>
          <a href="/docs" data-link><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg> Guide</a>
        </nav>
        <a class="vect-header-create" href="/register" data-link>Get API Key <span class="arw"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg></span></a>
        <label class="vect-open-search"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg><input id="vect-search" class="vect-search-input" type="search" placeholder="Search models or providers" autocomplete="off" /><kbd>/</kbd></label>
        <a class="vect-social-x" href="#" onclick="return false" aria-label="Community"><svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.9 2H22l-6.8 7.8L23.2 22h-6.3l-4.9-6.4L6.4 22H3.3l7.3-8.3L2.8 2h6.4l4.4 5.9L18.9 2zm-1.1 18h1.7L7.1 3.9H5.3L17.8 20z"/></svg></a>
        <button type="button" class="vect-lang" aria-label="Language"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg> EN <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
        ${walletCta}
      </div>
    </header>

    <main>
      <div class="vect-xmas-lights" aria-hidden="true"></div>
      <section class="vect-hero-band">
        <div class="vect-wrap-x vect-hero-inner">
          <div class="vect-banner" id="vect-banner" style="--slide-count:4;--slide-idx:0">
            <span class="vect-reg tl"><svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M1 8V1h7M13 6v7H6" stroke="currentColor" stroke-width="1.3"/></svg></span><span class="vect-reg tr"><svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M1 8V1h7M13 6v7H6" stroke="currentColor" stroke-width="1.3"/></svg></span><span class="vect-reg bl"><svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M1 8V1h7M13 6v7H6" stroke="currentColor" stroke-width="1.3"/></svg></span><span class="vect-reg br"><svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M1 8V1h7M13 6v7H6" stroke="currentColor" stroke-width="1.3"/></svg></span>
            <div class="vect-banner-copy" id="vect-banner-copy">${renderSlide(0)}</div>
            <div class="vect-xmas-snow" aria-hidden="true">${snowFlakes.map((f) => `<i style="${f}"></i>`).join('')}</div>
            <div class="vect-banner-stage" aria-hidden="true">
              ${stagePlane(slides[0])}
              <div id="vect-stage-dyn">${renderStage(slides[0])}</div>
              <div class="vect-pq-board" id="vect-static-pq">
                <div class="vect-pq-schematic">
                  <div class="vect-pq-stage-in">
                    <div class="vect-pq-col">
                      <div class="vect-pq-node"><span>REQUEST</span><b>One API Key</b><span class="vect-pq-node-foot"><small>OpenAI-compatible</small><span class="vect-pq-leds"><i class="on"></i><i class="on"></i><i class="on"></i><i class="on"></i><i></i></span></span></div>
                      <div class="vect-pq-node hi"><span>ROUTER</span><b>Smart Routing</b><span class="vect-pq-node-foot"><small>Multi-provider</small><span class="vect-pq-leds"><i class="hi"></i><i class="hi"></i><i class="hi"></i><i class="hi"></i><i class="hi"></i></span></span></div>
                    </div>
                    <svg class="vect-pq-bus" viewBox="0 0 72 132" fill="none" aria-hidden="true"><path d="M0 30 H30 M0 66 H30 M0 102 H30 M30 30 V102" stroke="#343a4a" stroke-width="1.2"/><path class="vect-pq-pulse" d="M0 30 H30" stroke="#2CE57D" stroke-width="1.4" pathLength="100"/><path class="vect-pq-pulse" d="M0 102 H30" stroke="#2CE57D" stroke-width="1.4" pathLength="100"/><path d="M42 30 H72 M42 66 H72 M42 102 H72 M42 30 V102" stroke="#3a3a3a" stroke-width="1.2"/><path class="vect-pq-pulse-out" d="M42 30 H72 M42 66 H72 M42 102 H72" stroke="#2CE57D" stroke-width="1.4" pathLength="100"/><circle cx="30" cy="30" r="2.2" fill="#8c94a3"/><circle cx="30" cy="102" r="2.2" fill="#8c94a3"/><circle cx="42" cy="30" r="2.2" fill="#ff8a1e"/><circle cx="42" cy="102" r="2.2" fill="#ff8a1e"/><circle cx="36" cy="66" r="2.6" fill="#ff8a1e"/></svg>
                    <div class="vect-pq-hub-wrap">
                      <div class="vect-pq-hub"><svg viewBox="4 8 56 48"  fill="none" aria-hidden="true"><path d="M33.08 36.53 L41.72 15.19 C42.94 12.18 46.17 10.00 49.42 10.00 L56.12 10.00 C58.23 10.00 58.97 11.10 58.18 13.06 L44.64 46.50 L36.20 49.40 L35.80 46.65 L37.60 46.65 C41.80 46.65 43.65 42.39 45.23 38.50 L50.38 25.79 A4.78 4.78 0 0 0 41.52 22.21 L34.40 39.80 Z" fill="var(--accent, #FF8A1E)"></path><path d="M5.82 13.06 C5.03 11.10 5.77 10.00 7.88 10.00 L14.58 10.00 C17.83 10.00 21.06 12.18 22.28 15.19 L31.52 38.00 C33.17 42.08 34.40 46.65 37.60 46.65 C42.60 47.45 45.58 44.17 46.78 41.20 L44.15 47.70 C42.67 51.35 38.74 54.00 34.80 54.00 L29.20 54.00 C25.26 54.00 21.33 51.35 19.85 47.70 Z" fill="#FFFFFF"></path></svg></div>
                      <span class="vect-pq-caption"><span class="vect-pq-dot"></span>${esc((siteName.split(' ')[0] || 'VECT').toUpperCase())} HUB</span>
                    </div>
                    <svg class="vect-pq-bus" viewBox="0 0 72 132" fill="none" aria-hidden="true"><path d="M0 30 H30 M0 66 H30 M0 102 H30 M30 30 V102" stroke="#343a4a" stroke-width="1.2"/><path class="vect-pq-pulse" d="M0 30 H30" stroke="#2CE57D" stroke-width="1.4" pathLength="100"/><path class="vect-pq-pulse" d="M0 102 H30" stroke="#2CE57D" stroke-width="1.4" pathLength="100"/><path d="M42 30 H72 M42 66 H72 M42 102 H72 M42 30 V102" stroke="#3a3a3a" stroke-width="1.2"/><path class="vect-pq-pulse-out" d="M42 30 H72 M42 66 H72 M42 102 H72" stroke="#2CE57D" stroke-width="1.4" pathLength="100"/><circle cx="30" cy="30" r="2.2" fill="#8c94a3"/><circle cx="30" cy="102" r="2.2" fill="#8c94a3"/><circle cx="42" cy="30" r="2.2" fill="#ff8a1e"/><circle cx="42" cy="102" r="2.2" fill="#ff8a1e"/><circle cx="36" cy="66" r="2.6" fill="#ff8a1e"/></svg>
                    <div class="vect-pq-col-out">
                      <div class="vect-pq-out-node"><span class="vect-pq-out-tag">TEXT · CODE</span><b>GPT · Claude · Gemini</b><small><span class="vect-pq-sub-pip"></span>Streaming</small></div>
                      <div class="vect-pq-out-node"><span class="vect-pq-out-tag">IMAGE · AUDIO</span><b>Vision · TTS · STT</b><small><span class="vect-pq-sub-pip"></span>Embeddings</small></div>
                    </div>
                  </div>
                </div>
                <div class="vect-pq-foot-bar"><span class="vect-pq-bar-slate"></span><span class="vect-pq-bar-orange"></span><span class="vect-pq-bar-green"></span></div>
                <div class="vect-pq-foot-legend"><span class="vect-pq-leg-left">REQUEST</span><span class="vect-pq-leg-mid">ROUTED</span><span class="vect-pq-leg-right">DELIVERED</span></div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="vect-wrap-x vect-board">
        <div class="vect-tools">
          <div class="vect-filter-tabs" role="tablist" aria-label="Model categories">
            ${categories.map((cat, i) => `<button type="button" role="tab" class="vect-f-tab ${i === 0 ? 'active' : ''}" data-cat="${esc(cat)}" aria-selected="${i === 0}">${esc(formatCat(cat))}</button>`).join('')}
          </div>
          <div class="vect-options">
            <span class="vect-count"><b id="vect-count">${items.length}</b> models</span>
            <div class="vect-quotes" role="group" aria-label="Price unit">
              <button type="button" data-quote="USD" aria-pressed="true">USD</button>
              <button type="button" data-quote="1M" aria-pressed="false">1M</button>
            </div>
            <button type="button" class="vect-icon-btn" id="vect-refresh" aria-label="Refresh models" title="Refresh"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg></button>
            <a class="vect-icon-btn" href="/pricing" data-link aria-label="Pricing" title="Pricing"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg></a>
          </div>
        </div>
        <div class="vect-grid" id="vect-grid">${renderCards(featured.slice(0, 9))}</div>
      </section>
    </main>

    <footer class="vect-footer">
      <div class="vect-wrap-x vect-footer-bar">
        <div class="vect-footer-left">
          <a class="vect-footer-mark" href="/" data-link aria-label="${esc(siteName)}"><svg viewBox="4 8 56 48" class="brand-compact" fill="none" aria-hidden="true"><path d="M33.08 36.53 L41.72 15.19 C42.94 12.18 46.17 10.00 49.42 10.00 L56.12 10.00 C58.23 10.00 58.97 11.10 58.18 13.06 L44.64 46.50 L36.20 49.40 L35.80 46.65 L37.60 46.65 C41.80 46.65 43.65 42.39 45.23 38.50 L50.38 25.79 A4.78 4.78 0 0 0 41.52 22.21 L34.40 39.80 Z" fill="var(--accent, #FF8A1E)"></path><path d="M5.82 13.06 C5.03 11.10 5.77 10.00 7.88 10.00 L14.58 10.00 C17.83 10.00 21.06 12.18 22.28 15.19 L31.52 38.00 C33.17 42.08 34.40 46.65 37.60 46.65 C42.60 47.45 45.58 44.17 46.78 41.20 L44.15 47.70 C42.67 51.35 38.74 54.00 34.80 54.00 L29.20 54.00 C25.26 54.00 21.33 51.35 19.85 47.70 Z" fill="#FFFFFF"></path></svg></a>
          <span>© ${new Date().getFullYear()} ${esc(siteName)}</span><i>·</i><span>One API</span>
          <span class="vect-xmas"><i>· </i>Live models · ${totalModels} available</span>
        </div>
        <div class="vect-footer-right">
          <p>Token trading carries volatility risk. Always verify model &amp; price before calling.</p>
          <a href="#" onclick="return false" class="vect-footer-social" aria-label="Community"><svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.9 2H22l-6.8 7.8L23.2 22h-6.3l-4.9-6.4L6.4 22H3.3l7.3-8.3L2.8 2h6.4l4.4 5.9L18.9 2zm-1.1 18h1.7L7.1 3.9H5.3L17.8 20z"/></svg></a>
        </div>
      </div>
    </footer>

    <nav class="vect-mobile-nav" aria-label="Mobile">
      <a href="/" data-link class="active"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg> Discover</a>
      <a href="/models" data-link><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/></svg> Models</a>
      <a href="/pricing" data-link><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></svg> Pricing</a>
      <a href="/docs" data-link><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg> Guide</a>
    </nav>
  </div>`

  let activeCat = 'all'
  let query = ''
  const grid = root.querySelector('#vect-grid')
  const countEl = root.querySelector('#vect-count')
  const applyFilter = () => {
    const filtered = items.filter((m) => {
      const catOk = activeCat === 'all' || m.category === activeCat
      const qOk = !query || m.id.toLowerCase().includes(query) || m.provider.toLowerCase().includes(query)
      return catOk && qOk
    })
    if (grid) grid.innerHTML = renderCards(filtered)
    if (countEl) countEl.textContent = String(filtered.length)
  }
  root.querySelectorAll('.vect-f-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      root.querySelectorAll('.vect-f-tab').forEach((b) => { b.classList.remove('active'); b.setAttribute('aria-selected', 'false') })
      btn.classList.add('active'); btn.setAttribute('aria-selected', 'true')
      activeCat = btn.dataset.cat || 'all'
      applyFilter()
    })
  })
  const searchInput = root.querySelector('#vect-search')
  searchInput?.addEventListener('input', () => { query = searchInput.value.trim().toLowerCase(); applyFilter() })
  root.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement !== searchInput) { e.preventDefault(); searchInput?.focus() }
  })
  root.querySelector('#vect-refresh')?.addEventListener('click', () => { toast('Models refreshed from router') })
  root.querySelectorAll('[data-quote]').forEach((btn) => {
    btn.addEventListener('click', () => {
      root.querySelectorAll('[data-quote]').forEach((b) => b.setAttribute('aria-pressed', 'false'))
      btn.setAttribute('aria-pressed', 'true')
    })
  })
  const bannerEl = root.querySelector('#vect-banner')
  const bannerCopy = root.querySelector('#vect-banner-copy')
  const stageDyn = root.querySelector('#vect-stage-dyn')
  const stagePlaneEl = root.querySelector('.vect-stage-plane')
  const staticPq = root.querySelector('#vect-static-pq')
  const goSlide = (i) => {
    slideIdx = ((i % slides.length) + slides.length) % slides.length
    if (bannerEl) bannerEl.style.setProperty('--slide-idx', String(slideIdx))
    if (bannerCopy) bannerCopy.innerHTML = renderSlide(slideIdx)
    const cur = slides[slideIdx]
    if (stageDyn) stageDyn.innerHTML = renderStage(cur)
    if (stagePlaneEl) stagePlaneEl.className = 'vect-stage-plane' + (cur.id === 'post-quantum' || cur.id === 'okb' ? ' vect-stage-blueprint' : '')
    if (staticPq) staticPq.style.display = cur.id === 'post-quantum' ? '' : 'none'
    if (bannerEl && !bannerEl.classList.contains('paused')) {
      const bar = bannerCopy?.querySelector('.vect-slide-bar.active')
      if (bar) { bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = '' }
    }
  }
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  let slideTimer = null
  let hoverPause = false
  let clickPause = false
  const clearSlideTimer = () => { if (slideTimer) { clearTimeout(slideTimer); slideTimer = null } }
  const startSlideTimer = () => {
    if (reduceMotion || hoverPause || clickPause) return
    clearSlideTimer()
    slideTimer = setTimeout(() => goSlide(slideIdx + 1), 6500)
  }
  const syncPaused = () => bannerEl?.classList.toggle('paused', hoverPause || clickPause)
  if (!reduceMotion) {
    startSlideTimer()
    bannerEl?.addEventListener('mouseenter', () => { hoverPause = true; syncPaused(); clearSlideTimer() })
    bannerEl?.addEventListener('mouseleave', () => { hoverPause = false; syncPaused(); startSlideTimer() })
    bannerEl?.addEventListener('focusin', () => { hoverPause = true; syncPaused(); clearSlideTimer() })
    bannerEl?.addEventListener('focusout', () => { hoverPause = false; syncPaused(); startSlideTimer() })
  }
  bannerCopy?.addEventListener('click', (e) => {
    const bar = e.target.closest('[data-slide]')
    if (bar) {
      goSlide(Number(bar.dataset.slide))
      clickPause = false
      bannerEl?.classList.remove('paused')
      if (!reduceMotion) startSlideTimer()
    }
  })
  bannerEl?.addEventListener('click', (e) => {
    if (e.target.closest('[data-slide]')) return
    clickPause = !clickPause
    syncPaused()
    if (clickPause) clearSlideTimer(); else startSlideTimer()
  })
}

export async function pricing(root, ctx) {
  const { plans } = await api.plans()
  const contactDeal = ctx.state.site?.contactDealOnly !== false
  const siteName = ctx.state.site?.name || 'RouterHub'
  const calcModels = [
    { id: 'gpt', name: 'GPT-4o', directPerM: 12.0, ourPerM: 0.897 },
    { id: 'opus', name: 'Claude Opus', directPerM: 15.0, ourPerM: 1.95 },
    { id: 'gemini', name: 'Gemini 2.5 Pro', directPerM: 10.0, ourPerM: 0.9 },
    { id: 'sonnet', name: 'Claude Sonnet', directPerM: 9.0, ourPerM: 1.1 },
    { id: 'deepseek', name: 'DeepSeek R1', directPerM: 6.0, ourPerM: 0.45 },
    { id: 'flash', name: 'Gemini Flash', directPerM: 2.5, ourPerM: 0.25 },
  ]
  const tokenSteps = [1, 5, 10, 25, 50, 100, 250, 500, 1000]
  const fmtTok = (m) => (m >= 1000 ? `${m / 1000}B` : `${m}M`)
  const fmtUsd = (n) => (n >= 100 ? `$${Math.round(n).toLocaleString()}` : `$${n.toFixed(2)}`)

  root.innerHTML = `
  <section class="rh-pricing-hero">
    <div class="container">
      <div class="rh-pill-badge"><span class="rh-dot"></span> Up to 92% cheaper than direct APIs</div>
      <h1 class="rh-pricing-title">AI API pricing by model</h1>
      <p class="rh-pricing-meta">By ${esc(siteName)} · Pick a model and estimate your monthly token bill.</p>

      <div class="rh-calc-card">
        <div class="rh-calc-left">
          <div class="rh-calc-label">Model</div>
          <div class="rh-model-grid" id="rh-model-grid">
            ${calcModels
              .map(
                (m, i) =>
                  `<button type="button" class="rh-model-chip ${i === 0 ? 'active' : ''}" data-model="${m.id}">${esc(m.name)}</button>`,
              )
              .join('')}
          </div>

          <div class="rh-slider-head">
            <span>Tokens per month <em class="rh-tag">Side project</em></span>
            <strong id="rh-tok-label">10M tokens</strong>
          </div>
          <input id="rh-tok-slider" class="rh-slider" type="range" min="0" max="${tokenSteps.length - 1}" value="2" step="1" />
          <div class="rh-slider-ticks"><span>1M</span><span>10M</span><span>100M</span><span>1B</span></div>

          <div class="rh-compare-row">
            <div>
              <div class="rh-comp-label">Direct API</div>
              <div class="rh-comp-old" id="rh-direct-price">$120</div>
            </div>
            <div>
              <div class="rh-comp-label">${esc(siteName)}</div>
              <div class="rh-comp-new" id="rh-our-price">$8.97</div>
            </div>
            <div>
              <div class="rh-comp-label">You save</div>
              <div class="rh-comp-save"><span id="rh-save-price">$111</span> <small>/ month</small></div>
            </div>
          </div>
          <p class="rh-year-save">That's <strong id="rh-year-price">$1,332</strong> saved a year on the same tokens.</p>
          <div class="rh-calc-cta">
            <a href="/register" data-link class="rh-submit-btn" style="width:auto;padding:0 22px;margin:0;display:inline-flex;align-items:center;gap:8px">Create an account ${icon('arrowRight', 15)}</a>
            <a href="/models" data-link class="rh-link-mint">Compare all model prices →</a>
          </div>
        </div>

        <div class="rh-calc-right">
          <div class="rh-donut-wrap">
            <div class="rh-donut" id="rh-donut" style="--pct:92%">
              <div class="rh-donut-inner">
                <div class="rh-donut-pct" id="rh-donut-pct">92%</div>
                <div class="rh-donut-sub">cheaper than direct API</div>
              </div>
            </div>
            <div class="rh-donut-legend">
              <span><i style="background:#64748b"></i> You pay</span>
              <span><i style="background:#6ee7b7"></i> You save</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>

  <section class="section" style="padding-top:20px;padding-bottom:30px"><div class="container">
    <div class="section-head center" style="margin-inline:auto;text-align:center">
      <span class="eyebrow">${icon('tag', 13)} Plans</span>
      <h2>Plans that scale with your users</h2>
      <p>Every plan includes the full API surface: text, code, vision, image, video, audio, TTS, STT, embeddings, search and fetch.</p>
    </div>
    ${contactDeal ? `<div class="notice-bar mb-3" style="max-width:640px;margin-inline:auto">${icon('message', 15)} Payments are handled by contact deal for now. Pick a plan and send us a request.</div>` : ''}
    <div class="grid grid-4">
      ${plans.map((plan) => `
        <div class="card plan-card ${plan.popular ? 'popular' : ''}">
          <div class="row-between"><span class="card-title">${esc(plan.name)}</span>${plan.popular ? '<span class="badge badge-red">Most popular</span>' : ''}</div>
          <div class="plan-price">${formatMoney(plan.priceCents)}<span> /mo</span></div>
          <p class="tiny muted">${formatNumber(plan.monthlyTokens)} tokens / month</p>
          <ul class="plan-features">${(plan.features || []).map((feature) => `<li>${icon('check', 14)} ${esc(feature)}</li>`).join('')}</ul>
          <div class="tiny faint mb-2">${plan.rpm} RPM · up to ${plan.maxKeys} keys</div>
          <a class="btn ${plan.popular ? 'btn-primary' : 'btn-outline'} btn-block" href="/contact?plan=${encodeURIComponent(plan.slug)}" data-link>${contactDeal ? 'Contact for this plan' : 'Choose plan'}</a>
        </div>`).join('')}
    </div>
  </div></section>
  <section class="section-sm"><div class="container">
    <div class="grid grid-3">
      <div class="card"><div class="feature-icon">${icon('message', 18)}</div><h3 class="card-title">Custom volume</h3><p class="card-sub">Hundreds of users or a private deployment? We build a custom plan and price around your traffic.</p></div>
      <div class="card"><div class="feature-icon">${icon('shield', 18)}</div><h3 class="card-title">Isolated projects</h3><p class="card-sub">Each website has its own users, keys, plans and usage. No cross-project leakage.</p></div>
      <div class="card"><div class="feature-icon">${icon('wallet', 18)}</div><h3 class="card-title">Pay by deal</h3><p class="card-sub">No card checkout yet. We agree on the plan and terms over email or WhatsApp.</p></div>
    </div>
  </div></section>`

  let activeModel = calcModels[0]
  const slider = root.querySelector('#rh-tok-slider')
  const updateCalc = () => {
    const m = tokenSteps[Number(slider.value)] || 10
    const direct = activeModel.directPerM * m
    const ours = activeModel.ourPerM * m
    const save = Math.max(direct - ours, 0)
    const pct = Math.round((save / direct) * 100)
    root.querySelector('#rh-tok-label').textContent = `${fmtTok(m)} tokens`
    root.querySelector('#rh-direct-price').textContent = fmtUsd(direct)
    root.querySelector('#rh-our-price').textContent = fmtUsd(ours)
    root.querySelector('#rh-save-price').textContent = fmtUsd(save)
    root.querySelector('#rh-year-price').textContent = fmtUsd(save * 12)
    root.querySelector('#rh-donut-pct').textContent = `${pct}%`
    root.querySelector('#rh-donut').style.setProperty('--pct', `${pct}%`)
  }
  root.querySelectorAll('.rh-model-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      root.querySelectorAll('.rh-model-chip').forEach((c) => c.classList.remove('active'))
      chip.classList.add('active')
      activeModel = calcModels.find((m) => m.id === chip.dataset.model) || calcModels[0]
      updateCalc()
    })
  })
  slider.addEventListener('input', updateCalc)
  updateCalc()
}

export async function models(root) {
  const { models: list } = await api.models()
  const categories = ['all', ...new Set(list.map((model) => model.category))]
  let query = ''
  let category = 'all'
  root.innerHTML = `
  <section class="section" style="padding-bottom:26px"><div class="container">
    <div class="section-head"><span class="eyebrow">${icon('layers', 13)} Model catalog</span><h2>${formatNumber(list.length)} AI models, one API</h2><p>Search by name or provider, filter by family. Prices are per million tokens.</p></div>
    <div class="row wrap mb-3">
      <div class="search-box grow" style="max-width:420px">${icon('search', 15)}<input id="model-search" class="input" placeholder="Search models, providers…" autocomplete="off" /></div>
      <div class="pill-row" id="model-cats">${categories.map((cat) => `<button type="button" class="pill" data-cat="${esc(cat)}" style="${cat === 'all' ? 'border-color:var(--red);color:var(--red-2)' : ''}">${cat === 'all' ? 'All models' : `${esc(cat)}`}</button>`).join('')}</div>
    </div>
    <div id="model-grid" class="grid grid-3"></div>
  </div></section>`

  const grid = root.querySelector('#model-grid')
  const draw = () => {
    const filtered = list.filter((model) => {
      if (category !== 'all' && model.category !== category) return false
      if (!query) return true
      const hay = `${model.name} ${model.provider} ${model.category} ${model.description}`.toLowerCase()
      return hay.includes(query)
    })
    grid.innerHTML = filtered.length
      ? filtered.map((model) => `
        <div class="card model-card card-hover">
          <div class="row-between"><span class="model-name truncate">${esc(model.name)}</span><span class="badge badge-red">${esc(model.category)}</span></div>
          <div class="model-meta"><span class="badge badge-muted">${icon(categoryIcon(model.category), 12)} ${esc(model.provider || 'direct')}</span>${model.context ? `<span class="badge badge-muted">${formatNumber(model.context)} ctx</span>` : ''}</div>
          <p class="model-desc">${esc(model.description || 'Available through the unified gateway.')}</p>
          <div class="model-price"><span>in ${model.inputPrice ? '$' + model.inputPrice : 'free'}</span><span>out ${model.outputPrice ? '$' + model.outputPrice : 'free'}</span></div>
        </div>`).join('')
      : `<div style="grid-column:1/-1">${emptyState('No models match this search', 'search')}</div>`
  }
  draw()
  root.querySelector('#model-search').addEventListener('input', (event) => {
    query = event.target.value.trim().toLowerCase()
    draw()
  })
  root.querySelectorAll('[data-cat]').forEach((button) => {
    button.addEventListener('click', () => {
      category = button.dataset.cat
      root.querySelectorAll('[data-cat]').forEach((other) => {
        other.style.borderColor = other === button ? 'var(--red)' : ''
        other.style.color = other === button ? 'var(--red-2)' : ''
      })
      draw()
    })
  })
}

export async function docs(root) {
  const base = 'https://api.tokendeal.cloud/v1'
  root.innerHTML = `
  <section class="section-sm"><div class="container docs-layout">
    <nav class="docs-nav">
      <div class="docs-group">Getting started</div>
      <a href="#quickstart">Quickstart</a>
      <a href="#authentication">Authentication</a>
      <a href="#models">Models</a>
      <div class="docs-group">API reference</div>
      <a href="#chat">Chat completions</a>
      <a href="#responses">Responses API</a>
      <a href="#embeddings">Embeddings</a>
      <a href="#images">Images</a>
      <a href="#audio">Audio (TTS / STT)</a>
      <a href="#web">Web search &amp; fetch</a>
      <a href="#files">Files &amp; batches</a>
      <a href="#errors">Errors &amp; limits</a>
      <div class="docs-group">Reseller</div>
      <a href="#external-api">Website external API</a>
      <a href="#plans-api">Plans</a>
      <a href="#usage-webhook">Usage webhook</a>
      <a href="#custom-providers">Custom providers</a>
      <a href="#support">Support</a>
    </nav>
    <article class="docs-body">
      <h2 id="quickstart">Quickstart</h2>
      <p>Every model is reached through one gateway. Create an account, copy your API key from the dashboard and send your first request.</p>
      <div class="endpoint"><span class="method method-post">POST</span><span>${esc(base)}/chat/completions</span></div>
      ${codeBlock(`curl ${base}/chat/completions \\
  -H "Authorization: Bearer rw2_YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "openai/gpt-4o-mini",
    "messages": [{ "role": "user", "content": "Hello!" }]
  }'`)}
      <h3>JavaScript</h3>
      ${codeBlock(`const res = await fetch("${base}/chat/completions", {
  method: "POST",
  headers: {
    Authorization: "Bearer rw2_YOUR_KEY",
    "Content-Type": "application/json"
  },
  body: JSON.stringify({
    model: "openai/gpt-4o-mini",
    messages: [{ role: "user", content: "Hello!" }]
  })
})
const data = await res.json()
console.log(data.choices[0].message.content)`)}
      <h2 id="authentication">Authentication</h2>
      <p>Send your key as a bearer token. Keys are per user and can be rotated or revoked from the dashboard.</p>
      ${codeBlock('Authorization: Bearer rw2_YOUR_KEY')}
      <p>Keys inherit the plan they belong to: monthly token quota, requests per minute and the allowed model list.</p>

      <h2 id="models">Models</h2>
      <div class="endpoint"><span class="method method-get">GET</span><span>${esc(base)}/models</span></div>
      <p>Returns the active model catalog. No API key is required. If you send one, the list is scoped to that key's plan. The model id is the value you pass in <code>model</code>.</p>
      ${codeBlock(`curl ${base}/models`)}

      <h2 id="chat">Chat completions</h2>
      <div class="endpoint"><span class="method method-post">POST</span><span>${esc(base)}/chat/completions</span></div>
      <p>OpenAI-compatible. Supports streaming, tools, vision inputs and JSON mode where the upstream model supports them.</p>
      ${codeBlock(`{
  "model": "anthropic/claude-sonnet-4",
  "messages": [
    { "role": "system", "content": "You are a helpful assistant." },
    { "role": "user", "content": "Explain SQLite WAL mode." }
  ],
  "stream": false,
  "temperature": 0.7
}`)}
      <h3>Anthropic-compatible</h3>
      <div class="endpoint"><span class="method method-post">POST</span><span>${esc(base.replace(/\/v1$/, ''))}/v1/messages</span></div>
      ${codeBlock(`curl ${base.replace(/\/v1$/, '')}/v1/messages \\
  -H "x-api-key: rw2_YOUR_KEY" \\
  -H "anthropic-version: 2023-06-01" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "openai/gpt-4o-mini",
    "max_tokens": 512,
    "messages": [{ "role": "user", "content": "Hello!" }]
  }'`)}
      <h3>Gemini native</h3>
      <div class="endpoint"><span class="method method-post">POST</span><span>${esc(base.replace(/\/v1$/, ''))}/v1beta/models/{model}:generateContent</span></div>
      <p>The gateway translates Gemini-native requests to whichever upstream provider serves the model.</p>

      <h2 id="responses">Responses API</h2>
      <div class="endpoint"><span class="method method-post">POST</span><span>${esc(base)}/responses</span></div>
      <p>OpenAI Responses shape, including <code>instructions</code> and compact requests. Chat and Responses translate both ways.</p>

      <h2 id="embeddings">Embeddings</h2>
      <div class="endpoint"><span class="method method-post">POST</span><span>${esc(base)}/embeddings</span></div>
      ${codeBlock(`{
  "model": "openai/text-embedding-3-small",
  "input": ["first document", "second document"]
}`)}

      <h2 id="images">Images</h2>
      <div class="endpoint"><span class="method method-post">POST</span><span>${esc(base)}/images/generations</span></div>
      <div class="endpoint"><span class="method method-post">POST</span><span>${esc(base)}/images/edits</span></div>
      ${codeBlock(`{ "model": "openai/dall-e-3", "prompt": "a red fox in snow", "size": "1024x1024" }`)}

      <h2 id="audio">Audio (TTS / STT)</h2>
      <div class="endpoint"><span class="method method-post">POST</span><span>${esc(base)}/audio/speech</span></div>
      <div class="endpoint"><span class="method method-post">POST</span><span>${esc(base)}/audio/transcriptions</span></div>
      <div class="endpoint"><span class="method method-post">POST</span><span>${esc(base)}/audio/voices</span></div>
      <p>TTS returns audio bytes. STT accepts multipart audio uploads. Music and sound-generation lanes are also exposed.</p>

      <h2 id="web">Web search &amp; fetch</h2>
      <div class="endpoint"><span class="method method-post">POST</span><span>${esc(base)}/search</span></div>
      <div class="endpoint"><span class="method method-post">POST</span><span>${esc(base)}/scrape</span></div>
      <div class="endpoint"><span class="method method-post">POST</span><span>${esc(base)}/web/fetch</span></div>
      ${codeBlock(`{ "query": "best sqlite wal practices" }`)}
      <p>These lanes do not require a dummy <code>model</code> field.</p>

      <h2 id="files">Files &amp; batches</h2>
      <div class="endpoint"><span class="method method-post">POST</span><span>${esc(base)}/files</span></div>
      <div class="endpoint"><span class="method method-get">GET</span><span>${esc(base)}/files</span></div>
      <div class="endpoint"><span class="method method-post">POST</span><span>${esc(base)}/batches</span></div>
      <p>Upload a JSONL file, create a batch and poll it. Files and batches count toward your quota.</p>

      <h2 id="errors">Errors &amp; limits</h2>
      <p>Errors use the standard JSON envelope:</p>
      ${codeBlock(`{ "error": { "message": "Invalid API key", "type": "invalid_request_error" } }`)}
      <ul>
        <li><code>401</code> missing or invalid key</li>
        <li><code>403</code> plan, model or quota restriction</li>
        <li><code>404</code> unknown model or endpoint</li>
        <li><code>429</code> rate limit (RPM) or quota exhausted</li>
        <li><code>502</code> upstream provider error</li>
      </ul>
      <p>Limits are requests per minute (RPM) and monthly tokens. There is no TPM limit.</p>

      <h2 id="external-api">Website external API</h2>
      <p>Your website backend manages users, plans and keys inside its own project with a per-website secret. Global secrets are not accepted for another project.</p>
      <div class="endpoint"><span class="method method-post">POST</span><span>/api/external/users/sync</span></div>
      <div class="endpoint"><span class="method method-post">POST</span><span>/api/external/users/:id/keys</span></div>
      <div class="endpoint"><span class="method method-post">POST</span><span>/api/external/users/:id/assign-plan</span></div>
      <div class="endpoint"><span class="method method-get">GET</span><span>/api/external/users/:id/quota</span></div>
      ${codeBlock(`curl https://api.tokendeal.cloud/api/external/users/sync \\
  -H "X-Website-Id: YOUR_PROJECT_ID" \\
  -H "X-Api-Secret: YOUR_WEBSITE_SECRET" \\
  -H "Content-Type: application/json" \\
  -d '{
    "email": "user@example.com",
    "name": "Site User",
    "plan": "pro"
  }'`)}

      <h2 id="plans-api">Plans</h2>
      <p>Returns only the plans that belong to the project behind your API key: project-scoped plans plus any global plans the router shares. Another website's plans are never returned.</p>
      <div class="endpoint"><span class="method method-get">GET</span><span>/api/external/plans</span></div>
      ${codeBlock(`curl https://api.tokendeal.cloud/api/external/plans \\
  -H "X-Website-Id: YOUR_PROJECT_ID" \\
  -H "X-Api-Secret: YOUR_WEBSITE_SECRET"`)}
      <p class="small muted">Each plan includes <code>id</code>, <code>name</code>, <code>limitTokens</code>, <code>rpmLimit</code>, <code>allowedModels</code>, <code>modelRules</code>, <code>period</code>, and <code>websiteId</code>. Use the plan <code>id</code> or <code>name</code> with <code>/api/external/users/:id/assign-plan</code>.</p>
      ${codeBlock(`curl https://api.tokendeal.cloud/api/external/users/USER_ID/assign-plan \\
  -H "X-Website-Id: YOUR_PROJECT_ID" \\
  -H "X-Api-Secret: YOUR_WEBSITE_SECRET" \\
  -H "Content-Type: application/json" \\
  -d '{ "planId": "PLAN_ID" }'`)}

      <h2 id="usage-webhook">Usage webhook</h2>
      <p>Send usage from the main router project to this reseller site so the user dashboard shows tokens and cost in real time.</p>
      <div class="endpoint"><span class="method method-post">POST</span><span>/api/webhooks/usage</span></div>
      ${codeBlock(`curl https://web.tokendeal.cloud/api/webhooks/usage \\
  -H "X-Webhook-Secret: YOUR_WEBHOOK_SECRET" \\
  -H "Content-Type: application/json" \\
  -d '{
    "apiKey": "rw2_USER_KEY",
    "model": "openai/gpt-4o-mini",
    "provider": "openai",
    "requests": 1,
    "inputTokens": 120,
    "outputTokens": 340,
    "costCents": 2
  }'`)}
      <p>The secret is shown in the admin panel under Settings.</p>

      <h2 id="custom-providers">Custom providers</h2>
      <p>From the user dashboard, add any OpenAI-compatible provider with a base URL, API key and model list. Private/internal hosts are rejected for normal users; an admin can add them.</p>

      <h2 id="support">Support</h2>
      <p>Need a hand? Use the <a href="/contact" data-link>contact form</a> or email the address on the contact page. Custom plans and volume deals are arranged directly.</p>
    </article>
  </div></section>`
  bindCopy(root)
  root.querySelectorAll('.docs-nav a').forEach((link) => {
    link.addEventListener('click', (event) => {
      const id = link.getAttribute('href')?.slice(1)
      const target = id && root.querySelector(`#${CSS.escape(id)}`)
      if (target) {
        event.preventDefault()
        target.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
    })
  })
}

export async function contact(root, ctx) {
  const params = new URLSearchParams(window.location.search)
  const preselected = params.get('plan') || ''
  const plans = ctx.state.site?.plans || []
  root.innerHTML = `
  <section class="section"><div class="container">
    <div class="grid grid-2" style="gap:44px;align-items:start">
      <div>
        <span class="eyebrow">${icon('message', 13)} Contact</span>
        <h1 style="font-size:clamp(2rem,4vw,3rem);margin-top:16px">Let's build your <span class="gradient-text">AI reseller deal</span></h1>
        <p class="muted" style="max-width:440px">Tell us about your website, how many users you expect and which models you want to resell. We reply with a plan and a price.</p>
        <div class="card mt-3">
          <div class="kv"><span>Payments</span><span>Contact deal (no card checkout)</span></div>
          <div class="kv"><span>Support</span><span>${esc(ctx.state.site?.supportEmail || 'support@reseller.local')}</span></div>
          <div class="kv"><span>Capacity</span><span>100–400+ users per project</span></div>
          <div class="kv"><span>Means</span><span>Email · WhatsApp · invoice</span></div>
        </div>
      </div>
      <div class="card">
        <h2 style="font-size:19px">Request a deal</h2>
        <form id="contact-form">
          <div class="grid grid-2" style="gap:12px">
            <div class="field"><label for="c-name">Your name</label><input id="c-name" class="input" required minlength="2" placeholder="Hasan" /></div>
            <div class="field"><label for="c-email">Email</label><input id="c-email" class="input" type="email" required placeholder="you@example.com" /></div>
          </div>
          <div class="grid grid-2" style="gap:12px">
            <div class="field"><label for="c-company">Website / company</label><input id="c-company" class="input" placeholder="mywebsite.com" /></div>
            <div class="field"><label for="c-plan">Plan of interest</label>
              <select id="c-plan" class="select">
                <option value="">Not sure yet</option>
                ${plans.map((plan) => `<option value="${esc(plan.slug)}" ${preselected === plan.slug ? 'selected' : ''}>${esc(plan.name)} · ${formatMoney(plan.priceCents)}/mo</option>`).join('')}
                <option value="custom" ${preselected === 'custom' ? 'selected' : ''}>Custom / high volume</option>
              </select>
            </div>
          </div>
          <div class="field"><label for="c-message">What do you need?</label><textarea id="c-message" class="textarea" required minlength="5" placeholder="How many users, which models, expected monthly tokens…"></textarea></div>
          <div id="contact-status"></div>
          <button class="btn btn-primary btn-block mt-2" type="submit">Send request ${icon('arrowRight', 15)}</button>
        </form>
      </div>
    </div>
  </div></section>`

  root.querySelector('#contact-form').addEventListener('submit', async (event) => {
    event.preventDefault()
    const status = root.querySelector('#contact-status')
    const button = event.target.querySelector('button[type=submit]')
    button.disabled = true
    status.innerHTML = ''
    try {
      await api.contact({
        name: root.querySelector('#c-name').value.trim(),
        email: root.querySelector('#c-email').value.trim(),
        company: root.querySelector('#c-company').value.trim(),
        plan: root.querySelector('#c-plan').value,
        message: root.querySelector('#c-message').value.trim(),
      })
      root.querySelector('#contact-form').innerHTML = `<div class="form-success">${icon('check', 15)} Request sent. We will get back to you at the email you provided.</div>`
      toast('Deal request sent', 'success')
    } catch (error) {
      status.innerHTML = `<div class="form-error">${esc(error.message)}</div>`
      button.disabled = false
    }
  })
}
