// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { renderInFrench } from "@/design/testing";
import { EnrichedContactsPanel, type EnrichedContactsData } from "./EnrichedContactsPanel";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const state: EnrichedContactsData = {
  enabled: true,
  searchable: true,
  shared: false,
  searching: false,
  found: [],
  contacts: [
    {
      id: "c1",
      name: "Camille Martin",
      jobTitle: "Responsable du recrutement",
      emails: ["camille.martin@atelier-exemple.test"],
      phones: [],
      reachedAt: "2026-12-01T10:00:00.000Z",
      outdated: false,
      note: null,
      source: { provider: "kaspr", retrievedAt: "2026-12-01T10:00:00.000Z" },
    },
  ],
};

describe("an Enriched Contact's provider (ADR-0126 point 5, #1271)", () => {
  it("is named with its Entity Logo, which Jobbbox serves", () => {
    const { container } = renderInFrench(<EnrichedContactsPanel url="/api/applications/a/enriched-contacts" initial={state} hasDossier locale="fr" />);
    const source = [...container.querySelectorAll(".contact .hint")].find((hint) => hint.textContent!.includes("Source"))!;
    expect(source.textContent).toContain("Kaspr");
    expect(source.querySelector("img")!.getAttribute("src")).toBe("/logos/d/kaspr.io.png?s=64");
  });
});
