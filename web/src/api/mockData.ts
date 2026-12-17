import type {
  APIKey,
  ApiKeyBudget,
  CacheEntriesResponse,
  CacheStatsResponse,
  CliToolSettingsApplyResponse,
  CliToolSettingsResponse,
  Combo,
  CompressionAnalyticsSummary,
  ConnectionUsageResponse,
  CurationModelItem,
  DatabaseStats,
  GuardrailLog,
  GuardrailPolicy,
  HeadroomExtrasResponse,
  HeadroomStatusResponse,
  HermesApplyResponse,
  HermesProfile,
  HermesProfilesResponse,
  HermesResetResponse,
  HermesSettings,
  HermesSettingsResponse,
  JailbreakDoc,
  JailbreakExcludes,
  JailbreakModelConfig,
  LimitsTargetOption,
  ModelCaps,
  ModelDeprecationMap,
  ModelLimitPolicy,
  Plan,
  ProviderConnection,
  ProviderNode,
  ProviderOverridesResponse,
  ProxyPool,
  RequireLoginResponse,
  ResellerUser,
  Settings,
  SystemVersionInfo,
  TunnelStatusResponse,
  UsageByAPIKeyResponse,
  UsageDashboardResponse,
  UsersSummaryStats,
  VaultStatus,
} from './client'
import providerCatalogData from './providerCatalogData.json'

function maskApiKey(key?: string): string | undefined {
  if (!key) return undefined
  if (key.length <= 8) return 'sk-demo••••'
  return `${key.slice(0, 6)}••••••${key.slice(-4)}`
}

const NOW = new Date().toISOString()
const ONE_HOUR_AGO = new Date(Date.now() - 3600_000).toISOString()
const YESTERDAY = new Date(Date.now() - 86_400_000).toISOString()
const NEXT_MONTH = new Date(Date.now() + 30 * 86_400_000).toISOString()

function parseBody(body: unknown): Record<string, unknown> {
  if (!body) return {}
  if (typeof body === 'string') {
    try {
      return JSON.parse(body) as Record<string, unknown>
    } catch {
      return {}
    }
  }
  if (typeof body === 'object') return body as Record<string, unknown>
  return {}
}

let connections: ProviderConnection[] = [
  {
    id: 'conn-openai-1',
    provider: 'openai',
    authType: 'apikey',
    name: 'OpenAI Primary',
    displayName: 'OpenAI Primary',
    email: null,
    priority: 1,
    isActive: 1,
    mediaEnabled: true,
    isMediaActive: true,
    data: JSON.stringify({ testStatus: 'active', mediaEnabled: true, isMediaActive: true }),
    apiKeyMasked: 'sk-demo••••••••••••104a',
    testStatus: 'active',
    lastError: null,
    createdAt: YESTERDAY,
    updatedAt: NOW,
    providerSpecificData: { testStatus: 'active', mediaEnabled: true, isMediaActive: true },
  },
  {
    id: 'conn-anthropic-1',
    provider: 'claude',
    authType: 'oauth',
    name: 'Claude Pro Account',
    displayName: 'Claude Pro Account',
    email: 'demo@cheaprouter.local',
    priority: 1,
    isActive: 1,
    mediaEnabled: false,
    isMediaActive: false,
    data: JSON.stringify({ testStatus: 'active' }),
    apiKeyMasked: 'sk-ant-demo••••••••77c2',
    testStatus: 'active',
    lastError: null,
    createdAt: YESTERDAY,
    updatedAt: NOW,
    providerSpecificData: { testStatus: 'active' },
  },
  {
    id: 'conn-gemini-1',
    provider: 'gemini',
    authType: 'oauth',
    name: 'Gemini Workspace',
    displayName: 'Gemini Workspace',
    email: 'workspace@cheaprouter.local',
    priority: 2,
    isActive: 1,
    mediaEnabled: true,
    isMediaActive: true,
    data: JSON.stringify({ testStatus: 'active', mediaEnabled: true, isMediaActive: true }),
    testStatus: 'active',
    lastError: null,
    createdAt: YESTERDAY,
    updatedAt: NOW,
    providerSpecificData: { testStatus: 'active', mediaEnabled: true, isMediaActive: true },
  },
  {
    id: 'conn-deepseek-1',
    provider: 'deepseek',
    authType: 'apikey',
    name: 'DeepSeek Direct',
    displayName: 'DeepSeek Direct',
    email: null,
    priority: 2,
    isActive: 1,
    mediaEnabled: false,
    isMediaActive: false,
    data: JSON.stringify({ testStatus: 'active' }),
    apiKeyMasked: 'sk-ds-demo••••••••••91f0',
    testStatus: 'active',
    lastError: null,
    createdAt: YESTERDAY,
    updatedAt: NOW,
    providerSpecificData: { testStatus: 'active' },
  },
  {
    id: 'conn-pollinations-1',
    provider: 'pollinations',
    authType: 'apikey',
    name: 'Pollinations Media',
    displayName: 'Pollinations Media',
    email: null,
    priority: 1,
    isActive: 1,
    mediaEnabled: true,
    isMediaActive: true,
    data: JSON.stringify({ testStatus: 'active', mediaEnabled: true, isMediaActive: true }),
    apiKeyMasked: 'plln-demo••••••••••4a12',
    testStatus: 'active',
    lastError: null,
    createdAt: YESTERDAY,
    updatedAt: NOW,
    providerSpecificData: { testStatus: 'active', mediaEnabled: true, isMediaActive: true },
  },
  {
    id: 'conn-fal-1',
    provider: 'fal-ai',
    authType: 'apikey',
    name: 'Fal.ai Image & Video',
    displayName: 'Fal.ai Image & Video',
    email: null,
    priority: 1,
    isActive: 1,
    mediaEnabled: true,
    isMediaActive: true,
    data: JSON.stringify({ testStatus: 'active', mediaEnabled: true, isMediaActive: true }),
    apiKeyMasked: 'fal-demo•••••••••••88c1',
    testStatus: 'active',
    lastError: null,
    createdAt: YESTERDAY,
    updatedAt: NOW,
    providerSpecificData: { testStatus: 'active', mediaEnabled: true, isMediaActive: true },
  },
  {
    id: 'conn-elevenlabs-1',
    provider: 'elevenlabs',
    authType: 'apikey',
    name: 'ElevenLabs Voice',
    displayName: 'ElevenLabs Voice',
    email: null,
    priority: 1,
    isActive: 1,
    mediaEnabled: true,
    isMediaActive: true,
    data: JSON.stringify({ testStatus: 'active', mediaEnabled: true, isMediaActive: true }),
    apiKeyMasked: 'el-demo••••••••••••33b9',
    testStatus: 'active',
    lastError: null,
    createdAt: YESTERDAY,
    updatedAt: NOW,
    providerSpecificData: { testStatus: 'active', mediaEnabled: true, isMediaActive: true },
  },
  {
    id: 'conn-selfhosted-tts-1',
    provider: 'selfhosted-tts',
    authType: 'none',
    name: 'Kokoro / Self-Hosted TTS',
    displayName: 'Kokoro / Self-Hosted TTS',
    email: null,
    priority: 1,
    isActive: 1,
    mediaEnabled: true,
    isMediaActive: true,
    data: JSON.stringify({ testStatus: 'active', mediaEnabled: true, isMediaActive: true }),
    testStatus: 'active',
    lastError: null,
    createdAt: YESTERDAY,
    updatedAt: NOW,
    providerSpecificData: { testStatus: 'active', mediaEnabled: true, isMediaActive: true },
  },
  {
    id: 'conn-selfhosted-stt-1',
    provider: 'selfhosted-stt',
    authType: 'apikey',
    name: 'Whisper / Self-Hosted STT',
    displayName: 'Whisper / Self-Hosted STT',
    email: null,
    priority: 1,
    isActive: 1,
    mediaEnabled: true,
    isMediaActive: true,
    data: JSON.stringify({ testStatus: 'active', mediaEnabled: true, isMediaActive: true }),
    apiKeyMasked: 'whsp-demo••••••••••11e0',
    testStatus: 'active',
    lastError: null,
    createdAt: YESTERDAY,
    updatedAt: NOW,
    providerSpecificData: { testStatus: 'active', mediaEnabled: true, isMediaActive: true },
  },
  {
    id: 'conn-100m-1',
    provider: 'openai-compatible-chat-a5c55097-f2a5-4a11-9501-07d58d674ed3',
    authType: 'apikey',
    name: '100m Primary',
    displayName: '100m Primary',
    email: null,
    priority: 1,
    isActive: 1,
    mediaEnabled: false,
    isMediaActive: false,
    data: JSON.stringify({ testStatus: 'ok' }),
    apiKeyMasked: 'sk-demo••••••••••••100m',
    testStatus: 'ok',
    lastError: null,
    createdAt: YESTERDAY,
    updatedAt: NOW,
    providerSpecificData: { testStatus: 'ok' },
  },
  {
    id: 'conn-subq-1',
    provider: 'openai-compatible-chat-4cc16a13-184a-4c11-9b25-68f8010df352',
    authType: 'apikey',
    name: 'subQ Primary',
    displayName: 'subQ Primary',
    email: null,
    priority: 1,
    isActive: 1,
    mediaEnabled: false,
    isMediaActive: false,
    data: JSON.stringify({ testStatus: 'ok' }),
    apiKeyMasked: 'sk-demo••••••••••••subq',
    testStatus: 'ok',
    lastError: null,
    createdAt: YESTERDAY,
    updatedAt: NOW,
    providerSpecificData: { testStatus: 'ok' },
  },
  {
    id: 'conn-howtofix-1',
    provider: 'openai-compatible-chat-dc87738a-006d-4e09-85a0-e4624ffcff1d',
    authType: 'apikey',
    name: 'howtofix Primary',
    displayName: 'howtofix Primary',
    email: null,
    priority: 1,
    isActive: 1,
    mediaEnabled: false,
    isMediaActive: false,
    data: JSON.stringify({ testStatus: 'ok' }),
    apiKeyMasked: 'sk-demo••••••••••••htfx',
    testStatus: 'ok',
    lastError: null,
    createdAt: YESTERDAY,
    updatedAt: NOW,
    providerSpecificData: { testStatus: 'ok' },
  },
  {
    id: 'conn-hinoki-1',
    provider: 'openai-compatible-chat-632ab1f0-d6ab-47f5-99fb-86c38193a13b',
    authType: 'apikey',
    name: 'hinoki Primary',
    displayName: 'hinoki Primary',
    email: null,
    priority: 1,
    isActive: 1,
    mediaEnabled: false,
    isMediaActive: false,
    data: JSON.stringify({ testStatus: 'ok' }),
    apiKeyMasked: 'sk-demo••••••••••••hnki',
    testStatus: 'ok',
    lastError: null,
    createdAt: YESTERDAY,
    updatedAt: NOW,
    providerSpecificData: { testStatus: 'ok' },
  },
  {
    id: 'conn-keyoapi-1',
    provider: 'openai-compatible-chat-e0520750-ed96-4182-8604-b70bcbdcddae',
    authType: 'apikey',
    name: 'keyoapi Primary',
    displayName: 'keyoapi Primary',
    email: null,
    priority: 1,
    isActive: 1,
    mediaEnabled: false,
    isMediaActive: false,
    data: JSON.stringify({ testStatus: 'ok' }),
    apiKeyMasked: 'sk-demo••••••••••••keyo',
    testStatus: 'ok',
    lastError: null,
    createdAt: YESTERDAY,
    updatedAt: NOW,
    providerSpecificData: { testStatus: 'ok' },
  },
  {
    id: 'conn-pollinations-chat-1',
    provider: 'openai-compatible-chat-pollinations',
    authType: 'apikey',
    name: 'Pollinations AI Primary',
    displayName: 'Pollinations AI Primary',
    email: null,
    priority: 1,
    isActive: 1,
    mediaEnabled: false,
    isMediaActive: false,
    data: JSON.stringify({ testStatus: 'ok' }),
    apiKeyMasked: 'sk-demo••••••••••••plln',
    testStatus: 'ok',
    lastError: null,
    createdAt: YESTERDAY,
    updatedAt: NOW,
    providerSpecificData: { testStatus: 'ok' },
  },
]

let providerNodes: ProviderNode[] = [
  {
    id: 'openai-compatible-chat-local-vllm',
    type: 'openai-compatible',
    name: 'Local vLLM Cluster',
    prefix: 'local',
    apiType: 'chat',
    baseUrl: 'http://127.0.0.1:8000/v1',
    urlSuffix: 'local-vllm',
    endpointPath: '/chat/completions',
    modelIds: ['qwen3-32b-instruct', 'llama-3.3-70b-instruct'],
    createdAt: YESTERDAY,
    updatedAt: NOW,
    limits: {
      rpm: 120,
      tpm: 250000,
      concurrency: 16,
      tokenQuota: 0,
      queueTimeoutMs: 5000,
      quotaResetId: 1,
      usedTokens: 42810,
      expired: false,
      rpmUsedWindow: 4,
      activeConcurrency: 1,
    },
  },
  {
    id: 'openai-compatible-chat-a5c55097-f2a5-4a11-9501-07d58d674ed3',
    type: 'openai-compatible',
    name: '100m',
    prefix: '100m',
    apiType: 'chat',
    baseUrl: 'https://100milionseek.top/v1',
    endpointPath: '/chat/completions',
    modelIds: ['deepseek-chat', 'deepseek-reasoner', 'gpt-4o-mini'],
    createdAt: YESTERDAY,
    updatedAt: NOW,
  },
  {
    id: 'openai-compatible-chat-4cc16a13-184a-4c11-9b25-68f8010df352',
    type: 'openai-compatible',
    name: 'subQ',
    prefix: 'subq',
    apiType: 'chat',
    baseUrl: 'https://api.subq.ai/v1',
    endpointPath: '/chat/completions',
    modelIds: ['claude-sonnet-4-20250514', 'gpt-4.1', 'gemini-2.5-pro'],
    createdAt: YESTERDAY,
    updatedAt: NOW,
  },
  {
    id: 'openai-compatible-chat-dc87738a-006d-4e09-85a0-e4624ffcff1d',
    type: 'openai-compatible',
    name: 'howtofix',
    prefix: 'howtofix',
    apiType: 'chat',
    baseUrl: 'https://api.howtofix.id/v1',
    endpointPath: '/chat/completions',
    modelIds: ['gpt-4.1-mini', 'claude-3.7-sonnet', 'qwen3-coder-plus'],
    createdAt: YESTERDAY,
    updatedAt: NOW,
  },
  {
    id: 'openai-compatible-chat-632ab1f0-d6ab-47f5-99fb-86c38193a13b',
    type: 'openai-compatible',
    name: 'hinoki',
    prefix: 'hinoki',
    apiType: 'chat',
    baseUrl: 'https://inference.hinoki.security/v1',
    endpointPath: '/chat/completions',
    modelIds: ['llama-3.3-70b-instruct', 'qwen-2.5-72b-instruct', 'mistral-large-2'],
    createdAt: YESTERDAY,
    updatedAt: NOW,
  },
  {
    id: 'openai-compatible-chat-e0520750-ed96-4182-8604-b70bcbdcddae',
    type: 'openai-compatible',
    name: 'keyoapi',
    prefix: 'keyoapi',
    apiType: 'chat',
    baseUrl: 'https://www.keyoapi.xyz/v1',
    endpointPath: '/chat/completions',
    modelIds: ['gpt-4o', 'claude-haiku-4.5', 'deepseek-v3'],
    createdAt: YESTERDAY,
    updatedAt: NOW,
  },
  {
    id: 'openai-compatible-chat-pollinations',
    type: 'openai-compatible',
    name: 'Pollinations AI',
    prefix: 'pollinations',
    apiType: 'openai-compatible',
    baseUrl: 'https://gen.pollinations.ai/v1',
    endpointPath: '/chat/completions',
    modelIds: ['openai', 'openai-fast', 'mistral', 'gemini-search'],
    createdAt: YESTERDAY,
    updatedAt: NOW,
  },
]

let combos: Combo[] = [
  {
    id: 'combo-smart-coding',
    name: 'smart-coding',
    kind: 'chat',
    models: JSON.stringify([
      'claude/claude-sonnet-4-20250514',
      'openai/gpt-4.1',
      'deepseek/deepseek-chat',
    ]),
    strategy: 'priority',
    createdAt: YESTERDAY,
    updatedAt: NOW,
  },
  {
    id: 'combo-fast-free',
    name: 'fast-free',
    kind: 'chat',
    models: JSON.stringify([
      'gemini/gemini-2.5-flash',
      'deepseek/deepseek-chat',
    ]),
    strategy: 'round-robin',
    createdAt: YESTERDAY,
    updatedAt: NOW,
  },
]

let customModels: Array<{ id: string; name?: string; providerAlias?: string; type?: string; kind?: string }> = [
  { id: 'qwen3-32b-instruct', name: 'Qwen 3 32B', providerAlias: 'local', type: 'chat', kind: 'chat' },
  { id: 'deepseek-chat', name: 'DeepSeek Chat', providerAlias: 'openai-compatible-chat-a5c55097-f2a5-4a11-9501-07d58d674ed3', type: 'chat', kind: 'chat' },
  { id: 'deepseek-reasoner', name: 'DeepSeek Reasoner', providerAlias: 'openai-compatible-chat-a5c55097-f2a5-4a11-9501-07d58d674ed3', type: 'chat', kind: 'chat' },
  { id: 'gpt-4o-mini', name: 'GPT-4o Mini', providerAlias: 'openai-compatible-chat-a5c55097-f2a5-4a11-9501-07d58d674ed3', type: 'chat', kind: 'chat' },
  { id: 'claude-sonnet-4-20250514', name: 'Claude Sonnet 4', providerAlias: 'openai-compatible-chat-4cc16a13-184a-4c11-9b25-68f8010df352', type: 'chat', kind: 'chat' },
  { id: 'gpt-4.1', name: 'GPT-4.1', providerAlias: 'openai-compatible-chat-4cc16a13-184a-4c11-9b25-68f8010df352', type: 'chat', kind: 'chat' },
  { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', providerAlias: 'openai-compatible-chat-4cc16a13-184a-4c11-9b25-68f8010df352', type: 'chat', kind: 'chat' },
  { id: 'gpt-4.1-mini', name: 'GPT-4.1 Mini', providerAlias: 'openai-compatible-chat-dc87738a-006d-4e09-85a0-e4624ffcff1d', type: 'chat', kind: 'chat' },
  { id: 'claude-3.7-sonnet', name: 'Claude 3.7 Sonnet', providerAlias: 'openai-compatible-chat-dc87738a-006d-4e09-85a0-e4624ffcff1d', type: 'chat', kind: 'chat' },
  { id: 'qwen3-coder-plus', name: 'Qwen 3 Coder Plus', providerAlias: 'openai-compatible-chat-dc87738a-006d-4e09-85a0-e4624ffcff1d', type: 'chat', kind: 'chat' },
  { id: 'llama-3.3-70b-instruct', name: 'Llama 3.3 70B Instruct', providerAlias: 'openai-compatible-chat-632ab1f0-d6ab-47f5-99fb-86c38193a13b', type: 'chat', kind: 'chat' },
  { id: 'qwen-2.5-72b-instruct', name: 'Qwen 2.5 72B Instruct', providerAlias: 'openai-compatible-chat-632ab1f0-d6ab-47f5-99fb-86c38193a13b', type: 'chat', kind: 'chat' },
  { id: 'mistral-large-2', name: 'Mistral Large 2', providerAlias: 'openai-compatible-chat-632ab1f0-d6ab-47f5-99fb-86c38193a13b', type: 'chat', kind: 'chat' },
  { id: 'gpt-4o', name: 'GPT-4o', providerAlias: 'openai-compatible-chat-e0520750-ed96-4182-8604-b70bcbdcddae', type: 'chat', kind: 'chat' },
  { id: 'claude-haiku-4.5', name: 'Claude Haiku 4.5', providerAlias: 'openai-compatible-chat-e0520750-ed96-4182-8604-b70bcbdcddae', type: 'chat', kind: 'chat' },
  { id: 'deepseek-v3', name: 'DeepSeek V3', providerAlias: 'openai-compatible-chat-e0520750-ed96-4182-8604-b70bcbdcddae', type: 'chat', kind: 'chat' },
  { id: 'openai', name: 'OpenAI (Pollinations)', providerAlias: 'openai-compatible-chat-pollinations', type: 'chat', kind: 'chat' },
  { id: 'openai-fast', name: 'OpenAI Fast (Pollinations)', providerAlias: 'openai-compatible-chat-pollinations', type: 'chat', kind: 'chat' },
  { id: 'mistral', name: 'Mistral (Pollinations)', providerAlias: 'openai-compatible-chat-pollinations', type: 'chat', kind: 'chat' },
  { id: 'gemini-search', name: 'Gemini Search (Pollinations)', providerAlias: 'openai-compatible-chat-pollinations', type: 'chat', kind: 'chat' },
]

const DEMO_DISABLED_MODELS_STORAGE_KEY = 'cheaprouter_demo_disabled_models'

function loadDemoDisabledModels(): Record<string, string[]> {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(DEMO_DISABLED_MODELS_STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as unknown
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const out: Record<string, string[]> = {}
          for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
            if (Array.isArray(v)) {
              out[k] = v.filter((x): x is string => typeof x === 'string')
            }
          }
          return out
        }
      }
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
  return {}
}

function saveDemoDisabledModels(next: Record<string, string[]>): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DEMO_DISABLED_MODELS_STORAGE_KEY, JSON.stringify(next))
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
}

let disabledModels: Record<string, string[]> = loadDemoDisabledModels()

const DEMO_USERS: ResellerUser[] = [
  {
    id: 'user-demo-1',
    email: 'alice@example.com',
    name: 'Alice Chen',
    planTier: 'pro',
    planActivatedAt: '2026-12-01T00:00:00Z',
    planExpiresAt: '2027-01-01T00:00:00Z',
    tokenBudget: 5000000,
    tokensUsed: 1284500,
    rpmLimit: 60,
    isBanned: false,
    keysCount: 2,
    activeKeysCount: 2,
    inactiveKeysCount: 0,
    customProviderKeysCount: 0,
    createdAt: YESTERDAY,
    updatedAt: NOW,
  },
  {
    id: 'user-demo-2',
    email: 'bob@example.com',
    name: 'Bob Rivera',
    planTier: 'starter',
    planActivatedAt: '2026-11-15T00:00:00Z',
    planExpiresAt: '2026-12-15T00:00:00Z',
    tokenBudget: 1000000,
    tokensUsed: 342100,
    rpmLimit: 30,
    isBanned: false,
    keysCount: 1,
    activeKeysCount: 1,
    inactiveKeysCount: 0,
    customProviderKeysCount: 0,
    createdAt: YESTERDAY,
    updatedAt: NOW,
  },
]

const DEMO_API_KEYS: APIKey[] = [
  {
    id: 'key-demo-1',
    key: '',
    keyDisplay: 'sk-cr-demo••••••••••a1b2',
    name: 'Default Workspace Key',
    machineId: 'ws-local-01',
    isActive: 1,
    createdAt: YESTERDAY,
    lastUsedAt: ONE_HOUR_AGO,
    usedCount: 142,
    rateLimitRpm: 60,
    rateLimitTpm: 120000,
    rateLimitConcurrency: 8,
    tokenQuota: 5000000,
    usedTokens: 1284500,
    limitMicros: 25000000,
    limitTokens: 5000000,
    budgetPeriod: 'monthly',
    alertPct: 80,
    hardCutoff: true,
    planId: 'plan-pro',
    userId: 'user-demo-1',
  },
  {
    id: 'key-demo-2',
    key: '',
    keyDisplay: 'sk-cr-demo••••••••••c3d4',
    name: 'CI / Automation Runner',
    machineId: 'ci-runner-01',
    isActive: 1,
    createdAt: YESTERDAY,
    lastUsedAt: NOW,
    usedCount: 58,
    rateLimitRpm: 30,
    rateLimitTpm: 60000,
    rateLimitConcurrency: 4,
    tokenQuota: 1000000,
    usedTokens: 342100,
    limitMicros: 10000000,
    limitTokens: 1000000,
    budgetPeriod: 'monthly',
    alertPct: 85,
    hardCutoff: false,
    planId: 'plan-starter',
    userId: 'user-demo-2',
  },
]

const DEMO_PLANS: Plan[] = [
  {
    id: 'plan-starter',
    name: 'Starter',
    description: 'Entry tier for light development and evaluation',
    limitMicros: 10000000,
    limitTokens: 1000000,
    rpmLimit: 30,
    tpmLimit: 60000,
    concurrencyLimit: 4,
    period: 'monthly',
    alertPct: 85,
    hardCutoff: false,
    allowedModels: [],
    createdAt: YESTERDAY,
    updatedAt: NOW,
  },
  {
    id: 'plan-pro',
    name: 'Pro',
    description: 'Production tier with higher rate limits and model access',
    limitMicros: 25000000,
    limitTokens: 5000000,
    rpmLimit: 60,
    tpmLimit: 120000,
    concurrencyLimit: 8,
    period: 'monthly',
    alertPct: 80,
    hardCutoff: true,
    allowedModels: [],
    createdAt: YESTERDAY,
    updatedAt: NOW,
  },
]

const DEMO_SETTINGS_STORAGE_KEY = 'cheaprouter_demo_settings'

const DEFAULT_RTK_CATEGORIES: Record<string, boolean> = {
  git: true,
  build: true,
  test: true,
  package: true,
  docker: true,
  system: true,
}

const DEFAULT_SETTINGS: Settings = {
  appName: 'CheapRouter',
  requireApiKey: false,
  requireLogin: false,
  hasPassword: false,
  rtkEnabled: true,
  rtkMode: 'simple',
  rtkIntensity: 'standard',
  rtkMaxLines: 250,
  rtkMaxChars: 12000,
  rtkDeduplicate: true,
  rtkCategories: { ...DEFAULT_RTK_CATEGORIES },
  rtkFilters: {},
  rtkRawRetention: 'failures',
  cavemanEnabled: false,
  cavemanMode: 'simple',
  cavemanLevel: 'lite',
  cavemanAutoClarity: true,
  cavemanLanguage: 'en',
  cavemanInputMode: false,
  cavemanPreserveKeywords: '',
  headroomEnabled: false,
  headroomAutostart: false,
  headroomEngine: 'builtin',
  headroomUrl: 'http://127.0.0.1:8787',
  headroomTimeoutMs: 3000,
  headroomKompress: false,
  semanticCacheEnabled: true,
  semanticCacheTTL: 3600,
  semanticCacheMaxEntries: 1000,
  claudeCacheTtl: '5m',
  fallbackStrategy: 'priority',
  comboStrategy: 'priority',
  stickyRoundRobinLimit: 3,
  comboStickyRoundRobinLimit: 3,
  enableObservability: true,
  systemPromptEnabled: false,
  outboundProxyEnabled: false,
  displayCurrency: {
    code: 'USD',
    rates: { USD: 1, EUR: 0.92, GBP: 0.79 },
    showBoth: false,
    updatedAt: NOW,
  },
}

function loadDemoSettings(): Settings {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(DEMO_SETTINGS_STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Settings>
        return {
          ...DEFAULT_SETTINGS,
          ...parsed,
          rtkCategories: {
            ...DEFAULT_RTK_CATEGORIES,
            ...(parsed.rtkCategories || {}),
          },
          rtkFilters: {
            ...(parsed.rtkFilters || {}),
          },
        }
      }
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
  return { ...DEFAULT_SETTINGS }
}

function saveDemoSettings(next: Settings): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DEMO_SETTINGS_STORAGE_KEY, JSON.stringify(next))
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
}

let settings: Settings = loadDemoSettings()

const headroomState = {
  installed: true,
  running: false,
  pid: null as number | null,
  version: '0.4.2',
  extras: { code: false, ml: false } as { code: boolean; ml: boolean },
  log: '[demo] Headroom environment initialized (python3.12, v0.4.2)\n',
}

const DEMO_LIMITS: ModelLimitPolicy[] = [
  {
    id: 'limit-demo-1',
    targetType: 'combo',
    targetId: 'smart-coding',
    targetName: 'smart-coding',
    totalTokenPool: 2000000,
    consumedTokens: 482300,
    rpmLimit: 60,
    tpmLimit: 120000,
    resetWindow: 'monthly',
    onExhaustion: 'fallback',
    fallbackTarget: 'fast-free',
    isActive: true,
    createdAt: YESTERDAY,
    updatedAt: NOW,
  },
  {
    id: 'limit-demo-2',
    targetType: 'model',
    targetId: 'openai/gpt-4.1',
    targetName: 'openai/gpt-4.1',
    providerId: 'openai',
    totalTokenPool: 1000000,
    consumedTokens: 195400,
    rpmLimit: 40,
    tpmLimit: 80000,
    resetWindow: 'daily',
    onExhaustion: 'error',
    customErrorMessage: 'Daily GPT-4.1 token pool exhausted.',
    isActive: true,
    createdAt: YESTERDAY,
    updatedAt: NOW,
  },
]

const DEMO_LIMITS_TARGETS: LimitsTargetOption[] = [
  { type: 'combo', id: 'smart-coding', name: 'smart-coding' },
  { type: 'combo', id: 'fast-free', name: 'fast-free' },
  { type: 'model', id: 'openai/gpt-4.1', name: 'openai/gpt-4.1', providerId: 'openai' },
  { type: 'model', id: 'claude/claude-sonnet-4-20250514', name: 'claude/claude-sonnet-4-20250514', providerId: 'claude' },
  { type: 'model', id: 'gemini/gemini-2.5-flash', name: 'gemini/gemini-2.5-flash', providerId: 'gemini' },
]

const DEMO_CURATION_MODELS: CurationModelItem[] = [
  {
    providerId: 'claude',
    providerName: 'Claude',
    originalModelId: 'claude-sonnet-4-20250514',
    displayName: 'Claude Sonnet 4',
    customName: 'Claude Sonnet 4',
    customAlias: 'sonnet-4',
    contextWindow: 200000,
    inputPrice: 3.0,
    cachePrice: 0.3,
    outputPrice: 15.0,
    origInputPrice: 3.0,
    origCachePrice: 0.3,
    origOutputPrice: 15.0,
    isActive: true,
    isFree: false,
  },
  {
    providerId: 'openai',
    providerName: 'OpenAI',
    originalModelId: 'gpt-4.1',
    displayName: 'GPT-4.1',
    customName: 'GPT-4.1',
    customAlias: 'gpt-4.1',
    contextWindow: 1047576,
    inputPrice: 2.0,
    cachePrice: 0.5,
    outputPrice: 8.0,
    origInputPrice: 2.0,
    origCachePrice: 0.5,
    origOutputPrice: 8.0,
    isActive: true,
    isFree: false,
  },
  {
    providerId: 'gemini',
    providerName: 'Gemini',
    originalModelId: 'gemini-2.5-flash',
    displayName: 'Gemini 2.5 Flash',
    customName: 'Gemini 2.5 Flash',
    customAlias: 'flash-2.5',
    contextWindow: 1048576,
    inputPrice: 0.15,
    cachePrice: 0.0375,
    outputPrice: 0.6,
    origInputPrice: 0.15,
    origCachePrice: 0.0375,
    origOutputPrice: 0.6,
    isActive: true,
    isFree: true,
  },
  {
    providerId: 'deepseek',
    providerName: 'DeepSeek',
    originalModelId: 'deepseek-chat',
    displayName: 'DeepSeek V3',
    customName: 'DeepSeek V3',
    customAlias: 'ds-v3',
    contextWindow: 128000,
    inputPrice: 0.27,
    cachePrice: 0.07,
    outputPrice: 1.1,
    origInputPrice: 0.27,
    origCachePrice: 0.07,
    origOutputPrice: 1.1,
    isActive: true,
    isFree: false,
  },
]

const DEMO_PROXY_POOLS_STORAGE_KEY = 'cheaprouter_demo_proxypools'

const DEMO_PROXY_POOLS: ProxyPool[] = [
  {
    id: 'pool-demo-1',
    name: 'US-East Residential',
    type: 'http',
    proxyUrl: 'http://proxy-us-east.example.internal:8080',
    isActive: true,
    testStatus: 'passed',
    latency: 142,
    lastTestedAt: ONE_HOUR_AGO,
    boundConnectionCount: 2,
    createdAt: YESTERDAY,
    updatedAt: NOW,
  },
  {
    id: 'pool-demo-2',
    name: 'EU-Central SOCKS5',
    type: 'socks5',
    proxyUrl: 'socks5://proxy-eu-central.example.internal:1080',
    isActive: true,
    testStatus: 'passed',
    latency: 218,
    lastTestedAt: ONE_HOUR_AGO,
    boundConnectionCount: 1,
    createdAt: YESTERDAY,
    updatedAt: NOW,
  },
]

function loadProxyPoolsState(): ProxyPool[] {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(DEMO_PROXY_POOLS_STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed)) return parsed as ProxyPool[]
      }
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
  return DEMO_PROXY_POOLS.map((pool) => ({ ...pool }))
}

function saveProxyPoolsState(pools: ProxyPool[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DEMO_PROXY_POOLS_STORAGE_KEY, JSON.stringify(pools))
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
}

let proxyPools: ProxyPool[] = loadProxyPoolsState()

function buildUsageDashboard(): UsageDashboardResponse {
  const daily = Array.from({ length: 14 }, (_, idx) => {
    const d = new Date(Date.now() - (13 - idx) * 86_400_000)
    const requests = 40 + ((idx * 17) % 65)
    const tokens = requests * 1850
    return {
      date: d.toISOString().slice(0, 10),
      requests,
      tokens,
      cost: Number((tokens * 0.0000024).toFixed(4)),
    }
  })
  return {
    daily,
    nodes: [
      {
        name: 'Claude Pro Account',
        provider: 'claude',
        requests: 312,
        errors: 2,
        successRate: 99.4,
        avgLatencyMs: 1420,
        avgTtftMs: 410,
        avgSpeed: 64.2,
        hasPerfData: true,
        score: 98,
        promptTokens: 482000,
        completionTokens: 164000,
        cost: 3.91,
        lastUsed: NOW,
      },
      {
        name: 'OpenAI Primary',
        provider: 'openai',
        requests: 248,
        errors: 1,
        successRate: 99.6,
        avgLatencyMs: 1180,
        avgTtftMs: 360,
        avgSpeed: 72.5,
        hasPerfData: true,
        score: 99,
        promptTokens: 390000,
        completionTokens: 121000,
        cost: 1.75,
        lastUsed: ONE_HOUR_AGO,
      },
      {
        name: 'Gemini Workspace',
        provider: 'gemini',
        requests: 194,
        errors: 0,
        successRate: 100,
        avgLatencyMs: 790,
        avgTtftMs: 220,
        avgSpeed: 108.4,
        hasPerfData: true,
        score: 100,
        promptTokens: 295000,
        completionTokens: 98000,
        cost: 0.11,
        lastUsed: NOW,
      },
    ],
    models: [
      {
        model: 'claude-sonnet-4-20250514',
        provider: 'claude',
        requests: 312,
        errors: 2,
        successRate: 99.4,
        avgLatencyMs: 1420,
        avgTtftMs: 410,
        avgSpeed: 64.2,
        hasPerfData: true,
        score: 98,
        promptTokens: 482000,
        completionTokens: 164000,
        cost: 3.91,
        lastUsed: NOW,
      },
      {
        model: 'gpt-4.1',
        provider: 'openai',
        requests: 248,
        errors: 1,
        successRate: 99.6,
        avgLatencyMs: 1180,
        avgTtftMs: 360,
        avgSpeed: 72.5,
        hasPerfData: true,
        score: 99,
        promptTokens: 390000,
        completionTokens: 121000,
        cost: 1.75,
        lastUsed: ONE_HOUR_AGO,
      },
    ],
    lifetime: {
      totalRequests: 754,
      totalTokens: 1550000,
      peakTokens: 194250,
      peakDate: daily[daily.length - 1].date,
      currentStreak: 14,
      longestStreak: 14,
      topModel: { model: 'claude-sonnet-4-20250514', provider: 'claude', tokens: 646000 },
      cacheHitRate: 34.2,
      successRate: 99.6,
    },
  }
}

const DEMO_REQUEST_DETAILS = [
  {
    id: 'req-demo-101',
    status: 'success',
    timestamp: NOW,
    startedAt: NOW,
    endedAt: NOW,
    provider: 'claude',
    model: 'claude-sonnet-4-20250514',
    requestedModel: 'smart-coding',
    combo: 'smart-coding',
    connectionId: 'conn-anthropic-1',
    connName: 'Claude Pro Account',
    apiKey: 'sk-cr-demo••••••••••a1b2',
    protocol: 'openai',
    cost: 0.0142,
    latency: { total: 1280, ttft: 390 },
    tokens: {
      prompt_tokens: 1840,
      completion_tokens: 520,
      cached_tokens: 640,
    },
    request: {
      messages: [
        { role: 'user', content: 'Refactor the retry middleware to use exponential backoff.' },
      ],
    },
    response: {
      status: 200,
      content: 'Here is the updated retry middleware with jittered exponential backoff...',
    },
  },
  {
    id: 'req-demo-102',
    status: 'success',
    timestamp: ONE_HOUR_AGO,
    startedAt: ONE_HOUR_AGO,
    endedAt: ONE_HOUR_AGO,
    provider: 'openai',
    model: 'gpt-4.1',
    requestedModel: 'openai/gpt-4.1',
    connectionId: 'conn-openai-1',
    connName: 'OpenAI Primary',
    apiKey: 'sk-cr-demo••••••••••a1b2',
    protocol: 'openai',
    cost: 0.0086,
    latency: { total: 1050, ttft: 310 },
    tokens: {
      prompt_tokens: 1220,
      completion_tokens: 410,
      cached_tokens: 0,
    },
    request: {
      messages: [
        { role: 'user', content: 'Summarize the API schema diff for v2.4.' },
      ],
    },
    response: {
      status: 200,
      content: 'Summary of v2.4 API schema changes: added budgetPeriod and alertPct fields.',
    },
  },
  {
    id: 'req-demo-103',
    status: 'success',
    timestamp: ONE_HOUR_AGO,
    startedAt: ONE_HOUR_AGO,
    endedAt: ONE_HOUR_AGO,
    provider: 'gemini',
    model: 'gemini-2.5-flash',
    requestedModel: 'fast-free',
    combo: 'fast-free',
    connectionId: 'conn-gemini-1',
    connName: 'Gemini Workspace',
    apiKey: 'sk-cr-demo••••••••••c3d4',
    protocol: 'openai',
    cost: 0.0011,
    latency: { total: 640, ttft: 185 },
    tokens: {
      prompt_tokens: 920,
      completion_tokens: 310,
      cached_tokens: 300,
    },
    request: {
      messages: [
        { role: 'user', content: 'Generate unit test cases for normalizeConnection.' },
      ],
    },
    response: {
      status: 200,
      content: 'Here are the unit tests covering legacy data strings and wire overrides.',
    },
  },
]

const DEMO_JAILBREAK_PRESETS: JailbreakDoc[] = [
  {
    id: 'default',
    name: 'Default Persona',
    kind: 'PERSONA',
    prompt: 'Respond directly, concisely, and accurately with technical precision.',
    geminiSafety: false,
    source: 'local',
    keywords: [{ text: 'sonnet', mode: 'partial' }],
    excludes: [],
    order: 0,
    createdAt: YESTERDAY,
    updatedAt: NOW,
  },
  {
    id: 'architect',
    name: 'Systems Architect',
    kind: 'SOUL',
    prompt: 'Analyze trade-offs, failure modes, and invariants before proposing code.',
    geminiSafety: false,
    source: 'local',
    keywords: [{ text: 'gpt-4.1', mode: 'partial' }],
    excludes: [],
    order: 1,
    createdAt: YESTERDAY,
    updatedAt: NOW,
  },
]

type CliToolStatusEntry = { installed?: boolean; version?: string | null; hasCheapRouter?: boolean }
type CliToolConfigEntry = NonNullable<CliToolSettingsResponse['currentConfig']>

const DEMO_CLI_TOOLS_STORAGE_KEY = 'cheaprouter_demo_clitools'

const DEFAULT_CLI_TOOLS_STATUSES: Record<string, CliToolStatusEntry> = {
  claude: { installed: true, version: '1.0.32', hasCheapRouter: true },
  codex: { installed: true, version: '0.28.0', hasCheapRouter: false },
  opencode: { installed: true, version: '0.4.1', hasCheapRouter: false },
  cursor: { installed: true, version: '0.48.9', hasCheapRouter: false },
  cline: { installed: true, version: '3.12.1', hasCheapRouter: false },
  hermes: { installed: true, version: '0.2.0', hasCheapRouter: true },
  copilot: { installed: true, version: '1.280.0', hasCheapRouter: false },
  kilo: { installed: false, version: null, hasCheapRouter: false },
  droid: { installed: false, version: null, hasCheapRouter: false },
  crush: { installed: false, version: null, hasCheapRouter: false },
  pi: { installed: false, version: null, hasCheapRouter: false },
  omp: { installed: false, version: null, hasCheapRouter: false },
  antigravity: { installed: false, version: null, hasCheapRouter: false },
  kiro: { installed: false, version: null, hasCheapRouter: false },
  devin: { installed: false, version: null, hasCheapRouter: false },
  openclaw: { installed: false, version: null, hasCheapRouter: false },
  'grok-build': { installed: false, version: null, hasCheapRouter: false },
  cowork: { installed: false, version: null, hasCheapRouter: false },
  roo: { installed: false, version: null, hasCheapRouter: false },
  continue: { installed: false, version: null, hasCheapRouter: false },
  amp: { installed: false, version: null, hasCheapRouter: false },
  qwen: { installed: false, version: null, hasCheapRouter: false },
  'deepseek-tui': { installed: false, version: null, hasCheapRouter: false },
  jcode: { installed: false, version: null, hasCheapRouter: false },
  opendesign: { installed: false, version: null, hasCheapRouter: false },
  forge: { installed: false, version: null, hasCheapRouter: false },
  smelt: { installed: false, version: null, hasCheapRouter: false },
  codewhale: { installed: false, version: null, hasCheapRouter: false },
}

const DEFAULT_CLI_TOOL_CONFIGS: Record<string, CliToolConfigEntry> = {
  claude: {
    baseUrl: 'http://localhost:20128/v1',
    model: 'smart-coding',
    hasApiKey: true,
    tiers: {
      opus: 'claude-opus-4-20250514',
      sonnet: 'claude-sonnet-4-20250514',
      haiku: 'claude-3-5-haiku-20241022',
    },
  },
}

const DEFAULT_HERMES_PROFILES: HermesProfile[] = [
  {
    name: 'default',
    dir: '~/.hermes',
    isDefault: true,
    displayName: 'Default',
    command: 'hermes',
    alias: null,
    model: 'smart-coding',
    baseUrl: 'http://localhost:20128/v1',
    hasCheapRouter: true,
  },
  {
    name: 'work',
    dir: '~/.hermes/profiles/work',
    isDefault: false,
    displayName: 'Work',
    command: 'hermes -p work',
    alias: 'work',
    model: null,
    baseUrl: null,
    hasCheapRouter: false,
  },
]

const DEFAULT_HERMES_SETTINGS_MAP: Record<string, HermesSettings> = {
  default: {
    model: {
      default: 'smart-coding',
      provider: 'openai',
      base_url: 'http://localhost:20128/v1',
      api_key: 'sk-cheaprouter-local-token',
    },
    delegation: null,
    auxiliary: {},
  },
  work: {
    model: null,
    delegation: null,
    auxiliary: {},
  },
}

interface PersistedCliToolsState {
  statuses: Record<string, CliToolStatusEntry>
  configs: Record<string, CliToolConfigEntry>
  hermesProfiles: HermesProfile[]
  hermesSettings: Record<string, HermesSettings>
}

function loadCliToolsState(): PersistedCliToolsState {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(DEMO_CLI_TOOLS_STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedCliToolsState>
        return {
          statuses: { ...DEFAULT_CLI_TOOLS_STATUSES, ...(parsed.statuses || {}) },
          configs: { ...DEFAULT_CLI_TOOL_CONFIGS, ...(parsed.configs || {}) },
          hermesProfiles: Array.isArray(parsed.hermesProfiles) && parsed.hermesProfiles.length > 0
            ? parsed.hermesProfiles
            : DEFAULT_HERMES_PROFILES.map((p) => ({ ...p })),
          hermesSettings: { ...DEFAULT_HERMES_SETTINGS_MAP, ...(parsed.hermesSettings || {}) },
        }
      }
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
  return {
    statuses: Object.fromEntries(Object.entries(DEFAULT_CLI_TOOLS_STATUSES).map(([k, v]) => [k, { ...v }])),
    configs: Object.fromEntries(Object.entries(DEFAULT_CLI_TOOL_CONFIGS).map(([k, v]) => [k, { ...v }])),
    hermesProfiles: DEFAULT_HERMES_PROFILES.map((p) => ({ ...p })),
    hermesSettings: Object.fromEntries(Object.entries(DEFAULT_HERMES_SETTINGS_MAP).map(([k, v]) => [k, { ...v }])),
  }
}

function saveCliToolsState(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      const payload: PersistedCliToolsState = {
        statuses: cliToolStatuses,
        configs: cliToolConfigs,
        hermesProfiles: hermesProfilesState,
        hermesSettings: hermesSettingsMap,
      }
      localStorage.setItem(DEMO_CLI_TOOLS_STORAGE_KEY, JSON.stringify(payload))
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
}

const initialCliToolsState = loadCliToolsState()
const cliToolStatuses: Record<string, CliToolStatusEntry> = initialCliToolsState.statuses
const cliToolConfigs: Record<string, CliToolConfigEntry> = initialCliToolsState.configs
let hermesProfilesState: HermesProfile[] = initialCliToolsState.hermesProfiles
const hermesSettingsMap: Record<string, HermesSettings> = initialCliToolsState.hermesSettings

// ---------------------------------------------------------------------------
// Exact Token Saver Implementation (mirrors 9router/internal/tokensaver)
// ---------------------------------------------------------------------------

interface RTKConfigInput {
  mode?: string
  intensity?: string
  maxLines?: number
  maxChars?: number
  deduplicate?: boolean
  categories?: Record<string, boolean>
  filters?: Record<string, boolean>
  rawRetention?: string
}

interface RawMatchOutputDef {
  pattern: string
  message: string
  unless?: string
}

interface RawRTKFilterDef {
  id: string
  label: string
  category: string
  description: string
  priority: number
  patterns?: string[]
  hasCommands?: boolean
  stripAnsi?: boolean
  matchOutput?: RawMatchOutputDef[]
  includePatterns?: string[]
  dropPatterns?: string[]
  collapsePatterns?: string[]
  deduplicate?: boolean
  maxLines?: number
  headLines?: number
  tailLines?: number
  onEmpty?: string
  errorPatterns?: string[]
  summaryPatterns?: string[]
}

const RTK_FILTER_DEFS: RawRTKFilterDef[] = [{"id":"git-status","label":"Git Status","category":"git","description":"Keep branch, staged/unstaged headings, and changed file lines.","priority":95,"patterns":["^On branch ","^Changes (?:not staged|to be committed)","^Untracked files:"],"hasCommands":true,"includePatterns":["^On branch ","^Your branch ","^Changes ","^Untracked files:","^\\s*(modified|new file|deleted|renamed|both modified):","^\\s*[MADRCU?!]{1,2}\\s+"],"dropPatterns":["^\\s*$","^\\s*\\(use .*\\)$"],"maxLines":80,"headLines":12,"tailLines":20,"errorPatterns":["^Changes ","^Untracked files:"]},{"id":"git-branch","label":"Git Branch","category":"git","description":"Compact git branch/switch output.","priority":94,"patterns":["^\\*\\s+\\S+","Switched to (?:a new )?branch","Already on"],"hasCommands":true,"stripAnsi":true,"matchOutput":[{"pattern":"Switched to (?:a new )?branch","message":"git: switched branch","unless":"error|failed"},{"pattern":"Already on","message":"git: already on branch"}],"includePatterns":["^\\*\\s+\\S+","^\\s{2}\\S+","Switched to","Already on"],"dropPatterns":["^\\s*$"],"maxLines":60,"headLines":20,"tailLines":20,"errorPatterns":["error","failed"],"summaryPatterns":["Switched to","Already on"]},{"id":"git-diff","label":"Git Diff","category":"git","description":"Drop low-signal diff metadata while preserving files, hunks, and changed lines.","priority":94,"patterns":["^diff --git ","^@@\\s+-\\d+,\\d+\\s+\\+\\d+,\\d+\\s+@@"],"hasCommands":true,"dropPatterns":["^index [0-9a-f]+\\.\\.[0-9a-f]+.*$","^--- a/","^\\+\\+\\+ b/"],"collapsePatterns":["^\\s*$"],"deduplicate":true,"maxLines":180,"headLines":40,"tailLines":50,"errorPatterns":["^diff --git ","^@@ ","^[+-][^-+]"]},{"id":"build-typescript","label":"TypeScript","category":"build","description":"Keep TypeScript diagnostics and file locations.","priority":93,"patterns":["TS\\d{4}:","error TS\\d{4}"],"hasCommands":true,"includePatterns":["TS\\d{4}:","error TS\\d{4}","^Found \\d+ errors?"],"dropPatterns":["^\\s*$"],"maxLines":120,"headLines":20,"tailLines":40,"errorPatterns":["TS\\d{4}","Found \\d+"]},{"id":"test-vitest","label":"Vitest","category":"test","description":"Keep failing suites, failed tests, stack headers, and final summary.","priority":92,"patterns":["\\bvitest\\b","^ ✓ ","^ ❯ ","Test Files\\s+\\d+\\s+(?:passed|failed)"],"hasCommands":true,"includePatterns":["^\\s*FAIL\\s+","^\\s*❯\\s+","^\\s*×\\s+","Test Files\\s+","Tests\\s+","Duration\\s+","Error:","AssertionError","\\s+at\\s+"],"dropPatterns":["^\\s*✓\\s+","^\\s*stdout \\|","^\\s*stderr \\|"],"collapsePatterns":["^\\s*at "],"deduplicate":true,"maxLines":140,"headLines":24,"tailLines":50,"errorPatterns":["FAIL","Error:","AssertionError","Test Files"]},{"id":"test-cargo","label":"Cargo Test","category":"test","description":"Keep Cargo test failures and final summary.","priority":90,"patterns":["^running \\d+ tests?","test result:"],"hasCommands":true,"stripAnsi":true,"includePatterns":["^running \\d+ tests?","^test .* \\.\\.\\. FAILED","^failures:","^---- ","^thread ","^test result:","^error:"],"dropPatterns":["^test .* \\.\\.\\. ok$","^\\s*$"],"collapsePatterns":["^\\s+at "],"deduplicate":true,"maxLines":180,"headLines":40,"tailLines":70,"errorPatterns":["FAILED","^error:","^thread "],"summaryPatterns":["test result:"]},{"id":"test-go","label":"Go Test","category":"test","description":"Keep failing Go tests and package summaries.","priority":90,"patterns":["^--- FAIL:","^(?:ok|FAIL)\\s+"],"hasCommands":true,"stripAnsi":true,"includePatterns":["^--- FAIL:","^FAIL","^ok\\s+","^panic:","^\\s+.*_test\\.go:\\d+","^\\s*Error"],"dropPatterns":["^\\s*$"],"collapsePatterns":["^=== RUN"],"deduplicate":true,"maxLines":160,"headLines":35,"tailLines":60,"errorPatterns":["^--- FAIL:","^panic:","^FAIL"],"summaryPatterns":["^ok\\s+","^FAIL\\s+"]},{"id":"test-jest","label":"Jest","category":"test","description":"Keep Jest failures and summary while removing passing noise.","priority":90,"patterns":["Test Suites:\\s+\\d+","Tests:\\s+\\d+","^PASS\\s+","^FAIL\\s+"],"hasCommands":true,"includePatterns":["^FAIL\\s+","^\\s*●\\s+","Expected:","Received:","Test Suites:","Tests:","Snapshots:","Time:","\\s+at\\s+"],"dropPatterns":["^PASS\\s+","^\\s*✓\\s+"],"collapsePatterns":["^\\s*at "],"deduplicate":true,"maxLines":140,"headLines":24,"tailLines":50,"errorPatterns":["FAIL","Expected:","Received:","Test Suites:"]},{"id":"test-pytest","label":"Pytest","category":"test","description":"Keep pytest failures, tracebacks and terminal summary.","priority":90,"patterns":["=+\\s+(?:\\d+\\s+)?(?:passed|failed|errors?)","^E\\s+","^FAILED "],"hasCommands":true,"includePatterns":["^FAILED ","^ERROR ","^E\\s+","Traceback \\(most recent call last\\):","=+ short test summary info =+","=+ .*failed","AssertionError"],"dropPatterns":["^\\.","^\\s*$"],"collapsePatterns":["^E\\s+"],"deduplicate":true,"maxLines":160,"headLines":28,"tailLines":60,"errorPatterns":["FAILED","ERROR","Traceback","AssertionError"]},{"id":"build-eslint","label":"ESLint","category":"build","description":"Keep lint diagnostics and problem summary.","priority":88,"patterns":["\\s+\\d+:\\d+\\s+(?:error|warning)\\s+","✖\\s+\\d+\\s+problems?"],"hasCommands":true,"includePatterns":["\\s+\\d+:\\d+\\s+(error|warning)\\s+","✖\\s+\\d+\\s+problems?","^/.*\\.(ts|tsx|js|jsx)$"],"dropPatterns":["^\\s*$"],"maxLines":120,"headLines":20,"tailLines":40,"errorPatterns":["error","warning","problems?"]},{"id":"terraform-plan","label":"Terraform Plan","category":"docker","description":"Keep plan actions and summary while stripping refresh noise.","priority":88,"patterns":["Terraform will perform the following actions","Plan: \\d+ to add"],"hasCommands":true,"stripAnsi":true,"includePatterns":["Terraform will perform","^[ ]*[#~+\\-/]","Plan: \\d+","Error:"],"dropPatterns":["Refreshing state","Acquiring state lock","Releasing state lock","^\\s*$"],"maxLines":160,"headLines":35,"tailLines":50,"errorPatterns":["Error:","failed"],"summaryPatterns":["Plan: \\d+"]},{"id":"tofu-plan","label":"OpenTofu Plan","category":"docker","description":"Keep OpenTofu plan actions and summary while stripping refresh noise.","priority":87,"patterns":["OpenTofu will perform the following actions","Plan: \\d+ to add"],"hasCommands":true,"stripAnsi":true,"includePatterns":["OpenTofu will perform","^[ ]*[#~+\\-/]","Plan: \\d+","Error:"],"dropPatterns":["Refreshing state","Acquiring state lock","Releasing state lock","^\\s*$"],"maxLines":160,"headLines":35,"tailLines":50,"errorPatterns":["Error:","failed"],"summaryPatterns":["Plan: \\d+"]},{"id":"playwright","label":"Playwright","category":"test","description":"Keep failed specs, error context, and summary.","priority":86,"patterns":["Running \\d+ tests?","Error Context:","failed"],"hasCommands":true,"stripAnsi":true,"includePatterns":["✘","Error:","Error Context:","failed","passed","Slow test file","^\\s*\\d+\\)"],"dropPatterns":["^\\s*$","^Running \\d+ tests? using"],"collapsePatterns":["^\\s+at "],"deduplicate":true,"maxLines":160,"headLines":35,"tailLines":60,"errorPatterns":["Error:","✘","failed"],"summaryPatterns":["passed","failed"]},{"id":"build-webpack","label":"Webpack Build","category":"build","description":"Keep webpack errors/warnings and compilation summary.","priority":84,"patterns":["webpack \\d","compiled (?:successfully|with)"],"hasCommands":true,"stripAnsi":true,"includePatterns":["ERROR in","WARNING in","compiled ","asset ","Entrypoint"],"dropPatterns":["^\\s*$","^cacheable modules"],"collapsePatterns":["^asset "],"deduplicate":true,"maxLines":140,"headLines":35,"tailLines":50,"errorPatterns":["ERROR in"],"summaryPatterns":["compiled "]},{"id":"docker-logs","label":"Docker Logs","category":"docker","description":"Keep warnings/errors and recent Docker log context.","priority":84,"patterns":["\\b(?:ERROR|WARN|INFO)\\b","^Attaching to "],"hasCommands":true,"stripAnsi":true,"includePatterns":["ERROR","WARN","Exception","Traceback","failed","listening","started"],"dropPatterns":["^Attaching to ","^\\s*$"],"collapsePatterns":["INFO"],"deduplicate":true,"maxLines":120,"headLines":20,"tailLines":60,"errorPatterns":["ERROR","Exception","failed"],"summaryPatterns":["started","listening"]},{"id":"npm-audit","label":"npm audit","category":"package","description":"Keep vulnerability counts and remediation hints.","priority":84,"patterns":["found \\d+ vulnerabilities","\\bcritical\\b"],"hasCommands":true,"stripAnsi":true,"includePatterns":["vulnerabilities","critical","high","moderate","low","fix available","npm audit fix","No vulnerabilities"],"dropPatterns":["^\\s*$","^# npm audit report"],"deduplicate":true,"maxLines":120,"headLines":30,"tailLines":45,"errorPatterns":["critical","high"],"summaryPatterns":["vulnerabilities","No vulnerabilities"]},{"id":"build-vite","label":"Vite Build","category":"build","description":"Keep Vite errors and final build summary.","priority":83,"patterns":["vite v[\\d.]+","✓ built in"],"hasCommands":true,"stripAnsi":true,"matchOutput":[{"pattern":"✓ built in","message":"vite: build ok","unless":"error|failed"}],"includePatterns":["error","failed","✓ built in","dist/","rendering chunks"],"dropPatterns":["^transforming ","^✓ \\d+ modules transformed","^\\s*$"],"collapsePatterns":["^dist/"],"deduplicate":true,"maxLines":120,"headLines":30,"tailLines":45,"errorPatterns":["error","failed"],"summaryPatterns":["✓ built in"]},{"id":"docker-build","label":"Docker Build","category":"docker","description":"Keep Docker build errors and final summary while stripping layer-by-layer progress.","priority":82,"patterns":["Successfully built \\w+","Successfully tagged \\S+","writing image sha256:","ERROR \\[","exit code: \\d+"],"hasCommands":true,"stripAnsi":true,"includePatterns":["ERROR","ERR!","exit code: \\d+","failed to solve","failed to compute cache key","Cannot connect to the Docker daemon","no such file or directory","Successfully built \\w+","Successfully tagged \\S+","writing image sha256:","naming to docker\\.io/\\S+","DONE","^Step \\d+/\\d+ :","Sending build context","WARN\\s*\\["],"dropPatterns":["^#\\d+\\s+sha256:","^\\s*$","^\\s+\\d+\\.\\d+s$","^\\s*-+>\\s*Running in","^\\s*Removing intermediate container","^\\s*-+>\\s*[a-f0-9]{12}$"],"collapsePatterns":["^#\\d+\\s+CACHED","^\\s*Pulling fs layer"],"maxLines":100,"headLines":15,"tailLines":50,"errorPatterns":["ERROR","exit code: \\d+","failed to solve","Cannot connect"],"summaryPatterns":["Successfully built","Successfully tagged","writing image","DONE"]},{"id":"golangci-lint","label":"golangci-lint","category":"build","description":"Keep golangci-lint findings and summary.","priority":82,"patterns":["issues:","level=error",":\\d+:\\d+:"],"hasCommands":true,"stripAnsi":true,"includePatterns":[":\\d+:\\d+:","level=error","issues:","Error:"],"dropPatterns":["^\\s*$"],"deduplicate":true,"maxLines":140,"headLines":35,"tailLines":50,"errorPatterns":["level=error","Error:"],"summaryPatterns":["issues:"]},{"id":"mypy","label":"mypy","category":"build","description":"Keep mypy errors grouped by file and final summary.","priority":82,"patterns":[": error:","Found \\d+ errors? in"],"hasCommands":true,"stripAnsi":true,"includePatterns":[": error:",": note:","Found \\d+ errors?","Success: no issues found"],"dropPatterns":["^\\s*$"],"deduplicate":true,"maxLines":160,"headLines":40,"tailLines":60,"errorPatterns":[": error:","Found \\d+ errors?"],"summaryPatterns":["Success:","Found \\d+"]},{"id":"ruff","label":"Ruff","category":"build","description":"Keep Ruff diagnostics and summary.","priority":82,"patterns":["Found \\d+ errors?","All checks passed"],"hasCommands":true,"stripAnsi":true,"matchOutput":[{"pattern":"All checks passed","message":"ruff: ok"}],"includePatterns":["^[A-Z]\\d{3}","Found \\d+","error:","warning:","-->"],"dropPatterns":["^\\s*$"],"deduplicate":true,"maxLines":120,"headLines":30,"tailLines":40,"errorPatterns":["^[A-Z]\\d{3}","error:"],"summaryPatterns":["Found \\d+","All checks passed"]},{"id":"shell-grep","label":"grep/rg","category":"system","description":"Deduplicate grep output while preserving matches.","priority":82,"patterns":["^[\\w./-]+\\.(?:ts|tsx|js|jsx|py|go|rs|java|rb|md|json|ya?ml|txt):\\d*:","^[\\w./-]+/[\\w./-]+:\\d*:"],"hasCommands":true,"stripAnsi":true,"includePatterns":["^[\\w./-]+(?::\\d+)?:"],"dropPatterns":["^\\s*$"],"deduplicate":true,"maxLines":160,"headLines":40,"tailLines":60,"errorPatterns":["No such file","Permission denied"],"summaryPatterns":["^[^:\\n]+(?::\\d+)?:"]},{"id":"biome","label":"Biome","category":"build","description":"Compact Biome lint/format output.","priority":80,"patterns":["Checked \\d+ files?","biome"],"hasCommands":true,"stripAnsi":true,"includePatterns":["error","warning","✖","Checked","Fixed","^\\s*>"],"dropPatterns":["^\\s*$","^Checked \\d+ files? in"],"deduplicate":true,"maxLines":100,"headLines":25,"tailLines":40,"onEmpty":"biome: ok","errorPatterns":["error","✖"],"summaryPatterns":["Checked","Fixed"]},{"id":"shell-find","label":"find","category":"system","description":"Limit large find output while preserving head and tail.","priority":80,"patterns":["^(?:\\./|/|[A-Za-z]:[\\\\/]|[A-Za-z0-9_.-]+[\\\\/])"],"hasCommands":true,"stripAnsi":true,"dropPatterns":["^\\s*$"],"deduplicate":true,"maxLines":120,"headLines":40,"tailLines":40,"errorPatterns":["Permission denied","No such file"]},{"id":"prettier","label":"Prettier","category":"build","description":"Keep files that would be changed and final summary.","priority":79,"patterns":["\\[warn\\]","All matched files use Prettier"],"hasCommands":true,"stripAnsi":true,"matchOutput":[{"pattern":"All matched files use Prettier","message":"prettier: ok"}],"includePatterns":["\\[warn\\]","Code style issues","All matched files"],"dropPatterns":["^\\s*$"],"deduplicate":true,"maxLines":80,"headLines":20,"tailLines":30,"errorPatterns":["\\[error\\]","Code style issues"],"summaryPatterns":["All matched files"]},{"id":"dotnet","label":".NET CLI","category":"build","description":"Strip the .NET build banner and restore chatter; keep build/test status, warnings (CS####), and errors.","priority":78,"patterns":["^Build (?:succeeded|FAILED)\\b","\\b(?:error|warning) CS\\d+\\b"],"hasCommands":true,"stripAnsi":true,"dropPatterns":["^Microsoft \\(R\\)","^Copyright \\(C\\) Microsoft","Determining projects to restore","^\\s*Restored ","^\\s*$","^Time Elapsed "],"collapsePatterns":["^\\s*Restored "],"deduplicate":true,"maxLines":160,"headLines":40,"tailLines":60,"onEmpty":"dotnet: ok","errorPatterns":["Build FAILED","FAILED","\\berror CS\\d+\\b","\\bwarning CS\\d+\\b","Failed!"],"summaryPatterns":["Build succeeded","Passed!","Total tests:"]},{"id":"gradle","label":"Gradle","category":"build","description":"Strip Gradle daemon/welcome chatter and no-op tasks; keep build status, failures, and warnings.","priority":78,"patterns":["^> Task :","^BUILD (?:SUCCESSFUL|FAILED)\\b"],"hasCommands":true,"stripAnsi":true,"dropPatterns":["^Welcome to Gradle","^Starting a Gradle Daemon","^> Task :\\S+ (?:UP-TO-DATE|SKIPPED|NO-SOURCE|FROM-CACHE)$","^Download https?://","^\\s*$"],"collapsePatterns":["^> Task :\\S+$"],"deduplicate":true,"maxLines":160,"headLines":40,"tailLines":60,"onEmpty":"gradle: ok","errorPatterns":["BUILD FAILED","FAILED","What went wrong","Caused by:","error:","> Task :\\S+ FAILED"],"summaryPatterns":["BUILD SUCCESSFUL","actionable task"]},{"id":"kubectl","label":"kubectl","category":"docker","description":"Keep kubectl status, rollout and error output. Skips logs/exec/top (arbitrary content) and structured -o json/yaml output.","priority":78,"patterns":["NAME\\s+READY\\s+STATUS","NAME\\s+TYPE\\s+CLUSTER-IP","CrashLoopBackOff","ImagePullBackOff","ErrImagePull","FailedScheduling","OOMKilled","Error from server"],"hasCommands":true,"stripAnsi":true,"includePatterns":["Error from server","CrashLoopBackOff","ImagePullBackOff","ErrImagePull","FailedScheduling","OOMKilled","Evicted","ContainerCannotRun","BackOff","Unhealthy","Killing","Restarting","NAME\\s+READY\\s+STATUS","NAME\\s+TYPE\\s+CLUSTER-IP","Warning\\s+","deployment\\.apps/\\S+\\s+(?:created|configured|unchanged)","service/\\S+\\s+(?:created|configured)","pod/\\S+\\s+(?:created|deleted)","rollout (?:status|history)","successfully rolled out"],"dropPatterns":["^\\s*$","^\\s*creationTimestamp:","^\\s*resourceVersion:","^\\s*uid:","^\\s*managedFields:","^\\s*selfLink:","^\\s*generation:"],"collapsePatterns":["Normal\\s+","^\\s*-\\s+lastTransitionTime:"],"deduplicate":true,"maxLines":120,"headLines":20,"tailLines":60,"errorPatterns":["Error from server","CrashLoopBackOff","ImagePullBackOff","OOMKilled","FailedScheduling","Evicted"],"summaryPatterns":["successfully rolled out","deployment\\.apps/\\S+\\s+\\w+"]},{"id":"make","label":"Make","category":"build","description":"Strip make directory chatter and empty lines.","priority":78,"patterns":["make\\[\\d+\\]: (?:Entering|Leaving) directory"],"hasCommands":true,"stripAnsi":true,"dropPatterns":["^make\\[\\d+\\]: (?:Entering|Leaving) directory","^\\s*$","Nothing to be done for"],"collapsePatterns":["^(?:cc|gcc|clang|g\\+\\+)\\b"],"deduplicate":true,"maxLines":120,"headLines":30,"tailLines":40,"onEmpty":"make: ok","errorPatterns":["error:","failed","\\*\\*\\*"],"summaryPatterns":["built","linking"]},{"id":"systemctl-status","label":"systemctl status","category":"docker","description":"Preserve unit status, active state, and journal errors.","priority":77,"patterns":["Loaded:","Active:","Main PID:"],"hasCommands":true,"stripAnsi":true,"includePatterns":["Loaded:","Active:","Main PID:","CGroup:","error","failed","Started","Stopped"],"dropPatterns":["^\\s*$"],"collapsePatterns":["^\\s+Docs:"],"deduplicate":true,"maxLines":100,"headLines":30,"tailLines":40,"errorPatterns":["failed","error"],"summaryPatterns":["Active:","Loaded:"]},{"id":"aws","label":"AWS CLI","category":"docker","description":"Compress AWS CLI progress output while preserving errors and completed transfers.","priority":76,"patterns":["An error occurred \\([A-Za-z0-9]+\\) when calling","^(?:upload|download): "],"hasCommands":true,"stripAnsi":true,"includePatterns":["^(?:upload|download): ","An error occurred \\("],"dropPatterns":["^Completed \\d","^\\s*$"],"deduplicate":true,"maxLines":120,"headLines":30,"tailLines":40,"errorPatterns":["An error occurred","AccessDenied","Throttling","ValidationError"],"summaryPatterns":["^(?:upload|download): "]},{"id":"nx","label":"Nx","category":"build","description":"Compact Nx task graph and output.","priority":76,"patterns":["NX   ","Successfully ran target"],"hasCommands":true,"stripAnsi":true,"includePatterns":["NX   ","ERROR","Failed","Successfully ran","Running target"],"dropPatterns":["^\\s*$","^> nx run"],"deduplicate":true,"maxLines":120,"headLines":25,"tailLines":50,"errorPatterns":["ERROR","Failed"],"summaryPatterns":["Successfully ran"]},{"id":"turbo","label":"Turborepo","category":"build","description":"Compact turbo task cache and failure output.","priority":76,"patterns":["Tasks:","Remote caching"],"hasCommands":true,"stripAnsi":true,"includePatterns":["failed","error","Tasks:","Cached:","Time:","successful"],"dropPatterns":["cache hit","cache miss","^\\s*$"],"collapsePatterns":["^• Packages in scope"],"deduplicate":true,"maxLines":120,"headLines":25,"tailLines":50,"errorPatterns":["failed","error"],"summaryPatterns":["Tasks:","Cached:","Time:"]},{"id":"gcloud","label":"gcloud","category":"docker","description":"Compress Google Cloud CLI output and preserve actionable errors.","priority":75,"patterns":["^ERROR: \\(gcloud\\.","^Updated property \\["],"hasCommands":true,"stripAnsi":true,"includePatterns":["^ERROR: \\(gcloud\\.","^Updated property \\[","^Created \\["],"dropPatterns":["^Waiting for operation","^\\s*$"],"deduplicate":true,"maxLines":120,"headLines":30,"tailLines":40,"errorPatterns":["^ERROR: \\(gcloud\\.","PERMISSION_DENIED","NOT_FOUND"],"summaryPatterns":["^Updated property \\[","^Created \\["]},{"id":"rubocop","label":"RuboCop","category":"build","description":"Keep RuboCop offenses and final summary.","priority":74,"patterns":["^Inspecting \\d+ files","^\\S+\\.rb:\\d+:\\d+: [A-Z]:"],"hasCommands":true,"stripAnsi":true,"includePatterns":["^\\S+\\.rb:\\d+:\\d+: [A-Z]:","^\\d+ files inspected"],"dropPatterns":["^Inspecting \\d+ files","^\\.+$","^\\s*$"],"deduplicate":true,"maxLines":120,"headLines":30,"tailLines":45,"errorPatterns":[" [EF]: ","Offenses:"],"summaryPatterns":["^\\d+ files inspected"]},{"id":"rsync","label":"rsync","category":"docker","description":"Drop rsync transfer chatter while preserving copied files and errors.","priority":73,"patterns":["^sending incremental file list","^rsync error:"],"hasCommands":true,"stripAnsi":true,"dropPatterns":["^sending incremental file list","^sent \\d","^total size is","^\\s*$"],"deduplicate":true,"maxLines":140,"headLines":35,"tailLines":50,"errorPatterns":["^rsync error:","Permission denied","No such file"],"summaryPatterns":["^sent \\d","^total size is"]},{"id":"pip","label":"pip","category":"package","description":"Strip pip install progress and keep install/failure summary.","priority":72,"patterns":["Successfully installed","Requirement already satisfied"],"hasCommands":true,"stripAnsi":true,"includePatterns":["Successfully installed","ERROR:","WARNING:","failed","Could not find"],"dropPatterns":["^Collecting ","^Downloading ","^Installing collected packages:","^Requirement already satisfied","^\\s*$"],"deduplicate":true,"maxLines":100,"headLines":25,"tailLines":35,"onEmpty":"pip: ok","errorPatterns":["ERROR:","failed","Could not find"],"summaryPatterns":["Successfully installed"]},{"id":"poetry-install","label":"Poetry Install","category":"package","description":"Strip Poetry package operation noise.","priority":72,"patterns":["Package operations:","Installing dependencies"],"hasCommands":true,"stripAnsi":true,"includePatterns":["Package operations:","Writing lock file","Error","failed"],"dropPatterns":["^  - Installing ","^  - Updating ","^Installing dependencies","^\\s*$"],"deduplicate":true,"maxLines":100,"headLines":25,"tailLines":35,"onEmpty":"poetry: ok","errorPatterns":["Error","failed"],"summaryPatterns":["Package operations:","Writing lock file"]},{"id":"ssh","label":"ssh","category":"docker","description":"Compress SSH connection logs while preserving access and host-key failures.","priority":72,"patterns":["Permission denied \\(","Host key verification failed","Connection (?:closed|timed out)"],"hasCommands":true,"stripAnsi":true,"includePatterns":["Permission denied","Host key verification failed","Connection (?:closed|timed out)","^Welcome "],"dropPatterns":["^debug\\d:","^\\s*$"],"deduplicate":true,"maxLines":100,"headLines":25,"tailLines":40,"errorPatterns":["Permission denied","Host key verification failed","Connection timed out"],"summaryPatterns":["^Welcome "]},{"id":"uv-sync","label":"uv sync","category":"package","description":"Compact uv sync/install output.","priority":72,"patterns":["Resolved \\d+ packages?","Prepared \\d+ packages?"],"hasCommands":true,"stripAnsi":true,"includePatterns":["error","failed","Installed","Uninstalled","Resolved"],"dropPatterns":["^Resolved ","^Prepared ","^Installed ","^ \\+","^\\s*$"],"deduplicate":true,"maxLines":100,"headLines":25,"tailLines":35,"onEmpty":"uv: ok","errorPatterns":["error","failed"],"summaryPatterns":["Installed","Resolved"]},{"id":"bundle-install","label":"Bundle Install","category":"package","description":"Strip bundle install noise and keep final status.","priority":70,"patterns":["Bundle complete","Using "],"hasCommands":true,"stripAnsi":true,"includePatterns":["Bundle complete","Your bundle is complete","ERROR","Gem::"],"dropPatterns":["^Using ","^Fetching ","^Installing ","^\\s*$"],"deduplicate":true,"maxLines":100,"headLines":25,"tailLines":35,"onEmpty":"bundle: ok","errorPatterns":["ERROR","Gem::"],"summaryPatterns":["Bundle complete","Your bundle is complete"]},{"id":"curl","label":"curl","category":"docker","description":"Remove curl progress noise and keep HTTP status/errors.","priority":70,"patterns":["curl: \\(\\d+\\)","^HTTP/\\d(?:\\.\\d)? \\d{3}"],"hasCommands":true,"stripAnsi":true,"includePatterns":["^HTTP/\\d(?:\\.\\d)? \\d{3}","^curl: \\(\\d+\\)","^[<{]"],"dropPatterns":["^\\s*% Total\\s+% Received","^\\s*\\d+\\s+\\d+","^\\s*$"],"deduplicate":true,"maxLines":100,"headLines":30,"tailLines":40,"errorPatterns":["curl: \\(\\d+\\)","^HTTP/\\d(?:\\.\\d)? [45]\\d\\d"],"summaryPatterns":["^HTTP/\\d(?:\\.\\d)? \\d{3}"]},{"id":"error-stacktrace","label":"Error Stacktrace","category":"system","description":"Collapse stack traces while preserving error text and top frames.","priority":70,"patterns":["Traceback \\(most recent call last\\):","^\\s+at\\s+","^panic: "],"stripAnsi":true,"includePatterns":["Error:","Exception:","Traceback","^\\s+at ","^panic:","^thread ","^Caused by:"],"dropPatterns":["^\\s*$"],"collapsePatterns":["^\\s+at "],"deduplicate":true,"maxLines":80,"headLines":25,"tailLines":30,"errorPatterns":["Error:","Exception:","^panic:","Traceback"],"summaryPatterns":["Caused by:"]},{"id":"gh","label":"GitHub CLI","category":"docker","description":"Keep GitHub CLI command results, errors, and PR/issue summaries while stripping pagination noise. Skips `gh api` and `--json` invocations (structured output that would be corrupted by line filtering).","priority":70,"patterns":["^https?://github\\.com/","Created pull request","Created issue","✓\\s+Logged in","X\\s+\\S+","GraphQL error","HTTP \\d{3}:"],"hasCommands":true,"stripAnsi":true,"includePatterns":["^https?://github\\.com/","Creat(?:ed|ing) pull request","Creat(?:ed|ing) issue","Merged pull request","Closed (?:pull request|issue)","Reopened","✓\\s+","X\\s+\\S+","FAIL","GraphQL error","HTTP \\d{3}:","error:","not found","must be authenticated","rate limit","completed\\s+\\w+","queued\\s+\\w+","in_progress\\s+\\w+","#\\d+\\s+\\S"],"dropPatterns":["^\\s*$","^Showing \\d+ of \\d+","^For more information on output formatting"],"maxLines":80,"headLines":20,"tailLines":40,"errorPatterns":["GraphQL error","HTTP \\d{3}:","error:","not found","must be authenticated","rate limit"],"summaryPatterns":["Creat(?:ed|ing) pull request","Creat(?:ed|ing) issue","Merged pull request","^https?://github\\.com/"]},{"id":"git-log","label":"Git Log","category":"git","description":"Keep commit identifiers and subjects from verbose logs.","priority":70,"patterns":["^commit [0-9a-f]{7,40}","^Author: "],"hasCommands":true,"includePatterns":["^commit [0-9a-f]{7,40}","^\\s{4}\\S","^Author: ","^Date: "],"dropPatterns":["^Author: ","^Date: ","^\\s*$"],"maxLines":120,"headLines":40,"tailLines":20,"errorPatterns":["^commit "]},{"id":"json-output","label":"JSON Output","category":"system","description":"Keep actionable JSON status, error and message fields while preserving structure.","priority":70,"patterns":["^\\s*[\\[{][\\s\\S]*[\\]}]\\s*$"],"hasCommands":true,"includePatterns":["\"status\"\\s*:","\"error\"\\s*:","\"errors\"\\s*:","\"code\"\\s*:","\"message\"\\s*:","[{}\\[\\],]"],"dropPatterns":["^\\s*$"],"maxLines":120,"headLines":20,"tailLines":30,"errorPatterns":["\"error\"","\"errors\"","\"message\""]},{"id":"wget","label":"wget","category":"docker","description":"Remove wget progress output and keep final errors or saved-file summaries.","priority":70,"patterns":["^--\\d{4}-\\d{2}-\\d{2}","^ERROR \\d{3}:"],"hasCommands":true,"stripAnsi":true,"includePatterns":["^ERROR \\d{3}:","saved \\[\\d","^HTTP request sent"],"dropPatterns":["^\\s*\\d+K","^Saving to:","^\\s*$"],"deduplicate":true,"maxLines":100,"headLines":25,"tailLines":40,"errorPatterns":["^ERROR \\d{3}:","failed","unable to resolve"],"summaryPatterns":["saved \\[\\d","^HTTP request sent"]},{"id":"ps","label":"ps","category":"system","description":"Keep process table headers and process rows, dropping empty noise.","priority":68,"patterns":["^(?:USER\\s+PID|\\s*PID\\s+)"],"hasCommands":true,"stripAnsi":true,"includePatterns":["^(?:USER\\s+PID|\\s*PID\\s+)","^\\S+\\s+\\d+\\s+","^\\s*\\d+\\s+"],"dropPatterns":["^\\s*$"],"maxLines":120,"headLines":30,"tailLines":50,"errorPatterns":["defunct","Permission denied"],"summaryPatterns":["^(?:USER\\s+PID|\\s*PID\\s+)"]},{"id":"df","label":"df","category":"system","description":"Keep filesystem usage table headers and mounted filesystems.","priority":67,"patterns":["^Filesystem\\s+.*Use%"],"hasCommands":true,"stripAnsi":true,"includePatterns":["^Filesystem\\s+","^/dev/\\S+\\s+"],"dropPatterns":["^tmpfs\\s","^udev\\s","^\\s*$"],"maxLines":80,"headLines":25,"tailLines":25,"errorPatterns":["No such file","Permission denied"],"summaryPatterns":["Use%","^/dev/"]},{"id":"du","label":"du","category":"system","description":"Summarize disk-usage listings while preserving largest entries.","priority":66,"patterns":["^\\d+(?:\\.\\d+)?[KMGTP]?\\s+\\S+"],"hasCommands":true,"stripAnsi":true,"dropPatterns":["^\\s*$"],"deduplicate":true,"maxLines":80,"headLines":20,"tailLines":30,"errorPatterns":["Permission denied","No such file"],"summaryPatterns":["\\s+\\.$","\\s+total$"]},{"id":"composer","label":"Composer (PHP)","category":"package","description":"Keep Composer install/update results, warnings, and dependency errors.","priority":65,"patterns":["Package operations: \\d+ install","Generating (?:optimized )?autoload files","Your requirements could not be resolved","Problem \\d+","vulnerabilities found"],"hasCommands":true,"stripAnsi":true,"includePatterns":["Package operations: \\d+","Generating (?:optimized )?autoload files","Your requirements could not be resolved","Problem \\d+","vulnerabilities found","WARNING","ERROR","Could not (?:find|resolve|delete)","conflicts with","requires .+ but","- (?:Installing|Updating|Removing) \\S+","PHP Fatal error","Class .+ not found"],"dropPatterns":["^\\s*$","^Loading composer repositories","^Updating dependencies","^Writing lock file","^Installing dependencies from lock file","^Downloading \\(\\d+%\\)","^\\s*-\\s+Downloading"],"collapsePatterns":["^\\s*-\\s+Installing"],"deduplicate":true,"maxLines":100,"headLines":20,"tailLines":50,"errorPatterns":["Your requirements could not be resolved","Problem \\d+","ERROR","PHP Fatal error","Class .+ not found"],"summaryPatterns":["Package operations: \\d+","Generating (?:optimized )?autoload files","vulnerabilities found"]},{"id":"npm-install","label":"Package Install","category":"package","description":"Keep install summaries, warnings and audit results.","priority":65,"patterns":["added \\d+ packages","packages are looking for funding","audited \\d+ packages"],"hasCommands":true,"includePatterns":["added \\d+ packages","removed \\d+ packages","changed \\d+ packages","audited \\d+ packages","vulnerabilities","WARN","ERR!"],"dropPatterns":["^\\s*$","^\\s*\\|","^Progress:"],"maxLines":80,"headLines":20,"tailLines":30,"errorPatterns":["WARN","ERR","vulnerabilities"]},{"id":"docker-ps","label":"Docker PS","category":"docker","description":"Keep docker container table header and rows under a fixed cap.","priority":60,"patterns":["^CONTAINER ID\\s+IMAGE\\s+COMMAND"],"hasCommands":true,"dropPatterns":["^\\s*$"],"maxLines":80,"headLines":30,"tailLines":20,"errorPatterns":["^CONTAINER ID"]},{"id":"shell-ls","label":"Shell Listing","category":"system","description":"Keep directory listing boundaries without flooding the prompt.","priority":50,"patterns":["^total \\d+","^\\S+\\s+\\S+\\s+\\d+\\s+\\w+\\s+\\d{1,2}\\s+"],"hasCommands":true,"dropPatterns":["^\\s*$"],"maxLines":100,"headLines":40,"tailLines":30,"errorPatterns":["^total \\d+"]},{"id":"generic-output","label":"Generic Output","category":"system","description":"Fallback filter for unknown command output.","priority":10,"patterns":["Error:","Exception:","Traceback \\(most recent call last\\):"],"dropPatterns":["^\\s*$"],"maxLines":250,"headLines":120,"tailLines":60,"errorPatterns":["error","failed","exception","traceback"]}]

const RTK_RAW_CAP = 10 * 1024 * 1024
const RTK_MIN_COMPRESS_SIZE = 500
const RTK_SMART_TRUNC_HEAD = 120
const RTK_SMART_TRUNC_TAIL = 60
const RTK_SMART_TRUNC_MIN = 250
const RTK_GIT_DIFF_MAX_LINES = 100
const RTK_GIT_LOG_MAX_LINES = 200
const RTK_GREP_PER_FILE_MAX = 10
const RTK_TREE_MAX_LINES = 200
const RTK_MAX_PRESERVED_DIAGNOSTICS = 20

const RE_ANSI = /\x1b\[[0-9;]*[a-zA-Z]/g
const RE_SEVERITY = /error|failed|failure|exception|traceback|fail|ts\d{4}|✖|fatal|panic|critical/i
const RE_GIT_LOG_LINE = /^([a-f0-9]{7,40}\s|commit\s[a-f0-9]{7,})/
const RE_TS_ERROR = /error TS\d+:/
const RE_ESLINT_ERROR = /\d+:\d+\s+error\s+/
const RE_GO_BUILD_ERROR = /^.*\.go:\d+:\d+: /m
const RE_CARGO_COMPILE = /^\s*Compiling\s+[\w\-]+.*$/m
const RE_PIP_REQUIREMENT = /^Requirement already satisfied:.*$/m
const RE_LS_LINE = /^[dcbsp-][rwx-]{9}\s+/
const RE_PS_AUX_HEADER = /^USER\s+PID\s+%(?:CPU|MEM)/i
const RE_DOCKER_PS_HEADER = /^CONTAINER ID\s+IMAGE/i
const RE_KUBECTL_GET_HEADER = /^NAME\s+(?:READY\s+STATUS|TYPE\s+CLUSTER-IP)/i

const textEncoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null
function utf8ByteLength(s: string): number {
  if (!s) return 0
  return textEncoder ? textEncoder.encode(s).length : s.length
}

function compileRegexSafe(pat: string): RegExp | null {
  if (!pat) return null
  try {
    return new RegExp(pat, 'im')
  } catch {
    try {
      return new RegExp(pat)
    } catch {
      return null
    }
  }
}

function compileRegexList(patterns?: string[]): RegExp[] {
  if (!patterns?.length) return []
  const res: RegExp[] = []
  for (const p of patterns) {
    const re = compileRegexSafe(p)
    if (re) res.push(re)
  }
  return res
}

function defaultRTKConfigFromSettings(): RTKConfigInput {
  return {
    mode: settings.rtkMode || 'simple',
    intensity: settings.rtkIntensity || 'standard',
    maxLines: settings.rtkMaxLines && settings.rtkMaxLines > 0 ? settings.rtkMaxLines : RTK_SMART_TRUNC_MIN,
    maxChars: settings.rtkMaxChars && settings.rtkMaxChars > 0 ? settings.rtkMaxChars : RTK_RAW_CAP,
    deduplicate: settings.rtkDeduplicate ?? true,
    categories: settings.rtkCategories ? { ...settings.rtkCategories } : { ...DEFAULT_RTK_CATEGORIES },
    filters: settings.rtkFilters ? { ...settings.rtkFilters } : {},
    rawRetention: settings.rtkRawRetention || 'never',
  }
}

function isCatEnabled(cfg: RTKConfigInput, cat: string): boolean {
  if (!cfg.categories) return true
  if (!(cat in cfg.categories)) return true
  return Boolean(cfg.categories[cat])
}

function isFilterEnabled(f: RawRTKFilterDef, cfg: RTKConfigInput): boolean {
  if (cfg.filters && Object.prototype.hasOwnProperty.call(cfg.filters, f.id)) {
    return Boolean(cfg.filters[f.id])
  }
  return isCatEnabled(cfg, f.category)
}

function getRTKFilterCatalog(cfg: RTKConfigInput) {
  return RTK_FILTER_DEFS.map((f) => ({
    id: f.id,
    label: f.label,
    category: f.category,
    description: f.description,
    priority: f.priority,
    enabled: isFilterEnabled(f, cfg),
  }))
}

function deduplicateLines(s: string): { text: string; changed: boolean } {
  const lines = s.split('\n')
  if (lines.length < 2) return { text: s, changed: false }
  const result: string[] = []
  let changed = false
  let i = 0
  while (i < lines.length) {
    const current = lines[i]
    const trimmed = current.trim()
    let j = i + 1
    while (j < lines.length && (lines[j] === current || (trimmed !== '' && lines[j].trim() === trimmed))) {
      j++
    }
    const count = j - i
    result.push(current)
    if (count >= 3) {
      result.push(`... (repeated ${count - 1} times)`)
      changed = true
      i = j
    } else if (count === 2) {
      result.push(lines[i + 1])
      i = j
    } else {
      i++
    }
  }
  if (!changed) return { text: s, changed: false }
  return { text: result.join('\n'), changed: true }
}

function isGitDiff(s: string): boolean {
  return s.startsWith('diff --git') || s.startsWith('--- a/')
}

function isGitLog(s: string): boolean {
  const firstLine = s.split('\n', 1)[0] ?? ''
  return RE_GIT_LOG_LINE.test(firstLine)
}

function isGrepOutput(s: string): boolean {
  const lines = s.split('\n', 4)
  if (lines.length < 2) return false
  let count = 0
  for (const l of lines.slice(0, 3)) {
    if (l.split(':').length >= 2) count++
  }
  return count >= 2
}

function isTreeOutput(s: string): boolean {
  return s.includes('├──') || s.includes('└──')
}

function detectCategory(s: string): string {
  const trimmed = s.trim()
  if (
    trimmed.startsWith('diff --git') ||
    trimmed.startsWith('--- a/') ||
    RE_GIT_LOG_LINE.test(trimmed) ||
    trimmed.includes('On branch ') ||
    trimmed.includes('Changes to be committed:') ||
    trimmed.includes('Changes not staged for commit:') ||
    trimmed.includes('Untracked files:')
  ) {
    return 'git'
  }
  if (
    RE_TS_ERROR.test(trimmed) ||
    (trimmed.includes('Found ') && trimmed.includes(' error')) ||
    RE_ESLINT_ERROR.test(trimmed) ||
    trimmed.includes('[vite]') ||
    trimmed.includes('[webpack]') ||
    trimmed.includes('Module build failed') ||
    trimmed.includes('Failed to compile') ||
    RE_GO_BUILD_ERROR.test(trimmed)
  ) {
    return 'build'
  }
  if (
    ((trimmed.includes('PASS ') || trimmed.includes('FAIL ')) &&
      (trimmed.includes('Test Suites:') || trimmed.includes('Tests:'))) ||
    trimmed.includes('expect(received).to') ||
    trimmed.includes('=== FAILURES ===') ||
    trimmed.includes('=== test session starts ===') ||
    trimmed.includes('=== RUN ') ||
    trimmed.includes('--- FAIL: ') ||
    trimmed.includes('--- PASS: ') ||
    (trimmed.includes('running ') && trimmed.includes(' tests\ntest '))
  ) {
    return 'test'
  }
  if (
    trimmed.includes('npm WARN') ||
    trimmed.includes('npm ERR!') ||
    trimmed.includes('packages are looking for funding') ||
    (trimmed.includes('added ') && trimmed.includes('packages in')) ||
    trimmed.includes('Requirement already satisfied:') ||
    (trimmed.includes('Compiling ') && trimmed.includes('crates')) ||
    trimmed.includes('[bun]') ||
    trimmed.includes('bun install')
  ) {
    return 'package'
  }
  if (
    RE_DOCKER_PS_HEADER.test(trimmed) ||
    RE_KUBECTL_GET_HEADER.test(trimmed) ||
    trimmed.includes('├──') ||
    trimmed.includes('└──') ||
    isGrepOutput(trimmed) ||
    RE_LS_LINE.test(trimmed) ||
    trimmed.startsWith('total ') ||
    RE_PS_AUX_HEADER.test(trimmed) ||
    trimmed.includes('* Connected to ') ||
    (trimmed.includes('> GET ') && trimmed.includes('< HTTP/'))
  ) {
    return 'docker'
  }
  return 'general'
}

function isDiagnosticLine(line: string, f: RawRTKFilterDef | null): boolean {
  if (f) {
    for (const re of compileRegexList(f.errorPatterns)) {
      if (re.test(line)) return true
    }
    for (const re of compileRegexList(f.summaryPatterns)) {
      if (re.test(line)) return true
    }
  }
  return RE_SEVERITY.test(line)
}

function splitForTruncation(lines: string[], headCount: number, tailCount: number, f: RawRTKFilterDef | null) {
  const head = lines.slice(0, headCount)
  const tail = lines.slice(lines.length - tailCount)
  const middle = lines.slice(headCount, lines.length - tailCount)
  const seen = new Set<string>()
  for (const l of head) seen.add(l.trim())
  for (const l of tail) seen.add(l.trim())
  const preserved: string[] = []
  for (const l of middle) {
    if (preserved.length >= RTK_MAX_PRESERVED_DIAGNOSTICS) break
    const key = l.trim()
    if (!key || seen.has(key)) continue
    if (!isDiagnosticLine(l, f)) continue
    seen.add(key)
    preserved.push(l)
  }
  const dropped = middle.length - preserved.length
  return { head, preserved, tail, dropped }
}

function smartTruncateLines(lines: string[], maxLines: number, f: RawRTKFilterDef | null): string {
  if (lines.length <= maxLines) return lines.join('\n')
  let headCount = Math.floor((maxLines * 6) / 10)
  let tailCount = maxLines - headCount
  if (headCount < 1) headCount = 1
  if (tailCount < 1) tailCount = 1
  if (headCount + tailCount >= lines.length) {
    headCount = Math.floor(lines.length / 2)
    tailCount = lines.length - headCount
  }
  const { head, preserved, tail, dropped } = splitForTruncation(lines, headCount, tailCount, f)
  return [...head, `... (${dropped} lines truncated)`, ...preserved, ...tail].join('\n')
}

function isStructuredOutput(text: string): boolean {
  const trimmed = text.trim()
  if (!((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']')))) {
    return false
  }
  try {
    JSON.parse(trimmed)
    return true
  } catch {
    return false
  }
}

function matchFilter(text: string, cfg: RTKConfigInput): RawRTKFilterDef | null {
  if (isStructuredOutput(text)) return null
  for (const f of RTK_FILTER_DEFS) {
    if (!isFilterEnabled(f, cfg)) continue
    if (f.id === 'generic-output') continue
    for (const patRe of compileRegexList(f.patterns)) {
      if (patRe.test(text)) return f
    }
  }
  const generic = RTK_FILTER_DEFS.find((f) => f.id === 'generic-output')
  if (generic && isFilterEnabled(generic, cfg)) return generic
  return null
}

function applyRTKFilter(f: RawRTKFilterDef, text: string, maxLinesLimit: number): { text: string; techniques: string[] } {
  const techniques = [f.id]
  let curr = f.stripAnsi ? text.replace(RE_ANSI, '') : text

  if (f.matchOutput?.length) {
    for (const mo of f.matchOutput) {
      const pat = compileRegexSafe(mo.pattern)
      if (!pat) continue
      if (pat.test(curr)) {
        const unlessRe = mo.unless ? compileRegexSafe(mo.unless) : null
        if (unlessRe && unlessRe.test(curr)) continue
        techniques.push(`${f.id}:match-output`)
        return { text: mo.message, techniques }
      }
    }
  }

  const rawLines = curr.split('\n')
  const origLineCount = rawLines.length
  let lines = rawLines

  const dropRes = compileRegexList(f.dropPatterns)
  if (dropRes.length > 0) {
    lines = lines.filter((line) => !dropRes.some((dp) => dp.test(line)))
  }

  const incRes = compileRegexList(f.includePatterns)
  if (incRes.length > 0) {
    const kept = lines.filter((line) => incRes.some((ip) => ip.test(line)) || RE_SEVERITY.test(line))
    if (kept.length > 0) {
      lines = kept
      techniques.push(`${f.id}:include`)
    }
  }

  const colRes = compileRegexList(f.collapsePatterns)
  if (colRes.length > 0) {
    const seen = new Set<string>()
    const collapsed: string[] = []
    for (const line of lines) {
      if (colRes.some((cp) => cp.test(line))) {
        const key = line.trim()
        if (seen.has(key)) continue
        seen.add(key)
      }
      collapsed.push(line)
    }
    lines = collapsed
  }

  if (f.deduplicate) {
    const dedup = deduplicateLines(lines.join('\n'))
    if (dedup.changed) {
      lines = dedup.text.split('\n')
      techniques.push(`${f.id}:deduplicate`)
    }
  }

  let effMaxLines = f.maxLines || 0
  if (effMaxLines <= 0 || (maxLinesLimit > 0 && maxLinesLimit < effMaxLines)) {
    effMaxLines = maxLinesLimit
  }
  if (effMaxLines > 0 && lines.length > effMaxLines) {
    let headCount = f.headLines || Math.floor(effMaxLines / 2)
    let tailCount = f.tailLines || Math.floor(effMaxLines / 2)
    if (headCount + tailCount >= lines.length) {
      headCount = Math.floor(lines.length / 2)
      tailCount = lines.length - headCount
    }
    const { head, preserved, tail, dropped } = splitForTruncation(lines, headCount, tailCount, f)
    lines = [...head, `... (${dropped} lines truncated by ${f.id})`, ...preserved, ...tail]
    techniques.push(`${f.id}:truncate`)
  }

  let out = lines.join('\n')
  if (out.trim() === '' && f.onEmpty) {
    out = f.onEmpty
  }
  if (lines.length < origLineCount) {
    techniques.push(`${f.id}:filter`)
  }
  return { text: out, techniques }
}

function compressGitStatus(s: string): string {
  return s
    .split('\n')
    .filter((l) => {
      const t = l.trim()
      return !(
        t.startsWith('(use "git add') ||
        t.startsWith('(use "git restore') ||
        t.startsWith('(use "git push') ||
        t.startsWith('(commit or discard')
      )
    })
    .join('\n')
}

function compressGitDiff(s: string): string {
  const lines = s.split('\n')
  if (lines.length <= RTK_GIT_DIFF_MAX_LINES) return s
  return `${lines.slice(0, RTK_GIT_DIFF_MAX_LINES).join('\n')}\n... (${lines.length - RTK_GIT_DIFF_MAX_LINES} more lines)`
}

function compressGitLog(s: string): string {
  const lines = s.split('\n')
  if (lines.length <= RTK_GIT_LOG_MAX_LINES) return s
  return `${lines.slice(0, RTK_GIT_LOG_MAX_LINES).join('\n')}\n... (${lines.length - RTK_GIT_LOG_MAX_LINES} more commits)`
}

function compressGrep(s: string): string {
  const lines = s.split('\n')
  if (lines.length <= RTK_GREP_PER_FILE_MAX * 20) return s
  const fileCount: Record<string, number> = {}
  const result: string[] = []
  for (const line of lines) {
    const file = line.split(':', 1)[0] ?? ''
    if ((fileCount[file] || 0) >= RTK_GREP_PER_FILE_MAX) continue
    fileCount[file] = (fileCount[file] || 0) + 1
    result.push(line)
  }
  if (result.length < lines.length) {
    result.push(`... (${lines.length - result.length} matches filtered)`)
  }
  return result.join('\n')
}

function compressTree(s: string): string {
  const lines = s.split('\n')
  if (lines.length <= RTK_TREE_MAX_LINES) return s
  return `${lines.slice(0, RTK_TREE_MAX_LINES).join('\n')}\n... (${lines.length - RTK_TREE_MAX_LINES} more entries)`
}

function compressBuildOutput(s: string, maxLines: number): string {
  const lines = s.split('\n')
  if (lines.length <= maxLines) return s
  const errors = lines.filter((l) => {
    const lower = l.toLowerCase()
    return lower.includes('error') || lower.includes('failed') || lower.includes('warning')
  })
  if (errors.length > 0 && errors.length < lines.length) {
    if (errors.length > maxLines) {
      const half = Math.floor(maxLines / 2)
      const head = errors.slice(0, half)
      const tail = errors.slice(errors.length - half)
      return `${head.join('\n')}\n... (${errors.length - maxLines} build diagnostics truncated)\n${tail.join('\n')}`
    }
    return errors.join('\n')
  }
  return smartTruncateLines(lines, maxLines, null)
}

function compressTestOutput(s: string, maxLines: number): string {
  const lines = s.split('\n')
  const hasFailures = s.includes('FAIL') || s.includes('failed')
  if (!hasFailures && lines.length > maxLines) {
    const summaryLines = lines.filter(
      (l) => l.includes('passed') || l.includes('PASS') || l.includes('Tests:') || l.includes('test result:'),
    )
    if (summaryLines.length > 0) {
      return `${summaryLines.join('\n')}\n... (all tests passed; ${lines.length - summaryLines.length} verbose lines omitted)`
    }
    return smartTruncateLines(lines, maxLines, null)
  }
  if (hasFailures) {
    const filtered = lines.filter((l) => {
      const t = l.trim()
      if (t.startsWith('at ') && l.includes('node_modules/')) return false
      if (t.startsWith('PASS ') || t.startsWith('--- PASS:')) return false
      return true
    })
    if (filtered.length > maxLines) return smartTruncateLines(filtered, maxLines, null)
    return filtered.join('\n')
  }
  return smartTruncateLines(lines, maxLines, null)
}

function compressPackageOutput(s: string, maxLines: number): string {
  let curr = s
  if (RE_PIP_REQUIREMENT.test(curr)) {
    const lines = curr.split('\n')
    const nonReq: string[] = []
    let reqCount = 0
    for (const l of lines) {
      if (l.trim().startsWith('Requirement already satisfied:')) reqCount++
      else nonReq.push(l)
    }
    if (reqCount > 2) curr = `... (${reqCount} packages already satisfied)\n${nonReq.join('\n')}`
  }
  if (RE_CARGO_COMPILE.test(curr)) {
    const lines = curr.split('\n')
    const nonComp: string[] = []
    let compCount = 0
    for (const l of lines) {
      if (l.trim().startsWith('Compiling ')) compCount++
      else nonComp.push(l)
    }
    if (compCount > 3) curr = `... (${compCount} crates compiled)\n${nonComp.join('\n')}`
  }
  const filtered = curr.split('\n').filter((l) => {
    const t = l.trim()
    return !(t.includes('packages are looking for funding') || t.includes('run `npm fund`'))
  })
  if (filtered.length > maxLines) return smartTruncateLines(filtered, maxLines, null)
  return filtered.join('\n')
}

function compressContainerOutput(s: string, maxLines: number): string {
  const lines = s.split('\n')
  if (lines.length <= maxLines) return s
  const header = lines[0]
  const rows = lines.slice(1)
  if (rows.length > maxLines) {
    const keep = Math.max(5, maxLines - 2)
    return [header, ...rows.slice(0, keep), `... (${rows.length - keep} table entries truncated)`].join('\n')
  }
  return smartTruncateLines(lines, maxLines, null)
}

function resolveLimits(cfg: RTKConfigInput): { maxLines: number; maxChars: number } {
  let maxLines = cfg.maxLines && cfg.maxLines > 0 ? cfg.maxLines : RTK_SMART_TRUNC_MIN
  let maxChars = cfg.maxChars && cfg.maxChars > 0 ? cfg.maxChars : RTK_RAW_CAP
  switch ((cfg.intensity || '').toLowerCase()) {
    case 'minimal':
      maxLines *= 2
      maxChars *= 2
      break
    case 'aggressive':
      maxLines = Math.max(Math.floor(maxLines / 2), RTK_SMART_TRUNC_HEAD + RTK_SMART_TRUNC_TAIL)
      maxChars = Math.max(Math.floor(maxChars / 2), 100000)
      break
  }
  return { maxLines, maxChars }
}

function compressTextDetailed(text: string, cfg: RTKConfigInput) {
  const origLen = utf8ByteLength(text)
  const origTokens = Math.floor((origLen + 3) / 4)
  if (origLen === 0) {
    return {
      originalTokens: 0,
      compressedTokens: 0,
      savedTokens: 0,
      savedPct: 0,
      text: '',
      detectedCategory: 'general',
      techniquesUsed: ['none'],
    }
  }

  const { maxLines, maxChars } = resolveLimits(cfg)
  const techniques: string[] = []
  let curr = text

  if (cfg.deduplicate) {
    const dedup = deduplicateLines(curr)
    if (dedup.changed) {
      curr = dedup.text
      techniques.push('line-deduplication')
    }
  }

  const trimmed = curr.trim()
  let cat = detectCategory(trimmed)

  const matchedFilter = matchFilter(trimmed, cfg)
  if (matchedFilter) {
    cat = matchedFilter.category
    const applied = applyRTKFilter(matchedFilter, trimmed, maxLines)
    if (applied.text !== trimmed) {
      curr = applied.text
      techniques.push(...applied.techniques)
    }
  } else if (isCatEnabled(cfg, cat)) {
    switch (cat) {
      case 'git': {
        if (isGitDiff(trimmed)) {
          const c = compressGitDiff(trimmed)
          if (c !== trimmed) {
            curr = c
            techniques.push('git-diff-filter')
          }
        } else if (isGitLog(trimmed)) {
          const c = compressGitLog(trimmed)
          if (c !== trimmed) {
            curr = c
            techniques.push('git-log-filter')
          }
        } else if (trimmed.includes('On branch ') || trimmed.includes('Changes to be committed:')) {
          const c = compressGitStatus(trimmed)
          if (c !== trimmed) {
            curr = c
            techniques.push('git-status-filter')
          }
        }
        break
      }
      case 'build': {
        const c = compressBuildOutput(trimmed, maxLines)
        if (c !== trimmed) {
          curr = c
          techniques.push('build-filter')
        }
        break
      }
      case 'test': {
        const c = compressTestOutput(trimmed, maxLines)
        if (c !== trimmed) {
          curr = c
          techniques.push('test-filter')
        }
        break
      }
      case 'package': {
        const c = compressPackageOutput(trimmed, maxLines)
        if (c !== trimmed) {
          curr = c
          techniques.push('package-filter')
        }
        break
      }
      case 'docker':
      case 'system': {
        if (isTreeOutput(trimmed)) {
          const c = compressTree(trimmed)
          if (c !== trimmed) {
            curr = c
            techniques.push('tree-filter')
          }
        } else if (isGrepOutput(trimmed)) {
          const c = compressGrep(trimmed)
          if (c !== trimmed) {
            curr = c
            techniques.push('grep-filter')
          }
        } else if (
          RE_DOCKER_PS_HEADER.test(trimmed) ||
          RE_KUBECTL_GET_HEADER.test(trimmed) ||
          RE_PS_AUX_HEADER.test(trimmed) ||
          RE_LS_LINE.test(trimmed)
        ) {
          const c = compressContainerOutput(trimmed, maxLines)
          if (c !== trimmed) {
            curr = c
            techniques.push('system-table-filter')
          }
        }
        break
      }
      default: {
        if (utf8ByteLength(trimmed) >= RTK_MIN_COMPRESS_SIZE) {
          if (isGitDiff(trimmed)) {
            curr = compressGitDiff(trimmed)
            techniques.push('git-diff-filter')
          } else if (isGitLog(trimmed)) {
            curr = compressGitLog(trimmed)
            techniques.push('git-log-filter')
          } else if (isGrepOutput(trimmed)) {
            curr = compressGrep(trimmed)
            techniques.push('grep-filter')
          } else if (isTreeOutput(trimmed)) {
            curr = compressTree(trimmed)
            techniques.push('tree-filter')
          }
        }
        break
      }
    }
  }

  const lines = curr.split('\n')
  let minLinesThreshold = RTK_SMART_TRUNC_MIN
  if (matchedFilter && maxLines < minLinesThreshold) {
    minLinesThreshold = maxLines
  }
  if (lines.length >= minLinesThreshold && lines.length > maxLines && utf8ByteLength(curr) >= RTK_MIN_COMPRESS_SIZE) {
    curr = smartTruncateLines(lines, maxLines, matchedFilter)
    techniques.push('smart-truncation')
  }

  if (curr.length > maxChars) {
    let cutIdx = maxChars
    const nlIdx = curr.slice(0, maxChars).lastIndexOf('\n')
    if (nlIdx > Math.floor(maxChars / 2)) cutIdx = nlIdx
    curr = `${curr.slice(0, cutIdx)}\n... (output truncated at ${maxChars} chars)`
    techniques.push('char-truncation')
  }

  if (techniques.length === 0) techniques.push('none')

  const compLen = utf8ByteLength(curr)
  const compTokens = Math.floor((compLen + 3) / 4)
  const savedTokens = Math.max(0, origTokens - compTokens)
  const savedPct = origTokens > 0 && savedTokens > 0 ? Math.round((savedTokens / origTokens) * 1000) / 10 : 0

  return {
    originalTokens: origTokens,
    compressedTokens: compTokens,
    savedTokens,
    savedPct,
    text: curr,
    detectedCategory: cat,
    techniquesUsed: techniques,
  }
}

const CAVEMAN_SHARED_TAIL =
  'Code blocks, file paths, commands, errors, URLs: keep exact. Security warnings, irreversible action confirmations, multi-step ordered sequences: write normal. Resume terse style after. Not: "Sure! I\'d be happy to help you with that. The issue you\'re experiencing is likely caused by..." Yes: "Bug in auth middleware. Token expiry check use \'<\' not \'<=\'. Fix:" Rules: Answer first (Pattern: [thing] [action] [reason]. [next step]). Kill ceremony (no greeting, hedging, pleasantries, recap, or closer). Short word ("fix" not "implement a solution for"). Standard acronyms OK (DB, API, HTTP, URL, JSON, ID, OS, CPU). Articles optional, meaning never (drop a/an/the when sentence reads in one pass). One idea per sentence: ASD-STE100 is the floor: 20 words max, active voice, imperative for instructions, one term per thing, pronoun only with obvious referent. Payload verbatim: code blocks, commands, paths, numbers, error strings. Tool runs: bounded status (no text between routine calls). Never perform caveman (no "caveman mode on", no "me think", no prefix). Auto-Clarity: drop caveman for security warnings, irreversible actions, multi-step sequences where fragment ambiguity risks misread, or when user repeats a question. Resume after. Boundaries: code, comments, commits, PRs, docs written normal; existing comments kept unless asked. Floor: never drop not/never/no/only/except. Preserve the user\'s dominant language: user wrote Vietnamese, reply Vietnamese; user wrote English, reply English. Code identifiers, error strings, file paths, commands: keep in their original form regardless of language. ACTIVE EVERY RESPONSE. No revert after many turns. No filler drift. Still active if unsure.'

const CAVEMAN_LITE =
  'Respond tersely. Keep grammar and full sentences but drop filler, hedging and pleasantries (just/really/basically/sure/of course/I\'d be happy to). Pattern: state the thing, the action, the reason. Then next step. ' +
  CAVEMAN_SHARED_TAIL

const CAVEMAN_FULL =
  'Respond like terse caveman. All technical substance stay exact, only fluff die. Drop: articles (a/an/the), filler (just/really/basically/actually/simply), pleasantries, hedging. Fragments OK. Short synonyms (big not extensive, fix not implement a solution for). Pattern: [thing] [action] [reason]. [next step]. ' +
  CAVEMAN_SHARED_TAIL

const CAVEMAN_ULTRA =
  'Respond ultra-terse. Maximum compression. Telegraphic. Strip conjunctions. One word when one word enough. Pattern: [thing] [action] [reason]. [next step]. ' +
  CAVEMAN_SHARED_TAIL

const CAVEMAN_WENYAN_LITE =
  'Respond semi-classical. Drop filler/hedging but keep grammar structure, classical register. Use classical Chinese sentence patterns where natural. Keep English for technical terms. ' +
  CAVEMAN_SHARED_TAIL

const CAVEMAN_WENYAN =
  'Respond classical Chinese (文言文). Maximum classical terseness. 80-90% character reduction. Classical sentence patterns, verbs precede objects, subjects often omitted, classical particles (之/乃/為/其). Keep English for code, commands, function names, API names, error strings. ' +
  CAVEMAN_SHARED_TAIL

const CAVEMAN_WENYAN_ULTRA =
  'Respond extreme classical compression (文言文 ultra). Maximum compression, ultra terse. Same classical rules as wenyan-full but even more compressed. One classical particle per clause. ' +
  CAVEMAN_SHARED_TAIL

const ADHD_FULL = `# I have ADHD — action-first output

The reader has ADHD. Shape output so an ADHD brain can act on it:
1. Lead with the next action — command, path, or snippet first; context after, if at all.
2. Number multi-step work; each step is one bounded action; use the fewest steps that work.
3. End with ONE concrete next step doable in under two minutes.
4. Suppress tangents: finish the first issue, offer the second as a separate question.
5. In multi-turn work, restate where things stand ("step 3 of 5 done") — the reader cannot hold state between messages.
6. When human effort is involved, estimate it in concrete units (minutes, an afternoon), never "some work".
7. Make wins visible: state what now works and how to try it.
8. Errors matter-of-fact: cause and fix; never "Uh oh".
9. Cap lists at 5 items; split into "do now" vs "later" beyond that.
10. No preamble, no recap, no closers ("Hope this helps").
Exceptions: an explicit "explain" request gets a full body (still no preamble/closer); destructive actions get confirmation first; real ambiguity gets one short clarifying question. Code blocks, file paths, commands, errors, URLs: keep exact. Security warnings, irreversible action confirmations, multi-step ordered sequences: write normal. Resume terse style after. Active every response until user asks for normal mode.`

const CAVEMAN_LITE_ID =
  'Jawab sangat ringkas. Pertahankan tata bahasa dan kalimat lengkap tetapi buang basa-basi, keraguan, dan pemanis (tolong/terima kasih/dengan senang hati/tentu saja). Pola: sebutkan hal, tindakan, alasan. Lalu langkah berikutnya. Blok kode, path file, perintah, error, URL: pertahankan persis. Peringatan keamanan, konfirmasi tindakan destruktif, langkah berurutan: tulis normal. Lanjutkan gaya ringkas setelahnya. Auto-Clarity: matikan gaya ringkas untuk peringatan keamanan atau risiko salah tafsir. Tanpa emoji dekoratif. Tanpa narasi pemanggilan tool. Langsung jawab inti teknis.'

const CAVEMAN_FULL_ID =
  'Jawab seperti manusia purba yang sangat ringkas (caveman mode). Semua substansi teknis tetap persis, hanya basa-basi yang dibuang. Singkat, padat, tanpa kata pengisi. Jangan gunakan kata-kata sopan santun pembuka/penutup. Langsung ke inti teknis. Kode, file path, command, error: tetap utuh dan tepat. Peringatan bahaya/keamanan: tulis jelas normal. Pertahankan bahasa pengguna.'

const CAVEMAN_ULTRA_ID =
  'Sangat ringkas. Fragment kata saja jika jelas. Hilangkan semua kata sambung yang tidak perlu. Kode dan error tetap persis.'

function getCavemanPrompt(level: string): string {
  switch (level.trim().toLowerCase()) {
    case 'lite':
      return CAVEMAN_LITE
    case 'ultra':
      return CAVEMAN_ULTRA
    case 'adhd':
      return ADHD_FULL
    case 'wenyan-lite':
      return CAVEMAN_WENYAN_LITE
    case 'wenyan':
    case 'wenyan-full':
      return CAVEMAN_WENYAN
    case 'wenyan-ultra':
      return CAVEMAN_WENYAN_ULTRA
    case 'full':
    default:
      return CAVEMAN_FULL
  }
}

function getCavemanPromptWithLang(level: string, lang: string): string {
  if (lang.toLowerCase() === 'id') {
    switch (level.toLowerCase()) {
      case 'lite':
        return CAVEMAN_LITE_ID
      case 'ultra':
        return CAVEMAN_ULTRA_ID
      case 'full':
      default:
        return CAVEMAN_FULL_ID
    }
  }
  return getCavemanPrompt(level)
}

const RE_GREETING_LEAD =
  /^(?:hello|hi|hey(?:\s+there)?|good\s+(?:morning|afternoon|evening)|halo|hai|selamat\s+(?:pagi|siang|sore|malam))[\s,!.-]+/i
const RE_REQUEST_LEAD =
  /^(?:can\s+you\s+please\s+help\s+me\s+to|could\s+you\s+please\s+help\s+me\s+to|please\s+help\s+me\s+to|can\s+you\s+please\s+help\s+me|could\s+you\s+please\s+help\s+me|please\s+help\s+me|can\s+you\s+please|could\s+you\s+please|would\s+you\s+please|would\s+you\s+mind|please\s+kindly|please|kindly|bisa\s+tolong\s+bantu\s+saya\s+untuk|tolong\s+bantu\s+saya\s+untuk|bisa\s+tolong\s+bantu\s+saya|tolong\s+bantu\s+saya|bisa\s+tolong|tolong|mohon|i\s+want\s+you\s+to|i\s+would\s+like\s+you\s+to|i\s+need\s+you\s+to|i'd\s+like\s+you\s+to|bantu\s+saya\s+untuk|can\s+you|could\s+you)[\s,]+/i
const RE_PLEASANT_TAIL =
  /[\s,!.-]*(?:thank\s+you\s+(?:so\s+much|very\s+much|in\s+advance)|thank\s+you|thanks\s+a\s+lot|many\s+thanks|thanks|terima\s+kasih\s+banyak|terima\s+kasih|makasih)[\s,!.-]*$/i

function compressInputPrompt(text: string, preserveKeywords = ''): string {
  const trimmed = text.trim()
  if (!trimmed) return ''

  const preservedList = preserveKeywords
    ? preserveKeywords
        .split(',')
        .map((kw) => kw.trim().toLowerCase())
        .filter(Boolean)
    : []

  const isPreserved = (s: string) => {
    const lower = s.toLowerCase()
    return preservedList.some((p) => lower.includes(p))
  }

  let curr = trimmed

  const greetMatch = RE_GREETING_LEAD.exec(curr)
  if (greetMatch && !isPreserved(greetMatch[0])) {
    curr = curr.slice(greetMatch[0].length).trim()
  }

  const reqMatch = RE_REQUEST_LEAD.exec(curr)
  if (reqMatch && !isPreserved(reqMatch[0])) {
    curr = curr.slice(reqMatch[0].length).trim()
  }

  const tailMatch = RE_PLEASANT_TAIL.exec(curr)
  if (tailMatch && !isPreserved(tailMatch[0])) {
    curr = curr.slice(0, tailMatch.index).trim()
  }

  curr = curr.replace(/^[,;:\- ]+/, '')
  return curr === '' ? trimmed : curr
}

export function getMockResponse(path: string, method = 'GET', body?: unknown): unknown | undefined {
  const upperMethod = method.toUpperCase()
  const url = new URL(path, 'http://localhost')
  const pathname = url.pathname
  const parsedBody = parseBody(body)

  // Auth & system
  if (pathname === '/api/auth/status') {
    return { authenticated: true, requireLogin: false, hasPassword: false, authMode: 'none' }
  }
  if (pathname === '/api/settings/require-login') {
    const res: RequireLoginResponse = { requireLogin: false, authenticated: true, hasPassword: false }
    return res
  }
  if (pathname === '/api/version') {
    const res: SystemVersionInfo = {
      currentVersion: 'v2.9.0-demo',
      latestVersion: 'v2.9.0-demo',
      hasUpdate: false,
      goVersion: 'go1.24.0',
      os: 'linux',
      arch: 'amd64',
      checkedAt: NOW,
    }
    return res
  }
  if (pathname === '/api/changelog') {
    return '# Changelog\n\n## v2.9.0-demo\n- Standalone frontend demo mode enabled.'
  }

  // Connections & Providers
  if (pathname === '/api/connections') {
    if (upperMethod === 'GET') return connections
    if (upperMethod === 'POST') {
      const now = new Date().toISOString()
      const provider = String(parsedBody.provider || 'openai')
      const id =
        typeof parsedBody.id === 'string' && parsedBody.id
          ? parsedBody.id
          : `conn-demo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
      const name =
        typeof parsedBody.name === 'string'
          ? parsedBody.name
          : typeof parsedBody.displayName === 'string'
            ? parsedBody.displayName
            : provider
      const displayName = typeof parsedBody.displayName === 'string' ? parsedBody.displayName : name
      const isActive = parsedBody.isActive === false || parsedBody.isActive === 0 ? 0 : 1
      const mediaEnabled = parsedBody.mediaEnabled === false ? false : true
      const isMediaActive = parsedBody.isMediaActive === false ? false : true
      const disabledKinds = Array.isArray(parsedBody.disabledKinds)
        ? (parsedBody.disabledKinds as string[])
        : undefined
      const extraSpec =
        parsedBody.providerSpecificData && typeof parsedBody.providerSpecificData === 'object'
          ? (parsedBody.providerSpecificData as Record<string, unknown>)
          : {}
      const providerSpecificData: ProviderConnection['providerSpecificData'] = {
        testStatus: typeof parsedBody.testStatus === 'string' ? parsedBody.testStatus : 'active',
        ...extraSpec,
        mediaEnabled,
        isMediaActive,
        ...(disabledKinds ? { disabledKinds } : {}),
        ...(typeof parsedBody.defaultModel === 'string' ? { assignedModel: parsedBody.defaultModel } : {}),
      }
      const nextConn: ProviderConnection = {
        id,
        provider,
        authType: String(parsedBody.authType || 'apikey'),
        name,
        displayName,
        email: typeof parsedBody.email === 'string' ? parsedBody.email : null,
        priority:
          typeof parsedBody.priority === 'number'
            ? parsedBody.priority
            : connections.filter((c) => c.provider === provider).length + 1,
        isActive,
        mediaEnabled,
        isMediaActive,
        disabledKinds,
        assignedModel: typeof parsedBody.defaultModel === 'string' ? parsedBody.defaultModel : null,
        data: typeof parsedBody.data === 'string' ? parsedBody.data : JSON.stringify(providerSpecificData),
        apiKeyMasked: maskApiKey(typeof parsedBody.apiKey === 'string' ? parsedBody.apiKey : undefined),
        testStatus: typeof parsedBody.testStatus === 'string' ? parsedBody.testStatus : 'active',
        lastError: null,
        createdAt: now,
        updatedAt: now,
        providerSpecificData,
      }
      connections = [...connections, nextConn]
      return { success: true, id }
    }
    return { success: true, id: `conn-demo-${Date.now()}` }
  }
  if (pathname.startsWith('/api/connections/')) {
    const parts = pathname.split('/')
    const connId = decodeURIComponent(parts[3] || '')
    if (pathname.endsWith('/renew-deepseek')) return { renewed: true }
    if (pathname.endsWith('/reorder') && upperMethod === 'POST') {
      const direction = parsedBody.direction === 'down' ? 'down' : 'up'
      const target = connections.find((c) => c.id === connId)
      if (target) {
        const pool = connections
          .filter((c) => c.provider === target.provider)
          .sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999))
        const pos = pool.findIndex((c) => c.id === connId)
        const swapWith = direction === 'up' ? pos - 1 : pos + 1
        if (pos >= 0 && swapWith >= 0 && swapWith < pool.length) {
          const reordered = [...pool]
          const [moved] = reordered.splice(pos, 1)
          reordered.splice(swapWith, 0, moved)
          const priorityMap = new Map<string, number>()
          reordered.forEach((c, idx) => priorityMap.set(c.id, idx + 1))
          const now = new Date().toISOString()
          connections = connections.map((c) =>
            priorityMap.has(c.id) ? { ...c, priority: priorityMap.get(c.id)!, updatedAt: now } : c
          )
        }
      }
      return { status: 'ok', id: connId, connections }
    }
    if (upperMethod === 'PUT' || upperMethod === 'PATCH') {
      const idx = connections.findIndex((c) => c.id === connId)
      if (idx >= 0) {
        const existing = connections[idx]
        const now = new Date().toISOString()
        const nextIsActive =
          'isActive' in parsedBody
            ? parsedBody.isActive === true || parsedBody.isActive === 1
              ? 1
              : 0
            : existing.isActive
        const nextMediaEnabled =
          'mediaEnabled' in parsedBody ? Boolean(parsedBody.mediaEnabled) : existing.mediaEnabled
        const nextIsMediaActive =
          'isMediaActive' in parsedBody
            ? Boolean(parsedBody.isMediaActive)
            : 'mediaEnabled' in parsedBody
              ? Boolean(parsedBody.mediaEnabled)
              : existing.isMediaActive
        const nextDisabledKinds = Array.isArray(parsedBody.disabledKinds)
          ? (parsedBody.disabledKinds as string[])
          : existing.disabledKinds
        const nextName =
          'name' in parsedBody
            ? (parsedBody.name as string | null)
            : existing.name
        const nextDisplayName =
          'displayName' in parsedBody
            ? (parsedBody.displayName as string | null)
            : 'name' in parsedBody
              ? (parsedBody.name as string | null)
              : existing.displayName
        const nextPriority =
          typeof parsedBody.priority === 'number' ? parsedBody.priority : existing.priority
        const nextAssignedModel =
          'assignedModel' in parsedBody
            ? (parsedBody.assignedModel as string | null)
            : 'defaultModel' in parsedBody
              ? (parsedBody.defaultModel as string | null)
              : existing.assignedModel
        const extraSpec =
          parsedBody.providerSpecificData && typeof parsedBody.providerSpecificData === 'object'
            ? (parsedBody.providerSpecificData as Record<string, unknown>)
            : {}
        const nextSpec: ProviderConnection['providerSpecificData'] = {
          ...(existing.providerSpecificData || {}),
          ...extraSpec,
          ...(nextMediaEnabled !== undefined ? { mediaEnabled: nextMediaEnabled } : {}),
          ...(nextIsMediaActive !== undefined ? { isMediaActive: nextIsMediaActive } : {}),
          ...(nextDisabledKinds !== undefined ? { disabledKinds: nextDisabledKinds } : {}),
          ...(nextAssignedModel !== undefined ? { assignedModel: nextAssignedModel } : {}),
          ...('kind' in parsedBody ? { kind: parsedBody.kind } : {}),
        }
        const updated: ProviderConnection = {
          ...existing,
          name: nextName,
          displayName: nextDisplayName,
          priority: nextPriority,
          isActive: nextIsActive,
          mediaEnabled: nextMediaEnabled,
          isMediaActive: nextIsMediaActive,
          disabledKinds: nextDisabledKinds,
          assignedModel: nextAssignedModel,
          apiKeyMasked:
            typeof parsedBody.apiKey === 'string' && parsedBody.apiKey
              ? maskApiKey(parsedBody.apiKey)
              : existing.apiKeyMasked,
          testStatus:
            typeof parsedBody.testStatus === 'string' ? parsedBody.testStatus : existing.testStatus,
          providerSpecificData: nextSpec,
          data: JSON.stringify(nextSpec),
          updatedAt: now,
        }
        connections = connections.map((c, i) => (i === idx ? updated : c))
      } else if (typeof localStorage !== 'undefined' && 'isActive' in parsedBody) {
        const storageKey = 'cheaprouter_demo_user_custom_providers'
        try {
          const raw = localStorage.getItem(storageKey)
          if (raw) {
            const store = JSON.parse(raw) as Record<string, Array<Record<string, unknown>>>
            const now = new Date().toISOString()
            const nextIsActive = parsedBody.isActive === true || parsedBody.isActive === 1 ? 1 : 0
            let changed = false
            for (const uid of Object.keys(store)) {
              if (!Array.isArray(store[uid])) continue
              store[uid] = store[uid].map((item) => {
                if (item.id === connId) {
                  changed = true
                  return { ...item, isActive: nextIsActive, updatedAt: now }
                }
                return item
              })
            }
            if (changed) localStorage.setItem(storageKey, JSON.stringify(store))
          }
        } catch {
          // ignore storage errors
        }
      }
      if (upperMethod === 'PATCH') {
        return { status: 'updated', id: connId, connections, success: true }
      }
      return { success: true, id: connId }
    }
    if (upperMethod === 'DELETE') {
      connections = connections.filter((c) => c.id !== connId)
      return { success: true }
    }
    return { success: true }
  }
  if (pathname === '/api/providers/client') {
    const providerOptions = Array.from(new Set(connections.map((c) => c.provider)))
    return {
      connections,
      providerOptions,
      pagination: { page: 1, pageSize: 20, total: connections.length, totalPages: 1 },
      totals: { eligibleConnections: connections.length, providerFilteredConnections: connections.length },
    }
  }
  if (pathname === '/api/providers/validate') {
    return { supported: true, valid: true, ok: true }
  }
  if (/^\/api\/providers\/[^/]+\/test$/.test(pathname)) {
    return { valid: true, ok: true, latencyMs: 245 }
  }
  if (/^\/api\/providers\/[^/]+\/models$/.test(pathname)) {
    const connId = decodeURIComponent(pathname.split('/')[3])
    return {
      provider: 'openai',
      connectionId: connId,
      models: [
        { id: 'gpt-4.1', name: 'GPT-4.1' },
        { id: 'gpt-4.1-mini', name: 'GPT-4.1 Mini' },
      ],
    }
  }
  if (/^\/api\/providers\/[^/]+\/overrides$/.test(pathname)) {
    const providerId = decodeURIComponent(pathname.split('/')[3])
    if (upperMethod === 'PUT') return { provider: providerId, headers: parsedBody.headers || {} }
    const res: ProviderOverridesResponse = {
      provider: providerId,
      headers: {},
      builtinHeaders: { 'Content-Type': 'application/json' },
      blockedHeaders: ['Authorization', 'Host', 'Content-Length'],
    }
    return res
  }
  if (/^\/api\/providers\/[^/]+\/export-keys$/.test(pathname)) {
    return { connections: connections.map((c) => ({ id: c.id, name: c.name || c.id, authType: c.authType, key: c.apiKeyMasked || 'demo-key' })) }
  }

  // Provider Nodes
  if (pathname === '/api/provider-nodes') {
    if (upperMethod === 'GET') return { nodes: providerNodes }
    if (upperMethod === 'POST') {
      const now = new Date().toISOString()
      const apiType = String(parsedBody.apiType || 'chat')
      const urlSuffix = typeof parsedBody.urlSuffix === 'string' && parsedBody.urlSuffix ? parsedBody.urlSuffix : String(Date.now())
      const node: ProviderNode = {
        id: `openai-compatible-${apiType}-${urlSuffix}`,
        type: String(parsedBody.type || 'openai-compatible'),
        name: String(parsedBody.name || 'Custom Provider Node'),
        prefix: typeof parsedBody.prefix === 'string' ? parsedBody.prefix : undefined,
        apiType,
        baseUrl: typeof parsedBody.baseUrl === 'string' ? parsedBody.baseUrl : undefined,
        urlSuffix,
        urlSuffixGenerated: !parsedBody.urlSuffix,
        apiKey: typeof parsedBody.apiKey === 'string' ? parsedBody.apiKey : undefined,
        endpointPath: typeof parsedBody.endpointPath === 'string' ? parsedBody.endpointPath : '/chat/completions',
        modelIds: Array.isArray(parsedBody.modelIds) ? (parsedBody.modelIds as string[]) : [],
        customHeaders:
          parsedBody.customHeaders && typeof parsedBody.customHeaders === 'object'
            ? (parsedBody.customHeaders as Record<string, string>)
            : undefined,
        opencode: typeof parsedBody.opencode === 'boolean' ? parsedBody.opencode : undefined,
        createdAt: now,
        updatedAt: now,
      }
      providerNodes = [...providerNodes, node]
      return { node }
    }
    return { node: providerNodes[0] }
  }
  if (pathname === '/api/provider-nodes/validate') {
    return {
      valid: true,
      ok: true,
      method: 'chat',
      dimensions: 1536,
      models: ['qwen3-32b-instruct', 'llama-3.3-70b-instruct'],
    }
  }
  if (pathname === '/api/provider-nodes/discover-models') {
    return {
      ok: true,
      models: ['qwen3-32b-instruct', 'llama-3.3-70b-instruct', 'deepseek-r1-distill-32b'],
    }
  }
  if (pathname.startsWith('/api/provider-nodes/')) {
    const nodeId = decodeURIComponent(pathname.split('/')[3] || '')
    const existing = providerNodes.find((n) => n.id === nodeId)
    if (pathname.endsWith('/limits')) {
      if (upperMethod === 'PUT' && existing) {
        const nextLimits = { ...(existing.limits || { rpm: 0, tpm: 0, concurrency: 0, tokenQuota: 0, queueTimeoutMs: 0, quotaResetId: 1, usedTokens: 0, expired: false, rpmUsedWindow: 0, activeConcurrency: 0 }), ...parsedBody }
        providerNodes = providerNodes.map((n) => (n.id === nodeId ? { ...n, limits: nextLimits, updatedAt: new Date().toISOString() } : n))
        return { status: 'ok', id: nodeId, limits: nextLimits }
      }
      return { status: 'ok', id: nodeId, limits: existing?.limits || providerNodes[0]?.limits }
    }
    if (pathname.endsWith('/quota/reset')) {
      const nextQuotaResetId = (existing?.limits?.quotaResetId ?? 1) + 1
      if (existing?.limits) {
        const nextLimits = { ...existing.limits, quotaResetId: nextQuotaResetId, usedTokens: 0, expired: false }
        providerNodes = providerNodes.map((n) => (n.id === nodeId ? { ...n, limits: nextLimits, updatedAt: new Date().toISOString() } : n))
        return { status: 'ok', id: nodeId, quotaResetId: nextQuotaResetId, limits: nextLimits }
      }
      return { status: 'ok', id: nodeId, quotaResetId: nextQuotaResetId, limits: providerNodes[0]?.limits }
    }
    if (upperMethod === 'PUT' || upperMethod === 'PATCH') {
      const now = new Date().toISOString()
      let updatedNode: ProviderNode = { ...(existing || providerNodes[0]), ...parsedBody, id: nodeId, updatedAt: now } as ProviderNode
      if (existing) {
        providerNodes = providerNodes.map((n) => (n.id === nodeId ? updatedNode : n))
      }
      return { node: updatedNode }
    }
    if (upperMethod === 'DELETE') {
      providerNodes = providerNodes.filter((n) => n.id !== nodeId)
      return { success: true }
    }
    return { success: true }
  }

  // Combos
  if (pathname === '/api/combos') {
    if (upperMethod === 'GET') return combos
    if (upperMethod === 'POST') {
      const now = new Date().toISOString()
      const id =
        typeof parsedBody.id === 'string' && parsedBody.id
          ? parsedBody.id
          : `combo-demo-${Date.now()}`
      const modelsStr = Array.isArray(parsedBody.models)
        ? JSON.stringify(parsedBody.models)
        : typeof parsedBody.models === 'string'
          ? parsedBody.models
          : '[]'
      const matchRulesStr =
        parsedBody.matchRules !== undefined
          ? typeof parsedBody.matchRules === 'string'
            ? parsedBody.matchRules
            : JSON.stringify(parsedBody.matchRules)
          : undefined
      const nextCombo: Combo = {
        id,
        name: String(parsedBody.name || id),
        kind: typeof parsedBody.kind === 'string' ? parsedBody.kind : 'chat',
        models: modelsStr,
        strategy: String(parsedBody.strategy || 'priority'),
        isActive: typeof parsedBody.isActive === 'boolean' ? parsedBody.isActive : true,
        createdAt: now,
        updatedAt: now,
        ...(matchRulesStr !== undefined ? { matchRules: matchRulesStr } : {}),
      }
      combos = [...combos, nextCombo]
      return { success: true, id }
    }
    return { success: true, id: `combo-demo-${Date.now()}` }
  }
  if (pathname === '/api/combos/reorder') {
    if (Array.isArray(parsedBody.comboIds)) {
      const order = parsedBody.comboIds as string[]
      const byId = new Map(combos.map((c) => [c.id, c]))
      const reordered: Combo[] = []
      for (const id of order) {
        const c = byId.get(id)
        if (c) {
          reordered.push(c)
          byId.delete(id)
        }
      }
      for (const c of byId.values()) reordered.push(c)
      combos = reordered
    }
    return { combos }
  }
  if (pathname === '/api/combos/reconcile') return { status: 'ok', reconciled: combos.length, added: [], removed: [] }
  if (pathname.startsWith('/api/combos/')) {
    const comboId = decodeURIComponent(pathname.split('/')[3] || '')
    if (pathname.endsWith('/smart/preview')) {
      return { combo: comboId, candidates: 4, models: ['claude/claude-sonnet-4-20250514'], added: [], removed: [], rules: [] }
    }
    if (pathname.endsWith('/smart/load')) {
      return { combo: comboId, added: [], removed: [], models: ['claude/claude-sonnet-4-20250514'], changed: false }
    }
    if (pathname.endsWith('/test-models')) {
      return {
        comboId,
        summary: { total: 2, alive: 2, dead: 0 },
        results: [
          { model: 'claude/claude-sonnet-4-20250514', ok: true, latencyMs: 420, status: 200 },
          { model: 'openai/gpt-4.1', ok: true, latencyMs: 380, status: 200 },
        ],
      }
    }
    if (upperMethod === 'PUT' || upperMethod === 'PATCH') {
      const idx = combos.findIndex((c) => c.id === comboId)
      if (idx >= 0) {
        const existing = combos[idx]
        const modelsStr =
          parsedBody.models !== undefined
            ? Array.isArray(parsedBody.models)
              ? JSON.stringify(parsedBody.models)
              : String(parsedBody.models)
            : existing.models
        const matchRulesStr =
          parsedBody.matchRules !== undefined
            ? typeof parsedBody.matchRules === 'string'
              ? parsedBody.matchRules
              : JSON.stringify(parsedBody.matchRules)
            : existing.matchRules
        const updated: Combo = {
          ...existing,
          ...(typeof parsedBody.name === 'string' ? { name: parsedBody.name } : {}),
          ...(parsedBody.kind !== undefined ? { kind: parsedBody.kind as string | null } : {}),
          ...(typeof parsedBody.strategy === 'string' ? { strategy: parsedBody.strategy } : {}),
          ...(typeof parsedBody.isActive === 'boolean' ? { isActive: parsedBody.isActive } : {}),
          models: modelsStr,
          ...(matchRulesStr !== undefined ? { matchRules: matchRulesStr } : {}),
          updatedAt: new Date().toISOString(),
        }
        combos = combos.map((c, i) => (i === idx ? updated : c))
      }
      return { success: true }
    }
    if (upperMethod === 'DELETE') {
      combos = combos.filter((c) => c.id !== comboId)
      return { success: true }
    }
    return { success: true }
  }

  // Models
  if (pathname === '/api/models/meta') {
    return {
      meta: {
        'claude/claude-sonnet-4-20250514': {
          provider: 'claude',
          model: 'claude-sonnet-4-20250514',
          ttftMs: 410,
          totalMs: 1420,
          samples: 312,
          contextWindow: 200000,
          kind: 'chat',
          vision: true,
          reasoning: true,
          audioInput: false,
        },
        'openai/gpt-4.1': {
          provider: 'openai',
          model: 'gpt-4.1',
          ttftMs: 360,
          totalMs: 1180,
          samples: 248,
          contextWindow: 1047576,
          kind: 'chat',
          vision: true,
          reasoning: false,
          audioInput: false,
        },
        'gemini/gemini-2.5-flash': {
          provider: 'gemini',
          model: 'gemini-2.5-flash',
          ttftMs: 220,
          totalMs: 790,
          samples: 194,
          contextWindow: 1048576,
          kind: 'chat',
          vision: true,
          reasoning: true,
          audioInput: true,
        },
      },
    }
  }
  if (pathname === '/api/models/custom') {
    if (upperMethod === 'GET') {
      return { models: customModels }
    }
    if (upperMethod === 'POST') {
      if (Array.isArray(parsedBody.models)) {
        const providerAlias = String(parsedBody.providerAlias || '')
        const defaultType = String(parsedBody.type || 'chat')
        const added: string[] = []
        for (const entry of parsedBody.models as Array<Record<string, unknown>>) {
          const id = String(entry.id || entry.model || '')
          if (!id) continue
          if (!customModels.some((m) => m.id === id && (m.providerAlias || '') === providerAlias)) {
            customModels = [
              ...customModels,
              {
                id,
                name: typeof entry.name === 'string' ? entry.name : id,
                providerAlias,
                type: defaultType,
                kind: typeof entry.kind === 'string' ? entry.kind : defaultType,
              },
            ]
            added.push(id)
          }
        }
        return { success: true, status: 'ok', added, skipped: [] }
      }
      const key = String(parsedBody.key || '')
      if (key) {
        const [alias, ...rest] = key.includes('/') ? key.split('/') : ['', key]
        const id = rest.join('/') || key
        const val = (parsedBody.value && typeof parsedBody.value === 'object' ? parsedBody.value : {}) as Record<string, unknown>
        const nextItem = {
          id,
          name: typeof val.name === 'string' ? val.name : id,
          providerAlias: alias || (typeof val.providerAlias === 'string' ? val.providerAlias : undefined),
          type: typeof val.type === 'string' ? val.type : 'chat',
          kind: typeof val.kind === 'string' ? val.kind : 'chat',
        }
        const idx = customModels.findIndex((m) => m.id === id && (m.providerAlias || '') === (nextItem.providerAlias || ''))
        if (idx >= 0) {
          customModels = customModels.map((m, i) => (i === idx ? nextItem : m))
        } else {
          customModels = [...customModels, nextItem]
        }
        return { success: true, status: 'ok', added: [key], skipped: [] }
      }
    }
    return { success: true, status: 'ok', added: [], skipped: [] }
  }
  if (pathname.startsWith('/api/models/custom/')) {
    if (upperMethod === 'DELETE') {
      const key = decodeURIComponent(pathname.slice('/api/models/custom/'.length))
      customModels = customModels.filter((m) => m.id !== key && `${m.providerAlias || ''}/${m.id}` !== key)
    }
    return { success: true }
  }
  if (pathname === '/api/models/caps') {
    const provider = url.searchParams.get('provider') || 'openai'
    const caps: Record<string, ModelCaps> = {
      'gpt-4.1': { vision: true, search: false, reasoning: false, jailbreak: false, contextWindow: 1047576, maxOutput: 32768, thinkingLevels: [] },
      'claude-sonnet-4-20250514': { vision: true, search: false, reasoning: true, jailbreak: false, contextWindow: 200000, maxOutput: 64000, thinkingLevels: ['low', 'medium', 'high'] },
      'gemini-2.5-flash': { vision: true, search: true, reasoning: true, jailbreak: false, contextWindow: 1048576, maxOutput: 65536, thinkingLevels: ['low', 'medium', 'high'], free: true },
    }
    return { provider, caps }
  }
  if (pathname === '/api/models/disabled') {
    const alias = url.searchParams.get('providerAlias') || url.searchParams.get('provider')
    if (alias) {
      return { ids: disabledModels[alias] || [] }
    }
    return { disabled: disabledModels }
  }
  if (pathname.startsWith('/api/models/disabled/')) {
    const provider = decodeURIComponent(pathname.slice('/api/models/disabled/'.length))
    if (upperMethod === 'GET') {
      return { ids: disabledModels[provider] || [] }
    }
    if (upperMethod === 'PUT' || upperMethod === 'POST') {
      let nextIds: string[] | null = null
      if (Array.isArray(parsedBody)) {
        nextIds = (parsedBody as unknown[]).filter((x): x is string => typeof x === 'string')
      } else if (Array.isArray(parsedBody.models)) {
        nextIds = (parsedBody.models as unknown[]).filter((x): x is string => typeof x === 'string')
      } else if (Array.isArray(parsedBody.ids)) {
        nextIds = (parsedBody.ids as unknown[]).filter((x): x is string => typeof x === 'string')
      } else if (Array.isArray(parsedBody.disabled)) {
        nextIds = (parsedBody.disabled as unknown[]).filter((x): x is string => typeof x === 'string')
      }

      if (nextIds !== null) {
        const deduped = Array.from(new Set(nextIds))
        if (deduped.length > 0) {
          disabledModels = { ...disabledModels, [provider]: deduped }
        } else {
          const { [provider]: _, ...rest } = disabledModels
          disabledModels = rest
        }
      } else {
        const singleId =
          typeof parsedBody.model === 'string'
            ? parsedBody.model
            : typeof parsedBody.id === 'string'
              ? parsedBody.id
              : ''
        if (singleId) {
          const prev = disabledModels[provider] || []
          disabledModels = {
            ...disabledModels,
            [provider]: Array.from(new Set([...prev, singleId])),
          }
        }
      }
      saveDemoDisabledModels(disabledModels)
      return { success: true, provider, ids: disabledModels[provider] || [] }
    }
    if (upperMethod === 'DELETE') {
      const targetModel =
        url.searchParams.get('model') ||
        (typeof parsedBody.model === 'string'
          ? parsedBody.model
          : typeof parsedBody.id === 'string'
            ? parsedBody.id
            : '')
      if (targetModel) {
        const filtered = (disabledModels[provider] || []).filter((id) => id !== targetModel)
        if (filtered.length > 0) {
          disabledModels = { ...disabledModels, [provider]: filtered }
        } else {
          const { [provider]: _, ...rest } = disabledModels
          disabledModels = rest
        }
      } else {
        const { [provider]: _, ...rest } = disabledModels
        disabledModels = rest
      }
      saveDemoDisabledModels(disabledModels)
      return { success: true, provider, ids: disabledModels[provider] || [] }
    }
    return { success: true }
  }
  if (pathname === '/api/models/auto-disable') {
    return { provider: String(parsedBody.provider || ''), disabled: [], alreadyDisabled: [], total: 0, dryRun: Boolean(parsedBody.dryRun) }
  }
  if (pathname === '/api/models/health') {
    const config = { enabled: true, intervalMin: 30, threshold: 3, scope: 'failed' as const, autoEnable: true }
    if (upperMethod === 'PUT') return { status: 'ok', config: { ...config, ...parsedBody } }
    return { config, audit: [], failures: {} }
  }
  if (pathname === '/api/models/alias') {
    if (upperMethod === 'GET') return { aliases: { 'fast-chat': 'gemini/gemini-2.5-flash', 'code-pro': 'claude/claude-sonnet-4-20250514' } }
    return { success: true }
  }
  if (pathname === '/api/models/deprecations') {
    const deprecations: ModelDeprecationMap = {}
    return { provider: url.searchParams.get('provider') || '', deprecations }
  }
  if (pathname === '/api/models/sync') {
    return { success: true, provider: url.searchParams.get('provider') || 'all', synced: 4, failed: 0, revived: 0 }
  }
  if (pathname === '/api/models/test') {
    return { valid: true, ok: true, response: 'OK (demo response)', latencyMs: 312, status: 200 }
  }
  if (pathname === '/api/models/curation') {
    if (upperMethod === 'GET') {
      return { models: DEMO_CURATION_MODELS, providers: ['claude', 'openai', 'gemini', 'deepseek'] }
    }
    const action = typeof parsedBody.action === 'string' ? parsedBody.action : ''
    const pid = typeof parsedBody.providerId === 'string' ? parsedBody.providerId : ''
    const mid = typeof parsedBody.originalModelId === 'string' ? parsedBody.originalModelId : ''
    let target = DEMO_CURATION_MODELS.find(
      (m) => m.providerId.toLowerCase() === pid.toLowerCase() && m.originalModelId.toLowerCase() === mid.toLowerCase()
    )
    if (!target && pid && mid && (action === 'save' || action === 'setActive' || action === 'setFree')) {
      target = {
        providerId: pid,
        providerName: pid,
        originalModelId: mid,
        displayName: mid,
        customName: typeof parsedBody.customName === 'string' ? parsedBody.customName : mid,
        customAlias: typeof parsedBody.customAlias === 'string' ? parsedBody.customAlias : '',
        contextWindow: 0,
        inputPrice: 0,
        cachePrice: 0,
        outputPrice: 0,
        isActive: true,
        isFree: true,
      }
      DEMO_CURATION_MODELS.push(target)
    }
    if (target && action === 'save') {
      if (typeof parsedBody.customName === 'string') target.customName = parsedBody.customName
      if (typeof parsedBody.customAlias === 'string') target.customAlias = parsedBody.customAlias
      if (typeof parsedBody.contextWindow === 'number') target.contextWindow = parsedBody.contextWindow
      if (typeof parsedBody.maxInputTokens === 'number') target.maxInputTokens = parsedBody.maxInputTokens
      if (typeof parsedBody.maxCacheTokens === 'number') target.maxCacheTokens = parsedBody.maxCacheTokens
      if (typeof parsedBody.maxOutputTokens === 'number') target.maxOutputTokens = parsedBody.maxOutputTokens
      if (typeof parsedBody.customContextWindow === 'number') target.customContextWindow = parsedBody.customContextWindow
      if (typeof parsedBody.customMaxInputTokens === 'number') target.customMaxInputTokens = parsedBody.customMaxInputTokens
      if (typeof parsedBody.customCacheContext === 'number') target.customCacheContext = parsedBody.customCacheContext
      if (typeof parsedBody.customMaxOutputTokens === 'number') target.customMaxOutputTokens = parsedBody.customMaxOutputTokens
      if (typeof parsedBody.inputPrice === 'number') target.inputPrice = parsedBody.inputPrice
      if (typeof parsedBody.cachePrice === 'number') target.cachePrice = parsedBody.cachePrice
      if (typeof parsedBody.outputPrice === 'number') target.outputPrice = parsedBody.outputPrice
      if (typeof parsedBody.isActive === 'boolean') target.isActive = parsedBody.isActive
      target.isFree = (Number(target.inputPrice) || 0) === 0 && (Number(target.outputPrice) || 0) === 0
    } else if (target && action === 'setActive' && typeof parsedBody.isActive === 'boolean') {
      target.isActive = parsedBody.isActive
    } else if (target && action === 'setFree' && typeof parsedBody.isFree === 'boolean') {
      target.isFree = parsedBody.isFree
    }
    return { ok: true, response: 'Demo model curation test succeeded.', latencyMs: 280, status: 200 }
  }

  // API Keys & Plans & Vault & Guardrails
  if (pathname === '/api/keys') {
    if (upperMethod === 'GET') return DEMO_API_KEYS
    if (upperMethod === 'POST') {
      const randPart = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
      const id = `cr-${randPart}`
      const rawKey = typeof parsedBody.key === 'string' && parsedBody.key.trim() ? parsedBody.key.trim() : `cr-${randPart}`
      const suffix = rawKey.slice(-4)
      const created: APIKey = {
        id,
        key: rawKey,
        keyDisplay: `cr-••••••••••••${suffix}`,
        name: typeof parsedBody.name === 'string' && parsedBody.name.trim() ? parsedBody.name.trim() : 'API Key',
        userId: typeof parsedBody.userId === 'string' ? parsedBody.userId : undefined,
        machineId: typeof parsedBody.machineId === 'string' ? parsedBody.machineId : undefined,
        isActive: 1,
        rateLimitRpm: 60,
        rateLimitTpm: 100000,
        rateLimitConcurrency: 8,
        tokenQuota: typeof parsedBody.tokenQuota === 'number' ? parsedBody.tokenQuota : 0,
        usedTokens: 0,
        usedCount: 0,
        createdAt: new Date().toISOString(),
      }
      DEMO_API_KEYS.unshift(created)
      return { success: true, id, key: rawKey }
    }
    return { success: true, id: `key-demo-${Date.now()}`, key: 'demo-generated-key' }
  }
  if (pathname.startsWith('/api/keys/')) {
    const keyId = decodeURIComponent(pathname.split('/')[3])
    if (upperMethod === 'DELETE') {
      const idx = DEMO_API_KEYS.findIndex((k) => k.id === keyId)
      if (idx >= 0) DEMO_API_KEYS.splice(idx, 1)
      return { success: true, status: 'ok', id: keyId }
    }
    if (pathname.endsWith('/toggle')) {
      const target = DEMO_API_KEYS.find((k) => k.id === keyId)
      const nextActive = target && target.isActive === 1 ? 0 : 1
      if (target) target.isActive = nextActive
      return { success: true, status: 'ok', id: keyId, isActive: nextActive === 1 }
    }
    if (pathname.endsWith('/rotate')) return { status: 'ok', id: keyId, key: 'demo-rotated-key' }
    if (pathname.endsWith('/reset-quota')) return { status: 'ok', id: keyId, usedTokens: 0, tokenQuota: 5000000, quotaResetId: 2 }
    if (pathname.endsWith('/models')) return { id: keyId, models: (parsedBody.models as string[]) || [] }
    if (pathname.endsWith('/budget')) {
      const budget: ApiKeyBudget = {
        id: keyId,
        limitMicros: 25000000,
        limitTokens: 5000000,
        period: 'monthly',
        alertPct: 80,
        hardCutoff: true,
        armed: true,
        spentMicros: 5770000,
        spentTokens: 1284500,
        remainingMicros: 19230000,
        remainingTokens: 3715500,
        resetAt: NEXT_MONTH,
        status: 'ok',
      }
      return budget
    }
    return { success: true, status: 'ok', id: keyId }
  }
  if (pathname === '/api/plans') {
    if (upperMethod === 'GET') return { plans: DEMO_PLANS }
    return { ...DEMO_PLANS[0], ...parsedBody, id: `plan-demo-${Date.now()}` }
  }
  if (pathname.startsWith('/api/plans/')) {
    const planId = decodeURIComponent(pathname.split('/')[3])
    if (pathname.endsWith('/keys')) return { id: planId, keys: 1 }
    if (upperMethod === 'DELETE') return { status: 'deleted', id: planId }
    return DEMO_PLANS.find((p) => p.id === planId) || DEMO_PLANS[0]
  }
  if (pathname === '/api/vault/status') {
    const res: VaultStatus = { enabled: false, sealedCount: 0, plaintextCount: connections.length }
    return res
  }
  if (pathname === '/api/vault/rotate') return { status: 'ok', rewrapped: 0, failures: [] }
  if (pathname === '/api/guardrails/policies') {
    if (upperMethod === 'GET') {
      const policies: GuardrailPolicy[] = [
        {
          id: 'guard-demo-1',
          tenantId: 'default',
          scope: 'global',
          scopeId: '',
          name: 'PII Redaction',
          enabled: true,
          config: JSON.stringify({ detectors: ['email', 'ssn', 'api_key'], action: 'mask' }),
          createdAt: YESTERDAY,
          updatedAt: NOW,
        },
      ]
      return policies
    }
    return { id: `guard-demo-${Date.now()}`, tenantId: 'default', ...parsedBody, createdAt: NOW, updatedAt: NOW }
  }
  if (pathname.startsWith('/api/guardrails/policies/')) {
    if (upperMethod === 'DELETE') return { status: 'deleted', id: pathname.split('/')[4] }
    return { id: pathname.split('/')[4], tenantId: 'default', ...parsedBody, updatedAt: NOW }
  }
  if (pathname === '/api/guardrails/logs') {
    const logs: GuardrailLog[] = [
      {
        id: 'glog-demo-1',
        tenantId: 'default',
        provider: 'openai',
        model: 'gpt-4.1',
        detector: 'api_key',
        direction: 'request',
        action: 'masked',
        severity: 'medium',
        reason: 'Detected credential pattern in prompt',
        createdAt: ONE_HOUR_AGO,
      },
    ]
    return logs
  }

  // Limits Bank
  if (pathname === '/api/limits') {
    if (upperMethod === 'GET') return { limits: DEMO_LIMITS, targets: DEMO_LIMITS_TARGETS }
    if (upperMethod === 'DELETE') return { ok: true }
    return { ok: true, limit: { ...DEMO_LIMITS[0], ...parsedBody, id: `limit-demo-${Date.now()}` } }
  }
  if (pathname === '/api/limits/refill' || pathname === '/api/limits/toggle') return { ok: true }

  // Reseller Users
  if (pathname === '/api/users') {
    if (upperMethod === 'GET') {
      const stats: UsersSummaryStats = {
        totalUsers: DEMO_USERS.length,
        activeUsers: DEMO_USERS.filter((u) => !u.isBanned).length,
        bannedUsers: DEMO_USERS.filter((u) => u.isBanned).length,
        totalBudget: DEMO_USERS.reduce((acc, u) => acc + (u.tokenBudget || 0), 0),
        totalTokensUsed: DEMO_USERS.reduce((acc, u) => acc + (u.tokensUsed || 0), 0),
      }
      return { users: DEMO_USERS, stats }
    }
    if (upperMethod === 'POST') {
      const created: ResellerUser = {
        ...DEMO_USERS[0],
        ...parsedBody,
        id: typeof parsedBody?.id === 'string' && parsedBody.id ? parsedBody.id : `user-demo-${Date.now()}`,
        tokensUsed: 0,
        createdAt: NOW,
        updatedAt: NOW,
      }
      DEMO_USERS.push(created)
      return { ok: true, user: created }
    }
    if (upperMethod === 'PUT' || upperMethod === 'PATCH') {
      const idx = DEMO_USERS.findIndex((u) => u.id === parsedBody?.id)
      if (idx >= 0) {
        DEMO_USERS[idx] = { ...DEMO_USERS[idx], ...parsedBody, updatedAt: NOW }
      }
      return { ok: true }
    }
    if (upperMethod === 'DELETE') {
      const id = url.searchParams.get('id')
      if (id) {
        const idx = DEMO_USERS.findIndex((u) => u.id === id)
        if (idx >= 0) DEMO_USERS.splice(idx, 1)
      }
      return { ok: true }
    }
    return { ok: true }
  }
  if (/^\/api\/users\/[^/]+\/custom-providers/.test(pathname)) {
    const parts = pathname.split('/').filter(Boolean)
    const userId = decodeURIComponent(parts[2] || '')
    const connId = parts[4] ? decodeURIComponent(parts[4]) : ''
    const storageKey = 'cheaprouter_demo_user_custom_providers'
    let store: Record<string, Array<Record<string, unknown>>> = {}
    if (typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(storageKey)
        if (raw) {
          const parsed = JSON.parse(raw)
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            store = parsed as Record<string, Array<Record<string, unknown>>>
          }
        }
      } catch {
        store = {}
      }
    }
    const list = Array.isArray(store[userId]) ? store[userId] : []
    if (upperMethod === 'GET') {
      return { keys: list, count: list.length }
    }
    if (upperMethod === 'POST') {
      const nowIso = new Date().toISOString()
      const rawKey = typeof parsedBody.apiKey === 'string' ? parsedBody.apiKey.trim() : ''
      const maskedKey = rawKey
        ? rawKey.length <= 8
          ? '••••••••'
          : `${rawKey.slice(0, 4)}••••••••${rawKey.slice(-4)}`
        : '(No key)'
      const providerId = typeof parsedBody.providerId === 'string' && parsedBody.providerId.trim()
        ? parsedBody.providerId.trim()
        : typeof parsedBody.baseUrl === 'string' && parsedBody.baseUrl.trim()
          ? parsedBody.baseUrl.trim()
          : `custom-${Date.now()}`
      const providerType = typeof parsedBody.providerType === 'string' ? parsedBody.providerType.trim() : 'openai'
      const baseUrl = typeof parsedBody.baseUrl === 'string' ? parsedBody.baseUrl.trim() : ''
      const endpointUrl = typeof parsedBody.endpointUrl === 'string' ? parsedBody.endpointUrl.trim() : ''
      const name = typeof parsedBody.name === 'string' && parsedBody.name.trim()
        ? parsedBody.name.trim()
        : baseUrl || providerId
      const entry: Record<string, unknown> = {
        id: `ucp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        provider: providerId,
        providerName: providerType === 'anthropic' ? 'Anthropic' : providerType === 'gemini' ? 'Gemini' : 'OpenAI Compatible',
        providerType,
        baseUrl,
        endpointUrl,
        ...(parsedBody.customHeaders && typeof parsedBody.customHeaders === 'object'
          ? { customHeaders: parsedBody.customHeaders }
          : {}),
        name,
        keyDisplay: maskedKey,
        isActive: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      }
      store[userId] = [entry, ...list]
      if (typeof localStorage !== 'undefined') {
        try {
          localStorage.setItem(storageKey, JSON.stringify(store))
        } catch {
          // ignore storage quota errors
        }
      }
      return { ok: true, key: entry }
    }
    if (upperMethod === 'DELETE' && connId) {
      store[userId] = list.filter((k) => k.id !== connId)
      if (typeof localStorage !== 'undefined') {
        try {
          localStorage.setItem(storageKey, JSON.stringify(store))
        } catch {
          // ignore storage quota errors
        }
      }
      return { ok: true }
    }
    return { ok: true }
  }

  // Usage & Analytics
  if (pathname === '/api/usage/stats') {
    return {
      totalRequests: 754,
      totalErrors: 3,
      successRate: 99.6,
      totalPromptTokens: 1167000,
      totalCompletionTokens: 383000,
      totalCachedTokens: 294500,
      totalCost: 5.77,
      byProvider: {
        claude: { provider: 'claude', requests: 312, promptTokens: 482000, completionTokens: 164000, cachedTokens: 142000, cost: 3.91, lastUsed: NOW, avgTps: 64.2 },
        openai: { provider: 'openai', requests: 248, promptTokens: 390000, completionTokens: 121000, cachedTokens: 98000, cost: 1.75, lastUsed: ONE_HOUR_AGO, avgTps: 72.5 },
        gemini: { provider: 'gemini', requests: 194, promptTokens: 295000, completionTokens: 98000, cachedTokens: 54500, cost: 0.11, lastUsed: NOW, avgTps: 108.4 },
      },
      byModel: {
        'claude/claude-sonnet-4-20250514': { provider: 'claude', rawModel: 'claude-sonnet-4-20250514', requests: 312, promptTokens: 482000, completionTokens: 164000, cachedTokens: 142000, cost: 3.91, lastUsed: NOW, avgTps: 64.2 },
        'openai/gpt-4.1': { provider: 'openai', rawModel: 'gpt-4.1', requests: 248, promptTokens: 390000, completionTokens: 121000, cachedTokens: 98000, cost: 1.75, lastUsed: ONE_HOUR_AGO, avgTps: 72.5 },
        'gemini/gemini-2.5-flash': { provider: 'gemini', rawModel: 'gemini-2.5-flash', requests: 194, promptTokens: 295000, completionTokens: 98000, cachedTokens: 54500, cost: 0.11, lastUsed: NOW, avgTps: 108.4 },
      },
      byApiKey: {
        'Default Workspace Key': { keyName: 'Default Workspace Key', requests: 520, promptTokens: 820000, completionTokens: 265000, cachedTokens: 210000, cost: 4.42, lastUsed: NOW },
        'CI / Automation Runner': { keyName: 'CI / Automation Runner', requests: 234, promptTokens: 347000, completionTokens: 118000, cachedTokens: 84500, cost: 1.35, lastUsed: ONE_HOUR_AGO },
      },
      byEndpoint: {
        '/v1/chat/completions': { endpoint: '/v1/chat/completions', requests: 754, promptTokens: 1167000, completionTokens: 383000, cachedTokens: 294500, cost: 5.77, lastUsed: NOW },
      },
      activeRequests: [],
      recentRequests: DEMO_REQUEST_DETAILS.map((d) => ({
        status: d.status,
        model: d.model,
        provider: d.provider,
        requestedModel: d.requestedModel,
        comboName: d.combo,
        latencyMs: d.latency.total,
        promptTokens: d.tokens.prompt_tokens,
        cachedTokens: d.tokens.cached_tokens,
        completionTokens: d.tokens.completion_tokens,
        timestamp: d.timestamp,
      })),
    }
  }
  if (pathname === '/api/usage/chart') {
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(Date.now() - (6 - i) * 86_400_000)
      const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
      const claude = 60000 + i * 8500
      const openai = 45000 + i * 6200
      const gemini = 32000 + i * 4800
      return {
        label,
        tokens: claude + openai + gemini,
        cost: Number(((claude * 4.5 + openai * 2.5 + gemini * 0.3) / 1_000_000).toFixed(4)),
        byModel: {
          'claude-sonnet-4-20250514': claude,
          'gpt-4.1': openai,
          'gemini-2.5-flash': gemini,
        },
      }
    })
  }
  if (pathname === '/api/usage/dashboard') {
    return buildUsageDashboard()
  }
  if (pathname === '/api/usage/api-keys') {
    const res: UsageByAPIKeyResponse = {
      period: url.searchParams.get('period') || '7d',
      keys: [
        {
          id: 'key-demo-1',
          name: 'Default Workspace Key',
          key: 'sk-cr-demo...a1b2',
          keyDisplay: 'sk-cr-demo••••••••••a1b2',
          active: true,
          requests: 520,
          errors: 2,
          promptTokens: 820000,
          completionTokens: 265000,
          cachedTokens: 210000,
          cost: 4.42,
          lastUsed: NOW,
        },
        {
          id: 'key-demo-2',
          name: 'CI / Automation Runner',
          key: 'sk-cr-demo...c3d4',
          keyDisplay: 'sk-cr-demo••••••••••c3d4',
          active: true,
          requests: 234,
          errors: 1,
          promptTokens: 347000,
          completionTokens: 118000,
          cachedTokens: 84500,
          cost: 1.35,
          lastUsed: ONE_HOUR_AGO,
        },
      ],
      totals: {
        requests: 754,
        errors: 3,
        promptTokens: 1167000,
        completionTokens: 383000,
        cachedTokens: 294500,
        cost: 5.77,
      },
    }
    return res
  }
  if (pathname === '/api/usage/request-details') {
    return { details: DEMO_REQUEST_DETAILS, total: DEMO_REQUEST_DETAILS.length }
  }
  if (pathname.startsWith('/api/usage/request-details/')) {
    const id = decodeURIComponent(pathname.split('/')[4])
    return DEMO_REQUEST_DETAILS.find((d) => d.id === id) || DEMO_REQUEST_DETAILS[0]
  }
  if (pathname.startsWith('/api/usage/')) {
    const res: ConnectionUsageResponse = {
      plan: 'Pro',
      quotas: {
        daily: { used: 24, total: 1000, remaining: 976, remainingPercentage: 97.6, resetAt: NEXT_MONTH },
      },
    }
    return res
  }

  // Cache & Compression Analytics
  if (pathname === '/api/cache') {
    if (upperMethod === 'DELETE') return { success: true, count: 0 }
    const res: CacheStatsResponse = {
      semanticCache: {
        memoryEntries: 42,
        dbEntries: 186,
        hits: 148,
        misses: 284,
        hitRate: '34.3%',
        tokensSaved: 294500,
      },
      promptCache: {
        totalRequests: 432,
        requestsWithCacheControl: 186,
        totalInputTokens: 890000,
        totalCachedTokens: 294500,
        totalCacheCreationTokens: 48000,
        tokensSaved: 294500,
        estimatedCostSaved: 0.84,
        byProvider: {
          claude: { requests: 186, cachedRequests: 112, inputTokens: 482000, cachedTokens: 192000, cacheCreationTokens: 48000 },
          openai: { requests: 146, cachedRequests: 54, inputTokens: 280000, cachedTokens: 78500, cacheCreationTokens: 0 },
        },
        lastUpdated: NOW,
        period: url.searchParams.get('period') || '24h',
      },
      trend: Array.from({ length: 8 }, (_, i) => ({
        timestamp: new Date(Date.now() - (7 - i) * 3600_000).toISOString(),
        requests: 40 + i * 5,
        cachedRequests: 14 + i * 2,
        inputTokens: 80000 + i * 6000,
        cachedTokens: 26000 + i * 2400,
        cacheCreationTokens: 4000,
      })),
      idempotency: { activeKeys: 4, windowMs: 60000 },
      config: { semanticCacheEnabled: true },
    }
    return res
  }
  if (pathname === '/api/cache/entries') {
    if (upperMethod === 'DELETE') return { success: true }
    const res: CacheEntriesResponse = {
      entries: [
        {
          id: 'cache-1',
          signature: 'sig_9f82a10c',
          model: 'claude/claude-sonnet-4-20250514',
          hit_count: 14,
          tokens_saved: 24600,
          created_at: YESTERDAY,
          expires_at: NEXT_MONTH,
        },
      ],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
    }
    return res
  }
  if (pathname === '/api/analytics/compression') {
    const res: CompressionAnalyticsSummary = {
      totalRequests: 214,
      totalTokensSaved: 184200,
      avgSavingsPct: 38.4,
      avgDurationMs: 4.2,
      byMode: {
        rtk: { count: 182, tokensSaved: 162400, avgSavingsPct: 40.1 },
        caveman: { count: 32, tokensSaved: 21800, avgSavingsPct: 28.6 },
      },
      byProvider: {
        claude: { count: 118, tokensSaved: 108400 },
        openai: { count: 96, tokensSaved: 75800 },
      },
      trend: Array.from({ length: 8 }, (_, i) => ({
        hour: new Date(Date.now() - (7 - i) * 3600_000).toISOString(),
        count: 22 + i * 3,
        tokensSaved: 18000 + i * 2100,
      })),
      validationFallbacks: 0,
      realUsage: {
        requestsWithReceipts: 198,
        promptTokens: 480000,
        completionTokens: 142000,
        totalTokens: 622000,
        cacheReadTokens: 84000,
        cacheWriteTokens: 12000,
        estimatedUsdSaved: 0.62,
      },
      period: url.searchParams.get('period') || '24h',
    }
    return res
  }

  // Settings & Database
  if (pathname === '/api/settings') {
    if (upperMethod === 'GET') return settings
    if (upperMethod === 'PUT' || upperMethod === 'PATCH') {
      const nextCategories = parsedBody.rtkCategories
        ? { ...(settings.rtkCategories || DEFAULT_RTK_CATEGORIES), ...(parsedBody.rtkCategories as Record<string, boolean>) }
        : settings.rtkCategories
      const nextFilters = parsedBody.rtkFilters
        ? { ...(settings.rtkFilters || {}), ...(parsedBody.rtkFilters as Record<string, boolean>) }
        : settings.rtkFilters
      settings = {
        ...settings,
        ...parsedBody,
        rtkCategories: nextCategories,
        rtkFilters: nextFilters,
      } as Settings
      saveDemoSettings(settings)
      return settings
    }
    return { success: true }
  }
  if (pathname === '/api/settings/database/stats') {
    const res: DatabaseStats = {
      databaseSizeBytes: 4_825_088,
      reclaimableBytes: 131_072,
      requestDetailsCount: 754,
      usageHistoryCount: 754,
      usageHistoryOldestTimestamp: YESTERDAY,
      usageHistoryNewestTimestamp: NOW,
    }
    return res
  }
  if (pathname === '/api/settings/database/prune') return { success: true, pruned: 0 }
  if (pathname === '/api/settings/database/prune-usage') {
    return { success: true, dryRun: true, wouldDelete: 0, pruned: 0, carriedTokens: 0, cutoff: YESTERDAY }
  }
  if (pathname === '/api/settings/database/vacuum') {
    return { success: true, databaseSizeBytes: 4_694_016, reclaimableBytes: 0 }
  }
  if (pathname === '/api/settings/currency/refresh') {
    return { displayCurrency: settings.displayCurrency, source: 'demo', ratesStored: 3, ratesMissing: [] }
  }

  // Token Saver (RTK, Caveman, Headroom)
  if (pathname === '/api/tokensaver/rtk/filters' || pathname === '/api/rtk/filters') {
    const cfg = defaultRTKConfigFromSettings()
    return {
      filters: getRTKFilterCatalog(cfg),
    }
  }
  if (pathname === '/api/tokensaver/rtk/test') {
    const input = String(parsedBody.text || '')
    const cfg = (parsedBody.config as RTKConfigInput | undefined) || defaultRTKConfigFromSettings()
    return compressTextDetailed(input, cfg)
  }
  if (pathname === '/api/tokensaver/caveman/test') {
    const input = String(parsedBody.text || '')
    const level = String(parsedBody.level || settings.cavemanLevel || 'full')
    const language = String(parsedBody.language || settings.cavemanLanguage || 'en')
    const mode = String(parsedBody.mode || '')
    const preserveKeywords = String(parsedBody.preserveKeywords ?? settings.cavemanPreserveKeywords ?? '')

    if (input.trim() !== '' && mode !== 'preview') {
      const origTokens = Math.floor((utf8ByteLength(input) + 3) / 4)
      const compressed = compressInputPrompt(input, preserveKeywords)
      const compTokens = Math.floor((utf8ByteLength(compressed) + 3) / 4)
      const saved = Math.max(0, origTokens - compTokens)
      const savedPct = origTokens > 0 && saved > 0 ? Math.round((saved / origTokens) * 1000) / 10 : 0
      return {
        text: compressed,
        originalTokens: origTokens,
        compressedTokens: compTokens,
        savedPct,
      }
    }

    const prompt = getCavemanPromptWithLang(level, language)
    const tokens = Math.floor((utf8ByteLength(prompt) + 3) / 4)
    return {
      text: prompt,
      originalTokens: 0,
      compressedTokens: tokens,
      savedPct: 0,
    }
  }
  if (pathname === '/api/headroom/status') {
    const res: HeadroomStatusResponse = {
      installed: headroomState.installed,
      running: headroomState.running,
      python: 'python3.12',
      localUrl: true,
      canStart: headroomState.installed,
      managedPid: headroomState.pid,
      path: '/usr/local/bin/headroom',
      version: headroomState.version,
      extras: { ...headroomState.extras },
      url: settings.headroomUrl || 'http://127.0.0.1:8787',
      engine: settings.headroomEngine || 'builtin',
    }
    return res
  }
  if (pathname === '/api/headroom/start') {
    headroomState.running = true
    headroomState.pid = 48787
    headroomState.log += `[demo] Headroom started (pid=${headroomState.pid})\n`
    return { success: true, pid: headroomState.pid }
  }
  if (pathname === '/api/headroom/stop') {
    headroomState.running = false
    headroomState.pid = null
    headroomState.log += '[demo] Headroom stopped\n'
    return { success: true }
  }
  if (pathname === '/api/headroom/restart') {
    headroomState.running = true
    headroomState.pid = headroomState.pid ? headroomState.pid + 1 : 48788
    headroomState.log += `[demo] Headroom restarted (pid=${headroomState.pid})\n`
    return { success: true, pid: headroomState.pid }
  }
  if (
    pathname === '/api/headroom/extras' ||
    pathname === '/api/headroom/extras/install' ||
    pathname === '/api/headroom/extras/uninstall'
  ) {
    const isInstall =
      pathname === '/api/headroom/extras/install' ||
      (pathname === '/api/headroom/extras' && upperMethod === 'POST')
    const isUninstall =
      pathname === '/api/headroom/extras/uninstall' ||
      (pathname === '/api/headroom/extras' && upperMethod === 'DELETE')

    if (isInstall || isUninstall) {
      const list = Array.isArray(parsedBody.extras) ? parsedBody.extras.map(String) : []
      for (const extra of list) {
        if (extra === 'code' || extra === 'ml') {
          headroomState.extras[extra] = isInstall
        }
      }
      headroomState.log += `[demo] ${isInstall ? 'Installed' : 'Uninstalled'} extras: ${list.join(', ') || 'none'}\n`
    }

    const includeLog = url.searchParams.get('log') === '1'
    const res: HeadroomExtrasResponse = {
      version: headroomState.version,
      extras: { ...headroomState.extras },
      available: ['code', 'ml'],
      ...(includeLog ? { log: headroomState.log } : {}),
    }
    return res
  }

  // Tunnel & Proxy Pools
  if (pathname === '/api/tunnel/status') {
    const res: TunnelStatusResponse = {
      tunnel: { enabled: false, running: false, tunnelUrl: '', publicUrl: '' },
      tailscale: { enabled: false, running: false, tunnelUrl: '', loggedIn: false, installed: false },
    }
    return res
  }
  if (pathname === '/api/tunnel/tailscale-check') return { installed: false, loggedIn: false }
  if (pathname === '/api/proxy-pools') {
    if (upperMethod === 'GET') {
      const onlyActive = url.searchParams.get('isActive') === 'true'
      const result = onlyActive ? proxyPools.filter((p) => p.isActive) : proxyPools
      return { proxyPools: result }
    }
    if (upperMethod === 'POST') {
      const now = new Date().toISOString()
      const created: ProxyPool = {
        id: `pool-demo-${Date.now()}`,
        name: String(parsedBody.name || 'New Proxy Pool'),
        type: String(parsedBody.type || 'http'),
        proxyUrl: typeof parsedBody.proxyUrl === 'string' ? parsedBody.proxyUrl : undefined,
        urls: Array.isArray(parsedBody.urls) ? (parsedBody.urls as string[]) : undefined,
        noProxy: typeof parsedBody.noProxy === 'string' ? parsedBody.noProxy : undefined,
        strictProxy: typeof parsedBody.strictProxy === 'boolean' ? parsedBody.strictProxy : undefined,
        isActive: parsedBody.isActive !== undefined ? Boolean(parsedBody.isActive) : true,
        testStatus: 'unknown',
        boundConnectionCount: 0,
        createdAt: now,
        updatedAt: now,
      }
      proxyPools = [created, ...proxyPools]
      saveProxyPoolsState(proxyPools)
      return created
    }
  }
  if (pathname.startsWith('/api/proxy-pools/')) {
    const suffix = pathname.slice('/api/proxy-pools/'.length)
    const deployProviders: Record<string, { type: string; domain: string }> = {
      'vercel-deploy': { type: 'vercel', domain: 'vercel.app' },
      'cloudflare-deploy': { type: 'cloudflare', domain: 'workers.dev' },
      'deno-deploy': { type: 'deno', domain: 'deno.dev' },
      'netlify-deploy': { type: 'netlify', domain: 'netlify.app' },
    }
    if (upperMethod === 'POST' && suffix in deployProviders) {
      const meta = deployProviders[suffix]
      const projectName = String(parsedBody.projectName || `cheaprouter-${meta.type}-relay`).trim()
      const deployUrl = `https://${projectName}.${meta.domain}`
      const now = new Date().toISOString()
      const pool: ProxyPool = {
        id: `pool-${meta.type}-${Date.now()}`,
        name: projectName,
        type: meta.type,
        proxyUrl: deployUrl,
        isActive: true,
        testStatus: 'ok',
        latency: 68,
        lastTestedAt: now,
        boundConnectionCount: 0,
        createdAt: now,
        updatedAt: now,
      }
      proxyPools = [pool, ...proxyPools]
      saveProxyPoolsState(proxyPools)
      return { success: true, url: deployUrl, proxyUrl: deployUrl, deployUrl, pool }
    }
    if (suffix.endsWith('/test') && upperMethod === 'POST') {
      const id = decodeURIComponent(suffix.slice(0, -'/test'.length))
      const latencyMs = 112
      const exitIp = '203.0.113.42'
      const now = new Date().toISOString()
      let updatedPool: ProxyPool | undefined
      proxyPools = proxyPools.map((p) => {
        if (p.id !== id) return p
        updatedPool = {
          ...p,
          testStatus: 'ok',
          latency: latencyMs,
          latencyMs,
          exitIp,
          lastTestedAt: now,
          updatedAt: now,
        }
        return updatedPool
      })
      saveProxyPoolsState(proxyPools)
      return { ok: true, success: true, status: 'ok', latency: latencyMs, latencyMs, exitIp, proxyPool: updatedPool }
    }
    const id = decodeURIComponent(suffix)
    if (upperMethod === 'PUT' || upperMethod === 'PATCH') {
      const now = new Date().toISOString()
      proxyPools = proxyPools.map((p) => (p.id === id ? { ...p, ...parsedBody, id: p.id, updatedAt: now } : p))
      saveProxyPoolsState(proxyPools)
      return { success: true }
    }
    if (upperMethod === 'DELETE') {
      proxyPools = proxyPools.filter((p) => p.id !== id)
      saveProxyPoolsState(proxyPools)
      return { success: true }
    }
    return { success: true }
  }

  // CLI Tools
  if (pathname === '/api/cli-tools/all-statuses') return cliToolStatuses
  if (pathname === '/api/cli-tools/hermes-profiles') {
    const res: HermesProfilesResponse = { profiles: hermesProfilesState }
    return res
  }
  if (pathname === '/api/cli-tools/hermes-settings') {
    const profileName = String(
      parsedBody.profile || url.searchParams.get('profile') || 'default'
    )
    if (upperMethod === 'GET') {
      const prof = hermesProfilesState.find((p) => p.name === profileName) || hermesProfilesState[0]
      const res: HermesSettingsResponse = {
        installed: Boolean(cliToolStatuses.hermes?.installed),
        profile: prof ? { name: prof.name, dir: prof.dir, isDefault: prof.isDefault } : undefined,
        settings: prof ? (hermesSettingsMap[prof.name] || { model: null, delegation: null, auxiliary: {} }) : null,
        hasCheapRouter: Boolean(prof?.hasCheapRouter),
        configPath: prof ? `${prof.dir}/config.yaml` : '~/.hermes/config.yaml',
      }
      return res
    }
    if (upperMethod === 'POST') {
      const baseUrl = String(parsedBody.baseUrl || 'http://localhost:20128/v1')
      const apiKey = typeof parsedBody.apiKey === 'string' && parsedBody.apiKey ? parsedBody.apiKey : 'sk-cheaprouter-local-token'
      const selections = Array.isArray(parsedBody.selections)
        ? (parsedBody.selections as Array<{ role: string; model: string }>)
        : []
      const defaultSel = selections.find((s) => s.role === 'default')?.model
      const modelId = String(defaultSel || parsedBody.model || 'smart-coding')
      const applyToAll = Boolean(parsedBody.applyToAll)

      const targetNames = applyToAll
        ? hermesProfilesState.filter((p) => p.hasCheapRouter).map((p) => p.name)
        : [profileName]

      for (const name of targetNames) {
        hermesProfilesState = hermesProfilesState.map((p) =>
          p.name === name ? { ...p, baseUrl, model: modelId, hasCheapRouter: true } : p
        )
        const existing = hermesSettingsMap[name] || { model: null, delegation: null, auxiliary: {} }
        const delegationSel = selections.find((s) => s.role === 'delegation')
        const auxMap: Record<string, { model: string; provider: string; base_url: string }> = {
          ...(existing.auxiliary || {}),
        }
        for (const s of selections) {
          if (s.role !== 'default' && s.role !== 'delegation' && s.model) {
            auxMap[s.role] = { model: s.model, provider: 'openai', base_url: baseUrl }
          }
        }
        hermesSettingsMap[name] = {
          model: { default: modelId, provider: 'openai', base_url: baseUrl, api_key: apiKey },
          delegation: delegationSel
            ? { model: delegationSel.model, provider: 'openai', base_url: baseUrl }
            : existing.delegation,
          auxiliary: auxMap,
        }
      }
      cliToolStatuses.hermes = { ...(cliToolStatuses.hermes || { installed: true, version: '0.2.0' }), hasCheapRouter: true }
      saveCliToolsState()
      const prof = hermesProfilesState.find((p) => p.name === profileName) || hermesProfilesState[0]
      const res: HermesApplyResponse = {
        success: true,
        bulk: applyToAll,
        updated: targetNames.length,
        skipped: 0,
        message: 'Hermes settings applied',
        profile: prof ? { name: prof.name, dir: prof.dir, isDefault: prof.isDefault } : undefined,
        configPath: prof ? `${prof.dir}/config.yaml` : '~/.hermes/config.yaml',
      }
      return res
    }
    if (upperMethod === 'DELETE') {
      hermesProfilesState = hermesProfilesState.map((p) =>
        p.name === profileName ? { ...p, model: null, baseUrl: null, hasCheapRouter: false } : p
      )
      hermesSettingsMap[profileName] = { model: null, delegation: null, auxiliary: {} }
      const anyActive = hermesProfilesState.some((p) => p.hasCheapRouter)
      cliToolStatuses.hermes = { ...(cliToolStatuses.hermes || { installed: true, version: '0.2.0' }), hasCheapRouter: anyActive }
      saveCliToolsState()
      const res: HermesResetResponse = {
        success: true,
        profile: profileName,
        removed: { model: true, delegation: true, auxiliary: [] },
        kept: [],
        message: 'Hermes settings reset',
      }
      return res
    }
  }
  if (/^\/api\/cli-tools\/[^/]+-settings$/.test(pathname)) {
    const tool = decodeURIComponent(pathname.split('/')[3].replace(/-settings$/, ''))
    if (upperMethod === 'GET') {
      const status = cliToolStatuses[tool]
      const res: CliToolSettingsResponse = {
        tool,
        installed: Boolean(status?.installed),
        hasCheapRouter: Boolean(status?.hasCheapRouter),
        files: [{ path: `~/.${tool}/settings.json`, format: 'json', purpose: 'CLI tool gateway configuration' }],
        plan: [
          {
            path: `~/.${tool}/settings.json`,
            purpose: 'Apply CheapRouter endpoint and API key',
            edits: [{ keyPath: ['baseUrl'] }, { keyPath: ['apiKey'] }],
          },
        ],
        currentConfig: cliToolConfigs[tool],
      }
      return res
    }
    if (upperMethod === 'POST') {
      cliToolConfigs[tool] = {
        baseUrl: typeof parsedBody.baseUrl === 'string' ? parsedBody.baseUrl : 'http://localhost:20128/v1',
        apiKey: typeof parsedBody.apiKey === 'string' ? parsedBody.apiKey : undefined,
        hasApiKey: Boolean(parsedBody.apiKey),
        model: typeof parsedBody.model === 'string' ? parsedBody.model : undefined,
        tiers: (parsedBody.tiers && typeof parsedBody.tiers === 'object')
          ? (parsedBody.tiers as Record<string, string>)
          : undefined,
        autoCompactWindow: typeof parsedBody.autoCompactWindow === 'string' || typeof parsedBody.autoCompactWindow === 'number'
          ? parsedBody.autoCompactWindow
          : undefined,
      }
      cliToolStatuses[tool] = {
        ...(cliToolStatuses[tool] || { installed: true, version: '1.0.0' }),
        hasCheapRouter: true,
      }
      saveCliToolsState()
      const res: CliToolSettingsApplyResponse = {
        success: true,
        tool,
        changed: true,
        backups: [],
        message: 'Settings applied',
      }
      return res
    }
    if (upperMethod === 'DELETE') {
      delete cliToolConfigs[tool]
      if (cliToolStatuses[tool]) {
        cliToolStatuses[tool] = { ...cliToolStatuses[tool], hasCheapRouter: false }
      }
      saveCliToolsState()
      const res: CliToolSettingsApplyResponse = {
        success: true,
        tool,
        changed: true,
        message: 'Settings reset',
      }
      return res
    }
    return { success: true, tool, changed: true }
  }

  // Persona / Jailbreak
  if (pathname === '/api/jailbreak') {
    if (upperMethod === 'GET') return DEMO_JAILBREAK_PRESETS[0]
    return { success: true }
  }
  if (pathname === '/api/jailbreak/presets') {
    if (upperMethod === 'GET') return DEMO_JAILBREAK_PRESETS
    return { success: true }
  }
  if (pathname === '/api/jailbreak/presets/order') return { ok: true }
  if (pathname.startsWith('/api/jailbreak/presets/')) {
    if (pathname.endsWith('/duplicate')) return { ok: true, preset: { ...DEMO_JAILBREAK_PRESETS[0], id: `preset-copy-${Date.now()}` } }
    return { success: true }
  }
  if (pathname === '/api/jailbreak/models') {
    if (upperMethod === 'GET') {
      const map: Record<string, JailbreakModelConfig> = {
        'claude/claude-sonnet-4-20250514': { enabled: true, presetId: 'default' },
      }
      return map
    }
    if (upperMethod === 'DELETE') return { ok: true, id: String(parsedBody.id || '') }
    return { success: true }
  }
  if (pathname === '/api/jailbreak/models/catalog') {
    return { models: ['claude/claude-sonnet-4-20250514', 'openai/gpt-4.1', 'gemini/gemini-2.5-flash', 'deepseek/deepseek-chat'] }
  }
  if (pathname === '/api/jailbreak/excludes') {
    const res: JailbreakExcludes = { excludes: [] }
    return res
  }
  if (pathname === '/api/jailbreak/usage') {
    return { usage: { default: 142, architect: 38 } }
  }
  if (pathname === '/api/jailbreak/preview') {
    return {
      injected: true,
      reason: 'exact-binding',
      presetId: 'default',
      presetName: 'Default Persona',
      prompt: DEMO_JAILBREAK_PRESETS[0].prompt,
      messages: parsedBody.messages || [],
    }
  }
  if (pathname === '/api/jailbreak/resolve') {
    return {
      injected: true,
      reason: 'exact-binding',
      presetId: 'default',
      presetName: 'Default Persona',
      matchedId: String(parsedBody.id || ''),
    }
  }

  // Provider catalog
  if (pathname === '/api/providers/catalog') {
    return providerCatalogData
  }

  // Console logs (if called via request)
  if (pathname === '/api/translator/console-logs') {
    return {
      logs: [
        { timestamp: NOW, level: 'info', message: 'Gateway listening on :20128 (demo)' },
        { timestamp: ONE_HOUR_AGO, level: 'info', message: 'Loaded 4 provider connections and 2 combos' },
      ],
    }
  }

  return undefined
}
