# The Target Company search is free, bounded and a worker job per Profile

Decided in #1214 (relates to ADR-0007, ADR-0046, #1157).

- **Free sources only.** La Bonne Boite for the Domains (ROME jobs of those Domains, 30 km around each place) and the company register for the Sectors and Subsectors (active, 10 employees or more, per département). No web search, no AI, no paid provider: no Plan quota and no Consumption. Only codes and places leave Jobbbox, nothing of the Candidate.
- **The bound is the guard.** At most 20 new companies per search, La Bonne Boite at least half, each place's best in turn; one search at a time and one an hour per Profile. A search the worker never answers counts as failed after 15 minutes; if the queue refuses it, the Candidate retries at once.
- **A company is added once.** A company the Profile holds, set aside included, is never added again; one both sources return keeps La Bonne Boite's hiring score. Sole traders from La Bonne Boite are checked by SIREN in the register and dropped (ADR-0007).
- **Origin `search`.** Found companies are ordinary Target Companies with origin `search` and their source; the monthly La Bonne Boite refresh keeps them. The Data export keeps their form and adds the Profile's `targetCompanySearch`, because every table tied to a Candidate is exported.
- **Subsector fallback.** If the register refuses a Subsector code on `activite_principale`, the search asks by Sector and keeps that Subsector's companies.
