# The Match Score's location counts a commune in its département and région, from the places held in shared, never from a network call

Status: accepted (product owner, 2026-12-12, #1354; PR #1356). Reuses ADR-0002 (no call made for a score).

An offer at « Antony (92002) » scored « Ne correspond pas » on Lieu against a search on Île-de-France: the Lieu criterion compared text only, and a commune is not written like its région.

## Decision

- **Geography first, text after.** `scoreLocation` checks full remote, then `isWithinPlace(offer, wanted)`, then the former text comparison. Geography can only add matches: every text case that matched still matches.
- **A commune counts in its département, its région and France.** `isWithinPlace` is true for the same commune, or a place inside the wanted département, région or « France ». It is false when either place is not a French one with a known département or région (a foreign city, a commune named alone that is not a large city): such places stay compared as text.
- **No network call.** The Match Score is recomputed on every read; the places come from the table in `@jobhub/shared/french-places`, not from geo.api.gouv.fr.
- **`french-places` moves from the worker to `@jobhub/shared`**, shared by the Match Score, the Employer lookup and Fantastic.jobs. Its behaviour is unchanged.
- **A Job Offer's location read from JSON-LD is written « Commune (département) »**, never the raw postcode (`departementOfCode`: 97x overseas, 2A/2B for Corsica). A code giving no département (foreign, Monaco) is kept as it is.

## Consequences

- Stored offers match as soon as this ships, since the score is recomputed on every read. Two things stay frozen: the integer `match_score` of a received-email row, written when the email was read, and the location text of offers already read, until they are read again.
