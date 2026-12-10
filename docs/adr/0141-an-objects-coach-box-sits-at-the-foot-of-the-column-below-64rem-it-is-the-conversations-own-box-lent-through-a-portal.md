# An object's coach box sits at the foot of the column below 64rem; it is the conversation's own box, lent through a portal

Status: accepted (#1331, PR #1339). Completes ADR-0138 and ADR-0140; wide screens are unchanged.

ADR-0138 promised the object's coach box at the foot of the column. Building it settled four points.

## Decision

- **One box, lent.** The conversation draws its own box (badge, suggestions, help suggestions) and, while a column that closes to the coach is open over it, draws it at the column's foot with a React portal. One draft, one send, one box on the page.
- **Only an object's conversation lends it** (Application, Profile, Job Search, Job Digest). Home-page and menu conversations keep their box in the conversation; a Work Pane opened from the Fiche has none (its « Fermer » leads to the Fiche).
- **Writing keeps the column open; sending closes it** toward the coach (button, Enter, suggestion). The conversation rises (ADR-0140) with the message and the reply under way, and the focus lands in the conversation's box, not on the Top Bar button. Escape in the box at the foot closes the column the same way.
- **While the conversation rises or falls, the box goes back into the conversation** and moves with it.
- **The handle** above the box is `aria-hidden`, 44 px tall; a swipe up does what « Vers le coach » does, a swipe down nothing.

## Consequences

- `column-coach-box.tsx` holds the provider, the foot a column offers (`useColumnFoot`) and the handle; `useCoachMotion()` tells the conversation when it is moving.
- The web box has no file attachments (mobile only); the Fiche's « Demander au coach » sends its Help Article as the message.
