# A site shows its logo where it is named, and its logo is queued when Jobbbox records it

Status: accepted (2026-12-05, #1269). Details ADR-0126 §4 (sites), §6 and §9.6; changes none of its decisions.

## Decision

1. **`SiteName` is the one way to name a site.** A site's logo beside its name, by the domain it is named by (`www.` removed; a host, a web address or an email address is read). With no logo stored it shows the Monogram, or the fallback a surface gives it.
2. **A Provenance site never gets a Monogram.** It keeps its 🌐; the logo replaces the glyph once loaded, and stays 🌐 when none is stored (`EntityLogo` takes a `fallback`).
3. **The Exit Page asks the logo store on the server** (`stored([domain])`, the destination read by `logoDomain`; the same method that tells an email which logos it may draw, #1276) and shows its `lg` logo only when one is stored: otherwise no logo, no Monogram, no request, nothing queued. A store that cannot answer, or that throws before answering, gives no logo, never an error page. This holds in all three shells.
4. **Queuing a logo never makes the save of its entity fail** (`LogoQueue` catches everything).
5. **Logos are queued when Jobbbox records a site, never when a page is viewed:** when a Job Offer is saved (`queueLogo` of `createJobOffers`); when an action records a web site in its Provenance (`onProvenanceSite` in `@jobhub/ai`, which also covers the sender of an email that was read); when a Back Office user adds a Job discovery site, a Job Site or a Recognised sender; and when the worker starts, for every site Paramètres lists (forbidden sites, built-in Job Sites, Job discovery sites, Recognised senders), each only when due.
6. **A site a Candidate adds for themselves is not queued** (« C'est une alerte d'offres »): it would make Jobbbox call a site because of what a Candidate did (ADR-0126 §8). It shows a Monogram unless a logo is already stored.

## Consequences

- A Job Site is shown by the domain of its pattern (`jobSitePatternDomain`).
- The never-on-view guard test also covers the new surfaces.
