import { NextResponse } from "next/server";
import { getCurrentCandidate, isFromTrustedOrigin } from "@/auth/server";
import { enrichedContactsResponse } from "@/enriched-contacts/http";
import { getEnrichedContacts } from "@/enriched-contacts/server";
import { localeOf } from "@/i18n/server";

/**
 * « Afficher » (ADR-0122, #1219): shows a contact another Candidate revealed at the Application's employer, still fresh,
 * while contacts are shared. No provider asked, nothing counted, recorded; for a Plan that includes Enriched Contacts.
 * 200 EnrichedContactsResponse · 401 · 402 · 403 · 404
 */
export async function POST(request: Request, { params }: RouteContext<"/api/applications/[id]/enriched-contacts/[contactId]/show">) {
  if (!isFromTrustedOrigin(request)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const candidate = await getCurrentCandidate();
  if (!candidate) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id, contactId } = await params;
  return enrichedContactsResponse(await getEnrichedContacts().show(candidate.id, id, contactId), localeOf(candidate));
}
