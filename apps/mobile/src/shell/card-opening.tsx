import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, type ViewStyle } from "react-native";
import { coachMotionTiming, useReduceMotion, type CoachMotionTiming } from "./coach-motion";
import type { PaneKind } from "./disposition";
import type { WorkPaneItem } from "./Shell";

/**
 * Where the panes open full page (below 64rem), a card opens on its Fiche (#1334, ADR-0138, as the web's card-opening.tsx,
 * #1332): a card of « Mes candidatures » opens its Application with its full page on « Fiche », an entry of the Boîte de
 * réception its Job Offer over the page (« Voir la candidature », once followed, its Application on its Fiche). First the
 * list's coach box leaves by the bottom (200 ms; a 120 ms fade with « Réduire les animations »), then what the card opens
 * shows, VoiceOver's and TalkBack's focus on its title. Other ways to the object (the Sidebar, a push notification, a
 * shared link, a link in a reply) still open it on its conversation. With columns (from 64rem), nothing changes: a card
 * opens as any link does, its Fiche beside the conversation.
 *
 * The signal is the shell's state, not an address: the shell remembers the page a card opens and reads it once as that
 * page comes (`initialPaneOpen`); a later way to the same page finds it forgotten.
 */

/**
 * Whether an object's page starts with its column open (`true`), or as the window has it (`null`: closed full page, its
 * Fiche beside the conversation with columns): open, full page on its Fiche, when a card opened it below 64rem.
 */
export function initialPaneOpen({ columns, pane, fromCard }: { columns: boolean; pane: PaneKind | null; fromCard: boolean }): true | null {
  return !columns && fromCard && pane === "fiche" ? true : null;
}

/** How the list's box leaves: down in 200 ms, as the conversation goes down to show a Fiche (ADR-0138); else a 120 ms fade. */
export const boxLeaveTiming = (reduced: boolean): CoachMotionTiming => coachMotionTiming("fall", reduced);

/** Long enough for what the card opened to come: the box is back, and the card forgotten, if it never does. */
const GIVE_UP_MS = 5000;

/** A card's ways to what it opens. */
export type OpenFromCard = {
  /** The page at `path` (an Application's), on its Fiche below 64rem. */
  page: (path: string) => void;
  /** `item` in the Work Pane, over the page below 64rem (an entry's Job Offer). */
  item: (item: WorkPaneItem) => void;
};

type CardOpening = OpenFromCard & { boxStyle: Animated.WithAnimatedValue<ViewStyle> | null };

const CardOpeningContext = createContext<CardOpening | null>(null);

/** How a card opens what it leads to (`page`, `item`); outside the shell, nothing. */
export function useOpenFromCard(): OpenFromCard {
  const context = useContext(CardOpeningContext);
  return useMemo(() => ({ page: context?.page ?? noop, item: context?.item ?? noop }), [context]);
}
const noop = () => {};

type BoxStyle = Animated.WithAnimatedValue<ViewStyle> | null;
const ListBoxContext = createContext<BoxStyle>(null);

/**
 * Around a list's coach box, at the foot of its conversation: the box under it leaves by the bottom as a card opens
 * (`useListCoachBoxStyle`). No view of its own, nor an Animated.View at rest (Conversation): a view Animated keeps
 * unflattened would clip, on Android, the line the e2e flows find above the box.
 */
export function ListCoachBox({ children }: { children: ReactNode }) {
  const style = useContext(CardOpeningContext)?.boxStyle ?? null;
  return <ListBoxContext.Provider value={style}>{children}</ListBoxContext.Provider>;
}

/** The coach box's style while it leaves as a card opens, for its own Animated.View; null at rest, or not a list's box. */
export const useListCoachBoxStyle = (): BoxStyle => useContext(ListBoxContext);

/**
 * The shell's side (Shell.tsx): `columns`, whether the panes are columns beside the conversation; `covered`, whether a
 * full page covers it (the box can come back under it); `distance`, how far the box travels (the window's height);
 * `navigate`, the page at a path; `openItem`, the Work Pane on an item, its title read; `remember`, the page a card opens
 * (null forgets it).
 */
export function CardOpeningProvider({
  columns,
  covered,
  distance,
  navigate,
  openItem,
  remember,
  children,
}: {
  columns: boolean;
  covered: boolean;
  distance: number;
  navigate: (path: string) => void;
  openItem: (item: WorkPaneItem) => void;
  remember: (path: string | null) => void;
  children: ReactNode;
}) {
  const reduced = useReduceMotion();
  const [progress] = useState(() => new Animated.Value(0));
  const [leaving, setLeaving] = useState<CoachMotionTiming["moves"] | null>(null);
  /** While the box leaves, the tap's way is on its way: another tap opens nothing more. */
  const holding = useRef(false);
  const leaves = useRef(0);
  const giveUp = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef({ columns, navigate, openItem, remember, reduced });
  useLayoutEffect(() => {
    latest.current = { columns, navigate, openItem, remember, reduced };
  });
  // What the card opened covers the box: it is the conversation's again, at rest under it.
  const [wasCovered, setWasCovered] = useState(covered);
  if (covered !== wasCovered) {
    setWasCovered(covered);
    if (covered) setLeaving(null);
  }
  useEffect(() => () => clearTimeout(giveUp.current), []);

  const ways = useMemo<OpenFromCard>(() => {
    /** The box leaves, then `go`; with columns, `go` at once. */
    const leaveThen = (go: () => void, path: string | null) => {
      const { columns: wide, remember: keep, reduced: less } = latest.current;
      if (wide) return go();
      if (holding.current) return;
      holding.current = true;
      const leave = ++leaves.current;
      const timing = boxLeaveTiming(less);
      progress.setValue(0);
      setLeaving(timing.moves);
      Animated.timing(progress, { toValue: 1, duration: timing.duration, easing: timing.easing, useNativeDriver: true }).start(() => {
        holding.current = false;
        if (path !== null) keep(path);
        go();
        clearTimeout(giveUp.current);
        giveUp.current = setTimeout(() => {
          if (leave !== leaves.current) return;
          if (path !== null) latest.current.remember(null);
          setLeaving(null);
        }, GIVE_UP_MS);
      });
    };
    return {
      page: (path) => leaveThen(() => latest.current.navigate(path), path),
      item: (item) => leaveThen(() => latest.current.openItem(item), null),
    };
  }, [progress]);

  const boxStyle = useMemo<Animated.WithAnimatedValue<ViewStyle> | null>(() => {
    if (!leaving) return null;
    // Out of reach while it leaves, and until it is back.
    if (leaving === "opacity") return { pointerEvents: "none", opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) };
    return { pointerEvents: "none", transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [0, distance] }) }] };
  }, [leaving, progress, distance]);

  const provided = useMemo(() => ({ ...ways, boxStyle }), [ways, boxStyle]);
  return <CardOpeningContext.Provider value={provided}>{children}</CardOpeningContext.Provider>;
}
