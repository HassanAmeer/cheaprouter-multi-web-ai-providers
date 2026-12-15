.PHONY: build-web dev-web build-go run build

build-web:
	cd web && bun run build

dev-web:
	cd web && bun run dev

build-go:
	go build -o bin/finalrouter ./cmd/server

run:
	go run ./cmd/server

build: build-web build-go
