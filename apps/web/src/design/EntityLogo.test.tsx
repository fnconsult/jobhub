// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { fireEvent, render } from "@testing-library/react";
import { monogramOf } from "@jobhub/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EntityLogo, type EntityLogoSize, EntityName } from "./EntityLogo";
import "./testing";

const tile = (container: HTMLElement) => container.querySelector<HTMLElement>(".ds-entity-logo")!;

afterEach(() => vi.restoreAllMocks());

describe("EntityLogo (ADR-0126)", () => {
  it("asks Jobbbox for the logo of the entity's domain, at 64 and 128 px, lazily, at a fixed size", () => {
    const { container } = render(<EntityLogo name="Groupe Sorelis" domain="sorelis.fr" size="md" />);
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("/logos/d/sorelis.fr.png?s=64");
    expect(img.getAttribute("srcset")).toBe("/logos/d/sorelis.fr.png?s=64 1x, /logos/d/sorelis.fr.png?s=128 2x");
    expect(img.getAttribute("alt")).toBe("");
    expect(img.getAttribute("width")).toBe("24");
    expect(img.getAttribute("height")).toBe("24");
    expect(img.getAttribute("loading")).toBe("lazy");
    expect(img.getAttribute("decoding")).toBe("async");
    expect(tile(container).dataset.size).toBe("md");
    expect(tile(container).hasAttribute("data-monogram")).toBe(false);
  });

  it("is hidden from screen readers: the name beside it says what it is", () => {
    for (const domain of ["sorelis.fr", null]) {
      const { container } = render(<EntityLogo name="Groupe Sorelis" domain={domain} size="sm" />);
      expect(tile(container).getAttribute("aria-hidden")).toBe("true");
    }
  });

  it("shows the Monogram with no domain: the name's initials on the colour its name hashes to", () => {
    const { container } = render(<EntityLogo name="Groupe Sorelis" size="lg" />);
    expect(container.querySelector("img")).toBeNull();
    expect(tile(container).textContent).toBe("GS");
    expect(tile(container).dataset.monogram).toBe(monogramOf("Groupe Sorelis").colour);
  });

  it("falls back on the Monogram when the logo fails to load (none stored: a 404)", () => {
    const { container } = render(<EntityLogo name="Groupe Sorelis" domain="sorelis.fr" size="md" />);
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(tile(container).textContent).toBe("GS");
    expect(tile(container).dataset.monogram).toBe(monogramOf("Groupe Sorelis", "sorelis.fr").colour);
  });

  it("falls back on the Monogram when the logo had already failed before the page came to life", () => {
    vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
    vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(0);
    const { container } = render(<EntityLogo name="Acme" domain="acme.test" size="md" />);
    expect(container.querySelector("img")).toBeNull();
    expect(tile(container).textContent).toBe("A");
  });

  it("tries the logo again when it is given another domain", () => {
    const { container, rerender } = render(<EntityLogo name="Acme" domain="acme.test" size="md" />);
    fireEvent.error(container.querySelector("img")!);
    rerender(<EntityLogo name="Acme" domain="acme.example" size="md" />);
    expect(container.querySelector("img")!.getAttribute("src")).toBe("/logos/d/acme.example.png?s=64");
  });

  describe("with a fallback in place of the Monogram (a Provenance site's 🌐, #1269)", () => {
    const globe = <span className="globe">🌐</span>;

    it("shows only the fallback with no domain", () => {
      const { container } = render(<EntityLogo name="apec.fr" size="xs" fallback={globe} />);
      expect(container.querySelector("img")).toBeNull();
      expect(container.querySelector(".globe")).not.toBeNull();
      expect(container.querySelector("[data-monogram]")).toBeNull();
    });

    it("shows the fallback while the logo loads, and the logo alone once it has", () => {
      const { container } = render(<EntityLogo name="apec.fr" domain="apec.fr" size="xs" fallback={globe} />);
      const img = container.querySelector("img")!;
      expect(img.getAttribute("src")).toBe("/logos/d/apec.fr.png?s=64");
      expect(container.querySelector(".globe")).not.toBeNull();
      expect(tile(container).dataset.loading).toBe("true");
      fireEvent.load(img);
      expect(container.querySelector(".globe")).toBeNull();
      expect(tile(container).hasAttribute("data-loading")).toBe(false);
    });

    it("keeps the fallback, never a Monogram, when no logo is stored (a 404)", () => {
      const { container } = render(<EntityLogo name="apec.fr" domain="apec.fr" size="xs" fallback={globe} />);
      fireEvent.error(container.querySelector("img")!);
      expect(container.querySelector("img")).toBeNull();
      expect(container.querySelector(".globe")).not.toBeNull();
      expect(container.querySelector("[data-monogram]")).toBeNull();
    });

    it("shows the logo that loaded before the page came to life", () => {
      vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
      vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(64);
      const { container } = render(<EntityLogo name="apec.fr" domain="apec.fr" size="xs" fallback={globe} />);
      expect(container.querySelector("img")).not.toBeNull();
      expect(container.querySelector(".globe")).toBeNull();
    });
  });

  it("comes in five sizes, in rem so it follows the Text Size: 1, 1.25, 1.5, 2 and 2.5", () => {
    const css = readFileSync("apps/web/src/design/EntityLogo.css", "utf8");
    const sizes: Record<EntityLogoSize, string> = { xs: "1rem", sm: "1.25rem", md: "1.5rem", lg: "2rem", xl: "2.5rem" };
    for (const [size, rem] of Object.entries(sizes)) {
      expect(css).toMatch(new RegExp(`\\.ds-entity-logo\\[data-size="${size}"\\] \\{\\s*--entity-logo-size: ${rem.replace(".", "\\.")};`));
    }
  });

  it("sits on the fixed light tile with a hairline border, in both themes, and takes each Monogram colour from its token", () => {
    const css = readFileSync("apps/web/src/design/EntityLogo.css", "utf8");
    expect(css).toMatch(/background: var\(--color-logo-tile\);/);
    expect(css).toMatch(/border: 1px solid var\(--color-border\);/);
    for (let n = 1; n <= 8; n++) expect(css).toContain(`.ds-entity-logo[data-monogram="monogram${n}"] {\n    background: var(--color-monogram-${n});`);
  });
});

describe("EntityName (ADR-0126 point 5)", () => {
  it("is the entity's name in text, its Entity Logo before it, small by default", () => {
    const { container } = render(<EntityName entity={{ name: "France Travail", domain: "francetravail.fr" }} />);
    const label = container.querySelector<HTMLElement>(".ds-entity-name")!;
    expect(label.textContent).toBe("France Travail");
    expect(label.querySelector("img")!.getAttribute("src")).toBe("/logos/d/francetravail.fr.png?s=64");
    expect(tile(container).dataset.size).toBe("xs");
  });

  it("shows its Monogram with no Official domain, and the text it is given in place of the name", () => {
    const { container } = render(
      <EntityName entity={{ name: "geo.api.gouv.fr", domain: null }} size="md">
        Géolocalisation
      </EntityName>,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(tile(container).dataset.size).toBe("md");
    expect(container.querySelector(".ds-entity-name")!.textContent).toBe(`${monogramOf("geo.api.gouv.fr").initials}Géolocalisation`);
  });

  it("is the name alone, with no tile, for no entity: Jobbbox's own code keeps its glyph", () => {
    const { container } = render(<EntityName entity={null}>Candidatures</EntityName>);
    expect(container.querySelector(".ds-entity-logo")).toBeNull();
    expect(container.textContent).toBe("Candidatures");
  });
});
