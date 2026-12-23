// @vitest-environment jsdom
import type { OfferBoxEntryRead, OfferBoxResponse, OfferBoxToCaptureRead } from "@jobhub/shared/reads";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderInFrench } from "@/design/testing";
import { I18nProvider } from "@/i18n/I18nProvider";
import { OfferBox, OfferBoxFilterProvider, OfferBoxTopBarTitle } from "./OfferBox";
import { Icons } from "./icons";
import { CompactTopBarActions, TOP_BAR_RANK, TopBarActionsProvider, useTopBarAction, useTopBarState } from "./top-bar";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }), usePathname: () => "/recherches" }));

const TODAY = "2026-11-05";

function entry(id: string, overrides: Partial<OfferBoxEntryRead> = {}): OfferBoxEntryRead {
  return {
    id,
    jobOffer: { id: `offer-${id}`, title: `Offre ${id}`, employer: "Acme Industrie", employerDomain: null, location: "Lyon", url: null, site: null, jobBoardAlias: null, postedAt: "2026-11-03T08:00:00.000Z", expiredAt: null, contractType: "cdi" },
    copies: [],
    profile: { id: "p1", name: "DAF" },
    scoredWith: { id: "p1", name: "DAF" },
    matchScore: 70,
    matchScoreCompared: null,
    firstArrivalAt: "2026-11-05T08:00:00.000Z",
    arrivalDay: TODAY,
    sources: [{ source: "job_search", at: "2026-11-05T08:00:00.000Z" }],
    state: "to_handle",
    applicationId: null,
    followedAt: null,
    dismissalReason: null,
    dismissedAt: null,
    laterUntil: null,
    ...overrides,
  };
}

/** An entry of « Précédemment »: arrived two days ago. */
const earlier = (id: string, matchScore: number, overrides: Partial<OfferBoxEntryRead> = {}) =>
  entry(id, { matchScore, arrivalDay: "2026-11-03", firstArrivalAt: "2026-11-03T08:00:00.000Z", ...overrides });

/** An « À capturer » entry (ADR-0124): a link of an email read today, à traiter, unless told otherwise. */
function link(id: string, overrides: Partial<OfferBoxToCaptureRead> = {}): OfferBoxToCaptureRead {
  return {
    id,
    kind: "to_capture",
    title: `Annonce ${id}`,
    link: `https://www.linkedin.com/jobs/view/${id}/`,
    senderDomain: "linkedin.com",
    employer: null,
    firstArrivalAt: "2026-11-05T07:00:00.000Z",
    arrivalDay: TODAY,
    sources: [{ source: "email", at: "2026-11-05T07:00:00.000Z" }],
    state: "to_handle",
    dismissalReason: null,
    dismissedAt: null,
    laterUntil: null,
    ...overrides,
  };
}

const undecided = (one: { state: string }) => one.state === "to_handle" || one.state === "later";
const box = (entries: OfferBoxEntryRead[], toCapture: OfferBoxToCaptureRead[] = []): OfferBoxResponse => ({
  today: TODAY,
  toHandle: [...entries, ...toCapture].filter(undecided).length,
  entries,
  toCapture,
});

const offerBox = () => screen.getByRole("region", { name: /^Offres à traiter/ });

/** AI Activity's « Activité » in the Top Bar, as AiActivity offers it; `running`: an AI action under way (ADR-0101). */
function Activity({ running }: { running: boolean }) {
  return <>{useTopBarAction({ id: "activity", rank: TOP_BAR_RANK.activity, label: "Activité", icon: Icons.activity, run: () => {}, running, controls: "activity-column", expanded: false })}</>;
}

/**
 * The Boîte de réception as SidebarShell lays it out: its title and the compact Top Bar's actions, then the page (#898);
 * `source`, its address's `source=`; `candidateId`, the Candidate signed in.
 */
function JobSearchesPage({ box: read, running = false, source, candidateId = "c1" }: { box: OfferBoxResponse; running?: boolean; source?: string | string[]; candidateId?: string }) {
  const state = useTopBarState(true);
  return (
    <OfferBoxFilterProvider candidateId={candidateId} toHandle={read.toHandle} source={source}>
      <TopBarActionsProvider state={state}>
        <header>
          <OfferBoxTopBarTitle title="Boîte de réception" />
          <Activity running={running} />
          {state.mode !== "wide" ? <CompactTopBarActions /> : null}
        </header>
        <main>
          <OfferBox box={read} />
        </main>
      </TopBarActionsProvider>
    </OfferBoxFilterProvider>
  );
}

/** A screen `width` px wide (1rem = 16px), its `(width < Nrem)` media queries answered as the browser would. */
function screenOf(width: number) {
  vi.stubGlobal("matchMedia", (query: string) => {
    const rem = Number(/^\(width < (\d+)rem\)$/.exec(query)?.[1]);
    return { matches: Number.isFinite(rem) && width < rem * 16, addEventListener: () => {}, removeEventListener: () => {} };
  });
}

/** A phone's width: below 40rem, the Top Bar is compact. */
function onAPhone() {
  screenOf(375);
}

const filterIcon = (name: string | RegExp = /^Filtrer les offres à traiter/) => within(screen.getByRole("banner")).getByRole("button", { name });
const day = (name: string) => within(offerBox()).getByRole("region", { name });

describe("the Offer box (« Offres à traiter », ADR-0090)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    refresh.mockReset();
    window.localStorage.clear();
  });

  it("heads with « N à traiter », « k traitées » and a progress bar, then the source chips each with its count", () => {
    renderInFrench(
      <OfferBox
        box={box([
          entry("a", { sources: [{ source: "email", at: "2026-11-05T08:00:00.000Z" }, { source: "job_search", at: "2026-11-05T09:00:00.000Z" }] }),
          entry("b"),
          entry("c", { state: "followed", applicationId: "app-c", followedAt: "2026-11-05T10:00:00.000Z" }),
        ])}
      />,
    );

    expect(within(offerBox()).getByRole("heading", { level: 2 }).textContent).toContain("Offres à traiter");
    expect(within(offerBox()).getByText("2", { selector: ".filter-count b" })).toBeTruthy();
    expect(within(offerBox()).getByText("1 traitée")).toBeTruthy();
    expect(within(offerBox()).getByRole("progressbar", { name: "Traitées : 1 sur 3" }).getAttribute("aria-valuenow")).toBe("1");
    const chips = within(offerBox()).getByRole("group", { name: "Filtrer par source" });
    expect(within(chips).getAllByRole("button").map((chip) => chip.textContent)).toEqual(["Toutes2", "Recherche2", "Job Digest0", "Email1", "Lien du coach0", "Extension0", "Partage0"]);
    expect(within(chips).getByRole("button", { name: "Toutes, 2 à traiter" }).getAttribute("aria-pressed")).toBe("true");
  });

  describe("its header on a computer or an iPad, compact (#1310)", () => {
    /** Heights by class, as the browser would lay them out; `resize()` plays the ResizeObserver's callback. */
    function laidOut(heights: Record<string, number>) {
      let resize = () => {};
      vi.stubGlobal(
        "ResizeObserver",
        class {
          constructor(callback: () => void) {
            resize = callback;
          }
          observe() {}
          disconnect() {}
        },
      );
      const spy = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
        return Object.entries(heights).find(([name]) => this.classList.contains(name))?.[1] ?? 0;
      });
      return { resize: () => act(() => resize()), restore: () => spy.mockRestore() };
    }

    it("pins the day's and the tier's headings under the header's and the day's heading's real heights, measured again when they change", () => {
      const heights = { "offer-box-head": 104, "offer-box-day-heading": 42 };
      const layout = laidOut(heights);
      try {
        renderInFrench(<OfferBox box={box([entry("a"), earlier("b", 50)])} />);
        expect(offerBox().style.getPropertyValue("--offer-box-head")).toBe("104px");
        expect(offerBox().style.getPropertyValue("--offer-box-day")).toBe("42px");

        // A larger Text Size, the chips' row wider than its column: the same headings, measured again.
        Object.assign(heights, { "offer-box-head": 120, "offer-box-day-heading": 48 });
        layout.resize();
        expect(offerBox().style.getPropertyValue("--offer-box-head")).toBe("120px");
        expect(offerBox().style.getPropertyValue("--offer-box-day")).toBe("48px");
      } finally {
        layout.restore();
      }
    });

    it("draws the progress bar on the counts' line, under the box's heading", () => {
      renderInFrench(<OfferBox box={box([entry("a"), entry("b", { state: "followed", applicationId: "app-b", followedAt: "2026-11-05T10:00:00.000Z" })])} />);
      const line = within(offerBox()).getByRole("heading", { level: 2, name: "Offres à traiter" }).parentElement!;
      expect(within(line).getByRole("progressbar", { name: "Traitées : 1 sur 2" })).toBeTruthy();
      expect(within(line).getByText("1 traitée")).toBeTruthy();
    });

    it("brings the chosen source's chip into view in its row, which scrolls sideways within itself", () => {
      const rects = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
        const at = (left: number, right: number) => ({ left, right, top: 0, bottom: 44, width: right - left, height: 44, x: left, y: 0, toJSON: () => ({}) }) as DOMRect;
        if (this.classList.contains("filter-chips")) return at(100, 500);
        if (this.getAttribute("aria-pressed") === "true") return at(620, 700);
        return at(0, 0);
      });
      try {
        renderInFrench(<JobSearchesPage box={box([entry("a", { sources: [{ source: "share", at: "2026-11-05T08:00:00.000Z" }] })])} source="partage" />);
        const row = within(offerBox()).getByRole("group", { name: "Filtrer par source" });
        expect(within(row).getByRole("button", { name: "Partage, 1 à traiter" }).getAttribute("aria-pressed")).toBe("true");
        expect(row.scrollLeft).toBe(200);
      } finally {
        rects.mockRestore();
      }
    });
  });

  it("reads « Aujourd'hui » then « Précédemment », each by Importance tier, the arrival day on earlier entries, today's suivies folded", () => {
    renderInFrench(
      <OfferBox
        box={box([
          entry("top", { matchScore: 88 }),
          entry("mid", { matchScore: 65 }),
          entry("none", { matchScore: null, profile: null }),
          entry("done", { state: "followed", applicationId: "app-done", followedAt: "2026-11-05T10:00:00.000Z" }),
          entry("old", { matchScore: 82, arrivalDay: "2026-11-03", firstArrivalAt: "2026-11-03T08:00:00.000Z" }),
        ])}
      />,
    );

    const today = day("Aujourd'hui");
    expect(within(today).getAllByRole("heading", { level: 4 }).map((heading) => heading.textContent)).toEqual(["À ne pas manquer · 80 et plus", "À regarder · 60 à 79", "Peu adaptées · moins de 60 ou non calculable"]);
    expect(within(within(today).getByRole("region", { name: /À ne pas manquer/ })).getByRole("listitem").textContent).toContain("Offre top");
    expect(within(today).getByRole("listitem", { name: "Offre none" }).textContent).toContain("Non classée");
    expect(within(today).getByText("Suivies aujourd'hui (1)")).toBeTruthy();
    expect(within(today).getByRole("group").hasAttribute("open")).toBe(false);
    const before = day("Précédemment");
    expect(within(before).getByRole("listitem", { name: "Offre old" }).textContent).toContain("arrivée le 3 nov.");
    expect(within(today).getByRole("listitem", { name: "Offre top" }).textContent).not.toContain("arrivée le");
  });

  it("shows on each line the Match Score, title, employer, place, contract, source chips, posting age and Profile, with « Suivre » and « Lire l'offre »", () => {
    renderInFrench(<OfferBox box={box([entry("a", { matchScore: 88, jobOffer: { ...entry("a").jobOffer, postedAt: "2026-10-12T08:00:00.000Z" } })])} />);

    const line = within(offerBox()).getByRole("listitem", { name: "Offre a" });
    expect(line.getAttribute("data-tier")).toBe("not_to_miss");
    expect(within(line).getByText("88")).toBeTruthy();
    expect(within(line).getByLabelText("Match Score 88")).toBeTruthy();
    expect(line.textContent).toContain("Acme Industrie · Lyon · CDI");
    expect(within(line).getByText("Recherche")).toBeTruthy();
    expect(line.textContent).toContain("publiée il y a 24 j · sort dans 6 j");
    expect(line.textContent).toContain("DAF");
    expect(within(line).getByRole("button", { name: "Suivre" })).toBeTruthy();
    expect(within(line).getByRole("link", { name: "Lire l'offre" }).getAttribute("href")).toBe("/recherches?offre=offer-a");
  });

  it("shows the employer's logo beside its name, served by Jobbbox and loaded lazily, or its Monogram with no domain (ADR-0126, #1265)", () => {
    const known = entry("a", { jobOffer: { ...entry("a").jobOffer, employer: "Atelier Exemple", employerDomain: "atelier-exemple.test" } });
    renderInFrench(<OfferBox box={box([known, earlier("b", 60)])} />);

    const withDomain = within(offerBox()).getByRole("listitem", { name: "Offre a" });
    const employer = withDomain.querySelector(".offer-box-facts .ds-entity-name")!;
    expect(employer.querySelector(".ds-entity-name__text")!.textContent).toBe("Atelier Exemple");
    const logo = employer.querySelector<HTMLElement>(".ds-entity-logo")!;
    expect(logo.dataset.size).toBe("sm");
    const img = logo.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("/logos/d/atelier-exemple.test.png?s=64");
    expect(img.getAttribute("loading")).toBe("lazy");
    expect(withDomain.querySelector(".offer-box-facts")!.textContent).toMatch(/Atelier Exemple · Lyon · CDI$/);

    const without = within(offerBox()).getByRole("listitem", { name: "Offre b" });
    expect(without.querySelector(".offer-box-facts .ds-entity-logo")!.getAttribute("data-monogram")).toMatch(/^monogram[1-8]$/);
    expect(without.querySelector(".offer-box-facts img")).toBeNull();
  });

  it("« Suivre » saves the Job Offer as an Application with the entry's Profile, then the page refreshes into « Suivie »", async () => {
    const fetch = vi.fn(async () => Response.json({ id: "app-a" }, { status: 201 }));
    vi.stubGlobal("fetch", fetch);
    renderInFrench(<OfferBox box={box([entry("a", { profile: null, scoredWith: { id: "p2", name: "Contrôleuse" } })])} />);

    await userEvent.click(within(offerBox()).getByRole("button", { name: "Suivre" }));

    expect(fetch).toHaveBeenCalledWith("/api/applications", expect.objectContaining({ method: "POST", body: JSON.stringify({ jobOfferId: "offer-a", profileId: "p2" }) }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  describe("an offer found at its employer by the Employer lookup (ADR-0136, #1316)", () => {
    const found = entry("a", {
      jobOffer: { ...entry("a").jobOffer, url: "https://carrieres.exemple-industrie.test/offres/7001", site: "carrieres.exemple-industrie.test", jobBoardAlias: { url: "https://www.linkedin.com/jobs/view/4099000001/", foundBy: "employer" } },
      sources: [{ source: "email", at: "2026-11-05T08:00:00.000Z" }],
    });

    it("has its Match Score and Profile, says « Trouvée sur le site de l'employeur », and leads to the posting received through the Exit Page", () => {
      renderInFrench(<OfferBox box={box([found])} />);
      const line = within(within(offerBox()).getByRole("listitem", { name: "Offre a" }));

      expect(line.getByRole("img", { name: "Match Score 70" })).toBeTruthy();
      expect(line.getByText("Trouvée sur le site de l'employeur")).toBeTruthy();
      const link = line.getByRole("link", { name: "Voir l'annonce reçue : Offre a" });
      expect(link.getAttribute("href")).toBe(`/sortie?url=${encodeURIComponent("https://www.linkedin.com/jobs/view/4099000001/")}`);
      expect(line.getByRole("link", { name: "Voir l'offre sur carrieres.exemple-industrie.test" })).toBeTruthy();
    });

    it("says nothing of it for an offer found otherwise", () => {
      renderInFrench(<OfferBox box={box([entry("a")])} />);

      expect(within(within(offerBox()).getByRole("listitem", { name: "Offre a" })).queryByText(/^Trouvée sur le site/)).toBeNull();
    });
  });

  describe("« Voir l'offre sur <site> », the Job Offer's own address (#1295)", () => {
    const at = (id: string, url: string | null, site: string | null, overrides: Partial<OfferBoxEntryRead> = {}) => entry(id, { jobOffer: { ...entry(id).jobOffer, url, site }, ...overrides });

    it("leads to the offer's address through the Exit Page, in a new tab, the site's logo beside it, described by the offer's title", () => {
      renderInFrench(<OfferBox box={box([at("a", "https://www.emplois-exemple.test/offres/42", "emplois-exemple.test")])} />);
      const line = within(offerBox()).getByRole("listitem", { name: "Offre a" });

      const link = within(line).getByRole("link", { name: "Voir l'offre sur emplois-exemple.test" });
      expect(link.getAttribute("href")).toBe(`/sortie?url=${encodeURIComponent("https://www.emplois-exemple.test/offres/42")}`);
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener nofollow");
      expect(document.getElementById(link.getAttribute("aria-describedby")!)!.textContent).toBe("Offre a");
      const site = link.closest(".site-name")!;
      expect(site.querySelector("img")!.getAttribute("src")).toBe("/logos/d/emplois-exemple.test.png?s=64");
    });

    it("names the site as the Job Offer's page does: the name its page gave, else its address's host", () => {
      renderInFrench(<OfferBox box={box([at("a", "https://www.welcometothejungle.com/fr/jobs/1", "Welcome to the Jungle"), at("b", "https://emplois-exemple.test/2", null)])} />);

      expect(within(within(offerBox()).getByRole("listitem", { name: "Offre a" })).getByRole("link", { name: "Voir l'offre sur Welcome to the Jungle" })).toBeTruthy();
      expect(within(within(offerBox()).getByRole("listitem", { name: "Offre b" })).getByRole("link", { name: "Voir l'offre sur emplois-exemple.test" })).toBeTruthy();
    });

    it("a vendor's offer shows its vendor's logo beside the link, as the Job Offer's page does (#1271)", () => {
      renderInFrench(<OfferBox box={box([at("a", "https://candidat.francetravail.fr/offres/recherche/detail/123", "candidat.francetravail.fr")])} />);
      const link = within(within(offerBox()).getByRole("listitem", { name: "Offre a" })).getByRole("link", { name: "Voir l'offre sur candidat.francetravail.fr" });

      expect(link.closest(".ds-entity-name")!.querySelector("img")!.getAttribute("src")).toBe("/logos/d/francetravail.fr.png?s=64");
    });

    it("an offer received by email leads to the offer's address, not to the email", () => {
      const email = [{ source: "email" as const, at: "2026-11-05T08:00:00.000Z" }];
      renderInFrench(<OfferBox box={box([at("a", "https://emplois-exemple.test/offres/7", "emplois-exemple.test", { sources: email })])} />);

      const link = within(within(offerBox()).getByRole("listitem", { name: "Offre a" })).getByRole("link", { name: /^Voir l'offre sur/ });
      expect(new URLSearchParams(link.getAttribute("href")!.split("?")[1]).get("url")).toBe("https://emplois-exemple.test/offres/7");
    });

    it("one for each site that publishes the same job (« même poste », #1385), three at most, its first copy's first", () => {
      const copies = [
        { id: "b", url: "https://agregateur-exemple.test/b", site: "agregateur-exemple.test" },
        { id: "c", url: "https://troisieme-site.test/c", site: "troisieme-site.test" },
        { id: "d", url: "https://quatrieme-site.test/d", site: "quatrieme-site.test" },
      ];
      renderInFrench(<OfferBox box={box([at("a", "https://emplois-exemple.test/a", "emplois-exemple.test", { copies })])} />);

      const links = within(within(offerBox()).getByRole("listitem", { name: "Offre a" })).getAllByRole("link", { name: /^Voir l'offre sur/ });
      expect(links.map((link) => link.textContent)).toEqual(["Voir l'offre sur emplois-exemple.test", "Voir l'offre sur agregateur-exemple.test", "Voir l'offre sur troisieme-site.test"]);
      expect(new URLSearchParams(links[1]!.getAttribute("href")!.split("?")[1]).get("url")).toBe("https://agregateur-exemple.test/b");
    });

    it("none for an offer with no address of its own (a Private Job Offer, a pasted text)", () => {
      renderInFrench(<OfferBox box={box([at("a", null, null)])} />);

      expect(within(within(offerBox()).getByRole("listitem", { name: "Offre a" })).queryByRole("link", { name: /^Voir l'offre sur/ })).toBeNull();
    });
  });

  it("an entry « Suivie » says so and leads to its Application", () => {
    renderInFrench(<OfferBox box={box([entry("a", { state: "followed", applicationId: "app-a", followedAt: "2026-11-05T10:00:00.000Z" })])} />);

    const line = within(offerBox()).getByRole("listitem", { name: "Offre a" });
    expect(line.textContent).toContain("Suivie");
    expect(within(line).getByRole("link", { name: "Voir la candidature" }).getAttribute("href")).toBe("/candidatures/app-a");
    expect(within(line).queryByRole("button", { name: "Suivre" })).toBeNull();
  });

  it("a source chip shows only the entries that arrived by it", async () => {
    renderInFrench(<OfferBox box={box([entry("a", { sources: [{ source: "job_digest", at: "2026-11-05T08:00:00.000Z" }] }), entry("b")])} />);

    await userEvent.click(within(offerBox()).getByRole("button", { name: "Job Digest, 1 à traiter" }));

    expect(within(offerBox()).getByRole("button", { name: "Job Digest, 1 à traiter" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(offerBox()).getAllByRole("listitem").map((line) => line.getAttribute("aria-label"))).toEqual(["Offre a"]);
  });

  it("the « Extension » chip shows the Captures followed, and « Partage » the Share captures followed, each « Suivie » with its chip (#819)", async () => {
    const followed = { state: "followed", applicationId: "app", followedAt: "2026-11-05T10:00:00.000Z" } as const;
    renderInFrench(
      <OfferBox
        box={box([
          entry("capturée", { sources: [{ source: "extension", at: "2026-11-05T10:00:00.000Z" }], ...followed }),
          entry("partagée", { sources: [{ source: "share", at: "2026-11-05T11:00:00.000Z" }], ...followed }),
          entry("trouvée"),
        ])}
      />,
    );

    await userEvent.click(within(offerBox()).getByRole("button", { name: "Extension, 0 à traiter" }));
    const today = day("Aujourd'hui");
    expect(within(today).getAllByRole("listitem").map((line) => line.getAttribute("aria-label"))).toEqual(["Offre capturée"]);
    const captured = within(today).getByRole("listitem", { name: "Offre capturée" });
    expect(captured.textContent).toContain("Suivie");
    expect(captured.textContent).toContain("Extension");

    await userEvent.click(within(offerBox()).getByRole("button", { name: "Partage, 0 à traiter" }));
    expect(within(day("Aujourd'hui")).getAllByRole("listitem").map((line) => line.getAttribute("aria-label"))).toEqual(["Offre partagée"]);
    expect(within(day("Aujourd'hui")).getByRole("listitem", { name: "Offre partagée" }).textContent).toContain("Partage");
  });

  it("« Écarter » opens the Dismissal reasons and « Écarter sans motif »; a reason écarte the entry, then a toast offers « Annuler » (#816)", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);
    renderInFrench(<OfferBox box={box([entry("a")])} />);
    const line = within(offerBox()).getByRole("listitem", { name: "Offre a" });

    await userEvent.click(within(line).getByRole("button", { name: "Écarter" }));

    const reasons = within(line).getByRole("group", { name: "Pourquoi ? (facultatif)" });
    expect(within(reasons).getAllByRole("button").map((button) => button.textContent)).toEqual(["Pas pour moi", "Salaire", "Lieu", "Contrat", "Déjà postulé ailleurs", "Écarter sans motif"]);
    expect(within(line).getByRole("button", { name: "Écarter" }).getAttribute("aria-expanded")).toBe("true");
    await userEvent.click(within(reasons).getByRole("button", { name: "Salaire" }));

    expect(fetch).toHaveBeenCalledWith("/api/offer-box/a/dismissal", expect.objectContaining({ method: "POST", body: JSON.stringify({ reason: "salary" }) }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(screen.getByRole("status").textContent).toContain("« Offre a » écartée.");
    // The line's buttons are going: the keyboard focus is on « Annuler ».
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Annuler" })));

    refresh.mockReset();
    await userEvent.keyboard("{Enter}");
    expect(fetch).toHaveBeenLastCalledWith("/api/offer-box/a/dismissal", expect.objectContaining({ method: "DELETE" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("an « Annuler » that fails tells the Candidate the offer is still écartée", async () => {
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => new Response(null, { status: init?.method === "DELETE" ? 500 : 204 }));
    vi.stubGlobal("fetch", fetch);
    renderInFrench(<OfferBox box={box([entry("a")])} />);
    const line = within(offerBox()).getByRole("listitem", { name: "Offre a" });
    await userEvent.click(within(line).getByRole("button", { name: "Écarter" }));
    await userEvent.click(within(line).getByRole("button", { name: "Lieu" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());

    refresh.mockReset();
    await userEvent.click(screen.getByRole("button", { name: "Annuler" }));

    expect((await within(offerBox()).findByRole("alert")).textContent).toBe(
      "« Annuler » n'a pas abouti : l'offre reste écartée. Réessayez avec « Revenir sur ce choix », dans « Écartées ».",
    );
    expect(refresh).not.toHaveBeenCalled();
    // The toast gone, the focus is on the box's heading, not lost with the line's buttons.
    expect(document.activeElement).toBe(within(offerBox()).getByRole("heading", { name: "Offres à traiter" }));
  });

  it("« Écarter sans motif » écarte the entry with no reason; a refusal says so", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);
    renderInFrench(<OfferBox box={box([entry("a")])} />);
    const line = within(offerBox()).getByRole("listitem", { name: "Offre a" });

    await userEvent.click(within(line).getByRole("button", { name: "Écarter" }));
    await userEvent.click(within(line).getByRole("button", { name: "Écarter sans motif" }));
    expect(fetch).toHaveBeenCalledWith("/api/offer-box/a/dismissal", expect.objectContaining({ method: "POST", body: JSON.stringify({ reason: null }) }));

    fetch.mockImplementation(async () => Response.json({ error: "followed" }, { status: 409 }));
    await userEvent.click(within(line).getByRole("button", { name: "Écarter" }));
    await userEvent.click(within(line).getByRole("button", { name: "Pas pour moi" }));
    expect(within(line).getByRole("alert").textContent).toBe("L'offre n'a pas pu être écartée. Réessayez.");
  });

  it("an entry « Suivie » cannot be écartée", () => {
    renderInFrench(<OfferBox box={box([entry("a", { state: "followed", applicationId: "app-a", followedAt: "2026-11-05T10:00:00.000Z" })])} />);

    expect(within(offerBox()).queryByRole("button", { name: "Écarter" })).toBeNull();
  });

  it("folds « Écartées » at its foot: each with its reason and « Revenir sur ce choix », which makes it à traiter again", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetch);
    const dismissed = { state: "dismissed" as const, dismissedAt: "2026-11-05T09:00:00.000Z" };
    renderInFrench(<OfferBox box={box([entry("a"), entry("b", { ...dismissed, dismissalReason: "location" }), entry("c", { ...dismissed, dismissalReason: null, dismissedAt: "2026-11-05T10:00:00.000Z" })])} />);

    const block = within(offerBox()).getByText("Écartées (2)").closest("details")!;
    expect(block.hasAttribute("open")).toBe(false);
    expect(within(block).getAllByRole("listitem").map((line) => line.getAttribute("aria-label"))).toEqual(["Offre c", "Offre b"]);
    expect(within(block).getByRole("listitem", { name: "Offre b" }).textContent).toContain("Écartée · Lieu");
    expect(within(block).getByRole("listitem", { name: "Offre c" }).textContent).toContain("Écartée");
    expect(within(day("Aujourd'hui")).getAllByRole("listitem").map((line) => line.getAttribute("aria-label"))).toEqual(["Offre a"]);
    expect(within(offerBox()).getByText("2 traitées")).toBeTruthy();

    await userEvent.click(within(block).getByRole("button", { name: "Revenir sur ce choix : Offre b" }));

    expect(fetch).toHaveBeenCalledWith("/api/offer-box/b/dismissal", expect.objectContaining({ method: "DELETE" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  describe("« Plus tard », « Expirées sans décision » and « Tout écarter » (#817)", () => {
    const later = { state: "later" as const, laterUntil: "2026-11-08T23:00:00.000Z" };

    it("« Plus tard » puts the entry away until Monday, with no date to pick; the toast says it stays counted and offers « Annuler »", async () => {
      const fetch = vi.fn(async (_url: string, init?: RequestInit) =>
        init?.method === "DELETE" ? new Response(null, { status: 204 }) : Response.json({ laterUntil: "2026-11-08T23:00:00.000Z" }),
      );
      vi.stubGlobal("fetch", fetch);
      renderInFrench(<OfferBox box={box([entry("a")])} />);

      await userEvent.click(within(offerBox()).getByRole("button", { name: "Plus tard : Offre a" }));

      expect(fetch).toHaveBeenCalledWith("/api/offer-box/a/later", expect.objectContaining({ method: "POST" }));
      await waitFor(() => expect(refresh).toHaveBeenCalled());
      expect(screen.getByRole("status").textContent).toContain("« Offre a » revient lundi 9 nov. : elle reste dans le compteur.");
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Annuler" })));

      refresh.mockReset();
      await userEvent.keyboard("{Enter}");
      expect(fetch).toHaveBeenLastCalledWith("/api/offer-box/a/later", expect.objectContaining({ method: "DELETE" }));
      await waitFor(() => expect(refresh).toHaveBeenCalled());
    });

    it("folds the entries « Plus tard » apart, each saying when it comes back, still counted, with « Suivre » and « Écarter »", () => {
      renderInFrench(<OfferBox box={box([entry("a"), entry("b", later)])} />);

      expect(within(offerBox()).getByText("2", { selector: ".filter-count b" })).toBeTruthy();
      expect(within(day("Aujourd'hui")).getAllByRole("listitem").map((line) => line.getAttribute("aria-label"))).toEqual(["Offre a"]);
      const block = within(offerBox()).getByText("Plus tard (1)").closest("details")!;
      expect(block.hasAttribute("open")).toBe(false);
      const line = within(block).getByRole("listitem", { name: "Offre b" });
      expect(line.textContent).toContain("Plus tard · revient lundi 9 nov.");
      expect(within(line).getByRole("button", { name: "Suivre" })).toBeTruthy();
      expect(within(line).getByRole("button", { name: "Écarter" })).toBeTruthy();
      expect(within(line).queryByRole("button", { name: /^Plus tard/ })).toBeNull();
    });

    it("on its Monday, an entry back from « Plus tard » is under « Aujourd'hui », still counted; those still away stay folded with their count", () => {
      const monday = {
        ...box([
          entry("back", { arrivalDay: "2026-11-04", firstArrivalAt: "2026-11-04T08:00:00.000Z", laterUntil: "2026-11-08T23:00:00.000Z" }),
          entry("away", { state: "later", laterUntil: "2026-11-15T23:00:00.000Z", arrivalDay: "2026-11-09", firstArrivalAt: "2026-11-09T08:00:00.000Z" }),
        ]),
        today: "2026-11-09",
      };
      renderInFrench(<OfferBox box={monday} />);

      expect(within(offerBox()).getByText("2", { selector: ".filter-count b" })).toBeTruthy();
      expect(within(day("Aujourd'hui")).getAllByRole("listitem").map((line) => line.getAttribute("aria-label"))).toEqual(["Offre back"]);
      expect(within(day("Précédemment")).queryByRole("listitem")).toBeNull();
      const block = within(offerBox()).getByText("Plus tard (1)").closest("details")!;
      expect(within(block).getByRole("listitem", { name: "Offre away" }).textContent).toContain("Plus tard · revient lundi 16 nov.");
    });

    it("folds « Expirées sans décision » apart, out of the count, where « Écarter » is still offered", () => {
      renderInFrench(<OfferBox box={box([entry("a"), earlier("old", 85, { state: "expired" })])} />);

      expect(within(offerBox()).getByText("1", { selector: ".filter-count b" })).toBeTruthy();
      const block = within(offerBox()).getByText("Expirées sans décision (1)").closest("details")!;
      expect(block.hasAttribute("open")).toBe(false);
      const line = within(block).getByRole("listitem", { name: "Offre old" });
      expect(within(line).getByRole("button", { name: "Écarter" })).toBeTruthy();
      expect(within(line).queryByRole("button", { name: "Suivre" })).toBeNull();
      expect(within(line).queryByRole("button", { name: /^Plus tard/ })).toBeNull();
      expect(within(day("Précédemment")).queryByRole("listitem")).toBeNull();
    });

    it("« Tout écarter (n) » in « Précédemment » écarte that tier's entries within the source chip, without a reason, with « Annuler »", async () => {
      const fetch = vi.fn(async (_url: string, init?: RequestInit) =>
        init?.method === "DELETE" ? new Response(null, { status: 204 }) : Response.json({ dismissed: ["m1", "m3"] }),
      );
      vi.stubGlobal("fetch", fetch);
      const email = [{ source: "email" as const, at: "2026-11-03T08:00:00.000Z" }];
      renderInFrench(
        <OfferBox box={box([entry("today1", { matchScore: 70 }), entry("today2", { matchScore: 72 }), earlier("top", 90), earlier("m1", 70), earlier("m2", 65, { sources: email }), earlier("m3", 62)])} />,
      );

      expect(within(day("Aujourd'hui")).queryByRole("button", { name: /Tout écarter/ })).toBeNull();
      // One entry is not worth a « Tout écarter ».
      expect(within(day("Précédemment")).getAllByRole("button", { name: /Tout écarter/ }).map((button) => button.textContent)).toEqual(["Tout écarter (3)"]);
      await userEvent.click(within(offerBox()).getByRole("button", { name: "Recherche, 5 à traiter" }));
      await userEvent.click(within(day("Précédemment")).getByRole("button", { name: "Tout écarter dans « À regarder » (2)" }));

      expect(fetch).toHaveBeenCalledWith("/api/offer-box/dismissals", expect.objectContaining({ method: "POST", body: JSON.stringify({ entryIds: ["m1", "m3"] }) }));
      await waitFor(() => expect(refresh).toHaveBeenCalled());
      expect(screen.getByRole("status").textContent).toContain("2 offres écartées.");

      refresh.mockReset();
      await userEvent.click(screen.getByRole("button", { name: "Annuler" }));
      expect(fetch).toHaveBeenLastCalledWith("/api/offer-box/dismissals", expect.objectContaining({ method: "DELETE", body: JSON.stringify({ entryIds: ["m1", "m3"] }) }));
      await waitFor(() => expect(refresh).toHaveBeenCalled());
    });

    it("a « Tout écarter » refused says so", async () => {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 500 })));
      renderInFrench(<OfferBox box={box([earlier("m1", 70), earlier("m2", 65)])} />);

      await userEvent.click(within(day("Précédemment")).getByRole("button", { name: "Tout écarter dans « À regarder » (2)" }));

      expect((await within(day("Précédemment")).findByRole("alert")).textContent).toBe("Les offres n'ont pas pu être écartées. Réessayez.");
      expect(refresh).not.toHaveBeenCalled();
    });
  });

  it("says under « Aujourd'hui » how many arrived today and how many are à traiter, for a phone, where the header is behind the filter (#898)", () => {
    renderInFrench(<OfferBox box={box([entry("a"), entry("b"), entry("c", { state: "followed", applicationId: "app-c", followedAt: "2026-11-05T10:00:00.000Z" }), earlier("old", 70)])} />);

    expect(within(day("Aujourd'hui")).getByText("3 arrivées aujourd'hui · 3 à traiter")).toBeTruthy();
    expect(within(day("Précédemment")).queryByText(/arrivées? aujourd'hui/)).toBeNull();
  });

  it("names the day in each tier's heading, for a phone, where only the tier stays pinned; its heading is the tier's alone (#898)", () => {
    renderInFrench(<OfferBox box={box([earlier("m1", 70), earlier("m2", 65)])} />);

    const tier = within(day("Précédemment")).getByRole("region", { name: /À regarder/ });
    const heading = tier.querySelector(".offer-box-tier-heading")!;
    expect(heading.querySelector(".offer-box-tier-day")!.textContent).toBe("Précédemment · ");
    expect(heading.querySelector(".offer-box-tier-day")!.getAttribute("aria-hidden")).toBe("true");
    expect(within(tier).getByRole("heading", { level: 4 }).textContent).toBe("À regarder · 60 à 79");
    expect(within(tier).getByRole("button", { name: "Tout écarter dans « À regarder » (2)" })).toBeTruthy();
  });

  describe("on a phone, behind the filter icon of the compact Top Bar (#898)", () => {
    const read = () => box([entry("a", { sources: [{ source: "email", at: "2026-11-05T08:00:00.000Z" }] }), entry("b"), earlier("old", 70)]);

    it("the icon, named by the count and the source, opens the header as a panel, the focus on the source chosen", async () => {
      onAPhone();
      renderInFrench(<JobSearchesPage box={read()} />);

      const icon = filterIcon("Filtrer les offres à traiter : 3 à traiter, toutes les sources");
      expect(icon.getAttribute("title")).toBe("Filtrer les offres à traiter");
      expect(icon.getAttribute("aria-expanded")).toBe("false");
      const panel = document.getElementById(icon.getAttribute("aria-controls")!)!;
      expect(panel.className).toContain("offer-box-head");
      expect(panel.hasAttribute("data-open")).toBe(false);

      await userEvent.click(icon);

      expect(icon.getAttribute("aria-expanded")).toBe("true");
      expect(panel.hasAttribute("data-open")).toBe(true);
      expect(document.activeElement).toBe(within(panel).getByRole("button", { name: "Toutes, 3 à traiter" }));
      expect(within(panel).getByRole("progressbar")).toBeTruthy();
    });

    it("a source chosen filters the box, closes the panel and gives the focus back to the icon, which shows a filter is on", async () => {
      onAPhone();
      renderInFrench(<JobSearchesPage box={read()} />);
      await userEvent.click(filterIcon());

      await userEvent.click(within(offerBox()).getByRole("button", { name: "Email, 1 à traiter" }));

      const icon = filterIcon("Filtrer les offres à traiter : 3 à traiter, source Email");
      expect(icon.getAttribute("aria-expanded")).toBe("false");
      expect(document.getElementById(icon.getAttribute("aria-controls")!)!.hasAttribute("data-open")).toBe(false);
      expect(document.activeElement).toBe(icon);
      expect(icon.querySelector(".filter-dot")).not.toBeNull();
      expect(within(offerBox()).getAllByRole("listitem").map((line) => line.getAttribute("aria-label"))).toEqual(["Offre a"]);

      // « Toutes » again: no filter, no dot.
      await userEvent.click(icon);
      await userEvent.click(within(offerBox()).getByRole("button", { name: "Toutes, 3 à traiter" }));
      expect(filterIcon("Filtrer les offres à traiter : 3 à traiter, toutes les sources").querySelector(".filter-dot")).toBeNull();
    });

    it("Escape closes the panel, the focus back on the icon; the icon closes it too", async () => {
      onAPhone();
      renderInFrench(<JobSearchesPage box={read()} />);
      const icon = filterIcon();

      await userEvent.click(icon);
      await userEvent.keyboard("{Escape}");
      expect(icon.getAttribute("aria-expanded")).toBe("false");
      expect(document.activeElement).toBe(icon);

      await userEvent.click(icon);
      await userEvent.click(icon);
      expect(icon.getAttribute("aria-expanded")).toBe("false");
    });

    /** Écarte `title` without a reason, the keyboard focus then on the toast's « Annuler ». */
    async function dismiss(title: string) {
      await userEvent.click(within(within(offerBox()).getByRole("listitem", { name: title })).getByRole("button", { name: "Écarter" }));
      await userEvent.click(within(offerBox()).getByRole("button", { name: "Écarter sans motif" }));
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Annuler" })));
    }

    it("the toast closed, by « Annuler » or Escape, gives the focus to the icon, not to the box's heading, hidden at the top of the box", async () => {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
      onAPhone();
      renderInFrench(<JobSearchesPage box={read()} />);

      await dismiss("Offre old");
      await userEvent.keyboard("{Enter}");
      await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
      expect(document.activeElement).toBe(filterIcon());

      await dismiss("Offre a");
      await userEvent.keyboard("{Escape}");
      expect(document.activeElement).toBe(filterIcon());
    });

    it("while an AI action runs, Activité in the icon's place, the toast closed gives the focus to « … », where the filter is, not to the hidden heading", async () => {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
      onAPhone();
      renderInFrench(<JobSearchesPage box={read()} running />);
      const more = within(screen.getByRole("banner")).getByRole("button", { name: "Autres actions" });
      expect(within(screen.getByRole("banner")).queryByRole("button", { name: /^Filtrer les offres à traiter/ })).toBeNull();
      const title = within(offerBox()).getByRole("heading", { name: "Offres à traiter" });
      const focus = vi.spyOn(title, "focus");

      await dismiss("Offre old");
      await userEvent.keyboard("{Enter}");
      await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
      expect(document.activeElement).toBe(more);

      await dismiss("Offre a");
      await userEvent.keyboard("{Escape}");
      expect(document.activeElement).toBe(more);
      expect(focus).not.toHaveBeenCalled();
    });

    it("with no compact Top Bar to go back to, the toast closed gives the focus to the hidden heading without scrolling the column to it", async () => {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
      onAPhone();
      renderInFrench(<OfferBox box={read()} />);
      const title = within(offerBox()).getByRole("heading", { name: "Offres à traiter" });
      const focus = vi.spyOn(title, "focus");

      await dismiss("Offre old");
      await userEvent.keyboard("{Enter}");

      await waitFor(() => expect(document.activeElement).toBe(title));
      expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    });

    it("its panel open, a scrim dims the entries; touched, it closes the panel, the focus back on the icon", async () => {
      onAPhone();
      renderInFrench(<JobSearchesPage box={read()} />);
      const icon = filterIcon();
      const box = offerBox();
      expect(box.querySelector(".filter-scrim")).toBeNull();

      await userEvent.click(icon);
      const scrim = box.querySelector<HTMLElement>(".filter-scrim")!;
      expect(scrim.getAttribute("aria-hidden")).toBe("true");
      await userEvent.click(scrim);

      expect(icon.getAttribute("aria-expanded")).toBe("false");
      expect(document.getElementById(icon.getAttribute("aria-controls")!)!.hasAttribute("data-open")).toBe(false);
      expect(box.querySelector(".filter-scrim")).toBeNull();
      expect(document.activeElement).toBe(icon);
    });

    it("opened from « … » while an AI action runs, the panel gives the focus back to « … » when it closes", async () => {
      onAPhone();
      renderInFrench(<JobSearchesPage box={read()} running />);
      const more = within(screen.getByRole("banner")).getByRole("button", { name: "Autres actions" });

      await userEvent.click(more);
      await userEvent.click(await screen.findByRole("menuitem", { name: "Filtrer les offres à traiter" }));
      await waitFor(() => expect(document.activeElement).toBe(within(offerBox()).getByRole("button", { name: "Toutes, 3 à traiter" })));
      await userEvent.keyboard("{Escape}");

      expect(offerBox().querySelector(".offer-box-head[data-open]")).toBeNull();
      expect(document.activeElement).toBe(more);
    });

    it("its panel open, the toast closed gives the focus to the box's heading, in view in the panel", async () => {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
      onAPhone();
      renderInFrench(<JobSearchesPage box={read()} />);

      await dismiss("Offre old");
      await userEvent.click(filterIcon());
      screen.getByRole("button", { name: "Annuler" }).focus();
      await userEvent.keyboard("{Escape}");

      expect(document.activeElement).toBe(within(offerBox()).getByRole("heading", { name: "Offres à traiter" }));
    });

    it("is drawn in the Top Bar from the server's HTML, before the page knows its width, so the bar does not change when it hydrates", () => {
      const container = document.createElement("div");
      container.innerHTML = renderToString(
        <I18nProvider locale="fr">
          <JobSearchesPage box={read()} />
        </I18nProvider>,
      );

      const icon = container.querySelector<HTMLButtonElement>("header .topbar-first-paint")!;
      expect(icon.getAttribute("aria-disabled")).toBe("true");
      const byId = (id: string) => container.querySelector(`[id="${id}"]`)!;
      expect(byId(icon.getAttribute("aria-labelledby")!).textContent).toBe("Filtrer les offres à traiter : 3 à traiter, toutes les sources");
      expect(byId(icon.getAttribute("aria-controls")!).className).toContain("offer-box-head");
    });
  });

  describe("on a computer or an iPad, folded behind the Top Bar's filter icon (#1312)", () => {
    const read = () => box([entry("a", { sources: [{ source: "email", at: "2026-11-05T08:00:00.000Z" }] }), entry("b"), earlier("old", 70)]);
    const header = (icon: HTMLElement) => document.getElementById(icon.getAttribute("aria-controls")!)!;

    it("on a computer, the icon, named by the count and the source, folds the header to its first line and unfolds it, the focus staying on it", async () => {
      screenOf(1440);
      renderInFrench(<JobSearchesPage box={read()} />);

      const icon = filterIcon("Filtrer les offres à traiter : 3 à traiter, toutes les sources");
      expect(icon.getAttribute("title")).toBe("Filtrer les offres à traiter");
      expect(header(icon).className).toContain("offer-box-head");
      expect(icon.getAttribute("aria-expanded")).toBe("true");
      expect(header(icon).getAttribute("data-fold")).toBe("unfolded");

      await userEvent.click(icon);
      expect(icon.getAttribute("aria-expanded")).toBe("false");
      expect(header(icon).getAttribute("data-fold")).toBe("folded");
      expect(document.activeElement).toBe(icon);
      // Folded, its first line is left: the heading, the counts and the progress bar; no panel, no scrim.
      expect(within(header(icon)).getByRole("heading", { name: "Offres à traiter" })).toBeTruthy();
      expect(within(header(icon)).getByRole("progressbar")).toBeTruthy();
      expect(header(icon).hasAttribute("data-open")).toBe(false);
      expect(offerBox().querySelector(".filter-scrim")).toBeNull();

      // From the keyboard, too.
      await userEvent.keyboard("{Enter}");
      expect(icon.getAttribute("aria-expanded")).toBe("true");
      expect(header(icon).getAttribute("data-fold")).toBe("unfolded");
    });

    it("on an iPad held upright, the header is folded until the Candidate unfolds it; held sideways, unfolded", () => {
      screenOf(768);
      const upright = renderInFrench(<JobSearchesPage box={read()} />);
      expect(filterIcon().getAttribute("aria-expanded")).toBe("false");
      expect(header(filterIcon()).getAttribute("data-fold")).toBe("folded");
      upright.unmount();

      screenOf(1024);
      renderInFrench(<JobSearchesPage box={read()} />);
      expect(filterIcon().getAttribute("aria-expanded")).toBe("true");
    });

    it("is kept from one visit to the next on this device, each Candidate their own", async () => {
      screenOf(1440);
      const first = renderInFrench(<JobSearchesPage box={read()} candidateId="ines" />);
      await userEvent.click(filterIcon());
      first.unmount();

      const again = renderInFrench(<JobSearchesPage box={read()} candidateId="ines" />);
      expect(filterIcon().getAttribute("aria-expanded")).toBe("false");
      again.unmount();
      renderInFrench(<JobSearchesPage box={read()} candidateId="paul" />);
      expect(filterIcon().getAttribute("aria-expanded")).toBe("true");
    });

    it("a source chosen filters the box without folding it, and stays shown on the icon once folded", async () => {
      screenOf(1440);
      renderInFrench(<JobSearchesPage box={read()} />);

      await userEvent.click(within(offerBox()).getByRole("button", { name: "Email, 1 à traiter" }));
      expect(filterIcon().getAttribute("aria-expanded")).toBe("true");
      await userEvent.click(filterIcon());

      const icon = filterIcon("Filtrer les offres à traiter : 3 à traiter, source Email");
      expect(icon.getAttribute("aria-expanded")).toBe("false");
      expect(icon.querySelector(".filter-dot")).not.toBeNull();
      expect(within(offerBox()).getAllByRole("listitem").map((line) => line.getAttribute("aria-label"))).toEqual(["Offre a"]);
    });

    it("the toast closed gives the focus to the box's heading, in view on its first line, folded or not", async () => {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
      screenOf(1440);
      renderInFrench(<JobSearchesPage box={read()} />);
      await userEvent.click(filterIcon());

      await userEvent.click(within(within(offerBox()).getByRole("listitem", { name: "Offre old" })).getByRole("button", { name: "Écarter" }));
      await userEvent.click(within(offerBox()).getByRole("button", { name: "Écarter sans motif" }));
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Annuler" })));
      await userEvent.keyboard("{Escape}");

      expect(document.activeElement).toBe(within(offerBox()).getByRole("heading", { name: "Offres à traiter" }));
    });

    it("is drawn in the Top Bar from the server's HTML for a wider screen too, the fold left to the screen's width until the page knows it", () => {
      const container = document.createElement("div");
      container.innerHTML = renderToString(
        <I18nProvider locale="fr">
          <JobSearchesPage box={read()} />
        </I18nProvider>,
      );

      const byId = (id: string) => container.querySelector(`[id="${id}"]`)!;
      // Its icons: the phone's, and the wider screen's; « Activité »'s is not one of them.
      const icons = [...container.querySelectorAll<HTMLButtonElement>("header button[aria-controls]")].filter((icon) => byId(icon.getAttribute("aria-controls")!)?.classList.contains("offer-box-head"));
      expect(icons.map((icon) => icon.className)).toEqual(["topbar-icon topbar-first-paint", "topbar-icon topbar-primary"]);
      const wide = icons[1]!;
      expect(wide.getAttribute("aria-disabled")).toBe("true");
      expect(byId(wide.getAttribute("aria-labelledby")!).textContent).toBe("Filtrer les offres à traiter : 3 à traiter, toutes les sources");
      expect(byId(wide.getAttribute("aria-controls")!).hasAttribute("data-fold")).toBe(false);
    });

    it("on a phone, the icon still opens the header as a panel, whatever was chosen wider (#898)", async () => {
      screenOf(1440);
      const wide = renderInFrench(<JobSearchesPage box={read()} />);
      await userEvent.click(filterIcon());
      wide.unmount();

      onAPhone();
      renderInFrench(<JobSearchesPage box={read()} />);
      const icon = filterIcon();
      expect(icon.getAttribute("aria-expanded")).toBe("false");
      await userEvent.click(icon);
      expect(icon.getAttribute("aria-expanded")).toBe("true");
      expect(header(icon).hasAttribute("data-open")).toBe(true);
    });
  });

  describe("« À capturer » entries (ADR-0124, #1232)", () => {
    it("show « À capturer », the link's title, the sender's domain and day, no Match Score, « Email » and « Non classée », in « Peu adaptées », counted", () => {
      renderInFrench(<OfferBox box={box([entry("a", { matchScore: 85 })], [link("x")])} />);

      expect(within(offerBox()).getByText("2", { selector: ".filter-count b" })).toBeTruthy();
      const tier = within(day("Aujourd'hui")).getByRole("region", { name: /Peu adaptées/ });
      const line = within(tier).getByRole("listitem", { name: "Annonce x" });
      expect(within(line).getByText("À capturer")).toBeTruthy();
      expect(within(line).getByRole("img", { name: "Match Score non calculable" })).toBeTruthy();
      expect(line.textContent).toContain("reçue de linkedin.com le 5 nov.");
      expect(within(line).getByText("Email", { selector: ".offer-box-source" })).toBeTruthy();
      expect(line.textContent).toContain("Non classée");
      expect(within(line).queryByRole("button", { name: "Suivre" })).toBeNull();
      expect(within(line).queryByRole("link", { name: "Lire l'offre" })).toBeNull();
      const chips = within(offerBox()).getByRole("group", { name: "Filtrer par source" });
      expect(within(chips).getByRole("button", { name: "Email, 1 à traiter" })).toBeTruthy();
    });

    it("show the company its email named at the head of the facts line, as a Job Offer's entry does; none named, the line is unchanged (#1257)", () => {
      renderInFrench(<OfferBox box={box([], [link("x", { title: "Engagement Director", employer: "Exemple Conseil" }), link("y", { title: "Contrôleur de gestion" })])} />);

      const named = within(offerBox()).getByRole("listitem", { name: "Engagement Director" });
      expect(named.querySelector(".offer-box-facts")?.textContent).toBe("Exemple Conseil · reçue de linkedin.com le 5 nov.");
      const unnamed = within(offerBox()).getByRole("listitem", { name: "Contrôleur de gestion" });
      expect(unnamed.querySelector(".offer-box-facts")?.textContent).toBe("reçue de linkedin.com le 5 nov.");
    });

    it("show the sender's logo beside « reçue de <domain> », the logo of its domain (#1269)", () => {
      renderInFrench(<OfferBox box={box([], [link("x", { employer: "Exemple Conseil" })])} />);
      const line = within(offerBox()).getByRole("listitem", { name: "Annonce x" });
      const sender = line.querySelector(".offer-box-facts .site-name")!;
      expect(sender.textContent).toBe("reçue de linkedin.com le 5 nov.");
      expect(sender.querySelector("img")!.getAttribute("src")).toBe("/logos/d/linkedin.com.png?s=64");
    });

    it("« Ouvrir pour capturer » opens its link through the Exit Page, in a new tab", () => {
      renderInFrench(<OfferBox box={box([], [link("x")])} />);
      const line = within(offerBox()).getByRole("listitem", { name: "Annonce x" });

      const open = within(line).getByRole("link", { name: /Ouvrir pour capturer/ });
      expect(open.getAttribute("href")).toContain(encodeURIComponent("https://www.linkedin.com/jobs/view/x/"));
      expect(open.getAttribute("href")?.startsWith("/")).toBe(true);
      expect(open.getAttribute("target")).toBe("_blank");
    });

    it("« Écarter » with a reason, « Plus tard » and « Tout écarter » take it as any entry", async () => {
      const fetch = vi.fn(async (url: string) =>
        url.endsWith("/later") ? Response.json({ laterUntil: "2026-11-08T23:00:00.000Z" }) : url.endsWith("/dismissals") ? Response.json({ dismissed: ["old1", "old2"] }) : new Response(null, { status: 204 }),
      );
      vi.stubGlobal("fetch", fetch);
      const before = { arrivalDay: "2026-11-03", firstArrivalAt: "2026-11-03T07:00:00.000Z" };
      renderInFrench(<OfferBox box={box([earlier("weak", 40)], [link("x"), link("old1", before), link("old2", before)])} />);
      const line = within(offerBox()).getByRole("listitem", { name: "Annonce x" });

      await userEvent.click(within(line).getByRole("button", { name: "Écarter" }));
      await userEvent.click(within(within(line).getByRole("group", { name: "Pourquoi ? (facultatif)" })).getByRole("button", { name: "Pas pour moi" }));
      expect(fetch).toHaveBeenCalledWith("/api/offer-box/x/dismissal", expect.objectContaining({ method: "POST", body: JSON.stringify({ reason: "not_for_me" }) }));
      await waitFor(() => expect(screen.getByRole("status").textContent).toContain("« Annonce x » écartée."));

      await userEvent.click(within(line).getByRole("button", { name: "Plus tard : Annonce x" }));
      expect(fetch).toHaveBeenCalledWith("/api/offer-box/x/later", expect.objectContaining({ method: "POST" }));

      await userEvent.click(within(day("Précédemment")).getByRole("button", { name: "Tout écarter dans « Peu adaptées » (3)" }));
      expect(fetch).toHaveBeenCalledWith("/api/offer-box/dismissals", expect.objectContaining({ method: "POST", body: JSON.stringify({ entryIds: ["weak", "old1", "old2"] }) }));
    });

    it("écartée, it is folded under « Écartées » with « Revenir sur ce choix »", () => {
      renderInFrench(<OfferBox box={box([], [link("x", { state: "dismissed", dismissalReason: "salary", dismissedAt: "2026-11-05T09:00:00.000Z" })])} />);

      const dismissed = within(offerBox()).getByText("Écartées (1)").closest("details")!;
      const line = within(dismissed).getByRole("listitem", { name: "Annonce x" });
      expect(line.textContent).toContain("Écartée · Salaire");
      expect(within(line).getByRole("button", { name: "Revenir sur ce choix : Annonce x" })).toBeTruthy();
      expect(within(line).queryByRole("link", { name: /Ouvrir pour capturer/ })).toBeNull();
    });
  });

  describe("chosen by the address's `source=` (#1231, ADR-0124)", () => {
    const read = () =>
      box([
        entry("by-email", { sources: [{ source: "email", at: "2026-11-05T08:00:00.000Z" }] }),
        entry("by-search"),
        entry("by-digest", { sources: [{ source: "job_digest", at: "2026-11-05T08:00:00.000Z" }] }),
      ]);
    const shown = () => within(offerBox()).getAllByRole("listitem").map((line) => line.getAttribute("aria-label"));
    const chip = (name: string) => within(offerBox()).getByRole("button", { name });

    afterEach(() => window.history.replaceState(null, "", "/"));

    it("`source=email` opens the Boîte on the « Email » chip, its entries alone shown", () => {
      window.history.replaceState(null, "", "/recherches?source=email");
      renderInFrench(<JobSearchesPage box={read()} source="email" />);

      expect(chip("Email, 1 à traiter").getAttribute("aria-pressed")).toBe("true");
      expect(chip("Toutes, 3 à traiter").getAttribute("aria-pressed")).toBe("false");
      expect(shown()).toEqual(["Offre by-email"]);
    });

    it("an unknown value, or none, is ignored: « Toutes » is chosen", () => {
      renderInFrench(<JobSearchesPage box={read()} source="inconnue" />);
      expect(chip("Toutes, 3 à traiter").getAttribute("aria-pressed")).toBe("true");
      expect(shown()).toHaveLength(3);
    });

    it("a chip chosen then writes its key in the address, without loading the page again", async () => {
      window.history.replaceState(null, "", "/recherches?source=email&profil=p1");
      renderInFrench(<JobSearchesPage box={read()} source="email" />);

      await userEvent.click(chip("Job Digest, 1 à traiter"));
      expect(shown()).toEqual(["Offre by-digest"]);
      expect(window.location.pathname + window.location.search).toBe("/recherches?source=job-digest&profil=p1");

      await userEvent.click(chip("Toutes, 3 à traiter"));
      expect(window.location.pathname + window.location.search).toBe("/recherches?profil=p1");
      expect(refresh).not.toHaveBeenCalled();
    });

    it("a later address with another `source=` chooses its chip, as a link followed from the same page does", () => {
      const view = renderInFrench(<JobSearchesPage box={read()} source="email" />);
      view.rerender(<I18nProvider locale="fr"><JobSearchesPage box={read()} source="recherche" /></I18nProvider>);
      expect(chip("Recherche, 1 à traiter").getAttribute("aria-pressed")).toBe("true");
      view.rerender(<I18nProvider locale="fr"><JobSearchesPage box={read()} /></I18nProvider>);
      expect(chip("Recherche, 1 à traiter").getAttribute("aria-pressed")).toBe("true");
    });

    it("outside the Boîte (a Job Search's « Offres trouvées »), a chip leaves the address alone", async () => {
      window.history.replaceState(null, "", "/recherches/s1");
      renderInFrench(<OfferBox box={read()} />);
      await userEvent.click(chip("Email, 1 à traiter"));
      expect(window.location.pathname + window.location.search).toBe("/recherches/s1");
    });
  });

  it("opens « Recherches par Profil » from its foot, in the Work Pane at its own address; the offers received by email are its own, under « Email » (#1234)", () => {
    renderInFrench(<OfferBox box={box([])} />);

    expect(within(offerBox()).getByRole("link", { name: "Recherches par Profil" }).getAttribute("href")).toBe("/recherches?profils=1");
    expect(within(offerBox()).queryByRole("link", { name: /reçues par email/i })).toBeNull();
    expect(within(offerBox()).getByText("Aucune offre pour l'instant")).toBeTruthy();
  });
});
