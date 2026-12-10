// @vitest-environment jsdom
import { applicationsFilterView, NO_APPLICATIONS_FILTER, type ApplicationsFilter, type FilteredApplication } from "@jobhub/shared";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ApplicationsSorting } from "@/applications/menu";
import { renderInFrench } from "@/design/testing";
import { I18nProvider } from "@/i18n/I18nProvider";
import { ApplicationsFilterHeader, ApplicationsFilterProvider, ApplicationsTopBarTitle } from "./ApplicationsFilter";
import { CompactTopBarActions, TopBarActionsProvider, useTopBarState } from "./top-bar";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh: vi.fn(), push: vi.fn() }), usePathname: () => "/candidatures" }));

const DAF = { profileId: "p-daf", profileName: "DAF", profileArchived: false };
const CONSULTANTE = { profileId: "p-cons", profileName: "Consultante", profileArchived: false };
const at = (status: FilteredApplication["status"], profile = DAF): FilteredApplication => ({ status, ...profile });
/** On DAF: 2 À postuler, 1 Postulée, 1 Refusée; on Consultante: 1 Entretien. */
const APPLICATIONS = [at("to_apply"), at("to_apply"), at("applied"), at("rejected"), at("interview", CONSULTANTE)];

/** A screen `width` px wide (1rem = 16px), its `(width < Nrem)` media queries answered as the browser would. */
function screenOf(width: number) {
  vi.stubGlobal("matchMedia", (query: string) => {
    const rem = Number(/^\(width < (\d+)rem\)$/.exec(query)?.[1]);
    return { matches: Number.isFinite(rem) && width < rem * 16, addEventListener: () => {}, removeEventListener: () => {} };
  });
}

/** Mes candidatures as SidebarShell lays it out: its title and the compact Top Bar's actions, then the page's header. */
function ApplicationsPage({
  filter = NO_APPLICATIONS_FILTER,
  applications = APPLICATIONS,
  sorting,
}: {
  filter?: ApplicationsFilter;
  applications?: FilteredApplication[];
  sorting?: ApplicationsSorting;
}) {
  const state = useTopBarState(true);
  const view = applicationsFilterView(applications, filter);
  return (
    <ApplicationsFilterProvider candidateId="c1" on={view.active} name={`Filtrer les candidatures : ${view.inProgress} en cours`}>
      <TopBarActionsProvider state={state}>
        <header>
          <ApplicationsTopBarTitle title="Mes candidatures" />
          {state.mode !== "wide" ? <CompactTopBarActions /> : null}
        </header>
        <main>
          <ApplicationsFilterHeader view={view} filter={filter} {...(sorting ? { sorting } : {})} />
        </main>
      </TopBarActionsProvider>
    </ApplicationsFilterProvider>
  );
}

/** What renderInFrench renders, for a rerender. */
const inFrench = (ui: ReactNode) => <I18nProvider locale="fr">{ui}</I18nProvider>;

const header = () => screen.getByRole("region", { name: "Vos candidatures" });
const statuses = () => within(header()).getByRole("group", { name: "Filtrer par étape" });
const filterIcon = () => within(screen.getByRole("banner")).getByRole("button", { name: /^Filtrer les candidatures/ });

describe("Mes candidatures' filter header (#1314)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    replace.mockClear();
    window.localStorage.clear();
  });

  it("counts the Applications en cours and terminées, its bar the share terminées", () => {
    screenOf(1440);
    renderInFrench(<ApplicationsPage />);
    expect(within(header()).getByText("4", { selector: ".filter-count b" })).toBeTruthy();
    expect(within(header()).getByText("1 terminée")).toBeTruthy();
    const bar = within(header()).getByRole("progressbar", { name: "Terminées : 1 sur 5" });
    expect(bar.getAttribute("aria-valuenow")).toBe("1");
    expect(bar.getAttribute("aria-valuemax")).toBe("5");
  });

  it("offers each status as a toggle with its count, « Toutes » pressed, the end states last", () => {
    screenOf(1440);
    renderInFrench(<ApplicationsPage />);
    const chips = within(statuses()).getAllByRole("button");
    expect(chips.map((chip) => chip.getAttribute("aria-label"))).toEqual([
      "Toutes, 4 candidatures",
      "À postuler, 2 candidatures",
      "Postulée, 1 candidature",
      "Relancée, 0 candidature",
      "Entretien, 1 candidature",
      "Offre reçue, 0 candidature",
      "Acceptée, 0 candidature",
      "Refusée, 1 candidature",
      "Abandonnée, 0 candidature",
    ]);
    expect(chips.map((chip) => chip.getAttribute("aria-pressed"))).toEqual(["true", "false", "false", "false", "false", "false", "false", "false", "false"]);
  });

  it("writes a status chosen into the address, in place, pressed at once; « Toutes » takes it out", async () => {
    screenOf(1440);
    const user = userEvent.setup();
    const { rerender } = renderInFrench(<ApplicationsPage />);
    await user.click(within(statuses()).getByRole("button", { name: /^Postulée,/ }));
    expect(replace).toHaveBeenCalledWith("/candidatures?statut=applied", { scroll: false });
    expect(within(statuses()).getByRole("button", { name: /^Postulée,/ }).getAttribute("aria-pressed")).toBe("true");

    rerender(inFrench(<ApplicationsPage filter={{ ...NO_APPLICATIONS_FILTER, status: "applied", profileId: "p-daf" }} />));
    await user.click(within(statuses()).getByRole("button", { name: /^Toutes,/ }));
    expect(replace).toHaveBeenLastCalledWith("/candidatures?profil=p-daf", { scroll: false });
  });

  it("offers the Profiles when the Applications are on several, « Tous les profils » first", async () => {
    screenOf(1440);
    const user = userEvent.setup();
    renderInFrench(<ApplicationsPage />);
    const profiles = within(header()).getByRole("group", { name: "Filtrer par profil" });
    expect(within(profiles).getAllByRole("button").map((chip) => chip.getAttribute("aria-label"))).toEqual(["Tous les profils, 4 candidatures", "Consultante, 1 candidature", "DAF, 3 candidatures"]);
    await user.click(within(profiles).getByRole("button", { name: /^Consultante,/ }));
    expect(replace).toHaveBeenCalledWith("/candidatures?profil=p-cons", { scroll: false });
  });

  it("offers no Profile to choose while the Applications are on one", () => {
    screenOf(1440);
    renderInFrench(<ApplicationsPage applications={[at("applied"), at("interview")]} />);
    expect(within(header()).queryByRole("group", { name: "Filtrer par profil" })).toBeNull();
  });

  it("shows the Archived Applications with « Archivées », a toggle with their count, kept with the status chosen", async () => {
    screenOf(1440);
    const user = userEvent.setup();
    const { rerender } = renderInFrench(<ApplicationsPage filter={{ ...NO_APPLICATIONS_FILTER, status: "to_apply" }} />);
    const archived = () => within(within(header()).getByRole("group", { name: "Candidatures archivées" })).getByRole("button");
    expect(archived().getAttribute("aria-label")).toBe("Archivées, 0 candidature");
    expect(archived().getAttribute("aria-pressed")).toBe("false");
    await user.click(archived());
    expect(replace).toHaveBeenCalledWith("/candidatures?statut=to_apply&archivees=1", { scroll: false });

    rerender(inFrench(<ApplicationsPage filter={{ ...NO_APPLICATIONS_FILTER, showArchived: true }} />));
    expect(archived().getAttribute("aria-pressed")).toBe("true");
    expect(archived().getAttribute("aria-label")).toBe("Archivées, 1 candidature");
    await user.click(archived());
    expect(replace).toHaveBeenLastCalledWith("/candidatures", { scroll: false });
  });

  it("is folded and unfolded by the Top Bar's filter icon on a computer, a disclosure for it, the choice kept under its own key", async () => {
    screenOf(1440);
    const user = userEvent.setup();
    const { unmount } = renderInFrench(<ApplicationsPage />);
    const icon = filterIcon();
    expect(icon.getAttribute("aria-controls")).toBe(header().querySelector(".filter-head")!.id);
    expect(icon.getAttribute("aria-expanded")).toBe("true");
    await user.click(icon);
    expect(icon.getAttribute("aria-expanded")).toBe("false");
    expect(header().querySelector(".filter-head")!.getAttribute("data-fold")).toBe("folded");
    expect(window.localStorage.getItem("jobbbox.applicationsHeader.c1")).toBe("folded");
    expect(window.localStorage.getItem("jobbbox.offerBoxHeader.c1")).toBeNull();
    unmount();

    renderInFrench(<ApplicationsPage />);
    expect(filterIcon().getAttribute("aria-expanded")).toBe("false");
  });

  it("shows a filter on as a dot on the icon", () => {
    screenOf(1440);
    const { rerender } = renderInFrench(<ApplicationsPage />);
    expect(filterIcon().querySelector(".filter-dot")).toBeNull();
    rerender(inFrench(<ApplicationsPage filter={{ ...NO_APPLICATIONS_FILTER, profileId: "p-daf" }} />));
    expect(filterIcon().querySelector(".filter-dot")).not.toBeNull();
  });

  it("on a phone, opens as a panel under the Top Bar by the icon, the focus on the chip chosen; a choice closes it, the focus back on the icon", async () => {
    screenOf(375);
    const user = userEvent.setup();
    renderInFrench(<ApplicationsPage />);
    const icon = filterIcon();
    expect(icon.getAttribute("aria-expanded")).toBe("false");
    await user.click(icon);
    expect(icon.getAttribute("aria-expanded")).toBe("true");
    expect(header().querySelector(".filter-head")!.hasAttribute("data-open")).toBe(true);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Toutes, 4 candidatures");

    await user.click(within(statuses()).getByRole("button", { name: /^Entretien,/ }));
    expect(replace).toHaveBeenCalledWith("/candidatures?statut=interview", { scroll: false });
    expect(header().querySelector(".filter-head")!.hasAttribute("data-open")).toBe(false);
    expect(document.activeElement).toBe(filterIcon());
  });

  it("on a phone, Échap closes the panel", async () => {
    screenOf(375);
    const user = userEvent.setup();
    renderInFrench(<ApplicationsPage />);
    await user.click(filterIcon());
    await user.keyboard("{Escape}");
    expect(header().querySelector(".filter-head")!.hasAttribute("data-open")).toBe(false);
    expect(document.activeElement).toBe(filterIcon());
  });

  it("sorts the cards from a select, the latest saved first by default, its choice written into the address with the filter kept (#1325)", async () => {
    screenOf(1440);
    const user = userEvent.setup();
    renderInFrench(<ApplicationsPage filter={{ ...NO_APPLICATIONS_FILTER, status: "applied" }} />);
    const sort = within(header()).getByRole("combobox", { name: "Trier" }) as HTMLSelectElement;
    expect(within(sort).getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Les plus récentes d'abord",
      "Offre, de A à Z",
      "Offre, de Z à A",
      "Profil, de A à Z",
      "Prochain entretien d'abord",
      "Étape, dans l'ordre du parcours",
    ]);
    expect(sort.selectedOptions[0]!.textContent).toBe("Les plus récentes d'abord");

    await user.selectOptions(sort, "Offre, de Z à A");
    expect(replace).toHaveBeenCalledWith("/candidatures?statut=applied&tri=offre&ordre=desc", { scroll: false });
    await user.selectOptions(sort, "Les plus récentes d'abord");
    expect(replace).toHaveBeenLastCalledWith("/candidatures?statut=applied", { scroll: false });
  });

  it("keeps the address's sort when a chip is chosen, one the select does not offer named as the address gives it (#1325)", async () => {
    screenOf(1440);
    const user = userEvent.setup();
    renderInFrench(<ApplicationsPage sorting={{ sort: "statut", order: "desc" }} />);
    const sort = within(header()).getByRole("combobox", { name: "Trier" }) as HTMLSelectElement;
    expect(sort.selectedOptions[0]!.textContent).toBe("Étape, ordre inverse");

    await user.click(within(statuses()).getByRole("button", { name: /^Postulée,/ }));
    expect(replace).toHaveBeenCalledWith("/candidatures?statut=applied&tri=statut&ordre=desc", { scroll: false });
  });
});
