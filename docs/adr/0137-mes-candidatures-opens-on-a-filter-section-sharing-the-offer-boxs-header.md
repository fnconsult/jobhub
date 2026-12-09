# Mes candidatures opens on a filter section sharing the Offer box's header

Status: accepted (#1314). Extends ADR-0090 and ADR-0124 (the Offer box's header).

## Decision

- The Offer box's filter header becomes a shared `FilterHeader` (web `components/FilterHeader.tsx`, app `ui/FilterHeader.tsx`): sticky header, count, chips, phone panel. The Offer box and the Applications filter use it, not copies; the Offer box's pixels did not change.
- `packages/shared/src/applications-filter.ts` is the one model: counts by status and Profile, en cours / terminées, and `statut=`, `profil=`, `archivees=1` read and written. `applicationsFilterShows` is the single rule for archived Applications (an end state shows its archived ones), used by the card, the page and the app.
- « Archivées » is a toggle chip in the Profile row; it replaces the links « Les afficher » / « Masquer les candidatures archivées ».
- The app reads every Application with `?archivees=1` and filters on the device. `GET /api/applications` rows gain `profileId` and `profileName`, with no new API Version: an older web app sends none and the app then shows no Profile chips.
- The fold choice has one key per page (`jobbbox.offerBoxHeader.<id>`, `jobbbox.applicationsHeader.<id>`).

## Consequences

- The old `offer-box-fold.ts` is `header-fold.ts`; the Offer box's CSS classes are `.filter-*`.
- A third filtered page uses `FilterHeader` and its own model in `packages/shared`.
