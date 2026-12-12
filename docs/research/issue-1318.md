# Issue #1318: Fantastic.jobs `active-ats` organization filter

Date: 2026-12-11. Status: **primary source not reached; organization filter unverified.**

## Question

Does `active-ats` offer a reliable filter by organization (the first point of "Attendu" of #1318)?

## What could be checked

- `developer.fantastic.jobs` did not resolve from this session (host outside the allowed network domains), so the API reference could not be re-read.
- Repo knowledge from earlier readings (`docs/research/issue-243.md`, `apps/worker/src/job-discovery/fantastic-jobs/api.ts`):
  - Jobs credits: 1 per job returned on `active-ats`; API request credits: 1 per call, hard limit.
  - Quota headers on every answer: `x-api-jobs-remaining`, `x-api-requests-remaining`, `x-api-next-billing-date`, `retry-after` on 429 (already read by `readUsage`).
  - `title`, `location`, `date_posted_gte`, `limit` (max 1000), `description_format` are already used.
  - Job discovery sends no organization filter today; nothing in the repo documents one.

## Not verified (do not assume)

- The existence, name, syntax and matching mode (exact or partial) of an organization filter on `active-ats`.
- Whether the filter takes a name or an ATS organization identifier.

## Recommendation

Apply the fallback the issue already provides: unless the docs are re-read and show a reliable filter, the step filters on the returned `organization` name (normalized comparison) with a precise title and location, and the PR says so. In every case the number of jobs requested is `min(setting, MAX_LIMIT)`, which bounds the credit cost (1 per job returned) and keeps within ADR-0031 quota guard.

## To do before implementing

Allow `developer.fantastic.jobs` in the session network, or have a human read the `active-ats` reference, and replace the "Not verified" section.
