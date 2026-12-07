// @vitest-environment jsdom
import { monogramOf } from "@jobhub/shared/entity-logo";
import { describe, expect, it } from "vitest";
import { entityLogo, entityName } from "./entity-logo";

const JOBBBOX = "https://jobbbox.test";

describe("an Entity Logo in the extension (ADR-0126, #1270)", () => {
  it("with an Official domain: the logo Jobbbox serves, from its own origin, decorative, its size set", () => {
    const tile = entityLogo(document, { name: "Groupe Sorelis", domain: "sorelis.fr" }, JOBBBOX, "sm");
    expect(tile.className).toBe("ds-entity-logo");
    expect(tile.dataset.size).toBe("sm");
    expect(tile.getAttribute("aria-hidden")).toBe("true");
    const img = tile.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("https://jobbbox.test/logos/d/sorelis.fr.png?s=64");
    expect(img.getAttribute("srcset")).toBe("https://jobbbox.test/logos/d/sorelis.fr.png?s=64 1x, https://jobbbox.test/logos/d/sorelis.fr.png?s=128 2x");
    expect(img.getAttribute("alt")).toBe("");
    expect(img.className).toBe("ds-entity-logo__image");
    expect([img.width, img.height]).toEqual([20, 20]);
  });

  it("with no domain: the Monogram, the name's initials on a Design System colour, and no image at all", () => {
    const tile = entityLogo(document, { name: "Groupe Sorelis", domain: null }, JOBBBOX, "sm");
    expect(tile.querySelector("img")).toBeNull();
    expect(tile.dataset.monogram).toMatch(/^monogram[1-8]$/);
    expect(tile.getAttribute("aria-hidden")).toBe("true");
    const svg = tile.querySelector("svg")!;
    expect(svg.namespaceURI).toBe("http://www.w3.org/2000/svg");
    expect(svg.getAttribute("class")).toBe("ds-entity-logo__monogram");
    expect(svg.textContent).toBe("GS");
  });

  it("a logo that fails to load (none stored: a 404) gives way to the Monogram, coloured by its domain", () => {
    const tile = entityLogo(document, { name: "Groupe Sorelis", domain: "sorelis.fr" }, JOBBBOX, "sm");
    tile.querySelector("img")!.dispatchEvent(new Event("error"));
    expect(tile.querySelector("img")).toBeNull();
    expect(tile.querySelector("svg")!.textContent).toBe("GS");
    expect(tile.dataset.monogram).toBe(monogramOf("Groupe Sorelis", "sorelis.fr").colour);
  });

  it("stands before the entity's name, which carries the meaning", () => {
    const named = entityName(document, { name: "Groupe Sorelis", domain: "sorelis.fr" }, JOBBBOX, "sm");
    expect(named.className).toBe("ds-entity-name");
    expect(named.firstElementChild!.className).toBe("ds-entity-logo");
    expect(named.querySelector(".ds-entity-name__text")!.textContent).toBe("Groupe Sorelis");
  });
});
