package mockapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"
)

var upstreamTimeout = func() time.Duration {
	if raw := strings.TrimSpace(os.Getenv("UPSTREAM_TIMEOUT")); raw != "" {
		if d, err := time.ParseDuration(raw); err == nil && d > 0 {
			return d
		}
	}
	return 25 * time.Second
}()

var upstreamHTTPClient = &http.Client{
	Timeout: upstreamTimeout,
}

func stringVal(v any) string {
	if s, ok := v.(string); ok {
		return strings.TrimSpace(s)
	}
	return ""
}

func isPlaceholderDemoKey(key string) bool {
	trimmed := strings.TrimSpace(key)
	return trimmed == "" || strings.HasPrefix(trimmed, "sk-demo") || strings.Contains(trimmed, "••••")
}

func joinUpstreamURL(baseURL, suffix string) string {
	base := strings.TrimRight(strings.TrimSpace(baseURL), "/")
	if suffix == "" {
		return base
	}
	if !strings.HasPrefix(suffix, "/") {
		suffix = "/" + suffix
	}
	return base + suffix
}

func extractUpstreamError(statusCode int, body []byte) string {
	trimmed := strings.TrimSpace(string(body))
	if trimmed == "" {
		return fmt.Sprintf("HTTP %d", statusCode)
	}
	var obj map[string]any
	if err := json.Unmarshal(body, &obj); err == nil {
		if errObj, ok := obj["error"].(map[string]any); ok {
			if msg, ok := errObj["message"].(string); ok && msg != "" {
				return fmt.Sprintf("HTTP %d: %s", statusCode, msg)
			}
		}
		if msg, ok := obj["error"].(string); ok && msg != "" {
			return fmt.Sprintf("HTTP %d: %s", statusCode, msg)
		}
		if msg, ok := obj["message"].(string); ok && msg != "" {
			return fmt.Sprintf("HTTP %d: %s", statusCode, msg)
		}
	}
	if len(trimmed) > 300 {
		trimmed = trimmed[:300] + "..."
	}
	return fmt.Sprintf("HTTP %d: %s", statusCode, trimmed)
}

func extractUsageTokens(body []byte) (int, int, int) {
	var obj struct {
		Usage struct {
			PromptTokens        int `json:"prompt_tokens"`
			CompletionTokens    int `json:"completion_tokens"`
			PromptTokensDetails struct {
				CachedTokens int `json:"cached_tokens"`
			} `json:"prompt_tokens_details"`
		} `json:"usage"`
	}
	if err := json.Unmarshal(body, &obj); err != nil {
		return 0, 0, 0
	}
	return obj.Usage.PromptTokens, obj.Usage.CompletionTokens, obj.Usage.PromptTokensDetails.CachedTokens
}

func extractChatContent(body []byte) string {
	var obj map[string]any
	if err := json.Unmarshal(body, &obj); err != nil {
		return strings.TrimSpace(string(body))
	}
	if choices, ok := obj["choices"].([]any); ok && len(choices) > 0 {
		if first, ok := choices[0].(map[string]any); ok {
			if msg, ok := first["message"].(map[string]any); ok {
				if content, ok := msg["content"].(string); ok && content != "" {
					return content
				}
			}
			if text, ok := first["text"].(string); ok && text != "" {
				return text
			}
		}
	}
	if content, ok := obj["response"].(string); ok && content != "" {
		return content
	}
	return strings.TrimSpace(string(body))
}

func callUpstreamChatTest(ctx context.Context, baseURL, chatPath, apiKey, modelID, prompt string) map[string]any {
	if strings.TrimSpace(prompt) == "" {
		prompt = "hello how are you"
	}
	if strings.TrimSpace(chatPath) == "" {
		chatPath = "/chat/completions"
	}
	endpoint := joinUpstreamURL(baseURL, chatPath)

	payload, _ := json.Marshal(map[string]any{
		"model": modelID,
		"messages": []map[string]string{
			{"role": "user", "content": prompt},
		},
		"max_tokens": 256,
		"stream":     false,
	})

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return map[string]any{
			"ok":          false,
			"valid":       false,
			"status":      "error",
			"latencyMs":   0,
			"error":       err.Error(),
			"providerUrl": endpoint,
		}
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	if !isPlaceholderDemoKey(apiKey) {
		req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(apiKey))
	}

	start := time.Now()
	resp, err := upstreamHTTPClient.Do(req)
	latencyMs := time.Since(start).Milliseconds()
	if err != nil {
		return map[string]any{
			"ok":          false,
			"valid":       false,
			"status":      "error",
			"latencyMs":   latencyMs,
			"error":       err.Error(),
			"providerUrl": endpoint,
		}
	}
	defer resp.Body.Close()

	bodyBytes, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode >= 200 && resp.StatusCode < 300 {
		content := extractChatContent(bodyBytes)
		pt, ct, cached := extractUsageTokens(bodyBytes)
		return map[string]any{
			"ok":               true,
			"valid":            true,
			"status":           resp.StatusCode,
			"latencyMs":        latencyMs,
			"model":            modelID,
			"message":          prompt,
			"response":         content,
			"providerUrl":      endpoint,
			"promptTokens":     pt,
			"completionTokens": ct,
			"cachedTokens":     cached,
		}
	}

	return map[string]any{
		"ok":          false,
		"valid":       false,
		"status":      resp.StatusCode,
		"latencyMs":   latencyMs,
		"model":       modelID,
		"message":     prompt,
		"error":       extractUpstreamError(resp.StatusCode, bodyBytes),
		"providerUrl": endpoint,
	}
}

type UpstreamModelInfo struct {
	ID              string  `json:"id"`
	ContextWindow   int     `json:"contextWindow,omitempty"`
	MaxOutput       int     `json:"maxOutput,omitempty"`
	InputPrice      float64 `json:"inputPrice,omitempty"`
	CachePrice      float64 `json:"cachePrice,omitempty"`
	OutputPrice     float64 `json:"outputPrice,omitempty"`
	PriceLabel      string  `json:"priceLabel,omitempty"`
	QuotaMultiplier float64 `json:"quotaMultiplier,omitempty"`
}

func firstPositiveInt(vals ...int) int {
	for _, v := range vals {
		if v > 0 {
			return v
		}
	}
	return 0
}

func parseFlexibleFloat(raw any) float64 {
	switch v := raw.(type) {
	case float64:
		return v
	case int:
		return float64(v)
	case string:
		var f float64
		if _, err := fmt.Sscanf(strings.TrimSpace(v), "%f", &f); err == nil {
			return f
		}
	}
	return 0
}

func normalizePricePer1M(v float64, perTokenHint bool) float64 {
	if v <= 0 {
		return 0
	}
	if perTokenHint || v < 0.005 {
		return v * 1_000_000
	}
	return v
}

func callUpstreamModelsProbe(ctx context.Context, baseURL, apiKey string) (bool, int, int64, []string, string) {
	ok, statusCode, latencyMs, details, errMsg := callUpstreamModelsProbeWithMeta(ctx, baseURL, apiKey)
	ids := make([]string, 0, len(details))
	for _, d := range details {
		ids = append(ids, d.ID)
	}
	return ok, statusCode, latencyMs, ids, errMsg
}

func callUpstreamModelsProbeWithMeta(ctx context.Context, baseURL, apiKey string) (bool, int, int64, []UpstreamModelInfo, string) {
	endpoint := joinUpstreamURL(baseURL, "/models")
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return false, 0, 0, nil, err.Error()
	}
	req.Header.Set("Accept", "application/json")
	if !isPlaceholderDemoKey(apiKey) {
		req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(apiKey))
	}

	start := time.Now()
	resp, err := upstreamHTTPClient.Do(req)
	latencyMs := time.Since(start).Milliseconds()
	if err != nil {
		return false, 0, latencyMs, nil, err.Error()
	}
	defer resp.Body.Close()

	bodyBytes, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return false, resp.StatusCode, latencyMs, nil, extractUpstreamError(resp.StatusCode, bodyBytes)
	}

	type rawUpstreamModel struct {
		ID                  string         `json:"id"`
		Aliases             []string       `json:"aliases"`
		ContextLength       int            `json:"context_length"`
		ContextWindow       int            `json:"context_window"`
		ContextWindowCamel  int            `json:"contextWindow"`
		MaxModelLen         int            `json:"max_model_len"`
		InputTokenLimit     int            `json:"input_token_limit"`
		MaxInputTokens      int            `json:"max_input_tokens"`
		MaxCompletionTokens int            `json:"max_completion_tokens"`
		MaxOutputTokens     int            `json:"max_output_tokens"`
		OutputTokenLimit    int            `json:"output_token_limit"`
		MaxTokens           int            `json:"max_tokens"`
		MaxOutputCamel      int            `json:"maxOutput"`
		InputPrice          float64        `json:"inputPrice"`
		CachePrice          float64        `json:"cachePrice"`
		OutputPrice         float64        `json:"outputPrice"`
		InputPriceSnake     float64        `json:"input_price"`
		CachePriceSnake     float64        `json:"cache_price"`
		OutputPriceSnake    float64        `json:"output_price"`
		Pricing             map[string]any `json:"pricing"`
		TopProvider         map[string]any `json:"top_provider"`
		PriceLabel          string         `json:"price_label"`
		QuotaMultiplier     float64        `json:"quota_multiplier"`
	}
	var parsed struct {
		Data   []rawUpstreamModel `json:"data"`
		Models []rawUpstreamModel `json:"models"`
	}
	var out []UpstreamModelInfo
	if err := json.Unmarshal(bodyBytes, &parsed); err == nil {
		list := parsed.Data
		if len(list) == 0 {
			list = parsed.Models
		}
		for _, m := range list {
			if m.ID == "" {
				continue
			}
			inP := m.InputPrice
			if inP <= 0 {
				inP = m.InputPriceSnake
			}
			cacheP := m.CachePrice
			if cacheP <= 0 {
				cacheP = m.CachePriceSnake
			}
			outP := m.OutputPrice
			if outP <= 0 {
				outP = m.OutputPriceSnake
			}
			if m.Pricing != nil {
				if inP <= 0 {
					if v := parseFlexibleFloat(m.Pricing["prompt"]); v > 0 {
						inP = normalizePricePer1M(v, true)
					} else if v := parseFlexibleFloat(m.Pricing["promptTextTokens"]); v > 0 {
						inP = normalizePricePer1M(v, true)
					} else if v := parseFlexibleFloat(m.Pricing["input_per_1m"]); v > 0 {
						inP = v
					} else if v := parseFlexibleFloat(m.Pricing["input"]); v > 0 {
						inP = normalizePricePer1M(v, false)
					}
				}
				if cacheP <= 0 {
					if v := parseFlexibleFloat(m.Pricing["input_cache_read"]); v > 0 {
						cacheP = normalizePricePer1M(v, true)
					} else if v := parseFlexibleFloat(m.Pricing["cache_read"]); v > 0 {
						cacheP = normalizePricePer1M(v, true)
					} else if v := parseFlexibleFloat(m.Pricing["promptCachedTokens"]); v > 0 {
						cacheP = normalizePricePer1M(v, true)
					} else if v := parseFlexibleFloat(m.Pricing["cache_per_1m"]); v > 0 {
						cacheP = v
					} else if v := parseFlexibleFloat(m.Pricing["cache"]); v > 0 {
						cacheP = normalizePricePer1M(v, false)
					}
				}
				if outP <= 0 {
					if v := parseFlexibleFloat(m.Pricing["completion"]); v > 0 {
						outP = normalizePricePer1M(v, true)
					} else if v := parseFlexibleFloat(m.Pricing["completionTextTokens"]); v > 0 {
						outP = normalizePricePer1M(v, true)
					} else if v := parseFlexibleFloat(m.Pricing["output_per_1m"]); v > 0 {
						outP = v
					} else if v := parseFlexibleFloat(m.Pricing["output"]); v > 0 {
						outP = normalizePricePer1M(v, false)
					}
				}
			}
			topCtx := 0
			topOut := 0
			if m.TopProvider != nil {
				topCtx = int(parseFlexibleFloat(m.TopProvider["context_length"]))
				topOut = int(parseFlexibleFloat(m.TopProvider["max_completion_tokens"]))
			}
			out = append(out, UpstreamModelInfo{
				ID: m.ID,
				ContextWindow: firstPositiveInt(
					m.ContextLength,
					m.ContextWindow,
					m.ContextWindowCamel,
					m.MaxModelLen,
					m.InputTokenLimit,
					m.MaxInputTokens,
					topCtx,
				),
				MaxOutput: firstPositiveInt(
					m.MaxCompletionTokens,
					m.MaxOutputTokens,
					m.OutputTokenLimit,
					m.MaxOutputCamel,
					m.MaxTokens,
					topOut,
				),
				InputPrice:      inP,
				CachePrice:      cacheP,
				OutputPrice:     outP,
				PriceLabel:      strings.TrimSpace(m.PriceLabel),
				QuotaMultiplier: m.QuotaMultiplier,
			})
		}
	}
	return true, resp.StatusCode, latencyMs, out, ""
}

func forwardUpstreamChat(ctx context.Context, baseURL, chatPath, apiKey string, rawReqBody []byte) (int, []byte, error) {
	if strings.TrimSpace(chatPath) == "" {
		chatPath = "/chat/completions"
	}
	endpoint := joinUpstreamURL(baseURL, chatPath)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(rawReqBody))
	if err != nil {
		return 0, nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	if !isPlaceholderDemoKey(apiKey) {
		req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(apiKey))
	}
	resp, err := upstreamHTTPClient.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()
	bodyBytes, _ := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	return resp.StatusCode, bodyBytes, nil
}
