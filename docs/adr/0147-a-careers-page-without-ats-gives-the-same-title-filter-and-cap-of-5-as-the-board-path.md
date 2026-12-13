# A careers page without ATS gives the same title filter and cap of 5 as the board path

Status: accepted (issue #1366, PR #1367). Reuses ADR-0144 and ADR-0136 (`isForTheJob`).

A Target Company's careers page without ATS was read as a list: every posting it links to was followed and captured, without the title filter or the cap of 5 per Target Company (`MAX_POSTINGS_PER_TARGET_COMPANY`) of the board path, and each incomplete one cost an `offer_analysis` call (ADR-0144).

## Decision

- **Filter on the link, then on the posting.** A link whose text names another job of the ROME table (`isLinkForTheJob` false) is never followed. A link that names no job (« Voir l'offre », a bare address) is followed; the posting's own title (JSON-LD, else the page's main heading) is then checked with `isForTheJob` before the AI reads it, and, when the page has no title, the AI's reading is checked before capture.
- **Cap of 5, like the board path.** Postings already stored count toward the 5. `MAX_CAREERS_PAGE_READS` (15) bounds how many postings of one careers page are fetched while looking for those 5.
- **Listing page or not** is decided from the full list of postings, not the filtered one: a page whose links all name other jobs is a list, never read by the AI as one Job Offer.
- **No skip reason.** Dropped postings are not in the run report's skipped list, as on the board path.
- Privacy: fewer postings leave, nothing new; no change to `docs/privacy/register.md`.
