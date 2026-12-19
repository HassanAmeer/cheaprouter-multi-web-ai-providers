package main

import (
	"context"
	"errors"
	"flag"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"finalrouter/internal/mockapi"
	"finalrouter/web"
)

const (
	defaultListenPort        = "20130"
	defaultReadHeaderTimeout = 10 * time.Second
	defaultShutdownTimeout   = 5 * time.Second
)

func main() {
	defaultAddr := ":" + defaultListenPort
	if port := strings.TrimSpace(os.Getenv("PORT")); port != "" {
		if strings.HasPrefix(port, ":") {
			defaultAddr = port
		} else {
			defaultAddr = ":" + port
		}
	}

	addr := flag.String("addr", defaultAddr, "HTTP listen address (env: PORT)")
	flag.Parse()

	mux := http.NewServeMux()
	apiHandler := mockapi.Handler()
	webHandler := web.Handler()

	// Mount API, usage, OpenAI-compatible v1, admin, and health endpoints to mockapi.
	mux.Handle("/api/", apiHandler)
	mux.Handle("/usage/", apiHandler)
	mux.Handle("/v1/", apiHandler)
	mux.Handle("/admin/", apiHandler)
	mux.Handle("/health", apiHandler)

	// Mount embedded SPA dashboard on root.
	mux.Handle("/", webHandler)

	srv := &http.Server{
		Addr:              *addr,
		Handler:           mux,
		ReadHeaderTimeout: durationFromEnv("READ_HEADER_TIMEOUT", defaultReadHeaderTimeout),
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	go func() {
		log.Printf("finalrouter design server listening on %s", displayURL(*addr))
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("server error: %v", err)
		}
	}()

	<-ctx.Done()
	log.Println("shutting down server...")

	shutdownCtx, cancel := context.WithTimeout(context.Background(), durationFromEnv("SHUTDOWN_TIMEOUT", defaultShutdownTimeout))
	defer cancel()

	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Printf("graceful shutdown error: %v", err)
	}
}

// durationFromEnv lets an operator tune a timeout without a rebuild; an
// unparseable or non-positive value keeps the documented default.
func durationFromEnv(name string, fallback time.Duration) time.Duration {
	if raw := strings.TrimSpace(os.Getenv(name)); raw != "" {
		if d, err := time.ParseDuration(raw); err == nil && d > 0 {
			return d
		}
	}
	return fallback
}

func displayURL(addr string) string {
	if strings.HasPrefix(addr, ":") {
		return "http://localhost" + addr
	}
	if strings.HasPrefix(addr, "0.0.0.0:") {
		return "http://localhost:" + strings.TrimPrefix(addr, "0.0.0.0:")
	}
	return "http://" + addr
}
