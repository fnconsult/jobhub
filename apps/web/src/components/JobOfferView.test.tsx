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

describe("a Job Offer found at its employer by the Employer lookup (ADR-0136, #1316)", () => {
  const found = (foundBy: "employer" | "intermediary"): JobOffer => ({
    ...jobOffer,
    source: { url: "https://carrieres.exemple-industrie.test/offres/7001" },
    jobBoardAlias: { url: "https://www.linkedin.com/jobs/view/4099000001/", foundBy },
  });

  it("says « Trouvée sur le site de l'employeur » under its source, with « Voir l'annonce reçue » to the job board's link through the Exit Page", () => {
    renderInFrench(<JobOfferView jobOffer={found("employer")} t={t} locale="fr" />);
    const source = screen.getByText("Source").nextElementSibling!;

    expect(source.textContent).toContain("Trouvée sur le site de l'employeur");
    const link = screen.getByRole("link", { name: "Voir l'annonce reçue" });
    expect(link.getAttribute("href")).toBe(`/sortie?url=${encodeURIComponent("https://www.linkedin.com/jobs/view/4099000001/")}`);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(screen.getByRole("link", { name: "Voir l'offre sur carrieres.exemple-industrie.test" })).toBeTruthy();
  });

  it("« du recruteur » when the alert named the recruiting firm; nothing for a Job Offer found otherwise", () => {
    const { unmount } = renderInFrench(<JobOfferView jobOffer={found("intermediary")} t={t} locale="fr" />);
    expect(screen.getByText("Trouvée sur le site du recruteur")).toBeTruthy();
    unmount();

    renderInFrench(<JobOfferView jobOffer={{ ...jobOffer, source: { url: "https://carrieres.exemple-industrie.test/offres/7001" } }} t={t} locale="fr" />);
    expect(screen.queryByText(/^Trouvée sur le site/)).toBeNull();
    expect(screen.queryByRole("link", { name: "Voir l'annonce reçue" })).toBeNull();
  });
});

describe("a Job Offer's Posting date, as the app shows it (#1358)", () => {
  const postedTile = (offer: JobOffer) => {
    renderInFrench(<JobOfferTiles jobOffer={offer} t={t} locale="fr" />);
    return screen.getByText("Date de publication").closest("div")!.querySelector("dd")!.textContent;
  };

  it("shows its date in its tiles, the day it was in Paris", () => {
    expect(postedTile({ ...jobOffer, postedAt: new Date("2026-11-30T23:30:00Z") })).toBe("1 décembre 2026");
  });

  it("says its date is unknown when its source did not state it", () => {
    expect(postedTile(jobOffer)).toBe("date inconnue");
  });

  it("shows it among its details too", () => {
    renderInFrench(<JobOfferView jobOffer={{ ...jobOffer, postedAt: new Date("2026-10-19T00:00:00Z") }} t={t} locale="fr" />);
    expect(screen.getByText("Date de publication").nextElementSibling!.textContent).toBe("19 octobre 2026");
  });
});
