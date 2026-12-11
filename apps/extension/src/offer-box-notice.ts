/**
 * « Cette offre est déjà dans votre Boîte de réception » (ADR-0136, #1319): what the Side Panel says when the Job Offer a
 * signed-in Candidate captured is already in their Boîte de réception: most often a job board's page of a posting an
 * Employer lookup found at its employer (its Job board alias), whose Capture gave that Job Offer rather than a second
 * one. It offers to open it there (the web app's Offer box, in a new tab) or to follow it from here.
 */
import type { createI18n } from "@jobhub/shared/i18n";

/** The Offer box entry's Job Offer on the web app (« Lire l'offre », ADR-0090): apps/web/src/routes.ts's `offerBoxOffer`. */
export const offerBoxOfferPath = (jobOfferId: string) => `/recherches?offre=${encodeURIComponent(jobOfferId)}`;

export interface InOfferBoxNoticeOptions {
  t: ReturnType<typeof createI18n>["t"];
  webOrigin: string;
  jobOfferId: string;
  /** « Suivre »: saves it as an Application, as the panel's form does. None while it cannot be followed from here. */
  follow?: () => void;
  /** The Note's icon, drawn by the panel. */
  icon?: Node;
}

/** The Design System Note saying so, with « Ouvrir dans la Boîte de réception » and, when it can be, « Suivre ». */
export function inOfferBoxNotice(document: Document, { t, webOrigin, jobOfferId, follow, icon }: InOfferBoxNoticeOptions): HTMLElement {
  const node = document.createElement("div");
  node.className = "ds-note in-offer-box";
  node.dataset.tone = "info";
  node.setAttribute("role", "status");
  const text = document.createElement("p");
  text.textContent = t("extension.analysis.inOfferBox");
  const actions = document.createElement("div");
  actions.className = "actions";
  const open = document.createElement("a");
  open.textContent = t("extension.analysis.openInOfferBox");
  open.className = "ds-button ds-button--secondary ds-button--sm";
  Object.assign(open, { href: `${webOrigin}${offerBoxOfferPath(jobOfferId)}`, target: "_blank", rel: "noopener" });
  actions.append(open);
  if (follow) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = t("extension.analysis.follow");
    button.className = "ds-button ds-button--primary ds-button--sm";
    button.addEventListener("click", follow);
    actions.append(button);
  }
  const content = document.createElement("div");
  content.append(text, actions);
  node.append(...(icon ? [icon] : []), content);
  return node;
}
