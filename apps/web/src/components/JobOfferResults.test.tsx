// @vitest-environment jsdom
import type { JobOffer, MatchScore } from "@jobhub/shared";
import { createI18n } from "@jobhub/shared/i18n";
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderInFrench } from "@/design/testing";
import { JobOfferResults } from "./JobOfferResults";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), usePathname: () => "/recherches/s1" }));

const t = createI18n("fr").t;
const matchScore = {
  score: 86,
  breakdown: {
    skills: { status: "match", covered: ["WMS"], missing: [] },
    seniority: { status: "unknown" },
    location: { status: "unknown" },
    salary: { status: "unknown" },
    contractType: { status: "unknown" },
  },
} as MatchScore;
const jobOffer = { id: "o1", title: "Responsable logistique", employer: "Acme Industrie", source: { url: "https://www.apec.fr/offres/1" } } as JobOffer;

describe("Job Offers found for a Profile", () => {
  it("lead to the Job Offer's page by default, its Match Score against that Profile", () => {
    renderInFrench(<JobOfferResults results={[{ jobOffer, matchScore, applicationId: null }]} profileId="p1" t={t} locale="fr" />);
    expect(screen.getByRole("link", { name: "Responsable logistique" }).getAttribute("href")).toBe("/offres/o1?profil=p1");
    expect(screen.getByRole("link", { name: "Lire l'offre" }).getAttribute("href")).toBe("/offres/o1?profil=p1");
  });

  it("lead where the page says, under « Conversation au centre » the Work Pane beside its conversation (#605)", () => {
    renderInFrench(
      <JobOfferResults results={[{ jobOffer, matchScore, applicationId: null }]} profileId="p1" t={t} locale="fr" offerHref={(id) => `/recherches/s1/offres/${id}`} />,
    );
    expect(screen.getByRole("link", { name: "Responsable logistique" }).getAttribute("href")).toBe("/recherches/s1/offres/o1");
    expect(screen.getByRole("link", { name: "Lire l'offre" }).getAttribute("href")).toBe("/recherches/s1/offres/o1");
  });

  it("show a Job Offer écartée from the Offer box « Écartée » (#816)", () => {
    renderInFrench(<JobOfferResults results={[{ jobOffer, matchScore, applicationId: null, dismissed: true }]} profileId="p1" t={t} locale="fr" />);
    expect(screen.getByRole("list", { name: "Offres trouvées" }).textContent).toContain("Écartée");
  });

  it("say nothing of an écart for one not écartée", () => {
    renderInFrench(<JobOfferResults results={[{ jobOffer, matchScore, applicationId: null }]} profileId="p1" t={t} locale="fr" />);
    expect(screen.getByRole("list", { name: "Offres trouvées" }).textContent).not.toContain("Écartée");
  });

  it("show each employer's logo beside its name, or its Monogram with no domain (ADR-0126, #1265)", () => {
    const known = { ...jobOffer, id: "o2", title: "DAF", employer: "Atelier Exemple", employerDomain: "atelier-exemple.test" } as JobOffer;
    renderInFrench(<JobOfferResults results={[{ jobOffer: known, matchScore, applicationId: null }, { jobOffer, matchScore, applicationId: null }]} profileId="p1" t={t} locale="fr" />);
    const [first, second] = [...document.querySelectorAll("li.job-offer-result")];
    const employer = first!.querySelector(".job-offer-result__meta .ds-entity-name")!;
    expect(employer.textContent).toBe("Atelier Exemple");
    expect(employer.querySelector<HTMLElement>(".ds-entity-logo")!.dataset.size).toBe("sm");
    expect(employer.querySelector("img")!.getAttribute("src")).toBe("/logos/d/atelier-exemple.test.png?s=64");
    const monogram = second!.querySelector<HTMLElement>(".job-offer-result__meta .ds-entity-logo")!;
    expect(monogram.dataset.monogram).toMatch(/^monogram[1-8]$/);
    expect(second!.querySelector(".job-offer-result__meta .ds-entity-name__text")!.textContent).toBe("Acme Industrie");
  });

  it("show the source of an offer a job board's API gave with its Entity Logo, served by Jobbbox (ADR-0126 point 5, #1271)", () => {
    const found = { ...jobOffer, source: { url: "https://candidat.francetravail.fr/offres/recherche/detail/123" } } as JobOffer;
    renderInFrench(<JobOfferResults results={[{ jobOffer: found, matchScore, applicationId: null }]} profileId="p1" t={t} locale="fr" />);
    const list = screen.getByRole("list", { name: "Offres trouvées" });
    expect(list.textContent).toContain("Source : France Travail");
    expect(list.querySelector("img")!.getAttribute("src")).toBe("/logos/d/francetravail.fr.png?s=64");
  });

  it("leave any other site's source as it was, its own logo being the sites' (#1269)", () => {
    const found = { ...jobOffer, source: { url: "https://www.welcometothejungle.com/fr/jobs/1" } } as JobOffer;
    renderInFrench(<JobOfferResults results={[{ jobOffer: found, matchScore, applicationId: null }]} profileId="p1" t={t} locale="fr" />);
    const list = screen.getByRole("list", { name: "Offres trouvées" });
    const source = [...list.querySelectorAll(".job-offer-result__meta > span")].find((fact) => fact.textContent!.startsWith("Source"))!;
    expect(source.textContent).toBe("Source : www.welcometothejungle.com");
    // The site's own logo (#1269), never a vendor's: no Entity Name, no Monogram (the employer's is its own fact, #1265).
    expect([...source.querySelectorAll("img")].map((img) => img.getAttribute("src"))).toEqual(["/logos/d/welcometothejungle.com.png?s=64"]);
    expect(source.querySelector(".ds-entity-name")).toBeNull();
  });

  it("show no figure and no ring for an incomplete score, only how many criteria were compared (#1376)", () => {
    const locationOnly = { score: 100, breakdown: { ...matchScore.breakdown, skills: { status: "unknown", covered: [], missing: [] }, location: { status: "match", offer: "Paris", wanted: ["Île-de-France"] } } } as MatchScore;
    const { container } = renderInFrench(<JobOfferResults results={[{ jobOffer, matchScore: locationOnly, applicationId: null }]} profileId="p1" t={t} locale="fr" />);
    const found = screen.getByRole("list", { name: "Offres trouvées" });
    expect(found.textContent).toContain("Score de correspondance : Incomplet (1 critère sur 5 comparé)");
    expect(found.textContent).toContain("1 critère sur 5");
    expect(found.textContent).toContain("Pourquoi ?");
    expect(found.textContent).not.toContain("100");
    expect(container.querySelector(".ds-ring")).toBeNull();
  });

  it("show a reliable score's figure in its ring", () => {
    const reliable = { ...matchScore, breakdown: { ...matchScore.breakdown, seniority: { status: "match", cvYears: 12, requiredYears: 8 } } } as MatchScore;
    const { container } = renderInFrench(<JobOfferResults results={[{ jobOffer, matchScore: reliable, applicationId: null }]} profileId="p1" t={t} locale="fr" />);
    expect(screen.getByRole("list", { name: "Offres trouvées" }).textContent).toContain("Score de correspondance : 86 / 100");
    expect(container.querySelector(".ds-ring")).not.toBeNull();
  });
});
