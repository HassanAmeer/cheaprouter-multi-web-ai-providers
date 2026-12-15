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

func main() {
	defaultAddr := ":20130"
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
		ReadHeaderTimeout: 10 * time.Second,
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

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Printf("graceful shutdown error: %v", err)
	}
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
