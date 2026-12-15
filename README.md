# finalrouter

9Router dashboard UI served from a lightweight Go design server with a built-in mock API (`internal/mockapi`).

## Frontend Development (`web/`)

```bash
cd web
bun install
bun run dev       # Vite dev server
bun run preview   # Preview production build
bun run build     # Build & precompress assets into web/dist
```

## Go Design Server

The Go server embeds `web/dist` via `finalrouter/web` and serves mock JSON for `/api/`, `/usage/`, `/v1/`, `/admin/`, and `/health`.

```bash
go run ./cmd/server
```

By default it listens on `http://localhost:20130`. Override with `-addr` or `PORT`:

```bash
PORT=8080 go run ./cmd/server
# or
go run ./cmd/server -addr :8080
```

## Makefile Targets

- `make dev-web` — Start the Vite dev server in `web/`
- `make build-web` — Build and precompress the Svelte dashboard
- `make build-go` — Compile the Go binary to `bin/finalrouter`
- `make build` — Build the web assets and then compile the Go binary
- `make run` — Run `go run ./cmd/server`
