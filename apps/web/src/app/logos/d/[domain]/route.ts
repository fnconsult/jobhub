import { getEntityLogos } from "@/entity-logos/server";
import { serveLogo } from "@/entity-logos/serve";

/**
 * An Entity Logo (ADR-0126, #1262): `/logos/d/<domain>.png?s=64|128`, from the logo store only, never fetched on request.
 * Open to anyone, during the second sign-in step and during maintenance: it holds no one's data.
 * 200 image/png · 304 · 404
 */
export async function GET(request: Request, { params }: RouteContext<"/logos/d/[domain]">) {
  return serveLogo(getEntityLogos(), (await params).domain, request);
}
