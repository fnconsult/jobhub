// @vitest-environment jsdom
import type { JobOffer } from "@jobhub/shared";
import { createI18n } from "@jobhub/shared/i18n";
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderInFrench } from "@/design/testing";
import { JobOfferTiles, JobOfferView, RecaptureNotice } from "./JobOfferView";

const t = createI18n("fr").t;
const jobOffer = { id: "o1", title: "DAF", employer: "Atelier Exemple", employerDomain: "atelier-exemple.test", location: "Lyon", source: {}, content: "Poste de DAF." } as JobOffer;


describe("a Job Offer's employer (ADR-0126, #1265)", () => {
  it("heads its tiles with its logo, large, beside its name", () => {
    renderInFrench(<JobOfferTiles jobOffer={jobOffer} t={t} locale="fr" />);
    const tile = screen.getByText("Employeur").closest("div")!;
    expect(tile.querySelector("dd")!.textContent).toBe("Atelier Exemple");
    const logo = tile.querySelector<HTMLElement>("dd .ds-entity-logo")!;
    expect(logo.dataset.size).toBe("lg");
    expect(logo.querySelector("img")!.getAttribute("src")).toBe("/logos/d/atelier-exemple.test.png?s=64");
  });

  it("shows its logo beside its name under « Employeur », or its Monogram with no domain", () => {
    renderInFrench(<JobOfferView jobOffer={{ ...jobOffer, employerDomain: null }} t={t} locale="fr" />);
    const detail = screen.getByText("Employeur").nextElementSibling!;
    expect(detail.querySelector(".ds-entity-name__text")!.textContent).toBe("Atelier Exemple");
    expect(detail.querySelector<HTMLElement>(".ds-entity-logo")!.dataset.monogram).toMatch(/^monogram[1-8]$/);
    expect(detail.querySelector("img")).toBeNull();
  });
});

describe("a Job Offer to capture again (#1303)", () => {
  it("invites the Candidate to capture it again from its site", () => {
    renderInFrench(<RecaptureNotice jobOffer={{ ...jobOffer, recaptureNeeded: true }} t={t} />);
    expect(screen.getByRole("status").textContent).toBe(
      "Le texte de cette offre contient plus que l'annonce. Ouvrez-la sur son site et capturez-la de nouveau avec l'extension Jobbbox : son résumé et son score de correspondance porteront sur l'annonce seule.",
    );
  });

  it("says its text was removed, not that it holds more than the posting, when its text is empty (the #1224 purge emptied it)", () => {
    renderInFrench(<RecaptureNotice jobOffer={{ ...jobOffer, content: "", recaptureNeeded: true }} t={t} />);
    expect(screen.getByRole("status").textContent).toBe(
      "Le texte de cette offre a été retiré. Ouvrez-la sur son site et capturez-la de nouveau avec l'extension Jobbbox : son texte, son résumé et son score de correspondance porteront sur l'annonce.",
    );
  });

  it("says nothing of a Job Offer whose text is the posting's", () => {
    const { container } = renderInFrench(<RecaptureNotice jobOffer={jobOffer} t={t} />);
    expect(container.textContent).toBe("");
  });
});
