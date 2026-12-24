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
  const showcase = (items.length ? items : PROVIDERS.map((p) => ({ provider: p, id: p }))).slice(0, 14)

  const renderCards = (list) => {
    if (!list.length) return emptyState('layers', 'No models found', 'Try a different filter or search query.')
    return list
      .map((m) => {
        const bg = tileColor(m.provider)
        const shortName = m.id.includes('/') ? m.id.split('/').pop() : m.id
        return `
        <div class="vect-card">
          <div class="vect-card-top">
            <div class="vect-avatar-col">
              <div class="vect-avatar" style="background:${bg}">${esc(tileLabel(m.provider))}</div>
              <span class="vect-pct">${m.isFree ? 'FREE' : `$${m.inPrice.toFixed(2)}`}</span>
            </div>
            <div class="vect-card-body">
              <div class="vect-card-head">
                <div class="vect-card-title">
                  <strong>${esc(shortName)}</strong>
                  <span>${esc(m.provider)}</span>
                </div>
                <span class="vect-pill ${m.isFree ? 'free' : ''}">${esc(formatCat(m.category).replace('⊞ ', ''))}</span>
              </div>
              <div class="vect-metrics">
                <div><small>Input / 1M</small><strong>${m.isFree ? '$0.00' : `$${m.inPrice.toFixed(2)}`}</strong></div>
                <div><small>Output / 1M</small><strong>${m.isFree ? '$0.00' : `$${m.outPrice.toFixed(2)}`}</strong></div>
              </div>
            </div>
          </div>
          <div class="vect-card-foot">
            <span>${m.ctxWin ? `Context: ${formatNumber(m.ctxWin)}` : esc(m.category)}</span>
            <a href="/docs" data-link class="vect-view-link">View →</a>
          </div>
        </div>`
      })
      .join('')
  }

  root.innerHTML = `
  <div class="vect-page">
    <div class="vect-topbar">
      <div class="vect-topbar-inner">
        <a href="/" data-link class="vect-logo">
          <span class="vect-logo-mark">V</span>
          <span>${esc(siteName)}</span>
        </a>
        <nav class="vect-nav">
          <a href="/" data-link class="active">Discover</a>
          <a href="/models" data-link>Models <span class="vect-new">NEW</span></a>
          <a href="/pricing" data-link>Pricing</a>
          <a href="/docs" data-link>Guide</a>
        </nav>
        <div class="vect-top-actions">
          <a href="/register" data-link class="vect-btn-orange">Get API Key →</a>
          <input id="vect-search" class="vect-search" type="search" placeholder="Search models or providers..." />
          <a href="/login" data-link class="vect-btn-orange">Sign in</a>
        </div>
      </div>
    </div>

    <div class="vect-wrap">
      <section class="vect-banner">
        <div class="vect-banner-left">
          <div class="vect-banner-eyebrow">
            <span class="vect-logo-mini">V</span>
            <span>${esc(siteName)} × <em>AI Gateway</em></span>
          </div>
          <h1>Every AI Model. <br />One Clean API.</h1>
          <p>Access all connected providers through a single unified endpoint. Track usage, create keys, and scale your apps instantly.</p>
          <div class="vect-banner-foot">
            <span class="vect-dots"><i class="on"></i><i></i><i></i><i></i></span>
            <a href="/docs" data-link class="vect-how">How it works →</a>
          </div>
        </div>
        <div class="vect-banner-grid">
          <div class="vect-marquee-track">
            ${[...showcase, ...showcase]
              .map(
                (m, i) => `
                <div class="vect-tile ${i % 4 === 3 ? 'glow' : ''}">
                  <span style="background:${tileColor(m.provider)}">${esc(tileLabel(m.provider))}</span>
                  <small>${esc(String(m.provider))}</small>
                </div>`,
              )
              .join('')}
          </div>
          <div class="vect-marquee-track reverse">
            ${[...showcase, ...showcase]
              .reverse()
              .map(
                (m, i) => `
                <div class="vect-tile ${i % 4 === 1 ? 'glow' : ''}">
                  <span style="background:${tileColor(m.provider)}">${esc(tileLabel(m.provider))}</span>
                  <small>${esc(String(m.provider))}</small>
                </div>`,
              )
              .join('')}
          </div>
        </div>
      </section>

      <div class="vect-filter-bar">
        <div class="vect-chips" id="vect-chips">
          ${categories
            .map(
              (cat, i) =>
                `<button type="button" class="vect-chip ${i === 0 ? 'active' : ''}" data-cat="${esc(cat)}">${esc(formatCat(cat))}</button>`,
            )
            .join('')}
        </div>
        <div class="vect-sort-info">
          <span class="vect-count"><strong id="vect-count">${items.length}</strong> models</span>
        </div>
      </div>

      <div class="vect-grid" id="vect-grid">
        ${renderCards(items)}
      </div>
    </div>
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
    grid.innerHTML = renderCards(filtered)
    countEl.textContent = String(filtered.length)
  }

  root.querySelectorAll('.vect-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      root.querySelectorAll('.vect-chip').forEach((c) => c.classList.remove('active'))
      chip.classList.add('active')
      activeCat = chip.dataset.cat || 'all'
      applyFilter()
    })
  })
  root.querySelector('#vect-search')?.addEventListener('input', (e) => {
    query = String(e.target.value || '').trim().toLowerCase()
    applyFilter()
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
