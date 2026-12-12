import { Activity, ChevronLeft, Menu, MessageSquare, PanelLeftClose, PanelRight, SquarePen, X } from "lucide-react-native";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AccessibilityInfo, Animated, BackHandler, Pressable, ScrollView, View, useWindowDimensions, type LayoutChangeEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { OfflineBanner } from "../offline/OfflineBanner";
import { space, radius, TARGET, useTheme } from "../theme/theme";
import { useKeyCommand } from "../keyboard/key-commands";
import { AppText, BAR_MAX_SCALE, CappedTextScale } from "../ui/AppText";
import { Control } from "../ui/Control";
import { Logo } from "../ui/Logo";
import { usePointerHover } from "../ui/pointer";
import { CardOpeningProvider, initialPaneOpen } from "./card-opening";
import { useConversationMotion } from "./coach-motion";
import { ColumnFootPlace, ColumnFootProvider, type ColumnFoot } from "./column-foot";
import { disposition, type Disposition, type PaneKind, type ShownPane } from "./disposition";
import { CompactTopBarActions, TOP_BAR_RANK, TopBarPrimaryProvider, useTopBarPrimaryOffers, type TopBarAction } from "./top-bar";

/**
 * The page the shell shows: its address (a new one closes what the last page had open), its title, its column, and
 * `up`, the page its title leads back to (an Application's, to Mes candidatures) and what that link says, when it has one.
 */
export type ShellPage = { key: string; title: string; pane: PaneKind | null; up?: { path: string; label: string } };

/**
 * What the Work Pane shows: one item at a time (ADR-0070), a Section, a Result, a Help Article or a form. `fill`: the
 * content takes the pane's whole height and scrolls itself (a web page), rather than scrolling in the pane.
 */
export type WorkPaneItem = { title: string; content: ReactNode; fill?: boolean };

const WorkPaneContext = createContext<{ open: (item: WorkPaneItem) => void; close: () => void }>({ open: () => {}, close: () => {} });

/** Opens an item in the page's Work Pane, in place of the one it shows, or closes it (`close`, as its « Fermer » does). */
export const useWorkPane = () => useContext(WorkPaneContext);

type State = {
  pageKey: string;
  drawerOpen: boolean;
  /** The person's: the Sidebar not hidden, from 64rem. */
  sidebarWanted: boolean;
  /** The page's column open or closed; null until the person uses « Fiche » or « Activité », and then as the window has it. */
  paneOpen: boolean | null;
  workPane: WorkPaneItem | null;
  /** The page a card is opening (#1334): it opens on its Fiche below 64rem; read once as it comes. */
  fromCard: string | null;
  /** The full page a card opened, whose title VoiceOver and TalkBack read as it shows (#1334). */
  announce: ShownPane | null;
};

/**
 * The app's shell (ADR-0076, variant A of `prototype/mobile-shell`): the Top Bar, the page (its conversation), the
 * Sidebar as a column or a drawer, « Hors ligne » under the Top Bar while there is no network, and the page's panes (its Fiche, or Activité alone, and the Work Pane) as columns
 * beside the conversation or full page over it, as `disposition` decides for the window, again on every change of it.
 *
 * On a wide window an object's Fiche starts open, as on the web; the Top Bar's « Fiche » or « Activité » alone opens
 * and closes the column, and brings the Fiche back when the Work Pane has taken its place. Every full page closes by
 * its « Fermer » (ADR-0009), Android's back too, and leaves the page behind it out of reach while it covers it.
 *
 * Where the panes open full page (below 64rem), the Top Bar is compact (#899, ADR-0101): Menu, the title, one action as
 * an icon and « … » with the others (CompactTopBarActions); with columns, each action is a button with its words.
 *
 * There too, a card of « Mes candidatures » or the Boîte de réception opens its object on what it is (#1334, ADR-0138,
 * card-opening.tsx): its page on its Fiche, full page, or its Job Offer in the Work Pane, once the list's box has left by
 * the bottom; VoiceOver and TalkBack read its title. Every other way to a page opens it on its conversation.
 *
 * There too, a full page whose closing shows the conversation says so (#1333, ADR-0138): « Vers le coach », with the
 * coach's bubble, in place of ✕ « Fermer », and it, Android's back and Échap close it the same way, the conversation and
 * its Top Bar rising from the bottom over it, which stays still until they have risen (ADR-0140); the Fiche or Activité
 * opened again from the Top Bar shows as the conversation goes down. The Work Pane opened over the Fiche keeps « Fermer »:
 * it leads back to the Fiche; and so does a page without a conversation (Mon compte, `page.pane` null).
 */
export function Shell({
  page,
  paneContent,
  sidebar,
  onNewConversation,
  onUp,
  navigate = () => {},
  actions = [],
  aiRun = null,
  children,
}: {
  page: ShellPage;
  /** Goes to the page `page.up` names, from its title in the Top Bar. */
  onUp?: (path: string) => void;
  /** Goes to the page at `path`: a card's object (useOpenFromCard). */
  navigate?: (path: string) => void;
  paneContent: ReactNode;
  /** The page's own actions in the Top Bar, buttons before « Fiche » or « Activité » on the wide bar (a conversation's « Effacer »). */
  actions?: readonly TopBarAction[];
  /** The AI action under way on the page, if any: its words (the step) and its stop. Activité takes the compact bar's icon meanwhile. */
  aiRun?: { words: string; stopLabel: string; stop: () => void } | null;
  /** The Sidebar's menus; `closeDrawer` for a link that navigates. */
  sidebar: (closeDrawer: () => void) => ReactNode;
  onNewConversation: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const [state, setState] = useState<State>({ pageKey: page.key, drawerOpen: false, sidebarWanted: true, paneOpen: null, workPane: null, fromCard: null, announce: null });
  // The screen's own main action (useTopBarPrimary), ahead of the others.
  const { primary, offer, place } = useTopBarPrimaryOffers();
  const wide = disposition(window, { sidebar: state.sidebarWanted, pane: null, workPane: false }).panes === "columns";
  // A new page: its own panes, closed (on its Fiche when a card opened it, #1334), and the drawer that led there closes too.
  if (state.pageKey !== page.key) {
    const paneOpen = initialPaneOpen({ columns: wide, pane: page.pane, fromCard: state.fromCard === page.key });
    setState({ ...state, pageKey: page.key, drawerOpen: false, paneOpen, workPane: null, fromCard: null, announce: paneOpen ? page.pane : null });
  }

  const paneOpen = page.pane !== null && (state.paneOpen ?? (wide && page.pane === "fiche"));
  const layout = disposition(window, { sidebar: state.sidebarWanted, pane: paneOpen ? page.pane : null, workPane: state.workPane !== null });
  const fullPages = layout.panes === "fullPage" ? layout.shown : [];
  const drawerShown = layout.sidebar === "drawer" && state.drawerOpen;
  const pageCovered = fullPages.length > 0 || drawerShown;

  const update = (change: Partial<State>) => setState((current) => ({ ...current, ...change }));
  const closeDrawer = () => update({ drawerOpen: false });
  const close = (pane: ShownPane) => update(pane === "workPane" ? { workPane: null, announce: null } : { paneOpen: false, announce: null });
  const givenWay = paneOpen && !layout.shown.includes(page.pane ?? "fiche");
  const togglePane = () => {
    // Opened full page over the conversation: the conversation goes down to show it.
    if (!givenWay && !paneOpen && !wide && state.workPane === null) motion.play("fall");
    update(givenWay ? { workPane: null, announce: null } : { paneOpen: !paneOpen, announce: null });
  };
  const onMenu = () =>
    layout.sidebar === "column" ? update({ sidebarWanted: false }) : layout.sidebar === "hidden" ? update({ sidebarWanted: true }) : update({ drawerOpen: true });

  // Below 64rem, the conversation rises over the full page that leads back to it, and goes down to show the Fiche or
  // Activité opened from the Top Bar; the screen reader's focus then goes to the Top Bar's button that opens that column
  // (« Fiche » or « Activité »: its icon, or « … » when it is under it), as with « Fermer » (ADR-0138, ADR-0140).
  const motion = useConversationMotion(window.height);
  const afterRise = useRef<(() => void) | null>(null);
  const toCoachShown = (pane: ShownPane) => page.pane !== null && fullPages[0] === pane;
  const toCoach = (pane: ShownPane, then?: () => void) => {
    if (motion.playing === "rise" || page.pane === null) return;
    // The focus goes to the button of the page's column, « Fiche » or « Activité », whatever full page closes: the Work
    // Pane opened over the conversation (a Help Article, a Signalement) has no button in the Top Bar, and that column's
    // is the Top Bar's way back to what was over the conversation.
    const paneButton = page.pane;
    motion.play("rise", () => {
      afterRise.current = then ?? (() => place.current?.(paneButton));
      close(pane);
    });
  };
  useEffect(() => {
    if (motion.playing || !afterRise.current) return;
    const then = afterRise.current;
    afterRise.current = null;
    then();
  });
  const closeFullPage = (pane: ShownPane) => (toCoachShown(pane) ? toCoach(pane) : close(pane));

  const top = fullPages.at(-1);
  // The foot of the full page that leads back to the conversation, for an object's coach box (#1333); none while the
  // conversation moves, the box moving with it.
  const footPane = top !== undefined && toCoachShown(top) && motion.playing === null ? top : null;
  const foot: ColumnFoot | null = footPane ? { close: (then) => toCoach(footPane, then) } : null;
  useBackHandler(drawerShown ? closeDrawer : top ? () => closeFullPage(top) : null);

  // The hardware keyboard (#700): the Top Bar's buttons, the drawer's and the panes' « Fermer » by their shortcuts.
  const workPaneColumn = layout.panes === "columns" && layout.shown.includes("workPane");
  useKeyCommand("newConversation", onNewConversation);
  useKeyCommand("sidebar", layout.sidebar === "drawer" ? () => update({ drawerOpen: !state.drawerOpen }) : onMenu);
  useKeyCommand("fiche", page.pane === "fiche" ? togglePane : null);
  useKeyCommand("activite", page.pane === "activite" ? togglePane : null);
  useKeyCommand("closeWorkPane", state.workPane ? () => close("workPane") : null);
  // Échap closes what is on top: the drawer, a full page, the Work Pane's column; the Fiche's column stays the Top Bar's.
  useKeyCommand("closePane", drawerShown ? closeDrawer : top ? () => closeFullPage(top) : workPaneColumn ? () => close("workPane") : null);

  const workPane = useMemo(
    () => ({
      open: (item: WorkPaneItem) => setState((current) => ({ ...current, workPane: item, announce: null })),
      close: () => setState((current) => ({ ...current, workPane: null, announce: null })),
    }),
    [],
  );
  // A card's: its Job Offer in the Work Pane, its title read; the page it opens, remembered until it comes (#1334).
  const openFromCard = (item: WorkPaneItem) => setState((current) => ({ ...current, workPane: item, announce: "workPane" }));
  const rememberFromCard = (path: string | null) => setState((current) => ({ ...current, fromCard: path }));
  const paneTitle = (pane: ShownPane) => (pane === "workPane" ? (state.workPane?.title ?? "") : t(pane === "fiche" ? "fiche.label" : "fiche.activity"));
  const paneBody = (pane: ShownPane) => (pane === "workPane" ? state.workPane?.content : paneContent);
  const fills = (pane: ShownPane) => pane === "workPane" && state.workPane?.fill === true;

  const paneAction: TopBarAction | null = page.pane
    ? {
        id: page.pane,
        rank: page.pane === "fiche" ? TOP_BAR_RANK.fiche : TOP_BAR_RANK.activity,
        label: t(page.pane === "fiche" ? "fiche.label" : "fiche.activity"),
        icon: page.pane === "fiche" ? PanelRight : Activity,
        look: "secondary",
        expanded: paneOpen && !givenWay,
        run: togglePane,
        running:
          page.pane === "activite" && aiRun ? { name: `${t("aiActivity.label")} · ${aiRun.words}`, stop: { label: aiRun.stopLabel, run: aiRun.stop } } : null,
      }
    : null;
  const newConversation: TopBarAction = {
    id: "newConversation",
    rank: TOP_BAR_RANK.newConversation,
    label: t("conversationFirst.newConversation"),
    icon: SquarePen,
    iconOnly: true,
    run: onNewConversation,
  };
  // The wide bar's order: the screen's action, the page's (« Effacer »), « Fiche » or « Activité », the pencil.
  const topBarActions = [primary, ...actions, paneAction, newConversation].filter((action): action is TopBarAction => action !== null);
  const compact = layout.panes === "fullPage";
  const topBarHost = useMemo(() => ({ offer, compact, focusPrimary: () => place.current?.() }), [offer, compact, place]);

  return (
    <WorkPaneContext.Provider value={workPane}>
      <CardOpeningProvider columns={wide} covered={pageCovered} distance={window.height} navigate={navigate} openItem={openFromCard} remember={rememberFromCard}>
      <ColumnFootProvider foot={foot}>
        <View style={{ flex: 1, flexDirection: "row", backgroundColor: colors.background, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }}>
          {layout.sidebar === "column" ? (
            <View aria-hidden={pageCovered} style={{ width: layout.size.sidebar, backgroundColor: colors.nav }}>
              <ScrollView contentContainerStyle={{ padding: space[3] }}>{sidebar(closeDrawer)}</ScrollView>
            </View>
          ) : null}
          {/* The conversation and its Top Bar: over the full pages while they rise or go down (useConversationMotion). */}
          <Animated.View
            testID="shell-page"
            aria-hidden={pageCovered}
            style={[{ flex: 1 }, motion.style ? [{ zIndex: 1, backgroundColor: colors.background }, motion.style] : null]}
          >
            <TopBar
              title={page.title}
              up={page.up && onUp ? { label: page.up.label, go: () => onUp(page.up!.path) } : null}
              compact={compact}
              menu={
                <Control
                  label={t(layout.sidebar === "column" ? "sidebar.collapse" : "sidebar.menu")}
                  icon={layout.sidebar === "column" ? PanelLeftClose : Menu}
                  iconOnly={compact}
                  onPress={onMenu}
                />
              }
              end={
                compact ? (
                  <CompactTopBarActions actions={topBarActions} placeRef={place} />
                ) : (
                  topBarActions.map((action) => (
                    <Control
                      key={action.id}
                      label={action.wideLabel ?? action.label}
                      accessibleName={action.accessibleName}
                      icon={action.icon}
                      iconOnly={action.iconOnly}
                      look={action.look}
                      expanded={action.expanded}
                      badge={action.badge}
                      onPress={action.run}
                    />
                  ))
                )
              }
            />
            <OfflineBanner />
            <View style={{ flex: 1, flexDirection: "row", paddingBottom: insets.bottom }}>
              <View testID="shell-conversation" style={{ flex: 1, marginHorizontal: layout.size.margin }}>
                <TopBarPrimaryProvider value={topBarHost}>{children}</TopBarPrimaryProvider>
              </View>
              {layout.panes === "columns"
                ? // The Work Pane beside the conversation, the Fiche after it (as on the web).
                  [...layout.shown].reverse().map((pane) => (
                    <Column key={pane} layout={layout} pane={pane} title={paneTitle(pane)} fill={fills(pane)} onClose={pane === "workPane" ? () => close(pane) : null}>
                      {paneBody(pane)}
                    </Column>
                  ))
                : null}
            </View>
          </Animated.View>
          {fullPages.map((pane) => (
            <FullPage
              key={pane}
              title={paneTitle(pane)}
              covered={pane !== top}
              fill={fills(pane)}
              toCoach={toCoachShown(pane)}
              announce={pane === state.announce}
              foot={pane === footPane ? <ColumnFootPlace /> : null}
              onClose={() => closeFullPage(pane)}
            >
              {paneBody(pane)}
            </FullPage>
          ))}
          {drawerShown ? (
            <Drawer width={Math.min(window.width * 0.86, layout.size.sidebar + 2 * layout.size.gutter)} onClose={closeDrawer}>
              {sidebar(closeDrawer)}
            </Drawer>
          ) : null}
        </View>
      </ColumnFootProvider>
      </CardOpeningProvider>
    </WorkPaneContext.Provider>
  );
}

/** The room a page's title needs beside the Top Bar's buttons, in rem (16 pt times the system text scale). */
const TITLE_MIN_REM = 10;

/**
 * The Top Bar: the menu, the page's title (with `up`, a link back to the page above it, an arrow before it, as on iOS),
 * its buttons. Where the buttons, their words beside their icons, leave the title less than `TITLE_MIN_REM` (a phone, a
 * folded foldable, a larger system text), the title goes on its own line under them, the whole width, rather than break
 * inside its words (« Mes candida / tures ») or take one letter a line and most of the screen. Buttons that do not fit
 * on one line beside the menu (« Effacer », « Activité » and the pencil, at the largest text size) wrap to the next. Its
 * words grow with the system's text size up to twice their size (`BAR_MAX_SCALE`): the page keeps its room under it.
 * `compact` (#899): the menu and the actions are icons, and the title holds one line, all of it at a large text size.
 */
function TopBar(props: TopBarProps) {
  return (
    <CappedTextScale scale={BAR_MAX_SCALE}>
      <TopBarContent {...props} />
    </CappedTextScale>
  );
}

type TopBarProps = { title: string; up: { label: string; go: () => void } | null; compact: boolean; menu: ReactNode; end: ReactNode };

function TopBarContent({ title, up, compact, menu, end }: TopBarProps) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const { hovered, hoverProps } = usePointerHover();
  const [widths, setWidths] = useState({ bar: 0, menu: 0, end: 0 });
  const measure = (part: keyof typeof widths) => (event: LayoutChangeEvent) => {
    const { width } = event.nativeEvent.layout;
    setWidths((current) => (current[part] === width ? current : { ...current, [part]: width }));
  };
  const [onBar, onMenu, onEnd] = (["bar", "menu", "end"] as const).map(measure);
  // The bar's padding on each side, and a gap on each side of the title.
  const room = widths.bar - 4 * space[2] - widths.menu - widths.end;
  const ownLine = widths.bar > 0 && room < TITLE_MIN_REM * 16 * Math.min(fontScale, BAR_MAX_SCALE);
  const beside = ownLine ? null : { flex: 1 };
  const text = (
    <AppText variant="lead" weight="semiBold" lines={compact ? 1 : 2}>
      {title}
    </AppText>
  );
  const heading = up ? (
    <Pressable
      role="link"
      aria-label={title}
      accessibilityHint={up.label}
      onPress={up.go}
      {...hoverProps}
      style={({ pressed }) => ({
        ...beside,
        minHeight: TARGET,
        flexDirection: "row",
        alignItems: "center",
        gap: space[1],
        borderRadius: radius.control,
        backgroundColor: pressed || hovered ? colors.hover : "transparent",
      })}
    >
      <ChevronLeft color={colors.accent} size={22} aria-hidden />
      <View style={{ flex: 1 }}>{text}</View>
    </Pressable>
  ) : (
    <View style={beside}>{text}</View>
  );
  return (
    <View role="toolbar" testID="top-bar" onLayout={onBar} style={{ gap: space[1], paddingHorizontal: space[2], paddingVertical: space[1] }}>
      <View testID="top-bar-row" style={{ flexDirection: "row", alignItems: "center", gap: space[2] }}>
        <View testID="top-bar-menu" onLayout={onMenu}>
          {menu}
        </View>
        {ownLine ? <View style={{ flex: 1 }} /> : heading}
        <View
          testID="top-bar-end"
          onLayout={onEnd}
          style={{ flexShrink: 1, flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", alignItems: "center", gap: space[2] }}
        >
          {end}
        </View>
      </View>
      {ownLine ? heading : null}
    </View>
  );
}

/**
 * A pane's head: its title, and « Fermer », or « Vers le coach » with the coach's bubble where closing it shows the
 * conversation (`toCoach`). `announce`: VoiceOver's and TalkBack's focus goes to its title as it shows (a card opened it,
 * #1334).
 */
function PaneHeader({ title, toCoach = false, announce = false, onClose }: { title: string; toCoach?: boolean; announce?: boolean; onClose: (() => void) | null }) {
  const { t } = useTranslation();
  const titleView = useRef<ComponentRef<typeof View>>(null);
  useEffect(() => {
    if (announce && titleView.current) AccessibilityInfo.sendAccessibilityEvent(titleView.current, "focus");
    // As it shows only: what the person does then keeps the focus where they put it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // A bar, as the Top Bar: its words grow up to twice their size, the pane's content keeping its room under it.
  return (
    <CappedTextScale scale={BAR_MAX_SCALE}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space[2], paddingLeft: space[4], paddingRight: space[2], paddingVertical: space[1] }}>
        <View ref={titleView} testID="pane-title" accessible role="heading" style={{ flex: 1 }}>
          <AppText variant="h3" lines={2}>
            {title}
          </AppText>
        </View>
        {onClose ? <Control label={t(toCoach ? "conversationFirst.toCoach" : "conversationFirst.close")} icon={toCoach ? MessageSquare : X} onPress={onClose} /> : null}
      </View>
    </CappedTextScale>
  );
}

/** A drag in a pane closes the keyboard (the ScrollView's own setting, not words). */
const KEYBOARD_CLOSES_ON_DRAG = "on-drag";

/** A pane's content: scrolling in the pane, or filling it (`fill`) when it scrolls itself. */
function PaneBody({ fill, children }: { fill: boolean; children: ReactNode }) {
  if (fill) return <View style={{ flex: 1, padding: space[4], paddingTop: 0 }}>{children}</View>;
  // Its id, for the Maestro flows to scroll the pane until an element starts within it (apps/mobile/maestro/subflows).
  // A drag closes the keyboard: on an iPhone the keyboard may cover the field typed in and its label, and the number
  // keyboards have no key that closes them. Its height reckoned from none (`flex: 1`), not from all it holds: the coach box
  // at the foot (#1333) then gives room back only when it is taller than the room left, not in proportion to the pane's.
  return (
    <ScrollView testID="pane-body" style={{ flex: 1 }} keyboardDismissMode={KEYBOARD_CLOSES_ON_DRAG} contentContainerStyle={{ padding: space[4], paddingTop: 0 }}>
      {children}
    </ScrollView>
  );
}

/** A pane beside the conversation, from 64rem. */
function Column({
  layout,
  pane,
  title,
  fill,
  onClose,
  children,
}: {
  layout: Disposition;
  pane: ShownPane;
  title: string;
  fill: boolean;
  onClose: (() => void) | null;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        width: pane === "workPane" ? layout.size.workPane : layout.size.fiche,
        marginRight: layout.size.gutter,
        marginBottom: layout.size.gutter,
        backgroundColor: colors.surface,
        borderRadius: radius.card,
      }}
    >
      <PaneHeader title={title} onClose={onClose} />
      <PaneBody fill={fill}>{children}</PaneBody>
    </View>
  );
}

/**
 * A pane over the page and its Top Bar, below 64rem: its title and « Fermer » (ADR-0070), or « Vers le coach » (`toCoach`,
 * ADR-0138), and at its `foot` an object's coach box (#1333).
 */
function FullPage({
  title,
  covered,
  fill,
  toCoach,
  announce,
  foot,
  onClose,
  children,
}: {
  title: string;
  covered: boolean;
  fill: boolean;
  toCoach: boolean;
  /** Its title read by VoiceOver and TalkBack as it shows: a card opened it (#1334). */
  announce: boolean;
  foot: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      aria-modal={!covered}
      aria-hidden={covered}
      style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: colors.background, paddingTop: insets.top, paddingBottom: insets.bottom }}
    >
      <PaneHeader title={title} toCoach={toCoach} announce={announce} onClose={onClose} />
      <PaneBody fill={fill}>{children}</PaneBody>
      {foot}
    </View>
  );
}

/**
 * The Sidebar over the page, below 64rem or wherever the conversation would keep less than 28rem beside it: under its
 * head, the logo (its symbol, then the name « Jobbbox », #988) and « Fermer le menu ».
 */
function Drawer({ width, onClose, children }: { width: number; onClose: () => void; children: ReactNode }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, flexDirection: "row" }}>
      <View aria-modal style={{ width, backgroundColor: colors.nav, paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space[2], padding: space[2] }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: space[2], paddingLeft: space[1], flexShrink: 1 }}>
            <Logo size={28} testID="drawer-logo" />
            <AppText variant="h3" weight="bold" lines={1}>
              {t("app.name")}
            </AppText>
          </View>
          <Control label={t("sidebar.close")} icon={X} onPress={onClose} />
        </View>
        <ScrollView contentContainerStyle={{ padding: space[3], paddingTop: 0 }}>{children}</ScrollView>
      </View>
      {/* The scrim: a tap closes the drawer too, for sighted people; « Fermer le menu » is the way for everyone. */}
      <Pressable accessible={false} onPress={onClose} style={{ flex: 1, backgroundColor: colors.scrim }} />
    </View>
  );
}

/** Android's back button closes what covers the page, while something does. */
function useBackHandler(onBack: (() => void) | null) {
  useEffect(() => {
    if (!onBack) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      onBack();
      return true;
    });
    return () => subscription.remove();
  }, [onBack]);
}
