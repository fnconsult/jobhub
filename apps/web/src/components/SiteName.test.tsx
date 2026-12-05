// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SiteName } from "./SiteName";
import "@/design/testing";

describe("SiteName (ADR-0126 point 4, #1269)", () => {
  it("shows the logo of the domain a site is named by, www. removed, beside its name", () => {
    const { container } = render(<SiteName site="https://www.Welcometothejungle.com/fr/jobs/1">Welcome to the Jungle</SiteName>);
    expect(container.querySelector("img")!.getAttribute("src")).toBe("/logos/d/welcometothejungle.com.png?s=64");
    expect(container.querySelector(".site-name")!.textContent).toBe("Welcome to the Jungle");
  });

  it("draws its Monogram from the site's name, not from the words beside it", () => {
    const { container } = render(
      <SiteName site="http://10.0.0.1/offre" name="Indeed">
        Source : Indeed
      </SiteName>,
    );
    expect(container.querySelector("[data-monogram]")!.textContent).toBe("I");
    expect(container.textContent).toBe("ISource : Indeed");
  });

  it("is named by its domain when given no name", () => {
    const { container } = render(<SiteName site="em.cadremploi.fr" />);
    expect(container.querySelector("img")!.getAttribute("src")).toBe("/logos/d/em.cadremploi.fr.png?s=64");
    expect(container.textContent).toBe("em.cadremploi.fr");
  });

  it("names a sender given by its address by the address's domain", () => {
    const { container } = render(<SiteName site="alertes@cadremploi.fr" />);
    expect(container.querySelector("img")!.getAttribute("src")).toBe("/logos/d/cadremploi.fr.png?s=64");
    expect(container.textContent).toBe("alertes@cadremploi.fr");
  });

  it("shows a Monogram, never a logo, for a shared sending platform or an address that names no site", () => {
    for (const site of ["bounce.sendgrid.net", "http://10.0.0.1/offre", "intranet"]) {
      const { container, unmount } = render(<SiteName site={site} />);
      expect(container.querySelector("img"), site).toBeNull();
      expect(container.querySelector("[data-monogram]"), site).not.toBeNull();
      unmount();
    }
  });

  it("keeps its fallback (a Provenance site's 🌐) where there is no logo, never a Monogram", () => {
    const { container } = render(<SiteName site="apec.fr" fallback={<span className="globe">🌐</span>} />);
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector(".globe")).not.toBeNull();
    expect(container.querySelector("[data-monogram]")).toBeNull();
  });

  it("is an xs logo by default, of any size asked", () => {
    expect(render(<SiteName site="apec.fr" />).container.querySelector<HTMLElement>(".ds-entity-logo")!.dataset.size).toBe("xs");
    expect(render(<SiteName site="apec.fr" size="sm" />).container.querySelector<HTMLElement>(".ds-entity-logo[data-size='sm']")).not.toBeNull();
  });

  it("sits in its text as one block on the line's baseline, the logo never apart from its name, a long name wrapping inside", () => {
    const css = readFileSync("apps/web/src/components/SiteName.css", "utf8");
    expect(css).toMatch(/\.site-name \{[^}]*display: inline-block;[^}]*max-width: 100%;/);
    expect(css).toMatch(/\.site-name \{[^}]*overflow-wrap: anywhere;/);
    expect(css).toMatch(/\.site-name > \.ds-entity-logo,\n\.site-name > \.site-glyph \{\s*margin-inline-end: var\(--space-1\);/);
  });
});
