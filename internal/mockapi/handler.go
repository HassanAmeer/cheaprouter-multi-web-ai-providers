package mockapi

import (
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"strings"
	"sync"
	"time"

	"finalrouter/internal/tokensaver"
)

//go:embed providerCatalogData.json
var providerCatalogJSON []byte

// Handler returns an http.Handler serving realistic demo JSON for all
// dashboard UI routes, usage endpoints, OpenAI-compatible /v1/ routes,
// admin endpoints, and /health.
func Handler() http.Handler {
	store := newMockStore()

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")

		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}

		path := r.URL.Path

		// Health & version
		if path == "/health" || path == "/api/health" {
			writeJSON(w, http.StatusOK, map[string]any{
				"status":  "ok",
				"version": "2.4.0",
				"uptime":  "4h 12m",
				"mode":    "design-mock",
			})
			return
		}

		if path == "/api/version" {
			writeJSON(w, http.StatusOK, map[string]any{
				"currentVersion": "2.4.0",
				"latestVersion":  "2.4.0",
				"hasUpdate":      false,
				"downloadUrl":    "https://github.com/luqman-v1/cheaprouter-go/releases",
				"releaseNotes":   "Design preview build with embedded dashboard and mock API.",
				"goVersion":      "go1.24.0",
				"os":             "linux",
				"arch":           "amd64",
				"checkedAt":      time.Now().UTC().Format(time.RFC3339),
			})
			return
		}

		// Handle non-GET mutations with stateful store & realistic payloads
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			handleMutation(w, r, path, store)
			return
		}

		switch {
		// Auth & Login
		case path == "/api/auth/status":
			writeJSON(w, http.StatusOK, map[string]any{
				"authenticated": true,
				"requireLogin":  false,
				"user": map[string]any{
					"id":    "admin",
					"name":  "Admin",
					"email": "admin@finalrouter.local",
				},
			})

		case path == "/api/settings/require-login":
			writeJSON(w, http.StatusOK, map[string]any{
				"requireLogin": false,
				"hasPassword":  false,
				"authMode":     "none",
				"ssoEnabled":   false,
			})

		// Settings & Database
		case path == "/api/settings":
			writeJSON(w, http.StatusOK, store.getSettings())

		case path == "/api/settings/database/stats":
			writeJSON(w, http.StatusOK, map[string]any{
				"databaseSizeBytes":           18432000,
				"reclaimableBytes":            1240000,
				"requestDetailsCount":         1428,
				"usageHistoryCount":           18450,
				"usageHistoryOldestTimestamp": "2026-01-15T00:00:00Z",
				"usageHistoryNewestTimestamp": time.Now().UTC().Format(time.RFC3339),
			})

		case path == "/api/changelog":
			writeJSON(w, http.StatusOK, map[string]any{
				"changelog": "# Changelog\n\n## v2.4.0\n- Embedded Svelte 5 dashboard served from Go\n- Smart combos, token saver (RTK + Caveman), and semantic cache\n- Per-key budgets, rate limits, and reseller user management\n",
			})

		// Connections & Providers
		case path == "/api/connections":
			writeJSON(w, http.StatusOK, store.listConnections())

		case path == "/api/providers/client":
			conns := store.listConnections()
			writeJSON(w, http.StatusOK, map[string]any{
				"connections":     conns,
				"providerOptions": []string{"openai", "claude", "gemini", "deepseek", "groq", "openrouter", "elevenlabs", "kokoro-tts"},
				"pagination": map[string]any{
					"page":       1,
					"pageSize":   20,
					"total":      len(conns),
					"totalPages": 1,
				},
				"totals": map[string]any{
					"eligibleConnections":         len(conns),
					"providerFilteredConnections": len(conns),
				},
			})

		case path == "/api/providers/catalog":
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write(providerCatalogJSON)

		case strings.HasPrefix(path, "/api/providers/") && strings.HasSuffix(path, "/overrides"):
			provider := extractSegment(path, "/api/providers/", "/overrides")
			writeJSON(w, http.StatusOK, map[string]any{
				"provider": provider,
				"headers":  map[string]string{},
				"builtinHeaders": map[string]string{
					"Accept":     "application/json",
					"User-Agent": "cheaprouter/2.4.0",
				},
				"blockedHeaders": []string{"Authorization", "Host", "Content-Length", "Transfer-Encoding"},
			})

		case path == "/api/provider-nodes":
			writeJSON(w, http.StatusOK, map[string]any{
				"nodes": store.listProviderNodes(),
			})

		// Combos
		case path == "/api/combos":
			writeJSON(w, http.StatusOK, map[string]any{
				"combos": store.listCombos(),
			})

		// API Keys & Plans
		case path == "/api/keys":
			writeJSON(w, http.StatusOK, store.listApiKeys())

		case strings.HasPrefix(path, "/api/keys/") && strings.HasSuffix(path, "/models"):
			id := extractSegment(path, "/api/keys/", "/models")
			writeJSON(w, http.StatusOK, map[string]any{
				"id":     id,
				"models": []string{"gpt-4o", "claude-sonnet-4-20250514", "gemini-2.5-pro", "deepseek-chat"},
			})

		case strings.HasPrefix(path, "/api/keys/") && strings.HasSuffix(path, "/budget"):
			id := extractSegment(path, "/api/keys/", "/budget")
			writeJSON(w, http.StatusOK, map[string]any{
				"id":          id,
				"limitMicros": 50000000,
				"spentMicros": 12450000,
				"limitTokens": 10000000,
				"spentTokens": 2480100,
				"period":      "monthly",
				"alertPct":    80,
				"hardCutoff":  false,
			})

		case path == "/api/plans":
			writeJSON(w, http.StatusOK, map[string]any{
				"plans": mockPlans(),
			})

		case strings.HasPrefix(path, "/api/plans/") && strings.HasSuffix(path, "/keys"):
			id := extractSegment(path, "/api/plans/", "/keys")
			writeJSON(w, http.StatusOK, map[string]any{
				"id":   id,
				"keys": 2,
			})

		// Models
		case path == "/api/models/meta":
			writeJSON(w, http.StatusOK, map[string]any{
				"models": mockModelMeta(),
			})

		case strings.HasPrefix(path, "/api/providers/") && strings.HasSuffix(path, "/models"):
			connID := extractSegment(path, "/api/providers/", "/models")
			if baseURL, apiKey, ok := store.resolveUpstreamForConnection(connID); ok {
				valid, _, _, models, errMsg := callUpstreamModelsProbeWithMeta(r.Context(), baseURL, apiKey)
				if !valid && errMsg != "" {
					writeJSON(w, http.StatusBadGateway, map[string]any{"error": errMsg, "models": []any{}})
					return
				}
				out := make([]map[string]any, 0, len(models))
				for _, m := range models {
					entry := map[string]any{"id": m.ID, "name": m.ID}
					if m.ContextWindow > 0 {
						entry["context_length"] = m.ContextWindow
						entry["contextWindow"] = m.ContextWindow
					}
					if m.MaxOutput > 0 {
						entry["max_completion_tokens"] = m.MaxOutput
						entry["maxOutput"] = m.MaxOutput
					}
					if m.InputPrice > 0 {
						entry["inputPrice"] = m.InputPrice
					}
					if m.CachePrice > 0 {
						entry["cachePrice"] = m.CachePrice
					}
					if m.OutputPrice > 0 {
						entry["outputPrice"] = m.OutputPrice
					}
					out = append(out, entry)
				}
				writeJSON(w, http.StatusOK, map[string]any{
					"connectionId": connID,
					"models":       out,
				})
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{
				"connectionId": connID,
				"models":       []any{},
			})

		case path == "/api/models/custom":
			writeJSON(w, http.StatusOK, map[string]any{
				"models": store.listCustomModels(),
			})

		case path == "/api/models/disabled":
			providerAlias := strings.TrimSpace(r.URL.Query().Get("providerAlias"))
			if providerAlias == "" {
				providerAlias = strings.TrimSpace(r.URL.Query().Get("provider"))
			}
			if providerAlias != "" {
				writeJSON(w, http.StatusOK, map[string]any{
					"ids": store.getDisabledModelsForProvider(providerAlias),
				})
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{
				"disabled": store.getDisabledModels(),
			})

		case path == "/api/models/health":
			writeJSON(w, http.StatusOK, map[string]any{
				"config": map[string]any{
					"enabled":     true,
					"intervalMin": 15,
					"threshold":   3,
					"scope":       "failed",
					"autoEnable":  true,
				},
				"audit": []map[string]any{
					{
						"provider": "openai",
						"model":    "gpt-4o",
						"action":   "enabled",
						"reason":   "Recovered on scheduled probe",
						"actor":    "scheduler",
						"at":       "2026-12-14T08:30:00Z",
					},
				},
				"failures": map[string]any{},
			})

		case path == "/api/models/alias":
			writeJSON(w, http.StatusOK, map[string]any{
				"aliases": map[string]string{
					"fast":      "groq/llama-3.3-70b-versatile",
					"smart":     "anthropic/claude-sonnet-4-20250514",
					"reasoning": "deepseek/deepseek-reasoner",
				},
			})

		case path == "/api/models/deprecations":
			writeJSON(w, http.StatusOK, map[string]any{
				"provider":     r.URL.Query().Get("provider"),
				"deprecations": map[string]any{},
			})

		case path == "/api/models/caps":
			provider := r.URL.Query().Get("provider")
			if provider == "" {
				provider = "openai"
			}
			writeJSON(w, http.StatusOK, map[string]any{
				"provider": provider,
				"caps": map[string]any{
					"gpt-4o": map[string]any{
						"vision":        true,
						"search":        false,
						"reasoning":     false,
						"jailbreak":     false,
						"contextWindow": 128000,
						"maxOutput":     16384,
						"thinkingLevels": []string{},
					},
					"claude-sonnet-4-20250514": map[string]any{
						"vision":         true,
						"search":         false,
						"reasoning":      true,
						"jailbreak":      false,
						"contextWindow":  200000,
						"maxOutput":      64000,
						"thinkingLevels": []string{"low", "medium", "high"},
					},
					"gemini-2.5-pro": map[string]any{
						"vision":         true,
						"search":         true,
						"reasoning":      true,
						"jailbreak":      false,
						"contextWindow":  1048576,
						"maxOutput":      65536,
						"thinkingLevels": []string{"low", "medium", "high"},
					},
				},
			})

		case path == "/api/models/curation":
			models, providers := store.listCurationModels()
			writeJSON(w, http.StatusOK, map[string]any{
				"providers": providers,
				"models":    models,
			})

		case path == "/api/pipe-models":
			writeJSON(w, http.StatusOK, map[string]any{
				"models": []string{
					"openai/gpt-4o",
					"openai/gpt-4o-mini",
					"anthropic/claude-sonnet-4-20250514",
					"gemini/gemini-2.5-pro",
					"deepseek/deepseek-chat",
					"groq/llama-3.3-70b-versatile",
				},
			})

		// Usage & Telemetry (real-time from recorded requests)
		case path == "/api/usage/stream" || path == "/usage/stream":
			w.Header().Set("Content-Type", "text/event-stream")
			w.Header().Set("Cache-Control", "no-cache")
			w.Header().Set("Connection", "keep-alive")
			flusher, ok := w.(http.Flusher)
			if !ok {
				writeJSON(w, http.StatusOK, map[string]any{"status": "ok"})
				return
			}
			ch, unsub := store.subscribeUsageStream()
			defer unsub()
			_, _ = fmt.Fprintf(w, "event: connected\ndata: {\"ok\":true}\n\n")
			flusher.Flush()
			ticker := time.NewTicker(15 * time.Second)
			defer ticker.Stop()
			for {
				select {
				case <-r.Context().Done():
					return
				case _, open := <-ch:
					if !open {
						return
					}
					_, _ = fmt.Fprintf(w, "event: usage\ndata: {\"updated\":true}\n\n")
					flusher.Flush()
				case <-ticker.C:
					_, _ = fmt.Fprintf(w, ": ping\n\n")
					flusher.Flush()
				}
			}

		case path == "/api/usage/stats" || path == "/usage/stats":
			uid := strings.TrimSpace(r.URL.Query().Get("userId"))
			writeJSON(w, http.StatusOK, store.getUsageStats(uid))

		case path == "/api/usage/chart" || path == "/usage/chart":
			uid := strings.TrimSpace(r.URL.Query().Get("userId"))
			writeJSON(w, http.StatusOK, store.getUsageChart(uid))

		case path == "/api/usage/dashboard" || path == "/usage/dashboard":
			uid := strings.TrimSpace(r.URL.Query().Get("userId"))
			writeJSON(w, http.StatusOK, store.getUsageDashboard(uid))

		case path == "/api/usage/api-keys":
			uid := strings.TrimSpace(r.URL.Query().Get("userId"))
			writeJSON(w, http.StatusOK, store.getUsageByAPIKey(uid))

		case path == "/api/usage/request-details":
			uid := strings.TrimSpace(r.URL.Query().Get("userId"))
			details := store.getRequestDetails(uid)
			writeJSON(w, http.StatusOK, map[string]any{
				"details": details,
				"total":   len(details),
			})

		case strings.HasPrefix(path, "/api/usage/request-details/"):
			id := strings.TrimPrefix(path, "/api/usage/request-details/")
			if detail, found := store.getRequestDetailByID(id); found {
				writeJSON(w, http.StatusOK, detail)
				return
			}
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "request detail not found"})

		case strings.HasPrefix(path, "/api/usage/") || strings.HasPrefix(path, "/usage/"):
			writeJSON(w, http.StatusOK, map[string]any{
				"plan": "Pro",
				"quotas": map[string]any{
					"daily": map[string]any{
						"used":                142000,
						"total":               1000000,
						"remaining":           858000,
						"remainingPercentage": 85.8,
						"unlimited":           false,
						"resetAt":             "2026-12-15T00:00:00Z",
						"displayName":         "Daily Token Pool",
					},
				},
			})

		// Logs
		case strings.HasPrefix(path, "/api/logs"):
			details := mockRequestDetails()
			writeJSON(w, http.StatusOK, map[string]any{
				"logs":  details,
				"total": len(details),
			})

		// Proxy Pools
		case path == "/api/proxy-pools":
			var activeFilter *bool
			if raw := strings.TrimSpace(r.URL.Query().Get("isActive")); raw == "true" {
				v := true
				activeFilter = &v
			} else if raw == "false" {
				v := false
				activeFilter = &v
			}
			writeJSON(w, http.StatusOK, map[string]any{
				"proxyPools": store.listProxyPools(activeFilter),
			})

		// CLI Tools
		case path == "/api/cli-tools/all-statuses" || path == "/api/cli-tools/status":
			writeJSON(w, http.StatusOK, store.getCliToolStatuses())

		case path == "/api/cli-tools/hermes-profiles":
			writeJSON(w, http.StatusOK, map[string]any{
				"profiles": store.getHermesProfiles(),
			})

		case path == "/api/cli-tools/hermes-settings":
			profile := r.URL.Query().Get("profile")
			writeJSON(w, http.StatusOK, store.getHermesSettings(profile))

		case strings.HasPrefix(path, "/api/cli-tools/") && strings.HasSuffix(path, "-settings"):
			tool := extractSegment(path, "/api/cli-tools/", "-settings")
			writeJSON(w, http.StatusOK, store.getCliToolSettings(tool))

		// Websites / Projects
		case path == "/api/websites":
			writeJSON(w, http.StatusOK, map[string]any{
				"websites": []map[string]any{
					{
						"id":               "proj-main",
						"name":             "Production App",
						"domain":           "app.example.com",
						"allowedProviders": []string{"openai", "anthropic", "gemini"},
						"createdAt":        "2026-10-01T10:00:00Z",
					},
					{
						"id":               "proj-labs",
						"name":             "Internal Labs",
						"domain":           "labs.internal",
						"allowedProviders": []string{"deepseek", "groq"},
						"createdAt":        "2026-11-12T14:20:00Z",
					},
				},
			})

		// Users (Reseller / Multi-tenant)
		case path == "/api/users":
			users, stats := store.getUsersAndStats()
			writeJSON(w, http.StatusOK, map[string]any{
				"users": users,
				"stats": stats,
			})

		case strings.HasPrefix(path, "/api/users/") && strings.HasSuffix(path, "/custom-providers"):
			uid := extractSegment(path, "/api/users/", "/custom-providers")
			keys := store.listUserCustomProviders(uid)
			writeJSON(w, http.StatusOK, map[string]any{
				"keys":  keys,
				"count": len(keys),
			})

		case strings.HasPrefix(path, "/api/users/") && strings.HasSuffix(path, "/keys"):
			writeJSON(w, http.StatusOK, map[string]any{
				"keys":  []any{},
				"count": 0,
			})

		// Limits
		case path == "/api/limits":
			writeJSON(w, http.StatusOK, map[string]any{
				"limits": []map[string]any{
					{
						"id":             "lim-1",
						"targetType":     "model",
						"targetId":       "openai/gpt-4o",
						"targetName":     "GPT-4o",
						"providerId":     "openai",
						"totalTokenPool": 200000000,
						"consumedTokens": 1240000,
						"rpmLimit":       60,
						"tpmLimit":       120000,
						"resetWindow":    "monthly",
						"onExhaustion":   "fallback",
						"fallbackTarget": "anthropic/claude-sonnet-4-20250514",
						"isActive":       true,
						"createdAt":      "2026-11-01T00:00:00Z",
						"updatedAt":      "2026-12-14T08:00:00Z",
					},
					{
						"id":             "lim-2",
						"targetType":     "model",
						"targetId":       "anthropic/claude-sonnet-4-20250514",
						"targetName":     "Claude Sonnet 4",
						"providerId":     "anthropic",
						"totalTokenPool": 100000000,
						"consumedTokens": 840000,
						"rpmLimit":       50,
						"tpmLimit":       100000,
						"resetWindow":    "monthly",
						"onExhaustion":   "error",
						"isActive":       true,
						"createdAt":      "2026-11-05T00:00:00Z",
						"updatedAt":      "2026-12-14T08:00:00Z",
					},
					{
						"id":             "lim-3",
						"targetType":     "model",
						"targetId":       "gemini/gemini-2.5-flash",
						"targetName":     "Gemini 2.5 Flash",
						"providerId":     "gemini",
						"totalTokenPool": 50000000,
						"consumedTokens": 310000,
						"rpmLimit":       120,
						"tpmLimit":       240000,
						"resetWindow":    "monthly",
						"onExhaustion":   "error",
						"isActive":       true,
						"createdAt":      "2026-11-10T00:00:00Z",
						"updatedAt":      "2026-12-14T08:00:00Z",
					},
				},
				"targets": []map[string]any{
					{"type": "model", "id": "openai/gpt-4o", "name": "GPT-4o", "providerId": "openai"},
					{"type": "model", "id": "anthropic/claude-sonnet-4-20250514", "name": "Claude Sonnet 4", "providerId": "anthropic"},
					{"type": "combo", "id": "combo-smart", "name": "smart-coding-combo"},
				},
			})

		// Cache
		case path == "/api/cache":
			writeJSON(w, http.StatusOK, mockCacheStats())

		case path == "/api/cache/entries":
			writeJSON(w, http.StatusOK, map[string]any{
				"entries": []map[string]any{
					{
						"id":        "cache-1",
						"model":     "openai/gpt-4o",
						"prompt":    "Explain Go net/http ServeMux routing in Go 1.22+",
						"tokens":    640,
						"hits":      14,
						"savedCost": 0.048,
						"createdAt": "2026-12-14T06:12:00Z",
						"expiresAt": "2026-12-15T06:12:00Z",
					},
					{
						"id":        "cache-2",
						"model":     "anthropic/claude-sonnet-4-20250514",
						"prompt":    "Generate PostgreSQL index migration for usage_history",
						"tokens":    920,
						"hits":      7,
						"savedCost": 0.064,
						"createdAt": "2026-12-14T07:45:00Z",
						"expiresAt": "2026-12-15T07:45:00Z",
					},
				},
				"total": 2,
			})

		// Compression & Token Saver
		case strings.HasPrefix(path, "/api/compression"):
			writeJSON(w, http.StatusOK, mockCompressionSummary())

		case path == "/api/tokensaver/rtk/filters" || path == "/api/token-saver/rtk/filters" || path == "/api/rtk/filters":
			cfg := store.rtkConfig()
			writeJSON(w, http.StatusOK, map[string]any{
				"filters": tokensaver.GetFilterCatalog(cfg),
			})

		case strings.HasPrefix(path, "/api/token-saver/") || strings.HasPrefix(path, "/api/tokensaver/"):
			writeJSON(w, http.StatusOK, map[string]any{
				"enabled":     true,
				"savedTokens": 412800,
				"savedPct":    28.4,
			})

		// Jailbreak
		case path == "/api/jailbreak":
			writeJSON(w, http.StatusOK, map[string]any{
				"id":          "default",
				"name":        "Default Safety Override",
				"enabled":     false,
				"description": "Custom system prompt wrapper for unrestricted research models",
				"system":      "",
				"keywords":    []any{},
			})

		case path == "/api/jailbreak/presets":
			writeJSON(w, http.StatusOK, []any{})

		case path == "/api/jailbreak/models":
			writeJSON(w, http.StatusOK, map[string]any{})

		case path == "/api/jailbreak/excludes":
			writeJSON(w, http.StatusOK, map[string]any{"providers": []string{}, "models": []string{}})

		case path == "/api/jailbreak/models/catalog":
			writeJSON(w, http.StatusOK, map[string]any{
				"models": []string{"deepseek/deepseek-chat", "groq/llama-3.3-70b-versatile"},
			})

		case path == "/api/jailbreak/usage":
			writeJSON(w, http.StatusOK, map[string]any{"usage": map[string]int{}})

		// Guardrails & Vault
		case path == "/api/guardrails/policies":
			writeJSON(w, http.StatusOK, []map[string]any{
				{
					"id":        "gr-1",
					"tenantId":  "default",
					"scope":     "global",
					"scopeId":   "*",
					"name":      "PII Redaction",
					"enabled":   true,
					"config":    `{"redactEmails":true,"redactKeys":true}`,
					"createdAt": "2026-11-10T09:00:00Z",
					"updatedAt": "2026-12-10T11:00:00Z",
				},
			})

		case path == "/api/guardrails/logs":
			writeJSON(w, http.StatusOK, []any{})

		case path == "/api/vault/status":
			writeJSON(w, http.StatusOK, map[string]any{
				"enabled":        true,
				"sealedCount":    6,
				"plaintextCount": 0,
			})

		// Tunnel & Headroom
		case path == "/api/tunnel/status":
			writeJSON(w, http.StatusOK, map[string]any{
				"enabled":   false,
				"running":   false,
				"tunnelUrl": "",
			})

		case path == "/api/tunnel/tailscale-check":
			writeJSON(w, http.StatusOK, map[string]any{
				"installed": false,
				"loggedIn":  false,
				"tunnelUrl": "",
			})

		case path == "/api/headroom/status":
			writeJSON(w, http.StatusOK, store.getHeadroomStatus())

		case path == "/api/headroom/extras":
			showLog := r.URL.Query().Get("log") == "1"
			writeJSON(w, http.StatusOK, store.getHeadroomExtras(showLog))

		// OpenAI-compatible /v1/
		case path == "/v1/models":
			writeJSON(w, http.StatusOK, map[string]any{
				"object": "list",
				"data": []map[string]any{
					{"id": "gpt-4o", "object": "model", "owned_by": "openai"},
					{"id": "claude-sonnet-4-20250514", "object": "model", "owned_by": "anthropic"},
					{"id": "gemini-2.5-pro", "object": "model", "owned_by": "google"},
					{"id": "deepseek-chat", "object": "model", "owned_by": "deepseek"},
					{"id": "llama-3.3-70b-versatile", "object": "model", "owned_by": "groq"},
				},
			})

		// Fallback for any other GET /api/*, /usage/*, /admin/*
		default:
			writeJSON(w, http.StatusOK, map[string]any{
				"status": "ok",
				"mock":   true,
				"path":   path,
			})
		}
	})
}

func handleMutation(w http.ResponseWriter, r *http.Request, path string, store *mockStore) {
	switch {
	case path == "/api/auth/login":
		writeJSON(w, http.StatusOK, map[string]any{
			"success": true,
			"token":   "demo-session-token",
		})

	case strings.HasPrefix(path, "/api/users/") && strings.HasSuffix(path, "/custom-providers") && r.Method == http.MethodPost:
		uid := extractSegment(path, "/api/users/", "/custom-providers")
		body := readJSONBody(r)
		item := store.attachUserCustomProvider(uid, body)
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":  true,
			"key": item,
		})

	case strings.HasPrefix(path, "/api/users/") && strings.Contains(path, "/custom-providers/") && r.Method == http.MethodDelete:
		rest := strings.TrimPrefix(path, "/api/users/")
		parts := strings.SplitN(rest, "/custom-providers/", 2)
		if len(parts) == 2 {
			store.deleteUserCustomProvider(parts[0], parts[1])
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})

	// Reseller Users CRUD
	case path == "/api/users" && r.Method == http.MethodPost:
		body := readJSONBody(r)
		user := store.createUser(body)
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":   true,
			"user": user,
		})

	case path == "/api/users" && (r.Method == http.MethodPut || r.Method == http.MethodPatch):
		body := readJSONBody(r)
		user, ok := store.updateUser(body)
		if !ok {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "user not found"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":   true,
			"user": user,
		})

	case path == "/api/users" && r.Method == http.MethodDelete:
		id := r.URL.Query().Get("id")
		store.deleteUser(id)
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})

	// Connections CRUD & reorder
	case path == "/api/connections" && r.Method == http.MethodPost:
		body := readJSONBody(r)
		conn := store.createConnection(body)
		writeJSON(w, http.StatusOK, map[string]any{
			"success":    true,
			"id":         conn["id"],
			"connection": conn,
		})

	case strings.HasPrefix(path, "/api/connections/") && strings.HasSuffix(path, "/reorder") && r.Method == http.MethodPost:
		id := extractSegment(path, "/api/connections/", "/reorder")
		body := readJSONBody(r)
		dir, _ := body["direction"].(string)
		conns, ok := store.reorderConnection(id, dir)
		if !ok {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "connection not found"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"status":      "ok",
			"id":          id,
			"connections": conns,
		})

	case strings.HasPrefix(path, "/api/connections/") && strings.HasSuffix(path, "/renew-deepseek") && r.Method == http.MethodPost:
		writeJSON(w, http.StatusOK, map[string]any{"renewed": true})

	case strings.HasPrefix(path, "/api/connections/") && (r.Method == http.MethodPut || r.Method == http.MethodPatch):
		id := strings.TrimPrefix(path, "/api/connections/")
		body := readJSONBody(r)
		conn, ok := store.updateConnection(id, body)
		if !ok {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "connection not found"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"success":    true,
			"id":         id,
			"connection": conn,
		})

	case strings.HasPrefix(path, "/api/connections/") && r.Method == http.MethodDelete:
		id := strings.TrimPrefix(path, "/api/connections/")
		if !store.deleteConnection(id) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "connection not found"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"success": true,
			"id":      id,
		})

	case path == "/api/models/curation" && r.Method == http.MethodPost:
		body := readJSONBody(r)
		store.updateCurationModel(body)
		models, providers := store.listCurationModels()
		writeJSON(w, http.StatusOK, map[string]any{
			"success":   true,
			"providers": providers,
			"models":    models,
		})

	// Provider validation & testing
	case path == "/api/providers/validate" && r.Method == http.MethodPost:
		body := readJSONBody(r)
		provider, _ := body["provider"].(string)
		apiKey, _ := body["apiKey"].(string)
		if strings.TrimSpace(apiKey) == "invalid" {
			writeJSON(w, http.StatusOK, map[string]any{
				"supported": true,
				"valid":     false,
				"provider":  provider,
				"error":     "Invalid API key",
			})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"supported": true,
			"valid":     true,
			"provider":  provider,
		})

	case strings.HasPrefix(path, "/api/providers/") && strings.HasSuffix(path, "/test") && r.Method == http.MethodPost:
		id := extractSegment(path, "/api/providers/", "/test")
		if baseURL, apiKey, ok := store.resolveUpstreamForConnection(id); ok {
			valid, statusCode, latencyMs, models, errMsg := callUpstreamModelsProbe(r.Context(), baseURL, apiKey)
			if valid {
				store.markConnectionTested(id, "valid")
			} else {
				store.markConnectionTested(id, "error")
			}
			resp := map[string]any{
				"valid":       valid,
				"id":          id,
				"latencyMs":   latencyMs,
				"statusCode":  statusCode,
				"providerUrl": joinUpstreamURL(baseURL, "/models"),
				"modelCount":  len(models),
			}
			if errMsg != "" {
				resp["error"] = errMsg
			}
			writeJSON(w, http.StatusOK, resp)
			return
		}
		store.markConnectionTested(id, "valid")
		writeJSON(w, http.StatusOK, map[string]any{
			"valid":     true,
			"id":        id,
			"latencyMs": 84,
		})

	// Provider Nodes CRUD, validation & discovery
	case path == "/api/provider-nodes" && r.Method == http.MethodPost:
		body := readJSONBody(r)
		node := store.createProviderNode(body)
		writeJSON(w, http.StatusOK, map[string]any{
			"node": node,
		})

	case path == "/api/provider-nodes/validate" && r.Method == http.MethodPost:
		body := readJSONBody(r)
		baseURL := stringVal(body["baseUrl"])
		apiKey := stringVal(body["apiKey"])
		if baseURL != "" {
			valid, statusCode, latencyMs, models, errMsg := callUpstreamModelsProbe(r.Context(), baseURL, apiKey)
			resp := map[string]any{
				"valid":      valid,
				"method":     "models",
				"latencyMs":  latencyMs,
				"statusCode": statusCode,
				"modelCount": len(models),
			}
			if errMsg != "" {
				resp["error"] = errMsg
			}
			writeJSON(w, http.StatusOK, resp)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"valid":      true,
			"method":     "models",
			"dimensions": 1536,
		})

	case path == "/api/provider-nodes/discover-models" && r.Method == http.MethodPost:
		body := readJSONBody(r)
		baseURL := stringVal(body["baseUrl"])
		apiKey := stringVal(body["apiKey"])
		if baseURL == "" {
			if nodeID := stringVal(body["providerId"]); nodeID != "" {
				if u, _, k, ok := store.resolveUpstream(nodeID); ok {
					baseURL, apiKey = u, k
				}
			}
		}
		if baseURL != "" {
			ok, statusCode, latencyMs, details, errMsg := callUpstreamModelsProbeWithMeta(r.Context(), baseURL, apiKey)
			if ok {
				models := make([]string, 0, len(details))
				for _, d := range details {
					models = append(models, d.ID)
				}
				writeJSON(w, http.StatusOK, map[string]any{
					"models":       models,
					"modelDetails": details,
					"latencyMs":    latencyMs,
					"statusCode":   statusCode,
				})
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{
				"models":     []string{},
				"latencyMs":  latencyMs,
				"statusCode": statusCode,
				"error":      errMsg,
			})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"models": []string{
				"qwen3-32b-instruct",
				"llama-3.3-70b-instruct",
				"deepseek-r1-distill-qwen-32b",
				"nomic-embed-text",
			},
		})

	case strings.HasPrefix(path, "/api/provider-nodes/") && strings.HasSuffix(path, "/limits") && (r.Method == http.MethodPut || r.Method == http.MethodPatch):
		id := extractSegment(path, "/api/provider-nodes/", "/limits")
		body := readJSONBody(r)
		limits, ok := store.setProviderNodeLimits(id, body)
		if !ok {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "provider node not found"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"status": "ok",
			"id":     id,
			"limits": limits,
		})

	case strings.HasPrefix(path, "/api/provider-nodes/") && strings.HasSuffix(path, "/quota/reset") && r.Method == http.MethodPost:
		id := extractSegment(path, "/api/provider-nodes/", "/quota/reset")
		writeJSON(w, http.StatusOK, map[string]any{
			"status":       "ok",
			"id":           id,
			"quotaResetId": 2,
			"limits":       map[string]any{},
		})

	case strings.HasPrefix(path, "/api/provider-nodes/") && (r.Method == http.MethodPut || r.Method == http.MethodPatch):
		id := strings.TrimPrefix(path, "/api/provider-nodes/")
		body := readJSONBody(r)
		node, ok := store.updateProviderNode(id, body)
		if !ok {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "provider node not found"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"node": node,
		})

	case strings.HasPrefix(path, "/api/provider-nodes/") && r.Method == http.MethodDelete:
		id := strings.TrimPrefix(path, "/api/provider-nodes/")
		if !store.deleteProviderNode(id) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "provider node not found"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"success": true,
			"id":      id,
		})

	// Combos CRUD & reorder
	case path == "/api/combos" && r.Method == http.MethodPost:
		body := readJSONBody(r)
		combo := store.createCombo(body)
		writeJSON(w, http.StatusOK, map[string]any{
			"success": true,
			"id":      combo["id"],
			"combo":   combo,
		})

	case path == "/api/combos/reorder" && r.Method == http.MethodPost:
		body := readJSONBody(r)
		combos := store.reorderCombos(extractStringSlice(body["comboIds"]))
		writeJSON(w, http.StatusOK, map[string]any{
			"combos": combos,
		})

	case path == "/api/combos/reconcile" && r.Method == http.MethodPost:
		combos := store.listCombos()
		writeJSON(w, http.StatusOK, map[string]any{
			"status":     "ok",
			"reconciled": len(combos),
			"added":      []string{},
			"removed":    []string{},
		})

	case strings.HasPrefix(path, "/api/combos/") && strings.HasSuffix(path, "/smart/preview") && r.Method == http.MethodPost:
		id := extractSegment(path, "/api/combos/", "/smart/preview")
		body := readJSONBody(r)
		var existing []string
		for _, c := range store.listCombos() {
			if stringVal(c["id"]) == id || stringVal(c["name"]) == id {
				existing = extractStringSlice(c["models"])
				break
			}
		}
		var rulePreviews []map[string]any
		if rawRules, ok := body["matchRules"].([]any); ok {
			for i, rr := range rawRules {
				if rm, ok := rr.(map[string]any); ok {
					rid := stringOrDefault(rm["id"], fmt.Sprintf("rule-%d", i+1))
					rulePreviews = append(rulePreviews, map[string]any{
						"id":         rid,
						"matched":    len(existing),
						"sample":     existing,
						"excludedBy": []string{},
					})
				}
			}
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"combo":      id,
			"candidates": len(existing),
			"models":     existing,
			"added":      []string{},
			"removed":    []string{},
			"rules":      rulePreviews,
		})

	case strings.HasPrefix(path, "/api/combos/") && strings.HasSuffix(path, "/smart/load") && r.Method == http.MethodPost:
		id := extractSegment(path, "/api/combos/", "/smart/load")
		var existing []string
		for _, c := range store.listCombos() {
			if stringVal(c["id"]) == id || stringVal(c["name"]) == id {
				existing = extractStringSlice(c["models"])
				break
			}
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"combo":   id,
			"added":   []string{},
			"removed": []string{},
			"models":  existing,
			"changed": false,
		})

	case strings.HasPrefix(path, "/api/combos/") && strings.HasSuffix(path, "/test-models") && r.Method == http.MethodPost:
		id := extractSegment(path, "/api/combos/", "/test-models")
		body := readJSONBody(r)
		models := extractStringSlice(body["models"])
		if len(models) == 0 {
			for _, c := range store.listCombos() {
				if stringVal(c["id"]) == id || stringVal(c["name"]) == id {
					models = extractStringSlice(c["models"])
					break
				}
			}
		}
		results := make([]map[string]any, 0, len(models))
		alive := 0
		dead := 0
		for _, fullModel := range models {
			providerKey, modelID := splitProviderModel(fullModel)
			if baseURL, chatPath, apiKey, ok := store.resolveUpstream(providerKey); ok {
				res := callUpstreamChatTest(r.Context(), baseURL, chatPath, apiKey, modelID, "Reply with OK")
				isOK, _ := res["ok"].(bool)
				if isOK {
					alive++
				} else {
					dead++
				}
				statusInt, _ := res["status"].(int)
				if statusInt == 0 {
					if isOK {
						statusInt = 200
					} else {
						statusInt = 502
					}
				}
				latMs, _ := res["latencyMs"].(int64)
				pt, _ := res["promptTokens"].(int)
				ct, _ := res["completionTokens"].(int)
				cached, _ := res["cachedTokens"].(int)
				store.recordUsage(usageRecord{
					Provider:         providerKey,
					Model:            modelID,
					ConnectionName:   providerKey,
					APIKeyID:         "combo-test",
					APIKeyName:       "Combo Test",
					Status:           statusInt,
					LatencyMs:        latMs,
					TtftMs:           latMs,
					PromptTokens:     pt,
					CompletionTokens: ct,
					CachedTokens:     cached,
					Error:            stringVal(res["error"]),
				})
				entry := map[string]any{
					"model":     fullModel,
					"ok":        isOK,
					"latencyMs": res["latencyMs"],
				}
				if errStr := stringVal(res["error"]); errStr != "" {
					entry["error"] = errStr
				}
				if statusVal, hasStatus := res["status"]; hasStatus {
					entry["status"] = statusVal
				}
				results = append(results, entry)
			} else {
				dead++
				results = append(results, map[string]any{
					"model":     fullModel,
					"ok":        false,
					"latencyMs": 0,
					"error":     fmt.Sprintf("No live upstream configured for '%s'", fullModel),
				})
			}
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"comboId": id,
			"summary": map[string]any{
				"total": len(models),
				"alive": alive,
				"dead":  dead,
			},
			"results": results,
		})

	case strings.HasPrefix(path, "/api/combos/") && (r.Method == http.MethodPut || r.Method == http.MethodPatch):
		id := strings.TrimPrefix(path, "/api/combos/")
		body := readJSONBody(r)
		combo, ok := store.updateCombo(id, body)
		if !ok {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "combo not found"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"success": true,
			"id":      id,
			"combo":   combo,
		})

	case strings.HasPrefix(path, "/api/combos/") && r.Method == http.MethodDelete:
		id := strings.TrimPrefix(path, "/api/combos/")
		if !store.deleteCombo(id) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "combo not found"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"success": true,
			"id":      id,
		})

	// Settings persistence
	case path == "/api/settings" && (r.Method == http.MethodPut || r.Method == http.MethodPatch || r.Method == http.MethodPost):
		body := readJSONBody(r)
		updated := store.updateSettings(body)
		writeJSON(w, http.StatusOK, updated)

	// Headroom lifecycle & extras
	case path == "/api/headroom/start" && r.Method == http.MethodPost:
		writeJSON(w, http.StatusOK, store.startHeadroom(false))

	case path == "/api/headroom/restart" && r.Method == http.MethodPost:
		writeJSON(w, http.StatusOK, store.startHeadroom(true))

	case path == "/api/headroom/stop" && r.Method == http.MethodPost:
		res, status := store.stopHeadroom()
		writeJSON(w, status, res)

	case (path == "/api/headroom/extras/install" || path == "/api/headroom/extras") && r.Method == http.MethodPost:
		body := readJSONBody(r)
		extras := extractStringSlice(body["extras"])
		writeJSON(w, http.StatusOK, store.installHeadroomExtras(extras))

	case (path == "/api/headroom/extras/uninstall" && r.Method == http.MethodPost) || (path == "/api/headroom/extras" && r.Method == http.MethodDelete):
		body := readJSONBody(r)
		extras := extractStringSlice(body["extras"])
		writeJSON(w, http.StatusOK, store.uninstallHeadroomExtras(extras))

	// Model & TokenSaver test endpoints
	case strings.HasPrefix(path, "/api/models/disabled/") && (r.Method == http.MethodPost || r.Method == http.MethodPut):
		provider := strings.TrimPrefix(path, "/api/models/disabled/")
		ids := readDisabledModelIDs(r)
		store.setDisabledModels(provider, ids)
		writeJSON(w, http.StatusOK, map[string]any{
			"success":  true,
			"provider": provider,
			"ids":      store.getDisabledModelsForProvider(provider),
		})

	case strings.HasPrefix(path, "/api/models/disabled/") && r.Method == http.MethodDelete:
		provider := strings.TrimPrefix(path, "/api/models/disabled/")
		store.clearDisabledModels(provider)
		writeJSON(w, http.StatusOK, map[string]any{
			"success":  true,
			"provider": provider,
			"ids":      []string{},
		})

	case path == "/api/models/custom" && r.Method == http.MethodPost:
		body := readJSONBody(r)
		if rawList, ok := body["models"].([]any); ok {
			added := store.saveCustomModelsBatch(rawList)
			writeJSON(w, http.StatusOK, map[string]any{
				"status":  "ok",
				"success": true,
				"added":   added,
				"skipped": []any{},
			})
			return
		}
		model := store.saveCustomModel(body)
		writeJSON(w, http.StatusOK, map[string]any{
			"success": true,
			"model":   model,
		})

	case strings.HasPrefix(path, "/api/models/custom/") && r.Method == http.MethodDelete:
		key := strings.TrimPrefix(path, "/api/models/custom/")
		store.deleteCustomModel(key)
		writeJSON(w, http.StatusOK, map[string]any{
			"success": true,
		})

	case path == "/api/models/test":
		body := readJSONBody(r)
		fullModel := stringVal(body["model"])
		prompt := stringVal(body["message"])
		if prompt == "" {
			prompt = stringVal(body["prompt"])
		}
		if prompt == "" {
			prompt = "hello how are you"
		}
		providerKey, modelID := splitProviderModel(fullModel)
		if baseURL, chatPath, apiKey, ok := store.resolveUpstream(providerKey); ok {
			res := callUpstreamChatTest(r.Context(), baseURL, chatPath, apiKey, modelID, prompt)
			isOK, _ := res["ok"].(bool)
			statusInt, _ := res["status"].(int)
			if statusInt == 0 {
				if isOK {
					statusInt = 200
				} else {
					statusInt = 502
				}
			}
			latMs, _ := res["latencyMs"].(int64)
			pt, _ := res["promptTokens"].(int)
			ct, _ := res["completionTokens"].(int)
			cached, _ := res["cachedTokens"].(int)
			store.recordUsage(usageRecord{
				Provider:         providerKey,
				Model:            modelID,
				ConnectionName:   providerKey,
				APIKeyID:         "model-test",
				APIKeyName:       "Model Test",
				Status:           statusInt,
				LatencyMs:        latMs,
				TtftMs:           latMs,
				PromptTokens:     pt,
				CompletionTokens: ct,
				CachedTokens:     cached,
				Error:            stringVal(res["error"]),
			})
			writeJSON(w, http.StatusOK, res)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":        true,
			"response":  "Pong! Mock response from CheapRouter Go server.",
			"latencyMs": 128,
			"status":    200,
		})
	case path == "/api/tokensaver/rtk/test":
		rawBody, err := io.ReadAll(r.Body)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": "failed to read body"})
			return
		}
		defer r.Body.Close()

		var req struct {
			Text   string                `json:"text"`
			Config *tokensaver.RTKConfig `json:"config,omitempty"`
		}
		if err := json.Unmarshal(rawBody, &req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid JSON"})
			return
		}

		cfg := store.rtkConfig()
		if req.Config != nil {
			cfg = *req.Config
		}
		res := tokensaver.CompressTextDetailed(req.Text, cfg)
		writeJSON(w, http.StatusOK, res)
	case path == "/api/tokensaver/caveman/test":
		rawBody, err := io.ReadAll(r.Body)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": "failed to read body"})
			return
		}
		defer r.Body.Close()

		var req struct {
			Text             string `json:"text"`
			Level            string `json:"level,omitempty"`
			Language         string `json:"language,omitempty"`
			Mode             string `json:"mode,omitempty"`
			PreserveKeywords string `json:"preserveKeywords,omitempty"`
		}
		if err := json.Unmarshal(rawBody, &req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid JSON"})
			return
		}

		level := req.Level
		if level == "" {
			level = "full"
		}
		language := req.Language
		if language == "" {
			language = "en"
		}

		if strings.TrimSpace(req.Text) != "" && req.Mode != "preview" {
			origTokens := (len(req.Text) + 3) / 4
			compressed := tokensaver.CompressInputPrompt(req.Text, req.PreserveKeywords)
			compTokens := (len(compressed) + 3) / 4
			saved := origTokens - compTokens
			if saved < 0 {
				saved = 0
			}
			var pct float64
			if origTokens > 0 && saved > 0 {
				pct = math.Round((float64(saved)/float64(origTokens)*100.0)*10) / 10
			}
			writeJSON(w, http.StatusOK, map[string]any{
				"text":             compressed,
				"originalTokens":   origTokens,
				"compressedTokens": compTokens,
				"savedPct":         pct,
			})
			return
		}

		prompt := tokensaver.GetCavemanPromptWithLang(level, language)
		tokens := (len(prompt) + 3) / 4
		writeJSON(w, http.StatusOK, map[string]any{
			"text":             prompt,
			"originalTokens":   0,
			"compressedTokens": tokens,
			"savedPct":         0,
		})

	// OpenAI-compatible & Media /v1/ endpoints
	case path == "/v1/chat/completions":
		rawBody, err := io.ReadAll(io.LimitReader(r.Body, 2<<20))
		if err == nil {
			defer r.Body.Close()
			var reqMap map[string]any
			if jErr := json.Unmarshal(rawBody, &reqMap); jErr == nil {
				fullModel := stringVal(reqMap["model"])
				providerKey, modelID := splitProviderModel(fullModel)
				if providerKey == "" {
					for _, c := range store.listCombos() {
						if stringVal(c["name"]) == fullModel || stringVal(c["id"]) == fullModel {
							if models := extractStringSlice(c["models"]); len(models) > 0 {
								providerKey, modelID = splitProviderModel(models[0])
							}
							break
						}
					}
				}
				if baseURL, chatPath, apiKey, ok := store.resolveUpstream(providerKey); ok {
					reqMap["model"] = modelID
					fwdBody, _ := json.Marshal(reqMap)
					started := time.Now()
					statusCode, respBody, fwdErr := forwardUpstreamChat(r.Context(), baseURL, chatPath, apiKey, fwdBody)
					latMs := time.Since(started).Milliseconds()
					if fwdErr != nil {
						store.recordUsage(usageRecord{
							Provider:       providerKey,
							Model:          modelID,
							ConnectionName: providerKey,
							APIKeyID:       "gateway-v1",
							APIKeyName:     "Gateway /v1",
							Status:         http.StatusBadGateway,
							LatencyMs:      latMs,
							RequestBody:    reqMap,
							Error:          fwdErr.Error(),
						})
						writeJSON(w, http.StatusBadGateway, map[string]any{
							"error": map[string]any{
								"message": fwdErr.Error(),
								"type":    "upstream_error",
							},
						})
						return
					}
					pt, ct, cached := extractUsageTokens(respBody)
					var respObj any
					_ = json.Unmarshal(respBody, &respObj)
					store.recordUsage(usageRecord{
						Provider:         providerKey,
						Model:            modelID,
						ConnectionName:   providerKey,
						APIKeyID:         "gateway-v1",
						APIKeyName:       "Gateway /v1",
						Status:           statusCode,
						LatencyMs:        latMs,
						TtftMs:           latMs,
						PromptTokens:     pt,
						CompletionTokens: ct,
						CachedTokens:     cached,
						RequestBody:      reqMap,
						ResponseBody:     respObj,
					})
					w.Header().Set("Content-Type", "application/json")
					w.WriteHeader(statusCode)
					_, _ = w.Write(respBody)
					return
				}
				if fullModel != "" {
					writeJSON(w, http.StatusBadGateway, map[string]any{
						"error": map[string]any{
							"message": fmt.Sprintf("No live upstream configured for '%s'. Only custom providers with real endpoints/keys return live responses.", fullModel),
							"type":    "upstream_not_configured",
						},
					})
					return
				}
			}
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"id":      "chatcmpl-demo-001",
			"object":  "chat.completion",
			"created": time.Now().Unix(),
			"model":   "gpt-4o",
			"choices": []map[string]any{
				{
					"index": 0,
					"message": map[string]any{
						"role":    "assistant",
						"content": "This is a mock completion from finalrouter's Go design server.",
					},
					"finish_reason": "stop",
				},
			},
			"usage": map[string]any{
				"prompt_tokens":     24,
				"completion_tokens": 14,
				"total_tokens":      38,
			},
		})

	case path == "/v1/images/generations":
		body := readJSONBody(r)
		model := stringOrDefault(body["model"], "openai/gpt-image-1")
		prompt := stringOrDefault(body["prompt"], "A cute cat wearing a hat")
		svgB64 := base64.StdEncoding.EncodeToString([]byte(`<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#1e293b"/><text x="128" y="128" font-size="16" fill="#f8fafc" text-anchor="middle" dominant-baseline="middle">CheapRouter Mock Image</text></svg>`))
		writeJSON(w, http.StatusOK, map[string]any{
			"created": time.Now().Unix(),
			"model":   model,
			"data": []map[string]any{
				{
					"url":            "data:image/svg+xml;base64," + svgB64,
					"b64_json":       svgB64,
					"revised_prompt": prompt,
				},
			},
		})

	case path == "/v1/videos/generations":
		body := readJSONBody(r)
		model := stringOrDefault(body["model"], "fal-ai/veo2")
		prompt := stringOrDefault(body["prompt"], "A serene lake at sunset")
		writeJSON(w, http.StatusOK, map[string]any{
			"id":      "vid-demo-001",
			"object":  "video.generation",
			"created": time.Now().Unix(),
			"model":   model,
			"status":  "completed",
			"data": []map[string]any{
				{
					"url":              "https://example.com/mock-video.mp4",
					"mime_type":        "video/mp4",
					"duration_seconds": 5,
					"prompt":           prompt,
				},
			},
		})

	case path == "/v1/audio/speech":
		body := readJSONBody(r)
		model := stringOrDefault(body["model"], "elevenlabs/eleven_multilingual_v2")
		voice := stringOrDefault(body["voice"], "alloy")
		respFormat := r.URL.Query().Get("response_format")
		if respFormat == "" {
			respFormat = stringOrDefault(body["response_format"], "")
		}
		wavBytes := silentWAVBytes()
		if respFormat == "json" {
			writeJSON(w, http.StatusOK, map[string]any{
				"audio":            base64.StdEncoding.EncodeToString(wavBytes),
				"format":           "wav",
				"model":            model,
				"voice":            voice,
				"duration_seconds": 0.25,
			})
			return
		}
		w.Header().Set("Content-Type", "audio/wav")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(wavBytes)

	case path == "/v1/audio/transcriptions":
		writeJSON(w, http.StatusOK, map[string]any{
			"text":     "Hello, this is a mock audio transcription from finalrouter.",
			"task":     "transcribe",
			"language": "en",
			"duration": 2.4,
		})

	case path == "/v1/embeddings":
		body := readJSONBody(r)
		model := stringOrDefault(body["model"], "openai/text-embedding-3-small")
		writeJSON(w, http.StatusOK, map[string]any{
			"object": "list",
			"model":  model,
			"data": []map[string]any{
				{
					"object":    "embedding",
					"index":     0,
					"embedding": []float64{0.0124, -0.0318, 0.0451, -0.0089, 0.0273, -0.0142, 0.0398, -0.0211, 0.0067, -0.0195, 0.0332, -0.0284, 0.0159, -0.0044, 0.0228, -0.0361},
				},
			},
			"usage": map[string]any{
				"prompt_tokens": 8,
				"total_tokens":  8,
			},
		})

	case path == "/v1/search":
		body := readJSONBody(r)
		model := stringOrDefault(body["model"], "tavily")
		query := stringOrDefault(body["query"], "cheaprouter")
		writeJSON(w, http.StatusOK, map[string]any{
			"object": "search.results",
			"model":  model,
			"query":  query,
			"results": []map[string]any{
				{
					"title":        "CheapRouter — Universal AI Gateway & Media Router",
					"url":          "https://github.com/luqman-v1/cheaprouter-go",
					"snippet":      "Unified routing for LLMs, TTS, STT, image/video generation, embeddings, and web search.",
					"published_at": "2026-12-01T00:00:00Z",
				},
				{
					"title":        "OpenAI-Compatible Media Endpoints Documentation",
					"url":          "https://finalrouter.local/docs/media",
					"snippet":      "Standard /v1/images/generations, /v1/audio/speech, /v1/embeddings, and /v1/search endpoints.",
					"published_at": "2026-12-10T00:00:00Z",
				},
			},
		})

	case path == "/v1/web/fetch":
		body := readJSONBody(r)
		model := stringOrDefault(body["model"], "tavily")
		targetURL := stringOrDefault(body["url"], "https://example.com")
		format := stringOrDefault(body["format"], "markdown")
		content := "# Example Domain\n\nThis is mock fetched content returned by finalrouter's Go design server."
		writeJSON(w, http.StatusOK, map[string]any{
			"object":     "web.fetch",
			"model":      model,
			"url":        targetURL,
			"format":     format,
			"title":      "Example Domain",
			"content":    content,
			"characters": len(content),
		})

	case path == "/v1/systemone":
		body := readJSONBody(r)
		model := stringOrDefault(body["model"], "systemone/classifier-v1")
		writeJSON(w, http.StatusOK, map[string]any{
			"id":     "sys1-demo-001",
			"object": "systemone.completion",
			"model":  model,
			"answers": map[string]any{
				"is_urgent": false,
			},
			"usage": map[string]any{
				"prompt_tokens":     18,
				"completion_tokens": 4,
				"total_tokens":      22,
			},
		})

	// Proxy Pools CRUD, testing & relay deployments
	case path == "/api/proxy-pools" && r.Method == http.MethodPost:
		body := readJSONBody(r)
		pool := store.createProxyPool(body)
		writeJSON(w, http.StatusOK, map[string]any{
			"proxyPool": pool,
			"success":   true,
			"id":        pool["id"],
		})

	case (path == "/api/proxy-pools/vercel-deploy" ||
		path == "/api/proxy-pools/cloudflare-deploy" ||
		path == "/api/proxy-pools/deno-deploy" ||
		path == "/api/proxy-pools/netlify-deploy") && r.Method == http.MethodPost:
		provider := strings.TrimSuffix(strings.TrimPrefix(path, "/api/proxy-pools/"), "-deploy")
		body := readJSONBody(r)
		url, pool := store.deployRelayProxyPool(provider, body)
		writeJSON(w, http.StatusOK, map[string]any{
			"success":   true,
			"url":       url,
			"proxyUrl":  url,
			"deployUrl": url,
			"pool":      pool,
		})

	case strings.HasPrefix(path, "/api/proxy-pools/") && strings.HasSuffix(path, "/test") && r.Method == http.MethodPost:
		id := extractSegment(path, "/api/proxy-pools/", "/test")
		pool, ok := store.testProxyPool(id)
		if !ok {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "proxy pool not found"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":        true,
			"success":   true,
			"status":    "ok",
			"latencyMs": pool["latencyMs"],
			"latency":   pool["latencyMs"],
			"exitIp":    pool["exitIp"],
			"proxyPool": pool,
		})

	case strings.HasPrefix(path, "/api/proxy-pools/") && (r.Method == http.MethodPut || r.Method == http.MethodPatch):
		id := strings.TrimPrefix(path, "/api/proxy-pools/")
		body := readJSONBody(r)
		pool, ok := store.updateProxyPool(id, body)
		if !ok {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "proxy pool not found"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"proxyPool": pool,
			"success":   true,
		})

	case strings.HasPrefix(path, "/api/proxy-pools/") && r.Method == http.MethodDelete:
		id := strings.TrimPrefix(path, "/api/proxy-pools/")
		if !store.deleteProxyPool(id) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "proxy pool not found"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"success": true,
		})

	// CLI & IDE Tools settings
	case path == "/api/cli-tools/hermes-settings" && r.Method == http.MethodPost:
		body := readJSONBody(r)
		writeJSON(w, http.StatusOK, store.applyHermesSettings(body))

	case path == "/api/cli-tools/hermes-settings" && r.Method == http.MethodDelete:
		profile := r.URL.Query().Get("profile")
		if profile == "" {
			body := readJSONBody(r)
			profile, _ = body["profile"].(string)
		}
		writeJSON(w, http.StatusOK, store.resetHermesSettings(profile))

	case strings.HasPrefix(path, "/api/cli-tools/") && strings.HasSuffix(path, "-settings") && r.Method == http.MethodPost:
		tool := extractSegment(path, "/api/cli-tools/", "-settings")
		body := readJSONBody(r)
		writeJSON(w, http.StatusOK, store.applyCliToolSettings(tool, body))

	case strings.HasPrefix(path, "/api/cli-tools/") && strings.HasSuffix(path, "-settings") && r.Method == http.MethodDelete:
		tool := extractSegment(path, "/api/cli-tools/", "-settings")
		writeJSON(w, http.StatusOK, store.resetCliToolSettings(tool))

	case path == "/api/keys" && r.Method == http.MethodPost:
		body := readJSONBody(r)
		created := store.createApiKey(body)
		writeJSON(w, http.StatusOK, map[string]any{
			"success": true,
			"id":      created["id"],
			"key":     created["key"],
			"apiKey":  created,
		})

	case strings.HasPrefix(path, "/api/keys/") && strings.HasSuffix(path, "/toggle") && r.Method == http.MethodPut:
		id := extractSegment(path, "/api/keys/", "/toggle")
		isActive, ok := store.toggleApiKey(id)
		if !ok {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "api key not found"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"success":  true,
			"isActive": isActive,
		})

	case strings.HasPrefix(path, "/api/keys/") && strings.HasSuffix(path, "/active") && (r.Method == http.MethodPut || r.Method == http.MethodPatch):
		id := extractSegment(path, "/api/keys/", "/active")
		body := readJSONBody(r)
		active, _ := body["isActive"].(bool)
		isActive, ok := store.setApiKeyActive(id, active)
		if !ok {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "api key not found"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"success":  true,
			"isActive": isActive,
		})

	case strings.HasPrefix(path, "/api/keys/") && r.Method == http.MethodDelete:
		id := strings.TrimPrefix(path, "/api/keys/")
		if !store.deleteApiKey(id) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "api key not found"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"success": true,
		})

	default:
		writeJSON(w, http.StatusOK, map[string]any{
			"success": true,
			"status":  "ok",
			"id":      "demo-1",
			"method":  r.Method,
		})
	}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func extractSegment(path, prefix, suffix string) string {
	s := strings.TrimPrefix(path, prefix)
	s = strings.TrimSuffix(s, suffix)
	return s
}

func readJSONBody(r *http.Request) map[string]any {
	if r.Body == nil {
		return map[string]any{}
	}
	var out map[string]any
	if err := json.NewDecoder(r.Body).Decode(&out); err != nil || out == nil {
		return map[string]any{}
	}
	return out
}

func readDisabledModelIDs(r *http.Request) []string {
	if r.Body == nil {
		return []string{}
	}
	raw, err := io.ReadAll(r.Body)
	if err != nil || strings.TrimSpace(string(raw)) == "" {
		return []string{}
	}
	var direct []string
	if err := json.Unmarshal(raw, &direct); err == nil {
		return direct
	}
	var obj map[string]any
	if err := json.Unmarshal(raw, &obj); err == nil && obj != nil {
		for _, key := range []string{"ids", "models", "disabled"} {
			if list := extractStringSlice(obj[key]); len(list) > 0 {
				return list
			}
		}
	}
	return []string{}
}

func stringOrDefault(v any, fallback string) string {
	if s, ok := v.(string); ok && strings.TrimSpace(s) != "" {
		return s
	}
	return fallback
}

func extractStringSlice(v any) []string {
	raw, ok := v.([]any)
	if !ok {
		return nil
	}
	out := make([]string, 0, len(raw))
	for _, item := range raw {
		if s, ok := item.(string); ok && s != "" {
			out = append(out, s)
		}
	}
	return out
}

func maskAPIKey(key string) string {
	trimmed := strings.TrimSpace(key)
	if trimmed == "" {
		return ""
	}
	if len(trimmed) <= 8 {
		return "••••••••"
	}
	return trimmed[:4] + "••••••••••••" + trimmed[len(trimmed)-4:]
}

func silentWAVBytes() []byte {
	// 44-byte PCM WAV header (8kHz, mono, 8-bit) + 64 silent samples (0x80)
	const dataLen = 64
	const totalLen = 36 + dataLen
	buf := make([]byte, 44+dataLen)
	copy(buf[0:4], "RIFF")
	buf[4] = byte(totalLen)
	buf[5] = byte(totalLen >> 8)
	buf[6] = byte(totalLen >> 16)
	buf[7] = byte(totalLen >> 24)
	copy(buf[8:16], "WAVEfmt ")
	buf[16] = 16 // PCM chunk size
	buf[20] = 1  // PCM format
	buf[22] = 1  // mono
	buf[24] = 0x40
	buf[25] = 0x1f // 8000 Hz
	buf[28] = 0x40
	buf[29] = 0x1f // byte rate 8000
	buf[32] = 1    // block align
	buf[34] = 8    // bits per sample
	copy(buf[36:40], "data")
	buf[40] = byte(dataLen)
	for i := 44; i < len(buf); i++ {
		buf[i] = 0x80
	}
	return buf
}

func cloneMap(src map[string]any) map[string]any {
	if src == nil {
		return nil
	}
	dst := make(map[string]any, len(src))
	for k, v := range src {
		if m, ok := v.(map[string]any); ok {
			dst[k] = cloneMap(m)
		} else {
			dst[k] = v
		}
	}
	return dst
}

func cloneSlice(src []map[string]any) []map[string]any {
	out := make([]map[string]any, len(src))
	for i, item := range src {
		out[i] = cloneMap(item)
	}
	return out
}

type mockStore struct {
	mu              sync.RWMutex
	connections     []map[string]any
	providerNodes   []map[string]any
	customModels    []map[string]any
	curationModels  []map[string]any
	combos          []map[string]any
	disabledModels  map[string][]string
	settings        map[string]any
	proxyPools      []map[string]any
	cliToolStatuses map[string]map[string]any
	cliToolConfigs  map[string]map[string]any
	users               []map[string]any
	apiKeys             []map[string]any
	userCustomProviders map[string][]map[string]any
	hermesProfiles   []string
	hermesSettings   map[string]map[string]any
	headroomRunning  bool
	headroomPid      int
	headroomExtras   map[string]bool
	headroomLogs     []string
	usageLogs        []usageRecord
	usageSubscribers map[chan struct{}]struct{}
	nextSeq          int
}

func newMockStore() *mockStore {
	statuses := mockCliToolStatuses()
	return &mockStore{
		connections:    mockConnections(),
		providerNodes:  mockProviderNodes(),
		customModels:   mockCustomModels(),
		curationModels: mockCurationModels(),
		combos:        mockCombos(),
		disabledModels: map[string][]string{
			"openai": {"gpt-3.5-turbo-instruct"},
		},
		settings:        mockSettings(),
		proxyPools:      mockProxyPools(),
		cliToolStatuses: statuses,
		cliToolConfigs:  mockCliToolConfigs(statuses),
		users:               mockUsers(),
		apiKeys:             mockAPIKeys(),
		userCustomProviders: make(map[string][]map[string]any),
		hermesProfiles:  []string{"default", "coding", "research"},
		hermesSettings:  mockHermesSettings(),
		headroomRunning: true,
		headroomPid:     42180,
		headroomExtras:  map[string]bool{"code": true, "ml": false},
		headroomLogs:    []string{"[headroom] builtin engine ready"},
		nextSeq:         100,
	}
}

func splitProviderModel(full string) (string, string) {
	trimmed := strings.TrimSpace(full)
	if idx := strings.Index(trimmed, "/"); idx > 0 {
		return trimmed[:idx], trimmed[idx+1:]
	}
	return "", trimmed
}

func mockCustomModels() []map[string]any {
	return []map[string]any{
		{
			"id":            "deepseek-v4.1-flash-free",
			"name":          "deepseek-v4.1-flash-free",
			"providerAlias": "openai-compatible-chat-a5c55097-f2a5-4a11-9501-07d58d674ed3",
			"type":          "chat",
			"kind":          "llm",
		},
		{
			"id":            "jev-1.13-free",
			"name":          "jev-1.13-free",
			"providerAlias": "openai-compatible-chat-a5c55097-f2a5-4a11-9501-07d58d674ed3",
			"type":          "chat",
			"kind":          "llm",
		},
		{
			"id":            "deepseek-v4.1-flash-free",
			"name":          "deepseek-v4.1-flash-free",
			"providerAlias": "openai-compatible-chat-4cc16a13-184a-4c11-9b25-68f8010df352",
			"type":          "chat",
			"kind":          "llm",
		},
		{
			"id":            "jev-1.13-free",
			"name":          "jev-1.13-free",
			"providerAlias": "openai-compatible-chat-4cc16a13-184a-4c11-9b25-68f8010df352",
			"type":          "chat",
			"kind":          "llm",
		},
		{
			"id":            "subq-savant-latest",
			"name":          "subq-savant-latest",
			"providerAlias": "openai-compatible-chat-4cc16a13-184a-4c11-9b25-68f8010df352",
			"type":          "chat",
			"kind":          "llm",
		},
		{
			"id":            "subq-snap-latest",
			"name":          "subq-snap-latest",
			"providerAlias": "openai-compatible-chat-4cc16a13-184a-4c11-9b25-68f8010df352",
			"type":          "chat",
			"kind":          "llm",
		},
		{
			"id":            "grok-4.6",
			"name":          "grok-4.6",
			"providerAlias": "openai-compatible-chat-dc87738a-006d-4e09-85a0-e4624ffcff1d",
			"type":          "chat",
			"kind":          "llm",
		},
		{
			"id":            "deepseek-v4.1-flash-1017",
			"name":          "deepseek-v4.1-flash-1017",
			"providerAlias": "openai-compatible-chat-dc87738a-006d-4e09-85a0-e4624ffcff1d",
			"type":          "chat",
			"kind":          "llm",
		},
		{
			"id":            "glm-5.3-flash",
			"name":          "glm-5.3-flash",
			"providerAlias": "openai-compatible-chat-dc87738a-006d-4e09-85a0-e4624ffcff1d",
			"type":          "chat",
			"kind":          "llm",
		},
		{
			"id":            "hinoki-offensive",
			"name":          "hinoki-offensive",
			"providerAlias": "openai-compatible-chat-632ab1f0-d6ab-47f5-99fb-86c38193a13b",
			"type":          "chat",
			"kind":          "llm",
		},
		{
			"id":            "deepseek-v4.1-flash-1017:free",
			"name":          "deepseek-v4.1-flash-1017:free",
			"providerAlias": "openai-compatible-chat-e0520750-ed96-4182-8604-b70bcbdcddae",
			"type":          "chat",
			"kind":          "llm",
		},
		{
			"id":            "glm-5.3:free",
			"name":          "glm-5.3:free",
			"providerAlias": "openai-compatible-chat-e0520750-ed96-4182-8604-b70bcbdcddae",
			"type":          "chat",
			"kind":          "llm",
		},
		{
			"id":            "keyo-flash:free",
			"name":          "keyo-flash:free",
			"providerAlias": "openai-compatible-chat-e0520750-ed96-4182-8604-b70bcbdcddae",
			"type":          "chat",
			"kind":          "llm",
		},
		{
			"id":            "openai",
			"name":          "openai",
			"providerAlias": "openai-compatible-chat-pollinations",
			"type":          "chat",
			"kind":          "llm",
		},
		{
			"id":            "openai-fast",
			"name":          "openai-fast",
			"providerAlias": "openai-compatible-chat-pollinations",
			"type":          "chat",
			"kind":          "llm",
		},
		{
			"id":            "mistral",
			"name":          "mistral",
			"providerAlias": "openai-compatible-chat-pollinations",
			"type":          "chat",
			"kind":          "llm",
		},
	}
}

func (s *mockStore) listCustomModels() []map[string]any {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return cloneSlice(s.customModels)
}

func mockCurationModels() []map[string]any {
	items := []map[string]any{
		{
			"providerId":      "openai",
			"providerName":    "OpenAI",
			"originalModelId": "gpt-4o",
			"displayName":     "GPT-4o",
			"customName":      "GPT-4o",
			"customAlias":     "gpt-4o",
			"contextWindow":   128000,
			"inputPrice":      2.5,
			"cachePrice":      1.25,
			"outputPrice":     10.0,
			"isActive":        true,
			"isFree":          false,
		},
		{
			"providerId":      "anthropic",
			"providerName":    "Anthropic",
			"originalModelId": "claude-sonnet-4-20250514",
			"displayName":     "Claude Sonnet 4",
			"customName":      "Claude Sonnet 4",
			"customAlias":     "claude-sonnet-4",
			"contextWindow":   200000,
			"inputPrice":      3.0,
			"cachePrice":      0.3,
			"outputPrice":     15.0,
			"isActive":        true,
			"isFree":          false,
		},
		{
			"providerId":      "deepseek",
			"providerName":    "DeepSeek",
			"originalModelId": "deepseek-chat",
			"displayName":     "DeepSeek V3",
			"customName":      "DeepSeek V3",
			"customAlias":     "deepseek-v3",
			"contextWindow":   128000,
			"inputPrice":      0.27,
			"cachePrice":      0.07,
			"outputPrice":     1.1,
			"isActive":        true,
			"isFree":          false,
		},
		{
			"providerId":      "subq",
			"providerName":    "subQ",
			"originalModelId": "subq-savant-1.4",
			"displayName":     "subq-savant-1.4",
			"customName":      "subq-savant-1.4",
			"customAlias":     "",
			"contextWindow":   0,
			"inputPrice":      0.0,
			"cachePrice":      0.0,
			"outputPrice":     0.0,
			"isActive":        true,
			"isFree":          true,
		},
		{
			"providerId":      "subq",
			"providerName":    "subQ",
			"originalModelId": "subq-savant-latest",
			"displayName":     "subq-savant-latest",
			"customName":      "subq-savant-latest",
			"customAlias":     "",
			"contextWindow":   0,
			"inputPrice":      0.0,
			"cachePrice":      0.0,
			"outputPrice":     0.0,
			"isActive":        true,
			"isFree":          true,
		},
		{
			"providerId":      "100m",
			"providerName":    "100m",
			"originalModelId": "deepseek-v4.1-flash-free",
			"displayName":     "deepseek-v4.1-flash-free",
			"customName":      "deepseek-v4.1-flash-free",
			"customAlias":     "",
			"contextWindow":   0,
			"inputPrice":      0.0,
			"cachePrice":      0.0,
			"outputPrice":     0.0,
			"isActive":        true,
			"isFree":          true,
		},
		{
			"providerId":      "howtofix",
			"providerName":    "howtofix",
			"originalModelId": "grok-4.6",
			"displayName":     "grok-4.6",
			"customName":      "grok-4.6",
			"customAlias":     "",
			"contextWindow":   0,
			"inputPrice":      0.0,
			"cachePrice":      0.0,
			"outputPrice":     0.0,
			"isActive":        true,
			"isFree":          true,
		},
		{
			"providerId":      "hinoki",
			"providerName":    "hinoki",
			"originalModelId": "hinoki-offensive",
			"displayName":     "hinoki-offensive",
			"customName":      "hinoki-offensive",
			"customAlias":     "",
			"contextWindow":   0,
			"inputPrice":      0.0,
			"cachePrice":      0.0,
			"outputPrice":     0.0,
			"isActive":        true,
			"isFree":          false,
		},
		{
			"providerId":      "keyoapi",
			"providerName":    "keyoapi",
			"originalModelId": "deepseek-v4.1-flash-1017:free",
			"displayName":     "deepseek-v4.1-flash-1017:free",
			"customName":      "deepseek-v4.1-flash-1017:free",
			"customAlias":     "",
			"contextWindow":   0,
			"inputPrice":      0.0,
			"cachePrice":      0.0,
			"outputPrice":     0.0,
			"isActive":        true,
			"isFree":          true,
		},
		{
			"providerId":      "pollinations",
			"providerName":    "Pollinations AI",
			"originalModelId": "openai",
			"displayName":     "openai",
			"customName":      "openai",
			"customAlias":     "",
			"contextWindow":   0,
			"inputPrice":      0.0,
			"cachePrice":      0.0,
			"outputPrice":     0.0,
			"isActive":        true,
			"isFree":          true,
		},
	}
	return items
}

func (s *mockStore) listCurationModels() ([]map[string]any, []string) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	seen := make(map[string]bool)
	providers := make([]string, 0)
	for _, m := range s.curationModels {
		pid := stringVal(m["providerId"])
		if pid != "" && !seen[pid] {
			seen[pid] = true
			providers = append(providers, pid)
		}
	}
	return cloneSlice(s.curationModels), providers
}

func (s *mockStore) updateCurationModel(body map[string]any) {
	s.mu.Lock()
	defer s.mu.Unlock()
	action := stringVal(body["action"])
	pid := stringVal(body["providerId"])
	mid := stringVal(body["originalModelId"])

	if action == "setAllActive" {
		active, _ := body["isActive"].(bool)
		for _, m := range s.curationModels {
			m["isActive"] = active
		}
		return
	}

	for _, m := range s.curationModels {
		if stringVal(m["providerId"]) == pid && stringVal(m["originalModelId"]) == mid {
			switch action {
			case "setActive":
				if active, ok := body["isActive"].(bool); ok {
					m["isActive"] = active
				}
			case "setFree":
				if isFree, ok := body["isFree"].(bool); ok {
					m["isFree"] = isFree
				}
			case "save":
				if cn, ok := body["customName"].(string); ok {
					m["customName"] = cn
				}
				if ca, ok := body["customAlias"].(string); ok {
					m["customAlias"] = ca
				}
				if cw, ok := body["contextWindow"]; ok {
					m["contextWindow"] = cw
				}
			}
			return
		}
	}
}

func (s *mockStore) saveCustomModel(body map[string]any) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	src := body
	if valMap, ok := body["value"].(map[string]any); ok {
		src = valMap
	} else if valStr, ok := body["value"].(string); ok && strings.TrimSpace(valStr) != "" {
		var parsed map[string]any
		if err := json.Unmarshal([]byte(valStr), &parsed); err == nil {
			src = parsed
		}
	}
	id := stringVal(src["id"])
	name := stringOrDefault(src["name"], id)
	alias := stringVal(src["providerAlias"])
	mtype := stringOrDefault(src["type"], "chat")
	kind := stringOrDefault(src["kind"], stringOrDefault(body["kind"], "llm"))
	item := cloneMap(src)
	if item == nil {
		item = map[string]any{}
	}
	item["id"] = id
	item["name"] = name
	item["providerAlias"] = alias
	item["type"] = mtype
	item["kind"] = kind
	if k := stringVal(body["key"]); k != "" {
		item["key"] = k
	}

	for i, existing := range s.customModels {
		if stringVal(existing["id"]) == id && stringVal(existing["providerAlias"]) == alias {
			s.customModels[i] = item
			return cloneMap(item)
		}
	}
	s.customModels = append(s.customModels, item)
	return cloneMap(item)
}

func (s *mockStore) saveCustomModelsBatch(rawList []any) []string {
	added := make([]string, 0, len(rawList))
	for _, raw := range rawList {
		if m, ok := raw.(map[string]any); ok {
			saved := s.saveCustomModel(m)
			if id := stringVal(saved["id"]); id != "" {
				added = append(added, id)
			}
		}
	}
	return added
}

func (s *mockStore) deleteCustomModel(rawKey string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	parts := strings.Split(rawKey, "|")
	targetAlias := ""
	targetID := rawKey
	if len(parts) >= 2 {
		targetAlias = parts[0]
		targetID = parts[1]
	}
	filtered := make([]map[string]any, 0, len(s.customModels))
	for _, existing := range s.customModels {
		id := stringVal(existing["id"])
		alias := stringVal(existing["providerAlias"])
		if targetAlias != "" {
			if id == targetID && alias == targetAlias {
				continue
			}
		} else if id == targetID {
			continue
		}
		filtered = append(filtered, existing)
	}
	s.customModels = filtered
}

func (s *mockStore) resolveUpstream(providerOrID string) (string, string, string, bool) {
	key := strings.TrimSpace(providerOrID)
	if key == "" {
		return "", "", "", false
	}
	s.mu.RLock()
	defer s.mu.RUnlock()

	var nodeID, baseURL, chatPath, nodeKey string
	for _, n := range s.providerNodes {
		id := stringVal(n["id"])
		prefix := stringVal(n["prefix"])
		if id == key || (prefix != "" && prefix == key) {
			nodeID = id
			baseURL = stringVal(n["baseUrl"])
			chatPath = stringVal(n["chatPath"])
			nodeKey = stringVal(n["apiKey"])
			break
		}
	}
	if baseURL == "" {
		return "", "", "", false
	}
	var apiKey string
	for _, c := range s.connections {
		p := stringVal(c["provider"])
		if p == nodeID || p == key {
			if k := stringVal(c["apiKey"]); k != "" && !isPlaceholderDemoKey(k) {
				apiKey = k
				break
			}
		}
	}
	if apiKey == "" && !isPlaceholderDemoKey(nodeKey) {
		apiKey = nodeKey
	}
	return baseURL, chatPath, apiKey, true
}

func (s *mockStore) resolveUpstreamForConnection(connID string) (string, string, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	var provider, apiKey string
	for _, c := range s.connections {
		if stringVal(c["id"]) == connID {
			provider = stringVal(c["provider"])
			apiKey = stringVal(c["apiKey"])
			break
		}
	}
	if provider == "" {
		return "", "", false
	}
	for _, n := range s.providerNodes {
		if stringVal(n["id"]) == provider || (stringVal(n["prefix"]) != "" && stringVal(n["prefix"]) == provider) {
			if baseURL := stringVal(n["baseUrl"]); baseURL != "" {
				return baseURL, apiKey, true
			}
		}
	}
	return "", "", false
}

func (s *mockStore) getDisabledModels() map[string][]string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make(map[string][]string, len(s.disabledModels))
	for k, v := range s.disabledModels {
		if len(v) == 0 {
			continue
		}
		cp := make([]string, len(v))
		copy(cp, v)
		out[k] = cp
	}
	return out
}

func (s *mockStore) getDisabledModelsForProvider(provider string) []string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	v := s.disabledModels[provider]
	if len(v) == 0 {
		return []string{}
	}
	cp := make([]string, len(v))
	copy(cp, v)
	return cp
}

func (s *mockStore) setDisabledModels(provider string, ids []string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	seen := make(map[string]struct{}, len(ids))
	cleaned := make([]string, 0, len(ids))
	for _, id := range ids {
		trimmed := strings.TrimSpace(id)
		if trimmed == "" {
			continue
		}
		if _, ok := seen[trimmed]; ok {
			continue
		}
		seen[trimmed] = struct{}{}
		cleaned = append(cleaned, trimmed)
	}
	if len(cleaned) == 0 {
		delete(s.disabledModels, provider)
		return
	}
	s.disabledModels[provider] = cleaned
}

func (s *mockStore) clearDisabledModels(provider string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.disabledModels, provider)
}

func (s *mockStore) listProxyPools(activeFilter *bool) []map[string]any {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if activeFilter == nil {
		return cloneSlice(s.proxyPools)
	}
	filtered := make([]map[string]any, 0, len(s.proxyPools))
	for _, pool := range s.proxyPools {
		active, _ := pool["isActive"].(bool)
		if active == *activeFilter {
			filtered = append(filtered, cloneMap(pool))
		}
	}
	return filtered
}

func (s *mockStore) createProxyPool(body map[string]any) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.nextSeq++
	now := time.Now().UTC().Format(time.RFC3339)
	id := stringOrDefault(body["id"], fmt.Sprintf("pool-%d", s.nextSeq))
	name := stringOrDefault(body["name"], fmt.Sprintf("Proxy Pool %d", s.nextSeq))
	proxyType := stringOrDefault(body["type"], "http")
	proxyURL := stringOrDefault(body["proxyUrl"], "http://127.0.0.1:8080")
	isActive := true
	if b, ok := body["isActive"].(bool); ok {
		isActive = b
	}
	testStatus := stringOrDefault(body["testStatus"], "untested")
	latencyMs := 0
	if l, ok := toInt(body["latencyMs"]); ok {
		latencyMs = l
	}
	exitIP := stringOrDefault(body["exitIp"], "")
	var lastTestedAt any
	if lta, ok := body["lastTestedAt"]; ok {
		lastTestedAt = lta
	}

	pool := map[string]any{
		"id":           id,
		"name":         name,
		"type":         proxyType,
		"proxyUrl":     proxyURL,
		"isActive":     isActive,
		"testStatus":   testStatus,
		"latencyMs":    latencyMs,
		"latency":      latencyMs,
		"exitIp":       exitIP,
		"lastTestedAt": lastTestedAt,
		"createdAt":    now,
	}
	s.proxyPools = append(s.proxyPools, pool)
	return cloneMap(pool)
}

func (s *mockStore) updateProxyPool(id string, body map[string]any) (map[string]any, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, pool := range s.proxyPools {
		if pool["id"] == id {
			for k, v := range body {
				if k == "id" || k == "createdAt" {
					continue
				}
				pool[k] = v
			}
			if l, ok := toInt(pool["latencyMs"]); ok {
				pool["latency"] = l
			}
			return cloneMap(pool), true
		}
	}
	for _, list := range s.userCustomProviders {
		for _, item := range list {
			if item["id"] == id {
				if v, exists := body["isActive"]; exists {
					if b, ok := v.(bool); ok {
						if b {
							item["isActive"] = 1
						} else {
							item["isActive"] = 0
						}
					} else {
						item["isActive"] = v
					}
				}
				item["updatedAt"] = time.Now().UTC().Format(time.RFC3339)
				return cloneMap(item), true
			}
		}
	}
	return nil, false
}

func (s *mockStore) listUserCustomProviders(userID string) []map[string]any {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return cloneSlice(s.userCustomProviders[userID])
}

func (s *mockStore) attachUserCustomProvider(userID string, body map[string]any) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.nextSeq++
	now := time.Now().UTC().Format(time.RFC3339)
	rawKey := strings.TrimSpace(stringVal(body["apiKey"]))
	keyDisplay := "(No key)"
	if rawKey != "" {
		keyDisplay = maskAPIKey(rawKey)
	}
	providerType := stringOrDefault(body["providerType"], "openai")
	providerName := "OpenAI Compatible"
	switch providerType {
	case "anthropic":
		providerName = "Anthropic"
	case "gemini":
		providerName = "Gemini"
	}
	baseURL := strings.TrimSpace(stringVal(body["baseUrl"]))
	endpointURL := strings.TrimSpace(stringVal(body["endpointUrl"]))
	providerID := strings.TrimSpace(stringVal(body["providerId"]))
	if providerID == "" {
		providerID = baseURL
	}
	name := strings.TrimSpace(stringVal(body["name"]))
	if name == "" {
		name = baseURL
	}
	if name == "" {
		name = providerID
	}
	item := map[string]any{
		"id":           fmt.Sprintf("ucp-%d", s.nextSeq),
		"provider":     providerID,
		"providerName": providerName,
		"providerType": providerType,
		"baseUrl":      baseURL,
		"endpointUrl":  endpointURL,
		"name":         name,
		"keyDisplay":   keyDisplay,
		"isActive":     1,
		"createdAt":    now,
		"updatedAt":    now,
	}
	if ch, ok := body["customHeaders"].(map[string]any); ok {
		item["customHeaders"] = ch
	}
	existing := s.userCustomProviders[userID]
	s.userCustomProviders[userID] = append([]map[string]any{item}, existing...)
	return cloneMap(item)
}

func (s *mockStore) deleteUserCustomProvider(userID, connID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	list := s.userCustomProviders[userID]
	next := make([]map[string]any, 0, len(list))
	for _, item := range list {
		if stringVal(item["id"]) != connID {
			next = append(next, item)
		}
	}
	s.userCustomProviders[userID] = next
}

func (s *mockStore) deleteProxyPool(id string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i, pool := range s.proxyPools {
		if pool["id"] == id {
			s.proxyPools = append(s.proxyPools[:i], s.proxyPools[i+1:]...)
			return true
		}
	}
	return false
}

func (s *mockStore) testProxyPool(id string) (map[string]any, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, pool := range s.proxyPools {
		if pool["id"] == id {
			latencyMs := 48
			if existing, ok := toInt(pool["latencyMs"]); ok && existing > 0 {
				latencyMs = existing
			}
			exitIP := stringOrDefault(pool["exitIp"], "198.51.100.42")
			if exitIP == "" {
				exitIP = "198.51.100.42"
			}
			pool["testStatus"] = "ok"
			pool["latencyMs"] = latencyMs
			pool["latency"] = latencyMs
			pool["exitIp"] = exitIP
			pool["lastTestedAt"] = time.Now().UTC().Format(time.RFC3339)
			return cloneMap(pool), true
		}
	}
	for _, list := range s.userCustomProviders {
		for _, item := range list {
			if item["id"] == id {
				if v, exists := body["isActive"]; exists {
					if b, ok := v.(bool); ok {
						if b {
							item["isActive"] = 1
						} else {
							item["isActive"] = 0
						}
					} else {
						item["isActive"] = v
					}
				}
				item["updatedAt"] = time.Now().UTC().Format(time.RFC3339)
				return cloneMap(item), true
			}
		}
	}
	return nil, false
}

func (s *mockStore) listUserCustomProviders(userID string) []map[string]any {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return cloneSlice(s.userCustomProviders[userID])
}

func (s *mockStore) attachUserCustomProvider(userID string, body map[string]any) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.nextSeq++
	now := time.Now().UTC().Format(time.RFC3339)
	rawKey := strings.TrimSpace(stringVal(body["apiKey"]))
	keyDisplay := "(No key)"
	if rawKey != "" {
		keyDisplay = maskAPIKey(rawKey)
	}
	providerType := stringOrDefault(body["providerType"], "openai")
	providerName := "OpenAI Compatible"
	switch providerType {
	case "anthropic":
		providerName = "Anthropic"
	case "gemini":
		providerName = "Gemini"
	}
	baseURL := strings.TrimSpace(stringVal(body["baseUrl"]))
	endpointURL := strings.TrimSpace(stringVal(body["endpointUrl"]))
	providerID := strings.TrimSpace(stringVal(body["providerId"]))
	if providerID == "" {
		providerID = baseURL
	}
	name := strings.TrimSpace(stringVal(body["name"]))
	if name == "" {
		name = baseURL
	}
	if name == "" {
		name = providerID
	}
	item := map[string]any{
		"id":           fmt.Sprintf("ucp-%d", s.nextSeq),
		"provider":     providerID,
		"providerName": providerName,
		"providerType": providerType,
		"baseUrl":      baseURL,
		"endpointUrl":  endpointURL,
		"name":         name,
		"keyDisplay":   keyDisplay,
		"isActive":     1,
		"createdAt":    now,
		"updatedAt":    now,
	}
	if ch, ok := body["customHeaders"].(map[string]any); ok {
		item["customHeaders"] = ch
	}
	existing := s.userCustomProviders[userID]
	s.userCustomProviders[userID] = append([]map[string]any{item}, existing...)
	return cloneMap(item)
}

func (s *mockStore) deleteUserCustomProvider(userID, connID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	list := s.userCustomProviders[userID]
	next := make([]map[string]any, 0, len(list))
	for _, item := range list {
		if stringVal(item["id"]) != connID {
			next = append(next, item)
		}
	}
	s.userCustomProviders[userID] = next
}

func (s *mockStore) deployRelayProxyPool(provider string, body map[string]any) (string, map[string]any) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.nextSeq++
	now := time.Now().UTC().Format(time.RFC3339)
	project := stringOrDefault(body["projectName"], fmt.Sprintf("finalrouter-relay-%d", s.nextSeq))
	slug := strings.ToLower(strings.ReplaceAll(project, " ", "-"))

	var relayURL string
	var label string
	switch provider {
	case "vercel":
		relayURL = fmt.Sprintf("https://%s.vercel.app/api/proxy", slug)
		label = "Vercel Relay"
	case "cloudflare":
		relayURL = fmt.Sprintf("https://%s.workers.dev", slug)
		label = "Cloudflare Worker Relay"
	case "deno":
		org := stringOrDefault(body["orgDomain"], "finalrouter")
		relayURL = fmt.Sprintf("https://%s-%s.deno.dev", org, slug)
		label = "Deno Deploy Relay"
	case "netlify":
		relayURL = fmt.Sprintf("https://%s.netlify.app/.netlify/functions/proxy", slug)
		label = "Netlify Relay"
	default:
		relayURL = fmt.Sprintf("https://%s.example.com/proxy", slug)
		label = "Relay Pool"
	}

	pool := map[string]any{
		"id":           fmt.Sprintf("pool-%s-%d", provider, s.nextSeq),
		"name":         fmt.Sprintf("%s (%s)", label, project),
		"type":         "http",
		"proxyUrl":     relayURL,
		"isActive":     true,
		"testStatus":   "ok",
		"latencyMs":    36,
		"latency":      36,
		"exitIp":       "198.51.100.88",
		"lastTestedAt": now,
		"createdAt":    now,
	}
	s.proxyPools = append(s.proxyPools, pool)
	return relayURL, cloneMap(pool)
}

func (s *mockStore) getCliToolStatuses() map[string]any {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make(map[string]any, len(s.cliToolStatuses))
	for k, v := range s.cliToolStatuses {
		out[k] = cloneMap(v)
	}
	return out
}

func (s *mockStore) getCliToolSettings(tool string) map[string]any {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if cfg, ok := s.cliToolConfigs[tool]; ok {
		return cloneMap(cfg)
	}
	files, plan := defaultCliToolSpec(tool)
	return map[string]any{
		"tool":           tool,
		"installed":      false,
		"hasCheapRouter": false,
		"files":          files,
		"plan":           plan,
		"currentConfig":  nil,
	}
}

func (s *mockStore) applyCliToolSettings(tool string, body map[string]any) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()

	status, ok := s.cliToolStatuses[tool]
	if !ok {
		status = map[string]any{
			"installed":      true,
			"version":        "1.0.0",
			"hasCheapRouter": true,
		}
		s.cliToolStatuses[tool] = status
	} else {
		status["hasCheapRouter"] = true
	}

	cfg, ok := s.cliToolConfigs[tool]
	if !ok {
		files, plan := defaultCliToolSpec(tool)
		cfg = map[string]any{
			"tool":           tool,
			"installed":      status["installed"],
			"hasCheapRouter": true,
			"files":          files,
			"plan":           plan,
			"currentConfig":  nil,
		}
		s.cliToolConfigs[tool] = cfg
	}

	current, _ := cfg["currentConfig"].(map[string]any)
	if current == nil {
		current = map[string]any{}
	} else {
		current = cloneMap(current)
	}
	for k, v := range body {
		current[k] = v
	}
	if _, hasBase := current["baseUrl"]; !hasBase {
		current["baseUrl"] = "http://localhost:20130/v1"
	}
	if apiKey, _ := current["apiKey"].(string); strings.TrimSpace(apiKey) != "" {
		current["hasApiKey"] = true
	} else if _, ok := current["hasApiKey"]; !ok {
		current["hasApiKey"] = true
	}

	cfg["hasCheapRouter"] = true
	cfg["currentConfig"] = current

	return map[string]any{
		"success": true,
		"tool":    tool,
		"changed": true,
		"backups": []string{},
		"message": "Settings applied",
	}
}

func (s *mockStore) resetCliToolSettings(tool string) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()

	if status, ok := s.cliToolStatuses[tool]; ok {
		status["hasCheapRouter"] = false
	}
	if cfg, ok := s.cliToolConfigs[tool]; ok {
		cfg["hasCheapRouter"] = false
		cfg["currentConfig"] = nil
	}

	return map[string]any{
		"success": true,
		"tool":    tool,
		"message": "Settings reset",
	}
}

func (s *mockStore) getHermesProfiles() []string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]string, len(s.hermesProfiles))
	copy(out, s.hermesProfiles)
	return out
}

func (s *mockStore) getHermesSettings(profile string) map[string]any {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if strings.TrimSpace(profile) == "" {
		profile = "default"
	}
	if entry, ok := s.hermesSettings[profile]; ok {
		return cloneMap(entry)
	}
	return map[string]any{
		"installed":      true,
		"hasCheapRouter": false,
		"configPath":     fmt.Sprintf("~/.hermes/profiles/%s/config.yaml", profile),
		"profile": map[string]any{
			"name":      profile,
			"dir":       fmt.Sprintf("~/.hermes/profiles/%s", profile),
			"isDefault": profile == "default",
		},
		"settings": nil,
	}
}

func (s *mockStore) applyHermesSettings(body map[string]any) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()

	baseURL := stringOrDefault(body["baseUrl"], "http://localhost:20130/v1")
	apiKey := stringOrDefault(body["apiKey"], "sk-demo-cheaprouter-001")
	modelName := stringOrDefault(body["model"], "smart-coding-combo")
	applyToAll, _ := body["applyToAll"].(bool)

	applyToProfile := func(profileName string) map[string]any {
		entry, ok := s.hermesSettings[profileName]
		if !ok {
			dir := fmt.Sprintf("~/.hermes/profiles/%s", profileName)
			cfgPath := dir + "/config.yaml"
			if profileName == "default" {
				dir = "~/.hermes"
				cfgPath = "~/.hermes/config.yaml"
			}
			entry = map[string]any{
				"installed":      true,
				"hasCheapRouter": true,
				"configPath":     cfgPath,
				"profile": map[string]any{
					"name":      profileName,
					"dir":       dir,
					"isDefault": profileName == "default",
				},
			}
			s.hermesSettings[profileName] = entry
		}

		settingsMap, _ := entry["settings"].(map[string]any)
		if settingsMap == nil {
			settingsMap = map[string]any{}
		} else {
			settingsMap = cloneMap(settingsMap)
		}

		modelBlock, _ := settingsMap["model"].(map[string]any)
		if modelBlock == nil {
			modelBlock = map[string]any{}
		}
		modelBlock["default"] = modelName
		modelBlock["provider"] = "openai"
		modelBlock["base_url"] = baseURL
		modelBlock["api_key"] = apiKey
		settingsMap["model"] = modelBlock

		delegationBlock, _ := settingsMap["delegation"].(map[string]any)
		if delegationBlock == nil {
			delegationBlock = map[string]any{
				"model":    "fast-general-combo",
				"provider": "openai",
			}
		}
		delegationBlock["base_url"] = baseURL
		settingsMap["delegation"] = delegationBlock

		auxMap, _ := settingsMap["auxiliary"].(map[string]any)
		if auxMap == nil {
			auxMap = map[string]any{}
		}
		if rawSelections, ok := body["selections"].([]any); ok {
			for _, item := range rawSelections {
				sel, ok := item.(map[string]any)
				if !ok {
					continue
				}
				role := stringOrDefault(sel["role"], "")
				selModel := stringOrDefault(sel["model"], "")
				if role == "" || selModel == "" {
					continue
				}
				if role == "default" {
					modelBlock["default"] = selModel
				} else if role == "delegation" {
					delegationBlock["model"] = selModel
				} else {
					auxMap[role] = map[string]any{
						"model":    selModel,
						"provider": "openai",
						"base_url": baseURL,
					}
				}
			}
		}
		settingsMap["auxiliary"] = auxMap

		entry["hasCheapRouter"] = true
		entry["settings"] = settingsMap
		return entry
	}

	if applyToAll {
		results := make([]map[string]any, 0, len(s.hermesProfiles))
		for _, p := range s.hermesProfiles {
			applyToProfile(p)
			results = append(results, map[string]any{
				"profile": p,
				"status":  "updated",
			})
		}
		if st, ok := s.cliToolStatuses["hermes"]; ok {
			st["hasCheapRouter"] = true
		}
		return map[string]any{
			"success": true,
			"bulk":    true,
			"results": results,
			"updated": len(results),
			"skipped": 0,
			"message": "Hermes settings applied to all profiles",
		}
	}

	profileName := stringOrDefault(body["profile"], "default")
	entry := applyToProfile(profileName)
	if st, ok := s.cliToolStatuses["hermes"]; ok {
		st["hasCheapRouter"] = true
	}
	return map[string]any{
		"success":    true,
		"profile":    cloneMap(entry["profile"].(map[string]any)),
		"configPath": entry["configPath"],
		"settings":   cloneMap(entry["settings"].(map[string]any)),
		"message":    "Hermes settings applied",
	}
}

func (s *mockStore) resetHermesSettings(profile string) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	if strings.TrimSpace(profile) == "" {
		profile = "default"
	}
	if entry, ok := s.hermesSettings[profile]; ok {
		entry["hasCheapRouter"] = false
		entry["settings"] = nil
	}
	anyActive := false
	for _, entry := range s.hermesSettings {
		if active, _ := entry["hasCheapRouter"].(bool); active {
			anyActive = true
			break
		}
	}
	if st, ok := s.cliToolStatuses["hermes"]; ok {
		st["hasCheapRouter"] = anyActive
	}
	return map[string]any{
		"success": true,
		"profile": profile,
		"removed": map[string]any{
			"model":      true,
			"delegation": true,
			"auxiliary":  []string{},
		},
		"kept":    []string{},
		"message": "Hermes settings reset",
	}
}

func (s *mockStore) getSettings() map[string]any {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return cloneMap(s.settings)
}

func (s *mockStore) updateSettings(updates map[string]any) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	for k, v := range updates {
		if m, ok := v.(map[string]any); ok {
			s.settings[k] = cloneMap(m)
		} else {
			s.settings[k] = v
		}
	}
	return cloneMap(s.settings)
}

func (s *mockStore) rtkConfig() tokensaver.RTKConfig {
	s.mu.RLock()
	defer s.mu.RUnlock()
	cfg := tokensaver.DefaultRTKConfig()
	if v, ok := s.settings["rtkMode"].(string); ok && v != "" {
		cfg.Mode = v
	}
	if v, ok := s.settings["rtkIntensity"].(string); ok && v != "" {
		cfg.Intensity = v
	}
	if v, ok := toInt(s.settings["rtkMaxLines"]); ok && v > 0 {
		cfg.MaxLines = v
	}
	if v, ok := toInt(s.settings["rtkMaxChars"]); ok && v > 0 {
		cfg.MaxChars = v
	}
	if v, ok := s.settings["rtkDeduplicate"].(bool); ok {
		cfg.Deduplicate = v
	}
	if v, ok := toBoolMap(s.settings["rtkCategories"]); ok {
		cfg.Categories = v
	}
	if v, ok := toBoolMap(s.settings["rtkFilters"]); ok {
		cfg.Filters = v
	}
	if v, ok := s.settings["rtkRawRetention"].(string); ok && v != "" {
		cfg.RawRetention = v
	}
	return cfg
}

func toInt(v any) (int, bool) {
	switch n := v.(type) {
	case int:
		return n, true
	case int64:
		return int(n), true
	case float64:
		return int(n), true
	default:
		return 0, false
	}
}

func toBoolMap(v any) (map[string]bool, bool) {
	switch m := v.(type) {
	case map[string]bool:
		out := make(map[string]bool, len(m))
		for k, val := range m {
			out[k] = val
		}
		return out, true
	case map[string]any:
		out := make(map[string]bool, len(m))
		for k, val := range m {
			if b, ok := val.(bool); ok {
				out[k] = b
			}
		}
		return out, true
	default:
		return nil, false
	}
}

func (s *mockStore) getHeadroomStatus() map[string]any {
	s.mu.RLock()
	defer s.mu.RUnlock()
	var managedPid any
	if s.headroomRunning {
		managedPid = s.headroomPid
	}
	hurl := stringOrDefault(s.settings["headroomUrl"], "http://localhost:8787")
	engine := stringOrDefault(s.settings["headroomEngine"], "builtin")
	return map[string]any{
		"installed":  true,
		"path":       "/usr/local/bin/headroom",
		"running":    s.headroomRunning,
		"python":     "/usr/bin/python3.11",
		"localUrl":   true,
		"canStart":   true,
		"version":    "1.2.0",
		"extras":     map[string]bool{"code": s.headroomExtras["code"], "ml": s.headroomExtras["ml"]},
		"url":        hurl,
		"managedPid": managedPid,
		"engine":     engine,
	}
}

func (s *mockStore) getHeadroomExtras(showLog bool) map[string]any {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if showLog {
		return map[string]any{
			"log": strings.Join(s.headroomLogs, "\n"),
		}
	}
	return map[string]any{
		"available": []string{"code", "ml"},
		"installed": true,
		"version":   "1.2.0",
		"extras":    map[string]bool{"code": s.headroomExtras["code"], "ml": s.headroomExtras["ml"]},
		"kompress":  s.settings["headroomKompress"],
		"logs":      append([]string(nil), s.headroomLogs...),
	}
}

func (s *mockStore) startHeadroom(restart bool) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	alreadyRunning := s.headroomRunning && !restart
	if restart || !s.headroomRunning {
		s.nextSeq++
		s.headroomPid = 42100 + s.nextSeq
		s.headroomRunning = true
		action := "started"
		if restart {
			action = "restarted"
		}
		s.headroomLogs = append(s.headroomLogs, fmt.Sprintf("[headroom] proxy %s (pid %d)", action, s.headroomPid))
	}
	return map[string]any{
		"success":        true,
		"pid":            s.headroomPid,
		"alreadyRunning": alreadyRunning,
	}
}

func (s *mockStore) stopHeadroom() (map[string]any, int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.headroomRunning {
		return map[string]any{"stopped": false, "success": true}, http.StatusConflict
	}
	pid := s.headroomPid
	s.headroomRunning = false
	s.headroomLogs = append(s.headroomLogs, fmt.Sprintf("[headroom] proxy stopped (pid %d)", pid))
	return map[string]any{
		"stopped": true,
		"success": true,
		"pid":     pid,
	}, http.StatusOK
}

func (s *mockStore) installHeadroomExtras(extras []string) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, ex := range extras {
		if ex == "code" || ex == "ml" {
			s.headroomExtras[ex] = true
		}
	}
	s.headroomLogs = append(s.headroomLogs, fmt.Sprintf("[headroom] installed extras: %v", extras))
	return map[string]any{
		"success":   true,
		"code":      0,
		"installed": true,
		"version":   "1.2.0",
		"extras":    map[string]bool{"code": s.headroomExtras["code"], "ml": s.headroomExtras["ml"]},
	}
}

func (s *mockStore) uninstallHeadroomExtras(extras []string) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, ex := range extras {
		if ex == "code" || ex == "ml" {
			s.headroomExtras[ex] = false
		}
	}
	s.headroomLogs = append(s.headroomLogs, fmt.Sprintf("[headroom] uninstalled extras: %v", extras))
	return map[string]any{
		"success":   true,
		"code":      0,
		"installed": true,
		"version":   "1.2.0",
		"extras":    map[string]bool{"code": s.headroomExtras["code"], "ml": s.headroomExtras["ml"]},
	}
}

func (s *mockStore) listConnections() []map[string]any {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return cloneSlice(s.connections)
}

func (s *mockStore) createConnection(body map[string]any) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.nextSeq++
	now := time.Now().UTC().Format(time.RFC3339)
	provider := stringOrDefault(body["provider"], "openai")
	id := stringOrDefault(body["id"], fmt.Sprintf("conn-%s-%d", provider, s.nextSeq))
	name := stringOrDefault(body["name"], provider)
	displayName := stringOrDefault(body["displayName"], name)
	authType := stringOrDefault(body["authType"], "apikey")

	priority := 1
	for _, c := range s.connections {
		if c["provider"] == provider {
			priority++
		}
	}
	if p, ok := body["priority"]; ok {
		if pf, ok := p.(float64); ok && pf > 0 {
			priority = int(pf)
		}
	}

	conn := map[string]any{
		"id":           id,
		"provider":     provider,
		"authType":     authType,
		"name":         name,
		"displayName":  displayName,
		"email":        body["email"],
		"priority":     priority,
		"isActive":     1,
		"data":         stringOrDefault(body["data"], "{}"),
		"apiKeyMasked": maskAPIKey(stringOrDefault(body["apiKey"], "sk-demo-key-1234")),
		"testStatus":   stringOrDefault(body["testStatus"], "valid"),
		"createdAt":    now,
		"updatedAt":    now,
	}
	if dm, ok := body["defaultModel"]; ok {
		conn["defaultModel"] = dm
	}
	if psd, ok := body["providerSpecificData"]; ok {
		conn["providerSpecificData"] = psd
	}
	s.connections = append(s.connections, conn)
	return cloneMap(conn)
}

func (s *mockStore) updateConnection(id string, body map[string]any) (map[string]any, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, c := range s.connections {
		if c["id"] == id {
			for k, v := range body {
				if k == "id" {
					continue
				}
				if k == "isActive" {
					if b, ok := v.(bool); ok {
						if b {
							c["isActive"] = 1
						} else {
							c["isActive"] = 0
						}
						continue
					}
				}
				if k == "apiKey" {
					if ks, ok := v.(string); ok && strings.TrimSpace(ks) != "" {
						c["apiKeyMasked"] = maskAPIKey(ks)
					}
					continue
				}
				c[k] = v
			}
			c["updatedAt"] = time.Now().UTC().Format(time.RFC3339)
			return cloneMap(c), true
		}
	}
	for _, list := range s.userCustomProviders {
		for _, item := range list {
			if item["id"] == id {
				if v, exists := body["isActive"]; exists {
					if b, ok := v.(bool); ok {
						if b {
							item["isActive"] = 1
						} else {
							item["isActive"] = 0
						}
					} else {
						item["isActive"] = v
					}
				}
				item["updatedAt"] = time.Now().UTC().Format(time.RFC3339)
				return cloneMap(item), true
			}
		}
	}
	return nil, false
}

func (s *mockStore) listUserCustomProviders(userID string) []map[string]any {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return cloneSlice(s.userCustomProviders[userID])
}

func (s *mockStore) attachUserCustomProvider(userID string, body map[string]any) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.nextSeq++
	now := time.Now().UTC().Format(time.RFC3339)
	rawKey := strings.TrimSpace(stringVal(body["apiKey"]))
	keyDisplay := "(No key)"
	if rawKey != "" {
		keyDisplay = maskAPIKey(rawKey)
	}
	providerType := stringOrDefault(body["providerType"], "openai")
	providerName := "OpenAI Compatible"
	switch providerType {
	case "anthropic":
		providerName = "Anthropic"
	case "gemini":
		providerName = "Gemini"
	}
	baseURL := strings.TrimSpace(stringVal(body["baseUrl"]))
	endpointURL := strings.TrimSpace(stringVal(body["endpointUrl"]))
	providerID := strings.TrimSpace(stringVal(body["providerId"]))
	if providerID == "" {
		providerID = baseURL
	}
	name := strings.TrimSpace(stringVal(body["name"]))
	if name == "" {
		name = baseURL
	}
	if name == "" {
		name = providerID
	}
	item := map[string]any{
		"id":           fmt.Sprintf("ucp-%d", s.nextSeq),
		"provider":     providerID,
		"providerName": providerName,
		"providerType": providerType,
		"baseUrl":      baseURL,
		"endpointUrl":  endpointURL,
		"name":         name,
		"keyDisplay":   keyDisplay,
		"isActive":     1,
		"createdAt":    now,
		"updatedAt":    now,
	}
	if ch, ok := body["customHeaders"].(map[string]any); ok {
		item["customHeaders"] = ch
	}
	existing := s.userCustomProviders[userID]
	s.userCustomProviders[userID] = append([]map[string]any{item}, existing...)
	return cloneMap(item)
}

func (s *mockStore) deleteUserCustomProvider(userID, connID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	list := s.userCustomProviders[userID]
	next := make([]map[string]any, 0, len(list))
	for _, item := range list {
		if stringVal(item["id"]) != connID {
			next = append(next, item)
		}
	}
	s.userCustomProviders[userID] = next
}

func (s *mockStore) deleteConnection(id string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i, c := range s.connections {
		if c["id"] == id {
			s.connections = append(s.connections[:i], s.connections[i+1:]...)
			return true
		}
	}
	return false
}

func (s *mockStore) reorderConnection(id, direction string) ([]map[string]any, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	targetIdx := -1
	var provider string
	for i, c := range s.connections {
		if c["id"] == id {
			targetIdx = i
			provider, _ = c["provider"].(string)
			break
		}
	}
	if targetIdx == -1 {
		return nil, false
	}

	var poolIndices []int
	for i, c := range s.connections {
		if c["provider"] == provider {
			poolIndices = append(poolIndices, i)
		}
	}

	posInPool := -1
	for i, idx := range poolIndices {
		if idx == targetIdx {
			posInPool = i
			break
		}
	}

	if direction == "up" && posInPool > 0 {
		a, b := poolIndices[posInPool-1], poolIndices[posInPool]
		s.connections[a], s.connections[b] = s.connections[b], s.connections[a]
	} else if direction == "down" && posInPool >= 0 && posInPool < len(poolIndices)-1 {
		a, b := poolIndices[posInPool], poolIndices[posInPool+1]
		s.connections[a], s.connections[b] = s.connections[b], s.connections[a]
	}

	prio := 1
	now := time.Now().UTC().Format(time.RFC3339)
	for _, c := range s.connections {
		if c["provider"] == provider {
			c["priority"] = prio
			c["updatedAt"] = now
			prio++
		}
	}
	return cloneSlice(s.connections), true
}

func (s *mockStore) markConnectionTested(id, status string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, c := range s.connections {
		if c["id"] == id {
			c["testStatus"] = status
			c["updatedAt"] = time.Now().UTC().Format(time.RFC3339)
			return
		}
	}
}

func (s *mockStore) listProviderNodes() []map[string]any {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return cloneSlice(s.providerNodes)
}

func (s *mockStore) createProviderNode(body map[string]any) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.nextSeq++
	now := time.Now().UTC().Format(time.RFC3339)
	id := stringOrDefault(body["id"], "")
	if id == "" {
		if suffix := stringOrDefault(body["urlSuffix"], ""); suffix != "" {
			id = "openai-compatible-chat-" + suffix
		} else {
			id = fmt.Sprintf("openai-compatible-chat-%d", s.nextSeq)
		}
	}
	node := cloneMap(body)
	node["id"] = id
	node["type"] = stringOrDefault(body["type"], "openai-compatible")
	node["isActive"] = 1
	node["createdAt"] = now
	node["updatedAt"] = now
	s.providerNodes = append(s.providerNodes, node)
	return cloneMap(node)
}

func (s *mockStore) updateProviderNode(id string, body map[string]any) (map[string]any, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, n := range s.providerNodes {
		if n["id"] == id {
			for k, v := range body {
				if k == "id" {
					continue
				}
				n[k] = v
			}
			n["updatedAt"] = time.Now().UTC().Format(time.RFC3339)
			return cloneMap(n), true
		}
	}
	for _, list := range s.userCustomProviders {
		for _, item := range list {
			if item["id"] == id {
				if v, exists := body["isActive"]; exists {
					if b, ok := v.(bool); ok {
						if b {
							item["isActive"] = 1
						} else {
							item["isActive"] = 0
						}
					} else {
						item["isActive"] = v
					}
				}
				item["updatedAt"] = time.Now().UTC().Format(time.RFC3339)
				return cloneMap(item), true
			}
		}
	}
	return nil, false
}

func (s *mockStore) listUserCustomProviders(userID string) []map[string]any {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return cloneSlice(s.userCustomProviders[userID])
}

func (s *mockStore) attachUserCustomProvider(userID string, body map[string]any) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.nextSeq++
	now := time.Now().UTC().Format(time.RFC3339)
	rawKey := strings.TrimSpace(stringVal(body["apiKey"]))
	keyDisplay := "(No key)"
	if rawKey != "" {
		keyDisplay = maskAPIKey(rawKey)
	}
	providerType := stringOrDefault(body["providerType"], "openai")
	providerName := "OpenAI Compatible"
	switch providerType {
	case "anthropic":
		providerName = "Anthropic"
	case "gemini":
		providerName = "Gemini"
	}
	baseURL := strings.TrimSpace(stringVal(body["baseUrl"]))
	endpointURL := strings.TrimSpace(stringVal(body["endpointUrl"]))
	providerID := strings.TrimSpace(stringVal(body["providerId"]))
	if providerID == "" {
		providerID = baseURL
	}
	name := strings.TrimSpace(stringVal(body["name"]))
	if name == "" {
		name = baseURL
	}
	if name == "" {
		name = providerID
	}
	item := map[string]any{
		"id":           fmt.Sprintf("ucp-%d", s.nextSeq),
		"provider":     providerID,
		"providerName": providerName,
		"providerType": providerType,
		"baseUrl":      baseURL,
		"endpointUrl":  endpointURL,
		"name":         name,
		"keyDisplay":   keyDisplay,
		"isActive":     1,
		"createdAt":    now,
		"updatedAt":    now,
	}
	if ch, ok := body["customHeaders"].(map[string]any); ok {
		item["customHeaders"] = ch
	}
	existing := s.userCustomProviders[userID]
	s.userCustomProviders[userID] = append([]map[string]any{item}, existing...)
	return cloneMap(item)
}

func (s *mockStore) deleteUserCustomProvider(userID, connID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	list := s.userCustomProviders[userID]
	next := make([]map[string]any, 0, len(list))
	for _, item := range list {
		if stringVal(item["id"]) != connID {
			next = append(next, item)
		}
	}
	s.userCustomProviders[userID] = next
}

func (s *mockStore) deleteProviderNode(id string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i, n := range s.providerNodes {
		if n["id"] == id {
			s.providerNodes = append(s.providerNodes[:i], s.providerNodes[i+1:]...)
			return true
		}
	}
	return false
}

func (s *mockStore) setProviderNodeLimits(id string, limits map[string]any) (map[string]any, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, n := range s.providerNodes {
		if n["id"] == id {
			cloned := cloneMap(limits)
			n["limits"] = cloned
			n["updatedAt"] = time.Now().UTC().Format(time.RFC3339)
			return cloneMap(cloned), true
		}
	}
	for _, list := range s.userCustomProviders {
		for _, item := range list {
			if item["id"] == id {
				if v, exists := body["isActive"]; exists {
					if b, ok := v.(bool); ok {
						if b {
							item["isActive"] = 1
						} else {
							item["isActive"] = 0
						}
					} else {
						item["isActive"] = v
					}
				}
				item["updatedAt"] = time.Now().UTC().Format(time.RFC3339)
				return cloneMap(item), true
			}
		}
	}
	return nil, false
}

func (s *mockStore) listUserCustomProviders(userID string) []map[string]any {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return cloneSlice(s.userCustomProviders[userID])
}

func (s *mockStore) attachUserCustomProvider(userID string, body map[string]any) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.nextSeq++
	now := time.Now().UTC().Format(time.RFC3339)
	rawKey := strings.TrimSpace(stringVal(body["apiKey"]))
	keyDisplay := "(No key)"
	if rawKey != "" {
		keyDisplay = maskAPIKey(rawKey)
	}
	providerType := stringOrDefault(body["providerType"], "openai")
	providerName := "OpenAI Compatible"
	switch providerType {
	case "anthropic":
		providerName = "Anthropic"
	case "gemini":
		providerName = "Gemini"
	}
	baseURL := strings.TrimSpace(stringVal(body["baseUrl"]))
	endpointURL := strings.TrimSpace(stringVal(body["endpointUrl"]))
	providerID := strings.TrimSpace(stringVal(body["providerId"]))
	if providerID == "" {
		providerID = baseURL
	}
	name := strings.TrimSpace(stringVal(body["name"]))
	if name == "" {
		name = baseURL
	}
	if name == "" {
		name = providerID
	}
	item := map[string]any{
		"id":           fmt.Sprintf("ucp-%d", s.nextSeq),
		"provider":     providerID,
		"providerName": providerName,
		"providerType": providerType,
		"baseUrl":      baseURL,
		"endpointUrl":  endpointURL,
		"name":         name,
		"keyDisplay":   keyDisplay,
		"isActive":     1,
		"createdAt":    now,
		"updatedAt":    now,
	}
	if ch, ok := body["customHeaders"].(map[string]any); ok {
		item["customHeaders"] = ch
	}
	existing := s.userCustomProviders[userID]
	s.userCustomProviders[userID] = append([]map[string]any{item}, existing...)
	return cloneMap(item)
}

func (s *mockStore) deleteUserCustomProvider(userID, connID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	list := s.userCustomProviders[userID]
	next := make([]map[string]any, 0, len(list))
	for _, item := range list {
		if stringVal(item["id"]) != connID {
			next = append(next, item)
		}
	}
	s.userCustomProviders[userID] = next
}

func (s *mockStore) listCombos() []map[string]any {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return cloneSlice(s.combos)
}

func (s *mockStore) createCombo(body map[string]any) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.nextSeq++
	now := time.Now().UTC().Format(time.RFC3339)
	id := stringOrDefault(body["id"], fmt.Sprintf("combo-%d", s.nextSeq))
	combo := cloneMap(body)
	combo["id"] = id
	combo["kind"] = stringOrDefault(body["kind"], "llm")
	combo["strategy"] = stringOrDefault(body["strategy"], "priority")
	combo["createdAt"] = now
	combo["updatedAt"] = now
	s.combos = append(s.combos, combo)
	return cloneMap(combo)
}

func (s *mockStore) updateCombo(id string, body map[string]any) (map[string]any, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, c := range s.combos {
		if c["id"] == id {
			for k, v := range body {
				if k == "id" {
					continue
				}
				c[k] = v
			}
			c["updatedAt"] = time.Now().UTC().Format(time.RFC3339)
			return cloneMap(c), true
		}
	}
	for _, list := range s.userCustomProviders {
		for _, item := range list {
			if item["id"] == id {
				if v, exists := body["isActive"]; exists {
					if b, ok := v.(bool); ok {
						if b {
							item["isActive"] = 1
						} else {
							item["isActive"] = 0
						}
					} else {
						item["isActive"] = v
					}
				}
				item["updatedAt"] = time.Now().UTC().Format(time.RFC3339)
				return cloneMap(item), true
			}
		}
	}
	return nil, false
}

func (s *mockStore) listUserCustomProviders(userID string) []map[string]any {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return cloneSlice(s.userCustomProviders[userID])
}

func (s *mockStore) attachUserCustomProvider(userID string, body map[string]any) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.nextSeq++
	now := time.Now().UTC().Format(time.RFC3339)
	rawKey := strings.TrimSpace(stringVal(body["apiKey"]))
	keyDisplay := "(No key)"
	if rawKey != "" {
		keyDisplay = maskAPIKey(rawKey)
	}
	providerType := stringOrDefault(body["providerType"], "openai")
	providerName := "OpenAI Compatible"
	switch providerType {
	case "anthropic":
		providerName = "Anthropic"
	case "gemini":
		providerName = "Gemini"
	}
	baseURL := strings.TrimSpace(stringVal(body["baseUrl"]))
	endpointURL := strings.TrimSpace(stringVal(body["endpointUrl"]))
	providerID := strings.TrimSpace(stringVal(body["providerId"]))
	if providerID == "" {
		providerID = baseURL
	}
	name := strings.TrimSpace(stringVal(body["name"]))
	if name == "" {
		name = baseURL
	}
	if name == "" {
		name = providerID
	}
	item := map[string]any{
		"id":           fmt.Sprintf("ucp-%d", s.nextSeq),
		"provider":     providerID,
		"providerName": providerName,
		"providerType": providerType,
		"baseUrl":      baseURL,
		"endpointUrl":  endpointURL,
		"name":         name,
		"keyDisplay":   keyDisplay,
		"isActive":     1,
		"createdAt":    now,
		"updatedAt":    now,
	}
	if ch, ok := body["customHeaders"].(map[string]any); ok {
		item["customHeaders"] = ch
	}
	existing := s.userCustomProviders[userID]
	s.userCustomProviders[userID] = append([]map[string]any{item}, existing...)
	return cloneMap(item)
}

func (s *mockStore) deleteUserCustomProvider(userID, connID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	list := s.userCustomProviders[userID]
	next := make([]map[string]any, 0, len(list))
	for _, item := range list {
		if stringVal(item["id"]) != connID {
			next = append(next, item)
		}
	}
	s.userCustomProviders[userID] = next
}

func (s *mockStore) deleteCombo(id string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i, c := range s.combos {
		if c["id"] == id {
			s.combos = append(s.combos[:i], s.combos[i+1:]...)
			return true
		}
	}
	return false
}

func (s *mockStore) reorderCombos(comboIDs []string) []map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(comboIDs) == 0 {
		return cloneSlice(s.combos)
	}
	byID := make(map[string]map[string]any, len(s.combos))
	for _, c := range s.combos {
		if id, ok := c["id"].(string); ok {
			byID[id] = c
		}
	}
	reordered := make([]map[string]any, 0, len(s.combos))
	seen := make(map[string]bool, len(comboIDs))
	for _, id := range comboIDs {
		if c, ok := byID[id]; ok {
			reordered = append(reordered, c)
			seen[id] = true
		}
	}
	for _, c := range s.combos {
		if id, ok := c["id"].(string); ok && !seen[id] {
			reordered = append(reordered, c)
		}
	}
	s.combos = reordered
	return cloneSlice(s.combos)
}

func mockSettings() map[string]any {
	return map[string]any{
		"appName":                   "CheapRouter",
		"appLogoUrl":                "",
		"requireApiKey":             false,
		"requireLogin":              false,
		"hasPassword":               false,
		"authMode":                  "none",
		"fallbackStrategy":          "fill-first",
		"comboStrategy":             "priority",
		"stickyRoundRobinLimit":     3,
		"comboStickyRoundRobinLimit": 2,
		"forceFallback":             true,
		"enableObservability":       true,
		"rtkEnabled":                true,
		"rtkMode":                   "simple",
		"rtkIntensity":              "standard",
		"rtkMaxLines":               250,
		"rtkMaxChars":               10485760,
		"rtkDeduplicate":            true,
		"rtkCategories": map[string]any{
			"git":     true,
			"build":   true,
			"test":    true,
			"package": true,
			"docker":  true,
			"system":  true,
		},
		"rtkFilters":                map[string]any{},
		"rtkRawRetention":           "never",
		"cavemanEnabled":            true,
		"cavemanMode":               "simple",
		"cavemanLevel":              "lite",
		"cavemanAutoClarity":        true,
		"cavemanLanguage":           "en",
		"cavemanInputMode":          false,
		"cavemanPreserveKeywords":   "",
		"ponytailEnabled":           false,
		"ponytailLevel":             "full",
		"adhdEnabled":               false,
		"adhdLevel":                 "full",
		"systemPromptEnabled":       false,
		"systemPromptPrefix":        "",
		"systemPromptSuffix":        "",
		"headroomUrl":               "http://localhost:8787",
		"headroomEnabled":           true,
		"headroomAutostart":         true,
		"headroomEngine":            "builtin",
		"headroomCodeAware":         false,
		"headroomKompress":          true,
		"headroomTimeoutMs":         3000,
		"semanticCacheEnabled":      true,
		"semanticCacheTTL":          3600,
		"semanticCacheMaxEntries":   1000,
		"claudeCacheTtl":            "5m",
		"autoUpdate":                true,
		"displayCurrency": map[string]any{
			"code":     "USD",
			"showBoth": false,
			"rates": map[string]float64{
				"USD": 1.0,
				"EUR": 0.92,
				"GBP": 0.79,
				"JPY": 152.4,
			},
			"updatedAt": "2026-12-14T00:00:00Z",
		},
	}
}

func mockConnections() []map[string]any {
	return []map[string]any{
		{
			"id":           "conn-openai-1",
			"provider":     "openai",
			"authType":     "apikey",
			"name":         "OpenAI Primary",
			"displayName":  "OpenAI Primary",
			"email":        "ops@finalrouter.local",
			"priority":     1,
			"isActive":     1,
			"data":         "{}",
			"apiKeyMasked": "sk-proj-••••••••••••94a2",
			"testStatus":   "valid",
			"createdAt":    "2026-10-12T08:00:00Z",
			"updatedAt":    "2026-12-14T08:15:00Z",
		},
		{
			"id":           "conn-claude-1",
			"provider":     "claude",
			"authType":     "apikey",
			"name":         "Anthropic Claude",
			"displayName":  "Anthropic Claude",
			"email":        "ops@finalrouter.local",
			"priority":     1,
			"isActive":     1,
			"data":         "{}",
			"apiKeyMasked": "sk-ant-api03-••••••••31f8",
			"testStatus":   "valid",
			"createdAt":    "2026-10-15T10:30:00Z",
			"updatedAt":    "2026-12-14T08:15:00Z",
		},
		{
			"id":           "conn-gemini-1",
			"provider":     "gemini",
			"authType":     "oauth",
			"name":         "Google Gemini Pro",
			"displayName":  "Google Gemini Pro",
			"email":        "workspace@finalrouter.local",
			"priority":     2,
			"isActive":     1,
			"data":         "{}",
			"apiKeyMasked": "AIzaSy••••••••••••7c10",
			"testStatus":   "valid",
			"createdAt":    "2026-11-01T12:00:00Z",
			"updatedAt":    "2026-12-14T07:50:00Z",
		},
		{
			"id":           "conn-deepseek-1",
			"provider":     "deepseek",
			"authType":     "apikey",
			"name":         "DeepSeek API",
			"displayName":  "DeepSeek API",
			"email":        nil,
			"priority":     2,
			"isActive":     1,
			"data":         "{}",
			"apiKeyMasked": "sk-ds-••••••••••••44b9",
			"testStatus":   "valid",
			"createdAt":    "2026-11-18T09:20:00Z",
			"updatedAt":    "2026-12-14T06:40:00Z",
		},
		{
			"id":           "conn-groq-1",
			"provider":     "groq",
			"authType":     "apikey",
			"name":         "Groq LPU Fast",
			"displayName":  "Groq LPU Fast",
			"email":        nil,
			"priority":     3,
			"isActive":     1,
			"data":         "{}",
			"apiKeyMasked": "gsk_••••••••••••••19e0",
			"testStatus":   "valid",
			"createdAt":    "2026-11-22T16:45:00Z",
			"updatedAt":    "2026-12-14T08:00:00Z",
		},
		{
			"id":           "conn-openrouter-1",
			"provider":     "openrouter",
			"authType":     "apikey",
			"name":         "OpenRouter Fallback",
			"displayName":  "OpenRouter Fallback",
			"email":        nil,
			"priority":     4,
			"isActive":     1,
			"data":         "{}",
			"apiKeyMasked": "sk-or-v1-••••••••••88c1",
			"testStatus":   "valid",
			"createdAt":    "2026-12-01T11:10:00Z",
			"updatedAt":    "2026-12-14T05:30:00Z",
		},
		{
			"id":           "conn-elevenlabs-1",
			"provider":     "elevenlabs",
			"authType":     "apikey",
			"name":         "ElevenLabs Voice Studio",
			"displayName":  "ElevenLabs Voice Studio",
			"email":        "media@finalrouter.local",
			"priority":     1,
			"isActive":     1,
			"data":         "{}",
			"apiKeyMasked": "sk_el_••••••••••••72a4",
			"testStatus":   "valid",
			"createdAt":    "2026-12-03T14:00:00Z",
			"updatedAt":    "2026-12-14T07:10:00Z",
		},
		{
			"id":           "conn-kokoro-tts-1",
			"provider":     "kokoro-tts",
			"authType":     "apikey",
			"name":         "Kokoro TTS Local",
			"displayName":  "Kokoro TTS Local",
			"email":        nil,
			"priority":     1,
			"isActive":     1,
			"data":         "{}",
			"apiKeyMasked": "local-no-key",
			"testStatus":   "valid",
			"createdAt":    "2026-12-05T09:00:00Z",
			"updatedAt":    "2026-12-14T07:15:00Z",
		},
		{
			"id":           "conn-100m-1",
			"provider":     "openai-compatible-chat-a5c55097-f2a5-4a11-9501-07d58d674ed3",
			"authType":     "apikey",
			"name":         "100m Primary",
			"displayName":  "100m Primary",
			"email":        nil,
			"priority":     1,
			"isActive":     1,
			"data":         "{}",
			"apiKey":       "hms-1HnO6elmqMqx8kVWpbzSpPt3HHgxLya1ApNKNKlvcA4",
			"apiKeyMasked": "hms-1HnO••••••••vcA4",
			"testStatus":   "ok",
			"createdAt":    "2026-12-06T10:00:00Z",
			"updatedAt":    "2026-12-14T08:00:00Z",
		},
		{
			"id":           "conn-subq-1",
			"provider":     "openai-compatible-chat-4cc16a13-184a-4c11-9b25-68f8010df352",
			"authType":     "apikey",
			"name":         "subQ Primary",
			"displayName":  "subQ Primary",
			"email":        nil,
			"priority":     1,
			"isActive":     1,
			"data":         "{}",
			"apiKey":       "sk-proj-hOoukX0h7Ui6rwFxX95kbHOQBvUPft8O",
			"apiKeyMasked": "sk-proj-••••••••ft8O",
			"testStatus":   "ok",
			"createdAt":    "2026-12-06T10:05:00Z",
			"updatedAt":    "2026-12-14T08:00:00Z",
		},
		{
			"id":           "conn-howtofix-1",
			"provider":     "openai-compatible-chat-dc87738a-006d-4e09-85a0-e4624ffcff1d",
			"authType":     "apikey",
			"name":         "howtofix Primary",
			"displayName":  "howtofix Primary",
			"email":        nil,
			"priority":     1,
			"isActive":     1,
			"data":         "{}",
			"apiKey":       "sk-yzCyPeGTcTFuCfGBeYPqaFu7AvUYsLfVVbr2eOIWRn2csuY4",
			"apiKeyMasked": "sk-yzCyP••••••••suY4",
			"testStatus":   "ok",
			"createdAt":    "2026-12-06T10:10:00Z",
			"updatedAt":    "2026-12-14T08:00:00Z",
		},
		{
			"id":           "conn-hinoki-1",
			"provider":     "openai-compatible-chat-632ab1f0-d6ab-47f5-99fb-86c38193a13b",
			"authType":     "apikey",
			"name":         "hinoki Primary",
			"displayName":  "hinoki Primary",
			"email":        nil,
			"priority":     1,
			"isActive":     1,
			"data":         "{}",
			"apiKey":       "hnk_f831c3dce1b1483ae52f6966b9964905a08aec495180001953b3d2cd56fae190",
			"apiKeyMasked": "hnk_f831••••••••e190",
			"testStatus":   "ok",
			"createdAt":    "2026-12-06T10:15:00Z",
			"updatedAt":    "2026-12-14T08:00:00Z",
		},
		{
			"id":           "conn-keyoapi-1",
			"provider":     "openai-compatible-chat-e0520750-ed96-4182-8604-b70bcbdcddae",
			"authType":     "apikey",
			"name":         "keyoapi Primary",
			"displayName":  "keyoapi Primary",
			"email":        nil,
			"priority":     1,
			"isActive":     1,
			"data":         "{}",
			"apiKey":       "sk-OWmviO2c1m8N0XuUs57cVAn5VuQkcnBQBOMc1PyJ3t5PzeOF",
			"apiKeyMasked": "sk-OWmvi••••••••zeOF",
			"testStatus":   "ok",
			"createdAt":    "2026-12-06T10:20:00Z",
			"updatedAt":    "2026-12-14T08:00:00Z",
		},
		{
			"id":           "conn-pollinations-1",
			"provider":     "openai-compatible-chat-pollinations",
			"authType":     "apikey",
			"name":         "Pollinations AI Primary",
			"displayName":  "Pollinations AI Primary",
			"email":        nil,
			"priority":     1,
			"isActive":     1,
			"data":         "{}",
			"apiKey":       "public",
			"apiKeyMasked": "public",
			"testStatus":   "ok",
			"createdAt":    "2026-12-06T10:25:00Z",
			"updatedAt":    "2026-12-14T08:00:00Z",
		},
	}
}

func mockProviderNodes() []map[string]any {
	return []map[string]any{
		{
			"id":          "node-vllm-local",
			"name":        "Local vLLM Cluster",
			"prefix":      "local-vllm",
			"apiType":     "openai",
			"baseUrl":     "http://127.0.0.1:8000/v1",
			"isActive":    1,
			"createdAt":   "2026-11-20T10:00:00Z",
			"updatedAt":   "2026-12-14T08:00:00Z",
		},
		{
			"id":        "openai-compatible-chat-a5c55097-f2a5-4a11-9501-07d58d674ed3",
			"name":      "100m",
			"type":      "openai-compatible",
			"prefix":    "100m",
			"apiType":   "chat",
			"baseUrl":   "https://100milionseek.top/v1",
			"chatPath":  "/chat/completions",
			"apiKey":    "hms-1HnO6elmqMqx8kVWpbzSpPt3HHgxLya1ApNKNKlvcA4",
			"modelIds":  []string{"deepseek-v4.1-flash-free", "jev-1.13-free"},
			"isActive":  1,
			"createdAt": "2026-12-06T10:00:00Z",
			"updatedAt": "2026-12-14T08:00:00Z",
		},
		{
			"id":        "openai-compatible-chat-4cc16a13-184a-4c11-9b25-68f8010df352",
			"name":      "subQ",
			"type":      "openai-compatible",
			"prefix":    "subq",
			"apiType":   "chat",
			"baseUrl":   "https://api.subq.ai/v1",
			"chatPath":  "/chat/completions",
			"apiKey":    "sk-proj-hOoukX0h7Ui6rwFxX95kbHOQBvUPft8O",
			"modelIds":  []string{"deepseek-v4.1-flash-free", "jev-1.13-free", "subq-savant-1.4", "subq-savant-latest", "subq-snap-1.1", "subq-snap-1.2", "subq-snap-latest", "subq-snap-1.3", "subq-snap-preview"},
			"isActive":  1,
			"createdAt": "2026-12-06T10:05:00Z",
			"updatedAt": "2026-12-14T08:00:00Z",
		},
		{
			"id":        "openai-compatible-chat-dc87738a-006d-4e09-85a0-e4624ffcff1d",
			"name":      "howtofix",
			"type":      "openai-compatible",
			"prefix":    "howtofix",
			"apiType":   "chat",
			"baseUrl":   "https://api.howtofix.id/v1",
			"chatPath":  "/chat/completions",
			"apiKey":    "sk-yzCyPeGTcTFuCfGBeYPqaFu7AvUYsLfVVbr2eOIWRn2csuY4",
			"modelIds":  []string{"grok-4.6", "deepseek-v4-flash-0731", "grok-4.6-liberated", "grok-4.5", "glm-5.3-flash", "grok-4.5-liberated", "grok-4.7", "deepseek-v4.1-flash-1017", "grok-4.7-liberated"},
			"isActive":  1,
			"createdAt": "2026-12-06T10:10:00Z",
			"updatedAt": "2026-12-14T08:00:00Z",
		},
		{
			"id":        "openai-compatible-chat-632ab1f0-d6ab-47f5-99fb-86c38193a13b",
			"name":      "hinoki",
			"type":      "openai-compatible",
			"prefix":    "hinoki",
			"apiType":   "chat",
			"baseUrl":   "https://inference.hinoki.security/v1",
			"chatPath":  "/chat/completions",
			"apiKey":    "hnk_f831c3dce1b1483ae52f6966b9964905a08aec495180001953b3d2cd56fae190",
			"modelIds":  []string{"hinoki-offensive"},
			"isActive":  1,
			"createdAt": "2026-12-06T10:15:00Z",
			"updatedAt": "2026-12-14T08:00:00Z",
		},
		{
			"id":        "openai-compatible-chat-e0520750-ed96-4182-8604-b70bcbdcddae",
			"name":      "keyoapi",
			"type":      "openai-compatible",
			"prefix":    "keyoapi",
			"apiType":   "chat",
			"baseUrl":   "https://www.keyoapi.xyz/v1",
			"chatPath":  "/chat/completions",
			"apiKey":    "sk-OWmviO2c1m8N0XuUs57cVAn5VuQkcnBQBOMc1PyJ3t5PzeOF",
			"isActive":  1,
			"createdAt": "2026-12-06T10:20:00Z",
			"updatedAt": "2026-12-14T08:00:00Z",
		},
		{
			"id":        "openai-compatible-chat-pollinations",
			"name":      "Pollinations AI",
			"type":      "openai-compatible",
			"prefix":    "pollinations",
			"apiType":   "openai-compatible",
			"baseUrl":   "https://gen.pollinations.ai/v1",
			"chatPath":  "/chat/completions",
			"apiKey":    "public",
			"isActive":  1,
			"createdAt": "2026-12-06T10:25:00Z",
			"updatedAt": "2026-12-14T08:00:00Z",
		},
	}
}

func mockCombos() []map[string]any {
	return []map[string]any{
		{
			"id":        "combo-smart-coding",
			"name":      "smart-coding-combo",
			"kind":      "chat",
			"models":    `["anthropic/claude-sonnet-4-20250514","openai/gpt-4o","deepseek/deepseek-chat"]`,
			"strategy":  "priority",
			"createdAt": "2026-11-01T09:00:00Z",
			"updatedAt": "2026-12-14T08:00:00Z",
		},
		{
			"id":        "combo-fast-cheap",
			"name":      "fast-cheap-combo",
			"kind":      "chat",
			"models":    `["groq/llama-3.3-70b-versatile","openai/gpt-4o-mini","deepseek/deepseek-chat"]`,
			"strategy":  "round-robin",
			"createdAt": "2026-11-10T11:30:00Z",
			"updatedAt": "2026-12-14T07:20:00Z",
		},
		{
			"id":        "combo-reasoning",
			"name":      "deep-reasoning-combo",
			"kind":      "chat",
			"models":    `["deepseek/deepseek-reasoner","openai/o3-mini","gemini/gemini-2.5-pro"]`,
			"strategy":  "priority",
			"createdAt": "2026-12-01T14:00:00Z",
			"updatedAt": "2026-12-14T06:45:00Z",
		},
	}
}

func mockAPIKeys() []map[string]any {
	return []map[string]any{
		{
			"id":                   "key-prod-1",
			"key":                  "",
			"keyDisplay":           "sk-9r-••••••••••••a1f4",
			"name":                 "Production Gateway",
			"machineId":            "srv-prod-01",
			"isActive":             1,
			"rateLimitRpm":         120,
			"rateLimitTpm":         250000,
			"rateLimitConcurrency": 16,
			"tokenQuota":           10000000,
			"usedTokens":           2480100,
			"usedCount":            1842,
			"planId":               "plan-pro",
			"budgetPeriod":         "monthly",
			"limitMicros":          50000000,
			"alertPct":             80,
			"hardCutoff":           false,
			"lastUsedAt":           "2026-12-14T09:58:00Z",
			"createdAt":            "2026-10-20T08:00:00Z",
		},
		{
			"id":                   "key-cli-2",
			"key":                  "",
			"keyDisplay":           "sk-9r-••••••••••••c8b2",
			"name":                 "Claude Code / CLI",
			"machineId":            "dev-workstation",
			"isActive":             1,
			"rateLimitRpm":         60,
			"rateLimitTpm":         100000,
			"rateLimitConcurrency": 8,
			"tokenQuota":           5000000,
			"usedTokens":           912400,
			"usedCount":            614,
			"planId":               "plan-starter",
			"budgetPeriod":         "monthly",
			"limitMicros":          20000000,
			"alertPct":             90,
			"hardCutoff":           false,
			"lastUsedAt":           "2026-12-14T09:42:00Z",
			"createdAt":            "2026-11-05T14:15:00Z",
		},
	}
}

func mockPlans() []map[string]any {
	return []map[string]any{
		{
			"id":               "plan-starter",
			"name":             "Starter",
			"description":      "Standard developer quota with soft budget alerts",
			"limitMicros":      20000000,
			"limitTokens":      5000000,
			"rpmLimit":         60,
			"tpmLimit":         100000,
			"concurrencyLimit": 8,
			"period":           "monthly",
			"alertPct":         90,
			"hardCutoff":       false,
			"allowedModels":    []string{},
			"createdAt":        "2026-10-01T00:00:00Z",
			"updatedAt":        "2026-12-01T00:00:00Z",
		},
		{
			"id":               "plan-pro",
			"name":             "Pro",
			"description":      "High-throughput production tier",
			"limitMicros":      50000000,
			"limitTokens":      10000000,
			"rpmLimit":         120,
			"tpmLimit":         250000,
			"concurrencyLimit": 16,
			"period":           "monthly",
			"alertPct":         80,
			"hardCutoff":       false,
			"allowedModels":    []string{},
			"createdAt":        "2026-10-01T00:00:00Z",
			"updatedAt":        "2026-12-01T00:00:00Z",
		},
	}
}

func mockModelMeta() map[string]any {
	return map[string]any{
		"openai/gpt-4o": map[string]any{
			"contextWindow": 128000,
			"maxOutput":     16384,
			"inputPrice":    2.5,
			"outputPrice":   10.0,
		},
		"anthropic/claude-sonnet-4-20250514": map[string]any{
			"contextWindow": 200000,
			"maxOutput":     64000,
			"inputPrice":    3.0,
			"outputPrice":   15.0,
		},
		"gemini/gemini-2.5-pro": map[string]any{
			"contextWindow": 1048576,
			"maxOutput":     65536,
			"inputPrice":    1.25,
			"outputPrice":   10.0,
		},
		"deepseek/deepseek-chat": map[string]any{
			"contextWindow": 128000,
			"maxOutput":     8192,
			"inputPrice":    0.27,
			"outputPrice":   1.1,
		},
		"groq/llama-3.3-70b-versatile": map[string]any{
			"contextWindow": 131072,
			"maxOutput":     32768,
			"inputPrice":    0.59,
			"outputPrice":   0.79,
		},
	}
}

func mockUsageStats() map[string]any {
	return map[string]any{
		"totalRequests":         2456,
		"totalPromptTokens":     1842000,
		"totalCompletionTokens": 638100,
		"totalCachedTokens":     412500,
		"totalCost":             14.82,
		"totalErrors":           12,
		"successRate":           99.51,
		"pending":               0,
		"byProvider": map[string]any{
			"anthropic": map[string]any{"requests": 910, "promptTokens": 780000, "completionTokens": 290000, "cachedTokens": 210000, "cost": 6.45, "errors": 3},
			"openai":    map[string]any{"requests": 740, "promptTokens": 560000, "completionTokens": 182000, "cachedTokens": 115000, "cost": 4.92, "errors": 4},
			"gemini":    map[string]any{"requests": 380, "promptTokens": 260000, "completionTokens": 84000, "cachedTokens": 45000, "cost": 1.85, "errors": 2},
			"deepseek":  map[string]any{"requests": 286, "promptTokens": 162000, "completionTokens": 56100, "cachedTokens": 42500, "cost": 1.12, "errors": 2},
			"groq":      map[string]any{"requests": 140, "promptTokens": 80000, "completionTokens": 26000, "cachedTokens": 0, "cost": 0.48, "errors": 1},
		},
		"byModel": map[string]any{
			"anthropic/claude-sonnet-4-20250514": map[string]any{"requests": 910, "promptTokens": 780000, "completionTokens": 290000, "cost": 6.45},
			"openai/gpt-4o":                      map[string]any{"requests": 520, "promptTokens": 440000, "completionTokens": 142000, "cost": 4.35},
			"openai/gpt-4o-mini":                 map[string]any{"requests": 220, "promptTokens": 120000, "completionTokens": 40000, "cost": 0.57},
			"gemini/gemini-2.5-pro":              map[string]any{"requests": 380, "promptTokens": 260000, "completionTokens": 84000, "cost": 1.85},
			"deepseek/deepseek-chat":             map[string]any{"requests": 286, "promptTokens": 162000, "completionTokens": 56100, "cost": 1.12},
			"groq/llama-3.3-70b-versatile":       map[string]any{"requests": 140, "promptTokens": 80000, "completionTokens": 26000, "cost": 0.48},
		},
		"activeRequests": []any{},
		"recentRequests": mockRequestDetails(),
	}
}

func mockUsageChart() []map[string]any {
	return []map[string]any{
		{"label": "Dec 8", "tokens": 284000, "cost": 1.62, "byModel": map[string]int{"claude": 120000, "gpt": 98000, "gemini": 66000}},
		{"label": "Dec 9", "tokens": 342000, "cost": 1.98, "byModel": map[string]int{"claude": 145000, "gpt": 112000, "gemini": 85000}},
		{"label": "Dec 10", "tokens": 318000, "cost": 1.84, "byModel": map[string]int{"claude": 132000, "gpt": 108000, "gemini": 78000}},
		{"label": "Dec 11", "tokens": 412000, "cost": 2.41, "byModel": map[string]int{"claude": 184000, "gpt": 138000, "gemini": 90000}},
		{"label": "Dec 12", "tokens": 389000, "cost": 2.26, "byModel": map[string]int{"claude": 168000, "gpt": 131000, "gemini": 90000}},
		{"label": "Dec 13", "tokens": 356000, "cost": 2.15, "byModel": map[string]int{"claude": 152000, "gpt": 122000, "gemini": 82000}},
		{"label": "Dec 14", "tokens": 379100, "cost": 2.56, "byModel": map[string]int{"claude": 169000, "gpt": 128000, "gemini": 82100}},
	}
}

func mockUsageDashboard() map[string]any {
	return map[string]any{
		"daily": []map[string]any{
			{"date": "2026-12-08", "requests": 310, "tokens": 284000, "cost": 1.62},
			{"date": "2026-12-09", "requests": 358, "tokens": 342000, "cost": 1.98},
			{"date": "2026-12-10", "requests": 334, "tokens": 318000, "cost": 1.84},
			{"date": "2026-12-11", "requests": 420, "tokens": 412000, "cost": 2.41},
			{"date": "2026-12-12", "requests": 392, "tokens": 389000, "cost": 2.26},
			{"date": "2026-12-13", "requests": 312, "tokens": 356000, "cost": 2.15},
			{"date": "2026-12-14", "requests": 330, "tokens": 379100, "cost": 2.56},
		},
		"nodes": []map[string]any{
			{
				"name":             "Anthropic Claude",
				"provider":         "anthropic",
				"requests":         910,
				"errors":           3,
				"successRate":      99.67,
				"avgLatencyMs":     840,
				"avgTtftMs":        310,
				"avgSpeed":         72.4,
				"hasPerfData":      true,
				"score":            98,
				"promptTokens":     780000,
				"completionTokens": 290000,
				"cost":             6.45,
				"lastUsed":         "2026-12-14T09:55:00Z",
			},
			{
				"name":             "OpenAI Primary",
				"provider":         "openai",
				"requests":         740,
				"errors":           4,
				"successRate":      99.46,
				"avgLatencyMs":     690,
				"avgTtftMs":        240,
				"avgSpeed":         86.1,
				"hasPerfData":      true,
				"score":            97,
				"promptTokens":     560000,
				"completionTokens": 182000,
				"cost":             4.92,
				"lastUsed":         "2026-12-14T09:58:00Z",
			},
		},
		"models": []map[string]any{
			{
				"model":            "claude-sonnet-4-20250514",
				"provider":         "anthropic",
				"requests":         910,
				"errors":           3,
				"successRate":      99.67,
				"avgLatencyMs":     840,
				"avgTtftMs":        310,
				"avgSpeed":         72.4,
				"hasPerfData":      true,
				"score":            98,
				"promptTokens":     780000,
				"completionTokens": 290000,
				"cost":             6.45,
				"lastUsed":         "2026-12-14T09:55:00Z",
			},
			{
				"model":            "gpt-4o",
				"provider":         "openai",
				"requests":         520,
				"errors":           2,
				"successRate":      99.62,
				"avgLatencyMs":     710,
				"avgTtftMs":        250,
				"avgSpeed":         84.5,
				"hasPerfData":      true,
				"score":            97,
				"promptTokens":     440000,
				"completionTokens": 142000,
				"cost":             4.35,
				"lastUsed":         "2026-12-14T09:58:00Z",
			},
		},
		"lifetime": map[string]any{
			"totalRequests": 18450,
			"totalTokens":   19240000,
			"peakTokens":    842000,
			"peakDate":      "2026-12-11",
			"currentStreak": 14,
			"longestStreak": 21,
			"topModel": map[string]any{
				"model":    "claude-sonnet-4-20250514",
				"provider": "anthropic",
				"tokens":   8420000,
			},
			"cacheHitRate": 24.8,
			"successRate":  99.4,
		},
	}
}

func mockUsageByAPIKey() map[string]any {
	return map[string]any{
		"period": "7d",
		"keys": []map[string]any{
			{
				"id":               "key-prod-1",
				"name":             "Production Gateway",
				"key":              "sk-9r-****a1f4",
				"keyDisplay":       "sk-9r-••••••••••••a1f4",
				"active":           true,
				"requests":         1842,
				"errors":           8,
				"promptTokens":     1340000,
				"completionTokens": 462000,
				"cachedTokens":     310000,
				"cost":             11.24,
				"lastUsed":         "2026-12-14T09:58:00Z",
			},
			{
				"id":               "key-cli-2",
				"name":             "Claude Code / CLI",
				"key":              "sk-9r-****c8b2",
				"keyDisplay":       "sk-9r-••••••••••••c8b2",
				"active":           true,
				"requests":         614,
				"errors":           4,
				"promptTokens":     502000,
				"completionTokens": 176100,
				"cachedTokens":     102500,
				"cost":             3.58,
				"lastUsed":         "2026-12-14T09:42:00Z",
			},
		},
		"totals": map[string]any{
			"requests":         2456,
			"errors":           12,
			"promptTokens":     1842000,
			"completionTokens": 638100,
			"cachedTokens":     412500,
			"cost":             14.82,
		},
	}
}

func mockRequestDetails() []map[string]any {
	return []map[string]any{
		{
			"id":               "req-1001",
			"timestamp":        "2026-12-14T09:58:12Z",
			"provider":         "anthropic",
			"model":            "claude-sonnet-4-20250514",
			"connectionName":   "Anthropic Claude",
			"apiKeyName":       "Production Gateway",
			"status":           200,
			"latencyMs":        780,
			"ttftMs":           290,
			"promptTokens":     1420,
			"completionTokens": 486,
			"cachedTokens":     640,
			"cost":             0.0115,
		},
		{
			"id":               "req-1002",
			"timestamp":        "2026-12-14T09:54:03Z",
			"provider":         "openai",
			"model":            "gpt-4o",
			"connectionName":   "OpenAI Primary",
			"apiKeyName":       "Production Gateway",
			"status":           200,
			"latencyMs":        645,
			"ttftMs":           215,
			"promptTokens":     980,
			"completionTokens": 312,
			"cachedTokens":     0,
			"cost":             0.0056,
		},
		{
			"id":               "req-1003",
			"timestamp":        "2026-12-14T09:49:41Z",
			"provider":         "deepseek",
			"model":            "deepseek-chat",
			"connectionName":   "DeepSeek API",
			"apiKeyName":       "Claude Code / CLI",
			"status":           200,
			"latencyMs":        920,
			"ttftMs":           340,
			"promptTokens":     2150,
			"completionTokens": 840,
			"cachedTokens":     1024,
			"cost":             0.0014,
		},
		{
			"id":               "req-1004",
			"timestamp":        "2026-12-14T09:42:19Z",
			"provider":         "groq",
			"model":            "llama-3.3-70b-versatile",
			"connectionName":   "Groq LPU Fast",
			"apiKeyName":       "Claude Code / CLI",
			"status":           200,
			"latencyMs":        210,
			"ttftMs":           75,
			"promptTokens":     640,
			"completionTokens": 290,
			"cachedTokens":     0,
			"cost":             0.0006,
		},
		{
			"id":               "req-1005",
			"timestamp":        "2026-12-14T09:35:50Z",
			"provider":         "gemini",
			"model":            "gemini-2.5-pro",
			"connectionName":   "Google Gemini Pro",
			"apiKeyName":       "Production Gateway",
			"status":           200,
			"latencyMs":        1040,
			"ttftMs":           380,
			"promptTokens":     3400,
			"completionTokens": 610,
			"cachedTokens":     1200,
			"cost":             0.0103,
		},
	}
}

func mockRequestDetailByID(id string) map[string]any {
	return map[string]any{
		"id":               id,
		"timestamp":        "2026-12-14T09:58:12Z",
		"provider":         "anthropic",
		"model":            "claude-sonnet-4-20250514",
		"connectionName":   "Anthropic Claude",
		"apiKeyName":       "Production Gateway",
		"status":           200,
		"latencyMs":        780,
		"ttftMs":           290,
		"promptTokens":     1420,
		"completionTokens": 486,
		"cachedTokens":     640,
		"cost":             0.0115,
		"requestBody": map[string]any{
			"model": "claude-sonnet-4-20250514",
			"messages": []map[string]any{
				{"role": "user", "content": "Summarize the routing rules for smart-coding-combo."},
			},
		},
		"responseBody": map[string]any{
			"id":    "msg_demo_1001",
			"model": "claude-sonnet-4-20250514",
			"choices": []map[string]any{
				{
					"message": map[string]any{
						"role":    "assistant",
						"content": "smart-coding-combo routes requests by priority across Claude Sonnet 4, GPT-4o, and DeepSeek Chat.",
					},
				},
			},
		},
	}
}

func mockProxyPools() []map[string]any {
	return []map[string]any{
		{
			"id":           "pool-us-east",
			"name":         "US-East Residential",
			"type":         "http",
			"proxyUrl":     "http://us-east.residential.local:8080",
			"isActive":     true,
			"testStatus":   "ok",
			"latencyMs":    42,
			"latency":      42,
			"exitIp":       "198.51.100.14",
			"lastTestedAt": "2026-12-01T10:00:00Z",
			"createdAt":    "2026-11-01T00:00:00Z",
		},
		{
			"id":           "pool-eu-central",
			"name":         "EU-Central SOCKS5",
			"type":         "socks5",
			"proxyUrl":     "socks5://10.0.12.4:1080",
			"isActive":     true,
			"testStatus":   "ok",
			"latencyMs":    68,
			"latency":      68,
			"exitIp":       "203.0.113.55",
			"lastTestedAt": "2026-12-01T10:05:00Z",
			"createdAt":    "2026-11-15T00:00:00Z",
		},
		{
			"id":           "pool-ap-south",
			"name":         "AP-South Worker Relay",
			"type":         "http",
			"proxyUrl":     "https://proxy-ap.example.workers.dev",
			"isActive":     false,
			"testStatus":   "untested",
			"latencyMs":    0,
			"latency":      0,
			"exitIp":       "",
			"lastTestedAt": nil,
			"createdAt":    "2026-11-20T00:00:00Z",
		},
	}
}

func mockCliToolStatuses() map[string]map[string]any {
	return map[string]map[string]any{
		"claude":       {"installed": true, "version": "1.0.24", "hasCheapRouter": true},
		"codex":        {"installed": true, "version": "0.1.9", "hasCheapRouter": true},
		"opencode":     {"installed": false, "version": nil, "hasCheapRouter": false},
		"droid":        {"installed": true, "version": "0.5.1", "hasCheapRouter": false},
		"openclaw":     {"installed": true, "version": "0.3.0", "hasCheapRouter": false},
		"hermes":       {"installed": true, "version": "0.4.2", "hasCheapRouter": true},
		"cowork":       {"installed": false, "version": nil, "hasCheapRouter": false},
		"copilot":      {"installed": true, "version": "1.280.0", "hasCheapRouter": false},
		"cline":        {"installed": true, "version": "3.8.0", "hasCheapRouter": false},
		"kilo":         {"installed": true, "version": "4.12.0", "hasCheapRouter": false},
		"deepseek-tui": {"installed": true, "version": "0.2.3", "hasCheapRouter": false},
		"jcode":        {"installed": false, "version": nil, "hasCheapRouter": false},
		"grok-build":   {"installed": false, "version": nil, "hasCheapRouter": false},
		"devin":        {"installed": false, "version": nil, "hasCheapRouter": false},
		"pi":           {"installed": true, "version": "0.8.4", "hasCheapRouter": true},
		"omp":          {"installed": true, "version": "0.6.0", "hasCheapRouter": false},
		"crush":        {"installed": true, "version": "0.9.1", "hasCheapRouter": false},
		"forge":        {"installed": false, "version": nil, "hasCheapRouter": false},
		"smelt":        {"installed": false, "version": nil, "hasCheapRouter": false},
		"codewhale":    {"installed": false, "version": nil, "hasCheapRouter": false},
	}
}

func defaultCliToolSpec(tool string) ([]map[string]any, []map[string]any) {
	path := fmt.Sprintf("~/.%s/config.json", tool)
	format := "json"
	purpose := fmt.Sprintf("%s provider and routing configuration", tool)
	keyPath := []string{"baseUrl"}

	switch tool {
	case "claude":
		path = "~/.claude/settings.json"
		purpose = "Claude Code environment and API settings"
		keyPath = []string{"env", "ANTHROPIC_BASE_URL"}
	case "codex":
		path = "~/.codex/config.toml"
		format = "toml"
		purpose = "Codex CLI provider and model configuration"
		keyPath = []string{"model_providers", "cheaprouter", "base_url"}
	case "opencode":
		path = "~/.config/opencode/opencode.json"
		purpose = "OpenCode provider configuration"
		keyPath = []string{"provider", "cheaprouter", "options", "baseURL"}
	case "droid":
		path = "~/.factory/config.json"
		purpose = "Factory Droid custom model configuration"
		keyPath = []string{"custom_models", "0", "base_url"}
	case "hermes":
		path = "~/.hermes/config.yaml"
		format = "yaml"
		purpose = "Hermes agent profile configuration"
		keyPath = []string{"model", "base_url"}
	case "pi":
		path = "~/.pi/agent/models.json"
		purpose = "Pi coding agent models configuration"
		keyPath = []string{"providers", "cheaprouter", "baseUrl"}
	case "omp":
		path = "~/.omp/agent/models.json"
		purpose = "OMP coding agent models configuration"
		keyPath = []string{"providers", "cheaprouter", "baseUrl"}
	case "crush":
		path = "~/.config/crush/crush.json"
		purpose = "Crush CLI provider settings"
		keyPath = []string{"providers", "cheaprouter", "base_url"}
	case "cline", "kilo", "copilot":
		path = fmt.Sprintf("~/.vscode/extensions/%s/settings.json", tool)
		purpose = fmt.Sprintf("%s IDE extension API settings", tool)
	}

	files := []map[string]any{
		{
			"path":    path,
			"format":  format,
			"purpose": purpose,
		},
	}
	plan := []map[string]any{
		{
			"path":    path,
			"purpose": purpose,
			"edits": []map[string]any{
				{"keyPath": keyPath},
			},
		},
	}
	return files, plan
}

func mockCliToolConfigs(statuses map[string]map[string]any) map[string]map[string]any {
	configs := make(map[string]map[string]any, len(statuses))
	for tool, st := range statuses {
		installed, _ := st["installed"].(bool)
		hasCheapRouter, _ := st["hasCheapRouter"].(bool)
		files, plan := defaultCliToolSpec(tool)
		var currentConfig any
		if hasCheapRouter {
			currentConfig = map[string]any{
				"baseUrl":   "http://localhost:20130/v1",
				"apiKey":    "sk-demo-cheaprouter-001",
				"hasApiKey": true,
				"model":     "smart-coding-combo",
			}
		}
		configs[tool] = map[string]any{
			"tool":           tool,
			"installed":      installed,
			"hasCheapRouter": hasCheapRouter,
			"files":          files,
			"plan":           plan,
			"currentConfig":  currentConfig,
		}
	}
	return configs
}

func mockHermesSettings() map[string]map[string]any {
	return map[string]map[string]any{
		"default": {
			"installed":      true,
			"hasCheapRouter": true,
			"configPath":     "~/.hermes/config.yaml",
			"profile": map[string]any{
				"name":      "default",
				"dir":       "~/.hermes",
				"isDefault": true,
			},
			"settings": map[string]any{
				"model": map[string]any{
					"default":  "smart-coding-combo",
					"provider": "openai",
					"base_url": "http://localhost:20130/v1",
					"api_key":  "sk-demo-cheaprouter-001",
				},
				"delegation": map[string]any{
					"model":    "fast-general-combo",
					"provider": "openai",
					"base_url": "http://localhost:20130/v1",
				},
				"auxiliary": map[string]any{},
			},
		},
		"coding": {
			"installed":      true,
			"hasCheapRouter": true,
			"configPath":     "~/.hermes/profiles/coding/config.yaml",
			"profile": map[string]any{
				"name":      "coding",
				"dir":       "~/.hermes/profiles/coding",
				"isDefault": false,
			},
			"settings": map[string]any{
				"model": map[string]any{
					"default":  "anthropic/claude-sonnet-4",
					"provider": "openai",
					"base_url": "http://localhost:20130/v1",
					"api_key":  "sk-demo-cheaprouter-001",
				},
				"delegation": map[string]any{
					"model":    "smart-coding-combo",
					"provider": "openai",
					"base_url": "http://localhost:20130/v1",
				},
				"auxiliary": map[string]any{},
			},
		},
		"research": {
			"installed":      true,
			"hasCheapRouter": false,
			"configPath":     "~/.hermes/profiles/research/config.yaml",
			"profile": map[string]any{
				"name":      "research",
				"dir":       "~/.hermes/profiles/research",
				"isDefault": false,
			},
			"settings": nil,
		},
	}
}

func mockUsers() []map[string]any {
	return []map[string]any{
		{
			"id":                    "usr-1",
			"email":                 "acme.dev",
			"name":                  "Acme App",
			"planTier":              "pro",
			"planActivatedAt":       "2026-12-01T00:00:00Z",
			"planExpiresAt":         "2027-01-01T00:00:00Z",
			"tokenBudget":           8000000,
			"tokensUsed":            3120000,
			"rpmLimit":              120,
			"isBanned":              false,
			"subdomain":             "https://api.acme.dev/v1",
			"keysCount":             2,
			"activeKeysCount":       2,
			"inactiveKeysCount":     0,
			"customProviderKeysCount": 1,
			"createdAt":             "2026-10-12T00:00:00Z",
			"updatedAt":             "2026-12-14T08:00:00Z",
		},
		{
			"id":                    "usr-2",
			"email":                 "shopportal.io",
			"name":                  "Shop Portal",
			"planTier":              "starter",
			"planActivatedAt":       "2026-11-15T00:00:00Z",
			"planExpiresAt":         "2026-12-15T00:00:00Z",
			"tokenBudget":           4000000,
			"tokensUsed":            1240500,
			"rpmLimit":              60,
			"isBanned":              false,
			"subdomain":             "https://api.shopportal.io/v1",
			"keysCount":             1,
			"activeKeysCount":       1,
			"inactiveKeysCount":     0,
			"customProviderKeysCount": 0,
			"createdAt":             "2026-11-03T00:00:00Z",
			"updatedAt":             "2026-12-13T18:20:00Z",
		},
		{
			"id":                    "usr-3",
			"email":                 "cibot.dev",
			"name":                  "CI Review Bot",
			"planTier":              "starter",
			"planActivatedAt":       "2026-11-20T00:00:00Z",
			"planExpiresAt":         "2026-12-20T00:00:00Z",
			"tokenBudget":           3000000,
			"tokensUsed":            460000,
			"rpmLimit":              30,
			"isBanned":              false,
			"subdomain":             "https://api.cibot.dev/v1",
			"keysCount":             1,
			"activeKeysCount":       1,
			"inactiveKeysCount":     0,
			"customProviderKeysCount": 0,
			"createdAt":             "2026-11-20T00:00:00Z",
			"updatedAt":             "2026-12-14T04:10:00Z",
		},
	}
}

func (s *mockStore) getUsersAndStats() ([]map[string]any, map[string]any) {
	s.mu.RLock()
	defer s.mu.RUnlock()

	out := make([]map[string]any, 0, len(s.users))
	totalUsers := len(s.users)
	activeUsers := 0
	bannedUsers := 0
	var totalBudget float64
	var totalTokensUsed float64

	for _, u := range s.users {
		cp := make(map[string]any, len(u))
		for k, v := range u {
			cp[k] = v
		}
		out = append(out, cp)
		if banned, _ := u["isBanned"].(bool); banned {
			bannedUsers++
		} else {
			activeUsers++
		}
		totalBudget += asFloat(u["tokenBudget"])
		totalTokensUsed += asFloat(u["tokensUsed"])
	}

	return out, map[string]any{
		"totalUsers":      totalUsers,
		"activeUsers":     activeUsers,
		"bannedUsers":     bannedUsers,
		"totalBudget":     totalBudget,
		"totalTokensUsed": totalTokensUsed,
	}
}

func (s *mockStore) createUser(body map[string]any) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()

	now := time.Now().UTC().Format(time.RFC3339)
	s.nextSeq++
	id, _ := body["id"].(string)
	if strings.TrimSpace(id) == "" {
		id = fmt.Sprintf("usr-%d", s.nextSeq)
	}
	user := map[string]any{
		"id":                      id,
		"email":                   body["email"],
		"name":                    body["name"],
		"planTier":                body["planTier"],
		"planMode":                body["planMode"],
		"tokenBudget":             body["tokenBudget"],
		"tokensUsed":              0,
		"rpmLimit":                body["rpmLimit"],
		"isBanned":                body["isBanned"],
		"subdomain":               body["subdomain"],
		"allowedModels":           body["allowedModels"],
		"modelLimits":             body["modelLimits"],
		"keysCount":               0,
		"activeKeysCount":         0,
		"inactiveKeysCount":       0,
		"customProviderKeysCount": 0,
		"createdAt":               now,
		"updatedAt":               now,
	}
	if v, ok := body["planActivatedAt"]; ok {
		user["planActivatedAt"] = v
	}
	if v, ok := body["planExpiresAt"]; ok {
		user["planExpiresAt"] = v
	}
	s.users = append(s.users, user)
	return user
}

func (s *mockStore) updateUser(body map[string]any) (map[string]any, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	id, _ := body["id"].(string)
	for _, u := range s.users {
		if uid, _ := u["id"].(string); uid == id {
			for k, v := range body {
				if k == "id" {
					continue
				}
				u[k] = v
			}
			u["updatedAt"] = time.Now().UTC().Format(time.RFC3339)
			return u, true
		}
	}
	for _, list := range s.userCustomProviders {
		for _, item := range list {
			if item["id"] == id {
				if v, exists := body["isActive"]; exists {
					if b, ok := v.(bool); ok {
						if b {
							item["isActive"] = 1
						} else {
							item["isActive"] = 0
						}
					} else {
						item["isActive"] = v
					}
				}
				item["updatedAt"] = time.Now().UTC().Format(time.RFC3339)
				return cloneMap(item), true
			}
		}
	}
	return nil, false
}

func (s *mockStore) listUserCustomProviders(userID string) []map[string]any {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return cloneSlice(s.userCustomProviders[userID])
}

func (s *mockStore) attachUserCustomProvider(userID string, body map[string]any) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.nextSeq++
	now := time.Now().UTC().Format(time.RFC3339)
	rawKey := strings.TrimSpace(stringVal(body["apiKey"]))
	keyDisplay := "(No key)"
	if rawKey != "" {
		keyDisplay = maskAPIKey(rawKey)
	}
	providerType := stringOrDefault(body["providerType"], "openai")
	providerName := "OpenAI Compatible"
	switch providerType {
	case "anthropic":
		providerName = "Anthropic"
	case "gemini":
		providerName = "Gemini"
	}
	baseURL := strings.TrimSpace(stringVal(body["baseUrl"]))
	endpointURL := strings.TrimSpace(stringVal(body["endpointUrl"]))
	providerID := strings.TrimSpace(stringVal(body["providerId"]))
	if providerID == "" {
		providerID = baseURL
	}
	name := strings.TrimSpace(stringVal(body["name"]))
	if name == "" {
		name = baseURL
	}
	if name == "" {
		name = providerID
	}
	item := map[string]any{
		"id":           fmt.Sprintf("ucp-%d", s.nextSeq),
		"provider":     providerID,
		"providerName": providerName,
		"providerType": providerType,
		"baseUrl":      baseURL,
		"endpointUrl":  endpointURL,
		"name":         name,
		"keyDisplay":   keyDisplay,
		"isActive":     1,
		"createdAt":    now,
		"updatedAt":    now,
	}
	if ch, ok := body["customHeaders"].(map[string]any); ok {
		item["customHeaders"] = ch
	}
	existing := s.userCustomProviders[userID]
	s.userCustomProviders[userID] = append([]map[string]any{item}, existing...)
	return cloneMap(item)
}

func (s *mockStore) deleteUserCustomProvider(userID, connID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	list := s.userCustomProviders[userID]
	next := make([]map[string]any, 0, len(list))
	for _, item := range list {
		if stringVal(item["id"]) != connID {
			next = append(next, item)
		}
	}
	s.userCustomProviders[userID] = next
}

func (s *mockStore) deleteUser(id string) {
	s.mu.Lock()
	defer s.mu.Unlock()

	filtered := make([]map[string]any, 0, len(s.users))
	for _, u := range s.users {
		if uid, _ := u["id"].(string); uid != id {
			filtered = append(filtered, u)
		}
	}
	s.users = filtered
}

func (s *mockStore) recomputeUserKeyCountsLocked(userId string) {
	if userId == "" {
		return
	}
	total := 0
	active := 0
	inactive := 0
	for _, k := range s.apiKeys {
		if uid, _ := k["userId"].(string); uid == userId {
			total++
			if int(asFloat(k["isActive"])) == 1 {
				active++
			} else {
				inactive++
			}
		}
	}
	for _, u := range s.users {
		if uid, _ := u["id"].(string); uid == userId {
			u["keysCount"] = total
			u["activeKeysCount"] = active
			u["inactiveKeysCount"] = inactive
			break
		}
	}
}

func (s *mockStore) listApiKeys() []map[string]any {
	s.mu.RLock()
	defer s.mu.RUnlock()

	out := make([]map[string]any, 0, len(s.apiKeys))
	for _, k := range s.apiKeys {
		cp := make(map[string]any, len(k))
		for key, val := range k {
			cp[key] = val
		}
		out = append(out, cp)
	}
	return out
}

func (s *mockStore) createApiKey(body map[string]any) map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.nextSeq++
	seq := s.nextSeq
	now := time.Now().UTC().Format(time.RFC3339)
	id := fmt.Sprintf("key-%d", seq)
	rawKey, _ := body["key"].(string)
	if strings.TrimSpace(rawKey) == "" {
		rawKey = fmt.Sprintf("cr-%04d%x", seq, time.Now().UnixNano()&0xffffffff)
	}
	suffix := rawKey
	if len(suffix) > 4 {
		suffix = suffix[len(suffix)-4:]
	}
	name, _ := body["name"].(string)
	if strings.TrimSpace(name) == "" {
		name = fmt.Sprintf("API Key %d", seq)
	}
	userId, _ := body["userId"].(string)

	entry := map[string]any{
		"id":                   id,
		"key":                  rawKey,
		"keyDisplay":           "cr-••••••••••••" + suffix,
		"name":                 name,
		"userId":               userId,
		"machineId":            body["machineId"],
		"isActive":             1,
		"rateLimitRpm":         60,
		"rateLimitTpm":         100000,
		"rateLimitConcurrency": 8,
		"tokenQuota":           asFloat(body["tokenQuota"]),
		"contextLimit":         asFloat(body["contextLimit"]),
		"usedTokens":           0,
		"usedCount":            0,
		"createdAt":            now,
	}
	s.apiKeys = append([]map[string]any{entry}, s.apiKeys...)
	s.recomputeUserKeyCountsLocked(userId)
	return entry
}

func (s *mockStore) deleteApiKey(id string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()

	found := false
	userId := ""
	filtered := make([]map[string]any, 0, len(s.apiKeys))
	for _, k := range s.apiKeys {
		if kid, _ := k["id"].(string); kid == id {
			found = true
			userId, _ = k["userId"].(string)
			continue
		}
		filtered = append(filtered, k)
	}
	if !found {
		return false
	}
	s.apiKeys = filtered
	s.recomputeUserKeyCountsLocked(userId)
	return true
}

func (s *mockStore) toggleApiKey(id string) (bool, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	for _, k := range s.apiKeys {
		if kid, _ := k["id"].(string); kid == id {
			next := 1
			if int(asFloat(k["isActive"])) == 1 {
				next = 0
			}
			k["isActive"] = next
			userId, _ := k["userId"].(string)
			s.recomputeUserKeyCountsLocked(userId)
			return next == 1, true
		}
	}
	return false, false
}

func (s *mockStore) setApiKeyActive(id string, active bool) (bool, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	for _, k := range s.apiKeys {
		if kid, _ := k["id"].(string); kid == id {
			if active {
				k["isActive"] = 1
			} else {
				k["isActive"] = 0
			}
			userId, _ := k["userId"].(string)
			s.recomputeUserKeyCountsLocked(userId)
			return active, true
		}
	}
	return false, false
}

func asFloat(v any) float64 {
	switch n := v.(type) {
	case float64:
		return n
	case float32:
		return float64(n)
	case int:
		return float64(n)
	case int64:
		return float64(n)
	default:
		return 0
	}
}

func mockCacheStats() map[string]any {
	return map[string]any{
		"semantic": map[string]any{
			"enabled":    true,
			"entries":    148,
			"hits":       412,
			"misses":     1290,
			"hitRate":    24.2,
			"savedCost":  2.84,
			"savedTokens": 318400,
		},
		"promptCache": map[string]any{
			"totalCachedTokens": 412500,
			"totalSavedCost":    1.96,
			"byProvider": []map[string]any{
				{"provider": "anthropic", "cachedTokens": 210000, "savedCost": 1.15},
				{"provider": "openai", "cachedTokens": 115000, "savedCost": 0.54},
				{"provider": "gemini", "cachedTokens": 45000, "savedCost": 0.18},
				{"provider": "deepseek", "cachedTokens": 42500, "savedCost": 0.09},
			},
		},
		"trend": []map[string]any{
			{"label": "Dec 10", "hits": 52, "misses": 180},
			{"label": "Dec 11", "hits": 68, "misses": 210},
			{"label": "Dec 12", "hits": 74, "misses": 195},
			{"label": "Dec 13", "hits": 96, "misses": 204},
			{"label": "Dec 14", "hits": 122, "misses": 218},
		},
	}
}

func mockCompressionSummary() map[string]any {
	return map[string]any{
		"totalOriginalTokens":   1452000,
		"totalCompressedTokens": 1039200,
		"totalSavedTokens":      412800,
		"savedPct":              28.4,
		"estimatedSavedCost":    1.74,
		"byMode": []map[string]any{
			{"mode": "rtk", "originalTokens": 890000, "compressedTokens": 612000, "savedTokens": 278000, "savedPct": 31.2},
			{"mode": "caveman", "originalTokens": 340000, "compressedTokens": 252000, "savedTokens": 88000, "savedPct": 25.9},
			{"mode": "headroom", "originalTokens": 222000, "compressedTokens": 175200, "savedTokens": 46800, "savedPct": 21.1},
		},
		"byProvider": []map[string]any{
			{"provider": "anthropic", "savedTokens": 214000},
			{"provider": "openai", "savedTokens": 128000},
			{"provider": "deepseek", "savedTokens": 70800},
		},
		"byModel": []map[string]any{
			{"model": "claude-sonnet-4-20250514", "savedTokens": 214000},
			{"model": "gpt-4o", "savedTokens": 128000},
			{"model": "deepseek-chat", "savedTokens": 70800},
		},
	}
}
