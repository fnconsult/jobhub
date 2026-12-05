// @vitest-environment jsdom
import type { JobOffer } from "@jobhub/shared";
import { createI18n } from "@jobhub/shared/i18n";
import { describe, expect, it } from "vitest";
import { renderInFrench } from "@/design/testing";
import { JobOfferView } from "./JobOfferView";

const t = createI18n("fr").t as unknown as Parameters<typeof JobOfferView>[0]["t"];
const offer = (url: string) => ({ id: "o1", title: "Responsable logistique", employer: "Acme Industrie", content: "Le poste.", source: { url } }) as JobOffer;
/** The « Source » detail's value. */
const sourceOf = (container: HTMLElement) => [...container.querySelectorAll(".job-offer-details > dt")].find((term) => term.textContent === "Source")!.nextElementSibling!;

describe("a Job Offer's source in its details, on its page and its Application's (ADR-0126 point 5, #1271)", () => {
  it("names the vendor it came from with its Entity Logo, served by Jobbbox", () => {
    const { container } = renderInFrench(<JobOfferView jobOffer={offer("https://candidat.francetravail.fr/offres/recherche/detail/123")} t={t} locale="fr" />);
    const source = sourceOf(container);
    expect(source.querySelector("img")!.getAttribute("src")).toBe("/logos/d/francetravail.fr.png?s=64");
  });

  it("shows another site with its own logo (#1269), never a vendor's", () => {
    const { container } = renderInFrench(<JobOfferView jobOffer={offer("https://www.welcometothejungle.com/fr/jobs/1")} t={t} locale="fr" />);
    const source = sourceOf(container);
    expect([...source.querySelectorAll("img")].map((img) => img.getAttribute("src"))).toEqual(["/logos/d/welcometothejungle.com.png?s=64"]);
    expect(source.querySelector(".ds-entity-name")).toBeNull();
  });
});
