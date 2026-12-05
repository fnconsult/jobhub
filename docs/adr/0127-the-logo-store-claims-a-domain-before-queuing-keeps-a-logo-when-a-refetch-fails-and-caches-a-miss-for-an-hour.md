# The logo store claims a domain before queuing, keeps a logo when a refetch fails and caches a miss for an hour

Status: accepted (2026-12-04, #1262). Details ADR-0126 §2 and §3; changes none of its decisions.

## Decision

1. **One fetch at a time per domain is kept by the database.** `enqueue` claims the domain in `entity_logo` (a row, with `requested_at`) before it queues the `entity-logo-fetch` job, so two callers cannot queue the same domain. The job queue is not relied on for it. `requested_at` is the column ADR-0126 §3 does not list: a fetch queued more than an hour ago and never finished may be queued again.
2. **A failed refetch keeps the logo.** When a domain already has a logo and its refetch fails, the logo stays (`status` stays `ok`) and the fetch is tried again 30 days later. Only a domain with no logo ever gets `none`.
3. **A miss is cached for one hour.** The route's 404 carries `public, max-age=3600`, so a logo fetched later shows within the hour. A logo stored keeps its 7 days.
4. **Images over 2048 × 2048 px are refused**, with those animated or under 32 px (ADR-0126 §3 said « oversized »).

## Consequences

- Nothing calls `enqueueEntityLogo` yet; the tickets that give an entity a domain do. A guard test fails if a page, a layout or the logo route ever queues a fetch.
- The first live check is `npm run logos:fetch -- <domain>` on the Beta.
