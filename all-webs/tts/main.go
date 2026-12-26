package main

import (
	"bytes"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

func getenv(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func main() {
	port := getenv("PORT", "8090")
	routerURL := strings.TrimRight(getenv("ROUTER_URL", "http://localhost:20131"), "/")
	apiKey := getenv("ROUTER_API_KEY", "")
	distDir := getenv("DIST_DIR", "./web/dist")

	client := &http.Client{Timeout: 120 * time.Second}
	streamClient := &http.Client{Timeout: 0}
	mux := http.NewServeMux()

	proxyRequest := func(w http.ResponseWriter, r *http.Request, targetURL string, streaming bool) {
		bodyBytes, err := io.ReadAll(r.Body)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": map[string]string{"message": "Failed to read request body"}})
			return
		}
		req, err := http.NewRequestWithContext(r.Context(), r.Method, targetURL, bytes.NewReader(bodyBytes))
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]any{"error": map[string]string{"message": err.Error()}})
			return
		}
		if ct := r.Header.Get("Content-Type"); ct != "" {
			req.Header.Set("Content-Type", ct)
		} else if len(bodyBytes) > 0 {
			req.Header.Set("Content-Type", "application/json")
		}
		if auth := r.Header.Get("Authorization"); auth != "" {
			req.Header.Set("Authorization", auth)
		} else if apiKey != "" {
			req.Header.Set("Authorization", "Bearer "+apiKey)
		}
		if pid := r.Header.Get("X-Project-Id"); pid != "" {
			req.Header.Set("X-Project-Id", pid)
		}

		c := client
		if streaming {
			c = streamClient
		}
		resp, err := c.Do(req)
		if err != nil {
			writeJSON(w, http.StatusBadGateway, map[string]any{"error": map[string]string{"message": "Router unreachable: " + err.Error()}})
			return
		}
		defer resp.Body.Close()

		for _, h := range []string{"Content-Type", "Content-Length", "Cache-Control"} {
			if v := resp.Header.Get(h); v != "" {
				w.Header().Set(h, v)
			}
		}
		w.WriteHeader(resp.StatusCode)

		if streaming {
			flusher, ok := w.(http.Flusher)
			buf := make([]byte, 4096)
			for {
				n, readErr := resp.Body.Read(buf)
				if n > 0 {
					_, _ = w.Write(buf[:n])
					if ok {
						flusher.Flush()
					}
				}
				if readErr != nil {
					break
				}
			}
			return
		}
		_, _ = io.Copy(w, resp.Body)
	}

	mux.HandleFunc("/api/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":     true,
			"model":  "spoken-tts-25",
			"cost":   "free",
			"router": routerURL,
		})
	})

	mux.HandleFunc("/api/tts/voices", func(w http.ResponseWriter, r *http.Request) {
		proxyRequest(w, r, routerURL+"/v1/audio/voices?model=spoken-tts-25", false)
	})

	mux.HandleFunc("/api/tts/speech", func(w http.ResponseWriter, r *http.Request) {
		qs := r.URL.RawQuery
		target := routerURL + "/v1/audio/speech"
		if qs != "" {
			target += "?" + qs
		}
		proxyRequest(w, r, target, false)
	})

	mux.HandleFunc("/api/tts/stream", func(w http.ResponseWriter, r *http.Request) {
		proxyRequest(w, r, routerURL+"/v1/audio/speech", true)
	})

	mux.HandleFunc("/api/tts/clones", func(w http.ResponseWriter, r *http.Request) {
		qs := r.URL.RawQuery
		target := routerURL + "/api/media-providers/builtin/spoken-tts-25/clones"
		if qs != "" {
			target += "?" + qs
		}
		proxyRequest(w, r, target, false)
	})

	mux.HandleFunc("/api/tts/clone/save", func(w http.ResponseWriter, r *http.Request) {
		proxyRequest(w, r, routerURL+"/api/media-providers/builtin/spoken-tts-25/clone/save", false)
	})

	mux.HandleFunc("/api/tts/clone/audio", func(w http.ResponseWriter, r *http.Request) {
		qs := r.URL.RawQuery
		target := routerURL + "/api/media-providers/builtin/spoken-tts-25/clone/audio"
		if qs != "" {
			target += "?" + qs
		}
		proxyRequest(w, r, target, false)
	})

	// Static Svelte SPA serving
	fileServer := http.FileServer(http.Dir(distDir))
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		cleanPath := filepath.Clean(strings.TrimPrefix(r.URL.Path, "/"))
		if cleanPath == "." || cleanPath == "" {
			http.ServeFile(w, r, filepath.Join(distDir, "index.html"))
			return
		}
		fullPath := filepath.Join(distDir, cleanPath)
		if info, err := os.Stat(fullPath); err == nil && !info.IsDir() {
			fileServer.ServeHTTP(w, r)
			return
		}
		http.ServeFile(w, r, filepath.Join(distDir, "index.html"))
	})

	addr := ":" + port
	log.Printf("VoiceFlow TTS (Go + Svelte) listening on http://localhost%s (router: %s)", addr, routerURL)
	if err := http.ListenAndServe(addr, mux); err != nil {
		log.Fatal(err)
	}
}
