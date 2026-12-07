# The extension draws its own Entity Logo in plain DOM, and the posting in view never gets a logo domain

Status: accepted (#1270, extends ADR-0126)

## Decision

- The extension has its own `EntityLogo` (`apps/extension/src/entity-logo.ts`), plain DOM, sharing the web's `EntityLogo.css` and design tokens. The Side Panel has no React, so it cannot reuse the web component. Decorative: `alt=""` and `aria-hidden`. If the image fails (404), the Monogram is drawn in the same tile.
- A saved Job Offer shows its employer's logo from `${WEB_ORIGIN}/logos/d/<domain>.png`, with the `employerDomain` the capture API returns (`jobOfferHead`). With no domain: the Monogram.
- The posting detected on the page, not yet captured, shows its employer and location with the Monogram only (`postingWhere`). It never takes a domain, and nothing from the page is used as an image (tab favicon, `og:image`, JSON-LD logo). Two functions, not one that guesses the case from the object's shape.
- The manifest keeps MV3's default CSP, which restricts only scripts and objects, so Jobbbox's images load. `store-builds.test.ts` fails if a custom `content_security_policy` is added: it would then need `img-src` for Jobbbox's origin.

## Consequences

The extension reaches only Jobbbox for a logo (ADR-0126); no new third party, so no privacy register change. The Help Article `page-side-panel` and a Release Note fragment carry the public documentation.
