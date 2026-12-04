# An external entity shows its logo, served by Jobbbox from its own site, or a monogram

Status: accepted (product owner, 2026-12-04; tracking issue #1273, tickets #1261–#1271, #1276, #1277, « Légal : » #1272). The product owner's decisions Q1 to Q5 are recorded below and in the points they changed. Amends the research of #318 (§7 « Logos », §9 « Favicons from third parties »), the rule on `Tool.logo` in `packages/shared/src/tools.ts`, and ADR-0064 (« text names, no logos »: the Recipient list now shows its recipients' logos).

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
   - **Logo.dev is the fallback** (Q2): when the official site gives nothing (`status = 'none'`) and the Tool `logo-dev` is on, the job asks Logo.dev's API, server-side and by domain only, never by name (point 4). The logo is re-encoded and stored in `entity_logo` like any other (`source = 'logo_dev'`), and served by Jobbbox. Logo.dev is never called from a browser, the app or the extension, and never when a page is viewed. Its key is the Provider Secret `LOGO_DEV_SECRET_KEY` (environment variable of the same name); without it, or with the Tool off (`LOGO_DEV_ENABLED`, off by default), there is no fallback. Logo.dev receives company and site domains only, never personal data; it is in the privacy register, and the legal notice names it, with its attribution link when its plan requires one (« Légal : » #1272).
   - Each fetch is an external call. It is recorded under a new Tool, `entity-logos` (« Logos des sites »), category `reference_data`, by domain only (no URL, no Candidate), like the Tool Job Site. It is in the EU (our worker) and receives no personal data.
   - The job is enqueued when an entity gets a domain: a Job Offer saved or found, a Company Dossier built, a Careers site found, a Target Company added, a Tool in the catalogue, a site in Paramètres. It is never enqueued when a page is viewed.
4. **Which domain.** An entity's **official domain** is never guessed from its name. Two namesakes would show each other's logo, and so would a domain bought by someone else.
   - **A company** (the shared `company`, ADR-0122) gains `domain` and `domain_source`. The source is one of: the website of its shared Company Dossier; its Careers site, when that is on its own domain and not an ATS board; or the company URL a job board's feed gives for one of its Job Offers (France Travail's `entreprise.url`; Fantastic.jobs' organisation URL). The most reliable source wins, in that order. An Administrator can correct the domain in the Back Office.
   - **A Job Offer** reads the domain of its employer's company when its employer is matched to a `company` (its Application's confirmed employer, or the same name key), else the company URL of its own feed, else none.
   - **A job board, a source site, an email sender**: the domain it is named by (a Job Offer's `source_url`, the Exit Page's destination, a sender's domain, a Provenance site, a Job discovery site, a Recognised sender), `www.` removed. A domain belonging to a shared sending platform (`jobs2web.com`, `mjt.lu`, `sendgrid.net`) gets no logo.
   - **A Tool** (an AI provider, a web search, a job board API, contact enrichment, Stripe, Brevo, a Sign-in Provider…): a new field `officialDomain` in the catalogue (`anthropic.com`, `mistral.ai`, `stripe.com`…).
   - **A model** shows its provider's logo.
5. **Vendors show their logo everywhere but on the sign-in buttons** (Q1, product owner: « partout mais pas sur les bouton de login et surtout les retrouver au niveau des recherche, digest, email, activité et coach ia »).
   - Every Tool with an `officialDomain` shows its logo wherever it is named, on the Candidate's surfaces (Job Searches, Job Digests, AI Activity, the AI Coach's steps and sources, Enriched Contacts, payment, the Recipient list) and in the Back Office.
   - **The sign-in buttons** (« Continuer avec Google / Apple / Microsoft ») show none: they stay as they are.
   - The State's services (the company register, geo.api.gouv.fr, INSEE, ROME) get no `officialDomain`: never the Marianne or the State block (#318 §7). They show their monogram.
   - The product owner accepts the trademark risk #318 §7 recorded (Anthropic and AWS forbid their logo without written permission). « Légal : » #1272 says whether to ask for those permissions anyway and how to answer a brand's request to remove its logo.
6. **Companies and sites show their logo everywhere** (Q2, Q3, default recommended). A company's or a site's own icon beside its name identifies it, as job boards do. It suggests no partnership with Jobbbox.
7. **No third-party logo file is committed.** The repository is public. Every logo is fetched at run time from the entity's own site, or from Logo.dev as a fallback, and kept in the database. France Travail's file, committed under its written permission, is replaced by its logo in the store and removed.
8. **Emails, and what stays out of scope** (Q5, changed by the product owner's Q1):
   - **Emails show logos** (the Job Digest first, #1276). An image loaded from Jobbbox in an email could reveal that it was opened. So its address is the same for every recipient, with no identifier of the Candidate, the email or the send; the server ties the request to no send and keeps its IP address in no application log. An email shows a logo only when one is stored at the time it is rendered, and a monogram in HTML otherwise. The plain-text part is unchanged.
   - **The employers of the Candidate's own Master CV**: they are the Candidate's data. Fetching their logos would make Jobbbox call sites because of what a Candidate wrote. They keep their monogram (`EntityLogo` with no domain).
9. **Order of delivery** (Q4: the default, with the product owner's priority surfaces of Q1 first after the foundation):
   1. the component and the logo store (#1261, #1262);
   2. the priority surfaces: vendors on the Candidate's surfaces (#1271), sites with the Provenance of AI Activity and the AI Coach (#1269), the companies' Official domain (#1263), employers in the Boîte de réception, Job Searches, Job Digests, the AI Coach's cards and Applications (#1265), the Job Digest email (#1276);
   3. Target Companies and the Company Dossier (#1266), the app (#1267), the Back Office (#1268), Logo.dev (#1277), the extension (#1270), an Administrator's correction of a domain (#1264).

## Product owner's decisions (2026-12-04)

- **Q1**, vendors' logos: everywhere, but not on the sign-in buttons, and above all on Job Searches, Job Digests, emails, AI Activity and the AI Coach (point 5). The agent had recommended vendors' logos on the Candidate's surfaces only with each brand's written permission.
- **Q2**, the source of companies' logos: « les 2, logo.dev en backup, la mention dans les mentions legales ». Jobbbox's own fetch first, Logo.dev as a server-side fallback, stored and served by Jobbbox (point 3). Logo.dev's free plan asks for a visible « Logos provided by Logo.dev » link in commercial use; its documentation says storing a logo on one's own server goes through its API and secret key, not its CDN. The Research step of #1277 checks its terms and prices before the code. Brandfetch stays rejected: its free Logo API must be hotlinked from its CDN and must not be cached, which is the IP leak this ADR avoids.
- **Q3**, sites' logos: no answer; the default holds (point 6).
- **Q4**, order: no answer; the default holds, the priority surfaces of Q1 first (point 9).
- **Q5**: emails are in scope (point 8); the employers of the Master CV stay out, with no instruction from the product owner.

## Consequences

- A new Tool and a new worker job. The worker calls companies' and job boards' sites for their icon, under robots.txt. Its User-Agent and its address show those sites that Jobbbox is looking at them, never which Candidate is.
- The privacy register gains an « Entity logos » line (no personal data) and Logo.dev as a recipient (domains only). The legal notice names Logo.dev (« Légal : » #1272).
- The trademark risk of #318 §7 for vendors' logos is accepted by the product owner. « Légal : » #1272 asks for a first pass on it and on the referring use of companies' and sites' logos, and drafts the legal notice's clause.
- Pages gain one small image per row. Lists are lazy and each logo weighs a few KB, cached for 7 days.
- A company with no known official domain shows its monogram. That is most of the companies La Bonne Boite gives until their dossier is built.

## Options rejected

- **The Candidate's browser loads favicons or a logo service directly** (Google's s2, DuckDuckGo's icons, Brandfetch's CDN): the IP leak of #318 §9.
- **Committing vendors' logos from Simple Icons (CC0)**: CC0 covers the drawing's copyright, not the trademark, and the repository is public.
- **Vendors' logos only with each brand's written permission**: the agent's recommendation, not chosen by the product owner (Q1).
- **Guessing a company's domain from its name** (`<name>.fr`, `<name>.com`): namesakes and squatted domains would show the wrong logo beside a real employer.
- **Fetching on view**: a page view would make Jobbbox call a site at that moment, linking a Candidate's activity to an outgoing request, and a slow site would slow the page.
