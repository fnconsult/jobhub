# On a phone, a card opens on its Fiche, the coach box stays at its foot, and the conversation rises from the bottom

Status: accepted (product owner, 2026-12-10, prototype `prototype/coach-du-bas`, variant C). Amends ADR-0070 and ADR-0076 below 64rem; wide screens are unchanged.

On a phone the conversation is the page, and the Fiche, « L'offre », « Documents », « Activité » and the Work Pane open over it, full screen, closed by ✕ « Fermer ». The product owner found that « Fermer » does not say where it leads, and that a Candidate who opens an Application or an offer from a list wants to see it before talking about it.

## Decision

Below 64rem (the web on a phone, and the Jobbbox app wherever its panes open full page, ADR-0076):

- **A column that leads back to the conversation says so.** The button that closed a column over the page with ✕ « Fermer » reads **« Vers le coach »**, with a speech-bubble icon, in the same place at the right of the column's head. Its accessible name is its words. Escape and Android's back do the same. A column that leads back to another column (the app's Work Pane opened over the Fiche) keeps ✕ « Fermer ». Beside the conversation (64rem and wider) the head keeps ✕ « Fermer », named « Fermer le volet ».
- **A card opens on its Fiche.** An Application opened from a card of « Mes candidatures » opens with its side panel on « Fiche ». An entry of the « Boîte de réception » opens on its Job Offer (the Fiche of its Application once followed). As it opens, the list's coach box leaves by the bottom. Other ways to an object (the Sidebar, a link in a reply, a notification, the address typed or reloaded) still open on the conversation.
- **The coach box stays at the column's foot, whole.** Under the column, the object's coach box: the same box as the conversation's, with its draft, attachments, suggestions and help suggestions. Writing there does not leave the column. **Sending** posts the message to the object's conversation and closes the column: the conversation rises from the bottom with the message in it and the reply under way. There is one draft per conversation, shared by both places. A grab handle above the box, swiped up, shows the conversation without sending.
- **The conversation rises from the bottom.** « Vers le coach », Escape, back, the handle and sending all close the column the same way: the conversation, its Top Bar and its box slide up from the bottom over the column in **240 ms**, `cubic-bezier(.2, .8, .2, 1)`. Going back to the Fiche (the Top Bar's « Fiche ») slides the conversation down in **200 ms**, `cubic-bezier(.4, 0, 1, 1)`. The list's box leaves in 200 ms. Under `prefers-reduced-motion` nothing slides: a 120 ms fade.
- **Focus**: after « Vers le coach », on the Top Bar's button that opens the column, as with « Fermer » today; after sending, in the conversation's box.

## Considered options

The prototype (https://claude.ai/artifact/SJEYLRFXbQA15ZcmxwEDxk) compared three variants at 390×844 and 375×667, light and dark:

- **A, the conversation rises over the Fiche**, the box leaving the screen entirely: clear, but the Fiche hid the coach and one could not write about what one was reading.
- **B, the Fiche pushed up** while the conversation rises (360 ms, iOS sheet curve), « ⌄ Retour au coach » at the left of the head: heavier, and a back button for a move that is not one.
- **C, the box stays at the Fiche's foot**: kept. The product owner asked that the box keep all its functions there, and that sending be what brings up the whole conversation.

The prototype's swipe down on the conversation to go back to the Fiche is not kept: it fights the thread's own scroll and the iOS system gesture; the Top Bar's « Fiche » does it.

## Consequences

- 240 ms is above ADR-0053's 150–220 ms: a full-screen move needs it to be read. It stays the only one.
- The coach box is drawn in two places on a phone; it must stay one component, one draft and one send.
- Help Article `glossary-fiche` and the pages' articles (`page-application`, `page-applications`, `page-job-search`) say « Vers le coach » for phones.
