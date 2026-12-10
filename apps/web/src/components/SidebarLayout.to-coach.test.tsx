// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderInFrench } from "@/design/testing";
import { I18nProvider } from "@/i18n/I18nProvider";
import { useConversationFirst } from "./conversation-first";
import { SidebarLayout } from "./SidebarLayout";
import { InWorkPane } from "./WorkPane";

const pathname = vi.hoisted(() => ({ current: "/candidatures/a1" }));
vi.mock("next/navigation", () => ({
  usePathname: () => pathname.current,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));

const FICHE = {
  card: <p>Ledger · Paris</p>,
  sections: [{ href: "/candidatures/a1/offre", label: "L'offre" }],
  results: [],
  offer: <p>Responsable logistique chez Ledger</p>,
};

/** The page's conversation, registered as CoachConversationPage does: closing a column on a phone leads back to it. */
function Conversation() {
  const register = useConversationFirst()?.setPage;
  useEffect(() => {
    register?.({ conversationId: "c1", replying: false, context: null, replies: [], clear: async () => true, startNew: null, askAbout: () => {} });
    return () => register?.(null);
  }, [register]);
  return <p>La conversation</p>;
}

/** An Application's page: its conversation (or none, `conversation={false}`), its Fiche, and a Section in the Work Pane. */
function ApplicationPage({ conversation = true, section = false }: { conversation?: boolean; section?: boolean }) {
  return (
    <SidebarLayout profiles={[]} canAddProfile={false} title="Responsable logistique" version="1.2.3" freeConversations={[]} fiche={FICHE}>
      {conversation ? <Conversation /> : <p>Une page</p>}
      {section ? (
        <InWorkPane kind="section" title="Entretiens" href="/candidatures/a1/entretiens" back="/candidatures/a1">
          <p>Aucun entretien</p>
        </InWorkPane>
      ) : null}
    </SidebarLayout>
  );
}

/** Below 64rem (a phone) or from 64rem, with or without reduced motion. */
function screenOf({ wide }: { wide: boolean }) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("prefers-reduced-motion") ? false : wide && !query.includes("<"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

const topBar = () => screen.getByRole("banner");
const topBarButton = (name: string | RegExp) => within(topBar()).getByRole("button", { name });
const column = (name: string) => screen.getByRole("complementary", { name });
/** The column head's own button, ✕ « Fermer » or « Vers le coach ». */
const headButton = (region: HTMLElement) => region.querySelector<HTMLButtonElement>(".column-head > button")!;
/** The conversation's motion as a column closes over it (`rise`) or opens (`fall`), on <html>. */
const motion = () => document.documentElement.dataset.coachMotion;

const VIEWS = [
  { view: "Fiche", button: "Fiche" },
  { view: "L'offre", button: "L'offre" },
  { view: "Documents", button: "Documents" },
  { view: "Activité", button: /^Activité IA/ },
] as const;

describe("« Vers le coach »: on a phone, closing a column says it leads back to the coach (#1330, ADR-0138)", () => {
  beforeEach(() => {
    pathname.current = "/candidatures/a1";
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
    delete document.documentElement.dataset.coachMotion;
  });

  for (const { view, button } of VIEWS)
    it(`below 64rem, « ${view} »'s head says « Vers le coach », its accessible name the words shown, with the bubble`, async () => {
      screenOf({ wide: false });
      const user = userEvent.setup();
      renderInFrench(<ApplicationPage />);

      await user.click(topBarButton(button));

      const close = headButton(column(view));
      expect(close.textContent).toBe("Vers le coach");
      expect(close.getAttribute("aria-label")).toBeNull();
      expect(within(column(view)).getByRole("button", { name: "Vers le coach" })).toBe(close);
      expect(within(column(view)).queryByRole("button", { name: /Fermer/ })).toBeNull();
      expect(close.querySelector("svg")).not.toBeNull();
    });

  for (const { view, button } of VIEWS)
    it(`from 64rem, « ${view} »'s head keeps ✕ « Fermer », named « Fermer le volet »`, async () => {
      screenOf({ wide: true });
      const user = userEvent.setup();
      renderInFrench(<ApplicationPage />);
      // Open on the Fiche as the page loads on a wide screen: another view's icon shows it instead.
      if (view !== "Fiche") await user.click(topBarButton(button));

      const close = headButton(column(view));
      expect(close.textContent).toBe("Fermer");
      expect(close.getAttribute("aria-label")).toBe("Fermer le volet");
      expect(within(column(view)).queryByRole("button", { name: "Vers le coach" })).toBeNull();
    });

  it("below 64rem, the Work Pane over the conversation says « Vers le coach »", () => {
    screenOf({ wide: false });
    renderInFrench(<ApplicationPage section />);

    const close = headButton(column("Entretiens"));
    expect(close.textContent).toBe("Vers le coach");
    expect(close.getAttribute("aria-label")).toBeNull();
  });

  it("below 64rem, the Work Pane opened from the Fiche keeps « Fermer »: closing it shows the Fiche, not the coach", async () => {
    screenOf({ wide: false });
    const user = userEvent.setup();
    const { rerender } = renderInFrench(<ApplicationPage />);
    await user.click(topBarButton("Fiche"));

    rerender(
      <I18nProvider locale="fr">
        <ApplicationPage section />
      </I18nProvider>,
    );

    const close = headButton(column("Entretiens"));
    expect(close.textContent).toBe("Fermer");
    expect(within(column("Entretiens")).queryByRole("button", { name: "Vers le coach" })).toBeNull();
  });

  it("from 64rem, the Work Pane keeps ✕ « Fermer »", () => {
    screenOf({ wide: true });
    renderInFrench(<ApplicationPage section />);

    const close = headButton(column("Entretiens"));
    expect(close.textContent).toBe("Fermer");
    expect(within(column("Entretiens")).getByRole("button", { name: "Fermer" })).toBe(close);
  });

  it("below 64rem, the onboarding's interview on /profils/nouveau is a conversation with the coach: « Vers le coach »", async () => {
    pathname.current = "/profils/nouveau";
    screenOf({ wide: false });
    const user = userEvent.setup();
    renderInFrench(
      <SidebarLayout profiles={[]} canAddProfile title="Créer un profil" version="1.2.3" freeConversations={[]} split>
        <section className="page-conversation" aria-label="Créer un profil avec votre coach" />
      </SidebarLayout>,
    );

    await user.click(topBarButton(/^Activité IA/));

    expect(headButton(column("Activité")).textContent).toBe("Vers le coach");
  });

  it("below 64rem, on a page that is not a conversation, the column keeps ✕ « Fermer »", async () => {
    screenOf({ wide: false });
    const user = userEvent.setup();
    renderInFrench(<ApplicationPage conversation={false} />);

    await user.click(topBarButton("Fiche"));

    expect(headButton(column("Fiche")).textContent).toBe("Fermer");
  });
});

describe("the conversation rises over the column as it closes, and falls as it opens again (#1330, ADR-0138)", () => {
  beforeEach(() => {
    pathname.current = "/candidatures/a1";
    screenOf({ wide: false });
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
    delete document.documentElement.dataset.coachMotion;
  });

  it("« Vers le coach »: the conversation rises, the Fiche still under it and the page inert, then the Fiche goes, the focus on « Fiche »", async () => {
    const user = userEvent.setup();
    renderInFrench(<ApplicationPage />);
    await user.click(topBarButton("Fiche"));
    await waitFor(() => expect(motion()).toBeUndefined());

    await user.click(within(column("Fiche")).getByRole("button", { name: "Vers le coach" }));

    expect(motion()).toBe("rise");
    expect(column("Fiche")).toBeTruthy();
    expect(screen.getByRole("main", { hidden: true }).closest("[inert]")).not.toBeNull();
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Fiche" })).toBeNull());
    expect(motion()).toBeUndefined();
    expect(screen.getByRole("main").closest("[inert]")).toBeNull();
    expect(document.activeElement).toBe(topBarButton("Fiche"));
  });

  it("Escape does the same", async () => {
    const user = userEvent.setup();
    renderInFrench(<ApplicationPage />);
    await user.click(topBarButton("Fiche"));
    await waitFor(() => expect(motion()).toBeUndefined());

    await user.keyboard("{Escape}");

    expect(motion()).toBe("rise");
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Fiche" })).toBeNull());
    expect(document.activeElement).toBe(topBarButton("Fiche"));
  });

  it("a second Escape while it rises changes nothing", async () => {
    const user = userEvent.setup();
    renderInFrench(<ApplicationPage />);
    await user.click(topBarButton("Fiche"));
    await waitFor(() => expect(motion()).toBeUndefined());

    await user.keyboard("{Escape}");
    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Fiche" })).toBeNull());
    expect(document.activeElement).toBe(topBarButton("Fiche"));
  });

  it("opening the Fiche from the Top Bar makes the conversation fall, over the Fiche already open under it", async () => {
    const user = userEvent.setup();
    renderInFrench(<ApplicationPage />);

    await user.click(topBarButton("Fiche"));

    expect(motion()).toBe("fall");
    expect(column("Fiche")).toBeTruthy();
    await waitFor(() => expect(motion()).toBeUndefined());
  });

  it("the Work Pane over the conversation rises away too, the focus back where it was", async () => {
    const user = userEvent.setup();
    renderInFrench(<ApplicationPage section />);

    await user.click(within(column("Entretiens")).getByRole("button", { name: "Vers le coach" }));

    expect(motion()).toBe("rise");
    expect(column("Entretiens")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Entretiens" })).toBeNull());
    expect(motion()).toBeUndefined();
  });

  it("from 64rem, nothing moves: the Fiche closes at once", async () => {
    screenOf({ wide: true });
    const user = userEvent.setup();
    renderInFrench(<ApplicationPage />);

    await user.click(topBarButton("Fiche"));

    expect(motion()).toBeUndefined();
    expect(screen.queryByRole("complementary", { name: "Fiche" })).toBeNull();
  });
});
