import { NextResponse } from "next/server";
import { getCurrentCandidate, isFromTrustedOrigin } from "@/auth/server";
import { extensionCallOf } from "@/extension-events/server";
import { getJobOffers } from "@/job-offers/server";
import { getOfferBox } from "@/offer-box/server";

/**
 * Captures a Job Offer. Needs no account: the extension's Guest flow captures
 * too, and a posting only Guests captured is forgotten within 24 hours
 * (ADR-0003). Capturing a posting already stored returns the stored Job Offer;
 * at a Job board alias (ADR-0136, #1319), the Job Offer found at the employer's, its text as read there.
 * For a signed-in Candidate, `inOfferBox: true` says the Job Offer is already in their Boîte de réception (an entry of
 * theirs, « Suivie » or not): the extension's Side Panel then offers to open it or follow it.
 * From the extension, it writes its Extension Event `capture` with it (#924).
 * Body: { source?: { url?, name? }, title, content, employer?, location?, contractType?,
 *         remoteWork?, salary?: { min?, max? }, skills?, requiredExperienceYears? }.
 * 200 JobOffer & { inOfferBox?: true } · 400 { errors: JobOfferFieldError[] } · 403
 */
export async function POST(request: Request) {
  if (!isFromTrustedOrigin(request)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const candidate = await getCurrentCandidate();
  const body: unknown = await request.json().catch(() => undefined);
  const extension = await extensionCallOf(request, candidate?.id ?? null);
  const captured = await getJobOffers().capture(body, candidate ? "candidate" : "guest", {}, extension ? { extension } : {});
  if (!captured.ok) return NextResponse.json({ errors: captured.errors }, { status: 400 });
  const inOfferBox = candidate && !captured.created && (await getOfferBox().entryOf(candidate.id, captured.jobOffer.id)) !== null;
  return NextResponse.json(inOfferBox ? { ...captured.jobOffer, inOfferBox: true } : captured.jobOffer);
}
