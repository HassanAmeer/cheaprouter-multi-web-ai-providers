# Pending Work

- [ ] **Database Indexing Review & Optimization**
  - Audit all live SQLite tables in `data/finalrouter.db` (`api_keys`, `cache_entries`, `combos`, `dev_debug_trace_logs`, `max_upstream_providers_req`, `pipe_models`, `plans`, `projects`, `providers`, `rate_limit_events`, `settings`, `usage_logs`, `users`).
  - Add missing indexes on frequently queried columns (e.g., `projectId`, `userId`, `providerId`, `createdAt`, `bucket`) so performance stays fast and smooth as data grows.
