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
