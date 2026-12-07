/**
 * An Entity Logo in the extension (ADR-0126, #1270): the twin, in plain DOM, of the web Design System's `EntityLogo`
 * (`apps/web/src/design/EntityLogo.tsx`), drawn by the same stylesheet (`EntityLogo.css`). Always beside the entity's
 * name, so decorative (`alt=""`, hidden from screen readers).
 *
 *   entityName(document, { name: "Groupe Sorelis", domain: "sorelis.fr" }, WEB_ORIGIN, "sm")
 *   // <span class="ds-entity-name"><span class="ds-entity-logo"><img src="<WEB_ORIGIN>/logos/d/sorelis.fr.png?s=64" alt=""></span>…
 *
 * The image always comes from Jobbbox's origin (`origin`), by the Official domain Jobbbox's API gave: never from the page
 * in view (its favicon, its `og:image`, its JobPosting's logo). With no domain, or when none is stored (a 404) or it fails
 * to load, the Monogram: the name's initials on a Design System colour.
 */
import { entityLogoPath, monogramOf } from "@jobhub/shared/entity-logo";

export type EntityLogoSize = "xs" | "sm" | "md" | "lg" | "xl";

/** An entity as a logo needs it: its name, and its Official domain (none: its Monogram). */
export interface LogoEntity {
  name: string;
  domain?: string | null;
}

/** Each size in px at the « standard » Text Size (the CSS sets it in rem): the image's width and height, so nothing shifts. */
const PX: Record<EntityLogoSize, number> = { xs: 16, sm: 20, md: 24, lg: 32, xl: 40 };

const SVG = "http://www.w3.org/2000/svg";

function tile(document: Document, size: EntityLogoSize): HTMLSpanElement {
  const node = document.createElement("span");
  node.className = "ds-entity-logo";
  node.dataset.size = size;
  node.setAttribute("aria-hidden", "true");
  return node;
}

/** Draws the Monogram in `node`: the initials in an SVG, so they scale with the tile; two take 40 % of its side, one half. */
function drawMonogram(document: Document, node: HTMLElement, { name, domain }: LogoEntity): HTMLElement {
  const { initials, colour } = monogramOf(name, domain);
  node.dataset.monogram = colour;
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "ds-entity-logo__monogram");
  svg.setAttribute("viewBox", "0 0 40 40");
  svg.setAttribute("focusable", "false");
  const text = document.createElementNS(SVG, "text");
  for (const [attribute, value] of Object.entries({ x: "20", y: "20", "text-anchor": "middle", "dominant-baseline": "central", "font-size": initials.length > 1 ? "16" : "20" })) {
    text.setAttribute(attribute, value);
  }
  text.textContent = initials;
  svg.append(text);
  node.replaceChildren(svg);
  return node;
}

/** The entity's logo, served by Jobbbox from `origin`, or its Monogram. */
export function entityLogo(document: Document, entity: LogoEntity, origin: string, size: EntityLogoSize): HTMLElement {
  const domain = entity.domain?.trim();
  const node = tile(document, size);
  if (!domain) return drawMonogram(document, node, entity);
  const img = document.createElement("img");
  const at = (px: 64 | 128) => `${origin}${entityLogoPath(domain, px)}`;
  img.className = "ds-entity-logo__image";
  img.alt = "";
  img.src = at(64);
  img.srcset = `${at(64)} 1x, ${at(128)} 2x`;
  img.width = PX[size];
  img.height = PX[size];
  img.loading = "lazy";
  img.decoding = "async";
  // None stored (a 404), or it failed: the Monogram takes its place, in the same tile.
  img.addEventListener("error", () => drawMonogram(document, node, entity), { once: true });
  node.append(img);
  return node;
}

/** The entity's name with its logo before it: the name, in text, carries the meaning, and wraps beside the logo. */
export function entityName(document: Document, entity: LogoEntity, origin: string, size: EntityLogoSize): HTMLElement {
  const node = document.createElement("span");
  node.className = "ds-entity-name";
  node.dataset.size = size;
  const text = document.createElement("span");
  text.className = "ds-entity-name__text";
  text.textContent = entity.name;
  node.append(entityLogo(document, entity, origin, size), text);
  return node;
}
