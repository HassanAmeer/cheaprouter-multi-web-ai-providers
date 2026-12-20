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
  const stats = site.stats || {}
  const plans = site.plans || []
  const featured = plans.filter((plan) => plan.status !== 'inactive').slice(0, 3)
  const providers = PROVIDERS
  root.innerHTML = `
  <section class="hero"><div class="container hero-grid">
    <div>
      <span class="eyebrow">${icon('sparkles', 13)} Multi-provider AI gateway</span>
      <h1>Every AI model.<br /><span class="gradient-text">One clean API.</span></h1>
      <p class="lead">Resell text, code, vision, image, video, audio, TTS, STT, embeddings and web search through a single endpoint. Your users get their own keys and dashboard; you get the admin panel.</p>
      <div class="hero-actions">
        <a class="btn btn-primary btn-lg" href="/register" data-link>Start free ${icon('arrowRight', 16)}</a>
        <a class="btn btn-outline btn-lg" href="/models" data-link>${icon('layers', 16)} Browse models</a>
      </div>
      <div class="hero-meta">
        <div><strong>${formatNumber(stats.models || 0)}</strong><span>AI models</span></div>
        <div><strong>${formatNumber(stats.providers || 0)}</strong><span>providers</span></div>
        <div><strong>${formatNumber(stats.users || 0)}</strong><span>resellers &amp; users</span></div>
        <div><strong>9</strong><span>model families</span></div>
      </div>
    </div>
    <div class="hero-visual">
      <div class="glow-card">
        <div class="window-dots"><span></span><span></span><span></span></div>
        <div class="row-between mb-2"><span class="badge badge-green"><span class="dot"></span> API online</span><span class="tiny faint mono">POST /v1/chat/completions</span></div>
        ${codeBlock(`curl https://api.tokendeal.cloud/v1/chat/completions \\
  -H "Authorization: Bearer rw2_..." \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "openai/gpt-4o-mini",
    "messages": [
      { "role": "user", "content": "Hello!" }
    ]
  }'`)}
        <div class="grid grid-3 mt-2" style="gap:10px">
          <div class="card" style="padding:12px"><div class="stat-label">Text</div><div class="small">Chat &amp; code</div></div>
          <div class="card" style="padding:12px"><div class="stat-label">Vision</div><div class="small">Images in</div></div>
          <div class="card" style="padding:12px"><div class="stat-label">Media</div><div class="small">Image · video · audio</div></div>
        </div>
      </div>
    </div>
  </div></section>

  <section class="section-sm"><div class="container">
    <p class="center tiny faint mb-2" style="text-transform:uppercase;letter-spacing:.12em;font-weight:700">Works with the providers you already use</p>
    <div class="marquee">${providers.map((name) => `<span class="provider-chip">${esc(name)}</span>`).join('')}</div>
  </div></section>

  <section class="section"><div class="container">
    <div class="section-head"><span class="eyebrow">${icon('rocket', 13)} Built to resell</span><h2>Everything a reseller needs, in one place</h2><p>Connect providers once, create plans, invite your users and watch usage. Each website keeps its own project, users and keys.</p></div>
    <div class="grid grid-3">
      ${FEATURES.map(([iconName, title, text]) => `<div class="card card-hover"><div class="feature-icon">${icon(iconName, 19)}</div><h3 class="card-title">${esc(title)}</h3><p class="card-sub">${esc(text)}</p></div>`).join('')}
    </div>
  </div></section>

  <section class="section" style="padding-top:0"><div class="container">
    <div class="grid grid-2" style="align-items:center;gap:46px">
      <div>
        <span class="eyebrow">${icon('layers', 13)} Model catalog</span>
        <h2 class="mt-2" style="font-size:clamp(1.6rem,3vw,2.2rem)">Text to video, embeddings to web search</h2>
        <p class="muted">Every model is grouped by family so users can pick what they need without reading a single upstream URL.</p>
        <div class="pill-row mt-2">${(site.categories || ['text', 'code', 'vision', 'image', 'video', 'audio', 'tts', 'stt', 'embedding', 'reasoning', 'search', 'fetch']).map((category) => `<span class="pill">${icon(categoryIcon(category), 12)} ${esc(category)}</span>`).join('')}</div>
        <a class="btn btn-outline mt-3" href="/models" data-link>See all models ${icon('arrowRight', 14)}</a>
      </div>
      <div class="card card-red">
        <div class="row-between mb-2"><strong>Provider-ready</strong><span class="badge badge-red">Gateway</span></div>
        <div class="kv"><span>OpenAI-compatible</span><span>✓ /v1/chat/completions</span></div>
        <div class="kv"><span>Anthropic-compatible</span><span>✓ /v1/messages</span></div>
        <div class="kv"><span>Gemini native</span><span>✓ /v1beta/models</span></div>
        <div class="kv"><span>Ollama</span><span>✓ /api/chat</span></div>
        <div class="kv"><span>Media lanes</span><span>image · video · audio · files</span></div>
        <div class="kv"><span>Search &amp; fetch</span><span>search · scrape · web/fetch</span></div>
      </div>
    </div>
  </div></section>

  <section class="section" style="padding-top:0"><div class="container">
    <div class="section-head center" style="margin-inline:auto;text-align:center"><span class="eyebrow">${icon('tag', 13)} Pricing</span><h2>Simple plans, real limits</h2><p>Start free. Upgrade when your users grow. Payments are handled as a direct deal.</p></div>
    <div class="grid grid-3">
      ${featured.map((plan) => `
        <div class="card plan-card ${plan.popular ? 'popular' : ''}">
          <div class="row-between"><span class="card-title">${esc(plan.name)}</span>${plan.popular ? '<span class="badge badge-red">Popular</span>' : ''}</div>
          <div class="plan-price">${formatMoney(plan.priceCents)}<span> / month</span></div>
          <p class="small muted">${formatNumber(plan.monthlyTokens)} tokens · ${plan.rpm} RPM · ${plan.maxKeys} keys</p>
          <ul class="plan-features">${(plan.features || []).slice(0, 4).map((feature) => `<li>${icon('check', 14)} ${esc(feature)}</li>`).join('')}</ul>
          <a class="btn ${plan.popular ? 'btn-primary' : 'btn-outline'} btn-block" href="/contact?plan=${encodeURIComponent(plan.slug)}" data-link>Contact for this plan</a>
        </div>`).join('')}
    </div>
    <div class="center mt-3"><a class="btn btn-ghost" href="/pricing" data-link>Compare all plans ${icon('arrowRight', 14)}</a></div>
  </div></section>

  <section class="section" style="padding-top:0"><div class="container">
    <div class="cta-band">
      <h2>Launch your own AI reseller website</h2>
      <p class="muted" style="max-width:520px;margin-inline:auto">Create an account, get an API key and start calling models in minutes. Need a custom plan? Talk to us.</p>
      <div class="row" style="justify-content:center">
        <a class="btn btn-primary btn-lg" href="/register" data-link>Create free account ${icon('arrowRight', 15)}</a>
        <a class="btn btn-outline btn-lg" href="/contact" data-link>Talk to sales</a>
      </div>
    </div>
  </div></section>`
  bindCopy(root)
}

export async function pricing(root, ctx) {
  const { plans } = await api.plans()
  const contactDeal = ctx.state.site?.contactDealOnly !== false
  root.innerHTML = `
  <section class="section" style="padding-bottom:30px"><div class="container">
    <div class="section-head center" style="margin-inline:auto;text-align:center">
      <span class="eyebrow">${icon('tag', 13)} Pricing</span>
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
