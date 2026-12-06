import type { ReactNode } from "react";
import { Linking, Pressable } from "react-native";
import { TARGET, useTheme } from "../theme/theme";
import { AppText } from "./AppText";
import { LogoLine, type Entity } from "./EntityLogo";

/**
 * A link out of the app, `label` in the accent colour: an address on the web in the system's browser, an e-mail
 * (`mailto:`) or a phone number (`tel:`) in the device's own app. `entity`: the site it leads to, its logo before its
 * words (ADR-0126, #1267); `fallback` in its logo's place when it has none (a Provenance site's 🌐, ADR-0129).
 */
export function TextLink({ label, url, entity, fallback }: { label: string; url: string; entity?: Entity; fallback?: ReactNode }) {
  const { colors } = useTheme();
  return (
    <Pressable
      role="link"
      aria-label={label}
      onPress={() => void Linking.openURL(url).catch(() => undefined)}
      style={({ pressed }) => ({ minHeight: TARGET, justifyContent: "center", backgroundColor: pressed ? colors.hover : "transparent" })}
    >
      <LogoLine entity={entity} size="xs" fallback={fallback}>
        <AppText tone="accent">{label}</AppText>
      </LogoLine>
    </Pressable>
  );
}
