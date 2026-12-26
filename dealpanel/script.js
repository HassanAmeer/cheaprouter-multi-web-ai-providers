let ROUTER_MODELS_URL = "http://127.0.0.1:20131/panel/models";
let PROJECT_AUTH_KEY = "";

const tabs = document.querySelectorAll(".agent-tab");
const modelsStatus = document.getElementById("modelsStatus");
const modelsTableBody = document.getElementById("modelsTableBody");

let allModels = [];
let activeProvider = "all";

async function loadEnv() {
  const res = await fetch("./.env", { cache: "no-store" });
  if (!res.ok) throw new Error(`Could not read .env (HTTP ${res.status})`);
  const text = await res.text();
  const env = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim();
    env[key] = val;
  }
  if (env.PROJECT_AUTH_KEY) PROJECT_AUTH_KEY = env.PROJECT_AUTH_KEY;
  if (env.ROUTER_MODELS_URL) ROUTER_MODELS_URL = env.ROUTER_MODELS_URL;
}

function detectProvider(model) {
  const hay = `${model.id || ""} ${model.owned_by || ""} ${model.provider_type || ""}`.toLowerCase();
  if (hay.includes("openai") || hay.includes("gpt") || hay.includes("o1") || hay.includes("o3")) return "openai";
  if (hay.includes("deepseek")) return "deepseek";
  if (hay.includes("kimi") || hay.includes("moonshot")) return "kimi";
  if (hay.includes("claude") || hay.includes("anthropic")) return "claude";
  return "other";
}

function renderTable() {
  if (!modelsTableBody) return;

  const filtered =
    activeProvider === "all"
      ? allModels
      : allModels.filter((m) => detectProvider(m) === activeProvider);

  if (!filtered.length) {
    modelsTableBody.innerHTML = `<tr><td colspan="4" class="clean-empty">No models matched "${activeProvider}".</td></tr>`;
    return;
  }

  modelsTableBody.innerHTML = filtered
    .map((m) => {
      const id = String(m.id || m.name || "unknown");
      const owner = String(m.owned_by || "router");
      const provider = String(m.provider_type || detectProvider(m));
      const kind = m.is_free ? "Free" : m.is_custom_provider ? "Custom" : String(m.object || "model");
      return `
        <tr>
          <td class="model-id-cell">${id}</td>
          <td>${provider}</td>
          <td>${owner}</td>
          <td><span class="model-type-pill">${kind}</span></td>
        </tr>
      `;
    })
    .join("");
}

async function fetchModels() {
  if (!modelsStatus || !modelsTableBody) return;
  try {
    await loadEnv();
    if (!PROJECT_AUTH_KEY) {
      modelsStatus.innerHTML = `Missing <code>PROJECT_AUTH_KEY</code> in <code>.env</code>.`;
      modelsTableBody.innerHTML = `<tr><td colspan="4" class="clean-empty">Add PROJECT_AUTH_KEY to dealpanel/.env</td></tr>`;
      return;
    }

    modelsStatus.innerHTML = `Loading live models from <code>${ROUTER_MODELS_URL}</code>...`;
    const res = await fetch(ROUTER_MODELS_URL, {
      headers: {
        "X-Project-Key": PROJECT_AUTH_KEY,
      },
    });
    if (!res.ok) {
      let errMsg = `HTTP ${res.status}`;
      try {
        const errBody = await res.json();
        if (errBody?.error?.message) errMsg = `${res.status}: ${errBody.error.message}`;
      } catch {}
      modelsStatus.innerHTML = `Router returned <code>${errMsg}</code>`;
      modelsTableBody.innerHTML = `<tr><td colspan="4" class="clean-empty">${errMsg}</td></tr>`;
      return;
    }
    const payload = await res.json();
    allModels = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload) ? payload : [];
    modelsStatus.innerHTML = `Loaded <strong>${allModels.length}</strong> live models from <code>/panel/models</code>.`;
    renderTable();
  } catch (err) {
    modelsStatus.innerHTML = `Could not reach <code>${ROUTER_MODELS_URL}</code> (${err.message || "network/CORS error"}).`;
    modelsTableBody.innerHTML = `<tr><td colspan="4" class="clean-empty">Router API unreachable on port 20131.</td></tr>`;
  }
}

tabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    tabs.forEach((t) => {
      t.classList.remove("is-active");
      t.setAttribute("aria-selected", "false");
    });
    tab.classList.add("is-active");
    tab.setAttribute("aria-selected", "true");
    activeProvider = tab.dataset.provider || "all";
    renderTable();
  });
});

const watchVideoBtn = document.getElementById("watchVideoBtn");
if (watchVideoBtn) {
  watchVideoBtn.addEventListener("click", () => {
    const features = document.getElementById("features");
    if (features) {
      features.scrollIntoView({ behavior: "smooth" });
    }
  });
}

fetchModels();

/* =========================
   LIVE USER DEALS + PLAN CAROUSEL
   ========================= */
const GIFT_ICON_SVG = `<svg class="deal-type-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
  <rect x="3" y="10" width="18" height="11" rx="2" fill="#dc2626"/>
  <rect x="2" y="7" width="20" height="4" rx="1.2" fill="#ef4444"/>
  <rect x="10.5" y="7" width="3" height="14" fill="#22c55e"/>
  <path d="M12 7C10.5 3.5 7 3.5 7.5 6C7.8 7 10.2 7 12 7Z" fill="#22c55e"/>
  <path d="M12 7C13.5 3.5 17 3.5 16.5 6C16.2 7 13.8 7 12 7Z" fill="#22c55e"/>
</svg>`;

const DEAL_ICON_SVG = `<svg class="deal-type-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
  <path d="M3 8.5A2.5 2.5 0 0 1 5.5 6h13A2.5 2.5 0 0 1 21 8.5v2a2 2 0 1 0 0 4v1a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 15.5v-1a2 2 0 1 0 0-4v-2Z" fill="#f59e0b"/>
  <path d="M9 9.5v5M15 9.5l-3 5" stroke="#1c090d" stroke-width="1.8" stroke-linecap="round"/>
</svg>`;

const DEAL_PLANS = ["Plan D", "Plan A", "Plan B", "Plan C", "Flash Drop"];
const DEAL_MODELS = ["DeepSeek V4.1", "Claude Sonnet", "GPT-4o", "Kimi K2", "Qwen 3 Coder"];
const DEAL_TOKENS = ["5M Tokens", "12M Tokens", "25M Tokens", "40M Tokens", "80M Tokens", "120M Tokens"];

const PLAN_CARDS = [
  {
    tag: "Plan D · Featured",
    name: "Plan D — Token Drop",
    tokens: "80M tokens / deal",
    chips: ["DeepSeek V4.1", "Claude", "Kimi K2"],
    perks: ["Auto gift eligibility", "Priority smart failover", "Live token telemetry"],
  },
  {
    tag: "Plan A · Starter",
    name: "Plan A — Explorer",
    tokens: "10M tokens / deal",
    chips: ["DeepSeek", "Kimi"],
    perks: ["Instant API key", "Standard rate limits", "Promo deal eligible"],
  },
  {
    tag: "Plan B · Pro",
    name: "Plan B — Router Pro",
    tokens: "120M tokens / deal",
    chips: ["GPT-4o", "Claude", "Qwen 3"],
    perks: ["Multi-provider routing", "Low-latency lane", "Dedicated quota pool"],
  },
  {
    tag: "Plan C · Team",
    name: "Plan C — Orchestrator",
    tokens: "250M tokens / deal",
    chips: ["All Providers", "SLA"],
    perks: ["Unlimited team keys", "Private routing mesh", "24/7 priority support"],
  },
];

let nextUserId = 1041;
const dealRows = [];

function createRandomDealRow(ageLabel = "Just now") {
  const isGift = Math.random() > 0.45;
  return {
    id: nextUserId++,
    kind: isGift ? "gift" : "deal",
    plan: DEAL_PLANS[Math.floor(Math.random() * DEAL_PLANS.length)],
    model: DEAL_MODELS[Math.floor(Math.random() * DEAL_MODELS.length)],
    tokens: DEAL_TOKENS[Math.floor(Math.random() * DEAL_TOKENS.length)],
    time: ageLabel,
  };
}

function renderDealsTable() {
  const tbody = document.getElementById("dealsTableBody");
  if (!tbody) return;
  tbody.innerHTML = dealRows
    .map((r, i) => {
      const timeText = i === 0 ? "Just now" : `${i * 2}s ago`;
      const typeHtml =
        r.kind === "gift"
          ? `<span class="deal-type-pill deal-type-gift">${GIFT_ICON_SVG}<span>Gift</span></span>`
          : `<span class="deal-type-pill deal-type-deal">${DEAL_ICON_SVG}<span>Deal</span></span>`;
      const statusHtml =
        r.kind === "gift"
          ? `<span class="deal-won-pill">Won ✓</span>`
          : `<span class="deal-active-pill">Claimed</span>`;
      return `
        <tr>
          <td class="deal-uid">#${r.id}</td>
          <td>${typeHtml}</td>
          <td><span class="deal-plan-tag">${r.plan}</span></td>
          <td>${r.model}</td>
          <td class="num deal-tokens">${r.tokens}</td>
          <td class="num">${statusHtml}</td>
          <td class="num deal-time">${timeText}</td>
        </tr>
      `;
    })
    .join("");
}

for (let i = 0; i < 7; i++) dealRows.unshift(createRandomDealRow(`${i * 2}s ago`));
renderDealsTable();

setInterval(() => {
  dealRows.unshift(createRandomDealRow("Just now"));
  if (dealRows.length > 8) dealRows.pop();
  renderDealsTable();
}, 2200);

const planTrack = document.getElementById("planCarouselTrack");
const planDots = document.getElementById("planDots");
let activeSlide = 0;

if (planTrack && planDots) {
  planTrack.innerHTML = PLAN_CARDS.map(
    (p) => `
      <div class="plan-slide">
        <div>
          <span class="plan-tag">${p.tag}</span>
          <h3 class="plan-name" style="margin-top:12px;">${p.name}</h3>
          <div class="plan-tokens" style="margin-top:4px;">${p.tokens}</div>
          <div class="plan-chips">
            ${p.chips.map((c) => `<span class="plan-chip">${c}</span>`).join("")}
          </div>
          <ul class="plan-perks" style="margin-top:14px;">
            ${p.perks.map((item) => `<li>${item}</li>`).join("")}
          </ul>
        </div>
        <a href="#features" class="plan-cta">Claim Deal</a>
      </div>
    `
  ).join("");

  planDots.innerHTML = PLAN_CARDS.map(
    (_, i) =>
      `<button type="button" class="carousel-dot ${i === 0 ? "is-active" : ""}" data-slide="${i}" aria-label="Slide ${i + 1}"></button>`
  ).join("");

  const goToSlide = (idx) => {
    activeSlide = (idx + PLAN_CARDS.length) % PLAN_CARDS.length;
    planTrack.style.transform = `translateX(-${activeSlide * 100}%)`;
    planDots.querySelectorAll(".carousel-dot").forEach((d, i) => {
      d.classList.toggle("is-active", i === activeSlide);
    });
  };

  planDots.querySelectorAll(".carousel-dot").forEach((dot) => {
    dot.addEventListener("click", () => goToSlide(Number(dot.dataset.slide || 0)));
  });

  setInterval(() => goToSlide(activeSlide + 1), 3500);
}

/* Localhost Auto-Reload */
if (location.hostname === "localhost" || location.hostname === "127.0.0.1") {
  const watchFiles = ["./index.html", "./styles.css", "./script.js"];
  const mtimes = new Map();
  setInterval(async () => {
    for (const file of watchFiles) {
      try {
        const res = await fetch(`${file}?_=${Date.now()}`, { method: "HEAD", cache: "no-store" });
        const lm = res.headers.get("Last-Modified") || res.headers.get("ETag") || "";
        if (!lm) continue;
        if (!mtimes.has(file)) {
          mtimes.set(file, lm);
        } else if (mtimes.get(file) !== lm) {
          location.reload();
          return;
        }
      } catch {}
    }
  }, 1200);
}
