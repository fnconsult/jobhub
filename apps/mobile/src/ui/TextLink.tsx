import { Linking, Pressable } from "react-native";
import { TARGET, useTheme } from "../theme/theme";
import { AppText } from "./AppText";
import { LogoLine, type Entity } from "./EntityLogo";

/**
 * A link out of the app, `label` in the accent colour: an address on the web in the system's browser, an e-mail
 * (`mailto:`) or a phone number (`tel:`) in the device's own app. `entity`: the site it leads to, its logo before its
 * words (ADR-0126, #1267).
 */
export function TextLink({ label, url, entity }: { label: string; url: string; entity?: Entity }) {
  const { colors } = useTheme();
  return (
    <Pressable
      role="link"
      aria-label={label}
      onPress={() => void Linking.openURL(url).catch(() => undefined)}
      style={({ pressed }) => ({ minHeight: TARGET, justifyContent: "center", backgroundColor: pressed ? colors.hover : "transparent" })}
    >
      <LogoLine entity={entity} size="xs">
        <AppText tone="accent">{label}</AppText>
      </LogoLine>
    </Pressable>
  );
}
