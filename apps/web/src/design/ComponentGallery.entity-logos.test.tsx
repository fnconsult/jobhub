// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ComponentGallery } from "./ComponentGallery";
import { renderInFrench } from "./testing";

describe("the gallery's Entity Logos (ADR-0126)", () => {
  it("shows EntityLogo at every size, with a fixture's logo and with Monograms, each beside its name", () => {
    renderInFrench(<ComponentGallery />);
    const section = screen.getByRole("region", { name: "Logos d'entités" });
    for (const size of ["xs", "sm", "md", "lg", "xl"]) {
      const row = within(section).getByRole("group", { name: `Taille ${size}` });
      const logos = [...row.querySelectorAll<HTMLElement>(`.ds-entity-logo[data-size="${size}"]`)];
      expect(logos.length).toBeGreaterThanOrEqual(3);
      // A fixture's logo, never a real brand's: a reserved domain (RFC 2606).
      expect(row.querySelector("img")!.getAttribute("src")).toMatch(/^\/logos\/d\/[a-z-]+\.test\.png\?s=64$/);
      expect(row.querySelectorAll(".ds-entity-logo[data-monogram]").length).toBeGreaterThanOrEqual(2);
      // Never alone: its name follows it.
      for (const logo of logos) expect(logo.parentElement!.textContent!.trim().length).toBeGreaterThan((logo.textContent ?? "").length);
    }
  });
});
