# An external entity shows its logo, served by Jobbbox from its own site, or a monogram

Status: proposed (draft, 2026-12-04; tracking issue #1273, tickets #1261–#1271, « Légal : » #1272). The product owner's decisions Q1 to Q5 below are pending; the defaults recorded here are the agent's recommendations. Amends the research of #318 (§7 « Logos », §9 « Favicons from third parties ») and the rule on `Tool.logo` in `packages/shared/src/tools.ts`. ADR-0064 is unchanged: the Recipient list stays text.

The product owner asked (2026-12-04): « Rajoute le logo de toute entité externe à Jobbbox (entreprises, LLM, prestataire API, les job boards, etc.) ». Wherever the web app, the Jobbbox app, the extension or the Back Office names an external entity, its logo should sit beside the name.

Two earlier conclusions stand in the way, and this ADR answers both:

- **The IP leak** (#318 §9): a logo loaded from the entity's site, or from a logo service, by the Candidate's browser sends their IP address, user agent and timing to that site. That is personal data (*Breyer*, C-582/14), and we would need a legal basis and a notice entry for every site.
- **Trademarks** (#318 §7): naming a brand to identify it is lawful referring use (Directive 2015/2436 art. 14(1)(c)). A vendor's logo in a product's own interface reads closer to « powered by », and Anthropic and AWS forbid it without written permission.

## Decision

1. **One component, `EntityLogo`.** It lives in the web Design System (`apps/web/src/design/EntityLogo.tsx`) and has its twin in the app (`apps/mobile/src/ui/EntityLogo.tsx`).
   - It always stands beside the entity's name, never alone. It is therefore decorative: `alt=""` on the web, `accessible={false}` in the app. The name in text carries the meaning (ADR-0009).
   - It takes the entity's name, its Official domain (or none) and a size: `xs` 1rem, `sm` 1.25rem, `md` 1.5rem, `lg` 2rem or `xl` 2.5rem. The sizes are in rem, so they follow the Text Size.
   - The logo sits on a fixed light tile with rounded corners and a hairline border, in both themes, because most logos are drawn for a white background.
   - With no logo, the tile shows a **monogram**: one or two initials of the name, in Inter, on a colour drawn from a set of Design System tokens by a hash of the key. The text keeps at least 4.5:1 against its colour, in light and dark. The token audit checks the set.
   - `width` and `height` are set (no layout shift), with `loading="lazy"` and `decoding="async"`. A failed load falls back to the monogram.
   - It replaces the existing initials: the Application card's `.fiche-object-mark` and the square on the app's Application Fiche.
2. **Jobbbox serves every logo.** Neither the Candidate's browser, the app nor the extension ever reaches a third party for one.
   - The address is `/logos/d/<domain>.png?s=64|128`, on Jobbbox's own origin. The APIs give the web, the app and the extension each entity's Official domain beside its name; the address is built from it. It is in the paths already open during the second sign-in step (`/logos/`).
   - It answers only from the logo store and never fetches on request. A logo not yet stored is a 404, and the component shows the monogram. A request therefore never makes Jobbbox call a site, so it cannot be used to probe one and reveals nothing by its timing.
   - Its `Cache-Control` lasts 7 days, with an `ETag`. A logo weighs 1 to 6 KB.
3. **The logo store.** The table is `entity_logo(domain PRIMARY KEY, status, png_64, png_128, source_url, fetched_at, failed_at)`. A logo belongs to a **domain**, never to a Candidate. It is not personal data and is in no Data export.
   - The worker job `entity-logo-fetch` takes a domain and reads, through the polite fetcher (ADR-0002: robots.txt, our own User-Agent, private addresses refused, a size limit and a timeout), the site's `apple-touch-icon`, then the largest icon of its web manifest, then `<link rel="icon">`, then `/favicon.ico`.
   - It re-encodes the first one it can read with `sharp` into two square PNGs, 64 and 128 px, padded onto a transparent background. SVG is rasterised; an animated or oversized image, or one under 32 px, is refused (`status = 'none'`).
   - A logo is fetched again after 90 days, and a failure retried after 30 days. A domain is fetched at most once at a time.
   - Each fetch is an external call. It is recorded under a new Tool, `entity-logos` (« Logos des sites »), category `reference_data`, by domain only (no URL, no Candidate), like the Tool Job Site. It is in the EU (our worker) and receives no personal data.
   - The job is enqueued when an entity gets a domain: a Job Offer saved or found, a Company Dossier built, a Careers site found, a Target Company added, a Tool in the catalogue, a site in Paramètres. It is never enqueued when a page is viewed.
4. **Which domain.** An entity's **official domain** is never guessed from its name. Two namesakes would show each other's logo, and so would a domain bought by someone else.
   - **A company** (the shared `company`, ADR-0122) gains `domain` and `domain_source`. The source is one of: the website of its shared Company Dossier; its Careers site, when that is on its own domain and not an ATS board; or the company URL a job board's feed gives for one of its Job Offers (France Travail's `entreprise.url`; Fantastic.jobs' organisation URL). The most reliable source wins, in that order. An Administrator can correct the domain in the Back Office.
   - **A Job Offer** reads the domain of its employer's company when its employer is matched to a `company` (its Application's confirmed employer, or the same name key), else the company URL of its own feed, else none.
   - **A job board, a source site, an email sender**: the domain it is named by (a Job Offer's `source_url`, the Exit Page's destination, a sender's domain, a Provenance site, a Job discovery site, a Recognised sender), `www.` removed. A domain belonging to a shared sending platform (`jobs2web.com`, `mjt.lu`, `sendgrid.net`) gets no logo.
   - **A Tool** (an AI provider, a web search, a job board API, contact enrichment, Stripe, Brevo, a Sign-in Provider…): a new field `officialDomain` in the catalogue (`anthropic.com`, `mistral.ai`, `stripe.com`…).
   - **A model** shows its provider's logo.
5. **Trademarks: where a vendor's logo may show** (Q1, default recommended). The catalogue gains, for each Tool, `logoOnCandidateSurfaces: { allowed: boolean; source: string }`, where `source` is the brand guidelines or the written permission relied on.
   - **The Back Office** shows every Tool's logo. It is an internal tool read by Administrators: no public communication and no endorsement suggested to consumers.
   - **The Candidate's surfaces** (AI Activity, the Enriched Contacts provider, the « IA dans Jobbbox » section, payment) show a vendor's logo only where `allowed` is true. Otherwise they show the name in text, as today.
   - **Sign-in buttons** (« Continuer avec Google / Apple / Microsoft ») follow each brand's official button guidelines, which call for its mark: `allowed` is true for them, with those guidelines as `source`.
   - France Travail keeps its written permission (#318).
   - The Recipient list (ADR-0064) stays text.
6. **Companies and sites show their logo everywhere** (Q2, Q3, default recommended). A company's or a site's own icon beside its name identifies it, as job boards do. It suggests no partnership with Jobbbox.
7. **No third-party logo file is committed.** The repository is public. Every logo is fetched at run time from the entity's own site and kept in the database. France Travail's file, committed under its written permission, is the only exception, and `docs/legal/entity-logos.md` records the provenance of each Tool's `logoOnCandidateSurfaces`.
8. **Out of scope** (Q5, default recommended):
   - **Emails**: an image loaded from Jobbbox in an email reveals that it was opened, which is a tracker. Emails keep names in text.
   - **The employers of the Candidate's own Master CV**: they are the Candidate's data. Fetching their logos would make Jobbbox call sites because of what a Candidate wrote. They keep their monogram (`EntityLogo` with no domain).
   - **The Recipient list** (ADR-0064).
9. **Order of delivery** (Q4, default recommended):
   1. the component and the logo store;
   2. the Boîte de réception, Job Offers and Applications (web);
   3. Target Companies and the Company Dossier;
   4. the app;
   5. the Back Office's Tools and AI (Paramètres, Outils, Appels IA, Consommation IA);
   6. sites (source, Exit Page, sender's domain, Provenance);
   7. the extension's Side Panel;
   8. the vendors allowed on the Candidate's surfaces.

## Product owner's decisions pending

- **Q1**: vendors' logos on the Candidate's surfaces. Default: only where the brand's guidelines or a written permission allow it. Alternatives: everywhere, accepting the risk; or nowhere, the Back Office included.
- **Q2**: the source of company logos. Default: Jobbbox's own fetch from the official site (no cost, no new sub-processor). Alternative: Logo.dev, which finds a logo from a name alone. Its free plan needs a visible « Logos provided by Logo.dev » for commercial use, and its paid plans cost about 280–400 $ a year (unverified). It would be a new sub-processor receiving company names, with a key in the environment. Brandfetch is rejected: its free Logo API must be hotlinked from its CDN and must not be cached, which is the IP leak this ADR avoids.
- **Q3**: sites' logos, from their own icon fetched by Jobbbox. Default: yes.
- **Q4**: the order of the surfaces. Default: as in point 9.
- **Q5**: emails and the Master CV's employers out of scope. Default: yes.

## Consequences

- A new Tool and a new worker job. The worker calls companies' and job boards' sites for their icon, under robots.txt. Its User-Agent and its address show those sites that Jobbbox is looking at them, never which Candidate is.
- The privacy register gains an « Entity logos » line: no personal data, no new sub-processor. If Q2 chooses Logo.dev, a sub-processor line and a « Légal : » issue follow.
- The trademark analysis of #318 §7 still holds for vendors on the Candidate's surfaces. A « Légal : » issue asks for a first pass on the referring use of companies' and sites' logos, and lists the written permissions to request (Anthropic, AWS, OpenAI, Mistral, Perplexity, Lusha, Kaspr, Apollo, Stripe).
- Pages gain one small image per row. Lists are lazy and each logo weighs a few KB, cached for 7 days.
- A company with no known official domain shows its monogram. That is most of the companies La Bonne Boite gives until their dossier is built.

## Options rejected

- **The Candidate's browser loads favicons or a logo service directly** (Google's s2, DuckDuckGo's icons, Brandfetch's CDN): the IP leak of #318 §9.
- **Committing vendors' logos from Simple Icons (CC0)**: CC0 covers the drawing's copyright, not the trademark. Anthropic and AWS would still forbid it, and the repository is public.
- **Guessing a company's domain from its name** (`<name>.fr`, `<name>.com`): namesakes and squatted domains would show the wrong logo beside a real employer.
- **Fetching on view**: a page view would make Jobbbox call a site at that moment, linking a Candidate's activity to an outgoing request, and a slow site would slow the page.
