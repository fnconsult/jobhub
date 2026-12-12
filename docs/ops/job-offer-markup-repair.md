# Repairing the Job Offers stored with HTML tags in their text

_#1353. Terms: **Job Offer**, **Careers site**, **Recherche chez l'employeur** (`CONTEXT.md`)._

Before #1353, a posting whose JSON-LD `JobPosting` gave its `description` as escaped HTML (`&lt;p&gt;…&lt;/p&gt;`) was read into a text that kept its tags in clear (`<p>…</p><br /><p><b>…</b></p>`): « Texte de l'offre » showed them. `htmlToText` (`packages/shared/src/page-reading/html.ts`) now reads such HTML once more and gives its paragraphs. The Job Offers already stored keep their text until this repair rewrites it.

**Run per environment: first without `--apply`, then `--apply` only with the product owner's explicit go-ahead. Never in Production without the product owner.**

```sh
npm run db:repair-job-offer-markup              # dry run: lists the Job Offers whose text holds tags, changes nothing
npm run db:repair-job-offer-markup -- --apply   # rewrites their text, with the product owner's go-ahead
```

## What it prints

One line per Job Offer whose text holds HTML in clear (a closing tag such as `</p>`, or a line break `<br>`): its id and its text's length before and after. It quotes none of its text. Then a summary line: how many to repair (or repaired).

A text that only speaks of angle brackets (« salaire < 50 k€ », « C++ ») holds no tag and is not listed.

## What `--apply` does

- Rewrites `job_offer.content` alone, read once more with `htmlToText` (`repairJobOfferMarkup` in `apps/web/src/job-offers/markup-repair.ts`). Nothing else of the Job Offer changes: its title, fields, summary and `content_fingerprint` stay as they are, shared or private alike.
- Only from the text it read: a Job Offer captured again meanwhile is left for the next run.
- Idempotent: a repaired text holds no tag, so a second run lists nothing.

## On the VPS

The `migrate` image holds the script. From the environment's folder, as in [linkedin-job-offer-purge.md](linkedin-job-offer-purge.md#on-the-vps):

```sh
docker compose -f app/deploy/compose.yml -p "$JOBHUB_SLUG" --env-file .env run --rm --no-deps migrate \
  node_modules/.bin/tsx apps/web/scripts/repair-job-offer-markup.ts      # then again with --apply
```
