package mockapi

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"
)

type usageRecord struct {
	ID               string
	Timestamp        time.Time
	Provider         string
	Model            string
	ConnectionName   string
	APIKeyID         string
	APIKeyName       string
	UserID           string
	Status           int
	LatencyMs        int64
	TtftMs           int64
	PromptTokens     int
	CompletionTokens int
	CachedTokens     int
	Cost             float64
	RequestBody      map[string]any
	ResponseBody     any
	Error            string
}

// modelPricing is per-1M-token USD pricing for one model family.
type modelPricing struct {
	InputPerMillion  float64
	OutputPerMillion float64
}

var defaultModelPricing = modelPricing{
	InputPerMillion:  envFloat("MODEL_PRICE_INPUT_PER_M", 0.50),
	OutputPerMillion: envFloat("MODEL_PRICE_OUTPUT_PER_M", 1.50),
}

// Ordered from most to least specific; the first matching family wins.
// `exclude` keeps e.g. gpt-4o-mini out of the gpt-4o tier.
var modelPricingFamilies = []struct {
	match   string
	exclude string
	pricing modelPricing
}{
	{match: "opus", pricing: modelPricing{InputPerMillion: 15.0, OutputPerMillion: 75.0}},
	{match: "sonnet", pricing: modelPricing{InputPerMillion: 2.5, OutputPerMillion: 10.0}},
	{match: "gpt-4o", exclude: "mini", pricing: modelPricing{InputPerMillion: 2.5, OutputPerMillion: 10.0}},
	{match: "mini", pricing: modelPricing{InputPerMillion: 0.15, OutputPerMillion: 0.60}},
	{match: "flash", pricing: modelPricing{InputPerMillion: 0.15, OutputPerMillion: 0.60}},
}

func envFloat(name string, fallback float64) float64 {
	raw := strings.TrimSpace(os.Getenv(name))
	if raw == "" {
		return fallback
	}
	value, err := strconv.ParseFloat(raw, 64)
	if err != nil || value < 0 {
		return fallback
	}
	return value
}

func estimateRequestCost(model string, promptTokens, completionTokens int) float64 {
	// Approximate per-1M token pricing when upstream does not return cost.
	lower := strings.ToLower(model)
	if strings.Contains(lower, "free") {
		return 0
	}
	pricing := defaultModelPricing
	for _, family := range modelPricingFamilies {
		if !strings.Contains(lower, family.match) {
			continue
		}
		if family.exclude != "" && strings.Contains(lower, family.exclude) {
			continue
		}
		pricing = family.pricing
		break
	}
	cost := (float64(promptTokens)*pricing.InputPerMillion + float64(completionTokens)*pricing.OutputPerMillion) / 1_000_000.0
	return math.Round(cost*1_000_000) / 1_000_000
}

// databaseStats reports what the in-memory store actually holds instead of
// fixed numbers, so the dashboard does not display fiction.
func (s *mockStore) databaseStats() map[string]any {
	s.mu.RLock()
	defer s.mu.RUnlock()

	estimatedBytes := 0
	oldest := ""
	for i, rec := range s.usageLogs {
		if i == 0 {
			oldest = rec.Timestamp.UTC().Format(time.RFC3339)
		}
		estimatedBytes += 512 // per-row overhead plus indexes
		if body, err := json.Marshal(rec); err == nil {
			estimatedBytes += len(body)
		}
	}
	return map[string]any{
		"databaseSizeBytes":           estimatedBytes,
		"reclaimableBytes":            0,
		"requestDetailsCount":         len(s.usageLogs),
		"usageHistoryCount":           len(s.usageLogs),
		"usageHistoryOldestTimestamp": oldest,
		"usageHistoryNewestTimestamp": time.Now().UTC().Format(time.RFC3339),
	}
}

func (s *mockStore) subscribeUsageStream() (chan struct{}, func()) {
	ch := make(chan struct{}, 8)
	s.mu.Lock()
	if s.usageSubscribers == nil {
		s.usageSubscribers = make(map[chan struct{}]struct{})
	}
	s.usageSubscribers[ch] = struct{}{}
	s.mu.Unlock()

	return ch, func() {
		s.mu.Lock()
		delete(s.usageSubscribers, ch)
		close(ch)
		s.mu.Unlock()
	}
}

func (s *mockStore) recordUsage(rec usageRecord) {
	s.mu.Lock()
	s.nextSeq++
	if rec.ID == "" {
		rec.ID = fmt.Sprintf("req-%d", s.nextSeq)
	}
	if rec.Timestamp.IsZero() {
		rec.Timestamp = time.Now().UTC()
	}
	if rec.Provider == "" {
		rec.Provider = "custom"
	}
	if rec.ConnectionName == "" {
		rec.ConnectionName = rec.Provider
	}
	if rec.APIKeyName == "" {
		rec.APIKeyName = "Gateway Test"
	}
	if rec.APIKeyID == "" {
		rec.APIKeyID = "gateway-ui"
	}
	if rec.Cost == 0 && (rec.PromptTokens > 0 || rec.CompletionTokens > 0) {
		rec.Cost = estimateRequestCost(rec.Model, rec.PromptTokens, rec.CompletionTokens)
	}
	s.usageLogs = append(s.usageLogs, rec)
	if len(s.usageLogs) > 500 {
		s.usageLogs = s.usageLogs[len(s.usageLogs)-500:]
	}
	for ch := range s.usageSubscribers {
		select {
		case ch <- struct{}{}:
		default:
		}
	}
	s.mu.Unlock()
}

func (s *mockStore) filteredUsageLogs(userID string) []usageRecord {
	s.mu.RLock()
	defer s.mu.RUnlock()
	uid := strings.TrimSpace(userID)
	out := make([]usageRecord, 0, len(s.usageLogs))
	for _, r := range s.usageLogs {
		if uid != "" && uid != "all" && r.UserID != "" && r.UserID != uid {
			continue
		}
		out = append(out, r)
	}
	return out
}

func toRequestDetailMap(r usageRecord) map[string]any {
	m := map[string]any{
		"id":               r.ID,
		"timestamp":        r.Timestamp.UTC().Format(time.RFC3339),
		"provider":         r.Provider,
		"model":            r.Model,
		"connectionName":   r.ConnectionName,
		"apiKeyName":       r.APIKeyName,
		"status":           r.Status,
		"latencyMs":        r.LatencyMs,
		"ttftMs":           r.TtftMs,
		"promptTokens":     r.PromptTokens,
		"completionTokens": r.CompletionTokens,
		"cachedTokens":     r.CachedTokens,
		"cost":             r.Cost,
	}
	if r.Error != "" {
		m["error"] = r.Error
	}
	return m
}

func (s *mockStore) getRequestDetails(userID string) []map[string]any {
	logs := s.filteredUsageLogs(userID)
	out := make([]map[string]any, 0, len(logs))
	for i := len(logs) - 1; i >= 0; i-- {
		out = append(out, toRequestDetailMap(logs[i]))
	}
	return out
}

func (s *mockStore) getRequestDetailByID(id string) (map[string]any, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	for i := len(s.usageLogs) - 1; i >= 0; i-- {
		if s.usageLogs[i].ID == id {
			r := s.usageLogs[i]
			m := toRequestDetailMap(r)
			if r.RequestBody != nil {
				m["requestBody"] = r.RequestBody
			}
			if r.ResponseBody != nil {
				m["responseBody"] = r.ResponseBody
			}
			return m, true
		}
	}
	return nil, false
}

func (s *mockStore) getUsageStats(userID string) map[string]any {
	logs := s.filteredUsageLogs(userID)
	var totalReq, totalPT, totalCT, totalCached, totalErr int
	var totalCost float64

	type agg struct {
		requests int
		pt       int
		ct       int
		cached   int
		cost     float64
		errors   int
	}
	byProvider := make(map[string]*agg)
	byModel := make(map[string]*agg)

	for _, r := range logs {
		totalReq++
		totalPT += r.PromptTokens
		totalCT += r.CompletionTokens
		totalCached += r.CachedTokens
		totalCost += r.Cost
		isErr := r.Status < 200 || r.Status >= 400
		if isErr {
			totalErr++
		}

		pKey := r.Provider
		if byProvider[pKey] == nil {
			byProvider[pKey] = &agg{}
		}
		pa := byProvider[pKey]
		pa.requests++
		pa.pt += r.PromptTokens
		pa.ct += r.CompletionTokens
		pa.cached += r.CachedTokens
		pa.cost += r.Cost
		if isErr {
			pa.errors++
		}

		mKey := r.Provider + "/" + r.Model
		if r.Provider == "" {
			mKey = r.Model
		}
		if byModel[mKey] == nil {
			byModel[mKey] = &agg{}
		}
		ma := byModel[mKey]
		ma.requests++
		ma.pt += r.PromptTokens
		ma.ct += r.CompletionTokens
		ma.cost += r.Cost
		if isErr {
			ma.errors++
		}
	}

	successRate := 100.0
	if totalReq > 0 {
		successRate = math.Round(float64(totalReq-totalErr)/float64(totalReq)*10000) / 100
	}

	bpOut := make(map[string]any, len(byProvider))
	for k, v := range byProvider {
		bpOut[k] = map[string]any{
			"requests":         v.requests,
			"promptTokens":     v.pt,
			"completionTokens": v.ct,
			"cachedTokens":     v.cached,
			"cost":             math.Round(v.cost*1_000_000) / 1_000_000,
			"errors":           v.errors,
		}
	}

	bmOut := make(map[string]any, len(byModel))
	for k, v := range byModel {
		bmOut[k] = map[string]any{
			"requests":         v.requests,
			"promptTokens":     v.pt,
			"completionTokens": v.ct,
			"cost":             math.Round(v.cost*1_000_000) / 1_000_000,
			"errors":           v.errors,
		}
	}

	recent := s.getRequestDetails(userID)
	if len(recent) > 50 {
		recent = recent[:50]
	}

	return map[string]any{
		"totalRequests":         totalReq,
		"totalPromptTokens":     totalPT,
		"totalCompletionTokens": totalCT,
		"totalCachedTokens":     totalCached,
		"totalCost":             math.Round(totalCost*1_000_000) / 1_000_000,
		"totalErrors":           totalErr,
		"successRate":           successRate,
		"pending":               0,
		"byProvider":            bpOut,
		"byModel":               bmOut,
		"activeRequests":        []any{},
		"recentRequests":        recent,
	}
}

func (s *mockStore) getUsageChart(userID string) []map[string]any {
	logs := s.filteredUsageLogs(userID)
	type dayAgg struct {
		date    string
		label   string
		tokens  int
		cost    float64
		byModel map[string]int
	}
	days := make(map[string]*dayAgg)
	for _, r := range logs {
		d := r.Timestamp.UTC().Format("2006-01-02")
		lbl := r.Timestamp.UTC().Format("Jan 2")
		if days[d] == nil {
			days[d] = &dayAgg{date: d, label: lbl, byModel: make(map[string]int)}
		}
		da := days[d]
		tok := r.PromptTokens + r.CompletionTokens
		da.tokens += tok
		da.cost += r.Cost
		if r.Model != "" {
			da.byModel[r.Model] += tok
		}
	}
	if len(days) == 0 {
		now := time.Now().UTC()
		return []map[string]any{
			{
				"label":   now.Format("Jan 2"),
				"tokens":  0,
				"cost":    0,
				"byModel": map[string]int{},
			},
		}
	}
	keys := make([]string, 0, len(days))
	for k := range days {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	out := make([]map[string]any, 0, len(keys))
	for _, k := range keys {
		da := days[k]
		out = append(out, map[string]any{
			"label":   da.label,
			"tokens":  da.tokens,
			"cost":    math.Round(da.cost*1_000_000) / 1_000_000,
			"byModel": da.byModel,
		})
	}
	return out
}

func (s *mockStore) getUsageDashboard(userID string) map[string]any {
	logs := s.filteredUsageLogs(userID)

	type dayAgg struct {
		requests int
		tokens   int
		cost     float64
	}
	type perfAgg struct {
		name     string
		provider string
		model    string
		requests int
		errors   int
		latSum   int64
		ttftSum  int64
		pt       int
		ct       int
		cost     float64
		lastUsed time.Time
	}

	days := make(map[string]*dayAgg)
	nodes := make(map[string]*perfAgg)
	models := make(map[string]*perfAgg)
	var totalReq, totalTok, totalErr, totalCached int

	for _, r := range logs {
		totalReq++
		tok := r.PromptTokens + r.CompletionTokens
		totalTok += tok
		totalCached += r.CachedTokens
		isErr := r.Status < 200 || r.Status >= 400
		if isErr {
			totalErr++
		}

		d := r.Timestamp.UTC().Format("2006-01-02")
		if days[d] == nil {
			days[d] = &dayAgg{}
		}
		days[d].requests++
		days[d].tokens += tok
		days[d].cost += r.Cost

		if nodes[r.Provider] == nil {
			nodes[r.Provider] = &perfAgg{name: r.ConnectionName, provider: r.Provider}
		}
		na := nodes[r.Provider]
		na.requests++
		if isErr {
			na.errors++
		}
		na.latSum += r.LatencyMs
		na.ttftSum += r.TtftMs
		na.pt += r.PromptTokens
		na.ct += r.CompletionTokens
		na.cost += r.Cost
		if r.Timestamp.After(na.lastUsed) {
			na.lastUsed = r.Timestamp
		}

		mk := r.Provider + "/" + r.Model
		if models[mk] == nil {
			models[mk] = &perfAgg{model: r.Model, provider: r.Provider}
		}
		ma := models[mk]
		ma.requests++
		if isErr {
			ma.errors++
		}
		ma.latSum += r.LatencyMs
		ma.ttftSum += r.TtftMs
		ma.pt += r.PromptTokens
		ma.ct += r.CompletionTokens
		ma.cost += r.Cost
		if r.Timestamp.After(ma.lastUsed) {
			ma.lastUsed = r.Timestamp
		}
	}

	dayKeys := make([]string, 0, len(days))
	for k := range days {
		dayKeys = append(dayKeys, k)
	}
	sort.Strings(dayKeys)
	dailyOut := make([]map[string]any, 0, len(dayKeys))
	var peakTokens int
	var peakDate string
	for _, k := range dayKeys {
		da := days[k]
		if da.tokens >= peakTokens {
			peakTokens = da.tokens
			peakDate = k
		}
		dailyOut = append(dailyOut, map[string]any{
			"date":     k,
			"requests": da.requests,
			"tokens":   da.tokens,
			"cost":     math.Round(da.cost*1_000_000) / 1_000_000,
		})
	}

	buildPerfList := func(m map[string]*perfAgg, isModel bool) []map[string]any {
		out := make([]map[string]any, 0, len(m))
		for _, v := range m {
			sr := 100.0
			if v.requests > 0 {
				sr = math.Round(float64(v.requests-v.errors)/float64(v.requests)*10000) / 100
			}
			avgLat := int64(0)
			avgTtft := int64(0)
			if v.requests > 0 {
				avgLat = v.latSum / int64(v.requests)
				avgTtft = v.ttftSum / int64(v.requests)
			}
			item := map[string]any{
				"provider":         v.provider,
				"requests":         v.requests,
				"errors":           v.errors,
				"successRate":      sr,
				"avgLatencyMs":     avgLat,
				"avgTtftMs":        avgTtft,
				"avgSpeed":         0,
				"hasPerfData":      avgLat > 0,
				"score":            int(math.Round(sr)),
				"promptTokens":     v.pt,
				"completionTokens": v.ct,
				"cost":             math.Round(v.cost*1_000_000) / 1_000_000,
				"lastUsed":         v.lastUsed.UTC().Format(time.RFC3339),
			}
			if isModel {
				item["model"] = v.model
			} else {
				item["name"] = v.name
			}
			out = append(out, item)
		}
		return out
	}

	var topModel map[string]any
	var topTok int
	for _, v := range models {
		t := v.pt + v.ct
		if topModel == nil || t >= topTok {
			topTok = t
			topModel = map[string]any{
				"model":    v.model,
				"provider": v.provider,
				"tokens":   t,
			}
		}
	}

	overallSR := 100.0
	if totalReq > 0 {
		overallSR = math.Round(float64(totalReq-totalErr)/float64(totalReq)*10000) / 100
	}
	cacheHitRate := 0.0
	if totalTok > 0 {
		cacheHitRate = math.Round(float64(totalCached)/float64(totalTok)*1000) / 10
	}

	return map[string]any{
		"daily":  dailyOut,
		"nodes":  buildPerfList(nodes, false),
		"models": buildPerfList(models, true),
		"lifetime": map[string]any{
			"totalRequests": totalReq,
			"totalTokens":   totalTok,
			"peakTokens":    peakTokens,
			"peakDate":      peakDate,
			"currentStreak": len(dayKeys),
			"longestStreak": len(dayKeys),
			"topModel":      topModel,
			"cacheHitRate":  cacheHitRate,
			"successRate":   overallSR,
		},
	}
}

func (s *mockStore) getUsageByAPIKey(userID string) map[string]any {
	logs := s.filteredUsageLogs(userID)
	type keyAgg struct {
		id       string
		name     string
		requests int
		errors   int
		pt       int
		ct       int
		cached   int
		cost     float64
		lastUsed time.Time
	}
	byKey := make(map[string]*keyAgg)
	var totReq, totErr, totPT, totCT, totCached int
	var totCost float64

	for _, r := range logs {
		totReq++
		totPT += r.PromptTokens
		totCT += r.CompletionTokens
		totCached += r.CachedTokens
		totCost += r.Cost
		isErr := r.Status < 200 || r.Status >= 400
		if isErr {
			totErr++
		}
		if byKey[r.APIKeyID] == nil {
			byKey[r.APIKeyID] = &keyAgg{id: r.APIKeyID, name: r.APIKeyName}
		}
		ka := byKey[r.APIKeyID]
		ka.requests++
		if isErr {
			ka.errors++
		}
		ka.pt += r.PromptTokens
		ka.ct += r.CompletionTokens
		ka.cached += r.CachedTokens
		ka.cost += r.Cost
		if r.Timestamp.After(ka.lastUsed) {
			ka.lastUsed = r.Timestamp
		}
	}

	keysOut := make([]map[string]any, 0, len(byKey))
	for _, v := range byKey {
		keysOut = append(keysOut, map[string]any{
			"id":               v.id,
			"name":             v.name,
			"key":              v.id,
			"keyDisplay":       v.name,
			"active":           true,
			"requests":         v.requests,
			"errors":           v.errors,
			"promptTokens":     v.pt,
			"completionTokens": v.ct,
			"cachedTokens":     v.cached,
			"cost":             math.Round(v.cost*1_000_000) / 1_000_000,
			"lastUsed":         v.lastUsed.UTC().Format(time.RFC3339),
		})
	}

	return map[string]any{
		"period": "7d",
		"keys":   keysOut,
		"totals": map[string]any{
			"requests":         totReq,
			"errors":           totErr,
			"promptTokens":     totPT,
			"completionTokens": totCT,
			"cachedTokens":     totCached,
			"cost":             math.Round(totCost*1_000_000) / 1_000_000,
		},
	}
}
