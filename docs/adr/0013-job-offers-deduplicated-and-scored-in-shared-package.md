# Job Offers are deduplicated on capture and the Match Score is computed in the shared package

A captured Job Offer is deduplicated by its normalised source URL (ignoring "www", trailing slash, fragment and tracking parameters) or by a fingerprint of its content (ignoring case and spacing). Capturing a posting again returns the Job Offer stored first and ignores the new content, so one Job Offer can be referenced by many Candidates and Guests without copies.

The Match Score is a pure function (`scoreMatch`) in the shared package, with fixed rules rather than an AI task, so the extension's Guest flow and the web app score identically and a CV can be scored without being stored (ADR-0003).

## Amendment: the Job Offer's text read by an AI when its structured data is not enough (issue #94)

A Job Offer captured from a page without JobPosting data has only a title and its text, so every criterion was unknown (a score of 0) or one was (a confident 100). The scoring rules stay fixed and in `scoreMatch`; what changes is what they are given. When a Match Score asked for at `POST /api/match-score` is not a reliable 70 or more and the Job Offer lacks a detail a criterion needs, the `offer_analysis` AI task (public posting text only, ADR-0007) reads the Job Offer's title and text for the missing fields, which are kept on the Job Offer once and for all (never replacing a stated field), and the CV is scored again by the same rules. No AI judges the fit: the breakdown stays explained and identical wherever the Job Offer is scored, and no CV or identity is sent anywhere. The Job Offer page, Job Searches and Job Digests keep scoring synchronously from what is stored, so they benefit from a reading once it is done. If the AI fails or takes more than 20 seconds, the first-phase score is returned, flagged `offerTextUnread`; a slow reading is still kept when it finishes.

## Amendment: « même poste », one card in a Candidate's Offer box without merging the Job Offers (issue #1385)

A Job Offer is a duplicate only when its address or its exact text is (above), so one job published on two job boards is two Job Offers, with two addresses, two slightly different texts and two Match Scores. Before this amendment each reached the Candidate's Offer box as its own Offer box entry: the same job was two cards.

Two Job Offers the Candidate can see are now **« même poste »** when their employer (read without case, accents, punctuation or legal form such as « SA », « SAS », « Group »; or the same `employer_domain` when both give one), their title (read without case, accents, punctuation or gender suffix such as « H/F », « F/H », « (H/F) », « M/F », « H/F/X »), their place (read without the department or postal code: « Paris (75) » is « Paris ») agree, and their contract type is the same or missing on one side. Without an employer or a title nothing is « même poste ». It is a Provenance rule (`sameJob`, `apps/web/src/offer-box/same-job.ts`), no AI.

**The rule groups the cards of one Candidate; it never merges Job Offers.** The deduplication above stays exact: two shared Job Offers « même poste » stay two Job Offers, for every Candidate and Guest, because two posts of the same title at a large employer can be two real jobs, and a wrong grouping must touch one card of one Candidate rather than a Job Offer everyone references. Only the Job Offers the Candidate sees are compared (a Private Job Offer only with theirs, ADR-0049).

What it changes:

- **Offer box entry.** A Job Offer « même poste » as one already in the Candidate's Offer box (an entry's, or a copy's) makes no entry: it joins that card as a copy (`offer_box_copy`, one row per Candidate and Job Offer), its source added as for the same Job Offer. The card keeps its first copy (title, « Lire l'offre », Profile, day), shows a « Voir l'offre sur … » for each copy (three at most) and reads the best copy's Match Score.
- **One decision for the card.** « Écarter », « Plus tard » and « Suivre » are the card's: « Écartée » makes every copy already seen (`dismissedJobOffers`), an Application of any copy makes the card « Suivie », a copy arriving after a decision takes it, and the card counts once in `offersToHandle`.
- **Email intake.** An alert's offer « même poste » as one of the Candidate's entries or Applications is « déjà vue ».
- **Job Digest.** The message lists one job published on several sites once, its best-scored copy.
- **Entries stored before.** `npm run db:repair-same-job-cards` groups them (dry run by default, `--apply` with the product owner), keeping the card's strongest decision: « Suivie » > « Écartée » > « Plus tard » > à traiter ([docs/ops/same-job-cards-repair.md](../ops/same-job-cards-repair.md)).

Consequence: a Job Offer may now be reached in a Candidate's Offer box as an entry's own or as a copy, so every query asking whether a Candidate holds a Job Offer reads both (`holds`, `jobOffersOf` in `apps/web/src/offer-box/index.ts`).
