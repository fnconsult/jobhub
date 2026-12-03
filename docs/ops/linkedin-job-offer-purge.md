# Purging LinkedIn's surroundings from the Job Offers already stored

_#1224, after #1210 / #1211. Terms: **Job Offer**, **Capture**, **Application** (`CONTEXT.md`)._

Up to Extension Version 0.2.4, a Capture on LinkedIn read the whole pane, not only the posting: its hiring team, « Infos exclusives… Généré par Bing », « À propos de l'entreprise » and « Contenu populaire des employés », whose posts name employees. That text was kept as the Job Offer's text (`job_offer.content`, shared), and an AI read its fields from it (the employer's « 30 years of experience » taken for the years asked). #1211 stopped it and replaces such a text at the posting's next Capture. This script cleans the ones never captured again. The product owner decided the purge on 2026-12-02.

**Run once per environment (staging, then production), after #1224 is deployed there: first a dry run, then `--apply`, only with the product owner's explicit go-ahead.**

```sh
npm run db:purge-linkedin-job-offers                 # dry run: counts what it would do, changes nothing
npm run db:purge-linkedin-job-offers -- --apply      # purges, with the product owner's go-ahead
```

## What it does

- **Only LinkedIn's Job Offers** (`linkedin.com/jobs/…`) whose text holds one of LinkedIn's blocks. Each block is found by a line that starts it (`holdsLinkedInSurroundings`, `apps/web/src/job-offers/linkedin-surroundings.ts`), never by a sentence of the posting. « À propos de l'entreprise » counts only when a line just after it counts the company's followers, as LinkedIn's box does. An employer's own heading is left alone.
- **Cleaned**: the text keeps its top card (title, employer, place, contract, workplace) and its description, from « À propos de l'offre d'emploi » (« About the job ») to the first block after it. The blocks and every name in them go.
- **Read again**: what an AI read from the old text (skills, years asked, summary) is set aside. It is read again from the clean text when its Application is next opened (its summary and fields) or at its next Match Score. A Match Score is worked out each time it is shown, so it follows.
- **To recapture**: with no description worth reading once the blocks are out (none, or under 80 characters), its text is emptied and it is marked `recapture_needed_at`. Its next Capture from the extension gives its text back.
- **Never deleted**: no Job Offer, no Application. A clean text another Job Offer already has gets a fingerprint of its own, so the two are never merged.
- **Idempotent**: a text already purged holds no block, so a second run finds nothing to do. A text that changed between the read and the write is counted « changées entre-temps » and left for the next run.
- **It logs counts and Job Offer ids only, never a text.** Each line reads `à nettoyer <id>`, `à recapturer <id>` (`nettoyée` once applied), then a summary line: offers read, to clean, to recapture, without a block, changed meanwhile. Nothing is kept of the text removed: the purge cannot be undone.

## On the VPS

The `migrate` image holds the script. From the environment's folder, with the environment's names set as in [consumption-backfill.md](consumption-backfill.md#on-the-vps):

```sh
docker compose -f app/deploy/compose.yml -p "$JOBHUB_SLUG" --env-file .env run --rm --no-deps migrate \
  node_modules/.bin/tsx apps/web/scripts/purge-linkedin-job-offers.ts            # then again with --apply
```

## Staging from GitHub, without the VPS

For the Beta only, the `purge-linkedin-job-offers.yml` workflow runs the **dry run** over SSH, with the `staging` Environment's secrets, as `retitle-job-offers.yml` does. It uses the `migrate` image of the commit the Beta serves, so the Beta must serve #1224 first. It has no way to `--apply`.

```sh
gh workflow run purge-linkedin-job-offers.yml
```

The counts are in the run's log.
