import { entityLogoPath, monogramOf, type LogoEntity } from "@jobhub/shared";
import { useState, type ReactNode } from "react";
import { Image, Text, useWindowDimensions, View } from "react-native";
import { webAddress } from "../navigation/links";
import { INTER, space, useTheme } from "../theme/theme";

/** Props outside the JSX: none of it is text a person reads. */
const P = { hidden: "no-hide-descendants", contain: "contain" } as const;

/**
 * An external entity's logo in the app (ADR-0126 point 1), the web's `EntityLogo`'s twin: a company, a site, a Tool's
 * provider. Always beside the entity's name, never alone, so hidden from screen readers (`accessible={false}`). On a
 * fixed light tile in both themes, the logo Jobbbox serves for its Official domain, from Jobbbox's own origin
 * (`/logos/d/<domain>.png`, never a third party); with no domain, or when none is stored (a 404) or it fails to load, its
 * Monogram: the name's initials on a colour drawn from its domain, else its name. `size` is in points at the system's
 * standard text size, scaled with it (Dynamic Type, ADR-0076).
 *
 *   <EntityLogo name="Mistral AI" domain="mistral.ai" size={16} />
 */
export function EntityLogo({ name, domain, size }: { name: string; domain?: string | null; size: number }) {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  // The domain whose logo failed: another domain is tried again.
  const [failed, setFailed] = useState<string | null>(null);
  const side = Math.round(size * (fontScale || 1));
  const showsLogo = Boolean(domain) && failed !== domain;
  const { initials, colour } = monogramOf(name, domain);
  const tile = { width: side, height: side, borderRadius: side / 4, alignItems: "center", justifyContent: "center", overflow: "hidden" } as const;
  return (
    <View
      testID="entity-logo"
      accessible={false}
      importantForAccessibility={P.hidden}
      accessibilityElementsHidden
      style={[
        tile,
        showsLogo
          ? { backgroundColor: colors.logoTile, borderWidth: 1, borderColor: colors.border }
          : { backgroundColor: colors[colour] },
      ]}
    >
      {showsLogo && domain ? (
        <Image testID="entity-logo-image" source={{ uri: webAddress(entityLogoPath(domain, 128)) }} style={{ width: side, height: side }} resizeMode={P.contain} onError={() => setFailed(domain)} />
      ) : (
        <Text
          testID="entity-logo-initials"
          allowFontScaling={false}
          style={{ color: colors.onMonogram, fontFamily: INTER.semiBold, fontSize: Math.round(side * (initials.length > 1 ? 0.4 : 0.5)) }}
        >
          {initials}
        </Text>
      )}
    </View>
  );
}

/**
 * An entity's name with its Entity Logo before it, the web's `EntityName`'s twin (ADR-0126 point 5): a Tool, a model's
 * provider, a Job Offer's vendor. The words (`children`) wrap beside it; with no entity (Jobbbox's own code), the words alone.
 *
 *   <EntityName entity={toolEntity("kaspr")}><AppText variant="meta">Source : Kaspr</AppText></EntityName>
 */
export function EntityName({ entity, size = 16, children }: { entity: LogoEntity | null | undefined; size?: number; children: ReactNode }) {
  if (!entity) return <>{children}</>;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space[1] }}>
      <EntityLogo name={entity.name} domain={entity.domain} size={size} />
      <View style={{ flexShrink: 1 }}>{children}</View>
    </View>
  );
}
