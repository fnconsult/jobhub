// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderInFrench } from "@/design/testing";
import { I18nProvider } from "@/i18n/I18nProvider";
import { CoachConversationPage } from "./CoachConversationPage";
import { ConversationSuggestions } from "./ConversationSuggestions";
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
  sections: [{ href: "/candidatures/a1/entretiens", label: "Entretiens" }],
  results: [],
  offer: <p>Responsable logistique chez Ledger</p>,
};
const SUBJECT = { kind: "application", id: "a1" } as const;
const IN_VIEW = { kind: "application", id: "a1", name: "Responsable logistique", profileId: "p1" } as const;
const SAVED = {
  id: "55555555-5555-4555-8555-555555555555",
  title: "Responsable logistique",
  subject: { ...SUBJECT, name: "Responsable logistique" },
  profile: { id: "p1", name: "Logistique" },
  lastMessageAt: "2026-12-10T10:00:00.000Z",
};

/** /api/coach, answering at once; every message sent is kept. */
function fakeServer() {
  const sent: Record<string, unknown>[] = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/coach" && init?.method === "POST") {
      sent.push(JSON.parse(String(init.body)));
      return Response.json({ conversation: SAVED, reply: "Commençons par l'entreprise.", provenance: null, at: "2026-12-10T10:00:00.000Z" });
    }
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal("fetch", fetch);
  return sent;
}

/** « Demander au coach » on a Help Article, as the Work Pane asks the page's conversation (#602). */
function AskAboutArticle() {
  const page = useConversationFirst()?.page;
  return (
    <button type="button" onClick={() => page?.askAbout({ id: "glossary-fiche", title: "La Fiche" })}>
      Demander au coach sur la Fiche
    </button>
  );
}

/** An Application's page: its conversation with its suggestions, its Fiche, and a Section in the Work Pane (`section`). */
function ApplicationPage({ section = false, subject = true }: { section?: boolean; subject?: boolean }) {
  return (
    <SidebarLayout profiles={[]} canAddProfile={false} title="Responsable logistique" version="1.2.3" freeConversations={[]} fiche={FICHE}>
      <CoachConversationPage
        conversationId={null}
        {...(subject ? { subject: SUBJECT, inView: IN_VIEW } : {})}
        suggestions={<ConversationSuggestions suggestions={[{ label: "Préparer l'entretien", message: "Aide-moi à préparer l'entretien." }]} />}
      />
      <AskAboutArticle />
      {section ? (
        <InWorkPane kind="section" title="Entretiens" href="/candidatures/a1/entretiens" back="/candidatures/a1">
          <p>Aucun entretien</p>
        </InWorkPane>
      ) : null}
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

const BOX = "Votre message";
const topBarButton = (name: string) => within(screen.getByRole("banner")).getByRole("button", { name });
const column = (name: string) => screen.getByRole("complementary", { name });
const conversation = () => screen.getByRole("region", { name: "Conversation avec le Coach IA", hidden: true });
/** Every message box drawn, wherever it is: there is only ever one. */
const boxes = () => screen.queryAllByRole("textbox", { name: BOX, hidden: true });
const motion = () => document.documentElement.dataset.coachMotion;
const handleOf = (region: HTMLElement) => region.querySelector<HTMLElement>(".coach-box-handle");

/** Opens the Fiche from the Top Bar, once the conversation has fallen away from over it. */
async function openFiche(user: ReturnType<typeof userEvent.setup>) {
  await user.click(topBarButton("Fiche"));
  await waitFor(() => expect(motion()).toBeUndefined());
  return column("Fiche");
}

describe("on a phone, the coach box at the Fiche's foot (#1331, ADR-0138)", () => {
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

  it("the Fiche holds the object's coach box at its foot, with its label, badge and suggestions: the conversation's own, drawn once", async () => {
    fakeServer();
    const user = userEvent.setup();
    renderInFrench(<ApplicationPage />);

    const fiche = await openFiche(user);

    expect(within(fiche).getByRole("textbox", { name: BOX })).toBeTruthy();
    expect(within(fiche).getByRole("button", { name: "Envoyer au coach" })).toBeTruthy();
    expect(within(fiche).getByRole("button", { name: "Préparer l'entretien" })).toBeTruthy();
    expect(boxes()).toHaveLength(1);
    expect(within(conversation()).queryByRole("textbox", { name: BOX, hidden: true })).toBeNull();
  });

  it("one draft for both: written at the Fiche's foot, it is in the conversation's box; written there, at the Fiche's foot again", async () => {
    fakeServer();
    const user = userEvent.setup();
    renderInFrench(<ApplicationPage />);
    let fiche = await openFiche(user);

    await user.type(within(fiche).getByRole("textbox", { name: BOX }), "Quel salaire");
    // Writing does not leave the Fiche.
    expect(column("Fiche")).toBe(fiche);
    expect(motion()).toBeUndefined();
    await user.click(within(fiche).getByRole("button", { name: "Vers le coach" }));
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Fiche" })).toBeNull());

    const inConversation = within(conversation()).getByRole("textbox", { name: BOX });
    expect(inConversation).toHaveProperty("value", "Quel salaire");
    await user.type(inConversation, " demander ?");
    fiche = await openFiche(user);

    expect(within(fiche).getByRole("textbox", { name: BOX })).toHaveProperty("value", "Quel salaire demander ?");
    expect(boxes()).toHaveLength(1);
  });

  it("sending from the Fiche posts to the object's conversation, closes the Fiche, and the conversation shows the message, the focus in its box", async () => {
    const sent = fakeServer();
    const user = userEvent.setup();
    renderInFrench(<ApplicationPage />);
    const fiche = await openFiche(user);

    await user.type(within(fiche).getByRole("textbox", { name: BOX }), "Quel salaire demander ?");
    await user.click(within(fiche).getByRole("button", { name: "Envoyer au coach" }));

    expect(motion()).toBe("rise");
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Fiche" })).toBeNull());
    expect(sent).toEqual([expect.objectContaining({ subject: SUBJECT, message: "Quel salaire demander ?", focus: { kind: "application", id: "a1", profileId: "p1" } })]);
    expect(within(conversation()).getByText("Quel salaire demander ?")).toBeTruthy();
    const box = within(conversation()).getByRole("textbox", { name: BOX });
    expect(box).toHaveProperty("value", "");
    expect(document.activeElement).toBe(box);
    expect(boxes()).toHaveLength(1);
  });

  it("Enter sends from the Fiche too", async () => {
    const sent = fakeServer();
    const user = userEvent.setup();
    renderInFrench(<ApplicationPage />);
    const fiche = await openFiche(user);

    await user.type(within(fiche).getByRole("textbox", { name: BOX }), "Bonjour{Enter}");

    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Fiche" })).toBeNull());
    expect(sent.map(({ message }) => message)).toEqual(["Bonjour"]);
  });

  it("a suggestion at the Fiche's foot sends its message and closes the Fiche the same way", async () => {
    const sent = fakeServer();
    const user = userEvent.setup();
    renderInFrench(<ApplicationPage />);
    const fiche = await openFiche(user);

    await user.click(within(fiche).getByRole("button", { name: "Préparer l'entretien" }));

    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Fiche" })).toBeNull());
    expect(sent).toEqual([expect.objectContaining({ subject: SUBJECT, message: "Aide-moi à préparer l'entretien." })]);
    expect(within(conversation()).getByText("Aide-moi à préparer l'entretien.")).toBeTruthy();
    expect(document.activeElement).toBe(within(conversation()).getByRole("textbox", { name: BOX }));
  });

  it("a Help Article joined to the draft goes with the message sent from the Fiche", async () => {
    const sent = fakeServer();
    const user = userEvent.setup();
    renderInFrench(<ApplicationPage />);
    // « Demander au coach » while the conversation shows: the box starts a question about the article.
    await user.click(screen.getByRole("button", { name: "Demander au coach sur la Fiche" }));
    const fiche = await openFiche(user);

    const box = within(fiche).getByRole("textbox", { name: BOX });
    expect(box).toHaveProperty("value", "À propos de « La Fiche » : ");
    await user.type(box, "où la trouver ?");
    await user.click(within(fiche).getByRole("button", { name: "Envoyer au coach" }));

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual(expect.objectContaining({ message: "À propos de « La Fiche » : où la trouver ?", helpArticle: { id: "glossary-fiche", title: "La Fiche" } }));
  });

  it("nothing written, Send sends nothing and the Fiche stays", async () => {
    const sent = fakeServer();
    const user = userEvent.setup();
    renderInFrench(<ApplicationPage />);
    const fiche = await openFiche(user);

    await user.click(within(fiche).getByRole("button", { name: "Envoyer au coach" }));

    expect(sent).toEqual([]);
    expect(motion()).toBeUndefined();
    expect(column("Fiche")).toBe(fiche);
  });

  it("the grab handle above the box, hidden from assistive technologies, swiped up shows the conversation without sending", async () => {
    const sent = fakeServer();
    const user = userEvent.setup();
    renderInFrench(<ApplicationPage />);
    const fiche = await openFiche(user);
    await user.type(within(fiche).getByRole("textbox", { name: BOX }), "Un brouillon");

    const handle = handleOf(fiche)!;
    expect(handle.getAttribute("aria-hidden")).toBe("true");
    // A short move is not a swipe.
    fireEvent.pointerDown(handle, { clientY: 700, pointerId: 1 });
    fireEvent.pointerUp(handle, { clientY: 690, pointerId: 1 });
    expect(motion()).toBeUndefined();
    fireEvent.pointerDown(handle, { clientY: 700, pointerId: 1 });
    fireEvent.pointerUp(handle, { clientY: 600, pointerId: 1 });

    expect(motion()).toBe("rise");
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Fiche" })).toBeNull());
    expect(sent).toEqual([]);
    expect(within(conversation()).getByRole("textbox", { name: BOX })).toHaveProperty("value", "Un brouillon");
    // As « Vers le coach »: the focus on the Top Bar's « Fiche ».
    expect(document.activeElement).toBe(topBarButton("Fiche"));
  });

  it("a swipe down on the handle does nothing (ADR-0138)", async () => {
    fakeServer();
    const user = userEvent.setup();
    renderInFrench(<ApplicationPage />);
    const fiche = await openFiche(user);

    fireEvent.pointerDown(handleOf(fiche)!, { clientY: 600, pointerId: 1 });
    fireEvent.pointerUp(handleOf(fiche)!, { clientY: 750, pointerId: 1 });

    expect(motion()).toBeUndefined();
    expect(column("Fiche")).toBe(fiche);
  });

  it("Escape in the box at the Fiche's foot closes the Fiche toward the coach, as « Vers le coach » does", async () => {
    const sent = fakeServer();
    const user = userEvent.setup();
    renderInFrench(<ApplicationPage />);
    const fiche = await openFiche(user);
    await user.click(within(fiche).getByRole("textbox", { name: BOX }));

    await user.keyboard("{Escape}");

    expect(motion()).toBe("rise");
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Fiche" })).toBeNull());
    expect(sent).toEqual([]);
  });

  it("the Work Pane over the conversation holds the box too; sending from it closes it", async () => {
    const sent = fakeServer();
    const user = userEvent.setup();
    renderInFrench(<ApplicationPage section />);
    const pane = column("Entretiens");

    await user.type(within(pane).getByRole("textbox", { name: BOX }), "Prépare-moi");
    await user.click(within(pane).getByRole("button", { name: "Envoyer au coach" }));

    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Entretiens" })).toBeNull());
    expect(sent.map(({ message }) => message)).toEqual(["Prépare-moi"]);
    expect(document.activeElement).toBe(within(conversation()).getByRole("textbox", { name: BOX }));
  });

  it("the Work Pane opened from the Fiche, which closing shows again, holds no box", async () => {
    fakeServer();
    const user = userEvent.setup();
    const { rerender } = renderInFrench(<ApplicationPage />);
    await openFiche(user);

    rerender(
      <I18nProvider locale="fr">
        <ApplicationPage section />
      </I18nProvider>,
    );

    expect(within(column("Entretiens")).queryByRole("textbox", { name: BOX })).toBeNull();
    expect(handleOf(column("Entretiens"))).toBeNull();
  });

  it("a conversation that is not an object's (the home page's) keeps its box in the conversation: the column holds none", async () => {
    fakeServer();
    const user = userEvent.setup();
    renderInFrench(<ApplicationPage subject={false} />);

    const fiche = await openFiche(user);

    expect(within(fiche).queryByRole("textbox", { name: BOX })).toBeNull();
    expect(handleOf(fiche)).toBeNull();
    expect(boxes()).toHaveLength(1);
  });

  it("from 64rem nothing changes: the Fiche beside the conversation holds no box", () => {
    fakeServer();
    screenOf({ wide: true });
    renderInFrench(<ApplicationPage />);

    expect(within(column("Fiche")).queryByRole("textbox", { name: BOX })).toBeNull();
    expect(handleOf(column("Fiche"))).toBeNull();
    expect(within(conversation()).getByRole("textbox", { name: BOX })).toBeTruthy();
  });
});
