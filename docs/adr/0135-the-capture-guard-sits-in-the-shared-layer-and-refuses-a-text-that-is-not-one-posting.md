# The Capture guard sits in the shared layer and refuses a text that is not one posting

Status: accepted (#1303)

## Decision

- `postingContentProblem` (`packages/shared/src/posting-content.ts`) decides whether a Capture's text is one posting. The extension checks it before sending; `JobOffers.capture` checks it on every path. One rule, two callers, so they cannot drift.
- A text is refused, never truncated: a cut text keeps a list's first offers and loses the posting. It is `too_long` above 30,000 characters (as much as the AI reads of a page) or `several_postings`. The API answers 400 on `content`; the server logs the site name only.
- When the extension cannot isolate one offer, it sends nothing and says so (`extension.noPostingIsolated`).

## Consequences

- The extension's former cut at 100,000 characters is gone: such a text is refused.
- A stored Job Offer whose text fails the guard, or that is marked `recapture_needed_at`, has its text replaced by the next Capture from its address, on any site (`npm run db:repair-job-offer-capture`, `docs/ops/job-offer-capture-repair.md`).
