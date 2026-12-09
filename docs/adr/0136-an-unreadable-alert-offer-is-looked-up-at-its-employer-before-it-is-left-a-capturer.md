# An unreadable alert offer is looked up at its employer before it is left « À capturer »

Status: accepted (product owner, 2026-12-09, grilling session without code). Amends ADR-0124 (« À capturer » entries) and the Email intake reading of ADR-0049 and ADR-0052. Reuses ADR-0002 (polite reading), ADR-0007 (what leaves for a search outside the EU), ADR-0046 (Careers sites, a shared register), ADR-0128 (Official domain, never guessed) and ADR-0031 (Fantastic.jobs' quotas). Tracking issue and tickets: see the « Recherche chez l'employeur » tracking issue.

An offer of a job-board alert often links to a site Jobbbox never reads (LinkedIn, Indeed, Glassdoor: Forbidden sites) or to a page it cannot read (robots, bot protection, a sign-in). Today it becomes an « À capturer » entry: « Non classée », no Match Score, and the Candidate has to open it and capture it with the extension. The same posting is very often published by its employer, on its own careers page or its ATS, where Jobbbox may read it. The product owner wants Jobbbox to look for it there before giving up, and to keep the job board's link only when everything fails.

## Decision

- **Employer lookup** (« Recherche chez l'employeur »): for an offer of an **alert** (kind « alerte ») whose link is on a Forbidden site or whose public source could not be read, Email intake looks for the same posting at the company the email names for it, before it records the offer as « À capturer ». Never for a recruiter's message: its offers are private to the Candidate (ADR-0049).
- **Synchronous, in the email's reading try.** The lookup runs inside the reading of the Received offer email, offer by offer, before the Match Score. No separate job.
  - A **transient failure** (the company register, the web search, a site or an ATS API did not answer or timed out) throws like an unread source today: the email is tried again (MAX_READING_TRIES, 10 minutes apart). On the last try, the offer is « À capturer » and the email's other offers are recorded.
  - A **definite answer** never retries the email: no company named, not a company in the register, no careers site found, no matching posting, several matching postings, the daily cap reached, the source switched off. The offer is « À capturer » at once.
  - The **lookup memory** (below) means a try again never repeats what an earlier try already settled.
- **Who is looked up**: the company the email names for the offer: its employer, else the intermediary (agency, consultancy, temp agency) that publishes it. An intermediary often publishes the posting on its own site or ATS, so it is looked up the same way, and the offer then says « Trouvée sur le site du recruteur ».
- **The chain, cheapest and surest first, stopping at the first posting found:**
  1. **Company register** (recherche-entreprises, in the EU): the name gives a company key (SIREN, else the name key) and says whether it is a company.
  2. **What Jobbbox already knows** for that key: its Careers site (`company_careers_site`, ADR-0046), else its Official domain when it came from `admin`, `dossier` or `careers_site` (ADR-0128). The careers site is read: an ATS board through its public API, else as a Listing page.
  3. **One web search « title + company »**, as a Target Company's visit does, only once the register lists it as a company (ADR-0007: a sole trader's name is a private person's and never leaves). Its results are read like any others; a Careers site they show is kept for the company (`keepCareersSite`, which also offers it as Official domain `careers_site`).
  4. **Fantastic.jobs, last**: one search of its `active-ats` API filtered on the organisation and the title (its ticket first confirms the API's organisation filter; Job discovery sends none today), under its quota guard (ADR-0031), asking for a handful of jobs at most.
  No AI call ever guesses a domain or a careers site (ADR-0128).
- **ATS read in the first delivery**: those read today (Greenhouse, Lever, Ashby through their public APIs; Welcome to the Jungle; a careers page on the company's own domain, through its JSON-LD JobPosting or the AI page reading) **and** SmartRecruiters, Teamtailor and Workday. Each new ATS is a Tool of the catalog with its own ticket, which first checks its terms of use and its robots.txt and records what it found in the Tool. An ATS whose terms forbid automated reading is not read and is treated as a Forbidden site by the lookup, without holding back the others. Always: robots.txt, giving up at bot protection or a sign-in (ADR-0002), only the employer's own board, never a list of an ATS's employers. A domain's sitemap is not read.
- **Matching, rules only, one posting or none.** A posting found is the alert's offer only when all of these hold:
  - it is on the company's own board, site or Official domain (or the intermediary's);
  - its title equals the email's title once both are normalised (case, accents, punctuation, « H/F » and gender marks, the words that tell no jobs apart);
  - its place is the same commune as the email's, or the same département when the email names only a département or a region; a remote posting matches an email saying remote;
  - it was published no later than the email was received and is no older than the posting age rule (30 days, `isPostingTooOld`).
  When **several** postings match (the same job in several cities, reposts), none is chosen: the offer stays « À capturer ». No AI arbitration.
- **What the Candidate sees.** A posting found becomes the offer, as if its link had been read: a Job Offer at the employer's address, shared like any alert offer, with its Match Score, its Profile or « Non classées » under 60, the source chip « Email », deduplication, the 30-day rule. Its sheet says « Trouvée sur le site de l'employeur » (or « du recruteur ») with a link « Voir l'annonce reçue » to the job board's link. Its Provenance keeps every step: the email's reading, the register, the careers site or web search or Fantastic.jobs, the ATS or page read, the match rule; its Provenance sites name the job board's domain and the employer's.
- **Job board alias.** The job board's link is kept as another address of the employer's Job Offer (a **Job board alias**). `findBySourceUrl` finds the Job Offer by its alias too, so the same link in a later email is « déjà vue », and a Capture from the extension at that address finds the existing Job Offer (« déjà dans votre Boîte »: open it, follow it) instead of making a second one. An entry still « À capturer » keeps its behaviour: the Capture makes the Job Offer, and the entry is « Suivie » once the Application exists.
- **Lookup memory, shared, of no Candidate.** The outcome of a lookup is kept by job-board link: found (the Job Offer) for as long as the Job Offer lives, not found (with its reason) for 7 days. The same link received by several Candidates, or the same email tried again, is looked up once. A transient failure is not remembered.
- **Costs.** Counted against no Plan Quota, like Email intake. Capped per Linked mailbox per day (`EMAIL_INTAKE_EMPLOYER_LOOKUPS_PER_DAY`) and for the whole platform per day (`EMAIL_INTAKE_EMPLOYER_LOOKUPS_PLATFORM_PER_DAY`), Paris calendar days. A lookup answered from memory costs nothing and counts against no cap. Past a cap, the offer is « À capturer » at once. Each call is in AI Usage and External API usage under its Tool, as today.
- **Back Office.** A new source « Recherche chez l'employeur » (`employer_lookup`) among Job discovery's sources, **off by default**; switched off, nothing changes from today. Its caps are Platform Settings. The Tools it calls keep their sheets in Outils; SmartRecruiters, Teamtailor and Workday are new Tools. Activité › Emails reçus shows, for each offer an employer lookup was tried for, its outcome: found (and where), or not found and why (no company named, not a company, no careers site, no matching posting, several postings, cap reached, ATS forbidden, unreachable on the last try).
- **Privacy.** What leaves is public and names no Candidate: the company's name, the offer's title and its place, never the email's text, its address or anything of the Candidate. Email intake gains recipients it did not have: the web search providers (outside the EU), Fantastic.jobs (outside the EU) and the ATS read. The privacy register's Email intake processing says so, and a « Légal : » issue proposes the privacy policy's change.
- **Not changed**: « À capturer » entries already there are not looked up again (no backfill); an offer of an alert whose source was read keeps today's path; a recruiter's offer is never looked up.

## Considered Options

- **A queued worker job after the reading**, the entry showing « Recherche sur le site de l'employeur… » meanwhile: proposed, set aside by the product owner for a synchronous lookup, so that an offer arrives once, already found or « À capturer ».
- **A bounded lookup that never retries the email**: set aside; a transient failure retries the email like an unread source today, the lookup memory keeping the cost of a try again low.
- **The Candidate's click only** (« Chercher chez l'employeur »): costs controlled, but nothing automatic, against the request.
- **An AI call guessing the company's domain**: contrary to ADR-0128 (never guessed).
- **AI arbitration between several matching postings**: more found offers, at a cost and with false positives; a wrong offer is worse than « À capturer ».
- **A broad match (same ROME job and place)**: too many false positives; `isForTheJob` stays for Target Companies.
- **Fantastic.jobs first, or never**: its credits are scarce and kept for Job discovery; it comes last, under its quota guard.
- **Only the ATS read today in the first delivery, the others later**: set aside by the product owner, who wants SmartRecruiters, Teamtailor and Workday at once; each is still its own ticket, gated by its terms.
- **A domain's sitemap**: not read.
- **Counting the lookup in a Plan Quota**: the Candidate would pay for an alert they did not choose.
- **Two Job Offers for the job board's page and the employer's**: two rows for one job; the alias avoids it.

## Consequences

- An alert from LinkedIn or Indeed can give Job Offers with a Match Score and a Profile, as one from a readable job board does.
- Reading an email can take longer: the lookups of all its offers run in one try.
- Careers sites and Official domains are found as a side effect, for every Candidate, Target Companies included.
- `JobOffers` learns aliases; the extension's Capture checks them.
