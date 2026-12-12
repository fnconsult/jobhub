# A site that blocks the Employer lookup is drilled down past, never got round, and Workday is never read

Status: accepted (product owner, 2026-12-11, decision and précision on #1322, which absorbs #1320; PR #1351). Amends ADR-0136: its « ATS read in the first delivery » no longer lists Workday nor the SmartRecruiters API, and its chain gains the drill-down below. Reuses ADR-0002 (polite reading, never working round a refusal), ADR-0007 (what leaves for a web search), ADR-0046 (Careers sites) and ADR-0128 (Official domain, never guessed).

ADR-0136 planned to read Workday and SmartRecruiters as ATS in the Employer lookup's first delivery, each gated by its terms and its robots.txt. Checking them settled it the other way, and showed a wider gap: when the Careers site known for a company refused the reading, the lookup gave up on the company although its own careers site might be readable.

## Sources

- **Workday's site terms**, https://www.workday.com/en-us/legal/site-terms.html (« Last Updated: 08/13/2026 », read on 2026-12-11), « Prohibited Conduct and Content »: they forbid to « Use any data mining, robots or similar data gathering or extraction methods designed to scrape or extract data from our Sites », to « Develop or use any applications that interact with our Sites without our prior written consent » and to « Bypass or ignore instructions contained in our robots.txt file ». Their « Sites » are www.workday.com and its pages, the documents that refer to these terms, the Community and Workday's APIs. They do not name `myworkdayjobs.com`, where Workday hosts its customers' careers sites: keeping those unread too is the product owner's caution, not an obligation the terms establish.
- **The SmartRecruiters API's robots.txt**, https://api.smartrecruiters.com/robots.txt: « `User-agent: *` / `Disallow: /` », only LinkedInBot allowed.
- **SmartRecruiters' Posting API**, https://developers.smartrecruiters.com/docs/posting-api: for customers holding an API key, not a public board.

## Decision

- **The general rule: a site that blocks is drilled down past, never got round.** A site of the lookup's chain blocks when it refuses or cannot be read:
  - its robots.txt keeps us out (or asks for a longer delay than we wait);
  - its terms forbid it (a Forbidden site), or it is a block known beforehand (below);
  - bot protection (a CAPTCHA, a challenge);
  - a sign-in (401, or a 403 showing a sign-in);
  - a 403 or a 429;
  - its page gone (404, 410);
  - its page unreadable (« page illisible »): it answers, but not the kind asked for (a PDF, an image... where HTML, or JSON for an ATS's API, was asked).

  The lookup then goes on to the **next site of the chain**, down to the **company's own careers site**: its Careers site, then its Official domain's careers page (when an Administrator, its Company Dossier or a Careers site gave it, ADR-0128), then one web search « title + company » (only for a name the register lists as a company, ADR-0007), whose first Careers site replaces, for the company, the one that blocked. A host that blocked is never asked again under another address, nor the same site through the web search: a block is never got round (ADR-0002).

- **Back to the last site found.** When no site is left, or the posting is not on the site that was read, the lookup stops there and keeps the last site found: the job board's link the email gave. The offer stays « À capturer », and the lookup memory keeps why for 7 days: « pas d'offre correspondante » (`no_posting`) when a site blocked and no other was left.
- **Then the last resort.** Fantastic.jobs (#1318, the ADR-0136 amendment) comes after this chain, as for any other miss (`no_careers_site`, `no_site_found`, `no_posting`): it is a licensed feed of its own, asked for the offer's title and place only, not a way round the site that blocked, which is never asked again. Its own refusals (its quota guard, its key) skip it, keeping the reason the chain gave.
- **Generic, not case by case.** The step does not list sites one by one: it reads each site politely and drills down on any block above. A site that **does not answer** (down, too slow, a server error) is not a block: the email is tried again, as ADR-0136 says.
- **Blocks known beforehand are skipped without a request** (`KNOWN_BLOCKS`):
  - **Workday**: `*.myworkdayjobs.com` and `*.workday.com` (`WORKDAY_SITES`), neither page nor API (its « cxs » JSON included), nor a redirect to them. The web search asks for no result on them (they are in its excluded domains, like the Forbidden sites) and `careersSiteOf` never keeps one as a Careers site. Recognising a Workday address is a pure function (`isWorkdayAddress`), with no request.
  - **The SmartRecruiters API** (`api.smartrecruiters.com`), for the two sources above. #1320 (read SmartRecruiters) is closed by this decision.
  - Each is skipped like a site never known: the lookup goes on to the next site of the chain, else back to the last site found.
- **The catalogue says so.** The Tool of the other job and company sites' pages says that Workday and the SmartRecruiters API are never read, with their sources; the privacy register says no data is sent to Workday nor to SmartRecruiters' API.

## Considered Options

- **Read Workday's careers sites as an ATS** (ADR-0136's plan, its « cxs » JSON): set aside, Workday's terms forbid automated extraction from its Sites and its APIs.
- **Read the SmartRecruiters API**: set aside, its robots.txt keeps every robot out and its Posting API is for customers with a key.
- **Give up on the company at the first block** (the lookup before this decision): set aside, its own careers site is often readable when an ATS or a group site is not.
- **A list of blocking cases, site by site**: set aside for one generic step; only blocks known beforehand are listed, to send no request at all.
- **Try another address of a site that blocked** (another subdomain, its API instead of its page): that is getting round a block, contrary to ADR-0002.

## Consequences

- An offer whose employer publishes on Workday, or whose known Careers site blocks, is still found when its own careers site lists it.
- No request ever leaves for Workday or the SmartRecruiters API from the Employer lookup; the tests prove it with a watched fetch.
- A new ATS whose terms or robots.txt forbid reading is added to `KNOWN_BLOCKS`, not given a reader.
