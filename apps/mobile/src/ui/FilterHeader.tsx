import { useEffect, useSyncExternalStore, type ComponentRef, type ReactNode, type Ref } from "react";
import { AccessibilityInfo, BackHandler, Pressable, ScrollView, View } from "react-native";
import { useKeyCommand } from "../keyboard/key-commands";
import { radius, space, useTheme } from "../theme/theme";
import { AppText } from "./AppText";
import { Control } from "./Control";

/**
 * A screen's filter header, as the web's FilterHeader: the Boîte de réception's (#899, #1312), Mes candidatures' (#1314).
 * A count line (a heading, the counts, a progress bar), then rows of chips, each with its count. On a phone it is behind
 * the compact Top Bar's filter icon, which opens it as a panel (FilterPanel); with columns the same icon folds it to its
 * count line, the choice held while the app runs, each screen's apart (useHeaderFold).
 */

/** Each screen's header folded with columns, or not: kept while the app runs, from one visit of the screen to the next. */
const folds = new Map<string, boolean>();
const foldListeners = new Set<() => void>();
function subscribeToFold(listener: () => void) {
  foldListeners.add(listener);
  return () => foldListeners.delete(listener);
}

/**
 * With columns, the header of the screen `key` folded to its count line or not: unfolded until the Candidate folds it, as
 * the web's on a computer or an iPad held sideways; the choice holds while the app runs.
 */
export function useHeaderFold(key: string): [boolean, () => void] {
  const read = () => folds.get(key) ?? false;
  const folded = useSyncExternalStore(subscribeToFold, read, read);
  const toggle = () => {
    folds.set(key, !(folds.get(key) ?? false));
    for (const listener of foldListeners) listener();
  };
  return [folded, toggle];
}

/**
 * The header as a panel pinned under the compact Top Bar, wherever the screen is scrolled, over a scrim that dims the
 * screen and closes it when touched; Échap on a hardware keyboard and Android's back close it too (`onClose`, which puts
 * the focus back on the icon). Opened, the screen reader's focus goes on the chip chosen (`chosen`). `testID`: the panel's,
 * its scrim's `<testID>`'s scrim (`scrimTestID`).
 */
export function FilterPanel({
  open,
  onClose,
  chosen,
  testID,
  scrimTestID,
  children,
}: {
  open: boolean;
  onClose: () => void;
  chosen: { current: ComponentRef<typeof View> | null };
  testID: string;
  scrimTestID: string;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  useKeyCommand("closePane", open ? onClose : null);
  useEffect(() => {
    if (!open) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => subscription.remove();
  });
  useEffect(() => {
    if (open && chosen.current) AccessibilityInfo.sendAccessibilityEvent(chosen.current, "focus");
  }, [open, chosen]);
  if (!open) return null;
  return (
    <View testID={testID} style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0 }}>
      {/* The scrim: a touch closes the panel; the icon, a chip, Échap and Android's back are the ways for everyone. */}
      <Pressable accessible={false} testID={scrimTestID} onPress={onClose} style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: colors.scrim }} />
      <View
        onAccessibilityEscape={onClose}
        style={{
          maxHeight: "100%",
          backgroundColor: colors.background,
          borderBottomLeftRadius: radius.card,
          borderBottomRightRadius: radius.card,
          borderWidth: 1,
          borderTopWidth: 0,
          borderColor: colors.border,
        }}
      >
        <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ padding: space[3], paddingBottom: space[4] }}>
          {children}
        </ScrollView>
      </View>
    </View>
  );
}

/** The header's count line: its heading, its counts (`line`), and a progress bar `value` of `max`. */
export function FilterCountLine({ title, line, value, max }: { title: string; line: string; value: number; max: number }) {
  const { colors } = useTheme();
  const done = max === 0 ? 100 : Math.round((100 * value) / max);
  return (
    <>
      <AppText variant="h2" heading>
        {title}
      </AppText>
      <AppText tone="secondary">{line}</AppText>
      <View style={{ height: 6, borderRadius: radius.md, backgroundColor: colors.hover, overflow: "hidden" }}>
        <View style={{ height: 6, width: `${done}%`, backgroundColor: colors.success }} />
      </View>
    </>
  );
}

/** A chip: its words and count (`label`), its accessible name, and whether it is the one chosen. */
export type FilterChip<K extends string> = { key: K; label: string; name: string; selected: boolean };

/** A row of chips named `label`, each a selectable control; `chosenRef` on the one chosen, for the focus. */
export function FilterChipRow<K extends string>({ label, chips, onChoose, chosenRef }: { label: string; chips: readonly FilterChip<K>[]; onChoose: (key: K) => void; chosenRef?: Ref<ComponentRef<typeof View>> }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space[1] }} aria-label={label}>
      {chips.map((chip) => (
        <Control key={chip.key} ref={chip.selected ? chosenRef : undefined} label={chip.label} accessibleName={chip.name} look="secondary" selected={chip.selected} onPress={() => onChoose(chip.key)} />
      ))}
    </View>
  );
}
