// Test-only loader for the provider catalog the Bun server serves.
/// <reference types="node" />
//
// The dashboard's provider list comes from web/src/api/providerCatalogData.json,
// so tests read that same file instead of keeping a TypeScript copy that would
// drift from what the server actually sends.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { ProviderCatalog, ProviderCatalogItem } from './providers'

export interface TestProviderCatalog {
  providers: ProviderCatalogItem[]
  noAuth: ProviderCatalogItem[]
}

export function loadTestProviderCatalog(): TestProviderCatalog {
  const path = resolve(import.meta.dirname, '..', 'api', 'providerCatalogData.json')
  const data = JSON.parse(readFileSync(path, 'utf8')) as ProviderCatalog
  return {
    providers: (data.sections ?? []).flatMap((section) => section.providers ?? []),
    noAuth: data.noAuth ?? [],
  }
}
