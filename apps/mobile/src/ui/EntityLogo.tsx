import { entityLogoPath, logoDomain, monogramOf } from "@jobhub/shared/entity-logo";
import { useState, type ReactNode } from "react";
import { Image, Text, View } from "react-native";
import { INTER, space, useTheme } from "../theme/theme";
import { WEB_APP_URL } from "../web-app-url";
import { useTextScale } from "./AppText";

export type EntityLogoSize = "xs" | "sm" | "md" | "lg" | "xl";

/** Each size in points at the system's standard text size, as the web's in px at its « standard » Text Size (ADR-0126). */
const POINTS: Record<EntityLogoSize, number> = { xs: 16, sm: 20, md: 24, lg: 32, xl: 40 };

/**
 * A logo grows with the system's text size up to twice its size, as a row's text does (ROW_MAX_SCALE, #705): at iOS's
 * largest, it would otherwise take the room of the name beside it.
 */
const LOGO_MAX_SCALE = 2;

/** The tile's settings for the system, outside the JSX: none of it is text a person reads. */
const NATIVE = { hidden: "no-hide-descendants", cache: "default", contain: "contain" } as const;

/** An external entity as its logo names it: its name, and its Official domain when it has one (ADR-0126 point 4). */
export type Entity = { name: string; domain?: string | null };

/** Where the app reads a logo: always Jobbbox's own origin (ADR-0126 point 2), never the entity's site or a third party. */
const logoUri = (domain: string) => `${WEB_APP_URL}${entityLogoPath(domain, 128)}`;

/**
 * A site (a job board, a source site, an email sender) as its logo names it (ADR-0126 point 4, #1269 on the web): the
 * domain it is named by, `www.` removed; a shared sending platform, an IP address or an internal name has none.
 *
 *   siteEntity("https://www.indeed.fr/viewjob?jk=1")  // { name: "indeed.fr", domain: "indeed.fr" }
 *   siteEntity("offres@hellowork.com")                // { name: "hellowork.com", domain: "hellowork.com" }
 */
export function siteEntity(site: string): Entity {
  const domain = logoDomain(site.slice(site.lastIndexOf("@") + 1));
  return { name: domain ?? site, domain };
}

/**
 * A Job Offer's employer as its logo names it (ADR-0126 point 4): its name and its Official domain; none for a Job Offer
 * that names no employer, which shows no logo.
 */
export function employerEntity({ employer, employerDomain }: { employer?: string | null; employerDomain?: string | null }): Entity | undefined {
  return employer ? { name: employer, domain: employerDomain ?? null } : undefined;
}

/**
 * A line naming an external entity, its logo before it (ADR-0126): `children` beside the logo, wrapping beside it at a
 * large text size. Without `entity`, `children` alone.
 *
 *   <LogoLine entity={{ name: "Aéroline", domain: "aeroline.fr" }}><AppText>Aéroline</AppText></LogoLine>
 */
export function LogoLine({ entity, size = "sm", children }: { entity: Entity | undefined; size?: EntityLogoSize; children: ReactNode }) {
  if (!entity) return <>{children}</>;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space[2] }}>
      <EntityLogo {...entity} size={size} />
      <View style={{ flexShrink: 1 }}>{children}</View>
    </View>
  );
}

/**
 * An external entity's logo in the app (ADR-0126), the web's EntityLogo's twin: a company, a job board or a source
 * site. Always beside the entity's name, never alone, so hidden from VoiceOver and TalkBack. On a fixed light tile in
 * both themes, the logo Jobbbox serves for its Official domain (`/logos/d/<domain>.png?s=128`, on the platform the build
 * points at, cached by the system); with no domain, or when none is stored (a 404) or it fails to load, its Monogram:
 * the name's initials on a colour drawn from its domain, else its name. Its size in points grows with the system's text
 * size as the text beside it does (ADR-0076), up to twice.
 *
 *   <EntityLogo name="Groupe Sorelis" domain="sorelis.fr" size="md" /> Groupe Sorelis
 */
export function EntityLogo({ name, domain, size }: Entity & { size: EntityLogoSize }) {
  const { colors } = useTheme();
  const side = Math.round(POINTS[size] * useTextScale(LOGO_MAX_SCALE));
  // The domain whose logo failed: another domain is tried again.
  const [failed, setFailed] = useState<string | null>(null);
  const shown = domain?.trim() && failed !== domain ? domain : null;
  const { initials, colour } = monogramOf(name, domain);

  return (
    <View
      testID="entity-logo"
      accessible={false}
      aria-hidden
      importantForAccessibility={NATIVE.hidden}
      style={{
        width: side,
        height: side,
        flexShrink: 0,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        borderRadius: side / 4,
        borderWidth: 1,
        borderColor: shown ? colors.border : "transparent",
        backgroundColor: shown ? colors.logoTile : colors[colour],
      }}
    >
      {shown ? (
        <Image
          testID="entity-logo-image"
          source={{ uri: logoUri(shown), cache: NATIVE.cache }}
          resizeMode={NATIVE.contain}
          onError={() => setFailed(shown)}
          style={{ width: "100%", height: "100%" }}
        />
      ) : (
        // Drawn at the tile's size, which already follows the text size: two initials take 40 % of its side, one half.
        <Text
          allowFontScaling={false}
          numberOfLines={1}
          style={{ fontFamily: INTER.semiBold, fontSize: Math.round(side * (initials.length > 1 ? 0.4 : 0.5)), color: colors.onMonogram, textAlign: "center" }}
        >
          {initials}
        </Text>
      )}
    </View>
  );
}
