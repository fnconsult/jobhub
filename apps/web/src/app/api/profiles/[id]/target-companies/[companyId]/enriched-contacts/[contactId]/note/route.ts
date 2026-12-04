import { NextResponse } from "next/server";
import { getCurrentCandidate, isFromTrustedOrigin } from "@/auth/server";
import { enrichedContactsResponse, noteOf } from "@/enriched-contacts/http";
import { getEnrichedContacts } from "@/enriched-contacts/server";
import { localeOf } from "@/i18n/server";
import { getTargetCompanies } from "@/target-companies/server";

/**
 * Saves the Candidate's private note on a contact they reached at one of a Profile's Target Companies (ADR-0122, #1219):
 * on their link only. Body { note } (empty: removed). 200 EnrichedContactsResponse · 400 · 401 · 403 · 404
 */
export async function PUT(request: Request, { params }: RouteContext<"/api/profiles/[id]/target-companies/[companyId]/enriched-contacts/[contactId]/note">) {
  if (!isFromTrustedOrigin(request)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const candidate = await getCurrentCandidate();
  if (!candidate) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const note = await noteOf(request);
  if (note === null) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const { id, companyId, contactId } = await params;
  const company = await getTargetCompanies().find(candidate.id, id, companyId);
  if (!company) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return enrichedContactsResponse(await getEnrichedContacts().setNote(candidate.id, { company }, contactId, note), localeOf(candidate));
}
