package mockapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

var upstreamHTTPClient = &http.Client{
	Timeout: 25 * time.Second,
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

func callUpstreamModelsProbe(ctx context.Context, baseURL, apiKey string) (bool, int, int64, []string, string) {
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

	var parsed struct {
		Data   []struct{ ID string `json:"id"` } `json:"data"`
		Models []struct{ ID string `json:"id"` } `json:"models"`
	}
	var ids []string
	if err := json.Unmarshal(bodyBytes, &parsed); err == nil {
		for _, m := range parsed.Data {
			if m.ID != "" {
				ids = append(ids, m.ID)
			}
		}
		if len(ids) == 0 {
			for _, m := range parsed.Models {
				if m.ID != "" {
					ids = append(ids, m.ID)
				}
			}
		}
	}
	return true, resp.StatusCode, latencyMs, ids, ""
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
