// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderInFrench } from "@/design/testing";
import { TargetCompanies, type TargetCompanyItem } from "./TargetCompanies";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

const company = (id: string, name: string, domain: string | null): TargetCompanyItem => ({
  id,
  name,
  domain,
  own: false,
  foundBy: null,
  city: "Lyon",
  activity: null,
  headcount: null,
  hiringScore: 80,
  jobOffers: [],
  spontaneousApplicationId: null,
  linkedInContacts: [],
});

const search = { industries: { sectors: [], subsectors: [], domains: [] }, criteriaVersion: "v1", latest: null };

describe("each Target Company's logo beside its name (ADR-0126, #1266)", () => {
  it("shows the logo Jobbbox serves for its Official domain, small, else its Monogram; its name is all a screen reader hears", () => {
    renderInFrench(
      <TargetCompanies
        profileId="p1"
        search={search}
        companies={[company("00000000-0000-4000-8000-000000000001", "Atelier Exemple", "atelier-exemple.test"), company("00000000-0000-4000-8000-000000000002", "Sans Domaine", null)]}
      />,
    );
    const known = screen.getByRole("heading", { name: "Atelier Exemple", level: 3 });
    const knownLogo = known.querySelector<HTMLElement>(".ds-entity-logo")!;
    expect(knownLogo.dataset.size).toBe("sm");
    expect(knownLogo.querySelector("img")!.getAttribute("src")).toBe("/logos/d/atelier-exemple.test.png?s=64");

    const unknown = screen.getByRole("heading", { name: "Sans Domaine", level: 3 });
    const monogram = unknown.querySelector<HTMLElement>(".ds-entity-logo")!;
    expect(monogram.dataset.size).toBe("sm");
    expect(monogram.dataset.monogram).toMatch(/^monogram[1-8]$/);
    expect(monogram.querySelector("img")).toBeNull();
  });
});
