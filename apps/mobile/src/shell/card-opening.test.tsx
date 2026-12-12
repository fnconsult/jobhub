import { act, screen, userEvent, waitFor } from "@testing-library/react-native";
import { useState } from "react";
import { AccessibilityInfo, Animated, Pressable, StyleSheet, Text } from "react-native";
import { reduceMotion } from "../testing-device";
import { renderInApp, setWindow } from "../testing";
import { initialPaneOpen, ListCoachBox, useListCoachBoxStyle, useOpenFromCard } from "./card-opening";
import { Shell, type ShellPage } from "./Shell";

const PHONE = { width: 390, height: 844 };
const IPHONE_SE = { width: 375, height: 667 };
const IPAD_LANDSCAPE = { width: 1366, height: 1024 };

const LIST: ShellPage = { key: "/candidatures", title: "Mes candidatures", pane: "activite" };
const APPLICATION: ShellPage = { key: "/candidatures/app_ravel", title: "Contrôleuse de gestion", pane: "fiche" };
const PAGES = [LIST, APPLICATION];

afterEach(() => jest.restoreAllMocks());

/** VoiceOver's and TalkBack's focus, as the app moves it: the react-native mock's own, its calls from other tests cleared. */
const spyOnFocus = () => jest.spyOn(AccessibilityInfo, "sendAccessibilityEvent").mockImplementation(() => {}).mockClear();

describe("the page's first state, by where it was opened from and the layout (#1334, ADR-0138)", () => {
  it("opens an object's page on its Fiche, full page, when a card opened it below 64rem", () => {
    expect(initialPaneOpen({ columns: false, pane: "fiche", fromCard: true })).toBe(true);
  });

  it("leaves it to the window otherwise: on its conversation below 64rem, its Fiche beside it from 64rem", () => {
    // The Sidebar, a notification, a shared link: not a card.
    expect(initialPaneOpen({ columns: false, pane: "fiche", fromCard: false })).toBeNull();
    // With columns, nothing changes: the Fiche opens beside the conversation whatever opened the page.
    expect(initialPaneOpen({ columns: true, pane: "fiche", fromCard: true })).toBeNull();
    expect(initialPaneOpen({ columns: true, pane: "fiche", fromCard: false })).toBeNull();
  });

  it("has no Fiche to open on a page without an object, or without a column", () => {
    expect(initialPaneOpen({ columns: false, pane: "activite", fromCard: true })).toBeNull();
    expect(initialPaneOpen({ columns: false, pane: null, fromCard: true })).toBeNull();
  });
});

/** Mes candidatures' card for the Application, and the Boîte de réception's for a Job Offer opened in the Work Pane. */
function Cards() {
  const open = useOpenFromCard();
  return (
    <>
      <Pressable role="link" onPress={() => open.page(APPLICATION.key)}>
        <Text>Contrôleuse de gestion · Transports Ravel Démo</Text>
      </Pressable>
      <Pressable role="link" onPress={() => open.item({ title: "Auditrice qualité fournisseurs", content: <Text>L'offre trouvée</Text> })}>
        <Text>Auditrice qualité fournisseurs · Industries Démo</Text>
      </Pressable>
    </>
  );
}

/** The conversation's box, as Conversation draws it: its own Animated.View takes the leaving style. */
function Box() {
  return (
    <Animated.View testID="conversation-box" style={[{ flexShrink: 1 }, useListCoachBoxStyle()]}>
      <Text>La boîte du coach</Text>
    </Animated.View>
  );
}

/** The app's pages as Expo Router would show them: `navigate` goes to one, as a card, the Sidebar or a notification does. */
const navigations: string[] = [];
function App({ start = LIST }: { start?: ShellPage }) {
  const [page, setPage] = useState(start);
  const go = (path: string) => {
    navigations.push(path);
    setPage(PAGES.find((one) => one.key === path)!);
  };
  return (
    <Shell
      page={page}
      navigate={go}
      paneContent={<Text>Contenu de la Fiche</Text>}
      sidebar={() => (
        <Pressable role="link" onPress={() => go(APPLICATION.key)}>
          <Text>Depuis le menu</Text>
        </Pressable>
      )}
      onNewConversation={() => {}}
    >
      <Text>La conversation</Text>
      {page === LIST ? <Cards /> : null}
      <ListCoachBox>
        <Box />
      </ListCoachBox>
    </Shell>
  );
}

/** Holds every Animated.timing until `finish`, keeping what each lasted. */
function holdMotions() {
  const ends: ((result: { finished: boolean }) => void)[] = [];
  const durations: number[] = [];
  jest.spyOn(Animated, "timing").mockImplementation((_value, config) => {
    durations.push(config.duration ?? 0);
    return { start: (end?: (result: { finished: boolean }) => void) => void (end && ends.push(end)), stop: () => {}, reset: () => {} } as Animated.CompositeAnimation;
  });
  return { durations, finish: () => ends.splice(0).forEach((end) => end({ finished: true })) };
}

const button = (name: string) => screen.getByRole("button", { name });
const card = (name: string) => screen.getByRole("link", { name });
const boxStyle = () => StyleSheet.flatten(screen.getByTestId("conversation-box", { includeHiddenElements: true }).props.style);

describe("a card of « Mes candidatures » or the Boîte de réception, below 64rem (#1334, ADR-0138)", () => {
  beforeEach(() => {
    navigations.length = 0;
    setWindow(IPHONE_SE);
    // The react-native mock's own, which a test's « Réduire les animations » would leave on.
    reduceMotion(false);
  });

  it("opens the Application on its Fiche, full page: the list's box leaves by the bottom in 200 ms first", async () => {
    reduceMotion(false);
    await renderInApp(<App />);
    const held = holdMotions();
    await userEvent.setup().press(card("Contrôleuse de gestion · Transports Ravel Démo"));
    expect(held.durations).toEqual([200]);
    expect(boxStyle()).toMatchObject({ transform: [{ translateY: 0 }] });
    expect(navigations).toEqual([]);

    await act(() => held.finish());
    expect(navigations).toEqual([APPLICATION.key]);
    expect(screen.getByText("Contenu de la Fiche")).toBeOnTheScreen();
    expect(button("Vers le coach")).toBeOnTheScreen();
    expect(screen.queryByText("La conversation")).toBeNull();
  });

  it("fades the list's box out in 120 ms with « Réduire les animations », sliding nothing", async () => {
    reduceMotion(true);
    await renderInApp(<App />);
    await waitFor(() => expect(AccessibilityInfo.isReduceMotionEnabled).toHaveBeenCalled());
    const held = holdMotions();
    await userEvent.setup().press(card("Contrôleuse de gestion · Transports Ravel Démo"));
    expect(held.durations).toEqual([120]);
    expect(boxStyle()).toMatchObject({ opacity: 1 });
    expect(boxStyle().transform).toBeUndefined();
    await act(() => held.finish());
    expect(screen.getByText("Contenu de la Fiche")).toBeOnTheScreen();
  });

  it("moves VoiceOver's and TalkBack's focus to the Fiche's title as it opens", async () => {
    const focus = spyOnFocus();
    await renderInApp(<App />);
    const held = holdMotions();
    await userEvent.setup().press(card("Contrôleuse de gestion · Transports Ravel Démo"));
    expect(focus).not.toHaveBeenCalled();
    await act(() => held.finish());
    const [target, event] = focus.mock.calls.at(-1)!;
    expect(event).toBe("focus");
    expect((target as unknown as { props: { testID?: string } }).props.testID).toBe("pane-title");
    expect(screen.getByTestId("pane-title")).toHaveTextContent("Fiche");
  });

  it("then « Vers le coach » leads to the Application's conversation", async () => {
    await renderInApp(<App />);
    const user = userEvent.setup();
    await user.press(card("Contrôleuse de gestion · Transports Ravel Démo"));
    await screen.findByText("Contenu de la Fiche");
    await user.press(button("Vers le coach"));
    await waitFor(() => expect(screen.queryByText("Contenu de la Fiche")).toBeNull());
    expect(screen.getByText("La conversation")).toBeOnTheScreen();
    // The box is the conversation's again, at rest.
    expect(boxStyle().transform).toBeUndefined();
    expect(boxStyle().opacity).toBeUndefined();
  });

  it("opens one Application for two taps while the box leaves", async () => {
    await renderInApp(<App />);
    const held = holdMotions();
    const user = userEvent.setup();
    await user.press(card("Contrôleuse de gestion · Transports Ravel Démo"));
    await user.press(card("Contrôleuse de gestion · Transports Ravel Démo"));
    expect(held.durations).toEqual([200]);
    await act(() => held.finish());
    expect(navigations).toEqual([APPLICATION.key]);
  });

  it("opens the same Application from the Sidebar on its conversation", async () => {
    await renderInApp(<App />);
    const user = userEvent.setup();
    await user.press(button("Menu"));
    await user.press(card("Depuis le menu"));
    expect(screen.getByText("La conversation")).toBeOnTheScreen();
    expect(screen.queryByText("Contenu de la Fiche")).toBeNull();
  });

  it("opens an Application on its conversation once a card opened it before (the signal is read once)", async () => {
    const ListAgain = () => {
      const [page, setPage] = useState(LIST);
      const open = (path: string) => setPage(PAGES.find((one) => one.key === path)!);
      return (
        <Shell page={page} navigate={open} paneContent={<Text>Contenu de la Fiche</Text>} sidebar={() => null} onNewConversation={() => {}} onUp={open}>
          <Text>La conversation</Text>
          {page === LIST ? <Cards /> : null}
          <Pressable role="link" onPress={() => open(page === LIST ? APPLICATION.key : LIST.key)}>
            <Text>Lien dans une réponse</Text>
          </Pressable>
        </Shell>
      );
    };
    await renderInApp(<ListAgain />);
    const user = userEvent.setup();
    await user.press(card("Contrôleuse de gestion · Transports Ravel Démo"));
    await user.press(await screen.findByRole("button", { name: "Vers le coach" }));
    await waitFor(() => expect(screen.queryByText("Contenu de la Fiche")).toBeNull());
    await user.press(card("Lien dans une réponse"));
    expect(screen.getByText("La conversation")).toBeOnTheScreen();
    await user.press(card("Lien dans une réponse"));
    expect(screen.getByText("La conversation")).toBeOnTheScreen();
    expect(screen.queryByText("Contenu de la Fiche")).toBeNull();
  });

  it("opens an entry of the Boîte de réception on its Job Offer, over the page, once the box has left; « Vers le coach » leads back", async () => {
    const focus = spyOnFocus();
    reduceMotion(false);
    await renderInApp(<App />);
    const held = holdMotions();
    await userEvent.setup().press(card("Auditrice qualité fournisseurs · Industries Démo"));
    expect(held.durations).toEqual([200]);
    expect(screen.queryByText("L'offre trouvée")).toBeNull();
    await act(() => held.finish());
    expect(screen.getByText("L'offre trouvée")).toBeOnTheScreen();
    expect(screen.getByTestId("pane-title")).toHaveTextContent("Auditrice qualité fournisseurs");
    expect((focus.mock.calls.at(-1)![0] as unknown as { props: { testID?: string } }).props.testID).toBe("pane-title");
    jest.restoreAllMocks();

    await userEvent.setup().press(button("Vers le coach"));
    await waitFor(() => expect(screen.queryByText("L'offre trouvée")).toBeNull());
    expect(boxStyle().transform).toBeUndefined();
  });

  it("brings the box back, and forgets the card, when what it opened never comes", async () => {
    jest.useFakeTimers();
    try {
      const Stuck = () => (
        <Shell page={LIST} navigate={(path) => navigations.push(path)} paneContent={null} sidebar={() => null} onNewConversation={() => {}}>
          <Cards />
          <ListCoachBox>
            <Box />
          </ListCoachBox>
        </Shell>
      );
      await renderInApp(<Stuck />);
      const held = holdMotions();
      await userEvent.setup({ advanceTimers: jest.advanceTimersByTime }).press(card("Contrôleuse de gestion · Transports Ravel Démo"));
      await act(() => held.finish());
      expect(navigations).toEqual([APPLICATION.key]);
      expect(boxStyle().transform).toEqual([{ translateY: 0 }]);
      await act(() => jest.advanceTimersByTime(5000));
      expect(boxStyle().transform).toBeUndefined();
    } finally {
      jest.useRealTimers();
    }
  });

  it("does the same on a larger phone", async () => {
    setWindow(PHONE);
    await renderInApp(<App />);
    await userEvent.setup().press(card("Contrôleuse de gestion · Transports Ravel Démo"));
    expect(await screen.findByText("Contenu de la Fiche")).toBeOnTheScreen();
    expect(button("Vers le coach")).toBeOnTheScreen();
  });
});

describe("a card with columns, from 64rem: nothing changes (#1334)", () => {
  beforeEach(() => {
    navigations.length = 0;
    setWindow(IPAD_LANDSCAPE);
  });

  it("opens the Application at once, its Fiche beside its conversation, the box staying", async () => {
    await renderInApp(<App />);
    const timing = jest.spyOn(Animated, "timing");
    await userEvent.setup().press(card("Contrôleuse de gestion · Transports Ravel Démo"));
    expect(navigations).toEqual([APPLICATION.key]);
    expect(timing).not.toHaveBeenCalled();
    expect(screen.getByText("Contenu de la Fiche")).toBeOnTheScreen();
    expect(screen.getByText("La conversation")).toBeOnTheScreen();
    expect(boxStyle().transform).toBeUndefined();
  });

  it("opens an entry's Job Offer in the Work Pane at once", async () => {
    await renderInApp(<App />);
    const timing = jest.spyOn(Animated, "timing");
    await userEvent.setup().press(card("Auditrice qualité fournisseurs · Industries Démo"));
    expect(timing).not.toHaveBeenCalled();
    expect(screen.getByText("L'offre trouvée")).toBeOnTheScreen();
    expect(screen.getByText("La conversation")).toBeOnTheScreen();
  });
});
