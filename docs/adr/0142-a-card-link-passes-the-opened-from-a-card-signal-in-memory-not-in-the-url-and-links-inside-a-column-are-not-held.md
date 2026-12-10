# A card link passes the « opened from a card » signal in memory, not in the URL, and links inside a column are not held

Status: accepted (#1332, PR #1342). Completes ADR-0138; wide screens are unchanged.

ADR-0138 said a card opens on its Fiche below 64rem. Building it settled how the page that opens knows it was opened from a card.

## Decision

- **In-memory navigation state, not a URL parameter.** A **card link** (`CardLink`, `card-opening.tsx`) remembers the address it opens, in the page's memory; `useOpenedFromCard`, called by `FicheProvider`, reads it once and forgets it. A reload empties the memory and back/forward find it forgotten, so they open like a typed address, on the conversation. A modifier-click or a new tab is left to the browser and does the same. The address never shows a parameter.
- **The list's coach box leaves before the navigation.** If it is on screen, `<html data-card-opening>` slides it out by the bottom (`card-box-leave`, 200 ms; `card-box-fade-out`, 120 ms under reduced motion), then `router.push` runs; with no `animationend`, it runs after 400 ms. The opened page brings the box back before it paints. A second tap while the box leaves opens nothing more: one `router.push`.
- **A navigation that never arrives is forgotten.** 5 s after the navigation, if the page opened has not read the signal, it is forgotten and the box is back: the same page reached later from the Sidebar opens on its conversation.
- **Links inside a column are plain links** (« Offres trouvées », on a Job Search's or a Job Digest's Fiche): it is neither Mes candidatures nor the Boîte de réception, the two lists #1332 names, so nothing is held and nothing remembered; its « Voir la candidature » opens the Application on its conversation.
- **`initialPanelView({wide, object, split, fromCard})`** (Fiche.tsx) is the one place that decides the panel's first view. From 64rem it answers as before.

## Consequences

- The Offer box's own links (`/recherches?offre=`) still open the Work Pane by address.
- Any new card that opens an object's page on a phone uses `CardLink`.
