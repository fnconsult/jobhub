# Repairing a Job Offer captured with a whole page's text

_#1303. Terms: **Job Offer**, **Capture**, **Listing page**, **Extension Event** (`CONTEXT.md`)._

Before #1303, a Capture of a posting shown over a list (a signed-in talent space's feed of recommendations, the posting open in a modal and named by `?jobId=…`) could read the whole page: menus, the other recommended postings, the footer. That text was kept as the Job Offer's text (`job_offer.content`, shared), and its summary, fields and Match Score were read from it. #1303 stops it (the extension keeps the posting's block alone, the server refuses a text that is not one posting's) and replaces such a text at the posting's next Capture from its address.

**Run per environment, for the Job Offer ids reported (never in a public issue): first without `--apply`, then `--apply` only with the product owner's explicit go-ahead. Never in Production without the product owner.**

```sh
npm run db:repair-job-offer-capture -- <job offer id>            # dry run: how it was captured, changes nothing
npm run db:repair-job-offer-capture -- <job offer id> --apply    # marks it « à recapturer », with the product owner's go-ahead
```

## What it prints

One line per id, read-only, naming no one and quoting none of its text:

- `path`: `extension` when an Extension Event `capture` names it (the extension captured it), `server_read` when its Provenance records a page read (a Job Offer link, Job discovery), else `unknown`.
- `capturedBy`: `candidate`, or `guest_only` while only Guests captured it.
- `extensionCaptures`: each Capture by the extension, its date, Extension Version and whether a Candidate made it (never who).
- `source`: the host, path and query parameter names of its address (not their values), and `postingNamedByQuery`: the posting is named by the query alone, so the page is a list or an app the posting opens over.
- `content`: its length and `problem`: `several_postings` or `too_long` when its text is not one posting's (`postingContentProblem`), null otherwise.

Then a summary line: marked (or to mark) « à recapturer », already marked, not found.

## What `--apply` does

- Sets `recapture_needed_at` on each Job Offer not yet marked. Its text is left as is; nothing is deleted.
- The Job Offer's page and its Application then invite the Candidate to capture it again from its site with the extension.
- That Capture, from the same address, replaces its text with the posting's alone and has its summary and fields read again (`capture` in `apps/web/src/job-offers/index.ts`). A text stored before #1303 that reads as several postings is replaced the same way, marked or not.

## On the VPS

The `migrate` image holds the script. From the environment's folder, as in [linkedin-job-offer-purge.md](linkedin-job-offer-purge.md#on-the-vps):

```sh
docker compose -f app/deploy/compose.yml -p "$JOBHUB_SLUG" --env-file .env run --rm --no-deps migrate \
  node_modules/.bin/tsx apps/web/scripts/repair-job-offer-capture.ts <job offer id>     # then again with --apply
```
