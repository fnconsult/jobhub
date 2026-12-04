import { NextResponse } from "next/server";
import { getCurrentCandidate, isFromTrustedOrigin } from "@/auth/server";
import { enrichedContactsResponse } from "@/enriched-contacts/http";
import { getEnrichedContacts } from "@/enriched-contacts/server";
import { localeOf } from "@/i18n/server";
import { getTargetCompanies } from "@/target-companies/server";

/**
 * « Afficher » at one of a Profile's Target Companies (ADR-0122, #1219): a contact another Candidate revealed, still
 * fresh, while contacts are shared; no provider asked, nothing counted, recorded. 200 EnrichedContactsResponse · 401 · 402 · 403 · 404
 */
export async function POST(request: Request, { params }: RouteContext<"/api/profiles/[id]/target-companies/[companyId]/enriched-contacts/[contactId]/show">) {
  if (!isFromTrustedOrigin(request)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const candidate = await getCurrentCandidate();
  if (!candidate) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id, companyId, contactId } = await params;
  const company = await getTargetCompanies().find(candidate.id, id, companyId);
  if (!company) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return enrichedContactsResponse(await getEnrichedContacts().show(candidate.id, { company }, contactId), localeOf(candidate));
}
