import { describe, expect, it } from 'bun:test'
import { computeProjectAnalytics } from './projectAnalytics'
import type {
  APIKey,
  Combo,
  CurationModelItem,
  ResellerUser,
  UserCustomProviderKey,
} from '../../api/client'

function makeProject(overrides: Partial<ResellerUser> = {}): ResellerUser {
  return {
    id: 'proj-1',
    userEmail: 'example.com',
    userName: 'Example Project',
    projectName: 'Example Project',
    projectApiLink: 'example.com/v1',
    planTier: 'pro',
    planSetup: JSON.stringify({
      tokenBudget: 50_000_000,
      tokensUsed: 0,
      rpmLimit: 60,
      allowedModels: '*',
    }),
    isBanned: false,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

describe('computeProjectAnalytics', () => {
  it('computes combos, providers, pipe models, free/paid, rates, tokens, top model, custom providers, and users', () => {
    const project = makeProject({ id: 'proj-1' })
    const otherUser = makeProject({ id: 'proj-2', isBanned: true })

    const combos = [
      { id: 'c1', name: 'Fast', models: '[]', isActive: true, userId: 'proj-1' },
      { id: 'c2', name: 'Backup', models: '[]', isActive: false, userId: 'proj-1' },
      { id: 'c3', name: 'Other', models: '[]', isActive: true, userId: 'proj-2' },
    ] as unknown as Combo[]

    const curationModels: CurationModelItem[] = [
      {
        providerId: 'openai',
        providerName: 'OpenAI',
        originalModelId: 'gpt-4o',
        originalModelName: 'GPT-4o',
        forShowModelId: 'GPT-4o',
        forShowModelName: '',
        originalContextWindow: 128000,
        originalInputPrice: 2.5,
        originalOutputPrice: 10,
        isActive: true,
        isFree: false,
      },
      {
        providerId: 'deepseek',
        providerName: 'DeepSeek',
        originalModelId: 'deepseek-chat',
        originalModelName: 'DeepSeek V3',
        forShowModelId: 'DeepSeek V3',
        forShowModelName: '',
        originalContextWindow: 128000,
        originalInputPrice: 0.27,
        originalOutputPrice: 1.1,
        isActive: true,
        isFree: false,
      },
      {
        providerId: 'subq',
        providerName: 'subQ',
        originalModelId: 'subq-free',
        originalModelName: 'subQ Free',
        forShowModelId: 'subQ Free',
        forShowModelName: '',
        originalContextWindow: 32000,
        originalInputPrice: 0,
        originalOutputPrice: 0,
        isActive: false,
        isFree: true,
      },
      {
        providerId: 'anthropic',
        providerName: 'Anthropic',
        originalModelId: 'claude-opus',
        originalModelName: 'Claude Opus',
        forShowModelId: 'Claude Opus',
        forShowModelName: '',
        originalContextWindow: 200000,
        originalInputPrice: 15,
        originalOutputPrice: 75,
        isActive: true,
        isFree: false,
      },
    ]

    const customProviderKeys: UserCustomProviderKey[] = [
      {
        id: 'ucp-1',
        provider: 'custom-1',
        name: 'Custom 1',
        keyDisplay: 'sk-...1',
        isActive: 1,
        createdAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 'ucp-2',
        provider: 'custom-2',
        name: 'Custom 2',
        keyDisplay: 'sk-...2',
        isActive: 0,
        createdAt: '2026-01-01T00:00:00Z',
      },
    ]

    const apiKeys = [
      { id: 'k1', name: 'Prod', key: 'sk-1', isActive: 1, userId: 'proj-1' },
      { id: 'k2', name: 'Old', key: 'sk-2', isActive: 0, userId: 'proj-1' },
      { id: 'k3', name: 'Other', key: 'sk-3', isActive: 1, userId: 'proj-2' },
    ] as APIKey[]

    const result = computeProjectAnalytics({
      project,
      selectedProviderIds: ['openai', 'deepseek', 'subq'],
      connectedProvidersCount: 5,
      combos,
      curationModels,
      usageStats: {
        totalRequests: 42,
        totalPromptTokens: 12000,
        totalCompletionTokens: 8000,
        totalCachedTokens: 1500,
        totalCost: 0.45,
        totalErrors: 1,
        successRate: 97.6,
        byProvider: {
          deepseek: { promptTokens: 8000, completionTokens: 6000, requests: 30, cost: 0.2, errors: 0 },
          openai: { promptTokens: 4000, completionTokens: 2000, requests: 12, cost: 0.25, errors: 1 },
        },
        byModel: {
          'openai/gpt-4o': { promptTokens: 4000, completionTokens: 2000, requests: 12, cost: 0.25 },
          'deepseek/deepseek-chat': { promptTokens: 8000, completionTokens: 6000, requests: 30, cost: 0.2 },
        },
      },
      customProviderKeys,
      users: [project, otherUser],
      apiKeys,
      projectLimits: [
        {
          id: 'lim-1',
          targetType: 'model',
          targetId: 'openai/gpt-4o',
          targetName: 'GPT-4o',
          totalTokenPool: 100000,
          consumedTokens: 1000,
          rpmLimit: 60,
          resetWindow: 'monthly',
          onExhaustion: 'fallback',
          isActive: true,
          createdAt: '',
          updatedAt: '',
        },
      ],
    })

    expect(result.combosTotal).toBe(2)
    expect(result.combosActive).toBe(1)
    expect(result.selectedProvidersCount).toBe(3)
    expect(result.connectedProvidersCount).toBe(5)
    // anthropic excluded because selectedProviderIds only has openai, deepseek, subq
    expect(result.pipeModelsTotal).toBe(3)
    expect(result.pipeModelsActive).toBe(2)
    expect(result.freeModelsCount).toBe(1)
    expect(result.paidModelsCount).toBe(2)
    expect(result.lowestRateModel?.id).toBe('deepseek-chat')
    expect(result.highestRateModel?.id).toBe('gpt-4o')
    expect(result.maxContextModel?.id).toBe('gpt-4o')
    expect(result.maxContextModel?.contextWindow).toBe(128000)
    expect(result.minContextModel?.id).toBe('subq-free')
    expect(result.minContextModel?.contextWindow).toBe(32000)
    expect(result.totalTokens).toBe(20000)
    expect(result.topModelByTokens?.model).toBe('deepseek/deepseek-chat')
    expect(result.topModelByTokens?.tokens).toBe(14000)
    expect(result.customProvidersTotal).toBe(2)
    expect(result.customProvidersEnabled).toBe(1)
    expect(result.customProvidersDisabled).toBe(1)
    expect(result.usersTotal).toBe(2)
    expect(result.usersActive).toBe(1)
    expect(result.usersBanned).toBe(1)
    expect(result.apiKeysTotal).toBe(2)
    expect(result.apiKeysActive).toBe(1)
    expect(result.apiKeysDisabled).toBe(1)
    expect(result.cacheHitPct).toBe(12.5)
    expect(result.totalErrors).toBe(1)
    expect(result.topProviders[0]?.provider).toBe('deepseek')
    expect(result.topModels).toHaveLength(2)
    expect(result.limitsTotal).toBe(1)
    expect(result.limitsActive).toBe(1)
    expect(result.limitsFallback).toBe(1)
  })

  it('does not inflate counts with global combos or static user seed fields when live records are empty', () => {
    const project = makeProject({
      id: 'usr-1',
      planSetup: JSON.stringify({
        tokenBudget: 50_000_000,
        tokensUsed: 3_120_000,
        rpmLimit: 60,
        allowedModels: '*',
      }),
      keysCount: 2,
      activeKeysCount: 2,
      inactiveKeysCount: 0,
      usersCustomProvider: 1,
    })

    const combos = [
      { id: 'c1', name: 'Global 1', models: '[]' },
      { id: 'c2', name: 'Global 2', models: '[]' },
      { id: 'c3', name: 'This Project', models: '[]', userId: 'usr-1' },
    ] as unknown as Combo[]

    const result = computeProjectAnalytics({
      project,
      selectedProviderIds: ['groq'],
      selectedProviderModels: [
        { providerId: 'groq', modelId: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B' },
        { providerId: 'groq', modelId: 'qwen-paid', name: 'Qwen Paid' },
      ],
      modelPriceHints: [
        { providerId: 'groq', modelId: 'qwen-paid', name: 'Qwen Paid', inputPrice: 0.4, outputPrice: 1.2 },
      ],
      recordedComboIds: ['c3'],
      connectedProvidersCount: 10,
      combos,
      curationModels: [],
      usageStats: { totalRequests: 0, totalPromptTokens: 0, totalCompletionTokens: 0 },
      customProviderKeys: [],
      users: [project],
      apiKeys: [],
    })

    expect(result.combosTotal).toBe(1)
    expect(result.combosActive).toBe(1)
    expect(result.pipeModelsTotal).toBe(2)
    expect(result.freeModelsCount).toBe(1)
    expect(result.paidModelsCount).toBe(1)
    expect(result.lowestRateModel?.id).toBe('qwen-paid')
    expect(result.highestRateModel?.id).toBe('qwen-paid')
    expect(result.totalTokens).toBe(0)
    expect(result.customProvidersTotal).toBe(0)
    expect(result.apiKeysTotal).toBe(0)
  })
})
