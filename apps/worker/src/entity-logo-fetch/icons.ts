/**
 * Which icons a site names for itself (ADR-0126): on its home page, its `apple-touch-icon`s, its web manifest and its
 * `<link rel="icon">`s; in its web manifest, its `icons`. Each list largest first, as absolute http(s) addresses.
 * Reading them is pure: the fetch (apps/worker/src/entity-logo-fetch) requests them in its order.
 */
import { decodeEntities } from "@jobhub/shared/page-reading";

export interface HomePageIcons {
  appleTouchIcons: string[];
  manifest: string | null;
  icons: string[];
}

/** A `<link>`'s or `<base>`'s attributes, by lower-case name, their entities decoded. */
function attributesOf(tag: string): Map<string, string> {
  const attributes = new Map<string, string>();
  for (const match of tag.matchAll(/([a-zA-Z-:]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
    const name = match[1]!.toLowerCase();
    if (!attributes.has(name)) attributes.set(name, decodeEntities(match[2] ?? match[3] ?? match[4] ?? "").trim());
  }
  return attributes;
}

/** `href` against `base`, when it is an http(s) address; none otherwise. */
function absolute(href: string | undefined, base: string): string | null {
  if (!href || !URL.canParse(href, base)) return null;
  const url = new URL(href, base);
  return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
}

/** How large an icon says it is: its largest side, Infinity for a vector one (`any`, SVG), 0 when it does not say. */
function sizeRank(sizes: string | undefined, type: string | undefined, href: string): number {
  const said = (sizes ?? "").toLowerCase();
  if (said.split(/\s+/).includes("any") || type === "image/svg+xml" || /\.svg(?:[?#]|$)/i.test(href)) return Infinity;
  const sides = [...said.matchAll(/(\d+)x(\d+)/g)].map((match) => Math.max(Number(match[1]), Number(match[2])));
  return sides.length > 0 ? Math.max(...sides) : 0;
}

/** The addresses, largest first; among equals, in the order the site gives them. */
const largestFirst = (icons: { url: string; rank: number }[]) =>
  icons
    .map((icon, index) => ({ ...icon, index }))
    .sort((a, b) => b.rank - a.rank || a.index - b.index)
    .map((icon) => icon.url);

/** The icons the home page at `pageUrl` names in its `<head>`. */
export function homePageIcons(html: string, pageUrl: string): HomePageIcons {
  const head = html.split(/<\/head\s*>|<body[\s>]/i, 1)[0]!;
  const baseHref = /<base\b[^>]*>/i.exec(head)?.[0];
  const base = absolute(baseHref ? attributesOf(baseHref).get("href") : undefined, pageUrl) ?? pageUrl;
  const appleTouchIcons: { url: string; rank: number }[] = [];
  const icons: { url: string; rank: number }[] = [];
  let manifest: string | null = null;
  for (const [tag] of head.matchAll(/<link\b[^>]*>/gi)) {
    const attributes = attributesOf(tag);
    const rel = (attributes.get("rel") ?? "").toLowerCase().split(/\s+/);
    const href = attributes.get("href");
    const url = absolute(href, base);
    if (!url) continue;
    const rank = sizeRank(attributes.get("sizes"), attributes.get("type")?.toLowerCase(), href!);
    if (rel.includes("apple-touch-icon") || rel.includes("apple-touch-icon-precomposed")) appleTouchIcons.push({ url, rank });
    else if (rel.includes("icon")) icons.push({ url, rank });
    else if (rel.includes("manifest")) manifest ??= url;
  }
  return { appleTouchIcons: largestFirst(appleTouchIcons), manifest, icons: largestFirst(icons) };
}

/**
 * The icons a web manifest read at `manifestUrl` names, largest first; a maskable one (drawn to be cropped) after the
 * others, a monochrome one (a silhouette) never.
 */
export function manifestIcons(manifest: unknown, manifestUrl: string): string[] {
  const icons = (manifest as { icons?: unknown } | null)?.icons;
  if (!Array.isArray(icons)) return [];
  const found: { url: string; rank: number; maskable: boolean }[] = [];
  for (const icon of icons as unknown[]) {
    if (typeof icon !== "object" || icon === null) continue;
    const { src, sizes, type, purpose } = icon as Record<string, unknown>;
    if (typeof src !== "string") continue;
    const purposes = typeof purpose === "string" ? purpose.toLowerCase().split(/\s+/) : ["any"];
    if (!purposes.includes("any") && !purposes.includes("maskable")) continue;
    const url = absolute(src, manifestUrl);
    if (!url) continue;
    found.push({ url, rank: sizeRank(typeof sizes === "string" ? sizes : undefined, typeof type === "string" ? type : undefined, src), maskable: !purposes.includes("any") });
  }
  return [...largestFirst(found.filter((icon) => !icon.maskable)), ...largestFirst(found.filter((icon) => icon.maskable))];
}
