# « Vers le coach » closes every column over a conversation below 64rem, and the column stays still until the conversation has risen

Status: accepted (#1330, PR #1336). Completes ADR-0138; wide screens are unchanged.

ADR-0138 gave a column's head « Vers le coach » and the rise from the bottom. Building it on the panel's four views and the Work Pane settled four points the ADR left open.

## Decision

- **The conversation moves, never the column.** On « Vers le coach » (the button, Escape, or the browser's Back when it closes the Work Pane), the column stays open and still while the Top Bar and the page rise over it in 240 ms (`cubic-bezier(.2, .8, .2, 1)`). The page behind stays inert until the motion ends; then the column closes and the focus returns to the Top Bar button that opened it. Reopening the panel from the Top Bar slides the conversation down in 200 ms (`cubic-bezier(.4, 0, 1, 1)`). Under `prefers-reduced-motion`: a 120 ms fade, no transform.
- **The Work Pane says « Vers le coach » too**, when closing it shows the conversation. A Work Pane opened from the Fiche keeps ✕ « Fermer »: closing it shows the Fiche.
- **A page without a conversation keeps « Fermer »** (Mon compte, a job offer page).
- **`/profils/nouveau` counts as a conversation**, as the Context bar already treats it: its interview is not registered as the page's conversation, so the page is named explicitly.

## Consequences

- The motion lives in `coach-motion.ts` (`<html data-coach-motion>`, ended by `animationend`, with a 400 ms safety timer so a missed event never leaves the page inert).
- A new page whose conversation is not registered the usual way must be added to the same rule, or its columns keep « Fermer ».
