# Reading the text of the Job Offers stored before #1382

_#1382. Terms: **Job Offer**, **Match Score**, **Provenance**, **Job Search** (`CONTEXT.md`)._

Since #1382, a Job Search reads, once, the text of a Job Offer it finds stored or shows when it lacks a required field (skills, years of experience, place, salary, contract type) and was never read: at the end of its run (`apps/worker/src/job-discovery`), or in the worker when its results page first shows it (`job-offers.read-text` queue, `apps/web/src/job-offers/text-reading.ts`; the page never calls the AI). The Job Offers stored before, never found again, keep « Non comparable » on those criteria until this catch-up reads them.

**Run per environment: first without `--apply`, then `--apply` only with the product owner's explicit go-ahead. Never in Production without the product owner.**

```sh
npm run db:backfill-job-offer-texts                            # dry run: lists them, calls no AI, changes nothing
npm run db:backfill-job-offer-texts -- --apply                 # reads them, cap 5 €, with the product owner's go-ahead
npm run db:backfill-job-offer-texts -- --apply --max-eur=2     # another cap on cost
```

## Which Job Offers

Published (not expired), shared (never one private to a Candidate, ADR-0049), postings (no Spontaneous Application), lacking a required field, and never read (`text_read_at` empty). The most recent first. Remote work alone missing does not count, as at capture (#1357).

## What it prints

One line per Job Offer (its id: « à lire », « lue » or « échec » with the reason), a line per batch of 20 with what it spent, then a summary: how many to read, read, failed, and the cost against the cap. It quotes no text.

## What `--apply` does

- Reads each Job Offer's title and text with the `offer_analysis` task (by default Claude's direct API, outside the EU; its summary and sector too while the « job-offer-reading » task Playbook is served), in the name of no Candidate: AI Usage records each call with no Candidate. Nothing else is sent: no CV, no Candidate.
- Stores what the text states in the fields the Job Offer lacks, never replacing one stated (`fillFromText`), marks it read and adds the reading to its Provenance.
- **Cap on cost: 5 € by default** (`--max-eur`), the cost AI Usage records. At about 0.01 € a reading (Claude Sonnet: the rules and a posting of 3,000 characters in, a short reply out), 5 € reads about 500 Job Offers. It stops before the next reading once the cap is spent; run it again for the rest.
- A reading that fails (no key, provider down, unreadable reply) is counted « échec » and left: the next run reads it again.
- Idempotent: a Job Offer read is never listed again.
- It ends up to 10 s after its last reading, the time for AI Usage to be written.

## On the VPS

The `migrate` image holds the script. From the environment's folder, as in [linkedin-job-offer-purge.md](linkedin-job-offer-purge.md#on-the-vps):

```sh
docker compose -f app/deploy/compose.yml -p "$JOBHUB_SLUG" --env-file .env run --rm --no-deps migrate \
  node_modules/.bin/tsx apps/web/scripts/backfill-job-offer-texts.ts      # then again with --apply
```
