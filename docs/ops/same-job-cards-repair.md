# Grouping the « même poste » cards already in the Offer boxes

_#1385. Terms: **Job Offer**, **Offer box entry**, **Arrival**, **Même poste**, **Provenance rule** (`CONTEXT.md`); decision: ADR-0013, its « même poste » amendment._

Before #1385, each Job Offer that reached a Candidate made its own Offer box entry, so one job published on two job boards (a Recherche finding it on one, a Job Digest on the other) made two cards in the Boîte de réception. An Arrival now makes a Job Offer « même poste » as a card (same employer, title and place, a concordant contract type: `sameJob` in `apps/web/src/offer-box/same-job.ts`) a copy of that card. The entries already stored stay apart until this repair groups them.

**Run per environment: first without `--apply`, then `--apply` only with the product owner's explicit go-ahead. Never in Production without the product owner.**

```sh
npm run db:repair-same-job-cards              # dry run: lists the cards to group, changes nothing
npm run db:repair-same-job-cards -- --apply   # groups them, with the product owner's go-ahead
```

## What it prints

One line per card to group: the id of the entry that stays, the ids of the entries that join it, and the card's decision (`followed`, `dismissed`, `later` or `to_handle`). It names no Candidate and quotes no offer. Then a summary line: how many cards and entries.

## What `--apply` does

`repairSameJobCards` in `apps/web/src/offer-box/same-job-repair.ts`, one transaction per card:

- Each Candidate's box alone. The shared Job Offers are never changed or merged, and another Candidate's box is never read with theirs.
- The card is the entry of the first Arrival: its Profile and its Job Offer (title, « Lire l'offre ») stay. Each later entry « même poste » joins it: its Job Offer, and its own copies, become the card's copies (`offer_box_copy`), its sources join the card's at their earliest date, and the entry is deleted.
- The card keeps its strongest decision: « Suivie » (an Application of any copy; a dismissal is then cleared, as following one does) > « Écartée » (its Dismissal reason and date) > « Plus tard » (the latest date) > à traiter.
- Idempotent: a second run lists nothing.

## On the VPS

The `migrate` image holds the script. From the environment's folder, as in [linkedin-job-offer-purge.md](linkedin-job-offer-purge.md#on-the-vps):

```sh
docker compose -f app/deploy/compose.yml -p "$JOBHUB_SLUG" --env-file .env run --rm --no-deps migrate \
  node_modules/.bin/tsx apps/web/scripts/repair-same-job-cards.ts      # then again with --apply
```
