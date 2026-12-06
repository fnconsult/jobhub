import type { LucideIcon } from "lucide-react-native";
import type { ComponentRef, Ref } from "react";
import { Pressable, View } from "react-native";
import { space, TARGET, useTheme } from "../theme/theme";
import { AppText } from "./AppText";
import { EntityLogo, type Entity } from "./EntityLogo";
import { usePointerHover } from "./pointer";

type Look = "primary" | "secondary" | "quiet";

/**
 * Rounded as a 44 pt button's ends, a pill on one line: the Design System's pill radius (radius.control, 999) made a
 * circle of a button whose words wrap at a large text size, its words' ends outside it, white on the page's white
 * (« Me connecter avec ce code » on an iPhone SE at iOS's largest, #705).
 */
export const PILL = TARGET / 2;

/**
 * A button: 44 pt at least each way (ADR-0009), its label in words beside its Lucide icon. `label` alone, with `icon`,
 * draws the icon only, for the few functions ADR-0009 lets go without words; the label is then its accessible name.
 * Highlighted under a pointer as when pressed (#700). Never wider than what holds it: its words wrap, at a large text
 * size, rather than run past its edge.
 */
export function Control({
  label,
  accessibleName,
  icon: Icon,
  entity,
  iconOnly = false,
  look = "quiet",
  expanded,
  selected,
  toggled = false,
  badge = false,
  disabled = false,
  onPress,
  testID,
  ref,
}: {
  label: string;
  /** Its accessible name when the label alone does not say which, among several alike: the label otherwise. */
  accessibleName?: string;
  icon?: LucideIcon;
  /** The external entity it names (« Voir sur indeed.fr »): its Entity Logo in place of the icon (ADR-0126, #1267). */
  entity?: Entity;
  iconOnly?: boolean;
  look?: Look;
  expanded?: boolean;
  selected?: boolean;
  /**
   * Drawn pressed while what it opens is open: the accent's soft background, an accent border, its icon in the accent
   * (the compact Top Bar's Recherches d'offres filter, #899, as the web's « filtre ouvert »).
   */
  toggled?: boolean;
  /** A dot on its icon: a state worth seeing at a glance (a source chosen in the Recherches d'offres filter, #899). */
  badge?: boolean;
  /** Not usable for now (« Hors ligne »): its caller says why beside it. */
  disabled?: boolean;
  onPress: () => void;
  /** Its id for the e2e flows, where its label is not the only one of its name on screen (apps/mobile/maestro). */
  testID?: string;
  /** The button itself: to measure it, or move VoiceOver's and TalkBack's focus to it. */
  ref?: Ref<ComponentRef<typeof View>>;
}) {
  const { colors } = useTheme();
  const { hovered, hoverProps } = usePointerHover();
  const foreground = look === "primary" ? colors.onAccent : selected || toggled ? colors.accent : colors.text;
  return (
    <Pressable
      ref={ref}
      role="button"
      aria-label={accessibleName ?? label}
      aria-expanded={expanded}
      aria-selected={selected}
      aria-disabled={disabled}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      {...hoverProps}
      style={({ pressed }) => ({
        minHeight: TARGET,
        minWidth: TARGET,
        maxWidth: "100%",
        flexDirection: "row",
        alignItems: "center",
        justifyContent: iconOnly ? "center" : "flex-start",
        gap: space[2],
        paddingHorizontal: iconOnly ? 0 : space[3],
        borderRadius: PILL,
        borderWidth: look === "secondary" || toggled ? 1 : 0,
        borderColor: toggled ? colors.accent : colors.borderStrong,
        backgroundColor:
          look === "primary" ? (pressed || hovered ? colors.accentHover : colors.accent) : toggled ? colors.accentSoft : pressed || hovered || selected ? colors.hover : "transparent",
        opacity: disabled ? 0.5 : 1,
      })}
    >
      {entity ? (
        <EntityLogo {...entity} size="sm" />
      ) : Icon && badge ? (
        <View>
          <Icon color={foreground} size={22} aria-hidden />
          <View
            testID="control-badge"
            aria-hidden
            style={{ position: "absolute", top: -2, right: -3, width: 9, height: 9, borderRadius: 5, borderWidth: 1.5, borderColor: colors.background, backgroundColor: colors.accent }}
          />
        </View>
      ) : Icon ? (
        <Icon color={foreground} size={22} aria-hidden />
      ) : null}
      {iconOnly ? null : (
        <View style={{ flexShrink: 1 }}>
          <AppText weight="semiBold" tone={look === "primary" ? "onAccent" : selected ? "accent" : "text"}>
            {label}
          </AppText>
        </View>
      )}
    </Pressable>
  );
}
