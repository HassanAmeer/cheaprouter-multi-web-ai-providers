# Cheap Voices — Free Voice, Streaming & Cloning Website (Go + Svelte)

Standalone landing page + interactive TTS & Voice Cloning studio built with **Go** (`net/http` backend proxy) and **Svelte 5 + Vite + Tailwind CSS v4**.

## Structure
- `main.go` / `go.mod` — Go HTTP server serving `web/dist` + proxying `/api/tts/*` to the router (`ROUTER_URL`, default `http://localhost:20131`).
- `web/` — Svelte 5 frontend featuring the emerald-green plush hero banner transitioning smoothly to pure black footer.

## Build & Run
```bash
# 1. Build Svelte frontend
cd web && bun install && bun run build && cd ..

# 2. Run Go server
ROUTER_URL=http://localhost:20131 PORT=8090 go run .
```

## Development Mode (Frontend)
```bash
cd web && bun run dev
```
