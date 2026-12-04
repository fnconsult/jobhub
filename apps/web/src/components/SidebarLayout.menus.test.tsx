// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderInFrench } from "@/design/testing";
import type { UnfoldedMenu } from "@/sidebar-menus";
import { SidebarLayout } from "./SidebarLayout";

const pathname = vi.hoisted(() => ({ current: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.current, useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }) }));

const PROFILE = { id: "11111111-1111-4111-8111-111111111111", name: "DAF", archived: false };
const SEARCH = "22222222-2222-4222-8222-222222222222";

const JOB_SEARCHES: UnfoldedMenu = { shown: [{ id: SEARCH, label: "DAF · 12 oct.", href: `/recherches/${SEARCH}`, toHandle: true }], total: 4 };

function Page({ jobSearches = JOB_SEARCHES }: { jobSearches?: UnfoldedMenu }) {
  return (
    <SidebarLayout profiles={[PROFILE]} canAddProfile={false} title="Accueil" version="1.2.3" freeConversations={[]} menus={{ jobSearches }}>
      <p>Page</p>
    </SidebarLayout>
  );
}

const sidebar = () => screen.getAllByRole("navigation").find((nav) => within(nav).queryByRole("link", { name: /^Boîte de réception/ }))!;
const linksOf = (list: HTMLElement) => within(list).getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")]);

describe("the Sidebar's Boîte de réception unfolds into its objects (#606, ADR-0070)", () => {
  beforeEach(() => {
    pathname.current = "/";
    window.localStorage.clear();
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });

  it("unfolds Boîte de réception into its Job Searches, those unseen marked, then « Tout voir (N) » to its page", () => {
    renderInFrench(<Page />);
    expect(linksOf(within(sidebar()).getByRole("list", { name: "Boîte de réception" }))).toEqual([
      ["DAF · 12 oct., à traiter", `/recherches/${SEARCH}`],
      ["Tout voir (4)", "/recherches"],
    ]);
  });

  it("has no « Job Digests »: they are a Section of Mon compte (ADR-0124, #1235)", () => {
    renderInFrench(<Page />);
    expect(within(sidebar()).queryByRole("link", { name: /^Job Digests/ })).toBeNull();
    expect(within(sidebar()).queryByRole("list", { name: "Job Digests" })).toBeNull();
  });

  it("highlights the Job Search open rather than Boîte de réception", () => {
    pathname.current = `/recherches/${SEARCH}`;
    renderInFrench(<Page />);
    expect(within(sidebar()).getByRole("link", { name: /DAF · 12 oct\./ }).getAttribute("aria-current")).toBe("page");
    expect(within(sidebar()).getByRole("link", { name: "Boîte de réception" }).getAttribute("aria-current")).toBeNull();
  });

  it("leads Boîte de réception to its menu's page, the Profile left to the conversation", () => {
    renderInFrench(<Page />);
    expect(within(sidebar()).getByRole("link", { name: "Boîte de réception" }).getAttribute("href")).toBe("/recherches");
  });

  it("carries « N », the offers à traiter of the Offer box, beside Boîte de réception, said in words to a screen reader (#818)", () => {
    renderInFrench(<Page jobSearches={{ ...JOB_SEARCHES, count: 12 }} />);
    const link = within(sidebar()).getByRole("link", { name: "Boîte de réception, 12 offres à traiter" });
    expect(link.querySelector(".sidebar-count")?.textContent).toBe("12");
    expect(link.getAttribute("href")).toBe("/recherches");
  });

  it("carries it with no Job Search to unfold into too, « 1 offre » in the singular", () => {
    renderInFrench(<Page jobSearches={{ shown: [], total: 0, count: 1 }} />);
    expect(within(sidebar()).getByRole("link", { name: "Boîte de réception, 1 offre à traiter" }).querySelector(".sidebar-count")?.textContent).toBe("1");
  });

  it("shows « 99+ » over 99, the exact number said to a screen reader (#939)", () => {
    renderInFrench(<Page jobSearches={{ ...JOB_SEARCHES, count: 128 }} />);
    expect(within(sidebar()).getByRole("link", { name: "Boîte de réception, 128 offres à traiter" }).querySelector(".sidebar-count")?.textContent).toBe("99+");
  });

  it("carries nothing at zero", () => {
    renderInFrench(<Page jobSearches={{ ...JOB_SEARCHES, count: 0 }} />);
    expect(within(sidebar()).getByRole("link", { name: "Boîte de réception" }).querySelector(".sidebar-count")).toBeNull();
  });

});
