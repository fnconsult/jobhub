/**
 * The Job Offer at the head of the Side Panel (ADR-0054): its title, then « [logo] Employer · Location », and the Match
 * Score's ring once there is one.
 *
 *   const head = jobOfferHead(document, jobOffer, WEB_ORIGIN);
 *   panel.append(head.node);
 *   head.show(view); // the score line, and its ring
 *
 * The employer's Entity Logo (ADR-0126, #1270) comes from Jobbbox's origin (`origin`), by the domain Jobbbox's API gave
 * the Job Offer it stored (`employerDomain`). A posting not saved yet, read from the page in view (`postingWhere`), has
 * none: its employer shows its Monogram. Nothing of the page (its favicon, `og:image`, JobPosting logo) is ever an image.
 */
import type { JobOffer } from "@jobhub/shared";
import { entityName } from "./entity-logo";
import type { CapturedJobOffer } from "./job-page";
import type { MatchScoreView } from "./match-score-view";

function element<K extends keyof HTMLElementTagNameMap>(document: Document, tag: K, text: string, className?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

/** « [logo] Employer · Location », or nothing when neither is known. The logo stands only beside the employer's name. */
function whereLine(document: Document, { employer, location }: CapturedJobOffer, domain: string | null | undefined, origin: string): HTMLElement | null {
  const name = employer?.trim();
  const place = location?.trim();
  if (!name && !place) return null;
  const line = element(document, "p", "", "meta");
  if (name) line.append(entityName(document, { name, domain }, origin, "sm"));
  if (name && place) line.append(" · ");
  if (place) line.append(place);
  return line;
}

/**
 * The posting in view's « [Monogram] Employer · Location » (« Offre détectée sur cette page »): not saved yet, it has no
 * domain Jobbbox gave, and whatever the page says is never one.
 */
export function postingWhere(document: Document, posting: CapturedJobOffer, origin: string): HTMLElement | null {
  return whereLine(document, posting, null, origin);
}

/** The Job Offer Jobbbox stored: its employer's logo by the domain Jobbbox's API gave it (`employerDomain`), else its Monogram. */
export function jobOfferHead(document: Document, jobOffer: JobOffer, origin: string): { node: HTMLElement; show: (view: MatchScoreView) => void } {
  const node = element(document, "div", "", "job-offer");
  const text = element(document, "div", "", "job-offer__text");
  text.append(element(document, "h2", jobOffer.title, "job-offer__title"));
  const where = whereLine(document, jobOffer, jobOffer.employerDomain, origin);
  if (where) text.append(where);
  node.append(text);
  return {
    node,
    show(view) {
      text.append(element(document, "p", view.score, "score"));
      if (view.ring === undefined) return;
      // The score line above says it: the ring only draws it.
      const ring = element(document, "span", "", "ds-ring");
      ring.setAttribute("aria-hidden", "true");
      ring.style.setProperty("--ds-ring-value", String(view.ring));
      ring.append(element(document, "span", String(view.ring)));
      node.append(ring);
    },
  };
}
