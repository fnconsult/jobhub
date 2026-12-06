// @vitest-environment jsdom
import { createI18n } from "@jobhub/shared/i18n";
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { CompanyDossierState } from "@/company-dossiers";
import { renderInFrench } from "@/design/testing";
import { CompanyDossierView, type DossierOf } from "./CompanyDossierView";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

const t = createI18n("fr").t as unknown as Parameters<typeof CompanyDossierView>[0]["t"];
const of: DossierOf = { kind: "application", id: "a1" };

const registerDossier = {
  source: "french_register",
  reliability: "official",
  employer: "Acme Industrie",
  siren: "552100554",
  name: "ACME INDUSTRIE",
  financials: [],
  executiveRoles: [],
  suggestedContactRoles: [],
  news: [],
  newsSearched: true,
  builtAt: new Date("2026-11-01T10:00:00Z"),
} as unknown as Extract<CompanyDossierState, { status: "built" }>["dossier"];

const logoOf = (element: Element | null) => element?.querySelector<HTMLElement>(".ds-entity-logo") ?? null;

describe("the Company Dossier's logos (ADR-0126, #1266)", () => {
  it("heads the dossier with its company's logo, large, beside its name, and names it with its logo in its facts", () => {
    renderInFrench(<CompanyDossierView of={of} state={{ status: "built", dossier: registerDossier, domain: "acme-industrie.fr" }} t={t} locale="fr" />);
    const head = logoOf(document.querySelector(".company-dossier-head"))!;
    expect(head.dataset.size).toBe("lg");
    expect(head.querySelector("img")!.getAttribute("src")).toBe("/logos/d/acme-industrie.fr.png?s=64");
    expect(document.querySelector(".company-dossier-head")!.textContent).toBe("Acme Industrie");

    const name = screen.getByText("Nom").nextElementSibling!;
    expect(name.querySelector(".ds-entity-name__text")!.textContent).toBe("ACME INDUSTRIE");
    expect(logoOf(name)!.querySelector("img")!.getAttribute("src")).toBe("/logos/d/acme-industrie.fr.png?s=64");
  });

  it("shows its Monogram when the company has no Official domain, and leaves « site web » a text link", () => {
    const webDossier = { ...registerDossier, source: "web", reliability: "less_reliable", employer: "Globex Robotics", website: "https://globex.example", sources: [] } as unknown as typeof registerDossier;
    renderInFrench(<CompanyDossierView of={of} state={{ status: "built", dossier: webDossier, domain: null }} t={t} locale="fr" />);
    expect(logoOf(document.querySelector(".company-dossier-head"))!.dataset.monogram).toMatch(/^monogram[1-8]$/);
    const website = screen.getByText("Site web").nextElementSibling!;
    expect(website.querySelector(".ds-entity-logo")).toBeNull();
    expect(website.querySelector("a")!.textContent).toBe("https://globex.example");
  });

  it("names the agency and the Presumed Employer each with its own logo, else its Monogram", () => {
    renderInFrench(
      <CompanyDossierView
        of={of}
        state={{ status: "awaiting_confirmation", agency: "Cabinet Talents", agencyDomain: "cabinet-talents.example", presumedEmployer: "Acme Industrie" }}
        t={t}
        locale="fr"
      />,
    );
    const agency = screen.getByText(/Cabinet Talents/).closest(".ds-entity-name")!;
    expect(logoOf(agency)!.querySelector("img")!.getAttribute("src")).toBe("/logos/d/cabinet-talents.example.png?s=64");
    const presumed = screen.getByText(/Acme Industrie/).closest(".ds-entity-name")!;
    expect(logoOf(presumed)!.dataset.monogram).toMatch(/^monogram[1-8]$/);
  });
});
