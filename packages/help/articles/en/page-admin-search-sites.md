---
kind: page
audience: administrator
topic: fournisseurs-et-tools
title: Sites and web search
synonyms: [sites, search sites, sources, job discovery, web search, extension site, job site, badge, domain, enable a source, france travail, fantastic.jobs, email intake, employer lookup]
route: /admin/parametres?tab=sources|recherche-web|extension
---
The sites Jobbbox goes through to find offers, and those where the extension shows its badge, are in three tabs of Settings. A change applies without a release: at the next search for the worker, within minutes to hours for the extension.

The « Sources » tab lists the « Job discovery sources »: the France Travail API, the Fantastic.jobs API, web search, the public ATS APIs, Email intake and the Employer lookup. Each has its switch (« Enable … », « Disable … ») and its « Availability »: a disabled source is skipped, a source without its key or provider is unavailable.

« Employer lookup (unreadable alert offers) » is disabled until an administrator enables it. Enabled, an alert's offer Email intake cannot read (a link to LinkedIn, Indeed or Glassdoor, or a posting that could not be reached) is first looked for at the company the email names: the company register (Recherche d'entreprises), then its careers site already known, or its Official domain given by an administrator, its company sheet or a careers site (never by a job feed), read through its ATS's public API (Greenhouse, Lever, Ashby) or as a listing page. With no site known, and only when the register lists the name as a company (never a sole trader's, nor a name it does not know), a web search « title + company » is made as for a Target Company, while the « Web search » source is enabled and its provider has its key (otherwise this step is skipped): only the offer's title and the company's name go to the web search provider, nothing of the Candidate. The first careers site its results show is kept for the company (and offered as its Official domain), then read the same way, with the posting pages it found on that site; the same company's next email uses it without a new search. The search counts in AI Usage, under web search, and against the caps below. One posting alone with the same title, the same place and published before the email becomes the offer; otherwise it stays « To capture ». Never for a recruiter's message. Its daily caps, per Linked mailbox and for the whole platform, are on the sheet of MTA Jobbbox (Haraka): « Employer lookups a day per Linked mailbox, at most » and « Employer lookups a day for the whole platform, at most ». An answer already known (the same link, found, or not found less than 7 days ago) does not count.

A site that blocks the reading (robots.txt, terms of use, forbidden sites, anti-bot protection, a sign-in, a 401, 403 or 429 refusal, a page gone) is never got round: the lookup moves on to the employer's next site, down to its own careers site (its Official domain, else the site the web search « title + company » shows, which then replaces the careers site that blocked). It never asks the site that blocked again under another address. With no site left, it goes back to the last site found: the offer stays « To capture », with the link received. When a site was read but the offer is not there, it stops there too.

Some blocks are known beforehand and skipped without any request. Workday is never read, neither its pages nor its API: its terms (https://www.workday.com/en-us/legal/site-terms.html, last updated 08/13/2026) forbid automated data extraction. When the lookup comes upon Workday (a careers site on myworkdayjobs.com, or a link to a Workday posting in the email), it looks for the offer on the employer's own careers site. The SmartRecruiters API is not read either: its robots.txt (https://api.smartrecruiters.com/robots.txt) keeps every robot out.

The « Web search » tab chooses the « Web search provider » and its « Fallback provider », shows the « Search AI tasks » and the « Job discovery sites » list: an enabled site is searched on purpose, a disabled one is skipped when it shows up in the results. Sites that forbid crawling cannot be added.

The « Extension » tab lists the « Extension sites », where the « Analyse this offer » badge shows. A site built into the extension can be disabled, not removed.

Super-admins and « Technique » change the sources and the sites; Support reads them.
