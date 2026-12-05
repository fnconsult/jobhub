// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EntityName } from "./EntityLogo";
import "./testing";

describe("EntityName (ADR-0126)", () => {
  it("puts the entity's Entity Logo before its name, the logo of its Official domain", () => {
    const { container } = render(<EntityName entity={{ name: "Groupe Sorelis", domain: "sorelis.fr" }} size="sm" />);
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.classList.contains("ds-entity-name")).toBe(true);
    const [logo, name] = [...wrapper.children] as HTMLElement[];
    expect(logo!.classList.contains("ds-entity-logo")).toBe(true);
    expect(logo!.dataset.size).toBe("sm");
    expect(logo!.querySelector("img")!.getAttribute("src")).toBe("/logos/d/sorelis.fr.png?s=64");
    expect(name!.textContent).toBe("Groupe Sorelis");
  });

  it("shows the Monogram with no domain, and its name is all a screen reader hears", () => {
    const { container } = render(<EntityName entity={{ name: "Groupe Sorelis", domain: null }} size="lg" />);
    const logo = container.querySelector<HTMLElement>(".ds-entity-logo")!;
    expect(logo.dataset.monogram).toMatch(/^monogram[1-8]$/);
    expect(logo.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelector(".ds-entity-name__text")!.textContent).toBe("Groupe Sorelis");
  });

  it("may show other text than the name beside the logo, the logo still the entity's", () => {
    const { container } = render(
      <EntityName entity={{ name: "Groupe Sorelis", domain: "sorelis.fr" }} size="sm">
        <a href="/candidatures/1">DAF · Groupe Sorelis</a>
      </EntityName>,
    );
    expect(container.querySelector(".ds-entity-name__text a")!.textContent).toBe("DAF · Groupe Sorelis");
    expect(container.querySelector("img")!.getAttribute("src")).toBe("/logos/d/sorelis.fr.png?s=64");
  });
});
