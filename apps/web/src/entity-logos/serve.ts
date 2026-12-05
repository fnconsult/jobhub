/**
 * `GET /logos/d/<domain>.png?s=64|128` (ADR-0126, #1262): an Entity Logo, answered from the logo store only. A logo not
 * stored is a 404 and nothing is queued, so a request never makes Jobbbox call a site: it cannot probe one, and its
 * timing says nothing. The address names a domain in its kept form (`servedLogoDomain`) and a size it is kept at; any
 * other is a 404 without reading the store.
 */
import { LOGO_SIZES, servedLogoDomain, type EntityLogos, type LogoSize } from "./index";

/** A logo is cached 7 days, with its ETag. */
export const LOGO_CACHE_CONTROL = "public, max-age=604800";
/** A 404 is cached an hour: a logo fetched meanwhile shows soon after. */
const MISSING_CACHE_CONTROL = "public, max-age=3600";

const notFound = () =>
  new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": MISSING_CACHE_CONTROL, "X-Content-Type-Options": "nosniff" } });

/** The size `?s=` asks for: 64 when it asks none; none when it asks another, or twice. */
function sizeOf(url: URL): LogoSize | null {
  const asked = url.searchParams.getAll("s");
  if (asked.length === 0) return 64;
  if (asked.length > 1) return null;
  return LOGO_SIZES.find((size) => String(size) === asked[0]) ?? null;
}

/** The answer to `request` for the logo whose address ends in `segment` (`<domain>.png`). */
export async function serveLogo(logos: Pick<EntityLogos, "logo">, segment: string, request: Request): Promise<Response> {
  const domain = segment.endsWith(".png") ? servedLogoDomain(segment.slice(0, -".png".length)) : null;
  const size = sizeOf(new URL(request.url));
  if (!domain || !size) return notFound();
  const logo = await logos.logo(domain, size);
  if (!logo) return notFound();
  const headers = { "Cache-Control": LOGO_CACHE_CONTROL, ETag: logo.etag, "X-Content-Type-Options": "nosniff" };
  const known = request.headers.get("if-none-match");
  if (known && known.split(",").some((tag) => tag.trim() === logo.etag)) return new Response(null, { status: 304, headers });
  return new Response(new Uint8Array(logo.png), { status: 200, headers: { ...headers, "Content-Type": "image/png", "Content-Length": String(logo.png.byteLength) } });
}
