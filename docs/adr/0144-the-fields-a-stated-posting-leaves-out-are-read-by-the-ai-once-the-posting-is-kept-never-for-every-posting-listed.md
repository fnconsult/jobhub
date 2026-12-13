# The fields a stated posting leaves out are read by the AI once the posting is kept, never for every posting listed

Status: accepted (issue #1357, PR #1361). Reuses ADR-0002 (polite reading), ADR-0136 (Employer lookup) and ADR-0143.

A posting read from a JobPosting JSON-LD or an ATS's API (a **stated posting**) often leaves out its contract type, salary, years of experience or skills, so its Match Score showed « Non comparable ».

## Decision

- **One module decides.** `completeOfferFields` (`apps/worker/src/offer-fields.ts`) lists the missing fields (skills, years of experience, place, salary, contract type, remote work) and calls `readOfferFields` (task `offer_analysis`) only when at least one is missing. What the source states always wins; a failed AI read returns the posting unchanged.
- **Only the kept posting is read.** The Employer lookup completes the posting it matched (after `employer_match`, step `read_job_page`, no Candidate); Job discovery completes an ATS posting in `capture`, after the age rule (AI Usage under the Candidate running the search). A listing page or an ATS board can hold hundreds of postings: completing inside the reader gave 6 AI calls instead of 2 in the lookup's tests. The cost: matching still sees the JSON-LD as published.
- **Job discovery's general JSON-LD pages are not completed** (any web result, a page found through a Target Company's web search): the issue names the careers-site reader and the ATS only, and it would add one AI call per offer captured. Amended by #1363: a Target Company's careers page without ATS is completed too (its JobPosting, once captured), and so are a Fantastic.jobs posting captured by Job discovery and the one the Employer lookup keeps at its last resort (of no Candidate), still only the kept posting, never every posting of the page or the feed.
- **Lever's `categories.commitment` is the contract type**, read like a JSON-LD `employmentType`; « Full Time » alone gives none (https://github.com/lever/postings-api). Greenhouse's and Ashby's documentation could not be read (hosts blocked), so no field is read from them; the AI fills in. Teamtailor's public feed documents no contract or salary field.
- **Privacy.** Only the posting's public text goes to the `offer_analysis` provider (Claude's direct API, outside the EU), already used for alert links (#973) and the lookup's pages without JSON-LD (#1316); no email, no Candidate data. See `docs/privacy/register.md`.
- Job Offers already stored are not repaired.
