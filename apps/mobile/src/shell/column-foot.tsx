import { createContext, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { PanResponder, View } from "react-native";
import { AboveKeyboard } from "../keyboard/above-keyboard";
import { space, TARGET, useTheme } from "../theme/theme";

/**
 * Where the panes open full page (below 64rem), the coach box at the foot of the full page over an object's conversation
 * (#1333, ADR-0138, as the web's column-coach-box.tsx and ADR-0141): the Fiche, L'offre, Documents, Activité, or the Work
 * Pane opened over the conversation. The shell offers the foot (`ColumnFootProvider`, `ColumnFootPlace`); the conversation
 * of an object draws its own box there (`CoachBoxInColumn`), the same box with its one draft, its attachments and its
 * suggestions, never drawn twice. What it sends closes the full page toward the coach; the grab handle above it, swiped
 * up, does so without sending.
 */

/** The foot of the full page over the conversation: `close` closes it as « Vers le coach » does, then runs `then`. */
export type ColumnFoot = { close: (then?: () => void) => void };

/** What the conversations lend the foot: the box of the last one that lent it (the screen on top of a Stack). */
function lentBoxes() {
  const lent = new Map<string, ReactNode>();
  const watchers = new Set<() => void>();
  let shown: ReactNode = null;
  const tell = () => {
    shown = [...lent.values()].at(-1) ?? null;
    watchers.forEach((watcher) => watcher());
  };
  return {
    lend: (key: string, box: ReactNode) => {
      lent.set(key, box);
      tell();
    },
    takeBack: (key: string) => {
      if (lent.delete(key)) tell();
    },
    watch: (watcher: () => void) => {
      watchers.add(watcher);
      return () => void watchers.delete(watcher);
    },
    shown: () => shown,
  };
}
type LentBoxes = ReturnType<typeof lentBoxes>;

const Foot = createContext<{ foot: ColumnFoot | null; boxes: LentBoxes } | null>(null);

/**
 * Offers the foot (`foot`, null while no full page leads back to the conversation, or while the conversation rises or goes
 * down, the box moving with it) to the conversations under it: around the shell's page and its full pages.
 */
export function ColumnFootProvider({ foot, children }: { foot: ColumnFoot | null; children: ReactNode }) {
  const [boxes] = useState(lentBoxes);
  // The full page's close changes as the shell draws again: the foot offered stays the same while there is one.
  const closing = useRef(foot?.close);
  useLayoutEffect(() => {
    closing.current = foot?.close;
  });
  const offered = foot !== null;
  const stable = useMemo<ColumnFoot | null>(() => (offered ? { close: (then) => closing.current?.(then) } : null), [offered]);
  const value = useMemo(() => ({ foot: stable, boxes }), [stable, boxes]);
  return <Foot.Provider value={value}>{children}</Foot.Provider>;
}

/** The foot the conversation's box goes to; null where it stays in the conversation (`wanted` false: not an object's). */
export function useColumnFoot(wanted: boolean): ColumnFoot | null {
  const foot = useContext(Foot)?.foot ?? null;
  return wanted ? foot : null;
}

/**
 * The conversation's box (`children`), drawn at the foot rather than here: by the shell, a commit after the
 * conversation. What must follow each keystroke at once, the box's draft, the box reads itself (conversation/draft.ts).
 */
export function CoachBoxInColumn({ children }: { children: ReactNode }) {
  const boxes = useContext(Foot)?.boxes;
  const key = useId();
  // Lent again as it draws again: the box at the foot is always the conversation's as it is now.
  useLayoutEffect(() => {
    boxes?.lend(key, children);
  });
  useEffect(() => () => boxes?.takeBack(key), [boxes, key]);
  return null;
}

/**
 * The foot of the full page over the conversation: the grab handle, then the box a conversation lent, kept above the
 * keyboard; nothing while none is lent (a conversation of no object keeps its box).
 *
 * The box is drawn here, in the shell, outside the providers between the shell and the conversation's screen: the Stack's
 * navigation, the Top Bar's (TopBarPrimaryProvider) and the thread's scroll (Conversation). It reads none of them: what it
 * does with the conversation (send, the help's articles, « + », the Signalement links) are the conversation's own
 * functions, lent with it, and the one context it reads from there, CoachBox, the conversation provides again around it
 * (CoachConversation). What it reads otherwise (the theme, i18n, the API and its reads, the network) is provided above
 * the shell (app-providers.tsx), the Work Pane by the shell: the same here as in the conversation. A context added between the shell and the screen
 * that the box reads must be provided again around it, as CoachBox is.
 */
export function ColumnFootPlace() {
  const { colors } = useTheme();
  const context = useContext(Foot);
  const boxes = context?.boxes;
  const box = useSyncExternalStore(boxes?.watch ?? noWatch, boxes?.shown ?? nothing, boxes?.shown ?? nothing);
  if (!box || !context?.foot) return null;
  const foot = context.foot;
  return (
    <AboveKeyboard fill={false}>
      <View testID="column-foot" style={{ flexShrink: 1, paddingHorizontal: space[4], borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.background }}>
        <GrabHandle onSwipeUp={foot.close} />
        {box}
      </View>
    </AboveKeyboard>
  );
}
const noWatch = () => () => {};
const nothing = () => null;

/** How far up the handle must be swiped to show the conversation, in points. */
const SWIPE_UP_PT = 32;

/**
 * The grab handle above the box: swiped up, it shows the conversation, as « Vers le coach » does, which stays the way
 * everyone can: hidden from VoiceOver and TalkBack. 44 pt high for a finger. Nothing on a swipe down (ADR-0138).
 */
function GrabHandle({ onSwipeUp }: { onSwipeUp: ColumnFoot["close"] }) {
  const { colors } = useTheme();
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderRelease: (_event, gesture) => {
          if (gesture.dy <= -SWIPE_UP_PT) onSwipeUp();
        },
      }),
    [onSwipeUp],
  );
  return (
    <View
      testID="coach-box-handle"
      aria-hidden
      {...responder.panHandlers}
      style={{ height: TARGET, alignItems: "center", justifyContent: "center" }}
    >
      <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: colors.borderStrong }} />
    </View>
  );
}
