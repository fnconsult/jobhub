import type { EnrichedContactsResponse } from "@jobhub/shared/reads";
import { NextResponse } from "next/server";
import { getCurrentCandidate, isFromTrustedOrigin } from "@/auth/server";
import { enrichedContactsRead, enrichedContactsResponse } from "@/enriched-contacts/http";
import { getEnrichedContacts } from "@/enriched-contacts/server";
import { localeOf } from "@/i18n/server";
import { getTargetCompanies } from "@/target-companies/server";

type Context = RouteContext<"/api/profiles/[id]/target-companies/[companyId]/enriched-contacts">;

/**
 * « Contacts enrichis » of one of a Profile's Target Companies (ADR-0122, #1219): the company's, kept by company, as the
 * Candidate reaches them; no Application is created or needed. 200 EnrichedContactsResponse · 401 · 404
 */
export async function GET(_request: Request, { params }: Context) {
  const candidate = await getCurrentCandidate();
  if (!candidate) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id, companyId } = await params;
  const company = await getTargetCompanies().find(candidate.id, id, companyId);
  const state = company ? await getEnrichedContacts().get(candidate.id, { company }) : null;
  if (!state) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json<EnrichedContactsResponse>(enrichedContactsRead(state));
}

/**
 * Looks for people at the Target Company holding its Company Dossier's Suggested Contact Roles (Premium), with no
 * Application. Nothing revealed, nothing counted; « Recherche en cours » while another search of it runs.
 * 200 EnrichedContactsResponse · 401 · 402 · 403 · 404 · 409 · 503
 */
export async function POST(request: Request, { params }: Context) {
  if (!isFromTrustedOrigin(request)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const candidate = await getCurrentCandidate();
  if (!candidate) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id, companyId } = await params;
  const company = await getTargetCompanies().find(candidate.id, id, companyId);
  if (!company) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return enrichedContactsResponse(await getEnrichedContacts().find(candidate.id, { company }), localeOf(candidate));
}
