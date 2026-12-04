# Accessibility floor for a senior audience

The design is Notion-like (whites, light greys), but the audience is 40+. Every screen meets WCAG 2.1 AA:
- body text is at least 16px
- the Candidate can change the text size
- light greys are used only for surfaces and borders, never for body text
- no function is reachable only through an unlabelled icon

Don't "refine" the look by greying text or shrinking type.

## Amendment: metadata text and the exceptions it allows (issue #317, 2026-10-23)

The floor above is for body text. Metadata (a token count and a time, a renewal date, the line under a Coach reply, the words beside a closed button) may be smaller, within these limits:
- at least 0.8125rem (13 px at the standard text size), in `rem`, so it follows the Candidate's text size
- at least 4.5:1 against its background, so `#6b6a67` on white and never `#9b9a97`
- both are design tokens: `--font-size-meta` (0.8125rem) and `--color-text-meta` (`#6b6a67`), checked by the token audit
- never the only place a piece of information or a function lives

Two exceptions were also recorded:
- **The Coach shows no author names.** « Votre coach » and « Vous » are read only by screen readers. Sighted readers tell the turns apart by alignment, by a background on the Candidate's messages at least 3:1 against the surface (the accent colour, 6.2:1 against the panel), and by the activity glyph before each Coach reply.
- **The activity glyph is small (1.15em) and animated.** It is decorative (`aria-hidden`), since the step's text sits beside it. It stays still under `prefers-reduced-motion` and meets 3:1 as a graphic (`#d97757`, 3.1:1 on white). Screen readers hear when a task starts and when it ends or fails, not each step.

- Provenance lines and the tokens and time spent of a stopped action are metadata: the e2e text floor is 13 px for them (#334).

Every function keeps a visible label, on mobile too: an icon alone, even with an `aria-label` and a tooltip, does not meet the floor.

## Amendment: the AI Activity stop icon (issues #316 and #333, 2026-10-24)

One more exception, asked by the user after #316 closed (« dans les tâches, retire le libellé Arrêter garde l'icône et rajoute l'icône d'arrêt à côté du texte en cours lorsque les tâches sont cachées »):
- **In AI Activity, Stop is an icon alone.** It is a filled square in a bordered button, on each running action in the pane and, with the pane closed, beside the words of the step in progress in the top bar.
- It is named by an `aria-label` and a tooltip that say which action it stops (« Arrêter la recherche d'offres », « Arrêter la réponse du coach »), never just « Arrêter ».
- It is never the only way to stop. The Job Search's page keeps its labelled « Arrêter la recherche », and the Coach Panel's « Envoyer » becomes a labelled « Arrêter » while a reply is on its way.
- Its target is at least the top bar's control height there, and at least 2.25rem in the pane. It sits right beside the action's name or step in words, so it is never read out of context.
- Stopping asks for no confirmation. It is disabled once asked (« Arrêt en cours… »), and the stopped action stays in the pane, in words and in very light red.

The exception covers this icon only. Every other function still needs a visible label.

## Amendment: the AI Activity button (2026-10-24)

One more exception, asked by the user (« retire le libellé AI activity du bouton des tâches IA »):
- **The AI Activity button never shows its label « Activité IA ».** At rest it shows the tasks icon and the page's summary, or the icon alone on a page with no AI content and on a phone; open, a close icon; while an action runs, the step in words.
- Its label stays its accessible name and its tooltip.
- The words (the summary or the step) sit outside the button's bordered frame, which holds the icon alone, as metadata. They are still part of the one button: clicking them opens the pane, they are in its accessible name, and Tab stops once. Stop sits beside the button, after the frame.

The exception covers this button only. Every other function still needs a visible label.

## Amendment: the Signalement icon (issue #375, 2026-10-25)

One more exception, asked in #375 (part of #278):
- **In the Sidebar's foot, the Signalement entry is an icon alone**: the bug, on « Mon compte »'s row, to its right. It never moves and never changes glyph. The Sidebar drawer on phones has the same row.
- It is named « Signalement » by its `aria-label`, and shows the tooltip « Signalement » on hover and on focus. Its target is at least 44 px, and Tab stops on it once, right after « Mon compte ».
- It is never the only way in. Like AI Activity's Stop, a labelled way sits elsewhere: the Coach Panel's foot keeps the labelled links « Signaler un problème » and « Proposer une idée » (#345). The exception holds on that condition; the icon does not ship to production alone, without those links.
- It opens the Signalement dialog, whose controls all have visible labels (Bug / Idée, Annuler / Envoyer). The glyph in the dialog's title is decorative (`aria-hidden`) beside the title in words, and under `prefers-reduced-motion` it switches at once rather than morphing.

The exception covers this icon only. Every other function still needs a visible label.

## Amendment: the Back Office's Compact Density (ADR-0053, 2026-10-27)

The Back Office is read by Administrators, not by Candidates. It uses the Compact Density:
- body text at least 0.875rem (14 px) and metadata at least 0.78125rem (12.5 px), still in `rem`
- contrast stays at least 4.5:1, and every function keeps a visible label
- these are tokens of the Compact Density, checked by the token audit like the Confort ones

The Candidate's pages, the extension and the emails keep the Confort Density and the floor above. The look is no longer "Notion-like": the visual direction is Mercury's (ADR-0053). "Don't grey text" still holds.

## Amendment: Candidate buttons keep the 44 px target (issue #467, 2026-10-30)

Confort's control height is 40px, which at the standard text size left Design System buttons at 42.5px, under the floor. On Candidate pages, Design System buttons take `--control-height` of 2.75rem (44px) in `app.css`; the Back Office and the Design System page previews keep their density's height. Job Offer title links get the same target. Settling 40px against 44px at token level is left open.

## Amendment: WCAG 2.2 AA (ADR-0066, 2026-10-30)

The floor now targets **WCAG 2.2 AA** instead of 2.1 AA (#506, on the research of #499). 2.2 keeps every 2.1 criterion but 4.1.1 Parsing, and adds criteria that the help and its motions touch:
- **2.5.8 Target Size (Minimum)**: every target is at least 24 × 24 px. The controls above that are 44 px or more already meet it.
- **3.2.6 Consistent Help**: help stays at the same place on every page (« Aide et coach » in the Top Bar). Explainer Videos and Micro-animations live inside Help Articles and add no second way in.
- **2.4.11 Focus Not Obscured (Minimum)**: a focused control is never hidden by a sticky bar or a panel.

## Amendment: the native app follows the system text size (ADR-0076, 2026-11-04)

In the native app, text follows the system's Dynamic Type (iOS) or font scale (Android) instead of the Text Size, which the app does not offer. The 16 pt body-text floor, the 44 pt targets, visible labels and the contrast audit hold, in both themes; screens are tested up to the largest accessibility sizes, where ADR-0070's columns fall back to full-screen panes because the width is measured in rem. Every pane closes by its « Fermer » button, never only by a gesture.

## Amendment: the native app's « + » and pencil (ADR-0076, issue #683, 2026-11-04)

Two icons of the native app's conversation shell carry only an accessible label (VoiceOver and TalkBack read « Joindre un lien ou un document » and « Nouvelle conversation »), on the same terms as the exceptions above:
- **The pencil in the Top Bar** has a labelled twin: « Nouvelle conversation », first in the drawer.
- **« + » in the box**, as in the Claude iOS app, is for a link or a document (PDF, DOCX); the choices it will open (#690) are in words. It sits beside « Envoyer », in words, and pasting a link into the box needs no « + ».
- Both are at least 44 pt, with a 3:1 glyph.

The exception covers these two icons only. « Menu », « Fiche », « Activité », « Envoyer », « Fermer » and « Arrêter » show their words.

## Amendment: the message box's badge and Send while the Candidate writes (issue #933, 2026-11-09)

Asked by the product owner after reviewing #933 (« when empty show the 2 buttons with the labels, when start writing, reduce them to the OS icon of enter for the envoyer and the AI dot for the coach AI »; then « change the dot to state AI or IA »), so the text keeps the box's width on a narrow column:
- **While the box is empty, « Coach IA » and « Envoyer au coach » show their words**, as every function does. Once the Candidate writes, they shrink: the badge to « IA » (« AI » in English), still in words, Send to the Enter key (↵), an icon alone. Sent or emptied, the box shows their words again.
- Their words never leave the page: they stay in each button's accessible name, show at once on the keyboard's focus, and show after the pointer rests 2 seconds on either, floating over the text without moving it, until the pointer leaves or Escape (1.4.13). A touch has no hover: the icons alone.
- Send is never only an icon: Enter sends from the box, which says so in the Help Articles, and the label is back as soon as the box is empty. « Arrêter », while a reply is on its way, keeps its words. *On a column narrower than 32rem, the amendment of #1249 (2026-12-04) replaces this: Send stays an icon in the empty box too.*
- The AI disclosure (AI Act art. 50(1)) stays in words while the Candidate writes: « IA » on the badge, the conversation's opening message, and the badge's dialog in full.
- Both stay at least 44 px, the glyphs at least 3:1.

The exception covers Send's icon, in the web conversation's box only. Every other function still needs a visible label. *The amendment of #1249 (2026-12-04) extends it to every box built on `CoachComposer`, and to the empty box on a narrow column.*

## Amendment: the Text Size one step down, and Petit under the floor (issue #1152, 2026-11-26)

Decided by the product owner (François), 2026-11-26: the default text is made smaller by shifting the Text Size one step down. Body text at each step, before → after:

| Step | Before | After |
|---|---|---|
| Petit | 16 px | **12 px** |
| Standard (the default) | 17 px | **16 px** |
| Moyen | 18 px | **17 px** |
| Grand | 20 px | **18 px** |

- **The 16 px floor is now the default's.** Standard and every step above keep Confort body text at 16 px at least, and the e2e text floors are checked at the default. The token audit (`auditDesignTokens`) holds every step but Petit to it.
- **Petit alone goes below it**, as the Candidate's own choice on the slider of Préférences or the select of the public pages, never by default: 12 px body text, and metadata scaled with it (about 9.75 px). The token audit refuses a Petit under 12 px. The stored values (`small`, `standard`, `large`, `xlarge`) and the labels do not change: a device that had « Standard » now shows 16 px, and Moyen gives back the former default.
- **The text shrinks, never the targets.** At every step, Design System controls keep their height at the Standard size (`--size-control: max(2.5rem, 40px)` in Confort, `max(2rem, 32px)` in Compact) and the Candidate's pages keep the 44 px target (`--control-height: max(2.75rem, 44px)`, now also on the Sidebar's account button and Usage Meter); a `min-height` or `min-width` set in rem is written `max(<rem>, <px at Standard>)`. WCAG 2.5.8's 24 × 24 px holds at Petit. `e2e/text-size-small.spec.ts` checks that every control keeps, at Petit, the target size it reached at Standard (44, 40 or 24 px), a link inside a sentence aside, and that nothing runs off the side.
- **Known shortfall, accepted by the product owner.** 12 px body text is under the usual readability recommendations for a 40+ audience (the RGAA and WCAG guidance generally take 16 px as the comfortable body size; WCAG 1.4.4 is met by the browser's zoom and the larger steps, not by Petit). It is recorded here as the product owner's decision; the default stays on the floor.
- **The Back Office (Compact) has a floor of 12 px**, decided by the product owner the same day (« plancher de 12 px dans le Back Office »): it still scales from the root as ADR-0053 says, 14 px body text at the default (it was 14.875 px), and every Compact size is `max(<rem>, 12px)`, so at Petit its body text and metadata stop at 12 px instead of 10.5 and 9.4 px. The other steps are unchanged. The token audit holds every Compact size to 12 px at the smallest Text Size, the CSS lint (`auditStylesheet` in Compact) refuses a size in rem that Petit would take under 12 px unless it is written `max(<rem>, 12px)`, and `e2e/design-system-tokens.spec.ts` reads the Back Office at Petit. The native app follows the system text size (amendment of 2026-11-04) and is not changed; only the name a Signalement gives the system's scale (`textSizeOf`) follows the new Petit.

## Amendment: the message box is one line at every width (issue #1249, 2026-12-04)

Decided by the product owner (François), 2026-12-04, on the narrow column's empty box, then two lines high, the text above and « Coach IA » and « Envoyer au coach » in words on a row under it: « this should never happen ». On his capture, the badge's « IA » and the Enter key (↵) stand at the right of the field, on its line. This changes the amendment of #933:
- **There is never a row under the text.** The badge and Send stand at the right of the field, on its line, at every width.
- **On a column narrower than 32rem (a phone, a tablet, a narrow window), they are their icons at all times, the box empty or not**: the badge « IA » (« AI » in English), still in words, and Send the Enter key (↵), an icon alone. The 32rem is the message box's own width (`@container message-box`), not the window's.
- **On a column of 32rem or more, nothing changes**: empty, « Coach IA » and « Envoyer au coach » show their words on the text's line; once the Candidate writes, their icons; emptied, their words again.
- **Send is an icon alone in the empty box on a narrow column**, which #933 did not allow. Its words stay in its accessible name, show at once on the keyboard's focus and after the pointer rests 2 seconds on it (useDwellReveal), floating over the text without moving it; Enter sends from the box, which the Help Articles say. A touch has no hover: on a phone, the icon alone, with Enter on the keyboard.
- **What #933 holds does not change otherwise**: the AI disclosure (AI Act art. 50(1)) stays in words (« IA » on the badge, the conversation's opening message, the badge's dialog in full); the badge and Send stay at least 44 px on the Candidate's pages, their glyphs at least 3:1; while a reply is on its way, « Arrêter » keeps its words, on the same line; the badge keeps its words beside it on a wide column, and on a narrow one stays « IA », as while the Candidate writes, so the row never needs a second line (the product owner's follow-up of 2026-12-04).
- **It holds for every box built on `CoachComposer` (`coach-panel-composer-inline`)**: the Coach conversation, the home page, « Créer un profil » (`ProfileOnboarding`) and the Back Office Assistant. The Assistant's badge « Assistant IA » shrinks to « IA » and its « Envoyer » to the Enter key in the same way; its controls keep the Compact Density's height (`--size-control`), as every Back Office control does (ADR-0053), and « En savoir plus » (« IA dans Jobbbox ») moves under the box, beside « Lecture seule ».

`e2e/message-box.spec.ts` checks it at 390 and 700 px: the empty box is one line, nothing runs off the side, and the targets are at least 44 px. The exception covers the badge's and Send's icons in these message boxes only. Every other function still needs a visible label.

## Amendment: the web drawer's close icon (issue #1251, 2026-12-04)

Decided by the product owner, 2026-12-04:
- **In the web menu drawer, « Fermer le menu » is an icon alone** (✕), named by its words (`aria-label` and `title`: « Fermer le menu » / « Close menu »), like « Masquer le menu ».
- It sits on the logo's row, at its right, never on a row of its own. Its target is at least 44 px and its glyph at least 3:1, in both themes.
- Closing by it or by Escape puts the focus back on « Menu ».
- **« Masquer le menu »**, the Sidebar's collapse button, was already an icon alone named by its words (`aria-label` and `title`); this amendment records it too.

The exception covers these two icons only. Every other function still needs a visible label.

## Amendment: the message box's corners follow its buttons (issue #1258, 2026-12-04)

The message box's corner radius is half its buttons' height plus its padding: `calc(var(--composer-target) / 2 + var(--composer-padding))`, so 30 px around the Candidate's 44 px buttons and 24 px in the Back Office Assistant (Compact, 32 px). The corner is concentric with the badge « IA » and Send (↵): on one line the box is a pill, and at 8 lines the corner stays the same, never an oval. `--composer-padding` (`--space-2`) sits beside `--composer-target` in `.coach-panel-composer-inline`.
- **There is deliberately no Design System token for it**: `--radius-control` (999) would turn a tall box into an oval, and `--radius-card` (10 px) leaves the buttons sticking out of the corners.
- The formula leaves out the 1 px border, so a one-line box is 1 px short of a perfect half-circle, which cannot be seen.

`e2e/message-box.spec.ts` checks the four corners, the pill on one line, the same corner at 8 lines, the text inside the rounded edge and the focus ring, at 390 and 1280 px.
