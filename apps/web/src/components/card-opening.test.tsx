// @vitest-environment jsdom
import { act, fireEvent, screen, within } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderInFrench } from "@/design/testing";
import { I18nProvider } from "@/i18n/I18nProvider";
import { CardLink } from "./card-opening";
import { useConversationFirst } from "./conversation-first";
import { initialPanelView } from "./Fiche";
import { SidebarLayout } from "./SidebarLayout";
import { InWorkPane } from "./WorkPane";

const pathname = vi.hoisted(() => ({ current: "/candidatures" }));
const search = vi.hoisted(() => ({ current: "" }));
const router = vi.hoisted(() => ({ push: vi.fn(), prefetch: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => pathname.current,
  useSearchParams: () => new URLSearchParams(search.current),
  useRouter: () => router,
}));

const FICHE = {
  card: <p>Exemplum Logistique · Paris</p>,
  sections: [{ href: "/candidatures/a1/offre", label: "L'offre" }],
  results: [],
  offer: <p>Responsable logistique chez Exemplum Logistique</p>,
};

/** A conversation registered as CoachConversationPage does, with its box at the foot of the page. */
function Conversation() {
  const register = useConversationFirst()?.setPage;
  useEffect(() => {
    register?.({ conversationId: "c1", replying: false, context: null, replies: [], clear: async () => true, startNew: null, askAbout: () => {} });
    return () => register?.(null);
  }, [register]);
  return (
    <div className="page-conversation">
      <p>La conversation</p>
      <div className="page-conversation-foot">
        <textarea aria-label="Votre message" />
      </div>
    </div>
  );
}

/** Mes candidatures: its menu conversation, with the cards of its Applications in the thread. */
function ApplicationsList() {
  return (
    <SidebarLayout profiles={[]} canAddProfile={false} title="Mes candidatures" version="1.2.3" freeConversations={[]}>
      <ul>
        <li>
          <CardLink href="/candidatures/a1">Responsable logistique</CardLink>
        </li>
      </ul>
      <Conversation />
    </SidebarLayout>
  );
}

/** An Application's page: its conversation and its Fiche. */
function ApplicationPage() {
  return (
    <SidebarLayout profiles={[]} canAddProfile={false} title="Responsable logistique" version="1.2.3" freeConversations={[]} fiche={FICHE}>
      <Conversation />
    </SidebarLayout>
  );
}

/** Below 64rem (a phone) or from 64rem. */
function screenOf({ wide }: { wide: boolean }) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("prefers-reduced-motion") ? false : wide && !query.includes("<"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

const fiche = () => screen.queryByRole("complementary", { name: "Fiche" });
const cardLink = () => screen.getByRole("link", { name: "Responsable logistique" });
/** The list's box leaving by the bottom, on <html>. */
const leaving = () => document.documentElement.dataset.cardOpening;
/** The end of the box's motion, as the browser tells it. */
function boxLeft() {
  const box = document.querySelector(".page-conversation-foot")!;
  const ended = new Event("animationend", { bubbles: true }) as Event & { animationName: string };
  Object.defineProperty(ended, "animationName", { value: "card-box-leave" });
  act(() => {
    box.dispatchEvent(ended);
  });
}

/** Taps `link`: whether the tap was held (its default prevented), read once React has handled it, the browser's own
 * navigation then stopped (jsdom has none). */
function tapHeld(link: HTMLElement, init?: MouseEventInit): boolean {
  let held = false;
  const read = (event: Event) => {
    held = event.defaultPrevented;
    event.preventDefault();
  };
  document.addEventListener("click", read, { once: true });
  fireEvent.click(link, init);
  return held;
}

/** Taps the card on Mes candidatures, its box leaves, then the Application's page opens in its place. */
function openFromCard() {
  pathname.current = "/candidatures";
  const list = renderInFrench(<ApplicationsList />);
  fireEvent.click(cardLink());
  boxLeft();
  list.unmount();
  pathname.current = "/candidatures/a1";
  return renderInFrench(<ApplicationPage />);
}

describe("the side panel's first view, by the screen's width and where the link was (#1332, ADR-0138)", () => {
  it("opens an object's page on its Fiche from 64rem, wherever the link was", () => {
    for (const fromCard of [false, true]) expect(initialPanelView({ wide: true, object: true, split: false, fromCard })).toBe("fiche");
  });

  it("below 64rem, opens an object's page on its Fiche from a card, on its conversation otherwise (the Sidebar, an address)", () => {
    expect(initialPanelView({ wide: false, object: true, split: false, fromCard: true })).toBe("fiche");
    expect(initialPanelView({ wide: false, object: true, split: false, fromCard: false })).toBeNull();
  });

  it("keeps a menu's panel and the first welcome's closed below 64rem, a card or not", () => {
    for (const fromCard of [false, true]) {
      expect(initialPanelView({ wide: false, object: false, split: false, fromCard })).toBeNull();
      expect(initialPanelView({ wide: false, object: false, split: true, fromCard })).toBeNull();
    }
    expect(initialPanelView({ wide: true, object: false, split: true, fromCard: false })).toBe("activity");
    expect(initialPanelView({ wide: true, object: false, split: false, fromCard: false })).toBeNull();
  });
});

describe("on a phone, a card of Mes candidatures opens its Application on its Fiche (#1332, ADR-0138)", () => {
  beforeEach(() => {
    pathname.current = "/candidatures";
    search.current = "";
    router.push.mockClear();
    router.prefetch.mockClear();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    delete document.documentElement.dataset.cardOpening;
    delete document.documentElement.dataset.coachMotion;
  });

  it("below 64rem, the tap holds the navigation while the list's box leaves by the bottom, then opens the Application", () => {
    screenOf({ wide: false });
    renderInFrench(<ApplicationsList />);

    const tap = fireEvent.click(cardLink());

    // The link does not navigate by itself: the box leaves first.
    expect(tap).toBe(false);
    expect(leaving()).toBe("leaving");
    expect(router.prefetch).toHaveBeenCalledWith("/candidatures/a1");
    expect(router.push).not.toHaveBeenCalled();

    boxLeft();

    expect(router.push).toHaveBeenCalledWith("/candidatures/a1");
    // The box stays gone until the Application's page is there.
    expect(leaving()).toBe("leaving");
  });

  it("navigates all the same when no end of the motion comes (no CSS applied)", () => {
    vi.useFakeTimers();
    screenOf({ wide: false });
    renderInFrench(<ApplicationsList />);

    fireEvent.click(cardLink());
    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(router.push).toHaveBeenCalledWith("/candidatures/a1");
  });

  it("opens the Application on its Fiche, its title taking the focus, the conversation's box back once there", () => {
    screenOf({ wide: false });

    openFromCard();

    expect(fiche()).not.toBeNull();
    expect(document.activeElement).toBe(within(fiche()!).getByRole("heading", { level: 2, name: "Fiche" }));
    expect(within(fiche()!).getByRole("button", { name: "Vers le coach" })).toBeTruthy();
    expect(leaving()).toBeUndefined();
  });

  it("opens it on its conversation again when its page is drawn anew (back, forward): the card's link is not replayed", () => {
    screenOf({ wide: false });
    const opened = openFromCard();
    opened.unmount();

    renderInFrench(<ApplicationPage />);

    expect(fiche()).toBeNull();
  });

  it("opens it on its conversation from the Sidebar or its address: no card, no Fiche first", () => {
    screenOf({ wide: false });
    pathname.current = "/candidatures/a1";

    renderInFrench(<ApplicationPage />);

    expect(fiche()).toBeNull();
    expect(screen.getByText("La conversation")).toBeTruthy();
  });

  it("from 64rem, the tap is a plain link, and the Application opens on its Fiche as it always has", () => {
    screenOf({ wide: true });
    renderInFrench(<ApplicationsList />);

    // Its navigation left to Next's Link: nothing held, no box leaving.
    expect(tapHeld(cardLink())).toBe(false);
    expect(leaving()).toBeUndefined();
    expect(router.push).not.toHaveBeenCalled();
  });

  it("leaves a click with a modifier key (a new tab) to the browser: the page opened there is an address typed", () => {
    screenOf({ wide: false });
    renderInFrench(<ApplicationsList />);

    expect(tapHeld(cardLink(), { metaKey: true })).toBe(false);
    expect(leaving()).toBeUndefined();
  });

  it("brings the box back once an entry of the Boîte de réception has its Job Offer in the Work Pane, on the same page", () => {
    screenOf({ wide: false });
    pathname.current = "/recherches";
    const box = (offer: boolean) => (
      <SidebarLayout profiles={[]} canAddProfile={false} title="Boîte de réception" version="1.2.3" freeConversations={[]}>
        <CardLink href="/recherches?offre=o1">Responsable logistique</CardLink>
        <Conversation />
        {offer ? (
          <InWorkPane kind="section" title="Responsable logistique chez Exemplum Logistique" href="/recherches?offre=o1" back="/recherches">
            <p>L'offre</p>
          </InWorkPane>
        ) : null}
      </SidebarLayout>
    );
    const { rerender } = renderInFrench(box(false));

    fireEvent.click(cardLink());
    boxLeft();
    expect(router.push).toHaveBeenCalledWith("/recherches?offre=o1");
    expect(leaving()).toBe("leaving");

    rerender(<I18nProvider locale="fr">{box(true)}</I18nProvider>);

    expect(screen.getByRole("complementary", { name: "Responsable logistique chez Exemplum Logistique" })).toBeTruthy();
    expect(leaving()).toBeUndefined();
  });

  it("leaves a link inside a column (« Offres trouvées » on a Job Search's Fiche) as any link: not held, nothing remembered", () => {
    screenOf({ wide: false });
    pathname.current = "/recherches/s1";
    const column = renderInFrench(
      <aside className="fiche">
        <CardLink href="/candidatures/a1">Responsable logistique</CardLink>
      </aside>,
    );

    expect(tapHeld(cardLink())).toBe(false);
    expect(leaving()).toBeUndefined();
    // The Application it leads to opens on its conversation, as from the Sidebar: it is not a card of Mes candidatures.
    column.unmount();
    pathname.current = "/candidatures/a1";
    renderInFrench(<ApplicationPage />);
    expect(fiche()).toBeNull();
  });

  it("a second tap while the box leaves opens nothing more: one navigation", () => {
    screenOf({ wide: false });
    renderInFrench(<ApplicationsList />);

    fireEvent.click(cardLink());
    const again = fireEvent.click(cardLink());

    expect(again).toBe(false);
    boxLeft();
    expect(router.push).toHaveBeenCalledTimes(1);
    expect(router.push).toHaveBeenCalledWith("/candidatures/a1");
  });

  it("forgets the card once the navigation is given up: the page reached later from the Sidebar opens on its conversation", () => {
    vi.useFakeTimers();
    screenOf({ wide: false });
    const list = renderInFrench(<ApplicationsList />);

    fireEvent.click(cardLink());
    boxLeft();
    expect(router.push).toHaveBeenCalledWith("/candidatures/a1");
    // The Application's page never comes: after 5 s the box is back, and the card forgotten.
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(leaving()).toBeUndefined();
    list.unmount();

    pathname.current = "/candidatures/a1";
    renderInFrench(<ApplicationPage />);
    expect(fiche()).toBeNull();
  });
});
