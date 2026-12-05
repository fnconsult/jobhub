import { PROVENANCE_GLYPHS } from "@jobhub/shared";
import type { ReactNode } from "react";
import { EntityLogo, type EntityLogoSize } from "@/design/EntityLogo";
import { logoDomain } from "@/entity-logos/domain";
import "./SiteName.css";

/**
 * A site (a job board, a source site, an email sender) with its Entity Logo beside its name (ADR-0126 point 4, #1269):
 * the logo of the domain it is named by, `www.` removed. A shared sending platform, an IP address or an internal name
 * has none: its Monogram, or `fallback` (a Provenance site keeps its 🌐, never a Monogram).
 *
 *   <SiteName site="https://www.indeed.fr/viewjob?jk=1">Indeed</SiteName>       // Indeed's logo, « Indeed »
 *   <SiteName site="alertes.apec.fr" />                                        // its logo, « alertes.apec.fr »
 *   <SiteName site={domain} fallback={<SiteGlyph />} />                         // a Provenance site: its logo, else 🌐
 *
 * `site` is a host, a web address or an email address (a sender's, by its domain); `name`, the site's name its Monogram is drawn from (« Indeed » in « Source : Indeed »);
 * what shows beside the logo is `children`, else `name`, else `site` as given.
 */
export function SiteName({
  site,
  name,
  size = "xs",
  fallback,
  children,
}: {
  site: string;
  name?: string;
  size?: EntityLogoSize;
  fallback?: ReactNode;
  children?: ReactNode;
}) {
  const domain = logoDomain(site.slice(site.lastIndexOf("@") + 1));
  const named = name?.trim() || domain || site;
  return (
    <span className="site-name">
      <EntityLogo name={named} domain={domain} size={size} fallback={fallback} />
      {children ?? (name?.trim() || site)}
    </span>
  );
}

/** A Provenance site's glyph, 🌐, where it has no logo (#1269): never a Monogram, which would name a site by guess. */
export function SiteGlyph() {
  return (
    <span className="site-glyph" aria-hidden="true">
      {PROVENANCE_GLYPHS.site}
    </span>
  );
}
