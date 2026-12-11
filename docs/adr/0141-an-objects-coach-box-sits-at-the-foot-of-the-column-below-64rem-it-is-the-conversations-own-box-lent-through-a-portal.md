# An object's coach box sits at the foot of the column below 64rem; it is the conversation's own box, lent through a portal

Status: accepted (#1331, PR #1339; the app: #1333, PR #1341). Completes ADR-0138 and ADR-0140; wide screens are unchanged.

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

## In the app (#1333)

- **The same rules**: the full page over an object's conversation (its Fiche, its Activité, a section opened over the conversation) has the conversation's own box at its foot, under the handle, kept above the keyboard.
- **No portal in React Native: the box is lent.** The conversation gives the shell its box as it draws (`CoachBoxInColumn`, `apps/mobile/src/shell/column-foot.tsx`) and the shell draws it at the full page's foot (`ColumnFootPlace`), one commit after the conversation's.
- **So the box reads its draft itself** (`apps/mobile/src/conversation/draft.ts`): the draft lives in a small store, not in the conversation's state, and the box's TextInput reads it. With the draft in the conversation's state, the TextInput at the foot got each keystroke's text a commit late, and React Native wrote the text it had before back to native in between: the keystrokes typed meanwhile were lost (« E2E Depuis la fiche » became « E2E Depuis la fihec » on CI's iPhones). Read in the box, each keystroke reaches its TextInput in its own commit, at the foot as in the conversation. `coach-box-typing.test.tsx` keeps this, with a TextInput that writes back what React Native would.
- **A context the box reads must reach the foot**: the shell draws it outside the providers between the shell and the screen; the conversation provides `CoachBox` again around it.
