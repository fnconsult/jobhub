// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { contrastRatio, designTokens, type Theme } from "@jobhub/shared/design";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderInFrench } from "@/design/testing";
import { SidebarShell } from "./SidebarShell";

vi.mock("next/navigation", () => ({
  usePathname: () => "/candidatures",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

function Shell() {
  return (
    <SidebarShell brand={{ href: "/", label: "Jobbbox" }} nav={() => <nav aria-label="Navigation principale" />} title="Candidatures" signOut={false}>
      <p>La page</p>
    </SidebarShell>
  );
}

// The web app's one stylesheet (ADR-0018), comments removed.
const css = readFileSync("apps/web/src/app/app.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
/** The declarations of the rules whose selector list holds `selector` exactly, joined. */
const declarations = (selector: string) =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, each]) => each!.split(",").some((part) => part.trim() === selector))
    .map(([, , body]) => body!)
    .join(";");
const value = (body: string, property: string) => new RegExp(`(?:^|;|\\s)${property}\\s*:\\s*([^;]+)`).exec(body)?.[1]?.trim() ?? null;
const THEMES: Theme[] = ["light", "dark"];
const en = JSON.parse(readFileSync("packages/shared/src/i18n/locales/en.json", "utf8"));

describe("« Fermer le menu » in the web Sidebar's drawer, on the logo's row (#1251, ADR-0009)", () => {
  beforeEach(() => {
    // Below 64rem: the Sidebar is a drawer.
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  async function openDrawer() {
    const user = userEvent.setup();
    renderInFrench(<Shell />);
    await user.click(within(screen.getByRole("banner")).getAllByRole("button", { name: "Menu" })[0]!);
    return { user, drawer: screen.getByRole("dialog", { name: "Menu" }) };
  }

  it("is the ✕ alone, at the right of the logo in the drawer's head, named by its words and their tooltip", async () => {
    const { drawer } = await openDrawer();
    const close = within(drawer).getByRole("button", { name: "Fermer le menu" });

    expect(close.getAttribute("aria-label")).toBe("Fermer le menu");
    expect(close.getAttribute("title")).toBe("Fermer le menu");
    expect(close.textContent).toBe("");
    expect(close.querySelector("svg")).not.toBeNull();
    expect(close.classList.contains("sidebar-close")).toBe(true);

    const head = close.parentElement!;
    expect(head.classList.contains("sidebar-head")).toBe(true);
    const brand = within(drawer).getByRole("link", { name: "Jobbbox" });
    expect([...head.children]).toEqual([brand, close]);
  });

  it("leaves the logo and its link as they were", async () => {
    const { drawer } = await openDrawer();
    const brand = within(drawer).getByRole("link", { name: "Jobbbox" });
    expect(brand.getAttribute("href")).toBe("/");
    expect(brand.classList.contains("brand")).toBe(true);
    expect(brand.textContent).toBe("Jobbbox");
    expect(brand.querySelector("svg.ds-logo")).not.toBeNull();
  });

  it("closes the drawer and gives the focus back to the Menu button", async () => {
    const { user, drawer } = await openDrawer();
    await user.click(within(drawer).getByRole("button", { name: "Fermer le menu" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement?.classList.contains("menu-toggle")).toBe(true);
  });

  it("closes the drawer on Escape too, the focus back on the Menu button", async () => {
    const { user } = await openDrawer();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement?.classList.contains("menu-toggle")).toBe(true);
  });

  it("is named « Close menu » in English", () => {
    expect(en.sidebar.close).toBe("Close menu");
  });

  it("never gets a row of its own: the drawer's head does not wrap, the logo giving way", () => {
    expect(value(declarations(".sidebar-drawer .sidebar-head"), "flex-wrap")).toBe("nowrap");
    // The logo keeps its own width, as before, and shrinks (min-width: 0, its own rule) rather than push the ✕ under it.
    expect(value(declarations(".sidebar-drawer .sidebar-head .brand"), "flex")).toBe("0 1 auto");
    expect(value(declarations(".sidebar .brand"), "min-width")).toBe("0");
    expect(value(declarations(".sidebar-head .sidebar-close"), "flex")).toBe("none");
    expect(value(declarations(".sidebar-head .sidebar-close"), "margin-left")).toBe("auto");
  });

  it("is a target of 44px at least, both ways", () => {
    const rule = declarations(".sidebar-head .sidebar-close");
    for (const property of ["width", "min-height"]) expect(value(rule, property), property).toMatch(/^max\(44px,/);
    expect(value(rule, "padding")).toBe("0");
  });

  it.each(THEMES)("draws its glyph at 3:1 at least on the drawer, at rest and hovered, in the %s theme", (theme) => {
    expect(value(declarations(".sidebar-head .sidebar-close"), "color")).toBe("var(--color-secondary)");
    expect(value(declarations(".sidebar-head .sidebar-close:hover"), "color")).toBe("var(--color-text)");
    expect(value(declarations(".sidebar-head .sidebar-close:hover"), "background")).toBe("var(--color-hover)");
    const { secondary, text, nav, hover } = designTokens.color;
    expect(contrastRatio(secondary[theme], nav[theme])).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(text[theme], hover[theme])).toBeGreaterThanOrEqual(3);
  });
});
