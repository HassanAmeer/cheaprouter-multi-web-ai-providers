.PHONY: build-web dev-web run build

build-web:
	cd web && bun run build

dev-web:
	cd web && bun run dev

run:
	bun server/index.ts

build: build-web
