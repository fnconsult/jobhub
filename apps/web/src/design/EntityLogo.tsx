"use client";

import { entityLogoPath, monogramOf, type LogoEntity } from "@jobhub/shared";
import { useEffect, useRef, useState, type ReactNode } from "react";
import "./EntityLogo.css";

export type EntityLogoSize = "xs" | "sm" | "md" | "lg" | "xl";

/** Each size in px at the « standard » Text Size (the CSS sets it in rem): the image's width and height, so nothing shifts. */
const PX: Record<EntityLogoSize, number> = { xs: 16, sm: 20, md: 24, lg: 32, xl: 40 };

/**
 * An external entity's logo (ADR-0126): a company, a job board or a source site, a Tool's provider. Always beside the
 * entity's name, never alone, so hidden from screen readers. On a fixed light tile in both themes, the logo Jobbbox
 * serves for its Official domain (`/logos/d/<domain>.png`); with no domain, or when none is stored (a 404) or it fails
 * to load, its Monogram: the name's initials on a colour drawn from its domain, else its name.
 *
 *   <EntityLogo name="Groupe Sorelis" domain="sorelis.fr" size="md" /> Groupe Sorelis
 */
export function EntityLogo({ name, domain, size }: { name: string; domain?: string | null; size: EntityLogoSize }) {
  // The domain whose logo failed: another domain is tried again.
  const [failed, setFailed] = useState<string | null>(null);
  const image = useRef<HTMLImageElement>(null);
  const showsLogo = Boolean(domain) && failed !== domain;

  // A logo that failed before the page came to life fired its error before React listened.
  useEffect(() => {
    const img = image.current;
    if (domain && img?.complete && img.naturalWidth === 0) setFailed(domain);
  }, [domain]);

  if (showsLogo && domain) {
    return (
      <span className="ds-entity-logo" data-size={size} aria-hidden="true">
        <img
          ref={image}
          className="ds-entity-logo__image"
          src={entityLogoPath(domain, 64)}
          srcSet={`${entityLogoPath(domain, 64)} 1x, ${entityLogoPath(domain, 128)} 2x`}
          alt=""
          width={PX[size]}
          height={PX[size]}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(domain)}
        />
      </span>
    );
  }

  const { initials, colour } = monogramOf(name, domain);
  // Drawn, so the initials scale with the tile at every size, in Inter (the CSS): two take 40 % of its side, one half.
  return (
    <span className="ds-entity-logo" data-size={size} data-monogram={colour} aria-hidden="true">
      <svg className="ds-entity-logo__monogram" viewBox="0 0 40 40" focusable="false">
        <text x="20" y="20" textAnchor="middle" dominantBaseline="central" fontSize={initials.length > 1 ? 16 : 20}>
          {initials}
        </text>
      </svg>
    </span>
  );
}

/**
 * An entity's name with its Entity Logo before it (ADR-0126 point 5): an employer, a Tool, a model's provider, a
 * recipient. The logo is never alone. The text is `children` (a link, a title and the name), else the entity's name, and
 * wraps beside the logo; with no entity (Jobbbox's own code, which keeps its glyph), the text alone.
 *
 *   <EntityName entity={{ name: "Groupe Sorelis", domain: "sorelis.fr" }} size="sm" />
 */
export function EntityName({ entity, size = "xs", children }: { entity: LogoEntity | null | undefined; size?: EntityLogoSize; children?: ReactNode }) {
  if (!entity) return <>{children}</>;
  return (
    <span className="ds-entity-name" data-size={size}>
      <EntityLogo name={entity.name} domain={entity.domain} size={size} />
      <span className="ds-entity-name__text">{children ?? entity.name}</span>
    </span>
  );
}
